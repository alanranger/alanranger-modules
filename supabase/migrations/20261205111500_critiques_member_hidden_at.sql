-- Soft-hide from member Previous critiques list only.
-- Does not refund credits or change critiqued_total / used_this_period.
alter table public.critiques
  add column if not exists member_hidden_at timestamptz null;

comment on column public.critiques.member_hidden_at is
  'When set, critique is hidden from the member Previous critiques list. Does not refund credits or change critiqued_total.';

create index if not exists critiques_member_list_idx
  on public.critiques (member_id, created_at desc)
  where member_hidden_at is null and source = 'member';
