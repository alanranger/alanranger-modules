// api/admin/emails-templates-save.js
// POST — save/revert academy email template. Admin-only.

const { createClient } = require('@supabase/supabase-js');
const { listStageKeys } = require('../../lib/emailTemplateDefaults');
const { assertAdminRequest } = require('../../lib/assertAdminRequest');

const SUPABASE_URL =
  process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL || '';
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const supabase =
  SUPABASE_URL && SUPABASE_SERVICE_ROLE_KEY
    ? createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY)
    : null;

const VALID_STAGES = new Set(listStageKeys());

function sanitize(value) {
  if (value === null || value === undefined) return null;
  const str = String(value).trim();
  return str.length === 0 ? null : String(value);
}

function buildUpdatePayload(body) {
  if (body.revert === true) {
    return { subject: null, body_md: null };
  }
  const payload = {
    subject: sanitize(body.subject),
    body_md: sanitize(body.body_md)
  };
  if (Object.hasOwn(body, 'preheader')) {
    payload.preheader = sanitize(body.preheader);
  }
  return payload;
}

async function parseJsonBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  return await new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
    });
    req.on('end', () => {
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch (err) {
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const auth = await assertAdminRequest(req, res);
  if (!auth) return;

  if (!supabase) {
    return res.status(500).json({ error: 'Supabase not configured' });
  }

  let body;
  try {
    body = await parseJsonBody(req);
  } catch {
    return res.status(400).json({ error: 'Invalid JSON body' });
  }

  const stageKey = body.stage_key;
  if (!stageKey || !VALID_STAGES.has(stageKey)) {
    return res.status(400).json({ error: `Unknown stage_key: ${stageKey}` });
  }

  const update = buildUpdatePayload(body);
  update.updated_at = new Date().toISOString();
  update.updated_by = String(auth.email || auth.memberId || 'admin').slice(0, 200);

  try {
    const { data, error } = await supabase
      .from('academy_email_templates')
      .update(update)
      .eq('stage_key', stageKey)
      .select()
      .maybeSingle();
    if (error) throw error;
    if (!data) {
      return res.status(404).json({ error: `stage_key not found: ${stageKey}` });
    }
    return res.status(200).json({ success: true, stage_key: stageKey, row: data });
  } catch (err) {
    console.error('[emails-templates-save] update failed:', err);
    return res.status(500).json({ error: err.message || 'unknown error' });
  }
};
