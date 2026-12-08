// Correctness checks only (undefined names, duplicate keys, unreachable code …); no style rules.
import globals from 'globals';
const rules = { 'no-undef': 'error', 'no-dupe-keys': 'error', 'no-dupe-args': 'error', 'no-unreachable': 'error', 'no-const-assign': 'error',
  'no-func-assign': 'error', 'no-import-assign': 'error', 'no-obj-calls': 'error', 'no-self-assign': 'error', 'no-unsafe-negation': 'error',
  'use-isnan': 'error', 'valid-typeof': 'error', 'no-redeclare': ['error', { builtinGlobals: false }], 'getter-return': 'error', 'no-dupe-else-if': 'error', 'no-duplicate-case': 'error' };
export default [
  { ignores: ['extension/vendor/**', 'node_modules/**', 'data/**', 'dist/**', 'doc/**', 'html/**', 'reports/**', 'logs/**'] },
  { files: ['extension/**/*.js'], languageOptions: { ecmaVersion: 2024, sourceType: 'script',
      globals: { ...globals.browser, ...globals.serviceworker, chrome: 'readonly', Readability: 'readonly', Highlight: 'readonly', pdfjsLib: 'readonly', Store: 'readonly' } }, rules },
  { files: ['extension/store.js'], languageOptions: { globals: { Store: 'off' } } },   // the file that defines it
  // These two are loaded into the background worker by importScripts and share its top-level names.
  { files: ['extension/reader-backend.js', 'extension/local-updater.js'], languageOptions: { globals: { localNetworkHost: 'readonly', openAiChatEndpoint: 'readonly', privateStore: 'readonly', dbStore: 'readonly', storageReady: 'readonly', privateConnectionDefaults: 'readonly', getConnection: 'readonly', active: 'readonly', queue: 'readonly' } } },
  { files: ['extension/pdf.js'], languageOptions: { sourceType: 'module' } },
  { files: ['extension/**/*.mjs'], languageOptions: { ecmaVersion: 2024, sourceType: 'module', globals: { ...globals.browser } }, rules },
  // Test scripts run code inside pages and workers (page.evaluate), where names come from the extension: no-undef would only produce noise there.
  { files: ['script/**/*.mjs', '*.mjs'], languageOptions: { ecmaVersion: 2024, sourceType: 'module', globals: { ...globals.node, ...globals.browser, chrome: 'readonly' } }, rules: { ...rules, 'no-undef': 'off', 'no-unreachable': 'off' } },
];
