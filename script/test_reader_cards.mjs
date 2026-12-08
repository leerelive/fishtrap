#!/usr/bin/env node
// 1.2.0 page cards: real extension in isolated Chromium with a mocked cloud model (engineering checks only, never content quality).
// Checks: the model decides which pages get a tab; local gates send nothing for private/password/short pages; card items keep only
// valid paragraph numbers; unsupported numbers are marked; jumps and highlights never edit the page; results are cached;
// switches, per-site block, manual trigger and the opt-in local log work.
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtemp, rm, cp } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { chromium } from 'playwright';
import { project, launchOptions, startFixtureServer } from './test_context_ui.mjs';

// Work on a copy without connection.local.json, so a key installed on this machine never reaches the mock run.
const extensionRoot = await mkdtemp(path.join(os.tmpdir(), 'reading-reader-ext-'));
await cp(path.join(project, 'extension'), extensionRoot, { recursive: true, filter: source => path.basename(source) !== 'connection.local.json' });
const fixture = await startFixtureServer(), profile = await mkdtemp(path.join(os.tmpdir(), 'reading-reader-'));
const calls = [];
const model = http.createServer((req, res) => {
  const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': 'POST,OPTIONS' };
  if (req.method === 'OPTIONS') { res.writeHead(204, cors); res.end(); return; }
  let raw = ''; req.on('data', chunk => { raw += chunk; }); req.on('end', () => {
    const body = JSON.parse(raw), system = body.messages[0].content, user = body.messages[1].content; let out, kind;
    if (system.startsWith('You label the genre')) { kind = 'judge'; out = { genre: /"url":"[^"]*\/index/.test(user) ? 'none' : 'news' }; }
    else if (system.includes('read_closely')) { kind = 'deep'; out = { sections: [{ title: '开头', start: 0 }, { title: '第二部分', start: 6 }, { title: '不存在的段', start: 999 }], read_closely: [{ id: 6, why: '标题段，应被过滤' }, { id: 8, why: '这里给出了关键数字。' }] }; }
    else { kind = 'card'; const schema = JSON.parse(system.slice(system.indexOf('JSON Schema：') + 12, system.lastIndexOf('只输出一个 JSON 对象')).trim()); out = {};
      for (const key of Object.keys(schema.properties)) out[key] = key === 'one_line' ? '某公司在 12 月 3 日发布了新模型。' : key === 'open' ? { text: '', src: [] } : { text: key === 'detail' ? '新模型的成绩是 99.9%，高于上一代的 61.5%。' : '关于 ' + key + ' 的一句话。', src: key === 'what' ? [1, 999] : [8] }; }
    calls.push({ kind, auth: req.headers.authorization || '', user });
    const text = kind === 'card' ? '```json\n' + JSON.stringify(out) + '\n```' : JSON.stringify(out);
    res.writeHead(200, { 'Content-Type': 'application/json', ...cors }); res.end(JSON.stringify({ model: body.model, choices: [{ message: { content: text } }] }));
  });
});
await new Promise(resolve => model.listen(0, '127.0.0.1', resolve));
const modelUrl = `http://127.0.0.1:${model.address().port}/v1/chat/completions`;

const sentence = '这家公司在周三的发布会上介绍了新一代模型的训练方法和评测结果，并回答了记者关于安全与成本的提问。';
const paragraphs = Array.from({ length: 12 }, (_, i) => i === 5 ? '<h2>第二部分：评测结果</h2>' : i === 7 ? `<p>在公开基准上，新模型的成绩是 61.5%，发布日期为 12 月 3 日。${sentence}</p>` : `<p>第 ${i + 1} 段。${sentence.repeat(4)}</p>`).join('');
const article = extra => `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>新模型发布：训练方法与评测结果</title><body><nav><ul><li>第二部分：评测结果</li></ul></nav><article style="font:18px/1.9 serif;max-width:720px;margin:auto"><h1>新模型发布：训练方法与评测结果</h1>${paragraphs}${extra || ''}</article></body></html>`;
const indexPage = `<!doctype html><meta charset="utf-8"><title>首页</title><body>${Array.from({ length: 60 }, (_, i) => `<p><a href="/a${i}">栏目 ${i} 的一条很长很长的新闻标题，点击进入阅读全文内容</a></p>`).join('')}</body>`;
const shortPage = '<!doctype html><meta charset="utf-8"><title>短</title><body><p>只有一句话的页面。</p></body>';

const browser = await chromium.launchPersistentContext(profile, { ...launchOptions, viewport: { width: 1280, height: 800 }, args: [`--disable-extensions-except=${extensionRoot}`, `--load-extension=${extensionRoot}`] });
const checks = [];
try {
  const worker = browser.serviceWorkers()[0] || await browser.waitForEvent('serviceworker');
  const configure = connection => worker.evaluate(async connection => { await Store.set({ glossEnabled: false, reviewEnabled: false, cardAllowLocal: true });
    await privateStore('readwrite', s => connection ? s.put(connection, 'readerConnection') : s.delete('readerConnection')); }, connection);
  const open = async (route, body, waitMs = 4200) => { const page = await browser.newPage(); await page.route(fixture.origin + route, r => r.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body }));
    await page.goto(fixture.origin + route); await page.waitForTimeout(waitMs); return page; };
  // The layer uses a closed shadow root; read it through the DevTools protocol, and click by coordinates so events are trusted.
  const shadow = async page => { const cdp = await page.context().newCDPSession(page); const { root } = await cdp.send('DOM.getDocument', { depth: -1, pierce: true });
    let found = null; const walk = node => { if (node.localName === 'reading-reader-layer') found = node.shadowRoots?.[0]; for (const child of [...(node.children || []), ...(node.shadowRoots || [])]) walk(child); }; walk(root);
    const nodes = []; const collect = node => { nodes.push(node); for (const child of node.children || []) collect(child); }; if (found) collect(found);
    const textOf = node => node.nodeType === 3 ? node.nodeValue : (node.children || []).map(textOf).join('');
    return { cdp, exists: Boolean(found), text: found ? textOf(found).replace(/:host[\s\S]*?\}\}/, '') : '', find: (cls, text) => nodes.filter(n => (n.attributes || []).some((a, i, all) => a === 'class' && all[i + 1].split(' ').includes(cls)) && (text == null || textOf(n).includes(text))),
      click: async node => { const { model: box } = await cdp.send('DOM.getBoxModel', { nodeId: node.nodeId }); const q = box.content; await page.mouse.click((q[0] + q[2]) / 2, (q[1] + q[5]) / 2); } };
  };
  const count = kind => calls.filter(c => c.kind === kind).length;

  await configure(null);
  let page = await open('/article', article());
  assert.equal(calls.length, 0, 'no connection: nothing is sent'); assert.equal((await shadow(page)).exists, false, 'no connection: no tab'); await page.close();
  checks.push('without a card-model connection nothing is sent and no tab appears');

  await configure({ format: 'openai', endpoint: modelUrl, model: 'mock-model', apiKey: 'test-key' });
  page = await open('/article', article());
  const before = await page.evaluate(() => document.querySelector('article').innerHTML);
  assert.equal(count('judge'), 1, 'one judge call'); assert.equal(count('card'), 1, 'card is prefetched once the model accepts the page');
  assert.equal(calls[0].auth, 'Bearer test-key'); assert.ok(!calls[0].user.includes('第 9 段'), 'judge sees a compact description, not the full text');
  let s = await shadow(page); assert.ok(s.exists && s.text.includes('新闻') && s.text.includes('分钟'), 'tab shows genre and reading time: ' + s.text.slice(0, 80));
  await page.mouse.move(1270, 800 * 0.42 + 12); await page.waitForTimeout(700);
  s = await shadow(page); assert.ok(s.text.includes('某公司在 12 月 3 日发布了新模型'), 'panel shows the one-line summary'); assert.ok(s.text.includes('发生了什么') && s.text.includes('关键细节'), 'genre facets are shown');
  assert.ok(!s.text.includes('还没定的'), 'empty optional facet is hidden'); assert.ok(!s.find('src', '999').length, 'paragraph numbers that do not exist are dropped');
  assert.ok(s.find('item', '99.9%')[0] && s.find('warn').length >= 1, 'a number that is not in the page is marked for checking');
  { const tabNode = s.find('tab')[0], { model: box } = await s.cdp.send('DOM.getBoxModel', { nodeId: tabNode.nodeId }), q = box.border, at = await s.cdp.send('DOM.getNodeForLocation', { x: Math.round((q[0] + q[2]) / 2), y: Math.round((q[1] + q[5]) / 2) });
    assert.notEqual(at.backendNodeId, tabNode.backendNodeId, 'the open panel is never covered by the tab'); let owner = at.backendNodeId, inside = false; const parents = new Map(); const index = n => { for (const c of n.children || []) { parents.set(c.backendNodeId, n); index(c); } }; index(s.find('panel')[0]);
    inside = owner === s.find('panel')[0].backendNodeId || parents.has(owner); assert.ok(inside, 'the tab position belongs to the open panel'); }
  checks.push('article: tab, hover panel, facets, invalid paragraph numbers dropped, unsupported number marked');

  await s.click(s.find('src', '8')[0]); await page.waitForTimeout(900);
  const flash = await page.evaluate(() => ({ text: [...(CSS.highlights.get('reading-reader-flash') || [])].map(r => r.toString()).join(''), y: scrollY }));
  assert.ok(flash.text.includes('61.5%') && flash.y > 0, 'clicking a paragraph number scrolls to that paragraph and marks it');
  s = await shadow(page); await s.click(s.find('levels')[0].children[2]); await page.waitForTimeout(900);
  s = await shadow(page); assert.equal(count('deep'), 1, 'outline is generated on demand'); assert.ok(s.text.includes('第二部分') && !s.text.includes('不存在的段'), 'outline rows; invalid starts dropped');
  await s.click(s.find('row', '开头')[0]); await page.waitForTimeout(900);
  assert.ok((await page.evaluate(() => [...(CSS.highlights.get('reading-reader-flash') || [])].map(r => r.toString()).join(''))).includes('新模型发布'), 'a section that starts at the first paragraph jumps to it');
  s = await shadow(page); await s.click(s.find('row', '第二部分')[0]); await page.waitForTimeout(900);
  assert.equal(await page.evaluate(() => { const r = [...(CSS.highlights.get('reading-reader-flash') || [])][0]; return r?.startContainer.nodeName + ':' + r?.toString(); }), 'H2:第二部分：评测结果', 'a section jumps to its heading, not to a menu entry with the same words');
  s = await shadow(page);
  await s.click(s.find('levels')[0].children[3]); await page.waitForTimeout(600);
  s = await shadow(page); assert.ok(s.text.includes('这里给出了关键数字') && !s.text.includes('应被过滤'), 'close-reading list never points at a heading');
  const must = await page.evaluate(() => [...(CSS.highlights.get('reading-reader-must') || [])].map(r => r.toString()).join(''));
  assert.ok(must.includes('61.5%'), 'close-reading paragraphs are marked on the page'); assert.equal(count('deep'), 1, 'both deep levels share one call');
  assert.equal(await page.evaluate(() => document.querySelector('article').innerHTML), before, 'page content is never edited');
  await page.keyboard.press('Escape'); await page.waitForTimeout(200);
  assert.equal(await page.evaluate(() => CSS.highlights.has('reading-reader-must')), false, 'Escape closes the panel and clears marks');
  await page.close(); checks.push('jump + flash, outline and close-reading from one deep call, page HTML unchanged, Escape closes');

  const seen = calls.length; page = await open('/article', article());
  assert.equal(calls.length, seen, 'second visit is served from the local cache');
  s = await shadow(page); assert.ok(s.exists, 'cached page still gets its tab');
  await page.mouse.move(1270, 800 * 0.42 + 12); await page.waitForTimeout(700); s = await shadow(page);
  assert.equal(s.find('levels')[0].children[3].attributes.includes('true'), true, 'the level last chosen for this genre is the default next time');
  await page.close(); checks.push('cache hit on revisit; last chosen level per genre becomes the default');

  page = await open('/index', indexPage); assert.equal(count('judge'), 2, 'index page is judged by the model'); assert.equal((await shadow(page)).exists, false, 'model says none: no tab');
  await page.bringToFront(); const tabId = await worker.evaluate(async () => (await chrome.tabs.query({ active: true })).at(-1).id);
  const forced = await worker.evaluate(id => chrome.tabs.sendMessage(id, { type: 'reader-force' }), tabId); await page.waitForTimeout(600);
  assert.ok(forced.ok && (await shadow(page)).text.includes('网页'), 'manual trigger from the popup builds a generic card'); await page.close();
  checks.push('index page: model answers none, no tab; manual trigger still works');

  { const seenJudge = count('judge'); const late = article().replace('<body>', '<body><script>const keep = document.currentScript; addEventListener("DOMContentLoaded", () => { const a = document.querySelector("article"), html = a.innerHTML; a.innerHTML = "<p>加载中</p>"; setTimeout(() => { a.innerHTML = html; }, 4500); });</script>').replace('新模型发布：训练方法与评测结果</title>', '稍后才出现正文的页面</title>');
    page = await open('/late', late, 3200); assert.equal((await shadow(page)).exists, false, 'still empty: no tab yet'); assert.equal(count('judge'), seenJudge, 'still empty: nothing sent');
    await page.waitForTimeout(6500); assert.ok((await shadow(page)).exists, 'text that arrives after loading still gets a tab'); await page.close(); checks.push('a page whose text arrives late is looked at again and gets its tab'); }

  let n = calls.length;
  page = await open('/login', article('<form><input type="password"></form>')); assert.equal(calls.length, n, 'password field: nothing sent'); await page.close();
  page = await open('/short', shortPage); assert.equal(calls.length, n, 'short page: nothing sent'); await page.close();
  await worker.evaluate(() => Store.set({ cardAllowLocal: false }));
  page = await open('/private', article()); assert.equal(calls.length, n, 'private host: nothing sent'); await page.close();
  await worker.evaluate(origin => Store.set({ cardAllowLocal: true, cardBlockedSites: [origin] }), fixture.origin);
  page = await open('/blocked', article()); assert.equal(calls.length, n, 'blocked site: nothing sent'); await page.close();
  await worker.evaluate(() => Store.set({ cardBlockedSites: [], cardEnabled: false }));
  page = await open('/off', article()); assert.equal(calls.length, n, 'switch off: nothing sent'); await page.close();
  checks.push('password field, short page, private host, blocked site, switch off: nothing is sent');

  await worker.evaluate(() => Store.set({ cardEnabled: true, readingLogEnabled: false }));
  page = await open('/log?utm=secret', article()); await page.mouse.wheel(0, 600); await page.waitForTimeout(1500);
  await page.evaluate(() => dispatchEvent(new Event('pagehide'))); await page.waitForTimeout(300);
  const rows = () => worker.evaluate(() => dbStore('pages', 'readonly', store => store.getAll()));
  assert.equal((await rows()).length, 0, 'log is off by default'); await page.close();
  await worker.evaluate(() => Store.set({ readingLogEnabled: true }));
  page = await open('/log?utm=secret', article()); await page.bringToFront(); await page.mouse.move(600, 400); await page.mouse.wheel(0, 600); await page.waitForTimeout(2500);
  await page.evaluate(() => dispatchEvent(new Event('pagehide'))); await page.waitForTimeout(400);
  const logged = await rows(); assert.equal(logged.length, 1, 'one row per page view');
  assert.ok(logged[0].url.endsWith('/log') && !JSON.stringify(logged[0]).includes('secret'), 'URL parameters are not stored'); assert.equal(logged[0].genre, 'news');
  assert.ok(!JSON.stringify(logged[0]).includes('训练方法和评测结果，并回答'), 'page text is not stored'); await page.close();
  checks.push(`reading log: off by default; when on, one row without URL parameters or page text (activeMs ${logged[0].activeMs})`);
} finally { await browser.close(); await fixture.close(); await new Promise(resolve => model.close(resolve)); await rm(profile, { recursive: true, force: true }); await rm(extensionRoot, { recursive: true, force: true }); }
console.log(JSON.stringify({ passed: true, modelCalls: calls.length, checks }, null, 1));
