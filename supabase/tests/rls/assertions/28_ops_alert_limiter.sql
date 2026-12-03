-- =============================================================================
-- RLS assertions — ops alert limiter (FV-790)
--
-- ops_alert_dedup / ops_alert_daily and claim_ops_alert() are service-role
-- only. anon and authenticated must be unable to read or write either table or
-- execute the function, and the function must decide send / duplicate / capped
-- as documented. Everything that writes rolls back.
-- =============================================================================

-- (a) RLS on, no policies, no client privileges.
do $$
declare t text; p text;
begin
  foreach t in array array['ops_alert_dedup', 'ops_alert_daily'] loop
    assert (select relrowsecurity from pg_class where oid = ('public.' || t)::regclass),
      format('FV-790 FAIL: RLS not enabled on %s', t);
    assert (select count(*) from pg_policies where schemaname = 'public' and tablename = t) = 0,
      format('FV-790 FAIL: %s must have no policies', t);
    foreach p in array array['SELECT', 'INSERT', 'UPDATE', 'DELETE'] loop
      assert not has_table_privilege('anon', 'public.' || t, p),
        format('FV-790 FAIL: anon has %s on %s', p, t);
      assert not has_table_privilege('authenticated', 'public.' || t, p),
        format('FV-790 FAIL: authenticated has %s on %s', p, t);
    end loop;
  end loop;
end $$;

-- (b) Behaviour as service_role.
begin;
  set local role service_role;
  do $$
  begin
    delete from public.ops_alert_dedup;
    delete from public.ops_alert_daily;

    assert public.claim_ops_alert('fv790-a', 3600, 2) = 'send', 'FV-790 FAIL: first claim must send';
    assert public.claim_ops_alert('fv790-a', 3600, 2) = 'duplicate', 'FV-790 FAIL: repeat inside window must be duplicate';
    assert (select suppressed_count from public.ops_alert_dedup where alert_key = 'fv790-a') = 1,
      'FV-790 FAIL: duplicate must increment suppressed_count';

    assert public.claim_ops_alert('fv790-b', 3600, 2) = 'send', 'FV-790 FAIL: other key sends (2nd of cap 2)';
    assert public.claim_ops_alert('fv790-c', 3600, 2) = 'capped', 'FV-790 FAIL: third distinct key must be capped';
    assert (select suppressed_count from public.ops_alert_daily) = 1, 'FV-790 FAIL: capped must increment daily suppressed_count';
    assert (select sent_count from public.ops_alert_daily) = 2, 'FV-790 FAIL: sent_count must stop at the cap';
    -- cap refusal leaves the dedup claim in place
    assert public.claim_ops_alert('fv790-c', 3600, 2) = 'duplicate', 'FV-790 FAIL: capped key stays claimed';

    -- window expiry: an old claim is replaced
    update public.ops_alert_dedup set last_sent_at = now() - interval '2 hours' where alert_key = 'fv790-a';
    assert public.claim_ops_alert('fv790-a', 3600, 5) = 'send', 'FV-790 FAIL: expired window must send again';

    -- long keys are truncated to 200 chars
    perform public.claim_ops_alert(repeat('k', 500), 3600, 5);
    assert exists (select 1 from public.ops_alert_dedup where length(alert_key) = 200),
      'FV-790 FAIL: key must be truncated to 200 chars';

    -- UTC day reset: yesterday's row does not count toward today's cap
    update public.ops_alert_daily set day = day - 1;
    assert public.claim_ops_alert('fv790-d', 3600, 1) = 'send', 'FV-790 FAIL: new UTC day must have a fresh cap';

    -- invalid arguments
    begin perform public.claim_ops_alert(null, 3600, 5); assert false, 'FV-790 FAIL: null key accepted';
    exception when invalid_parameter_value then null; end;
    begin perform public.claim_ops_alert('  ', 3600, 5); assert false, 'FV-790 FAIL: blank key accepted';
    exception when invalid_parameter_value then null; end;
    begin perform public.claim_ops_alert('k', 0, 5); assert false, 'FV-790 FAIL: zero window accepted';
    exception when invalid_parameter_value then null; end;
    begin perform public.claim_ops_alert('k', 60, -1); assert false, 'FV-790 FAIL: negative cap accepted';
    exception when invalid_parameter_value then null; end;

    -- prune: rows older than 90 days go on the next send
    insert into public.ops_alert_daily (day, sent_count) values (current_date - 120, 1);
    insert into public.ops_alert_dedup (alert_key, last_sent_at) values ('fv790-old', now() - interval '100 days');
    perform public.claim_ops_alert('fv790-e', 3600, 50);
    assert not exists (select 1 from public.ops_alert_daily where day < current_date - 90), 'FV-790 FAIL: old daily rows not pruned';
    assert not exists (select 1 from public.ops_alert_dedup where alert_key = 'fv790-old'), 'FV-790 FAIL: old dedup rows not pruned';
  end $$;
rollback;

-- (c) Clients cannot touch tables or function.
begin;
  set local role authenticated;
  do $$
  declare ok boolean := false;
  begin
    begin perform public.claim_ops_alert('x', 60, 1); exception when insufficient_privilege then ok := true; end;
    assert ok, 'FV-790 FAIL: authenticated can EXECUTE claim_ops_alert';
    ok := false;
    begin perform count(*) from public.ops_alert_dedup; exception when insufficient_privilege then ok := true; end;
    assert ok, 'FV-790 FAIL: authenticated can read ops_alert_dedup';
    ok := false;
    begin insert into public.ops_alert_daily (day) values (current_date); exception when insufficient_privilege then ok := true; end;
    assert ok, 'FV-790 FAIL: authenticated can write ops_alert_daily';
  end $$;
rollback;

begin;
  set local role anon;
  do $$
  declare ok boolean := false;
  begin
    begin perform public.claim_ops_alert('x', 60, 1); exception when insufficient_privilege then ok := true; end;
    assert ok, 'FV-790 FAIL: anon can EXECUTE claim_ops_alert';
    ok := false;
    begin perform count(*) from public.ops_alert_daily; exception when insufficient_privilege then ok := true; end;
    assert ok, 'FV-790 FAIL: anon can read ops_alert_daily';
    ok := false;
    begin insert into public.ops_alert_dedup (alert_key, last_sent_at) values ('x', now()); exception when insufficient_privilege then ok := true; end;
    assert ok, 'FV-790 FAIL: anon can write ops_alert_dedup';
  end $$;
rollback;

\echo '  [PASS] 28_ops_alert_limiter (FV-790)'
