import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@/lib/supabase/types";

import type { AccessLevel } from "./access-level";
import {
  googleSubscriptionAccessLevel,
  type GoogleSubscriptionStatus,
} from "./google-access-level";
import { getSubscriptionPurchaseV2 } from "./google-play-api";
import {
  isGooglePlayCatalogActive,
  isGooglePlayPilotActive,
} from "./google-product-catalog";
import { lookupPayerAllowlisted } from "./google-play-pilot";

type ServiceClient = SupabaseClient<Database>;

const LEVEL_RANK: Record<AccessLevel, number> = {
  full: 2,
  degraded: 1,
  blocked: 0,
};

type GoogleEntitlementRow = {
  is_test_purchase: boolean | null;
  product_id: string;
  status: GoogleSubscriptionStatus;
  expires_at: string | null;
};

type GoogleCancelableSubscriptionRow = {
  is_test_purchase: boolean | null;
  product_id: string;
  purchase_token: string;
  status: GoogleSubscriptionStatus;
  expires_at: string | null;
};

export interface GoogleEntitlementSnapshot {
  level: AccessLevel;
  latestEnd: string | null;
  activeProductId: string | null;
  readError: boolean;
  /**
   * FV-800: the allowlist answer this snapshot used for the payer's test
   * rows, when it had to look one up (a test row present).
   * Pass it to `filterGoogleRowsForEntitlement` so a page scopes its own row
   * read with the same answer instead of a second lookup.
   */
  testRowsAllowlisted?: boolean;
}

export interface GoogleCancelableSubscriptionsResult {
  rows: GoogleCancelableSubscriptionRow[];
  readError: boolean;
}

/**
 * FV-800: the ONE place that decides which `google_subscriptions` rows count
 * toward entitlement, capacity, the cancel list and the settings / add-athlete
 * row pick. Callers read the payer's rows (selecting `is_test_purchase`) and
 * pass them through here.
 *   - FV-801: REAL rows always (every mode; flags gate new purchases only);
 *   - TEST rows only for an allowlisted payer (public on: `google_license_testers`
 *     membership; public off: pilot flag + membership). The allowlist is read
 *     only if a test row is present; a lookup error or throw drops test rows
 *     (fail closed) and never affects real rows. `knownAllowlisted` (from the snapshot's
 *     `testRowsAllowlisted`) replaces the lookup.
 * `is_test_purchase` is required on the row type so a caller that forgets to
 * select it fails to compile.
 */
export async function filterGoogleRowsForEntitlement<
  T extends { is_test_purchase: boolean | null },
>(
  service: ServiceClient,
  payerId: string,
  rows: T[],
  knownAllowlisted?: boolean,
): Promise<T[]> {
  return (await scopeGoogleRows(service, payerId, rows, knownAllowlisted)).rows;
}

async function scopeGoogleRows<T extends { is_test_purchase: boolean | null }>(
  service: ServiceClient,
  payerId: string,
  rows: T[],
  knownAllowlisted?: boolean,
): Promise<{ rows: T[]; allowlisted?: boolean; lookupFailed?: boolean }> {
  // FV-801: real rows are ALWAYS kept, in every mode; flags gate NEW purchases
  // only. Test rows need an allowlisted payer (FV-800); the allowlist is read
  // only when a test row is present, and a lookup error/throw drops test rows
  // (fail closed) without ever touching real rows.
  if (!rows.some((r) => r.is_test_purchase === true)) return { rows };

  let allowlisted = false;
  let lookupFailed = false;
  if (knownAllowlisted !== undefined) {
    allowlisted = knownAllowlisted;
  } else {
    try {
      // Same rule as before: the allowlist applies when the public flag OR the
      // pilot flag is on; with both off test rows are never included and no
      // lookup is made. FV-802: a failed lookup is remembered (not read as
      // "no allowlist") so the snapshot can report it.
      if (isGooglePlayCatalogActive() || isGooglePlayPilotActive()) {
        const lookup = await lookupPayerAllowlisted(service, payerId);
        if (lookup.ok) {
          allowlisted = lookup.allowlisted;
        } else {
          lookupFailed = true;
          console.warn(`[subscriptions/google] allowlist lookup failed (${lookup.code ?? "unknown"}).`);
        }
      }
    } catch {
      lookupFailed = true;
      console.warn("[subscriptions/google] allowlist lookup failed.");
    }
  }
  return {
    rows: allowlisted ? rows : rows.filter((r) => r.is_test_purchase !== true),
    allowlisted,
    ...(lookupFailed ? { lookupFailed: true } : {}),
  };
}

function bestLevel(a: AccessLevel, b: AccessLevel): AccessLevel {
  return LEVEL_RANK[a] >= LEVEL_RANK[b] ? a : b;
}

export async function getGoogleEntitlementSnapshotForPayer(
  service: ServiceClient,
  payerId: string,
  now: Date = new Date(),
): Promise<GoogleEntitlementSnapshot> {
  // FV-801: no active-for-payer gate. Verified real rows keep granting in
  // every mode; test rows are scoped below (allowlisted payers only).
  const { data, error } = await service
    .from("google_subscriptions")
    .select("product_id, status, expires_at, is_test_purchase")
    .eq("payer_id", payerId);

  if (error) {
    console.error(
      `[subscriptions/google] google_subscriptions read failed (payer=${payerId}):`,
      error.message,
    );
    return {
      level: "blocked",
      latestEnd: null,
      activeProductId: null,
      readError: true,
    };
  }

  // Real rows always count; test rows only for an allowlisted payer.
  const scoped = await scopeGoogleRows(
    service,
    payerId,
    (data ?? []) as GoogleEntitlementRow[],
  );
  const scopedRows = scoped.rows;

  let level: AccessLevel = "blocked";
  let latestEndMs: number | null = null;
  let latestEnd: string | null = null;
  let activeProductId: string | null = null;
  let activeLevelRank = -1;
  let activeExpiryMs = -1;

  for (const row of scopedRows) {
    const rowLevel = googleSubscriptionAccessLevel(
      row.status,
      row.expires_at,
      now,
    );
    level = bestLevel(level, rowLevel);

    if (rowLevel === "blocked") continue;
    if (row.expires_at !== null) {
      const endMs = new Date(row.expires_at).getTime();
      if (Number.isFinite(endMs) && (latestEndMs === null || endMs > latestEndMs)) {
        latestEndMs = endMs;
        latestEnd = new Date(endMs).toISOString();
      }
    }
    const rowLevelRank = LEVEL_RANK[rowLevel];
    const rowExpiryMs =
      row.expires_at === null ? Number.NEGATIVE_INFINITY : new Date(row.expires_at).getTime();

    if (
      rowLevelRank > activeLevelRank ||
      (rowLevelRank === activeLevelRank && rowExpiryMs > activeExpiryMs)
    ) {
      activeLevelRank = rowLevelRank;
      activeExpiryMs = rowExpiryMs;
      activeProductId = row.product_id;
    }
  }

  return {
    level,
    latestEnd,
    activeProductId,
    // FV-802: an unreadable allowlist while a test row was present means that
    // row could not be judged. If nothing else grants (level blocked) the
    // "no Google entitlement" answer is unproven, so report a read error (the
    // duplicate-purchase guard then reads `unknown`). When a real row already
    // grants, the dropped test row cannot change the answer: not an error.
    readError: scoped.lookupFailed === true && level === "blocked",
    ...(scoped.allowlisted === undefined
      ? {}
      : { testRowsAllowlisted: scoped.allowlisted }),
  };
}

export async function getGoogleAccessLevelForPayer(
  service: ServiceClient,
  payerId: string,
  now: Date = new Date(),
): Promise<AccessLevel> {
  return (await getGoogleEntitlementSnapshotForPayer(service, payerId, now)).level;
}

export async function getGoogleEntitlementEndForPayer(
  service: ServiceClient,
  payerId: string,
  now: Date = new Date(),
): Promise<string | null> {
  return (await getGoogleEntitlementSnapshotForPayer(service, payerId, now))
    .latestEnd;
}

export async function hasEverHeldGoogleEntitlement(
  service: ServiceClient,
  payerId: string,
): Promise<boolean> {
  // FV-801: not gated on active-for-payer; a real row is history in any mode.
  const { count, error } = await service
    .from("google_subscriptions")
    .select("id", { count: "exact", head: true })
    .eq("payer_id", payerId)
    .eq("is_test_purchase", false)
    .eq("acknowledged", true)
    .not("status", "in", "(pending,pending_purchase_canceled)");

  if (error) {
    throw new Error(
      `[subscriptions/google] hasEverHeldGoogleEntitlement read failed (payer=${payerId}): ${error.message}`,
    );
  }

  return (count ?? 0) > 0;
}

function shouldCancelGoogleSubscription(
  row: GoogleCancelableSubscriptionRow,
  nowMs: number,
): boolean {
  if (row.expires_at === null) return true;

  const expiryMs = new Date(row.expires_at).getTime();
  const hasFutureExpiry = Number.isFinite(expiryMs) && expiryMs > nowMs;

  if (
    row.status === "active" ||
    row.status === "in_grace_period" ||
    row.status === "on_hold" ||
    row.status === "paused"
  ) {
    return true;
  }

  // Cancel-pending and still paid through.
  if (row.status === "canceled" && hasFutureExpiry) {
    return true;
  }

  return false;
}

export async function getGoogleCancelableSubscriptionsForPayer(
  service: ServiceClient,
  payerId: string,
  now: Date = new Date(),
): Promise<GoogleCancelableSubscriptionsResult> {
  // FV-801: real rows are cancelled on deletion in every mode.
  const { data, error } = await service
    .from("google_subscriptions")
    .select("product_id, purchase_token, status, expires_at, is_test_purchase")
    .eq("payer_id", payerId);

  if (error) {
    console.error(
      `[subscriptions/google] google_subscriptions cancel-read failed (payer=${payerId}):`,
      error.message,
    );
    return { rows: [], readError: true };
  }

  const scopedRows = await filterGoogleRowsForEntitlement(
    service,
    payerId,
    (data ?? []) as GoogleCancelableSubscriptionRow[],
  );

  const nowMs = now.getTime();
  const rows: GoogleCancelableSubscriptionRow[] = [];
  for (const row of scopedRows) {
    if (!shouldCancelGoogleSubscription(row, nowMs)) continue;

    // Null expiry can mean stale local state. If Google now reports the token
    // as expired, skip cancel to avoid false "cancel failed" alerts.
    if (row.expires_at === null) {
      const live = await getSubscriptionPurchaseV2(row.purchase_token);
      if (live.ok && live.purchase.status === "expired") {
        continue;
      }
    }
    rows.push(row);
  }
  return { rows, readError: false };
}
