-- Assertions for migration 20261223000000_research_keep_previous.sql.
-- Run against a DISPOSABLE database that has every migration applied:
--   scripts/test-migrations.sh
-- Never run this against production: it creates and changes rows.
\set ON_ERROR_STOP 1
set role service_role;

create or replace function pg_temp.owner(c text) returns text language sql as $$ select repeat('7' || c, 32) $$; -- own prefix: no clash with other suites
create or replace function pg_temp.new_analysis(p_owner text, p_host text) returns uuid language plpgsql as $$
declare v uuid;
begin
  select analysis_id into v from public.create_workspace_analysis(p_owner, 'https://' || p_host, 'https://' || p_host || '/', p_host, p_host, p_host, 600, array['read_website']);
  update public.analyses set status = 'completed', completed_at = now() where id = v;
  return v;
end $$;
-- A run in a given status with ledger rows for its current run_id.
create or replace function pg_temp.run(p_analysis uuid, p_status text, p_state jsonb, p_result jsonb) returns uuid language plpgsql as $$
declare v_run uuid;
begin
  insert into public.research_runs (analysis_id, kind, status, state, result, result_version, error, completed_at)
  values (p_analysis, 'opportunities', p_status, p_state,
          case when p_status = 'completed' then p_result end,
          case when p_status = 'completed' then 1 end,
          case when p_status = 'failed' then '{"code":"internal","message":"x","retryable":true}'::jsonb end,
          case when p_status = 'completed' then now() end)
  returning run_id into v_run;
  insert into public.research_spend (run_id, kind, used) values (v_run, 'web', 3);
  insert into public.research_budget (run_id, used_micro_usd) values (v_run, 120000);
  return v_run;
end $$;
create or replace function pg_temp.ledger(p_run uuid) returns integer language sql as $$
  select (select count(*) from public.research_spend where run_id = p_run)::int + (select count(*) from public.research_budget where run_id = p_run)::int
$$;
create or replace function pg_temp.r(p_analysis uuid) returns public.research_runs language sql as $$
  select * from public.research_runs where analysis_id = p_analysis and kind = 'opportunities'
$$;

-- A. Re-running a completed run keeps its result as `previous` ----------------
do $$
declare a uuid; old_run uuid; row public.research_runs;
  res jsonb := '{"version":9,"opportunities":[{"id":"src-1"},{"id":"src-2"}],"competitors":[{"name":"Rival"}]}';
begin
  a := pg_temp.new_analysis(pg_temp.owner('a'), 'keep-a.com');
  old_run := pg_temp.run(a, 'completed', '{"usage":{},"startedAtMs":1}', res);
  assert public.restart_research_run(a, 'opportunities'), 'restart of a completed run starts';
  row := pg_temp.r(a);
  assert row.status = 'queued' and row.step = 'plan' and row.step_attempts = 0, 'queued from the first step';
  assert row.result is null and row.result_version is null and row.completed_at is null and row.error is null, 'result cleared';
  assert row.state = jsonb_build_object('previous', res), 'state holds exactly the previous result (working data dropped)';
  assert row.run_id <> old_run, 'new run id (fresh budget)';
  assert pg_temp.ledger(old_run) = 0, 'old run budget and spend rows removed';
  assert row.lease_token is null and row.lease_expires_at is null, 'no lease carried over';
  raise notice 'A completed re-run keeps previous: ok';
end $$;

-- B. A queued or running run is never restarted ------------------------------
do $$
declare a uuid; run_id uuid; before public.research_runs; tok uuid;
begin
  a := pg_temp.new_analysis(pg_temp.owner('b'), 'keep-b.com');
  run_id := pg_temp.run(a, 'queued', '{"previous":{"opportunities":[]},"found":[1]}', null);
  before := pg_temp.r(a);
  assert not public.restart_research_run(a, 'opportunities'), 'queued run not restarted';
  assert not public.start_research_run(a, 'opportunities'), 'queued run not started again';
  tok := public.claim_research_step(a, 'opportunities', 60, 3);
  assert tok is not null, 'worker claims the step';
  assert not public.restart_research_run(a, 'opportunities'), 'running run not restarted';
  assert (pg_temp.r(a)).state = before.state and (pg_temp.r(a)).run_id = run_id, 'state and run id untouched';
  assert pg_temp.ledger(run_id) = 2, 'ledger of the live run untouched';
  raise notice 'B live runs are left alone: ok';
end $$;

-- C. A failed re-run keeps previous through "Try again" (start_research_run) --
do $$
declare a uuid; old_run uuid; row public.research_runs; prev jsonb := '{"opportunities":[{"id":"src-9"}]}';
begin
  a := pg_temp.new_analysis(pg_temp.owner('c'), 'keep-c.com');
  -- The failed attempt saved its working state alongside `previous`; it had spent (budget + spend rows).
  old_run := pg_temp.run(a, 'failed', jsonb_build_object('previous', prev, 'found', '[1,2,3]'::jsonb, 'usage', '{}'::jsonb), null);
  -- Regression: the budget row must go before run_id changes (FK research_budget.run_id).
  assert public.start_research_run(a, 'opportunities'), 'failed run restarts via start';
  row := pg_temp.r(a);
  assert row.status = 'queued' and row.error is null, 'queued, error cleared';
  assert row.state = jsonb_build_object('previous', prev), 'only previous kept; working data dropped';
  assert row.run_id <> old_run and pg_temp.ledger(old_run) = 0, 'new run id; old budget and spend removed';
  raise notice 'C failed retry via start keeps previous, budget cleaned: ok';
end $$;

-- D. restart_research_run on a failed run: previous kept, or empty without one -
do $$
declare a uuid; b uuid; ra uuid; rb uuid; prev jsonb := '{"opportunities":[{"id":"src-7"}]}';
begin
  a := pg_temp.new_analysis(pg_temp.owner('d'), 'keep-d.com');
  ra := pg_temp.run(a, 'failed', jsonb_build_object('previous', prev, 'plan', '[]'::jsonb), null);
  assert public.restart_research_run(a, 'opportunities'), 'failed run restarts';
  assert (pg_temp.r(a)).state = jsonb_build_object('previous', prev), 'failed run keeps the previous it held';
  assert pg_temp.ledger(ra) = 0, 'ledger removed';
  b := pg_temp.new_analysis(pg_temp.owner('e'), 'keep-e.com');
  rb := pg_temp.run(b, 'failed', '{"found":[1]}', null);
  assert public.start_research_run(b, 'opportunities'), 'first-run failure restarts';
  assert (pg_temp.r(b)).state = '{}'::jsonb, 'a run with no previous starts empty, as before';
  raise notice 'D failed restart variants: ok';
end $$;

-- E. Previous never nests and always tracks the latest completed result -------
do $$
declare a uuid; tok uuid; r2 jsonb := '{"version":9,"opportunities":[{"id":"src-new"}]}';
begin
  a := pg_temp.new_analysis(pg_temp.owner('f'), 'keep-f.com');
  perform pg_temp.run(a, 'completed', '{}', '{"version":9,"opportunities":[{"id":"src-old"}]}');
  perform public.restart_research_run(a, 'opportunities');
  -- The worker finishes the new run (the app trims state and writes the merged result).
  tok := public.claim_research_step(a, 'opportunities', 60, 3);
  assert public.save_research_step(a, 'opportunities', tok, 'completed', 'done', '{"usage":{}}', r2, 9, null, true), 'worker completes';
  perform public.restart_research_run(a, 'opportunities');
  assert (pg_temp.r(a)).state = jsonb_build_object('previous', r2), 'previous is the latest result, not nested';
  assert not ((pg_temp.r(a)).state -> 'previous') ? 'previous', 'no nesting';
  raise notice 'E previous tracks the latest result without nesting: ok';
end $$;

-- F. A worker of the replaced attempt can no longer write or spend ------------
do $$
declare a uuid; tok uuid; old_run uuid;
begin
  a := pg_temp.new_analysis(pg_temp.owner('1'), 'keep-g.com');
  perform pg_temp.run(a, 'queued', '{}', null);
  tok := public.claim_research_step(a, 'opportunities', 60, 3);
  old_run := (pg_temp.r(a)).run_id;
  update public.research_runs set status = 'failed', lease_token = null, lease_expires_at = null,
    error = '{"code":"internal","message":"x","retryable":true}' where analysis_id = a;
  perform public.start_research_run(a, 'opportunities');
  assert not public.save_research_step(a, 'opportunities', tok, 'completed', 'done', '{}', '{"x":1}', 9, null, true), 'stale token cannot save';
  begin
    perform public.reserve_research_budget(old_run, 1, 1000000);
    assert false, 'old run id must not reserve budget';
  exception when foreign_key_violation then null;
  end;
  raise notice 'F stale workers locked out: ok';
end $$;

-- G. Credit accounting is untouched by restarts --------------------------------
do $$
declare o text := pg_temp.owner('2'); a uuid; before_ent public.founder_entitlements; after_ent public.founder_entitlements; ws public.workspaces;
begin
  a := pg_temp.new_analysis(o, 'keep-h.com');
  insert into public.founder_entitlements (owner_hash, founder_pass, refreshes_remaining) values (o, true, 10)
    on conflict (owner_hash) do update set founder_pass = true, refreshes_remaining = 10;
  assert public.claim_workspace_research(a, o, false) = 'included', 'included run first';
  perform pg_temp.run(a, 'completed', '{}', '{"opportunities":[]}');
  select * into before_ent from public.founder_entitlements where owner_hash = o;
  assert public.claim_workspace_research(a, o, true) = 'cooldown', 'refresh inside 24 hours is refused';
  update public.workspaces set last_research_at = now() - interval '25 hours' where id = (select workspace_id from public.analyses where id = a);
  assert public.claim_workspace_research(a, o, true) = 'refresh', 'refresh after the cooldown is charged';
  perform public.restart_research_run(a, 'opportunities');
  perform public.restart_research_run(a, 'opportunities');
  perform public.start_research_run(a, 'opportunities');
  select * into after_ent from public.founder_entitlements where owner_hash = o;
  assert after_ent.refreshes_remaining = before_ent.refreshes_remaining - 1, 'exactly one credit for the re-run; restart/start never charge';
  assert public.claim_workspace_research(a, o, true) = 'cooldown', 'a second paid re-run is refused by the cooldown';
  assert not public.refund_workspace_research(a, o), 'no refund while the re-run is queued';
  update public.research_runs set status = 'failed', error = '{"code":"internal","message":"x","retryable":true}' where analysis_id = a;
  assert public.refund_workspace_research(a, o), 'a failed run returns its credit';
  select * into after_ent from public.founder_entitlements where owner_hash = o;
  assert after_ent.refreshes_remaining = before_ent.refreshes_remaining, 'credit returned once';
  assert not public.refund_workspace_research(a, o), 'refund is not repeatable';
  raise notice 'G credit accounting unchanged: ok';
end $$;

-- H. Size: previous fits within the state limit --------------------------------
do $$
declare a uuid; big jsonb; sz integer;
begin
  -- A result at the schema's caps (60 findings, 200 rejected, 30 planned queries) with long text.
  select jsonb_build_object('version', 9,
    'opportunities', (select jsonb_agg(jsonb_build_object('id', 'src-' || i, 'summary', repeat('evidence text ', 28), 'evidence', jsonb_build_array(jsonb_build_object('quote', repeat('quoted words ', 30), 'url', 'https://example.com/' || i)))) from generate_series(1, 60) i),
    'rejected', (select jsonb_agg(jsonb_build_object('url', 'https://example.com/r' || i, 'title', repeat('title ', 20), 'reason', 'off_topic', 'detail', repeat('why ', 30))) from generate_series(1, 200) i),
    'plan', (select jsonb_agg(jsonb_build_object('query', repeat('query words ', 6))) from generate_series(1, 30) i))
  into big;
  sz := pg_column_size(jsonb_build_object('previous', big));
  raise notice 'H previous at schema caps: % bytes uncompressed (limit 1000000)', sz;
  assert sz < 300000, 'a maximal previous result uses under 30% of the state limit';
  a := pg_temp.new_analysis(pg_temp.owner('3'), 'keep-i.com');
  perform pg_temp.run(a, 'completed', '{}', big);
  assert public.restart_research_run(a, 'opportunities'), 'restart with a maximal result passes the state check';
  raise notice 'H size: ok';
end $$;

-- I. Permissions -------------------------------------------------------------
reset role;
do $$
declare fn text; who text;
begin
  foreach fn in array array['public.restart_research_run(uuid,text)', 'public.start_research_run(uuid,text)'] loop
    foreach who in array array['anon', 'authenticated', 'public'] loop
      if who = 'public' then
        assert not exists (select 1 from information_schema.routine_privileges p join pg_proc f on f.proname = p.routine_name
          where p.grantee = 'PUBLIC' and p.routine_schema = 'public' and f.oid = fn::regprocedure), fn || ' not executable by PUBLIC';
      else
        assert not has_function_privilege(who, fn, 'execute'), fn || ' not executable by ' || who;
      end if;
    end loop;
    assert has_function_privilege('service_role', fn, 'execute'), fn || ' executable by service_role';
    assert (select prosecdef from pg_proc where oid = fn::regprocedure) = false, fn || ' stays security invoker';
    assert (select proconfig from pg_proc where oid = fn::regprocedure) = array['search_path=""'], fn || ' keeps an empty search_path';
  end loop;
  raise notice 'I permissions: ok';
end $$;
