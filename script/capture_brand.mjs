#!/usr/bin/env node
// Screenshots of every user-facing surface (popup, word card, inline notes, calibration, data page, update page)
// in an isolated Chromium with a copy of the extension (no private connection file). Usage: capture_brand.mjs <outDir>
import { chromium } from 'playwright';
import { mkdtemp, rm, mkdir, cp, writeFile } from 'node:fs/promises';
import http from 'node:http'; import path from 'node:path'; import os from 'node:os';
import { project, launchOptions } from './test_context_ui.mjs';
const out = process.argv[2]; await mkdir(out, { recursive: true });
const tmp = await mkdtemp(path.join(os.tmpdir(), 'gloss-brand-')), ext = path.join(tmp, 'ext');
await cp(path.join(project, 'extension'), ext, { recursive: true, filter: s => !s.endsWith('connection.local.json') });
const article = `<!doctype html><meta charset=utf-8><title>Sample article</title><body style="max-width:680px;margin:40px auto;font:18px/1.7 Georgia,serif">
<h1>A short history of the amendment</h1>
<p>The proposed amendment drew intense scrutiny from the committee. Critics argued that its ambiguous wording would undermine the coverage of existing statutes, while advocates dismissed the objection as a pretext.</p>
<p>After a protracted debate, the legislature ratified a diluted version. Historians still dispute whether the compromise was pragmatic or merely expedient, and the controversy lingers in contemporary scholarship.</p>
<p>The episode illustrates how incremental reforms can accumulate into a profound transformation of institutions.</p></body>`;
const server = http.createServer((q, r) => { r.setHeader('content-type', 'text/html; charset=utf-8'); r.end(article); }).listen(0, '127.0.0.1');
await new Promise(r => server.once('listening', r)); const url = `http://127.0.0.1:${server.address().port}/a`;
const browser = await chromium.launchPersistentContext(path.join(tmp, 'p'), { ...launchOptions, viewport: { width: 1000, height: 760 },
  args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`] });
try {
  const worker = browser.serviceWorkers()[0] || await browser.waitForEvent('serviceworker');
  const id = new URL(worker.url()).host;
  await worker.evaluate(() => Store.set({ senseAllSites: false, autoContext: false, glossEnabled: true, readingLevel: 'cet4' }));
  const page = await browser.newPage(); await page.goto(url); await page.locator("[data-reading-word]").first().waitFor({ timeout: 20000 }); await page.waitForTimeout(1500);
  await page.screenshot({ path: path.join(out, '1-inline-notes.png') });
  const word = page.locator('[data-reading-word]').first();
  if (await word.count()) { await word.click(); await page.waitForTimeout(1500); await page.screenshot({ path: path.join(out, '2-word-card.png') }); }
  for (const [name, file, w, h] of [['3-popup', 'popup.html', 340, 600], ['3-popup-expanded', 'popup.html', 900, 900], ['4-calibrate', 'calibrate.html', 900, 700], ['5-data', 'data.html', 900, 700], ['6-update-status', 'update-status.html', 700, 400], ['7-pdf', 'pdf.html', 1000, 700]]) {
    const p = await browser.newPage(); await p.setViewportSize({ width: w, height: h });
    await p.goto(`chrome-extension://${id}/${file}`); await p.waitForTimeout(1200); await p.screenshot({ path: path.join(out, name + '.png'), fullPage: true }); await p.close();
  }
  console.log(JSON.stringify({ out, notes: await page.locator('[data-reading-word]').count() }));
} finally { await browser.close(); server.close(); await rm(tmp, { recursive: true, force: true }); }
