alter table public.critique_booking_state
  add column if not exists live_enabled boolean not null default false,
  add column if not exists start_date date;

update public.critique_booking_state
  set live_enabled = false
  where id = 1;
