// Page cards (1.2.0): what the page looks like to the card feature. Never changes the page.
// gate(): a few simple local checks (the model decides everything else). extract(): main content as ordered blocks
// through Mozilla Readability on a detached copy, plus the compact description the model judges from. locate(): block -> live element.
(() => {
  if (globalThis.__readingReader || window.top !== window) return;
  const R = globalThis.__readingReader = {};
  const OURS = '[data-local-gloss],#local-gloss-host,reading-gloss-layer,reading-zh-review-layer,reading-reader-layer';
  const UNITS = 'h1,h2,h3,h4,h5,p,li,blockquote,pre,figcaption,td';
  const PRIVATE_HOST = /^(localhost|\d+\.\d+\.\d+\.\d+|\[.*\])$|\.(local|internal|corp|lan|intranet)$/i;
  const SENSITIVE_HOST = /(^|\.)(mail|webmail|accounts?|login|passport|sso|auth|pay|payments?|wallet|bank|online-?banking)\.|bank|alipay|paypal|(^|\.)(gmail|outlook|proton)\./i;
  const squash = text => String(text || '').replace(/\s+/g, ' ').trim();

  // Simple, local reasons not to look at a page at all. Returns '' when the page may be described to the model.
  R.gate = settings => {
    if (!/^https?:$/.test(location.protocol)) return 'protocol';
    if (chrome.extension?.inIncognitoContext) return 'incognito';
    const host = location.hostname;
    if (PRIVATE_HOST.test(host) && !settings.cardAllowLocal) return 'private-host';
    if (SENSITIVE_HOST.test(host)) return 'sensitive-host';
    if ((settings.cardBlockedSites || []).includes(location.origin)) return 'blocked';
    if (document.querySelector('input[type="password"]')) return 'password-field';
    if ((document.body?.innerText || '').length < 400) return 'too-short';
    return '';
  };
  R.extract = () => {
    const body = document.body?.innerText || '', count = selector => document.querySelectorAll(selector).length;
    const meta = name => document.querySelector(`meta[property="${name}"],meta[name="${name}"]`)?.content || '';
    const types = [];
    for (const node of document.querySelectorAll('script[type="application/ld+json"]')) { try { const walk = value => { if (Array.isArray(value)) value.forEach(walk); else if (value && typeof value === 'object') { if (value['@type']) types.push(...[].concat(value['@type'])); if (value['@graph']) walk(value['@graph']); } }; walk(JSON.parse(node.textContent)); } catch (_) {} }
    const links = [...document.querySelectorAll('a')], linkChars = links.reduce((n, a) => n + (a.innerText || '').length, 0);
    const longP = [...document.querySelectorAll('p')].filter(p => (p.innerText || '').length >= 60).length;
    let article = null;
    try { const copy = document.cloneNode(true); for (const node of copy.querySelectorAll(OURS)) node.remove(); article = new Readability(copy, { charThreshold: 200 }).parse(); } catch (_) {}
    const blocks = [];
    if (article?.content) { const parsed = new DOMParser().parseFromString(article.content, 'text/html');
      for (const el of parsed.body.querySelectorAll(UNITS)) { if (el.parentElement?.closest('li,blockquote,td')) continue;
        const text = squash(el.textContent); if (text.length >= 2) blocks.push({ tag: el.tagName.toLowerCase(), text: text.slice(0, 20000) }); } }
    const text = blocks.map(b => b.text).join(' '), cjk = (text.match(/[一-鿿]/g) || []).length, words = (text.replace(/[一-鿿]/g, ' ').match(/[A-Za-z0-9]+/g) || []).length;
    const description = { url: location.href.slice(0, 150), title: document.title.slice(0, 120), site: meta('og:site_name'), og_type: meta('og:type'), schema_types: [...new Set(types)].slice(0, 5).map(String),
      main_text_chars: article?.length || 0, page_text_chars: body.length, link_text_share: Math.round(linkChars / Math.max(1, body.length) * 100) / 100, long_paragraphs: longP, code_blocks: count('pre'), form_inputs: count('input,textarea,select'),
      headings: blocks.filter(b => /^h\d$/.test(b.tag)).slice(0, 10).map(b => b.text.slice(0, 50)), start: (text || body.slice(0, 1500)).slice(0, 500), middle: text.length > 1500 ? text.slice(Math.floor(text.length / 2), Math.floor(text.length / 2) + 200) : '' };
    return { title: document.title, blocks, chars: text.length, minutes: Math.max(1, Math.round(cjk / 500 + words / 230)), description, fp: blocks.length + '.' + text.length + '.' + hash(text.slice(0, 4000)) };
  };
  function hash(text) { let h = 2166136261; for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36); }

  // Find the live element for an extracted block by its text. The page is only read; our own gloss nodes are ignored.
  let liveIndex = null;
  function liveText(el) { if (!el.querySelector(OURS)) return squash(el.textContent); const copy = el.cloneNode(true); for (const node of copy.querySelectorAll(OURS)) node.remove(); return squash(copy.textContent); }
  R.locate = block => {
    if (!block) return null;
    if (!liveIndex) { liveIndex = []; for (const el of document.body.querySelectorAll(UNITS + ',div,section,dd,dt,span')) { if (el.closest(OURS) || liveIndex.length > 6000) continue; const text = liveText(el); if (text.length >= 2 && text.length < 30000) liveIndex.push([text, el]); } }
    const want = block.text, key = want.slice(0, 60), tag = String(block.tag || '').toUpperCase();
    // Same kind of element first: a heading must land on the heading, not on the table-of-contents entry with the same words.
    let best = null; const better = (text, el) => !best || ((el.tagName === tag) !== (best[1].tagName === tag) ? el.tagName === tag : text.length < best[0].length);
    for (const [text, el] of liveIndex) { if (!el.isConnected) continue;
      if (text === want || (text.startsWith(key) && Math.abs(text.length - want.length) < Math.max(20, want.length * 0.25))) { if (better(text, el)) best = [text, el]; } }
    if (!best) { const probe = want.slice(Math.floor(want.length / 3), Math.floor(want.length / 3) + 40);
      if (probe.length >= 12) for (const [text, el] of liveIndex) if (el.isConnected && text.includes(probe) && (!best || text.length < best[0].length)) best = [text, el]; }
    return best ? best[1] : null;
  };
  R.reset = () => { liveIndex = null; };
})();
