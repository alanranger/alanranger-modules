-- Permanent API spend log + Anthropic top-up receipts (admin Credits page).

create table if not exists api_spend_log (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  critique_id text,
  memberstack_id text,
  is_test boolean not null default false,
  call_kind text not null default 'critique',
  model text,
  input_tokens integer not null default 0,
  output_tokens integer not null default 0,
  cost_usd numeric(12, 6) not null default 0,
  cost_gbp numeric(12, 4) not null default 0,
  usd_to_gbp_rate numeric(8, 4) not null default 0.79
);

create index if not exists api_spend_log_created_at_idx on api_spend_log (created_at);
create index if not exists api_spend_log_critique_id_idx on api_spend_log (critique_id);
create index if not exists api_spend_log_is_test_idx on api_spend_log (is_test);

create table if not exists api_topups (
  id uuid primary key default gen_random_uuid(),
  paid_on date not null,
  receipt_no text not null,
  credit_usd numeric(12, 2) not null,
  vat_usd numeric(12, 2) not null default 0,
  total_usd numeric(12, 2) not null,
  note text,
  created_at timestamptz not null default now()
);

create unique index if not exists api_topups_receipt_no_uidx on api_topups (receipt_no);

insert into api_topups (paid_on, receipt_no, credit_usd, vat_usd, total_usd, note)
values
  ('2026-12-03', '2412-3673-6839', 20.00, 4.00, 24.00, 'Anthropic one-time credit purchase'),
  ('2026-12-05', '2563-7810-0615', 100.00, 20.00, 120.00, 'Anthropic one-time credit purchase'),
  ('2026-12-07', '2162-5127-6751', 100.00, 20.00, 120.00, 'Anthropic one-time credit purchase')
on conflict (receipt_no) do nothing;

insert into api_spend_log (
  created_at,
  critique_id,
  memberstack_id,
  is_test,
  call_kind,
  model,
  input_tokens,
  output_tokens,
  cost_usd,
  cost_gbp,
  usd_to_gbp_rate
)
select
  c.created_at,
  c.id::text,
  c.member_id,
  (c.source = 'test_batch'),
  case when c.parent_critique_id is not null then 'reedit' else 'critique' end,
  c.model,
  coalesce(c.tokens_in, 0),
  coalesce(c.tokens_out, 0),
  round((coalesce(c.cost_pence, 0) / 100.0 / 0.79)::numeric, 6),
  round((coalesce(c.cost_pence, 0) / 100.0)::numeric, 4),
  0.79
from critiques c
where coalesce(c.cost_pence, 0) > 0
  and not exists (
    select 1 from api_spend_log l where l.critique_id = c.id::text
  );