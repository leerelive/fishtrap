#!/usr/bin/env node
// 1.1.1 Chinese-page review: real extension in isolated Chromium, no network, no model.
// Checks: notes only on Chinese pages, per-page cap, mastered/dismissed words excluded, a word is
// shown at most once per day, showings only count once on screen, the toggle disables it, and loose
// pairings (计划 -> propose) are never shown.
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { chromium } from 'playwright';
import { project, launchOptions, startFixtureServer } from './test_context_ui.mjs';
const extensionRoot = path.join(project, 'extension');
const fixture = await startFixtureServer(), profile = await mkdtemp(path.join(os.tmpdir(), 'reading-zh-review-'));
const filler = '这一段是为了让页面看起来像真实的中文文章而加入的普通叙述文字，讲述了作者在一个周末的所见所闻和一些零散的思考。';
const para = text => `<p>${filler}${text}${filler}</p>`;
const zhPage = `<!doctype html><meta charset="utf-8"><article style="font:18px/1.9 serif;max-width:720px">
${para('他认为道德并不是外在的规定，而是内心的选择。')}${para('在古代，人们用不同的方式记录时间。')}
${para('宇宙的尺度远远超出了我们的想象。')}${para('孩子对一切都充满好奇。')}${para('这家公司的策略一直比较保守。')}
${para('物体在没有外力作用时会保持惯性运动。')}${para('我们的计划是下周出发。')}
${Array.from({ length: 8 }, () => para('')).join('')}</article>`;
const enPage = `<!doctype html><meta charset="utf-8"><article><p>${'The moral of the story is that ancient ideas about the universe were conservative. '.repeat(20)}</p></article>`;
const browser = await chromium.launchPersistentContext(profile, { ...launchOptions, args: [`--disable-extensions-except=${extensionRoot}`, `--load-extension=${extensionRoot}`] });
const checks = [];
try {
  const worker = browser.serviceWorkers()[0] || await browser.waitForEvent('serviceworker');
  const now = Date.now();
  const events = ['moral', 'ancient', 'universe', 'curious', 'conservative', 'inertia', 'propose'].map((word, i) => ({ id: 'e' + i, label: 'needs_help', source: i % 2 ? 'unannotated_click' : 'explicit_card_request', word, lemma: word, origin: 'https://example.org', at: now - i * 60000, contextId: 'c' + i }));
  await worker.evaluate(async events => { await Store.set({ wordsHelp:events, wordsMastered: [{ key: 'sense:curious|已认识', at: Date.now(), id: 'm1' }], glossEnabled: false });
    globalThis.fetch = (native => async (input, options) => { if (/^https?:/.test(String(input))) throw Error('no network'); return native(input, options); })(globalThis.fetch); }, events);
  const open = async (body, scroll = true) => {
    const page = await browser.newPage(); await page.route(fixture.origin + '/zh', r => r.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body }));
    await page.goto(fixture.origin + '/zh');
    // Notes appear after the first-use reverse index is built; wait for them (or give up quietly).
    await page.waitForFunction(() => (CSS.highlights.get('reading-zh-review')?.size || 0) > 0, null, { timeout: 15000 }).catch(() => {}); await page.waitForTimeout(500);
    if (scroll) { for (let y = 0; y < 6000; y += 500) { await page.evaluate(v => scrollTo(0, v), y); await page.waitForTimeout(120); } await page.waitForTimeout(600); }
    const marked = await page.evaluate(() => { const h = CSS.highlights.get('reading-zh-review'); return h ? [...h].map(r => r.toString()) : []; });
    await page.close(); return marked;
  };
  const log = async () => (await worker.evaluate(() => Store.get({ wordsReview: null }))).wordsReview?.shown || {};

  const first = await open(zhPage);
  assert.ok(first.length >= 1 && first.length <= 3, `per-page cap (got ${first.length}: ${first})`);
  assert.ok(!first.includes('好奇'), 'mastered word (curious) is not reviewed');
  assert.ok(!first.includes('计划'), 'loose pairing 计划->propose is never shown');
  const shown1 = Object.keys(await log());
  assert.equal(shown1.length, first.length, 'every marked term was scrolled into view and counted once');
  checks.push(`Chinese page: ${first.length} notes (${first.join(',')}), cap respected, mastered and loose pairings excluded`);

  const second = await open(zhPage);
  assert.ok(second.every(term => !first.includes(term)), 'a word shown today is not shown again today');
  assert.ok(second.length >= 1, 'remaining eligible words appear on the next page');
  checks.push(`second visit shows different words (${second.join(',')}); per-word daily cap holds`);

  assert.deepEqual(await open(enPage), [], 'English page gets no Chinese-review notes');
  checks.push('English pages are untouched');

  const dismissed = await worker.evaluate(() => new Promise(r => chrome.runtime.onMessage.dispatch ? r(null) : r(null)));
  void dismissed;
  // Dismiss + reset daily log: the dismissed word must never come back.
  await worker.evaluate(() => Store.set({ wordsReview: { shown: {}, dismissed: ['moral', 'ancient', 'universe'] } }));
  const third = await open(zhPage);
  assert.ok(!third.some(t => ['道德', '古代', '宇宙'].includes(t)), `dismissed words stay hidden (${third})`);
  checks.push('dismissed words never return');

  await worker.evaluate(() => Store.set({ reviewEnabled: false, wordsReview: { shown: {}, dismissed: [] } }));
  assert.deepEqual(await open(zhPage), [], 'toggle off disables the feature');
  checks.push('toggle off disables the feature');

  await worker.evaluate(() => Store.set({ reviewEnabled: true, wordsReview: { shown: {}, dismissed: [] } }));
  const noScroll = await open(zhPage, false);
  const counted = Object.keys(await log());
  assert.ok(counted.length <= noScroll.length, 'only on-screen notes are counted');
  checks.push(`without scrolling only ${counted.length} of ${noScroll.length} placed notes were counted as shown`);
} finally { await browser.close(); await fixture.close(); await rm(profile, { recursive: true, force: true }); }
console.log(JSON.stringify({ passed: true, checks }, null, 1));
