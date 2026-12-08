-- Allow source=rules_test (draft criteria re-runs, Q1910).

alter table public.critiques drop constraint if exists critiques_source_check;

alter table public.critiques add constraint critiques_source_check
  check (source = any (array['member'::text, 'test_batch'::text, 'rules_test'::text]));
