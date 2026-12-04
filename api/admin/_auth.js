// /api/admin/_auth.js
// Shared admin authentication — fail closed (no header spoof, no referer allow).

const memberstackAdmin = require('@memberstack/admin');

/**
 * Get Memberstack JWT from Authorization Bearer or _ms-mid cookie.
 * Does not accept X-Memberstack-Id (spoofable).
 */
function getMemberstackToken(req) {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return authHeader.replace('Bearer ', '').trim();
  }
  const cookieHeader = req.headers.cookie || '';
  const parts = cookieHeader.split(';').map((v) => v.trim());
  const found = parts.find((p) => p.startsWith('_ms-mid='));
  return found ? decodeURIComponent(found.split('=').slice(1).join('=')) : null;
}

/**
 * Check if authenticated member has admin access.
 * Returns { isAdmin, member, error, status?, email? }
 */
async function checkAdminAccess(req) {
  // Prefer unified verifier (Memberstack JWT or critique_session HMAC).
  try {
    const { requireVerifiedAdmin } = require('../../lib/photo-critique/member-auth');
    const auth = await requireVerifiedAdmin(req);
    if (!auth.ok) {
      return {
        isAdmin: false,
        member: auth.member || null,
        error: auth.error || 'Not authenticated',
        status: auth.status || 401
      };
    }
    return {
      isAdmin: true,
      member: auth.member || null,
      error: null,
      email: auth.email || null
    };
  } catch (e) {
    console.error('[admin-auth] requireVerifiedAdmin failed:', e.message);
  }

  // Fallback path if critique auth module unavailable: Memberstack token only.
  if (!process.env.MEMBERSTACK_SECRET_KEY) {
    return { isAdmin: false, member: null, error: 'MEMBERSTACK_SECRET_KEY not configured', status: 500 };
  }

  try {
    const memberstack = memberstackAdmin.init(process.env.MEMBERSTACK_SECRET_KEY);
    const token = getMemberstackToken(req);
    if (!token || String(token).startsWith('critique_session.')) {
      return { isAdmin: false, member: null, error: 'Not authenticated', status: 401 };
    }

    const { id } = await memberstack.verifyToken({ token });
    const { data: memberData } = await memberstack.members.retrieve({ id });
    if (!memberData?.id) {
      return { isAdmin: false, member: null, error: 'Not authenticated', status: 401 };
    }

    const adminEmails = (process.env.ADMIN_EMAILS || 'info@alanranger.com,marketing@alanranger.com')
      .split(',')
      .map((e) => e.trim().toLowerCase())
      .filter(Boolean);
    const memberEmail = (memberData.auth?.email || memberData.email || '').toLowerCase();
    const isAdminEmail = adminEmails.includes(memberEmail);

    const adminPlanId = process.env.ADMIN_PLAN_ID;
    let hasAdminPlan = false;
    if (adminPlanId) {
      hasAdminPlan = (memberData.planConnections || []).some((pc) => pc.planId === adminPlanId);
    }

    if (!(isAdminEmail || hasAdminPlan)) {
      return {
        isAdmin: false,
        member: memberData,
        error: `Admin access required. Your email (${memberEmail}) is not in the admin list.`,
        status: 403
      };
    }

    return { isAdmin: true, member: memberData, error: null, email: memberEmail };
  } catch (e) {
    console.error('[admin-auth] Error:', e);
    return { isAdmin: false, member: null, error: e.message, status: 401 };
  }
}

module.exports = { checkAdminAccess, getMemberstackToken };
