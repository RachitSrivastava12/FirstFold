-- Accounts, workspaces and workspace-based pricing. Apply after 20261220000000.
--
-- Additive: nothing is deleted. Existing analyses, research, tracker rows,
-- checkouts, payments and Stripe-era purchases are kept, and existing
-- purchased research credits are converted into refreshes (recorded per owner).
--
-- Ownership model (unchanged in kind): every owned row carries `owner_hash`,
-- an internal 64-hex key that is never accepted from a browser. A signed-in
-- Supabase user maps to exactly one owner through founder_accounts. Anonymous
-- visitors still own their free website review through an httpOnly cookie;
-- signing in moves (claims) that anonymous owner's rows into the account once,
-- atomically, and records it in owner_merges so it can never be claimed again.
--
-- Workspaces: one per (owner, registrable domain). A workspace counts toward
-- the plan limit once it holds a non-failed analysis or has used research.
-- Workspace rows are never deleted, so deleting and recreating work cannot
-- reset a research allowance.
--
-- All tables stay server-only: RLS enabled with no policies, no grants to
-- anon or authenticated. The browser never queries the database directly.

-- Runs as one transaction: it applies completely or not at all.
begin;

-- ---------------------------------------------------------------------------
-- Entitlements: refreshes replace customer-facing credits.
alter table public.founder_entitlements add column if not exists refreshes_remaining integer not null default 0;
alter table public.founder_entitlements add column if not exists legacy_credits_converted integer not null default 0;
alter table public.founder_entitlements add column if not exists plan_version integer not null default 1;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'founder_entitlements_refreshes_check') then
    alter table public.founder_entitlements add constraint founder_entitlements_refreshes_check check (refreshes_remaining >= 0 and legacy_credits_converted >= 0);
  end if;
end $$;

-- One-time conversion, guarded by plan_version so it can never run twice for a row:
-- each unspent purchased credit becomes one refresh, and Founder Pass holders
-- also receive the new plan's ten pooled refreshes.
update public.founder_entitlements
  set refreshes_remaining = refreshes_remaining + credits + case when founder_pass then 10 else 0 end,
      legacy_credits_converted = legacy_credits_converted + credits,
      credits = 0,
      plan_version = 2,
      updated_at = now()
  where plan_version = 1;
alter table public.founder_entitlements alter column plan_version set default 2;

-- ---------------------------------------------------------------------------
-- Owner merges: the permanent record that an anonymous owner was claimed.
create table if not exists public.owner_merges (
  from_owner text primary key check (from_owner ~ '^[a-f0-9]{64}$'),
  to_owner text not null check (to_owner ~ '^[a-f0-9]{64}$'),
  auth_user_id uuid not null,
  merged_at timestamptz not null default now(),
  check (from_owner <> to_owner)
);
create index if not exists owner_merges_to_idx on public.owner_merges(to_owner);

-- ---------------------------------------------------------------------------
-- Workspaces.
create table if not exists public.workspaces (
  id uuid primary key default gen_random_uuid(),
  owner_hash text not null check (owner_hash ~ '^[a-f0-9]{64}$'),
  domain text not null check (domain ~ '^[a-z0-9.-]{1,253}$'),
  created_at timestamptz not null default now(),
  -- When the workspace came to its current owner; orders which workspaces stay active.
  joined_at timestamptz not null default now(),
  -- Workspaces that existed before this migration never lock (until claimed by an Explorer account).
  grandfathered boolean not null default false,
  included_run_used boolean not null default false,
  last_research_at timestamptz,
  unique (owner_hash, domain)
);
alter table public.analyses add column if not exists workspace_id uuid references public.workspaces(id);
create index if not exists analyses_workspace_idx on public.analyses(workspace_id);

-- Backfill: one grandfathered workspace per existing (owner, host without www).
insert into public.workspaces (owner_hash, domain, created_at, joined_at, grandfathered, included_run_used, last_research_at)
select a.owner_hash, lower(regexp_replace(a.domain, '^www\.', '')), min(a.created_at), min(a.created_at), true,
       bool_or(r.analysis_id is not null), max(r.created_at)
from public.analyses a
left join public.research_access r on r.analysis_id = a.id and r.refunded = false
where a.workspace_id is null and lower(regexp_replace(a.domain, '^www\.', '')) ~ '^[a-z0-9.-]{1,253}$'
group by a.owner_hash, lower(regexp_replace(a.domain, '^www\.', ''))
on conflict (owner_hash, domain) do nothing;
update public.analyses a set workspace_id = w.id
  from public.workspaces w
  where a.workspace_id is null and w.owner_hash = a.owner_hash and w.domain = lower(regexp_replace(a.domain, '^www\.', ''));

-- ---------------------------------------------------------------------------
-- Research access: included runs and refreshes. Legacy 'free'/'credit' rows stay valid.
alter table public.research_access drop constraint if exists research_access_source_check;
alter table public.research_access add constraint research_access_source_check check (source in ('free', 'credit', 'included', 'refresh'));
alter table public.research_access add column if not exists claimed_at timestamptz not null default now();

-- Saved prospects keep a server-made copy, so a refresh never empties the tracker.
alter table public.saved_opportunities add column if not exists snapshot jsonb;

-- Composite owner keys follow an ownership transfer instead of blocking it.
do $$
declare c record;
begin
  for c in
    select con.conname, rel.relname from pg_constraint con
    join pg_class rel on rel.oid = con.conrelid
    join pg_class ref on ref.oid = con.confrelid
    where con.contype = 'f' and ref.relname = 'analyses' and rel.relname in ('research_access', 'saved_opportunities')
      and array_length(con.conkey, 1) = 2 and con.confupdtype <> 'c'
  loop
    execute format('alter table public.%I drop constraint %I', c.relname, c.conname);
    execute format('alter table public.%I add constraint %I foreign key (analysis_id, owner_hash) references public.analyses(id, owner_hash) on delete cascade on update cascade', c.relname, c.conname);
  end loop;
end $$;

alter table public.owner_merges enable row level security;
alter table public.workspaces enable row level security;
revoke all on public.owner_merges, public.workspaces from public, anon, authenticated;
grant select, insert, update, delete on public.owner_merges, public.workspaces to service_role;

-- ---------------------------------------------------------------------------
-- Plan rules, in one place.
create or replace function public.plan_workspace_limit(p_founder boolean)
returns integer language sql immutable set search_path = '' as $$
  select case when p_founder then 5 else 1 end
$$;

-- A workspace counts once it holds a non-failed analysis or has used research.
create or replace function public.workspace_live(p_workspace uuid)
returns boolean language sql stable set search_path = '' as $$
  select exists (select 1 from public.workspaces w where w.id = p_workspace and w.included_run_used)
      or exists (select 1 from public.analyses a where a.workspace_id = p_workspace and a.status <> 'failed')
$$;

-- Active workspaces can run research and save prospects. Grandfathered ones
-- always are; the rest are active in the order they joined, up to the plan limit.
create or replace function public.workspace_active(p_workspace uuid)
returns boolean language plpgsql stable set search_path = '' as $$
declare v_ws public.workspaces%rowtype; v_founder boolean; v_grand integer; v_rank integer;
begin
  select * into v_ws from public.workspaces where id = p_workspace;
  if not found then return false; end if;
  if v_ws.grandfathered then return true; end if;
  select coalesce(founder_pass, false) into v_founder from public.founder_entitlements where owner_hash = v_ws.owner_hash;
  select count(*) into v_grand from public.workspaces w where w.owner_hash = v_ws.owner_hash and w.grandfathered and public.workspace_live(w.id);
  if public.workspace_live(p_workspace) then
    select count(*) into v_rank from public.workspaces w
      where w.owner_hash = v_ws.owner_hash and not w.grandfathered and public.workspace_live(w.id)
        and (w.joined_at, w.created_at, w.id) <= (v_ws.joined_at, v_ws.created_at, v_ws.id);
  else
    -- A workspace with only failed analyses takes no slot; it is usable only if a slot is free.
    select count(*) + 1 into v_rank from public.workspaces w
      where w.owner_hash = v_ws.owner_hash and not w.grandfathered and public.workspace_live(w.id);
  end if;
  return v_rank <= greatest(public.plan_workspace_limit(coalesce(v_founder, false)) - v_grand, 0);
end $$;

-- ---------------------------------------------------------------------------
-- Accounts.
-- Returns the owner for a Supabase user, creating the link (with a fresh,
-- server-generated owner key) on first sign-in. Safe under concurrent calls.
create or replace function public.link_account(p_user uuid, p_new_owner text)
returns text language plpgsql set search_path = '' as $$
declare v_owner text;
begin
  if p_user is null or p_new_owner is null or p_new_owner !~ '^[a-f0-9]{64}$' then return null; end if;
  select owner_hash into v_owner from public.founder_accounts where auth_user_id = p_user;
  if v_owner is not null then return v_owner; end if;
  -- A fresh key must not collide with any existing owner.
  if exists (select 1 from public.founder_entitlements where owner_hash = p_new_owner)
    or exists (select 1 from public.analyses where owner_hash = p_new_owner) then return null; end if;
  insert into public.founder_entitlements(owner_hash) values (p_new_owner) on conflict do nothing;
  insert into public.founder_accounts(auth_user_id, owner_hash) values (p_user, p_new_owner) on conflict (auth_user_id) do nothing;
  select owner_hash into v_owner from public.founder_accounts where auth_user_id = p_user;
  return v_owner;
end $$;

-- True when an anonymous cookie's owner may still be used without signing in:
-- it hasn't been claimed, and it isn't an account's owner (accounts need a session).
create or replace function public.anonymous_owner_usable(p_owner text)
returns boolean language sql stable set search_path = '' as $$
  select p_owner ~ '^[a-f0-9]{64}$'
     and not exists (select 1 from public.owner_merges where from_owner = p_owner)
     and not exists (select 1 from public.founder_accounts where owner_hash = p_owner)
$$;

-- Moves everything an anonymous owner holds into a signed-in account, once.
-- The anonymous owner comes only from the httpOnly cookie of the browser that
-- signed in; the caller proves the account through a verified Supabase session.
-- Returns 'claimed', 'already' (same account, earlier), 'conflict' (claimed by
-- or belonging to another account: nothing moves) or 'invalid'.
create or replace function public.claim_anonymous_owner(p_anon text, p_account text, p_user uuid)
returns text language plpgsql set search_path = '' as $$
declare
  v_merged_to text; v_anon public.founder_entitlements%rowtype; v_anon_founder boolean := false;
  v_ws public.workspaces%rowtype; v_target uuid;
begin
  if p_anon is null or p_account is null or p_user is null
    or p_anon !~ '^[a-f0-9]{64}$' or p_account !~ '^[a-f0-9]{64}$' or p_anon = p_account then
    return 'invalid';
  end if;
  if not exists (select 1 from public.founder_accounts where auth_user_id = p_user and owner_hash = p_account) then return 'invalid'; end if;
  -- Same per-owner locks as analysis creation, in a fixed order (no deadlocks).
  perform pg_advisory_xact_lock(hashtextextended(least(p_anon, p_account), 0));
  perform pg_advisory_xact_lock(hashtextextended(greatest(p_anon, p_account), 0));
  select to_owner into v_merged_to from public.owner_merges where from_owner = p_anon;
  if v_merged_to is not null then return case when v_merged_to = p_account then 'already' else 'conflict' end; end if;
  if exists (select 1 from public.founder_accounts where owner_hash = p_anon) then return 'conflict'; end if;

  -- Lock order shared with grant_founder_payment: checkouts, then entitlements.
  perform 1 from public.payment_checkouts where owner_hash = p_anon order by checkout_session_id for update;
  insert into public.founder_entitlements(owner_hash) values (p_account) on conflict do nothing;
  perform 1 from public.founder_entitlements where owner_hash in (p_anon, p_account) order by owner_hash for update;
  select * into v_anon from public.founder_entitlements where owner_hash = p_anon;
  v_anon_founder := coalesce(v_anon.founder_pass, false);

  -- Workspaces: same domain joins the account's workspace; others move and
  -- stay grandfathered only if the anonymous owner had paid.
  for v_ws in select * from public.workspaces where owner_hash = p_anon order by joined_at, created_at, id loop
    select id into v_target from public.workspaces where owner_hash = p_account and domain = v_ws.domain;
    if v_target is not null then
      update public.analyses set workspace_id = v_target where workspace_id = v_ws.id;
      update public.workspaces t set
        included_run_used = t.included_run_used or v_ws.included_run_used,
        last_research_at = greatest(t.last_research_at, v_ws.last_research_at),
        grandfathered = t.grandfathered or (v_ws.grandfathered and v_anon_founder)
        where t.id = v_target;
      delete from public.workspaces where id = v_ws.id;
    else
      update public.workspaces set owner_hash = p_account, joined_at = clock_timestamp(),
        grandfathered = grandfathered and v_anon_founder
        where id = v_ws.id;
    end if;
    v_target := null;
  end loop;

  -- Rows keyed by owner. research_access and saved_opportunities follow analyses (on update cascade).
  update public.analyses set owner_hash = p_account where owner_hash = p_anon;
  update public.research_access set owner_hash = p_account where owner_hash = p_anon;
  update public.saved_opportunities set owner_hash = p_account where owner_hash = p_anon;
  update public.payment_checkouts set owner_hash = p_account where owner_hash = p_anon;
  update public.founder_payments set owner_hash = p_account where owner_hash = p_anon;
  update public.founder_purchases set owner_hash = p_account where owner_hash = p_anon;

  -- Entitlements move once: the anonymous row is emptied in the same transaction.
  if v_anon.owner_hash is not null then
    update public.founder_entitlements e set
      founder_pass = e.founder_pass or v_anon.founder_pass,
      refreshes_remaining = e.refreshes_remaining + v_anon.refreshes_remaining,
      credits = e.credits + v_anon.credits,
      free_research_used = e.free_research_used or v_anon.free_research_used,
      legacy_credits_converted = e.legacy_credits_converted + v_anon.legacy_credits_converted,
      updated_at = now()
      where e.owner_hash = p_account;
    update public.founder_entitlements set founder_pass = false, refreshes_remaining = 0, credits = 0,
      legacy_credits_converted = 0, updated_at = now()
      where owner_hash = p_anon;
  end if;
  insert into public.owner_merges(from_owner, to_owner, auth_user_id) values (p_anon, p_account, p_user);
  return 'claimed';
end $$;

-- ---------------------------------------------------------------------------
-- Analysis creation with workspace limits. p_workspace_domain is the
-- registrable domain (public suffix list, computed by the server); p_host is
-- the hostname without www, which matches workspaces backfilled from hosts.
create or replace function public.create_workspace_analysis(
  p_owner_hash text, p_submitted_url text, p_normalized_url text, p_domain text,
  p_workspace_domain text, p_host text, p_dedupe_seconds integer, p_stages text[]
) returns table (analysis_id uuid, reused boolean, workspace_id uuid)
language plpgsql set search_path = '' as $$
declare v_id uuid; v_ws uuid; v_founder boolean; v_count integer;
begin
  if p_owner_hash is null or p_owner_hash !~ '^[a-f0-9]{64}$' or p_workspace_domain is null
    or p_workspace_domain !~ '^[a-z0-9.-]{1,253}$' or p_host is null or p_host !~ '^[a-z0-9.-]{1,253}$' then
    raise exception 'invalid_workspace' using errcode = 'P0001';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_owner_hash, 0));
  if exists (select 1 from public.owner_merges where from_owner = p_owner_hash) then
    raise exception 'owner_claimed' using errcode = 'P0001';
  end if;
  select a.id, a.workspace_id into v_id, v_ws from public.analyses a
    where a.owner_hash = p_owner_hash and a.normalized_url = p_normalized_url
      and a.status <> 'failed' and a.created_at > now() - make_interval(secs => p_dedupe_seconds)
    order by a.created_at desc limit 1;
  if v_id is not null then return query select v_id, true, v_ws; return; end if;

  select w.id into v_ws from public.workspaces w
    where w.owner_hash = p_owner_hash and w.domain in (p_workspace_domain, p_host)
    order by (w.domain = p_workspace_domain) desc limit 1;
  if v_ws is not null then
    if not public.workspace_active(v_ws) then raise exception 'workspace_locked' using errcode = 'P0001'; end if;
  else
    select coalesce(founder_pass, false) into v_founder from public.founder_entitlements where owner_hash = p_owner_hash;
    select count(*) into v_count from public.workspaces w where w.owner_hash = p_owner_hash and public.workspace_live(w.id);
    if v_count >= public.plan_workspace_limit(coalesce(v_founder, false)) then
      raise exception 'workspace_limit' using errcode = 'P0001';
    end if;
    insert into public.workspaces(owner_hash, domain) values (p_owner_hash, p_workspace_domain) returning id into v_ws;
  end if;
  insert into public.analyses(owner_hash, submitted_url, normalized_url, domain, current_stage, workspace_id)
    values (p_owner_hash, p_submitted_url, p_normalized_url, p_domain, p_stages[1], v_ws) returning id into v_id;
  insert into public.analysis_stages(analysis_id, stage) select v_id, s from unnest(p_stages) as s;
  return query select v_id, false, v_ws;
end $$;

-- The owner's workspaces for the switcher, with plan state computed here.
create or replace function public.owner_workspaces(p_owner text)
returns table (
  workspace_id uuid, domain text, created_at timestamptz, active boolean, live boolean,
  included_run_used boolean, last_research_at timestamptz,
  latest_analysis_id uuid, latest_status text, latest_url text, analyses_count integer
) language sql stable set search_path = '' as $$
  select w.id, w.domain, w.created_at, public.workspace_active(w.id), public.workspace_live(w.id),
         w.included_run_used, w.last_research_at,
         l.id, l.status, l.submitted_url,
         (select count(*)::integer from public.analyses c where c.workspace_id = w.id)
  from public.workspaces w
  left join lateral (
    select a.id, a.status, a.submitted_url from public.analyses a
    where a.workspace_id = w.id and a.owner_hash = p_owner
    order by (a.status <> 'failed') desc, a.created_at desc limit 1
  ) l on true
  where w.owner_hash = p_owner and p_owner ~ '^[a-f0-9]{64}$'
  order by w.joined_at, w.created_at, w.id
$$;

-- ---------------------------------------------------------------------------
-- Research allowance. One included run per workspace (Explorer: one in
-- total), then Founder Pass refreshes: pooled, at most one per workspace per
-- 24 hours. Serialised per owner by the entitlement row lock.
-- Returns 'included', 'refresh', 'existing', 'exhausted', 'cooldown', 'locked' or 'denied'.
create or replace function public.claim_workspace_research(p_analysis uuid, p_owner text, p_refresh boolean)
returns text language plpgsql set search_path = '' as $$
declare v_ent public.founder_entitlements%rowtype; v_ws public.workspaces%rowtype; v_ws_id uuid; v_has boolean;
begin
  if p_analysis is null or p_owner is null or p_refresh is null then return 'denied'; end if;
  select a.workspace_id into v_ws_id from public.analyses a where a.id = p_analysis and a.owner_hash = p_owner and a.status = 'completed';
  if not found or v_ws_id is null then return 'denied'; end if;
  insert into public.founder_entitlements(owner_hash) values (p_owner) on conflict do nothing;
  select * into v_ent from public.founder_entitlements where owner_hash = p_owner for update;
  select * into v_ws from public.workspaces where id = v_ws_id for update;
  if not public.workspace_active(v_ws_id) then return 'locked'; end if;
  v_has := exists (select 1 from public.research_access where analysis_id = p_analysis and owner_hash = p_owner and refunded = false);
  if v_has and not p_refresh then return 'existing'; end if;

  if not v_ws.included_run_used and (v_ent.founder_pass or not v_ent.free_research_used) then
    update public.workspaces set included_run_used = true, last_research_at = now() where id = v_ws_id;
    if not v_ent.founder_pass then
      update public.founder_entitlements set free_research_used = true, updated_at = now() where owner_hash = p_owner;
    end if;
    insert into public.research_access(analysis_id, owner_hash, source, refunded, claimed_at) values (p_analysis, p_owner, 'included', false, now())
      on conflict (analysis_id) do update set source = 'included', refunded = false, claimed_at = now();
    return 'included';
  end if;
  if not v_ent.founder_pass or v_ent.refreshes_remaining <= 0 then return 'exhausted'; end if;
  if v_ws.last_research_at is not null and v_ws.last_research_at > now() - interval '24 hours' then return 'cooldown'; end if;
  update public.founder_entitlements set refreshes_remaining = refreshes_remaining - 1, updated_at = now() where owner_hash = p_owner;
  update public.workspaces set last_research_at = now() where id = v_ws_id;
  insert into public.research_access(analysis_id, owner_hash, source, refunded, claimed_at) values (p_analysis, p_owner, 'refresh', false, now())
    on conflict (analysis_id) do update set source = 'refresh', refunded = false, claimed_at = now();
  return 'refresh';
end $$;

-- Returns the allowance when the run it paid for failed, or never (re)started.
create or replace function public.refund_workspace_research(p_analysis uuid, p_owner text)
returns boolean language plpgsql set search_path = '' as $$
declare v_source text; v_ws uuid; v_founder boolean;
begin
  if p_analysis is null or p_owner is null then return false; end if;
  perform 1 from public.founder_entitlements where owner_hash = p_owner for update;
  update public.research_access ra set refunded = true
    where ra.analysis_id = p_analysis and ra.owner_hash = p_owner and ra.refunded = false
      and not exists (
        select 1 from public.research_runs r where r.analysis_id = p_analysis and r.kind = 'opportunities'
          and (r.status in ('queued', 'running') or (r.status = 'completed' and r.completed_at >= ra.claimed_at))
      )
    returning source into v_source;
  if v_source is null then return false; end if;
  select workspace_id into v_ws from public.analyses where id = p_analysis;
  select founder_pass into v_founder from public.founder_entitlements where owner_hash = p_owner;
  if v_source in ('included', 'free') then
    update public.workspaces set included_run_used = false, last_research_at = null where id = v_ws;
    if not coalesce(v_founder, false) or v_source = 'free' then
      update public.founder_entitlements set free_research_used = false, updated_at = now() where owner_hash = p_owner;
    end if;
  else
    update public.founder_entitlements set refreshes_remaining = refreshes_remaining + 1, updated_at = now() where owner_hash = p_owner;
    update public.workspaces set last_research_at = null where id = v_ws;
  end if;
  return true;
end $$;

-- A refresh restarts a completed (or failed) run with a fresh run id and budget.
create or replace function public.restart_research_run(p_analysis_id uuid, p_kind text)
returns boolean language plpgsql set search_path = '' as $$
begin
  delete from public.research_budget b using public.research_runs r
    where b.run_id = r.run_id and r.analysis_id = p_analysis_id and r.kind = p_kind and r.status in ('failed', 'completed');
  delete from public.research_spend s using public.research_runs r
    where s.run_id = r.run_id and r.analysis_id = p_analysis_id and r.kind = p_kind and r.status in ('failed', 'completed');
  update public.research_runs r set status = 'queued', step = 'plan', step_attempts = 0,
    lease_token = null, lease_expires_at = null, state = '{}'::jsonb, result = null,
    result_version = null, error = null, completed_at = null, updated_at = now(), run_id = gen_random_uuid()
    where r.analysis_id = p_analysis_id and r.kind = p_kind and r.status in ('failed', 'completed');
  return found;
end $$;

-- ---------------------------------------------------------------------------
-- Tracker: Explorer keeps three active saves; Founder Pass is unlimited with
-- an abuse ceiling of 2000. Locked workspaces are read-only.
create or replace function public.save_tracked_prospect(
  p_analysis uuid, p_owner text, p_id text, p_status text, p_notes text, p_draft text, p_snapshot jsonb
) returns text language plpgsql set search_path = '' as $$
declare v_paid boolean; v_count integer; v_existing text; v_ws uuid;
begin
  select workspace_id into v_ws from public.analyses where id = p_analysis and owner_hash = p_owner;
  if not found then return 'denied'; end if;
  if p_id is null or length(p_id) < 8 or length(p_id) > 64
    or p_status is null or p_status not in ('saved','contacted','replied','conversation_booked','customer','dismissed')
    or p_notes is null or length(p_notes) > 2000 or p_draft is null or length(p_draft) > 1200
    or (p_snapshot is not null and (jsonb_typeof(p_snapshot) <> 'object' or length(p_snapshot::text) > 20000)) then return 'denied'; end if;
  insert into public.founder_entitlements(owner_hash) values (p_owner) on conflict do nothing;
  select founder_pass into v_paid from public.founder_entitlements where owner_hash = p_owner for update;
  if v_ws is not null and not public.workspace_active(v_ws) then return 'locked'; end if;
  select status into v_existing from public.saved_opportunities
    where analysis_id = p_analysis and opportunity_id = p_id and owner_hash = p_owner;
  if p_status <> 'dismissed' and (v_existing is null or v_existing = 'dismissed') then
    select count(*) into v_count from public.saved_opportunities where owner_hash = p_owner and status <> 'dismissed';
    if v_count >= (case when v_paid then 2000 else 3 end) then return 'limit'; end if;
  end if;
  insert into public.saved_opportunities(analysis_id, opportunity_id, owner_hash, status, notes, draft, snapshot, updated_at)
  values (p_analysis, p_id, p_owner, p_status, p_notes, p_draft, p_snapshot, now())
  on conflict (analysis_id, opportunity_id) do update
    set status = excluded.status, notes = excluded.notes, draft = excluded.draft,
        snapshot = coalesce(excluded.snapshot, public.saved_opportunities.snapshot), updated_at = now()
    where public.saved_opportunities.owner_hash = p_owner;
  if not found then return 'denied'; end if;
  return 'saved';
end $$;

-- ---------------------------------------------------------------------------
-- Payments: the Founder Pass now grants ten pooled refreshes. A payment is
-- granted to the checkout's CURRENT owner, so a checkout opened before its
-- anonymous owner was claimed still lands in the account that claimed it,
-- and never anywhere else.
create or replace function public.grant_founder_payment(
  p_payment text, p_mode text, p_checkout text, p_owner text, p_product text,
  p_amount integer, p_tax integer, p_currency text
) returns text language plpgsql set search_path = '' as $$
declare v_checkout public.payment_checkouts%rowtype; v_inserted integer; v_owner text;
begin
  if p_payment is null or p_mode is null or p_checkout is null or p_owner is null or p_product is null
    or p_amount is null or p_tax is null or p_currency is null then
    return 'invalid';
  end if;
  if p_payment !~ '^[A-Za-z0-9_-]{4,128}$' or p_checkout !~ '^[A-Za-z0-9_-]{4,128}$'
    or p_product !~ '^[A-Za-z0-9_-]{1,128}$' or p_owner !~ '^[a-f0-9]{64}$'
    or p_mode not in ('test', 'live') or p_amount <> 1900 or p_tax < 0 or lower(p_currency) <> 'usd' then
    return 'invalid';
  end if;
  -- Locks the checkout first (same order as claim_anonymous_owner), so a claim and a grant serialise.
  select * into v_checkout from public.payment_checkouts where checkout_session_id = p_checkout for update;
  if not found or v_checkout.product_id <> p_product or v_checkout.mode <> p_mode then return 'invalid'; end if;
  v_owner := v_checkout.owner_hash;
  if v_owner <> p_owner and not exists (select 1 from public.owner_merges where from_owner = p_owner and to_owner = v_owner) then
    return 'invalid';
  end if;
  insert into public.founder_entitlements(owner_hash) values (v_owner) on conflict do nothing;
  perform 1 from public.founder_entitlements where owner_hash = v_owner for update;
  insert into public.founder_payments(provider, payment_id, mode, checkout_session_id, owner_hash, product_id, amount_cents, tax_cents, currency)
  values ('dodo', p_payment, p_mode, p_checkout, v_owner, p_product, p_amount, p_tax, lower(p_currency))
  on conflict do nothing;
  get diagnostics v_inserted = row_count;
  if v_inserted = 0 then return 'duplicate'; end if;
  update public.founder_entitlements
    set founder_pass = true, refreshes_remaining = refreshes_remaining + 10, updated_at = now()
    where owner_hash = v_owner;
  return 'granted';
end $$;

-- Go-live step (unchanged purpose): withdraws what test-mode purchases granted.
-- Owners whose only purchases were test-mode lose the pass and all refreshes;
-- owners who also paid live (or through Stripe) lose ten refreshes per test payment.
create or replace function public.revoke_test_mode_grants()
returns integer language plpgsql set search_path = '' as $$
declare v_owner record; v_total integer := 0; v_paid boolean;
begin
  for v_owner in
    select owner_hash, count(*)::integer as test_payments
    from public.founder_payments where mode = 'test' and revoked_at is null
    group by owner_hash
  loop
    perform 1 from public.founder_entitlements where owner_hash = v_owner.owner_hash for update;
    update public.founder_payments set revoked_at = now()
      where owner_hash = v_owner.owner_hash and mode = 'test' and revoked_at is null;
    v_paid := exists (select 1 from public.founder_payments p where p.owner_hash = v_owner.owner_hash and p.mode = 'live' and p.revoked_at is null)
           or exists (select 1 from public.founder_purchases s where s.owner_hash = v_owner.owner_hash);
    update public.founder_entitlements e
      set founder_pass = v_paid,
          refreshes_remaining = case when v_paid then greatest(e.refreshes_remaining - 10 * v_owner.test_payments, 0) else 0 end,
          credits = case when v_paid then greatest(e.credits - 5 * v_owner.test_payments, 0) else 0 end,
          updated_at = now()
      where e.owner_hash = v_owner.owner_hash;
    v_total := v_total + v_owner.test_payments;
  end loop;
  return v_total;
end $$;

-- ---------------------------------------------------------------------------
-- Account deletion. Deletes everything the account's owner holds (analyses
-- and their stages, sources, profiles and research runs, research access,
-- saved prospects, workspaces) and the account link, under the same owner
-- lock as claiming and granting, so a concurrent claim or webhook can't
-- re-create rows halfway through.
-- Kept: payment records (payment_checkouts, founder_payments,
-- founder_purchases) and the entitlement row they reference. They hold no
-- name or email, only provider IDs, amounts and the owner key, which nothing
-- links to a person once founder_accounts is gone. A payment webhook that
-- arrives later still records against that orphaned owner.
-- Returns 'deleted' or 'none'.
create or replace function public.delete_account_data(p_user uuid)
returns text language plpgsql set search_path = '' as $$
declare v_owner text;
begin
  if p_user is null then return 'none'; end if;
  select owner_hash into v_owner from public.founder_accounts where auth_user_id = p_user;
  if v_owner is null then return 'none'; end if;
  perform pg_advisory_xact_lock(hashtextextended(v_owner, 0));
  perform 1 from public.payment_checkouts where owner_hash = v_owner for update;
  perform 1 from public.founder_entitlements where owner_hash = v_owner for update;
  delete from public.saved_opportunities where owner_hash = v_owner;
  delete from public.research_access where owner_hash = v_owner;
  delete from public.analyses where owner_hash = v_owner;
  delete from public.workspaces where owner_hash = v_owner;
  delete from public.founder_accounts where auth_user_id = p_user;
  -- The orphaned owner can never act again: not as an account, not as an anonymous owner.
  update public.founder_entitlements set refreshes_remaining = 0, updated_at = now() where owner_hash = v_owner;
  return 'deleted';
end $$;

-- ---------------------------------------------------------------------------
revoke all on function public.plan_workspace_limit(boolean), public.workspace_live(uuid), public.workspace_active(uuid),
  public.link_account(uuid, text), public.anonymous_owner_usable(text), public.claim_anonymous_owner(text, text, uuid),
  public.create_workspace_analysis(text, text, text, text, text, text, integer, text[]), public.owner_workspaces(text),
  public.claim_workspace_research(uuid, text, boolean), public.refund_workspace_research(uuid, text),
  public.restart_research_run(uuid, text), public.save_tracked_prospect(uuid, text, text, text, text, text, jsonb),
  public.grant_founder_payment(text, text, text, text, text, integer, integer, text), public.revoke_test_mode_grants(),
  public.delete_account_data(uuid)
  from public, anon, authenticated;
grant execute on function public.plan_workspace_limit(boolean), public.workspace_live(uuid), public.workspace_active(uuid),
  public.link_account(uuid, text), public.anonymous_owner_usable(text), public.claim_anonymous_owner(text, text, uuid),
  public.create_workspace_analysis(text, text, text, text, text, text, integer, text[]), public.owner_workspaces(text),
  public.claim_workspace_research(uuid, text, boolean), public.refund_workspace_research(uuid, text),
  public.restart_research_run(uuid, text), public.save_tracked_prospect(uuid, text, text, text, text, text, jsonb),
  public.grant_founder_payment(text, text, text, text, text, integer, integer, text), public.revoke_test_mode_grants(),
  public.delete_account_data(uuid)
  to service_role;

commit;
