/**
 * Unit tests for the athlete-capacity ceiling helpers (FV-570,
 * `apps/web/lib/subscriptions/apple-capacity.ts`), per
 * docs/fv210-ios-iap-decision-record.md Section 4.6.
 *
 * Covers:
 *   - APPLE_PRODUCT_CAPACITY shape pin (empty object, frozen)
 *   - AppleTierCeiling type range (1-5) — compile-time pin via assignment
 *   - capacityForAppleProduct: unknown product -> null + warns
 *   - payerCapacityCeiling: stripe/comp -> null invariant ("never capped")
 *   - assertAthleteCapacity: inert with the current empty map, for both an
 *     Apple payer and a non-Apple payer
 */

import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("server-only", () => ({}));

// getActiveAppleProductId stub — controls what assertAthleteCapacity sees as
// the payer's active Apple product id.
const getActiveAppleProductIdMock = vi.fn();
// FV-745: the capacity gate reads the error-visible Result accessor. By
// default it mirrors the plain mock (no read error, not lapsed); a test can
// override it to model a billing-retry row.
const getActiveAppleProductIdResultMock = vi.fn();
vi.mock("@/lib/subscriptions/apple", () => ({
  getActiveAppleProductId: (...args: unknown[]) =>
    getActiveAppleProductIdMock(...args),
  getActiveAppleProductIdResult: (...args: unknown[]) =>
    getActiveAppleProductIdResultMock(...args),
}));

const hasActiveCompGrantMock = vi.fn();
vi.mock("@/lib/subscriptions/grants", () => ({
  hasActiveCompGrant: (...args: unknown[]) => hasActiveCompGrantMock(...args),
}));

import {
  APPLE_PRODUCT_CAPACITY,
  capacityForAppleProduct,
  getAppleProductCapacity,
  payerCapacityCeiling,
  assertAthleteCapacity,
  getPayerCapacityCeiling,
  getCapacityAppleProductId,
  isStrictAppleCapacityUpgrade,
  type AppleTierCeiling,
} from "@/lib/subscriptions/apple-capacity";
import { APPLE_PRODUCT_CATALOG } from "@/lib/subscriptions/apple-product-catalog";

const PAYER_ID = "eeeeeeee-0000-4000-8000-000000000005";
const CATALOG_FLAG = "APPLE_CATALOG_ACTIVE";
const GOOGLE_CATALOG_FLAG = "GOOGLE_PLAY_CATALOG_ACTIVE";
const GOOGLE_PILOT_FLAG = "GOOGLE_PLAY_PILOT_ACTIVE";

beforeEach(() => {
  getActiveAppleProductIdMock.mockReset();
  getActiveAppleProductIdResultMock.mockReset();
  getActiveAppleProductIdResultMock.mockImplementation(async (...args: unknown[]) => ({
    productId: (await getActiveAppleProductIdMock(...args)) ?? null,
    readError: false,
  }));
  hasActiveCompGrantMock.mockReset();
  hasActiveCompGrantMock.mockResolvedValue(false);
  delete process.env[CATALOG_FLAG];
  delete process.env[GOOGLE_CATALOG_FLAG];
  delete process.env[GOOGLE_PILOT_FLAG];
});

// ---------------------------------------------------------------------------
// APPLE_PRODUCT_CAPACITY — shape pin
// ---------------------------------------------------------------------------

describe("APPLE_PRODUCT_CAPACITY", () => {
  it("is an object (Record<string, AppleTierCeiling>)", () => {
    expect(typeof APPLE_PRODUCT_CAPACITY).toBe("object");
    expect(APPLE_PRODUCT_CAPACITY).not.toBeNull();
  });

  it("starts empty — no Apple product ids are mapped yet (Open Item P2)", () => {
    expect(Object.keys(APPLE_PRODUCT_CAPACITY)).toHaveLength(0);
  });

  it("is frozen (Object.isFrozen) so it cannot be mutated at runtime", () => {
    expect(Object.isFrozen(APPLE_PRODUCT_CAPACITY)).toBe(true);
  });

  it("type-pins the ceiling range to 1-5 (compile-time; this assignment must typecheck)", () => {
    const values: AppleTierCeiling[] = [1, 2, 3, 4, 5];
    expect(values).toHaveLength(5);
    // @ts-expect-error — 6 is out of the 1-5 range, proving the type is pinned.
    const invalid: AppleTierCeiling = 6;
    expect(invalid).toBe(6);
  });
});

// ---------------------------------------------------------------------------
// capacityForAppleProduct
// ---------------------------------------------------------------------------

describe("capacityForAppleProduct", () => {
  it("returns null for an unknown product id (fail-open-for-adds)", () => {
    expect(capacityForAppleProduct("unmapped_product_id")).toBeNull();
  });

  it("warns when the product id is unknown", () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    capacityForAppleProduct("unmapped_product_id");
    expect(warnSpy).toHaveBeenCalledOnce();
    expect(warnSpy.mock.calls[0]?.[0]).toMatch(/unmapped_product_id/);
    warnSpy.mockRestore();
  });
});

// ---------------------------------------------------------------------------
// payerCapacityCeiling — provider invariant
// ---------------------------------------------------------------------------

describe("payerCapacityCeiling", () => {
  it("returns null for provider 'stripe' regardless of any productId noise (never capped)", () => {
    expect(
      payerCapacityCeiling({ provider: "stripe", productId: "anything" }),
    ).toBeNull();
  });

  it("returns null for provider 'comp' (never capped)", () => {
    expect(payerCapacityCeiling({ provider: "comp" })).toBeNull();
  });

  it("returns null for provider 'none'", () => {
    expect(payerCapacityCeiling({ provider: "none" })).toBeNull();
  });

  it("returns null for provider 'apple' with no product id supplied", () => {
    expect(payerCapacityCeiling({ provider: "apple" })).toBeNull();
  });

  it("returns null for provider 'apple' with an unmapped product id (empty map today)", () => {
    expect(
      payerCapacityCeiling({ provider: "apple", productId: "tier_1" }),
    ).toBeNull();
  });

  it("returns null for provider 'google' while the catalog is inactive", () => {
    expect(
      payerCapacityCeiling({ provider: "google", productId: "family.3" }),
    ).toBeNull();
  });

  it("returns Google capacity when the catalog flag is on", () => {
    process.env[GOOGLE_CATALOG_FLAG] = "1";
    expect(
      payerCapacityCeiling({ provider: "google", productId: "family.4" }),
    ).toBe(4);
  });
});

// ---------------------------------------------------------------------------
// assertAthleteCapacity — inert with the current empty map
// ---------------------------------------------------------------------------

// FV-801: the Google snapshot now always reads the payer's rows (real rows count
// in every mode), so a non-Apple payer's service double must answer that read.
const noGoogleRowsService = (extra: Record<string, unknown> = {}) =>
  ({
    ...extra,
    from: () => ({
      select: () => ({ eq: () => Promise.resolve({ data: [], error: null }) }),
    }),
  }) as never;

describe("assertAthleteCapacity", () => {
  it("allows the add when the payer has no active Apple subscription (non-Apple payer)", async () => {
    getActiveAppleProductIdMock.mockResolvedValue(null);
    const result = await assertAthleteCapacity(noGoogleRowsService(), PAYER_ID, 10);
    expect(result).toEqual({ allowed: true });
  });

  it("allows the add for an Apple payer too, since the capacity map is currently empty (inert)", async () => {
    getActiveAppleProductIdMock.mockResolvedValue("tier_3_placeholder");
    const result = await assertAthleteCapacity({} as never, PAYER_ID, 4);
    expect(result).toEqual({ allowed: true });
  });

  it("still allows even at a very high athlete count (no ceiling data to enforce)", async () => {
    getActiveAppleProductIdMock.mockResolvedValue("tier_5_placeholder");
    const result = await assertAthleteCapacity({} as never, PAYER_ID, 999);
    expect(result).toEqual({ allowed: true });
  });

  it("passes the service client and payerId through to getActiveAppleProductId", async () => {
    getActiveAppleProductIdMock.mockResolvedValue(null);
    const service = noGoogleRowsService({ marker: "service" });
    await assertAthleteCapacity(service, PAYER_ID, 0);
    expect(getActiveAppleProductIdMock).toHaveBeenCalledWith(service, PAYER_ID);
  });

  it("refuses adding a 6th athlete on Google family.5 tier", async () => {
    process.env[GOOGLE_CATALOG_FLAG] = "1";
    const service = {
      from: (table: string) => {
        if (table === "subscriptions") {
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: async () => ({ data: null, error: null }),
              }),
            }),
          };
        }
        if (table === "google_subscriptions") {
          return {
            select: () => ({
              eq: () => ({
                then: (
                  resolve: (
                    v: {
                      data: Array<{
                        product_id: string;
                        status: string;
                        expires_at: string;
                      }>;
                      error: null;
                    },
                  ) => void,
                ) =>
                  resolve({
                    data: [
                      {
                        product_id: "family.5",
                        status: "active",
                        expires_at: "2099-01-01T00:00:00.000Z",
                      },
                    ],
                    error: null,
                  }),
              }),
            }),
          };
        }
        throw new Error(`unexpected table: ${table}`);
      },
      // eslint-disable-next-line @typescript-eslint/no-explicit-any -- reason: test double only
    } as any;

    const result = await assertAthleteCapacity(service, PAYER_ID, 5);
    expect(result).toEqual({ allowed: false, reason: "capacity_reached" });
  });
});

// ---------------------------------------------------------------------------
// isStrictAppleCapacityUpgrade (FV-586, KC decision D3) — fail-closed with
// the current empty APPLE_PRODUCT_CAPACITY map. A true "real upgrade" case
// needs a populated map (Open Item P2, not yet decided) — the caller-facing
// allow/refuse behavior with real product ids is covered by the mocked unit
// tests in __tests__/actions/apple-subscription.test.ts.
// ---------------------------------------------------------------------------

describe("isStrictAppleCapacityUpgrade", () => {
  it("refuses (false) when the payer has no active Apple product", async () => {
    getActiveAppleProductIdMock.mockResolvedValue(null);
    const result = await isStrictAppleCapacityUpgrade(
      {} as never,
      PAYER_ID,
      "tier_5_athletes",
    );
    expect(result).toBe(false);
  });

  it("refuses (false) when both the current and requested product ids are unmapped (fail-closed, empty map today)", async () => {
    getActiveAppleProductIdMock.mockResolvedValue("tier_1_athlete");
    const result = await isStrictAppleCapacityUpgrade(
      {} as never,
      PAYER_ID,
      "tier_5_athletes",
    );
    expect(result).toBe(false);
  });

  it("refuses (false) requesting the SAME product id the payer already holds", async () => {
    getActiveAppleProductIdMock.mockResolvedValue("tier_1_athlete");
    const result = await isStrictAppleCapacityUpgrade(
      {} as never,
      PAYER_ID,
      "tier_1_athlete",
    );
    expect(result).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// FV-593 — catalog activation via APPLE_CATALOG_ACTIVE
// ---------------------------------------------------------------------------

function catalogProductId(capacity: AppleTierCeiling, interval: "month" | "year"): string {
  const entry = APPLE_PRODUCT_CATALOG.find(
    (e) => e.athleteCapacity === capacity && e.interval === interval,
  );
  if (!entry) throw new Error(`no catalog entry for capacity ${capacity}/${interval}`);
  return entry.productId;
}

describe("getAppleProductCapacity / capacityForAppleProduct — flag unset (default)", () => {
  it("getAppleProductCapacity() is an empty, frozen object", () => {
    const map = getAppleProductCapacity();
    expect(Object.keys(map)).toHaveLength(0);
    expect(Object.isFrozen(map)).toBe(true);
  });

  it("every catalog product id resolves to null", () => {
    for (const entry of APPLE_PRODUCT_CATALOG) {
      expect(capacityForAppleProduct(entry.productId)).toBeNull();
    }
  });

  it("assertAthleteCapacity stays { allowed: true } for a payer holding a real catalog product id, at any count", async () => {
    getActiveAppleProductIdMock.mockResolvedValue(catalogProductId(1, "month"));
    const result = await assertAthleteCapacity({} as never, PAYER_ID, 50);
    expect(result).toEqual({ allowed: true });
  });
});

describe("getAppleProductCapacity / capacityForAppleProduct — flag set to \"1\"", () => {
  beforeEach(() => {
    process.env[CATALOG_FLAG] = "1";
  });

  it("capacityForAppleProduct returns the catalog capacity for every catalog id", () => {
    for (const entry of APPLE_PRODUCT_CATALOG) {
      expect(capacityForAppleProduct(entry.productId)).toBe(entry.athleteCapacity);
    }
  });

  it("capacityForAppleProduct still returns null for an unknown id", () => {
    expect(capacityForAppleProduct("not.a.real.product")).toBeNull();
  });

  it("assertAthleteCapacity blocks at the ceiling and allows below it", async () => {
    const oneAthleteProduct = catalogProductId(1, "month");
    getActiveAppleProductIdMock.mockResolvedValue(oneAthleteProduct);

    const atCeiling = await assertAthleteCapacity({} as never, PAYER_ID, 1);
    expect(atCeiling).toEqual({ allowed: false, reason: "capacity_reached" });

    const belowCeiling = await assertAthleteCapacity({} as never, PAYER_ID, 0);
    expect(belowCeiling).toEqual({ allowed: true });
  });

  describe("isStrictAppleCapacityUpgrade semantics (D3)", () => {
    it("1 -> 2 athletes is an allowed upgrade", async () => {
      getActiveAppleProductIdMock.mockResolvedValue(catalogProductId(1, "month"));
      const result = await isStrictAppleCapacityUpgrade(
        {} as never,
        PAYER_ID,
        catalogProductId(2, "month"),
      );
      expect(result).toBe(true);
    });

    it("2 -> 1 athletes is refused (a downgrade, not an upgrade)", async () => {
      getActiveAppleProductIdMock.mockResolvedValue(catalogProductId(2, "month"));
      const result = await isStrictAppleCapacityUpgrade(
        {} as never,
        PAYER_ID,
        catalogProductId(1, "month"),
      );
      expect(result).toBe(false);
    });

    it("2 -> 2 athletes (e.g. monthly -> yearly crossgrade) is refused (not strictly greater)", async () => {
      getActiveAppleProductIdMock.mockResolvedValue(catalogProductId(2, "month"));
      const result = await isStrictAppleCapacityUpgrade(
        {} as never,
        PAYER_ID,
        catalogProductId(2, "year"),
      );
      expect(result).toBe(false);
    });
  });
});

// ---------------------------------------------------------------------------
// getCapacityAppleProductId — FV-745
// ---------------------------------------------------------------------------

describe("getCapacityAppleProductId (FV-745)", () => {
  type StripeRead = { data: { status: string } | null; error: { message: string } | null };

  function serviceWithStripe(result: StripeRead) {
    const maybeSingle = vi.fn(async () => result);
    const from = vi.fn(() => ({
      select: () => ({ eq: () => ({ maybeSingle }) }),
    }));
    return { service: { from } as never, from, maybeSingle };
  }

  const LAPSED = { productId: "apple.tier.two", readError: false, paymentLapsed: true };

  it("an access-granting Apple row is the ceiling, with no extra reads", async () => {
    getActiveAppleProductIdResultMock.mockResolvedValue({
      productId: "apple.tier.two",
      readError: false,
    });
    const { service, from } = serviceWithStripe({ data: { status: "active" }, error: null });
    expect(await getCapacityAppleProductId(service, PAYER_ID)).toBe("apple.tier.two");
    expect(hasActiveCompGrantMock).not.toHaveBeenCalled();
    expect(from).not.toHaveBeenCalled();
  });

  it("no Apple row, or an Apple read error, is uncapped", async () => {
    const { service } = serviceWithStripe({ data: null, error: null });
    getActiveAppleProductIdResultMock.mockResolvedValue({ productId: null, readError: false });
    expect(await getCapacityAppleProductId(service, PAYER_ID)).toBeNull();
    getActiveAppleProductIdResultMock.mockResolvedValue({ productId: null, readError: true });
    expect(await getCapacityAppleProductId(service, PAYER_ID)).toBeNull();
  });

  it("billing-retry Apple row ALONE keeps its ceiling (no Stripe row)", async () => {
    getActiveAppleProductIdResultMock.mockResolvedValue(LAPSED);
    const { service } = serviceWithStripe({ data: null, error: null });
    expect(await getCapacityAppleProductId(service, PAYER_ID)).toBe("apple.tier.two");
  });

  it.each(["canceled", "incomplete_expired"])(
    "billing-retry Apple row + a %s Stripe row keeps its ceiling (Stripe grants nothing)",
    async (status) => {
      getActiveAppleProductIdResultMock.mockResolvedValue(LAPSED);
      const { service } = serviceWithStripe({ data: { status }, error: null });
      expect(await getCapacityAppleProductId(service, PAYER_ID)).toBe("apple.tier.two");
    },
  );

  it.each(["active", "trialing", "past_due"])(
    "billing-retry Apple row + a %s Stripe subscription is NOT capped by Apple",
    async (status) => {
      getActiveAppleProductIdResultMock.mockResolvedValue(LAPSED);
      const { service } = serviceWithStripe({ data: { status }, error: null });
      expect(await getCapacityAppleProductId(service, PAYER_ID)).toBeNull();
    },
  );

  it("billing-retry Apple row + a comp grant is NOT capped by Apple", async () => {
    getActiveAppleProductIdResultMock.mockResolvedValue(LAPSED);
    hasActiveCompGrantMock.mockResolvedValue(true);
    const { service, from } = serviceWithStripe({ data: null, error: null });
    expect(await getCapacityAppleProductId(service, PAYER_ID)).toBeNull();
    expect(from).not.toHaveBeenCalled();
  });

  it("a Stripe read error while deciding fails OPEN (uncapped), never caps a paying family", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    getActiveAppleProductIdResultMock.mockResolvedValue(LAPSED);
    const { service } = serviceWithStripe({ data: null, error: { message: "timeout" } });
    expect(await getCapacityAppleProductId(service, PAYER_ID)).toBeNull();
    vi.restoreAllMocks();
  });

  it("assertAthleteCapacity does not refuse an add for a Stripe-paid family with a lapsed Apple row", async () => {
    process.env[CATALOG_FLAG] = "1";
    getActiveAppleProductIdResultMock.mockResolvedValue({
      ...LAPSED,
      productId: Object.keys(getAppleProductCapacity())[0] ?? "apple.tier.two",
    });
    const { service } = serviceWithStripe({ data: { status: "active" }, error: null });
    expect(await assertAthleteCapacity(service, PAYER_ID, 99)).toEqual({ allowed: true });
  });
});

// ---------------------------------------------------------------------------
// FV-794 — pilot payers get the same Google ceiling as public mode
// ---------------------------------------------------------------------------

function googleServiceDouble(opts: { allowlisted: boolean; isTestRow: boolean; realRow?: boolean }) {
  return {
    from: (table: string) => {
      if (table === "google_license_testers") {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: opts.allowlisted ? { payer_id: PAYER_ID } : null,
                error: null,
              }),
            }),
          }),
        };
      }
      if (table === "google_subscriptions") {
        // Mirrors the real filter: pilot mode adds .eq("is_test_purchase", true).
        const rows = opts.isTestRow
          ? [{ product_id: "family.1", status: "active", expires_at: "2099-01-01T00:00:00.000Z", is_test_purchase: opts.realRow !== true }]
          : [];
        const result = { data: rows, error: null };
        const q: { eq: () => typeof q; then: (r: (v: typeof result) => void) => void } = {
          eq: () => q,
          then: (resolve) => resolve(result),
        };
        return { select: () => q };
      }
      throw new Error(`unexpected table: ${table}`);
    },
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- reason: test double only
  } as any;
}

describe("assertAthleteCapacity — Google pilot (FV-794)", () => {
  it("pilot on + allowlisted payer on family.1: second athlete is refused", async () => {
    process.env[GOOGLE_PILOT_FLAG] = "1";
    const service = googleServiceDouble({ allowlisted: true, isTestRow: true });
    expect(await getPayerCapacityCeiling(service, PAYER_ID)).toBe(1);
    expect(await assertAthleteCapacity(service, PAYER_ID, 1)).toEqual({
      allowed: false,
      reason: "capacity_reached",
    });
  });

  it("pilot on + non-allowlisted payer: uncapped", async () => {
    process.env[GOOGLE_PILOT_FLAG] = "1";
    const service = googleServiceDouble({ allowlisted: false, isTestRow: true });
    expect(await getPayerCapacityCeiling(service, PAYER_ID)).toBeNull();
    expect(await assertAthleteCapacity(service, PAYER_ID, 3)).toEqual({ allowed: true });
  });

  it("public flag on + a test row of a non-allowlisted payer: uncapped, the row does not count (FV-800)", async () => {
    process.env[GOOGLE_CATALOG_FLAG] = "1";
    const service = googleServiceDouble({ allowlisted: false, isTestRow: true });
    expect(await getPayerCapacityCeiling(service, PAYER_ID)).toBeNull();
  });

  it("public flag on + a test row of an allowlisted payer: capped (FV-800)", async () => {
    process.env[GOOGLE_CATALOG_FLAG] = "1";
    const service = googleServiceDouble({ allowlisted: true, isTestRow: true });
    expect(await getPayerCapacityCeiling(service, PAYER_ID)).toBe(1);
  });

  it("public flag on: capped", async () => {
    process.env[GOOGLE_CATALOG_FLAG] = "1";
    const service = googleServiceDouble({ allowlisted: false, isTestRow: true, realRow: true });
    expect(await getPayerCapacityCeiling(service, PAYER_ID)).toBe(1);
    expect(await assertAthleteCapacity(service, PAYER_ID, 1)).toEqual({
      allowed: false,
      reason: "capacity_reached",
    });
  });

  it("both flags off: uncapped", async () => {
    const service = googleServiceDouble({ allowlisted: true, isTestRow: true });
    expect(await getPayerCapacityCeiling(service, PAYER_ID)).toBeNull();
    expect(await assertAthleteCapacity(service, PAYER_ID, 3)).toEqual({ allowed: true });
  });
});
