// Page cards (1.2.0): local reading log. Off unless the user turned it on (readingLogEnabled). One row per page that got a card:
// active reading time (page visible + window focused + input within the last 5 s), deepest scroll, panel use.
// No page text, no selections, no form content, no URL parameters; rows stay in this browser (see reader-backend.js).
(() => {
  const R = globalThis.__readingReader;
  if (!R || R.log) return;
  let enabled = false, row = null, lastInput = 0, dirty = false, ticks = 0;
  Store.get({ readingLogEnabled: false }).then(v => { enabled = v.readingLogEnabled === true; }).catch(() => {});
  Store.onChanged((changes, area) => { if (area === 'local' && changes.readingLogEnabled) enabled = changes.readingLogEnabled.newValue === true; });
  const touch = () => { lastInput = Date.now(); };
  for (const type of ['scroll', 'wheel', 'keydown', 'pointerdown', 'pointermove', 'touchstart']) addEventListener(type, touch, { passive: true, capture: true });
  function flush() {
    if (!enabled || !row || !dirty || !row.genre) return; dirty = false;
    chrome.runtime.sendMessage({ type: 'reader-log', row }).catch(() => {});
  }
  R.log = {
    page(fields) { if (!row || fields.genre) row = { viewId: Date.now().toString(36) + Math.random().toString(36).slice(2, 8), firstAt: Date.now(), activeMs: 0, scrollMax: 0, opens: 0, jumps: 0, levels: {} }; Object.assign(row, fields); dirty = true; },
    event(kind, level) { if (!row) return; if (kind === 'open') row.opens++; else if (kind === 'jump') row.jumps++; else if (kind === 'level') row.levels[level] = (row.levels[level] || 0) + 1; dirty = true; },
    flush,
  };
  setInterval(() => {
    if (!row || !enabled) return;
    if (document.visibilityState === 'visible' && document.hasFocus() && Date.now() - lastInput < 5000) {
      row.activeMs += 1000; dirty = true;
      const full = Math.max(1, document.documentElement.scrollHeight - innerHeight);
      row.scrollMax = Math.max(row.scrollMax, Math.min(100, Math.round(scrollY / full * 100)));
    }
    if (++ticks % 30 === 0) flush();
  }, 1000);
  addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flush(); });
  addEventListener('pagehide', flush);
})();
