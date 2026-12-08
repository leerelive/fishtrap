// The one place that knows how this extension's data is laid out in chrome.storage.local.
//
//   meta          { schema: 2 }
//   settings      one object; only values the reader changed are stored, the defaults live in SETTINGS below
//   calibration   result of the optional vocabulary check
//   wordsKnown    [lemma]                 words the reader told us never to gloss
//   wordsHelp     [{ id, word, lemma, scope?, source, contextId, at, frequencyRank?, tagMask? }]   look-ups, newest last
//   wordsMastered [{ id, key, at }]       senses / phrases marked "I know this"
//   wordsReview   { shown: { lemma: { total, day, todayCount, last } }, dismissed: [lemma] }       review on Chinese pages
//   usageGloss, usageCards, revGloss, revCards, update      counters and internal state; never exported
//
// Callers read and write settings by name, as if they were top-level keys: Store.get({ glossEnabled: true }),
// Store.set({ readingLevel: 'cet6' }), and Store.onChanged gets one change record per setting. Keys that are not
// settings pass straight through. Model keys are not here at all: they live in IndexedDB (see background.js).
const Store = (() => {
  const SCHEMA = 2;
  const SETTINGS = Object.freeze({
    // word glosses
    glossEnabled: true, readingLevel: 'cet4', glossDisplay: 'auto', glossDensity: 'normal', preloadScreens: 5,
    // sentence-level senses from the model, and where they may run
    senseEnabled: false, senseAllSites: true, senseAllowedSites: [], senseBlockedSites: [],
    // selection card and page translation
    autoContext: true, clickVocabulary: true, pageTranslationEnabled: false,
    // review on Chinese pages
    reviewEnabled: true, reviewDensity: 'normal',
    // AI page cards
    cardEnabled: true, cardMode: 'auto', cardBlockedSites: [], cardAllowLocal: false, cardDebug: false, cardLevelByGenre: {},
    // local reading log
    readingLogEnabled: false
  });
  const isSetting = name => Object.hasOwn(SETTINGS, name);
  const area = () => globalThis.chrome?.storage?.local;

  // chrome.storage with the callback form (works in every context, including after the extension was reloaded).
  function raw(method, values) {
    if (!area()?.[method]) return method === 'get' ? Promise.resolve({}) : Promise.reject(new Error('当前环境不能保存设置'));
    return new Promise((resolve, reject) => {
      let settled = false;
      const done = value => { if (settled) return; settled = true; const error = chrome.runtime?.lastError; error ? reject(new Error(error.message || '读写设置失败')) : resolve(value); };
      try { const pending = area()[method](values, done); pending?.then?.(done, error => { if (!settled) { settled = true; reject(error); } }); }
      catch (error) { if (!settled) { settled = true; reject(error); } }
    });
  }

  // Data written by versions before schema 2 is converted once, by the background worker. Any other context that
  // gets there first waits for it. The worker replaces `ready` with its own migration promise.
  let checked = null;
  const api = { SCHEMA, SETTINGS, isSetting, raw, ready: null };
  function ensure() {
    if (api.ready) return api.ready;
    checked ||= raw('get', { meta: null }).then(async ({ meta }) => {
      if (meta?.schema === SCHEMA || !chrome.runtime?.sendMessage) return;
      await new Promise(resolve => { try { chrome.runtime.sendMessage({ type: 'storage-ready' }, () => { void chrome.runtime.lastError; resolve(); }); } catch (_) { resolve(); } });
    }).catch(() => {});
    return checked;
  }

  api.get = async query => {
    await ensure();
    if (query == null) return raw('get', null);
    const defaults = typeof query === 'string' ? { [query]: undefined } : Array.isArray(query) ? Object.fromEntries(query.map(name => [name, undefined])) : query;
    const names = Object.keys(defaults), request = {};
    for (const name of names) if (!isSetting(name)) request[name] = defaults[name] === undefined ? null : defaults[name];   // chrome drops keys whose default is undefined
    if (names.some(isSetting)) request.settings = {};
    const stored = await raw('get', request), saved = stored.settings && typeof stored.settings === 'object' ? stored.settings : {}, out = {};
    for (const name of names) out[name] = !isSetting(name) ? (stored[name] === null && defaults[name] === undefined ? undefined : stored[name]) : Object.hasOwn(saved, name) ? saved[name] : defaults[name] !== undefined ? defaults[name] : SETTINGS[name];
    return out;
  };

  // Settings are one stored object, so a write is read-modify-write; writes from one context are queued.
  let writes = Promise.resolve();
  const editSettings = change => { const task = writes.catch(() => {}).then(async () => {
    const stored = (await raw('get', { settings: {} })).settings, next = { ...(stored && typeof stored === 'object' ? stored : {}) };
    const extra = change(next) || {}; await raw('set', { ...extra, settings: next }); }); writes = task; return task; };
  api.set = async values => {
    await ensure();
    const settings = {}, other = {};
    for (const [name, value] of Object.entries(values || {})) (isSetting(name) ? settings : other)[name] = value;
    if (!Object.keys(settings).length) return raw('set', other);
    return editSettings(next => { Object.assign(next, settings); return other; });
  };
  api.remove = async names => {
    await ensure();
    const list = [].concat(names), settings = list.filter(isSetting), other = list.filter(name => !isSetting(name));
    if (other.length) await raw('remove', other);
    if (settings.length) await editSettings(next => { for (const name of settings) delete next[name]; });
  };

  // listener(changes, 'local'): like chrome.storage.onChanged, with the settings object unfolded into one
  // { oldValue, newValue } record per setting that actually changed.
  api.onChanged = listener => {
    globalThis.chrome?.storage?.onChanged?.addListener?.((changes, areaName) => {
      if (areaName !== 'local') return;
      const flat = { ...changes };
      if (changes.settings) {
        delete flat.settings;
        const before = changes.settings.oldValue || {}, after = changes.settings.newValue || {};
        for (const name of new Set([...Object.keys(before), ...Object.keys(after)]))
          if (JSON.stringify(before[name]) !== JSON.stringify(after[name])) flat[name] = { oldValue: before[name], newValue: after[name] };
      }
      if (Object.keys(flat).length) listener(flat, areaName);
    });
  };
  return api;
})();
