#!/usr/bin/env node
// Measures how long the first automatic glosses take on a fresh browser (cold
// service worker), and again after the worker has been stopped. No model calls.
import { chromium } from 'playwright';
import { mkdtemp, rm } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import http from 'node:http';
const extensionRoot = path.resolve(process.argv[2] || 'extension');
const words = 'The committee scrutinized the ambiguous proposal while economists debated its plausibility and the volatility of commodity markets. '.repeat(40);
const server = http.createServer((req, res) => { res.writeHead(200, { 'content-type': 'text/html' }); res.end(`<!doctype html><p>${words}</p>`); });
await new Promise(r => server.listen(0, '127.0.0.1', r));
const url = `http://127.0.0.1:${server.address().port}/`;
const profile = await mkdtemp(path.join(os.tmpdir(), 'gloss-bench-'));
const browser = await chromium.launchPersistentContext(profile, { channel: 'chromium', headless: true,
  args: [`--disable-extensions-except=${extensionRoot}`, `--load-extension=${extensionRoot}`] });
const results = {};
try {
  const worker = browser.serviceWorkers()[0] || await browser.waitForEvent('serviceworker');
  await worker.evaluate(() => Store.set({ senseAllSites: false, autoContext: false }));
  for (const label of ['cold_first_page', 'warm_second_page']) {
    const page = await browser.newPage(); const start = Date.now();
    await page.goto(url); await page.waitForSelector('[data-reading-word]', { timeout: 60000 });
    results[label] = Date.now() - start; await page.close();
  }
  // Stop the worker through CDP to emulate the 30s idle termination.
  const cdp = await browser.newCDPSession(await browser.newPage());
  await cdp.send('ServiceWorker.enable');
  const versions = await new Promise(resolve => { cdp.on('ServiceWorker.workerVersionUpdated', e => resolve(e.versions)); setTimeout(() => resolve([]), 1500); });
  for (const v of versions) if (v.runningStatus === 'running') await cdp.send('ServiceWorker.stopWorker', { versionId: v.versionId }).catch(() => {});
  await new Promise(r => setTimeout(r, 1000));
  const page = await browser.newPage(); const start = Date.now();
  await page.goto(url); await page.waitForSelector('[data-reading-word]', { timeout: 60000 });
  results.after_worker_stop = Date.now() - start; results.stoppedWorkers = versions.filter(v => v.runningStatus === 'running').length;
} finally { await browser.close(); server.close(); await rm(profile, { recursive: true, force: true }); }
console.log(JSON.stringify(results));
