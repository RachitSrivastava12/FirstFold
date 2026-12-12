-- Apply after 20261217000000. Adds an atomic free tracker cap without changing
-- existing saved rows, purchases, credits, or research results.
alter table public.saved_opportunities drop constraint if exists saved_opportunities_status_check;
alter table public.saved_opportunities add constraint saved_opportunities_status_check
  check (status in ('saved','contacted','replied','conversation_booked','customer','dismissed'));

create or replace function public.save_tracked_opportunity(
  p_analysis uuid, p_owner text, p_id text, p_status text, p_notes text, p_draft text
) returns text language plpgsql set search_path = '' as $$
declare v_paid boolean; v_count integer;
begin
  if not exists (select 1 from public.analyses where id = p_analysis and owner_hash = p_owner) then return 'denied'; end if;
  if p_id is null or length(p_id) < 8 or length(p_id) > 64
    or p_status not in ('saved','contacted','replied','conversation_booked','customer','dismissed')
    or p_notes is null or length(p_notes) > 2000 or p_draft is null or length(p_draft) > 1200 then return 'denied'; end if;
  insert into public.founder_entitlements(owner_hash) values (p_owner) on conflict do nothing;
  select founder_pass into v_paid from public.founder_entitlements where owner_hash = p_owner for update;
  if not v_paid and not exists (
    select 1 from public.saved_opportunities where analysis_id = p_analysis and opportunity_id = p_id and owner_hash = p_owner
  ) then
    select count(*) into v_count from public.saved_opportunities where owner_hash = p_owner;
    if v_count >= 3 then return 'limit'; end if;
  end if;
  insert into public.saved_opportunities(analysis_id, opportunity_id, owner_hash, status, notes, draft, updated_at)
  values (p_analysis, p_id, p_owner, p_status, p_notes, p_draft, now())
  on conflict (analysis_id, opportunity_id) do update
    set status = excluded.status, notes = excluded.notes, draft = excluded.draft, updated_at = now()
    where public.saved_opportunities.owner_hash = p_owner;
  if not found then return 'denied'; end if;
  return 'saved';
end $$;
revoke all on function public.save_tracked_opportunity(uuid,text,text,text,text,text) from public, anon, authenticated;
grant execute on function public.save_tracked_opportunity(uuid,text,text,text,text,text) to service_role;

-- One active Explorer workspace. Existing analyses remain readable; a recent
-- URL is reopened before the limit is checked. The owner-wide advisory lock
-- serialises simultaneous creations from different URLs.
create or replace function public.create_analysis(
  p_owner_hash text, p_submitted_url text, p_normalized_url text, p_domain text,
  p_dedupe_seconds integer, p_stages text[]
) returns table (analysis_id uuid, reused boolean)
language plpgsql set search_path = '' as $$
declare v_id uuid; v_paid boolean;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_owner_hash, 0));
  select a.id into v_id from public.analyses a
    where a.owner_hash = p_owner_hash and a.normalized_url = p_normalized_url
      and a.status <> 'failed' and a.created_at > now() - make_interval(secs => p_dedupe_seconds)
    order by a.created_at desc limit 1;
  if v_id is not null then return query select v_id, true; return; end if;
  select founder_pass into v_paid from public.founder_entitlements where owner_hash = p_owner_hash;
  if coalesce(v_paid, false) = false and exists (
    select 1 from public.analyses a where a.owner_hash = p_owner_hash and a.status <> 'failed'
  ) then raise exception 'explorer_workspace_limit' using errcode = 'P0001'; end if;
  insert into public.analyses(owner_hash, submitted_url, normalized_url, domain, current_stage)
    values(p_owner_hash, p_submitted_url, p_normalized_url, p_domain, p_stages[1]) returning id into v_id;
  insert into public.analysis_stages(analysis_id, stage) select v_id, s from unnest(p_stages) as s;
  return query select v_id, false;
end $$;
revoke all on function public.create_analysis(text,text,text,text,integer,text[]) from public, anon, authenticated;
grant execute on function public.create_analysis(text,text,text,text,integer,text[]) to service_role;
