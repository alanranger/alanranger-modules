alter table public.credit_accounts
  add column if not exists is_demo_invite boolean not null default false;

create table if not exists public.critique_demo_invites (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  email text not null,
  token text not null unique,
  photos_allowed integer not null default 3,
  re_edits_per_photo integer not null default 1,
  access_days integer not null default 30,
  invite_expires_at timestamptz not null,
  access_expires_at timestamptz,
  accepted_at timestamptz,
  revoked_at timestamptz,
  account_id uuid references public.credit_accounts(id),
  member_id text,
  otp_hash text,
  otp_expires_at timestamptz,
  otp_attempts integer not null default 0,
  test_otp text,
  created_at timestamptz not null default now(),
  created_by text
);

create index if not exists critique_demo_invites_email_idx
  on public.critique_demo_invites (lower(email));
create index if not exists critique_demo_invites_member_idx
  on public.critique_demo_invites (member_id);

comment on table public.critique_demo_invites is
  'Invite-only photo critique demo. Never a Memberstack member or Stripe customer.';
comment on column public.credit_accounts.is_demo_invite is
  'True for invite-only demo accounts. Exclude from members, trials, sales and marketing.';

alter table public.credit_ledger drop constraint if exists credit_ledger_reason_check;
alter table public.credit_ledger add constraint credit_ledger_reason_check check (
  reason = any (array[
    'monthly_allowance'::text,
    'pack_purchase'::text,
    'admin_grant'::text,
    'promo'::text,
    'critique_used'::text,
    'refund'::text,
    'expiry'::text,
    'migration_align'::text,
    'demo_invite'::text
  ])
);
