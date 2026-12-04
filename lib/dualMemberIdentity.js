/**
 * Staged Memberstack identity changeover (step 1).
 * Prefer verified Bearer / _ms-mid JWT; else accept legacy X-Memberstack-Id / claimed id.
 * Never trust a claimed id that disagrees with a verified token (403).
 */
const memberstackAdmin = require('@memberstack/admin');
const {
  getMemberstackToken,
  getMemberstackMemberId
} = require('../api/exams/_cors');

function logIdentity(event, route) {
  console.log(JSON.stringify({ event, route }));
}

function collectClaimedIds(req, claimedMemberId) {
  const out = [];
  if (claimedMemberId) out.push(String(claimedMemberId).trim());
  const headerId = getMemberstackMemberId(req);
  if (headerId) out.push(String(headerId).trim());
  return [...new Set(out.filter(Boolean))];
}

function initMemberstack(existing) {
  if (existing) return existing;
  if (!process.env.MEMBERSTACK_SECRET_KEY) return null;
  return memberstackAdmin.init(process.env.MEMBERSTACK_SECRET_KEY);
}

/**
 * @param {object} req
 * @param {{ route: string, claimedMemberId?: string|null, memberstack?: object }} opts
 * @returns {Promise<{ok:true,memberId:string,via:'token'|'legacy',memberstack?:object,email?:string|null}|{ok:false,status:number,error:string}>}
 */
async function resolveDualMemberIdentity(req, opts) {
  const route = opts.route || 'unknown';
  const claimed = collectClaimedIds(req, opts.claimedMemberId);
  const token = getMemberstackToken(req);
  const hasBearerHeader = String(req.headers.authorization || '').startsWith('Bearer ');

  if (token) {
    const memberstack = initMemberstack(opts.memberstack);
    if (!memberstack) {
      return { ok: false, status: 500, error: 'Auth not configured' };
    }
    try {
      const { id } = await memberstack.verifyToken({ token });
      if (!id) {
        return { ok: false, status: 401, error: 'Invalid token' };
      }
      for (const c of claimed) {
        if (c !== String(id)) {
          return { ok: false, status: 403, error: 'Identity mismatch' };
        }
      }
      logIdentity('token_identity_used', route);
      let email = null;
      try {
        const { data } = await memberstack.members.retrieve({ id });
        email = data?.auth?.email || null;
        return {
          ok: true,
          memberId: String(id),
          via: 'token',
          memberstack,
          member: data || null,
          email
        };
      } catch (_e) {
        return { ok: true, memberId: String(id), via: 'token', memberstack, member: null, email: null };
      }
    } catch (_e) {
      // Explicit Bearer must not fall through to spoofable legacy id.
      if (hasBearerHeader || token) {
        return { ok: false, status: 401, error: 'Invalid token' };
      }
    }
  }

  const legacyId = claimed[0] || null;
  if (legacyId) {
    logIdentity('legacy_identity_used', route);
    return {
      ok: true,
      memberId: legacyId,
      via: 'legacy',
      memberstack: initMemberstack(opts.memberstack),
      member: null,
      email: null
    };
  }

  return { ok: false, status: 401, error: 'Not logged in' };
}

module.exports = {
  resolveDualMemberIdentity,
  collectClaimedIds
};
