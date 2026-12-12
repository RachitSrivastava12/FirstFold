-- Apply after 20261218000000 (already applied manually on 12 December 2026).
-- Prepared, NOT applied. Changes one thing: the Explorer three-save cap counts
-- active saves only, so marking an opportunity "dismissed" never uses a slot.
-- Existing rows, purchases and credits are untouched. Same signature and grants.
create or replace function public.save_tracked_opportunity(
  p_analysis uuid, p_owner text, p_id text, p_status text, p_notes text, p_draft text
) returns text language plpgsql set search_path = '' as $$
declare v_paid boolean; v_count integer; v_existing text;
begin
  if not exists (select 1 from public.analyses where id = p_analysis and owner_hash = p_owner) then return 'denied'; end if;
  if p_id is null or length(p_id) < 8 or length(p_id) > 64
    or p_status not in ('saved','contacted','replied','conversation_booked','customer','dismissed')
    or p_notes is null or length(p_notes) > 2000 or p_draft is null or length(p_draft) > 1200 then return 'denied'; end if;
  insert into public.founder_entitlements(owner_hash) values (p_owner) on conflict do nothing;
  -- Row lock on the owner's entitlement serialises concurrent saves for one owner.
  select founder_pass into v_paid from public.founder_entitlements where owner_hash = p_owner for update;
  select status into v_existing from public.saved_opportunities
    where analysis_id = p_analysis and opportunity_id = p_id and owner_hash = p_owner;
  -- A new active save, or reactivating a dismissed one, needs a free slot.
  if not v_paid and p_status <> 'dismissed' and (v_existing is null or v_existing = 'dismissed') then
    select count(*) into v_count from public.saved_opportunities where owner_hash = p_owner and status <> 'dismissed';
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
