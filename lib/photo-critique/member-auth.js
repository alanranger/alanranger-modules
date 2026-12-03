const memberstackAdmin = require('@memberstack/admin');
const { getMemberstackToken } = require('../../api/admin/_auth');

async function resolveMember(req) {
  const headerId = req.headers['x-memberstack-id'] || req.headers['x-memberstackid'];
  if (!process.env.MEMBERSTACK_SECRET_KEY) {
    return { memberId: headerId || null, member: null, isAdmin: false };
  }
  try {
    const memberstack = memberstackAdmin.init(process.env.MEMBERSTACK_SECRET_KEY);
    const token = getMemberstackToken(req);
    let memberData = null;
    if (token) {
      try {
        const { id } = await memberstack.verifyToken({ token });
        const { data } = await memberstack.members.retrieve({ id });
        memberData = data || null;
      } catch (_e) {
        memberData = null;
      }
    }
    if (!memberData && headerId) {
      try {
        const { data } = await memberstack.members.retrieve({ id: headerId });
        memberData = data || null;
      } catch (_e) {
        memberData = null;
      }
    }
    if (!memberData) return { memberId: headerId || null, member: null, isAdmin: false };

    const adminEmails = (process.env.ADMIN_EMAILS || 'info@alanranger.com,marketing@alanranger.com')
      .split(',')
      .map((e) => e.trim().toLowerCase())
      .filter(Boolean);
    const email = (memberData.auth?.email || memberData.email || '').toLowerCase();
    const adminPlanId = process.env.ADMIN_PLAN_ID;
    const hasAdminPlan = adminPlanId
      ? (memberData.planConnections || []).some((pc) => pc.planId === adminPlanId)
      : false;
    const isAdmin = adminEmails.includes(email) || hasAdminPlan;
    return { memberId: memberData.id, member: memberData, isAdmin, email };
  } catch (e) {
    return { memberId: headerId || null, member: null, isAdmin: false, error: e.message };
  }
}

function cors(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Memberstack-Id');
}

function readBody(req) {
  if (!req.body) return {};
  return typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body;
}

module.exports = { resolveMember, cors, readBody };
