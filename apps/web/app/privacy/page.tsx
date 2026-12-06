import type { Metadata } from "next";
import Link from "next/link";

// FV-324 — Privacy policy expanded from waitlist-only to cover IN-APP data
// handling (parent + athlete accounts, payments, push, email, subprocessors,
// minor protections). DRAFT for KC + attorney review before launch.
// FV-340 — Reconciled to describe BOTH account flows: parent-managed minor
// (13–17, synthetic email, username/device login) accounts AND adult (18+)
// self-managed accounts (own email + password, self-pay, no parent link).
// Adult self-serve is built but gated behind ENABLE_ADULT_SIGNUP — coordinate
// publication with the flag flip and attorney sign-off (FV-329).
// FV-723 / FV-724 (2026-11-13) — wording approved by KC on 2026-11-13. Adds
// the App Store purchase path (1e, 7, 8), discloses first-party usage activity
// and automated error reports (new 1i, 1j, 3, 6), and corrects statements the
// shipped app contradicted ("no behavioral ... analytics" for 13-17 accounts,
// and the matching line in section 6). Keep these in step with the code:
//   - 1f says "We do not track whether notifications are opened or clicked".
//     A `push_click` event exists in the usage-event vocabulary but nothing
//     records it. If that changes, 1f and 1i must change first.
//   - 1i says a usage record "does not contain what the athlete selected".
//     True since PR #643 (selections are kept only as aggregate monthly
//     totals) for new records, and for older records once the migration that
//     clears them has run. Do not add a selection or preference to usage
//     events without changing 1i first.
//   - 1j says an error report carries no account identifier. See
//     lib/monitoring/client-error-report.ts.
//   - Google Play Billing (FV-667): 1e, 7 and 8 (and Terms section 15)
//     describe Google Play purchases. DRAFT wording, not attorney-approved;
//     it must be reviewed and published together with turning Play purchases
//     on (GOOGLE_PLAY_CATALOG_ACTIVE), not before and not after. Keep in step
//     with the code:
//       * 1e lists what is stored from Google. It mirrors the columns of
//         `google_subscriptions` (supabase migration 20261111120000) and the
//         binding id in `google_purchase_bindings`. No Google order number is
//         stored in the database. Adding a column means changing 1e first.
//       * 1e also discloses `google_license_testers` (same migration):
//         payer_id, created_at, note (check <= 120 chars is the ONLY content
//         rule the schema enforces, so 1e promises nothing else about the
//         note), service-role only, FK cascade from profiles. Rows are added
//         by hand; no app code inserts. Changing any of that means changing
//         1e first.
//       * 8 says deleting an account asks Google to stop renewal and tells the
//         user when that could not be confirmed (lib/actions/account.ts step
//         1e, AccountDeletionNotice). It also discloses that the failure
//         alert can carry the Google order number. If the alert contents or
//         the cancel step change, 8 and Terms 15 must change first.
//   - Sign in with Apple / Google is NOT described because the sign-in entry
//     points are not live. Add the identifiers before they are.
// Every factual claim here is grounded in the verified data inventory
// (schema + code). Launch notes:
//   1. EFFECTIVE_DATE below is December 6, 2026 (FV-667: Google Play
//      purchases, sections 1e, 7 and 8). It is the Google billing activation
//      day (KC, 2026-12-05); if activation moves, this date moves with it.
//      Previous: December 2, 2026. Attorney sign-off: see FV-329.
//   1a. 1g, 1h and the Section 8 clause describe the rows in
//      auth_rate_limit_events. Their retention sentences must match
//      prune_rate_limit_events() (FV-775, shipped): every action deleted once
//      older than 2 hours by the daily cron. Say "about a day", never a hard
//      2 hours. Do not call these records anonymous or non-identifying: a
//      keyed digest is pseudonymous.
//   2. The private-journal infrastructure is built but DORMANT (FV-135, zero
//      production callers) and is intentionally NOT described as an active
//      feature here. Revisit if/when it is wired.

const siteUrl = "https://www.fromvictoryapp.com";
const PAGE_DESCRIPTION =
  "How From Victory collects, uses, stores, and protects information — across our website, the sport waitlist, and the From Victory app for parents and athletes (ages 13 and above).";

export const metadata: Metadata = {
  alternates: { canonical: "/privacy" },
  title: "Privacy Policy",
  description: PAGE_DESCRIPTION,
  robots: { index: true, follow: true },
  openGraph: {
    type: "website",
    url: `${siteUrl}/privacy`,
    siteName: "From Victory",
    title: "Privacy Policy · From Victory",
    description: PAGE_DESCRIPTION,
    images: [
      {
        url: `${siteUrl}/og-website-1200x630.png`,
        width: 1200,
        height: 630,
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "Privacy Policy · From Victory",
    description: PAGE_DESCRIPTION,
    images: [`${siteUrl}/og-website-1200x630.png`],
  },
};

// Effective date: the Google billing activation day (FV-667; KC, 2026-12-05).
// Previous: December 2, 2026 (FV-775). Attorney sign-off is tracked in FV-329.
const EFFECTIVE_DATE = "December 6, 2026";
const PRIVACY_EMAIL = "privacy@fromvictoryapp.com";

export default function PrivacyPage() {
  return (
    <main id="main-content" className="mx-auto max-w-[760px] px-5 sm:px-8 pt-24 pb-20 text-cream">
      <header className="mb-10">
        <p className="fv-eyebrow gold mb-3">Privacy</p>
        <h1 className="font-heading font-bold text-[40px] sm:text-[52px] leading-[1.05] tracking-[-0.02em] m-0 mb-3">
          From Victory Privacy Policy
        </h1>
        <p className="text-cream/60 text-[14px]">
          Effective Date: {EFFECTIVE_DATE}
          <br />
          Website: FromVictoryApp.com
          <br />
          Contact:{" "}
          <a
            href={`mailto:${PRIVACY_EMAIL}`}
            className="text-cream/80 underline underline-offset-2 hover:text-gold"
          >
            {PRIVACY_EMAIL}
          </a>
        </p>
      </header>

      <section className="mb-10 text-cream/85 leading-relaxed space-y-4">
        <p>
          From Victory LLC, a New Jersey limited liability company (&ldquo;From
          Victory,&rdquo; &ldquo;we,&rdquo; or &ldquo;us&rdquo;), respects your privacy. This
          Privacy Policy explains how we collect,
          use, store, and protect information across three places: our website, the sport
          waitlist form, and the From Victory app used by parents and athletes.
        </p>
        <p>
          From Victory is a daily mental-toughness training app, with faith as its
          foundation, for athletes ages 13 and above. Accounts work in one of two ways: a parent
          or guardian creates and manages an account for a younger athlete and is the
          purchaser, or an adult athlete (18 or older) creates and manages their own account
          and is the purchaser. We collect as little information as we can while still running
          the app, and we apply additional protections to every account belonging to a minor —
          an athlete ages 13 to 17.
        </p>
        <p>
          By using our website, submitting the waitlist form, or creating an account, you
          acknowledge the practices described in this Privacy Policy.
        </p>
      </section>

      <Section title="1. Information We Collect">
        <SubHeading>a. Sport waitlist</SubHeading>
        <p>When you join the From Victory waitlist, we may collect:</p>
        <ul className="mt-2 mb-3 pl-5 list-disc">
          <li>Name</li>
          <li>Email address</li>
          <li>Role, such as athlete, parent, coach, or other</li>
          <li>Primary sport</li>
          <li>Optional note, if you choose to provide one</li>
        </ul>
        <p>
          Please do not include sensitive personal information, medical information, financial
          information, passwords, or highly personal details in the optional note field.
        </p>

        <SubHeading>b. Parent / guardian accounts</SubHeading>
        <p>When a parent or guardian creates an account, we collect:</p>
        <ul className="mt-2 mb-3 pl-5 list-disc">
          <li>Email address (used to sign in and for account communications)</li>
          <li>Password (stored only in hashed form by our authentication provider)</li>
          <li>First name</li>
          <li>
            Subscription and billing details needed to manage your plan — see &ldquo;Payment
            information&rdquo; below
          </li>
          <li>Your email preferences, such as whether you have opted out of the weekly digest</li>
        </ul>
        <p>We do not collect a parent&apos;s birthdate, phone number, home address, or photos.</p>

        <SubHeading>c. Athlete accounts created by a parent (ages 13 and up)</SubHeading>
        <p>
          A parent or guardian sets up the athlete&apos;s account. For a parent-managed athlete
          we collect only:
        </p>
        <ul className="mt-2 mb-3 pl-5 list-disc">
          <li>First name</li>
          <li>Birthdate (used to confirm the athlete is at least 13 and to apply minor protections)</li>
          <li>Sport</li>
          <li>A username the athlete uses to sign in</li>
          <li>
            Optional training details the athlete selects from the options we provide to
            personalize sessions — such as their position and the area they want to work on
          </li>
          <li>An optional upcoming game date, used only to time a reminder, then cleared</li>
        </ul>
        <p>
          We do <strong>not</strong> collect an athlete&apos;s real email address, phone
          number, home address, photos, or precise location. The app creates a non-public,
          system-generated sign-in identifier for each athlete so the account can function;
          it is not a working email address and is never used to contact the athlete.
        </p>
        <p>
          We also record the athlete&apos;s training activity — for example, which sessions
          were started or completed and when. How that activity is shared (and not shared) is
          described in &ldquo;The athlete&apos;s private space&rdquo; below.
        </p>

        <SubHeading>d. Adult athlete accounts (18 and older)</SubHeading>
        <p>
          An adult athlete (18 or older) can create and manage their own account, without a
          parent or guardian. For an adult athlete we collect:
        </p>
        <ul className="mt-2 mb-3 pl-5 list-disc">
          <li>Email address (used to sign in and for account and billing communications)</li>
          <li>Password (stored only in hashed form by our authentication provider)</li>
          <li>First name</li>
          <li>
            Birthdate, plus an explicit 18-or-older confirmation, used to verify the athlete is
            at least 18
          </li>
          <li>Sport</li>
          <li>
            Optional training details the athlete selects from the options we provide to
            personalize sessions — such as their position and the area they want to work on
          </li>
          <li>An optional upcoming game date, used only to time a reminder, then cleared</li>
          <li>
            Subscription and billing details needed to manage their plan — see &ldquo;Payment
            information&rdquo; below
          </li>
        </ul>
        <p>
          An adult athlete is both the account holder and the purchaser for their own account;
          there is no parent or guardian on the account, and no one else can see their
          training. Unlike a parent-managed athlete, an adult athlete signs in with their own
          email address. We do <strong>not</strong> collect an adult athlete&apos;s last name,
          phone number, home address, photos, or precise location.
        </p>
        <p>
          As with any athlete, we record training activity — for example, which sessions were
          started or completed and when. How that activity is kept private is described in
          &ldquo;The athlete&apos;s private space&rdquo; below.
        </p>
        <p>
          An adult athlete can manage their own subscription and delete their own account
          directly from their settings page, without going through a parent.
        </p>

        <SubHeading>e. Payment information</SubHeading>
        <p>
          How a subscription is paid for depends on where you subscribe.
        </p>
        <p className="mt-3">
          <strong>On our website.</strong> Subscriptions bought on our website are processed
          by Stripe, our payment processor. Stripe collects and stores your payment details
          (such as card information) directly; we do <strong>not</strong> receive or store
          your full card number. In our own systems we store only the information needed to
          manage your subscription, such as a Stripe customer and subscription identifier,
          your plan, your subscription status, and the current billing-period end date.
        </p>
        <p className="mt-3">
          <strong>In the iPhone and iPad app.</strong> Subscriptions bought in our iOS app are
          sold and billed by Apple through your Apple Account, as an in-app purchase. Apple
          does <strong>not</strong> share your payment card details with us. From Apple we
          receive, and store, only what is needed to recognize and manage the subscription: an
          Apple transaction identifier for the subscription, which plan was purchased, the
          subscription status, its renewal or expiration date (and the end of any billing
          grace period), whether automatic renewal is on, and any plan change scheduled for
          the next renewal. We also store an identifier we
          generate ourselves to connect the purchase to your From Victory account. Apple
          sends us notices when a subscription renews, is cancelled, expires, or is refunded,
          so that access in the app stays accurate. Apple&apos;s handling of your purchase and
          payment information is governed by Apple&apos;s own privacy policy.
        </p>
        <p className="mt-3">
          <strong>In the Android app.</strong> Subscriptions bought in our Android app are
          sold and billed by Google through your Google Play account, as an in-app purchase.
          Google does <strong>not</strong> share your payment card details with us. From
          Google we store only what is needed to recognize and manage the subscription: a Google Play purchase token for the subscription (and, if the
          purchase replaced an earlier one, the earlier purchase&apos;s token), which plan
          and offer were purchased, the subscription status, its renewal or expiration date,
          whether automatic renewal is on, whether the purchase has been acknowledged to
          Google, whether Google marked it as a test purchase, and when we last confirmed the
          subscription with Google. Google&apos;s answers to us can contain more than we
          keep, for example an order number. We do not store an order number in our
          database. We also store an
          identifier we generate ourselves to connect the purchase to your From Victory
          account; we give that identifier to Google Play when you start a purchase, and
          Google returns it to us with the purchase. Google sends us notices when a
          subscription renews, is cancelled, expires, or is refunded, so that access in the
          app stays accurate. Google&apos;s handling of your purchase and payment information
          is governed by Google&apos;s own privacy policy.
        </p>
        <p className="mt-3">
          We keep a short internal list of the From Victory accounts that are allowed to
          unlock the app with a Google test purchase, such as accounts we use for testing.
          An entry holds the account&apos;s identifier in our system, the date it was added,
          and an optional internal note of up to 120 characters. An account is on the list
          only if we added it ourselves; the app never adds one. Our server reads the list
          when it handles Google Play purchases for those accounts, and the list cannot be
          read from the app. An entry is deleted when its account is deleted.
        </p>
        <p className="mt-3">
          A subscription is always bought by the account holder (a parent or guardian, or an
          adult athlete). An athlete under 18 cannot make a purchase, and no purchase
          information is collected from a minor.
        </p>

        <SubHeading>f. Push notifications (only if enabled)</SubHeading>
        <p>
          If an athlete chooses to turn on training reminders, we store the technical
          information needed to deliver web-push notifications to that device — a push
          endpoint provided by the browser, the encryption keys associated with it, a
          preferred reminder hour, and the device time zone. You can turn reminders off at any
          time, which removes this information. We do not track whether notifications are
          opened or clicked.
        </p>

        <SubHeading>g. Sign-in and security data</SubHeading>
        <p>
          To keep accounts secure we use authentication session cookies, and, on an
          athlete&apos;s device, an optional sign-in helper cookie that remembers which
          sign-in screen to show.
        </p>
        <p>
          To prevent abuse we limit how often actions such as sign-in, sign-up, password
          reset, and the contact form can be repeated. For each attempt we keep the kind of
          action, the time, and a one-way code made with a secret key from the email address
          typed, the account, or the IP address of the request. For a username sign-in the
          code is made from the username together with the IP address. We do not store the
          raw email address, username, or IP address in these records, but the codes are not
          anonymous and we treat them as personal information.
        </p>
        <p>
          A daily job deletes these records, for every kind of action, once they are more
          than 2 hours old, so a record normally lasts no more than about a day. If a daily
          run is missed, a record can last until the next run.
        </p>

        <SubHeading>h. Contact form</SubHeading>
        <p>
          If you use our contact form, we collect the name, email address, and message you
          submit so we can respond. Contact messages are delivered to our team by email
          through our email provider; we do not store contact submissions in a separate
          database. Please do not include sensitive personal, medical, or financial
          information in your message.
        </p>
        <p>
          To limit spam, each time the form is sent we also keep a security record of the
          kind described in &quot;Sign-in and security data&quot; above: the time, and a
          one-way code made with a secret key from the IP address the message was sent from.
          It does not contain your name, email address, or message. A daily job deletes these
          records once they are more than 2 hours old, so a record normally lasts no more
          than about a day. If a daily run is missed, a record can last until the next run.
        </p>

        <SubHeading>i. App usage activity</SubHeading>
        <p>
          So that we can tell whether the app is being used and is working, we keep a simple
          record of a small set of actions an athlete takes in the app: opening the app, and
          starting or finishing a daily session or a pregame session. Each record contains
          the action, when it happened, the part of the app it happened in, the athlete&apos;s
          sport, and limited technical details (for example, whether the device was online
          and whether the audio played through). A record is connected to the athlete&apos;s
          account. It does not contain what the athlete selected or was shown inside a
          session.
        </p>
        <p className="mt-3">
          Separately, so that we can learn which training options are useful, we keep
          aggregate totals of how often each preset pregame option is chosen, by how many
          different athletes, and how many of those athletes chose it repeatedly (for
          example, how many times a particular focus area or visualization was picked, and
          how many athletes picked it four or more times), counted by sport and by month. These totals do not
          contain an account identifier or a timestamp for any one athlete, and each option
          is counted on its own, never in combination with an athlete&apos;s other choices. To
          know how many different athletes chose an option, we keep short-lived, one-way
          codes, each made from an athlete&apos;s account together with one option. A code
          shows that the athlete has already been counted for that option this month, and
          how many times they have chosen it this month. The codes cannot be read without a
          secret key held on our servers; with that key and an athlete&apos;s account,
          someone could check which options that athlete chose in the current month and how
          often. We therefore keep them only while the month is open and delete
          them within a few days after it ends. To stop one account from inflating the
          totals, we also keep a one-way record of how recently an account sent its choices;
          it does not contain the choices and is deleted within about a day. Our reporting only reads a total once its
          month has ended and at least ten different athletes chose that option. Totals for
          options chosen by fewer than ten athletes are deleted within a few days after the
          month ends; the others are kept. This is a safeguard against singling out one
          athlete, not a guarantee of anonymity. Anything an athlete types is never counted.
        </p>
        <p className="mt-3">
          We collect this ourselves, in our own database. We do not use a third-party
          analytics or advertising service for it, we do not share it with anyone for their
          own use, and we do not use it to advertise to anyone or to build a profile of an
          athlete. It is used to count how many athletes are active and returning and to find
          problems. A parent cannot see these records; the parent dashboard shows only the
          participation rhythm described in &ldquo;The athlete&apos;s private space&rdquo;
          below.
        </p>
        <p className="mt-3">
          Individual usage records are deleted after about 90 days. Before they are deleted
          they are added to running totals (for example, the number of athletes active in a
          week) that contain no account identifiers.
          This applies to every athlete account, including accounts for athletes ages 13 to
          17.
        </p>

        <SubHeading>j. Error reports</SubHeading>
        <p>
          If a screen in the app fails to load, the app sends us a short automated report so
          we can fix the problem: which screen failed, which version and type of app (web,
          iPhone, or Android) was in use, and a brief technical description of the error. The
          report is built so that it does not include an account identifier or an email
          address, and it is not saved in our database. It is delivered to our team by email
          through our email provider.
        </p>
      </Section>

      <Section title="2. How We Use Your Information">
        <p>We use the information we collect to:</p>
        <ul className="mt-2 mb-3 pl-5 list-disc">
          <li>Create and operate parent, athlete, and adult-athlete accounts</li>
          <li>Deliver the daily training, pregame, and pre-practice experiences</li>
          <li>Personalize training using the details an athlete chooses to provide</li>
          <li>
            Show a parent their athlete&apos;s participation rhythm, on a parent-managed
            account (not the content of sessions)
          </li>
          <li>Process subscriptions, trials, and billing through our payment processor</li>
          <li>Send account, sport-availability, and product communications you have agreed to receive</li>
          <li>Send optional training reminders, if an athlete enables them</li>
          <li>Maintain security, prevent abuse, debug problems, and operate our services</li>
          <li>Comply with legal obligations</li>
        </ul>
        <p>
          We do <strong>not</strong> sell your personal information, and we do not use it for
          cross-context behavioral advertising or targeted advertising.
        </p>
      </Section>

      <Section title="3. Children and Minors">
        <p>
          From Victory is built for athletes ages 13 and above. Athletes ages 13 to 17 are
          minors. A parent or guardian creates and manages every account for an athlete under
          18; an adult athlete (18 or older) may instead create and manage their own account.
          We apply the additional protections described below to every minor (ages 13 to 17)
          account.
        </p>
        <SubHeading>Age floor of 13</SubHeading>
        <p>
          The app does not support accounts for anyone under the age of 13. We confirm age at
          account creation using the athlete&apos;s birthdate, and this minimum age is enforced
          both in the app and at the database level. We do not knowingly create accounts for,
          or collect personal information from, children under 13.
        </p>
        <SubHeading>A parent is in control of a minor&apos;s account</SubHeading>
        <p>
          For an athlete under 18, a parent or guardian creates the account, manages the
          subscription, and can request changes or deletion at any time. A parent-managed
          athlete does not provide a real email address, and we do not send marketing email to
          athletes. (An adult athlete who creates their own account provides their own email
          address; see &ldquo;Adult athlete accounts&rdquo; above.)
        </p>
        <SubHeading>Extra protections for athlete accounts (13–17)</SubHeading>
        <p>
          For every account belonging to a minor (ages 13 to 17), the following protections
          are on by default:
        </p>
        <ul className="mt-2 mb-3 pl-5 list-disc">
          <li>No advertising</li>
          <li>
            No advertising analytics and no behavioral profiling: we do not track a minor
            across apps or websites, and we do not use the activity record described above to
            build a profile of a minor&apos;s behavior
          </li>
          <li>
            No third-party analytics: the only usage information we keep about a minor is the
            limited, first-party activity record described in &ldquo;App usage activity&rdquo;
            above
          </li>
          <li>No third-party tracking</li>
          <li>No sale of personal information</li>
        </ul>
        <p>
          If you are under 13, please do not submit the waitlist form or attempt to create an
          account. If we learn that we have collected personal information from a child under
          13, we will take reasonable steps to delete it. A parent or guardian may contact us
          at <PrivacyEmailLink /> about any information relating to a child.
        </p>
      </Section>

      <Section title="4. The Athlete's Private Space">
        <p>
          An athlete&apos;s training is meant to be their own. Inside a session, an athlete
          personalizes their experience by choosing from preset options we provide — for example
          a focus area or pregame selections — rather than by typing their own words. The app does
          not give an athlete a free-text journal, notes, or comment field. The choices an athlete
          makes are not shown to parents or to other athletes, and our totals do not identify
          them.
        </p>
        <p>
          A parent&apos;s dashboard shows participation information only — such as how often the
          athlete is training and how many sessions they have completed — so a parent can see
          the habit forming without reading the contents of a session. We designed this
          boundary on purpose: athletes engage more honestly when their space is genuinely
          theirs. For an adult athlete who manages their own account, there is no parent or
          guardian dashboard at all — their training activity is visible only to them, and no
          one else can access it through the app.
        </p>
      </Section>

      <Section title="5. Email Communications">
        <p>From Victory may send the following emails:</p>
        <ul className="mt-2 mb-3 pl-5 list-disc">
          <li>
            <strong>Waitlist and product updates</strong>, if you submitted the waitlist form,
            about sport availability and related news.
          </li>
          <li>
            <strong>Account and billing emails</strong> to the account holder — a parent, or an
            adult athlete who manages their own account — such as messages related to the
            subscription.
          </li>
          <li>
            <strong>An optional weekly digest</strong> to a parent, summarizing their
            athlete&apos;s participation rhythm. It never includes the contents of a session.
            A parent can opt out at any time using the unsubscribe link in the email or by
            contacting us. Adult athletes who manage their own account do not receive this
            digest.
          </li>
        </ul>
        <p>
          We send these emails using a third-party email provider. We do not send marketing
          email to athletes: a parent-managed athlete receives no email from us at all, and an
          adult athlete receives only the account and billing messages needed to operate their
          account. Waitlist updates go only to people who submitted the waitlist form, and
          anyone can unsubscribe at any time.
        </p>
      </Section>

      <Section title="6. How We Store and Protect Your Information">
        <p>
          Information is stored using trusted third-party service providers that help us run
          our website and app, manage accounts, process payments, and send communications. We
          use reasonable administrative, technical, and organizational safeguards designed to
          protect personal information.
        </p>
        <p className="mt-3">
          No method of transmission over the internet or method of electronic storage is
          completely secure. We cannot guarantee absolute security, but we work to protect
          your information using safeguards appropriate to the type of information involved.
        </p>
        <p className="mt-3">
          We do not use advertising technologies or third-party analytics services in the
          app, and we do not embed third-party advertising or tracking SDKs on any signed-in
          surface. The only usage information recorded in the app is the first-party activity
          record described in &ldquo;App usage activity&rdquo; above. On our public marketing pages only (for example, the home page and pricing
          page), we use a cookieless, privacy-focused web-analytics service provided by our
          web-hosting provider to count anonymous, aggregate page visits. It sets no cookies,
          collects no names or other identifiers, does not follow visitors across other
          websites, and never runs for a minor&apos;s account, in our mobile apps, or on
          athlete or parent-dashboard pages.
        </p>
      </Section>

      <Section title="7. How We Share Information">
        <p>
          We do not sell your personal information. We share information only with service
          providers that help us operate From Victory, and only so they can provide their
          service to us. These providers include:
        </p>
        <ul className="mt-2 mb-3 pl-5 list-disc">
          <li>A cloud database, authentication, and storage provider</li>
          <li>A payment processor (for subscriptions and billing bought on our website)</li>
          <li>
            Apple, if you subscribe in our iOS app: Apple processes the purchase and tells us
            the status of the subscription, and we confirm the subscription with Apple
          </li>
          <li>
            Google, if you subscribe in our Android app: Google processes the purchase and
            tells us the status of the subscription, and we confirm the subscription with
            Google
          </li>
          <li>A web-hosting and serverless-infrastructure provider</li>
          <li>An email delivery provider</li>
          <li>
            Your browser&apos;s push-notification service, only if an athlete enables reminders
          </li>
        </ul>
        <p className="mb-3">
          If you arrive at our marketing site from a link that identifies a marketing channel
          (for example, a social post or a newsletter), we may remember that channel using a
          small first-party cookie that stores only the channel labels and a timestamp, and
          record it on the purchasing parent&apos;s or adult athlete&apos;s checkout record
          with our payment processor so we can learn which of our outreach efforts work. This
          applies only to the adult buyer&apos;s purchase record — never to an athlete&apos;s
          training activity or any minor&apos;s data.
        </p>
        <p>
          These service providers may use your information only to provide services to us, not
          for their own independent marketing. We may also disclose information if required by
          law, legal process, or government request, or to protect the rights, safety, or
          security of From Victory, our users, or others. If From Victory is involved in a
          merger, acquisition, or sale of assets, we will provide notice before personal
          information is transferred and becomes subject to a different privacy policy.
        </p>
      </Section>

      <Section title="8. Data Retention and Deletion">
        <p>
          We retain personal information for as long as reasonably necessary to operate the
          accounts and services described here, comply with legal obligations, resolve
          disputes, and maintain business records.
        </p>
        <p className="mt-3">
          A parent or guardian may request deletion of an athlete&apos;s account and data, or
          of their own account, at any time. An adult athlete may request deletion of their own
          account and data at any time by contacting us at <PrivacyEmailLink />. When a
          deletion request is confirmed, we delete the associated account data promptly — well
          within 30 days of the request. We keep a minimal, content-free record of deletion
          (for example, that a deletion occurred and when) for security and recordkeeping; this
          record does not contain names, email addresses, birthdates, or any session content.
          Totals that include a deleted athlete are not recalculated, and short-lived one-way
          counting codes are removed when their month ends.
        </p>
        <p className="mt-3">
          The sign-in and security records described in Section 1g are not removed by
          deleting an account, because they do not hold an account identifier in readable
          form. This includes records made from an account, such as an athlete&apos;s sign-in
          attempts. They are deleted on the schedule described in Section 1g, normally within
          about a day.
        </p>
        <p className="mt-3">
          If you subscribed on our website, deleting your account also cancels that
          subscription and deletes the customer record our payment processor holds for it,
          which includes your email address. Our payment processor keeps the invoices and
          payment records it is required to keep by law, under its own policies. Those
          records can still show the name and email address used for the purchase, and may
          carry the marketing-channel label described in Section 7 and an internal account
          identifier that no longer points to any account.
        </p>
        <p className="mt-3">
          If you began a checkout on our website but never completed it, deleting your
          account also removes the billing customer profile our payment processor created for
          that attempt. Our payment processor may still keep a record of the checkout
          attempt; contact us at <PrivacyEmailLink /> and we will have it removed.
        </p>
        <p className="mt-3">
          Deleting a From Victory account does <strong>not</strong> cancel a subscription
          bought through the Apple App Store, because only you can cancel it with Apple. If you
          subscribed in our iOS app, cancel the subscription in your Apple Account settings
          before or after deleting your account, or Apple will continue to bill you. Apple
          keeps its own records of your purchases under its own policies.
        </p>
        <p className="mt-3">
          If you subscribed in our Android app, deleting your account deletes the Google Play
          purchase information we hold for it, and we ask Google to stop any Google Play
          subscription we have on record for the account from renewing. This does{" "}
          <strong>not</strong> refund a payment already made.
        </p>
        <p className="mt-3">
          If we cannot confirm that Google stopped the renewal, a message on the screen tells
          you to check or cancel the subscription in Google Play when the deletion finishes. In that case, cancel the subscription in the
          Subscriptions section of Google Play, or Google will continue to bill you.
        </p>
        <p className="mt-3">
          When that happens we may also send ourselves an alert by email, through our email
          provider, so that we can follow up. If Google refused or did not answer the
          request, the alert contains, for each subscription: the name of our Android app,
          the plan, the Google order number of the most recent payment if we could read it,
          the subscription&apos;s status and end date as we last recorded them, and a short
          one-way code made from part of the Google purchase token. It does not contain your
          name, your email address, or your From Victory account identifier. Because it
          can contain a Google order number, it is the one record connected to your purchase
          that remains with us after your account is deleted. If instead we could not read
          our own records of your purchase, the alert says only that, and contains none of
          those details.
        </p>
        <p className="mt-3">
          These alerts are sent by email to the address we use for operational alerts. We do
          not currently delete them on a fixed schedule. Our email provider may keep its own
          delivery records under its own policies.
        </p>
        <p className="mt-3">
          Google keeps its own records of your purchases under its own policies.
        </p>
        <p className="mt-3">
          For step-by-step deletion instructions — including the path for a minor athlete — see
          our{" "}
          <Link
            href="/delete-account"
            className="text-cream underline underline-offset-2 hover:text-gold"
          >
            Delete Your Account
          </Link>{" "}
          page. This page is publicly available and does not require signing in.
        </p>
        <p className="mt-3">
          You may also request deletion of waitlist information at any time by contacting us at{" "}
          <PrivacyEmailLink />.
        </p>
      </Section>

      <Section title="9. Your Rights and Choices">
        <p>Depending on where you live, you may have rights to:</p>
        <ul className="mt-2 mb-3 pl-5 list-disc">
          <li>Request access to the personal information we hold</li>
          <li>Correct inaccurate information</li>
          <li>Request deletion of your information or your athlete&apos;s information</li>
          <li>Opt out of non-essential emails</li>
          <li>Ask questions about this Privacy Policy</li>
        </ul>
        <p>
          A parent or guardian may exercise these rights on behalf of their athlete, and an
          adult athlete may exercise them for their own account. To make a request, contact us
          at <PrivacyEmailLink />. Depending on your location, you may have
          additional rights under applicable state, national, or regional privacy laws,
          including laws that provide heightened protections for minors.
        </p>
      </Section>

      <Section title="10. International Users">
        <p>
          From Victory is intended for users in the United States. If you access our website or
          app from outside the United States, you understand that your information may be
          processed and stored in the United States or other locations where our service
          providers operate.
        </p>
      </Section>

      <Section title="11. Changes to This Privacy Policy">
        <p>
          We may update this Privacy Policy from time to time. If we make material changes, we
          will update the effective date above and may provide additional notice where
          appropriate. Your continued use of the website or app after an update means you
          acknowledge the updated Privacy Policy.
        </p>
      </Section>

      <Section title="12. Contact Us">
        <p>
          If you have questions about this Privacy Policy or want to exercise your privacy
          choices, contact us at:
        </p>
        <p className="mt-3">
          From Victory LLC
          <br />
          Email: <PrivacyEmailLink />
          <br />
          Website: FromVictoryApp.com
        </p>
      </Section>

      <div className="mt-12 flex items-center justify-between border-t border-hairline pt-6 text-cream/60 text-[13px]">
        <Link href="/" className="text-cream/80 hover:text-gold no-underline">
          ← Back to home
        </Link>
        <Link href="/terms" className="text-cream/80 hover:text-gold no-underline">
          Terms →
        </Link>
      </div>
    </main>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mb-10">
      <h2 className="font-heading font-semibold text-[22px] tracking-[-0.01em] m-0 mb-3 text-cream">
        {title}
      </h2>
      <div className="text-cream/80 leading-relaxed">{children}</div>
    </section>
  );
}

function SubHeading({ children }: { children: React.ReactNode }) {
  return (
    <h3 className="font-heading font-semibold text-[16px] tracking-[-0.005em] text-cream mt-5 mb-2">
      {children}
    </h3>
  );
}

function PrivacyEmailLink() {
  return (
    <a
      href={`mailto:${PRIVACY_EMAIL}`}
      className="text-cream underline underline-offset-2 hover:text-gold"
    >
      {PRIVACY_EMAIL}
    </a>
  );
}
