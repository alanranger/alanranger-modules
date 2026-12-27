alter table public.critique_demo_invites
  add column if not exists otp_last_sent_at timestamptz,
  add column if not exists otp_hour_started_at timestamptz,
  add column if not exists otp_sends_in_hour integer not null default 0,
  add column if not exists otp_last_message_id text;

comment on column public.critique_demo_invites.otp_last_sent_at is
  'Last demo OTP send (for 60s resend cooldown).';
comment on column public.critique_demo_invites.otp_sends_in_hour is
  'OTP sends in the current hour window (max 5).';
