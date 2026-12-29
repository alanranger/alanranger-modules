/** Display-only Photo Critique labels for dashboard + journey tile 5. */

function countOrZero(v) {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function quotaOf(allowance) {
  const n = Number(allowance && allowance.allowance);
  return Number.isFinite(n) && n >= 0 ? n : 0;
}

function freeLeft(allowance) {
  if (!allowance) return 0;
  const raw = allowance.monthly_left != null ? allowance.monthly_left : allowance.remaining;
  return countOrZero(raw);
}

function packLeft(allowance) {
  return countOrZero(allowance && allowance.purchased_left);
}

function totalLeft(allowance) {
  if (!allowance) return 0;
  const raw = allowance.left != null ? allowance.left : allowance.remaining;
  return countOrZero(raw);
}

function membershipCritiqueCopy(allowance, buyUrl) {
  if (!allowance) return { text: '—' };
  if (allowance.unlimited) return { text: 'Unlimited' };
  const plan = String(allowance.plan || '');
  const free = freeLeft(allowance);
  const packs = packLeft(allowance);
  const total = totalLeft(allowance);
  const quota = quotaOf(allowance);
  if (total <= 0) {
    return { text: '0 left — ', linkLabel: 'buy a pack', linkHref: buyUrl || '' };
  }
  if (packs > 0 && free > 0) {
    const freeBit = plan === 'trial' ? `${free} free (trial)` : `${free} free this month`;
    return { text: `${total} left — ${freeBit} + ${packs} from your packs` };
  }
  if (packs > 0) {
    const by = allowance.pack_expires_label ? ` (use by ${allowance.pack_expires_label})` : '';
    return { text: `${total} left from your packs${by}` };
  }
  if (plan === 'trial') return { text: `${free} of ${quota} left in your trial` };
  if (free > 0) return { text: `${free} of ${quota} left this month` };
  return { text: `${total} left` };
}

function tile5SubText(allowance) {
  if (!allowance || allowance.unlimited) return '';
  const plan = String(allowance.plan || '');
  const free = freeLeft(allowance);
  const packs = packLeft(allowance);
  const total = totalLeft(allowance);
  const ann = Number(allowance.annual_allowance);
  if (total <= 0 && plan !== 'annual' && plan !== 'monthly') {
    if (Number.isFinite(ann) && ann > 0) {
      return `Annual members get ${ann} ${ann === 1 ? 'critique' : 'critiques'} a month`;
    }
    return 'Annual members get monthly critiques';
  }
  const bits = [];
  if (plan === 'trial' && (free > 0 || packs <= 0)) {
    bits.push(`${free} free trial ${free === 1 ? 'critique' : 'critiques'}`);
  } else if (plan === 'annual' || plan === 'monthly') {
    bits.push(`${free} free this month`);
  }
  if (packs > 0) bits.push(`${packs} from your packs`);
  return bits.join(' · ');
}

module.exports = {
  membershipCritiqueCopy,
  tile5SubText
};
