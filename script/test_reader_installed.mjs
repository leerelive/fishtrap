#!/usr/bin/env node
// Acceptance run for page cards: loads an extension directory exactly as installed (key comes from its own
// connection.local.json, nothing is injected), in an isolated Chromium, against the real card model and real pages.
// Walks every user-facing function once and records pass/fail per check plus the card text, so content can be read by a person.
// Usage: node script/test_reader_installed.mjs <extension dir> <urls.json> <out.json>
//   urls.json: { article, articleZh: [..], gloss, none, walls: [..], anthropicEndpoint? }
import { readFile, writeFile, mkdtemp, rm } from 'node:fs/promises';
import path from 'node:path'; import os from 'node:os';
import { chromium } from 'playwright';
import { launchOptions } from './test_context_ui.mjs';
const [, , extensionRoot, listFile, outFile] = process.argv; const urls = JSON.parse(await readFile(listFile, 'utf8'));
const profile = await mkdtemp(path.join(os.tmpdir(), 'reading-reader-installed-'));
const browser = await chromium.launchPersistentContext(profile, { ...launchOptions, viewport: { width: 1280, height: 800 }, locale: 'zh-CN', args: [`--disable-extensions-except=${extensionRoot}`, `--load-extension=${extensionRoot}`] });
const out = { extensionRoot, startedAt: new Date().toISOString(), checks: [], pages: [] };
const check = (name, ok, detail = '') => { out.checks.push({ name, ok: Boolean(ok), detail: String(detail).slice(0, 300) }); console.log(ok ? 'PASS' : 'FAIL', name, detail ? '· ' + String(detail).slice(0, 140) : ''); };
const HOVER = [1270, 800 * 0.42 + 12];
const shot = (page, name) => page.screenshot({ path: outFile.replace(/\.json$/, '') + '-' + name + '.png' }).catch(() => {});
try {
  let worker = browser.serviceWorkers()[0] || await browser.waitForEvent('serviceworker');
  const sw = async (fn, arg) => { worker = browser.serviceWorkers()[0] || worker; return worker.evaluate(fn, arg); };
  const extensionId = new URL(worker.url()).host;
  await sw(() => Store.set({ cardDebug: true }));
  const shadow = async page => { const cdp = await page.context().newCDPSession(page); const { root } = await cdp.send('DOM.getDocument', { depth: -1, pierce: true });
    let found = null; const walk = node => { if (node.localName === 'reading-reader-layer') found = node.shadowRoots?.[0]; for (const child of [...(node.children || []), ...(node.shadowRoots || [])]) walk(child); }; walk(root);
    const nodes = []; const collect = node => { nodes.push(node); for (const child of node.children || []) collect(child); }; if (found) collect(found);
    const textOf = node => node.nodeType === 3 ? node.nodeValue : node.localName === 'style' ? '' : (node.children || []).map(textOf).join(' ');
    return { exists: Boolean(found), text: found ? textOf(found).replace(/\s+/g, ' ').trim() : '', textOf,
      find: (cls, text) => nodes.filter(n => (n.attributes || []).some((a, i, all) => a === 'class' && all[i + 1].split(' ').includes(cls)) && (text == null || textOf(n).includes(text))),
      click: async node => { await cdp.send('DOM.scrollIntoViewIfNeeded', { nodeId: node.nodeId }).catch(() => {}); const { model: box } = await cdp.send('DOM.getBoxModel', { nodeId: node.nodeId }); const q = box.content; await page.mouse.click((q[0] + q[2]) / 2, (q[1] + q[5]) / 2); } };
  };
  const waitFor = async (page, test, ms) => { const end = Date.now() + ms; let s; while (Date.now() < end) { s = await shadow(page); if (test(s)) return s; await page.waitForTimeout(400); } return s; };
  const visit = async (url, waitMs = 25000) => { const page = await browser.newPage(), started = Date.now(); const row = { url }; page.on('console', m => { if (m.text().startsWith('[reading-reader]')) row.skip = m.text().slice(17); });
    await sw(() => { globalThis.__readingReaderTrace = []; });
    try { await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 }); } catch (error) { row.error = String(error.message).slice(0, 160); }
    row.finalUrl = page.url(); row.title = await page.title().catch(() => '');
    const s = await waitFor(page, s => s.exists || (Boolean(row.skip) && !/too-short|没有取到足够的正文/.test(row.skip)), waitMs); row.tab = s.exists; row.tabMs = s.exists ? Date.now() - started : null; row.tabText = s.text.slice(0, 40); return { page, row }; };
  const openCard = async (page, row) => { await page.bringToFront(); await page.mouse.move(600, 300); await page.mouse.move(...HOVER); const t = Date.now();
    const s = await waitFor(page, s => s.find('levels').length && !s.text.includes('正在读这一页'), 45000); row.cardMs = Date.now() - t; return s; };
  const level = async (page, index, busy) => { let s = await shadow(page); const node = s.find('levels')[0]?.children?.[index]; if (!node) return null; await s.click(node); await page.waitForTimeout(500);
    s = await waitFor(page, s => !s.text.includes(busy), 60000); return (s.find('body')[0] ? s.textOf(s.find('body')[0]) : s.text).replace(/\s+/g, ' ').trim(); };
  const trace = () => sw(() => (globalThis.__readingReaderTrace || []).map(t => ({ kind: t.kind, genre: t.genre, served: t.served, sent: t.sent?.length, blocks: t.blocks?.length })));

  // 1. installed build and its own connection file
  const info = await sw(async () => ({ version: chrome.runtime.getManifest().version, stats: await globalThis.__readingReaderBackend.handle({ type: 'reader-stats' }, {}) }));
  out.version = info.version; out.connection = info.stats;
  check('installed version is 1.2.x', /^1\.2\./.test(info.version), info.version);
  check('card model connection comes from the installed file, with a key', info.stats.configured && info.stats.keyConfigured, `${info.stats.format} ${info.stats.endpoint} ${info.stats.model}`);

  // 2. popup: shows the connection without the key, and the test button reaches the model
  const popup = await browser.newPage(); await popup.goto(`chrome-extension://${extensionId}/popup.html`); await popup.waitForTimeout(1500);
  const shown = await popup.evaluate(() => ({ endpoint: document.getElementById('reader-endpoint').value, model: document.getElementById('reader-model').value, key: document.getElementById('reader-api-key').value, hint: document.getElementById('reader-api-key').placeholder, enabled: document.getElementById('reader-enabled').checked, log: document.getElementById('reader-log-enabled').checked }));
  check('popup shows endpoint and model, never the key', shown.endpoint === info.stats.endpoint && shown.model === info.stats.model && shown.key === '' && shown.hint.includes('已保存'), JSON.stringify(shown));
  check('defaults: cards on, reading log off', shown.enabled === true && shown.log === false);
  await popup.evaluate(() => { document.querySelector('.reader-connection').open = true; }); await popup.click('#reader-test');
  await popup.waitForFunction(() => { const t = document.getElementById('reader-result').textContent; return t && !t.includes('正在测试'); }, null, { timeout: 60000 }).catch(() => {});
  const tested = await popup.evaluate(() => document.getElementById('reader-result').textContent); check('popup "测试连接" succeeds', /通|成功|ms|毫秒|秒/.test(tested) && !/失败|无效|连不上/.test(tested), tested);

  // 3. an English article: word glosses and the card work together; all four levels; jumps
  { const { page, row } = await visit(urls.article); row.role = 'article'; const before = await page.evaluate(() => document.body.innerText.length);
    check('article: tab appears', row.tab, `${row.tabText} · ${row.tabMs} ms`);
    if (row.tab) {
      let s = await openCard(page, row); row.points = s.find('body')[0] ? s.textOf(s.find('body')[0]).replace(/\s+/g, ' ').trim() : s.text;
      check('article: hover opens the card with key points', s.find('item').length >= 2 && s.find('src').length >= 1, `${s.find('item').length} items, ${s.find('src').length} paragraph numbers, ${row.cardMs} ms`);
      row.oneLine = await level(page, 0, '正在读这一页'); check('level 一句话', row.oneLine && row.oneLine.length > 8, row.oneLine);
      await level(page, 1, '正在读这一页'); await shot(page, 'points'); s = await shadow(page); row.jumps = [];
      for (let i = 0; i < Math.min(6, s.find('src').length); i++) { s = await shadow(page); const src = s.find('src')[i]; await s.click(src); await page.waitForTimeout(1300);
        row.jumps.push({ id: s.textOf(src), ...(await page.evaluate(() => ({ text: [...(CSS.highlights.get('reading-reader-flash') || [])].map(r => r.toString()).join('').slice(0, 80), y: Math.round(scrollY) }))) }); }
      check('every paragraph number clicked jumps to the source and marks it', row.jumps.length > 0 && row.jumps.every(j => j.text.length > 10), row.jumps.map(j => `¶${j.id}${j.text.length > 10 ? '✓' : '✗'}@${j.y}`).join(' '));
      row.outline = await level(page, 2, '正在整理结构'); check('level 框架 lists sections', row.outline && row.outline.length > 20 && !/失败|出错/.test(row.outline), row.outline);
      s = await shadow(page); const sec = s.find('row')[1] || s.find('row')[0];
      if (sec) { await s.click(sec); await page.waitForTimeout(1200); const hit = await page.evaluate(() => { const r = [...(CSS.highlights.get('reading-reader-flash') || [])][0]; return { text: (r?.toString() || '').slice(0, 100), tag: r?.startContainer.nodeName || '' }; }); row.sectionJump = { title: s.textOf(sec), ...hit }; await shot(page, 'outline');
        check('section row jumps to its heading in the page', hit.text.length > 3 && /^H\d$/.test(hit.tag), `"${row.sectionJump.title}" → <${hit.tag}> "${hit.text.slice(0, 50)}"`); }
      row.close = await level(page, 3, '正在整理结构'); const must = await page.evaluate(() => (CSS.highlights.get('reading-reader-must') || { size: 0 }).size); await shot(page, 'close');
      check('level 精读 lists paragraphs and marks them on the page', row.close && row.close.length > 20 && must > 0, `${must} marked · ${row.close?.slice(0, 80)}`);
      await page.keyboard.press('Escape'); await page.waitForTimeout(400); s = await shadow(page);
      check('Escape closes the panel and clears marks', !(await page.evaluate(() => CSS.highlights.has('reading-reader-must'))) && s.exists);
      row.trace = await trace(); const served = row.trace.find(t => t.served)?.served; check('answers come from the configured model', !served || served.includes('deepseek'), served || 'no served name in trace');
    }
    await page.mouse.move(600, 400); await page.mouse.wheel(0, 500); await page.waitForTimeout(9000);
    row.gloss = await page.evaluate(() => ({ inline: document.querySelectorAll('[data-reading-gloss], .reading-gloss, reading-gloss, rt.reading-gloss-rt').length, anyAttr: [...document.querySelectorAll('*')].filter(n => [...n.attributes].some(a => a.name.startsWith('data-reading'))).length, highlights: [...CSS.highlights.keys()] }));
    out.pages.push(row); row.textLenBefore = before;
    // revisit: cache
    const again = await visit(urls.article); const t2 = await trace(); again.row.role = 'article revisit'; again.row.trace = t2; out.pages.push(again.row);
    check('revisit is served from the local cache (no new model call)', again.row.tab && t2.length === 0, `tab after ${again.row.tabMs} ms, ${t2.length} model calls`);
    if (again.row.tab) { const s = await openCard(again.page, again.row); const on = s.find('levels')[0]?.children?.[3]?.attributes?.join(' ') || ''; check('last chosen level (精读) is remembered for this genre', /true|\bon\b/.test(on), on); }
    await again.page.close(); await page.close(); }

  // 4. word-gloss page together with cards
  if (urls.gloss) { const { page, row } = await visit(urls.gloss); row.role = 'gloss+card'; await page.bringToFront(); await page.mouse.move(600, 400); await page.mouse.wheel(0, 300); await page.waitForTimeout(12000);
    row.gloss = await page.evaluate(() => { const names = new Set(); for (const n of document.querySelectorAll('*')) { if (n.localName.includes('reading')) names.add(n.localName); for (const a of n.attributes) if (a.name.includes('reading')) names.add('@' + a.name); for (const c of n.classList) if (c.includes('reading') || c.includes('gloss')) names.add('.' + c); } return { marks: [...names].slice(0, 20), highlights: [...CSS.highlights.keys()] }; });
    check('word glosses still appear on a page that also has a card', row.gloss.marks.some(m => !m.includes('reader')) || row.gloss.highlights.some(h => !h.includes('reader')), JSON.stringify(row.gloss)); check('…and that page has its card tab', row.tab, row.tabText || row.skip);
    out.pages.push(row); await page.close(); }

  // 5. Chinese articles
  for (const url of urls.articleZh || []) { const { page, row } = await visit(url); row.role = 'zh article';
    if (row.tab) { const s = await openCard(page, row); row.points = s.find('body')[0] ? s.textOf(s.find('body')[0]).replace(/\s+/g, ' ').trim() : s.text; row.oneLine = await level(page, 0, '正在读这一页'); await shot(page, 'zh-' + new URL(url).host.split('.').at(-2) + '-line'); row.outline = await level(page, 2, '正在整理结构'); await level(page, 1, '正在读这一页'); await shot(page, 'zh-' + new URL(url).host.split('.').at(-2) + '-points'); row.trace = await trace(); }
    row.source = await page.evaluate(() => (globalThis.document.body.innerText || '').slice(0, 6000)).catch(() => '');
    check('zh article gets a card: ' + new URL(url).host, row.tab && row.points && row.points.length > 40, row.tab ? row.oneLine : row.skip || row.error || 'no tab'); out.pages.push(row); await page.close(); }

  // 6. login walls and feeds: expected to get nothing
  for (const url of urls.walls || []) { const { page, row } = await visit(url, 15000); row.role = 'wall'; row.trace = await trace(); check('no card on ' + new URL(url).host + new URL(url).pathname.slice(0, 20), !row.tab, row.tab ? row.tabText : row.skip || 'nothing'); out.pages.push(row); await page.close(); }

  // 7. a non-document page; manual trigger from the popup; per-site block
  { const { page, row } = await visit(urls.none, 15000); row.role = 'none'; check('non-document page: no tab', !row.tab, row.skip || row.tabText);
    await page.bringToFront(); const tabId = await sw(async () => (await chrome.tabs.query({ active: true })).at(-1).id);
    const forced = await sw(id => chrome.tabs.sendMessage(id, { type: 'reader-force' }), tabId).catch(e => ({ error: String(e) })); const s = await waitFor(page, s => s.exists, 8000);
    check('manual "为当前网页生成卡片" builds a generic card', forced?.ok && s.exists, JSON.stringify(forced).slice(0, 120));
    if (s.exists) { const s2 = await waitFor(page, s => s.find('foot').length > 0 && !s.text.includes('正在读这一页'), 45000); row.forcedCard = s2.text.slice(0, 400); const block = s2.find('foot')[0]?.children?.find(n => s2.textOf(n).includes('这个网站不再显示'));
      if (block) { await s2.click(block); await page.waitForTimeout(800); const list = await sw(async () => (await Store.get({ cardBlockedSites: [] })).cardBlockedSites); check('"这个网站不再显示" removes the tab and stores the site', !(await shadow(page)).exists && list.includes(new URL(page.url()).origin), JSON.stringify(list));
        await sw(() => Store.set({ cardBlockedSites: [] })); } else check('"这个网站不再显示" button found', false); }
    out.pages.push(row); await page.close(); }

  // 8. popup switches: cards off → nothing; reading log on → one local row
  await popup.bringToFront(); await popup.uncheck('#reader-enabled'); await popup.waitForTimeout(300);
  { const { page, row } = await visit(urls.articleZh?.[0] || urls.article, 8000); row.role = 'switch off'; await page.waitForTimeout(4000); row.trace = await trace(); check('cards switched off in the popup: no tab, no model call', !row.tab && row.trace.length === 0, row.skip); out.pages.push(row); await page.close(); }
  await popup.bringToFront(); await popup.check('#reader-enabled'); await popup.check('#reader-log-enabled'); await popup.waitForTimeout(300);
  { const { page, row } = await visit(urls.article); row.role = 'log on'; await page.bringToFront(); await page.mouse.move(600, 400); await page.mouse.wheel(0, 700); await page.waitForTimeout(3000); await page.evaluate(() => dispatchEvent(new Event('pagehide'))); await page.waitForTimeout(600);
    const rows = await sw(() => dbStore('pages', 'readonly', store => store.getAll()));
    row.logRows = rows; check('reading log on: one local row, no query string, no page text', rows.length === 1 && !rows[0].url.includes('?') && !('text' in rows[0]) && !('blocks' in rows[0]), JSON.stringify(rows[0] || {}).slice(0, 220)); out.pages.push(row); await page.close(); }
  await popup.bringToFront(); await popup.uncheck('#reader-log-enabled'); await popup.reload(); await popup.waitForTimeout(1200);
  out.statsLine = await popup.evaluate(() => document.getElementById('reader-stats').textContent); check('popup shows today\'s usage', /今天自动判断 \d+\/\d+ 次/.test(out.statsLine), out.statsLine);

  // 9. the other wire format through the popup form (same host keeps the saved key), then back to the installed file
  if (urls.anthropicEndpoint) { await popup.evaluate(() => { document.querySelector('.reader-connection').open = true; }); await popup.selectOption('#reader-format', 'anthropic'); await popup.fill('#reader-endpoint', urls.anthropicEndpoint); await popup.click('#reader-save');
    await popup.waitForFunction(() => /已保存|失败|无效/.test(document.getElementById('reader-result').textContent), null, { timeout: 15000 }).catch(() => {}); const saved = await popup.evaluate(() => document.getElementById('reader-result').textContent);
    await popup.click('#reader-test'); await popup.waitForFunction(() => { const t = document.getElementById('reader-result').textContent; return t && !t.includes('正在测试') && !t.includes('已保存'); }, null, { timeout: 60000 }).catch(() => {});
    out.anthropic = { saved, tested: await popup.evaluate(() => document.getElementById('reader-result').textContent) }; check('Anthropic-format endpoint: save and test from the popup', /已保存/.test(saved) && !/失败|无效|连不上|\b40\d\b/.test(out.anthropic.tested), out.anthropic.tested);
    await sw(() => privateStore('readwrite', s => s.delete('readerConnection'))); }
  await popup.close();
} catch (error) { check('run completed', false, error.stack || error.message); }
finally { await browser.close(); await rm(profile, { recursive: true, force: true }); }
out.passed = out.checks.filter(c => c.ok).length; out.failed = out.checks.filter(c => !c.ok).length;
await writeFile(outFile, JSON.stringify(out, null, 1)); console.log(`\n${out.passed} passed, ${out.failed} failed → ${outFile}`);
process.exit(out.failed ? 1 : 0);
