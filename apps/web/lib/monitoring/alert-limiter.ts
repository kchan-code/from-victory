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
 * Never throws. FAILS CLOSED: any RPC error, throw, timeout, missing service
 * client, or unexpected/ambiguous value returns 'limiter_error', and the
 * caller suppresses the email. There is no per-instance allowance.
 */

/** Same label is emailed at most once per this window. KC to ratify. */
export const ALERT_DEDUP_WINDOW_SECONDS = 3600;
/** Global cap on alert emails per UTC day. KC to ratify. */
export const ALERT_DAILY_CAP = 20;

export const ALERT_KEY_MAX_LENGTH = 200;
export const ALERT_LIMITER_TIMEOUT_MS = 3000;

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
