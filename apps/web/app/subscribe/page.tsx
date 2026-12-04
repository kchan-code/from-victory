import { type ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";

import { requireSubscriber } from "@/lib/auth/guards";
import { createCheckoutSession, createAdultCheckoutSession } from "@/lib/actions/subscription";
import { getRequestShellCapability } from "@/lib/native-shell";
import { isRestrictedShell } from "@/lib/native-shell-restricted";
import {
  getActiveAppleProductId,
  hasAnyAppleSubscriptionHistory,
  hasEverHeldAppleEntitlement,
} from "@/lib/subscriptions/apple";
import { capacityForAppleProduct } from "@/lib/subscriptions/apple-capacity";
import { getConfiguredAppleProducts } from "@/lib/subscriptions/apple-products";
import { getParentAccessLevel } from "@/lib/subscriptions/access";
import { isSubscriptionEnforcementEnabled } from "@/lib/subscriptions/enforce";
import { hasEverHeldGoogleEntitlement } from "@/lib/subscriptions/google";
import {
  GOOGLE_PLAY_CATALOG,
} from "@/lib/subscriptions/google-product-catalog";
import { getPayerBillingIssue } from "@/lib/subscriptions/billing-issue";
import { PaymentIssueNotice } from "@/components/billing/PaymentIssueNotice";
import { getSubscribeEntitlementState } from "@/lib/subscriptions/subscribe-guard";
import { createClient } from "@/lib/supabase/server";
import { isGooglePlayActiveForPayer } from "@/lib/subscriptions/google-play-pilot";
import { createServiceClient } from "@/lib/supabase/service";
import { SubscribeForm } from "@/components/subscribe/SubscribeForm";
import { AppleSubscribeSection } from "@/components/subscribe/AppleSubscribeSection";
import { GooglePlaySubscribeSection } from "@/components/subscribe/GooglePlaySubscribeSection";
import { ClearOfflinePregameOnMount } from "@/components/pregame/ClearOfflinePregameOnMount";
import { SignOutButton } from "@/components/auth/SignOutButton";

export const metadata = {
  title: "Subscribe",
};

type Props = {
  searchParams: Promise<{ status?: string }>;
};

/**
 * Shared "calm status card" shell (role="status", charcoal/hairline card —
 * the same pattern already used by the legacy-native notice and the Apple
 * "unavailable" state) for the FV-581 entitled/unknown branches below.
 */
function StatusCard({
  testId,
  children,
}: {
  testId: string;
  children: ReactNode;
}) {
  return (
    <div
      role="status"
      data-testid={testId}
      className="bg-charcoal border border-hairline rounded-xl px-5 py-5"
    >
      {children}
    </div>
  );
}

export default async function SubscribePage(props: Props) {
  const searchParams = await props.searchParams;
  const { userId, profile } = await requireSubscriber();

  // FV-442: reused below for the trial gate (FV-574), the price paragraph,
  // and the SubscribeForm prop so the adult_athlete check isn't recomputed.
  const isAdult = profile.role === "adult_athlete";

  // FV-581 (decision record §4.4 "duplicate-billing guard"): a payer already
  // entitled through ANY provider must never see a fresh buy button — this
  // single server-computed state branches the whole content region below
  // into the purchase flow (not_entitled), management/status copy
  // (entitled), or a neutral fail-safe (unknown — an underlying read
  // errored; never treated as "go ahead and buy").
  const entitlementState = await getSubscribeEntitlementState(userId);

  // Trial-eligibility reads are a purchase-flow-only concern — an entitled
  // or unknown-status payer never reaches the trial banner or SubscribeForm,
  // so skip these reads entirely rather than run them for no reason.
  let trialEligible = false;
  let parentAthleteCount: number | null = null;
  if (entitlementState.status === "not_entitled") {
    // Derive trial eligibility server-side: no existing subscriptions row →
    // first-time subscriber → eligible. Reuses the same RLS-scoped client pattern
    // as the checkout action. We only need to know whether the row exists — we
    // don't need any column values — so select a minimal field.
    const supabase = await createClient();
    const { data: existingSub, error: subReadError } = await supabase
      .from("subscriptions")
      .select("stripe_subscription_id")
      .eq("parent_id", userId)
      .maybeSingle();
    const hadStripeSubscriptionBeforeCheckout =
      existingSub?.stripe_subscription_id !== null &&
      existingSub?.stripe_subscription_id !== undefined;

    // FV-574: the 7-day trial applies only to one-athlete checkouts, so the
    // banner (a consumer-protection disclosure — see SubscribeForm) must not
    // promise it to a multi-athlete family. Mirror the checkout action's
    // condition: parents qualify with at most one linked athlete (0 athletes
    // floors to a 1-seat checkout); adults are always quantity 1. Fail closed
    // on a count read error — never promise a trial the action (the
    // authoritative gate) might not grant.
    let trialQuantityEligible: boolean;
    if (isAdult) {
      trialQuantityEligible = true;
    } else if (hadStripeSubscriptionBeforeCheckout || subReadError !== null) {
      // Returning subscriber (or unreadable sub row): the banner is hidden
      // regardless, so skip the count read entirely (qa perf note, PR #513).
      trialQuantityEligible = false;
    } else {
      const athleteCountResult = await supabase
        .from("parent_athlete_links")
        .select("athlete_id", { count: "exact", head: true })
        .eq("parent_id", userId);
      parentAthleteCount = athleteCountResult.count ?? 0;
      trialQuantityEligible =
        athleteCountResult.error === null &&
        (athleteCountResult.count ?? 0) <= 1;
    }

    // Fail closed on a read error: never promise a trial the action (the
    // authoritative gate) might not grant.
    let appleEverHeld = false;
    let googleEverHeld = false;
    let providerHistoryReadError = false;
    if (subReadError === null && !hadStripeSubscriptionBeforeCheckout) {
      try {
        const service = createServiceClient();
        // Apple history stays behind the Google-active gate (unchanged).
        if (await isGooglePlayActiveForPayer(service, userId)) {
          appleEverHeld = await hasEverHeldAppleEntitlement(service, userId);
        }
        // FV-801: Google history is read in every mode (a verified real
        // subscription is history whatever the billing flags say), matching
        // the checkout action, which is the authoritative trial gate.
        googleEverHeld = await hasEverHeldGoogleEntitlement(service, userId);
      } catch {
        providerHistoryReadError = true;
      }
    }

    trialEligible =
      subReadError === null &&
      !hadStripeSubscriptionBeforeCheckout &&
      trialQuantityEligible &&
      !providerHistoryReadError &&
      !appleEverHeld &&
      !googleEverHeld;
  }

  // FV-710: failed-payment notice. `lapsed` always shows (this is where a
  // blocked payer lands); `grace` only alongside the "entitled" status card
  // (a grace payer is still entitled). Skipped when the status itself is
  // unreadable — that card is already the neutral, no-guess state.
  const billingIssue =
    entitlementState.status === "unknown"
      ? null
      : await getPayerBillingIssue(userId);
  const showBillingIssue =
    billingIssue !== null &&
    (billingIssue.stage === "lapsed" || entitlementState.status === "entitled");

  const wasCanceled = searchParams.status === "canceled";

  // Google Play "no in-app purchase" compliance: inside the Capacitor shell,
  // checkout.stripe.com has no reachable path (it's deliberately not in
  // allowNavigation — see apps/native/capacitor.config.ts), so this page
  // must not show a price, a checkout button, or a link toward Stripe. FV-572
  // additionally distinguishes an iOS build capable of a native StoreKit
  // purchase surface ("ios-iap") from every other/older native shell
  // ("legacy-native", restricted, unchanged) — see getRequestShellCapability().
  const shellCapability = await getRequestShellCapability();
  const androidPlayCatalogEnabled =
    shellCapability === "android-play" &&
    (await isGooglePlayActiveForPayer(createServiceClient(), userId));
  const googlePlayUiEnabled =
    androidPlayCatalogEnabled &&
    (entitlementState.status === "not_entitled" ||
      (entitlementState.status === "entitled" &&
        entitlementState.provider === "google"));
  const nativeShell = shellCapability !== null;
  let hasPriorAppleSubscription = false;
  if (shellCapability === "ios-iap" && entitlementState.status === "not_entitled") {
    try {
      hasPriorAppleSubscription = await hasAnyAppleSubscriptionHistory(
        createServiceClient(),
        userId,
      );
    } catch (error) {
      console.error(
        "[subscribe] Apple subscription history read failed; defaulting to first-time copy.",
        error,
      );
      // Fail open for copy only: if this read fails, keep first-time wording.
      hasPriorAppleSubscription = false;
    }
  }

  if (googlePlayUiEnabled && !isAdult && parentAthleteCount === null) {
    const supabase = await createClient();
    const athleteCountResult = await supabase
      .from("parent_athlete_links")
      .select("athlete_id", { count: "exact", head: true })
      .eq("parent_id", userId);
    parentAthleteCount =
      athleteCountResult.error === null ? (athleteCountResult.count ?? 0) : 0;
  }

  // FV-464: when subscription enforcement would bounce this user straight
  // back here, the app targets below are a dead loop — send them to the
  // public home instead. Mirrors the exact condition requireActiveAccess uses.
  const wouldBounce =
    isSubscriptionEnforcementEnabled() &&
    (await getParentAccessLevel(userId)) === "blocked";

  // Role-aware navigation targets.
  const dashboardHref = wouldBounce ? "/" : isAdult ? "/athlete" : "/dashboard";
  // FV-328: the aria-label must match the destination (the href is role-aware).
  const backLabel = wouldBounce
    ? "Back to home"
    : isAdult
      ? "Back to training"
      : "Back to dashboard";

  // Role-aware checkout action.
  const checkoutAction = isAdult
    ? createAdultCheckoutSession
    : createCheckoutSession;

  // FV-586 (KC decision D3, 2026-09-17): an Apple-entitled payer on the
  // ios-iap shell may upgrade to a strictly-higher-capacity product — see
  // AppleSubscribeSection's "upgrade" mode. Resolved here, not in the
  // component, because both the current product's capacity
  // (getActiveAppleProductId + capacityForAppleProduct) and the configured
  // product catalog are server-side/env concerns. getActiveAppleProductId
  // resolves Production, or Sandbox for an allowlisted payer (record §4.9,
  // FV-596) — same rule the entitlement gate used to grant `entitlementState`
  // above. `null` (unmapped current product, or no configured product
  // actually exceeds it) falls back to the existing "manage" state — never a
  // buy affordance without a real upgrade to offer.
  //
  // FV-600: `appleCurrentProductId`/`appleCurrentCapacity` are hoisted out of
  // the upgrade-only check below (no new reads — both were already computed
  // unconditionally whenever this whole block runs) so the "Current plan"
  // block in AppleSubscribeSection's manage/upgrade view has the same data
  // regardless of whether an upgrade happens to be available.
  let appleCurrentProductId: string | null = null;
  let appleCurrentCapacity: number | null = null;
  let appleUpgradeCapacity: number | null = null;
  if (
    shellCapability === "ios-iap" &&
    entitlementState.status === "entitled" &&
    entitlementState.provider === "apple"
  ) {
    const service = createServiceClient();
    appleCurrentProductId = await getActiveAppleProductId(service, userId);
    appleCurrentCapacity = appleCurrentProductId
      ? capacityForAppleProduct(appleCurrentProductId)
      : null;
    if (appleCurrentCapacity !== null) {
      // Narrow to a local `const` so the closure below can't be flagged as
      // possibly-null (`let` narrowing doesn't cross a function boundary).
      const capacity = appleCurrentCapacity;
      const hasUpgradeProduct = getConfiguredAppleProducts().some(
        (product) => product.athleteCapacity > capacity,
      );
      if (hasUpgradeProduct) {
        appleUpgradeCapacity = capacity;
      }
    }
  }

  return (
    <main id="main-content" className="min-h-screen bg-onyx px-5 py-10 sm:px-8">
      {/* FV-625/FV-636: a blocked payer lands here from every gated training
          surface (requireActiveAccess sends a blocked adult_athlete or parent
          to /subscribe) — revoke this device's offline pregame, as
          /athlete/paused does for a minor. Only on a CONFIRMED lapse: an
          entitled payer keeps theirs, and FV-656 — a status that couldn't be
          read ("unknown"; wouldBounce is fail-closed) revokes nothing. */}
      {wouldBounce &&
      (entitlementState.status === "not_entitled" ||
        (entitlementState.status === "entitled" &&
          entitlementState.accessPaused === true)) ? (
        /* FV-710: accessPaused (live App Store subscription, payment failing
           past grace) is also a CONFIRMED block, so it revokes too. */
        <ClearOfflinePregameOnMount />
      ) : null}
      <div className="mx-auto max-w-[560px]">
        {/* Header */}
        <header className="flex items-center justify-between mb-12">
          <Link href={dashboardHref} aria-label={backLabel}>
            <Image
              src="/logo-stacked.svg"
              alt="From Victory"
              width={105}
              height={60}
              className="h-14 w-auto"
              priority
            />
          </Link>
          <Link
            href={dashboardHref}
            className="font-heading font-semibold text-[14px] text-cream/70 hover:text-cream bg-charcoal border border-hairline rounded-pill px-5 py-2.5 transition-colors duration-fast ease-out no-underline"
          >
            Back
          </Link>
        </header>

        {/* Canceled note */}
        {wasCanceled ? (
          <div
            role="status"
            className="mb-8 bg-charcoal border border-hairline rounded-xl px-5 py-4"
          >
            <p className="font-body text-cream/70 text-[14px] leading-relaxed">
              Checkout canceled. No charge was made. Pick a plan
              when you&rsquo;re ready.
            </p>
          </div>
        ) : null}

        {/* Heading block */}
        <section className="mb-10">
          <p className="font-mono font-semibold uppercase tracking-[0.18em] text-[11px] text-gold mb-3">
            Subscription
          </p>
          <h1 className="font-display font-extrabold uppercase tracking-[0.04em] text-cream text-[36px] sm:text-[44px] leading-[1.05] mb-4">
            Train every day.
          </h1>
          <p className="font-body text-cream/70 text-[15px] leading-relaxed max-w-[42ch]">
            {/* FV-581 price-leak guard: an already-entitled (or
                unknown-status) payer must never see a dollar figure here —
                same price-free copy the native shells already use. Only the
                not_entitled purchase flow keeps today's priced copy. */}
            {nativeShell || entitlementState.status !== "not_entitled" ? (
              <>
                Daily mental-toughness training with faith built
                in. One session per day combining a mental skill
                and a scripture foundation.
              </>
            ) : isAdult ? (
              <>
                $5/mo or $49/yr. Cancel any time. Daily mental-toughness
                training with faith built in. One session per day
                combining a mental skill and a scripture foundation.
              </>
            ) : (
              <>
                $5/mo or $49/yr for your first athlete; $3/mo or $29/yr for
                each additional athlete. Daily mental-toughness training with
                faith built in. One session per day combining a
                mental skill and a scripture foundation.
              </>
            )}
          </p>
        </section>

        {showBillingIssue && billingIssue ? (
          <PaymentIssueNotice
            issue={billingIssue}
            nativeShell={nativeShell}
            manageHref={isAdult ? "/athlete/settings" : "/dashboard/settings"}
            testId="subscribe-payment-issue"
            className="mb-8"
          />
        ) : null}

        {/* FV-581 (decision record §4.4 "duplicate-billing guard"): the main
            content region below is keyed FIRST on server-computed
            entitlement status, THEN (within not_entitled and entitled) on
            shell capability. "unknown" (an underlying read errored) is
            fail-safe: same neutral status on every shell, never a buy
            affordance, never a false "you're subscribed." */}
        {entitlementState.status === "unknown" ? (
          <StatusCard testId="subscribe-status-unknown">
            {/* FV-656: neutral — no claim about why the read failed, no buy
                affordance, and a retry back to the payer's home (which
                re-runs the access check). */}
            <p className="font-body text-cream/70 text-[15px] leading-relaxed mb-4">
              We couldn&rsquo;t check your access. Please try again. If you
              already subscribe, don&rsquo;t purchase another subscription.
            </p>
            {/* A plain <a>, not <Link>: retry must be a full request so the
                access check re-runs (a client-side navigation can be served from
                the router cache and show the same unknown state again). */}
            <a
              href={isAdult ? "/athlete" : "/dashboard"}
              data-testid="subscribe-status-unknown-retry"
              className="inline-flex items-center justify-center font-heading font-semibold text-[14px] text-onyx bg-gold border border-gold rounded-pill px-5 min-h-[44px] no-underline hover:bg-gold-bright transition-colors duration-base ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold focus-visible:ring-offset-2 focus-visible:ring-offset-onyx"
            >
              Try again
            </a>
          </StatusCard>
        ) : entitlementState.status === "not_entitled" ? (
          /* Capability-based branch (FV-572, record §4.8) — BYTE-IDENTICAL
             to the pre-FV-581 purchase flow:
               - "legacy-native": today's Capacitor compliance notice — no
                 price, no button, no link toward Stripe Checkout. BYTE-
                 IDENTICAL to the prior single-branch copy (pinned by test).
               - "ios-iap": an iOS build capable of the native StoreKit
                 purchase surface — render AppleSubscribeSection.
               - null: ordinary web/PWA flow — completely unchanged. */
          googlePlayUiEnabled ? (
            <GooglePlaySubscribeSection
              mode="purchase"
              trialEligible={trialEligible}
              minAthleteCount={
                isAdult
                  ? 1
                  : Math.min(5, Math.max(1, parentAthleteCount ?? 1))
              }
              showAthletePicker={!isAdult}
              catalog={GOOGLE_PLAY_CATALOG.map((entry) => ({
                productId: entry.productId,
                basePlanId: entry.basePlanId,
                athleteCapacity: entry.athleteCapacity,
                interval: entry.interval,
                trialOfferId: entry.trialOfferId,
              }))}
              dashboardHref={dashboardHref}
            />
          ) : isRestrictedShell(shellCapability) ? (
            <div
              role="status"
              data-testid="native-shell-subscribe-notice"
              className="bg-charcoal border border-hairline rounded-xl px-5 py-5"
            >
              <p className="font-body text-cream/70 text-[15px] leading-relaxed">
                Subscribe to From Victory from a web browser at
                fromvictoryapp.com.
              </p>
            </div>
          ) : shellCapability === "ios-iap" ? (
            <AppleSubscribeSection
              hasPriorAppleSubscription={hasPriorAppleSubscription}
            />
          ) : (
            <>
              {/* Plan selector form — trialEligible controls the trial banner */}
              <SubscribeForm
                trialEligible={trialEligible}
                action={checkoutAction}
                isAdult={isAdult}
              />

              {/* Footer trust note */}
              <p className="mt-8 font-body text-cream/55 text-[13px] text-center leading-relaxed">
                Billed securely through Stripe. Cancel any time from your
                account settings.
              </p>
            </>
          )
        ) : /* entitlementState.status === "entitled" */
        isRestrictedShell(shellCapability) ? (
          /* FV-657: an entitled payer inside the Android app is never told to
             subscribe. Provider-specific status, still with no link and no
             price (record §4.4 + Google Play "no in-app purchase" scope). */
          <StatusCard testId="subscribe-status-entitled">
            <p className="font-body text-cream/70 text-[15px] leading-relaxed">
              {entitlementState.provider === "stripe" ? (
                <>
                  You&rsquo;re already subscribed. Manage your subscription
                  from a web browser at fromvictoryapp.com.
                </>
              ) : entitlementState.provider === "google" ? (
                <>You&rsquo;re subscribed through Google Play. Manage it on your Android phone.</>
              ) : entitlementState.provider === "apple" ? (
                <>
                  You&rsquo;re subscribed through the App Store. Manage it on
                  your iPhone.
                </>
              ) : (
                <>You have access to From Victory.</>
              )}
            </p>
          </StatusCard>
        ) : shellCapability === "ios-iap" ? (
          entitlementState.provider === "apple" ? (
            appleUpgradeCapacity !== null ? (
              <AppleSubscribeSection
                mode="upgrade"
                currentAppleCapacity={appleUpgradeCapacity}
                currentAppleProductId={appleCurrentProductId ?? undefined}
              />
            ) : (
              <AppleSubscribeSection
                mode="manage"
                currentAppleCapacity={appleCurrentCapacity ?? undefined}
                currentAppleProductId={appleCurrentProductId ?? undefined}
              />
            )
          ) : entitlementState.provider === "stripe" ? (
            <StatusCard testId="subscribe-status-entitled">
              <p className="font-body text-cream/70 text-[15px] leading-relaxed">
                You&rsquo;re already subscribed. Manage your subscription
                from a web browser at fromvictoryapp.com.
              </p>
            </StatusCard>
          ) : entitlementState.provider === "google" ? (
            <StatusCard testId="subscribe-status-entitled">
              <p className="font-body text-cream/70 text-[15px] leading-relaxed">
                You&rsquo;re subscribed through Google Play. Manage it on your Android phone.
              </p>
            </StatusCard>
          ) : (
            <StatusCard testId="subscribe-status-entitled">
              {/* FV-657: comp/free access is access, not a paid subscription. */}
              <p className="font-body text-cream/70 text-[15px] leading-relaxed">
                You have access to From Victory.
              </p>
            </StatusCard>
          )
        ) : entitlementState.provider === "apple" ? (
          <StatusCard testId="subscribe-status-entitled">
            <p className="font-body text-cream/70 text-[15px] leading-relaxed">
              You&rsquo;re subscribed through the App Store.
              Manage it on your iPhone.
            </p>
          </StatusCard>
        ) : entitlementState.provider === "google" ? (
          <StatusCard testId="subscribe-status-entitled">
            <p className="font-body text-cream/70 text-[15px] leading-relaxed">
              You&rsquo;re subscribed through Google Play.
              Manage it on your Android phone.
            </p>
          </StatusCard>
        ) : entitlementState.provider === "stripe" ? (
          <StatusCard testId="subscribe-status-entitled">
            <p className="font-body text-cream/70 text-[15px] leading-relaxed mb-4">
              You&rsquo;re already subscribed.
            </p>
            <Link
              href={isAdult ? "/athlete/settings" : "/dashboard/settings"}
              className="inline-flex items-center justify-center font-heading font-semibold text-[14px] text-onyx bg-gold border border-gold rounded-pill px-5 min-h-[44px] no-underline hover:bg-gold-bright transition-colors duration-base ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold focus-visible:ring-offset-2 focus-visible:ring-offset-onyx"
            >
              Manage subscription
            </Link>
          </StatusCard>
        ) : (
          <StatusCard testId="subscribe-status-entitled">
            {/* FV-657: comp/free access is access, not a paid subscription. */}
            <p className="font-body text-cream/70 text-[15px] leading-relaxed">
              You have access to From Victory.
            </p>
          </StatusCard>
        )}

        {/* FV-644: every payer on this page can sign out. In the native shell
            a blocked adult_athlete has no other exit: Back goes to "/", the
            shell's entry router sends "/" to /athlete, and requireActiveAccess
            sends a blocked payer straight back here. SignOutButton (FV-154)
            clears the offline athlete/pregame caches before the signOut action
            redirects (to /signin in-shell, "/" on the web). */}
        <div className="mt-10 border-t border-hairline pt-8">
          {/* FV-657: landing here doesn't prove there's no subscription — the
              most common cause is being signed in to a different account
              (KC, 2026-11-10). Only when this account isn't entitled; an
              unknown status already has its own card. */}
          {entitlementState.status === "not_entitled" ? (
            <p
              data-testid="subscribe-different-account-hint"
              className="mb-4 font-body text-[14px] leading-relaxed text-cream/70 text-center"
            >
              Subscribed with a different account? Sign out, then sign in with
              that one.
            </p>
          ) : null}
          {/* FV-645: a blocked adult_athlete also needs a route to account
              settings, where account deletion lives (App Review 5.1.1(v)).
              /athlete/settings is not subscription-gated, but in the native
              shell nothing linked to it from here. Blocked adults only: an
              entitled adult reaches settings through /athlete, and a parent
              through /dashboard, so their flows are unchanged. */}
          {isAdult && wouldBounce ? (
            <Link
              href="/athlete/settings"
              data-testid="subscribe-account-settings"
              className="mb-3 inline-flex items-center justify-center w-full min-h-[44px] rounded-[12px] border border-hairline bg-charcoal px-5 py-4 font-heading text-[14px] font-semibold text-cream/60 no-underline transition-colors duration-fast ease-out hover:text-cream hover:border-cream/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/50 focus-visible:ring-offset-2 focus-visible:ring-offset-onyx active:scale-[0.99]"
            >
              Account settings
            </Link>
          ) : null}
          {/* FV-766: adult-only page (requireSubscriber); same-tab link. */}
          <Link
            href="/help"
            data-testid="subscribe-help-link"
            className="mb-3 inline-flex items-center justify-center w-full min-h-[44px] rounded-[12px] border border-hairline bg-charcoal px-5 py-4 font-heading text-[14px] font-semibold text-cream/60 no-underline transition-colors duration-fast ease-out hover:text-cream hover:border-cream/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/50 focus-visible:ring-offset-2 focus-visible:ring-offset-onyx active:scale-[0.99]"
          >
            Billing help
          </Link>
          <SignOutButton className="inline-flex items-center justify-center w-full min-h-[44px] rounded-[12px] border border-hairline bg-charcoal px-5 py-4 font-heading text-[14px] font-semibold text-cream/60 transition-colors duration-fast ease-out hover:text-cream hover:border-cream/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/50 focus-visible:ring-offset-2 focus-visible:ring-offset-onyx active:scale-[0.99]" />
        </div>
      </div>
    </main>
  );
}
