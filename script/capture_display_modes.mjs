#!/usr/bin/env node
// Screenshots of inline vs overlay display on real public pages (local dictionary only;
// contextual correction disabled, so no model calls). Output: logs/display-modes/<label>/
import { chromium } from 'playwright';
import { mkdtemp, rm, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { project, launchOptions } from './test_context_ui.mjs';
const label = process.argv[2] || new Date().toISOString().replace(/[:.]/g, '-');
// --live: enable contextual correction (real model calls to the configured server) and
// record each note before and after correction.
const live = process.argv.includes('--live');
const out = path.join(project, 'logs/display-modes', label); await mkdir(out, { recursive: true });
const pages = [
  ['wikipedia', 'https://en.wikipedia.org/wiki/Photosynthesis', '#mw-content-text p'],
  ['react-dev', 'https://react.dev/learn/thinking-in-react', 'article p'],
];
const extensionRoot = path.join(project, 'extension'), profile = await mkdtemp(path.join(os.tmpdir(), 'gloss-shot-'));
const browser = await chromium.launchPersistentContext(profile, { ...launchOptions, viewport: { width: 1280, height: 900 },
  args: [`--disable-extensions-except=${extensionRoot}`, `--load-extension=${extensionRoot}`] });
const summary = [];
try {
  const worker = browser.serviceWorkers()[0] || await browser.waitForEvent('serviceworker');
  await worker.evaluate(live => Store.set({ senseAllSites: live, autoContext: false, glossEnabled: true, readingLevel: 'cet4', glossDensity: 'normal' }), live);
  for (const [name, url, selector] of pages) {
    const page = await browser.newPage();
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForTimeout(6000);
    const snap = () => page.evaluate(() => {
      const layer = document.querySelector('reading-gloss-layer')?.shadowRoot;
      const inline = [...document.querySelectorAll('[data-reading-word]')].map(el => ({ word: el.dataset.readingSurface, note: el.querySelector('[data-local-gloss]')?.textContent, sense: el.dataset.readingSense, state: el.dataset.readingCorrection || '', sentence: (el.closest('p,li,td,dd,blockquote,figcaption')?.textContent || '').slice(0, 220) }));
      const phrases = [...document.querySelectorAll('[data-local-gloss="phrase-note"]')].map(el => el.dataset.readingPhrase + '→' + el.textContent);
      const overlay = layer ? [...layer.querySelectorAll('.n')].map(n => ({ note: n.textContent, sense: n.dataset.sense || '', hidden: n.hidden })) : [];
      return { inline, phrases, overlay };
    });
    let before = null, after = null, firstCorrectionMs = null;
    if (live) {
      before = await snap(); const t0 = Date.now();
      for (let i = 0; i < 90; i++) {
        await page.waitForTimeout(1000);
        const now = await snap(); const corrected = now.inline.filter(x => x.sense === 'context').length + now.overlay.filter(x => x.sense === 'context').length;
        if (corrected && firstCorrectionMs === null) firstCorrectionMs = Date.now() - t0;
        after = now;
      }
    }
    const info = await page.evaluate(sel => {
      const layer = document.querySelector('reading-gloss-layer')?.shadowRoot;
      const overlayNotes = layer ? [...layer.querySelectorAll('.n:not([hidden])')].length : 0;
      const inline = document.querySelectorAll('[data-reading-word]').length;
      const words = [...document.querySelectorAll('[data-reading-word]')].slice(0, 40).map(el => [el.dataset.readingSurface, el.querySelector('[data-local-gloss]')?.textContent]);
      const ranges = [...(CSS.highlights.get('reading-words') || [])].slice(0, 40).map(r => r.toString());
      const notes = layer ? [...layer.querySelectorAll('.n:not([hidden])')].slice(0, 40).map(n => n.textContent) : [];
      const first = document.querySelector(sel); if (first) first.scrollIntoView({ block: 'start' });
      return { overlayNotes, inline, words, overlayPairs: ranges.map((r, i) => [r, notes[i]]) };
    }, selector);
    await page.waitForTimeout(800);
    await page.screenshot({ path: path.join(out, name + '.png') });
    summary.push({ name, url, ...info, live, before, after, firstCorrectionMs }); await page.close();
  }
} finally { await browser.close(); await rm(profile, { recursive: true, force: true }); }
await writeFile(path.join(out, 'summary.json'), JSON.stringify(summary, null, 2));
console.log(JSON.stringify(summary.map(({ name, overlayNotes, inline }) => ({ name, overlayNotes, inline }))));
