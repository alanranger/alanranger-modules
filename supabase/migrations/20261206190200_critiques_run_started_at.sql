alter table public.critiques
  add column if not exists run_started_at timestamptz;

comment on column public.critiques.run_started_at is
  'Set when a /run or choose-intention claim starts. Stale if older than 10 minutes.';

update public.critiques
  set run_started_at = now()
  where status in ('measuring', 'critiquing')
    and run_started_at is null;
