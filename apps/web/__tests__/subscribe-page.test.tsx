/**
 * @vitest-environment jsdom
 *
 * RTL tests for the subscribe page's price-paragraph framing (FV-442).
 *
 * The 13-25 expansion arc adds an adult_athlete self-serve checkout flow.
 * The page must branch the heading-block price paragraph on the existing
 * `profile.role === "adult_athlete"` check — parent copy stays byte-identical
 * (first-athlete + each-additional-athlete tiering), adult copy drops the
 * per-athlete tiering language entirely.
 *
 * SubscribeForm is mocked to a thin stub so these tests stay scoped to the
 * page's own paragraph and to the isAdult prop it passes through — the
 * SubscribeForm reminder copy itself is covered by subscribe-form.test.tsx.
 */

import { describe, it, expect, afterEach, vi } from "vitest";
import { render, cleanup, screen } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";

vi.mock("server-only", () => ({}));

const {
  requireSubscriberMock,
  maybeSingleMock,
  athleteCountMock,
  enforcementEnabledMock,
  accessLevelMock,
  shellCapabilityMock,
  entitlementStateMock,
  activeAppleProductIdMock,
  hasEverHeldAppleEntitlementMock,
  hasEverHeldGoogleEntitlementMock,
  capacityForAppleProductMock,
  getConfiguredAppleProductsMock,
  billingIssueMock,
} = vi.hoisted(() => ({
  // FV-710: payer-facing failed-payment read. Default null = no notice, so
  // every pre-existing test sees the page it always did.
  billingIssueMock: vi.fn(
    async (): Promise<null | {
      provider: "apple" | "stripe";
      stage: "grace" | "lapsed";
    }> => null,
  ),
  requireSubscriberMock: vi.fn(),
  maybeSingleMock: vi.fn(),
  // FV-574: the page's parent_athlete_links count read (banner trial gate).
  // Default: one athlete → trial-quantity-eligible, so pre-FV-574 tests see
  // the banner-eligible behavior they always did. Overridden per test in the
  // FV-574 describe block. (Return type widened so error-path overrides
  // typecheck.)
  athleteCountMock: vi.fn(
    async (): Promise<{
      count: number | null;
      error: { message: string } | null;
    }> => ({ count: 1, error: null }),
  ),
  enforcementEnabledMock: vi.fn(() => false),
  accessLevelMock: vi.fn(async () => "full"),
  // Default null (ordinary web/PWA request, no shell at all) — the FV-442
  // tests above must see today's unchanged behavior. The shell-capability
  // describe blocks below override this per test to "legacy-native" /
  // "ios-iap".
  shellCapabilityMock: vi.fn(
    (): "ios-iap" | "legacy-native" | "android-play" | null => null,
  ),
  // FV-581: default "not_entitled" so every pre-existing test in this file
  // (written before the duplicate-billing guard existed) sees the exact
  // purchase flow it always did. The FV-581 describe block below overrides
  // this per test across the entitled/unknown matrix.
  entitlementStateMock: vi.fn(
    async (): Promise<{
      status: "entitled" | "not_entitled" | "unknown";
      provider: "apple" | "stripe" | "google" | "comp" | null;
      accessPaused?: true;
    }> => ({ status: "not_entitled", provider: null }),
  ),
  // FV-586 (KC decision D3): defaults preserve "no upgrade available" for
  // every test written before the upgrade wiring existed — not an Apple
  // payer / no mapped product / no configured product ever exceeds it.
  activeAppleProductIdMock: vi.fn(async (): Promise<string | null> => null),
  hasEverHeldAppleEntitlementMock: vi.fn(async () => false),
  hasEverHeldGoogleEntitlementMock: vi.fn(async () => false),
  capacityForAppleProductMock: vi.fn((): number | null => null),
  getConfiguredAppleProductsMock: vi.fn(
    (): { productId: string; athleteCapacity: number; displayName?: string }[] => [],
  ),
}));

vi.mock("@/lib/auth/guards", () => ({
  requireSubscriber: requireSubscriberMock,
}));

// FV-581 duplicate-billing guard — mocked wholesale (its real implementation
// hits the service-role Supabase client) so this file stays scoped to the
// page's own branching logic on the returned status/provider.
vi.mock("@/lib/subscriptions/billing-issue", () => ({
  getPayerBillingIssue: billingIssueMock,
}));
vi.mock("@/lib/subscriptions/subscribe-guard", () => ({
  getSubscribeEntitlementState: entitlementStateMock,
}));

// Google Play "no in-app purchase" compliance + FV-572 iOS-IAP capability
// split. Mocked wholesale — not next/headers — so this file doesn't have to
// also stub "server-only" (lib/native-shell.ts imports it) just to exercise
// unrelated price-paragraph copy.
vi.mock("@/lib/native-shell", () => ({
  getRequestShellCapability: shellCapabilityMock,
}));

// AppleSubscribeSection is a client component with its own dedicated test
// file — stub it here so this page-level suite stays scoped to the page's
// own branching logic. The stub echoes the `mode` prop it was given
// (data-mode) so the FV-581 matrix below can assert purchase vs manage, and
// (FV-586) `currentAppleCapacity` so the D3 upgrade-wiring tests can assert
// the page computed the right ceiling. (FV-600) `currentAppleProductId` is
// echoed too, so the manage/upgrade wiring tests can assert the page passes
// the same current-product id it resolved down to both branches (needed for
// the component's "Current plan" block and its same-interval Change Plan
// filter).
vi.mock("@/components/subscribe/AppleSubscribeSection", () => ({
  AppleSubscribeSection: ({
    mode,
    currentAppleCapacity,
    currentAppleProductId,
  }: {
    mode?: "purchase" | "manage" | "upgrade";
    currentAppleCapacity?: number;
    currentAppleProductId?: string;
  }) => (
    <div
      data-testid="apple-subscribe-section-stub"
      data-mode={mode ?? "purchase"}
      data-current-apple-capacity={String(currentAppleCapacity ?? null)}
      data-current-apple-product-id={String(currentAppleProductId ?? null)}
    />
  ),
}));
vi.mock("@/components/subscribe/GooglePlaySubscribeSection", () => ({
  GooglePlaySubscribeSection: ({
    mode,
    trialEligible,
    minAthleteCount,
    showAthletePicker,
  }: {
    mode: "purchase" | "manage" | "entitled_elsewhere";
    trialEligible?: boolean;
    minAthleteCount?: number;
    showAthletePicker?: boolean;
  }) => (
    <div
      data-testid="google-play-subscribe-section-stub"
      data-mode={mode}
      data-trial-eligible={String(trialEligible ?? false)}
      data-min-athlete-count={String(minAthleteCount ?? null)}
      data-show-athlete-picker={String(showAthletePicker ?? true)}
    />
  ),
}));

// FV-586 (KC decision D3) upgrade-wiring reads — mocked wholesale, same
// rationale as the FV-581 duplicate-billing guard mock above.
vi.mock("@/lib/subscriptions/apple", () => ({
  getActiveAppleProductId: activeAppleProductIdMock,
  hasEverHeldAppleEntitlement: hasEverHeldAppleEntitlementMock,
}));
vi.mock("@/lib/subscriptions/google", () => ({
  hasEverHeldGoogleEntitlement: hasEverHeldGoogleEntitlementMock,
}));
vi.mock("@/lib/subscriptions/apple-capacity", () => ({
  capacityForAppleProduct: capacityForAppleProductMock,
}));
vi.mock("@/lib/subscriptions/apple-products", () => ({
  getConfiguredAppleProducts: getConfiguredAppleProductsMock,
}));
vi.mock("@/lib/supabase/service", () => ({
  createServiceClient: () => ({}),
}));

// FV-464: the page mirrors enforcement's bounce condition to avoid a dead
// Back-button loop. Defaults (enforcement off / full access) preserve the
// pre-FV-464 behavior for the FV-442 copy tests above.
vi.mock("@/lib/subscriptions/enforce", () => ({
  isSubscriptionEnforcementEnabled: enforcementEnabledMock,
}));

vi.mock("@/lib/subscriptions/access", () => ({
  getParentAccessLevel: accessLevelMock,
}));

vi.mock("@/lib/actions/subscription", () => ({
  createCheckoutSession: vi.fn(),
  createAdultCheckoutSession: vi.fn(),
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: () => ({
    // Table-aware (FV-574): the page now reads BOTH subscriptions
    // (maybeSingle) and parent_athlete_links (awaited head-count query).
    from: (table: string) =>
      table === "parent_athlete_links"
        ? { select: () => ({ eq: athleteCountMock }) }
        : {
            select: () => ({
              eq: () => ({
                maybeSingle: maybeSingleMock,
              }),
            }),
          },
  }),
}));

// Stub SubscribeForm — assert only that the page renders it and forwards
// isAdult + trialEligible correctly; its own copy is tested in
// subscribe-form.test.tsx.
vi.mock("@/components/subscribe/SubscribeForm", () => ({
  SubscribeForm: ({
    isAdult,
    trialEligible,
  }: {
    isAdult?: boolean;
    trialEligible?: boolean;
  }) => (
    <div data-testid="subscribe-form-stub">
      isAdult:{String(isAdult ?? false)};trialEligible:
      {String(trialEligible ?? false)}
    </div>
  ),
}));

// FV-625/FV-636: stub the offline-pregame revocation so the page tests can
// assert WHEN it mounts (only for a blocked payer under enforcement).
vi.mock("@/components/pregame/ClearOfflinePregameOnMount", () => ({
  ClearOfflinePregameOnMount: () => <span data-testid="clear-offline-pregame" />,
}));

// FV-644: the page renders SignOutButton for every payer. Stub only the
// server action (same approach as athlete-paused-page.test.tsx); the button
// itself renders for real.
vi.mock("@/lib/actions/auth", () => ({
  signOut: vi.fn(),
}));

import SubscribePage from "@/app/subscribe/page";

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  delete process.env.GOOGLE_PLAY_CATALOG_ACTIVE;
  // clearAllMocks keeps mockReturnValue overrides — restore the FV-464 /
  // shell-capability / FV-574 / FV-581 defaults so test order never matters.
  enforcementEnabledMock.mockReturnValue(false);
  accessLevelMock.mockResolvedValue("full");
  shellCapabilityMock.mockReturnValue(null);
  athleteCountMock.mockResolvedValue({ count: 1, error: null });
  entitlementStateMock.mockResolvedValue({ status: "not_entitled", provider: null });
  activeAppleProductIdMock.mockResolvedValue(null);
  hasEverHeldAppleEntitlementMock.mockResolvedValue(false);
  hasEverHeldGoogleEntitlementMock.mockResolvedValue(false);
  capacityForAppleProductMock.mockReturnValue(null);
  getConfiguredAppleProductsMock.mockReturnValue([]);
  billingIssueMock.mockResolvedValue(null);
});

describe("SubscribePage — price paragraph (parent vs adult)", () => {
  it("athlete sessions are blocked by requireSubscriber before purchase UI can render", async () => {
    requireSubscriberMock.mockRejectedValueOnce(new Error("redirect:/athlete"));
    await expect(
      SubscribePage({ searchParams: Promise.resolve({}) }),
    ).rejects.toThrow("redirect:/athlete");
  });

  it("renders today's parent tiering copy unchanged for a parent profile", async () => {
    requireSubscriberMock.mockResolvedValue({
      userId: "parent-1",
      profile: { id: "parent-1", role: "parent", first_name: "Kim" },
    });
    maybeSingleMock.mockResolvedValue({ data: null, error: null });

    const jsx = await SubscribePage({ searchParams: Promise.resolve({}) });
    const { container } = render(jsx);
    const text = container.textContent ?? "";

    expect(text).toContain(
      "$5/mo or $49/yr for your first athlete; $3/mo or $29/yr for each additional athlete.",
    );
    expect(text).toContain("isAdult:false");
  });

  it("renders individual framing for an adult_athlete profile, with no per-athlete tiering language", async () => {
    requireSubscriberMock.mockResolvedValue({
      userId: "adult-1",
      profile: { id: "adult-1", role: "adult_athlete", first_name: "Jordan" },
    });
    maybeSingleMock.mockResolvedValue({ data: null, error: null });

    const jsx = await SubscribePage({ searchParams: Promise.resolve({}) });
    const { container } = render(jsx);
    const text = container.textContent ?? "";

    expect(text).toContain("$5/mo or $49/yr. Cancel any time.");
    expect(text).not.toMatch(/for your first athlete/i);
    expect(text).not.toMatch(/additional athlete/i);
    expect(text).toContain("isAdult:true");
  });
});

describe("SubscribePage — back-link loop guard (FV-464)", () => {
  const asAdult = () =>
    requireSubscriberMock.mockResolvedValue({
      userId: "adult-1",
      profile: { id: "adult-1", role: "adult_athlete", first_name: "Jordan" },
    });
  const asParent = () =>
    requireSubscriberMock.mockResolvedValue({
      userId: "parent-1",
      profile: { id: "parent-1", role: "parent", first_name: "Kim" },
    });

  it("sends a blocked adult's back links to the public home, not /athlete", async () => {
    asAdult();
    maybeSingleMock.mockResolvedValue({ data: null, error: null });
    enforcementEnabledMock.mockReturnValue(true);
    accessLevelMock.mockResolvedValue("blocked");

    const { container } = render(await SubscribePage({ searchParams: Promise.resolve({}) }));

    expect(container.querySelector('a[href="/athlete"]')).toBeNull();
    const home = container.querySelector('a[aria-label="Back to home"]');
    expect(home).not.toBeNull();
    expect(home).toHaveAttribute("href", "/");
  });

  it("sends a blocked parent's back links to the public home, not /dashboard", async () => {
    asParent();
    maybeSingleMock.mockResolvedValue({ data: null, error: null });
    enforcementEnabledMock.mockReturnValue(true);
    accessLevelMock.mockResolvedValue("blocked");

    const { container } = render(await SubscribePage({ searchParams: Promise.resolve({}) }));

    expect(container.querySelector('a[href="/dashboard"]')).toBeNull();
    expect(
      container.querySelector('a[aria-label="Back to home"]'),
    ).toHaveAttribute("href", "/");
  });

  it("FV-636: a blocked adult landing here revokes this device's offline pregame", async () => {
    asAdult();
    maybeSingleMock.mockResolvedValue({ data: null, error: null });
    enforcementEnabledMock.mockReturnValue(true);
    accessLevelMock.mockResolvedValue("blocked");
    const { queryByTestId } = render(await SubscribePage({ searchParams: Promise.resolve({}) }));
    expect(queryByTestId("clear-offline-pregame")).not.toBeNull();
  });

  it("a blocked parent landing here also revokes it (the family is blocked)", async () => {
    asParent();
    maybeSingleMock.mockResolvedValue({ data: null, error: null });
    enforcementEnabledMock.mockReturnValue(true);
    accessLevelMock.mockResolvedValue("blocked");
    const { queryByTestId } = render(await SubscribePage({ searchParams: Promise.resolve({}) }));
    expect(queryByTestId("clear-offline-pregame")).not.toBeNull();
  });

  it("FV-710: a blocked payer whose App Store payment is failing past grace also revokes it", async () => {
    asParent();
    maybeSingleMock.mockResolvedValue({ data: null, error: null });
    enforcementEnabledMock.mockReturnValue(true);
    accessLevelMock.mockResolvedValue("blocked");
    entitlementStateMock.mockResolvedValue({
      status: "entitled",
      provider: "apple",
      accessPaused: true,
    });
    const { queryByTestId } = render(await SubscribePage({ searchParams: Promise.resolve({}) }));
    expect(queryByTestId("clear-offline-pregame")).not.toBeNull();
  });

  it("an ENTITLED adult browsing /subscribe keeps their offline pregame", async () => {
    asAdult();
    maybeSingleMock.mockResolvedValue({
      data: { stripe_customer_id: "cus_1", stripe_subscription_id: "sub_1" },
      error: null,
    });
    enforcementEnabledMock.mockReturnValue(true);
    accessLevelMock.mockResolvedValue("full");
    const { queryByTestId } = render(await SubscribePage({ searchParams: Promise.resolve({}) }));
    expect(queryByTestId("clear-offline-pregame")).toBeNull();
  });

  it("FV-656: a blocked level with an UNREADABLE status revokes nothing (not a confirmed lapse)", async () => {
    asAdult();
    maybeSingleMock.mockResolvedValue({ data: null, error: null });
    enforcementEnabledMock.mockReturnValue(true);
    accessLevelMock.mockResolvedValue("blocked"); // fail-closed on the read error
    entitlementStateMock.mockResolvedValue({ status: "unknown", provider: null });
    const { queryByTestId } = render(await SubscribePage({ searchParams: Promise.resolve({}) }));
    expect(queryByTestId("clear-offline-pregame")).toBeNull();
  });

  it("gating off → never revokes from /subscribe", async () => {
    asAdult();
    maybeSingleMock.mockResolvedValue({ data: null, error: null });
    accessLevelMock.mockResolvedValue("blocked");
    const { queryByTestId } = render(await SubscribePage({ searchParams: Promise.resolve({}) }));
    expect(queryByTestId("clear-offline-pregame")).toBeNull();
  });

  it("keeps the role-aware target for an adult with active access", async () => {
    asAdult();
    maybeSingleMock.mockResolvedValue({
      data: { stripe_customer_id: "cus_1", stripe_subscription_id: "sub_1" },
      error: null,
    });
    enforcementEnabledMock.mockReturnValue(true);
    accessLevelMock.mockResolvedValue("full");

    const { container } = render(await SubscribePage({ searchParams: Promise.resolve({}) }));

    expect(
      container.querySelector('a[aria-label="Back to training"]'),
    ).toHaveAttribute("href", "/athlete");
    expect(container.querySelector('a[aria-label="Back to home"]')).toBeNull();
  });
});

describe("SubscribePage — legacy-native shell (Google Play compliance)", () => {
  it("shows no price, no SubscribeForm, and no Stripe mention when the shell capability is legacy-native", async () => {
    requireSubscriberMock.mockResolvedValue({
      userId: "parent-1",
      profile: { id: "parent-1", role: "parent", first_name: "Kim" },
    });
    maybeSingleMock.mockResolvedValue({ data: null, error: null });
    shellCapabilityMock.mockReturnValue("legacy-native");

    const { container, getByTestId, queryByTestId } = render(
      await SubscribePage({ searchParams: Promise.resolve({}) }),
    );
    const text = container.textContent ?? "";

    // Byte-identical pin (FV-572): this exact copy must never drift without
    // an explicit, reviewed change — it is the Google Play compliance notice.
    expect(
      getByTestId("native-shell-subscribe-notice").textContent,
    ).toBe(
      "Subscribe to From Victory from a web browser at fromvictoryapp.com.",
    );
    expect(queryByTestId("subscribe-form-stub")).toBeNull();
    expect(queryByTestId("apple-subscribe-section-stub")).toBeNull();
    expect(text).not.toMatch(/\$5|\$49|\$3|\$29/);
    expect(text).not.toMatch(/stripe/i);
    expect(container.querySelector('[data-testid="subscribe-submit"]')).toBeNull();
  });

  it("renders the normal plan selector + price copy when the shell capability is null (ordinary web/PWA)", async () => {
    requireSubscriberMock.mockResolvedValue({
      userId: "parent-1",
      profile: { id: "parent-1", role: "parent", first_name: "Kim" },
    });
    maybeSingleMock.mockResolvedValue({ data: null, error: null });
    shellCapabilityMock.mockReturnValue(null);

    const { getByTestId, queryByTestId, container } = render(
      await SubscribePage({ searchParams: Promise.resolve({}) }),
    );

    expect(getByTestId("subscribe-form-stub")).toBeTruthy();
    expect(queryByTestId("native-shell-subscribe-notice")).toBeNull();
    expect(queryByTestId("apple-subscribe-section-stub")).toBeNull();
    expect(container.textContent ?? "").toMatch(/\$5\/mo or \$49\/yr/);
  });
});

describe("SubscribePage — ios-iap shell capability (FV-572)", () => {
  it("renders AppleSubscribeSection, not SubscribeForm or the legacy-native notice", async () => {
    requireSubscriberMock.mockResolvedValue({
      userId: "parent-1",
      profile: { id: "parent-1", role: "parent", first_name: "Kim" },
    });
    maybeSingleMock.mockResolvedValue({ data: null, error: null });
    shellCapabilityMock.mockReturnValue("ios-iap");

    const { getByTestId, queryByTestId, container } = render(
      await SubscribePage({ searchParams: Promise.resolve({}) }),
    );
    const text = container.textContent ?? "";

    expect(getByTestId("apple-subscribe-section-stub")).toBeTruthy();
    expect(queryByTestId("subscribe-form-stub")).toBeNull();
    expect(queryByTestId("native-shell-subscribe-notice")).toBeNull();
    // Same no-Stripe-pricing posture as legacy-native — the headline
    // paragraph must not promise Stripe's dollar amounts on an IAP shell.
    expect(text).not.toMatch(/\$5|\$49|\$3|\$29/);
    expect(text).not.toMatch(/stripe/i);
  });
});

describe("SubscribePage — 7-day trial banner gate (FV-574)", () => {
  const asParent = () =>
    requireSubscriberMock.mockResolvedValue({
      userId: "parent-1",
      profile: { id: "parent-1", role: "parent", first_name: "Kim" },
    });
  const asAdult = () =>
    requireSubscriberMock.mockResolvedValue({
      userId: "adult-1",
      profile: { id: "adult-1", role: "adult_athlete", first_name: "Jordan" },
    });
  const noExistingSub = () =>
    maybeSingleMock.mockResolvedValue({ data: null, error: null });

  const renderedText = async () => {
    const { container } = render(await SubscribePage({ searchParams: Promise.resolve({}) }));
    return container.textContent ?? "";
  };

  it("parity: no subscriptions row means the trial banner shows", async () => {
    asParent();
    maybeSingleMock.mockResolvedValue({ data: null, error: null });
    athleteCountMock.mockResolvedValue({ count: 1, error: null });

    expect(await renderedText()).toContain("trialEligible:true");
  });

  it("parity: stripe_customers-only state (no subscriptions row yet) still shows the trial banner", async () => {
    asParent();
    // Pre-checkout customer mirrors are tracked separately; /subscribe trial
    // banner eligibility still keys off the subscriptions row.
    maybeSingleMock.mockResolvedValue({ data: null, error: null });
    athleteCountMock.mockResolvedValue({ count: 1, error: null });

    expect(await renderedText()).toContain("trialEligible:true");
  });

  it("first-time parent with one athlete → trialEligible:true", async () => {
    asParent();
    noExistingSub();
    athleteCountMock.mockResolvedValue({ count: 1, error: null });

    expect(await renderedText()).toContain("trialEligible:true");
  });

  it("first-time parent with zero athletes (floors to a 1-seat checkout) → trialEligible:true", async () => {
    asParent();
    noExistingSub();
    athleteCountMock.mockResolvedValue({ count: 0, error: null });

    expect(await renderedText()).toContain("trialEligible:true");
  });

  it("first-time parent with three athletes → trialEligible:false (banner must not promise a trial the action will not grant)", async () => {
    asParent();
    noExistingSub();
    athleteCountMock.mockResolvedValue({ count: 3, error: null });

    expect(await renderedText()).toContain("trialEligible:false");
  });

  it("athlete-count read error → trialEligible:false (fail closed, mirrors the action)", async () => {
    asParent();
    noExistingSub();
    athleteCountMock.mockResolvedValue({
      count: null,
      error: { message: "count read failed" },
    });

    expect(await renderedText()).toContain("trialEligible:false");
  });

  it("first-time adult (always one seat) → trialEligible:true and no athlete-count query", async () => {
    asAdult();
    noExistingSub();

    expect(await renderedText()).toContain("trialEligible:true");
    // Adults never have an athlete roster — the links table must not be read.
    expect(athleteCountMock).not.toHaveBeenCalled();
  });

  it("existing subscription row still hides the banner regardless of athlete count", async () => {
    asParent();
    maybeSingleMock.mockResolvedValue({
      data: { stripe_customer_id: "cus_1", stripe_subscription_id: "sub_1" },
      error: null,
    });
    athleteCountMock.mockResolvedValue({ count: 1, error: null });

    expect(await renderedText()).toContain("trialEligible:false");
  });

  it("no Stripe row but Google entitlement history -> trialEligible:false", async () => {
    process.env.GOOGLE_PLAY_CATALOG_ACTIVE = "1";
    asParent();
    noExistingSub();
    hasEverHeldGoogleEntitlementMock.mockResolvedValue(true);
    athleteCountMock.mockResolvedValue({ count: 1, error: null });

    expect(await renderedText()).toContain("trialEligible:false");
  });

  it("provider history read error -> trialEligible:false (fail closed)", async () => {
    process.env.GOOGLE_PLAY_CATALOG_ACTIVE = "1";
    asParent();
    noExistingSub();
    hasEverHeldGoogleEntitlementMock.mockRejectedValue(new Error("read failed"));
    athleteCountMock.mockResolvedValue({ count: 1, error: null });

    expect(await renderedText()).toContain("trialEligible:false");
  });

  // FV-801 (replaces "flag off -> does not read Apple/Google history"): Google
  // history is read in every mode so the banner agrees with the checkout action.
  it("flag off -> Apple history is not read; Google history IS read (a REAL Play subscriber is not promised a trial)", async () => {
    asParent();
    noExistingSub();
    athleteCountMock.mockResolvedValue({ count: 1, error: null });
    hasEverHeldAppleEntitlementMock.mockResolvedValue(true);
    hasEverHeldGoogleEntitlementMock.mockResolvedValue(true);

    expect(await renderedText()).toContain("trialEligible:false");
    expect(hasEverHeldAppleEntitlementMock).not.toHaveBeenCalled();
    expect(hasEverHeldGoogleEntitlementMock).toHaveBeenCalledTimes(1);
  });

  it("flag off + no Google history -> trial banner unchanged", async () => {
    asParent();
    noExistingSub();
    athleteCountMock.mockResolvedValue({ count: 1, error: null });
    hasEverHeldGoogleEntitlementMock.mockResolvedValue(false);

    expect(await renderedText()).toContain("trialEligible:true");
  });
});

describe("SubscribePage — duplicate-billing guard (FV-581)", () => {
  const asParent = () =>
    requireSubscriberMock.mockResolvedValue({
      userId: "parent-1",
      profile: { id: "parent-1", role: "parent", first_name: "Kim" },
    });
  const asAdult = () =>
    requireSubscriberMock.mockResolvedValue({
      userId: "adult-1",
      profile: { id: "adult-1", role: "adult_athlete", first_name: "Jordan" },
    });

  const renderPage = async () => {
    const { container, getByTestId, queryByTestId } = render(
      await SubscribePage({ searchParams: Promise.resolve({}) }),
    );
    return { container, getByTestId, queryByTestId, text: container.textContent ?? "" };
  };

  const expectNoBuyAffordances = (
    queryByTestId: (id: string) => HTMLElement | null,
    text: string,
  ) => {
    expect(queryByTestId("subscribe-form-stub")).toBeNull();
    expect(text).not.toMatch(/\$5|\$49|\$3|\$29/);
  };

  describe("status: unknown (an underlying read errored)", () => {
    it("shows a neutral status block on every shell — no buy affordance, no false 'subscribed'", async () => {
      asParent();
      entitlementStateMock.mockResolvedValue({ status: "unknown", provider: null });

      const { getByTestId, queryByTestId, text } = await renderPage();

      // FV-656: neutral copy (no claim about why the read failed) + retry.
      expect(getByTestId("subscribe-status-unknown").textContent).toBe(
        "We couldn’t check your access. Please try again. If you already subscribe, don’t purchase another subscription.Try again",
      );
      expect(getByTestId("subscribe-status-unknown-retry")).toHaveAttribute("href", "/dashboard");
      expectNoBuyAffordances(queryByTestId, text);
      expect(queryByTestId("apple-subscribe-section-stub")).toBeNull();
      expect(queryByTestId("native-shell-subscribe-notice")).toBeNull();
      expect(text).not.toMatch(/you.re (already )?subscribed/i);
    });

    it("shows the same neutral status block even inside the ios-iap shell", async () => {
      asParent();
      shellCapabilityMock.mockReturnValue("ios-iap");
      entitlementStateMock.mockResolvedValue({ status: "unknown", provider: null });

      const { getByTestId, queryByTestId, text } = await renderPage();

      expect(getByTestId("subscribe-status-unknown")).toBeTruthy();
      expectNoBuyAffordances(queryByTestId, text);
      expect(queryByTestId("apple-subscribe-section-stub")).toBeNull();
    });

    it("FV-656: an adult's retry goes back to training (which re-runs the check)", async () => {
      asAdult();
      entitlementStateMock.mockResolvedValue({ status: "unknown", provider: null });

      const { getByTestId } = await renderPage();

      expect(getByTestId("subscribe-status-unknown-retry")).toHaveAttribute("href", "/athlete");
    });
  });

  describe("status: entitled — ios-iap shell", () => {
    it("provider apple → AppleSubscribeSection in manage mode, no plan cards/Subscribe, no $", async () => {
      asParent();
      shellCapabilityMock.mockReturnValue("ios-iap");
      entitlementStateMock.mockResolvedValue({ status: "entitled", provider: "apple" });

      const { getByTestId, queryByTestId, text } = await renderPage();

      const stub = getByTestId("apple-subscribe-section-stub");
      expect(stub).toHaveAttribute("data-mode", "manage");
      expectNoBuyAffordances(queryByTestId, text);
    });

    it("provider stripe → status copy pointing to the web, no in-shell Stripe link", async () => {
      asParent();
      shellCapabilityMock.mockReturnValue("ios-iap");
      entitlementStateMock.mockResolvedValue({ status: "entitled", provider: "stripe" });

      const { getByTestId, queryByTestId, text } = await renderPage();

      expect(getByTestId("subscribe-status-entitled").textContent).toBe(
        "You’re already subscribed. Manage your subscription from a web browser at fromvictoryapp.com.",
      );
      expect(queryByTestId("apple-subscribe-section-stub")).toBeNull();
      expectNoBuyAffordances(queryByTestId, text);
    });

    it("provider google -> status copy points to Android phone management", async () => {
      asParent();
      shellCapabilityMock.mockReturnValue("ios-iap");
      entitlementStateMock.mockResolvedValue({ status: "entitled", provider: "google" });

      const { getByTestId, queryByTestId, text } = await renderPage();

      expect(getByTestId("subscribe-status-entitled").textContent).toBe(
        "You’re subscribed through Google Play. Manage it on your Android phone.",
      );
      expect(queryByTestId("apple-subscribe-section-stub")).toBeNull();
      expectNoBuyAffordances(queryByTestId, text);
    });

    it("provider comp → nothing-to-manage status copy", async () => {
      asParent();
      shellCapabilityMock.mockReturnValue("ios-iap");
      entitlementStateMock.mockResolvedValue({ status: "entitled", provider: "comp" });

      const { getByTestId, queryByTestId, text } = await renderPage();

      expect(getByTestId("subscribe-status-entitled").textContent).toBe(
        // FV-657: free access is access, not a paid subscription.
        "You have access to From Victory.",
      );
      expectNoBuyAffordances(queryByTestId, text);
    });
  });

  describe("status: entitled — web (no native shell)", () => {
    it("provider apple → 'Manage it on your iPhone' status copy, no Stripe checkout", async () => {
      asParent();
      entitlementStateMock.mockResolvedValue({ status: "entitled", provider: "apple" });

      const { getByTestId, queryByTestId, text } = await renderPage();

      expect(getByTestId("subscribe-status-entitled").textContent).toContain(
        "Manage it on your iPhone",
      );
      expect(text).not.toMatch(/stripe/i);
      expect(queryByTestId("apple-subscribe-section-stub")).toBeNull();
      expectNoBuyAffordances(queryByTestId, text);
    });

    it("provider stripe (parent) → status copy + a real link to /dashboard/settings", async () => {
      asParent();
      entitlementStateMock.mockResolvedValue({ status: "entitled", provider: "stripe" });

      const { getByTestId, queryByTestId, text } = await renderPage();

      const card = getByTestId("subscribe-status-entitled");
      expect(card.textContent).toContain("You’re already subscribed.");
      const link = card.querySelector('a[href="/dashboard/settings"]');
      expect(link).not.toBeNull();
      expectNoBuyAffordances(queryByTestId, text);
    });

    it("provider stripe (adult_athlete) → the manage link targets /athlete/settings", async () => {
      asAdult();
      entitlementStateMock.mockResolvedValue({ status: "entitled", provider: "stripe" });

      const { getByTestId } = await renderPage();

      const card = getByTestId("subscribe-status-entitled");
      expect(card.querySelector('a[href="/athlete/settings"]')).not.toBeNull();
      expect(card.querySelector('a[href="/dashboard/settings"]')).toBeNull();
    });

    it("provider comp → nothing-to-manage status copy", async () => {
      asParent();
      entitlementStateMock.mockResolvedValue({ status: "entitled", provider: "comp" });

      const { getByTestId, queryByTestId, text } = await renderPage();

      expect(getByTestId("subscribe-status-entitled").textContent).toBe(
        // FV-657: free access is access, not a paid subscription.
        "You have access to From Victory.",
      );
      expectNoBuyAffordances(queryByTestId, text);
    });

    it("provider google -> Android management status copy, no Stripe checkout", async () => {
      asParent();
      entitlementStateMock.mockResolvedValue({ status: "entitled", provider: "google" });

      const { getByTestId, queryByTestId, text } = await renderPage();

      expect(getByTestId("subscribe-status-entitled").textContent).toContain(
        "Manage it on your Android phone",
      );
      expect(text).not.toMatch(/stripe/i);
      expect(queryByTestId("apple-subscribe-section-stub")).toBeNull();
      expectNoBuyAffordances(queryByTestId, text);
    });
  });

  // FV-584 (KC decision D1): a DEGRADED payer (e.g. past_due Stripe; an
  // Apple row in in_billing_retry was degraded until FV-710 blocked it) resolves to `status: "entitled"` too
  // — this page only ever branches on status/provider, never on the
  // underlying full-vs-degraded level (that fold lives in
  // subscribe-guard.ts, see subscribe-guard.test.ts), so a degraded payer
  // renders the exact same manage/status branch as a full one. This block
  // just pins that the page has no separate/missing branch for it.
  describe("status: entitled from a DEGRADED subscription (FV-584)", () => {
    it("provider stripe (degraded, e.g. past_due) → manage/status copy, not a buy form", async () => {
      asParent();
      entitlementStateMock.mockResolvedValue({ status: "entitled", provider: "stripe" });

      const { getByTestId, queryByTestId, text } = await renderPage();

      const card = getByTestId("subscribe-status-entitled");
      expect(card.textContent).toContain("You’re already subscribed.");
      expectNoBuyAffordances(queryByTestId, text);
    });

    it("provider apple (degraded) → AppleSubscribeSection in manage mode, no Subscribe button", async () => {
      asParent();
      shellCapabilityMock.mockReturnValue("ios-iap");
      entitlementStateMock.mockResolvedValue({ status: "entitled", provider: "apple" });

      const { getByTestId, queryByTestId, text } = await renderPage();

      const stub = getByTestId("apple-subscribe-section-stub");
      expect(stub).toHaveAttribute("data-mode", "manage");
      expectNoBuyAffordances(queryByTestId, text);
    });
  });

  describe("status: entitled — legacy-native shell (FV-657: never told to subscribe)", () => {
    it.each([
      ["stripe", "You’re already subscribed. Manage your subscription from a web browser at fromvictoryapp.com."],
      ["apple", "You’re subscribed through the App Store. Manage it on your iPhone."],
      ["google", "You’re subscribed through Google Play. Manage it on your Android phone."],
      ["comp", "You have access to From Victory."],
      [null, "You have access to From Victory."],
    ] as const)("provider %s → provider status, no subscribe notice, no link", async (provider, copy) => {
      asParent();
      shellCapabilityMock.mockReturnValue("legacy-native");
      entitlementStateMock.mockResolvedValue({ status: "entitled", provider });

      const { getByTestId, queryByTestId, text, container } = await renderPage();

      expect(getByTestId("subscribe-status-entitled").textContent).toBe(copy);
      expect(queryByTestId("native-shell-subscribe-notice")).toBeNull();
      expect(text).not.toMatch(/subscribe to from victory/i);
      expect(getByTestId("subscribe-status-entitled").querySelector("a")).toBeNull();
      expect(queryByTestId("subscribe-different-account-hint")).toBeNull();
      expectNoBuyAffordances(queryByTestId, text);
      void container;
    });
  });

  describe("not_entitled — the different-account hint (FV-657)", () => {
    it.each([null, "legacy-native", "ios-iap"] as const)(
      "shell %s: shows the hint above Sign out",
      async (capability) => {
        asParent();
        shellCapabilityMock.mockReturnValue(capability);
        maybeSingleMock.mockResolvedValue({ data: null, error: null });
        entitlementStateMock.mockResolvedValue({ status: "not_entitled", provider: null });

        const { getByTestId } = await renderPage();

        expect(getByTestId("subscribe-different-account-hint").textContent).toBe(
          "Subscribed with a different account? Sign out, then sign in with that one.",
        );
      },
    );

    it("an unknown status shows its own card, not the hint", async () => {
      asParent();
      entitlementStateMock.mockResolvedValue({ status: "unknown", provider: null });

      const { queryByTestId } = await renderPage();

      expect(queryByTestId("subscribe-different-account-hint")).toBeNull();
    });
  });

  describe("status: not_entitled (unaffected default)", () => {
    it("still renders the ordinary web purchase flow with price copy intact", async () => {
      asParent();
      maybeSingleMock.mockResolvedValue({ data: null, error: null });
      entitlementStateMock.mockResolvedValue({ status: "not_entitled", provider: null });

      const { getByTestId, text } = await renderPage();

      expect(getByTestId("subscribe-form-stub")).toBeTruthy();
      expect(text).toMatch(/\$5\/mo or \$49\/yr/);
    });
  });
});

describe("SubscribePage — Apple upgrade wiring (FV-586, KC decision D3)", () => {
  const asParent = () =>
    requireSubscriberMock.mockResolvedValue({
      userId: "parent-1",
      profile: { id: "parent-1", role: "parent", first_name: "Kim" },
    });

  const renderPage = async () => {
    const { container, getByTestId } = render(await SubscribePage({ searchParams: Promise.resolve({}) }));
    return { container, getByTestId, text: container.textContent ?? "" };
  };

  it("no mapped current product: stays in manage mode, never computes a capacity", async () => {
    asParent();
    shellCapabilityMock.mockReturnValue("ios-iap");
    entitlementStateMock.mockResolvedValue({ status: "entitled", provider: "apple" });
    activeAppleProductIdMock.mockResolvedValue(null);

    const { getByTestId } = await renderPage();

    const stub = getByTestId("apple-subscribe-section-stub");
    expect(stub).toHaveAttribute("data-mode", "manage");
    expect(stub).toHaveAttribute("data-current-apple-capacity", "null");
    // No mapped product id either — the page must forward `null`, never
    // fabricate one.
    expect(stub).toHaveAttribute("data-current-apple-product-id", "null");
    expect(capacityForAppleProductMock).not.toHaveBeenCalled();
  });

  it("mapped product but no configured product exceeds it: stays in manage mode, still forwards the current product id", async () => {
    asParent();
    shellCapabilityMock.mockReturnValue("ios-iap");
    entitlementStateMock.mockResolvedValue({ status: "entitled", provider: "apple" });
    activeAppleProductIdMock.mockResolvedValue("apple.tier3.monthly");
    capacityForAppleProductMock.mockReturnValue(3);
    getConfiguredAppleProductsMock.mockReturnValue([
      { productId: "apple.tier1.monthly", athleteCapacity: 1 },
      { productId: "apple.tier3.monthly", athleteCapacity: 3 },
    ]);

    const { getByTestId } = await renderPage();

    const stub = getByTestId("apple-subscribe-section-stub");
    expect(stub).toHaveAttribute("data-mode", "manage");
    // FV-600: the current product id is resolved regardless of whether an
    // upgrade exists (needed by "manage" mode's own Current Plan block), so
    // it's forwarded here even though there's no upgrade to offer.
    expect(stub).toHaveAttribute("data-current-apple-product-id", "apple.tier3.monthly");
  });

  it("mapped product with a strictly-higher configured product: renders upgrade mode with the current capacity", async () => {
    asParent();
    shellCapabilityMock.mockReturnValue("ios-iap");
    entitlementStateMock.mockResolvedValue({ status: "entitled", provider: "apple" });
    activeAppleProductIdMock.mockResolvedValue("apple.tier1.monthly");
    capacityForAppleProductMock.mockReturnValue(1);
    getConfiguredAppleProductsMock.mockReturnValue([
      { productId: "apple.tier1.monthly", athleteCapacity: 1 },
      { productId: "apple.tier3.monthly", athleteCapacity: 3 },
    ]);

    const { getByTestId } = await renderPage();

    const stub = getByTestId("apple-subscribe-section-stub");
    expect(stub).toHaveAttribute("data-mode", "upgrade");
    expect(stub).toHaveAttribute("data-current-apple-capacity", "1");
    expect(stub).toHaveAttribute("data-current-apple-product-id", "apple.tier1.monthly");
  });

  it("stripe-provider entitled payers never trigger the Apple capacity reads", async () => {
    asParent();
    shellCapabilityMock.mockReturnValue("ios-iap");
    entitlementStateMock.mockResolvedValue({ status: "entitled", provider: "stripe" });

    await renderPage();

    expect(activeAppleProductIdMock).not.toHaveBeenCalled();
  });

  it("a not_entitled payer never triggers the Apple capacity reads", async () => {
    asParent();
    shellCapabilityMock.mockReturnValue("ios-iap");
    maybeSingleMock.mockResolvedValue({ data: null, error: null });
    entitlementStateMock.mockResolvedValue({ status: "not_entitled", provider: null });

    await renderPage();

    expect(activeAppleProductIdMock).not.toHaveBeenCalled();
  });
});

describe("SubscribePage — sign-out exit (FV-644)", () => {
  const asRole = (role: "parent" | "adult_athlete") =>
    requireSubscriberMock.mockResolvedValue({
      userId: `${role}-1`,
      profile: { id: `${role}-1`, role, first_name: "Jordan" },
    });

  const renderBlocked = async (
    role: "parent" | "adult_athlete",
    shell: "ios-iap" | "legacy-native" | null,
  ) => {
    asRole(role);
    maybeSingleMock.mockResolvedValue({ data: null, error: null });
    enforcementEnabledMock.mockReturnValue(true);
    accessLevelMock.mockResolvedValue("blocked");
    shellCapabilityMock.mockReturnValue(shell);
    return render(await SubscribePage({ searchParams: Promise.resolve({}) }));
  };

  for (const role of ["adult_athlete", "parent"] as const) {
    for (const shell of ["ios-iap", "legacy-native", null] as const) {
      it(`a blocked ${role} (shell: ${shell ?? "web"}) can sign out`, async () => {
        const { getByRole, getByTestId } = await renderBlocked(role, shell);
        const button = getByRole("button", { name: "Sign out" });
        expect(button).toHaveAttribute("type", "submit");
        expect(getByTestId("sign-out-btn")).toBe(button);
        // The purchase surface is still there alongside it (AC 3).
        expect(
          shell === "ios-iap"
            ? getByTestId("apple-subscribe-section-stub")
            : shell === "legacy-native"
              ? getByTestId("native-shell-subscribe-notice")
              : getByTestId("subscribe-form-stub"),
        ).not.toBeNull();
      });
    }
  }

  it("an entitled payer browsing /subscribe can also sign out", async () => {
    asRole("adult_athlete");
    maybeSingleMock.mockResolvedValue({
      data: { stripe_customer_id: "cus_1", stripe_subscription_id: "sub_1" },
      error: null,
    });
    enforcementEnabledMock.mockReturnValue(true);
    accessLevelMock.mockResolvedValue("full");
    entitlementStateMock.mockResolvedValue({ status: "entitled", provider: "comp" });
    shellCapabilityMock.mockReturnValue("ios-iap");
    const { getByRole } = render(await SubscribePage({ searchParams: Promise.resolve({}) }));
    expect(getByRole("button", { name: "Sign out" })).not.toBeNull();
  });

  it("Back behavior is unchanged: a blocked adult's Back still targets the public home", async () => {
    const { container } = await renderBlocked("adult_athlete", "ios-iap");
    expect(container.querySelector('a[aria-label="Back to home"]')).toHaveAttribute("href", "/");
  });
});

describe("SubscribePage — account settings route for a blocked adult (FV-645)", () => {
  const asRole = (role: "parent" | "adult_athlete") =>
    requireSubscriberMock.mockResolvedValue({
      userId: `${role}-1`,
      profile: { id: `${role}-1`, role, first_name: "Jordan" },
    });

  const renderBlocked = async (
    role: "parent" | "adult_athlete",
    shell: "ios-iap" | "legacy-native" | null,
  ) => {
    asRole(role);
    maybeSingleMock.mockResolvedValue({ data: null, error: null });
    enforcementEnabledMock.mockReturnValue(true);
    accessLevelMock.mockResolvedValue("blocked");
    shellCapabilityMock.mockReturnValue(shell);
    return render(await SubscribePage({ searchParams: Promise.resolve({}) }));
  };

  for (const shell of ["ios-iap", "legacy-native", null] as const) {
    it(`a blocked adult_athlete (shell: ${shell ?? "web"}) gets a link to account settings, where deletion lives`, async () => {
      const { getByRole, getByTestId } = await renderBlocked("adult_athlete", shell);
      const link = getByRole("link", { name: "Account settings" });
      expect(link).toHaveAttribute("href", "/athlete/settings");
      expect(getByTestId("subscribe-account-settings")).toBe(link);
      // Sign out (FV-644) is still there beside it.
      expect(getByRole("button", { name: "Sign out" })).not.toBeNull();
    });

    it(`a blocked parent (shell: ${shell ?? "web"}) gets no athlete-settings link (they keep /dashboard)`, async () => {
      const { queryByTestId, container } = await renderBlocked("parent", shell);
      expect(queryByTestId("subscribe-account-settings")).toBeNull();
      expect(container.querySelector('a[href="/athlete/settings"]')).toBeNull();
    });
  }

  it("an entitled adult browsing /subscribe sees no extra link (flow unchanged)", async () => {
    asRole("adult_athlete");
    maybeSingleMock.mockResolvedValue({
      data: { stripe_customer_id: "cus_1", stripe_subscription_id: "sub_1" },
      error: null,
    });
    enforcementEnabledMock.mockReturnValue(true);
    accessLevelMock.mockResolvedValue("full");
    entitlementStateMock.mockResolvedValue({ status: "entitled", provider: "comp" });
    shellCapabilityMock.mockReturnValue("ios-iap");
    const { queryByTestId } = render(await SubscribePage({ searchParams: Promise.resolve({}) }));
    expect(queryByTestId("subscribe-account-settings")).toBeNull();
  });

  it("a blocked adult still gets the link when the entitlement status read is unknown", async () => {
    entitlementStateMock.mockResolvedValue({ status: "unknown", provider: null });
    const { getByRole, getByTestId } = await renderBlocked("adult_athlete", "ios-iap");
    expect(getByTestId("subscribe-status-unknown")).not.toBeNull();
    expect(getByRole("link", { name: "Account settings" })).toHaveAttribute(
      "href",
      "/athlete/settings",
    );
  });

  it("gating off: an adult is never blocked, so the link does not appear", async () => {
    asRole("adult_athlete");
    maybeSingleMock.mockResolvedValue({ data: null, error: null });
    enforcementEnabledMock.mockReturnValue(false);
    const { queryByTestId } = render(await SubscribePage({ searchParams: Promise.resolve({}) }));
    expect(queryByTestId("subscribe-account-settings")).toBeNull();
  });

  it("the link adds no price, checkout, or Stripe reference inside the legacy-native shell", async () => {
    const { container } = await renderBlocked("adult_athlete", "legacy-native");
    expect(container.textContent).not.toMatch(/\$|stripe|checkout/i);
    expect(container.querySelector('a[href*="stripe"]')).toBeNull();
  });
});

describe("SubscribePage — android-play renders exactly like legacy-native (FV-659)", () => {
  const asParent = () =>
    requireSubscriberMock.mockResolvedValue({
      userId: "parent-1",
      profile: { id: "parent-1", role: "parent", first_name: "Kim" },
    });

  async function htmlFor(capability: "legacy-native" | "android-play") {
    shellCapabilityMock.mockReturnValue(capability);
    const { container } = render(await SubscribePage({ searchParams: Promise.resolve({}) }));
    const html = container.innerHTML;
    cleanup();
    return html;
  }

  it("not_entitled: identical markup — compliance notice, no price, no form, no Apple section", async () => {
    asParent();
    maybeSingleMock.mockResolvedValue({ data: null, error: null });
    entitlementStateMock.mockResolvedValue({ status: "not_entitled", provider: null });

    const legacy = await htmlFor("legacy-native");
    const play = await htmlFor("android-play");

    expect(play).toBe(legacy);
    expect(play).toContain("native-shell-subscribe-notice");
    expect(play).not.toContain("subscribe-form-stub");
    expect(play).not.toContain("apple-subscribe-section-stub");
    expect(play).not.toMatch(/\$5|\$49|\$3|\$29/);
  });

  it.each(["stripe", "apple", "google", "comp", null] as const)(
    "entitled via %s: identical markup, provider status with no subscribe prompt",
    async (provider) => {
      asParent();
      entitlementStateMock.mockResolvedValue({ status: "entitled", provider });

      const legacy = await htmlFor("legacy-native");
      const play = await htmlFor("android-play");

      expect(play).toBe(legacy);
      expect(play).toContain("subscribe-status-entitled");
      expect(play).not.toContain("native-shell-subscribe-notice");
    },
  );

  it("android-play never reads the Apple product (ios-iap only)", async () => {
    asParent();
    entitlementStateMock.mockResolvedValue({ status: "entitled", provider: "apple" });
    await htmlFor("android-play");
    expect(activeAppleProductIdMock).not.toHaveBeenCalled();
  });
});

describe("SubscribePage — android-play + catalog-on eligibility and picker defaults (FV-665)", () => {
  const asParent = () =>
    requireSubscriberMock.mockResolvedValue({
      userId: "parent-1",
      profile: { id: "parent-1", role: "parent", first_name: "Kim" },
    });
  const asAdult = () =>
    requireSubscriberMock.mockResolvedValue({
      userId: "adult-1",
      profile: { id: "adult-1", role: "adult_athlete", first_name: "Jordan" },
    });

  it("parent not_entitled: renders Google Play purchase section with min/default athlete count from linked athletes", async () => {
    process.env.GOOGLE_PLAY_CATALOG_ACTIVE = "1";
    asParent();
    shellCapabilityMock.mockReturnValue("android-play");
    maybeSingleMock.mockResolvedValue({ data: null, error: null });
    entitlementStateMock.mockResolvedValue({ status: "not_entitled", provider: null });
    athleteCountMock.mockResolvedValue({ count: 3, error: null });

    const { getByTestId } = await (async () => {
      const rendered = render(await SubscribePage({ searchParams: Promise.resolve({}) }));
      return rendered;
    })();
    const stub = getByTestId("google-play-subscribe-section-stub");
    expect(stub).toHaveAttribute("data-mode", "purchase");
    expect(stub).toHaveAttribute("data-min-athlete-count", "3");
    expect(stub).toHaveAttribute("data-show-athlete-picker", "true");
  });

  it("adult not_entitled: hides athlete picker and forces 1-athlete plan", async () => {
    process.env.GOOGLE_PLAY_CATALOG_ACTIVE = "1";
    asAdult();
    shellCapabilityMock.mockReturnValue("android-play");
    maybeSingleMock.mockResolvedValue({ data: null, error: null });
    entitlementStateMock.mockResolvedValue({ status: "not_entitled", provider: null });

    const { getByTestId } = render(
      await SubscribePage({ searchParams: Promise.resolve({}) }),
    );
    const stub = getByTestId("google-play-subscribe-section-stub");
    expect(stub).toHaveAttribute("data-min-athlete-count", "1");
    expect(stub).toHaveAttribute("data-show-athlete-picker", "false");
  });

  it("Stripe entitlement: keeps restricted-shell status path and does not render Google Play purchase UI", async () => {
    process.env.GOOGLE_PLAY_CATALOG_ACTIVE = "1";
    asParent();
    shellCapabilityMock.mockReturnValue("android-play");
    entitlementStateMock.mockResolvedValue({ status: "entitled", provider: "stripe" });

    const { queryByTestId } = render(
      await SubscribePage({ searchParams: Promise.resolve({}) }),
    );
    expect(queryByTestId("google-play-subscribe-section-stub")).toBeNull();
    expect(screen.getByTestId("subscribe-status-entitled")).toHaveTextContent(
      "You’re already subscribed. Manage your subscription from a web browser at fromvictoryapp.com.",
    );
  });
});

describe("SubscribePage — failed-payment notice (FV-710)", () => {
  async function renderAs(role: "parent" | "adult_athlete") {
    requireSubscriberMock.mockResolvedValue({
      userId: "payer-1",
      profile: { id: "payer-1", role, first_name: "Kim" },
    });
    maybeSingleMock.mockResolvedValue({ data: null, error: null });
    const jsx = await SubscribePage({ searchParams: Promise.resolve({}) });
    return render(jsx);
  }

  it("shows no notice when there is no billing issue", async () => {
    const { queryByTestId } = await renderAs("parent");
    expect(queryByTestId("subscribe-payment-issue")).toBeNull();
  });

  it("shows the lapsed Apple notice (text-only fix, no link) for a not_entitled payer", async () => {
    billingIssueMock.mockResolvedValue({ provider: "apple", stage: "lapsed" });
    const { getByTestId, queryByTestId } = await renderAs("parent");
    const notice = getByTestId("subscribe-payment-issue");
    expect(notice).toHaveAttribute("role", "status");
    expect(notice.textContent).toContain("Training is paused because your last payment didn't go through.");
    expect(notice.textContent).toContain("Payment & Shipping");
    expect(notice.querySelector("a")).toBeNull();
    expect(queryByTestId("subscribe-payment-issue-fix")).toBeNull();
  });

  it("shows the grace notice with a settings link beside the entitled Stripe card on web", async () => {
    entitlementStateMock.mockResolvedValue({ status: "entitled", provider: "stripe" });
    billingIssueMock.mockResolvedValue({ provider: "stripe", stage: "grace" });
    const { getByTestId } = await renderAs("parent");
    expect(getByTestId("subscribe-payment-issue").textContent).toContain(
      "Your last payment didn't go through.",
    );
    expect(getByTestId("subscribe-payment-issue-fix")).toHaveAttribute(
      "href",
      "/dashboard/settings",
    );
  });

  it("points an adult athlete's Stripe fix at /athlete/settings", async () => {
    entitlementStateMock.mockResolvedValue({ status: "entitled", provider: "stripe" });
    billingIssueMock.mockResolvedValue({ provider: "stripe", stage: "grace" });
    const { getByTestId } = await renderAs("adult_athlete");
    expect(getByTestId("subscribe-payment-issue-fix")).toHaveAttribute(
      "href",
      "/athlete/settings",
    );
  });

  it("Stripe grace in a native shell: no link, browser instruction, no price", async () => {
    shellCapabilityMock.mockReturnValue("legacy-native");
    entitlementStateMock.mockResolvedValue({ status: "entitled", provider: "stripe" });
    billingIssueMock.mockResolvedValue({ provider: "stripe", stage: "grace" });
    const { getByTestId } = await renderAs("parent");
    const notice = getByTestId("subscribe-payment-issue");
    expect(notice.querySelector("a")).toBeNull();
    expect(notice.textContent).toContain("web browser at fromvictoryapp.com");
    expect(notice.textContent).not.toMatch(/\$\d/);
  });

  it("does not show a grace notice when the payer is not entitled", async () => {
    billingIssueMock.mockResolvedValue({ provider: "apple", stage: "grace" });
    const { queryByTestId } = await renderAs("parent");
    expect(queryByTestId("subscribe-payment-issue")).toBeNull();
  });

  it("does not read or show anything when the entitlement status is unknown", async () => {
    entitlementStateMock.mockResolvedValue({ status: "unknown", provider: null });
    billingIssueMock.mockResolvedValue({ provider: "apple", stage: "lapsed" });
    const { queryByTestId } = await renderAs("parent");
    expect(queryByTestId("subscribe-payment-issue")).toBeNull();
    expect(billingIssueMock).not.toHaveBeenCalled();
  });
});
