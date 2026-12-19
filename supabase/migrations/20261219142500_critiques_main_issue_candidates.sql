-- Q1425: store scored main-issue candidate families (test and live; live empty until switch).
alter table public.critiques
  add column if not exists main_issue_candidates jsonb;
