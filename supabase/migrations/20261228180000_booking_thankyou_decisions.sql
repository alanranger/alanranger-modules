create table if not exists public.critique_booking_decisions (
  order_id text primary key,
  decision text not null check (decision in ('approved', 'ignored')),
  updated_at timestamptz not null default now()
);

alter table public.critique_booking_state
  add column if not exists approval_required boolean not null default true;

update public.critique_booking_state
  set approval_required = true
  where id = 1;
