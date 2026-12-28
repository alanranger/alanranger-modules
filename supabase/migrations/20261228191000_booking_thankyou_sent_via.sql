alter table public.critique_demo_invites
  add column if not exists booking_sent_via text;

update public.critique_demo_invites
  set booking_sent_via = 'manual'
  where source = 'booking_thank_you'
    and booking_sent_via is null;
