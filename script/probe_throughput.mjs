#!/usr/bin/env node
// Model throughput while reading: logs every model HTTP request from the service worker
// (duration, status) and the progressive scheduler state after each screen.
// usage: node script/probe_throughput.mjs <url> [screens=6] [dwellMs=8000]
import { chromium } from 'playwright';
import { mkdtemp, rm } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { project, launchOptions } from './test_context_ui.mjs';
const [url, screensArg = '6', dwellArg = '8000'] = process.argv.slice(2);
const extensionRoot = path.join(project, 'extension'), profile = await mkdtemp(path.join(os.tmpdir(), 'gloss-tp-'));
const browser = await chromium.launchPersistentContext(profile, { ...launchOptions, viewport: { width: 1280, height: 900 }, args: [`--disable-extensions-except=${extensionRoot}`, `--load-extension=${extensionRoot}`] });
try {
  const worker = browser.serviceWorkers()[0] || await browser.waitForEvent('serviceworker');
  await worker.evaluate(() => { Store.set({ senseAllSites: true, glossEnabled: true, pageTranslationEnabled: false, readingLevel: 'cet4', glossDensity: 'normal' });
    globalThis.__tp = []; globalThis.__batches = [];
    const original = globalThis.resolveSenseBatch;
    if (typeof original === 'function') globalThis.resolveSenseBatch = async (message, token, sender) => { const start = Date.now();
      try { const r = await original(message, token, sender); globalThis.__batches.push({ n: message.targets.length, ms: Date.now() - start, cancelled: !!token.cancelled, ok: r?.ok, statuses: (r?.results || []).map(x => (x.sense?.status || 'none') + (x.sense?.validated ? '+v' : '')), err: r?.error }); return r; }
      catch (e) { globalThis.__batches.push({ n: message.targets.length, ms: Date.now() - start, cancelled: !!token.cancelled, threw: String(e.message).slice(0, 80) }); throw e; } }; const native = globalThis.fetch; const t0 = Date.now();
    globalThis.fetch = async (input, options) => { const u = String(input?.url || input); if (!/^https?:/.test(u)) return native(input, options);
      const start = Date.now(); let bodyLen = 0; try { bodyLen = String(options?.body || '').length; } catch (_) {}
      try { const res = await native(input, options); globalThis.__tp.push({ at: start - t0, ms: Date.now() - start, status: res.status, bodyLen }); return res; }
      catch (e) { globalThis.__tp.push({ at: start - t0, ms: Date.now() - start, error: String(e.message).slice(0, 60), bodyLen }); throw e; } }; });
  const page = await browser.newPage(); await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 }); await page.waitForTimeout(1500);
  const tabId = await worker.evaluate(async () => (await chrome.tabs.query({ active: true }))[0]?.id);
  for (let s = 0; s < Number(screensArg); s++) {
    if (s) await page.mouse.wheel(0, 800);
    await page.waitForTimeout(Number(dwellArg));
    const st = await worker.evaluate(id => chrome.tabs.sendMessage(id, { type: 'progressive-status' }), tabId).catch(e => ({ err: String(e) }));
    const states = await page.evaluate(() => { const c = {}; for (const el of document.querySelectorAll('[data-reading-word]')) { const k = (el.dataset.readingSense || '') + '/' + (el.dataset.readingCorrection || el.dataset.readingContextState || ''); c[k] = (c[k] || 0) + 1; } return c; });
    console.log(JSON.stringify({ screen: s, used: st.used, round: st.round, completed: st.completed, queued: st.queued, inFlight: st.inFlight, paused: st.pausedByBudget, states }));
  }
  const tp = await worker.evaluate(() => globalThis.__tp);
  const ms = tp.map(x => x.ms).sort((a, b) => a - b);
  console.log(JSON.stringify({ requests: tp.length, errors: tp.filter(x => x.error || x.status >= 400).length, p50: ms[Math.floor(ms.length / 2)], p90: ms[Math.floor(ms.length * .9)], max: ms.at(-1), statuses: [...new Set(tp.map(x => x.status || x.error))] }));
  console.log(JSON.stringify(await worker.evaluate(() => globalThis.__batches)));
  console.log(JSON.stringify(tp.slice(0, 60).map(x => `${Math.round(x.at / 100) / 10}s:${x.ms}ms:${x.status || x.error}`)));
} finally { await browser.close(); await rm(profile, { recursive: true, force: true }); }
