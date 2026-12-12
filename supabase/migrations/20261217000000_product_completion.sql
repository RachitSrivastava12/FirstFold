-- Apply after 20261216000000. Server-only tables; no anon or authenticated grants.
create table if not exists public.research_budget (
  run_id uuid primary key references public.research_runs(run_id) on delete cascade,
  used_micro_usd integer not null default 0 check (used_micro_usd >= 0)
);
alter table public.research_budget enable row level security;
revoke all on public.research_budget from public, anon, authenticated;
grant select, insert, update, delete on public.research_budget to service_role;

create or replace function public.reserve_research_budget(p_run_id uuid, p_cost integer, p_cap integer)
returns boolean language plpgsql set search_path = '' as $$
declare v_used integer;
begin
  if p_cost <= 0 or p_cap <= 0 or p_cost > p_cap then return false; end if;
  insert into public.research_budget as b (run_id, used_micro_usd)
  values (p_run_id, p_cost)
  on conflict (run_id) do update set used_micro_usd = b.used_micro_usd + p_cost
    where b.used_micro_usd + p_cost <= p_cap
  returning used_micro_usd into v_used;
  return v_used is not null;
end $$;
revoke all on function public.reserve_research_budget(uuid, integer, integer) from public, anon, authenticated;
grant execute on function public.reserve_research_budget(uuid, integer, integer) to service_role;

create table if not exists public.founder_entitlements (
  owner_hash text primary key check (owner_hash ~ '^[a-f0-9]{64}$'),
  founder_pass boolean not null default false,
  credits integer not null default 0 check (credits >= 0),
  free_research_used boolean not null default false,
  updated_at timestamptz not null default now()
);
create table if not exists public.founder_purchases (
  stripe_session_id text primary key,
  stripe_payment_intent text,
  owner_hash text not null references public.founder_entitlements(owner_hash),
  amount_cents integer not null,
  currency text not null,
  created_at timestamptz not null default now()
);
-- Enforce that a saved item or research credit belongs to the analysis owner,
-- even if a server caller makes a mistake in its ownership filter.
create unique index if not exists analyses_id_owner_hash_key on public.analyses(id, owner_hash);
create table if not exists public.research_access (
  analysis_id uuid primary key,
  owner_hash text not null references public.founder_entitlements(owner_hash),
  source text not null check (source in ('free','credit')),
  refunded boolean not null default false,
  created_at timestamptz not null default now(),
  foreign key (analysis_id, owner_hash) references public.analyses(id, owner_hash) on delete cascade
);
create table if not exists public.saved_opportunities (
  analysis_id uuid not null,
  opportunity_id text not null,
  owner_hash text not null references public.founder_entitlements(owner_hash),
  status text not null check (status in ('saved','contacted','replied','dismissed')),
  notes text not null default '' check (length(notes) <= 2000),
  draft text not null default '' check (length(draft) <= 1200),
  updated_at timestamptz not null default now(),
  primary key (analysis_id, opportunity_id),
  foreign key (analysis_id, owner_hash) references public.analyses(id, owner_hash) on delete cascade
);
alter table public.founder_entitlements enable row level security;
alter table public.founder_purchases enable row level security;
alter table public.research_access enable row level security;
alter table public.saved_opportunities enable row level security;
revoke all on public.founder_entitlements, public.founder_purchases, public.research_access, public.saved_opportunities from public, anon, authenticated;
grant select, insert, update, delete on public.founder_entitlements, public.founder_purchases, public.research_access, public.saved_opportunities to service_role;

-- One purchase grants five full research runs. Repeated webhooks are harmless.
create or replace function public.grant_founder_pass(p_owner text, p_session text, p_intent text, p_amount integer, p_currency text)
returns boolean language plpgsql set search_path = '' as $$
declare v_inserted integer;
begin
  if p_owner !~ '^[a-f0-9]{64}$' or p_amount != 1900 or lower(p_currency) != 'usd' then return false; end if;
  insert into public.founder_entitlements(owner_hash) values (p_owner) on conflict do nothing;
  insert into public.founder_purchases(stripe_session_id, stripe_payment_intent, owner_hash, amount_cents, currency)
  values (p_session, p_intent, p_owner, p_amount, lower(p_currency)) on conflict do nothing;
  get diagnostics v_inserted = row_count;
  if v_inserted = 1 then
    update public.founder_entitlements set founder_pass = true, credits = credits + 5, updated_at = now() where owner_hash = p_owner;
  end if;
  return v_inserted = 1;
end $$;

-- Serialises two tabs starting research and charges at most once per analysis.
create or replace function public.claim_research_access(p_analysis uuid, p_owner text)
returns text language plpgsql set search_path = '' as $$
declare v_ent public.founder_entitlements%rowtype; v_source text;
begin
  if not exists (select 1 from public.analyses where id = p_analysis and owner_hash = p_owner) then return 'denied'; end if;
  insert into public.founder_entitlements(owner_hash) values (p_owner) on conflict do nothing;
  select * into v_ent from public.founder_entitlements where owner_hash = p_owner for update;
  if exists (select 1 from public.research_access where analysis_id = p_analysis and owner_hash = p_owner and refunded = false) then return 'existing'; end if;
  delete from public.research_access where analysis_id = p_analysis and owner_hash = p_owner and refunded = true;
  if not v_ent.free_research_used then
    update public.founder_entitlements set free_research_used = true, updated_at = now() where owner_hash = p_owner;
    v_source := 'free';
  elsif v_ent.founder_pass and v_ent.credits > 0 then
    update public.founder_entitlements set credits = credits - 1, updated_at = now() where owner_hash = p_owner;
    v_source := 'credit';
  else return 'exhausted'; end if;
  insert into public.research_access(analysis_id, owner_hash, source) values (p_analysis, p_owner, v_source);
  return v_source;
end $$;

create or replace function public.refund_failed_research(p_analysis uuid, p_owner text)
returns boolean language plpgsql set search_path = '' as $$
declare v_source text;
begin
  update public.research_access set refunded = true where analysis_id = p_analysis and owner_hash = p_owner
    and refunded = false and (not exists (select 1 from public.research_runs where analysis_id = p_analysis and kind = 'opportunities')
      or exists (select 1 from public.research_runs where analysis_id = p_analysis and kind = 'opportunities' and status = 'failed'))
  returning source into v_source;
  if v_source = 'credit' then update public.founder_entitlements set credits = credits + 1, updated_at = now() where owner_hash = p_owner; end if;
  if v_source = 'free' then update public.founder_entitlements set free_research_used = false, updated_at = now() where owner_hash = p_owner; end if;
  return v_source is not null;
end $$;
revoke all on function public.grant_founder_pass(text,text,text,integer,text), public.claim_research_access(uuid,text), public.refund_failed_research(uuid,text) from public, anon, authenticated;
grant execute on function public.grant_founder_pass(text,text,text,integer,text), public.claim_research_access(uuid,text), public.refund_failed_research(uuid,text) to service_role;

-- A retry gets a fresh per-run budget. Remove the old budget row before the
-- run_id changes, just as the preceding migration removes research_spend.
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
  update public.research_runs r set status = 'queued', step = 'plan', step_attempts = 0,
    lease_token = null, lease_expires_at = null, state = '{}'::jsonb, result = null,
    result_version = null, error = null, completed_at = null, updated_at = now(), run_id = gen_random_uuid()
    where r.analysis_id = p_analysis_id and r.kind = p_kind and r.status = 'failed';
  v_started := found;
  return v_started;
end $$;
revoke all on function public.start_research_run(uuid,text) from public, anon, authenticated;
grant execute on function public.start_research_run(uuid,text) to service_role;

-- Optional email-code account recovery. Supabase Auth verifies the code;
-- FirstFold stores only a hash of each long-lived device token.
create table if not exists public.founder_accounts (
  auth_user_id uuid primary key,
  owner_hash text not null unique references public.founder_entitlements(owner_hash),
  created_at timestamptz not null default now()
);
create table if not exists public.founder_account_sessions (
  token_hash text primary key check (token_hash ~ '^[a-f0-9]{64}$'),
  auth_user_id uuid not null references public.founder_accounts(auth_user_id) on delete cascade,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index if not exists founder_account_sessions_expiry_idx on public.founder_account_sessions(expires_at);
alter table public.founder_accounts enable row level security;
alter table public.founder_account_sessions enable row level security;
revoke all on public.founder_accounts, public.founder_account_sessions from public, anon, authenticated;
grant select, insert, update, delete on public.founder_accounts, public.founder_account_sessions to service_role;
