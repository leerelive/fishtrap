#!/usr/bin/env node
// Full-page translation on real pages: real extension, isolated Chromium, real model.
// Reports how many headings vs paragraphs got a translation, and status text.
// usage: node script/probe_page_translate.mjs <label> [waitMs=90000] [only,...]
import { chromium } from 'playwright';
import { mkdtemp, rm, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { project, launchOptions } from './test_context_ui.mjs';
const [label = 'pt', waitArg = '90000', onlyArg = ''] = process.argv.slice(2);
const only = onlyArg.split(',').filter(Boolean), out = path.join(project, 'logs/page-translate', label); await mkdir(out, { recursive: true });
const sites = [
  ['wikipedia', 'https://en.wikipedia.org/wiki/Photosynthesis'],
  ['dankoe-dark', 'https://letters.thedankoe.com/p/how-to-fix-your-entire-life-in-1'],
  ['arxiv-html', 'https://arxiv.org/html/1706.03762v7'],
  ['paulgraham', 'https://paulgraham.com/greatwork.html'],
  ['mdn', 'https://developer.mozilla.org/en-US/docs/Web/JavaScript/Guide/Closures'],
  ['react-dev', 'https://react.dev/learn/thinking-in-react'],
  ['hn-item', 'https://news.ycombinator.com/item?id=50634426'],
  ['github-readme', 'https://github.com/karpathy/nanoGPT'],
].filter(([n]) => !only.length || only.includes(n));
const ext = path.join(project, 'extension'), profile = await mkdtemp(path.join(os.tmpdir(), 'gloss-pt-'));
const browser = await chromium.launchPersistentContext(profile, { ...launchOptions, viewport: { width: 1280, height: 900 }, args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`] });
const rows = [];
try {
  const worker = browser.serviceWorkers()[0] || await browser.waitForEvent('serviceworker');
  await worker.evaluate(() => Store.set({ pageTranslationEnabled: true, glossEnabled: true, senseAllSites: true }));
  for (const [name, url] of sites) {
    const page = await browser.newPage(), row = { name }; rows.push(row);
    try {
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 }); await page.waitForTimeout(5000);
      await page.bringToFront();
      const tabId = await worker.evaluate(async () => (await chrome.tabs.query({ active: true }))[0]?.id); row.tabId = tabId;
      row.start = await worker.evaluate(id => chrome.tabs.sendMessage(id, { type: 'page-translate' }), tabId).catch(e => ({ err: String(e) }));
      const t0 = Date.now(); let st;
      while (Date.now() - t0 < Number(waitArg)) { await page.waitForTimeout(3000); st = await worker.evaluate(id => chrome.tabs.sendMessage(id, { type: 'page-status' }), tabId).catch(e => ({ err: String(e) })); if (st && !st.running && st.total) break; }
      row.status = st; row.ms = Date.now() - t0;
      row.counts = await page.evaluate(() => {
        const out = {}; for (const el of document.querySelectorAll('[data-local-gloss="translation"]')) { const prev = el.previousElementSibling; const tag = prev ? prev.tagName.toLowerCase() : 'none'; out[tag] = (out[tag] || 0) + 1; }
        const paras = [...document.querySelectorAll('p')].filter(p => (p.textContent || '').trim().length > 80 && p.getClientRects().length).length;
        const heads = [...document.querySelectorAll('h1,h2,h3,h4')].filter(h => h.getClientRects().length).length;
        const own = el => el.closest('[data-local-gloss],#local-gloss-host,reading-gloss-layer');
        const orphan = [...document.querySelectorAll('div,span,section,article')].filter(el => !own(el) && el.getClientRects().length && [...el.childNodes].some(n => n.nodeType === 3 && n.nodeValue.trim().length > 60) && !el.closest('p,li,h1,h2,h3,h4,h5,h6,blockquote,td,pre,code,nav,header,footer')).length;
        return { translatedAfter: out, visibleLongParagraphs: paras, visibleHeadings: heads, textInDivsNotCovered: orphan };
      });
      row.panel = await page.evaluate(() => document.getElementById('local-gloss-host')?.shadowRoot?.textContent?.slice(0, 200) || '');
      await page.screenshot({ path: path.join(out, name + '.png') });
    } catch (e) { row.fatal = String(e.message).slice(0, 200); }
    console.log(JSON.stringify(row)); await page.close();
  }
} finally { await browser.close(); await rm(profile, { recursive: true, force: true }); }
await writeFile(path.join(out, 'report.json'), JSON.stringify(rows, null, 2));
