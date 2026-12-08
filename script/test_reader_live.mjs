#!/usr/bin/env node
// Page cards against the real cloud model on real pages, in an isolated Chromium (never the daily browser).
// Collects for each URL: did a tab appear, the genre, timings, the card and the deep result together with the extracted
// paragraphs, so the output can be read against the source. This measures nothing by itself: content must be read by a person.
// Usage: READER_ENDPOINT=... READER_MODEL=... [READER_FORMAT=anthropic|openai] READER_KEY_JSON=<file>:<dot.path> node script/test_reader_live.mjs urls.json out.json
import { readFile, writeFile, mkdtemp, rm } from 'node:fs/promises';
import path from 'node:path'; import os from 'node:os';
import { chromium } from 'playwright';
import { project, launchOptions } from './test_context_ui.mjs';
const [, , listFile, outFile] = process.argv; const urls = JSON.parse(await readFile(listFile, 'utf8'));
let apiKey = process.env.READER_API_KEY || '';
if (!apiKey && process.env.READER_KEY_JSON) { const [file, dots] = process.env.READER_KEY_JSON.split(':'); apiKey = dots.split('.').reduce((o, k) => o?.[k], JSON.parse(await readFile(file.replace(/^~/, os.homedir()), 'utf8'))) || ''; }
if (!apiKey || !process.env.READER_ENDPOINT || !process.env.READER_MODEL) throw new Error('READER_ENDPOINT, READER_MODEL and a key are required');
const connection = { format: process.env.READER_FORMAT || 'anthropic', endpoint: process.env.READER_ENDPOINT, model: process.env.READER_MODEL, apiKey };
const extensionRoot = path.join(project, 'extension'), profile = await mkdtemp(path.join(os.tmpdir(), 'reading-reader-live-'));
const browser = await chromium.launchPersistentContext(profile, { ...launchOptions, viewport: { width: 1280, height: 800 }, locale: 'zh-CN', args: [`--disable-extensions-except=${extensionRoot}`, `--load-extension=${extensionRoot}`] });
const out = [];
try {
  let worker = browser.serviceWorkers()[0] || await browser.waitForEvent('serviceworker');
  await worker.evaluate(async connection => { await Store.set({ glossEnabled: false, reviewEnabled: false, cardDebug: true }); await privateStore('readwrite', s => s.put(connection, 'readerConnection')); }, connection);
  const layerText = async page => { const cdp = await page.context().newCDPSession(page); try { const { root } = await cdp.send('DOM.getDocument', { depth: -1, pierce: true });
      let found = null; const walk = n => { if (n.localName === 'reading-reader-layer') found = n.shadowRoots?.[0]; for (const c of [...(n.children || []), ...(n.shadowRoots || [])]) walk(c); }; walk(root);
      const text = n => n.nodeType === 3 ? n.nodeValue : n.localName === 'style' ? '' : (n.children || []).map(text).join(' '); return found ? text(found).trim() : null; } finally { await cdp.detach().catch(() => {}); } };
  for (const item of urls) {
    const row = { url: item.url, expect: item.expect || '' }, page = await browser.newPage(), started = Date.now();
    try {
      worker = browser.serviceWorkers()[0] || worker; await worker.evaluate(async () => { globalThis.__readingReaderTrace = []; await Store.set({ cardLevelByGenre: {} }); });
      page.on('console', m => { if (m.text().startsWith('[reading-reader]')) row.skip = m.text().slice(17); });
      await page.goto(item.url, { waitUntil: 'domcontentloaded', timeout: 45000 }); row.loadMs = Date.now() - started; row.title = await page.title();
      let text = null; const deadline = Date.now() + 22000;
      while (Date.now() < deadline) { text = await layerText(page); if (text) break; await page.waitForTimeout(500); }
      row.tab = Boolean(text); row.tabMs = text ? Date.now() - started - row.loadMs : null; row.tabText = text ? text.slice(0, 40) : '';
      if (text) {
        await page.mouse.move(1270, 800 * 0.42 + 12); const cardDeadline = Date.now() + 40000;
        while (Date.now() < cardDeadline) { text = await layerText(page); if (text && !text.includes('正在读这一页')) break; await page.waitForTimeout(400); }
        row.cardMs = Date.now() - started - row.loadMs; row.panelText = text;
        const cdp = await page.context().newCDPSession(page); const { root } = await cdp.send('DOM.getDocument', { depth: -1, pierce: true });
        let levels = null; const walk = n => { if ((n.attributes || []).some((a, i, all) => a === 'class' && all[i + 1] === 'levels')) levels = n; for (const c of [...(n.children || []), ...(n.shadowRoots || [])]) walk(c); }; walk(root);
        const boxOf = id => cdp.send('DOM.getBoxModel', { nodeId: id }).catch(() => null);
        if (levels?.children?.[2] && await boxOf(levels.children[2].nodeId)) { const { model: box } = await boxOf(levels.children[2].nodeId); const q = box.content, t = Date.now(); await page.mouse.click((q[0] + q[2]) / 2, (q[1] + q[5]) / 2);
          const deepDeadline = Date.now() + 40000; while (Date.now() < deepDeadline) { text = await layerText(page); if (text && !text.includes('正在整理结构')) break; await page.waitForTimeout(400); } row.deepMs = Date.now() - t; row.outlineText = text; }
        await cdp.detach().catch(() => {});
      }
      worker = browser.serviceWorkers()[0] || worker; row.trace = await worker.evaluate(() => globalThis.__readingReaderTrace || []);
      row.pageHtmlUntouched = await page.evaluate(() => !document.querySelector('[data-reading-reader]'));
    } catch (error) { row.error = String(error.message).slice(0, 200); }
    await page.waitForTimeout(1500);
    out.push(row); await page.close();
    console.log((row.tab ? 'TAB ' : row.error ? 'ERR ' : 'none').padEnd(5), String(row.trace?.find(t => t.kind === 'judge')?.genre || '-').padEnd(10), String(row.tabMs ?? '-').padEnd(6), String(row.cardMs ?? '-').padEnd(6), String(row.skip || '').padEnd(16), item.expect?.padEnd(9) || '', item.url.slice(0, 80));
  }
} finally { await browser.close(); await rm(profile, { recursive: true, force: true }); }
await writeFile(outFile, JSON.stringify(out, null, 1));
