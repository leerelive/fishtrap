#!/usr/bin/env node
// End to end: doing the calibration page as a weak vs a strong reader must change how many
// words get glossed on the same article. Real extension, isolated Chromium, no network.
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { chromium } from 'playwright';
import { project, launchOptions, startFixtureServer } from './test_context_ui.mjs';
const extensionRoot = path.join(project, 'extension');
const fixture = await startFixtureServer(), profile = await mkdtemp(path.join(os.tmpdir(), 'reading-calib-effect-'));
const article = `<!doctype html><meta charset="utf-8"><article style="font:18px/1.8 serif;max-width:720px">
<p>The committee reviewed the proposal carefully, although several members remained skeptical about its long-term consequences for the regional economy.</p>
<p>Researchers attributed the unexpected decline to a combination of inadequate funding, bureaucratic inertia, and an increasingly volatile market.</p>
<p>Her meticulous analysis revealed subtle discrepancies that previous auditors had overlooked, prompting a comprehensive investigation into the firm's accounting practices.</p>
<p>Despite the apparent simplicity of the design, engineers encountered formidable obstacles when they attempted to scale the prototype for mass production.</p>
<p>The novel's protagonist navigates a labyrinth of ambiguous loyalties, and the author deliberately withholds any resolution of the underlying moral dilemma.</p>
</article>`;
const browser = await chromium.launchPersistentContext(profile, { ...launchOptions, args: [`--disable-extensions-except=${extensionRoot}`, `--load-extension=${extensionRoot}`] });
const checks = [];
try {
  const worker = browser.serviceWorkers()[0] || await browser.waitForEvent('serviceworker'), id = new URL(worker.url()).host;
  await worker.evaluate(() => { Store.set({ senseAllSites: false, autoContext: false, glossEnabled: true, pageTranslationEnabled: false, readingLevel: 'cet4', glossDensity: 'normal', wordsMastered: [], wordsKnown: [], wordsHelp: null });
    globalThis.fetch = (native => async (input, options) => { if (/^https?:/.test(String(input))) throw Error('no network'); return native(input, options); })(globalThis.fetch); });
  const PSEUDO = new Set(['florbish','crandle','spruntive','mellidate','glorpen','tramblous','vintrify','quorble','bastrel','snorvish','dramplet','ostrible','framulate','wendigrate','crestive','sprindle']);
  // 1.1 adaptive page: one word at a time, keyboard F = know, J = unknown; pseudo-words always J.
  const calibrate = async knowsReal => {
    const page = await browser.newPage(); await page.goto(`chrome-extension://${id}/calibrate.html`);
    for (let i = 0; i < 40; i++) {
      const state = await page.waitForFunction(() => document.querySelector('.word')?.textContent || (/已保存|失败|假词/.test(document.getElementById('stage').textContent) && 'DONE'), null, { timeout: 15000 }).then(h => h.jsonValue());
      if (state === 'DONE') break;
      await page.keyboard.press(!PSEUDO.has(state) && knowsReal ? 'f' : 'j');
      await page.waitForFunction(prev => document.querySelector('.word')?.textContent !== prev, state, { timeout: 15000 });
    }
    await page.waitForFunction(() => /已保存|失败|假词/.test(document.getElementById('stage').textContent), null, { timeout: 15000 });
    const text = await page.locator('#stage').textContent(); await page.close(); return text;
  };
  const glossCount = async () => {
    const page = await browser.newPage(); await page.route(fixture.origin + '/article', r => r.fulfill({ status: 200, contentType: 'text/html', body: article }));
    await page.goto(fixture.origin + '/article'); await page.waitForTimeout(4000);
    const words = await page.evaluate(() => [...document.querySelectorAll('[data-reading-word]')].map(el => el.dataset.readingSurface || el.firstChild?.textContent));
    await page.close(); return words;
  };
  const before = await glossCount();
  const weakText = await calibrate(false);
  assert.match(weakText, /已保存/, weakText);
  const weak = await glossCount();
  const strongText = await calibrate(true);
  assert.match(strongText, /已保存/, strongText);
  const strong = await glossCount();
  console.log(JSON.stringify({ before: before.length, weak: weak.length, strong: strong.length, weakText, strongText, weakWords: weak, strongWords: strong }));
  assert.ok(weak.length > strong.length, `weak reader sees more glosses (${weak.length}) than strong reader (${strong.length})`);
  assert.ok(strong.every(word => weak.includes(word)), 'strong reader glosses are a subset of weak reader glosses');
  checks.push('calibration changes gloss amount in the expected direction');
  const summary = await worker.evaluate(async () => (await Store.get(null)));
  assert.ok(Object.values(summary).some(v => v && v.version === 'adaptive-yesno-v2'), 'calibration record stored');
  checks.push('calibration record stored locally');
} finally { await browser.close(); await fixture.close(); await rm(profile, { recursive: true, force: true }); }
console.log(JSON.stringify({ checks }));
