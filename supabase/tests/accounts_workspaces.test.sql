-- Assertions for migration 20261221000000_accounts_workspaces.sql.
-- Run against a DISPOSABLE database that has every migration applied:
--   scripts/test-migrations.sh
-- Never run this against production: it creates and changes rows.
\set ON_ERROR_STOP 1
set role service_role;

create or replace function pg_temp.owner(c text) returns text language sql as $$ select repeat(c, 64) $$;
create or replace function pg_temp.new_analysis(p_owner text, p_url text, p_ws text) returns uuid language plpgsql as $$
declare v uuid;
begin
  select analysis_id into v from public.create_workspace_analysis(p_owner, p_url, p_url || '/', regexp_replace(regexp_replace(p_url, '^https?://', ''), '/.*$', ''), p_ws, regexp_replace(regexp_replace(regexp_replace(p_url, '^https?://', ''), '/.*$', ''), '^www\.', ''), 600, array['read_website']);
  update public.analyses set status = 'completed', completed_at = now() where id = v;
  return v;
end $$;
create or replace function pg_temp.ent(p_owner text) returns public.founder_entitlements language sql as $$
  select * from public.founder_entitlements where owner_hash = p_owner
$$;
create or replace function pg_temp.raises(p_sql text, p_message text) returns boolean language plpgsql as $$
begin
  execute p_sql;
  return false;
exception when others then
  return sqlerrm like '%' || p_message || '%';
end $$;

-- A. Accounts -----------------------------------------------------------------
do $$
declare u1 uuid := '00000000-0000-4000-8000-000000000001'; o text;
begin
  o := public.link_account(u1, pg_temp.owner('1'));
  assert o = pg_temp.owner('1'), 'link creates the account owner';
  assert public.link_account(u1, pg_temp.owner('2')) = pg_temp.owner('1'), 'second link returns the same owner';
  assert public.link_account(null, pg_temp.owner('3')) is null, 'null user rejected';
  assert public.link_account('00000000-0000-4000-8000-000000000009', 'not-hex') is null, 'malformed owner rejected';
  -- An existing owner key can never be adopted as a new account key.
  assert public.link_account('00000000-0000-4000-8000-000000000008', pg_temp.owner('1')) is null, 'colliding owner rejected';
  assert not public.anonymous_owner_usable(pg_temp.owner('1')), 'an account owner is not usable anonymously';
  assert public.anonymous_owner_usable(pg_temp.owner('a')), 'a fresh anonymous owner is usable';
  raise notice 'A accounts: ok';
end $$;

-- B. Workspaces and limits ----------------------------------------------------
do $$
declare n text := pg_temp.owner('b'); a1 uuid; a2 uuid; a3 uuid;
begin
  a1 := pg_temp.new_analysis(n, 'https://foo.com', 'foo.com');
  -- A different page or subdomain of the same registrable domain reuses the workspace.
  a2 := pg_temp.new_analysis(n, 'https://app.foo.com', 'foo.com');
  assert (select workspace_id from public.analyses where id = a1) = (select workspace_id from public.analyses where id = a2), 'same domain, same workspace';
  assert (select count(*) from public.workspaces where owner_hash = n) = 1, 'one workspace';
  assert pg_temp.raises(format('select pg_temp.new_analysis(%L, %L, %L)', n, 'https://other.com', 'other.com'), 'workspace_limit'), 'Explorer second domain refused';
  -- A workspace with only failed analyses takes no slot.
  update public.analyses set status = 'failed', completed_at = null, error = '{"code":"x","message":"x"}' where workspace_id = (select id from public.workspaces where owner_hash = n);
  a3 := pg_temp.new_analysis(n, 'https://other.com', 'other.com');
  assert a3 is not null, 'failed-only workspace frees the slot';
  assert pg_temp.raises(format('select pg_temp.new_analysis(%L, %L, %L)', n, 'https://foo.com', 'foo.com'), 'workspace_locked'), 'returning to the failed workspace needs a free slot';
  assert pg_temp.raises(format('select * from public.create_workspace_analysis(%L, %L, %L, %L, %L, %L, 600, array[%L])', n, 'x', 'x', 'x', 'BAD DOMAIN', 'x', 'read_website'), 'invalid_workspace'), 'malformed domain refused';
  raise notice 'B workspaces: ok';
end $$;

-- C. Claiming -------------------------------------------------------------------
do $$
declare u uuid := '00000000-0000-4000-8000-0000000000c1'; u2 uuid := '00000000-0000-4000-8000-0000000000c2';
  acct text; acct2 text; anon text := pg_temp.owner('c'); anon2 text := pg_temp.owner('d'); a uuid; b uuid; m uuid;
begin
  acct := public.link_account(u, pg_temp.owner('5'));
  acct2 := public.link_account(u2, pg_temp.owner('6'));
  a := pg_temp.new_analysis(acct, 'https://mine.com', 'mine.com');
  assert public.claim_workspace_research(a, acct, false) = 'included', 'account included run';
  b := pg_temp.new_analysis(anon, 'https://anon.com', 'anon.com');
  assert public.save_tracked_prospect(b, anon, 'opp_anon_0001', 'saved', '', '', null) = 'saved', 'anonymous save';
  assert public.claim_anonymous_owner(anon, acct2, u) = 'invalid', 'cannot claim into an account you do not hold';
  assert public.claim_anonymous_owner(anon, acct, u) = 'claimed', 'claim';
  assert public.claim_anonymous_owner(anon, acct, u) = 'already', 'idempotent';
  assert public.claim_anonymous_owner(anon, acct2, u2) = 'conflict', 'another account cannot claim it';
  assert public.claim_anonymous_owner(acct2, acct, u) = 'conflict', 'an account cannot be claimed';
  assert (select owner_hash from public.analyses where id = b) = acct, 'analysis moved';
  assert (select owner_hash from public.saved_opportunities where analysis_id = b) = acct, 'tracker row moved';
  assert not public.anonymous_owner_usable(anon), 'claimed cookie is dead';
  assert pg_temp.raises(format('select pg_temp.new_analysis(%L, %L, %L)', anon, 'https://again.com', 'again.com'), 'owner_claimed'), 'claimed owner cannot create';
  -- Explorer: the claimed workspace is over the limit, so it is locked; the account's own stays active.
  assert public.workspace_active((select workspace_id from public.analyses where id = a)), 'own workspace active';
  assert not public.workspace_active((select workspace_id from public.analyses where id = b)), 'claimed excess workspace locked';
  assert public.claim_workspace_research(b, acct, false) = 'locked', 'locked workspace cannot research';
  -- Same domain: joins the existing workspace instead of taking a slot.
  m := pg_temp.new_analysis(anon2, 'https://www.mine.com', 'mine.com');
  assert public.claim_anonymous_owner(anon2, acct, u) = 'claimed', 'claim same-domain work';
  assert (select workspace_id from public.analyses where id = m) = (select workspace_id from public.analyses where id = a), 'same-domain work merged';
  assert (select count(*) from public.workspaces where owner_hash = acct) = 2, 'no extra workspace from a same-domain claim';
  raise notice 'C claiming: ok';
end $$;

-- D. Payments across an ownership transfer --------------------------------------
do $$
declare u uuid := '00000000-0000-4000-8000-0000000000d1'; acct text; anon text := pg_temp.owner('7'); anon2 text := pg_temp.owner('8'); a uuid; b uuid; e public.founder_entitlements;
begin
  acct := public.link_account(u, pg_temp.owner('9'));
  a := pg_temp.new_analysis(anon, 'https://paid.com', 'paid.com');
  insert into public.payment_checkouts values ('cks_before', 'dodo', 'test', anon, a, 'pdt_fp', now());
  -- Checkout opened anonymously, claimed, THEN the webhook arrives naming the old owner.
  assert public.claim_anonymous_owner(anon, acct, u) = 'claimed', 'claim with open checkout';
  assert (select owner_hash from public.payment_checkouts where checkout_session_id = 'cks_before') = acct, 'checkout follows the claim';
  assert public.grant_founder_payment('pay_before', 'test', 'cks_before', anon, 'pdt_fp', 1900, 0, 'USD') = 'granted', 'late webhook still grants';
  e := pg_temp.ent(acct);
  assert e.founder_pass and e.refreshes_remaining = 10, 'granted to the account that claimed it';
  assert not coalesce((pg_temp.ent(anon)).founder_pass, false), 'not to the dead anonymous owner';
  assert public.grant_founder_payment('pay_before', 'test', 'cks_before', acct, 'pdt_fp', 1900, 0, 'USD') = 'duplicate', 'replay is a duplicate';
  assert public.grant_founder_payment('pay_other', 'test', 'cks_before', acct, 'pdt_fp', 1900, 0, 'USD') = 'duplicate', 'second payment id on the same checkout is a duplicate';
  assert public.grant_founder_payment('pay_x', 'test', 'cks_before', pg_temp.owner('4'), 'pdt_fp', 1900, 0, 'USD') = 'invalid', 'unrelated owner refused';
  assert (pg_temp.ent(acct)).refreshes_remaining = 10, 'still exactly one grant';
  -- Grant BEFORE the claim: the entitlement moves once, never doubles.
  b := pg_temp.new_analysis(anon2, 'https://paid2.com', 'paid2.com');
  insert into public.payment_checkouts values ('cks_anon', 'dodo', 'test', anon2, b, 'pdt_fp', now());
  assert public.grant_founder_payment('pay_anon', 'test', 'cks_anon', anon2, 'pdt_fp', 1900, 0, 'USD') = 'granted', 'anonymous grant';
  assert public.claim_anonymous_owner(anon2, acct, u) = 'claimed', 'claim paid anonymous owner';
  assert public.claim_anonymous_owner(anon2, acct, u) = 'already', 'repeat claim';
  e := pg_temp.ent(acct);
  assert e.refreshes_remaining = 20, 'refreshes summed once: ' || e.refreshes_remaining;
  assert (pg_temp.ent(anon2)).refreshes_remaining = 0 and not (pg_temp.ent(anon2)).founder_pass, 'anonymous row emptied';
  assert (select owner_hash from public.founder_payments where payment_id = 'pay_anon') = acct, 'payment record follows';
  raise notice 'D payments and claims: ok';
end $$;

-- E. Research allowance -----------------------------------------------------------
do $$
declare u uuid := '00000000-0000-4000-8000-0000000000e1'; u2 uuid := '00000000-0000-4000-8000-0000000000e2';
  ex text; fp text; a uuid; a2 uuid; b uuid; c uuid; d uuid; ws uuid;
begin
  ex := public.link_account(u, pg_temp.owner('0'));
  a := pg_temp.new_analysis(ex, 'https://e.com', 'e.com');
  assert public.claim_workspace_research(a, ex, false) = 'included', 'Explorer included run';
  assert public.claim_workspace_research(a, ex, false) = 'existing', 'no double charge';
  assert public.claim_workspace_research(a, ex, true) = 'exhausted', 'Explorer has no refreshes';
  a2 := pg_temp.new_analysis(ex, 'https://e.com/pricing', 'e.com');
  assert public.claim_workspace_research(a2, ex, false) = 'exhausted', 're-analysing does not grant another run';
  assert public.claim_workspace_research(a, pg_temp.owner('5'), false) = 'denied', 'another owner cannot research it';
  assert public.claim_workspace_research(null, ex, false) = 'denied', 'null analysis';
  -- Refund only when the paid-for run failed or never started.
  insert into public.research_runs(analysis_id, kind, status, lease_token, lease_expires_at) values (a, 'opportunities', 'running', gen_random_uuid(), now() + interval '1 minute');
  assert not public.refund_workspace_research(a, ex), 'no refund while running';
  update public.research_runs set status = 'failed', error = '{"code":"x","message":"x"}' where analysis_id = a;
  assert public.refund_workspace_research(a, ex), 'refund after failure';
  assert not public.refund_workspace_research(a, ex), 'refund once';
  assert not (pg_temp.ent(ex)).free_research_used, 'Explorer run returned';
  assert public.claim_workspace_research(a, ex, false) = 'included', 'retry uses the returned run';

  fp := public.link_account(u2, pg_temp.owner('f'));
  update public.founder_entitlements set founder_pass = true, refreshes_remaining = 10 where owner_hash = fp;
  b := pg_temp.new_analysis(fp, 'https://one.com', 'one.com');
  perform pg_temp.new_analysis(fp, 'https://two.com', 'two.com');
  perform pg_temp.new_analysis(fp, 'https://three.com', 'three.com');
  perform pg_temp.new_analysis(fp, 'https://four.com', 'four.com');
  c := pg_temp.new_analysis(fp, 'https://five.com', 'five.com');
  assert pg_temp.raises(format('select pg_temp.new_analysis(%L, %L, %L)', fp, 'https://six.com', 'six.com'), 'workspace_limit'), 'Founder Pass: five workspaces';
  assert public.claim_workspace_research(b, fp, false) = 'included', 'included per workspace';
  assert public.claim_workspace_research(c, fp, false) = 'included', 'included per workspace (2)';
  assert public.claim_workspace_research(b, fp, true) = 'cooldown', 'one refresh per 24 hours';
  update public.workspaces set last_research_at = now() - interval '25 hours' where id = (select workspace_id from public.analyses where id = b);
  insert into public.research_runs(analysis_id, kind, status, completed_at, result) values (b, 'opportunities', 'completed', now() - interval '25 hours', '{}'::jsonb);
  assert public.claim_workspace_research(b, fp, true) = 'refresh', 'refresh after 24 hours';
  assert (pg_temp.ent(fp)).refreshes_remaining = 9, 'pooled refresh spent';
  -- The refresh's restart never happened: refundable. After restart + completion: not refundable.
  assert public.refund_workspace_research(b, fp), 'refund an unstarted refresh';
  assert (pg_temp.ent(fp)).refreshes_remaining = 10, 'refresh returned';
  assert public.claim_workspace_research(b, fp, true) = 'refresh', 'refresh again (cooldown cleared by refund)';
  assert public.restart_research_run(b, 'opportunities'), 'restart completed run';
  update public.research_runs set status = 'completed', completed_at = now() + interval '1 second', result = '{}'::jsonb where analysis_id = b;
  assert not public.refund_workspace_research(b, fp), 'a completed refresh is not refundable';
  update public.founder_entitlements set refreshes_remaining = 0 where owner_hash = fp;
  update public.workspaces set last_research_at = now() - interval '25 hours' where id = (select workspace_id from public.analyses where id = b);
  assert public.claim_workspace_research(b, fp, true) = 'exhausted', 'no refreshes left';
  raise notice 'E research allowance: ok';
end $$;

-- F. Tracker ------------------------------------------------------------------------
do $$
declare u uuid := '00000000-0000-4000-8000-0000000000f1'; o text; a uuid;
begin
  o := public.link_account(u, pg_temp.owner('3'));
  a := pg_temp.new_analysis(o, 'https://t.com', 't.com');
  assert public.save_tracked_prospect(a, o, 'prospect_0001', 'saved', '', '', '{"name":"Ada"}') = 'saved', 'save 1';
  assert public.save_tracked_prospect(a, o, 'prospect_0002', 'saved', '', '', null) = 'saved', 'save 2';
  assert public.save_tracked_prospect(a, o, 'prospect_0003', 'saved', '', '', null) = 'saved', 'save 3';
  assert public.save_tracked_prospect(a, o, 'prospect_0004', 'saved', '', '', null) = 'limit', 'Explorer: three saves';
  assert public.save_tracked_prospect(a, o, 'prospect_0001', 'contacted', 'note', 'draft', null) = 'saved', 'update keeps working';
  assert (select snapshot->>'name' from public.saved_opportunities where opportunity_id = 'prospect_0001') = 'Ada', 'snapshot kept when update sends none';
  assert public.save_tracked_prospect(a, o, 'prospect_0002', 'dismissed', '', '', null) = 'saved', 'dismiss frees a slot';
  assert public.save_tracked_prospect(a, o, 'prospect_0004', 'saved', '', '', null) = 'saved', 'slot reused';
  assert public.save_tracked_prospect(a, pg_temp.owner('5'), 'prospect_0009', 'saved', '', '', null) = 'denied', 'other owner denied';
  assert public.save_tracked_prospect(a, o, 'prospect_0010', 'saved', '', '', '[1,2]') = 'denied', 'snapshot must be an object';
  assert public.save_tracked_prospect(a, o, 'prospect_0011', null, '', '', null) = 'denied', 'null status denied';
  raise notice 'F tracker: ok';
end $$;

-- G. Upgrading unlocks claimed workspaces ---------------------------------------------
do $$
declare u uuid := '00000000-0000-4000-8000-0000000000a7'; acct text; anon text := repeat('cd', 32); mine uuid; theirs uuid;
begin
  acct := public.link_account(u, repeat('ab', 32));
  mine := pg_temp.new_analysis(acct, 'https://g1.com', 'g1.com');
  theirs := pg_temp.new_analysis(anon, 'https://g2.com', 'g2.com');
  assert public.claim_anonymous_owner(anon, acct, u) = 'claimed', 'claim';
  assert not public.workspace_active((select workspace_id from public.analyses where id = theirs)), 'locked as Explorer';
  insert into public.payment_checkouts values ('cks_g', 'dodo', 'test', acct, mine, 'pdt_fp', now());
  assert public.grant_founder_payment('pay_g', 'test', 'cks_g', acct, 'pdt_fp', 1900, 0, 'USD') = 'granted', 'upgrade';
  assert public.workspace_active((select workspace_id from public.analyses where id = theirs)), 'unlocked by Founder Pass';
  raise notice 'G upgrade unlocks: ok';
end $$;

-- H. Go-live revocation -------------------------------------------------------------------
do $$
declare n integer; acct text := (select owner_hash from public.founder_accounts where auth_user_id = '00000000-0000-4000-8000-0000000000d1');
begin
  n := public.revoke_test_mode_grants();
  assert n >= 3, 'test payments withdrawn: ' || n;
  assert not (pg_temp.ent(acct)).founder_pass and (pg_temp.ent(acct)).refreshes_remaining = 0, 'test-only owner reverts to Explorer';
  assert public.revoke_test_mode_grants() = 0, 'idempotent';
  raise notice 'H revocation: ok';
end $$;

-- J. Account deletion ---------------------------------------------------------------------
do $$
declare u uuid := '00000000-0000-4000-8000-0000000000f9'; acct text; a uuid; anon text := repeat('e2',32);
begin
  acct := public.link_account(u, repeat('e1',32));
  a := pg_temp.new_analysis(anon, 'https://gone.com', 'gone.com');
  insert into public.payment_checkouts values ('cks_gone', 'dodo', 'test', anon, a, 'pdt_fp', now());
  assert public.claim_anonymous_owner(anon, acct, u) = 'claimed', 'claim before deletion';
  assert public.save_tracked_prospect(a, acct, 'prospect_gone1', 'saved', '', '', '{"name":"x"}') = 'saved', 'saved prospect';
  assert public.delete_account_data(u) = 'deleted', 'deleted';
  assert not exists (select 1 from public.analyses where owner_hash = acct), 'analyses gone';
  assert not exists (select 1 from public.workspaces where owner_hash = acct), 'workspaces gone';
  assert not exists (select 1 from public.saved_opportunities where owner_hash = acct), 'saved prospects gone';
  assert not exists (select 1 from public.founder_accounts where auth_user_id = u), 'account link gone';
  assert exists (select 1 from public.payment_checkouts where checkout_session_id = 'cks_gone'), 'payment record kept';
  -- A webhook after deletion records the payment against the orphaned owner, never errors.
  assert public.grant_founder_payment('pay_gone', 'test', 'cks_gone', acct, 'pdt_fp', 1900, 0, 'USD') = 'granted', 'late webhook still records';
  assert not public.anonymous_owner_usable(anon), 'claimed anonymous owner stays dead';
  assert public.delete_account_data(u) = 'none', 'idempotent';
  -- Signing in again starts a fresh, empty account.
  assert public.link_account(u, repeat('e3',32)) = repeat('e3',32), 'fresh owner after deletion';
  raise notice 'J account deletion: ok';
end $$;

-- I. Browser roles have no access -------------------------------------------------------------
reset role;
do $$
declare r text; denied integer := 0; probes text[] := array[
  'select count(*) from public.workspaces', 'select count(*) from public.owner_merges',
  'select public.claim_anonymous_owner(repeat(''c'',64), repeat(''5'',64), ''00000000-0000-4000-8000-0000000000c1'')',
  'select public.link_account(''00000000-0000-4000-8000-000000000077'', repeat(''7'',64))',
  'select * from public.owner_workspaces(repeat(''5'',64))',
  'select public.claim_workspace_research(gen_random_uuid(), repeat(''5'',64), false)',
  'select public.delete_account_data(''00000000-0000-4000-8000-0000000000c1'')'];
  p text;
begin
  foreach r in array array['anon', 'authenticated'] loop
    foreach p in array probes loop
      begin
        execute format('set local role %I', r);
        execute p;
        reset role;
      exception when insufficient_privilege then
        reset role; denied := denied + 1;
      end;
    end loop;
  end loop;
  assert denied = 2 * array_length(probes, 1), 'browser roles denied everywhere: ' || denied;
  raise notice 'I role isolation: ok';
end $$;
