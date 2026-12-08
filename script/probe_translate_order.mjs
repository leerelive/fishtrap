#!/usr/bin/env node
// Which texts does full-page translation send, in what order? Logs the first N model
// request texts (from the service worker) for one URL. No content is stored beyond stdout.
import { chromium } from 'playwright';
import { mkdtemp, rm } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { project, launchOptions } from './test_context_ui.mjs';
const [url, waitArg = '30000'] = process.argv.slice(2);
const ext = path.join(project, 'extension'), profile = await mkdtemp(path.join(os.tmpdir(), 'gloss-po-'));
const browser = await chromium.launchPersistentContext(profile, { ...launchOptions, viewport: { width: 1280, height: 900 }, args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`] });
try {
  const worker = browser.serviceWorkers()[0] || await browser.waitForEvent('serviceworker');
  await worker.evaluate(() => { Store.set({ pageTranslationEnabled: true, glossEnabled: true, senseAllSites: true }); globalThis.__sent = [];
    const native = globalThis.fetch; globalThis.fetch = async (input, options) => { const u = String(input?.url || input);
      if (/^https?:/.test(u)) { try { const body = JSON.parse(options?.body || '{}'); const user = (body.messages || []).filter(m => m.role === 'user').map(m => m.content).join(' ');
        globalThis.__sent.push({ t: Date.now(), kind: /sentence|translate the/i.test(JSON.stringify(body.messages?.[0]?.content || '')) ? 'S' : 'W', text: user.slice(0, 160) }); } catch (_) {} }
      return native(input, options); }; });
  const page = await browser.newPage(); await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 }); await page.waitForTimeout(5000);
  const tabId = await worker.evaluate(async () => (await chrome.tabs.query({ active: true }))[0]?.id);
  await worker.evaluate(() => { globalThis.__sent = []; });
  await worker.evaluate(id => chrome.tabs.sendMessage(id, { type: 'page-translate' }), tabId);
  await page.waitForTimeout(Number(waitArg));
  const sent = await worker.evaluate(() => globalThis.__sent); const t0 = sent[0]?.t || 0;
  for (const s of sent.slice(0, 40)) console.log(((s.t - t0) / 1000).toFixed(1) + 's', s.text.replace(/\s+/g, ' ').slice(0, 150));
  const first = await page.evaluate(() => { const p = [...document.querySelectorAll('#mw-content-text p, article p, p')].find(x => x.textContent.trim().length > 80 && x.getBoundingClientRect().top > 0 && x.getBoundingClientRect().top < innerHeight);
    return p ? { text: p.textContent.slice(0, 60), next: p.nextElementSibling?.dataset?.localGloss || p.nextElementSibling?.tagName } : null; });
  console.log('first visible paragraph:', JSON.stringify(first), 'total requests', sent.length);
} finally { await browser.close(); await rm(profile, { recursive: true, force: true }); }
