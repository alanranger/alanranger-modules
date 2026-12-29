-- One paid_history row per Stripe subscription (idempotent webhook writes).

alter table public.academy_paid_history
  add column if not exists stripe_subscription_id text;

drop index if exists public.academy_paid_history_subscription_unique;

create unique index academy_paid_history_subscription_unique
  on public.academy_paid_history (stripe_subscription_id);
