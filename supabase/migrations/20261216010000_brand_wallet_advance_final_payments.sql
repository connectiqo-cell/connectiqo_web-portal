-- Brand wallet system, phase 2: paying for a campaign out of wallet balance.
--
-- A campaign's total commitment is budget_per_winner * winner_count, split
-- 50/50: the advance half is deducted in one lump sum at launch (reserving
-- half of every winner slot), and each winner's own remaining half is
-- deducted individually at their unlock, same as the old per-unlock
-- Razorpay charge used to be — except now it's a wallet debit, and the fee
-- + GST were already collected once, up front, at top-up time (not here).
--
-- Both RPCs are idempotent (safe to call twice for the same campaign/
-- application) and guarded by partial unique indexes so a race between two
-- concurrent calls can't double-charge.

create unique index brand_wallet_tx_one_advance_per_campaign
  on public.brand_wallet_transactions (campaign_id)
  where type = 'advance';

create unique index brand_wallet_tx_one_final_per_application
  on public.brand_wallet_transactions (application_id)
  where type = 'final';

create or replace function public.pay_campaign_advance(
  p_brand_id uuid,
  p_campaign_id uuid
) returns table (transaction_id uuid, receipt_number bigint, new_balance numeric, advance_amount numeric)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_campaign record;
  v_wallet_balance numeric;
  v_advance numeric;
  v_transaction_id uuid;
  v_receipt_number bigint;
begin
  select * into v_campaign from public.campaigns where id = p_campaign_id for update;
  if not found then raise exception 'campaign_not_found'; end if;
  if v_campaign.brand_id <> p_brand_id then raise exception 'not_your_campaign'; end if;
  if v_campaign.budget_per_winner is null or v_campaign.budget_per_winner <= 0 then raise exception 'no_budget_set'; end if;

  v_advance := round(v_campaign.budget_per_winner * coalesce(v_campaign.winner_count, 1) * 0.5);

  select id, receipt_number into v_transaction_id, v_receipt_number
  from public.brand_wallet_transactions
  where campaign_id = p_campaign_id and type = 'advance';

  if found then
    select balance into v_wallet_balance from public.brand_wallets where id = p_brand_id;
    return query select v_transaction_id, v_receipt_number, v_wallet_balance, v_advance;
    return;
  end if;

  if v_campaign.status <> 'draft' then raise exception 'campaign_already_launched'; end if;

  select balance into v_wallet_balance from public.brand_wallets where id = p_brand_id for update;
  if v_wallet_balance is null or v_wallet_balance < v_advance then
    raise exception 'insufficient_balance';
  end if;

  update public.brand_wallets
    set balance = balance - v_advance, total_spent = total_spent + v_advance, updated_at = now()
    where id = p_brand_id;

  insert into public.brand_wallet_transactions (brand_id, type, campaign_id, wallet_delta)
    values (p_brand_id, 'advance', p_campaign_id, -v_advance)
    returning id, receipt_number into v_transaction_id, v_receipt_number;

  update public.campaigns set status = 'published', updated_at = now() where id = p_campaign_id;

  select balance into v_wallet_balance from public.brand_wallets where id = p_brand_id;

  return query select v_transaction_id, v_receipt_number, v_wallet_balance, v_advance;
end;
$$;

revoke all on function public.pay_campaign_advance(uuid, uuid) from public, anon, authenticated;

create or replace function public.pay_campaign_final(
  p_brand_id uuid,
  p_application_id uuid
) returns table (transaction_id uuid, receipt_number bigint, new_balance numeric, final_amount numeric)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_application record;
  v_campaign record;
  v_submission record;
  v_final_amount numeric;
  v_wallet_balance numeric;
  v_transaction_id uuid;
  v_receipt_number bigint;
begin
  select * into v_application from public.campaign_applications where id = p_application_id for update;
  if not found then raise exception 'application_not_found'; end if;

  select * into v_campaign from public.campaigns where id = v_application.campaign_id;
  if not found then raise exception 'campaign_not_found'; end if;
  if v_campaign.brand_id <> p_brand_id then raise exception 'not_your_campaign'; end if;
  if v_campaign.budget_per_winner is null or v_campaign.budget_per_winner <= 0 then raise exception 'no_budget_set'; end if;

  v_final_amount := round(v_campaign.budget_per_winner * 0.5);

  select id, receipt_number into v_transaction_id, v_receipt_number
  from public.brand_wallet_transactions
  where application_id = p_application_id and type = 'final';

  if found then
    select balance into v_wallet_balance from public.brand_wallets where id = p_brand_id;
    return query select v_transaction_id, v_receipt_number, v_wallet_balance, v_final_amount;
    return;
  end if;

  select * into v_submission from public.campaign_submissions where application_id = p_application_id;
  if not found then raise exception 'no_submission'; end if;
  if v_submission.status <> 'approved' then raise exception 'submission_not_approved'; end if;

  if exists (select 1 from public.campaign_unlocks where application_id = p_application_id) then
    raise exception 'already_unlocked';
  end if;

  select balance into v_wallet_balance from public.brand_wallets where id = p_brand_id for update;
  if v_wallet_balance is null or v_wallet_balance < v_final_amount then
    raise exception 'insufficient_balance';
  end if;

  update public.brand_wallets
    set balance = balance - v_final_amount, total_spent = total_spent + v_final_amount, updated_at = now()
    where id = p_brand_id;

  insert into public.brand_wallet_transactions (brand_id, type, campaign_id, application_id, wallet_delta)
    values (p_brand_id, 'final', v_campaign.id, p_application_id, -v_final_amount)
    returning id, receipt_number into v_transaction_id, v_receipt_number;

  insert into public.campaign_unlocks (application_id, campaign_id, brand_id, creator_id, amount_paid, unlocked_at)
    values (p_application_id, v_campaign.id, p_brand_id, v_application.creator_id, round(v_campaign.budget_per_winner)::integer, now())
  on conflict (application_id) do nothing;

  insert into public.earnings (mentor_id, amount, source, status, notes)
    values (
      v_application.creator_id, v_campaign.budget_per_winner, 'campaign_win', 'completed',
      format('Campaign video unlock by brand %s (wallet, 50%% advance + 50%% final)', p_brand_id)
    );

  perform public.increment_mentor_wallet(v_application.creator_id, v_campaign.budget_per_winner);

  select balance into v_wallet_balance from public.brand_wallets where id = p_brand_id;

  return query select v_transaction_id, v_receipt_number, v_wallet_balance, v_final_amount;
end;
$$;

revoke all on function public.pay_campaign_final(uuid, uuid) from public, anon, authenticated;
