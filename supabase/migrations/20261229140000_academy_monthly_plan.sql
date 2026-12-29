-- Monthly membership plan + go-live flag (default off).
-- Applied live 2026-12-29 via Academy MCP as academy_monthly_plan_20261229.

insert into public.credit_plans (
  plan_key, plan_kind, credits_per_month, credits, expiry_rule,
  can_buy_packs, can_use_packs, active, stripe_price_id
) values (
  'academy_monthly', 'monthly', 1, null, 'month_end',
  true, true, true, 'price_1Us0Hu4mPKLoo2btvqp0l6IL'
)
on conflict (plan_key) do update set
  plan_kind = excluded.plan_kind,
  credits_per_month = excluded.credits_per_month,
  expiry_rule = excluded.expiry_rule,
  can_buy_packs = excluded.can_buy_packs,
  can_use_packs = excluded.can_use_packs,
  active = excluded.active,
  stripe_price_id = excluded.stripe_price_id;

insert into public.academy_config (key, value_int, value_text, description, updated_at)
values (
  'monthly_offer_enabled',
  0,
  'false',
  'When true, trial/lapsed/new visitors see the £8.99 monthly plan. Annual members never see it. Default false until Alan turns it on.',
  now()
)
on conflict (key) do nothing;

create table if not exists public.academy_paid_history (
  id uuid primary key default gen_random_uuid(),
  member_id text not null,
  plan_type text not null check (plan_type in ('annual', 'monthly')),
  paid_start_at timestamptz not null,
  paid_end_at timestamptz,
  stripe_price_id text,
  stripe_event_id text,
  source text default 'stripe_webhook',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (member_id, paid_start_at, plan_type)
);

create index if not exists academy_paid_history_member_idx
  on public.academy_paid_history (member_id, paid_start_at desc);

create table if not exists public.academy_plan_alerts (
  id uuid primary key default gen_random_uuid(),
  member_id text not null,
  alert_type text not null,
  detail jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);

create index if not exists academy_plan_alerts_open_idx
  on public.academy_plan_alerts (created_at desc)
  where resolved_at is null;
