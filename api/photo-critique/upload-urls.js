const { getSupabase } = require('../../lib/photo-critique/supabase');
const { createUploadPlan } = require('../../lib/photo-critique/storage');
const { allowanceOf } = require('../../lib/photo-critique/allowance');
const {
  requireVerifiedMember,
  setCors,
  corsAllowed,
  readBody
} = require('../../lib/photo-critique/member-auth');
const { isDemoMemberId, assertCanUpload } = require('../../lib/photo-critique/demo-invite');

module.exports = async (req, res) => {
  res.setHeader('x-ar-route', 'api/photo-critique/upload-urls.js');
  setCors(req, res);
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.headers.origin && !corsAllowed(req, res)) {
    return res.status(403).json({ error: 'Origin not allowed' });
  }
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const sb = getSupabase();
  if (!sb) return res.status(500).json({ error: 'Supabase not configured' });

  const auth = await requireVerifiedMember(req);
  if (!auth.ok) return res.status(auth.status || 401).json({ error: auth.error || 'Not authenticated' });

  const body = readBody(req);
  const memberId = auth.memberId;
  let demo = null;
  if (isDemoMemberId(memberId)) {
    try {
      demo = await assertCanUpload(sb, memberId, { parentId: body.parent_critique_id || null });
    } catch (e) {
      const status = e.code === 'USED_UP' || e.code === 'REEDIT_CAP' ? 429 : 403;
      return res.status(status).json({ error: e.message, demo: e.invite || null, code: e.code });
    }
  }

  const allowance = await allowanceOf(sb, memberId, {
    unlimited: auth.isAdmin,
    email: auth.email || null,
    member: auth.member || null
  });
  if (!allowance.unlimited && allowance.left <= 0) {
    return res.status(429).json({
      error: isDemoMemberId(memberId)
        ? "You've used your demo"
        : `No critiques left this month. Your allowance resets on ${allowance.reset_label || 'the 1st'}.`,
      allowance
    });
  }

  const source = body.source === 'test_batch' ? 'test_batch' : 'member';
  if (source === 'test_batch' && !auth.isAdmin) {
    return res.status(403).json({ error: 'Admin only' });
  }

  const sourceWidth = Number(body.source_width) || null;
  const sourceHeight = Number(body.source_height) || null;
  const cropPx = Number(body.crop_px) || null;
  const rawName = String(body.upload_filename || '').replace(/^.*[\\/]/, '').trim();
  const upload_filename = rawName ? rawName.slice(0, 120) : null;
  const row = {
    member_id: memberId,
    source,
    batch_id: body.batch_id || null,
    route: body.intention ? 'A' : 'B',
    intention: body.intention || null,
    genre: body.genre || null,
    edited: body.edited === true,
    parent_critique_id: body.parent_critique_id || null,
    status: 'uploading',
    source_width: sourceWidth,
    source_height: sourceHeight,
    crop_px: cropPx,
    small_file: body.small_file === true || (cropPx != null && cropPx < 256),
    upload_filename
  };

  const { data: critique, error } = await sb.from('critiques').insert(row).select('*').single();
  if (error) return res.status(500).json({ error: error.message });

  try {
    const uploads = await createUploadPlan(sb, critique.id);
    return res.status(200).json({ critique_id: critique.id, uploads, allowance, demo });
  } catch (e) {
    await sb.from('critiques').update({ status: 'failed' }).eq('id', critique.id);
    return res.status(500).json({ error: e.message });
  }
};
