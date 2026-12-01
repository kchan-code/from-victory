import "server-only";

import { getResendClient } from "@/lib/email/resend";
import { claimAlert, fallbackAllows } from "@/lib/monitoring/alert-limiter";

/**
 * Fire-and-forget error alert via Resend.
 *
 * Sends an email to ALERT_EMAIL_TO when an infrastructure failure occurs
 * (webhook DB write, Stripe API error, safety event log failure, etc.).
 *
 * PII RULE (NON-NEGOTIABLE):
 *   - `label` and `message` must be static strings or contain only opaque
 *     infra identifiers (Stripe event types, Postgres error codes, boolean
 *     flags). NEVER pass user-supplied values, names, emails, birthdates,
 *     journal content, or safety detection categories.
 *   - `context` values follow the same rule — opaque identifiers only
 *     (cus_*, sub_*, evt_*, pg error codes, plan names). No minor data.
 *
 * No-ops silently when:
 *   - RESEND_API_KEY is not set
 *   - ALERT_EMAIL_FROM or ALERT_EMAIL_TO are not set
 *
 * Never throws — catches its own errors. Callers must wrap calls with
 * deliverInBackground() (lib/monitoring/deliver) so the send survives the
 * Vercel function freeze after the HTTP response is sent.
 */
export async function notifyError(
  label: string,
  message: string,
  context?: Record<string, string>,
): Promise<void> {
  const client = getResendClient();
  if (!client) return;

  const to = process.env.ALERT_EMAIL_TO;
  const from = process.env.ALERT_EMAIL_FROM;
  if (!to || !from) return;

  // FV-790: durable dedup (one email per label per hour) + global daily cap,
  // decided by one atomic Postgres call. Falls back to a tiny per-instance
  // allowance if the store is unavailable. Logs reason + label only.
  const decision = await claimAlert(label);
  if (decision === "limiter_error") {
    console.error("[ops-alert] limiter unavailable");
  }
  const allowed =
    decision === "send" ||
    (decision === "limiter_error" && fallbackAllows(label));
  if (!allowed) {
    console.warn("[ops-alert] email suppressed", {
      reason: decision,
      label: label.slice(0, 200),
    });
    return;
  }

  const env =
    process.env.VERCEL_ENV ?? process.env.NODE_ENV ?? "unknown";

  const contextLines = context
    ? Object.entries(context)
        .map(([k, v]) => `  ${k}: ${v}`)
        .join("\n")
    : "";

  const text = [
    `[From Victory Alert]`,
    ``,
    `Label:   ${label}`,
    `Error:   ${message}`,
    `Env:     ${env}`,
    contextLines ? `\nContext:\n${contextLines}` : "",
  ]
    .join("\n")
    .trim();

  const html = `<!doctype html>
<html><body style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;line-height:1.5;color:#111;max-width:600px">
  <h2 style="margin:0 0 16px 0;color:#c0392b">⚠ From Victory Alert</h2>
  <table style="border-collapse:collapse;width:100%">
    <tr><td style="padding:4px 12px 4px 0;width:80px"><strong>Label</strong></td><td>${escHtml(label)}</td></tr>
    <tr><td style="padding:4px 12px 4px 0"><strong>Error</strong></td><td style="font-family:monospace">${escHtml(message)}</td></tr>
    <tr><td style="padding:4px 12px 4px 0"><strong>Env</strong></td><td>${escHtml(env)}</td></tr>
    ${
      context
        ? Object.entries(context)
            .map(
              ([k, v]) =>
                `<tr><td style="padding:4px 12px 4px 0">${escHtml(k)}</td><td style="font-family:monospace">${escHtml(v)}</td></tr>`,
            )
            .join("\n    ")
        : ""
    }
  </table>
</body></html>`;

  try {
    await client.emails.send({
      from,
      to,
      subject: `[FV Alert] ${label}`,
      text,
      html,
    });
  } catch {
    // Intentionally silent. notifyError must never throw or block callers.
  }
}

function escHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
