// Page cards (1.2.0): cloud-model side. Loaded by background.js through importScripts; also runs in the Node VM tests.
// One model does everything here: it decides whether the page is a readable document and which genre it is,
// then writes the card. This path is separate from the word-gloss path (own connection, own queue, own cache).
// Messages: reader-judge, reader-card, reader-deep, reader-log, reader-connection-get/-save/-test, reader-stats.
(() => {
  const CACHE_DAYS = 30, LOG_DAYS = 90, MAX_ACTIVE = 2, PER_MINUTE = 10, PER_DAY = 200, TOTAL_MS = 45000;
  const TYPES = ['reader-judge', 'reader-card', 'reader-deep', 'reader-log', 'reader-connection-get', 'reader-connection-save', 'reader-connection-test', 'reader-stats', 'reader-clear'];
  let promptsPromise, active = 0, autoStamps = []; const waiting = [], inflight = new Map();

  function prompts() {
    if (!promptsPromise) promptsPromise = fetch(chrome.runtime.getURL('reader-prompts.json')).then(r => r.json()).catch(error => { promptsPromise = undefined; throw error; });
    return promptsPromise;
  }
  // Page cards and the reading log live in the extension's one database (background.js: openDb), stores 'cards' and 'pages'.
  const store = (name, mode, action) => storageReady.then(() => dbStore(name, mode, action));
  const hasDb = () => typeof indexedDB !== 'undefined';
  async function cacheGet(key) {
    if (!hasDb()) return null;
    const hit = await store('cards', 'readonly', s => s.get(key)).catch(() => null);
    return hit && Date.now() - hit.at < CACHE_DAYS * 864e5 ? hit.value : null;
  }
  async function cachePut(key, value) { if (hasDb()) await store('cards', 'readwrite', s => s.put({ at: Date.now(), value }, key)).catch(() => {}); }
  async function prune() {
    if (!hasDb()) return;
    for (const [name, days] of [['cards', CACHE_DAYS], ['pages', LOG_DAYS]]) await store(name, 'readwrite', s => { const limit = Date.now() - days * 864e5;
      s.openCursor().onsuccess = event => { const cursor = event.target.result; if (!cursor) return; if ((cursor.value?.at || 0) < limit) cursor.delete(); cursor.continue(); }; }).catch(() => {});
  }

  // ---- connection: Anthropic messages format or OpenAI-compatible chat completions.
  function validate(config) {
    const format = config.format === 'openai' ? 'openai' : 'anthropic';
    let url; try { url = new URL(String(config.endpoint || '')); } catch (_) { throw new Error('卡片模型地址格式无效，请填写完整的接口地址'); }
    if (url.protocol !== 'https:' && !(url.protocol === 'http:' && (typeof localNetworkHost === 'function' ? localNetworkHost(url.hostname) : ['127.0.0.1', 'localhost'].includes(url.hostname)))) throw new Error('卡片模型地址必须是 HTTPS（本机和内网地址可以用 HTTP）');
    if (format === 'openai' && typeof openAiChatEndpoint === 'function') url = openAiChatEndpoint(url);
    const model = String(config.model || '').trim(); if (!model) throw new Error('请填写模型名');
    return { format, endpoint: url.href, model, apiKey: String(config.apiKey || '').trim() };
  }
  async function connection() {
    let saved = null;
    if (hasDb() && typeof privateStore === 'function') saved = await privateStore('readonly', s => s.get('readerConnection')).catch(() => null);
    if (!saved && typeof privateConnectionDefaults === 'function') saved = (await privateConnectionDefaults().catch(() => ({}))).reader || null;
    if (!saved || !saved.endpoint) return null;
    return validate(saved);
  }
  const publicConnection = c => c ? { configured: true, format: c.format, endpoint: c.endpoint, model: c.model, keyConfigured: Boolean(c.apiKey) } : { configured: false };
  // The popup, or the same page opened in a tab. Content scripts always report the web page's own address here.
  function extensionPage(sender) { return sender.id === chrome.runtime.id && String(sender.url || '').startsWith(chrome.runtime.getURL('')); }

  function schedule(task) {
    return new Promise((resolve, reject) => { waiting.push({ task, resolve, reject }); pump(); });
  }
  function pump() {
    while (active < MAX_ACTIVE && waiting.length) { const job = waiting.shift(); active++;
      job.task().then(job.resolve, job.reject).finally(() => { active--; pump(); }); }
  }
  globalThis.__readingReaderBusy = () => active > 0 || waiting.length > 0;

  async function callModel(conn, system, user, maxTokens) {
    const deadline = Date.now() + TOTAL_MS; let last = '模型请求失败';
    for (let attempt = 0; attempt < 3; attempt++) {
      const left = deadline - Date.now(); if (left < 1500) break;
      const anthropic = conn.format === 'anthropic';
      const body = anthropic ? { model: conn.model, max_tokens: maxTokens, temperature: 0, system, messages: [{ role: 'user', content: user }] }
        : { model: conn.model, max_tokens: maxTokens, temperature: 0, messages: [{ role: 'system', content: system }, { role: 'user', content: user }] };
      const headers = { 'Content-Type': 'application/json', ...(anthropic ? { 'x-api-key': conn.apiKey, 'anthropic-version': '2023-06-01' } : { Authorization: 'Bearer ' + conn.apiKey }) };
      let response;
      try { response = await fetch(conn.endpoint, { method: 'POST', headers, body: JSON.stringify(body), signal: AbortSignal.timeout(left) }); }
      catch (error) { last = error?.name === 'TimeoutError' ? '模型请求超时' : '连不上卡片模型服务'; await wait(400 * (attempt + 1)); continue; }
      if (response.status === 429 || response.status >= 500) { last = '模型服务繁忙（' + response.status + '）'; await wait(600 * (attempt + 1) + Math.random() * 400); continue; }
      if (response.status === 401 || response.status === 403) throw new Error('卡片模型密钥无效或无权限（' + response.status + '）');
      if (!response.ok) throw new Error('卡片模型返回错误（' + response.status + '）');
      const data = await response.json().catch(() => null);
      const text = anthropic ? (data?.content || []).filter(part => part?.type === 'text').map(part => part.text).join('') : data?.choices?.[0]?.message?.content;
      if (typeof text !== 'string' || !text.trim()) { last = '模型没有返回内容'; continue; }
      return { text, served: String(data?.model || '') };
    }
    throw new Error(last);
  }
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  function parseJson(text) {
    const cleaned = String(text).replace(/^\s*```(?:json)?/i, '').replace(/```\s*$/, '').trim();
    try { return JSON.parse(cleaned); } catch (_) {}
    const start = cleaned.indexOf('{'); if (start < 0) return null;
    for (let end = cleaned.lastIndexOf('}'); end > start; end = cleaned.lastIndexOf('}', end - 1)) { try { return JSON.parse(cleaned.slice(start, end + 1)); } catch (_) {} }
    return null;
  }
  async function askJson(conn, system, user, maxTokens, accept) {
    let lastError;
    for (let attempt = 0; attempt < 2; attempt++) {
      const reply = await schedule(() => callModel(conn, system, user, maxTokens));
      const value = parseJson(reply.text);
      if (value && typeof value === 'object' && accept(value)) return { value, served: reply.served };
      lastError = new Error('模型输出格式不对，请重试');
    }
    throw lastError;
  }
  const sameModel = (asked, served) => !served || served.replace(/[.\-_]/g, '') === asked.replace(/[.\-_]/g, '');

  // ---- input building (port of eval/cards.py build_input3)
  const toks = text => { const cjk = (text.match(/[一-鿿]/g) || []).length; return Math.floor(cjk * 0.75 + (text.length - cjk) * 0.3) + 4; };
  function buildInput(page, P) {
    let blocks = page.blocks.map((b, i) => ({ i, head: /^h\d$/.test(b.tag), text: b.text.length <= P.blockCap ? b.text : b.text.slice(0, P.blockCap) + '……（本段过长，后面未给出）' }))
      .filter(b => b.text.length >= 2 || b.head);
    let truncated = false;
    if (blocks.reduce((n, b) => n + toks(b.text), 0) > P.budget) {
      let section = 0; const seen = new Map();
      for (const b of blocks) { if (b.head) { section++; b.rank = -1; } else { b.rank = seen.get(section) || 0; seen.set(section, b.rank + 1); } }
      // The opening paragraphs (abstract, lead) always go in: without them a long paper's card loses its main result.
      let lead = 0; for (const b of blocks) { if (b.head) continue; if (lead++ >= 3) break; b.rank = -1; }
      const keep = new Set(); let used = 0;
      for (const b of [...blocks].sort((a, c) => a.rank - c.rank || a.i - c.i)) { const cost = toks(b.text); if (used + cost > P.budget) continue; keep.add(b.i); used += cost; }
      blocks = blocks.filter(b => keep.has(b.i)); truncated = true;
    }
    const text = `标题：${page.title.slice(0, 120)}\n网址：${page.url.slice(0, 120)}\n\n` + blocks.map(b => `[${b.i}] ${b.head ? '# ' : ''}${b.text}`).join('\n');
    return { text: '<网页正文>\n' + text + '\n</网页正文>', ids: new Set(blocks.map(b => b.i)), truncated };
  }
  // Numbers and Latin names written in a card must occur in the page; otherwise the item is marked for the reader to verify.
  const squash = text => String(text).replace(/[\s,，]/g, '').toLowerCase();
  function unsupported(text, source) {
    const nums = (text.match(/\d+(?:\.\d+)?%?/g) || []).filter(n => n.replace('%', '').length >= 2 || n.includes('%'));
    const names = text.match(/[A-Za-z][A-Za-z0-9.\-]{2,}/g) || [];
    return [...new Set([...nums.filter(n => !source.includes(squash(n)) && !source.includes(squash(n.replace(/%$/, '')))), ...names.filter(n => !source.includes(squash(n)))])].slice(0, 6);
  }
  function cleanPage(message, sender) {
    if (!sender.tab || !/^https?:/.test(String(sender.url || ''))) throw new Error('只能为网页生成卡片');
    if (sender.tab.incognito) throw new Error('无痕窗口不生成卡片');
    const blocks = Array.isArray(message.blocks) ? message.blocks.slice(0, 1500).map(b => ({ tag: String(b?.tag || 'p').slice(0, 12), text: String(b?.text || '').slice(0, 20000) })) : [];
    const url = String(sender.url).split('#')[0];
    return { url, title: String(message.title || '').slice(0, 300), blocks, fp: String(message.fp || '').slice(0, 80) };
  }
  async function overBudget() {
    const now = Date.now(); autoStamps = autoStamps.filter(t => now - t < 60000);
    if (autoStamps.length >= PER_MINUTE) return 'minute';
    const day = new Date().toISOString().slice(0, 10), usage = (await Store.get({ usageCards: null })).usageCards;
    const count = usage?.day === day ? usage.count : 0; if (count >= PER_DAY) return 'day';
    autoStamps.push(now); await Store.set({ usageCards: { day, count: count + 1 } });
    return '';
  }
  // Live evaluation only: the test harness sets globalThis.__readingReaderTrace = [] to collect inputs and outputs for reading.
  function trace(entry) { if (Array.isArray(globalThis.__readingReaderTrace)) globalThis.__readingReaderTrace.push(entry); }
  function once(key, work) {
    if (inflight.has(key)) return inflight.get(key);
    const promise = work().finally(() => inflight.delete(key)); inflight.set(key, promise); return promise;
  }

  // ---- reader-judge: is this a readable document, and of which genre? Decided by the model from a compact page description.
  async function judge(message, sender) {
    const page = cleanPage(message, sender), conn = await connection(), P = await prompts();
    if (!conn) return { configured: false };
    const description = JSON.stringify(message.description || {}).slice(0, 4000), key = ['judge', P.version, conn.model, page.url, page.fp].join('|');
    const cached = await cacheGet(key); if (cached) return { configured: true, genre: cached.genre, cached: true };
    if (message.auto) { const limit = await overBudget(); if (limit) return { configured: true, deferred: limit }; }
    return once(key, async () => {
      const { value, served } = await askJson(conn, P.judge, description, 60, v => P.labels.includes(v.genre));
      trace({ kind: 'judge', url: page.url, genre: value.genre, served });
      await cachePut(key, { genre: value.genre });
      return { configured: true, genre: value.genre, cached: false, modelMismatch: sameModel(conn.model, served) ? '' : served };
    });
  }
  // ---- reader-card: one sentence + genre-specific key points, every point tied to paragraph numbers.
  async function card(message, sender) {
    const page = cleanPage(message, sender), conn = await connection(), P = await prompts();
    if (!conn) throw new Error('还没有配置卡片模型');
    if (!page.blocks.length) throw new Error('没有取到正文');
    const genre = P.fast[message.genre] ? message.genre : 'generic', spec = P.fast[genre], key = ['card', P.version, conn.model, page.url, page.fp, genre].join('|');
    const cached = await cacheGet(key); if (cached && !message.refresh) return { ...cached, cached: true };
    return once(key, async () => {
      const input = buildInput(page, P);
      const { value, served } = await askJson(conn, spec.system, input.text, 1800, v => typeof (v.one_line?.text ?? v.one_line) === 'string');
      const source = squash(page.title + ' ' + page.blocks.map(b => b.text).join(' '));
      const raw = spec.facets ? spec.facets.map(([k, label]) => [label, value[k]]) : genre === 'digest' ? [['这一期讲什么', value.theme], ...(value.items || []).map(it => [String(it?.name || ''), it])] : (value.points || []).map(p => ['', p]);
      const items = raw.filter(([, it]) => it && typeof it.text === 'string' && it.text.trim() && !it.text.trim().startsWith('原文未提')).map(([label, it]) => {
        const text = it.text.trim(); return { label: String(label).slice(0, 40), text, src: [...new Set((Array.isArray(it.src) ? it.src : []).filter(i => Number.isInteger(i) && input.ids.has(i)))].slice(0, 4), check: unsupported(text, source) }; });
      const oneLine = String(value.one_line?.text ?? value.one_line).trim();
      if (!items.length) throw new Error('模型没有给出要点，请重试');
      const result = { genre, oneLine, oneLineCheck: unsupported(oneLine, source), items, truncated: input.truncated, model: conn.model, modelMismatch: sameModel(conn.model, served) ? '' : served };
      trace({ kind: 'card', url: page.url, title: page.title, genre, blocks: page.blocks, sent: [...input.ids], result });
      await cachePut(key, result); return { ...result, cached: false };
    });
  }
  // ---- reader-deep: section starts (the page's own outline when the model can find it) and the paragraphs worth reading in full.
  async function deep(message, sender) {
    const page = cleanPage(message, sender), conn = await connection(), P = await prompts();
    if (!conn) throw new Error('还没有配置卡片模型');
    if (!page.blocks.length) throw new Error('没有取到正文');
    const key = ['deep', P.version, conn.model, page.url, page.fp].join('|');
    const cached = await cacheGet(key); if (cached && !message.refresh) return { ...cached, cached: true };
    return once(key, async () => {
      const input = buildInput(page, P), heads = new Set(page.blocks.flatMap((b, i) => /^h\d$/.test(b.tag) ? [i] : []));
      const { value } = await askJson(conn, P.deep, input.text, 900, v => Array.isArray(v.sections));
      // Models often point one paragraph past a heading; when the paragraph just before is a heading, the section starts there.
      const sections = value.sections.filter(s => s && Number.isInteger(s.start) && input.ids.has(s.start) && String(s.title || '').trim()).map(s => ({ title: String(s.title).trim().slice(0, 60), start: heads.has(s.start - 1) ? s.start - 1 : s.start }))
        .sort((a, b) => a.start - b.start).filter((s, i, all) => !i || s.start !== all[i - 1].start).slice(0, 8);
      const read = (Array.isArray(value.read_closely) ? value.read_closely : []).filter(r => r && Number.isInteger(r.id) && input.ids.has(r.id) && !heads.has(r.id)).slice(0, 3).map(r => ({ id: r.id, why: String(r.why || '').trim().slice(0, 200) }));
      const result = { sections, read, truncated: input.truncated }; trace({ kind: 'deep', url: page.url, result }); await cachePut(key, result); return { ...result, cached: false };
    });
  }
  // ---- reader-log: local reading log (off unless the user turned it on). One row per page view; never leaves this machine.
  async function log(message, sender) {
    if (!sender.tab || sender.tab.incognito || !hasDb()) return { stored: false };
    if (!(await Store.get({ readingLogEnabled: false })).readingLogEnabled) return { stored: false };
    const row = message.row || {}; let url; try { url = new URL(sender.url); } catch (_) { return { stored: false }; }
    const number = (v, max) => Math.max(0, Math.min(max, Math.round(Number(v) || 0)));
    const clean = { at: Date.now(), firstAt: number(row.firstAt, 4e12) || Date.now(), url: url.origin + url.pathname, title: String(row.title || '').slice(0, 200), genre: String(row.genre || '').slice(0, 20), chars: number(row.chars, 1e7),
      oneLine: String(row.oneLine || '').slice(0, 300), activeMs: number(row.activeMs, 864e5), scrollMax: number(row.scrollMax, 100), opens: number(row.opens, 1000), jumps: number(row.jumps, 1000),
      levels: Object.fromEntries(Object.entries(row.levels || {}).slice(0, 6).map(([k, v]) => [String(k).slice(0, 12), number(v, 1000)])), defaultLevel: String(row.defaultLevel || '').slice(0, 12) };
    await store('pages', 'readwrite', s => s.put(clean, String(row.viewId || '').slice(0, 60) || clean.url + '|' + clean.firstAt));
    return { stored: true };
  }
  async function stats() {
    const conn = await connection().catch(() => null), usage = (await Store.get({ usageCards: null })).usageCards, day = new Date().toISOString().slice(0, 10);
    const pages = hasDb() ? await store('pages', 'readonly', s => s.count()).catch(() => 0) : 0;
    return { ...publicConnection(conn), autoToday: usage?.day === day ? usage.count : 0, dayLimit: PER_DAY, logRows: pages };
  }
  async function saveConnection(message, sender) {
    if (!extensionPage(sender)) throw new Error('只能在扩展页面里修改卡片模型连接');
    // "Same as the word-gloss model": copy that connection (key included) inside the worker, so the key is typed once
    // and never passes through a page.
    if (message.sameAsGloss === true) {
      const gloss = typeof getConnection === 'function' ? await getConnection() : null;
      if (!gloss || gloss.source === 'legacy_default' || gloss.format !== 'openai') throw new Error('请先在「词义模型连接」里保存一个 OpenAI 兼容格式的连接');
      const copied = validate({ format: 'openai', endpoint: gloss.endpoint, model: typeof message.model === 'string' && message.model.trim() ? message.model : gloss.model, apiKey: gloss.apiKey });
      await privateStore('readwrite', s => s.put(copied, 'readerConnection'));
      await Store.set({ revCards: Date.now() });
      return publicConnection(copied);
    }
    const old = await connection().catch(() => null);
    let sameHost = false; try { sameHost = Boolean(old) && new URL(old.endpoint).origin === new URL(message.endpoint).origin; } catch (_) {}
    const next = validate({ format: message.format, endpoint: message.endpoint, model: message.model, apiKey: typeof message.apiKey === 'string' && message.apiKey.trim() ? message.apiKey : sameHost ? old.apiKey : '' });
    await privateStore('readwrite', s => s.put(next, 'readerConnection'));
    await Store.set({ revCards: Date.now() });
    return publicConnection(next);
  }
  async function testConnection(sender) {
    if (!extensionPage(sender)) throw new Error('只能在扩展页面里测试卡片模型连接');
    const conn = await connection(); if (!conn) throw new Error('还没有配置卡片模型');
    const started = Date.now(), reply = await schedule(() => callModel(conn, '只回复 ok。', 'ok', 16));
    return { ...publicConnection(conn), served: reply.served, modelMismatch: sameModel(conn.model, reply.served) ? '' : reply.served, ms: Date.now() - started };
  }
  async function clear(sender) {
    if (!extensionPage(sender)) throw new Error('只能在扩展页面里清空');
    if (hasDb()) for (const name of ['cards', 'pages']) await store(name, 'readwrite', s => s.clear());
    return { cleared: true };
  }

  globalThis.__readingReaderBackend = { TYPES, handle(message, sender) {
    if (message.type === 'reader-judge') return judge(message, sender);
    if (message.type === 'reader-card') return card(message, sender);
    if (message.type === 'reader-deep') return deep(message, sender);
    if (message.type === 'reader-log') return log(message, sender);
    if (message.type === 'reader-stats') return stats();
    if (message.type === 'reader-connection-get') return connection().then(publicConnection);
    if (message.type === 'reader-connection-save') return saveConnection(message, sender);
    if (message.type === 'reader-connection-test') return testConnection(sender);
    if (message.type === 'reader-clear') return clear(sender);
    throw new Error('未知请求');
  }, _test: { parseJson, buildInput, unsupported, validate } };
  if (typeof chrome !== 'undefined' && chrome.alarms?.onAlarm) prune().catch(() => {});
})();
