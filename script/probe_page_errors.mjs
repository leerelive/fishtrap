#!/usr/bin/env node
// Does a page throw errors on its own (no extension) vs with the extension loaded?
// usage: node script/probe_page_errors.mjs <url> [runs]
import { chromium } from 'playwright';
import { mkdtemp, rm } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { project, launchOptions } from './test_context_ui.mjs';
const [url, runs = '2'] = process.argv.slice(2), extensionRoot = path.join(project, 'extension'), result = {};
for (const withExt of [false, true]) {
  const errors = [];
  for (let i = 0; i < Number(runs); i++) {
    const profile = await mkdtemp(path.join(os.tmpdir(), 'probe-'));
    const browser = await chromium.launchPersistentContext(profile, { ...launchOptions, viewport: { width: 1280, height: 900 },
      args: withExt ? [`--disable-extensions-except=${extensionRoot}`, `--load-extension=${extensionRoot}`] : [] });
    if (withExt) { const w = browser.serviceWorkers()[0] || await browser.waitForEvent('serviceworker'); await w.evaluate(() => Store.set({ senseAllSites: false })); }
    const page = await browser.newPage(); page.on('pageerror', e => errors.push(String(e.message).slice(0, 90)));
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 }); await page.waitForTimeout(8000);
    const mode = await page.evaluate(() => document.querySelector('reading-gloss-layer') ? 'overlay' : document.querySelector('[data-reading-word]') ? 'inline' : 'none');
    errors.push('mode=' + mode);
    await browser.close(); await rm(profile, { recursive: true, force: true });
  }
  result[withExt ? 'withExtension' : 'noExtension'] = errors;
}
console.log(JSON.stringify(result, null, 1));
