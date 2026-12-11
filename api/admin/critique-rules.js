const { getSupabase } = require('../../lib/photo-critique/supabase');
const { withSpendContext, createMessage } = require('../../lib/photo-critique/anthropic-logged');
const {
  requireVerifiedAdmin,
  setCors,
  corsAllowed,
  readBody
} = require('../../lib/photo-critique/member-auth');
const { liveCriteria } = require('../../lib/photo-critique/run-critique');
const {
  classifyProposal,
  mergeLiveWithApproved,
  appendProposal,
  textHasProposal
} = require('../../lib/photo-critique/rule-proposals');
const {
  startRulesTest,
  rulesTestRunStatus,
  buildRulesTestCompare
} = require('../../lib/photo-critique/rules-test');
const { fetchThumbMap } = require('../../lib/photo-critique/critique-admin');
const {
  circLabelLines,
  wrongFindingLines,
  loadDisplayBuffer,
  cropAnnotationJpeg
} = require('../../lib/photo-critique/review-annotations');

module.exports = async (req, res) => {
  setCors(req, res);
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.headers.origin && !corsAllowed(req, res)) {
    return res.status(403).json({ error: 'Origin not allowed' });
  }

  const auth = await requireVerifiedAdmin(req);
  if (!auth.ok) return res.status(auth.status || 403).json({ error: auth.error || 'Admin required' });

  const sb = getSupabase();
  if (!sb) return res.status(500).json({ error: 'Supabase not configured' });

  if (req.method === 'GET') {
    const view = String(req.query?.view || '');
    const exportBatch = String(req.query?.rules_test_export || '').trim();
    const statusBatch = String(req.query?.rules_test_status || '').trim();
    const runId = String(req.query?.batch_id || exportBatch || statusBatch || '').trim();
    if (view === 'test_export' || view === 'test_run' || exportBatch) {
      if (!runId) return res.status(400).json({ error: 'batch_id required' });
      const payload = await buildRulesTestCompare(sb, runId);
      return res.status(200).json(payload);
    }
    if (statusBatch) {
      const status = await rulesTestRunStatus(sb, statusBatch);
      return res.status(200).json(status);
    }
    if (view === 'retest_picker' || view === 'test_candidates') {
      const partialOnly = String(req.query.partial_only || '') === '1';
      const { data: reviews, error: revErr } = await sb
        .from('critique_reviews')
        .select('critique_id, verdict, reviewed_at, critiques(id, genre, intention, upload_filename, status, source, critique)')
        .order('reviewed_at', { ascending: false })
        .limit(120);
      if (revErr) return res.status(500).json({ error: revErr.message });
      const rows = (reviews || []).filter((r) => {
        const c = r.critiques;
        if (!c || c.status !== 'complete' || c.source === 'rules_test') return false;
        if (partialOnly && !['partial', 'miss'].includes(r.verdict)) return false;
        return true;
      }).slice(0, 60);
      const ids = rows.map((r) => r.critique_id);
      const thumbMap = await fetchThumbMap(sb, ids);
      const items = rows.map((r) => {
        const c = r.critiques || {};
        const headline = c.critique && c.critique.step4 && c.critique.step4.headline;
        return {
          critique_id: r.critique_id,
          verdict: r.verdict,
          reviewed_at: r.reviewed_at,
          genre: c.genre || null,
          title: String(headline || c.upload_filename || '—').slice(0, 120),
          thumb_url: thumbMap.get(r.critique_id) || null
        };
      });
      return res.status(200).json({ items });
    }

    const criteria = await liveCriteria(sb);
    const { data: recent } = await sb
      .from('critique_reviews')
      .select('id, verdict, gap_tags, finding_marks, critique_id, reviewed_at')
      .order('reviewed_at', { ascending: false })
      .limit(20);
    const last20 = recent || [];
    const matchRate = last20.length
      ? Math.round((last20.filter((r) => r.verdict === 'match').length / last20.length) * 100)
      : null;
    const diagnosisAgreed = last20.length
      ? Math.round((last20.filter((r) => r.verdict === 'match' || r.verdict === 'partial').length / last20.length) * 100)
      : null;
    const { count: waiting } = await sb
      .from('critiques')
      .select('id', { count: 'exact', head: true })
      .eq('status', 'complete')
      .neq('source', 'rules_test');
    const { count: reviewed } = await sb.from('critique_reviews').select('id', { count: 'exact', head: true });

    const gapCounts = {};
    let wrongFindings = 0;
    for (const r of last20) {
      for (const t of r.gap_tags || []) gapCounts[t] = (gapCounts[t] || 0) + 1;
      wrongFindings += (r.finding_marks || []).filter((m) => m && m.mark === 'wrong').length;
    }
    if (wrongFindings) gapCounts['Wrong findings'] = wrongFindings;

    const { data: proposals } = await sb.from('critique_rule_proposals').select('*').order('created_at', { ascending: false }).limit(50);
    let history = [];
    let drafts = [];
    const histRes = await sb.from('critique_criteria_versions').select('id, version_label, is_live, status, created_at, approved_by, notes').order('created_at', { ascending: false });
    if (histRes.error && /status/.test(histRes.error.message)) {
      const fallback = await sb.from('critique_criteria_versions').select('id, version_label, is_live, created_at, approved_by, notes').order('created_at', { ascending: false });
      history = fallback.data || [];
    } else if (histRes.error) {
      return res.status(500).json({ error: histRes.error.message });
    } else {
      history = histRes.data || [];
      drafts = history.filter((v) => v.status === 'draft' && !v.is_live);
    }
    const versionById = Object.fromEntries((history || []).map((v) => [v.id, v]));
    const byId = Object.fromEntries((proposals || []).map((p) => [p.id, p]));
    const proposalsWithLive = (proposals || []).map((p) => {
      const cls = classifyProposal(p, {
        liveText: criteria.full_text,
        liveLabel: criteria.version_label,
        byId
      });
      const ver = p.criteria_version_id ? versionById[p.criteria_version_id] : null;
      return {
        ...p,
        ...cls,
        criteria_version_is_live: !!ver?.is_live,
        criteria_version_status: ver?.status || null,
        test_draft_id: ver && ver.status === 'draft' && !ver.is_live ? ver.id : null
      };
    });
    const { data: examples } = await sb
      .from('critique_reviews')
      .select('id, critique_id, verdict, gap_tags, reviewed_at, critiques(genre, intention)')
      .eq('is_worked_example', true)
      .order('reviewed_at', { ascending: false })
      .limit(50);

    return res.status(200).json({
      kpis: {
        match_rate_last_20: matchRate,
        diagnosis_agreed_pct: diagnosisAgreed,
        reviewed: reviewed || 0,
        waiting: waiting || 0,
        live_version: criteria.version_label
      },
      gap_counts: gapCounts,
      proposals: proposalsWithLive,
      history: history || [],
      drafts,
      worked_examples: examples || []
    });
  }

  if (req.method === 'POST') {
    const body = readBody(req);
    const action = body.action;

    if (action === 'draft_from_corrections') {
      const { data: reviews } = await sb
        .from('critique_reviews')
        .select('id, verdict, missed_notes, gap_tags, annotations, finding_marks, critique_id')
        .in('verdict', ['partial', 'miss'])
        .order('reviewed_at', { ascending: false })
        .limit(20);
      const created = [];
      let draftCostPence = 0;
      let imagesSent = 0;
      for (const r of reviews || []) {
        const notes = String(r.missed_notes || '').split(/\n+/).map((s) => s.trim()).filter(Boolean);
        const circles = circLabelLines(r.annotations);
        const wrongs = wrongFindingLines(r.finding_marks);
        if (!notes.length && !circles.length && !wrongs.length) continue;
        const section = (r.gap_tags && r.gap_tags[0]) || 'Technical gate';
        const parts = [];
        if (notes.length) parts.push('Missed notes:\n' + notes.map((n) => `- ${n}`).join('\n'));
        if (circles.length) parts.push('Circled areas:\n' + circles.map((n) => `- ${n}`).join('\n'));
        if (wrongs.length) {
          parts.push(`From ${wrongs.length} wrong findings:\n` + wrongs.map((n) => `- ${n}`).join('\n'));
        }
        let proposed_text = parts.join('\n\n');

        // Optional vision pass: send padded crops of labelled circles (≤512px) when API key present.
        const labelled = (r.annotations || []).filter((a) => a && (a.label || '').trim());
        if (labelled.length && process.env.ANTHROPIC_API_KEY) {
          try {
            const displayBuf = await loadDisplayBuffer(sb, r.critique_id);
            if (displayBuf) {
              const content = [{ type: 'text', text: `Turn these admin corrections into 1–4 concise criteria bullets for section "${section}". Corrections:\n${proposed_text}` }];
              for (const ann of labelled.slice(0, 4)) {
                const crop = await cropAnnotationJpeg(displayBuf, ann);
                content.push({
                  type: 'image',
                  source: { type: 'base64', media_type: 'image/jpeg', data: crop.toString('base64') }
                });
                imagesSent += 1;
              }
              const msg = await withSpendContext({
                sb,
                critique_id: r.critique_id,
                is_test: true,
                call_kind: 'admin_rule_draft'
              }, () => createMessage({
                model: 'claude-sonnet-4-20250514',
                max_tokens: 600,
                messages: [{ role: 'user', content }]
              }, { call_kind: 'admin_rule_draft', is_test: true, critique_id: r.critique_id, sb }));
              const text = (msg.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('\n').trim();
              if (text) proposed_text = text;
              const inTok = msg.usage?.input_tokens || 0;
              const outTok = msg.usage?.output_tokens || 0;
              // Rough Sonnet list price → pence (kept for reporting only).
              draftCostPence += Math.round(((inTok * 3) + (outTok * 15)) / 1000);
            }
          } catch (_e) { /* keep text-only draft */ }
        }

        const { data, error } = await sb.from('critique_rule_proposals').insert({
          section,
          proposed_text,
          source_review_ids: [r.id],
          would_have_caught: [r.critique_id],
          status: 'pending'
        }).select('*').single();
        if (!error && data) created.push(data);
      }
      return res.status(200).json({
        proposals: created,
        draft_cost_pence: draftCostPence,
        draft_cost_before_pence: 0,
        images_sent: imagesSent
      });
    }

    if (action === 'approve') {
      const { data: prop, error } = await sb.from('critique_rule_proposals').select('*').eq('id', body.id).maybeSingle();
      if (error || !prop) return res.status(404).json({ error: 'Proposal not found' });
      const criteria = await liveCriteria(sb);
      const { data: approved } = await sb.from('critique_rule_proposals').select('*').eq('status', 'approved');
      const merged = mergeLiveWithApproved(criteria.full_text, approved || []);
      const thisProp = { ...prop, proposed_text: body.proposed_text || prop.proposed_text };
      const newText = appendProposal(merged.full_text, thisProp);
      const omitted = merged.omitted;
      const included = [...merged.included];
      if (!merged.included.some((x) => x.id === prop.id) && textHasProposal(newText, thisProp.proposed_text)) {
        included.push({ id: prop.id, section: prop.section });
      }
      const label = `v${String(Number(String(criteria.version_label).replace(/[^\d.]/g, '')) + 0.1).slice(0, 6)}`;
      const { data: ver, error: vErr } = await sb.from('critique_criteria_versions').insert({
        version_label: body.version_label || label,
        full_text: newText,
        approved_by: auth.email || 'admin',
        is_live: false,
        status: 'draft',
        notes: `Approved proposal ${prop.id} (draft — test before make live)`
      }).select('*').single();
      if (vErr) return res.status(500).json({ error: vErr.message });
      await sb.from('critique_rule_proposals').update({
        status: 'approved',
        decided_at: new Date().toISOString(),
        decided_by: ver.approved_by,
        criteria_version_id: ver.id,
        proposed_text: thisProp.proposed_text
      }).eq('id', prop.id);
      return res.status(200).json({ version: ver, included, omitted });
    }

    if (action === 'reject' || action === 'edit') {
      const { error } = await sb.from('critique_rule_proposals').update({
        status: action === 'reject' ? 'rejected' : 'edited',
        proposed_text: body.proposed_text || undefined,
        decided_at: new Date().toISOString(),
        decided_by: auth.email || 'admin'
      }).eq('id', body.id);
      if (error) return res.status(500).json({ error: error.message });
      return res.status(200).json({ ok: true });
    }

    if (action === 'create_draft') {
      const live = await liveCriteria(sb);
      const label = String(body.version_label || '').trim();
      if (!label) return res.status(400).json({ error: 'version_label required' });
      let full_text = body.full_text != null ? String(body.full_text) : live.full_text;
      let included = [];
      let omitted = [];
      if (body.full_text == null) {
        const { data: approved } = await sb.from('critique_rule_proposals').select('*').eq('status', 'approved');
        const merged = mergeLiveWithApproved(live.full_text, approved || []);
        full_text = merged.full_text;
        included = merged.included;
        omitted = merged.omitted;
        if (body.proposal_id) {
          const extra = (approved || []).find((p) => p.id === body.proposal_id);
          if (extra) full_text = appendProposal(full_text, extra);
        }
      }
      const { data: ver, error: vErr } = await sb.from('critique_criteria_versions').insert({
        version_label: label,
        full_text,
        approved_by: auth.email || 'admin',
        is_live: false,
        status: 'draft',
        notes: body.notes || (included.length
          ? `Live ${live.version_label} + ${included.map((x) => x.section).join('; ')}`
          : 'Manual draft from live text')
      }).select('*').single();
      if (vErr) return res.status(500).json({ error: vErr.message });
      if (body.proposal_id) {
        await sb.from('critique_rule_proposals').update({ criteria_version_id: ver.id }).eq('id', body.proposal_id);
      }
      return res.status(200).json({ version: ver, included, omitted });
    }

    if (action === 'make_live') {
      const { data: ver, error } = await sb.from('critique_criteria_versions').select('*').eq('id', body.id).maybeSingle();
      if (error || !ver) return res.status(404).json({ error: 'Version not found' });
      if (ver.is_live) return res.status(400).json({ error: 'Already live' });
      if (String(ver.status) !== 'draft') return res.status(400).json({ error: 'Only drafts can be made live' });
      await sb.from('critique_criteria_versions').update({ is_live: false, status: 'retired' }).eq('is_live', true);
      await sb.from('critique_criteria_versions').update({ is_live: true, status: 'live' }).eq('id', ver.id);
      return res.status(200).json({ version: { ...ver, is_live: true, status: 'live' } });
    }

    if (action === 'test_draft') {
      try {
        const result = await startRulesTest(sb, auth, {
          criteria_version_id: body.criteria_version_id || body.id,
          critique_ids: body.critique_ids || body.critiqueIds,
          submit: body.submit === true
        });
        return res.status(200).json(result);
      } catch (e) {
        return res.status(400).json({ error: e.message || String(e) });
      }
    }

    if (action === 'rollback') {
      const { data: ver, error } = await sb.from('critique_criteria_versions').select('*').eq('id', body.id).maybeSingle();
      if (error || !ver) return res.status(404).json({ error: 'Version not found' });
      if (ver.status === 'draft') return res.status(400).json({ error: 'Use Make live for drafts' });
      await sb.from('critique_criteria_versions').update({ is_live: false, status: 'retired' }).eq('is_live', true);
      await sb.from('critique_criteria_versions').update({ is_live: true, status: 'live' }).eq('id', ver.id);
      return res.status(200).json({ version: { ...ver, is_live: true, status: 'live' } });
    }

    return res.status(400).json({ error: 'Unknown action' });
  }

  return res.status(405).json({ error: 'Method not allowed' });
};
