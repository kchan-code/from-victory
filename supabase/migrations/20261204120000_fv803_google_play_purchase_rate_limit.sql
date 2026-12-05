-- FV-803: per-payer throttle on the two Google Play purchase server actions.
--
-- Extends the closed CHECK on auth_rate_limit_events.action with
-- 'google_play_begin' and 'google_play_submit' so beginGooglePlayPurchase and
-- submitGooglePurchase can reuse the existing rateLimitGate store (keyed on an
-- HMAC digest of the signed-in payer id; no purchase token or binding id is
-- stored). No new table, column, policy or grant: the table's existing
-- RLS/grants are unchanged, and retention is unchanged (prune_rate_limit_events()
-- deletes rows older than 2 hours). The other 15 actions are carried over
-- verbatim.

alter table public.auth_rate_limit_events
  drop constraint if exists auth_rate_limit_events_action_check;

alter table public.auth_rate_limit_events
  add constraint auth_rate_limit_events_action_check
  check (action in (
    'sign_in',
    'sign_up',
    'athlete_sign_in',
    'claim_pairing',
    'generate_pairing_code',
    'password_reset',
    'password_update',
    'username_sign_in',
    'preview_invite',
    'signup_verify',
    'signup_resend',
    'apple_signin',
    'apple_handoff',
    'pregame_selections',
    'contact_form',
    'google_play_begin',
    'google_play_submit'
  ));

comment on column public.auth_rate_limit_events.action is
  'The server action that generated this event: sign_in, sign_up, '
  'athlete_sign_in, claim_pairing, generate_pairing_code, password_reset, '
  'password_update, username_sign_in, preview_invite, signup_verify, '
  'signup_resend, apple_signin (reserved, FV-673), apple_handoff (reserved, '
  'FV-673), pregame_selections (FV-749 throttle on selection totals), '
  'contact_form (FV-334 throttle on the public contact form), '
  'google_play_begin or google_play_submit (FV-803 per-payer throttle on the '
  'Google Play purchase actions).';
