create table if not exists public.critique_shares (
  id uuid primary key default gen_random_uuid(),
  critique_id uuid not null references public.critiques(id) on delete cascade,
  token text not null,
  created_at timestamptz not null default now(),
  created_by text not null,
  revoked_at timestamptz,
  constraint critique_shares_token_uniq unique (token)
);

create index if not exists critique_shares_critique_id_idx
  on public.critique_shares (critique_id);

create index if not exists critique_shares_active_token_idx
  on public.critique_shares (token)
  where revoked_at is null;

comment on table public.critique_shares is
  'Admin-only read-only share links for completed critiques (unguessable token, revocable).';

alter table public.critique_shares enable row level security;