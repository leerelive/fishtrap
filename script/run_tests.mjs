#!/usr/bin/env node
// Run every offline test (mock transports, isolated Chromium, no network, no key). `npm test`.
// Tests that need a real model, a real key or real sites are listed in LIVE and only run by hand.
//   node script/run_tests.mjs [name-filter] [--jobs N]
import { readdir } from 'node:fs/promises'; import { spawn } from 'node:child_process';
import path from 'node:path'; import { fileURLToPath } from 'node:url';
const dir = path.dirname(fileURLToPath(import.meta.url)), args = process.argv.slice(2);
const jobsAt = args.indexOf('--jobs'), jobs = jobsAt >= 0 ? Number(args[jobsAt + 1]) : 3, filter = args.find((a, i) => !a.startsWith('--') && (jobsAt < 0 || i !== jobsAt + 1)) || '';
const LIVE = new Set(['test_fresh_install.mjs', 'test_paper_reading_units.mjs', 'test_paper_sense_focus.mjs', 'test_reader_installed.mjs',
  'test_real_article_layout.mjs', 'test_preview_native_article.mjs', 'test_context_ui.mjs' /* shared harness, run through its importers */]);
const tests = (await readdir(dir)).filter(name => /^test_.*\.mjs$/.test(name) && !/_live|livebench/.test(name) && !LIVE.has(name) && name.includes(filter)).sort();
const failed = []; let next = 0, done = 0;
const run = name => new Promise(resolve => {
  const started = Date.now(), child = spawn(process.execPath, [path.join(dir, name)], { stdio: ['ignore', 'pipe', 'pipe'] });
  let output = ''; child.stdout.on('data', d => output += d); child.stderr.on('data', d => output += d);
  const timer = setTimeout(() => child.kill('SIGKILL'), 420000);
  child.on('close', code => { clearTimeout(timer); resolve({ name, ok: code === 0, seconds: Math.round((Date.now() - started) / 1000), output }); });
});
async function worker() {
  while (next < tests.length) {
    let result = await run(tests[next++]);
    // Browser tests share the machine: one retry separates a real failure from a timing hiccup under load.
    if (!result.ok) { const again = await run(result.name); again.retried = true; result = again; }
    done++; console.log(`${result.ok ? 'PASS' : 'FAIL'} ${result.name} (${result.seconds}s${result.retried ? ', after one retry' : ''}) [${done}/${tests.length}]`);
    if (!result.ok) failed.push(result);
  }
}
await Promise.all(Array.from({ length: Math.max(1, jobs) }, worker));
for (const result of failed) console.log(`\n--- ${result.name} ---\n${result.output.split('\n').filter(line => !/^\s+at /.test(line)).slice(-25).join('\n')}`);
console.log(`\n${tests.length - failed.length}/${tests.length} passed`);
process.exit(failed.length ? 1 : 0);
