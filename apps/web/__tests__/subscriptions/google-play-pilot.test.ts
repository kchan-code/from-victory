/**
 * FV-669: account-only Google Play pilot. The payer-scoped gate, the
 * entitlement reads, purchase admission, the stall check and the reconcile
 * pass, each as a matrix:
 *   both flags unset | pilot on + allowlisted | pilot on + NOT allowlisted |
 *   pilot on + allowlist lookup error | global on (existing behavior).
 * Supabase is an in-memory fake; Google is never called.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));vi.mock("@/lib/subscriptions/google-play-auth", () => ({
  getPlayAccessToken: async () => "FAKE_ACCESS_TOKEN",
}));
vi.mock("@/lib/monitoring/deliver", () => ({ deliverInBackground: () => {} }));
vi.mock("@/lib/monitoring/notify", () => ({ notifyError: () => Promise.resolve() }));
vi.mock("@/lib/stripe/server", () => ({
  getStripe: () => ({ subscriptions: { retrieve: vi.fn(), list: vi.fn() } }),
}));
vi.mock("@/lib/subscriptions/apple-lifecycle", () => ({ reconcileAppleSubscription: vi.fn() }));

const processMock = vi.fn();
vi.mock("@/lib/subscriptions/google-play-rtdn", () => ({
  processGoogleNotification: (...a: unknown[]) => processMock(...a),
}));

type Row = Record<string, unknown>;
type Query = { table: string; eq: Array<[string, unknown]>; in: Array<[string, unknown[]]>; or?: string };

const PAYER = "bbbbbbbb-0000-4000-8000-000000000002";
const OTHER = "cccccccc-0000-4000-8000-000000000003";
const FUTURE = "2099-01-01T00:00:00.000Z";

let testers: Set<string>;
let testerError: boolean;
let testerThrows: boolean;
let subRows: Row[];
let queries: Query[];

function fakeService() {
  return {
    from: (table: string) => {
      const q: Query = { table, eq: [], in: [] };
      queries.push(q);
      const result = (): { data: unknown; error: unknown; count?: number } => {
        if (table === "google_license_testers") {
          if (testerThrows) throw new Error("exploded");
          if (testerError) return { data: null, error: { code: "XX000", message: "boom" } };
          const payer = q.eq.find(([c]) => c === "payer_id")?.[1];
          if (payer !== undefined) {
            return { data: testers.has(payer as string) ? { payer_id: payer } : null, error: null };
          }
          return { data: [...testers].map((p) => ({ payer_id: p })), error: null };
        }
        let rows = subRows;
        for (const [c, v] of q.eq) rows = rows.filter((r) => r[c] === v);
        for (const [c, v] of q.in) rows = rows.filter((r) => v.includes(r[c]));
        if (q.or) {
          // FV-801 scope filter: real rows, plus test rows of the listed payers.
          const m = /payer_id\.in\.\(([^)]*)\)/.exec(q.or);
          const ids = m ? m[1]!.split(",") : [];
          rows = rows.filter(
            (r) => r.is_test_purchase === false || (m !== null && r.is_test_purchase === true && ids.includes(r.payer_id as string)),
          );
        }
        return { data: rows, error: null, count: rows.length };
      };
      const api: Record<string, unknown> = {};
      const chain = () => api;
      api.select = chain;
      api.not = chain;
      api.lt = chain;
      api.lte = chain;
      api.gt = chain;
      api.order = chain;
      api.range = chain;
      api.eq = (c: string, v: unknown) => {
        q.eq.push([c, v]);
        return api;
      };
      api.or = (f: string) => {
        q.or = f;
        return api;
      };
      api.in = (c: string, v: unknown[]) => {
        q.in.push([c, v]);
        return api;
      };
      api.limit = async () => result();
      api.maybeSingle = async () => result();
      api.then = (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) =>
        Promise.resolve()
          .then(result)
          .then(res, rej);
      return api;
    },
  };
}

vi.mock("@/lib/supabase/service", () => ({ createServiceClient: () => fakeService() }));

import {
  isGooglePlayActiveForPayer,
  listAllowlistedPayerIds,
} from "@/lib/subscriptions/google-play-pilot";
import {
  isGooglePlayCatalogActive,
  isGooglePlayPilotActive,
} from "@/lib/subscriptions/google-product-catalog";
import {
  filterGoogleRowsForEntitlement,
  getGoogleCancelableSubscriptionsForPayer,
  getGoogleEntitlementSnapshotForPayer,
  hasEverHeldGoogleEntitlement,
} from "@/lib/subscriptions/google";
import { GoogleDbError, checkPurchaseAdmission } from "@/lib/subscriptions/google-play-sync";
import { parseSubscriptionPurchaseV2 } from "@/lib/subscriptions/google-play-api";
import { checkGooglePipelineStalls } from "@/lib/subscriptions/google-play-health";
import { reconcileGooglePass } from "@/lib/subscriptions/google-reconcile";
import { subscriptionV2Fixture, type FixtureOptions } from "../fixtures/google-play-fixtures";

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- reason: test double only
const service = () => fakeService() as any;
const subQueries = () => queries.filter((q) => q.table === "google_subscriptions");
const testerQueries = () => queries.filter((q) => q.table === "google_license_testers");

function purchase(o: FixtureOptions = {}) {
  const parsed = parseSubscriptionPurchaseV2(subscriptionV2Fixture(o));
  if (!parsed.ok) throw new Error("fixture did not parse");
  return parsed.purchase;
}

const activeRow = (over: Row = {}): Row => ({
  payer_id: PAYER,
  product_id: "family.1",
  purchase_token: "tok",
  status: "active",
  expires_at: FUTURE,
  is_test_purchase: true,
  acknowledged: true,
  ...over,
});

function flags(o: { global?: string; pilot?: string }) {
  if (o.global === undefined) delete process.env.GOOGLE_PLAY_CATALOG_ACTIVE;
  else process.env.GOOGLE_PLAY_CATALOG_ACTIVE = o.global;
  if (o.pilot === undefined) delete process.env.GOOGLE_PLAY_PILOT_ACTIVE;
  else process.env.GOOGLE_PLAY_PILOT_ACTIVE = o.pilot;
}

beforeEach(() => {
  testers = new Set();
  testerError = false;
  testerThrows = false;
  subRows = [];
  queries = [];
  processMock.mockReset();
  processMock.mockResolvedValue("applied");
  flags({});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "info").mockImplementation(() => {});
});
afterEach(() => {
  flags({});
  vi.restoreAllMocks();
});

// ---------------------------------------------------------------------------

describe("isGooglePlayPilotActive", () => {
  it("is on only for the exact string \"1\"", () => {
    for (const v of [undefined, "", "0", "true", "yes", " 1", "1 "]) {
      flags({ pilot: v });
      expect(isGooglePlayPilotActive()).toBe(false);
    }
    flags({ pilot: "1" });
    expect(isGooglePlayPilotActive()).toBe(true);
    // The pilot flag never turns the global flag on.
    expect(isGooglePlayCatalogActive()).toBe(false);
  });
});

describe("isGooglePlayActiveForPayer", () => {
  it("both flags unset: false, no lookup", async () => {
    testers.add(PAYER);
    expect(await isGooglePlayActiveForPayer(service(), PAYER)).toBe(false);
    expect(queries).toEqual([]);
  });

  it("global flag on: true for any payer, no lookup", async () => {
    flags({ global: "1" });
    expect(await isGooglePlayActiveForPayer(service(), OTHER)).toBe(true);
    expect(queries).toEqual([]);
  });

  it("pilot on + allowlisted: true; pilot on + not allowlisted: false", async () => {
    flags({ pilot: "1" });
    testers.add(PAYER);
    expect(await isGooglePlayActiveForPayer(service(), PAYER)).toBe(true);
    expect(await isGooglePlayActiveForPayer(service(), OTHER)).toBe(false);
  });

  it("pilot on: empty / missing payer id is false with no lookup", async () => {
    flags({ pilot: "1" });
    testers.add(PAYER);
    expect(await isGooglePlayActiveForPayer(service(), "")).toBe(false);
    expect(await isGooglePlayActiveForPayer(service(), null)).toBe(false);
    expect(await isGooglePlayActiveForPayer(service(), undefined)).toBe(false);
    expect(queries).toEqual([]);
  });

  it("pilot on: a database error or a thrown exception is false, never thrown", async () => {
    flags({ pilot: "1" });
    testers.add(PAYER);
    testerError = true;
    expect(await isGooglePlayActiveForPayer(service(), PAYER)).toBe(false);
    testerError = false;
    testerThrows = true;
    expect(await isGooglePlayActiveForPayer(service(), PAYER)).toBe(false);
  });
});

describe("listAllowlistedPayerIds", () => {
  it("returns ids, or null on error / throw", async () => {
    testers.add(PAYER);
    expect(await listAllowlistedPayerIds(service())).toEqual([PAYER]);
    testerError = true;
    expect(await listAllowlistedPayerIds(service())).toBeNull();
    testerError = false;
    testerThrows = true;
    expect(await listAllowlistedPayerIds(service())).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Entitlement reads
// ---------------------------------------------------------------------------

// FV-801 matrix: flags {both off, pilot only, public on} x row {real, test +
// allowlisted, test + not allowlisted}. Flags gate NEW purchases only: a real
// row always counts; a test row counts only for an allowlisted payer (with the
// public flag off the pilot flag must also be on, as before FV-801).
type Mode = "both off" | "pilot only" | "public on";
const MODES: Mode[] = ["both off", "pilot only", "public on"];
function setMode(mode: Mode) {
  flags(
    mode === "both off" ? {} : mode === "pilot only" ? { pilot: "1" } : { global: "1" },
  );
}
const REAL = () => activeRow({ purchase_token: "r", is_test_purchase: false });
const TEST = () => activeRow({ purchase_token: "t" });

describe("FV-801 matrix: entitlement snapshot", () => {
  it.each(MODES)("%s + REAL row: full access (real rows never depend on a flag)", async (mode) => {
    setMode(mode);
    subRows = [REAL()];
    const snap = await getGoogleEntitlementSnapshotForPayer(service(), PAYER);
    expect(snap).toMatchObject({ level: "full", activeProductId: "family.1", readError: false });
    expect(testerQueries()).toEqual([]);
  });

  it.each([
    ["both off", "blocked"],
    ["pilot only", "full"],
    ["public on", "full"],
  ] as const)("%s + TEST row + allowlisted -> %s", async (mode, level) => {
    setMode(mode);
    testers.add(PAYER);
    subRows = [TEST()];
    expect((await getGoogleEntitlementSnapshotForPayer(service(), PAYER)).level).toBe(level);
  });

  it.each(MODES)("%s + TEST row + NOT allowlisted: blocked", async (mode) => {
    setMode(mode);
    subRows = [TEST()];
    expect((await getGoogleEntitlementSnapshotForPayer(service(), PAYER)).level).toBe("blocked");
  });

  // FV-802: with a test row present and nothing else granting, an unreadable
  // allowlist is a read error (the duplicate-purchase guard reads `unknown`),
  // not "no Google subscription". Both off never looks up, so no error.
  it.each(["pilot only", "public on"] as const)("%s + TEST row + allowlist lookup error/throw: test dropped, read error (FV-802)", async (mode) => {
    setMode(mode);
    testers.add(PAYER);
    testerError = true;
    subRows = [TEST()];
    const snap = await getGoogleEntitlementSnapshotForPayer(service(), PAYER);
    expect(snap).toMatchObject({ level: "blocked", readError: true });
    testerError = false;
    testerThrows = true;
    expect((await getGoogleEntitlementSnapshotForPayer(service(), PAYER)).readError).toBe(true);
  });

  // FV-802: the pilot tester's usual state. An expired test row with a
  // readable allowlist is blocked but NOT a read error, so the duplicate-
  // purchase guard reads "not entitled" and a new purchase can begin.
  it.each(["pilot only", "public on"] as const)("%s + only an EXPIRED test row + allowlisted: blocked, not a read error", async (mode) => {
    setMode(mode);
    testers.add(PAYER);
    subRows = [activeRow({ purchase_token: "t", status: "expired", expires_at: "2020-01-01T00:00:00.000Z" })];
    expect(await getGoogleEntitlementSnapshotForPayer(service(), PAYER)).toMatchObject({
      level: "blocked",
      readError: false,
    });
  });

  it("both off + TEST row: no allowlist read, so never a read error", async () => {
    setMode("both off");
    testerError = true;
    subRows = [TEST()];
    expect(await getGoogleEntitlementSnapshotForPayer(service(), PAYER)).toMatchObject({
      level: "blocked",
      readError: false,
    });
    expect(testerQueries()).toEqual([]);
  });

  it.each(MODES)("%s + REAL + TEST row, allowlist unreadable: the real row still grants", async (mode) => {
    setMode(mode);
    testerError = true;
    subRows = [TEST(), REAL()];
    expect(await getGoogleEntitlementSnapshotForPayer(service(), PAYER)).toMatchObject({
      level: "full",
      readError: false,
    });
  });

  it("both off + no rows: one read, nothing else", async () => {
    expect((await getGoogleEntitlementSnapshotForPayer(service(), PAYER)).level).toBe("blocked");
    expect(testerQueries()).toEqual([]);
    expect(subQueries()).toHaveLength(1);
  });
});

describe("FV-801 matrix: cancel-on-deletion list", () => {
  it.each(MODES)("%s + REAL row: listed for cancellation", async (mode) => {
    setMode(mode);
    subRows = [REAL()];
    const res = await getGoogleCancelableSubscriptionsForPayer(service(), PAYER);
    expect(res).toMatchObject({ readError: false });
    expect(res.rows.map((r) => r.purchase_token)).toEqual(["r"]);
  });

  it.each([
    ["both off", []],
    ["pilot only", ["t"]],
    ["public on", ["t"]],
  ] as const)("%s + TEST row + allowlisted -> %j", async (mode, tokens) => {
    setMode(mode);
    testers.add(PAYER);
    subRows = [TEST()];
    const res = await getGoogleCancelableSubscriptionsForPayer(service(), PAYER);
    expect(res.rows.map((r) => r.purchase_token)).toEqual(tokens);
  });

  it.each(MODES)("%s + TEST row + NOT allowlisted: not listed, not a read error", async (mode) => {
    setMode(mode);
    subRows = [TEST()];
    expect(await getGoogleCancelableSubscriptionsForPayer(service(), PAYER)).toEqual({ rows: [], readError: false });
  });

  it.each(MODES)("%s + REAL + TEST row, lookup error: the real row is still listed", async (mode) => {
    setMode(mode);
    testerError = true;
    subRows = [TEST(), REAL()];
    const res = await getGoogleCancelableSubscriptionsForPayer(service(), PAYER);
    expect(res.readError).toBe(false);
    expect(res.rows.map((r) => r.purchase_token)).toEqual(["r"]);
  });
});

// FV-800: a TEST row counts only while its payer is allowlisted, in every mode.
describe("FV-800 test rows with the public flag ON: allowlisted | not allowlisted | lookup error", () => {
  const testRow = () => activeRow({ purchase_token: "t" });
  const realRow = () =>
    activeRow({ purchase_token: "r", is_test_purchase: false, product_id: "family.2" });

  type Setup = "allowlisted" | "not allowlisted" | "lookup error" | "lookup throws";
  function arrange(setup: Setup) {
    flags({ global: "1" });
    if (setup === "allowlisted") testers.add(PAYER);
    if (setup === "lookup error") {
      testers.add(PAYER);
      testerError = true;
    }
    if (setup === "lookup throws") testerThrows = true;
  }

  it.each([
    ["allowlisted", "full"],
    ["not allowlisted", "blocked"],
    ["lookup error", "blocked"],
    ["lookup throws", "blocked"],
  ] as const)("snapshot, only a test row, %s -> %s", async (setup, level) => {
    arrange(setup);
    subRows = [testRow()];
    const snap = await getGoogleEntitlementSnapshotForPayer(service(), PAYER);
    expect(snap.level).toBe(level);
    // FV-802: an unreadable allowlist with nothing else granting is a read error.
    expect(snap.readError).toBe(setup === "lookup error" || setup === "lookup throws");
    expect(snap.activeProductId).toBe(level === "full" ? "family.1" : null);
  });

  it.each(["allowlisted", "not allowlisted", "lookup error", "lookup throws"] as const)(
    "snapshot, real row + test row, %s: the real row always grants and is never a read error",
    async (setup) => {
      arrange(setup);
      subRows = [testRow(), realRow()];
      const snap = await getGoogleEntitlementSnapshotForPayer(service(), PAYER);
      expect(snap.level).toBe("full");
      expect(snap.readError).toBe(false);
      // Equal rank + expiry: first row wins; for a non-allowlisted payer the
      // test row is gone, so the real row is the one chosen.
      if (setup !== "allowlisted") expect(snap.activeProductId).toBe("family.2");
    },
  );

  it("snapshot, real row only: no allowlist read at all", async () => {
    arrange("lookup error");
    subRows = [realRow()];
    expect((await getGoogleEntitlementSnapshotForPayer(service(), PAYER)).level).toBe("full");
    expect(testerQueries()).toEqual([]);
  });

  it.each([
    ["allowlisted", ["t", "r"]],
    ["not allowlisted", ["r"]],
    ["lookup error", ["r"]],
    ["lookup throws", ["r"]],
  ] as const)("cancel list, test + real row, %s -> %j", async (setup, tokens) => {
    arrange(setup);
    subRows = [testRow(), realRow()];
    const res = await getGoogleCancelableSubscriptionsForPayer(service(), PAYER);
    expect(res.readError).toBe(false);
    expect(res.rows.map((r) => r.purchase_token)).toEqual(tokens);
  });

  it("cancel list, only a test row, lookup error: empty, not a read error", async () => {
    arrange("lookup error");
    subRows = [testRow()];
    expect(await getGoogleCancelableSubscriptionsForPayer(service(), PAYER)).toEqual({
      rows: [],
      readError: false,
    });
  });

  it("pilot flag only (public OFF): test rows follow the pilot allowlist; real rows now grant (FV-801)", async () => {
    flags({ pilot: "1" });
    testers.add(PAYER);
    subRows = [realRow()];
    expect((await getGoogleEntitlementSnapshotForPayer(service(), PAYER)).level).toBe("full");
    subRows = [testRow(), realRow()];
    const res = await getGoogleCancelableSubscriptionsForPayer(service(), PAYER);
    expect(res.rows.map((r) => r.purchase_token)).toEqual(["t", "r"]);
  });
});

describe("filterGoogleRowsForEntitlement (FV-800 shared row scope)", () => {
  const rows = [
    { id: "t", is_test_purchase: true },
    { id: "r", is_test_purchase: false },
  ];
  const ids = (xs: Array<{ id: string }>) => xs.map((x) => x.id);

  it("public ON + allowlisted keeps both; not allowlisted or error keeps real only", async () => {
    flags({ global: "1" });
    testers.add(PAYER);
    expect(ids(await filterGoogleRowsForEntitlement(service(), PAYER, rows))).toEqual(["t", "r"]);
    testers.clear();
    expect(ids(await filterGoogleRowsForEntitlement(service(), PAYER, rows))).toEqual(["r"]);
    testers.add(PAYER);
    testerError = true;
    expect(ids(await filterGoogleRowsForEntitlement(service(), PAYER, rows))).toEqual(["r"]);
  });

  it("public ON, no test rows: no allowlist read", async () => {
    flags({ global: "1" });
    await filterGoogleRowsForEntitlement(service(), PAYER, [rows[1]!]);
    expect(testerQueries()).toEqual([]);
  });

  it("public OFF: real rows always kept; test rows only via pilot flag + allowlist", async () => {
    flags({});
    testers.add(PAYER);
    expect(ids(await filterGoogleRowsForEntitlement(service(), PAYER, rows))).toEqual(["r"]);
    flags({ pilot: "1" });
    expect(ids(await filterGoogleRowsForEntitlement(service(), PAYER, rows))).toEqual(["t", "r"]);
    testers.clear();
    expect(ids(await filterGoogleRowsForEntitlement(service(), PAYER, rows))).toEqual(["r"]);
    flags({});
    expect(ids(await filterGoogleRowsForEntitlement(service(), PAYER, [rows[1]!]))).toEqual(["r"]);
  });

  it("public ON + a known allowlist answer: uses it and does not read the allowlist again", async () => {
    flags({ global: "1" });
    testers.add(PAYER);
    expect(ids(await filterGoogleRowsForEntitlement(service(), PAYER, rows, false))).toEqual(["r"]);
    testers.clear();
    expect(ids(await filterGoogleRowsForEntitlement(service(), PAYER, rows, true))).toEqual(["t", "r"]);
    expect(testerQueries()).toEqual([]);
  });

  it("the snapshot reports the allowlist answer it used, only when it looked one up", async () => {
    flags({ global: "1" });
    subRows = [activeRow({ is_test_purchase: true })];
    testers.add(PAYER);
    expect((await getGoogleEntitlementSnapshotForPayer(service(), PAYER)).testRowsAllowlisted).toBe(true);
    testers.clear();
    expect((await getGoogleEntitlementSnapshotForPayer(service(), PAYER)).testRowsAllowlisted).toBe(false);
    subRows = [activeRow({ is_test_purchase: false })];
    expect((await getGoogleEntitlementSnapshotForPayer(service(), PAYER)).testRowsAllowlisted).toBeUndefined();
  });
});

describe("FV-801 matrix: hasEverHeldGoogleEntitlement (trial history)", () => {
  it.each(MODES)("%s + REAL acknowledged row: true (not gated on active-for-payer)", async (mode) => {
    setMode(mode);
    subRows = [REAL()];
    expect(await hasEverHeldGoogleEntitlement(service(), PAYER)).toBe(true);
    expect(testerQueries()).toEqual([]);
  });

  it.each(MODES)("%s + TEST row only (allowlisted or not): false (a test row is never ever-held)", async (mode) => {
    setMode(mode);
    subRows = [TEST()];
    expect(await hasEverHeldGoogleEntitlement(service(), PAYER)).toBe(false);
    testers.add(PAYER);
    expect(await hasEverHeldGoogleEntitlement(service(), PAYER)).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Purchase admission
// ---------------------------------------------------------------------------

describe("checkPurchaseAdmission", () => {
  it("pilot (global off) + allowlisted + TEST purchase: admitted", async () => {
    flags({ pilot: "1" });
    testers.add(PAYER);
    expect(await checkPurchaseAdmission(service(), PAYER, purchase({ testPurchase: true }))).toBeNull();
  });

  it("pilot + allowlisted + REAL purchase: pilot_real_purchase_rejected", async () => {
    flags({ pilot: "1" });
    testers.add(PAYER);
    expect(await checkPurchaseAdmission(service(), PAYER, purchase())).toBe("pilot_real_purchase_rejected");
  });

  it("pilot + NOT allowlisted + TEST purchase: test_purchase_rejected", async () => {
    flags({ pilot: "1" });
    expect(await checkPurchaseAdmission(service(), PAYER, purchase({ testPurchase: true }))).toBe(
      "test_purchase_rejected",
    );
  });

  it("pilot + NOT allowlisted + REAL purchase: pilot_real_purchase_rejected", async () => {
    flags({ pilot: "1" });
    expect(await checkPurchaseAdmission(service(), PAYER, purchase())).toBe("pilot_real_purchase_rejected");
  });

  it("pilot + allowlist lookup error on a TEST purchase: throws (nothing admitted)", async () => {
    flags({ pilot: "1" });
    testers.add(PAYER);
    testerError = true;
    await expect(checkPurchaseAdmission(service(), PAYER, purchase({ testPurchase: true }))).rejects.toBeInstanceOf(
      GoogleDbError,
    );
  });

  it("unknown product is refused first, in either mode", async () => {
    flags({ pilot: "1" });
    testers.add(PAYER);
    expect(await checkPurchaseAdmission(service(), PAYER, purchase({ productId: "nope", testPurchase: true }))).toBe(
      "unknown_product",
    );
  });

  it("global flag on: existing rules (a real purchase is admitted for any payer; a test purchase needs the allowlist)", async () => {
    flags({ global: "1", pilot: "1" });
    expect(await checkPurchaseAdmission(service(), PAYER, purchase())).toBeNull();
    expect(await checkPurchaseAdmission(service(), PAYER, purchase({ testPurchase: true }))).toBe(
      "test_purchase_rejected",
    );
    testers.add(PAYER);
    expect(await checkPurchaseAdmission(service(), PAYER, purchase({ testPurchase: true }))).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Stall check (health) and reconcile pass
// ---------------------------------------------------------------------------

const NOW = new Date("2030-06-15T12:00:00.000Z");
const stalledRow = (over: Row = {}): Row =>
  activeRow({ expires_at: "2030-06-01T00:00:00.000Z", last_verified_at: null, ...over });

describe("checkGooglePipelineStalls", () => {
  it("both flags off + zero rows: 0, a single read, no allowlist read", async () => {
    expect(await checkGooglePipelineStalls({ now: () => NOW })).toBe(0);
    expect(testerQueries()).toEqual([]);
  });

  it("both flags off: counts REAL stalled rows only (test rows excluded)", async () => {
    testers.add(PAYER);
    subRows = [stalledRow({ is_test_purchase: false }), stalledRow()];
    expect(await checkGooglePipelineStalls({ now: () => NOW })).toBe(1);
    expect(testerQueries()).toEqual([]);
  });

  it("pilot + allowlisted: real rows plus allowlisted payers' TEST rows", async () => {
    flags({ pilot: "1" });
    testers.add(PAYER);
    subRows = [
      stalledRow(),
      stalledRow({ payer_id: OTHER }),
      stalledRow({ is_test_purchase: false }),
    ];
    expect(await checkGooglePipelineStalls({ now: () => NOW })).toBe(2);
  });

  it("pilot + empty allowlist: real rows only; lookup error: real rows still counted", async () => {
    flags({ pilot: "1" });
    subRows = [stalledRow(), stalledRow({ is_test_purchase: false })];
    expect(await checkGooglePipelineStalls({ now: () => NOW })).toBe(1);
    testerError = true;
    expect(await checkGooglePipelineStalls({ now: () => NOW })).toBe(1);
  });

  it("public on: real rows counted; a NON-allowlisted payer's test row is not (no false stall alert)", async () => {
    flags({ global: "1" });
    subRows = [stalledRow({ is_test_purchase: false }), stalledRow({ payer_id: OTHER })];
    expect(await checkGooglePipelineStalls({ now: () => NOW })).toBe(1);
  });

  it("public on + allowlisted payer's test row: still counted; allowlist failure drops test rows only", async () => {
    flags({ global: "1" });
    testers.add(PAYER);
    subRows = [stalledRow({ is_test_purchase: false }), stalledRow(), stalledRow({ payer_id: OTHER })];
    expect(await checkGooglePipelineStalls({ now: () => NOW })).toBe(2);
    testerError = true;
    expect(await checkGooglePipelineStalls({ now: () => NOW })).toBe(1);
  });
});

describe("reconcileGooglePass", () => {
  const dueRow = (over: Row = {}): Row =>
    activeRow({ id: "row-1", purchase_token: "tok-1", expires_at: "2030-06-15T18:00:00.000Z", ...over });
  const deadline = () => Date.now() + 60_000;

  it("both flags off + zero rows: no Play call, no allowlist read", async () => {
    const counts = await reconcileGooglePass(service(), deadline(), NOW);
    expect(counts.checked).toBe(0);
    expect(testerQueries()).toEqual([]);
    expect(processMock).not.toHaveBeenCalled();
  });

  it("both flags off: REAL rows are reconciled; test rows are not", async () => {
    testers.add(PAYER);
    subRows = [dueRow({ is_test_purchase: false }), dueRow({ id: "row-2", purchase_token: "tok-2" })];
    const counts = await reconcileGooglePass(service(), deadline(), NOW);
    expect(counts.checked).toBe(1);
    expect(processMock.mock.calls[0]?.[0]).toEqual({ kind: "subscription", purchaseToken: "tok-1" });
  });

  it("pilot + allowlisted: real rows plus allowlisted payers' TEST rows are processed", async () => {
    flags({ pilot: "1" });
    testers.add(PAYER);
    subRows = [
      dueRow(),
      dueRow({ id: "row-2", purchase_token: "tok-2", payer_id: OTHER }),
      dueRow({ id: "row-3", purchase_token: "tok-3", is_test_purchase: false }),
    ];
    const counts = await reconcileGooglePass(service(), deadline(), NOW);
    expect(counts.checked).toBe(2);
    expect(processMock.mock.calls.map((c) => (c[0] as { purchaseToken: string }).purchaseToken).sort()).toEqual([
      "tok-1",
      "tok-3",
    ]);
  });

  it("pilot + NOT allowlisted (empty allowlist): test rows are not processed, real rows are", async () => {
    flags({ pilot: "1" });
    subRows = [dueRow(), dueRow({ id: "row-3", purchase_token: "tok-3", is_test_purchase: false })];
    const counts = await reconcileGooglePass(service(), deadline(), NOW);
    expect(counts.checked).toBe(1);
    expect(processMock.mock.calls[0]?.[0]).toEqual({ kind: "subscription", purchaseToken: "tok-3" });
  });

  it("pilot + allowlist lookup error: counted as a failure, but real rows are still processed", async () => {
    flags({ pilot: "1" });
    testers.add(PAYER);
    testerError = true;
    subRows = [dueRow(), dueRow({ id: "row-3", purchase_token: "tok-3", is_test_purchase: false })];
    const counts = await reconcileGooglePass(service(), deadline(), NOW);
    expect(counts.failed).toBe(1);
    expect(counts.checked).toBe(1);
    expect(processMock).toHaveBeenCalledTimes(1);
  });

  it("public on: real rows reconciled; a NON-allowlisted payer's test row is not selected, not counted missing", async () => {
    flags({ global: "1" });
    subRows = [dueRow({ is_test_purchase: false }), dueRow({ id: "row-2", purchase_token: "tok-2", payer_id: OTHER })];
    const counts = await reconcileGooglePass(service(), deadline(), NOW);
    expect(counts.checked).toBe(1);
    expect(counts.missing).toBe(0);
    expect(processMock.mock.calls[0]?.[0]).toEqual({ kind: "subscription", purchaseToken: "tok-1" });
  });

  it("public on + allowlisted payer's test row: still reconciled", async () => {
    flags({ global: "1" });
    testers.add(PAYER);
    subRows = [dueRow({ is_test_purchase: false }), dueRow({ id: "row-2", purchase_token: "tok-2" })];
    const counts = await reconcileGooglePass(service(), deadline(), NOW);
    expect(counts.checked).toBe(2);
  });

  it("public on + allowlist lookup error: failure counted, real rows still processed, test rows dropped", async () => {
    flags({ global: "1" });
    testers.add(PAYER);
    testerError = true;
    subRows = [dueRow({ is_test_purchase: false }), dueRow({ id: "row-2", purchase_token: "tok-2" })];
    const counts = await reconcileGooglePass(service(), deadline(), NOW);
    expect(counts.failed).toBe(1);
    expect(counts.checked).toBe(1);
  });
});
