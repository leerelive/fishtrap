// Chinese-page review (1.1.1): on pages that are mostly Chinese, show a few English words the reader
// recently looked up, as small notes beside their Chinese equivalents. Never edits page text: notes
// live in our own closed-shadow layer and the Chinese term is marked with a CSS Custom Highlight.
// Frequency: at most PAGE_CAP notes per page, and the background enforces per-word/day and daily caps;
// a showing only counts once the note has actually been on screen.
(() => {
  if (globalThis.__readingZhReview || window.top !== window) return;
  globalThis.__readingZhReview = true;
  const SKIP = 'script,style,noscript,input,textarea,select,button,pre,code,kbd,samp,svg,canvas,video,audio,nav,header,footer,aside,[role="navigation"],[role="button"],[role="textbox"],[aria-live],[contenteditable]:not([contenteditable="false"]),[data-local-gloss],reading-gloss-layer,reading-zh-review-layer,#local-gloss-host';
  const BLOCK = 'p,li,dd,blockquote,td,figcaption,article div,section div';
  const PAGE_CAP = { low: 2, normal: 3, high: 4 };
  let settings = { reviewEnabled: true, reviewDensity: 'normal' };
  const items = []; let layer, root, timer = 0, reported = new Set();

  function chinesePage() {
    const text = (document.body?.innerText || '').slice(0, 6000);
    const cjk = (text.match(/[一-鿿]/g) || []).length, latin = (text.match(/[A-Za-z]/g) || []).length;
    return cjk >= 300 && cjk / Math.max(1, cjk + latin) >= 0.6;
  }
  function ensureLayer() {
    if (layer?.isConnected) return root;
    layer = document.createElement('reading-zh-review-layer');
    layer.style.cssText = 'all:initial;position:absolute;top:0;left:0;width:0;height:0;z-index:2147483644;pointer-events:none';
    root = layer.attachShadow({ mode: 'closed' });
    const style = document.createElement('style');
    style.textContent = `.n{position:absolute;left:0;top:0;white-space:nowrap;font:italic 11px/1 Georgia,"Times New Roman",serif;color:#2f6b4c;background:#ffffffe0;border:1px solid #2f6b4c33;border-radius:4px;padding:1px 4px;pointer-events:auto;cursor:pointer;user-select:none}
.n[data-tone="dark"]{background:#14181ce0;color:#9fd8b3;border-color:#9fd8b333}.n[hidden]{display:none}
.b{position:absolute;left:0;top:0;pointer-events:auto;font:13px/1.5 -apple-system,"PingFang SC",sans-serif;color:#1d1d1b;background:#fff;border:1px solid #e2dfd6;border-radius:8px;padding:8px 10px;box-shadow:0 4px 16px #0002;max-width:260px}
.b b{font:600 15px Georgia,serif}.b .r{display:flex;gap:8px;margin-top:6px}.b button{font:12px -apple-system,sans-serif;border:1px solid #e2dfd6;background:#f7f6f2;border-radius:6px;padding:3px 8px;cursor:pointer}`;
    root.append(style); document.documentElement.append(layer);
    return root;
  }
  function textNodes() {
    const out = [], walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        const parent = node.parentElement;
        if (!parent || !/[一-鿿]{2}/.test(node.nodeValue) || parent.closest(SKIP)) return NodeFilter.FILTER_REJECT;
        const block = parent.closest(BLOCK);
        return block && (block.textContent || '').length >= 30 ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT;
      } });
    while (out.length < 4000 && walker.nextNode()) out.push(walker.currentNode);
    return out;
  }
  function place(words, cap) {
    const byTerm = new Map();
    for (const { word, terms } of words) for (const term of terms) if (!byTerm.has(term)) byTerm.set(term, word);
    const terms = [...byTerm.keys()].sort((a, b) => b.length - a.length);
    if (!terms.length) return;
    const pattern = new RegExp(terms.map(t => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'g');
    const used = new Set(), usedBlocks = new Set();
    for (const node of textNodes()) {
      if (items.length >= cap) break;
      const block = node.parentElement.closest(BLOCK); if (usedBlocks.has(block)) continue; // spread out: one per block
      pattern.lastIndex = 0; let match;
      while ((match = pattern.exec(node.nodeValue))) {
        const word = byTerm.get(match[0]); if (used.has(word)) continue;
        const range = document.createRange(); range.setStart(node, match.index); range.setEnd(node, match.index + match[0].length);
        const note = document.createElement('span'); note.className = 'n'; note.textContent = word; note.hidden = true;
        note.addEventListener('click', event => { if (event.isTrusted) bubble(item); });
        const item = { word, term: match[0], range, note }; ensureLayer().append(note); items.push(item);
        used.add(word); usedBlocks.add(block); break;
      }
    }
    schedule();
  }
  function layout() {
    timer = 0; if (!root) return;
    const sx = scrollX, sy = scrollY, ranges = [], seenNow = [];
    for (const item of items) {
      const rects = item.range.startContainer.isConnected ? item.range.getClientRects() : [];
      const rect = rects[rects.length - 1];
      if (!rect || rect.width === 0) { item.note.hidden = true; continue; }
      const parent = item.range.startContainer.parentElement, css = parent && getComputedStyle(parent);
      const size = parseFloat(css?.fontSize) || 16, rgb = (css?.color.match(/[\d.]+/g) || [0, 0, 0]).map(Number);
      item.note.dataset.tone = (0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]) / 255 > 0.6 ? 'dark' : 'light';
      const fontPx = Math.max(10, Math.min(13, size * 0.68)); item.note.style.fontSize = fontPx + 'px';
      item.note.style.transform = `translate(${Math.round(rect.right + sx + 1)}px,${Math.round(rect.top + sy - fontPx * 0.9)}px)`;
      item.note.hidden = false; ranges.push(item.range);
      if (rect.bottom > 0 && rect.top < innerHeight && !reported.has(item.word)) { reported.add(item.word); seenNow.push(item.word); }
    }
    if (globalThis.CSS?.highlights && globalThis.Highlight) CSS.highlights.set('reading-zh-review', new Highlight(...ranges));
    if (seenNow.length) chrome.runtime.sendMessage({ type: 'zh-review-shown', words: seenNow }).catch?.(() => {});
  }
  // setTimeout, not requestAnimationFrame: rAF is paused in background tabs and can be throttled.
  function schedule() { if (!timer) timer = setTimeout(layout, 60); }
  function bubble(item) {
    root.querySelector('.b')?.remove();
    const box = document.createElement('div'); box.className = 'b';
    const title = document.createElement('div'); const b = document.createElement('b'); b.textContent = item.word; title.append(b, document.createTextNode(` · ${item.term}`));
    const hint = document.createElement('div'); hint.textContent = '你最近查过这个词，中文里也认一认。'; hint.style.color = '#66645e';
    const row = document.createElement('div'); row.className = 'r';
    const speak = document.createElement('button'); speak.textContent = '发音';
    speak.addEventListener('click', () => { try { const u = new SpeechSynthesisUtterance(item.word); u.lang = 'en-US'; speechSynthesis.speak(u); } catch (_) {} });
    const stop = document.createElement('button'); stop.textContent = '不再提示';
    stop.addEventListener('click', () => { chrome.runtime.sendMessage({ type: 'zh-review-dismiss', word: item.word }).catch?.(() => {});
      for (const other of items.filter(i => i.word === item.word)) { other.note.remove(); items.splice(items.indexOf(other), 1); } box.remove(); schedule(); });
    const close = document.createElement('button'); close.textContent = '关闭'; close.addEventListener('click', () => box.remove());
    row.append(speak, stop, close); box.append(title, hint, row);
    const rect = item.note.getBoundingClientRect();
    box.style.transform = `translate(${Math.round(Math.min(rect.left, innerWidth - 280) + scrollX)}px,${Math.round(rect.bottom + scrollY + 4)}px)`;
    root.append(box);
  }
  addEventListener('scroll', schedule, { passive: true }); addEventListener('resize', schedule, { passive: true });
  async function start() {
    try { settings = { ...settings, ...(await Store.get({ reviewEnabled: true, reviewDensity: 'normal' })) }; } catch (_) { return; }
    if (!settings.reviewEnabled || !chinesePage()) return;
    const response = await chrome.runtime.sendMessage({ type: 'zh-review-words' }).catch(() => null);
    if (!response?.ok || !response.words?.length) return;
    place(response.words, Math.min(PAGE_CAP[settings.reviewDensity] || 3, response.remainingToday || 0));
  }
  setTimeout(start, 2500);
})();
