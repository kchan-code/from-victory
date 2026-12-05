# FV-669: Google Play billing release package, build 14

**Status: DRAFT for KC's go / no-go decision. Nothing here activates
anything.** Written 2026-12-04. Times are UTC.

This package covers Android build 14 (`versionCode` 14, `versionName` 1.0.1),
which is on the Play **internal testing track only**. Play production still
has build 10, which has no billing code.

Activation steps and rollback are in `docs/google-play-activation-runbook.md`.

Words used here:

- **PASS** means the outcome was observed on the date given.
- **NOT VERIFIED** means it was not observed, or the evidence is not in the
  record this package was written from.
- **NOT RECORDED** means no value was written down.
- "Reported by Codex" means database state reported by Codex from a
  KC-authorized read-only production check. It was not re-read for this
  package.

Accounts are named by role: the owner test account (the Google account that
owns the Play Console and is a license tester), the second tester (a second
license-tester Google account), test parent A and test parent B (synthetic
From Victory parent accounts on the server allowlist).

## 1. What was verified and what was not

### Verified

- Every purchase in this package was a Google **test purchase** made with a
  Google test card. Each purchase sheet said the tester would not be charged.
- All testing was on Android **emulators**, with the app installed from the
  Play internal testing track.
- The public flag `GOOGLE_PLAY_CATALOG_ACTIVE` was absent from production
  throughout. Testing used the pilot flag `GOOGLE_PLAY_PILOT_ACTIVE`, which
  limits Play billing to allowlisted test parents and to test purchases.
- On build 14: purchases on tiers 1, 3, 4 and 5 (monthly), tier 2 (monthly
  by in-app upgrade, and yearly), a declined card,
  the 7-day free trial, payment decline through grace to hold, hold recovery,
  early refund with access removed, and a second device.
- On build 13: a tier 1 yearly purchase (row 2), a user cancel (row 4),
  expiry (row 5) and an in-app upgrade from 1 to 2 athletes (row 10).
- On build 14 (2026-12-04): an in-app upgrade from 1 to 2 athletes (row 21),
  a user cancel (row 22), expiry (row 23) and a tier 2 yearly purchase
  (row 24). Tier 1 yearly was not repeated on build 14, and tier 2 monthly
  was reached on build 14 only by upgrade, not by a first purchase.
- Restore purchases ran on build 13 and again on build 14 (2026-12-04).
- On build 13 only: the over-capacity seat selection screen (row 9).
- Server recording: for four runs (the first pilot purchase, the refund run,
  the hold recovery run and the trial run) the stored row, including the
  acknowledged flag, was reported by Codex from a read-only production check.
  On 2026-12-04 Codex also reported, from a read-only production check with
  no tokens or payer ids read, that all 16 stored Google subscription rows
  are test purchases and acknowledged, with no unacknowledged row and no real
  row; this covers the rows stored for rows 21, 23 and 24, including the upgrade row, which carries a
  linked earlier token. The other PASS rows rest on the webhook status and
  what the app showed.
- Native code is recorded as unchanged between build 11 and build 13. Build
  14 was built from a later commit that adds the declined-payment message
  (FV-793).
- The keyless Google token exchange works in production (first pass
  2026-11-22).
- A Play test notification was delivered and accepted (2026-11-21).

### Not verified

- **No real (non-test) charge has ever been made through Google Play.** The
  real-money path, payouts and Google's real refund flow are untested.
- **No physical Android device has been used.** Emulators only.
- A Restore tap from a second device or a second install on build 14. Restore was run only on the device and account that made the purchase (2026-12-04, PASS).
- The over-capacity seat selection screen on build 14. On 2026-12-04 the plan
  chooser offered 2 to 5 athletes to a parent with two athletes, so a plan
  smaller than the athlete count could not be bought and the screen was not
  reached. Row 9 (build 13) is the only device evidence.
- A yearly purchase on tiers 3, 4 and 5. Yearly ran on tier 1 (build 13) and
  tier 2 (build 14).
- When each purchase was acknowledged. The stored-row check is a snapshot
  of the acknowledged flag, not a record of acknowledgment times, and it
  says nothing about future purchases. Acknowledgment within Google's
  3-day limit stays a launch gate (checklist line 30).
- Downgrade. There is no in-app Google downgrade path. Not run.
- Whether a charge-back removes access early. The one run was inconclusive.
- Upgrade during a trial, re-subscribing from outside the app, switching
  accounts on a shared device, a payer who also holds a Stripe or Apple
  subscription, deleting an account that has an active Play subscription, and
  proof that a purchase binding cannot cross payers. These are listed for
  FV-668 in the decision record (sections 10.1 and 10.2). Their evidence is
  not in the record used here: see FV-668. NOT VERIFIED HERE.
- In-app parent sign-up on the Android build, and a purchase by a parent who
  is not on the allowlist. The pilot never shows either. Unit tests only.
- The over-capacity path of the upgrade offer fix (FV-796). Unit tests only.
- Rollback on build 14, and rollback of the public flag itself. The pilot
  flag coming off was observed on build 13 (2026-12-01).
- The alert limiter (FV-790) has not been seen handling a real alert in
  production.
- FV-788 (Apple reconcile on a real row inside its window) is open. It is
  unrelated to Google.

### Build 14 identity

| Item | Recorded value |
|---|---|
| Application id | `com.fromvictoryapp.app` |
| `versionCode` / `versionName` | 14 / 1.0.1 |
| Built from | `main` at `7884f9b1`, `FV_PLAY_BILLING=1` |
| Bundle SHA-256 (truncated as recorded) | `9717fe65…3a582d813f` |
| Signing certificate SHA-256, prefix as recorded | `A8:67:FB:86` |
| Preflight | PASS (`--min-version-code 14 --aab`) |
| Manifest | `com.android.vending.BILLING` present; no debuggable attribute |
| User-Agent marker | `FVBuild/14` |
| Track | Internal testing only, released 2026-12-02 about 23:02 |
| Full bundle SHA-256 | `9717fe651e6e99c7df38a0e0700f16edc0ca6d0d80b08bf721254a3a582d813f`, computed 2026-12-04 from the local `app-release.aab` (file time 2026-12-02, before the upload). It matches the truncated value above. Not compared with a hash shown by Play Console. |
| Certificate compared with Play Console after upload | NOT RECORDED — capture before promotion |
| `mapping.txt` uploaded with the bundle | NOT RECORDED — capture before promotion. A local copy of `mapping.txt` from the same build output is kept with the bundle. |

`apps/native/android/app/build.gradle` on `main` still says `versionCode 14`.
Code 14 is used. The next upload needs 15 or higher.

## 2. Evidence index: FV-668 purchase matrix

Monthly test subscriptions renew every 5 minutes, yearly every 30 minutes,
and the test trial lasts 3 minutes.

| # | Row | Build | Date and time (UTC) | Result | Evidence recorded |
|---|---|---|---|---|---|
| 1 | Tier 1 monthly purchase, six renewals, expiry | 12 | 2026-12-01 19:53 to 20:28 | PASS | Settings showed Active, 1 athlete, $5.00 / month. Webhook 200 at purchase and at each renewal. Access removed at the end. Stored row expired, acknowledged, test: reported by Codex. |
| 2 | Tier 1 yearly purchase | 13 | 2026-12-02 15:22:00 | PASS | Webhook 200 at 15:22:02. Settings showed Active, yearly, $49.00 / year. |
| 3 | Restore purchases | 13 | 2026-12-02 15:23:04 | PASS | Subscription stayed Active. |
| 3a | Restore purchases | 14 | 2026-12-04 15:21 | PASS | With an active test subscription (bought 15:20:33, webhook 200), "Restore purchases" in Account settings returned "Your subscription is restored."; server action 200. Same device and account as the purchase. A cross-device Restore tap was NOT RUN. |
| 4 | User cancel in Google Play | 13 | 2026-12-02 15:23:55 | PASS on the server. Label defect FV-792, fixed. | Webhook 200 at 15:23:57. Fix checked on device 16:26: settings showed "Canceled" and "Access ends". |
| 5 | Expiry after cancel | 13 | 2026-12-02 15:52:03 | PASS | Webhook 200. App back to "Choose a plan" at 15:54. |
| 6 | Declined card | 13 | 2026-12-02 15:55:48 | PASS on the server. Message defect FV-793. | Nothing reached the server. App showed the wrong card. |
| 7 | Declined card, corrected message | 14 | 2026-12-02 23:04:46 | PASS | App showed "Payment didn't go through" with Try again. No request reached the server. |
| 8 | Tier 1 monthly purchase | 13 | 2026-12-02 15:57:52 | PASS | Dashboard unlocked. |
| 9 | Athlete cap and seat selection when over capacity | 13 | 2026-12-02 16:19 | PASS after fix FV-794 | Dashboard asked which athlete stays active. A further add was refused and offered the upgrade. |
| 10 | Upgrade 1 to 2 athletes, in app | 13 | 2026-12-02 16:20:46 | PASS. Form defect FV-795, fixed. | Webhooks 200 at 16:20:50 and 16:20:52. Settings showed 2 athletes, $8.00 / month. |
| 11 | Tier 2 purchase, then upgrade 2 to 3 with the add-athlete form resubmitting | 13 | 2026-12-02 19:41 to 19:46 | PASS | Three athletes listed after the upgrade. Request status codes were not captured for this run. |
| 12 | Tier 4 monthly purchase (charge-back test card) | 14 | 2026-12-02 23:06:20 | Purchase PASS. Early revoke INCONCLUSIVE. | Webhooks 200. Access ended about when the test period would have ended anyway. |
| 13 | Tier 5 monthly purchase | 14 | 2026-12-02 23:17:40 | PASS | Webhooks 200 at 23:17:42 and 23:18:29. |
| 14 | Payment decline, grace, then hold | 14 | 2026-12-02 23:18 to 23:36 | PASS, one observation | Access kept at 23:24 (grace). Access removed by 23:30 (hold). A parent on hold sees only "Choose a plan", with nothing about fixing the payment in Google Play. |
| 15 | Early refund and revoke | 14 | 2026-12-03 14:48 to 14:49 | PASS | Tier 3 monthly. Refunded in Play Console with entitlement removed. Three webhook calls, all 200. App showed "Choose a plan" about 4 minutes before the natural expiry. Stored row expired, acknowledged, test, ending at the refund time: reported by Codex. |
| 16 | Payment decline, hold, recovery | 14 | 2026-12-03 15:17 to 15:30 | PASS | Tier 3 monthly. Hold reached 15:27:58 (webhook 200), access removed. Payment fixed 15:29:07 (webhook 200 at 15:29:09). App unlocked at 15:30:04. Stored row active, acknowledged, test: reported by Codex. |
| 17 | Second device, same parent | 14 | 2026-12-03 16:53 to 16:56 | PASS, one observation | Bought on device 1. Device 2 showed "You're subscribed through Google Play" on `/subscribe` and unlocked after a restart. The dashboard already open on device 2 stayed stale until the app was restarted: FV-799, not a launch blocker (KC, 2026-12-03). |
| 18 | 7-day free trial, tier 1 monthly | 14 | 2026-12-04 03:27:25 | PASS | App showed "7-DAY FREE TRIAL". The Play sheet showed a 3-minute test trial. Webhook 200 at 03:27:28. Trial-to-paid webhook 200 at 03:30:33. Stored row active, acknowledged, test: reported by Codex. |
| 19 | Downgrade | — | — | NOT RUN | No in-app path. |
| 20 | Upgrade in trial; out-of-app re-subscribe; account switch; cross-provider; deletion with an active Play subscription; binding isolation | — | — | See FV-668 | NOT VERIFIED HERE |
| 21 | Upgrade 1 to 2 athletes, in app, monthly | 14 | 2026-12-04 15:44:53 | PASS | Adding a second athlete on a 1-athlete plan showed "Confirm this change" with the new price. The Play sheet showed the approving test card and "You will not be charged". Webhooks 200 at 15:44:55 and 15:44:56. The athlete was added. Settings showed 2 athletes, monthly, $8.00 / month. No missing-class errors in the device log. Stored row (Codex, 2026-12-04): tier 2 monthly, created 15:44:55, linked to the earlier token, acknowledged, test. |
| 22 | User cancel in Google Play | 14 | 2026-12-04 15:46:14 | PASS | Webhook 200 at 15:46:16. Settings showed "Canceled" and "Access ends". |
| 23 | Expiry after cancel | 14 | 2026-12-04 15:50:46 | PASS | Webhook 200 at 15:50:46. App back to "Choose a plan" at 15:51. Stored row (Codex, 2026-12-04): expired 15:50:43, last verified 15:50:46. |
| 24 | Tier 2 yearly purchase | 14 | 2026-12-04 15:52:24 | PASS | Play sheet: $78.00 per 30 minutes, approving test card, "You will not be charged". Webhook 200 at 15:52:27. Dashboard unlocked. Settings showed Active, 2 athletes, yearly, $78.00 / year. Canceled in Play at 15:53:30 so it ends after one test period (about 16:22); it is not a test subscription left running. Stored row (Codex, 2026-12-04): tier 2 yearly, created 15:52:28, acknowledged, test, canceled, ending 16:22:25. |

Earlier Play-side checks (FV-763, minified build): on test-only build 12,
2026-11-25, the product query returned all five products with monthly and
yearly prices, and one purchase and one restore completed. On build 14
(minified, installed from Play), the purchase rows above could not have run
without the product query and the purchase call working, and the server
recorded them. On 2026-12-04 the plan chooser showed prices for 1 to 5
athletes, monthly and yearly; a test purchase and Restore completed (row 3a);
and the device log, cleared before that session, held no
`ClassNotFoundException`, `NoSuchMethodError` or `NoSuchFieldError`. This is
recorded on FV-763.

Limits of the stored-row evidence: each Codex report is a snapshot of current
state, not a log of transitions, and rows were matched to test runs by time.
The 2026-12-04 report shows the acknowledged flag as it stood then; it does
not show when each acknowledgment happened.

Defects found during the matrix:

| Issue | What | State |
|---|---|---|
| FV-792 | Settings said Active after a cancel | Fixed, checked on device |
| FV-793 | Wrong message after a declined card | Fixed in build 14, checked on device |
| FV-794 | Athlete cap not applied in pilot mode | Fixed, checked on device |
| FV-795 | Add-athlete form lost its fields after an upgrade | Fixed, checked on device (at-capacity path) |
| FV-796 | Stale upgrade offer when still over capacity | Fixed, unit tests only |
| FV-799 | Second device dashboard stale until restart | Open, not a launch blocker |

## 3. Store paperwork state

| Item | Recorded state | Current state |
|---|---|---|
| Merchant account | Enrollment and the 15% fee program recorded complete 2026-11-19. | NOT VERIFIED by this session |
| Bank verification | KC reported it verified 2026-11-20. A Console read relayed on 2026-12-02 showed the payout account as primary with no pending warning. Console read 2026-12-04 (this session, read-only): the Payments profile page shows a checking account under "How you get paid"; no warning was visible on the part of the page that was read. No payout has been tested. | SEEN in Console 2026-12-04. Payout untested. |
| Trader status | Account-level declaration saved (relayed 2026-12-02). App-level declaration published 2026-12-03 about 02:58. An account-level notice with a 2027-02-01 deadline was still showing on 2026-12-02. Console read 2026-12-04 (this session, read-only): the Developer account page shows Trader status "Trader", with the website, contact email and phone, and developer email and phone marked verified; the Console home page shows 0 policy tasks. The notification center was not opened, so whether the 2027-02-01 notice still shows is NOT CHECKED. | SEEN in Console 2026-12-04. |
| Products | `family.1` to `family.5`, each `monthly` and `yearly`, active, United States only. Prices $5.00 / $49.00, $8.00 / $78.00, $11.00 / $106.99, $14.00 / $135.99, $17.00 / $164.99. KC confirmed the yearly prices 2026-12-02. | Yearly prices for `family.3`, `family.4` and `family.5` SEEN in Console 2026-12-04 (read-only): $106.99, $135.99, $164.99. The other prices are as recorded 2026-11-23; of those, $5.00, $8.00, $49.00 and $78.00 also appear in section 2. |
| Trial offer | `trial-7d` on both `family.1` base plans only. | As recorded 2026-11-23 |
| Grace period | Entered as 16 days on all ten base plans at creation (2026-11-23). KC decided 2026-12-02 that Google stays at 14 days, with no Console change. These two records disagree. | SEEN in Console 2026-12-04 (read-only, nothing changed): all ten base plans show a 16-day grace period and a 44-day account hold. KC DECISION 2026-12-04: keep 16 days, matching the Console and Apple; this supersedes the 2026-12-02 note. No Console change. |
| Pause and resubscribe | Decided off. On 2026-12-02 Play offered "Pause your subscription" and "Resubscribe" on a test subscription. | PARTLY SEEN in Console 2026-12-04 (read-only): resubscribe is "Don't allow" on the seven base plans where it was read (`family.1` yearly, `family.2` monthly and yearly, `family.3` monthly and yearly, `family.4` monthly, `family.5` monthly). No pause setting appears on the base-plan pages; where pause is set was not found. |
| License testers | Two Google accounts. Internal testing list has three. | Reported 2026-12-03, not re-checked |
| Server allowlist | Two synthetic test parents. | Verified 2026-12-04 |
| Server flags | Public billing off, pilot on. | 2026-12-04: the public variable is not set in production and the pilot variable is set (names only). The pilot value is stored as a protected variable and cannot be read back, so its exact value was not checked. The code treats only the exact value `1` as on. An allowlisted parent bought test subscriptions that day (rows 21 to 24), so the pilot is on in effect. |
| Service account access in Play Console | The runbook says not to grant "View financial data". | SEEN in Console 2026-12-04 (read-only): the app-level grant is View app information, View app quality information, View financial data, and Manage orders and subscriptions. The runbook now carries a dated note saying so (FV-804). No access was changed. The server read a test purchase from Google Play with this grant on 2026-12-05 (row 33). |
| Data safety form for a billing build | Answers were decided 2026-11-19. | Console state NOT VERIFIED |
| Content rating answer for digital purchases | — | NOT VERIFIED |
| Target audience and Families declaration | — | NOT VERIFIED |
| Reviewer access to the purchase flow | The existing reviewer account is comped and never sees a purchase screen. | NOT VERIFIED whether a second account exists |
| Legal text, PR #684 | Held draft. Reviews clean. Privacy review approved at its current head. Effective date to be set at publish. | Not published |
| PR #690 | Held docs draft. | Not merged |
| Tracks | Production: build 10. Internal testing: build 14. | As recorded 2026-12-02 |

## 4. Go / no-go checklist

| # | Line | State |
|---|---|---|
| 1 | Billing code merged; off for the public behind the public flag (the pilot flag is on, so allowlisted test accounts can make test purchases) | DONE |
| 2 | Play Console products, base plans and trial offer created | DONE |
| 3 | Notifications pipeline delivers and is accepted | DONE (2026-11-21) |
| 4 | Keyless Google token exchange works in production | DONE (2026-11-22) |
| 5 | First verified test purchase recorded and acknowledged | DONE (2026-12-01) |
| 6 | FV-763 minified-build check | DONE on build 14 (2026-12-04: prices shown, test purchase, Restore row 3a, no missing-class errors in the device log; see the paragraph under section 2 and FV-763). Emulator only. |
| 7 | FV-668 matrix: planned rows run | DONE except rows 19 and 20, and with the per-build gaps listed in section 1 |
| 8 | Defects from the matrix fixed (FV-792 to FV-796) | DONE; FV-796 unit tests only |
| 9 | FV-799, second device stale dashboard | KC DECISION made 2026-12-03: follow-up, not a blocker |
| 10 | Activation runbook written | DONE (draft, this PR) |
| 11 | Rollback tested | PARTLY DONE. Pilot flag off and on was observed on build 14 on 2026-12-05 with test purchases, including the Skew Protection threshold step (row 36). NOT DONE for the public flag or for a real subscription. Pilot flag rollback was also observed on build 13. |
| 12 | Build 14 full hash, certificate comparison and mapping file captured | PARTLY DONE. Full hash recorded (section 1). Certificate comparison and mapping upload NOT DONE. |
| 13 | A real (non-test) purchase | NOT DONE. KC DECISION whether to make one before or at launch. |
| 14 | A physical Android device pass | NOT DONE. KC DECISION. |
| 15 | Legal text PR #684 published with its effective date | NOT DONE. KC DECISION, in the activation step. |
| 16 | Data safety, content rating and audience declarations describe Google Play purchases | NOT VERIFIED. KC-only. |
| 17 | Trader status and bank verification | SEEN in Play Console 2026-12-04: Trader status "Trader"; a checking account is the payout method. KC verified both earlier. No payout tested. |
| 18 | Grace period | DECIDED 2026-12-04 (KC): 16 days, as the Console shows. Supersedes the 14-day note of 2026-12-02. |
| 19 | Pause and resubscribe settings match the decision | PARTLY DONE. Resubscribe is off on the seven base plans read. Pause setting not found. |
| 20 | Hold screen shows only "Choose a plan" | KC DECISION: accept or change before launch |
| 21 | Allowlist review and test-row cleanup | NOT DONE. KC DECISION. FV-800 (PR #720, merged and deployed 2026-12-04) makes test subscriptions count only for allowlisted parents in every mode, so no cleanup is needed to enforce that rule. |
| 22 | The two Google test subscriptions still running | KC DECISION |
| 23 | Pilot flag: keep or remove at activation | KC DECISION |
| 24 | Reviewer access to the purchase flow | KC DECISION |
| 25 | Plan for paying Google families if the flag is rolled back after launch | DONE in code, NOT VERIFIED in production for a real subscription. Pilot flag off and on was observed on build 14 on 2026-12-05 with test purchases (row 36). FV-801 (PR #721, merged and deployed 2026-12-04) keeps real subscriptions working with the public flag off: access, cancel on account deletion, notifications and the daily check. No real Google subscription exists yet, so this has only been shown by unit tests. |
| 26 | Promote a billing build beyond internal testing | KC DECISION |
| 27 | Set `GOOGLE_PLAY_CATALOG_ACTIVE` | KC DECISION |
| 28 | June billing-library issue | NOT DONE by design. Created at activation. |
| 29 | Product truths entry for public availability | NOT DONE by design. Written when it becomes true. |
| 30 | Every purchase is acknowledged within Google's 3-day limit | OPEN. All 16 stored test rows were acknowledged as of 2026-12-04 (Codex snapshot), including an upgrade. Re-check on the first real purchases. |
| 31 | A parent who already pays through Stripe or Apple cannot start a Google purchase (FV-802) | DONE 2026-12-05. FV-802 (PR #725, merged and deployed). Starting a Google purchase is refused when the parent is already covered by Stripe, Apple or a comp; nothing is sent to Google. If the server cannot read the parent's status, it refuses and sends one alert. Shown by unit tests only: no test account holds both a Stripe or Apple subscription and Google access, so it was not tried on a device. The refusal shows the generic error message; a dedicated message is FV-810 (KC picks the wording). |
| 32 | Rate limit on starting and submitting a Google purchase (FV-803) | DONE 2026-12-05. FV-803 (PR #723, merged; migration `20261204120000` applied to production the same day). Per parent: 20 starts and 30 submits per 60 minutes. A limited submit shows the existing "Purchase pending" state. After the deploy an allowlisted parent bought a test subscription and used Restore on build 14 with the Google test card; both worked. The limit itself was not reached on a device. |
| 33 | A check that the server can read a purchase from Google Play, separate from the sign-in check; runbook access text corrected (FV-804) | DONE 2026-12-05. FV-804 (PR #724, merged and deployed). The manual `play-auth-check` workflow now has a "Play API read" step. Run on production 2026-12-05: HTTP 200, result `read_ok`, reading a test purchase. The runbook access text carries a dated correction. |
| 34 | Notification retry and dead-letter settings recorded (FV-805) | DONE 2026-12-04. Before the change (read-only): the push subscription retried immediately (no backoff), has no dead-letter topic, a 10-second acknowledgment deadline, 7-day retention, and authenticated push. In the six hours before the read the webhook received 13 requests, all answered 200, so none of those deliveries was rejected. KC approved backoff the same day: the retry policy was changed to exponential backoff, 10 seconds minimum and 600 seconds maximum, and read back after saving. Dead-letter, acknowledgment deadline, retention, endpoint and authentication were left as they were. A failed delivery retried with backoff has not been observed yet. |
| 35 | Cancel and decline messages do not say "you weren't charged" (FV-807) | DONE 2026-12-05. FV-807 (PR #726, merged and deployed). The cancel message no longer says anything about charges. The decline message tells the parent to check their payment method in Google Play and says Google Play shows any charges. Shown by unit tests; not seen on a device because the Google test card that declines was not used after the change. |
| 36 | Turning the flag off stops purchases from apps that are already open (FV-811) | DONE as a procedure 2026-12-05, with limits. Flag off and redeploy did not stop an open app: it was still answered by the previous deployment a few minutes later. The project allows that for up to 12 hours from the old deployment's creation. Adding the Skew Protection threshold did: the same open app was then refused. Tested with the pilot flag and test purchases on build 14, one device. Rollback is now three steps: activation runbook section 6. |

FV-788 is open and is not on this list. It concerns Apple only.
