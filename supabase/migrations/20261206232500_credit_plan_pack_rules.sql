-- Pack buy/use eligibility keyed by resolveMemberPlan().kind on membership rows.

alter table public.credit_plans
  add column if not exists plan_kind text,
  add column if not exists can_buy_packs boolean not null default false,
  add column if not exists can_use_packs boolean not null default false;

comment on column public.credit_plans.plan_kind is
  'Member plan kind for allowance rows (annual, trial, none, future plans). Pack rows leave null.';

insert into public.credit_plans (
  plan_key, credits_per_month, active, plan_kind, can_buy_packs, can_use_packs
) values
  ('academy_none', 0, true, 'none', false, false)
on conflict (plan_key) do update set
  plan_kind = excluded.plan_kind,
  can_buy_packs = excluded.can_buy_packs,
  can_use_packs = excluded.can_use_packs,
  active = true;

update public.credit_plans set
  plan_kind = 'annual',
  can_buy_packs = true,
  can_use_packs = true
where plan_key = 'academy_annual';

update public.credit_plans set
  plan_kind = 'trial',
  can_buy_packs = false,
  can_use_packs = false
where plan_key = 'academy_trial';

create unique index if not exists credit_plans_plan_kind_uniq
  on public.credit_plans (plan_kind)
  where plan_kind is not null;