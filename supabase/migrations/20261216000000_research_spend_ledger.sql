-- FirstFold: per-run spend ledger for research
--
-- Why this migration exists
-- Paid research requests (web searches, page reads, model calls, Exa
-- searches) are reserved before they are sent. Until now the durable
-- reservation used consume_rate_limit with a 24-hour fixed window aligned to
-- UTC midnight, so a run that crossed midnight got a fresh counter and could
-- spend up to twice its caps. This ledger has no time window: one row per
-- (run, kind of spend), incremented atomically and refused at the cap.
--
-- 1. research_runs.run_id: a new id each time a run starts or restarts, so
--    an explicit restart of a failed run gets its own budget, while crashes,
--    expired leases, retried steps and concurrent workers within one run all
--    share the same ledger rows.
-- 2. research_spend: the ledger. Deleted with its run (cascade), so it
--    follows the existing analysis retention and needs no cleanup job.
-- 3. reserve_research_spend(run_id, kind, cap): atomic check-and-increment.
-- 4. start_research_run: unchanged behaviour, plus a fresh run_id (and an
--    empty ledger) when a failed run is explicitly restarted.
--
-- Safe to apply to a live database:
-- * Additive. The new column has a default, so existing rows get an id and
--   nothing else changes. No data is dropped or rewritten.
-- * Access model unchanged: RLS on, no policies, no anon/authenticated
--   privileges; only the server (service_role) can call the functions.
--
-- Not applied by the implementation. Apply locally first, then to
-- production when ready. Requires 20261214000000_research.sql.

alter table public.research_runs add column if not exists run_id uuid not null default gen_random_uuid();
create unique index if not exists research_runs_run_id_key on public.research_runs (run_id);

create table if not exists public.research_spend (
  run_id uuid not null references public.research_runs (run_id) on delete cascade,
  kind text not null check (kind ~ '^[a-z_]{1,32}$'),
  used integer not null check (used >= 0),
  updated_at timestamptz not null default now(),
  primary key (run_id, kind)
);

alter table public.research_spend enable row level security;
revoke all on table public.research_spend from public, anon, authenticated;
grant select, insert, update, delete on table public.research_spend to service_role;

comment on table public.research_spend is
  'Paid requests reserved per research run and kind. Written only through reserve_research_spend.';

-- Reserves one unit if fewer than p_cap are reserved. Returns false at the cap.
-- The conditional upsert is a single statement, so concurrent callers can't
-- both take the last unit.
create or replace function public.reserve_research_spend(p_run_id uuid, p_kind text, p_cap integer)
returns boolean
language plpgsql
set search_path = ''
as $$
declare
  v_used integer;
begin
  if p_cap is null or p_cap <= 0 then
    return false;
  end if;
  insert into public.research_spend as s (run_id, kind, used)
  values (p_run_id, p_kind, 1)
  on conflict (run_id, kind) do update
    set used = s.used + 1, updated_at = now()
    where s.used < p_cap
  returning s.used into v_used;
  return v_used is not null;
end;
$$;

-- Same as before, plus a new run_id when a failed run is restarted.
create or replace function public.start_research_run(p_analysis_id uuid, p_kind text)
returns boolean
language plpgsql
set search_path = ''
as $$
declare
  v_started boolean := false;
begin
  insert into public.research_runs (analysis_id, kind)
  values (p_analysis_id, p_kind)
  on conflict (analysis_id, kind) do nothing;
  if found then
    return true;
  end if;

  -- An explicit restart gets its own budget. The failed attempt's ledger rows
  -- go first (the foreign key would block the id change). A worker of the
  -- failed attempt that wakes up later can no longer reserve anything: its
  -- old run_id no longer exists, so the insert fails and nothing is sent.
  delete from public.research_spend s
  using public.research_runs r
  where s.run_id = r.run_id and r.analysis_id = p_analysis_id and r.kind = p_kind and r.status = 'failed';

  update public.research_runs r
  set status = 'queued', step = 'plan', step_attempts = 0, lease_token = null, lease_expires_at = null,
      state = '{}'::jsonb, result = null, result_version = null, error = null, completed_at = null, updated_at = now(),
      run_id = gen_random_uuid()
  where r.analysis_id = p_analysis_id and r.kind = p_kind and r.status = 'failed';
  v_started := found;
  return v_started;
end;
$$;

revoke all on function public.reserve_research_spend(uuid, text, integer) from public, anon, authenticated;
grant execute on function public.reserve_research_spend(uuid, text, integer) to service_role;
revoke all on function public.start_research_run(uuid, text) from public, anon, authenticated;
grant execute on function public.start_research_run(uuid, text) to service_role;
