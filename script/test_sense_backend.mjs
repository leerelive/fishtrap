#!/usr/bin/env node
// Engineering contracts with actual packaged dictionary shards and mocked model I/O.
// These tests do not grade linguistic correctness or replace held-out content review.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = fs.readFileSync(path.join(root,'extension/store.js'),'utf8')+'\n'+fs.readFileSync(path.join(root, 'extension/background.js'), 'utf8');
const resources = new Map();
const checks = [];
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
function resource(name) {
  if (!resources.has(name)) resources.set(name, JSON.parse(fs.readFileSync(path.join(root, 'extension', name), 'utf8')));
  return resources.get(name);
}
function setup(handler) {
  let listener;
  const modelBodies = [];
  const loadedResources = [];
  const context = {
    performance, AbortSignal, URL, console,
    chrome: { runtime: { getURL: (name) => `chrome-extension://test/${name}`, onMessage: { addListener: (fn) => { listener = fn; } } } },
    fetch: async (url, options) => {
      // A configured connection: without one the extension sends nothing at all (1.5.2).
      if (url.endsWith('/connection.local.json')) return { ok: true, json: async () => ({ endpoint: 'http://127.0.0.1:18000' }) };
      if (url.startsWith('chrome-extension://test/')) {
        const name = url.slice('chrome-extension://test/'.length);
        loadedResources.push(name);
        return { ok: true, json: async () => resource(name) };
      }
      if (url.endsWith('/api/tags')) return { ok: true, json: async () => ({ models: [{ name: 'qwen3.5:9b' }] }) };
      const body = JSON.parse(options.body);
      modelBodies.push(body);
      const result = await handler(body, modelBodies.length);
      if (result instanceof Error) throw result;
      if (result?.httpError) return { ok: false, status: result.httpError };
      const content = result?.rawContent ?? (body.format ? JSON.stringify(result || goodSense(body)) : '测试译文');
      return { ok: true, json: async () => ({ model: 'qwen3.5:9b', message: { content }, done: true, done_reason: result?.truncated ? 'length' : 'stop' }) };
    }
  };
  vm.createContext(context); vm.runInContext(source, context);
  return {
    modelBodies, loadedResources,
    send: (message) => new Promise((resolve) => { assert.equal(listener(message, {}, resolve), true); })
  };
}
function goodSense(body) {
  const input = JSON.parse(body.messages[1].content);
  const candidate = input.candidates[0];
  return { sentenceTranslation: '这是模型传输的整句译文测试占位，不评语义。', status: 'resolved', lemma: candidate?.lemma || input.lemmaCandidates[0],
    phrase: input.context.slice(input.targetStart, input.targetEnd), pos: candidate?.pos || 'unknown',
    gloss: candidate?.gloss.slice(0, 24) || '校准装置', candidateId: candidate?.id || null,
    evidence: input.context, meaningSource: candidate ? 'dictionary' : 'model_supplement' };
}
function message(text, context, more = {}) { return { type: 'translate', text, context, mode: 'context', ...more }; }
function check(name) { checks.push(name); }

const local = setup(async () => { throw new Error('lookup must not call model'); });
const first = await local.send({ type: 'lookup', text: 'policy' });
assert.equal(first.ok, true); assert.equal(first.source, 'dictionary'); assert.ok(first.lookup.candidates.length >= 3);
assert.match(first.translation, /政策/); assert.equal(local.modelBodies.length, 0);
assert.ok(first.lookup.definition.length > 0); assert.ok(first.lookup.dictVersion.startsWith('ecdict-details-v1-'));
assert.ok(local.loadedResources.filter((name) => /dict-details\/.+\.json/.test(name)).length < 8);
assert.equal((await local.send({ type: 'lookup', text: 'POLICY' })).cached, true);
check('lookup returns short/rich dictionary metadata, lazy loads shards, and never calls model');
const inflected = await local.send({ type: 'lookup', text: 'harnesses' });
assert.ok(inflected.lookup.lemmas.includes('harness'));
assert.ok(inflected.lookup.candidates.some((candidate) => candidate.lemma === 'harness' && candidate.pos === 'v'));
check('official exchange expands inflection to full base-word verb candidates');

const standard = setup(async (body) => goodSense(body));
const standardMessage = message('policy', 'The agent revised its search policy after failed experiments.');
let result = await standard.send(standardMessage);
assert.equal(result.ok, true, result.error); assert.equal(result.sense.status, 'resolved'); assert.equal(result.sense.validated, true);
assert.equal(result.source, 'model'); assert.equal(standard.modelBodies[0].think, false); assert.equal(standard.modelBodies[0].stream, false);
assert.equal(standard.modelBodies[0].format.type, 'object');
assert.equal(standard.modelBodies[0].options.num_ctx, 8192);
assert.equal((await standard.send(standardMessage)).cached, true); assert.equal(standard.modelBodies.length, 1);
await standard.send({ ...standardMessage, domain: 'another-domain' }); assert.equal(standard.modelBodies.length, 2);
check('context uses JSON Schema and cache distinguishes domain while identical request hits');

const repeated = setup(async (body) => goodSense(body));
const repeatedContext = 'The bank stands beside the bank of the river.';
result = await repeated.send(message('bank', repeatedContext));
assert.equal(result.sense.status, 'uncertain'); assert.equal(repeated.modelBodies.length, 0);
for (const start of [repeatedContext.indexOf('bank'), repeatedContext.lastIndexOf('bank')]) {
  result = await repeated.send(message('bank', repeatedContext, { selectionStart: start, selectionEnd: start + 4 }));
  assert.equal(result.sense.status, 'resolved'); assert.equal(result.sense.selectedStart, start);
}
assert.equal(repeated.modelBodies.length, 2);
result = await repeated.send(message('bank', repeatedContext, { targetStart: 0, targetEnd: 4 }));
assert.equal(result.sense.status, 'uncertain'); assert.equal(repeated.modelBodies.length, 2);
check('repeated targets require position, position changes cache, mismatched position is rejected');

const long = setup(async (body) => goodSense(body));
const longContext = 'Background words. '.repeat(150) + 'The bank of the river was quiet.';
const selectedStart = longContext.lastIndexOf('bank');
result = await long.send(message('bank', longContext, { targetStart: selectedStart, targetEnd: selectedStart + 4 }));
const longInput = JSON.parse(long.modelBodies[0].messages[1].content);
assert.ok(longInput.context.length <= 1200);
assert.equal(longInput.context.slice(longInput.targetStart, longInput.targetEnd), 'bank');
assert.equal(result.sense.selectedStart, selectedStart); assert.equal(result.sense.contextCropped, true);
check('long context is cropped around selection with original/cropped position tracking');

const oov = setup(async (body) => goodSense(body));
result = await oov.send({ type: 'translate', text: 'florbnicator', context: 'The engineer used a florbnicator to align sensors.', mode: 'word' });
assert.equal(result.ok, true, result.error); assert.equal(result.sense.status, 'uncertain'); assert.equal(result.source, 'none'); assert.equal(oov.modelBodies.length, 0);
result = await oov.send(message('florbnicator', 'A florbnicator is a device for aligning optical sensors.'));
assert.equal(result.sense.status, 'resolved'); assert.equal(result.sense.meaningSource, 'model_supplement');
assert.equal(result.sense.candidateId, null); assert.equal(oov.modelBodies.length, 1);
result = await oov.send(message('florbnicator', 'The florbnicator is blue.'));
assert.equal(result.sense.status, 'uncertain'); assert.equal(oov.modelBodies.length, 1);
check('OOV word fallback retains context, refuses unsupported inventions, permits explicit source definitions');

for (const [name, mutate] of [
  ['invented phrase', (sense) => ({ ...sense, phrase: 'not in the original' })],
  ['invented evidence', (sense) => ({ ...sense, evidence: 'not in the original' })],
  ['unknown candidate ID', (sense) => ({ ...sense, candidateId: 'made-up-id' })],
  ['unlabelled resolved meaning', (sense) => ({ ...sense, meaningSource: 'none', candidateId: null })],
  ['multiple glosses', (sense) => ({ ...sense, gloss: '第一义；第二义' })],
  ['dictionary ellipsis placeholder', (sense) => ({ ...sense, gloss: '利用...以产生动力' })],
  ['POS-prefixed gloss', (sense) => ({ ...sense, gloss: 'v.利用' })],
  ['uncertain with definite meaning', (sense) => ({ ...sense, status: 'uncertain' })],
  ['extra confidence field', (sense) => ({ ...sense, confidence: 0.99 })]
]) {
  const bad = setup(async (body) => mutate(goodSense(body)));
  result = await bad.send(standardMessage);
  assert.equal(result.ok, true, result.error); assert.equal(result.sense.status, 'uncertain'); assert.equal(result.sense.validated, false);
  assert.equal(result.source, 'dictionary_fallback'); assert.equal(result.translation, first.translation);
  check(`invalid ${name} is never presented as a resolved contextual gloss`);
}
const recoverable = setup(async (body, count) => count === 1 ? { rawContent: 'not JSON' } : goodSense(body));
assert.equal((await recoverable.send(standardMessage)).sense.status, 'uncertain');
assert.equal((await recoverable.send(standardMessage)).sense.status, 'resolved');
assert.equal(recoverable.modelBodies.length, 2);
check('invalid model result is not cached and a subsequent request can recover');
const offline = setup(async () => new Error('offline'));
result = await offline.send(standardMessage);
assert.equal(result.ok, true, result.error); assert.equal(result.source, 'dictionary_fallback'); assert.equal(result.sense.status, 'uncertain');
assert.equal(result.translation, first.translation);
check('model transport failure preserves labelled dictionary reference');
const uncertain = setup(async (body) => ({ ...goodSense(body), status: 'uncertain', gloss: '', candidateId: null, meaningSource: 'none' }));
result = await uncertain.send(standardMessage); assert.equal(result.sense.status, 'uncertain'); assert.equal(result.sense.validated, true);
check('valid model abstention remains uncertain');


const canonical = setup(async (body) => {
  const input = JSON.parse(body.messages[1].content);
  const candidate = input.candidates.find((item) => item.pos === 'v');
  return { ...goodSense(body), lemma: input.target, candidateId: candidate.id, pos: 'v', gloss: '利用', meaningSource: 'dictionary' };
});
result = await canonical.send(message('harnesses', 'The system harnesses a research tree.'));
assert.equal(result.sense.status, 'resolved'); assert.equal(result.sense.lemma, 'harness');
assert.deepEqual(JSON.parse(JSON.stringify(result.sense.lemmaNormalization)), { from: 'harnesses', to: 'harness', source: 'dictionary_exchange_candidate' });
assert.equal(result.sense.lemmaSource, 'dictionary');
check('only explicit unique ECDICT exchange authorizes lemma canonicalization and records provenance');
const unrelated = setup(async (body) => ({ ...goodSense(body), lemma: 'unrelated-lemma' }));
assert.equal((await unrelated.send(standardMessage)).sense.status, 'uncertain');
check('unrelated model lemma remains rejected');


const surface = setup(async (body) => {
  const input = JSON.parse(body.messages[1].content);
  const requestedLemma = input.context.includes('telescope') ? 'see' : 'saw';
  const candidate = input.candidates.find((item) => item.lemma === requestedLemma && item.pos === (requestedLemma === 'see' ? 'v' : 'n'));
  return { ...goodSense(body), lemma: 'saw', candidateId: candidate.id, pos: candidate.pos, gloss: requestedLemma === 'see' ? '看见' : '锯子', meaningSource: 'dictionary' };
});
const sawLookup = await surface.send({ type: 'lookup', text: 'saw' });
assert.equal(sawLookup.lookup.lemmaAliases.saw, undefined);
assert.ok(sawLookup.candidates.some((candidate) => candidate.lemma === 'saw' && candidate.pos === 'n' && candidate.gloss.includes('锯子')));
assert.ok(sawLookup.candidates.some((candidate) => candidate.lemma === 'saw' && candidate.pos === 'v'));
assert.ok(sawLookup.candidates.some((candidate) => candidate.lemma === 'see' && candidate.pos === 'v'));
result = await surface.send(message('saw', 'He cut the board with a saw.'));
assert.equal(result.sense.status, 'resolved'); assert.equal(result.sense.lemma, 'saw'); assert.equal(result.sense.lemmaNormalization, null);
result = await surface.send(message('saw', 'They saw the stars through the telescope.'));
assert.equal(result.sense.status, 'resolved'); assert.equal(result.sense.lemma, 'see');
check('independent surface noun/verb senses survive and canonicalization is candidate-specific');

const phrasal = setup(async (body) => goodSense(body));
result = await phrasal.send({ type: 'lookup', text: 'looked up to' });
assert.ok(result.lookup.lemmas.includes('look up to')); assert.ok(result.candidates.some((candidate) => candidate.lemma === 'look up to'));
assert.ok(result.lookup.lemmaRelations['looked up to'].includes('look up to'));
check('multiword lookup uses official exchange for the first word and verifies the full base phrase exists');

const marked = setup(async (body) => {
  const input = JSON.parse(body.messages[1].content);
  assert.equal(input.markedContext, input.context.slice(0, input.targetStart) + '⟦SELECTED⟧' + input.context.slice(input.targetStart, input.targetEnd) + '⟦/SELECTED⟧' + input.context.slice(input.targetEnd));
  assert.ok(input.markedSentence.includes('⟦SELECTED⟧bank⟦/SELECTED⟧'));
  return goodSense(body);
});
await marked.send(message('bank', repeatedContext, { selectionStart: repeatedContext.indexOf('bank'), selectionEnd: repeatedContext.indexOf('bank') + 4 }));
check('marked context and sentence identify the selected occurrence exactly');
const wrongOccurrence = setup(async (body) => ({ ...goodSense(body), evidence: 'bank of the river' }));
result = await wrongOccurrence.send(message('bank', repeatedContext, { selectionStart: repeatedContext.indexOf('bank'), selectionEnd: repeatedContext.indexOf('bank') + 4 }));
assert.equal(result.sense.status, 'uncertain'); assert.equal(result.sense.validated, false);
const noClue = setup(async (body) => { const input = JSON.parse(body.messages[1].content); return { ...goodSense(body), evidence: input.target }; });
assert.equal((await noClue.send(standardMessage)).sense.status, 'uncertain');
check('evidence from another occurrence or with no surrounding lexical clue is rejected');

const underspecified = setup(async () => { throw new Error('underspecified/OOV guard must not call model'); });
for (const forceRecompute of [false, true]) {
  result = await underspecified.send(message('charge', 'It is a charge.', { forceRecompute }));
  assert.equal(result.sense.status, 'uncertain'); assert.match(result.sense.reason, /缺少消歧线索/);
  result = await underspecified.send(message('florbnicator', 'The engineer used a florbnicator to align sensors.', { forceRecompute }));
  assert.equal(result.sense.status, 'uncertain');
}
assert.equal(underspecified.modelBodies.length, 0);
check('polysemous function-word-only context and unsupported OOV abstain locally even when forced');

const forced = setup(async (body) => { await sleep(15); return goodSense(body); });
await forced.send(standardMessage);
assert.equal((await forced.send(standardMessage)).cached, true); assert.equal(forced.modelBodies.length, 1);
await forced.send({ ...standardMessage, forceRecompute: true }); assert.equal(forced.modelBodies.length, 2);
await Promise.all([forced.send({ ...standardMessage, forceRecompute: true }), forced.send({ ...standardMessage, forceRecompute: true })]);
assert.equal(forced.modelBodies.length, 3);
check('forceRecompute bypasses cached result while identical concurrent recomputations share pending');


const envelope = setup(async (body) => ({ ...goodSense(body), phrase: 'insurance policy', evidence: 'covers damage caused by storms' }));
const envelopeContext = 'Her insurance policy covers damage caused by storms.';
result = await envelope.send(message('policy', envelopeContext));
assert.equal(result.sense.status, 'resolved');
assert.equal(result.sense.reportedEvidence, 'covers damage caused by storms');
assert.equal(result.sense.evidence, 'insurance policy covers damage caused by storms');
assert.equal(result.sense.evidenceSource, 'local_source_envelope');
assert.equal(result.sense.evidenceNormalization.source, 'local_source_envelope');
assert.equal(envelopeContext.slice(result.sense.evidenceNormalization.originalStart, result.sense.evidenceNormalization.originalEnd), result.sense.evidence);
assert.equal(envelope.modelBodies.length, 1);
check('unique same-sentence phrase and evidence get a bounded source envelope with reported quote provenance and no second model call');

const secondBankContext = 'We sat by the bank before walking to the bank to deposit cash.';
const secondBank = setup(async (body) => ({ ...goodSense(body), phrase: 'the bank to deposit cash', evidence: 'to deposit cash' }));
result = await secondBank.send(message('bank', secondBankContext, { targetStart: secondBankContext.lastIndexOf('bank'), targetEnd: secondBankContext.lastIndexOf('bank') + 4 }));
assert.equal(result.sense.status, 'resolved');
assert.equal(result.sense.reportedEvidence, 'to deposit cash');
assert.equal(result.sense.evidence, 'the bank to deposit cash');
const crossedBank = setup(async (body) => ({ ...goodSense(body), phrase: 'the bank before walking', evidence: 'to deposit cash' }));
result = await crossedBank.send(message('bank', secondBankContext, { targetStart: secondBankContext.indexOf('bank'), targetEnd: secondBankContext.indexOf('bank') + 4 }));
assert.equal(result.sense.status, 'uncertain'); assert.equal(result.sense.validated, false);
check('second-occurrence evidence can normalize locally but evidence across another target occurrence remains rejected');

const explicitFixture = setup(async (body) => ({ ...goodSense(body), phrase: 'A florbnicator is a fixture used to align sensors.', evidence: 'is a fixture used to align sensors' }));
result = await explicitFixture.send(message('florbnicator', 'A florbnicator is a fixture used to align sensors.'));
assert.equal(result.sense.status, 'resolved'); assert.equal(result.sense.meaningSource, 'model_supplement');
assert.equal(result.sense.reportedEvidence, 'is a fixture used to align sensors');
assert.equal(result.sense.evidence, 'A florbnicator is a fixture used to align sensors.');
check('explicit source definition allows the same bounded envelope rule while preserving model-supplement provenance');

const ambiguousQuote = setup(async (body) => ({ ...goodSense(body), phrase: 'the bank', evidence: 'cash' }));
result = await ambiguousQuote.send(message('bank', 'cash reached the bank after a cash transfer.'));
assert.equal(result.sense.status, 'uncertain'); assert.match(result.sense.reason, /多个可行原文范围/);
const acrossSentence = setup(async (body) => ({ ...goodSense(body), phrase: 'Her policy', evidence: 'The storms caused damage' }));
result = await acrossSentence.send(message('policy', 'Her policy expired yesterday. The storms caused damage.'));
assert.equal(result.sense.status, 'uncertain');
const overlongQuote = setup(async (body) => ({ ...goodSense(body), phrase: 'Her policy', evidence: 'covers damage' }));
result = await overlongQuote.send(message('policy', 'Her policy ' + 'waited '.repeat(100) + 'covers damage.'));
assert.equal(result.sense.status, 'uncertain');
check('ambiguous quote location, cross-sentence clues, and source envelopes above 600 characters remain rejected');

const croppedEnvelope = setup(async (body) => ({ ...goodSense(body), phrase: 'insurance policy', evidence: 'covers damage caused by storms' }));
const originalLong = 'Earlier context. '.repeat(150) + envelopeContext;
const policyStart = originalLong.lastIndexOf('policy');
result = await croppedEnvelope.send(message('policy', originalLong, { targetStart: policyStart, targetEnd: policyStart + 6 }));
assert.equal(result.sense.status, 'resolved');
assert.equal(originalLong.slice(result.sense.evidenceNormalization.originalStart, result.sense.evidenceNormalization.originalEnd), result.sense.evidence);
assert.ok(result.sense.evidenceNormalization.originalStart > result.sense.evidenceNormalization.contextStart);
check('envelope offsets remain correct after selected-context cropping');

let running = 0, peak = 0;
const plain = setup(async (body) => { running++; peak = Math.max(peak, running); await sleep(15); running--; return body.format ? goodSense(body) : { rawContent: '测试译文' }; });
const phraseMessage = { type: 'translate', text: 'search policy', mode: 'sentence' };
await Promise.all([plain.send(phraseMessage), plain.send(phraseMessage)]); assert.equal(plain.modelBodies.length, 1);
await Promise.all(Array.from({ length: 7 }, (_, index) => plain.send({ type: 'translate', text: `Unique sentence ${index}.`, mode: 'sentence' })));
assert.equal(peak, 2); assert.equal((await plain.send(phraseMessage)).cached, true);
assert.equal((await plain.send({ type: 'status' })).ok, true);
for (const text of ['', null, 'a'.repeat(6001)]) assert.equal((await plain.send({ type: 'translate', text })).ok, false);
check('ordinary translation/status, inflight deduplication, cache, validation and concurrency-two contracts remain');

console.log(JSON.stringify({ passed: true, scope: 'Engineering contracts using actual local ECDICT resources with mocked model I/O; not semantic quality evaluation', checks: checks.length, details: checks }, null, 2));

if (process.argv.includes('--live-dev')) {
  // Explicit development-only examples, all from previously discussed topics.
  // Never load or tune against a frozen holdout collection here.
  let liveListener;
  let current;
  const nativeFetch = globalThis.fetch.bind(globalThis);
  const raw = [];
  const liveContext = {
    performance, AbortSignal, URL, console,
    chrome: { runtime: { getURL: (name) => `chrome-extension://live-dev/${name}`,
      onMessage: { addListener: (fn) => { liveListener = fn; } } } },
    fetch: async (url, options = {}) => {
      if (url.startsWith('chrome-extension://live-dev/')) {
        const name = url.slice('chrome-extension://live-dev/'.length);
        return { ok: true, json: async () => resource(name) };
      }
      const trace = { url, request: options.body ? JSON.parse(options.body) : null, status: null, rawResponse: null, response: null };
      current.network.push(trace);
      const response = await nativeFetch(url, options);
      trace.status = response.status;
      trace.rawResponse = await response.clone().text();
      try { trace.response = JSON.parse(trace.rawResponse); } catch (_) { /* preserve raw evidence */ }
      return response;
    }
  };
  vm.createContext(liveContext); vm.runInContext(source, liveContext);
  const examples = [
    message('policy', 'The agent revised its search policy after failed experiments.'),
    message('harnesses', 'The system harnesses a research tree to preserve failed experiments.'),
    message('bank', 'We sat on the bank of the river and watched the boats.'),
    { type: 'translate', text: 'florbnicator', context: 'The engineer used a florbnicator to align sensors.', mode: 'word' }
  ];
  const devTargetIndex = process.argv.indexOf('--dev-target');
  const devTarget = devTargetIndex >= 0 ? process.argv[devTargetIndex + 1] : null;
  for (const input of examples.filter((entry) => !devTarget || entry.text === devTarget)) {
    current = { input, startedAt: new Date().toISOString(), network: [] };
    current.output = await new Promise((resolve) => liveListener(input, {}, resolve));
    current.finishedAt = new Date().toISOString();
    raw.push(current);
    console.log(JSON.stringify({ liveDev: input.text, output: current.output.sense, modelCalls: current.network.length }));
  }
  const { createHash } = await import('node:crypto');
  const document = {
    scope: 'Development examples only, Node VM running the actual background + real local bridge/Ollama; not browser E2E or held-out quality evaluation.',
    createdAt: new Date().toISOString(), sourceHash: createHash('sha256').update(source).digest('hex'),
    dictVersion: resource('dict-details/meta.json').version,
    officialFormatReference: 'https://docs.ollama.com/api/chat',
    schemaValidationIsNotSemanticQualityEvidence: true, records: raw
  };
  const promptVersion = source.match(/const PROMPT_VERSION = '([^']+)'/)?.[1] || 'unknown';
  const destination = path.join(root, `data/sense-dev-20261113-${promptVersion}.json`);
  fs.writeFileSync(destination, JSON.stringify(document, null, 2) + '\n');
  console.log(`Saved development evidence: ${destination}`);
}
