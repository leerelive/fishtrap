// Page cards (1.2.0): the small tab on the right edge and the card panel. Lives in its own closed-shadow layer and never
// edits page content; paragraphs are marked only with CSS Custom Highlights. The model decides whether a page gets a tab.
(() => {
  const R = globalThis.__readingReader;
  if (!R || R.ui) return; R.ui = true;
  const DEFAULTS = { cardEnabled: true, cardMode: 'auto', cardBlockedSites: [], cardAllowLocal: false, cardDebug: false, cardLevelByGenre: {} };
  const LEVELS = [['line', '一句话'], ['points', '要点'], ['outline', '框架'], ['close', '精读']];
  let settings = { ...DEFAULTS }, state = null, layer, root, generation = 0, hoverTimer = 0, leaveTimer = 0, flashTimer = 0, lastPath = location.pathname + location.search, retries = 0, lateTries = 0;
  const send = message => chrome.runtime.sendMessage(message).catch(error => ({ ok: false, error: error?.message || '扩展后台没有响应' }));
  // cardDebug (tests only) prints why a page got no tab; nothing is printed otherwise.
  const skip = reason => { if (settings.cardDebug) console.debug('[reading-reader] skip: ' + reason); return { ok: false, error: reason }; };
  const el = (tag, cls, text) => { const node = document.createElement(tag); if (cls) node.className = cls; if (text != null) node.textContent = text; return node; };

  const CSS_TEXT = `:host{all:initial}
.tab{position:fixed;right:0;top:42%;z-index:1;display:flex;align-items:center;gap:5px;padding:6px 8px 6px 9px;border-radius:9px 0 0 9px;background:var(--bg);color:var(--fg);border:1px solid var(--line);border-right:0;
 font:12px/1.2 -apple-system,"PingFang SC","Microsoft YaHei",sans-serif;cursor:pointer;opacity:.82;box-shadow:0 2px 10px #0000001f;user-select:none;pointer-events:auto;transition:opacity .15s}
.tab:hover,.tab.on{opacity:1}.dot{width:7px;height:7px;border-radius:50%;background:var(--accent)}.tab .min{color:var(--muted)}
.panel{position:fixed;right:0;top:12%;z-index:2;width:380px;max-width:calc(100vw - 14px);min-height:calc(30vh + 48px);max-height:76vh;display:flex;flex-direction:column;background:var(--bg);color:var(--fg);border:1px solid var(--line);border-right:0;border-radius:12px 0 0 12px;
 box-shadow:0 10px 36px #00000033;font:14px/1.6 -apple-system,"PingFang SC","Microsoft YaHei",sans-serif;pointer-events:auto;overflow:hidden}
.panel[hidden]{display:none}
.head{display:flex;align-items:center;gap:8px;padding:10px 12px 6px}.head b{font-weight:600}.head .meta{color:var(--muted);font-size:12px;flex:1}
.x{border:0;background:none;color:var(--muted);font-size:16px;line-height:1;cursor:pointer;padding:2px 4px}
.levels{display:flex;gap:4px;padding:0 12px 8px}.levels button{flex:1;border:1px solid var(--line);background:none;color:var(--fg);border-radius:7px;padding:4px 0;font:12px -apple-system,"PingFang SC",sans-serif;cursor:pointer}
.levels button[aria-pressed="true"]{background:var(--accent);border-color:var(--accent);color:#fff}
.body{padding:2px 12px 10px;overflow:auto;overscroll-behavior:contain}
.line{font-size:15px;line-height:1.65;margin:2px 0 10px}.item{margin:0 0 10px}.label{display:block;font-size:12px;color:var(--accent);font-weight:600}
.src{display:inline-block;margin-left:4px;padding:0 5px;border-radius:5px;border:1px solid var(--line);background:none;color:var(--muted);font:11px/1.5 ui-monospace,Menlo,monospace;cursor:pointer}
.src:hover{color:var(--accent);border-color:var(--accent)}.warn{margin-left:4px;font-size:11px;color:#b45309;border-bottom:1px dotted #b45309;cursor:help}
.row{display:block;width:100%;text-align:left;border:0;background:none;color:var(--fg);font:14px/1.5 -apple-system,"PingFang SC",sans-serif;padding:5px 6px;border-radius:6px;cursor:pointer}.row:hover{background:var(--hover)}
.row small{display:block;color:var(--muted);font-size:12px}.note{color:var(--muted);font-size:12px;margin:6px 0}
.foot{border-top:1px solid var(--line);padding:6px 12px 8px;color:var(--muted);font-size:11px;line-height:1.5}.foot button{border:0;background:none;color:var(--muted);font:11px -apple-system,sans-serif;text-decoration:underline;cursor:pointer;padding:0;margin-right:10px}
.spin{display:inline-block;width:12px;height:12px;border:2px solid var(--line);border-top-color:var(--accent);border-radius:50%;animation:s 0.8s linear infinite;vertical-align:-2px;margin-right:6px}@keyframes s{to{transform:rotate(360deg)}}
:host{--bg:#fffefb;--fg:#1f1e1c;--muted:#77736b;--line:#e3dfd5;--accent:#2f6b4c;--hover:#f3f0e8}
@media(prefers-color-scheme:dark){:host{--bg:#1c1f22;--fg:#e8e6e1;--muted:#9a978f;--line:#34383c;--accent:#58a57c;--hover:#262a2e}}`;

  function ensureLayer() {
    if (layer?.isConnected) return;
    layer = document.createElement('reading-reader-layer');
    layer.style.cssText = 'all:initial;position:fixed;top:0;right:0;width:0;height:0;z-index:2147483645;pointer-events:none';
    root = layer.attachShadow({ mode: 'closed' });
    const style = document.createElement('style'); style.textContent = CSS_TEXT; root.append(style);
    document.documentElement.append(layer);
  }
  function teardown() {
    generation++; clearTimeout(hoverTimer); clearTimeout(leaveTimer); clearTimeout(flashTimer);
    try { CSS.highlights?.delete('reading-reader-flash'); CSS.highlights?.delete('reading-reader-must'); } catch (_) {}
    layer?.remove(); layer = root = null; state = null; R.reset();
  }

  async function start(force) {
    teardown(); const mine = generation;
    try { settings = { ...DEFAULTS, ...(await Store.get(DEFAULTS)) }; } catch (_) { return { ok: false, error: '读取设置失败' }; }
    if (!force && (!settings.cardEnabled || settings.cardMode !== 'auto')) return { ok: false, error: '卡片功能未开启自动判断' };
    const reason = R.gate(force ? { ...settings, cardBlockedSites: [], cardAllowLocal: settings.cardAllowLocal } : settings);
    // Pages that fill in their text after loading (single-page apps, slow feeds) look empty at first: look again twice, a little later.
    const later = () => { if (!force && lateTries < 2) setTimeout(() => { if (mine === generation && !state) start(false); }, ++lateTries === 1 ? 5000 : 12000); };
    if (reason && !(force && reason === 'too-short')) { if (reason === 'too-short') later(); return skip(force ? '这类页面不生成卡片（' + reason + '）' : reason); }
    const page = R.extract(); if (mine !== generation) return { ok: false };
    if (page.chars < 300) { later(); return skip('没有取到足够的正文'); }
    const verdict = await send({ type: 'reader-judge', title: page.title, fp: page.fp, description: page.description, auto: !force });
    if (mine !== generation) return { ok: false };
    if (!verdict.ok) return { ok: false, error: verdict.error };
    if (!verdict.configured) return { ok: false, error: '还没有配置卡片模型' };
    // Per-minute limit: look again a little later while the reader is still on this page. Daily limit: stop for today.
    if (verdict.deferred) { if (verdict.deferred === 'minute' && retries++ < 3) setTimeout(() => { if (mine === generation) start(false); }, 20000); return skip(verdict.deferred === 'day' ? '今天自动判断的次数已到上限' : '稍后再判断'); }
    let genre = verdict.genre;
    if (genre === 'none' || genre === 'video') { if (!force) return skip('model: ' + genre); genre = 'generic'; }
    state = { page, genre, level: LEVELS.some(([k]) => k === settings.cardLevelByGenre?.[genre]) ? settings.cardLevelByGenre[genre] : 'points', card: null, deep: null, pinned: false, open: false, cardError: '', deepError: '', modelMismatch: verdict.modelMismatch || '' };
    if (page.chars < 1500 && ['outline', 'close'].includes(state.level)) state.level = 'points';
    R.log?.page({ genre, chars: page.chars, title: page.title, defaultLevel: state.level });
    render(); loadCard(false);
    if (force) { state.pinned = true; openPanel(); }
    return { ok: true, genre };
  }
  async function loadCard(refresh) {
    const mine = generation, s = state; if (!s || s.cardLoading) return; s.cardLoading = true; s.cardError = ''; paint();
    const reply = await send({ type: 'reader-card', genre: s.genre, title: s.page.title, fp: s.page.fp, blocks: s.page.blocks, refresh });
    if (mine !== generation) return; s.cardLoading = false;
    if (reply.ok) { s.card = reply; if (reply.modelMismatch) s.modelMismatch = reply.modelMismatch; R.log?.page({ oneLine: reply.oneLine }); } else s.cardError = reply.error || '生成失败';
    paint();
  }
  async function loadDeep(refresh) {
    const mine = generation, s = state; if (!s || s.deepLoading || (s.deep && !refresh)) return; s.deepLoading = true; s.deepError = ''; paint();
    const reply = await send({ type: 'reader-deep', title: s.page.title, fp: s.page.fp, blocks: s.page.blocks, refresh });
    if (mine !== generation) return; s.deepLoading = false;
    if (reply.ok) s.deep = reply; else s.deepError = reply.error || '生成失败';
    paint();
  }

  let tab, panel, bodyNode, metaNode, levelNodes = {};
  function render() {
    ensureLayer(); const s = state;
    tab = el('div', 'tab'); tab.setAttribute('role', 'button'); tab.title = '网页卡片：悬停查看，点击固定';
    tab.append(el('span', 'dot'), el('span', '', genreName(s.genre)), el('span', 'min', '约 ' + s.page.minutes + ' 分钟'));
    panel = el('div', 'panel'); panel.hidden = true; panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-label', '网页卡片');
    const head = el('div', 'head'); metaNode = el('span', 'meta'); const fold = el('button', 'x', '–'); fold.title = '收起（Esc）'; const close = el('button', 'x', '×'); close.title = '这一页不再显示';
    head.append(el('b', '', genreName(s.genre)), metaNode, fold, close);
    const levels = el('div', 'levels'); levelNodes = {};
    for (const [key, name] of LEVELS) { if (s.page.chars < 1500 && ['outline', 'close'].includes(key)) continue; const b = el('button', '', name); levelNodes[key] = b; levels.append(b);
      b.addEventListener('click', event => { if (event.isTrusted) setLevel(key); }); }
    bodyNode = el('div', 'body');
    const foot = el('div', 'foot'); foot.append(el('div', '', '模型概括，可能有误；点段落编号对照原文。'));
    const again = el('button', '', '重新生成'), site = el('button', '', '这个网站不再显示'), off = el('button', '', '关闭卡片功能'); foot.append(again, site, off);
    panel.append(head, levels, bodyNode, foot); root.append(tab, panel);
    tab.addEventListener('mouseenter', () => { clearTimeout(leaveTimer); hoverTimer = setTimeout(openPanel, 350); });
    tab.addEventListener('mouseleave', () => { clearTimeout(hoverTimer); scheduleClose(); });
    panel.addEventListener('mouseenter', () => clearTimeout(leaveTimer)); panel.addEventListener('mouseleave', scheduleClose);
    tab.addEventListener('click', event => { if (!event.isTrusted) return; s.pinned = !s.pinned || !s.open; if (s.pinned) openPanel(); else closePanel(); });
    panel.addEventListener('click', event => { if (event.isTrusted && s.open) s.pinned = true; });
    fold.addEventListener('click', event => { if (event.isTrusted) { event.stopPropagation(); closePanel(); } });
    close.addEventListener('click', event => { if (event.isTrusted) teardown(); });
    again.addEventListener('click', event => { if (!event.isTrusted) return; s.card = null; s.deep = null; loadCard(true); if (['outline', 'close'].includes(s.level)) loadDeep(true); });
    site.addEventListener('click', async event => { if (!event.isTrusted) return; const list = [...new Set([...(settings.cardBlockedSites || []), location.origin])].slice(-300); await Store.set({ cardBlockedSites: list }).catch(() => {}); teardown(); });
    off.addEventListener('click', async event => { if (!event.isTrusted) return; await Store.set({ cardEnabled: false }).catch(() => {}); teardown(); });
    paint();
  }
  const NAMES = { paper: '论文', news: '新闻', opinion: '评论', explainer: '讲解', digest: '汇总', docs: '文档', thread: '讨论', repo: '仓库', product: '产品', wiki: '百科', policy: '政策', generic: '网页' };
  const genreName = genre => NAMES[genre] || '网页';
  function scheduleClose() { clearTimeout(leaveTimer); leaveTimer = setTimeout(() => { if (state && !state.pinned) closePanel(); }, 500); }
  function openPanel() { if (!state || !panel) return; if (!state.open) R.log?.event('open'); state.open = true; panel.hidden = false; tab.classList.add('on'); if (['outline', 'close'].includes(state.level)) loadDeep(false); paint(); }
  function closePanel() { if (!state || !panel) return; state.open = false; state.pinned = false; panel.hidden = true; tab.classList.remove('on'); mark([]); }
  function setLevel(level) {
    const s = state; if (!s) return; s.level = level; R.log?.event('level', level);
    settings.cardLevelByGenre = { ...(settings.cardLevelByGenre || {}), [s.genre]: level }; Store.set({ cardLevelByGenre: settings.cardLevelByGenre }).catch(() => {});
    if (['outline', 'close'].includes(level)) loadDeep(false); paint();
  }
  function srcButtons(parent, ids) { for (const id of ids || []) { const b = el('button', 'src', String(id)); b.title = '跳到原文第 ' + id + ' 段'; b.addEventListener('click', event => { if (event.isTrusted) jump(id); }); parent.append(b); } }
  function warn(parent, tokens) { if (!tokens?.length) return; const w = el('span', 'warn', '待核对'); w.title = '这些数字或名称没有在原文里逐字找到：' + tokens.join('、'); parent.append(w); }
  function loading(text) { const p = el('p', 'note'); p.append(el('span', 'spin'), document.createTextNode(text)); return p; }
  function paint() {
    const s = state; if (!s || !bodyNode) return;
    for (const [key, node] of Object.entries(levelNodes)) node.setAttribute('aria-pressed', String(key === s.level));
    metaNode.textContent = '约 ' + s.page.minutes + ' 分钟' + (s.modelMismatch ? ' · 实际模型 ' + s.modelMismatch : '');
    bodyNode.replaceChildren(); mark([]);
    if (s.level === 'line' || s.level === 'points') {
      if (s.cardError) { bodyNode.append(el('p', 'note', s.cardError)); return; }
      if (!s.card) { bodyNode.append(loading('正在读这一页…')); return; }
      const line = el('p', 'line', s.card.oneLine); warn(line, s.card.oneLineCheck); bodyNode.append(line);
      if (s.level === 'points') for (const item of s.card.items) { const p = el('p', 'item'); if (item.label) p.append(el('span', 'label', item.label)); p.append(document.createTextNode(item.text)); srcButtons(p, item.src); warn(p, item.check); bodyNode.append(p); }
      if (s.card.truncated) bodyNode.append(el('p', 'note', '这一页很长，只读了每一节开头的部分。'));
      return;
    }
    if (s.deepError) { bodyNode.append(el('p', 'note', s.deepError)); return; }
    if (!s.deep) { bodyNode.append(loading('正在整理结构…')); return; }
    if (s.level === 'outline') {
      if (!s.deep.sections.length) bodyNode.append(el('p', 'note', '这一页没有明显的分块。'));
      for (const section of s.deep.sections) { const b = el('button', 'row', section.title); b.addEventListener('click', event => { if (event.isTrusted) jump(section.start); }); bodyNode.append(b); }
    } else {
      if (!s.deep.read.length) bodyNode.append(el('p', 'note', '没有特别需要逐字读的段落。'));
      else bodyNode.append(el('p', 'note', '这几段建议读原文（已在页面上标出）：'));
      for (const item of s.deep.read) { const b = el('button', 'row', preview(item.id)); b.append(el('small', '', item.why)); b.addEventListener('click', event => { if (event.isTrusted) jump(item.id); }); bodyNode.append(b); }
      if (s.open) mark(s.deep.read.map(item => item.id));
    }
  }
  const preview = id => { const text = state?.page.blocks[id]?.text || ''; return text.length > 46 ? text.slice(0, 46) + '…' : text; };
  function rangeOf(id) { const node = R.locate(state?.page.blocks[id]); if (!node) return null; const range = document.createRange(); range.selectNodeContents(node); return { node, range }; }
  function mark(ids) {
    if (!globalThis.CSS?.highlights || !globalThis.Highlight) return;
    const ranges = ids.map(rangeOf).filter(Boolean).map(hit => hit.range);
    if (ranges.length) CSS.highlights.set('reading-reader-must', new Highlight(...ranges)); else CSS.highlights.delete('reading-reader-must');
  }
  function jump(id) {
    const hit = rangeOf(id); R.log?.event('jump');
    if (!hit) { const note = el('p', 'note', '没在页面上找到第 ' + id + ' 段。'); bodyNode?.prepend(note); setTimeout(() => note.remove(), 2500); return; }
    hit.node.scrollIntoView({ block: 'center', behavior: 'smooth' });
    if (globalThis.CSS?.highlights && globalThis.Highlight) { CSS.highlights.set('reading-reader-flash', new Highlight(hit.range)); clearTimeout(flashTimer); flashTimer = setTimeout(() => CSS.highlights.delete('reading-reader-flash'), 2200); }
  }

  addEventListener('keydown', event => { if (event.key === 'Escape' && event.isTrusted && state?.open) closePanel(); }, true);
  chrome.runtime.onMessage.addListener((message, sender, respond) => {
    if (sender.id !== chrome.runtime.id || sender.tab || message?.type !== 'reader-force') return;
    start(true).then(respond, error => respond({ ok: false, error: error?.message || '生成失败' })); return true;
  });
  Store.onChanged((changes, area) => {
    if (area !== 'local') return;
    if (changes.cardEnabled?.newValue === false || (changes.cardBlockedSites?.newValue || []).includes(location.origin)) teardown();
    if (changes.revCards && !state) setTimeout(() => start(false), 300);
  });
  // Single-page apps change the address without a reload; start over when the path or query changes.
  setInterval(() => { const now = location.pathname + location.search; if (now === lastPath) return; lastPath = now; retries = 0; lateTries = 0; R.log?.flush(); teardown(); setTimeout(() => start(false), 2500); }, 1000);
  setTimeout(() => start(false), 2500);
})();
