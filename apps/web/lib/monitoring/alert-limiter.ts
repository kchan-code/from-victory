import "server-only";

import { createServiceClient } from "@/lib/supabase/service";

/**
 * Alert-email limiter (FV-790).
 *
 * notifyError asks this module before every email. One atomic Postgres call
 * (claim_ops_alert) decides, across all instances and restarts:
 *   - duplicate: the same label was already emailed inside the dedup window
 *   - capped:    the global per-UTC-day email cap is reached
 *   - send:      neither; the caller may email
 *
 * The key is the alert LABEL only (a static string). Context and message vary
 * per call and must never defeat dedup or reach the database.
 *
 * Never throws. If the store is unavailable (RPC error, throw, timeout,
 * unexpected value, no service client) the result is 'limiter_error' and the
 * caller falls back to the small per-instance allowance below, so a broken
 * limiter neither floods Resend nor silences alerting entirely.
 */

/** Same label is emailed at most once per this window. KC to ratify. */
export const ALERT_DEDUP_WINDOW_SECONDS = 3600;
/** Global cap on alert emails per UTC day. KC to ratify. */
export const ALERT_DAILY_CAP = 20;

export const ALERT_KEY_MAX_LENGTH = 200;
export const ALERT_LIMITER_TIMEOUT_MS = 3000;

/** Per-instance fallback allowance, used only when the limiter fails. */
export const FALLBACK_PER_LABEL_PER_HOUR = 1;
export const FALLBACK_TOTAL_PER_HOUR = 3;
const FALLBACK_WINDOW_MS = 60 * 60 * 1000;

export type AlertDecision = "send" | "duplicate" | "capped" | "limiter_error";

export function alertKey(label: string): string {
  return label.slice(0, ALERT_KEY_MAX_LENGTH);
}

export async function claimAlert(label: string): Promise<AlertDecision> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const supabase = createServiceClient();
    const timeout = new Promise<"timeout">((resolve) => {
      timer = setTimeout(() => resolve("timeout"), ALERT_LIMITER_TIMEOUT_MS);
    });
    const result = await Promise.race([
      supabase.rpc("claim_ops_alert", {
        p_key: alertKey(label),
        p_dedup_seconds: ALERT_DEDUP_WINDOW_SECONDS,
        p_daily_cap: ALERT_DAILY_CAP,
      }),
      timeout,
    ]);
    if (result === "timeout" || result.error) return "limiter_error";
    const data = result.data;
    if (data === "send" || data === "duplicate" || data === "capped") {
      return data;
    }
    return "limiter_error";
  } catch {
    return "limiter_error";
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * In-memory fallback: at most 1 email per label and 3 emails in total per hour
 * per instance. Pure apart from its own state; the clock is injected.
 */
export function createFallbackAllowance(now: () => number = Date.now) {
  const sent: { label: string; at: number }[] = [];
  return function allow(label: string): boolean {
    const t = now();
    let oldest = sent[0];
    while (oldest && t - oldest.at >= FALLBACK_WINDOW_MS) {
      sent.shift();
      oldest = sent[0];
    }
    const key = alertKey(label);
    if (sent.length >= FALLBACK_TOTAL_PER_HOUR) return false;
    if (sent.filter((s) => s.label === key).length >= FALLBACK_PER_LABEL_PER_HOUR) {
      return false;
    }
    sent.push({ label: key, at: t });
    return true;
  };
}

/** Process-wide instance used by notifyError. */
export const fallbackAllows = createFallbackAllowance();
