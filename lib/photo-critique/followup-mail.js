/** Transactional critique follow-up mail. Never throws to the critique runner. */

const { appAbs, critiqueResultUrl, critiqueReeditUrl, critiqueDemoHomeUrl } = require('../site-urls');
const { WHITE_SRC, ALT } = require('../brand-logo');
const { signedReadUrl, THUMBS } = require('./storage');
const { isHarnessEmail, isSmtpE2eEmail } = require('./demo-otp');
const { isPlaywrightTestMember } = require('./critique-admin');
const { inviteByMember, decorateInvite, ukDate } = require('./demo-invite');
const { allowanceFromCredits } = require('./credits');

const REPLY_TO = 'info@alanranger.com';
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

function esc(value) {
  return String(value || '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
}

function skipFollowup(memberId, email, source) {
  if (source && source !== 'member') return true;
  if (isPlaywrightTestMember(memberId)) return true;
  if (isHarnessEmail(email) || isSmtpE2eEmail(email)) return true;
  const admins = (process.env.ADMIN_EMAILS || 'info@alanranger.com,marketing@alanranger.com')
    .split(',').map((e) => e.trim().toLowerCase());
  if (admins.includes(String(email || '').toLowerCase())) return true;
  return false;
}

function logoUrl() {
  return appAbs(WHITE_SRC);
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

function wrapHtml(title, inner) {
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width, initial-scale=1"/>
<title>${esc(title)}</title></head>
<body style="margin:0;padding:0;background:#f3f5f7;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f3f5f7;">
<tr><td align="center" style="padding:16px 8px;">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#ffffff;">
<tr><td style="background:#00a862;padding:18px 20px;text-align:center;">
<img src="${esc(logoUrl())}" width="150" alt="${esc(ALT)}" style="display:inline-block;max-width:150px;height:auto;"/>
</td></tr>
<tr><td style="padding:24px 24px 8px;font-family:Arial,Helvetica,sans-serif;color:#111;">${inner}</td></tr>
<tr><td style="border-top:1px solid #eceef0;padding:14px 24px 18px;font-family:Arial,Helvetica,sans-serif;font-size:12px;color:#6a7076;">
Reply to this email if you'd like to talk it through with Alan.
</td></tr>
</table></td></tr></table></body></html>`;
}

function btn(href, label, primary) {
  const bg = primary ? '#E57200' : '#ffffff';
  const color = primary ? '#ffffff' : '#111111';
  const border = primary ? '' : 'border:1.5px solid #111111;';
  return `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 8px;width:100%;">
<tr><td style="background:${bg};border-radius:10px;${border}">
<a href="${esc(href)}" style="display:block;padding:13px;font-family:Arial,Helvetica,sans-serif;font-size:16px;font-weight:bold;color:${color};text-decoration:none;text-align:center;">${esc(label)}</a>
</td></tr></table>
<p style="margin:0 0 12px;font-size:13px;"><a href="${esc(href)}" style="color:#E57200;">${esc(label)}</a></p>`;
}

function thumbImg(url, alt) {
  if (!url) return '';
  return `<img src="${esc(url)}" alt="${esc(alt)}" width="552" style="display:block;width:100%;max-width:552px;height:auto;border-radius:10px;margin:0 0 14px;"/>`;
}

function buildFirstHtml(model) {
  const edits = model.edits.map((text, i) => {
    const tag = i === 0 ? ' <span style="font-size:11px;font-weight:700;color:#8a5a1c;background:#fdebd5;border-radius:99px;padding:1px 7px;">biggest win</span>' : '';
    return `<li style="margin:0 0 6px;">${esc(text)}${tag}</li>`;
  }).join('');
  const areas = Object.keys(AREA_LABEL).map((k) => {
    const st = (model.json.judgement_areas && model.json.judgement_areas[k] && model.json.judgement_areas[k].status) || 'fine';
    const color = STATUS_COLOR[st] || '#111';
    return `<td width="50%" valign="top" style="padding:4px;width:50%;"><div style="border:1px solid #e3e5e8;border-radius:8px;padding:7px 9px;font-size:13px;"><b style="display:block;font-size:12px;">${esc(AREA_LABEL[k])}</b><span style="color:${color};">${esc(STATUS_LABEL[st] || st)}</span></div></td>`;
  });
  const areaRows = `<tr>${areas[0]}${areas[1]}</tr><tr>${areas[2]}${areas[3]}</tr>`;
  const inner = `
<h1 style="margin:0 0 6px;font-size:22px;line-height:1.2;">Your critique: ${esc(model.title)}</h1>
<p style="margin:0 0 14px;font-size:14px;color:#5a6066;">Critiqued ${esc(model.date)} · keep this email to come back to</p>
${thumbImg(model.thumbUrl, 'Your photograph')}
<div style="border:1px solid #e3e5e8;border-radius:10px;padding:10px 12px;font-size:14px;margin:0 0 14px;">
<small style="display:block;color:#6a7076;font-size:12px;">Judged against your intention</small>${esc(model.intention || '—')}
</div>
<div style="border-left:4px solid #E57200;background:#fff6ec;padding:10px 12px;border-radius:0 8px 8px 0;margin:0 0 14px;">
<small style="display:block;color:#8a5a1c;font-size:12px;font-weight:600;">Main issue${model.area ? ` · ${esc(model.area)}` : ''}</small>${esc(model.mainIssue)}
</div>
<p style="margin:0 0 6px;font-weight:700;">Try these, in order</p>
<ol style="margin:0 0 14px;padding-left:20px;">${edits}</ol>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 16px;">${areaRows}</table>
${model.reeditHref ? btn(model.reeditHref, 'Upload my re-edit', true) : ''}
${btn(model.resultHref, 'Open the full critique', false)}
<p style="margin:6px 0 14px;font-size:13px;color:#5a6066;">${esc(model.counters)}</p>`;
  return wrapHtml(model.subject, inner);
}

function buildReeditHtml(model) {
  const still = (model.still || []).map((t) => `<li style="margin:0 0 6px;">${esc(t)}</li>`).join('');
  const inner = `
<h1 style="margin:0 0 6px;font-size:22px;line-height:1.2;">Your re-edit: what changed</h1>
<p style="margin:0 0 14px;font-size:14px;color:#5a6066;">${esc(model.title)} · re-edit critiqued ${esc(model.date)}</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 14px;"><tr>
<td width="50%" valign="top" style="padding:0 3px 0 0;">${thumbImg(model.parentThumbUrl, 'Before')}</td>
<td width="50%" valign="top" style="padding:0 0 0 3px;">${thumbImg(model.thumbUrl, 'After')}</td>
</tr></table>
<div style="border-left:4px solid #1f8a4c;background:#eef8f1;padding:10px 12px;border-radius:0 8px 8px 0;margin:0 0 14px;">
<small style="display:block;color:#1f6b3d;font-size:12px;font-weight:600;">What improved</small>${esc(model.improved)}
</div>
<p style="margin:0 0 6px;font-weight:700;">Still worth trying</p>
<ol style="margin:0 0 14px;padding-left:20px;">${still || '<li>Nothing major still holding.</li>'}</ol>
${btn(model.resultHref, 'Open the full comparison', false)}
${model.anotherHref ? btn(model.anotherHref, 'Critique another photo', true) : ''}
<p style="margin:6px 0 14px;font-size:13px;color:#5a6066;">${esc(model.counters)}</p>`;
  return wrapHtml(model.subject, inner);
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
    "Reply to this email if you'd like to talk it through with Alan."
  ].filter(Boolean).join('\n\n');
}

async function thumbUrl(sb, critiqueId) {
  const { data } = await sb.from('critique_images').select('bucket,storage_path').eq('critique_id', critiqueId).eq('kind', 'thumb').maybeSingle();
  if (!data) return null;
  return signedReadUrl(sb, data.bucket || THUMBS, data.storage_path, 7 * 24 * 3600);
}

async function photoReeditLeft(sb, invite, parentId) {
  const { count } = await sb.from('critiques').select('id', { count: 'exact', head: true })
    .eq('member_id', invite.member_id).eq('parent_critique_id', parentId).neq('status', 'failed');
  return Math.max(0, Number(invite.re_edits_per_photo) - (count || 0));
}

async function sendCritiqueFollowup(sb, critiqueId) {
  try {
    const { data: row } = await sb.from('critiques').select('*').eq('id', critiqueId).maybeSingle();
    if (!row || row.status !== 'complete' || row.followup_sent_at) return { skipped: true };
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
    const inviteToken = invite && invite.token;
    if (invite) {
      const d = await decorateInvite(sb, invite);
      const parentId = isReedit ? row.parent_critique_id : row.id;
      const left = await photoReeditLeft(sb, invite, parentId);
      const until = d.expires_label || ukDate(invite.access_expires_at);
      counters = isReedit
        ? `${left ? `${left} re-edit${left === 1 ? '' : 's'} left for this photo` : 'No re-edits left for this photo'} · until ${until}`
        : `${left} re-edit${left === 1 ? '' : 's'} left for this photo · until ${until}`;
      if (!isReedit && left > 0) reeditHref = critiqueReeditUrl(row.id, inviteToken);
      if (isReedit && d.photos_left > 0) anotherHref = critiqueDemoHomeUrl(inviteToken);
      if (isReedit && d.photos_left <= 0) counters = `No critiques left · stay readable until ${until}`;
    } else {
      const a = await allowanceFromCredits(sb, row.member_id, { email });
      const left = Number(a.left);
      counters = `${Number.isFinite(left) ? left : '—'} critique${left === 1 ? '' : 's'} left`;
      if (!isReedit && left > 0) reeditHref = critiqueReeditUrl(row.id, null);
      if (isReedit && left > 0) anotherHref = critiqueDemoHomeUrl(null);
    }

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
        thumbUrl: thumb, resultHref: critiqueResultUrl(row.id), reeditHref, counters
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
        resultHref: critiqueResultUrl(row.id), anotherHref, counters
      };
      html = buildReeditHtml(model);
      text = reeditText(model);
    }
    const mail = await sendLifecycleMail({
      to: email, subject, html, text, replyTo: REPLY_TO, bcc: [], confirmMailbox: false
    });
    await sb.from('critiques').update({
      followup_sent_at: new Date().toISOString(),
      followup_message_id: mail.messageId || null
    }).eq('id', row.id).is('followup_sent_at', null);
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
      resultHref: critiqueResultUrl(row.id)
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
  sendCritiqueFollowup,
  critiqueResultUrl,
  critiqueReeditUrl
};
