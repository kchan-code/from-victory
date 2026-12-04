/**
 * Athlete-capacity ceilings (FV-570), per
 * docs/fv210-ios-iap-decision-record.md Section 4.6 ("Capacity (athlete
 * count) — DECIDED").
 *
 * INVARIANT: Stripe and comp-grant families are NEVER capped. The capacity
 * ceiling is an Apple-tier concept only — Stripe uses per-seat quantity with
 * no ceiling, by explicit KC decision + test AC (record Section 4.6:
 * "existing (and future) Stripe families above five athletes are NEVER
 * silently capped").
 *
 * This module is `server-only` transitively (it imports `./apple`, which is
 * `server-only`) — it is only ever used from server actions
 * (`lib/actions/athletes.ts`, and — for the D3 upgrade allowance below —
 * `lib/actions/apple-subscription.ts`).
 *
 * Also home to `isStrictAppleCapacityUpgrade` (FV-586, KC decision D3): the
 * mirror-image "may this Apple payer purchase a HIGHER-capacity product"
 * check consulted by the FV-581/584 duplicate-purchase guard. See that
 * function's doc comment.
 */
import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/types";

import { subscriptionAccessLevel, type SubscriptionStatus } from "./access-level";
import { getActiveAppleProductId, getActiveAppleProductIdResult } from "./apple";
import { catalogCapacityMap, isAppleCatalogActive } from "./apple-product-catalog";
import { googleCapacityForProduct, googleCatalogCapacityForProductId } from "./google-product-catalog";
import { getGoogleEntitlementSnapshotForPayer } from "./google";
import { hasActiveCompGrant } from "./grants";

type ServiceClient = SupabaseClient<Database>;

// ---------------------------------------------------------------------------
// Capacity map
// ---------------------------------------------------------------------------

/** Apple paid tiers are 1-5 athletes (record Section 4.6, P1 DECIDED). */
export type AppleTierCeiling = 1 | 2 | 3 | 4 | 5;

/**
 * Returns the CURRENT product-id -> athlete-capacity ceiling map, computed
 * fresh on every call (FV-593):
 *   - `isAppleCatalogActive()` false (default — server env
 *     `APPLE_CATALOG_ACTIVE` unset or anything other than `"1"`): empty map,
 *     byte-identical to the pre-FV-593 default. The capacity gate (FV-570),
 *     the FV-585 seat-selection pause, and `isStrictAppleCapacityUpgrade`
 *     (FV-586, D3) all stay INERT.
 *   - `isAppleCatalogActive()` true: the 10-entry catalog from
 *     `apple-product-catalog.ts` (`docs/fv210-apple-product-config-PROPOSAL-2026-09-17.md`,
 *     KC-approved configuration policy).
 *
 * This is the SINGLE place ceilings are derived from — do not duplicate this
 * lookup or hardcode a ceiling value anywhere else. Prefer this function (or
 * `capacityForAppleProduct`, which calls it) over the `APPLE_PRODUCT_CAPACITY`
 * constant below in any new code — the constant is a load-time snapshot kept
 * only for back-compat.
 */
export function getAppleProductCapacity(): Readonly<Record<string, AppleTierCeiling>> {
  return isAppleCatalogActive() ? catalogCapacityMap() : Object.freeze({});
}

/**
 * @deprecated Back-compat only. This is a SNAPSHOT taken once, at module
 * load time — it does NOT reflect a later change to `APPLE_CATALOG_ACTIVE`
 * within the same running process (activation is a deploy-time flag, not a
 * live toggle; see `apple-product-catalog.ts`'s file header). No code in
 * this repo reads this constant for a gating decision — `capacityForAppleProduct`
 * calls `getAppleProductCapacity()` fresh instead. Kept only in case an
 * external caller imports it directly; grep before removing.
 */
export const APPLE_PRODUCT_CAPACITY: Readonly<Record<string, AppleTierCeiling>> =
  getAppleProductCapacity();

/**
 * Looks up the athlete-count ceiling for an Apple product id.
 *
 * Returns `null` for an unknown product id — this is a deliberate
 * FAIL-OPEN-FOR-ADDS choice, not a bug: with the catalog inactive by default
 * (`APPLE_CATALOG_ACTIVE` unset — Open Item P2 config not live yet), every
 * real Apple product id is "unknown" today, and a payer who legitimately
 * purchased a real Apple subscription must not be blocked from adding an
 * athlete because our internal config lag hasn't caught up yet. Blocking a
 * paying family's athlete-add on a mapping gap would punish them for OUR
 * config debt, not theirs. Callers MUST treat a `null` return as "no
 * ceiling data — do not block" and log a warning so the gap is visible
 * operationally.
 *
 * @param productId  The Apple product/price identifier from the payer's
 *                    active `apple_subscriptions` row.
 */
export function capacityForAppleProduct(productId: string): number | null {
  const ceiling = getAppleProductCapacity()[productId];
  if (ceiling === undefined) {
    console.warn(
      `[subscriptions/apple-capacity] Unknown Apple product id "${productId}" — no ceiling data, not blocking (fail-open-for-adds).`,
    );
    return null;
  }
  return ceiling;
}

// ---------------------------------------------------------------------------
// Provider-aware ceiling resolution
// ---------------------------------------------------------------------------

export type CapacityProvider = "stripe" | "comp" | "apple" | "google" | "none";

/**
 * Resolves the athlete-count ceiling for a payer's provider.
 *
 * INVARIANT (record Section 4.6): stripe and comp are NEVER capped — always
 * returns `null` ("uncapped"), regardless of athlete count. Only `apple`
 * ever returns a numeric ceiling (via `capacityForAppleProduct`), and even
 * then only when the product id is in the (currently empty) capacity map.
 *
 * @param input.provider        The payer's resolved entitlement provider.
 * @param input.productId       The payer's active provider product id, if
 *                               provider === "apple" | "google". Ignored
 *                               otherwise.
 */
export function payerCapacityCeiling(input: {
  provider: CapacityProvider;
  productId?: string | null;
}): number | null {
  if (input.provider === "stripe" || input.provider === "comp") {
    // Stripe families are never capped — explicit invariant (record §4.6).
    return null;
  }

  if (input.provider === "apple") {
    if (!input.productId) return null;
    return capacityForAppleProduct(input.productId);
  }

  if (input.provider === "google") {
    if (!input.productId) return null;
    return googleCapacityForProduct(input.productId);
  }

  // "none" — no provider at all (e.g. a payer who hasn't subscribed yet).
  // Not this module's concern to block; the existing blocked-Stripe-payer
  // non-goal (record §4.6) already leaves athlete creation unchanged for
  // payers with no active provider.
  return null;
}

// ---------------------------------------------------------------------------
// assertAthleteCapacity — the add-gate helper wired into createAthlete()
// ---------------------------------------------------------------------------

export type AssertAthleteCapacityResult =
  | { allowed: true }
  | { allowed: false; reason: "capacity_reached" };

/**
 * The Apple product that sets this payer's athlete CEILING, or null when no
 * Apple plan caps them (FV-745).
 *
 * Same answer as `getActiveAppleProductId`, with one exception. Since FV-710
 * that accessor also returns a row in billing retry (`paymentLapsed`): the
 * subscription is still live at Apple but grants no training access. Such a
 * row is the capacity source ONLY when nothing else is carrying the payer's
 * access. A family that is paid through Stripe, or comped, and also has an
 * old App Store subscription stuck in billing retry must not be capped (and
 * have a paid athlete's seat paused) by a plan that is giving them nothing.
 * A payer whose only subscription is the lapsed Apple row keeps its ceiling.
 *
 * FAIL-OPEN, matching this module's capacity gate and `./seat-state`: an
 * Apple read error is "not an Apple payer" (uncapped), and a Stripe read
 * error while deciding the exception is "paid elsewhere" (uncapped). A
 * transient error must never cap or pause a paying family.
 * (`hasActiveCompGrant` itself reports a read error as "no grant"; the Stripe
 * read still runs after it.)
 */
export async function getCapacityAppleProductId(
  service: ServiceClient,
  payerId: string,
): Promise<string | null> {
  const apple = await getActiveAppleProductIdResult(service, payerId);
  if (apple.readError || apple.productId === null) return null;
  if (!apple.paymentLapsed) return apple.productId;

  if (await hasActiveCompGrant(service, payerId)) return null;

  const { data, error } = await service
    .from("subscriptions")
    .select("status")
    .eq("parent_id", payerId)
    .maybeSingle();
  if (error) {
    console.error(
      `[subscriptions/apple-capacity] subscriptions read failed (payer=${payerId}): ${error.message}. Failing OPEN (no Apple ceiling from a lapsed row).`,
    );
    return null;
  }
  if (
    data &&
    subscriptionAccessLevel(data.status as SubscriptionStatus) !== "blocked"
  ) {
    return null;
  }
  return apple.productId;
}

/**
 * The Google product that sets this payer's athlete ceiling, or null when no
 * Google entitlement is currently carrying access. Real rows count in
 * every flag mode (FV-801); test rows only for approved testers, so the
 * snapshot is blocked/null when neither applies.
 *
 * Uses the same fail-open direction as the Apple accessor above: read errors
 * or non-entitling rows resolve uncapped (null), never a false cap.
 */
export async function getCapacityGoogleProductId(
  service: ServiceClient,
  payerId: string,
): Promise<string | null> {
  const google = await getGoogleEntitlementSnapshotForPayer(service, payerId);
  if (google.readError) return null;
  if (google.level === "blocked") return null;
  return google.activeProductId;
}

/**
 * Provider-aware athlete ceiling (Apple first, then Google). Stripe/comp/none
 * remain uncapped.
 */
export async function getPayerCapacityCeiling(
  service: ServiceClient,
  payerId: string,
): Promise<number | null> {
  const appleProductId = await getCapacityAppleProductId(service, payerId);
  if (appleProductId) {
    return payerCapacityCeiling({
      provider: "apple",
      productId: appleProductId,
    });
  }

  const googleProductId = await getCapacityGoogleProductId(service, payerId);
  if (googleProductId) {
    // FV-794: the snapshot only yields a product id for a payer that is
    // Google-active (public flag, or pilot + allowlisted + test row), so the
    // public-flag gate in `googleCapacityForProduct` must not be re-applied.
    return googleCatalogCapacityForProductId(googleProductId);
  }

  return null;
}

/**
 * Server-side add-gate: determines whether a payer may add another athlete.
 *
 * Resolves the payer's provider by checking for an active Apple subscription
 * row (Production, or Sandbox for allowlisted payers — `apple_sandbox_testers`,
 * record §4.9) via the centralized `./apple` accessor
 * (`getActiveAppleProductId`) — the ONLY allowed reader of
 * `apple_subscriptions` outside `./apple` itself. A payer with no active
 * Apple row is treated as "apple: none" for this gate — this function does
 * NOT gate blocked-Stripe payers or payers with no subscription at all
 * (record Section 4.6: "Blocked-Stripe-payer athlete creation stays
 * UNCHANGED in this arc" — an explicit non-goal). Stripe/comp payers are
 * never capped by this function regardless of athlete count, per the
 * invariant above.
 *
 * With the Apple catalog inactive by default (`isAppleCatalogActive()` false
 * — see `apple-product-catalog.ts`), this function is INERT: no Apple
 * product id maps to a ceiling, so `capacityForAppleProduct` always returns
 * `null` and every call resolves `{ allowed: true }`.
 *
 * @param service             Service-role Supabase client.
 * @param payerId             UUID of the payer's profile row.
 * @param currentAthleteCount The payer's athlete count BEFORE this add
 *                             (caller-supplied — this function performs no
 *                             athlete-count query itself, matching the
 *                             single-responsibility shape of the other
 *                             accessor functions in this file).
 */
export async function assertAthleteCapacity(
  service: ServiceClient,
  payerId: string,
  currentAthleteCount: number,
): Promise<AssertAthleteCapacityResult> {
  const ceiling = await getPayerCapacityCeiling(service, payerId);

  if (ceiling === null) {
    // No active Apple/Google subscription carrying capacity, or no ceiling
    // data for that provider's current product — fail open for adds.
    return { allowed: true };
  }

  if (currentAthleteCount >= ceiling) {
    return { allowed: false, reason: "capacity_reached" };
  }

  return { allowed: true };
}

// ---------------------------------------------------------------------------
// isStrictAppleCapacityUpgrade — D3 upgrade allowance for the duplicate-
// purchase guard (FV-586, KC decision D3)
// ---------------------------------------------------------------------------

/**
 * D3 (FV-586, KC decision 2026-09-17): Apple's server-side purchase pipeline
 * gives us no equivalent of Stripe's `trial_end: "now"` conversion call — the
 * ONLY mechanism to add athletes to an Apple-billed family mid-cycle is the
 * parent purchasing a higher-capacity product through Apple's OWN purchase
 * sheet, which is itself the "explicit confirmation" D3 requires (Apple, not
 * us, shows the price and charges the card). So for Apple — and Apple only —
 * the FV-581/584 duplicate-purchase guard in `beginApplePurchase`
 * (lib/actions/apple-subscription.ts) carves out a strict upgrade: a
 * currently-entitled Apple payer purchasing a product whose capacity ceiling
 * is STRICTLY GREATER than their current product's ceiling may mint a fresh
 * purchase token. "Currently-entitled" here resolves via `getActiveAppleProductId`
 * (Production, or Sandbox for allowlisted payers — record §4.9, FV-596), so a
 * non-allowlisted Sandbox row is invisible to this check (no current product
 * -> refused below) exactly as it is to every other Apple decision. Any
 * other purchase attempt by an Apple-entitled payer — the
 * same product (accidental re-tap), a lower/equal product (a downgrade —
 * that's the separate, gated seat-selection flow in `./seat-state.ts`, not a
 * purchase), or a product either side can't resolve a ceiling for — is
 * refused.
 *
 * FAIL-CLOSED (the OPPOSITE of `capacityForAppleProduct`'s fail-OPEN
 * default): a `null` ceiling on EITHER side — no active current product, or
 * either product id unresolvable via `getAppleProductCapacity()` (always the
 * case while the catalog is inactive, `isAppleCatalogActive()` false) —
 * refuses the upgrade. `capacityForAppleProduct`'s fail-open stance exists so
 * a config lag never blocks an athlete ADD for a real paying family; here the
 * asymmetric risk runs the other way — minting a purchase token we can't
 * prove is actually a capacity increase risks a same-or-lower "upgrade"
 * slipping past the duplicate-purchase guard. Refusing is always safe (the
 * payer's existing entitlement is untouched either way), and once the
 * catalog is activated (Open Item P2 config + `APPLE_CATALOG_ACTIVE=1`)
 * genuine upgrades work immediately with no code change.
 *
 * @param service            Service-role Supabase client.
 * @param payerId            UUID of the payer's profile row.
 * @param requestedProductId The Apple product id the payer is attempting to
 *                            purchase right now.
 */
export async function isStrictAppleCapacityUpgrade(
  service: ServiceClient,
  payerId: string,
  requestedProductId: string,
): Promise<boolean> {
  const currentProductId = await getActiveAppleProductId(service, payerId);
  if (!currentProductId) return false;

  const currentCeiling = capacityForAppleProduct(currentProductId);
  const requestedCeiling = capacityForAppleProduct(requestedProductId);
  if (currentCeiling === null || requestedCeiling === null) return false;

  return requestedCeiling > currentCeiling;
}
