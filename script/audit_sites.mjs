#!/usr/bin/env node
// Real-site audit: real extension in an isolated Chromium (never the daily Chrome), contextual
// correction ON (real model calls), then per site: screenshots at several scroll positions,
// overlay note↔word alignment measured right after scrolling and after settling, every note
// with its sentence for manual reading, one word card opened. Output: logs/site-audit/<label>/
// usage: node script/audit_sites.mjs <label> [only-name,...]
import { chromium } from 'playwright';
import { mkdtemp, rm, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { project, launchOptions } from './test_context_ui.mjs';
const label = process.argv[2] || 'run', only = (process.argv[3] || '').split(',').filter(Boolean);
const out = path.join(project, 'logs/site-audit', label); await mkdir(out, { recursive: true });
const sites = [
  ['wikipedia', 'https://en.wikipedia.org/wiki/Photosynthesis'],
  ['wikipedia-mass', 'https://en.wikipedia.org/wiki/Mass'],
  ['react-dev', 'https://react.dev/learn/thinking-in-react'],
  ['dankoe-dark', 'https://letters.thedankoe.com/p/how-to-fix-your-entire-life-in-1'],
  ['arxiv-abs', 'https://arxiv.org/abs/1706.03762'],
  ['arxiv-html', 'https://arxiv.org/html/1706.03762v7'],
  ['github-readme', 'https://github.com/karpathy/nanoGPT'],
  ['paulgraham', 'https://paulgraham.com/greatwork.html'],
  ['mdn', 'https://developer.mozilla.org/en-US/docs/Web/JavaScript/Guide/Closures'],
  ['cursor-blog', 'https://cursor.com/en/blog/git-at-any-scale'],
  ['anthropic', 'https://www.anthropic.com/research/how-researchers-use-claude'],
  ['bbc', 'https://www.bbc.com/news/articles/crpdw1qx7jgxo'],
  ['hn-item', 'https://news.ycombinator.com/item?id=50634426'],
].filter(([name]) => !only.length || only.includes(name));
const extensionRoot = path.join(project, 'extension'), profile = await mkdtemp(path.join(os.tmpdir(), 'gloss-audit-'));
const browser = await chromium.launchPersistentContext(profile, { ...launchOptions, viewport: { width: 1280, height: 900 },
  args: [`--disable-extensions-except=${extensionRoot}`, `--load-extension=${extensionRoot}`] });
const summary = [];
// Runs in the page: overlay alignment + per-note data + visible-area stats.
const measure = () => {
  const layer = document.querySelector('reading-gloss-layer')?.shadowRoot;
  const notes = layer ? [...layer.querySelectorAll('.n:not([hidden])')] : [];
  const rects = [...(CSS.highlights.get('reading-words') || [])].flatMap(r => [...r.getClientRects()].slice(0, 1).map(x => ({ x, text: r.toString() })));
  let aligned = 0; const bad = [];
  for (const n of notes) {
    const r = n.getBoundingClientRect(); if (r.bottom < 0 || r.top > innerHeight) continue;
    const hit = rects.find(({ x }) => Math.abs(x.left - r.left) < 3 && x.top - r.bottom > -4 && x.top - r.bottom < 10);
    if (hit) aligned++; else if (!n.classList.contains('p')) bad.push({ note: n.textContent, left: Math.round(r.left), top: Math.round(r.top) });
  }
  const inline = [...document.querySelectorAll('[data-reading-word]')];
  const visibleInline = inline.filter(el => { const r = el.getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight; }).length;
  return { mode: layer ? 'overlay' : 'inline', overlayVisible: notes.length, aligned, misaligned: bad.slice(0, 8), misalignedCount: bad.length,
    inlineTotal: inline.length, visibleInline, scrollY: Math.round(scrollY), height: document.documentElement.scrollHeight };
};
const collect = () => {
  const blockText = el => (el?.closest('p,li,td,dd,blockquote,figcaption,h1,h2,h3,h4,div')?.textContent || '').replace(/\s+/g, ' ').slice(0, 260);
  const inline = [...document.querySelectorAll('[data-reading-word]')].map(el => ({ word: el.dataset.readingSurface || el.firstChild?.textContent, note: el.querySelector('[data-local-gloss]')?.textContent || '', sense: el.dataset.readingSense || '', sentence: blockText(el) }));
  const phrases = [...document.querySelectorAll('[data-local-gloss="phrase-note"]')].map(el => (el.dataset.readingPhrase || '') + '→' + el.textContent);
  const layer = document.querySelector('reading-gloss-layer')?.shadowRoot;
  const ranges = [...(CSS.highlights.get('reading-words') || [])];
  const overlay = layer ? [...layer.querySelectorAll('.n')].map(n => {
    const r = n.getBoundingClientRect();
    const near = ranges.find(rg => { const x = rg.getClientRects()[0]; return x && Math.abs(x.left - r.left) < 3 && Math.abs(x.top - r.bottom) < 12; });
    return { word: near?.toString() || '', note: n.textContent, sense: n.dataset.sense || '', hidden: n.hidden, sentence: near ? blockText(near.startContainer.parentElement) : '' };
  }) : [];
  return { inline, phrases, overlay };
};
try {
  const worker = browser.serviceWorkers()[0] || await browser.waitForEvent('serviceworker');
  await worker.evaluate(() => Store.set({ senseAllSites: true, autoContext: false, glossEnabled: true, clickVocabulary: true,
    pageTranslationEnabled: false, readingLevel: 'cet4', glossDensity: 'normal', wordsMastered: [], wordsKnown: [], wordsHelp: null }));
  for (const [name, url] of sites) {
    const row = { name, url, errors: [], shots: [] }; summary.push(row);
    const page = await browser.newPage(); page.on('pageerror', e => row.errors.push(String(e.message).slice(0, 200)));
    try {
      const t0 = Date.now();
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
      await page.waitForTimeout(2000);
      // Dismiss cookie/consent dialogs the way a reader would, so they don't hide the article.
      for (let i = 0; i < 6 && !row.consent; i++) {
        for (const frame of page.frames()) { const button = frame.getByRole('button', { name: /^(Accept( all)?( and Continue)?|I agree|Agree|OK|Got it|接受所有 Cookie)$/i }).or(frame.getByText(/^Accept and Continue$/)).first();
          if (await button.isVisible().catch(() => false)) { await button.click().catch(() => {}); row.consent = true; break; } }
        if (!row.consent) await page.waitForTimeout(1000);
      }
      await page.waitForTimeout(1500);
      row.firstScreen = await page.evaluate(measure);
      await page.screenshot({ path: path.join(out, `${name}-0-top.png`) }); row.shots.push(`${name}-0-top.png`);
      // Let corrections arrive (up to 60 s, stop early once nothing changes for 8 s).
      let last = '', stable = 0, firstContextMs = null;
      for (let i = 0; i < 60 && stable < 8; i++) {
        await page.waitForTimeout(1000);
        const s = await page.evaluate(() => [...document.querySelectorAll('[data-reading-sense="context"]')].length + '|' + [...(document.querySelector('reading-gloss-layer')?.shadowRoot?.querySelectorAll('.n[data-sense="context"]') || [])].length + '|' + document.querySelectorAll('[data-reading-word]').length);
        if (firstContextMs === null && !/^0\|0\|/.test(s)) firstContextMs = Date.now() - t0;
        stable = s === last ? stable + 1 : 0; last = s;
      }
      row.firstContextMs = firstContextMs;
      row.settledTop = await page.evaluate(measure);
      await page.screenshot({ path: path.join(out, `${name}-1-settled.png`) }); row.shots.push(`${name}-1-settled.png`);
      // Scroll through the page: measure immediately (≈150 ms) and after settling.
      row.scroll = [];
      const height = await page.evaluate(() => document.documentElement.scrollHeight);
      for (const [i, frac] of [0.25, 0.5].entries()) {
        await page.mouse.wheel(0, Math.round(height * frac) - await page.evaluate(() => scrollY));
        await page.waitForTimeout(150); const quick = await page.evaluate(measure);
        await page.waitForTimeout(2500); const settled = await page.evaluate(measure);
        const file = `${name}-${i + 2}-scroll${Math.round(frac * 100)}.png`; await page.screenshot({ path: path.join(out, file) }); row.shots.push(file);
        row.scroll.push({ frac, quick, settled });
      }
      // Narrow window (reflow) then back.
      await page.setViewportSize({ width: 820, height: 900 }); await page.waitForTimeout(1500);
      row.narrow = await page.evaluate(measure);
      await page.screenshot({ path: path.join(out, `${name}-4-narrow.png`) }); row.shots.push(`${name}-4-narrow.png`);
      await page.setViewportSize({ width: 1280, height: 900 }); await page.waitForTimeout(800);
      // Open one word card: click the first visible glossed word.
      const target = await page.evaluate(() => {
        const inView = r => r && r.top > 80 && r.bottom < innerHeight - 80 && r.width > 0;
        for (const el of document.querySelectorAll('[data-reading-word]')) { if (el.closest('a')) continue; const r = el.firstChild?.nodeType === 3 ? (() => { const g = document.createRange(); g.selectNodeContents(el.firstChild); return g.getBoundingClientRect(); })() : el.getBoundingClientRect(); if (inView(r)) return { x: r.left + Math.min(r.width / 2, 20), y: r.top + r.height / 2 }; }
        for (const rg of CSS.highlights.get('reading-words') || []) { if (rg.startContainer.parentElement?.closest('a')) continue; const r = rg.getBoundingClientRect(); if (inView(r)) return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }
        return null;
      });
      if (target) {
        await page.mouse.click(target.x, target.y); await page.waitForTimeout(2500);
        row.card = await page.evaluate(() => { const c = document.getElementById('local-gloss-host')?.shadowRoot?.querySelector('.selection-card'); return c ? c.innerText.slice(0, 300) : null; });
        await page.screenshot({ path: path.join(out, `${name}-5-card.png`) }); row.shots.push(`${name}-5-card.png`);
        await page.keyboard.press('Escape');
      }
      row.data = await page.evaluate(collect);
      row.totalMs = Date.now() - t0;
    } catch (e) { row.fatal = String(e.message).slice(0, 300); }
    await page.close();
    console.log(JSON.stringify({ name, mode: row.settledTop?.mode, inline: row.settledTop?.inlineTotal, overlay: row.settledTop?.overlayVisible, firstContextMs: row.firstContextMs, fatal: row.fatal, errors: row.errors.length }));
  }
} finally { await browser.close(); await rm(profile, { recursive: true, force: true }); }
await writeFile(path.join(out, 'summary.json'), JSON.stringify(summary, null, 2));
