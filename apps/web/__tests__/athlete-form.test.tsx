/**
 * @vitest-environment jsdom
 *
 * RTL tests for AthleteForm's FV-586 (KC decision D3) trial-to-family
 * confirmation block, plus the pre-existing capacity/generic-error rendering
 * it now shares a code-switch with.
 *
 * `useFormState` is shimmed (same pattern as subscribe-form.test.tsx /
 * dashboard-seat-selection.test.tsx — Next aliases react-dom to a canary
 * build the plain npm package Vitest resolves doesn't export) with a
 * test-controllable override so each case can assert the render for a given
 * `CreateAthleteState` WITHOUT actually submitting a form through jsdom
 * (this codebase's established pattern — see the shim's own tests above for
 * precedent: they only ever assert pre-submission markup).
 */

import type { ComponentProps } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";

import type { CreateAthleteState } from "@/lib/actions/athletes";

const { formStateOverride } = vi.hoisted(() => ({
  formStateOverride: { current: null as CreateAthleteState },
}));

vi.mock("server-only", () => ({}));

vi.mock("react-dom", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react-dom")>();
  return {
    ...actual,
    useFormState: (_action: unknown, initialState: unknown) => [
      formStateOverride.current ?? initialState,
      vi.fn(),
    ],
    useFormStatus: () => ({ pending: false }),
  };
});

// The real module transitively imports Stripe/Supabase server modules —
// AthleteForm only needs the type + the (never-invoked, since useFormState
// is shimmed) function reference.
vi.mock("@/lib/actions/athletes", () => ({
  createAthlete: vi.fn(),
}));
vi.mock("@/lib/actions/google-play-subscription", () => ({
  beginGooglePlayPurchase: vi.fn(async () => ({
    ok: true,
    obfuscatedAccountId: "bind_1",
  })),
  submitGooglePurchase: vi.fn(async () => ({ ok: true, entitled: true })),
}));
vi.mock("@/lib/native/play-billing", () => ({
  getProducts: vi.fn(async () => ({
    ok: true,
    products: [
      {
        productId: "family.2",
        offers: [
          {
            basePlanId: "yearly",
            pricingPhases: [{ formattedPrice: "$78.00" }],
          },
        ],
      },
    ],
  })),
  restore: vi.fn(async () => ({
    ok: true,
    purchases: [
      {
        purchaseToken: "tok_live",
        productIds: ["family.1"],
        purchaseState: "purchased",
        acknowledged: true,
        autoRenewing: true,
        obfuscatedAccountId: "bind_1",
      },
    ],
  })),
  purchase: vi.fn(async () => ({
    status: "purchased",
    purchaseToken: "tok_new",
    productId: "family.2",
  })),
}));

import { AthleteForm } from "@/components/dashboard/AthleteForm";

afterEach(() => {
  cleanup();
  formStateOverride.current = null;
  vi.clearAllMocks();
});

const QUOTED: NonNullable<
  ComponentProps<typeof AthleteForm>["trialConversion"]
> = {
  quoteUnavailable: false,
  nextQuantity: 2,
  interval: "month",
  nextRenewalLabel: "every month",
  totalDueTodayLabel: "$8.00",
  taxMayApply: false,
};

describe("AthleteForm — absent trialConversion (unchanged behavior)", () => {
  it("renders the base form with no confirmation block and the original submit label", () => {
    render(<AthleteForm />);

    expect(screen.getByLabelText("First name")).toBeInTheDocument();
    expect(screen.getByLabelText("Birthdate")).toBeInTheDocument();
    expect(screen.queryByTestId("trial-conversion-confirm")).toBeNull();
    expect(screen.getByRole("button", { name: "Add athlete" })).toBeEnabled();
  });

  it("still renders a plain generic error exactly as before (no code)", () => {
    formStateOverride.current = {
      ok: false,
      error: "Could not create the athlete account. Please try again.",
    };
    render(<AthleteForm />);

    expect(
      screen.getByText(
        "Could not create the athlete account. Please try again.",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByTestId("athlete-form-error")).toBeNull();
  });

  it("still renders a field-scoped error on the matching field only", () => {
    formStateOverride.current = {
      ok: false,
      error: "Athletes must be 13 or older.",
      field: "birthdate",
    };
    render(<AthleteForm />);

    expect(screen.getByText("Athletes must be 13 or older.")).toBeInTheDocument();
  });
});

describe("AthleteForm — trial-to-family confirmation block (FV-586)", () => {
  it("hidden field is absent and submit disabled until the checkbox is checked", () => {
    render(<AthleteForm trialConversion={QUOTED} />);

    const checkbox = screen.getByTestId("trial-conversion-checkbox");
    const submit = screen.getByRole("button", {
      name: "End trial and add athlete",
    });

    expect(checkbox).not.toBeChecked();
    expect(submit).toBeDisabled();
    expect(
      document.querySelector('input[name="trialConversionConfirmed"]'),
    ).toBeNull();

    fireEvent.click(checkbox);

    expect(checkbox).toBeChecked();
    expect(submit).toBeEnabled();
    const hidden = document.querySelector(
      'input[name="trialConversionConfirmed"]',
    );
    expect(hidden).not.toBeNull();
    expect(hidden).toHaveAttribute("value", "true");

    // Unchecking removes the hidden field again — the confirmation must be
    // live, not "ever checked once."
    fireEvent.click(checkbox);
    expect(submit).toBeDisabled();
    expect(
      document.querySelector('input[name="trialConversionConfirmed"]'),
    ).toBeNull();
  });

  it("renders the plan, priced total, and renewal cadence from a resolved quote", () => {
    render(<AthleteForm trialConversion={QUOTED} />);

    const block = screen.getByTestId("trial-conversion-confirm");
    expect(block.textContent).toContain("Your free trial ends today.");
    expect(block.textContent).toContain("Family plan for 2 athletes (monthly)");
    expect(block.textContent).toContain("You’ll be charged $8.00 today.");
    expect(block.textContent).not.toContain("plus applicable tax");
    expect(block.textContent).toContain("Your plan renews every month at that rate.");
  });

  it("appends the tax-may-apply suffix when taxMayApply is true", () => {
    render(
      <AthleteForm
        trialConversion={{ ...QUOTED, taxMayApply: true }}
      />,
    );

    const block = screen.getByTestId("trial-conversion-confirm");
    expect(block.textContent).toContain(
      "You’ll be charged $8.00 today plus applicable tax.",
    );
  });

  it("falls back to non-numeric copy with a /subscribe link when the quote is unavailable", () => {
    render(
      <AthleteForm
        trialConversion={{ quoteUnavailable: true, nextQuantity: 3 }}
      />,
    );

    const block = screen.getByTestId("trial-conversion-confirm");
    expect(block.textContent).toContain(
      "You’ll be charged the family rate for 3 athletes today.",
    );
    expect(block.textContent).not.toMatch(/\$\d/);
    const link = block.querySelector('a[href="/subscribe"]');
    expect(link).not.toBeNull();
  });
});

describe("AthleteForm — error codes (FV-586 / FV-570)", () => {
  it("trial_conversion_required shows an inline prompt to check the box", () => {
    formStateOverride.current = {
      ok: false,
      error: "trial_conversion_required",
      code: "trial_conversion_required",
    };
    render(<AthleteForm trialConversion={QUOTED} />);

    expect(
      screen.getByText("Check the box to confirm before adding an athlete."),
    ).toBeInTheDocument();
    // Never the raw code string.
    expect(screen.queryByText("trial_conversion_required")).toBeNull();
  });

  it("trial_conversion_payment_failed shows a calm decline message with a billing control", () => {
    formStateOverride.current = {
      ok: false,
      error: "trial_conversion_payment_failed",
      code: "trial_conversion_payment_failed",
    };
    render(<AthleteForm trialConversion={QUOTED} />);

    expect(
      screen.getByText(
        "Your card was declined or needs extra verification. Update your card in Billing, then try again.",
      ),
    ).toBeInTheDocument();
    expect(screen.getByTestId("billing-portal-btn")).toBeInTheDocument();
  });

  it("capacity_reached uses the specific Apple-tier copy when the capacity is known", () => {
    formStateOverride.current = {
      ok: false,
      error: "capacity_reached",
      code: "capacity_reached",
    };
    render(<AthleteForm appleCapacity={5} />);

    const err = screen.getByTestId("athlete-form-error");
    expect(err.textContent).toContain("Your plan covers 5 athletes.");
    expect(err.querySelector('a[href="/subscribe"]')).not.toBeNull();
  });

  it("capacity_reached falls back to generic phrasing when the capacity is unknown", () => {
    formStateOverride.current = {
      ok: false,
      error: "capacity_reached",
      code: "capacity_reached",
    };
    render(<AthleteForm appleCapacity={null} />);

    const err = screen.getByTestId("athlete-form-error");
    expect(err.textContent).toContain("You’ve reached your plan’s athlete limit.");
  });

  it("capacity_reached + Google trial upgrade renders the trial-ending variant with Play controls", () => {
    formStateOverride.current = {
      ok: false,
      error: "capacity_reached",
      code: "capacity_reached",
    };
    render(
      <AthleteForm
        googleUpgrade={{
          currentCapacity: 1,
          nextCapacity: 2,
          currentProductId: "family.1",
          currentBasePlanId: "yearly",
          nextProductId: "family.2",
          nextBasePlanId: "yearly",
          trialEndingToday: true,
          pricePeriodLabel: "per month",
        }}
      />,
    );

    const err = screen.getByTestId("athlete-form-error");
    fireEvent.change(screen.getByLabelText("First name"), {
      target: { value: "Jordan" },
    });
    expect(err.textContent).toContain(
      "You're adding Jordan. That takes you from 1 athlete to 2 athletes.",
    );
    expect(err.textContent).toContain("Your trial ends today");
    expect(err.textContent).toContain(
      "Your 7-day free trial ends today, and the 2-athlete plan starts now.",
    );
    expect(err.textContent).toContain(
      "This starts now. Google Play will charge you today. The plan renews automatically until you cancel in Google Play.",
    );
    expect(err.textContent).toContain("Continue to Google Play");
    expect(err.textContent).toContain("Not now");
  });

  it("capacity_reached + Google paid upgrade renders the prorated variant", () => {
    formStateOverride.current = {
      ok: false,
      error: "capacity_reached",
      code: "capacity_reached",
    };
    render(
      <AthleteForm
        googleUpgrade={{
          currentCapacity: 1,
          nextCapacity: 2,
          currentProductId: "family.1",
          currentBasePlanId: "yearly",
          nextProductId: "family.2",
          nextBasePlanId: "yearly",
          trialEndingToday: false,
          pricePeriodLabel: "per month",
        }}
      />,
    );

    const err = screen.getByTestId("athlete-form-error");
    expect(err.textContent).toContain(
      "Google Play will charge the difference for the time left in this period.",
    );
    expect(err.textContent).toContain(
      "This starts now. The plan renews automatically until you cancel in Google Play.",
    );
  });

  it("capacity_reached at the 5-athlete limit renders plan-limit state and dashboard route", () => {
    formStateOverride.current = {
      ok: false,
      error: "capacity_reached",
      code: "capacity_reached",
    };
    render(
      <AthleteForm
        googleUpgrade={{
          currentCapacity: 5,
          nextCapacity: null,
          currentProductId: "family.5",
          currentBasePlanId: "yearly",
          nextProductId: null,
          nextBasePlanId: null,
          trialEndingToday: false,
          pricePeriodLabel: "per year",
        }}
      />,
    );

    const err = screen.getByTestId("athlete-form-error");
    expect(err.textContent).toContain("Plan limit reached");
    expect(err.querySelector('a[href="/dashboard"]')).not.toBeNull();
  });

  it("FV-807: a declined Google upgrade shows the shared message with no not-charged claim", async () => {
    const playBilling = await import("@/lib/native/play-billing");
    vi.mocked(playBilling.purchase).mockResolvedValueOnce({
      status: "error",
      error: "payment_not_completed",
    } as any);
    formStateOverride.current = { ok: false, error: "capacity_reached", code: "capacity_reached" };
    render(
      <AthleteForm
        googleUpgrade={{
          currentCapacity: 1,
          nextCapacity: 2,
          currentProductId: "family.1",
          currentBasePlanId: "yearly",
          nextProductId: "family.2",
          nextBasePlanId: "yearly",
          trialEndingToday: false,
          pricePeriodLabel: "per month",
        }}
      />,
    );
    fireEvent.change(screen.getByLabelText("First name"), { target: { value: "Jordan" } });
    await waitFor(() => expect(screen.getByTestId("google-upgrade-submit")).not.toBeDisabled());
    fireEvent.click(screen.getByTestId("google-upgrade-submit"));
    await waitFor(() =>
      expect(
        screen.getByText(
          "The payment didn't go through. Check your payment method in Google Play, then try again. Google Play shows any charges under Payments and subscriptions.",
        ),
      ).toBeInTheDocument(),
    );
    expect(screen.queryByText(/weren't charged/)).toBeNull();
  });

  describe("FV-803 rate_limited purchase actions", () => {
    const UPGRADE = {
      currentCapacity: 1,
      nextCapacity: 2,
      currentProductId: "family.1",
      currentBasePlanId: "yearly",
      nextProductId: "family.2",
      nextBasePlanId: "yearly",
      trialEndingToday: false,
      pricePeriodLabel: "per month" as const,
    };

    async function startUpgrade() {
      formStateOverride.current = { ok: false, error: "capacity_reached", code: "capacity_reached" };
      render(<AthleteForm googleUpgrade={UPGRADE} />);
      fireEvent.change(screen.getByLabelText("First name"), { target: { value: "Jordan" } });
      await waitFor(() => expect(screen.getByTestId("google-upgrade-submit")).not.toBeDisabled());
      fireEvent.click(screen.getByTestId("google-upgrade-submit"));
    }

    it("a rate_limited submit (payment already taken) shows the pending state", async () => {
      const googleSubmit = await import("@/lib/actions/google-play-subscription");
      vi.mocked(googleSubmit.submitGooglePurchase).mockResolvedValueOnce({
        ok: false,
        error: "rate_limited",
      } as any);
      await startUpgrade();
      await waitFor(() =>
        expect(screen.getByTestId("google-upgrade-state-pending")).toBeInTheDocument(),
      );
    });

    it("a rate_limited begin (nothing charged) shows the generic error state", async () => {
      const googleSubmit = await import("@/lib/actions/google-play-subscription");
      const playBilling = await import("@/lib/native/play-billing");
      vi.mocked(googleSubmit.beginGooglePlayPurchase).mockResolvedValueOnce({
        ok: false,
        error: "rate_limited",
      } as any);
      await startUpgrade();
      await waitFor(() =>
        expect(screen.getByTestId("google-upgrade-state-error")).toBeInTheDocument(),
      );
      expect(playBilling.purchase).not.toHaveBeenCalled();
    });

    it("FV-802: an already_subscribed begin shows the generic error state, no purchase", async () => {
      const googleSubmit = await import("@/lib/actions/google-play-subscription");
      const playBilling = await import("@/lib/native/play-billing");
      vi.mocked(googleSubmit.beginGooglePlayPurchase).mockResolvedValueOnce({
        ok: false,
        error: "already_subscribed",
      } as any);
      await startUpgrade();
      await waitFor(() =>
        expect(screen.getByTestId("google-upgrade-state-error")).toBeInTheDocument(),
      );
      expect(playBilling.purchase).not.toHaveBeenCalled();
    });

    it("a rate_limited submit inside Restore stops the loop on the pending state", async () => {
      const googleSubmit = await import("@/lib/actions/google-play-subscription");
      const playBilling = await import("@/lib/native/play-billing");
      const requestSubmitSpy = vi
        .spyOn(HTMLFormElement.prototype, "requestSubmit")
        .mockImplementation(() => {});
      vi.mocked(googleSubmit.submitGooglePurchase).mockClear();
      vi.mocked(playBilling.purchase).mockResolvedValueOnce({
        status: "error",
        error: "already_owned",
      } as any);
      const owned = (purchaseToken: string, productId: string) => ({
        purchaseToken,
        productIds: [productId],
        purchaseState: "purchased",
        acknowledged: true,
        autoRenewing: true,
        obfuscatedAccountId: "bind_1",
      });
      vi.mocked(playBilling.restore).mockResolvedValue({
        ok: true,
        purchases: [owned("tok_next_tier", "family.2"), owned("tok_old_tier", "family.1")],
      } as any);
      vi.mocked(googleSubmit.submitGooglePurchase).mockResolvedValueOnce({
        ok: false,
        error: "rate_limited",
      } as any);
      await startUpgrade();
      await waitFor(() => expect(screen.getByText("Restore purchases")).not.toBeDisabled());
      fireEvent.click(screen.getByText("Restore purchases"));
      await waitFor(() =>
        expect(screen.getByTestId("google-upgrade-state-pending")).toBeInTheDocument(),
      );
      expect(googleSubmit.submitGooglePurchase).toHaveBeenCalledTimes(1);
      expect(requestSubmitSpy).not.toHaveBeenCalled();
      requestSubmitSpy.mockRestore();
    });
  });

  it("after successful Google upgrade, the form is resubmitted to create the athlete", async () => {
    const requestSubmitSpy = vi
      .spyOn(HTMLFormElement.prototype, "requestSubmit")
      .mockImplementation(() => {});
    formStateOverride.current = {
      ok: false,
      error: "capacity_reached",
      code: "capacity_reached",
    };
    render(
      <AthleteForm
        googleUpgrade={{
          currentCapacity: 1,
          nextCapacity: 2,
          currentProductId: "family.1",
          currentBasePlanId: "yearly",
          nextProductId: "family.2",
          nextBasePlanId: "yearly",
          trialEndingToday: false,
          pricePeriodLabel: "per month",
        }}
      />,
    );

    fireEvent.change(screen.getByLabelText("First name"), {
      target: { value: "Jordan" },
    });
    await waitFor(() =>
      expect(screen.getByTestId("google-upgrade-submit")).not.toBeDisabled(),
    );
    fireEvent.click(screen.getByTestId("google-upgrade-submit"));

    await waitFor(() => expect(requestSubmitSpy).toHaveBeenCalled());
    requestSubmitSpy.mockRestore();
  });

  it("post-upgrade resubmit carries the entered first name and birthdate even after the form is reset (FV-795)", async () => {
    let submitted: FormData | null = null;
    const requestSubmitSpy = vi
      .spyOn(HTMLFormElement.prototype, "requestSubmit")
      .mockImplementation(function (this: HTMLFormElement) {
        submitted = new FormData(this);
      });
    formStateOverride.current = {
      ok: false,
      error: "capacity_reached",
      code: "capacity_reached",
    };
    const { container } = render(
      <AthleteForm
        googleUpgrade={{
          currentCapacity: 1,
          nextCapacity: 2,
          currentProductId: "family.1",
          currentBasePlanId: "yearly",
          nextProductId: "family.2",
          nextBasePlanId: "yearly",
          trialEndingToday: false,
          pricePeriodLabel: "per month",
        }}
      />,
    );

    fireEvent.change(screen.getByLabelText("First name"), {
      target: { value: "Testthree" },
    });
    fireEvent.change(screen.getByLabelText("Birthdate"), {
      target: { value: "2009-05-04" },
    });
    // React resets the form after the refused action settles.
    container.querySelector("form")!.reset();
    await waitFor(() =>
      expect(screen.getByTestId("google-upgrade-submit")).not.toBeDisabled(),
    );
    fireEvent.click(screen.getByTestId("google-upgrade-submit"));

    await waitFor(() => expect(requestSubmitSpy).toHaveBeenCalled());
    const data = submitted as FormData | null;
    expect(data?.get("first_name")).toBe("Testthree");
    expect(data?.get("birthdate")).toBe("2009-05-04");
    expect(screen.queryByText("First name is required.")).toBeNull();
    requestSubmitSpy.mockRestore();
  });

  it("a second capacity_reached refusal after a paid upgrade shows the plain message, not the offer again (FV-796)", async () => {
    const requestSubmitSpy = vi
      .spyOn(HTMLFormElement.prototype, "requestSubmit")
      .mockImplementation(() => {});
    const refusal = (): CreateAthleteState => ({
      ok: false,
      error: "capacity_reached",
      code: "capacity_reached",
    });
    formStateOverride.current = refusal();
    const upgrade = {
      currentCapacity: 1,
      nextCapacity: 2,
      currentProductId: "family.1",
      currentBasePlanId: "yearly",
      nextProductId: "family.2",
      nextBasePlanId: "yearly",
      trialEndingToday: false,
      pricePeriodLabel: "per month" as const,
    };
    const { rerender } = render(<AthleteForm googleUpgrade={upgrade} />);

    await waitFor(() =>
      expect(screen.getByTestId("google-upgrade-submit")).not.toBeDisabled(),
    );
    fireEvent.click(screen.getByTestId("google-upgrade-submit"));
    await waitFor(() => expect(requestSubmitSpy).toHaveBeenCalled());

    // The resubmitted form is refused again: a new state object.
    formStateOverride.current = refusal();
    rerender(<AthleteForm googleUpgrade={upgrade} />);

    const err = screen.getByTestId("athlete-form-error");
    expect(err.textContent).toContain("Your plan was updated");
    expect(screen.queryByTestId("google-upgrade-submit")).toBeNull();
    expect(err.querySelector('a[href="/dashboard"]')).not.toBeNull();
    requestSubmitSpy.mockRestore();
  });

  it("already-owned upgrade restore submits next-tier purchase first and only resubmits athlete after entitled next-tier verification", async () => {
    const playBilling = await import("@/lib/native/play-billing");
    const googleSubmit = await import("@/lib/actions/google-play-subscription");
    const requestSubmitSpy = vi
      .spyOn(HTMLFormElement.prototype, "requestSubmit")
      .mockImplementation(() => {});
    vi.mocked(playBilling.purchase).mockResolvedValueOnce({
      status: "error",
      error: "already_owned",
    } as any);
    vi.mocked(playBilling.restore).mockResolvedValue({
      ok: true,
      purchases: [
        {
          purchaseToken: "tok_old_tier",
          productIds: ["family.1"],
          purchaseState: "purchased",
          acknowledged: true,
          autoRenewing: true,
          obfuscatedAccountId: "bind_1",
        },
        {
          purchaseToken: "tok_next_tier",
          productIds: ["family.2"],
          purchaseState: "purchased",
          acknowledged: true,
          autoRenewing: true,
          obfuscatedAccountId: "bind_1",
        },
      ],
    } as any);
    vi.mocked(googleSubmit.submitGooglePurchase).mockResolvedValueOnce({
      ok: true,
      entitled: true,
    } as any);
    formStateOverride.current = {
      ok: false,
      error: "capacity_reached",
      code: "capacity_reached",
    };
    render(
      <AthleteForm
        googleUpgrade={{
          currentCapacity: 1,
          nextCapacity: 2,
          currentProductId: "family.1",
          currentBasePlanId: "yearly",
          nextProductId: "family.2",
          nextBasePlanId: "yearly",
          trialEndingToday: false,
          pricePeriodLabel: "per month",
        }}
      />,
    );

    fireEvent.change(screen.getByLabelText("First name"), {
      target: { value: "Jordan" },
    });
    await waitFor(() =>
      expect(screen.getByTestId("google-upgrade-submit")).not.toBeDisabled(),
    );
    fireEvent.click(screen.getByTestId("google-upgrade-submit"));
    await waitFor(() =>
      expect(screen.getByText("Restore purchases")).toBeInTheDocument(),
    );
    fireEvent.click(screen.getByText("Restore purchases"));
    await waitFor(() => expect(playBilling.restore).toHaveBeenCalled());
    await waitFor(() =>
      expect(googleSubmit.submitGooglePurchase).toHaveBeenCalledWith({
        purchaseToken: "tok_next_tier",
      }),
    );
    expect(googleSubmit.submitGooglePurchase).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(requestSubmitSpy).toHaveBeenCalled());
    requestSubmitSpy.mockRestore();
  });

  it("already-owned upgrade restore does not resubmit athlete when verification is not entitled", async () => {
    const playBilling = await import("@/lib/native/play-billing");
    const googleSubmit = await import("@/lib/actions/google-play-subscription");
    const requestSubmitSpy = vi
      .spyOn(HTMLFormElement.prototype, "requestSubmit")
      .mockImplementation(() => {});
    vi.mocked(playBilling.purchase).mockResolvedValueOnce({
      status: "error",
      error: "already_owned",
    } as any);
    vi.mocked(playBilling.restore)
      .mockResolvedValueOnce({
        ok: true,
        purchases: [
          {
            purchaseToken: "tok_old_tier",
            productIds: ["family.1"],
            purchaseState: "purchased",
            acknowledged: true,
            autoRenewing: true,
            obfuscatedAccountId: "bind_1",
          },
        ],
      } as any)
      .mockResolvedValueOnce({
        ok: true,
        purchases: [
          {
            purchaseToken: "tok_next_tier_not_entitled",
            productIds: ["family.2"],
            purchaseState: "purchased",
            acknowledged: true,
            autoRenewing: true,
            obfuscatedAccountId: "bind_1",
          },
        ],
      } as any);
    vi.mocked(googleSubmit.submitGooglePurchase).mockResolvedValueOnce({
      ok: true,
      entitled: false,
    } as any);
    formStateOverride.current = {
      ok: false,
      error: "capacity_reached",
      code: "capacity_reached",
    };
    render(
      <AthleteForm
        googleUpgrade={{
          currentCapacity: 1,
          nextCapacity: 2,
          currentProductId: "family.1",
          currentBasePlanId: "yearly",
          nextProductId: "family.2",
          nextBasePlanId: "yearly",
          trialEndingToday: false,
          pricePeriodLabel: "per month",
        }}
      />,
    );

    fireEvent.change(screen.getByLabelText("First name"), {
      target: { value: "Jordan" },
    });
    await waitFor(() =>
      expect(screen.getByTestId("google-upgrade-submit")).not.toBeDisabled(),
    );
    fireEvent.click(screen.getByTestId("google-upgrade-submit"));
    await waitFor(() =>
      expect(screen.getByText("Restore purchases")).toBeInTheDocument(),
    );
    fireEvent.click(screen.getByText("Restore purchases"));

    await waitFor(() =>
      expect(googleSubmit.submitGooglePurchase).toHaveBeenCalledWith({
        purchaseToken: "tok_next_tier_not_entitled",
      }),
    );
    expect(requestSubmitSpy).not.toHaveBeenCalled();
    await waitFor(() =>
      expect(screen.getByTestId("google-upgrade-state-pending")).toBeInTheDocument(),
    );
    requestSubmitSpy.mockRestore();
  });
});
