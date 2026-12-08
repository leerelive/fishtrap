#!/usr/bin/env node
// Regressions found by the 2026-11-24 real-site audit. Real extension, isolated Chromium,
// no network/model (previews only).
//  1. paulgraham.com-style essays (whole text in one <td>, paragraphs split by <br><br>)
//     must not be capped at 8 glosses for the whole page.
//  2. On programming pages the dictionary preview prefers the computing sense ([计]).
//  3. found/making/known (forms of basic words that also have their own entry) are not
//     auto-glossed with the independent entry's first sense (found→建立).
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { chromium } from 'playwright';
import { project, launchOptions, startFixtureServer } from './test_context_ui.mjs';
const extensionRoot = path.join(project, 'extension');
const fixture = await startFixtureServer(), profile = await mkdtemp(path.join(os.tmpdir(), 'reading-site-regress-'));
const hard = ['scrutinized','ambiguous','plausibility','legitimacy','ramifications','skepticism','meticulous','discrepancies','inertia','volatile','formidable','labyrinth','dilemma','withholds','benevolent','candor','deference','eloquent','frugal','gregarious','impetuous','juxtaposed','lethargic','mitigate','nuanced','obstinate','pragmatic','quandary','resilient','sanguine','tenacious','ubiquitous','vindicated','wary','zealous','acrimonious','brevity','conundrum','dogmatic','ephemeral','fastidious','garrulous','hubris','incisive','jubilant','kinetic','laconic','magnanimous','nefarious','ostentatious','paradigm','querulous','reticent','sycophant','tenuous','unscrupulous','vacillate','whimsical','xenophobic','yielding','zenith','abstruse','bellicose','cogent','diatribe','enervate','fortuitous','grandiose','harbinger','idiosyncratic','juggernaut','kowtow','lucid','maverick','nonchalant','obfuscate','perfunctory','quixotic','recalcitrant','soporific','truculent','unctuous','venerable','wistful'];
const paragraph = i => { const w = hard.slice(i * 6, i * 6 + 6); return `In part ${i} the writer described a ${w[0]} plan, a ${w[1]} critic, the ${w[2]} of the claim, a ${w[3]} reply, some ${w[4]} doubts and a ${w[5]} ending.`; };
const essay = `<!doctype html><meta charset="utf-8"><table><tr><td width="435"><font size="2" face="verdana">${Array.from({ length: 14 }, (_, i) => paragraph(i)).join('<br><br>')}</font></td></tr></table>`;
const codePage = `<!doctype html><meta charset="utf-8"><title>JavaScript closures</title><article>
<p>A closure gives a function access to its outer scope. In JavaScript, closures are created every time a function is created.</p>
<p>The inner function can read variables declared in the outer function, even after the outer function has returned.</p>
<p>Each closure keeps its own copy of the variable, so the callback reads the value it captured when the loop ran in the browser runtime.</p>
<pre><code>function makeCounter() { let count = 0; return () => ++count; }</code></pre></article>`;
const plain = `<!doctype html><meta charset="utf-8"><p>We found that making small changes was enough, as is well known among researchers who studied the lower layers.</p>`;
const browser = await chromium.launchPersistentContext(profile, { ...launchOptions, viewport: { width: 1200, height: 900 }, args: [`--disable-extensions-except=${extensionRoot}`, `--load-extension=${extensionRoot}`] });
const checks = [];
try {
  const worker = browser.serviceWorkers()[0] || await browser.waitForEvent('serviceworker');
  await worker.evaluate(() => { Store.set({ senseAllSites: false, glossEnabled: true, pageTranslationEnabled: false, readingLevel: 'cet4', glossDensity: 'normal', wordsMastered: [], wordsKnown: [], wordsHelp: null, glossDisplay: 'inline' });
    globalThis.fetch = (native => async (input, options) => { if (/^https?:/.test(String(input))) throw Error('no network'); return native(input, options); })(globalThis.fetch); });
  const open = async (route, body) => { const page = await browser.newPage(); await page.route(fixture.origin + route, r => r.fulfill({ status: 200, contentType: 'text/html', body })); await page.goto(fixture.origin + route); await page.locator('[data-reading-word]').first().waitFor({ state: 'attached', timeout: 20000 }).catch(() => {}); await page.waitForTimeout(4000); return page; };
  const glosses = page => page.evaluate(() => [...document.querySelectorAll('[data-reading-word]')].map(el => ({ word: (el.dataset.readingSurface || el.firstChild?.textContent || '').toLowerCase(), note: el.querySelector('[data-local-gloss]')?.textContent || '', top: Math.round(el.getBoundingClientRect().top + scrollY) })));

  const essayPage = await open('/essay', essay), essayGlosses = await glosses(essayPage);
  const height = await essayPage.evaluate(() => document.querySelector('td').getBoundingClientRect().height);
  console.log('essay', essayGlosses.length, 'glosses; lowest at', Math.max(...essayGlosses.map(g => g.top)), 'of', Math.round(height));
  assert.ok(essayGlosses.length > 16, `one-<td> essay gets more than 16 glosses (got ${essayGlosses.length})`);
  assert.ok(essayGlosses.some(g => g.top > height * 0.6), 'glosses also appear in the lower part of the essay');
  checks.push('single-block <br><br> essay is capped per paragraph-sized band, not per page'); await essayPage.close();

  const code = await open('/code', codePage), codeGlosses = await glosses(code);
  console.log('code', JSON.stringify(codeGlosses.map(g => g.word + '=' + g.note)));
  const bad = codeGlosses.filter(g => /倒闭|官能|易变的事物|职务/.test(g.note));
  assert.deepEqual(bad, [], 'no everyday-sense previews such as closure→倒闭 / function→官能 on a programming page');
  checks.push('programming page previews prefer computing senses'); await code.close();

  const plainPage = await open('/plain', plain), plainGlosses = await glosses(plainPage);
  console.log('plain', JSON.stringify(plainGlosses.map(g => g.word + '=' + g.note)));
  for (const word of ['found', 'making', 'known', 'lower']) assert.ok(!plainGlosses.some(g => g.word === word), `${word} is not auto-glossed`);
  checks.push('basic-word forms (found/making/known/lower) are not glossed with an unrelated entry'); await plainPage.close();
} finally { await browser.close(); await fixture.close(); await rm(profile, { recursive: true, force: true }); }
console.log(JSON.stringify({ checks }));
