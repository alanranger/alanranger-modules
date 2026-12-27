/** Permanent test pair for critique email proofs. Never wipe. */

const fs = require('fs');
const path = require('path');
const { createInvite, completeInviteSignIn, EMAIL_PROOF_EMAIL, memberIdFor } = require('./demo-invite');
const { mockCritique } = require('./schema');
const { ensureEmailThumb } = require('./storage');

const FIXTURE = path.join(__dirname, '../../tests/fixtures/sample.jpg');

async function ensureSourceThumb(sb, critiqueId) {
  const { data } = await sb.from('critique_images')
    .select('id').eq('critique_id', critiqueId).eq('kind', 'thumb').maybeSingle();
  if (data) return;
  const buf = fs.readFileSync(FIXTURE);
  const storage_path = `${critiqueId}/thumb.jpg`;
  await sb.storage.from('critique-thumbs').upload(storage_path, buf, {
    contentType: 'image/jpeg', upsert: true
  });
  await sb.from('critique_images').insert({
    critique_id: critiqueId, kind: 'thumb', bucket: 'critique-thumbs', storage_path
  });
}

async function ensureEmailProofPair(sb) {
  let { data: invite } = await sb.from('critique_demo_invites')
    .select('*').eq('email', EMAIL_PROOF_EMAIL).maybeSingle();
  if (!invite) {
    const created = await createInvite(sb, {
      name: 'Email proof',
      email: EMAIL_PROOF_EMAIL,
      photos: 3,
      re_edits_per_photo: 2,
      access_days: 30
    }, 'email-proof');
    invite = created.invite;
  }
  const signed = await completeInviteSignIn(sb, invite);
  const memberId = signed.memberId || memberIdFor(invite.id);
  const { data: rows } = await sb.from('critiques')
    .select('id, parent_critique_id, status')
    .eq('member_id', memberId)
    .eq('status', 'complete');
  let original = (rows || []).find((r) => !r.parent_critique_id);
  let reedit = (rows || []).find((r) => r.parent_critique_id);
  if (!original) {
    const json1 = mockCritique({ intention: 'the quiet of early light', genre: 'Landscape', route: 'A' });
    const ins = await sb.from('critiques').insert({
      member_id: memberId,
      source: 'member',
      status: 'complete',
      intention: 'the quiet of early light',
      genre: 'Landscape',
      critique: json1
    }).select('id').single();
    if (ins.error) throw new Error(ins.error.message);
    original = ins.data;
  }
  if (!reedit) {
    const json2 = {
      ...mockCritique({ intention: 'the quiet of early light', genre: 'Landscape', route: 'A' }),
      comparison: {
        improved: ['The brightest distraction is less dominant than before.'],
        still_holding: ['The subject could still carry a touch more separation.']
      }
    };
    const ins = await sb.from('critiques').insert({
      member_id: memberId,
      source: 'member',
      status: 'complete',
      intention: 'the quiet of early light',
      genre: 'Landscape',
      parent_critique_id: original.id,
      critique: json2
    }).select('id').single();
    if (ins.error) throw new Error(ins.error.message);
    reedit = ins.data;
  }
  await ensureSourceThumb(sb, original.id);
  await ensureSourceThumb(sb, reedit.id);
  const originalThumb = await ensureEmailThumb(sb, original.id);
  const reeditThumb = await ensureEmailThumb(sb, reedit.id);
  return {
    invite: signed.invite,
    memberId,
    originalId: original.id,
    reeditId: reedit.id,
    originalThumb,
    reeditThumb
  };
}

module.exports = { ensureEmailProofPair };
