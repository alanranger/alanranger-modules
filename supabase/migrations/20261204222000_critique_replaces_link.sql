alter table public.critiques
  add column if not exists replaces_critique_id uuid null references public.critiques(id) on delete set null;

update public.critiques
set replaces_critique_id = parent_critique_id,
    parent_critique_id = null
where id in (
  'eef7cdf9-bd82-49aa-b75d-039496984c55',
  '8c86feab-6f0c-4b51-b389-1860a5784aa1'
)
and parent_critique_id is not null
and replaces_critique_id is null;
