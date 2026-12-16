-- Brand wallet system, phase 1: schema + top-up.
--
-- Brands top up a wallet (paying net amount + platform fee + GST via
-- Razorpay, but only the net amount is credited to wallet balance — fee and
-- GST are tracked separately, same split already used for creator unlocks).
-- Campaign launch (advance) and final-approval payments will later debit
-- this wallet directly instead of going through Razorpay per-transaction
-- (phase 2). brand_wallet_transactions is the single ledger for all of it.
create table public.brand_wallets (
  id uuid primary key references public.profiles(id) on delete cascade,
  balance numeric not null default 0,
  total_topped_up numeric not null default 0,
  total_spent numeric not null default 0,
  updated_at timestamptz not null default now()
);

alter table public.brand_wallets enable row level security;

create policy brand_wallets_select_own
  on public.brand_wallets for select
  using (id = auth.uid() or public.is_admin());

create table public.brand_wallet_transactions (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid not null references public.profiles(id),
  type text not null check (type in ('topup', 'advance', 'final', 'refund')),
  campaign_id uuid references public.campaigns(id),
  application_id uuid references public.campaign_applications(id),
  wallet_delta numeric not null, -- signed: + for topup/refund, - for advance/final
  platform_fee numeric not null default 0,
  gst_amount numeric not null default 0,
  total_paid numeric not null default 0, -- gross Razorpay charge; only set for 'topup'
  razorpay_order_id text,
  razorpay_payment_id text,
  receipt_number bigint generated always as identity,
  created_at timestamptz not null default now(),
  unique (razorpay_payment_id)
);

alter table public.brand_wallet_transactions enable row level security;

create policy brand_wallet_transactions_select_own
  on public.brand_wallet_transactions for select
  using (brand_id = auth.uid() or public.is_admin());

-- Credits a wallet top-up atomically and idempotently (safe to retry with
-- the same razorpay_payment_id — e.g. a verify-call that crashed after the
-- DB write but before responding). SECURITY DEFINER since brands have no
-- direct UPDATE grant on brand_wallets.
create or replace function public.credit_brand_wallet_topup(
  p_brand_id uuid,
  p_net_amount numeric,
  p_platform_fee numeric,
  p_gst_amount numeric,
  p_total_paid numeric,
  p_razorpay_order_id text,
  p_razorpay_payment_id text
) returns table (transaction_id uuid, receipt_number bigint, new_balance numeric)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_existing record;
  v_transaction_id uuid;
  v_receipt_number bigint;
  v_new_balance numeric;
begin
  select bwt.id, bwt.receipt_number into v_existing
  from public.brand_wallet_transactions bwt
  where bwt.razorpay_payment_id = p_razorpay_payment_id;

  if found then
    select bw.balance into v_new_balance from public.brand_wallets bw where bw.id = p_brand_id;
    return query select v_existing.id, v_existing.receipt_number, v_new_balance;
    return;
  end if;

  insert into public.brand_wallets (id, balance, total_topped_up)
    values (p_brand_id, p_net_amount, p_net_amount)
  on conflict (id) do update
    set balance = public.brand_wallets.balance + p_net_amount,
        total_topped_up = public.brand_wallets.total_topped_up + p_net_amount,
        updated_at = now();

  insert into public.brand_wallet_transactions (
    brand_id, type, wallet_delta, platform_fee, gst_amount, total_paid,
    razorpay_order_id, razorpay_payment_id
  ) values (
    p_brand_id, 'topup', p_net_amount, p_platform_fee, p_gst_amount, p_total_paid,
    p_razorpay_order_id, p_razorpay_payment_id
  ) returning id, receipt_number into v_transaction_id, v_receipt_number;

  select bw.balance into v_new_balance from public.brand_wallets bw where bw.id = p_brand_id;

  return query select v_transaction_id, v_receipt_number, v_new_balance;
end;
$$;

revoke all on function public.credit_brand_wallet_topup(uuid, numeric, numeric, numeric, numeric, text, text) from public, anon, authenticated;
