/**
 * POST /api/internal/play-read-check (FV-804)
 *
 * Operator check: can THIS deployment READ a purchase from the Google Play
 * Developer API? play-auth-check proves the keyless token exchange; this
 * proves the Play permission too (a revoked permission otherwise looks like an
 * outage to the app, because 401/403 map to `unavailable` there).
 *
 * What it does: picks the newest stored google_subscriptions row itself
 * (while GOOGLE_PLAY_CATALOG_ACTIVE is off, test purchases only; with it on,
 * the newest row of any kind) and makes exactly one subscriptionsv2.get. No
 * request input selects a token; any body is ignored. No write, no acknowledge.
 *
 * Security:
 *   - CRON_SECRET Bearer token must match (constant-time compare), the same
 *     gate as play-auth-check. Missing secret config rejects (fail closed).
 *   - The answer is `{ ok, result }` with a fixed enum and nothing else. No
 *     token, row id, payer id, product id, or Google response is returned or
 *     logged. Log lines are fixed strings plus the enum.
 *   - NOT scheduled: no vercel.json cron entry. POST only.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

import { timingSafeEqual } from "node:crypto";

import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

import { readSubscriptionPurchaseV2 } from "@/lib/subscriptions/google-play-api";
import { isGooglePlayCatalogActive } from "@/lib/subscriptions/google-product-catalog";
import { createServiceClient } from "@/lib/supabase/service";

const NO_STORE = { "Cache-Control": "no-store" } as const;

type ReadCheckResult =
  | "read_ok"
  | "no_row"
  | "not_found"
  | "permission_denied"
  | "unavailable"
  | "unparseable";

function answer(result: ReadCheckResult) {
  const ok = result === "read_ok";
  if (ok) console.log(`[play-read-check] result=${result}`);
  else console.error(`[play-read-check] result=${result}`);
  return NextResponse.json(
    { ok, result },
    { status: ok ? 200 : 503, headers: NO_STORE },
  );
}

async function newestPurchaseToken(): Promise<string | null | "error"> {
  try {
    const service = createServiceClient();
    let query = service.from("google_subscriptions").select("purchase_token");
    if (!isGooglePlayCatalogActive()) query = query.eq("is_test_purchase", true);
    const { data, error } = await query
      .order("created_at", { ascending: false })
      .limit(1);
    if (error) return "error";
    return data?.[0]?.purchase_token ?? null;
  } catch {
    return "error";
  }
}

export async function POST(req: NextRequest) {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret) {
    console.error("[play-read-check] CRON_SECRET is not configured.");
    return NextResponse.json(
      { error: "Not configured." },
      { status: 500, headers: NO_STORE },
    );
  }

  const authBuf = Buffer.from(req.headers.get("authorization") ?? "", "utf8");
  const expectedBuf = Buffer.from(`Bearer ${cronSecret}`, "utf8");
  if (
    authBuf.length !== expectedBuf.length ||
    !timingSafeEqual(authBuf, expectedBuf)
  ) {
    return NextResponse.json(
      { error: "Unauthorized." },
      { status: 401, headers: NO_STORE },
    );
  }

  const token = await newestPurchaseToken();
  if (token === "error") return answer("unavailable");
  if (token === null) return answer("no_row");

  const read = await readSubscriptionPurchaseV2(token);
  if (read.ok) return answer("read_ok");
  switch (read.reason) {
    case "invalid_token":
      return answer("not_found");
    case "permission_denied":
      return answer("permission_denied");
    case "unparseable":
    case "unknown_state":
      return answer("unparseable");
    default:
      return answer("unavailable");
  }
}
