/** Transactional critique follow-up mail. Never throws to the critique runner. */

const { emailLinkUrl } = require('./email-link');
const { ensureEmailThumb } = require('./storage');
const { isHarnessEmail, isSmtpE2eEmail } = require('./demo-otp');
const { isPlaywrightTestMember } = require('./critique-admin');
const { inviteByMember, decorateInvite, isConvertedInvite, ukDate } = require('./demo-invite');
const { allowanceFromCredits } = require('./credits');
const {
  esc, wrapHtml, bulletproofBtn, labelBlock, thumbImg, REPLY_TO, CRITIQUE_FROM, ACCENT
} = require('./email-chrome');

const AREA_LABEL = {
  purpose_feeling: 'Purpose & feeling',
  attention_structure: 'Attention & structure',
  relationships: 'Relationships',
  review_refinement: 'Review & refinement'
};
const STATUS_LABEL = {
  strength: 'Strength',
  fine: 'Strength',
  main_issue: 'Main issue',
  room_to_improve: 'Room to improve'
};
const STATUS_COLOR = {
  strength: '#1f8a4c',
  fine: '#1f8a4c',
  main_issue: '#c0392b',
  room_to_improve: '#b45309'
};

function skipFollowup(memberId, email, source) {
  if (source && source !== 'member') return true;
  if (isPlaywrightTestMember(memberId)) return true;
  if (isHarnessEmail(email) || isSmtpE2eEmail(email)) return true;
  const admins = (process.env.ADMIN_EMAILS || 'info@alanranger.com,marketing@alanranger.com')
    .split(',').map((e) => e.trim().toLowerCase());
  if (admins.includes(String(email || '').toLowerCase())) return true;
  return false;
}

function areaName(json) {
  const ja = (json && json.judgement_areas) || {};
  const hit = Object.keys(AREA_LABEL).find((k) => ja[k] && ja[k].status === 'main_issue');
  return hit ? AREA_LABEL[hit] : '';
}

function editsList(json) {
  const raw = Array.isArray(json && json.edits) ? json.edits : [];
  return raw.map((e) => String(e || '').trim()).filter(Boolean).slice(0, 4);
}

function areaCell(k, json) {
  const st = (json.judgement_areas && json.judgement_areas[k] && json.judgement_areas[k].status) || 'fine';
  const color = STATUS_COLOR[st] || '#111111';
  return `<td class="ar-stack" width="50%" valign="top" style="padding:4px;width:50%;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #e3e5e8;">
<tr><td style="padding:8px 10px;font-family:Arial,Helvetica,sans-serif;font-size:14px;font-weight:bold;color:#111111;">${esc(AREA_LABEL[k])}</td></tr>
<tr><td style="padding:0 10px 8px;font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.4;color:${color};">${esc(STATUS_LABEL[st] || st)}</td></tr>
</table></td>`;
}

function buildFirstHtml(model) {
  const edits = model.edits.map((text, i) => {
    const win = i === 0
      ? ' <b style="font-size:13px;color:#8a5a1c;">(biggest win)</b>'
      : '';
    return `<li style="margin:0 0 8px;line-height:1.4;">${esc(text)}${win}</li>`;
  }).join('');
  const keys = Object.keys(AREA_LABEL);
  const inner = `
<h1 style="margin:0 0 6px;font-size:24px;line-height:1.2;color:#111111;">Your critique: ${esc(model.title)}</h1>
<p style="margin:0 0 14px;font-size:16px;line-height:1.5;color:#5a6066;">Critiqued ${esc(model.date)} · keep this email to come back to</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 14px;"><tr><td>${thumbImg(model.thumbUrl, 'Your photograph')}</td></tr></table>
${labelBlock('Judged against your intention', model.intention || '—', '#6a7076')}
${labelBlock(`Main issue${model.area ? ` · ${model.area}` : ''}`, model.mainIssue, ACCENT)}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 6px;"><tr><td style="font-family:Arial,Helvetica,sans-serif;font-size:16px;font-weight:bold;padding:0 0 6px;">Try these, in order</td></tr></table>
<ol style="margin:0 0 14px;padding-left:20px;font-size:16px;line-height:1.5;">${edits}</ol>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 16px;">
<tr>${areaCell(keys[0], model.json)}${areaCell(keys[1], model.json)}</tr>
<tr>${areaCell(keys[2], model.json)}${areaCell(keys[3], model.json)}</tr>
</table>
${model.reeditHref ? bulletproofBtn(model.reeditHref, 'Upload my re-edit', true) : ''}
${bulletproofBtn(model.resultHref, 'Open the full critique', false)}
<p style="margin:6px 0 14px;font-size:13px;line-height:1.5;color:#5a6066;">${esc(model.counters)}</p>
${model.packMoreHtml || ''}`;
  return wrapHtml(model.subject, inner);
}

function buildReeditHtml(model) {
  const still = (model.still || []).map((t) => `<li style="margin:0 0 8px;line-height:1.5;">${esc(t)}</li>`).join('');
  const inner = `
<h1 style="margin:0 0 6px;font-size:24px;line-height:1.2;color:#111111;">Your re-edit: what changed</h1>
<p style="margin:0 0 14px;font-size:16px;line-height:1.5;color:#5a6066;">${esc(model.title)} · re-edit critiqued ${esc(model.date)}</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 14px;"><tr>
<td class="ar-stack" width="50%" valign="top" style="padding:0 8px 8px 0;width:50%;">${thumbImg(model.parentThumbUrl, 'Before', 340)}</td>
<td class="ar-stack" width="50%" valign="top" style="padding:0 0 8px 8px;width:50%;">${thumbImg(model.thumbUrl, 'After', 340)}</td>
</tr></table>
${labelBlock('What improved', model.improved, '#1f8a4c')}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 6px;"><tr><td style="font-family:Arial,Helvetica,sans-serif;font-size:16px;font-weight:bold;padding:0 0 6px;">Still worth trying</td></tr></table>
<ol style="margin:0 0 14px;padding-left:20px;font-size:16px;line-height:1.5;">${still || '<li>Nothing major still holding.</li>'}</ol>
${bulletproofBtn(model.resultHref, 'Open the full comparison', false)}
${model.anotherHref ? bulletproofBtn(model.anotherHref, 'Critique another photo', true) : ''}
<p style="margin:6px 0 14px;font-size:13px;line-height:1.5;color:#5a6066;">${esc(model.counters)}</p>
${model.packMoreHtml || ''}`;
  return wrapHtml(model.subject, inner);
}

function packMoreHtml(href) {
  if (!href) return '';
  return `<p style="margin:0 0 14px;font-size:13px;line-height:1.5;color:#5a6066;">Want more critiques? <a href="${esc(href)}" style="color:#E57200;">Buy a pack</a></p>`;
}

function packMoreText(href) {
  return href ? `Want more critiques? Buy a pack: ${href}` : '';
}

function firstText(model) {
  const edits = model.edits.map((t, i) => `${i + 1}. ${t}${i === 0 ? ' (biggest win)' : ''}`).join('\n');
  const lines = [
    `Your critique: ${model.title}`,
    `Critiqued ${model.date}`,
    `Judged against your intention: ${model.intention || '—'}`,
    `Main issue${model.area ? ` · ${model.area}` : ''}: ${model.mainIssue}`,
    'Try these, in order:',
    edits,
    model.reeditHref ? `Upload my re-edit: ${model.reeditHref}` : '',
    `Open the full critique: ${model.resultHref}`,
    model.counters,
    model.packMoreText || '',
    "Reply to this email if you'd like to talk it through with Alan."
  ];
  return lines.filter(Boolean).join('\n\n');
}

function reeditText(model) {
  return [
    `Your re-edit: what changed — ${model.title}`,
    `What improved: ${model.improved}`,
    `Still worth trying:\n${(model.still || []).map((t, i) => `${i + 1}. ${t}`).join('\n') || 'Nothing major still holding.'}`,
    `Open the full comparison: ${model.resultHref}`,
    model.anotherHref ? `Critique another photo: ${model.anotherHref}` : '',
    model.counters,
    model.packMoreText || '',
    "Reply to this email if you'd like to talk it through with Alan."
  ].filter(Boolean).join('\n\n');
}

async function thumbUrl(sb, critiqueId) {
  try {
    return await ensureEmailThumb(sb, critiqueId);
  } catch (_e) {
    return null;
  }
}

async function photoReeditLeft(sb, invite, parentId) {
  const { count } = await sb.from('critiques').select('id', { count: 'exact', head: true })
    .eq('member_id', invite.member_id).eq('parent_critique_id', parentId).neq('status', 'failed');
  return Math.max(0, Number(invite.re_edits_per_photo) - (count || 0));
}

function signedHref(row, email, invite, dest) {
  const parentId = row.parent_critique_id || row.id;
  const critiqueId = dest === 'home' ? null : (dest === 'reedit' ? parentId : row.id);
  return emailLinkUrl({
    memberId: row.member_id,
    email,
    dest,
    critiqueId,
    inviteToken: invite && invite.token
  });
}

async function sendCritiqueFollowup(sb, critiqueId, { force } = {}) {
  try {
    const { data: row } = await sb.from('critiques').select('*').eq('id', critiqueId).maybeSingle();
    if (!row || row.status !== 'complete') return { skipped: true };
    if (row.followup_sent_at && !force) return { skipped: true };
    const invite = await inviteByMember(sb, row.member_id).catch(() => null);
    let email = invite && invite.email;
    if (!email) {
      const { data: acct } = await sb.from('credit_accounts').select('email').eq('memberstack_id', row.member_id).maybeSingle();
      email = acct && acct.email;
    }
    if (skipFollowup(row.member_id, email, row.source)) return { skipped: true };
    if (!email) return { skipped: true };

    const json = row.critique || {};
    const title = String(json.title || row.upload_filename || 'Your photograph').trim();
    const date = ukDate(row.created_at || new Date().toISOString());
    const isReedit = !!row.parent_critique_id;
    const thumb = await thumbUrl(sb, row.id);
    let counters = '';
    let reeditHref = '';
    let anotherHref = '';
    let packMoreHref = '';
    if (invite && !isConvertedInvite(invite)) {
      const d = await decorateInvite(sb, invite);
      const parentId = isReedit ? row.parent_critique_id : row.id;
      const left = await photoReeditLeft(sb, invite, parentId);
      const until = d.expires_label || ukDate(invite.access_expires_at);
      counters = isReedit
        ? `${left ? `${left} re-edit${left === 1 ? '' : 's'} left for this photo` : 'No re-edits left for this photo'} · until ${until}`
        : `${left} re-edit${left === 1 ? '' : 's'} left for this photo · until ${until}`;
      if (!isReedit && left > 0) reeditHref = signedHref(row, email, invite, 'reedit');
      if (isReedit && d.photos_left > 0) anotherHref = signedHref(row, email, invite, 'home');
      if (isReedit && d.photos_left <= 0) counters = `No critiques left · stay readable until ${until}`;
      if (d.photos_left <= 0) {
        packMoreHref = emailLinkUrl({
          memberId: invite.member_id,
          email,
          dest: 'packs',
          inviteToken: invite.token
        });
      }
    } else {
      const a = await allowanceFromCredits(sb, row.member_id, { email });
      const left = Number(a.left);
      counters = `${Number.isFinite(left) ? left : '—'} critique${left === 1 ? '' : 's'} left`;
      if (!isReedit && left > 0) reeditHref = signedHref(row, email, invite, 'reedit');
      if (isReedit && left > 0) anotherHref = signedHref(row, email, invite, 'home');
      if (left <= 0) {
        packMoreHref = emailLinkUrl({
          memberId: row.member_id,
          email,
          dest: 'packs',
          inviteToken: invite && invite.token
        });
      }
    }
    const resultHref = signedHref(row, email, invite, 'result');

    const { sendLifecycleMail } = require('../sendLifecycleMail');
    let subject;
    let html;
    let text;
    if (!isReedit) {
      subject = `Your critique: ${title}`;
      const model = {
        subject, title, date, intention: row.intention, json,
        area: areaName(json),
        mainIssue: String(json.step4 && (json.step4.headline || json.step4.body) || 'See the full critique').trim(),
        edits: editsList(json),
        thumbUrl: thumb, resultHref, reeditHref, counters,
        packMoreHtml: packMoreHtml(packMoreHref),
        packMoreText: packMoreText(packMoreHref)
      };
      html = buildFirstHtml(model);
      text = firstText(model);
    } else {
      subject = 'Your re-edit: what changed';
      const cmp = json.comparison || {};
      const improved = Array.isArray(cmp.improved) ? cmp.improved.join(' ') : String(cmp.improved || cmp.since_last || 'See the full comparison');
      const still = Array.isArray(cmp.still_holding) ? cmp.still_holding : editsList(json).slice(1);
      const parentThumb = await thumbUrl(sb, row.parent_critique_id);
      const model = {
        subject, title, date, improved, still, thumbUrl: thumb, parentThumbUrl: parentThumb,
        resultHref, anotherHref, counters,
        packMoreHtml: packMoreHtml(packMoreHref),
        packMoreText: packMoreText(packMoreHref)
      };
      html = buildReeditHtml(model);
      text = reeditText(model);
    }
    const mail = await sendLifecycleMail({
      to: email,
      subject,
      html,
      text,
      replyTo: REPLY_TO,
      from: `"Alan Ranger Photography" <${CRITIQUE_FROM}>`,
      bcc: [],
      confirmMailbox: false
    });
    let patch = sb.from('critiques').update({
      followup_sent_at: new Date().toISOString(),
      followup_message_id: mail.messageId || null
    }).eq('id', row.id);
    if (!force) patch = patch.is('followup_sent_at', null);
    await patch;
    console.log('[critique-followup]', JSON.stringify({
      critique_id: row.id, ok: true, message_id: mail.messageId || null, reedit: isReedit
    }));
    return {
      ok: true,
      messageId: mail.messageId,
      subject,
      html,
      reeditHref: reeditHref || null,
      anotherHref: anotherHref || null,
      resultHref
    };
  } catch (e) {
    console.error('[critique-followup]', JSON.stringify({ critique_id: critiqueId, ok: false, error: String(e.message || e).slice(0, 240) }));
    return { ok: false, error: e.message };
  }
}

module.exports = {
  skipFollowup,
  buildFirstHtml,
  buildReeditHtml,
  firstText,
  sendCritiqueFollowup
};
