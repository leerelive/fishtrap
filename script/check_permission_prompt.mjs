#!/usr/bin/env node
// Headed check of the two things an automated (headless) run cannot do:
//   1. Chrome's own "allow access to this site?" prompt when a new model address is saved;
//   2. the extension reloading itself after "import" in 我的数据 (needs a real unpacked install).
// Needs an X display (DISPLAY), xdotool and Python with Pillow for screenshots. Not part of `npm test`.
//   DISPLAY=:31 node script/check_permission_prompt.mjs <outDir> [prompt|deny|allow]
import { chromium } from 'playwright'; import { mkdtemp, rm, cp, mkdir } from 'node:fs/promises'; import { execFileSync } from 'node:child_process';
import http from 'node:http'; import path from 'node:path'; import os from 'node:os';
import { project } from './test_context_ui.mjs';
const out = path.resolve(process.argv[2]), step = process.argv[3] || 'allow'; await mkdir(out, { recursive: true });
const shot = name => execFileSync('python3', ['-c', `from PIL import ImageGrab; ImageGrab.grab(xdisplay="${process.env.DISPLAY}").save("${path.join(out, name)}")`]);
const seen = [];
const server = http.createServer((request, response) => { let body = ''; request.on('data', c => body += c); request.on('end', () => {
  seen.push(request.url); response.setHeader('content-type', 'application/json');
  if (request.url === '/v1/models') response.end(JSON.stringify({ data: [{ id: 'mock-small' }] }));
  else response.end(JSON.stringify({ model: 'mock-small', choices: [{ message: { role: 'assistant', content: 'ok' }, finish_reason: 'stop' }] })); }); }).listen(0, '127.0.0.1');
await new Promise(resolve => server.once('listening', resolve));
const tmp = await mkdtemp(path.join(os.tmpdir(), 'gloss-headed-')), ext = path.join(tmp, 'ext');
await cp(path.join(project, 'extension'), ext, { recursive: true, filter: source => !source.endsWith('connection.local.json') });
const browser = await chromium.launchPersistentContext(path.join(tmp, 'profile'), { channel: 'chromium', headless: false, viewport: null,
  args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`, '--window-size=1100,800', '--window-position=40,40'] });
try {
  const worker = browser.serviceWorkers()[0] || await browser.waitForEvent('serviceworker'), id = new URL(worker.url()).host;
  const page = await browser.newPage(); await page.goto(`chrome-extension://${id}/popup.html`);
  await page.waitForFunction(() => document.getElementById('quick-model').value !== '');
  await page.locator('#quick-provider').selectOption('自定义（OpenAI 兼容）');
  await page.locator('#quick-endpoint').fill(`http://127.0.0.1:${server.address().port}`);
  await page.locator('#quick-key').fill('mock-key'); await page.locator('#quick-model').fill('mock-small');
  const before = await page.evaluate(port => chrome.permissions.contains({ origins: [`http://127.0.0.1:${port}/*`] }), server.address().port);
  await page.locator('#quick-save').click({ noWaitAfter: true });
  await page.waitForTimeout(2500); shot('1-prompt.png');
  // The prompt is browser UI, outside the page. Its focused default is "Deny" (Return); "Allow" is clicked by position
  // (window placed at 40,40 with size 1100x800 above, so the button sits at a fixed screen point).
  if (step === 'deny') execFileSync('xdotool', ['key', '--clearmodifiers', 'Return']);
  if (step === 'allow') execFileSync('xdotool', ['mousemove', '759', '297', 'click', '1']);
  if (step !== 'prompt') { await page.waitForTimeout(4000); shot(`2-after-${step}.png`); }
  const after = await page.evaluate(port => chrome.permissions.contains({ origins: [`http://127.0.0.1:${port}/*`] }), server.address().port);
  console.log(JSON.stringify({ grantedBefore: before, grantedAfter: after, result: await page.locator('#quick-result').textContent(), modelCalls: seen }));
} finally { await browser.close(); server.close(); await rm(tmp, { recursive: true, force: true }); }
