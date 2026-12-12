-- FirstFold: analysis pipeline (phase 2)
--
-- Access model
-- * Every table has RLS enabled and NO policies, and privileges are revoked
--   from anon and authenticated. The publishable key therefore can't read or
--   write anything.
-- * Only the Next.js server talks to the database, with SUPABASE_SECRET_KEY
--   (the service_role Postgres role). The server enforces ownership: every
--   analysis carries owner_hash = sha256(anonymous session token), and reads
--   always filter on id AND owner_hash.
-- * State transitions run in the functions below so concurrent requests can't
--   double-claim a stage or create duplicate analyses.

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table public.analyses (
  id uuid primary key default gen_random_uuid(),
  owner_hash text not null check (owner_hash ~ '^[0-9a-f]{64}$'),
  submitted_url text not null check (char_length(submitted_url) between 1 and 2048),
  normalized_url text not null check (normalized_url ~ '^https?://' and char_length(normalized_url) <= 2048),
  domain text not null check (char_length(domain) between 1 and 253),
  status text not null default 'queued'
    check (status in ('queued', 'running', 'completed', 'failed')),
  current_stage text
    check (current_stage in ('read_website', 'understand_product', 'identify_customers',
                             'research_market', 'discover_opportunities', 'prepare_transformation')),
  error jsonb check (error is null or jsonb_typeof(error) = 'object'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  completed_at timestamptz,
  constraint analyses_completed_at_matches_status check ((status = 'completed') = (completed_at is not null)),
  constraint analyses_failed_has_error check (status <> 'failed' or error is not null)
);

create index analyses_owner_url_created_idx on public.analyses (owner_hash, normalized_url, created_at desc);

comment on table public.analyses is 'One website analysis. Access only via the server (service role) filtered by owner_hash.';

create table public.analysis_stages (
  analysis_id uuid not null references public.analyses (id) on delete cascade,
  stage text not null
    check (stage in ('read_website', 'understand_product', 'identify_customers',
                     'research_market', 'discover_opportunities', 'prepare_transformation')),
  status text not null default 'pending' check (status in ('pending', 'running', 'completed', 'failed')),
  attempts integer not null default 0 check (attempts between 0 and 10),
  started_at timestamptz,
  completed_at timestamptz,
  lease_expires_at timestamptz,
  error jsonb check (error is null or jsonb_typeof(error) = 'object'),
  updated_at timestamptz not null default now(),
  primary key (analysis_id, stage),
  constraint analysis_stages_running_has_lease check (status <> 'running' or lease_expires_at is not null),
  constraint analysis_stages_failed_has_error check (status <> 'failed' or error is not null),
  constraint analysis_stages_completed_at check ((status = 'completed') = (completed_at is not null))
);

create table public.website_sources (
  id uuid primary key default gen_random_uuid(),
  analysis_id uuid not null references public.analyses (id) on delete cascade,
  source_key text not null check (source_key ~ '^S[0-9]{1,2}$'),
  url text not null check (url ~ '^https?://' and char_length(url) <= 2048),
  page_type text not null check (page_type in ('homepage', 'pricing', 'features', 'about')),
  title text check (char_length(title) <= 1000),
  description text check (char_length(description) <= 2000),
  headings jsonb not null default '[]'::jsonb check (jsonb_typeof(headings) = 'array'),
  content text not null check (char_length(content) <= 50000),
  truncated boolean not null default false,
  status_code integer check (status_code between 100 and 599),
  -- Firecrawl screenshot URLs expire after about 24 hours; treat as optional.
  screenshot_url text check (screenshot_url ~ '^https://'),
  extracted_at timestamptz not null,
  created_at timestamptz not null default now(),
  unique (analysis_id, source_key)
);

create table public.product_profiles (
  id uuid primary key default gen_random_uuid(),
  analysis_id uuid not null unique references public.analyses (id) on delete cascade,
  schema_version integer not null check (schema_version > 0),
  model text not null,
  profile jsonb not null check (jsonb_typeof(profile) = 'object'),
  profile_usage jsonb,
  customer_insights jsonb check (customer_insights is null or jsonb_typeof(customer_insights) = 'object'),
  customers_model text,
  customers_usage jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.product_profiles is
  'Structured product intelligence: the shared context consumed by every later analysis stage.';

create table public.rate_limits (
  key text not null check (char_length(key) <= 200),
  window_start timestamptz not null,
  count integer not null default 0,
  primary key (key, window_start)
);

-- ---------------------------------------------------------------------------
-- Lock down: RLS on, no policies, no client privileges
-- ---------------------------------------------------------------------------

alter table public.analyses enable row level security;
alter table public.analysis_stages enable row level security;
alter table public.website_sources enable row level security;
alter table public.product_profiles enable row level security;
alter table public.rate_limits enable row level security;

revoke all on table public.analyses, public.analysis_stages, public.website_sources,
  public.product_profiles, public.rate_limits from anon, authenticated;

-- Explicit, in case the project's default privileges don't cover new tables.
grant select, insert, update, delete on table public.analyses, public.analysis_stages, public.website_sources,
  public.product_profiles, public.rate_limits to service_role;

-- ---------------------------------------------------------------------------
-- Functions (service role only)
-- ---------------------------------------------------------------------------

-- Creates an analysis with its implemented stages, or returns the owner's
-- recent non-failed analysis for the same URL (protects against double submits).
create or replace function public.create_analysis(
  p_owner_hash text,
  p_submitted_url text,
  p_normalized_url text,
  p_domain text,
  p_dedupe_seconds integer,
  p_stages text[]
)
returns table (analysis_id uuid, reused boolean)
language plpgsql
set search_path = ''
as $$
declare
  v_id uuid;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_owner_hash || '|' || p_normalized_url, 0));

  select a.id into v_id
  from public.analyses a
  where a.owner_hash = p_owner_hash
    and a.normalized_url = p_normalized_url
    and a.status <> 'failed'
    and a.created_at > now() - make_interval(secs => p_dedupe_seconds)
  order by a.created_at desc
  limit 1;

  if v_id is not null then
    return query select v_id, true;
    return;
  end if;

  insert into public.analyses (owner_hash, submitted_url, normalized_url, domain, current_stage)
  values (p_owner_hash, p_submitted_url, p_normalized_url, p_domain, p_stages[1])
  returning id into v_id;

  insert into public.analysis_stages (analysis_id, stage)
  select v_id, s from unnest(p_stages) as s;

  return query select v_id, false;
end;
$$;

-- Claims a stage for one request. Returns the attempt number, or null.
create or replace function public.claim_analysis_stage(
  p_analysis_id uuid,
  p_stage text,
  p_lease_seconds integer,
  p_max_attempts integer
)
returns integer
language plpgsql
set search_path = ''
as $$
declare
  v_attempt integer;
begin
  update public.analysis_stages s
  set status = 'running',
      attempts = s.attempts + 1,
      started_at = now(),
      completed_at = null,
      error = null,
      lease_expires_at = now() + make_interval(secs => p_lease_seconds),
      updated_at = now()
  where s.analysis_id = p_analysis_id
    and s.stage = p_stage
    and s.attempts < p_max_attempts
    and (s.status = 'pending' or (s.status = 'running' and s.lease_expires_at < now()))
  returning s.attempts into v_attempt;

  if v_attempt is null then
    return null;
  end if;

  update public.analyses
  set status = 'running', current_stage = p_stage, error = null, updated_at = now()
  where id = p_analysis_id;

  return v_attempt;
end;
$$;

-- Completes (p_error null) or fails a stage, only if p_attempt still holds it.
create or replace function public.finish_analysis_stage(
  p_analysis_id uuid,
  p_stage text,
  p_attempt integer,
  p_error jsonb,
  p_next_stage text
)
returns boolean
language plpgsql
set search_path = ''
as $$
begin
  update public.analysis_stages s
  set status = case when p_error is null then 'completed' else 'failed' end,
      completed_at = case when p_error is null then now() else null end,
      error = p_error,
      lease_expires_at = null,
      updated_at = now()
  where s.analysis_id = p_analysis_id
    and s.stage = p_stage
    and s.status = 'running'
    and s.attempts = p_attempt;

  if not found then
    return false;
  end if;

  if p_error is not null then
    update public.analyses
    set status = 'failed', current_stage = p_stage, error = p_error, updated_at = now()
    where id = p_analysis_id;
  elsif p_next_stage is null then
    update public.analyses
    set status = 'completed', current_stage = null, error = null, completed_at = now(), updated_at = now()
    where id = p_analysis_id;
  else
    update public.analyses
    set status = 'running', current_stage = p_next_stage, error = null, updated_at = now()
    where id = p_analysis_id;
  end if;

  return true;
end;
$$;

-- Moves a retryable failed stage back to pending.
create or replace function public.retry_analysis_stage(
  p_analysis_id uuid,
  p_stage text,
  p_max_attempts integer
)
returns boolean
language plpgsql
set search_path = ''
as $$
begin
  update public.analysis_stages s
  set status = 'pending', error = null, lease_expires_at = null, updated_at = now()
  where s.analysis_id = p_analysis_id
    and s.stage = p_stage
    and s.status = 'failed'
    and s.attempts < p_max_attempts
    and coalesce((s.error ->> 'retryable')::boolean, false);

  if not found then
    return false;
  end if;

  update public.analyses
  set status = 'running', current_stage = p_stage, error = null, updated_at = now()
  where id = p_analysis_id;

  return true;
end;
$$;

-- Fixed-window rate limit shared by every serverless instance.
create or replace function public.consume_rate_limit(
  p_key text,
  p_window_seconds integer,
  p_limit integer
)
returns table (allowed boolean, retry_after_seconds integer)
language plpgsql
set search_path = ''
as $$
declare
  v_window timestamptz := to_timestamp(floor(extract(epoch from now()) / p_window_seconds) * p_window_seconds);
  v_count integer;
begin
  insert into public.rate_limits as r (key, window_start, count)
  values (p_key, v_window, 1)
  on conflict (key, window_start) do update set count = r.count + 1
  returning r.count into v_count;

  -- Opportunistic cleanup of old windows.
  if random() < 0.02 then
    delete from public.rate_limits where window_start < now() - interval '2 days';
  end if;

  return query select
    v_count <= p_limit,
    case when v_count <= p_limit then 0
         else greatest(1, ceil(extract(epoch from (v_window + make_interval(secs => p_window_seconds) - now())))::integer)
    end;
end;
$$;

revoke all on function public.create_analysis(text, text, text, text, integer, text[]) from public, anon, authenticated;
revoke all on function public.claim_analysis_stage(uuid, text, integer, integer) from public, anon, authenticated;
revoke all on function public.finish_analysis_stage(uuid, text, integer, jsonb, text) from public, anon, authenticated;
revoke all on function public.retry_analysis_stage(uuid, text, integer) from public, anon, authenticated;
revoke all on function public.consume_rate_limit(text, integer, integer) from public, anon, authenticated;

grant execute on function public.create_analysis(text, text, text, text, integer, text[]) to service_role;
grant execute on function public.claim_analysis_stage(uuid, text, integer, integer) to service_role;
grant execute on function public.finish_analysis_stage(uuid, text, integer, jsonb, text) to service_role;
grant execute on function public.retry_analysis_stage(uuid, text, integer) to service_role;
grant execute on function public.consume_rate_limit(text, integer, integer) to service_role;
