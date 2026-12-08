#!/usr/bin/env node
// Real extension in isolated Chromium: calibration items survive a service-worker
// restart in the middle of the 1.1 adaptive test (the 1.0.1 "题目已过期" bug): the page holds the answers,
// the worker is stateless between questions, so the test continues and saves.
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { chromium } from 'playwright';
import { project, launchOptions } from './test_context_ui.mjs';
const extensionRoot = path.resolve(process.argv[2] || path.join(project, 'extension'));
const profile = await mkdtemp(path.join(os.tmpdir(), 'reading-calibration-'));
const browser = await chromium.launchPersistentContext(profile, { ...launchOptions, args: [`--disable-extensions-except=${extensionRoot}`, `--load-extension=${extensionRoot}`] });
try {
  const worker = browser.serviceWorkers()[0] || await browser.waitForEvent('serviceworker'), id = new URL(worker.url()).host;
  const page = await browser.newPage(); const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.goto(`chrome-extension://${id}/calibrate.html`);
  const PSEUDO = new Set(['florbish','crandle','spruntive','mellidate','glorpen','tramblous','vintrify','quorble','bastrel','snorvish','dramplet','ostrible','framulate','wendigrate','crestive','sprindle']);
  const answerOne = async () => {
    const word = await page.waitForFunction(() => document.querySelector('.word')?.textContent || (/已保存|失败|假词|不完整/.test(document.getElementById('stage').textContent) && 'DONE'), null, { timeout: 15000 }).then(h => h.jsonValue());
    if (word === 'DONE') return false;
    await page.keyboard.press(PSEUDO.has(word) ? 'j' : (word.length % 2 ? 'f' : 'j'));
    await page.waitForFunction(prev => document.querySelector('.word')?.textContent !== prev, word, { timeout: 15000 }); return true;
  };
  for (let i = 0; i < 10; i++) await answerOne();
  // Stop the service worker, as Chrome does after ~30 s idle.
  const cdp = await browser.newCDPSession(page); await cdp.send('ServiceWorker.enable');
  const versions = await new Promise(resolve => { cdp.on('ServiceWorker.workerVersionUpdated', e => resolve(e.versions)); setTimeout(() => resolve([]), 1500); });
  let stopped = 0; for (const v of versions) if (v.runningStatus === 'running') { await cdp.send('ServiceWorker.stopWorker', { versionId: v.versionId }); stopped++; }
  assert.ok(stopped >= 1, 'service worker was stopped');
  await page.waitForTimeout(800);
  while (await answerOne()) {}
  await page.waitForFunction(() => /已保存|失败|过期|假词|不完整/.test(document.getElementById('stage').textContent), null, { timeout: 15000 });
  const text = await page.locator('#stage').textContent();
  assert.match(text, /已保存/, text);
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ passed: true, stopped, result: text }));
} finally { await browser.close(); await rm(profile, { recursive: true, force: true }); }
