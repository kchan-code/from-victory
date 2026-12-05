/**
 * Tests for app/api/internal/play-read-check/route.ts (FV-804).
 *
 * Pins the secret gate, the enum-only answer, row selection, exactly one
 * Google read, and that no token or id reaches the response or the logs.
 */

import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import type { NextRequest } from "next/server";

vi.mock("server-only", () => ({}));

const { getPlayAccessTokenMock, fromMock, eqMock, orderMock, limitMock, selectMock, fetchMock } =
  vi.hoisted(() => ({
    getPlayAccessTokenMock: vi.fn(),
    fromMock: vi.fn(),
    eqMock: vi.fn(),
    orderMock: vi.fn(),
    limitMock: vi.fn(),
    selectMock: vi.fn(),
    fetchMock: vi.fn(),
  }));

vi.mock("@/lib/subscriptions/google-play-auth", () => ({
  getPlayAccessToken: () => getPlayAccessTokenMock(),
}));

vi.mock("@/lib/supabase/service", () => ({
  createServiceClient: () => ({ from: fromMock }),
}));

import * as route from "@/app/api/internal/play-read-check/route";

const SECRET = "test-cron-secret-value";
const ACCESS = "ya29.fake-access-token-must-not-leak";
const PURCHASE_TOKEN = "purchase-token-must-not-leak-abc123";

const GOOD_BODY = {
  subscriptionState: "SUBSCRIPTION_STATE_ACTIVE",
  lineItems: [
    {
      productId: "prod-id-must-not-leak",
      expiryTime: "2099-01-01T00:00:00Z",
      offerDetails: { basePlanId: "monthly" },
      autoRenewingPlan: { autoRenewEnabled: true },
    },
  ],
};

function request(authorization?: string, body?: string): NextRequest {
  const headers = new Headers();
  if (authorization !== undefined) headers.set("authorization", authorization);
  return new Request("https://example.test/api/internal/play-read-check", {
    method: "POST",
    headers,
    body,
  }) as unknown as NextRequest;
}

let logSpy: ReturnType<typeof vi.spyOn>;
let errorSpy: ReturnType<typeof vi.spyOn>;

function logged(): string {
  return JSON.stringify([...logSpy.mock.calls, ...errorSpy.mock.calls]);
}

function respond(status: number, body: unknown = {}) {
  fetchMock.mockResolvedValue(new Response(JSON.stringify(body), { status }));
}

beforeEach(() => {
  process.env.CRON_SECRET = SECRET;
  delete process.env.GOOGLE_PLAY_CATALOG_ACTIVE;
  getPlayAccessTokenMock.mockReset().mockResolvedValue(ACCESS);
  fetchMock.mockReset();
  respond(200, GOOD_BODY);
  vi.stubGlobal("fetch", fetchMock);

  limitMock.mockReset().mockResolvedValue({
    data: [{ purchase_token: PURCHASE_TOKEN }],
    error: null,
  });
  const chain: Record<string, unknown> = {};
  orderMock.mockReset().mockReturnValue({ limit: limitMock });
  eqMock.mockReset().mockReturnValue({ order: orderMock });
  selectMock.mockReset().mockReturnValue({ eq: eqMock, order: orderMock });
  fromMock.mockReset().mockReturnValue({ select: selectMock, ...chain });

  logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
  errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  delete process.env.CRON_SECRET;
  delete process.env.GOOGLE_PLAY_CATALOG_ACTIVE;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("authorization", () => {
  it("rejects with 500 and does nothing when CRON_SECRET is not set", async () => {
    delete process.env.CRON_SECRET;
    const res = await route.POST(request(`Bearer ${SECRET}`));
    expect(res.status).toBe(500);
    expect(fromMock).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    ["no header", undefined],
    ["wrong secret, same length", `Bearer ${"x".repeat(SECRET.length)}`],
    ["wrong secret, different length", "Bearer nope"],
    ["secret without the Bearer prefix", SECRET],
    ["lowercase scheme", `bearer ${SECRET}`],
  ])("rejects with 401, no DB read, no Google call: %s", async (_n, header) => {
    const res = await route.POST(request(header));
    expect(res.status).toBe(401);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual({ error: "Unauthorized." });
    expect(fromMock).not.toHaveBeenCalled();
    expect(getPlayAccessTokenMock).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("results", () => {
  async function run() {
    const res = await route.POST(request(`Bearer ${SECRET}`));
    return { res, text: await res.text() };
  }

  it("no row -> no_row, no Google call", async () => {
    limitMock.mockResolvedValue({ data: [], error: null });
    const { res, text } = await run();
    expect(res.status).toBe(503);
    expect(JSON.parse(text)).toEqual({ ok: false, result: "no_row" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("200 parseable -> read_ok", async () => {
    const { res, text } = await run();
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(JSON.parse(text)).toEqual({ ok: true, result: "read_ok" });
  });

  it.each([404, 410])("%i -> not_found", async (status) => {
    respond(status);
    const { text } = await run();
    expect(JSON.parse(text)).toEqual({ ok: false, result: "not_found" });
  });

  it.each([401, 403])("%i -> permission_denied", async (status) => {
    respond(status);
    const { text } = await run();
    expect(JSON.parse(text)).toEqual({ ok: false, result: "permission_denied" });
  });

  it("5xx -> unavailable", async () => {
    respond(503);
    const { text } = await run();
    expect(JSON.parse(text)).toEqual({ ok: false, result: "unavailable" });
  });

  it("network error -> unavailable", async () => {
    fetchMock.mockRejectedValue(new Error("boom"));
    const { text } = await run();
    expect(JSON.parse(text)).toEqual({ ok: false, result: "unavailable" });
  });

  it("DB error -> unavailable, no Google call", async () => {
    limitMock.mockResolvedValue({ data: null, error: { message: "x" } });
    const { text } = await run();
    expect(JSON.parse(text)).toEqual({ ok: false, result: "unavailable" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("unparseable body -> unparseable", async () => {
    respond(200, { nonsense: true });
    const { text } = await run();
    expect(JSON.parse(text)).toEqual({ ok: false, result: "unparseable" });
  });
});

describe("selection, safety and side effects", () => {
  it("public flag off considers test rows only", async () => {
    await route.POST(request(`Bearer ${SECRET}`));
    expect(fromMock).toHaveBeenCalledWith("google_subscriptions");
    expect(eqMock).toHaveBeenCalledWith("is_test_purchase", true);
    expect(orderMock).toHaveBeenCalledWith("created_at", { ascending: false });
    expect(limitMock).toHaveBeenCalledWith(1);
  });

  it("public flag on takes the newest row of any kind", async () => {
    process.env.GOOGLE_PLAY_CATALOG_ACTIVE = "1";
    await route.POST(request(`Bearer ${SECRET}`));
    expect(eqMock).not.toHaveBeenCalled();
    expect(orderMock).toHaveBeenCalledWith("created_at", { ascending: false });
  });

  it("makes exactly one Google call, a GET, and ignores the request body", async () => {
    await route.POST(
      request(`Bearer ${SECRET}`, JSON.stringify({ purchase_token: "attacker-token" })),
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(String(url)).toContain(PURCHASE_TOKEN);
    expect(String(url)).not.toContain("attacker-token");
    expect(String(url)).not.toContain(":acknowledge");
    expect(init.method).toBe("GET");
  });

  it("no write: only select is used on the table", () => {
    const src = readFileSync(
      path.resolve(__dirname, "../../app/api/internal/play-read-check/route.ts"),
      "utf8",
    );
    expect(src).not.toMatch(/\.(insert|update|upsert|delete|rpc)\(/);
    expect(src).not.toContain("acknowledgeSubscriptionPurchase");
    expect(src).not.toContain("acknowledgeWithRetry");
  });

  it.each([
    ["read_ok", 200],
    ["not_found", 404],
    ["permission_denied", 403],
    ["unavailable", 500],
  ])("response and logs carry no token or id: %s", async (_n, status) => {
    respond(status, status === 200 ? GOOD_BODY : { error: "prod-id-must-not-leak" });
    const res = await route.POST(request(`Bearer ${SECRET}`));
    const text = await res.text();
    for (const leak of [PURCHASE_TOKEN, ACCESS, SECRET, "prod-id-must-not-leak"]) {
      expect(text).not.toContain(leak);
      expect(logged()).not.toContain(leak);
    }
    expect(Object.keys(JSON.parse(text)).sort()).toEqual(["ok", "result"]);
  });

  it("exports POST only and is not scheduled in vercel.json", () => {
    expect(Object.keys(route).sort()).toEqual(["POST", "dynamic", "runtime"]);
    const vercel = readFileSync(path.resolve(__dirname, "../../../../vercel.json"), "utf8");
    expect(vercel).not.toContain("play-read-check");
  });
});
