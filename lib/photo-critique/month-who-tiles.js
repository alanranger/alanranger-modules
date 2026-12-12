/** Critiques tab Tests/Admin · Clients · Total (this UK calendar month). */

const { londonMonthKey } = require('./credits');
const {
  adminEmailSet,
  fetchTestMemberIds,
  fetchMemberMap,
  isTestMember,
  isPlaywrightTestMember
} = require('./critique-admin');

function round2(n) {
  return Math.round(Number(n) * 100) / 100;
}

function bucket(reviews, gbpExclVat) {
  const cost = round2((Number(gbpExclVat) || 0) * 1.2);
  return {
    reviews: Number(reviews) || 0,
    cost_gbp_incl_vat: cost,
    avg_gbp_incl_vat: reviews > 0 ? round2(cost / reviews) : null
  };
}

function whoBuckets(testReviews, clientReviews, testGbp, clientGbp) {
  const tests = bucket(testReviews, testGbp);
  const clients = bucket(clientReviews, clientGbp);
  const reviews = tests.reviews + clients.reviews;
  const cost = round2(tests.cost_gbp_incl_vat + clients.cost_gbp_incl_vat);
  return {
    tests,
    clients,
    total: {
      reviews,
      cost_gbp_incl_vat: cost,
      avg_gbp_incl_vat: reviews > 0 ? round2(cost / reviews) : null
    }
  };
}

function isFailedStatus(status) {
  return status === 'failed' || status === 'error';
}

async function classifyRows(sb, rows) {
  const admins = adminEmailSet();
  const testIds = await fetchTestMemberIds(sb);
  const memberMap = await fetchMemberMap(sb, rows.map((r) => r.member_id));
  const who = new Map();
  for (const r of rows) {
    const email = (memberMap.get(r.member_id) || {}).email || '';
    const test = r.source === 'rules_test' || r.source === 'test_batch'
      || isTestMember(r.member_id, email, admins, testIds);
    who.set(r.id, test);
  }
  return who;
}

async function monthWhoTiles(sb) {
  const monthKey = londonMonthKey();
  const monthStart = `${monthKey}-01`;
  const { data: critiques, error: cErr } = await sb
    .from('critiques')
    .select('id, member_id, source, status')
    .gte('created_at', monthStart);
  if (cErr) throw new Error(cErr.message);
  const live = (critiques || []).filter((r) => !isFailedStatus(r.status)
    && r.source !== 'rules_test'
    && !isPlaywrightTestMember(r.member_id));
  const who = await classifyRows(sb, live);
  let testReviews = 0;
  let clientReviews = 0;
  for (const r of live) {
    if (who.get(r.id)) testReviews += 1;
    else clientReviews += 1;
  }

  const { data: spend, error: sErr } = await sb
    .from('api_spend_log')
    .select('critique_id, cost_gbp, memberstack_id, is_test')
    .gte('created_at', monthStart);
  if (sErr) throw new Error(sErr.message);

  const missingIds = [...new Set((spend || [])
    .map((s) => s.critique_id)
    .filter((id) => id && !who.has(id)))];
  if (missingIds.length) {
    const { data: extra } = await sb.from('critiques').select('id, member_id, source').in('id', missingIds);
    const extraWho = await classifyRows(sb, extra || []);
    for (const [id, t] of extraWho) who.set(id, t);
  }

  let testGbp = 0;
  let clientGbp = 0;
  for (const s of spend || []) {
    const gbp = Number(s.cost_gbp) || 0;
    const asTest = !!s.is_test
      || isPlaywrightTestMember(s.memberstack_id)
      || !s.critique_id
      || who.get(s.critique_id) !== false;
    if (asTest) testGbp += gbp;
    else clientGbp += gbp;
  }

  return { month_key: monthKey, ...whoBuckets(testReviews, clientReviews, testGbp, clientGbp) };
}

module.exports = { round2, bucket, whoBuckets, monthWhoTiles };
