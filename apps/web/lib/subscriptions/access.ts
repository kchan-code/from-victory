/**
 * Server-side subscription access helpers.
 *
 * THREE LAYERS:
 *   1. `subscriptionAccessLevel` — pure function, no I/O. Lives in
 *      `./access-level` so tests can exercise it without triggering server-only.
 *      Re-exported here for callers that want a single import path.
 *   2. `getParentAccessLevel(parentId)` — server-side DB read; call from
 *      Server Components / server actions when you have the parent's ID.
 *   3. `getAccessForCurrentUser()` — server-side, resolves the signed-in user
 *      (parent or athlete) to a parent row, then returns the level.
 *
 * COMP GRANTS (FV-69):
 *   An active row in `access_grants` (revoked_at IS NULL AND not expired) grants
 *   full access regardless of the Stripe subscription status. The grant check
 *   runs first; if no active grant exists, the call falls through to the
 *   subscription-status path as before. The `subscriptions` table is never
 *   modified by the grants feature — it remains a pure Stripe mirror.
 *
 * APPLE PROVIDER FOLD (FV-570, docs/fv210-ios-iap-decision-record.md
 * Section 4.1):
 *   Resolution order is `access_grants` -> Stripe mirror -> Apple mirror,
 *   returning the BEST level across providers (comp grants still
 *   short-circuit to "full" before either billing provider is read — see
 *   step 1 below). The Apple read goes through the single centralized
 *   accessor in `./apple` (`getAppleAccessLevelForPayer`), which is
 *   environment-scoped (Production-only unless allowlisted, record Section
 *   4.9) — this module never queries `apple_subscriptions` directly. A
 *   payer's entitlement provider (stripe | apple | comp | none) is
 *   derivable, not stored. The enum-only athlete privacy boundary
 *   (comment below) is unchanged: the athlete path still receives ONLY the
 *   AccessLevel enum, regardless of which provider produced it.
 *
 * ENFORCEMENT (FV-62):
 *   These helpers return a level; they do NOT redirect or throw by themselves.
 *   Enforcement (locking routes) lives in `./enforce`. When the flag
 *   `ENFORCE_SUBSCRIPTION_GATING` is not set to "true", every enforcement guard
 *   is a no-op and current behavior is preserved.
 *
 *   Never rely on client-side checks for access decisions.
 *
 * Allowed callers: server actions, Server Components, route handlers. No client imports.
 */
import "server-only";

import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/service";
import { getActiveCompGrantSummary, hasActiveCompGrant } from "./grants";
import {
  getAppleAccessLevelForPayer,
  getAppleEntitlementEndForPayer,
} from "./apple";
import {
  getGoogleAccessLevelForPayer,
  getGoogleEntitlementEndForPayer,
} from "./google";
import {
  subscriptionAccessLevel,
  type AccessLevel,
  type SubscriptionStatus,
} from "./access-level";

// Re-export so callers can import from this single path.
export { subscriptionAccessLevel };
export type { AccessLevel, SubscriptionStatus };

// ---------------------------------------------------------------------------
// Best-of ordering (Stripe vs Apple, after the comp-grant short-circuit)
// ---------------------------------------------------------------------------

const LEVEL_RANK: Record<AccessLevel, number> = {
  full: 2,
  degraded: 1,
  blocked: 0,
};

function bestOf(a: AccessLevel, b: AccessLevel): AccessLevel {
  return LEVEL_RANK[a] >= LEVEL_RANK[b] ? a : b;
}

// ---------------------------------------------------------------------------
// Server DB reader — by parent ID
// ---------------------------------------------------------------------------

/**
 * Returns the effective access level for a known parent UUID.
 *
 * Resolution order (FV-570 adds step 3 — the Apple fold):
 *   1. If the parent has an active comp grant → "full" (bypasses both
 *      billing-provider checks; comp grants still short-circuit first).
 *   2. Otherwise: read the Stripe subscription row and derive a level from
 *      status.
 *   3. Read the Apple mirror via the centralized `./apple` accessor and
 *      derive a second level.
 *   4. Read the Google mirror via the centralized `./google` accessor
 *      (FV-801: verified real rows count in every flag mode; test rows only
 *      for approved testers) and derive a
 *      third level.
 *      Return the BEST of the Stripe, Apple, and Google levels (record
 *      Section 4.1 / FV-651 Section 7.5: "return the best level across
 *      providers") — this is what lets a payer who is `full` via Stripe on
 *      the web and never purchased on Apple (or vice versa) keep full
 *      access everywhere, and what makes the "always-persist" duplicate-
 *      billing design (record Section 4.4) safe: whichever provider's row
 *      is healthiest wins.
 *
 * Uses the service-role client for the grant check (the grant table has a
 * parent-own SELECT policy, but this function is called from both parent and
 * athlete paths — the athlete path does not hold a parent session).
 *
 * Returns `blocked` if no row exists in any of the three sources (pre-Stripe,
 * pre-Apple, no grant).
 *
 * @param parentId UUID of the parent's profile row.
 */
export async function getParentAccessLevel(
  parentId: string,
): Promise<AccessLevel> {
  const service = createServiceClient();

  // Step 1: comp grant short-circuit (FV-69).
  // Fail-closed inside hasActiveCompGrant — on DB error it returns false and
  // we fall through to the subscription check rather than granting access.
  const hasGrant = await hasActiveCompGrant(service, parentId);
  if (hasGrant) {
    return "full";
  }

  // Step 2: subscription-status path (unchanged from before FV-69).
  // Use the service client here too — this function is called from the athlete
  // path (via getAccessForCurrentUser) where the session belongs to the athlete,
  // not the parent, so the RLS-scoped client would return 0 rows.
  const { data, error } = await service
    .from("subscriptions")
    .select("status, cancel_at_period_end, current_period_end")
    .eq("parent_id", parentId)
    .maybeSingle();

  let stripeLevel: AccessLevel;
  if (error) {
    console.error(
      `[subscriptions/access] Error fetching subscription for parent=${parentId}:`,
      error.message,
    );
    // Fail-closed: treat DB errors as blocked rather than granting access.
    stripeLevel = "blocked";
  } else if (!data) {
    // No subscription row — parent hasn't subscribed yet (and has no comp grant).
    stripeLevel = "blocked";
  } else {
    stripeLevel = subscriptionAccessLevel(
      data.status as SubscriptionStatus,
      data.cancel_at_period_end,
      data.current_period_end,
    );
  }

  // Step 3: Apple mirror path (FV-570). getAppleAccessLevelForPayer is
  // itself fail-closed (returns "blocked" on any DB error) — no try/catch
  // needed here.
  const appleLevel = await getAppleAccessLevelForPayer(service, parentId);

  // Step 4: Google mirror path (FV-663 / FV-651 §7.5). The Google accessor
  // counts verified real rows in every flag mode (FV-801), test rows only
  // for approved testers, and is fail-closed on read errors.
  const googleLevel = await getGoogleAccessLevelForPayer(service, parentId);

  return bestOf(bestOf(stripeLevel, appleLevel), googleLevel);
}

// ---------------------------------------------------------------------------
// Server reader — resolves current user to a parent, then returns level
// ---------------------------------------------------------------------------

/**
 * Derives the access level for the currently signed-in user.
 *
 *   - If the current user is a `parent`: calls getParentAccessLevel(userId).
 *   - If the current user is an `adult_athlete` (FV-325, 18+ self-serve): the
 *     payer is the athlete, so access derives from their own subscription row
 *     (their id is the payer key) — getParentAccessLevel(userId), no link hop.
 *   - If the current user is an `athlete`: resolves their parent via
 *     `parent_athlete_links` (athlete may read their own link row via RLS),
 *     then calls getParentAccessLevel(parent_id).
 *
 * PRIVACY (athlete path):
 *   The athlete never receives the parent's subscription row, billing
 *   identifiers, or grant details. This function returns ONLY the AccessLevel
 *   enum ("full" | "degraded" | "blocked"). The service-role entitlement
 *   computation in getParentAccessLevel is opaque to the athlete.
 *
 * Returns `blocked` if there is no session, no subscription row, no active
 * comp grant, or if the parent chain cannot be resolved.
 */
export async function getAccessForCurrentUser(): Promise<AccessLevel> {
  const payerId = await resolvePayerIdForCurrentUser();
  if (payerId === null) return "blocked";
  // getParentAccessLevel uses the service client internally — returns ONLY
  // the AccessLevel enum. No billing data is reachable from this call path.
  return getParentAccessLevel(payerId);
}

/**
 * FV-656: the payer id for the signed-in user, or null (same rules as
 * resolvePayerIdForCurrentUser below). Exported so the training gate can run
 * the error-tracking entitlement read (./subscribe-guard, which imports this
 * module — so the call has to live in ./enforce, not here).
 */
export async function getPayerIdForCurrentUser(): Promise<string | null> {
  return resolvePayerIdForCurrentUser();
}

/**
 * Resolves the signed-in user to the PAYER whose entitlement covers them:
 *   - `parent`        → their own id.
 *   - `adult_athlete` → their own id (FV-325: 18+ self-serve — the athlete IS
 *     the payer; their profile id is the payer key in `subscriptions`, stored
 *     in the parent_id column). No parent_athlete_links hop.
 *   - `athlete`       → their parent via `parent_athlete_links` (RLS allows
 *     the athlete to read rows where athlete_id = auth.uid()).
 * Returns null (callers fail closed) with no session, no profile, no link, or
 * any other role.
 */
async function resolvePayerIdForCurrentUser(): Promise<string | null> {
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) return null;

  // Fetch role without trusting any client-supplied value.
  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .single();

  if (profileError || !profile) return null;

  if (profile.role === "parent" || profile.role === "adult_athlete") {
    return user.id;
  }

  if (profile.role === "athlete") {
    const { data: link, error: linkError } = await supabase
      .from("parent_athlete_links")
      .select("parent_id")
      .eq("athlete_id", user.id)
      .limit(1)
      .maybeSingle();

    if (linkError || !link) {
      // Athlete has no parent link — shouldn't happen in normal flow, but
      // fail-closed rather than granting access.
      return null;
    }
    return link.parent_id;
  }

  return null;
}

// ---------------------------------------------------------------------------
// Offline Pregame bound (FV-625, KC policy 2026-11-09)
// ---------------------------------------------------------------------------

/**
 * How far ahead an ACTIVE open-ended (no end date) comp grant bounds offline
 * Pregame, counted from each online check, so the window rolls. KC decided
 * 2026-11-16 (FV-757) to allow offline use for such grants; the 30-day length
 * is a default chosen by the lead, not specified by KC.
 */
export const OPEN_ENDED_GRANT_OFFLINE_DAYS = 30;

/**
 * KC's offline policy: a device's offline Pregame access lasts "until the
 * last verified subscription period ends". This returns that end for a payer:
 * the LATEST finite end across the sources that currently grant access —
 *
 *   - comp grants: the latest `expires_at` among active grants. An ACTIVE
 *     open-ended grant (`expires_at = null`, e.g. the Play reviewer account)
 *     contributes `now + OPEN_ENDED_GRANT_OFFLINE_DAYS` (KC decision
 *     2026-11-16, FV-757); each online check recomputes it, so the window
 *     rolls. A revoked grant, or a failed grants read, contributes nothing.
 *   - Stripe: `current_period_end` when the status is not blocked (during
 *     `trialing` Stripe's current period IS the trial, so this is the trial
 *     end; see ./trial-conversion).
 *   - Apple: the active row's `expires_at` / grace end via the centralized
 *     accessor in ./apple (no skew added).
 *   - Google: the latest `expires_at` among active/grace/canceled rows via
 *     the centralized accessor in ./google (FV-801: real rows
 *     count in every flag mode; test rows only for approved testers).
 *
 * Returns null when no entitling source has an end still in the future — the
 * caller then gives NO offline window (online-only), never an unbounded one.
 * Every read fails closed (an error drops that source → a shorter or null
 * window, never a longer one).
 *
 * Call only after the access decision said "allowed": this function does not
 * decide access, it only bounds how long a verified answer may be reused
 * offline.
 */
export async function getParentOfflineEntitlementUntil(
  parentId: string,
  now: Date = new Date(),
): Promise<string | null> {
  const service = createServiceClient();
  const nowMs = now.getTime();
  const ends: number[] = [];

  const grant = await getActiveCompGrantSummary(service, parentId, nowMs);
  if (grant.latestFiniteEnd !== null) {
    ends.push(new Date(grant.latestFiniteEnd).getTime());
  }
  if (grant.hasOpenEnded) {
    ends.push(nowMs + OPEN_ENDED_GRANT_OFFLINE_DAYS * 86_400_000);
  }

  const { data, error } = await service
    .from("subscriptions")
    .select("status, current_period_end")
    .eq("parent_id", parentId)
    .maybeSingle();
  if (error) {
    console.error(
      `[subscriptions/access] Error fetching subscription period for parent=${parentId}:`,
      error.message,
    );
  } else if (
    data &&
    data.current_period_end !== null &&
    subscriptionAccessLevel(data.status as SubscriptionStatus) !== "blocked"
  ) {
    ends.push(new Date(data.current_period_end).getTime());
  }

  const appleEnd = await getAppleEntitlementEndForPayer(service, parentId, now);
  if (appleEnd !== null) {
    ends.push(new Date(appleEnd).getTime());
  }

  const googleEnd = await getGoogleEntitlementEndForPayer(service, parentId, now);
  if (googleEnd !== null) {
    ends.push(new Date(googleEnd).getTime());
  }

  const finite = ends.filter((ms) => Number.isFinite(ms));
  if (finite.length === 0) return null;
  const latest = Math.max(...finite);
  return latest > nowMs ? new Date(latest).toISOString() : null;
}

/**
 * The offline Pregame bound for the signed-in user's payer (see
 * getParentOfflineEntitlementUntil). PRIVACY: on the athlete path this is the
 * ONLY billing-derived value that leaves the server besides the access enum —
 * one timestamp. No status, plan, provider, price, grant detail or parent
 * identity.
 */
export async function getOfflineEntitlementUntilForCurrentUser(
  now: Date = new Date(),
): Promise<string | null> {
  const payerId = await resolvePayerIdForCurrentUser();
  if (payerId === null) return null;
  return getParentOfflineEntitlementUntil(payerId, now);
}
