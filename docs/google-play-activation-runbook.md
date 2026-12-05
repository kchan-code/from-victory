# Google Play catalog activation runbook (FV-669, "C11")

**Status: DRAFT. Nothing in this document has been run. It activates nothing.**
Written 2026-12-04 from the code on `main` and the dated test record. Before
setting `GOOGLE_PLAY_CATALOG_ACTIVE=1` in production, run this checklist. The
Apple equivalent is `docs/apple-catalog-activation-runbook.md`.

Anything marked **NOT VERIFIED** is not established by the code or by recorded
evidence. Check it before relying on it.

Companion document: `docs/fv669-google-play-release-package.md` (what was
tested on build 14, the evidence index, store paperwork, go / no-go list).

## 1. Purpose and scope

This runbook covers one decision: turning Google Play subscriptions on for
ordinary Android families. It covers the pre-checks, the tester allowlist
review, the flag, what to check afterwards, and how to turn it back off.

It does not cover Play Console and Google Cloud setup
(`docs/play-billing-console-runbook.md`), building and uploading a bundle
(`docs/android-play-release.md`), or the device test matrix (FV-668).

### What the flag does

Three independent locks keep Play purchases away from families (decision
record `docs/fv651-android-play-billing-decision-record.md`, section 6.1):

| Lock | State on 2026-12-04 |
|---|---|
| Build switch (`FV_PLAY_BILLING=1`) | Play production has build 10, which has no billing code. Builds 11 to 14 carry billing and are on the internal testing track only. |
| Server flag `GOOGLE_PLAY_CATALOG_ACTIVE` | Absent in Vercel Production (verified 2026-12-04). |
| Play Console products | Created and active, United States only (2026-11-23). |

Only the exact string `1` turns the server flag on
(`isGooglePlayCatalogActive` in
`apps/web/lib/subscriptions/google-product-catalog.ts`). Unset, `0`, `true`
and ` 1` are all off. The value is read on every call.

With the flag on, for a build that sends the `(play)` marker:

- `/subscribe`, the dashboard and account settings show the Play purchase and
  manage surfaces instead of the web-browser message.
- On an `android-play` build, the credential form reached through "Sign in"
  shows "New here? Create a parent account" (`apps/web/app/signin/page.tsx`).
  The first screen's "I'm a parent" option is shown with the flag off as well,
  so it is not a sign of activation.
- The Play server actions accept purchases
  (`apps/web/lib/actions/google-play-subscription.ts`).
- The notifications webhook reads each message, re-reads Google and writes
  (`apps/web/app/api/webhooks/google-play/route.ts`).
- The daily reconcile run (04:30 UTC) adds a Google pass and the notification
  stall check (`apps/web/app/api/cron/reconcile-subscriptions/route.ts`).

Setting the flag changes nothing for a family on build 10. A family sees a
Play purchase only when the flag is on **and** a billing build is on the
track they install from. Promotion is a separate KC decision (section 9).

### The pilot flag

`GOOGLE_PLAY_PILOT_ACTIVE` is a second, narrower flag (FV-669 pilot,
`apps/web/lib/subscriptions/google-play-pilot.ts`). It is ON in production
today with two allowlisted synthetic test accounts (verified 2026-12-04).
While the public flag is off:

- Play billing is reachable only for payers with a row in
  `google_license_testers`.
- Only purchases Google marks as test purchases are admitted. A real purchase
  is refused for every payer, with no row and no acknowledgment
  (`checkPurchaseAdmission` in `google-play-sync.ts`).
- Surfaces shown before sign-in never consult it.

With the public flag on, the pilot flag widens nothing. Whether to remove it
at activation is a KC decision. A follow-up issue to remove it after launch is
recorded as filed; its number is NOT VERIFIED here.

`GOOGLE_PLAY_PILOT_ACTIVE` is not listed in `apps/web/.env.example`.

## 2. Pre-checks

Do these in order. Stop at the first one that fails.

1. **The release package is read and decided.** Every line of the go / no-go
   list in `docs/fv669-google-play-release-package.md` is DONE or carries a
   recorded KC decision.
2. **The three gates in `docs/android-play-release.md` are met:** FV-763
   passed in full, the FV-668 matrix passed, and KC approved this package.
3. **Legal text is ready to publish in the same step** (section 7).
4. **Store paperwork describes Google Play purchases** (decision record
   section 8): Data safety form, content rating answer for digital purchases,
   privacy policy. The current state of the Play Console forms is NOT VERIFIED
   by this document. KC confirms it in the Console.
5. **Production variables, by name only.** Vercel Production has
   `GOOGLE_PLAY_PUBSUB_AUDIENCE`, `GOOGLE_PLAY_PUBSUB_SERVICE_ACCOUNT`,
   `GOOGLE_PLAY_WIF_PROVIDER` and `GOOGLE_PLAY_SERVICE_ACCOUNT_EMAIL`. It does
   not have `GOOGLE_SDK_NODE_LOGGING`. Never read or print values.
6. **The server can get a Google token.** Run the manual workflow
   `play-auth-check` from `main`. Expect `http_status=200 result=pass`
   (console runbook step 6c).
7. **The endpoint answers.** `/api/health` returns 200. A browser GET of
   `/api/webhooks/google-play` on the `www` host returns 405.
8. **Cron jobs are registered.** The Vercel project lists the five cron jobs,
   including `reconcile-subscriptions`. The Google reconcile pass rides that
   job. Cron registration was missing until 2026-11-23 (FV-785).
9. **The allowlist review in section 3 is done.**
10. **No test subscription is still running.** Two Google test subscriptions
    were left running on 2026-12-03 and 2026-12-04. Their current state is NOT
    VERIFIED. See section 3 for why this matters.

## 3. Allowlist review (`google_license_testers`)

### Why this matters

At purchase time, a purchase that Google marks as a test purchase is
admitted and written only for a payer on `google_license_testers` (decision
record 7.4). What a stored test row grants later is a separate question,
covered below. The table is a
flat, hand-maintained list with no expiry. It has three columns: `payer_id`,
`note` (120 characters at most) and `created_at`. A row is removed when the
account is deleted.

Once the public flag is on, the entitlement read no longer filters on the
test marker (`getGoogleEntitlementSnapshotForPayer` in
`apps/web/lib/subscriptions/google.ts`). So:

- The allowlist gates NEW test purchases, with the public flag on or off:
  `checkPurchaseAdmission` rejects a Google-marked test purchase unless the
  payer is on the list. A stale row therefore lets that payer buy a free test
  subscription that grants real access, capacity and seat state.
- A stored test row that is still active grants access after activation
  whether or not its payer is still on the allowlist. Removing the allowlist
  row does not stop that grant. Step 5 below (end the running test
  subscriptions before the flag goes on) is the step that stops it.
- The account settings page shows real rows only once the public flag is on
  (`apps/web/app/dashboard/settings/page.tsx`). A tester whose only row is a
  test row would have access with no matching subscription card. This reading
  of the code has not been checked on a device: NOT VERIFIED.

### Checklist

1. **List the allowlist.**

   ```sql
   select payer_id, note, created_at
   from google_license_testers
   order by created_at;
   ```

   Expected on 2026-12-04: two rows, both synthetic test parents (test parent
   A added 2026-11-24, test parent B added 2026-12-03). The row count was
   reported from a KC-authorized production check and was not re-read for this
   document.

2. **Confirm no allowlisted payer holds real billing state.** Run the
   read-only query below. Expect zero rows.

3. **Remove test entries that are no longer needed.** Removing a row is a
   production data change and needs KC's approval for that change.

4. **Decide reviewer access.** The existing Play reviewer account has a
   permanent comp grant, so it never sees the purchase flow (decision record
   section 8, decision G8). Whether a second reviewer account exists, and
   whether it needs an allowlist row, is NOT VERIFIED. If one is added for a
   review window, remove it after approval.

5. **End or wait out running test subscriptions** before the flag goes on, and
   decide what happens to the stored test rows (KC decision).

### Read-only check: allowlisted payer with real billing state

Table and column names are from `supabase/migrations/`:
`google_license_testers` and `google_subscriptions` in
`20261111120000_google_play_provider_access.sql`; `apple_subscriptions` in
`20260911120000_apple_provider_access.sql`; `subscriptions` (Stripe) in
`20260520200000_baseline_profiles_links_subscriptions.sql`.

Run with a service-role connection. The client role cannot read the
allowlist.

```sql
select
  t.payer_id,
  t.note,
  bool_or(gs.id is not null)                  as has_real_google_row,
  bool_or(aps.environment = 'Production')     as has_production_apple_row,
  bool_or(s.status in ('active', 'trialing')) as has_active_stripe_row
from google_license_testers t
left join google_subscriptions gs
  on gs.payer_id = t.payer_id and gs.is_test_purchase = false
left join apple_subscriptions aps
  on aps.payer_id = t.payer_id and aps.environment = 'Production'
left join subscriptions s
  on s.parent_id = t.payer_id and s.status in ('active', 'trialing')
group by t.payer_id, t.note
having bool_or(gs.id is not null)
    or bool_or(aps.environment = 'Production')
    or bool_or(s.status in ('active', 'trialing'));
```

**Expected result: zero rows.** This query was written from the migrations
and has not been executed: NOT VERIFIED. Run it once against a local database
before relying on it.

## 4. Setting the flag

KC only. Do this in one sitting with section 7.

1. Publish the legal text (section 7) and confirm the live `/privacy` and
   `/terms` pages show it with the new effective date.
2. In Vercel, add `GOOGLE_PLAY_CATALOG_ACTIVE` with the value `1` on the
   **Production** environment only. No quotes, no spaces. Not on Preview or
   Development.
3. Redeploy production. A changed variable does not reach the running site
   until the next deployment (console runbook step 5).
4. Confirm by name that the variable is present on Production and that the
   newest production deployment is later than the edit. Run the Vercel
   command line from the primary checkout; a worktree is not linked and
   reports nothing useful.
5. Record the time (UTC) on FV-669.

The flag alone does not put a purchase in front of the public. That happens
when a billing build reaches a track the public installs from.

## 5. Post-activation verification

Run these straight after the redeploy.

| Check | Expected |
|---|---|
| `/api/health` | 200 |
| `play-auth-check` workflow from `main` | `http_status=200 result=pass` |
| GET `/api/webhooks/google-play` | 405 |
| Signed out, on a billing build: the credential form after "Sign in" | Shows "New here? Create a parent account" |
| Signed in as a parent who is not on the allowlist, on a billing build: `/subscribe` | Shows Play plans and prices, not the web-browser message |
| Same parent on the website or iOS | Unchanged |
| Production logs, filter `google-play` | No `push rejected` lines, no `Google verification unavailable` lines |
| Next `reconcile-subscriptions` run (04:30 UTC) | HTTP 200; the result now includes Google counts; no failure alert |
| Alert mailbox | No new `[FV Alert]` Google messages |

The first real purchase is the first proof of the real-money path. No
non-test charge has ever been made through Google Play. When one is made
(KC decision), confirm:

- the app unlocks and settings shows the plan, price and renewal date;
- the webhook answered 200 at the purchase time;
- a KC-authorized read-only check shows one `google_subscriptions` row with
  `is_test_purchase` false, `acknowledged` true and status `active`. Google
  refunds and revokes a purchase that stays unacknowledged for 3 days
  (decision record 7.3).

Not exercised on any device before activation, because the pilot never shows
them: in-app parent sign-up on the Android build, and a purchase by a payer
who is not on the allowlist. Both are NOT VERIFIED on a device. They are
covered by unit tests only.

## 6. Rollback

Three steps, in this order. All three are needed (FV-811).

1. Remove `GOOGLE_PLAY_CATALOG_ACTIVE` from Vercel Production.
2. Redeploy production and wait for it to finish (about three minutes).
3. Set the Skew Protection threshold to that new deployment. In Vercel:
   Deployments, the new production deployment, the menu next to **Visit**,
   **Skew Protection Threshold**, **Set**.

No new build is needed.

**Why step 3.** The project keeps an open app or browser tab on the
deployment it loaded from for up to 12 hours (Vercel Skew Protection,
FV-731). An older deployment still has the flag value it was built with.
Without step 3, an app that is already open can keep starting Google
purchases for up to 12 hours after the flag is off. Observed 2026-12-05 with
the pilot flag: with steps 1 and 2 only, an open app still opened the Play
purchase sheet; after step 3 the same open app was refused. New app launches
get the off state after step 2.

What step 3 does to everyone else: any open web, iOS or Android session on
an older deployment has its next in-app request answered by the new
deployment. The page may reload once, and a form being submitted at that
moment can be lost. A refused purchase in a stale app shows the generic
"Something went wrong" message until the app reloads.

Limits of the 2026-12-05 test: test purchases only, one device, the pilot
flag and not the public flag. Vercel does not document how to clear a
threshold; it only affects deployments created before it, and those leave
the 12-hour window by themselves.

The switch is not instant. Until step 3 is done, treat purchases as still
possible. The flags gate new purchases and the purchase screens
only. Since FV-800 and FV-801 (PRs #720 and #721, merged and deployed
2026-12-04), a stored real subscription keeps counting in every flag state;
what the flags change is who can start a purchase and whose test purchases
count.

**Public flag off and pilot flag off (full rollback).** Every `android-play`
build returns to consumption-only behaviour and shows "Subscribe to From
Victory from a web browser at fromvictoryapp.com." (decision record 6.1).

- The Play purchase actions refuse.
- The webhook still authenticates each push. A push for a stored real
  subscription is processed as normal. A push for a stored test subscription
  is ignored. A push for a purchase the server has never stored is dropped
  before any call to Google and answered 200.
- The daily reconcile still runs the Google pass and the stall check for
  stored real subscriptions.
- Test subscriptions count for nobody.

**Public flag off and pilot flag still on (the production state on 2026-12-04).** The
server is not inert.

- Payers who are not on the allowlist get the consumption-only behaviour
  above.
- Allowlisted payers keep pilot behaviour: they can start a purchase, and
  their Google test purchases count.
- A new real (non-test) purchase is still refused for everyone
  (`checkPurchaseAdmission`), so no real subscription can start in this state.
- A real subscription that was stored while the public flag was on keeps
  counting, as in every other state.

For a full rollback, remove both flags in step 1, before the redeploy in
step 2, so the deployment the threshold points at has both off. A flag
removed in a later deploy needs the threshold set again to that later
deployment; otherwise apps that loaded the earlier deployment can still
start pilot purchases until it is 12 hours old.

**Rollback does not cancel or refund anything at Google.** A family that has
already bought through Google Play keeps being billed by Google. Since FV-801
the server keeps counting their subscription with the public flag off: they
keep access, renewals and cancellations from Google are still recorded, the
daily reconcile still checks them, and deleting the account still asks Google
to stop renewal. Rollback therefore stops new Google purchases without
cutting off paying families.

Known limits with both flags off (recorded in PR #721):

- A push for an upgraded or replaced purchase whose new token the server has
  not stored is dropped. The daily reconcile is the backstop.
- The dashboard and add-athlete pages still show the web-browser message to a
  parent with a real Google subscription. Access is not affected.

Evidence for rollback:

- Observed 2026-12-01: with both flags off after test purchases existed,
  build 13 showed the web-browser message on the dashboard and on account
  settings, and offered no Play purchase.
- The same check on build 14: NOT VERIFIED.
- Rollback of the public flag itself: NOT VERIFIED. It has never been on.
- Account deletion while the public flag is off, from the code and unit
  tests (not run on a device): `deleteAccount` uses
  `getGoogleCancelableSubscriptionsForPayer`, which since FV-801 returns a
  payer's real subscriptions in every flag state. This matches the legal text
  drafted in PR #684, which says that deleting an account asks Google to stop
  renewal.
- None of the flag-off behaviour for a real subscription has been observed in
  production: no real Google subscription exists yet. All stored rows are
  test purchases.

## 7. What must be published together

The legal text is PR #684 (Privacy Policy and Terms wording for Google Play
billing, including the tester-list paragraph). It is a held draft. Its
reviews are clean and the privacy review is approved at its current head. Its
effective date must be set at publish. Changing the date moves the head, so
the privacy review must be repeated on the final head before merge.

- The text and the flag go live in the same activation step. Within that
  step the text is live first, then the flag (KC decision 2026-11-19).
- The text must not be published days ahead of the flag, and the flag must
  not be set without it.
- No build carrying the `(play)` marker is released beyond internal testing
  until `/privacy`, the processors list and the Data safety form all describe
  Google Play purchases and in-app account creation (decision record
  section 8).

PR #690 (a docs draft) is separate and does not gate activation.

Also record the change in `docs/gtm/product-truths.md` on the day it becomes
true. Until then nothing about Google Play subscriptions may be marketed.

## 8. The June billing-library check (create at activation, not now)

Google retires billing library versions on its own schedule. The decision
record (section 10.4) states that version 9 must be replaced by 2028-08-31
and that Google has moved about one major version a year.

At activation, create one recurring Linear issue, due each June:

- Title: "Check Google's Play Billing Library deprecation table".
- Task: read Google's current deprecation table, compare it with the library
  version in the Android build, and file the upgrade issue if one is due.
- Each upgrade is a native build, a device pass and a Play release.

Do not create it before activation. As of 2026-12-04 it does not exist.

## 9. KC-only actions

Nothing in this document authorizes any of these. Each needs KC's own
decision at the time.

| Action | Notes |
|---|---|
| Set or remove `GOOGLE_PLAY_CATALOG_ACTIVE` | Sections 4 and 6 |
| Keep or remove `GOOGLE_PLAY_PILOT_ACTIVE` | Section 1 |
| Promote a billing build beyond internal testing | Closed, open or production. Build 12 is test-only and is never promoted. |
| Play Console declarations | Data safety, content rating, target audience, trader status, reviewer access |
| Merge PR #684 and set its effective date | Section 7 |
| Changes to `google_license_testers` and cleanup of test rows | Production data changes |
| Cancelling the running Google test subscriptions | Section 3 |
| The first real (non-test) purchase | Section 5 |
| Creating the June issue | Section 8, at activation |

## 10. Where code and older documents disagree

Found while writing this runbook. The code is the authority.

- `docs/play-billing-console-runbook.md` ("What this runbook does NOT cover")
  says the notification stall check is not wired to any schedule. The code
  runs it inside the daily reconcile route when either flag is on.
- The same runbook (step 5) and the decision record (6.1) describe the
  webhook and new server paths as inert whenever the public flag is unset.
  With the pilot flag on they process test purchases for allowlisted payers.
- `docs/android-play-release.md` says builds 11, 12 and 13 are used and the
  next upload needs `versionCode` 14. Build 14 was uploaded to internal
  testing on 2026-12-02, so the next upload needs 15.
- `docs/fv763-minified-billing-check.md` still opens with "recipe only.
  Nothing in this document has been run." Its checks have since been run
  (see the release package).
