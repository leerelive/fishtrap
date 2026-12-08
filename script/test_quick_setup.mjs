#!/usr/bin/env node
// Quick key setup in the popup, end to end in an isolated Chromium with a copy of the extension.
// Default: a local mock of an OpenAI-compatible provider (model list + chat), custom platform, base address only.
// --live: the DeepSeek preset against the real service; the key comes from READING_GLOSS_TEST_KEY and is never
// written to disk or printed. Neither mode says anything about gloss or card quality.
import { chromium } from 'playwright';
import { mkdtemp, rm, cp, readFile, writeFile } from 'node:fs/promises';
import http from 'node:http'; import path from 'node:path'; import os from 'node:os'; import assert from 'node:assert/strict';
import { project, launchOptions } from './test_context_ui.mjs';
const live = process.argv.includes('--live'), key = live ? process.env.READING_GLOSS_TEST_KEY : 'mock-key-123';
if (live && !key) { console.error('set READING_GLOSS_TEST_KEY'); process.exit(2); }
const seen = [];
const server = http.createServer((request, response) => {
  let body = ''; request.on('data', chunk => body += chunk); request.on('end', () => {
    seen.push({ method: request.method, url: request.url, auth: request.headers.authorization || '', body });
    response.setHeader('content-type', 'application/json');
    if (request.headers.authorization !== 'Bearer mock-key-123') { response.statusCode = 401; response.end('{"error":"bad key"}'); return; }
    if (request.url === '/v1/models') { response.end(JSON.stringify({ data: [{ id: 'mock-small' }, { id: 'mock-large' }, { id: 'bad id with spaces' }] })); return; }
    if (request.url === '/v1/chat/completions') { const model = JSON.parse(body).model; response.end(JSON.stringify({ model, choices: [{ message: { role: 'assistant', content: 'ok' }, finish_reason: 'stop' }] })); return; }
    response.statusCode = 404; response.end('{}');
  });
}).listen(0, '127.0.0.1');
await new Promise(resolve => server.once('listening', resolve));
const base = `http://127.0.0.1:${server.address().port}`;
const tmp = await mkdtemp(path.join(os.tmpdir(), 'gloss-quick-')), ext = path.join(tmp, 'ext');
await cp(path.join(project, 'extension'), ext, { recursive: true, filter: source => !source.endsWith('connection.local.json') });
// The permission prompt cannot be clicked under automation: grant the test host in the copied manifest instead.
const manifest = JSON.parse(await readFile(path.join(ext, 'manifest.json'), 'utf8'));
manifest.host_permissions = [...manifest.host_permissions, live ? 'https://api.deepseek.com/*' : 'http://127.0.0.1/*'];
await writeFile(path.join(ext, 'manifest.json'), JSON.stringify(manifest));
const browser = await chromium.launchPersistentContext(path.join(tmp, 'profile'), { ...launchOptions, args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`] });
const checks = [];
try {
  const worker = browser.serviceWorkers()[0] || await browser.waitForEvent('serviceworker'), id = new URL(worker.url()).host;
  const page = await browser.newPage(); await page.goto(`chrome-extension://${id}/popup.html`);
  const result = page.locator('#quick-result'), text = () => result.textContent();
  const settled = async pattern => { await page.waitForFunction(p => new RegExp(p).test(document.getElementById('quick-result').textContent), pattern.source, { timeout: 45000 }); return text(); };
  await page.waitForFunction(() => document.getElementById('quick-model').value !== '');   // filled once the saved state has been read
  assert.equal(await page.locator('#quick-provider option').count(), 8);
  assert.equal(await page.locator('#quick-provider').inputValue(), 'DeepSeek');
  assert.equal(await page.locator('#quick-model').inputValue(), 'deepseek-flash');
  assert.match(await page.locator('#quick-key-link').getAttribute('href'), /^https:\/\/platform\.deepseek\.com\//);
  assert.equal(await page.locator('#quick-endpoint-row').isHidden(), true);
  checks.push('fresh install: DeepSeek preselected with its model and key page; address field hidden');
  if (!live) {
    await page.locator('#quick-provider').selectOption('自定义（OpenAI 兼容）');
    assert.equal(await page.locator('#quick-endpoint-row').isVisible(), true); assert.equal(await page.locator('#quick-key-link').isHidden(), true);
    await page.locator('#quick-endpoint').fill(base);                       // base address only
    await page.locator('#quick-key').fill('wrong-key'); await page.locator('#quick-models').click();
    assert.match(await settled(/拒绝了密钥|读到/), /模型服务拒绝了密钥（HTTP 401）/);
    checks.push('a wrong key is reported as a rejected key');
    await page.locator('#quick-key').fill(key); await page.locator('#quick-save').click();   // no model yet
    assert.match(await settled(/请在「模型」里选一个/), /读到 2 个模型/);
    assert.deepEqual(await page.locator('#quick-model-list option').evaluateAll(nodes => nodes.map(node => node.value)), ['mock-small', 'mock-large']);
    checks.push('saving without a model reads the provider list (malformed ids dropped) and asks for a choice');
    await page.locator('#quick-model').fill('mock-small'); await page.locator('#quick-save').click();
    const done = await settled(/已保存并连通|没有通过|没有成功/);
    assert.match(done, /已保存并连通：自定义（OpenAI 兼容） · mock-small。阅读卡片也已连通。/);
    assert.equal(await page.locator('#quick-key').inputValue(), '');
    const chats = seen.filter(call => call.url === '/v1/chat/completions');
    assert.ok(chats.length >= 2 && chats.every(call => call.auth === 'Bearer mock-key-123' && JSON.parse(call.body).model === 'mock-small'));
    checks.push('base address is completed to /v1/chat/completions; one click saves, tests the gloss model and the card model with the same key');
    const stored = await worker.evaluate(() => Store.get(null));
    assert.equal(JSON.stringify(stored).includes('mock-key-123'), false);
    assert.equal((await page.content()).includes('mock-key-123'), false);
    checks.push('the key is neither in chrome.storage.local nor left in the page');
    await page.reload();
    await page.waitForFunction(() => /已配置/.test(document.getElementById('quick-result').textContent));
    assert.equal(await page.locator('#quick-provider').inputValue(), '自定义（OpenAI 兼容）');
    assert.equal(await page.locator('#quick-endpoint').inputValue(), base + '/v1/chat/completions');
    assert.equal(await page.locator('#quick-model').inputValue(), 'mock-small');
    assert.equal(await page.locator('#connection-endpoint').inputValue(), base + '/v1/chat/completions');
    checks.push('reopening the popup shows the saved platform, address and model in both the quick and the detailed form');
  } else {
    await page.locator('#quick-key').fill(key); await page.locator('#quick-models').click();
    const listed = await settled(/读到|拒绝|没有成功|连不上|HTTP/); assert.match(listed, /读到 \d+ 个模型/);
    const models = await page.locator('#quick-model-list option').evaluateAll(nodes => nodes.map(node => node.value));
    await page.locator('#quick-key').fill(key); await page.locator('#quick-save').click();
    const done = await settled(/已保存并连通|没有通过|没有成功/);
    assert.match(done, /已保存并连通：DeepSeek · deepseek-flash。阅读卡片也已连通。/);
    checks.push(`live DeepSeek: models ${JSON.stringify(models)}; gloss and card connection saved and answered`);
    assert.equal((await page.content()).includes(key), false);
  }
  console.log(JSON.stringify({ passed: true, mode: live ? 'live' : 'mock', checks }, null, 1));
} finally { await browser.close(); server.close(); await rm(tmp, { recursive: true, force: true }); }
