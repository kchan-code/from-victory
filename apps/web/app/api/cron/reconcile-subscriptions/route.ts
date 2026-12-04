/**
 * Cron route: GET/POST /api/cron/reconcile-subscriptions (FV-709)
 *
 * Access is driven by webhook-written rows, and nothing repaired a row when a
 * webhook was missed. This daily job re-reads provider truth and re-applies it
 * through the same write paths the webhooks use:
 *   - Stripe: every `subscriptions` row with a stripe_subscription_id and a
 *     non-terminal status is retrieved from Stripe; if status / price / period
 *     end / cancel flag differ, the row is updated (watermark semantics are
 *     documented on reconcileStripeRow in lib/subscriptions/reconcile.ts).
 *     A Stripe `resource_missing` is counted and alerted, never guessed.
 *   - Apple: Production rows in a live status (subscribed / in_grace_period /
 *     in_billing_retry) that are expired or expire within 24h are reconciled
 *     first; then recently-expired rows (status=expired within the last 7
 *     days) fill any remaining cap. Sandbox and revoked rows are never
 *     reconciled.
 *
 * Bounded work: at most 100 Stripe rows and 100 Apple rows per run, a 40s
 * wall-clock budget (maxDuration 60), Stripe calls in groups of 4, Apple
 * sequential, per-row try/catch. Rows beyond the cap rotate daily so none is
 * starved; they are reported as `deferred`. Re-running is idempotent.
 *
 *   - Google Play (only when GOOGLE_PLAY_CATALOG_ACTIVE is "1"; otherwise
 *     nothing below runs and the response is `{ stripe, apple, appleProbe }`): rows that can
 *     still change and expire within 24h (or lapsed <= 30 days ago) are re-read
 *     from Google and written through the webhook's own path
 *     (lib/subscriptions/google-reconcile.ts, cap 100). Then the notification
 *     pipeline stall check (google-play-health.ts, FV-662) runs and alerts a
 *     COUNT when granting rows sit past expiry unverified. A Google failure
 *     never affects the Stripe/Apple passes.
 *
 * Out of scope (do not add here): athlete-quantity drift vs
 * parent_athlete_links (deferred to FV-284).
 *
 * Security: CRON_SECRET Bearer token, constant-time compare, fail closed when
 * unset — identical to the other cron routes. Service-role client.
 *
 * Privacy: the alert email and JSON response carry COUNTS ONLY — no emails,
 * names, customer ids or athlete data.
 *
 * Schedule: see vercel.json (daily 04:30 UTC).
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

import { timingSafeEqual } from "node:crypto";

import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

import { deliverInBackground } from "@/lib/monitoring/deliver";
import { notifyError } from "@/lib/monitoring/notify";
import { createServiceClient } from "@/lib/supabase/service";
import {
  probeAppleCredentials,
  reconcileApplePass,
  reconcileStripePass,
  TIME_BUDGET_MS,
  type AppleProbe,
  type PassCounts,
} from "@/lib/subscriptions/reconcile";
import {
  isGooglePlayCatalogActive,
  isGooglePlayPilotActive,
} from "@/lib/subscriptions/google-product-catalog";

const FAILED_PASS: PassCounts = {
  checked: 0,
  corrected: 0,
  failed: 1,
  missing: 0,
  raced: 0,
  deferred: 0,
};

async function handleCronRequest(req: NextRequest) {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret) {
    console.error(
      "[cron/reconcile-subscriptions] CRON_SECRET is not configured. " +
        "Set this env var to protect the cron route.",
    );
    return NextResponse.json(
      { error: "Cron secret not configured." },
      { status: 500 },
    );
  }

  const authHeader = req.headers.get("authorization");
  const expectedToken = `Bearer ${cronSecret}`;
  const authBuf = Buffer.from(authHeader ?? "", "utf8");
  const expectedBuf = Buffer.from(expectedToken, "utf8");
  const authorized =
    authBuf.length === expectedBuf.length && timingSafeEqual(authBuf, expectedBuf);
  if (!authorized) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  const service = createServiceClient();
  const deadlineMs = Date.now() + TIME_BUDGET_MS;

  // A pass that throws (e.g. row listing failed) must not abort the other.
  let stripe: PassCounts;
  try {
    stripe = await reconcileStripePass(service, deadlineMs);
  } catch {
    console.error("[cron/reconcile-subscriptions] stripe pass failed");
    stripe = FAILED_PASS;
  }
  let apple: PassCounts;
  try {
    apple = await reconcileApplePass(service, deadlineMs);
  } catch {
    console.error("[cron/reconcile-subscriptions] apple pass failed");
    apple = FAILED_PASS;
  }

  // FV-798: with no rows checked the Apple credentials were never exercised;
  // make one read-only call so a broken key surfaces. Skipped if the pass
  // itself threw (its failure is already counted and alerted).
  const appleProbe: AppleProbe =
    apple.checked === 0 && apple.failed === 0
      ? await probeAppleCredentials(service, deadlineMs)
      : "skipped";

  // Google Play (FV-662/663): entirely skipped (no module load, no API call, no
  // DB access, no alert) unless the server flag is on. Runs after Stripe and
  // Apple and is fully isolated: nothing it does can change their results.
  let google: PassCounts | undefined;
  let googleStalled: number | null | undefined;
  // FV-669: with only the pilot flag on, the pass and the stall check are
  // restricted to allowlisted payers' test rows inside those modules.
  if (isGooglePlayCatalogActive() || isGooglePlayPilotActive()) {
    try {
      const { reconcileGooglePass } = await import("@/lib/subscriptions/google-reconcile");
      google = await reconcileGooglePass(service, deadlineMs);
    } catch {
      console.error("[cron/reconcile-subscriptions] google pass failed");
      google = FAILED_PASS;
    }
    // After the pass, so rows it just re-verified are not reported as stalled.
    // Alerts for stalls (count only) come from the check itself.
    try {
      const { checkGooglePipelineStalls } = await import("@/lib/subscriptions/google-play-health");
      googleStalled = await checkGooglePipelineStalls();
    } catch {
      console.error("[cron/reconcile-subscriptions] google stall check failed");
      googleStalled = null;
    }
  }

  const dirty = (google ? [stripe, apple, google] : [stripe, apple]).some(
    // `deferred` counts too: rows the run could not reach (cap or time
    // budget) must be visible, or a run that did nothing would look clean.
    (p) => p.corrected > 0 || p.failed > 0 || p.missing > 0 || p.deferred > 0,
  );
  if (dirty || appleProbe === "failed") {
    const fmt = (p: PassCounts) =>
      `checked=${p.checked} corrected=${p.corrected} failed=${p.failed} missing=${p.missing} raced=${p.raced} deferred=${p.deferred}`;
    deliverInBackground(
      notifyError(
        "[cron/reconcile-subscriptions] drift or failures found",
        "Subscription reconcile run completed with corrections, failures or unreached rows.",
        {
          stripe: fmt(stripe),
          apple: fmt(apple),
          appleProbe,
          ...(google ? { google: fmt(google) } : {}),
        },
      ),
    );
  }

  console.info(
    `[cron/reconcile-subscriptions] done — stripe(${JSON.stringify(stripe)}) apple(${JSON.stringify(apple)}) appleProbe(${appleProbe})` +
      (google ? ` google(${JSON.stringify(google)}) googleStalled(${String(googleStalled)})` : ""),
  );

  return NextResponse.json(
    google
      ? { stripe, apple, appleProbe, google, googleStalled: googleStalled ?? null }
      : { stripe, apple, appleProbe },
  );
}

// Vercel Cron invokes with GET; POST kept for manual ops triggering.
export async function GET(req: NextRequest) {
  return handleCronRequest(req);
}

export async function POST(req: NextRequest) {
  return handleCronRequest(req);
}
