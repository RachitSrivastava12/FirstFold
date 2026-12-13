-- Forward-only payment reversal. The caller verifies the refund or dispute
-- against Dodo's API before calling this service-role-only function.
-- Keep the payment row for accounting and idempotent webhook replay.
create or replace function public.revoke_founder_payment(p_payment text, p_mode text)
returns text language plpgsql set search_path = '' as $$
declare v_payment public.founder_payments%rowtype; v_still_paid boolean;
begin
  if p_payment is null or p_mode not in ('test', 'live') then return 'invalid'; end if;
  select * into v_payment from public.founder_payments
    where provider = 'dodo' and payment_id = p_payment and mode = p_mode;
  if not found then return 'unknown'; end if;
  -- Serialise with grants, research claims, and duplicate reversal deliveries.
  perform 1 from public.founder_entitlements where owner_hash = v_payment.owner_hash for update;
  select * into v_payment from public.founder_payments
    where provider = 'dodo' and payment_id = p_payment and mode = p_mode for update;
  if v_payment.revoked_at is not null then return 'duplicate'; end if;
  update public.founder_payments set revoked_at = now()
    where provider = 'dodo' and payment_id = p_payment and mode = p_mode;
  v_still_paid := exists (
    select 1 from public.founder_payments p where p.owner_hash = v_payment.owner_hash
      and p.revoked_at is null
  ) or exists (
    select 1 from public.founder_purchases p where p.owner_hash = v_payment.owner_hash
  );
  update public.founder_entitlements
    set founder_pass = v_still_paid,
        refreshes_remaining = case when v_still_paid then greatest(refreshes_remaining - 10, 0) else 0 end,
        credits = case when v_still_paid then greatest(credits - 5, 0) else 0 end,
        updated_at = now()
    where owner_hash = v_payment.owner_hash;
  return 'revoked';
end $$;

revoke all on function public.revoke_founder_payment(text, text) from public, anon, authenticated;
grant execute on function public.revoke_founder_payment(text, text) to service_role;
