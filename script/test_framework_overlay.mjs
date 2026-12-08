#!/usr/bin/env node
// Framework-page safety: on a page that behaves like React (scripts hold references
// to text nodes, update nodeValue in place and remove children by reference) the
// extension must not replace or split host nodes. Real extension, isolated Chromium,
// no model calls (contextual correction disabled), no daily Chrome/CDP.
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { chromium } from 'playwright';
import { project, launchOptions, startFixtureServer } from './test_context_ui.mjs';

const fixture = await startFixtureServer(), profile = await mkdtemp(path.join(os.tmpdir(), 'reading-framework-'));
const extensionRoot = path.join(project, 'extension'), checks = [], errors = [];
const passed = name => { checks.push(name); console.log('PASS ' + name); };
const sentence = 'The committee scrutinized the ambiguous proposal while economists debated its plausibility.';
const reactLike = `<!doctype html><meta charset="utf-8"><style>body{font:18px/1.9 sans-serif;padding:40px}</style>
<div id="root" data-reactroot=""><article id="article"><p id="p1"></p><p id="counter-line">Count: <span id="count"></span></p><ul id="list"></ul></article></div>
<script>
  // Minimal "framework": keeps references to the text nodes it created.
  const p1Text = document.createTextNode(${JSON.stringify(sentence)});
  document.getElementById('p1').append(p1Text);
  const countText = document.createTextNode('0');
  document.getElementById('count').append(countText);
  const list = document.getElementById('list'), items = [];
  for (const word of ['notwithstanding the circumstances', 'an unprecedented catastrophe']) { const li = document.createElement('li'); li.append(document.createTextNode(word)); list.append(li); items.push(li); }
  window.framework = {
    p1Text, countText, items, errors: [],
    increment() { try { countText.nodeValue = String(Number(countText.nodeValue) + 1); } catch (e) { this.errors.push(String(e)); } },
    rewriteSentence(text) { try { p1Text.nodeValue = text; } catch (e) { this.errors.push(String(e)); } },
    removeFirstItem() { try { list.removeChild(items.shift()); } catch (e) { this.errors.push(String(e)); } },
  };
</script>`;
const staticPage = `<!doctype html><meta charset="utf-8"><p id="static">${sentence}</p>`;
let browser;
try {
  browser = await chromium.launchPersistentContext(profile, { ...launchOptions, viewport: { width: 1200, height: 900 },
    args: [`--disable-extensions-except=${extensionRoot}`, `--load-extension=${extensionRoot}`] });
  const worker = browser.serviceWorkers()[0] || await browser.waitForEvent('serviceworker');
  await worker.evaluate(() => Store.set({ senseAllSites: false, autoContext: false, clickVocabulary: true,
    pageTranslationEnabled: false, glossEnabled: true, readingLevel: 'cet4', glossDensity: 'dense', wordsMastered: [], wordsKnown: [], wordsHelp: null }));
  await worker.evaluate(() => { globalThis.__frameworkNetwork = []; const native = globalThis.fetch;
    globalThis.fetch = async (input, options) => { if (/^https?:/.test(String(input))) { globalThis.__frameworkNetwork.push(String(input)); throw Error('no network'); } return native(input, options); }; });
  const page = await browser.newPage(); page.on('pageerror', error => errors.push(error.message));
  await page.route(fixture.origin + '/react-like', route => route.fulfill({ status: 200, contentType: 'text/html', body: reactLike }));
  await page.route(fixture.origin + '/static', route => route.fulfill({ status: 200, contentType: 'text/html', body: staticPage }));
  const notes = () => page.evaluate(() => [...(document.querySelector('reading-gloss-layer')?.shadowRoot?.querySelectorAll('.n:not([hidden])') || [])].map(note => note.textContent));

  await page.goto(fixture.origin + '/react-like');
  await page.waitForFunction(() => document.querySelector('reading-gloss-layer')?.shadowRoot?.querySelector('.n:not([hidden])'), null, { timeout: 20000 });
  // Content scripts live in an isolated world; observe the mode through the DOM instead.
  assert.equal(await page.locator('#root [data-reading-word], #root [data-local-gloss]').count(), 0);
  assert.ok(await page.evaluate(() => framework.p1Text.isConnected && framework.p1Text.parentNode === document.getElementById('p1') && document.getElementById('p1').childNodes.length === 1));
  assert.ok(await page.evaluate(() => CSS.highlights.get('reading-words')?.size > 0));
  const shown = await notes(); assert.ok(shown.length >= 2, 'several overlay notes: ' + shown.join(','));
  passed('React-like page uses the overlay: notes drawn in our layer, words highlighted, host text nodes untouched');

  const copied = await page.evaluate(() => { getSelection().selectAllChildren(document.getElementById('article')); const text = getSelection().toString(); getSelection().removeAllRanges(); return text; });
  assert.ok(!/[㐀-鿿]/.test(copied), 'copied text has no Chinese notes');
  passed('copying the article does not include any gloss text');

  await page.evaluate(() => { framework.increment(); framework.increment(); framework.removeFirstItem(); });
  assert.equal(await page.locator('#count').innerText(), '2');
  assert.equal(await page.locator('#list li').count(), 1);
  assert.deepEqual(await page.evaluate(() => framework.errors), []);
  passed('framework in-place text updates still render and removeChild by reference does not throw');

  const before = (await notes()).length;
  await page.evaluate(() => framework.rewriteSentence('A short plain line.'));
  await page.waitForFunction(count => (document.querySelector('reading-gloss-layer').shadowRoot.querySelectorAll('.n:not([hidden])').length) < count, before, { timeout: 10000 });
  assert.equal(await page.locator('#p1').innerText(), 'A short plain line.');
  passed('when the framework rewrites a text node, stale overlay notes are dropped and the new text is shown as written');

  await page.evaluate(text => framework.rewriteSentence(text), sentence);
  await page.waitForFunction(() => [...(CSS.highlights.get('reading-words') || [])].some(r => r.startContainer === window.framework.p1Text), null, { timeout: 10000 });
  // Click a word that actually carries an overlay gloss (read from the shared highlight registry).
  const target = await page.evaluate(() => {
    const range = [...CSS.highlights.get('reading-words')].find(r => r.startContainer === window.framework.p1Text);
    const rect = range.getBoundingClientRect();
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2, word: range.toString() };
  });
  await page.mouse.click(target.x, target.y);
  await page.waitForFunction(() => document.getElementById('local-gloss-host')?.shadowRoot?.querySelector('.selection-card'), null, { timeout: 5000 });
  assert.ok((await page.evaluate(() => document.getElementById('local-gloss-host').shadowRoot.querySelector('.selection-term').textContent)).includes(target.word));
  await page.waitForTimeout(1800);
  const help = await worker.evaluate(async () => (await Store.get({ wordsHelp: null })).wordsHelp?.length || 0);
  assert.equal(help, 0, 'clicking an already glossed overlay word opens its card but is not a new lookup');
  passed('clicking an overlay-highlighted word opens its word card without recording an unannotated lookup');
  await page.keyboard.press('Escape');

  const noteBox = await page.evaluate(() => { const note = document.querySelector('reading-gloss-layer').shadowRoot.querySelector('.n:not([hidden])'); const r = note.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, text: note.textContent }; });
  await page.mouse.dblclick(noteBox.x, noteBox.y);
  await page.waitForTimeout(400);
  const mastery = await worker.evaluate(async () => (await Store.get({ wordsMastered: [] })).wordsMastered.map(entry => entry.key));
  assert.equal(mastery.length, 1, 'double-clicking an overlay note records mastery');
  await page.waitForFunction(text => ![...document.querySelector('reading-gloss-layer').shadowRoot.querySelectorAll('.n:not([hidden]):not([data-reading-mastered])')].some(note => note.textContent === text), noteBox.text);
  passed('double-clicking an overlay note marks it mastered and hides it');

  await page.goto(fixture.origin + '/static');
  await page.waitForSelector('#static [data-reading-word]', { timeout: 20000 });
  assert.equal(await page.evaluate(() => document.querySelector('reading-gloss-layer')?.shadowRoot?.querySelectorAll('.n').length || 0), 0);
  passed('static documents keep the inline “word + small note” display');

  await worker.evaluate(() => Store.set({ glossDisplay: 'overlay' }));
  await page.goto(fixture.origin + '/static');
  await page.waitForFunction(() => document.querySelector('reading-gloss-layer')?.shadowRoot?.querySelector('.n:not([hidden])'), null, { timeout: 20000 });
  assert.equal(await page.locator('#static [data-reading-word]').count(), 0);
  passed('the display setting can force the overlay on any page');

  assert.deepEqual(await worker.evaluate(() => globalThis.__frameworkNetwork), []);
  assert.deepEqual(errors, []);
  passed('no model/network requests and no page errors');
} finally {
  await browser?.close(); await fixture.close(); await rm(profile, { recursive: true, force: true });
}
console.log(JSON.stringify({ checks: checks.length, errors }));
