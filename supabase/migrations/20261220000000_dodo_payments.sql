-- Dodo Payments for the Founder Pass. Apply after 20261219000000.
-- Additive and non-destructive: existing entitlements, credits, research access,
-- tracker rows and the Stripe-era founder_purchases table are left untouched.
--
-- payment_checkouts: every hosted checkout session the server creates, bound to
--   its owner and mode before the founder is redirected. A payment is granted
--   only to the owner recorded here, never to an owner named by the browser.
-- founder_payments: one row per granted Dodo payment. Its primary key (and a
--   unique checkout session) makes a grant happen at most once, however many
--   webhooks or return visits arrive. `mode` keeps test and live apart.
-- revoke_test_mode_grants(): run ONCE when switching the deployment to live
--   mode, so test-mode purchases never become real paid entitlements.

create table if not exists public.payment_checkouts (
  checkout_session_id text primary key check (checkout_session_id ~ '^[A-Za-z0-9_-]{4,128}$'),
  provider text not null check (provider = 'dodo'),
  mode text not null check (mode in ('test', 'live')),
  owner_hash text not null check (owner_hash ~ '^[a-f0-9]{64}$'),
  -- Kept without a foreign key: deleting a workspace must never orphan a paid checkout.
  analysis_id uuid not null,
  product_id text not null check (product_id ~ '^[A-Za-z0-9_-]{1,128}$'),
  created_at timestamptz not null default now()
);
create index if not exists payment_checkouts_owner_idx on public.payment_checkouts(owner_hash, created_at desc);

create table if not exists public.founder_payments (
  provider text not null check (provider = 'dodo'),
  payment_id text not null check (payment_id ~ '^[A-Za-z0-9_-]{4,128}$'),
  mode text not null check (mode in ('test', 'live')),
  checkout_session_id text not null references public.payment_checkouts(checkout_session_id),
  owner_hash text not null references public.founder_entitlements(owner_hash),
  product_id text not null,
  -- The Founder Pass price charged, in USD cents (tax shown separately).
  amount_cents integer not null check (amount_cents = 1900),
  tax_cents integer not null default 0 check (tax_cents >= 0),
  currency text not null check (currency = 'usd'),
  created_at timestamptz not null default now(),
  -- Set when a test-mode grant is withdrawn at go-live.
  revoked_at timestamptz,
  primary key (provider, payment_id)
);
-- One paid checkout session can never grant twice, even under two payment IDs.
create unique index if not exists founder_payments_checkout_key on public.founder_payments(checkout_session_id);

alter table public.payment_checkouts enable row level security;
alter table public.founder_payments enable row level security;
revoke all on public.payment_checkouts, public.founder_payments from public, anon, authenticated;
grant select, insert, update, delete on public.payment_checkouts, public.founder_payments to service_role;

-- Grants the Founder Pass and five credits for one verified payment, atomically
-- and at most once. The server verifies the payment with Dodo before calling
-- this; the function re-checks every invariant it can see. Any NULL or
-- malformed argument is rejected explicitly.
-- Returns 'granted', 'duplicate' or 'invalid'.
create or replace function public.grant_founder_payment(
  p_payment text, p_mode text, p_checkout text, p_owner text, p_product text,
  p_amount integer, p_tax integer, p_currency text
) returns text language plpgsql set search_path = '' as $$
declare v_checkout public.payment_checkouts%rowtype; v_inserted integer;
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
  -- The payment must belong to a checkout this server created, for this owner, product and mode.
  select * into v_checkout from public.payment_checkouts where checkout_session_id = p_checkout;
  if not found or v_checkout.owner_hash <> p_owner or v_checkout.product_id <> p_product or v_checkout.mode <> p_mode then
    return 'invalid';
  end if;
  insert into public.founder_entitlements(owner_hash) values (p_owner) on conflict do nothing;
  -- Serialises concurrent grants for one owner.
  perform 1 from public.founder_entitlements where owner_hash = p_owner for update;
  insert into public.founder_payments(provider, payment_id, mode, checkout_session_id, owner_hash, product_id, amount_cents, tax_cents, currency)
  values ('dodo', p_payment, p_mode, p_checkout, p_owner, p_product, p_amount, p_tax, lower(p_currency))
  on conflict do nothing;
  get diagnostics v_inserted = row_count;
  if v_inserted = 0 then return 'duplicate'; end if;
  update public.founder_entitlements
    set founder_pass = true, credits = credits + 5, updated_at = now()
    where owner_hash = p_owner;
  return 'granted';
end $$;

-- Go-live step. Withdraws every test-mode grant not yet withdrawn: five credits
-- per test payment (never below zero; credits already spent on research stay
-- spent) and the Founder Pass itself, unless the owner also holds a live Dodo
-- payment or a Stripe-era purchase. Idempotent: a second run finds nothing.
-- Returns the number of test payments withdrawn.
create or replace function public.revoke_test_mode_grants()
returns integer language plpgsql set search_path = '' as $$
declare v_owner record; v_total integer := 0;
begin
  for v_owner in
    select owner_hash, count(*)::integer as test_payments
    from public.founder_payments
    where mode = 'test' and revoked_at is null
    group by owner_hash
  loop
    perform 1 from public.founder_entitlements where owner_hash = v_owner.owner_hash for update;
    update public.founder_payments set revoked_at = now()
      where owner_hash = v_owner.owner_hash and mode = 'test' and revoked_at is null;
    update public.founder_entitlements e
      set credits = greatest(e.credits - 5 * v_owner.test_payments, 0),
          founder_pass = exists (select 1 from public.founder_payments p where p.owner_hash = e.owner_hash and p.mode = 'live' and p.revoked_at is null)
                      or exists (select 1 from public.founder_purchases s where s.owner_hash = e.owner_hash),
          updated_at = now()
      where e.owner_hash = v_owner.owner_hash;
    v_total := v_total + v_owner.test_payments;
  end loop;
  return v_total;
end $$;

revoke all on function public.grant_founder_payment(text, text, text, text, text, integer, integer, text) from public, anon, authenticated;
grant execute on function public.grant_founder_payment(text, text, text, text, text, integer, integer, text) to service_role;
revoke all on function public.revoke_test_mode_grants() from public, anon, authenticated;
grant execute on function public.revoke_test_mode_grants() to service_role;
