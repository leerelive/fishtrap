#!/usr/bin/env node
// Build dist/fishtrap-<version>.zip: the extension folder ready for "Load unpacked", with no private file.
// Run `npm run prepare:resources` first; needs the `zip` command.
import { access, mkdir, mkdtemp, cp, rm, readFile, stat } from 'node:fs/promises'; import { execFileSync } from 'node:child_process';
import path from 'node:path'; import os from 'node:os'; import { fileURLToPath } from 'node:url';
const project = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), source = path.join(project, 'extension');
const manifest = JSON.parse(await readFile(path.join(source, 'manifest.json'), 'utf8'));
const pkg = JSON.parse(await readFile(path.join(project, 'package.json'), 'utf8'));
if (pkg.version !== manifest.version) throw new Error(`version mismatch: package.json ${pkg.version}, manifest ${manifest.version}`);
for (const required of ['dict.json', 'vocabulary-index.json', 'reading-resources.json', 'dictionary-supplement.json', 'difficulty-v3.json', 'dict-details/meta.json', 'vendor/pdfjs/build/pdf.mjs'])
  await access(path.join(source, required)).catch(() => { throw new Error(`missing extension/${required}: run "npm run prepare:resources" first`); });
const PRIVATE = /(?:^|\/)(?:connection\.local\.json|local-update\.json|\.gateway-connection-[^/]*|\.reading-deploy-[^/]*|\.DS_Store)$/;
const work = await mkdtemp(path.join(os.tmpdir(), 'gloss-package-')), name = `fishtrap-${manifest.version}`, staged = path.join(work, name);
try {
  await cp(source, staged, { recursive: true, filter: file => !PRIVATE.test(file.split(path.sep).join('/')) });
  await mkdir(path.join(project, 'dist'), { recursive: true });
  const target = path.join(project, 'dist', name + '.zip'); await rm(target, { force: true });
  execFileSync('zip', ['-q', '-r', '-X', target, name], { cwd: work });
  const listing = execFileSync('unzip', ['-Z1', target]).toString().split('\n').filter(Boolean);
  if (listing.some(file => PRIVATE.test(file))) throw new Error('a private file ended up in the package');
  console.log(JSON.stringify({ package: target, version: manifest.version, files: listing.length, megabytes: +((await stat(target)).size / 1048576).toFixed(1) }));
} finally { await rm(work, { recursive: true, force: true }); }
