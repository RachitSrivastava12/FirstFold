-- "Research deeper": a restarted research run keeps the last completed result
-- in its state as `previous`. The app shows it while the new run works (or
-- after it fails) and merges it into the new result, so verified findings are
-- never dropped by a re-run. Only the `state` expression changes; everything
-- else in both functions is unchanged (credit accounting, ledgers, run ids).
-- Safe to apply before or after the app deploy: older app code ignores the key.

-- Latest definition: 20261221000000_accounts_workspaces.sql.
create or replace function public.restart_research_run(p_analysis_id uuid, p_kind text)
returns boolean language plpgsql set search_path = '' as $$
begin
  delete from public.research_budget b using public.research_runs r
    where b.run_id = r.run_id and r.analysis_id = p_analysis_id and r.kind = p_kind and r.status in ('failed', 'completed');
  delete from public.research_spend s using public.research_runs r
    where s.run_id = r.run_id and r.analysis_id = p_analysis_id and r.kind = p_kind and r.status in ('failed', 'completed');
  update public.research_runs r set status = 'queued', step = 'plan', step_attempts = 0,
    lease_token = null, lease_expires_at = null,
    state = case
      when r.status = 'completed' and r.result is not null then jsonb_build_object('previous', r.result)
      when r.state ? 'previous' then jsonb_build_object('previous', r.state -> 'previous')
      else '{}'::jsonb
    end,
    result = null, result_version = null, error = null, completed_at = null, updated_at = now(), run_id = gen_random_uuid()
    where r.analysis_id = p_analysis_id and r.kind = p_kind and r.status in ('failed', 'completed');
  return found;
end $$;

-- Latest definition: 20261217000000_product_completion.sql (budget and spend
-- rows of the failed attempt go before its run_id changes).
create or replace function public.start_research_run(p_analysis_id uuid, p_kind text)
returns boolean language plpgsql set search_path = '' as $$
declare v_started boolean := false;
begin
  insert into public.research_runs (analysis_id, kind) values (p_analysis_id, p_kind)
  on conflict (analysis_id, kind) do nothing;
  if found then return true; end if;
  delete from public.research_budget b using public.research_runs r
    where b.run_id = r.run_id and r.analysis_id = p_analysis_id and r.kind = p_kind and r.status = 'failed';
  delete from public.research_spend s using public.research_runs r
    where s.run_id = r.run_id and r.analysis_id = p_analysis_id and r.kind = p_kind and r.status = 'failed';
  -- A failed re-run still holds the findings it was restarted from: keep them.
  update public.research_runs r set status = 'queued', step = 'plan', step_attempts = 0,
    lease_token = null, lease_expires_at = null,
    state = case when r.state ? 'previous' then jsonb_build_object('previous', r.state -> 'previous') else '{}'::jsonb end,
    result = null, result_version = null, error = null, completed_at = null, updated_at = now(), run_id = gen_random_uuid()
    where r.analysis_id = p_analysis_id and r.kind = p_kind and r.status = 'failed';
  v_started := found;
  return v_started;
end $$;

revoke all on function public.restart_research_run(uuid, text) from public, anon, authenticated;
revoke all on function public.start_research_run(uuid, text) from public, anon, authenticated;
grant execute on function public.restart_research_run(uuid, text) to service_role;
grant execute on function public.start_research_run(uuid, text) to service_role;
