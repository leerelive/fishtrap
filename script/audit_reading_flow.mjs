#!/usr/bin/env node
// Simulated reader on long real pages: real extension, isolated Chromium, real model.
// Scroll one screen every `dwell` ms; for the glosses on screen, record how many are
// model-confirmed ("context") after 2 s and at the end of the dwell. Also records the
// whole-page share confirmed at the end and every visible gloss for manual reading.
// usage: node script/audit_reading_flow.mjs <label> [screens=10] [dwellMs=8000] [only,...]
import { chromium } from 'playwright';
import { mkdtemp, rm, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { project, launchOptions } from './test_context_ui.mjs';
const [label = 'flow', screensArg = '10', dwellArg = '8000', onlyArg = ''] = process.argv.slice(2);
const screens = Number(screensArg), dwell = Number(dwellArg), only = onlyArg.split(',').filter(Boolean);
const out = path.join(project, 'logs/reading-flow', label); await mkdir(out, { recursive: true });
const sites = [
  ['mdn', 'https://developer.mozilla.org/en-US/docs/Web/JavaScript/Guide/Closures'],
  ['arxiv-html', 'https://arxiv.org/html/1706.03762v7'],
  ['paulgraham', 'https://paulgraham.com/greatwork.html'],
  ['bbc', 'https://www.bbc.com/news/articles/crpdw1qx7jgxo'],
  ['react-dev', 'https://react.dev/learn/thinking-in-react'],
  ['cursor-blog', 'https://cursor.com/en/blog/git-at-any-scale'],
].filter(([name]) => !only.length || only.includes(name));
const onScreen = () => {
  const inView = r => r.bottom > 0 && r.top < innerHeight && r.width > 0;
  const layer = document.querySelector('reading-gloss-layer')?.shadowRoot;
  const ranges = [...(CSS.highlights.get('reading-words') || [])];
  const rows = [];
  for (const el of document.querySelectorAll('[data-reading-word]')) { if (!inView(el.getBoundingClientRect())) continue;
    rows.push({ word: el.dataset.readingSurface || el.firstChild?.textContent || '', note: el.querySelector('[data-local-gloss]')?.textContent || '', sense: el.dataset.readingSense || '', sentence: (el.closest('p,li,td,dd,blockquote')?.textContent || '').replace(/\s+/g, ' ').slice(0, 200) }); }
  if (layer) for (const n of layer.querySelectorAll('.n:not([hidden])')) { const r = n.getBoundingClientRect(); if (!inView(r) || n.classList.contains('p')) continue;
    const near = ranges.find(rg => { const x = rg.getClientRects()[0]; return x && Math.abs(x.left - r.left) < 3 && Math.abs(x.top - r.bottom) < 12; });
    rows.push({ word: near?.toString() || '', note: n.textContent, sense: n.dataset.sense || '', sentence: (near?.startContainer.parentElement?.closest('p,li,td,dd,blockquote')?.textContent || '').replace(/\s+/g, ' ').slice(0, 200) }); }
  return rows;
};
const profile = await mkdtemp(path.join(os.tmpdir(), 'gloss-flow-'));
const browser = await chromium.launchPersistentContext(profile, { ...launchOptions, viewport: { width: 1280, height: 900 },
  args: [`--disable-extensions-except=${extensionRoot()}`, `--load-extension=${extensionRoot()}`] });
function extensionRoot() { return process.env.EXT_DIR || path.join(project, 'extension'); }
const report = [];
try {
  const worker = browser.serviceWorkers()[0] || await browser.waitForEvent('serviceworker');
  await worker.evaluate(() => { globalThis.__flow = []; const native = globalThis.fetch;
    globalThis.fetch = async (input, options) => { const u = String(input?.url || input); if (!/^https?:/.test(u)) return native(input, options); const start = Date.now();
      try { const r = await native(input, options); globalThis.__flow.push({ at: start, ms: Date.now() - start, status: r.status }); return r; } catch (e) { globalThis.__flow.push({ at: start, ms: Date.now() - start, error: String(e.message).slice(0, 50) }); throw e; } }; });
  await worker.evaluate(() => Store.set({ senseAllSites: true, glossEnabled: true, pageTranslationEnabled: false, readingLevel: 'cet4', glossDensity: 'normal', wordsMastered: [], wordsKnown: [], wordsHelp: null }));
  for (const [name, url] of sites) {
    const page = await browser.newPage(), row = { name, url, steps: [] }; report.push(row);
    try {
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
      for (let i = 0; i < 8; i++) { let clicked = false;
        for (const frame of page.frames()) { const b = frame.getByRole('button', { name: /^(Accept( all)?( and Continue)?|I agree|Agree|Got it)$/i }).or(frame.getByText(/^Accept and Continue$/)).first();
          if (await b.isVisible().catch(() => false)) { await b.click().catch(() => {}); clicked = true; break; } }
        if (clicked) break; await page.waitForTimeout(700); }
      await page.waitForTimeout(1500);
      for (let s = 0; s < screens; s++) {
        if (s) await page.mouse.wheel(0, 800);
        await page.waitForTimeout(2000); const early = await page.evaluate(onScreen);
        await page.waitForTimeout(Math.max(0, dwell - 2000)); const late = await page.evaluate(onScreen);
        const share = rows => rows.length ? Math.round(100 * rows.filter(r => r.sense === 'context').length / rows.length) : null;
        row.steps.push({ screen: s, scrollY: await page.evaluate(() => Math.round(scrollY)), visible: late.length, confirmedAt2s: share(early), confirmedAtEnd: share(late), rows: late });
        if (s === 0 || s === Math.floor(screens / 2) || s === screens - 1) await page.screenshot({ path: path.join(out, `${name}-screen${s}.png`) });
      }
      const status = await page.evaluate(() => ({ total: document.querySelectorAll('[data-reading-word]').length + (document.querySelector('reading-gloss-layer')?.shadowRoot?.querySelectorAll('.n:not([hidden])').length || 0) }));
      row.totalGlosses = status.total;
    } catch (e) { row.fatal = String(e.message).slice(0, 200); }
    const net = await worker.evaluate(() => { const rows = globalThis.__flow; globalThis.__flow = []; return rows; });
    row.requests = net.length; row.requestMsP50 = net.map(x => x.ms).sort((a, b) => a - b)[Math.floor(net.length / 2)]; row.requestErrors = net.filter(x => x.error || x.status >= 400).length;
    await page.close();
    console.log(JSON.stringify({ name, requests: row.requests, p50: row.requestMsP50, errors: row.requestErrors }));
    console.log(JSON.stringify({ name, fatal: row.fatal, steps: row.steps.map(s => `${s.visible}:${s.confirmedAt2s}%→${s.confirmedAtEnd}%`).join(' ') }));
  }
} finally { await browser.close(); await rm(profile, { recursive: true, force: true }); }
await writeFile(path.join(out, 'report.json'), JSON.stringify(report, null, 2));
