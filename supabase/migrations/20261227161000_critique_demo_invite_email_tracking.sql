alter table public.critique_demo_invites
  add column if not exists invite_sent_at timestamptz,
  add column if not exists invite_send_count integer not null default 0,
  add column if not exists invite_last_message_id text,
  add column if not exists invite_last_error text;
