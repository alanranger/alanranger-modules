-- Draft criteria versions + rules-test re-runs (Q1910).
-- status: draft | live | retired. retest_of links a rules_test row to its original.

alter table public.critique_criteria_versions
  add column if not exists status text;

update public.critique_criteria_versions
  set status = case when is_live then 'live' else coalesce(status, 'retired') end
  where status is null or (is_live = true and status is distinct from 'live');

update public.critique_criteria_versions
  set status = 'retired'
  where status is null;

alter table public.critique_criteria_versions
  alter column status set default 'retired';

alter table public.critique_criteria_versions
  alter column status set not null;

alter table public.critique_criteria_versions
  drop constraint if exists critique_criteria_versions_status_check;

alter table public.critique_criteria_versions
  add constraint critique_criteria_versions_status_check
  check (status in ('draft', 'live', 'retired'));

alter table public.critiques
  add column if not exists retest_of uuid references public.critiques(id) on delete set null;

create index if not exists critiques_retest_of_idx on public.critiques (retest_of);
create index if not exists critiques_source_idx on public.critiques (source);
create index if not exists critiques_rules_test_batch_idx on public.critiques (batch_id)
  where source = 'rules_test';
