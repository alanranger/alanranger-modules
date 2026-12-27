alter table public.critiques
  add column if not exists followup_sent_at timestamptz,
  add column if not exists followup_message_id text;
