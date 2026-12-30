-- Paid Academy tile = live annual/monthly with plan_summary.is_paid true (excludes complimentary).

create or replace view public.academy_paid_members_current as
select
  m.member_id,
  m.plan_summary->>'plan_type' as plan_type
from public.ms_members_cache m
where upper(coalesce(m.plan_summary->>'status', '')) in ('ACTIVE', 'TRIALING')
  and m.plan_summary->>'plan_type' in ('annual', 'monthly')
  and coalesce((m.plan_summary->>'is_paid')::boolean, false) is true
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