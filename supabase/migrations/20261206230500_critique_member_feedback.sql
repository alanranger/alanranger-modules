create table if not exists public.critique_member_feedback (
  id uuid primary key default gen_random_uuid(),
  critique_id uuid not null references public.critiques(id) on delete cascade,
  member_id text not null,
  point_marks jsonb not null default '[]'::jsonb,
  circles jsonb not null default '[]'::jsonb,
  usefulness text,
  note text,
  submitted_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  locked_at timestamptz,
  unique (critique_id, member_id),
  constraint critique_member_feedback_usefulness_chk
    check (usefulness is null or usefulness in ('very', 'quite', 'not_very'))
);

create index if not exists critique_member_feedback_critique_id_idx
  on public.critique_member_feedback (critique_id);

comment on table public.critique_member_feedback is
  'Member agree/not-right marks, missed-item circles, and usefulness. Separate from Alan''s critique_reviews.';

comment on column public.critique_member_feedback.point_marks is
  '[{key: step4:0|step2:i|technique:i, mark: agree|not_right, comment}]';

comment on column public.critique_member_feedback.circles is
  '[{n: A, x, y, rx, ry, label}] fraction coords 0-1, same format as admin annotations.';

alter table public.critique_member_feedback enable row level security;
