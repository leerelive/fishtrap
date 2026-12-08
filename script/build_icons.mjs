#!/usr/bin/env node
// Render extension/icons/icon.svg to the PNG sizes the manifest uses. Maintainer step (needs Playwright's Chromium).
import { chromium } from 'playwright'; import { readFile, writeFile } from 'node:fs/promises'; import path from 'node:path';
import { fileURLToPath } from 'node:url';
const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../extension/icons');
const svg = await readFile(path.join(dir, 'icon.svg'), 'utf8');
const browser = await chromium.launch();
try {
  for (const size of [16, 32, 48, 128]) {
    const page = await browser.newPage({ viewport: { width: size, height: size }, deviceScaleFactor: 1 });
    await page.setContent(`<body style="margin:0;background:transparent">${svg.replace('<svg ', `<svg width="${size}" height="${size}" style="display:block" `)}`);
    await writeFile(path.join(dir, `icon${size}.png`), await page.screenshot({ omitBackground: true })); await page.close();
  }
} finally { await browser.close(); }
console.log('icons written to', dir);
