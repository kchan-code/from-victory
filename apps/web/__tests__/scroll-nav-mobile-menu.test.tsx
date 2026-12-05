/**
 * @vitest-environment jsdom
 */
// FV-512 — the hamburger drawer in ScrollNav below `md`, plus the
// always-visible trial pill. Sibling to scroll-nav-sports-menu.test.tsx,
// which owns the desktop Sports disclosure; this file owns the drawer.

import "@testing-library/jest-dom/vitest";

import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react";

import { ScrollNav } from "@/components/landing/ScrollNav";
import { SUPPORTED_SPORTS, sportLabel } from "@/lib/sports";

afterEach(() => {
  cleanup();
  document.body.style.overflow = "";
});

function openMenu() {
  render(<ScrollNav />);
  const trigger = screen.getByRole("button", { name: /menu/i });
  fireEvent.click(trigger);
  return trigger;
}

describe("ScrollNav mobile menu (FV-512)", () => {
  it("is closed by default with aria-expanded false and no dialog in the DOM", () => {
    render(<ScrollNav />);
    const trigger = screen.getByRole("button", { name: /menu/i });
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    expect(trigger).toHaveAttribute("aria-controls", "mobile-menu");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("opens on trigger click, sets aria-expanded, and moves focus into the drawer", () => {
    const trigger = openMenu();
    expect(trigger).toHaveAttribute("aria-expanded", "true");
    const dialog = screen.getByRole("dialog", { name: /menu/i });
    expect(dialog).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /close menu/i })).toHaveFocus();
  });

  it("contains all 8 nav entries, in order, with the correct hrefs", () => {
    openMenu();
    const dialog = screen.getByRole("dialog", { name: /menu/i });

    for (const sport of SUPPORTED_SPORTS) {
      const link = within(dialog).getByRole("link", {
        name: sportLabel(sport),
      });
      expect(link).toHaveAttribute("href", `/${sport}`);
    }

    // FV-545: "For the Athlete" now points at the dedicated athlete page.
    expect(
      within(dialog).getByRole("link", { name: "For the Athlete" }),
    ).toHaveAttribute("href", "/athletes");
    expect(
      within(dialog).getByRole("link", { name: "For Parents" }),
    ).toHaveAttribute("href", "/parents");
    expect(
      within(dialog).getByRole("link", { name: /For Teams/ }),
    ).toHaveAttribute("href", "/teams");
    expect(
      within(dialog).getByRole("link", { name: "Pricing" }),
    ).toHaveAttribute("href", "/pricing");
    expect(
      within(dialog).getByRole("link", { name: "Resources" }),
    ).toHaveAttribute("href", "/resources");
    expect(
      within(dialog).getByRole("link", { name: "Sign in" }),
    ).toHaveAttribute("href", "/signin");
    expect(
      within(dialog).getByRole("link", { name: "Start free trial" }),
    ).toHaveAttribute("href", "/signup");

    // Order check: the drawer's nav lists Sports' live-sport links first,
    // then the remaining 7 items, ending with the trial CTA.
    const dialogLinks = within(dialog)
      .getAllByRole("link")
      .map((el) => el.textContent);
    expect(dialogLinks[0]).toBe(sportLabel(SUPPORTED_SPORTS[0]));
    expect(dialogLinks[dialogLinks.length - 1]).toBe("Start free trial");
  });

  it("closes on Escape and returns focus to the trigger", () => {
    const trigger = openMenu();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });

  it("closes on a pointerdown outside the drawer (the backdrop)", () => {
    const trigger = openMenu();
    // The backdrop covers everything outside the panel; document.body is
    // outside both the panel and the trigger, so this stands in for it.
    fireEvent.pointerDown(document.body);
    expect(trigger).toHaveAttribute("aria-expanded", "false");
  });

  it("stays open on a pointerdown inside the drawer", () => {
    const trigger = openMenu();
    const dialog = screen.getByRole("dialog", { name: /menu/i });
    fireEvent.pointerDown(dialog);
    expect(trigger).toHaveAttribute("aria-expanded", "true");
  });

  it("closes when a menu link is activated (link navigation)", () => {
    const trigger = openMenu();
    const dialog = screen.getByRole("dialog", { name: /menu/i });
    fireEvent.click(within(dialog).getByRole("link", { name: "Pricing" }));
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("locks body scroll while open and restores it on close", () => {
    const trigger = openMenu();
    expect(document.body.style.overflow).toBe("hidden");
    fireEvent.keyDown(document, { key: "Escape" });
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    expect(document.body.style.overflow).toBe("");
  });

  it("renders the gold trial pill in the nav bar, outside the drawer, at every width", () => {
    render(<ScrollNav />);
    // Present before the menu is ever opened — this is the persistent
    // bar-level CTA, not a menu-only item.
    const pill = screen.getByTestId("nav-trial-pill");
    expect(pill).toHaveAttribute("href", "/signup");
    expect(pill).toHaveTextContent("Start free trial");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});

describe("ScrollNav mobile menu — focus-trap wrap (FV-512 qa-reviewer)", () => {
  function focusables(dialog: HTMLElement): HTMLElement[] {
    return Array.from(
      dialog.querySelectorAll<HTMLElement>(
        'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
      ),
    ).filter((el) => !el.hasAttribute("disabled"));
  }

  it("Tab on the last focusable element wraps to the first", () => {
    openMenu();
    const dialog = screen.getByRole("dialog", { name: /menu/i });
    const els = focusables(dialog);
    els[els.length - 1]!.focus();
    fireEvent.keyDown(document, { key: "Tab" });
    expect(document.activeElement).toBe(els[0]);
  });

  it("Shift+Tab on the first focusable element wraps to the last", () => {
    openMenu();
    const dialog = screen.getByRole("dialog", { name: /menu/i });
    const els = focusables(dialog);
    els[0]!.focus();
    fireEvent.keyDown(document, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(els[els.length - 1]);
  });
});

describe("Footer — no-JS Sign in fallback (FV-512 qa-reviewer)", () => {
  it("the footer carries a Sign in link so sub-md no-JS visitors keep a path to /signin", async () => {
    const { Footer } = await import("@/components/landing/Footer");
    render(<Footer />);
    const signIn = screen.getByRole("link", { name: "Sign in" });
    expect(signIn).toHaveAttribute("href", "/signin");
  });
});

describe("Footer — no merch shop", () => {
  it("keeps the product column and does not link to a shop", async () => {
    const { Footer } = await import("@/components/landing/Footer");
    render(<Footer />);

    expect(screen.queryByRole("link", { name: /^shop$/i })).toBeNull();
    expect(screen.getByRole("link", { name: "Start free trial" })).toHaveAttribute(
      "href",
      "/signup",
    );
    expect(screen.getByRole("link", { name: "How it works" })).toHaveAttribute(
      "href",
      "/#how",
    );

    const hrefs = screen
      .getAllByRole("link")
      .map((el) => el.getAttribute("href") ?? "");
    expect(
      hrefs.filter((href) =>
        /shopify|myshopify|shop\.fromvictoryapp\.com|(?:^|\/)shop\/?$/i.test(
          href,
        ),
      ),
    ).toEqual([]);
  });
});

describe("Footer — live sport landings", () => {
  it("renders all 7 sport links in llms.txt order", async () => {
    const { Footer } = await import("@/components/landing/Footer");
    render(<Footer />);
    // Same order as public/llms.txt and SUPPORTED_SPORTS.
    const expected = [
      ["Hockey", "/hockey"],
      ["Basketball", "/basketball"],
      ["Golf", "/golf"],
      ["Football", "/football"],
      ["Baseball", "/baseball"],
      ["Lacrosse", "/lacrosse"],
      ["Soccer", "/soccer"],
    ] as const;

    const hrefs = screen
      .getAllByRole("link")
      .map((el) => el.getAttribute("href"));
    const sportHrefs = hrefs.filter((href) =>
      expected.some(([, path]) => path === href),
    );
    expect(sportHrefs).toEqual(expected.map(([, path]) => path));

    for (const [label, href] of expected) {
      expect(screen.getByRole("link", { name: label })).toHaveAttribute(
        "href",
        href,
      );
    }
  });
});
