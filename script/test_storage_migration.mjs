#!/usr/bin/env node
// Data written by versions up to 1.6.x (schema 1: flat keys, three IndexedDB databases) must arrive intact in the
// schema-2 layout (extension/store.js) the first time a newer version starts. Real Chromium, real extension:
// seed old-style data, restart the browser on the same profile, inspect what the worker made of it.
import assert from 'node:assert/strict'; import { chromium } from 'playwright';
import { mkdtemp, rm, cp } from 'node:fs/promises'; import path from 'node:path'; import os from 'node:os';
import { project, launchOptions } from './test_context_ui.mjs';
const tmp = await mkdtemp(path.join(os.tmpdir(), 'fishtrap-migrate-')), ext = path.join(tmp, 'ext'), profile = path.join(tmp, 'profile');
await cp(path.join(project, 'extension'), ext, { recursive: true, filter: source => !source.endsWith('connection.local.json') });
const launch = async () => { const browser = await chromium.launchPersistentContext(profile, { ...launchOptions, args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`] });
  const worker = browser.serviceWorkers()[0] || await browser.waitForEvent('serviceworker'); return { browser, worker, id: new URL(worker.url()).host }; };
const legacy = {
  autoGlossEnabled: false, readingLevel: 'cet6', glossDisplay: 'inline', inlineContextBlockedOrigins: ['https://blocked.example'], contextCorrectionAllSites: false,
  zhReviewEnabled: false, readerEnabled: false, readerBlockedOrigins: ['https://nocards.example'], readerLevelByGenre: { news: 'points' }, readerLogEnabled: true, autoContext: false,
  knownWords: ['policy', 'bank'],
  readingHelpFeedback: { schemaVersion: 1, events: [
    { id: 'e1', label: 'needs_help', source: 'explicit_card_request', word: 'ephemeral', lemma: 'ephemeral', origin: 'https://secret-site.example', at: 1796000000000, contextId: 'abc', frequencyRank: 20000, tagMask: 0 },
    { id: 'e2', label: 'needs_help', source: 'unannotated_click', word: 'peer review', lemma: 'peer review', scope: 'unit:peer review', origin: 'https://secret-site.example', at: 1796000001000, contextId: 'def' }] },
  readingMastery: [{ key: 'sense:dissolve|溶解', id: 'm1', origin: 'https://secret-site.example', at: 1796000002000 }],
  learnerCalibration: { version: 'adaptive-yesno-v2', at: 1796000003000, theta: { cet4: -3.1, cet6: -2.8 }, omega: { cet4: 0.4, cet6: 0.4 }, falseAlarm: 0, realItems: 26, knownReal: 12, answers: [{ word: 'obstruction', v: 'know', at: 1796000003000 }] },
  zhReviewLog: { ephemeral: { total: 2, day: '2026-12-01', todayCount: 1, last: 1796000004000 } }, zhReviewDismissed: ['moral'],
  glossUsage: { day: '2026-12-01', requests: 3, input: 10, output: 5 }, readerUsage: { day: '2026-12-01', count: 2 }, connectionRevision: 5, readerConnectionRevision: 6, readingSessionCount: 41,
  localReadingUpdateState: { revision: 'r1', version: '1.6.2' }, 'someone-else:key with spaces': 'foreign' };
const secret = 'sk-MIGRATION-TEST-0123456789';
try {
  let { browser, worker } = await launch();
  await worker.evaluate(async ({ legacy, secret }) => {
    await storageReady;
    const put = (name, stores, rows) => new Promise((resolve, reject) => { const open = indexedDB.open(name, 1);
      open.onupgradeneeded = () => { for (const store of stores) open.result.createObjectStore(store); };
      open.onerror = () => reject(open.error);
      open.onsuccess = () => { const db = open.result, tx = db.transaction(stores, 'readwrite'); for (const [store, key, value] of rows) tx.objectStore(store).put(value, key); tx.oncomplete = () => { db.close(); resolve(); }; tx.onerror = () => reject(tx.error); }; });
    await put('reading-gloss-private', ['kv'], [['kv', 'connection', { format: 'openai', endpoint: 'https://api.example.test/v1/chat/completions', model: 'model-a', apiKey: secret }],
      ['kv', 'readerConnection', { format: 'openai', endpoint: 'https://api.example.test/v1/chat/completions', model: 'model-b', apiKey: secret }]]);
    await put('reading-gloss-results', ['results'], [['results', '["sense","x"]', { value: { gloss: '旧缓存' }, at: Date.now() }]]);
    await put('reading-reader', ['cache', 'pages'], [['cache', 'c1', { at: Date.now(), value: {} }], ['pages', 'view-1', { at: Date.now(), firstAt: Date.now(), url: 'https://example.org/a', title: 'A page', chars: 1200 }]]);
    await new Promise(resolve => chrome.storage.local.clear(resolve));
    await new Promise(resolve => chrome.storage.local.set(legacy, resolve));
  }, { legacy, secret });
  await browser.close();

  ({ browser, worker } = await launch());
  const id = new URL(worker.url()).host;
  const after = await worker.evaluate(async () => {
    await storageReady;
    const all = await new Promise(resolve => chrome.storage.local.get(null, resolve));
    const databases = (await indexedDB.databases()).map(database => database.name).sort();
    const rows = name => dbStore(name, 'readonly', store => store.getAll()), keys = name => dbStore(name, 'readonly', store => store.getAllKeys());
    return { all, databases, secrets: await rows('secrets'), secretKeys: await keys('secrets'), pages: await rows('pages'), pageKeys: await keys('pages'), senses: (await rows('senses')).length, cards: (await rows('cards')).length,
      viaStore: await Store.get({ glossEnabled: true, readingLevel: 'cet4', cardEnabled: true, senseBlockedSites: [], preloadScreens: 5 }), connection: publicConnection(await getConnection()) };
  });
  const { all } = after;
  assert.deepEqual(Object.keys(all).sort(), ['calibration', 'meta', 'settings', 'update', 'wordsHelp', 'wordsKnown', 'wordsMastered', 'wordsReview'], 'only schema-2 keys remain: ' + Object.keys(all));
  assert.deepEqual(all.meta, { schema: 2 });
  assert.deepEqual(all.settings, { glossEnabled: false, readingLevel: 'cet6', glossDisplay: 'inline', senseBlockedSites: ['https://blocked.example'], senseAllSites: false,
    reviewEnabled: false, cardEnabled: false, cardBlockedSites: ['https://nocards.example'], cardLevelByGenre: { news: 'points' }, readingLogEnabled: true, autoContext: false }, 'settings renamed and gathered');
  assert.deepEqual(after.viaStore, { glossEnabled: false, readingLevel: 'cet6', cardEnabled: false, senseBlockedSites: ['https://blocked.example'], preloadScreens: 5 }, 'reads go through the settings object, defaults fill the rest');
  assert.deepEqual(all.wordsKnown, legacy.knownWords);
  assert.equal(all.wordsHelp.length, 2); assert.deepEqual(all.wordsHelp[0], { id: 'e1', source: 'explicit_card_request', word: 'ephemeral', lemma: 'ephemeral', at: 1796000000000, contextId: 'abc', frequencyRank: 20000, tagMask: 0 });
  assert.equal(all.wordsHelp[1].scope, 'unit:peer review');
  assert.deepEqual(all.wordsMastered, [{ key: 'sense:dissolve|溶解', id: 'm1', at: 1796000002000 }]);
  assert.ok(!JSON.stringify(all).includes('secret-site'), 'no site is recorded with learning records any more');
  assert.deepEqual(all.calibration, legacy.learnerCalibration);
  assert.deepEqual(all.wordsReview, { shown: legacy.zhReviewLog, dismissed: ['moral'] });
  assert.deepEqual(all.update, legacy.localReadingUpdateState);
  assert.deepEqual(after.databases, ['fishtrap'], 'one database: ' + after.databases);
  assert.deepEqual(after.secretKeys.sort(), ['connection', 'readerConnection']); assert.ok(after.secrets.every(row => row.apiKey === secret), 'model keys carried over');
  assert.equal(after.connection.endpoint, 'https://api.example.test/v1/chat/completions'); assert.equal(after.connection.model, 'model-a'); assert.ok(!JSON.stringify(after.connection).includes(secret), 'the key is never returned to pages');
  assert.deepEqual(after.pageKeys, ['view-1']); assert.equal(after.pages[0].title, 'A page');
  assert.equal(after.senses + after.cards, 0, 'cached model output is not carried over');
  console.log('PASS legacy storage and databases converted on first start');

  // The learner model still sees the migrated records.
  const page = await browser.newPage(); await page.goto(`chrome-extension://${id}/data.html`);
  const send = message => page.evaluate(m => chrome.runtime.sendMessage(m), message);
  const summary = await send({ type: 'data-summary' });
  assert.deepEqual(summary.records, { helpWords: 2, mastered: 1, wordsKnown: 2, calibrated: true });
  const learner = await send({ type: 'learner-summary' }); assert.equal(learner.level, 'cet6'); assert.equal(learner.calibration?.current, true);
  console.log('PASS summary and learner model read the converted records');

  // Backup: current format out, old format (schema 1) still accepted in.
  const exported = (await send({ type: 'data-export' })).file;
  assert.equal(exported.schema, 2); assert.deepEqual(Object.keys(exported.data).sort(), ['calibration', 'settings', 'wordsHelp', 'wordsKnown', 'wordsMastered', 'wordsReview']);
  assert.ok(!JSON.stringify(exported).includes(secret) && !JSON.stringify(exported).includes('secret-site'));
  await send({ type: 'data-clear', scope: 'all' });
  const cleared = await worker.evaluate(async () => ({ all: await new Promise(resolve => chrome.storage.local.get(null, resolve)), secrets: (await dbStore('secrets', 'readonly', store => store.getAllKeys())).length }));
  assert.deepEqual(cleared, { all: { meta: { schema: 2 } }, secrets: 0 }, 'erase leaves only the schema marker');
  const { 'someone-else:key with spaces': _foreign, ...oldBackup } = legacy;
  const imported = await send({ type: 'data-import', file: { app: 'local-reading-gloss', schema: 1, data: oldBackup } }); assert.equal(imported.ok, true, JSON.stringify(imported));
  const restored = await worker.evaluate(() => new Promise(resolve => chrome.storage.local.get(null, resolve)));
  assert.deepEqual(restored.settings, all.settings); assert.deepEqual(restored.wordsHelp, all.wordsHelp); assert.deepEqual(restored.wordsReview, all.wordsReview); assert.equal(restored.glossUsage, undefined); assert.equal(restored.autoGlossEnabled, undefined);
  await send({ type: 'data-clear', scope: 'all' });
  assert.equal((await send({ type: 'data-import', file: exported })).ok, true);
  const again = await worker.evaluate(() => new Promise(resolve => chrome.storage.local.get(null, resolve)));
  assert.deepEqual({ ...again, update: undefined }, { ...all, update: undefined }, 'a schema-2 backup restores the same data');
  assert.equal((await send({ type: 'data-import', file: { app: 'fishtrap', schema: 2, data: { wordsHelp: { not: 'a list' } } } })).ok, false);
  assert.equal((await send({ type: 'data-import', file: { app: 'fishtrap', schema: 3, data: {} } })).ok, false);
  console.log('PASS backup: schema 2 out, schema 1 and 2 in, malformed files refused');

  // Settings: one stored object, one change record per setting, concurrent writers do not lose each other's change.
  const changes = await page.evaluate(async () => { const seen = []; Store.onChanged(c => seen.push(Object.keys(c).sort().join(',')));
    await Promise.all([Store.set({ glossDensity: 'dense' }), Store.set({ readingLevel: 'cet4' }), Store.set({ cardEnabled: true, wordsKnown: ['x'] })]);
    await new Promise(resolve => setTimeout(resolve, 300)); return { seen, stored: await new Promise(resolve => chrome.storage.local.get(['settings', 'wordsKnown'], resolve)) }; });
  assert.equal(changes.stored.settings.glossDensity, 'dense'); assert.equal(changes.stored.settings.readingLevel, 'cet4'); assert.equal(changes.stored.settings.cardEnabled, true); assert.deepEqual(changes.stored.wordsKnown, ['x']);
  assert.ok(changes.seen.includes('glossDensity') && changes.seen.includes('readingLevel') && !changes.seen.some(keys => keys.includes('settings')), 'change records are per setting: ' + changes.seen.join(' | '));
  console.log('PASS settings writes and change records');
  await browser.close();
} finally { await rm(tmp, { recursive: true, force: true }); }
