-- Approved proposals can be superseded by a later approved wording (Q0909).

alter table public.critique_rule_proposals
  add column if not exists superseded_by uuid references public.critique_rule_proposals(id) on delete set null;

create index if not exists critique_rule_proposals_superseded_by_idx
  on public.critique_rule_proposals (superseded_by)
  where superseded_by is not null;
