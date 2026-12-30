-- One source for Paid Academy members (annual + monthly). GEO and Academy read academy_paid_members_summary.
-- Internals: academy_internal_accounts (member IDs only).

create table if not exists public.academy_internal_accounts (
  member_id text primary key,
  reason text not null default 'internal',
  created_at timestamptz not null default now()
);

insert into public.academy_internal_accounts (member_id, reason) values
  ('mem_cmjyljfkm0hxg0sntegon6ghi', 'internal_test'),
  ('mem_cmlawp8jq09ka0sqe90ya793t', 'internal_staff'),
  ('mem_cmxg7qn7b1k9o0tntbikd3p2u', 'internal_staff')
on conflict (member_id) do nothing;

create or replace view public.academy_paid_members_current as
select
  m.member_id,
  m.plan_summary->>'plan_type' as plan_type
from public.ms_members_cache m
where upper(coalesce(m.plan_summary->>'status', '')) in ('ACTIVE', 'TRIALING')
  and m.plan_summary->>'plan_type' in ('annual', 'monthly')
  and not exists (
    select 1 from public.academy_internal_accounts i where i.member_id = m.member_id
  );

create or replace view public.academy_paid_members_summary as
select
  count(*) filter (where plan_type = 'annual')::int as annual,
  count(*) filter (where plan_type = 'monthly')::int as monthly,
  count(*)::int as paid_total,
  now() as as_of
from public.academy_paid_members_current;

grant select on public.academy_internal_accounts to service_role;
grant select on public.academy_paid_members_current to service_role;
grant select on public.academy_paid_members_summary to service_role;
