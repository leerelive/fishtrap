#!/usr/bin/env node
// Engineering checks for display contracts and approved configuration; not a semantic quality score.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
const project = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = fs.readFileSync(path.join(project,'extension/store.js'),'utf8')+'\n'+fs.readFileSync(path.join(project, 'extension/background.js'), 'utf8');
const dictionary = JSON.parse(fs.readFileSync(path.join(project, 'extension/dict.json'), 'utf8'));
const index = JSON.parse(fs.readFileSync(path.join(project, 'extension/vocabulary-index.json'), 'utf8'));
const corrections = JSON.parse(fs.readFileSync(path.join(project, 'extension/gloss-corrections.json'), 'utf8'));
const resources = new Map();
const hash = (value) => createHash('sha256').update(value).digest('hex');
const checks = [];
const passed = (name) => checks.push(name);
function resource(name) {
  if (!resources.has(name)) resources.set(name, JSON.parse(fs.readFileSync(path.join(project, 'extension', name), 'utf8')));
  return resources.get(name);
}
function setup({ dictionaryOverride, correctionsOverride, missingDetails = false } = {}) {
  let listener, remoteCalls = 0;
  const loaded = [];
  const context = { performance, AbortSignal, console,
    chrome: { runtime: { getURL: (name) => 'chrome-extension://test/' + name, onMessage: { addListener: (fn) => { listener = fn; } } } },
    fetch: async (url) => {
      if (!url.startsWith('chrome-extension://test/')) { remoteCalls++; throw new Error('No remote/model access allowed'); }
      const name = url.slice('chrome-extension://test/'.length); loaded.push(name);
      if (missingDetails && name.startsWith('dict-details/')) return { ok: false, status: 404 };
      return { ok: true, json: async () => name === 'dict.json' ? dictionaryOverride || dictionary : name === 'gloss-corrections.json' ? correctionsOverride || corrections : resource(name) };
    }
  };
  vm.createContext(context); vm.runInContext(source, context);
  return { context, loaded, get remoteCalls() { return remoteCalls; },
    send: (words, extra = {}) => new Promise((resolve) => listener({ type: 'auto-gloss-lookup', words, level: 'cet4', maxResults: 80, ...extra }, {}, resolve)) };
}

assert.equal(Object.keys(corrections.entries).length, 13);
for (const [lemma, correction] of Object.entries(corrections.entries)) {
  assert.equal(correction.lemma, lemma);
  assert.equal(correction.expectedRawGloss, dictionary.words[lemma]);
  assert.equal(correction.compactEntrySha256, hash(JSON.stringify({ word: lemma, translation: dictionary.words[lemma] })));
  assert.equal(correction.sourceEntrySha256, hash(JSON.stringify(correction.frozenEntry)));
  const actual = resource('dict-details/' + lemma.slice(0, 2) + '.json').entries[lemma][0];
  assert.equal(JSON.stringify(correction.frozenEntry), JSON.stringify(actual));
  assert.equal(correction.reviewType, 'model_direct_review_not_human_review');
}
passed('13 root-approved display errata retain exact frozen source entries and independently checked audit digests');

const runner = setup();
const corrected = await runner.send(Object.keys(corrections.entries));
assert.equal(corrected.ok, true);
for (const row of corrected.results) {
  if(row.normalizedWord==='tons'&&row.lemma==='ton'){assert.equal(row.displayGloss,'吨');assert.equal(row.displaySource,'dictionary_segment');continue;}
  const correction = corrections.entries[row.lemma];
  assert.equal(row.translation, dictionary.words[row.lemma]);
  assert.equal(row.rawGloss, row.translation);
  assert.equal(row.displayGloss, correction.displayGloss);
  assert.equal(row.displaySource, 'reviewed_correction');
  assert.equal(row.displayCorrection.id, correction.id);
  assert.ok(row.normalizationActions.includes('apply_versioned_reviewed_display_correction'));
}
const inflected = (await runner.send(['mitigates'])).results[0];
assert.equal(inflected.lemma, 'mitigate');
assert.equal(inflected.translation, dictionary.words.mitigate);
assert.equal(inflected.displayGloss, corrections.entries.mitigate.displayGloss);
passed('display corrections apply only to the matching lexical lemma/raw entry; original translation remains unchanged including official inflection');

const projection = vm.runInContext('projectDictionaryDisplay', runner.context);
function display(text) { return projection({ lemma: 'synthetic', translation: text }, dictionary, { entries: {}, version: 'fixture' }); }
let row = display('n. 一个完整但超过十二个汉字预算的释义；简短义');
assert.equal(row.displayGloss, '简短义');
assert.equal(row.rawGloss, 'n. 一个完整但超过十二个汉字预算的释义；简短义');
assert.ok(row.candidateRejections.some((item) => item.reason === 'complete_sense_exceeds_display_budget'));
row = display('adj. 冷静的；镇定的'); assert.equal(row.displayGloss, '冷静的');
row = display('一段没有分义边界且远远超过十二个汉字预算的长解释');
assert.equal(row.displayGloss, ''); assert.equal(row.rejectionReason, 'no_complete_short_sense');
row = display('利用...；完整义'); assert.equal(row.displayGloss, '完整义');
row = display('词义（不完整；另义'); assert.equal(row.displayGloss, '');
row = display('领域[医]；另一义'); assert.equal(row.displayGloss, '领域[医]');
row = display('释义\\n第二义'); assert.equal(row.displayGloss, '释义');
passed('projection selects whole bounded senses, removes leading POS only, preserves qualifiers, and never manufactures truncated fragments');
const normal = (await runner.send(['counterfactual', 'parsimonious'])).results;
assert.equal(normal.find((item) => item.normalizedWord === 'counterfactual').displayGloss, '反事实的');
assert.equal(normal.find((item) => item.normalizedWord === 'parsimonious').displayGloss, '过度节俭的');
assert.ok(normal.every((item) => item.displaySource === 'dictionary_segment'));
passed('ordinary dictionary projection uses complete first senses without pretending to infer the article context');

const changedDictionary = { ...dictionary, words: { ...dictionary.words, ostensibly: '变更后的原始词条' } };
const mismatched = (await setup({ dictionaryOverride: changedDictionary }).send(['ostensibly'])).results[0];
assert.equal(mismatched.displayGloss, ''); assert.equal(mismatched.rejectionReason, 'correction_source_mismatch');
assert.equal(mismatched.translation, '变更后的原始词条'); assert.equal(mismatched.suggested, false);
passed('errata fail closed on changed raw source while retaining the raw value for inspection');

const participles = await runner.send(['dissipated', 'meticulous', 'reassessing', 'gifted']);
const dissipated = participles.results.find((item) => item.normalizedWord === 'dissipated');
assert.equal(dissipated.suggested, false); assert.equal(dissipated.displayStatus, 'context_required');
assert.equal(dissipated.rejectionReason, 'independent_participle_sense');
assert.equal(dissipated.displayGloss, ''); assert.equal(dissipated.rawGloss, dictionary.words.dissipated);
assert.ok(dissipated.suppressionEvidence.exchange.includes('0:'));
for (const word of ['meticulous', 'reassessing']) {
  const item = participles.results.find((value) => value.normalizedWord === word);
  assert.notEqual(item.rejectionReason, 'independent_participle_sense');
  assert.ok(item.displayGloss);
}
passed('official participle plus independent adjective plus verb-root evidence suppresses only generic auto display, not ordinary adjective or pure inflection');

const numbers = await runner.send(['two', 'ten', 'nineteen', 'twenty', 'ninety', 'hundred', 'thousand', 'million', 'billion', 'tens', 'hundreds', 'thousands', 'millions', 'billions', 'tons', 'trillion']);
for (const item of numbers.results.filter((value) => !['tons', 'trillion'].includes(value.normalizedWord))) {
  assert.equal(item.selectionReason, 'basic_number_word'); assert.equal(item.suggested, false);
}
for (const word of ['tons', 'trillion']) assert.notEqual(numbers.results.find((item) => item.normalizedWord === word).selectionReason, 'basic_number_word');
assert.equal(numbers.results.find((item) => item.normalizedWord === 'tons').displayGloss, '吨');
passed('explicit number policy excludes approved base quantities/plurals without treating units or arbitrary s-suffixed words as numbers');

const candidates = Object.keys(dictionary.words).filter((word) => /^[a-z]{4,}$/.test(word) && !index.words[word] && !index.inflections[word]).slice(0, 200);
const bounded = await runner.send(candidates, { maxResults: 3 });
assert.ok(bounded.detailInspections <= 3); assert.ok(bounded.suggestedCount <= 3);
const failures = await setup({ missingDetails: true }).send(['meticulous']);
assert.equal(failures.results[0].suggested, false); assert.equal(failures.results[0].rejectionReason, 'dictionary_details_unavailable');
assert.equal(runner.remoteCalls, 0);
passed('details are inspected for only the bounded final candidates and missing resources do not trigger invented or model-backed annotations');
console.log(JSON.stringify({ passed: true, scope: 'Engineering format/provenance contracts and root-approved configuration delivery, not independent semantic quality evaluation',
  correctionCount: Object.keys(corrections.entries).length, checks: checks.length, details: checks }, null, 2));
