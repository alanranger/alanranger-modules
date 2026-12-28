const { getSupabase } = require('../../lib/photo-critique/supabase');
const {
  requireVerifiedAdmin,
  setCors,
  corsAllowed,
  readBody
} = require('../../lib/photo-critique/member-auth');
const {
  createInvite,
  sendInviteEmail,
  listInvites,
  addPhoto,
  addDays,
  revokeInvite,
  purgeInviteFully
} = require('../../lib/photo-critique/demo-invite');
const {
  bookingStats,
  listUnclassified,
  runReminders,
  getBookingState,
  previewFromStart,
  enableLive,
  sendOneLive,
  saveDecision,
  resetDecisions,
  sendApproved,
  setAutomaticSending,
  dryRunAutomaticPoll
} = require('../../lib/photo-critique/booking-thankyou');

module.exports = async (req, res) => {
  res.setHeader('x-ar-route', 'api/photo-critique/demo-admin.js');
  setCors(req, res);
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.headers.origin && !corsAllowed(req, res)) {
    return res.status(403).json({ error: 'Origin not allowed' });
  }
  const auth = await requireVerifiedAdmin(req);
  if (!auth.ok) return res.status(auth.status || 401).json({ error: auth.error || 'Not authenticated' });
  const sb = getSupabase();
  if (!sb) return res.status(500).json({ error: 'Supabase not configured' });

  try {
    if (req.method === 'GET') {
      const invites = await listInvites(sb);
      const [booking_stats, unclassified, booking_state] = await Promise.all([
        bookingStats(sb),
        listUnclassified(sb),
        getBookingState(sb)
      ]);
      return res.status(200).json({ invites, booking_stats, unclassified, booking_state });
    }
    if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
    const body = readBody(req);
    const action = String(body.action || 'create');
    if (action === 'create') {
      const out = await createInvite(sb, body, auth.email);
      return res.status(200).json(out);
    }
    if (action === 'add_photo') {
      const invite = await addPhoto(sb, body.invite_id);
      return res.status(200).json({ invite });
    }
    if (action === 'add_days') {
      const invite = await addDays(sb, body.invite_id, 7);
      return res.status(200).json({ invite });
    }
    if (action === 'revoke') {
      const invite = await revokeInvite(sb, body.invite_id);
      return res.status(200).json({ invite });
    }
    if (action === 'send_invite_email') {
      const invite = await sendInviteEmail(sb, body.invite_id);
      return res.status(200).json({ invite });
    }
    if (action === 'purge') {
      const result = await purgeInviteFully(sb, body.invite_id);
      return res.status(200).json(result);
    }
    if (action === 'booking_reminder') {
      const out = await runReminders(sb, { forceId: body.invite_id, ignoreHour: true });
      return res.status(200).json(out);
    }
    if (action === 'booking_preview') {
      const out = await previewFromStart(sb, body.start_date);
      return res.status(200).json(out);
    }
    if (action === 'booking_go_live') {
      const state = await enableLive(sb, body.start_date);
      return res.status(200).json({ ok: true, booking_state: state });
    }
    if (action === 'booking_send_one') {
      const out = await sendOneLive(sb, body.order_id);
      return res.status(200).json(out);
    }
    if (action === 'booking_decide') {
      const out = await saveDecision(sb, body.order_id, body.decision || '');
      return res.status(200).json(out);
    }
    if (action === 'booking_reset_decisions') {
      const out = await resetDecisions(sb);
      return res.status(200).json(out);
    }
    if (action === 'booking_send_approved') {
      const out = await sendApproved(sb, body.order_ids || []);
      return res.status(200).json(out);
    }
    if (action === 'booking_set_automatic') {
      const state = await setAutomaticSending(sb, Boolean(body.enabled));
      return res.status(200).json({ ok: true, booking_state: state });
    }
    if (action === 'booking_dry_run_automatic') {
      const out = await dryRunAutomaticPoll(sb);
      return res.status(200).json(out);
    }
    return res.status(400).json({ error: 'Unknown action' });
  } catch (e) {
    return res.status(400).json({ error: e.message });
  }
};
