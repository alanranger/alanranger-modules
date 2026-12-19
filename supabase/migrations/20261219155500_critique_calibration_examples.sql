-- Q1555: calibration-examples store + live checklist flag on criteria versions.
create table if not exists public.critique_calibration_examples (
  id uuid primary key default gen_random_uuid(),
  critique_id uuid not null references public.critiques(id),
  working_jpeg_sha1 text not null,
  main_issue text not null,
  checklist_code text not null,
  score smallint not null default 3,
  approved_by text,
  added_at timestamptz not null default now(),
  active boolean not null default true
);

create unique index if not exists critique_calibration_examples_sha1_active
  on public.critique_calibration_examples (working_jpeg_sha1)
  where active;

alter table public.critique_calibration_examples enable row level security;

alter table public.critique_criteria_versions
  add column if not exists main_issue_checklist boolean not null default false;
