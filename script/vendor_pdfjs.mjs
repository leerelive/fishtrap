import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const project = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = path.dirname(require.resolve('pdfjs-dist/package.json'));
const target = path.join(project, 'extension/vendor/pdfjs');
const pkg = JSON.parse(await readFile(path.join(source, 'package.json'), 'utf8'));
if(pkg.name!=='pdfjs-dist'||pkg.version!=='6.5.438')throw new Error(`Refusing unexpected PDF.js package: ${pkg.name}@${pkg.version}; review and update the pinned vendor version explicitly.`);
const assets = ['build/pdf.mjs', 'build/pdf.worker.mjs', 'cmaps', 'standard_fonts', 'wasm', 'iccs', 'web/pdf_viewer.css', 'LICENSE'];
await mkdir(target, { recursive: true });
for (const asset of assets) {
  const destination = path.join(target, asset);
  await mkdir(path.dirname(destination), { recursive: true });
  await cp(path.join(source, asset), destination, { recursive: true, force: true });
}
const checksums = {};
for (const asset of ['build/pdf.mjs', 'build/pdf.worker.mjs', 'web/pdf_viewer.css', 'LICENSE']) {
  checksums[asset] = createHash('sha256').update(await readFile(path.join(target, asset))).digest('hex');
}
await writeFile(path.join(target, 'version.json'), JSON.stringify({ package: pkg.name, version: pkg.version, license: pkg.license, source: 'https://github.com/mozilla/pdf.js', assets, checksums }, null, 2) + '\n');
console.log(JSON.stringify({ version: pkg.version, target, assets }, null, 2));
