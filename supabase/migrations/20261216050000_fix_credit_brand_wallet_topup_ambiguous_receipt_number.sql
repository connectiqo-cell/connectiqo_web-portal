-- Same bug as pay_campaign_final: credit_brand_wallet_topup's RETURNS TABLE
-- declares an output column named receipt_number, which PL/pgSQL also binds
-- as a variable in the function body. The unqualified INSERT ... RETURNING
-- id, receipt_number collided with that variable, causing "column reference
-- "receipt_number" is ambiguous" on every real wallet top-up. Fixed by
-- qualifying it with a table alias.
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

  insert into public.brand_wallet_transactions as bwt (
    brand_id, type, wallet_delta, platform_fee, gst_amount, total_paid,
    razorpay_order_id, razorpay_payment_id
  ) values (
    p_brand_id, 'topup', p_net_amount, p_platform_fee, p_gst_amount, p_total_paid,
    p_razorpay_order_id, p_razorpay_payment_id
  ) returning bwt.id, bwt.receipt_number into v_transaction_id, v_receipt_number;

  select bw.balance into v_new_balance from public.brand_wallets bw where bw.id = p_brand_id;

  return query select v_transaction_id, v_receipt_number, v_new_balance;
end;
$$;

revoke all on function public.credit_brand_wallet_topup(uuid, numeric, numeric, numeric, numeric, text, text) from public, anon, authenticated;
