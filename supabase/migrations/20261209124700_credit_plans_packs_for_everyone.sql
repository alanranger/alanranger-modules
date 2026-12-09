-- Anyone with a Memberstack account can buy and use critique packs.
-- Free allowance still differs by plan (annual 2/month, trial 1, none 0).

update public.credit_plans set
  can_buy_packs = true,
  can_use_packs = true
where plan_key = 'academy_trial';

update public.credit_plans set
  can_buy_packs = true
where plan_key = 'academy_none';
