#!/usr/bin/env node
// Popup layout: the real popup (narrow window) shows a short first screen and folds the rest; opened as a tab
// (wide window) everything is expanded. Isolated Chromium, copy of the extension, no model.
import { chromium } from 'playwright';
import { mkdtemp, rm, cp } from 'node:fs/promises'; import path from 'node:path'; import os from 'node:os'; import assert from 'node:assert/strict';
import { project, launchOptions } from './test_context_ui.mjs';
const tmp = await mkdtemp(path.join(os.tmpdir(), 'gloss-popup-')), ext = path.join(tmp, 'ext');
await cp(path.join(project, 'extension'), ext, { recursive: true, filter: source => !source.endsWith('connection.local.json') });
const browser = await chromium.launchPersistentContext(path.join(tmp, 'profile'), { ...launchOptions, args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`] });
const checks = [];
try {
  const worker = browser.serviceWorkers()[0] || await browser.waitForEvent('serviceworker'), id = new URL(worker.url()).host;
  const open = async width => { const page = await browser.newPage(); await page.setViewportSize({ width, height: 600 }); await page.goto(`chrome-extension://${id}/popup.html`);
    await page.waitForFunction(() => document.getElementById('quick-model').value !== ''); return page; };
  const narrow = await open(340);
  assert.equal(await narrow.locator('#advanced').evaluate(node => node.open), false);
  for (const control of ['#quick-provider', '#quick-key', '#quick-save', '#auto-gloss-enabled', '#calibrate', '#my-data', '#translate', '#pdf'])
    assert.equal(await narrow.locator(control).isVisible(), true, control + ' is on the first screen');
  for (const control of ['#reader-enabled', '#connection-endpoint', '#page-translation-enabled']) assert.equal(await narrow.locator(control).isVisible(), false, control + ' is folded');
  const height = await narrow.evaluate(() => document.documentElement.scrollHeight);
  assert.ok(height < 1800, `compact popup is ${height}px tall`);
  assert.match(await narrow.locator('#status').textContent(), /还没有配置模型/);
  assert.equal((await narrow.locator('body').textContent()).includes('SSH'), false);
  const fold = narrow.locator('details.why').first(); assert.equal(await fold.locator('.hint').isVisible(), false);
  await fold.locator('summary').click(); assert.equal(await fold.locator('.hint').isVisible(), true);
  checks.push(`narrow popup: ${height}px, key setup / gloss switch / actions / calibration visible, long explanations and advanced sections folded, no connection error before setup`);
  await narrow.locator('#advanced > summary').click();
  for (const control of ['#reader-enabled', '#connection-endpoint', '#page-translation-enabled']) assert.equal(await narrow.locator(control).isVisible(), true, control + ' appears after opening 更多设置');
  checks.push('更多设置 opens the remaining sections');
  const wide = await open(900);
  assert.equal(await wide.locator('#advanced').evaluate(node => node.open), true); assert.equal(await wide.locator('details.why').count(), 0);
  assert.equal(await wide.locator('#connection-endpoint').isVisible(), true);
  checks.push('opened as a tab: everything expanded, nothing folded');
  console.log(JSON.stringify({ passed: true, checks }, null, 1));
} finally { await browser.close(); await rm(tmp, { recursive: true, force: true }); }
