import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

vi.mock("server-only", () => ({}));

const { sendMock, rpcMock, getResendClientMock, createServiceClientMock } =
  vi.hoisted(() => ({
    sendMock: vi.fn(async (..._a: unknown[]) => ({ data: {}, error: null })),
    rpcMock: vi.fn(),
    getResendClientMock: vi.fn(),
    createServiceClientMock: vi.fn(),
  }));

vi.mock("@/lib/email/resend", () => ({
  getResendClient: () => getResendClientMock(),
}));
vi.mock("@/lib/supabase/service", () => ({
  createServiceClient: () => createServiceClientMock(),
}));

import {
  ALERT_DAILY_CAP,
  ALERT_DEDUP_WINDOW_SECONDS,
  ALERT_KEY_MAX_LENGTH,
} from "@/lib/monitoring/alert-limiter";

// Fresh module instance per test.
let notifyError: typeof import("@/lib/monitoring/notify").notifyError;

let warn: ReturnType<typeof vi.spyOn>;
let error: ReturnType<typeof vi.spyOn>;

beforeEach(async () => {
  vi.resetModules();
  ({ notifyError } = await import("@/lib/monitoring/notify"));
  sendMock.mockClear();
  rpcMock.mockReset();
  getResendClientMock.mockReset();
  createServiceClientMock.mockReset();
  getResendClientMock.mockReturnValue({ emails: { send: sendMock } });
  createServiceClientMock.mockReturnValue({ rpc: rpcMock });
  process.env.ALERT_EMAIL_TO = "ops@example.test";
  process.env.ALERT_EMAIL_FROM = "alerts@example.test";
  warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  error = vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

function answer(value: string) {
  return { data: value, error: null };
}

describe("notifyError limiter (FV-790)", () => {
  it("sends once and suppresses identical repeats with a sanitized log line", async () => {
    rpcMock
      .mockResolvedValueOnce(answer("send"))
      .mockResolvedValue(answer("duplicate"));
    for (let i = 0; i < 5; i++) {
      await notifyError("google-play webhook failed", "secret-msg", { id: "x" });
    }
    expect(sendMock).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledTimes(4);
    expect(warn).toHaveBeenCalledWith("[ops-alert] email suppressed", {
      reason: "duplicate",
      label: "google-play webhook failed",
    });
    expect(JSON.stringify(warn.mock.calls)).not.toContain("secret-msg");
  });

  it("a 50-wide concurrent burst sends exactly once", async () => {
    let first = true;
    rpcMock.mockImplementation(async () => {
      const v = first ? "send" : "duplicate";
      first = false;
      return answer(v);
    });
    await Promise.all(
      Array.from({ length: 50 }, () => notifyError("burst", "m")),
    );
    expect(sendMock).toHaveBeenCalledTimes(1);
  });

  it("does not send when the daily cap is reached and logs reason capped", async () => {
    rpcMock.mockResolvedValue(answer("capped"));
    await notifyError("cap-label", "m");
    expect(sendMock).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledWith("[ops-alert] email suppressed", {
      reason: "capped",
      label: "cap-label",
    });
  });

  it("keys on the label only, truncated, with the configured window and cap", async () => {
    rpcMock.mockResolvedValue(answer("send"));
    await notifyError("label-a", "m", { evt: "evt_1" });
    await notifyError("label-a", "m", { evt: "evt_2" });
    await notifyError("label-b", "m");
    await notifyError("x".repeat(500), "m");
    const keys = rpcMock.mock.calls.map((c) => (c[1] as { p_key: string }).p_key);
    expect(keys.slice(0, 3)).toEqual(["label-a", "label-a", "label-b"]);
    expect(keys[3]).toHaveLength(ALERT_KEY_MAX_LENGTH);
    expect(rpcMock.mock.calls[0]).toEqual([
      "claim_ops_alert",
      {
        p_key: "label-a",
        p_dedup_seconds: ALERT_DEDUP_WINDOW_SECONDS,
        p_daily_cap: ALERT_DAILY_CAP,
      },
    ]);
  });

  it("no-ops without calling the limiter when email env is missing", async () => {
    delete process.env.ALERT_EMAIL_TO;
    await notifyError("l", "m");
    getResendClientMock.mockReturnValue(null);
    process.env.ALERT_EMAIL_TO = "ops@example.test";
    await notifyError("l", "m");
    expect(rpcMock).not.toHaveBeenCalled();
    expect(sendMock).not.toHaveBeenCalled();
  });

  describe("store failure (fail closed)", () => {
    const modes: [string, () => void][] = [
      ["rpc error", () => rpcMock.mockResolvedValue({ data: null, error: { code: "XX" } })],
      ["rpc throw", () => rpcMock.mockRejectedValue(new Error("boom"))],
      ["no service client", () => createServiceClientMock.mockImplementation(() => { throw new Error("env"); })],
      ...[null, undefined, "", "SEND", "ok", { a: 1 }].map(
        (v): [string, () => void] => [
          `unexpected value ${JSON.stringify(v) ?? "undefined"}`,
          () => rpcMock.mockResolvedValue({ data: v, error: null }),
        ],
      ),
    ];

    it.each(modes)("%s: zero sends, never throws, sanitized logs", async (name, arrange) => {
      arrange();
      const l = `fail-${name}`;
      await expect(notifyError(l, "secret-msg", { k: "secret-ctx" })).resolves.toBeUndefined();
      await expect(notifyError(l, "secret-msg")).resolves.toBeUndefined();
      expect(sendMock).not.toHaveBeenCalled();
      expect(error).toHaveBeenCalledWith("[ops-alert] limiter unavailable");
      expect(warn).toHaveBeenCalledWith("[ops-alert] email suppressed", {
        reason: "limiter_error",
        label: l,
      });
      const logged = JSON.stringify([...warn.mock.calls, ...error.mock.calls]);
      expect(logged).not.toContain("secret");
    });

    it("a hung store times out: zero sends", async () => {
      vi.useFakeTimers();
      rpcMock.mockReturnValue(new Promise(() => {}));
      const p = notifyError("hang-label", "m");
      await vi.advanceTimersByTimeAsync(3500);
      await expect(p).resolves.toBeUndefined();
      expect(sendMock).not.toHaveBeenCalled();
      expect(error).toHaveBeenCalledWith("[ops-alert] limiter unavailable");
      expect(warn).toHaveBeenCalledWith("[ops-alert] email suppressed", {
        reason: "limiter_error",
        label: "hang-label",
      });
    });

    it("50 parallel calls with mixed labels and a failing limiter send nothing", async () => {
      rpcMock.mockRejectedValue(new Error("down"));
      await Promise.all(
        Array.from({ length: 50 }, (_, i) => notifyError(`mixed-${i % 7}`, "m")),
      );
      expect(sendMock).not.toHaveBeenCalled();
    });

    it("fresh instances/restarts never gain a per-process allowance", async () => {
      rpcMock.mockRejectedValue(new Error("down"));
      for (let i = 0; i < 25; i++) {
        vi.resetModules();
        const fresh = await import("@/lib/monitoring/notify");
        await fresh.notifyError(`restart-${i}`, "m");
      }
      expect(sendMock).not.toHaveBeenCalled();
    });
  });

  it("the limiter module exports no fallback allowance", async () => {
    const mod = (await import("@/lib/monitoring/alert-limiter")) as Record<string, unknown>;
    expect(mod.fallbackAllows).toBeUndefined();
    expect(mod.createFallbackAllowance).toBeUndefined();
  });
});
