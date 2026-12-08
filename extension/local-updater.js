// Local unpacked deployment updater. Loaded last by background.js.
// No network server, native host, Chrome debugging API, or web page reload.
(() => {
  'use strict';
  const ALARM = 'local-reading-deployment-check';
  const KEY = 'update';
  const MARKER = 'local-update.json';
  let checking = false;
  let reloading = false;
  let development = false;

  async function readMarker() {
    const response = await fetch(chrome.runtime.getURL(MARKER), {cache: 'no-store'});
    if (!response.ok) return null;
    const raw = await response.text();
    if (raw.length > 2048) return null;
    const value = JSON.parse(raw);
    if (value.schema !== 1 || !/^[a-f0-9]{32}$/.test(value.revision || '') ||
        !/^\d+\.\d+\.\d+(?:\.\d+)?$/.test(value.version || '')) return null;
    return {revision: value.revision, version: value.version};
  }

  async function state() {
    return (await chrome.storage.local.get(KEY))[KEY] || {};
  }

  async function save(value) {
    await chrome.storage.local.set({[KEY]: value});
  }

  function synchronousBusyReason() {
    // The main background owns these counters. Avoid interrupting model jobs.
    if ((typeof active === 'number' && active > 0) ||
        (typeof queue !== 'undefined' && queue.length > 0)) return 'model_busy';
    if (typeof globalThis.__readingReaderBusy === 'function' && globalThis.__readingReaderBusy()) return 'reader_busy';
    if ((typeof globalThis.__readingFeedbackBusy === 'function' && globalThis.__readingFeedbackBusy()) ||
        (globalThis.__readingFeedbackWritesPending || 0) > 0) return 'feedback_busy';
    return '';
  }

  async function deferReason() {
    const busy = synchronousBusyReason();
    if (busy) return busy;
    if (chrome.runtime.getContexts) {
      const contexts = await chrome.runtime.getContexts({contextTypes: ['TAB', 'POPUP', 'SIDE_PANEL']});
      const statusURL = chrome.runtime.getURL('update-status.html');
      if (contexts.some(item => item.documentUrl && item.documentUrl.split(/[?#]/)[0] !== statusURL)) {
        return 'extension_page_open';
      }
    }
    return '';
  }

  async function check() {
    if (!development || checking || reloading) return;
    checking = true;
    try {
      const marker = await readMarker();
      if (!marker) return;
      const previous = await state();
      const runningVersion = chrome.runtime.getManifest().version;
      const now = new Date().toISOString();
      if (!previous.acceptedRevision && !previous.requestedRevision && runningVersion === marker.version) {
        await save({acceptedRevision: marker.revision, runningVersion, confirmedAt: now,
          state: 'loaded', reloadCount: 0, reloadsWebPages: false});
        return;
      }
      if (previous.requestedRevision === marker.revision) {
        // A request is attempted only once. A new worker confirms it at startup.
        return;
      }
      if (previous.acceptedRevision === marker.revision) return;
      const reason = await deferReason();
      if (reason) {
        await save({...previous, state: 'deferred', desiredRevision: marker.revision,
          desiredVersion: marker.version, deferredReason: reason, checkedAt: now});
        return;
      }
      await save({...previous, state: 'reload_requested', requestedRevision: marker.revision,
        desiredVersion: marker.version, requestedAt: now, deferredReason: '',
        reloadCount: (previous.reloadCount || 0) + 1, reloadsWebPages: false});
      // Storage persistence yields the worker. Work or a PDF could have started
      // during that await, so check again and roll back the pending request.
      const lateReason = await deferReason() || synchronousBusyReason();
      if (lateReason) {
        await save({...previous, state: 'deferred', desiredRevision: marker.revision,
          desiredVersion: marker.version, deferredReason: lateReason, checkedAt: now});
        return;
      }
      reloading = true;
      chrome.runtime.reload();
    } catch (_) {
      // Missing or partially staged resources are not a reason to reload.
      // Do not copy filesystem/network errors into user-visible status.
    } finally {
      checking = false;
    }
  }

  async function boot() {
    try {
      // getSelf is explicitly available without the management permission.
      const self = await chrome.management.getSelf();
      if (self.installType !== 'development') return;
      development = true;
      const marker = await readMarker();
      const previous = await state();
      const runningVersion = chrome.runtime.getManifest().version;
      if (marker && previous.requestedRevision === marker.revision) {
        if (runningVersion === marker.version) {
          await save({acceptedRevision: marker.revision, runningVersion,
            confirmedAt: new Date().toISOString(), state: 'reloaded',
            reloadCount: previous.reloadCount || 1, reloadsWebPages: false});
        } else {
          await save({...previous, runningVersion, state: 'version_mismatch',
            checkedAt: new Date().toISOString()});
        }
      }
      await chrome.alarms.create(ALARM, {periodInMinutes: 1});
      await check();
    } catch (_) {}
  }

  chrome.alarms.onAlarm.addListener(alarm => {
    if (alarm.name === ALARM) void check();
  });
  chrome.runtime.onInstalled.addListener(() => { void check(); });
  chrome.runtime.onStartup.addListener(() => { void check(); });
  chrome.runtime.onMessage.addListener((message, sender, reply) => {
    // Only our own extension pages can request status/checks; content scripts
    // cannot trigger an update through a page-controlled message.
    if (!message || !['local-update-status', 'local-update-check'].includes(message.type)) return;
    if (sender.id !== chrome.runtime.id || !String(sender.url || '').startsWith(chrome.runtime.getURL(''))) {
      reply({ok: false}); return;
    }
    (async () => {
      if (message.type === 'local-update-check') await check();
      const saved = await state();
      const allowed = ['acceptedRevision', 'runningVersion', 'confirmedAt', 'state', 'reloadCount',
        'reloadsWebPages', 'desiredRevision', 'desiredVersion', 'deferredReason', 'checkedAt',
        'requestedRevision', 'requestedAt'];
      const update = Object.fromEntries(allowed.filter(key => Object.hasOwn(saved, key)).map(key => [key, saved[key]]));
      reply({ok: true, runningVersion: chrome.runtime.getManifest().version, update,
        scope: 'Extension restart only. Existing web pages are not refreshed.'});
    })().catch(() => reply({ok: false}));
    return true;
  });
  void boot();
})();
