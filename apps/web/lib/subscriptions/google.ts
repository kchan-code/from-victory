import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@/lib/supabase/types";

import type { AccessLevel } from "./access-level";
import {
  googleSubscriptionAccessLevel,
  type GoogleSubscriptionStatus,
} from "./google-access-level";
import { getSubscriptionPurchaseV2 } from "./google-play-api";
import { isGooglePlayCatalogActive } from "./google-product-catalog";
import {
  isGooglePlayActiveForPayer,
  lookupPayerAllowlisted,
} from "./google-play-pilot";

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
   * rows, when it had to look one up (public flag on and a test row present).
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
 *   - public flag OFF (pilot): only TEST rows (the payer was already gated by
 *     `isGooglePlayActiveForPayer`, so no extra allowlist read);
 *   - public flag ON: real rows always; TEST rows only when the payer is in
 *     `google_license_testers`. The allowlist is read only if a test row is
 *     present; a lookup error or throw drops test rows (fail closed) and never
 *     affects real rows. `knownAllowlisted` (from the snapshot's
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
): Promise<{ rows: T[]; allowlisted?: boolean }> {
  if (!isGooglePlayCatalogActive()) {
    return { rows: rows.filter((r) => r.is_test_purchase === true) };
  }
  if (!rows.some((r) => r.is_test_purchase === true)) return { rows };

  let allowlisted = false;
  if (knownAllowlisted !== undefined) {
    allowlisted = knownAllowlisted;
  } else {
    try {
      const lookup = await lookupPayerAllowlisted(service, payerId);
      allowlisted = lookup.ok && lookup.allowlisted;
    } catch {
      allowlisted = false;
    }
  }
  return {
    rows: allowlisted ? rows : rows.filter((r) => r.is_test_purchase !== true),
    allowlisted,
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
  // FV-669: global flag, or pilot + allowlisted payer. A lookup error is
  // "not active" (fail closed).
  if (!(await isGooglePlayActiveForPayer(service, payerId))) {
    return {
      level: "blocked",
      latestEnd: null,
      activeProductId: null,
      readError: false,
    };
  }

  let query = service
    .from("google_subscriptions")
    .select("product_id, status, expires_at, is_test_purchase")
    .eq("payer_id", payerId);
  // Pilot mode (global flag off): only Google-marked TEST rows can grant.
  if (!isGooglePlayCatalogActive()) query = query.eq("is_test_purchase", true);
  const { data, error } = await query;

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

  // FV-800: public mode reads all rows; test rows count only for an
  // allowlisted payer.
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
    readError: false,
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
  if (!(await isGooglePlayActiveForPayer(service, payerId))) return false;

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
  if (!(await isGooglePlayActiveForPayer(service, payerId))) {
    return { rows: [], readError: false };
  }

  let query = service
    .from("google_subscriptions")
    .select("product_id, purchase_token, status, expires_at, is_test_purchase")
    .eq("payer_id", payerId);
  // Pilot mode (global flag off): only Google-marked TEST rows are in scope.
  if (!isGooglePlayCatalogActive()) query = query.eq("is_test_purchase", true);
  const { data, error } = await query;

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
