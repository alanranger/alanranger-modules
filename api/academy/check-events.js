// Temporary debug endpoint — verified member (own events) or admin only.
const { createClient } = require('@supabase/supabase-js');
const { setCorsHeaders, handlePreflight } = require('../exams/_cors');
const { requireVerifiedMember } = require('../../lib/photo-critique/member-auth');

module.exports = async function handler(req, res) {
  if (handlePreflight(req, res)) return;
  setCorsHeaders(res);

  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const auth = await requireVerifiedMember(req);
  if (!auth.ok) {
    return res.status(auth.status || 401).json({ error: auth.error || 'Not authenticated' });
  }

  // Identity from token only. Admins may pass ?memberId= for support; members cannot.
  let memberId = auth.memberId;
  if (auth.isAdmin && req.query.memberId) {
    memberId = String(req.query.memberId);
  }

  const supabase = createClient(
    process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY
  );

  const { data: events, error } = await supabase
    .from('academy_events')
    .select('*')
    .eq('member_id', memberId)
    .in('event_type', ['login', 'logout'])
    .order('created_at', { ascending: false });

  if (error) {
    return res.status(500).json({ error: error.message });
  }

  const logins = (events || []).filter((e) => e.event_type === 'login');
  const logouts = (events || []).filter((e) => e.event_type === 'logout');

  return res.status(200).json({
    member_id: memberId,
    total_logins: logins.length,
    total_logouts: logouts.length,
    last_login: logins.length > 0 ? logins[0].created_at : null,
    last_logout: logouts.length > 0 ? logouts[0].created_at : null,
    login_events: logins.map((e) => ({
      id: e.id,
      created_at: e.created_at,
      path: e.path
    })),
    logout_events: logouts.map((e) => ({
      id: e.id,
      created_at: e.created_at,
      path: e.path
    }))
  });
};
