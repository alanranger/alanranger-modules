alter table public.credit_accounts
  add column if not exists converted_from_demo_at timestamptz;

alter table public.critique_demo_invites
  add column if not exists converted_from_demo_at timestamptz;

comment on column public.credit_accounts.converted_from_demo_at is
  'Set when a demo invitee buys a critique pack. Account is no longer time-limited; pack credits last 12 months.';
comment on column public.critique_demo_invites.converted_from_demo_at is
  'Set when the invitee buys a pack. Skip demo expiry purge; sign-in stays email-code.';
