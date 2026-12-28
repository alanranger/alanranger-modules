alter table public.critique_demo_invites
  add column if not exists source text not null default 'manual',
  add column if not exists source_ref text,
  add column if not exists event_date date,
  add column if not exists event_ambiguous boolean not null default false,
  add column if not exists product_title text,
  add column if not exists reminder_sent_at timestamptz,
  add column if not exists refunded_at timestamptz;

create unique index if not exists critique_demo_invites_source_ref_uidx
  on public.critique_demo_invites (source, source_ref)
  where source_ref is not null;

create table if not exists public.critique_booking_unclassified (
  id uuid primary key default gen_random_uuid(),
  order_id text not null,
  order_number text,
  product_title text,
  product_url text,
  order_date date,
  reason text,
  created_at timestamptz not null default now()
);

create unique index if not exists critique_booking_unclassified_order_product_uidx
  on public.critique_booking_unclassified (order_id, coalesce(product_url, ''), coalesce(product_title, ''));

create table if not exists public.critique_booking_state (
  id int primary key default 1 check (id = 1),
  go_live_at timestamptz,
  last_poll_at timestamptz,
  last_error text
);
insert into public.critique_booking_state (id) values (1) on conflict (id) do nothing;
