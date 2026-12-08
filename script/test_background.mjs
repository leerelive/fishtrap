// Behavioral verification with a mocked Chrome runtime and mocked Ollama transport.
// This checks runtime engineering behavior; it does not assess translation quality.
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const project = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = fs.readFileSync(path.join(project,'extension/store.js'),'utf8')+'\n'+fs.readFileSync(path.join(project, 'extension/background.js'), 'utf8');
const checks = [];
function setup(fetch) {
  let listener;
  const context = {
    performance, AbortSignal, URL, setTimeout, clearTimeout,
    fetch: async (url, options) => {
      // A configured connection: without one the extension sends nothing at all (1.5.2).
      if (url.endsWith('/connection.local.json')) return { ok: true, json: async () => ({ endpoint: 'http://127.0.0.1:18000' }) };
      if (url.startsWith('chrome-extension:') && !url.endsWith('/dict.json')) {
        const filename = new URL(url).pathname.slice(1);
        return { ok: true, json: async () => JSON.parse(fs.readFileSync(path.join(project, 'extension', filename), 'utf8')) };
      }
      return fetch(url, options);
    },
    chrome: { runtime: {
      getURL: (name) => `chrome-extension://mock/${name}`,
      onMessage: { addListener: (callback) => { listener = callback; } }
    } }
  };
  vm.createContext(context);
  vm.runInContext(source, context);
  return (message) => new Promise((resolve) => {
    assert.equal(listener(message, {}, resolve), true);
  });
}
function passed(name) { checks.push({ name, passed: true }); }

let dictionaryLoads = 0, modelRequests = 0, active = 0, maxConcurrent = 0;
let lastPayload;
const send = setup(async (url, options) => {
  if (url.startsWith('chrome-extension:')) {
    dictionaryLoads++;
    await new Promise((resolve) => setTimeout(resolve, 10));
    return { ok: true, json: async () => ({ words: { policy: '政策', harness: '马具' }, inflections: { harnesses: 'harness' } }) };
  }
  if (url.endsWith('/api/tags')) return { ok: true, json: async () => ({ models: [{ name: 'qwen3.5:9b' }] }) };
  modelRequests++;
  active++;
  maxConcurrent = Math.max(maxConcurrent, active);
  lastPayload = JSON.parse(options.body);
  await new Promise((resolve) => setTimeout(resolve, 15));
  active--;
  let content = '测试译文';
  if (lastPayload.format) {
    const request = JSON.parse(lastPayload.messages[1].content);
    const candidate = request.candidates.find((item) => item.pos && item.gloss.length <= 24 && !/[;；/／、\n]/.test(item.gloss));
    content = JSON.stringify({ sentenceTranslation: '模拟整句译文', status: 'resolved', lemma: candidate.lemma, phrase: request.context.slice(request.targetStart, request.targetEnd),
      pos: candidate.pos, gloss: candidate.gloss, candidateId: candidate.id, evidence: request.context, meaningSource: 'dictionary' });
  }
  return { ok: true, json: async () => ({ message: { content }, done_reason: 'stop' }) };
});

try {
  const dictionary = await Promise.all([
    send({ type: 'translate', text: 'policy', mode: 'word' }),
    send({ type: 'translate', text: 'harnesses', mode: 'word' })
  ]);
  assert.equal(dictionaryLoads, 1);
  assert.equal(dictionary[0].translation, '政策');
  assert.equal(dictionary[1].translation, '马具');
  assert.equal(dictionary[0].source, 'dictionary');
  passed('dictionary loading deduplication and inflection fallback');

  const contextual = { type: 'translate', text: 'policy', context: 'The agent changed its policy.', mode: 'context' };
  let result = await send(contextual);
  assert.equal(result.source, 'model', result.error);
  assert.equal(lastPayload.think, false);
  assert.equal(lastPayload.stream, false);
  assert.equal(result.sense.status, 'resolved');
  assert.equal(result.sense.validated, true);
  assert.equal(result.sense.meaningSource, 'dictionary');
  assert.equal(lastPayload.format.type, 'object');
  assert.ok(lastPayload.format.required.includes('sentenceTranslation'));
  assert.equal(lastPayload.options.num_predict, 768);
  assert.equal(typeof result.elapsedMs, 'number');
  passed('context override, thinking disabled, elapsedMs');

  const before = modelRequests;
  result = await send(contextual);
  assert.equal(result.cached, true);
  assert.equal(modelRequests, before);
  passed('cache hit avoids model request');
  const forceBefore=modelRequests;result=await send({...contextual,forceRecompute:true});assert.equal(result.sense.status,'resolved');assert.equal(modelRequests,forceBefore+1);passed('explicit forceRecompute bypasses resolved cache');

  await Promise.all([
    send({ type: 'translate', text: 'This same sentence.', mode: 'sentence' }),
    send({ type: 'translate', text: 'This same sentence.', mode: 'sentence' })
  ]);
  assert.equal(modelRequests, before + 2);
  passed('inflight model request deduplication');

  await Promise.all(Array.from({ length: 7 }, (_, i) => send({ type: 'translate', text: `Unique sentence ${i}`, mode: 'sentence' })));
  assert.equal(maxConcurrent, 2);
  passed('maximum model concurrency is two');

  for (const text of ['', null, 'a'.repeat(6001)]) assert.equal((await send({ type: 'translate', text })).ok, false);
  assert.equal((await send({ type: 'translate', text: 'word', mode: 'unsupported' })).ok, false);
  passed('empty, type, length and mode validation');
  assert.equal((await send({ type: 'status' })).model, 'qwen3.5:9b');
  passed('model status');

  let attempts = 0;
  const retry = setup(async () => {
    attempts++;
    if (attempts === 1) throw new Error('temporary dictionary load failure');
    return { ok: true, json: async () => ({ words: { test: '测试' }, inflections: {} }) };
  });
  assert.equal((await retry({ type: 'translate', text: 'test' })).ok, false);
  assert.equal((await retry({ type: 'translate', text: 'test' })).translation, '测试');
  assert.equal(attempts, 2);
  passed('dictionary retries after a failed load');

  const timeout = setup(async () => { const error = new Error('timeout'); error.name = 'TimeoutError'; throw error; });
  assert.match((await timeout({ type: 'translate', text: 'hello world', mode: 'sentence' })).error, /45秒/);
  passed('timeout has an actionable error');

  const truncated = setup(async () => ({ ok: true, json: async () => ({ message: { content: '部分译文' }, done_reason: 'length' }) }));
  result = await truncated({ type: 'translate', text: 'hello world', mode: 'sentence' });
  assert.equal(result.ok, false);
  assert.match(result.error, /截断结果/);
  passed('done_reason length rejects truncated output');

  const missing = setup(async () => ({ ok: true, json: async () => ({ models: [] }) }));
  assert.match((await missing({ type: 'status' })).error, /没有找到模型/);
  passed('missing model status');
  let unavailableAttempts = 0;
  const unavailable = setup(async () => { unavailableAttempts++; return { ok: false, status: 503 }; });
  assert.match((await unavailable({ type: 'translate', text: 'hello world', mode: 'sentence' })).error, /503/);
  assert.equal(unavailableAttempts, 4, 'busy/unavailable gateway is retried with backoff before failing');
  let busyAttempts = 0;
  const busyThenOk = setup(async () => (++busyAttempts === 1 ? { ok: false, status: 429, headers: { get: () => '0' } } : { ok: true, json: async () => ({ message: { content: '你好世界' } }) }));
  assert.equal((await busyThenOk({ type: 'translate', text: 'hello world', mode: 'sentence' })).translation, '你好世界');
  assert.equal(busyAttempts, 2);
  passed('HTTP error is surfaced');

  const summary = {
    checkedAt: new Date().toISOString(), passed: true,
    scope: 'Mocked background runtime behavior using real detailed dictionary resources and a synthetic schema-conforming model response; not translation-quality validation',
    sourceMode: 'vm-mocked-ollama-transport',
    dictionaryLoads, modelRequests, maxConcurrent, checks
  };
  fs.mkdirSync(path.join(project, 'logs'), { recursive: true });
  fs.writeFileSync(path.join(project, 'logs/background-mock.json'), JSON.stringify(summary, null, 2) + '\n');
  console.log(JSON.stringify(summary, null, 2));
} catch (error) {
  console.error(error);
  process.exitCode = 1;
}
