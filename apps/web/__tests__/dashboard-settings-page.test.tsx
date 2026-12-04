/**
 * @vitest-environment jsdom
 *
 * RTL tests for /dashboard/settings — native-shell billing suppression
 * (Google Play "no in-app purchase" compliance, entry-point-router follow-up
 * to FV-478).
 *
 * Scoped to the two Stripe-adjacent surfaces on this page:
 *   1. The "Manage subscription" BillingPortalButton (has-subscription
 *      branch) — replaced by a neutral, non-tappable notice in-shell.
 *   2. The "Choose a plan" → /subscribe link (no-subscription branch) —
 *      dropped for plain text in-shell, same treatment as the dashboard CTA
 *      (app/dashboard/page.tsx).
 *
 * Also covers FV-578 (record §4.4): the Apple-manage-path precedence branch
 * — an Apple-entitled ios-iap payer sees a price-free Apple status + in-app
 * manage link INSTEAD of the Stripe status/manage block, even when a Stripe
 * row also exists (Apple precedence). Discriminator is
 * `getDisplayedAppleProductIdResult()` from `@/lib/subscriptions/apple`
 * (FV-595 — switched from `getActiveAppleProductIdResult`; the mocked shape
 * is identical), mocked below.
 *
 * Also covers FV-580: when the Apple status read itself fails (`readError:
 * true`), the page must never render the false "No active subscription /
 * Choose a plan" — it renders a neutral "try again" status UNLESS a Stripe
 * row exists, in which case the Stripe branch still renders (a genuine
 * Stripe subscriber must not see a spurious error card just because the
 * unrelated Apple read failed).
 *
 * Follows the async-server-component render pattern from
 * __tests__/subscribe-page.test.tsx and the react-dom useFormState shim from
 * __tests__/athlete-settings-page.test.tsx.
 */

import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";

vi.mock("server-only", () => ({}));

// Test-env shim — BillingPortalButton, SendResetLinkButton, and DigestToggle
// all call useFormState / useFormStatus; these tests only assert on rendered
// markup and never actually submit.
vi.mock("react-dom", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react-dom")>();
  const React = await import("react");
  return {
    ...actual,
    useFormState: (_action: unknown, initialState: unknown) =>
      React.useState(initialState),
    useFormStatus: () => ({ pending: false }),
  };
});

const {
  requireParentMock,
  shellCapabilityMock,
  getUserMock,
  maybeSingleMock,
  googleFilterMock,
  googleRowsMock,
  subscribeEntitlementStateMock,
  googleSnapshotMock,
  getDisplayedAppleProductIdResultMock,
} = vi.hoisted(() => ({
  requireParentMock: vi.fn(),
  // Google Play "no in-app purchase" compliance + FV-572/577 capability.
  // Defaults to null (ordinary web/PWA request) — individual tests override
  // per case with "legacy-native" | "ios-iap" | null.
  shellCapabilityMock: vi.fn(() => null as "legacy-native" | "ios-iap" | "android-play" | null),
  getUserMock: vi.fn(async () => ({ data: { user: { email: "kim@example.com" } } })),
  maybeSingleMock: vi.fn(),
  googleFilterMock: vi.fn(async (_service: unknown, _payerId: string, rows: unknown[]) => rows),
  googleRowsMock: vi.fn(
    async (): Promise<{ data: Array<Record<string, unknown>>; error: { message: string } | null }> => ({
      data: [],
      error: null,
    }),
  ),
  subscribeEntitlementStateMock: vi.fn(
    async (): Promise<{
      status: "entitled" | "not_entitled" | "unknown";
      provider: "google" | "stripe" | "apple" | "comp" | null;
    }> => ({ status: "not_entitled", provider: null }),
  ),
  googleSnapshotMock: vi.fn(
    async (): Promise<{
      level: string;
      latestEnd: null;
      activeProductId: string;
      readError: boolean;
      testRowsAllowlisted?: boolean;
    }> => ({
      level: "full",
      latestEnd: null,
      activeProductId: "family.1",
      readError: false,
    }),
  ),
  // FV-578/FV-580 — the centralized `apple_subscriptions` accessor. Defaults
  // to "no active Apple entitlement, read succeeded"; individual tests
  // override per case, including the FV-580 `readError: true` case.
  getDisplayedAppleProductIdResultMock: vi.fn(
    async () =>
      ({ productId: null, readError: false }) as {
        productId: string | null;
        readError: boolean;
      },
  ),
}));

vi.mock("@/lib/auth/guards", () => ({
  requireParent: requireParentMock,
}));

vi.mock("@/lib/native-shell", () => ({
  getRequestShellCapability: shellCapabilityMock,
}));
vi.mock("@/lib/subscriptions/subscribe-guard", () => ({
  getSubscribeEntitlementState: subscribeEntitlementStateMock,
}));
vi.mock("@/lib/subscriptions/google", () => ({
  getGoogleEntitlementSnapshotForPayer: googleSnapshotMock,
  filterGoogleRowsForEntitlement: googleFilterMock,
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: () => ({
    auth: { getUser: getUserMock },
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: maybeSingleMock,
        }),
      }),
    }),
  }),
}));

// FV-578/FV-580 — the page never issues a raw `apple_subscriptions` query
// itself; it calls the ONE centralized service-role accessor. Mocking the
// whole module keeps this test file from needing real Supabase env/
// service-role wiring for a status read.
vi.mock("@/lib/supabase/service", () => ({
  createServiceClient: () => ({
    from: (table: string) => {
      if (table === "google_subscriptions") {
        return {
          select: () => ({
            eq: googleRowsMock,
          }),
        };
      }
      return {
        select: () => ({
          eq: async () => ({ data: [], error: null }),
        }),
      };
    },
  }),
}));

vi.mock("@/lib/subscriptions/apple", () => ({
  getDisplayedAppleProductIdResult: getDisplayedAppleProductIdResultMock,
}));
vi.mock("@/components/subscribe/GooglePlaySubscribeSection", () => ({
  GooglePlaySubscribeSection: ({
    mode,
    manageState,
    entitledElsewhereProvider,
  }: {
    mode: string;
    manageState?: { trial: boolean; statusLabel: string; canceled?: boolean } | undefined;
    entitledElsewhereProvider?: string | undefined;
  }) => (
    <div
      data-testid="google-play-section-stub"
      data-mode={mode}
      data-trial={String(manageState?.trial ?? null)}
      data-status-label={String(manageState?.statusLabel ?? null)}
      data-canceled={String(manageState?.canceled ?? null)}
      data-provider={String(entitledElsewhereProvider ?? null)}
    >
      {mode === "entitled_elsewhere"
        ? entitledElsewhereProvider === "stripe"
          ? "You're subscribed on the web. Manage your plan from a browser at fromvictoryapp.com."
          : "You're subscribed through the App Store. Manage it on your iPhone."
        : null}
    </div>
  ),
}));

vi.mock("@/lib/actions/digest-preferences", () => ({
  getDigestOptOut: vi.fn(async () => false),
  setDigestOptOut: vi.fn(),
}));

vi.mock("@/lib/actions/account-settings", () => ({
  sendOwnPasswordReset: vi.fn(),
}));

import DashboardSettingsPage from "@/app/dashboard/settings/page";

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  // clearAllMocks keeps mockReturnValue overrides — restore defaults so
  // test order never matters.
  shellCapabilityMock.mockReturnValue(null);
  getUserMock.mockResolvedValue({ data: { user: { email: "kim@example.com" } } });
  subscribeEntitlementStateMock.mockResolvedValue({
    status: "not_entitled",
    provider: null,
  });
  googleRowsMock.mockResolvedValue({ data: [], error: null });
  googleSnapshotMock.mockResolvedValue({
    level: "full",
    latestEnd: null,
    activeProductId: "family.1",
    readError: false,
  });
  delete process.env.GOOGLE_PLAY_CATALOG_ACTIVE;
  getDisplayedAppleProductIdResultMock.mockResolvedValue({
    productId: null,
    readError: false,
  });
});

async function renderPage() {
  requireParentMock.mockResolvedValue({
    userId: "parent-1",
    profile: { id: "parent-1", role: "parent", first_name: "Kim" },
  });
  const jsx = await DashboardSettingsPage();
  return render(jsx);
}

describe("/dashboard/settings — Billing Portal shell-capability suppression", () => {
  it("athlete sessions are blocked by requireParent before settings purchase controls can render", async () => {
    requireParentMock.mockRejectedValueOnce(new Error("redirect:/athlete"));
    await expect(DashboardSettingsPage()).rejects.toThrow("redirect:/athlete");
  });

  it("renders the real BillingPortalButton when capability is null (web)", async () => {
    shellCapabilityMock.mockReturnValue(null);
    maybeSingleMock.mockResolvedValue({
      data: {
        status: "active",
        price_id: "price_test",
        current_period_end: "2026-09-01T00:00:00Z",
        cancel_at_period_end: false,
      },
      error: null,
    });

    await renderPage();

    expect(screen.getByTestId("billing-portal-btn")).toBeInTheDocument();
    expect(
      screen.queryByTestId("billing-portal-native-shell-notice"),
    ).not.toBeInTheDocument();
  });

  it("replaces BillingPortalButton with a neutral, non-tappable notice when capability is 'legacy-native'", async () => {
    shellCapabilityMock.mockReturnValue("legacy-native");
    maybeSingleMock.mockResolvedValue({
      data: {
        status: "active",
        price_id: "price_test",
        current_period_end: "2026-09-01T00:00:00Z",
        cancel_at_period_end: false,
      },
      error: null,
    });

    await renderPage();

    expect(screen.queryByTestId("billing-portal-btn")).not.toBeInTheDocument();
    const notice = screen.getByTestId("billing-portal-native-shell-notice");
    expect(notice).toBeInTheDocument();
    expect(notice).toHaveTextContent(
      "Manage your From Victory subscription from a web browser at fromvictoryapp.com.",
    );
  });
});

describe("/dashboard/settings — FV-492 no user-visible Stripe/portal wording in-shell", () => {
  it("renders no visible 'Stripe' or 'portal' text in-shell (active subscription), keeping the browser notice", async () => {
    shellCapabilityMock.mockReturnValue("legacy-native");
    maybeSingleMock.mockResolvedValue({
      data: {
        status: "active",
        price_id: "price_test",
        current_period_end: "2026-09-01T00:00:00Z",
        cancel_at_period_end: false,
      },
      error: null,
    });

    const { container } = await renderPage();

    // User-visible text only — data-testid attributes are allowed to say
    // "portal", the rendered copy is not.
    const visibleText = container.textContent ?? "";
    expect(visibleText).not.toMatch(/stripe/i);
    expect(visibleText).not.toMatch(/portal/i);
    expect(
      screen.getByTestId("billing-portal-native-shell-notice"),
    ).toHaveTextContent(
      "Manage your From Victory subscription from a web browser at fromvictoryapp.com.",
    );
  });

  it("renders no visible 'Stripe' or 'portal' text in-shell with no subscription row", async () => {
    shellCapabilityMock.mockReturnValue("legacy-native");
    maybeSingleMock.mockResolvedValue({ data: null, error: null });

    const { container } = await renderPage();

    expect(container.textContent ?? "").not.toMatch(/stripe|portal/i);
  });
});

describe("/dashboard/settings — 'Choose a plan' shell-capability gating (no subscription row, FV-572/577)", () => {
  it("shows 'No active subscription.' + a 'Choose a plan' link to /subscribe when capability is null (web)", async () => {
    shellCapabilityMock.mockReturnValue(null);
    maybeSingleMock.mockResolvedValue({ data: null, error: null });

    await renderPage();

    expect(screen.getByTestId("no-subscription")).toHaveTextContent(
      "No active subscription.",
    );
    const link = screen.getByRole("link", { name: "Choose a plan" });
    expect(link).toHaveAttribute("href", "/subscribe");
  });

  it("drops the 'Choose a plan' link and shows browser-subscribe copy when capability is 'legacy-native'", async () => {
    shellCapabilityMock.mockReturnValue("legacy-native");
    maybeSingleMock.mockResolvedValue({ data: null, error: null });

    await renderPage();

    expect(
      screen.queryByRole("link", { name: "Choose a plan" }),
    ).not.toBeInTheDocument();
    expect(screen.getByTestId("no-subscription")).toHaveTextContent(
      "Subscribe to From Victory from a web browser at fromvictoryapp.com.",
    );
  });

  it("keeps the price-free 'Choose a plan' link to /subscribe when capability is 'ios-iap' (FV-577)", async () => {
    shellCapabilityMock.mockReturnValue("ios-iap");
    maybeSingleMock.mockResolvedValue({ data: null, error: null });

    const { container } = await renderPage();

    expect(screen.getByTestId("no-subscription")).toHaveTextContent(
      "No active subscription.",
    );
    const link = screen.getByRole("link", { name: "Choose a plan" });
    expect(link).toHaveAttribute("href", "/subscribe");
    expect(container.textContent ?? "").not.toMatch(/web browser/i);
    expect(container.textContent ?? "").not.toMatch(/\$/);
  });
});

describe("/dashboard/settings — FV-578 Apple manage-path precedence (record §4.4)", () => {
  it("shows the Apple manage entry (price-free, accurate status) when ios-iap and Apple-entitled with no Stripe row", async () => {
    shellCapabilityMock.mockReturnValue("ios-iap");
    getDisplayedAppleProductIdResultMock.mockResolvedValue({
      productId: "com.fromvictoryapp.app.plan1",
      readError: false,
    });
    maybeSingleMock.mockResolvedValue({ data: null, error: null });

    const { container } = await renderPage();

    const link = screen.getByTestId("settings-apple-manage");
    expect(link).toHaveAttribute("href", "/subscribe");
    expect(link).toHaveTextContent("Manage subscription");
    expect(screen.getByTestId("subscription-status")).toHaveTextContent("Active");
    expect(container.textContent ?? "").toMatch(/App Store/);
    expect(container.textContent ?? "").not.toMatch(/web browser/i);
    expect(container.textContent ?? "").not.toMatch(/\$/);
    expect(
      screen.queryByRole("link", { name: "Choose a plan" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByTestId("billing-portal-native-shell-notice"),
    ).not.toBeInTheDocument();
  });

  it("FV-595: an allowlisted payer's subscribed Sandbox row shows the Active branch (getDisplayedAppleProductIdResult agrees with the entitlement gate)", async () => {
    shellCapabilityMock.mockReturnValue("ios-iap");
    // The page never sees allowlist/environment detail directly — it trusts
    // whatever `getDisplayedAppleProductIdResult` returns. This pins that an
    // allowlisted Sandbox tester's productId flows straight through to the
    // same Active UI a real Production subscriber sees.
    getDisplayedAppleProductIdResultMock.mockResolvedValue({
      productId: "com.fromvictoryapp.app.plan1",
      readError: false,
    });
    maybeSingleMock.mockResolvedValue({ data: null, error: null });

    await renderPage();

    expect(screen.getByTestId("settings-apple-manage")).toBeInTheDocument();
    expect(screen.getByTestId("subscription-status")).toHaveTextContent("Active");
  });

  it("Apple precedence: shows the Apple manage entry even when a Stripe subscription row ALSO exists (dual-provider)", async () => {
    shellCapabilityMock.mockReturnValue("ios-iap");
    getDisplayedAppleProductIdResultMock.mockResolvedValue({
      productId: "com.fromvictoryapp.app.plan1",
      readError: false,
    });
    maybeSingleMock.mockResolvedValue({
      data: {
        status: "active",
        price_id: "price_test",
        current_period_end: "2026-09-01T00:00:00Z",
        cancel_at_period_end: false,
      },
      error: null,
    });

    await renderPage();

    expect(screen.getByTestId("settings-apple-manage")).toBeInTheDocument();
    expect(
      screen.queryByTestId("billing-portal-native-shell-notice"),
    ).not.toBeInTheDocument();
    // The Stripe "Renews"/"Access ends" date row belongs only to the Stripe
    // branch — it must not leak into the Apple-precedence branch.
    expect(screen.queryByTestId("subscription-period-end")).not.toBeInTheDocument();
  });

  it("ios-iap + Stripe-only (no Apple entitlement): unchanged browser notice, no Apple manage link", async () => {
    shellCapabilityMock.mockReturnValue("ios-iap");
    getDisplayedAppleProductIdResultMock.mockResolvedValue({
      productId: null,
      readError: false,
    });
    maybeSingleMock.mockResolvedValue({
      data: {
        status: "active",
        price_id: "price_test",
        current_period_end: "2026-09-01T00:00:00Z",
        cancel_at_period_end: false,
      },
      error: null,
    });

    await renderPage();

    expect(screen.queryByTestId("settings-apple-manage")).not.toBeInTheDocument();
    expect(
      screen.getByTestId("billing-portal-native-shell-notice"),
    ).toBeInTheDocument();
  });

  it("ios-iap + no subscription at all: unchanged FV-577 'Choose a plan' entry", async () => {
    shellCapabilityMock.mockReturnValue("ios-iap");
    getDisplayedAppleProductIdResultMock.mockResolvedValue({
      productId: null,
      readError: false,
    });
    maybeSingleMock.mockResolvedValue({ data: null, error: null });

    await renderPage();

    expect(screen.queryByTestId("settings-apple-manage")).not.toBeInTheDocument();
    const link = screen.getByRole("link", { name: "Choose a plan" });
    expect(link).toHaveAttribute("href", "/subscribe");
  });

  it("legacy-native + Apple-entitled: unchanged legacy-native suppression, no in-app Apple link, no Apple read issued", async () => {
    shellCapabilityMock.mockReturnValue("legacy-native");
    maybeSingleMock.mockResolvedValue({ data: null, error: null });

    await renderPage();

    // The new branch is scoped to `iosIap` only — legacy-native must never
    // even issue the service-role Apple read.
    expect(getDisplayedAppleProductIdResultMock).not.toHaveBeenCalled();
    expect(screen.queryByTestId("settings-apple-manage")).not.toBeInTheDocument();
    expect(screen.getByTestId("no-subscription")).toHaveTextContent(
      "Subscribe to From Victory from a web browser at fromvictoryapp.com.",
    );
  });

  it("web (capability null): unchanged, no Apple read issued and no Apple manage link", async () => {
    shellCapabilityMock.mockReturnValue(null);
    maybeSingleMock.mockResolvedValue({ data: null, error: null });

    await renderPage();

    expect(getDisplayedAppleProductIdResultMock).not.toHaveBeenCalled();
    expect(screen.queryByTestId("settings-apple-manage")).not.toBeInTheDocument();
    expect(screen.getByTestId("no-subscription")).toHaveTextContent(
      "No active subscription.",
    );
  });
});

describe("/dashboard/settings — FV-580 Apple status read-error visibility", () => {
  it("shows a neutral 'try again' status when ios-iap, the Apple read fails, and there is NO Stripe row (the FV-580 false-negative case)", async () => {
    shellCapabilityMock.mockReturnValue("ios-iap");
    getDisplayedAppleProductIdResultMock.mockResolvedValue({
      productId: null,
      readError: true,
    });
    maybeSingleMock.mockResolvedValue({ data: null, error: null });

    const { container } = await renderPage();

    const notice = screen.getByTestId("subscription-status-unavailable");
    expect(notice).toBeInTheDocument();
    expect(notice).toHaveAttribute("role", "status");
    expect(notice).toHaveTextContent(
      "We couldn’t load your subscription status. Please try again.",
    );

    const visibleText = container.textContent ?? "";
    expect(visibleText).not.toMatch(/no active subscription/i);
    expect(visibleText).not.toMatch(/choose a plan/i);
    expect(visibleText).not.toMatch(/\$/);
    expect(
      screen.queryByRole("link", { name: "Choose a plan" }),
    ).not.toBeInTheDocument();
    expect(screen.queryByTestId("settings-apple-manage")).not.toBeInTheDocument();
    expect(screen.queryByTestId("no-subscription")).not.toBeInTheDocument();
  });

  it("prefers the Stripe branch over the neutral status when the Apple read fails but a Stripe row EXISTS (precedence pin)", async () => {
    shellCapabilityMock.mockReturnValue("ios-iap");
    getDisplayedAppleProductIdResultMock.mockResolvedValue({
      productId: null,
      readError: true,
    });
    maybeSingleMock.mockResolvedValue({
      data: {
        status: "active",
        price_id: "price_test",
        current_period_end: "2026-09-01T00:00:00Z",
        cancel_at_period_end: false,
      },
      error: null,
    });

    await renderPage();

    expect(
      screen.queryByTestId("subscription-status-unavailable"),
    ).not.toBeInTheDocument();
    expect(screen.getByTestId("subscription-status")).toHaveTextContent("Active");
    expect(screen.getByTestId("subscription-period-end")).toBeInTheDocument();
  });

  it("ios-iap + Apple active (readError false) still shows the Apple manage branch, not the neutral status", async () => {
    shellCapabilityMock.mockReturnValue("ios-iap");
    getDisplayedAppleProductIdResultMock.mockResolvedValue({
      productId: "com.fromvictoryapp.app.plan1",
      readError: false,
    });
    maybeSingleMock.mockResolvedValue({ data: null, error: null });

    await renderPage();

    expect(screen.getByTestId("settings-apple-manage")).toBeInTheDocument();
    expect(
      screen.queryByTestId("subscription-status-unavailable"),
    ).not.toBeInTheDocument();
  });

  it("legacy-native shell never consults the Apple read, so it can never show the neutral status", async () => {
    shellCapabilityMock.mockReturnValue("legacy-native");
    maybeSingleMock.mockResolvedValue({ data: null, error: null });

    await renderPage();

    expect(getDisplayedAppleProductIdResultMock).not.toHaveBeenCalled();
    expect(
      screen.queryByTestId("subscription-status-unavailable"),
    ).not.toBeInTheDocument();
  });

  it("web (capability null) never consults the Apple read, so it can never show the neutral status", async () => {
    shellCapabilityMock.mockReturnValue(null);
    maybeSingleMock.mockResolvedValue({ data: null, error: null });

    await renderPage();

    expect(getDisplayedAppleProductIdResultMock).not.toHaveBeenCalled();
    expect(
      screen.queryByTestId("subscription-status-unavailable"),
    ).not.toBeInTheDocument();
  });
});

// ---------------------------------------------------------------------------
// FV-623: the Stripe date row must never call an ended subscription a renewal.
// Reproduces the FV-619 Android staging observation (row 23c): an immediate
// sandbox cancel left status=canceled, cancel_at_period_end=false and the OLD
// (still-future) current_period_end on the row, and the page read
// "Canceled · RENEWS November 16, 2026".
// ---------------------------------------------------------------------------

function stripeRow(
  status: string,
  cancelAtPeriodEnd: boolean,
  currentPeriodEnd = "2026-11-16T17:06:54Z",
) {
  maybeSingleMock.mockResolvedValue({
    data: {
      status,
      price_id: "price_test",
      current_period_end: currentPeriodEnd,
      cancel_at_period_end: cancelAtPeriodEnd,
    },
    error: null,
  });
}

describe("/dashboard/settings — FV-623 ended-subscription date row", () => {
  it("immediately canceled (cancel_at_period_end=false, future period end): no 'Renews', no stale date", async () => {
    stripeRow("canceled", false);

    await renderPage();

    expect(screen.getByTestId("subscription-status")).toHaveTextContent("Canceled");
    expect(screen.queryByTestId("subscription-period-end")).not.toBeInTheDocument();
    expect(screen.queryByText("Renews")).not.toBeInTheDocument();
    expect(screen.queryByText("November 16, 2026")).not.toBeInTheDocument();
  });

  it("same immediately-canceled row inside the Android legacy-native shell (the observed FV-619 case)", async () => {
    shellCapabilityMock.mockReturnValue("legacy-native");
    stripeRow("canceled", false);

    await renderPage();

    expect(screen.getByTestId("subscription-status")).toHaveTextContent("Canceled");
    expect(screen.queryByTestId("subscription-period-end")).not.toBeInTheDocument();
    expect(screen.queryByText("Renews")).not.toBeInTheDocument();
    // Unchanged in-shell manage notice; still no Stripe-bound control.
    expect(
      screen.getByTestId("billing-portal-native-shell-notice"),
    ).toBeInTheDocument();
    expect(screen.queryByTestId("billing-portal-btn")).not.toBeInTheDocument();
  });

  it("a scheduled cancel that has since lapsed (status=canceled, cancel_at_period_end still true): no 'Access ends … continues' claim", async () => {
    stripeRow("canceled", true, "2026-10-01T00:00:00Z");

    await renderPage();

    expect(screen.queryByTestId("subscription-period-end")).not.toBeInTheDocument();
    expect(screen.queryByText("Access ends")).not.toBeInTheDocument();
    expect(
      screen.queryByText("Your access continues until this date."),
    ).not.toBeInTheDocument();
  });

  it("incomplete_expired (never started) shows no renewal date either", async () => {
    stripeRow("incomplete_expired", false);

    await renderPage();

    expect(screen.queryByTestId("subscription-period-end")).not.toBeInTheDocument();
    expect(screen.queryByText("Renews")).not.toBeInTheDocument();
  });

  it("preserved: trialing still reads 'Renews <date>' (trial converts on that date)", async () => {
    stripeRow("trialing", false);

    await renderPage();

    expect(screen.getByTestId("subscription-status")).toHaveTextContent("Trial");
    expect(screen.getByText("Renews")).toBeInTheDocument();
    expect(screen.getByTestId("subscription-period-end")).toHaveTextContent(
      "November 16, 2026",
    );
  });

  it("preserved: active still reads 'Renews <date>'", async () => {
    stripeRow("active", false);

    await renderPage();

    expect(screen.getByText("Renews")).toBeInTheDocument();
    expect(screen.getByTestId("subscription-period-end")).toHaveTextContent(
      "November 16, 2026",
    );
  });

  it("preserved: a scheduled cancel still in its paid period reads 'Access ends <date>' + continues note", async () => {
    stripeRow("active", true);

    await renderPage();

    expect(screen.getByText("Access ends")).toBeInTheDocument();
    expect(screen.queryByText("Renews")).not.toBeInTheDocument();
    expect(screen.getByTestId("subscription-period-end")).toHaveTextContent(
      "November 16, 2026",
    );
    expect(
      screen.getByText("Your access continues until this date."),
    ).toBeInTheDocument();
  });

  it("preserved: past_due keeps its date row (Stripe is still retrying; not an ended subscription)", async () => {
    stripeRow("past_due", false);

    await renderPage();

    expect(screen.getByTestId("subscription-status")).toHaveTextContent("Past due");
    expect(screen.getByTestId("subscription-period-end")).toBeInTheDocument();
  });
});

describe("/dashboard/settings — android-play renders exactly like legacy-native (FV-659)", () => {
  const ACTIVE_ROW = {
    data: {
      status: "active",
      price_id: "price_test",
      current_period_end: "2026-09-01T00:00:00Z",
      cancel_at_period_end: false,
    },
    error: null,
  };
  const NO_ROW = { data: null, error: null };

  async function htmlFor(
    capability: "legacy-native" | "android-play",
    row: typeof ACTIVE_ROW | typeof NO_ROW,
  ) {
    shellCapabilityMock.mockReturnValue(capability);
    maybeSingleMock.mockResolvedValue(row);
    const { container } = await renderPage();
    const html = container.innerHTML;
    cleanup();
    return html;
  }

  it("active Stripe row: identical markup, non-tappable browser notice, no portal button", async () => {
    const legacy = await htmlFor("legacy-native", ACTIVE_ROW);
    const play = await htmlFor("android-play", ACTIVE_ROW);
    expect(play).toBe(legacy);
    expect(play).toContain("billing-portal-native-shell-notice");
    expect(play).not.toContain("billing-portal-btn");
  });

  it("no subscription row: identical markup, browser-subscribe copy, no Choose-a-plan link", async () => {
    const legacy = await htmlFor("legacy-native", NO_ROW);
    const play = await htmlFor("android-play", NO_ROW);
    expect(play).toBe(legacy);
    expect(play).toContain("Subscribe to From Victory from a web browser");
  });

  it("android-play never issues the Apple read (ios-iap only)", async () => {
    shellCapabilityMock.mockReturnValue("android-play");
    maybeSingleMock.mockResolvedValue(NO_ROW);
    await renderPage();
    expect(getDisplayedAppleProductIdResultMock).not.toHaveBeenCalled();
    expect(screen.queryByTestId("settings-apple-manage")).not.toBeInTheDocument();
  });
});

describe("/dashboard/settings — android-play Google Play gating and trial window (FV-665)", () => {
  it("flag on + Stripe entitlement renders the entitled-elsewhere card", async () => {
    process.env.GOOGLE_PLAY_CATALOG_ACTIVE = "1";
    shellCapabilityMock.mockReturnValue("android-play");
    subscribeEntitlementStateMock.mockResolvedValue({
      status: "entitled",
      provider: "stripe",
    });
    maybeSingleMock.mockResolvedValue({ data: null, error: null });

    await renderPage();

    expect(screen.getByTestId("google-play-section-stub")).toHaveAttribute(
      "data-mode",
      "entitled_elsewhere",
    );
    expect(screen.getByText("You're subscribed on the web. Manage your plan from a browser at fromvictoryapp.com.")).toBeInTheDocument();
  });

  it("flag on + Apple entitlement renders the entitled-elsewhere card", async () => {
    process.env.GOOGLE_PLAY_CATALOG_ACTIVE = "1";
    shellCapabilityMock.mockReturnValue("android-play");
    subscribeEntitlementStateMock.mockResolvedValue({
      status: "entitled",
      provider: "apple",
    });
    maybeSingleMock.mockResolvedValue({ data: null, error: null });

    await renderPage();

    expect(screen.getByTestId("google-play-section-stub")).toHaveAttribute(
      "data-mode",
      "entitled_elsewhere",
    );
    expect(screen.getByText("You're subscribed through the App Store. Manage it on your iPhone.")).toBeInTheDocument();
  });

  it("flag on + Google entitlement with failed row read shows neutral status-unavailable", async () => {
    process.env.GOOGLE_PLAY_CATALOG_ACTIVE = "1";
    shellCapabilityMock.mockReturnValue("android-play");
    subscribeEntitlementStateMock.mockResolvedValue({
      status: "entitled",
      provider: "google",
    });
    maybeSingleMock.mockResolvedValue({ data: null, error: null });
    googleRowsMock.mockResolvedValue({ data: [], error: { message: "read failed" } });

    await renderPage();

    expect(screen.queryByTestId("google-play-section-stub")).not.toBeInTheDocument();
    expect(screen.getByTestId("subscription-status-unavailable")).toHaveTextContent(
      "We couldn’t load your subscription status. Please try again.",
    );
  });

  it("day 3 from Google purchase start shows Free trial", async () => {
    process.env.GOOGLE_PLAY_CATALOG_ACTIVE = "1";
    shellCapabilityMock.mockReturnValue("android-play");
    subscribeEntitlementStateMock.mockResolvedValue({
      status: "entitled",
      provider: "google",
    });
    maybeSingleMock.mockResolvedValue({ data: null, error: null });
    googleRowsMock.mockResolvedValue({
      data: [
        {
          product_id: "family.1",
          base_plan_id: "yearly",
          offer_id: "trial-7d",
          status: "active",
          expires_at: "2099-01-01T00:00:00.000Z",
          acknowledged: true,
          created_at: new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString(),
        },
      ],
      error: null,
    });

    await renderPage();

    const stub = screen.getByTestId("google-play-section-stub");
    expect(stub).toHaveAttribute("data-mode", "manage");
    expect(stub).toHaveAttribute("data-trial", "true");
    expect(stub).toHaveAttribute("data-status-label", "Free trial");
  });

  it("day 8 from Google purchase start shows Active", async () => {
    process.env.GOOGLE_PLAY_CATALOG_ACTIVE = "1";
    shellCapabilityMock.mockReturnValue("android-play");
    subscribeEntitlementStateMock.mockResolvedValue({
      status: "entitled",
      provider: "google",
    });
    maybeSingleMock.mockResolvedValue({ data: null, error: null });
    googleRowsMock.mockResolvedValue({
      data: [
        {
          product_id: "family.1",
          base_plan_id: "yearly",
          offer_id: "trial-7d",
          status: "active",
          expires_at: "2099-01-01T00:00:00.000Z",
          acknowledged: true,
          created_at: new Date(Date.now() - 8 * 24 * 60 * 60 * 1000).toISOString(),
        },
      ],
      error: null,
    });

    await renderPage();

    const stub = screen.getByTestId("google-play-section-stub");
    expect(stub).toHaveAttribute("data-mode", "manage");
    expect(stub).toHaveAttribute("data-trial", "false");
    expect(stub).toHaveAttribute("data-status-label", "Active");
  });

  it("cancelled paid (auto_renewing false, future end) is flagged canceled", async () => {
    process.env.GOOGLE_PLAY_CATALOG_ACTIVE = "1";
    shellCapabilityMock.mockReturnValue("android-play");
    subscribeEntitlementStateMock.mockResolvedValue({
      status: "entitled",
      provider: "google",
    });
    maybeSingleMock.mockResolvedValue({ data: null, error: null });
    googleRowsMock.mockResolvedValue({
      data: [
        {
          product_id: "family.1",
          base_plan_id: "yearly",
          offer_id: null,
          status: "active",
          expires_at: "2099-01-01T00:00:00.000Z",
          acknowledged: true,
          auto_renewing: false,
          created_at: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString(),
        },
      ],
      error: null,
    });

    await renderPage();

    const stub = screen.getByTestId("google-play-section-stub");
    expect(stub).toHaveAttribute("data-trial", "false");
    expect(stub).toHaveAttribute("data-status-label", "Canceled");
    expect(stub).toHaveAttribute("data-canceled", "true");
  });

  it("cancelled trial is flagged canceled, not Free trial", async () => {
    process.env.GOOGLE_PLAY_CATALOG_ACTIVE = "1";
    shellCapabilityMock.mockReturnValue("android-play");
    subscribeEntitlementStateMock.mockResolvedValue({
      status: "entitled",
      provider: "google",
    });
    maybeSingleMock.mockResolvedValue({ data: null, error: null });
    googleRowsMock.mockResolvedValue({
      data: [
        {
          product_id: "family.1",
          base_plan_id: "yearly",
          offer_id: "trial-7d",
          status: "active",
          expires_at: "2099-01-01T00:00:00.000Z",
          acknowledged: true,
          auto_renewing: false,
          created_at: new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString(),
        },
      ],
      error: null,
    });

    await renderPage();

    const stub = screen.getByTestId("google-play-section-stub");
    expect(stub).toHaveAttribute("data-trial", "true");
    expect(stub).toHaveAttribute("data-status-label", "Canceled");
    expect(stub).toHaveAttribute("data-canceled", "true");
  });

  it("renewing paid is unchanged (not canceled)", async () => {
    process.env.GOOGLE_PLAY_CATALOG_ACTIVE = "1";
    shellCapabilityMock.mockReturnValue("android-play");
    subscribeEntitlementStateMock.mockResolvedValue({
      status: "entitled",
      provider: "google",
    });
    maybeSingleMock.mockResolvedValue({ data: null, error: null });
    googleRowsMock.mockResolvedValue({
      data: [
        {
          product_id: "family.1",
          base_plan_id: "yearly",
          offer_id: null,
          status: "active",
          expires_at: "2099-01-01T00:00:00.000Z",
          acknowledged: true,
          auto_renewing: true,
          created_at: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString(),
        },
      ],
      error: null,
    });

    await renderPage();

    const stub = screen.getByTestId("google-play-section-stub");
    expect(stub).toHaveAttribute("data-trial", "false");
    expect(stub).toHaveAttribute("data-status-label", "Active");
    expect(stub).toHaveAttribute("data-canceled", "false");
  });
});

describe("/dashboard/settings — Google row scope (FV-800)", () => {
  const testRow = {
    product_id: "family.1",
    base_plan_id: "yearly",
    offer_id: null,
    status: "active",
    expires_at: "2099-01-01T00:00:00.000Z",
    acknowledged: true,
    auto_renewing: true,
    created_at: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString(),
    is_test_purchase: true,
  };

  function arrange() {
    process.env.GOOGLE_PLAY_CATALOG_ACTIVE = "1";
    shellCapabilityMock.mockReturnValue("android-play");
    subscribeEntitlementStateMock.mockResolvedValue({ status: "entitled", provider: "google" });
    maybeSingleMock.mockResolvedValue({ data: null, error: null });
    googleRowsMock.mockResolvedValue({ data: [testRow], error: null });
  }

  it("a test row kept by the shared filter (allowlisted payer, public flag on) is the row shown", async () => {
    arrange();
    googleSnapshotMock.mockResolvedValue({
      level: "full",
      latestEnd: null,
      activeProductId: "family.1",
      readError: false,
      testRowsAllowlisted: true,
    });
    await renderPage();
    expect(googleFilterMock).toHaveBeenCalledWith(
      expect.anything(),
      "parent-1",
      [testRow],
      true,
    );
    expect(screen.getByTestId("google-play-section-stub")).toHaveAttribute("data-mode", "manage");
  });

  it("passes the snapshot's allowlist answer (false) to the shared filter, never a second lookup", async () => {
    arrange();
    googleSnapshotMock.mockResolvedValue({
      level: "full",
      latestEnd: null,
      activeProductId: "family.1",
      readError: false,
      testRowsAllowlisted: false,
    });
    await renderPage();
    expect(googleFilterMock).toHaveBeenCalledWith(expect.anything(), "parent-1", [testRow], false);
  });

  it("a row dropped by the shared filter is not shown (status unavailable, never a stale row)", async () => {
    arrange();
    googleFilterMock.mockResolvedValueOnce([]);
    await renderPage();
    expect(screen.queryByTestId("google-play-section-stub")).not.toBeInTheDocument();
    expect(screen.getByTestId("subscription-status-unavailable")).toBeInTheDocument();
  });
});

// FV-801: the Google section follows a verified REAL row, not the billing flags.
describe("/dashboard/settings — Google section with flags off (FV-801)", () => {
  const realRow = {
    product_id: "family.1",
    base_plan_id: "yearly",
    offer_id: null,
    status: "active",
    expires_at: "2099-01-01T00:00:00.000Z",
    acknowledged: true,
    auto_renewing: true,
    created_at: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString(),
    is_test_purchase: false,
  };

  function arrange(rows: Array<Record<string, unknown>>, state: Parameters<typeof subscribeEntitlementStateMock.mockResolvedValue>[0]) {
    delete process.env.GOOGLE_PLAY_CATALOG_ACTIVE;
    delete process.env.GOOGLE_PLAY_PILOT_ACTIVE;
    shellCapabilityMock.mockReturnValue("android-play");
    subscribeEntitlementStateMock.mockResolvedValue(state);
    maybeSingleMock.mockResolvedValue({ data: null, error: null });
    googleRowsMock.mockResolvedValue({ data: rows, error: null });
  }

  it("a REAL row + public flag off + pilot off: the manage section is shown", async () => {
    arrange([realRow], { status: "entitled", provider: "google" });
    await renderPage();
    expect(screen.getByTestId("google-play-section-stub")).toHaveAttribute("data-mode", "manage");
  });

  it("a REAL row that no longer entitles (not_entitled) shows NO purchase UI with flags off", async () => {
    arrange([{ ...realRow, status: "expired", expires_at: "2020-01-01T00:00:00.000Z" }], {
      status: "not_entitled",
      provider: null,
    });
    await renderPage();
    expect(screen.queryByTestId("google-play-section-stub")).not.toBeInTheDocument();
  });

  it("only a TEST row + flags off: no Google section (legacy-native rendering)", async () => {
    arrange([{ ...realRow, is_test_purchase: true }], { status: "entitled", provider: "google" });
    await renderPage();
    expect(screen.queryByTestId("google-play-section-stub")).not.toBeInTheDocument();
  });

  it("no rows + flags off: no Google section", async () => {
    arrange([], { status: "not_entitled", provider: null });
    await renderPage();
    expect(screen.queryByTestId("google-play-section-stub")).not.toBeInTheDocument();
  });

  it("REAL row but entitlement carried by Stripe + flags off: entitled-elsewhere, never a purchase surface", async () => {
    arrange([realRow], { status: "entitled", provider: "stripe" });
    await renderPage();
    expect(screen.getByTestId("google-play-section-stub")).toHaveAttribute("data-mode", "entitled_elsewhere");
  });
});
