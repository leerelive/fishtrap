#!/usr/bin/env node
// Screenshot one URL with an extension directory loaded (local dictionary only; no model calls).
// usage: node script/capture_page.mjs <url> <out.png> [extensionDir] [--scroll N] [--scheme dark|light]
import { chromium } from 'playwright';
import { mkdtemp, rm } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { project, launchOptions } from './test_context_ui.mjs';
const [url, out, ext] = process.argv.slice(2);
const scroll = Number(process.argv[process.argv.indexOf('--scroll') + 1]) || 0;
const scheme = process.argv.includes('--scheme') ? process.argv[process.argv.indexOf('--scheme') + 1] : 'light';
const extensionRoot = path.resolve(ext && !ext.startsWith('--') ? ext : path.join(project, 'extension'));
const profile = await mkdtemp(path.join(os.tmpdir(), 'gloss-page-'));
const browser = await chromium.launchPersistentContext(profile, { ...launchOptions, viewport: { width: 1280, height: 900 }, colorScheme: scheme,
  args: [`--disable-extensions-except=${extensionRoot}`, `--load-extension=${extensionRoot}`] });
try {
  const worker = browser.serviceWorkers()[0] || await browser.waitForEvent('serviceworker');
  await worker.evaluate(() => Store.set({ senseAllSites: false, autoContext: false }));
  const page = await browser.newPage();
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForTimeout(7000);
  if (scroll) { await page.evaluate(y => scrollTo(0, y), scroll); await page.waitForTimeout(1500); }
  const info = await page.evaluate(() => {
    const cs = getComputedStyle(document.body), layer = document.querySelector('reading-gloss-layer');
    const sample = document.querySelector('[data-reading-word]');
    return { bodyBg: cs.backgroundColor, bodyColor: cs.color, htmlBg: getComputedStyle(document.documentElement).backgroundColor,
      mode: layer ? 'overlay' : 'inline', inline: document.querySelectorAll('[data-reading-word]').length,
      overlay: layer?.shadowRoot?.querySelectorAll('.n:not([hidden])').length || 0,
      sample: sample ? { color: getComputedStyle(sample).color, bg: getComputedStyle(sample).backgroundColor, parentBg: getComputedStyle(sample.parentElement).backgroundColor } : null,
      markers: ['#__next','#__nuxt','[data-reactroot]','#root','#app','#entry','[data-v-app]'].filter(s => document.querySelector(s)) };
  });
  await page.screenshot({ path: out });
  console.log(JSON.stringify(info));
} finally { await browser.close(); await rm(profile, { recursive: true, force: true }); }
