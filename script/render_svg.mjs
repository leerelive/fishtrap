#!/usr/bin/env node
// Render an SVG file to PNG at a fixed size:  node script/render_svg.mjs in.svg out.png 1280 640
import { chromium } from 'playwright'; import { readFile } from 'node:fs/promises';
const [input, output, width, height] = process.argv.slice(2);
const browser = await chromium.launch({ channel: 'chromium', headless: true }), page = await browser.newPage({ viewport: { width: +width, height: +height } });
await page.setContent(`<style>html,body{margin:0;background:#0b1711}svg{display:block}</style>${await readFile(input, 'utf8')}`); await page.waitForTimeout(400);
await page.screenshot({ path: output }); await browser.close();
