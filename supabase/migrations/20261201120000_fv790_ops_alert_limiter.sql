-- =============================================================================
-- Migration: 20261201120000_fv790_ops_alert_limiter.sql
--
-- Purpose: FV-790 — durable duplicate suppression and a global daily cap for
--   operational alert emails (notifyError -> Resend). A failing webhook that
--   was redelivered ~80 times a minute for 24 minutes sent one email per
--   failure and exhausted the shared Resend quota.
--
-- Design: ONE atomic call, claim_ops_alert(), decides send / duplicate /
--   capped, so concurrent serverless instances cannot both pass.
--
-- Privacy: neither table holds personal data. alert_key is the static alert
--   label chosen in code (never user input, never a message or context value).
--   No FK to profiles by design: these are operational counters, not user data
--   (nothing to cascade on account deletion). Both tables are bounded: rows
--   older than 90 days are pruned inside the function.
--
-- Access: service-role only. RLS enabled with NO policies, plus explicit
--   REVOKEs (newer Supabase images grant ALL on new tables to anon and
--   authenticated, so absence of a policy alone is not enough).
--
-- Semantics of claim_ops_alert(p_key, p_dedup_seconds, p_daily_cap):
--   1. Dedup: the key (truncated to 200 chars) is claimed if it was never sent
--      or last sent more than p_dedup_seconds ago. Otherwise 'duplicate' and
--      that key's suppressed_count is incremented.
--   2. Cap: the current UTC day's sent_count is incremented only while it is
--      below p_daily_cap. Otherwise 'capped' and that day's suppressed_count is
--      incremented. The day rolls over at 00:00 UTC.
--   3. If the cap refuses, the dedup claim from step 1 STAYS claimed: that
--      label stays quiet for the rest of its window instead of retrying the
--      cap check (and every other alert keeps being suppressed anyway).
--   Invalid arguments (null/empty key, non-positive numbers) raise 22023; the
--   caller treats any error as "limiter unavailable" and fails closed (no
--   email is sent).
-- =============================================================================

create table public.ops_alert_dedup (
  alert_key        text        primary key,
  last_sent_at     timestamptz not null,
  suppressed_count integer     not null default 0
);

create table public.ops_alert_daily (
  day              date        primary key,
  sent_count       integer     not null default 0,
  suppressed_count integer     not null default 0
);

create index ops_alert_dedup_last_sent_at_idx
  on public.ops_alert_dedup (last_sent_at);

comment on table public.ops_alert_dedup is
  'FV-790: last-send time per alert label for notifyError dedup. Static labels '
  'only, no personal data. Service-role only; rows pruned after 90 days.';
comment on table public.ops_alert_daily is
  'FV-790: per-UTC-day count of alert emails sent/suppressed (global cap). '
  'No personal data. Service-role only; rows pruned after 90 days.';

alter table public.ops_alert_dedup enable row level security;
alter table public.ops_alert_daily enable row level security;
-- Deliberately NO policies: no client may read or write either table.

revoke all privileges on table public.ops_alert_dedup from public, anon, authenticated;
revoke all privileges on table public.ops_alert_daily from public, anon, authenticated;

create or replace function public.claim_ops_alert(
  p_key           text,
  p_dedup_seconds integer,
  p_daily_cap     integer
)
returns text
language plpgsql
set search_path = ''
as $$
declare
  v_key  text;
  v_day  date := (now() at time zone 'utc')::date;
  v_won  boolean;
begin
  if p_key is null or btrim(p_key) = ''
     or p_dedup_seconds is null or p_dedup_seconds <= 0
     or p_daily_cap is null or p_daily_cap <= 0 then
    raise exception 'claim_ops_alert: invalid arguments' using errcode = '22023';
  end if;

  v_key := left(p_key, 200);

  -- 1. Dedup claim. No row returned => another send is still inside the window.
  insert into public.ops_alert_dedup as d (alert_key, last_sent_at, suppressed_count)
  values (v_key, now(), 0)
  on conflict (alert_key) do update
    set last_sent_at = now(), suppressed_count = 0
    where d.last_sent_at < now() - make_interval(secs => p_dedup_seconds)
  returning true into v_won;

  if v_won is not true then
    update public.ops_alert_dedup
       set suppressed_count = suppressed_count + 1
     where alert_key = v_key;
    return 'duplicate';
  end if;

  -- 2. Global daily cap (UTC). No row returned => cap reached.
  v_won := null;
  insert into public.ops_alert_daily as t (day, sent_count)
  values (v_day, 1)
  on conflict (day) do update
    set sent_count = t.sent_count + 1
    where t.sent_count < p_daily_cap
  returning true into v_won;

  if v_won is not true then
    update public.ops_alert_daily
       set suppressed_count = suppressed_count + 1
     where day = v_day;
    -- The dedup claim from step 1 intentionally stays claimed.
    return 'capped';
  end if;

  -- Bounded tables: cheap prune, only on the (rare) send path.
  delete from public.ops_alert_daily where day < v_day - 90;
  delete from public.ops_alert_dedup where last_sent_at < now() - interval '90 days';

  return 'send';
end;
$$;

comment on function public.claim_ops_alert(text, integer, integer) is
  'FV-790: atomic alert-email limiter. Returns send | duplicate | capped. '
  'Service-role only. Cap refusal leaves the dedup claim in place.';

revoke all on function public.claim_ops_alert(text, integer, integer) from public, anon, authenticated;
grant execute on function public.claim_ops_alert(text, integer, integer) to service_role;
