-- Campaigns published before the wallet system existed never had a launch
-- advance paid for them. pay_campaign_final previously always charged only
-- 50% of budget_per_winner, assuming the other half was already collected
-- as an advance — for those pre-existing campaigns that assumption is false,
-- so it was silently undercharging the brand by half. Now it checks whether
-- an 'advance' transaction exists for the campaign first: if not, it
-- charges the full budget_per_winner (same total brand cost as the old
-- per-unlock Razorpay flow, just paid from wallet instead).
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
  v_has_advance boolean;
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

  select exists (
    select 1 from public.brand_wallet_transactions
    where campaign_id = v_campaign.id and type = 'advance'
  ) into v_has_advance;

  v_final_amount := case when v_has_advance then round(v_campaign.budget_per_winner * 0.5)
                         else round(v_campaign.budget_per_winner) end;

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
      format(
        'Campaign video unlock by brand %s (wallet, %s)',
        p_brand_id,
        case when v_has_advance then '50%% advance + 50%% final' else 'no prior advance, full amount' end
      )
    );

  perform public.increment_mentor_wallet(v_application.creator_id, v_campaign.budget_per_winner);

  select balance into v_wallet_balance from public.brand_wallets where id = p_brand_id;

  return query select v_transaction_id, v_receipt_number, v_wallet_balance, v_final_amount;
end;
$$;

revoke all on function public.pay_campaign_final(uuid, uuid) from public, anon, authenticated;
