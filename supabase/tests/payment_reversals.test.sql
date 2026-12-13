-- Run only on the disposable database from scripts/test-migrations.sh.
\set ON_ERROR_STOP 1
set role service_role;
do $$
declare v_owner text := repeat('12', 32); v_analysis uuid;
begin
  select analysis_id into v_analysis from public.create_workspace_analysis(
    v_owner, 'https://reversal.example', 'https://reversal.example/',
    'reversal.example', 'reversal.example', 'reversal.example', 600, array['read_website']);
  insert into public.payment_checkouts values ('cks_reversal', 'dodo', 'live', v_owner, v_analysis, 'pdt_fp', now());
  assert public.grant_founder_payment('pay_reversal', 'live', 'cks_reversal', v_owner, 'pdt_fp', 1900, 0, 'USD') = 'granted';
  assert (select founder_pass from public.founder_entitlements where owner_hash = v_owner);
  assert public.revoke_founder_payment('pay_reversal', 'test') = 'unknown', 'mode isolation';
  assert public.revoke_founder_payment('pay_reversal', 'live') = 'revoked';
  assert public.revoke_founder_payment('pay_reversal', 'live') = 'duplicate', 'idempotent reversal';
  assert not (select founder_pass from public.founder_entitlements where owner_hash = v_owner);
  assert (select refreshes_remaining from public.founder_entitlements where owner_hash = v_owner) = 0;
  assert public.grant_founder_payment('pay_reversal', 'live', 'cks_reversal', v_owner, 'pdt_fp', 1900, 0, 'USD') = 'duplicate', 'late success cannot re-grant';
  raise notice 'payment reversal: ok';
end $$;
