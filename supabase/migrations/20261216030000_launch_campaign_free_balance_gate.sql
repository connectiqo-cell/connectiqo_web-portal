-- Campaign launch no longer collects (or needs) a 50% advance payment.
-- Launching a campaign is now free and instant — but it's still gated on
-- the brand's wallet having enough balance to cover every winner in full
-- (budget_per_winner * winner_count), so a brand can never launch a
-- campaign it won't be able to pay out. Nothing is deducted at launch;
-- the full amount per winner is still charged individually at each video
-- unlock (pay_campaign_final already charges the full amount whenever no
-- 'advance' transaction exists for the campaign — and after this change
-- none ever will, for campaigns launched going forward).
create or replace function public.launch_campaign_free(
  p_brand_id uuid,
  p_campaign_id uuid
) returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_campaign record;
  v_wallet_balance numeric;
  v_required numeric;
begin
  select * into v_campaign from public.campaigns where id = p_campaign_id for update;
  if not found then raise exception 'campaign_not_found'; end if;
  if v_campaign.brand_id <> p_brand_id then raise exception 'not_your_campaign'; end if;
  if v_campaign.budget_per_winner is null or v_campaign.budget_per_winner <= 0 then raise exception 'no_budget_set'; end if;

  if v_campaign.status = 'published' then return; end if; -- idempotent no-op

  if v_campaign.status <> 'draft' then raise exception 'campaign_already_launched'; end if;

  v_required := round(v_campaign.budget_per_winner * coalesce(v_campaign.winner_count, 1));

  select balance into v_wallet_balance from public.brand_wallets where id = p_brand_id;
  if v_wallet_balance is null or v_wallet_balance < v_required then
    raise exception 'insufficient_balance';
  end if;

  update public.campaigns set status = 'published', updated_at = now() where id = p_campaign_id;
end;
$$;

revoke all on function public.launch_campaign_free(uuid, uuid) from public, anon, authenticated;

-- Superseded by launch_campaign_free — campaign launch no longer deducts
-- an advance from the wallet, it only checks the balance is enough.
drop function if exists public.pay_campaign_advance(uuid, uuid);
