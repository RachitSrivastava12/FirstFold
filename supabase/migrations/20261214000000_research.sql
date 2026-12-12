-- FirstFold: wider website coverage, measured hero, and external research
--
-- Why this migration exists
-- 1. website_sources.page_type only allowed homepage/pricing/features/about.
--    The crawler now also reads use-case, customer-story, integration, docs
--    and FAQ pages, so the check constraint is widened (existing rows already
--    satisfy the new constraint).
-- 2. website_sources.hero (nullable): the homepage hero as measured in the
--    rendered page (eyebrow, headline, supporting line, buttons). Older rows
--    stay null and the app falls back to what it had.
-- 3. analyses.coverage (nullable): which pages were read or skipped and why.
-- 4. research_runs: resumable external research per analysis (prospects now;
--    market research later reuses the same table with another kind). Kept
--    apart from analysis_stages on purpose: a failed research run must never
--    mark a completed analysis as failed.
-- 5. research_cache: short-lived cache of public web results (search results
--    and page reads), shared across analyses to save provider credits. It
--    holds no owner data.
--
-- Access model is unchanged: RLS on, no policies, privileges revoked from
-- anon and authenticated; only the server (service_role) reads and writes,
-- and every research read is scoped through an owner-checked analysis.
--
-- Additive and safe to re-run. Apply with `supabase db push` or the SQL editor.

-- ---------------------------------------------------------------------------
-- Website sources and coverage
-- ---------------------------------------------------------------------------

alter table public.website_sources drop constraint if exists website_sources_page_type_check;
alter table public.website_sources add constraint website_sources_page_type_check
  check (page_type in ('homepage', 'pricing', 'features', 'use_cases', 'customers', 'integrations', 'docs', 'about', 'faq'));

alter table public.website_sources add column if not exists hero jsonb
  check (hero is null or jsonb_typeof(hero) = 'object');

comment on column public.website_sources.hero is
  'Homepage only: hero copy measured in the rendered page (method, confidence, eyebrow, headline, supporting, CTAs).';

alter table public.analyses add column if not exists coverage jsonb
  check (coverage is null or jsonb_typeof(coverage) = 'object');

comment on column public.analyses.coverage is 'What the website read covered: pages discovered, skipped (with reason) and not found.';

-- ---------------------------------------------------------------------------
-- Research runs
-- ---------------------------------------------------------------------------

create table if not exists public.research_runs (
  analysis_id uuid not null references public.analyses (id) on delete cascade,
  kind text not null check (kind in ('prospects', 'market')),
  status text not null default 'queued' check (status in ('queued', 'running', 'completed', 'failed')),
  step text not null default 'plan' check (step in ('plan', 'search', 'read', 'assess', 'done')),
  step_attempts integer not null default 0 check (step_attempts between 0 and 10),
  lease_token uuid,
  lease_expires_at timestamptz,
  state jsonb not null default '{}'::jsonb check (jsonb_typeof(state) = 'object' and pg_column_size(state) < 1000000),
  result jsonb check (result is null or jsonb_typeof(result) = 'object'),
  result_version integer check (result_version is null or result_version > 0),
  error jsonb check (error is null or jsonb_typeof(error) = 'object'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  completed_at timestamptz,
  primary key (analysis_id, kind),
  constraint research_runs_running_has_lease check (status <> 'running' or (lease_expires_at is not null and lease_token is not null)),
  constraint research_runs_failed_has_error check (status <> 'failed' or error is not null),
  constraint research_runs_completed check ((status = 'completed') = (completed_at is not null and result is not null))
);

comment on table public.research_runs is
  'Resumable external research for one analysis. Access only via the server, after an owner-checked analysis read.';

create table if not exists public.research_cache (
  key text primary key check (char_length(key) between 1 and 600),
  value jsonb not null check (pg_column_size(value) < 200000),
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

create index if not exists research_cache_expires_idx on public.research_cache (expires_at);

comment on table public.research_cache is 'Public web data (search results, page reads) reused across analyses. No owner data.';

alter table public.research_runs enable row level security;
alter table public.research_cache enable row level security;

revoke all on table public.research_runs, public.research_cache from anon, authenticated;
grant select, insert, update, delete on table public.research_runs, public.research_cache to service_role;

-- ---------------------------------------------------------------------------
-- Functions (service role only)
-- ---------------------------------------------------------------------------

-- Creates a run, or resets a failed one so it can be tried again. Returns
-- true when a run was (re)started, false when one already exists.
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

  update public.research_runs r
  set status = 'queued', step = 'plan', step_attempts = 0, lease_token = null, lease_expires_at = null,
      state = '{}'::jsonb, result = null, result_version = null, error = null, completed_at = null, updated_at = now()
  where r.analysis_id = p_analysis_id and r.kind = p_kind and r.status = 'failed';
  v_started := found;
  return v_started;
end;
$$;

-- Leases the run's current step. Returns the lease token, or null when the
-- run is finished, leased by someone else, or out of attempts (in which case
-- it is marked failed).
create or replace function public.claim_research_step(
  p_analysis_id uuid,
  p_kind text,
  p_lease_seconds integer,
  p_max_attempts integer
)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  v_token uuid := gen_random_uuid();
  v_claimed uuid;
begin
  update public.research_runs r
  set status = 'running', step_attempts = r.step_attempts + 1, lease_token = v_token,
      lease_expires_at = now() + make_interval(secs => p_lease_seconds), updated_at = now()
  where r.analysis_id = p_analysis_id
    and r.kind = p_kind
    and r.status in ('queued', 'running')
    and (r.lease_expires_at is null or r.lease_expires_at < now())
    and r.step_attempts < p_max_attempts
  returning r.lease_token into v_claimed;

  if v_claimed is not null then
    return v_claimed;
  end if;

  -- An abandoned step that has used every attempt fails the run (never the analysis).
  update public.research_runs r
  set status = 'failed', lease_token = null, lease_expires_at = null, updated_at = now(),
      error = jsonb_build_object('code', 'internal', 'message', 'Research step kept failing.', 'retryable', true)
  where r.analysis_id = p_analysis_id
    and r.kind = p_kind
    and r.status in ('queued', 'running')
    and (r.lease_expires_at is null or r.lease_expires_at < now())
    and r.step_attempts >= p_max_attempts;

  return null;
end;
$$;

-- Saves a step's outcome, only if p_token still holds the lease.
create or replace function public.save_research_step(
  p_analysis_id uuid,
  p_kind text,
  p_token uuid,
  p_status text,
  p_step text,
  p_state jsonb,
  p_result jsonb,
  p_result_version integer,
  p_error jsonb,
  p_reset_attempts boolean
)
returns boolean
language plpgsql
set search_path = ''
as $$
begin
  update public.research_runs r
  set status = p_status,
      step = p_step,
      state = coalesce(p_state, r.state),
      result = p_result,
      result_version = p_result_version,
      error = p_error,
      step_attempts = case when p_reset_attempts then 0 else r.step_attempts end,
      lease_token = null,
      lease_expires_at = null,
      completed_at = case when p_status = 'completed' then now() else null end,
      updated_at = now()
  where r.analysis_id = p_analysis_id
    and r.kind = p_kind
    and r.status = 'running'
    and r.lease_token = p_token
    and r.lease_expires_at > now();
  return found;
end;
$$;

revoke all on function public.start_research_run(uuid, text) from public, anon, authenticated;
revoke all on function public.claim_research_step(uuid, text, integer, integer) from public, anon, authenticated;
revoke all on function public.save_research_step(uuid, text, uuid, text, text, jsonb, jsonb, integer, jsonb, boolean) from public, anon, authenticated;

grant execute on function public.start_research_run(uuid, text) to service_role;
grant execute on function public.claim_research_step(uuid, text, integer, integer) to service_role;
grant execute on function public.save_research_step(uuid, text, uuid, text, text, jsonb, jsonb, integer, jsonb, boolean) to service_role;
