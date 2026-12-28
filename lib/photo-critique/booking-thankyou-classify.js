/** Map a Squarespace line item to qualify / exclude / unclassified. No guessing. */

function slugOf(url) {
  try {
    const u = new URL(String(url || ''), 'https://www.alanranger.com');
    return (u.pathname || '/').toLowerCase().replace(/\/+$/, '') || '/';
  } catch (_e) {
    return String(url || '').toLowerCase();
  }
}

function classifyLine({ productName, productUrl }) {
  const title = String(productName || '').toLowerCase();
  const slug = slugOf(productUrl);
  const blob = `${title} ${slug}`;
  if (/critique[- ]thankyou[- ]test/.test(blob)) return { action: 'qualify', reason: 'test_product' };
  if (/extra night|b&b|bed and breakfast/.test(title)) return { action: 'exclude', reason: 'addon' };
  if (/balance due/.test(title)) return { action: 'qualify', reason: 'workshop' };
  if (slug.includes('rps-mentoring') || /\brps\b/.test(title)) return { action: 'exclude', reason: 'mentoring' };
  if (slug.includes('calendar-2022') || /calendar 2022/.test(title)) return { action: 'exclude', reason: 'calendar' };
  if (slug.includes('gift-voucher') || /gift voucher/.test(title)) return { action: 'exclude', reason: 'gift_voucher' };
  if (slug.includes('monthly-online-photography-mentoring') || /mentoring/.test(title)) {
    return { action: 'exclude', reason: 'mentoring' };
  }
  if (/academy/.test(title) && /membership/.test(title)) return { action: 'exclude', reason: 'academy_membership' };
  if (slug.includes('foundation-digital-pack') || /foundation digital pack/.test(title)) {
    return { action: 'qualify', reason: 'foundation_pack' };
  }
  if (/foundation/.test(title) && /ebook/.test(title)) return { action: 'qualify', reason: 'foundation_ebook' };
  if (/commission/.test(title)) return { action: 'exclude', reason: 'commission' };
  if (
    /fine art|canvas wrap|framed fine art|print preparation/.test(title)
    || /\/print$|fine-art-photography-prints|framed-fine-art/.test(slug)
  ) {
    return { action: 'exclude', reason: 'print' };
  }
  if (
    slug.startsWith('/photo-workshops-uk/')
    || /workshop|photography walk|snowdonia|secret of woodland|woodland photography/.test(title)
  ) {
    return { action: 'qualify', reason: 'workshop' };
  }
  if (slug.includes('pick-n-mix-subscription') || /pick n mix/.test(title)) {
    return { action: 'qualify', reason: 'pick_n_mix' };
  }
  if (
    slug.includes('four-private-photography-classes')
    || slug.includes('private-online-photography-classes')
    || /\b121\b|1-2-1|1 2 1/.test(title)
  ) {
    return { action: 'qualify', reason: '121' };
  }
  if (
    /beginners-photography|photography-masterclasses|lightroom|black-and-white-photography-course|intentions-photography/.test(slug)
    || /photography course|lightroom|masterclass/.test(title)
  ) {
    return { action: 'qualify', reason: 'course' };
  }
  if (/top-10-tips|field-checklists|pocket-guide/.test(slug)) return { action: 'unclassified', reason: 'digital_download' };
  if (slug.includes('viewing-frames')) return { action: 'unclassified', reason: 'merchandise' };
  if (slug.includes('camera-sensor-clean')) return { action: 'unclassified', reason: 'service' };
  if (/royalt/.test(title)) return { action: 'unclassified', reason: 'royalty' };
  return { action: 'unclassified', reason: 'unmatched' };
}

module.exports = { slugOf, classifyLine };
