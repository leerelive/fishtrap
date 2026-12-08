#!/usr/bin/env node
// Screenshots and the demo animation used in the README (docs/img). Isolated Chromium, a copy of the extension.
//   node script/capture_media.mjs <outDir>                         offline part: glosses, word card, popup, calibration, demo frames 1-5
//   FISHTRAP_CAPTURE_CONN=conn.json node script/capture_media.mjs <outDir> --live <article-url>
//       also: sentence-level glosses and a page card on a real article with a real model (demo frame 6)
//       (conn.json = {format:"openai",endpoint,model,apiKey}; the key is typed nowhere and never printed)
// The demo GIF is assembled from the frames by Python + Pillow (frames/*.png -> demo.gif).
import { chromium } from 'playwright';
import { mkdtemp, rm, mkdir, cp, readFile, writeFile } from 'node:fs/promises'; import { execFileSync } from 'node:child_process';
import http from 'node:http'; import path from 'node:path'; import os from 'node:os';
import { project, launchOptions } from './test_context_ui.mjs';
const out = path.resolve(process.argv[2]), liveAt = process.argv.indexOf('--live'), liveUrl = liveAt > 0 ? process.argv[liveAt + 1] : '';
const conn = process.env.FISHTRAP_CAPTURE_CONN ? JSON.parse(await readFile(process.env.FISHTRAP_CAPTURE_CONN, 'utf8')) : null;
await mkdir(path.join(out, 'frames'), { recursive: true });
const article = `<!doctype html><html lang="en"><meta charset="utf-8"><title>On forgetting the words</title>
<body style="max-width:660px;margin:36px auto;padding:0 28px;font:19px/1.75 Georgia,'Times New Roman',serif;color:#1d1d1b;background:#fffefb">
<p style="font:600 13px/1 system-ui,sans-serif;letter-spacing:.08em;color:#8a857a;text-transform:uppercase">Essay</p>
<h1 style="font-size:34px;line-height:1.2;margin:8px 0 18px">On forgetting the words</h1>
<p>A fluent reader does not translate. The words dissolve the moment they are understood, and what remains is the scene, the argument, the voice. For a learner the page is different: every unfamiliar word is a small obstruction, and a dozen of them can make a paragraph impenetrable.</p>
<p>The usual remedies are blunt. A dictionary interrupts the sentence you were trying to hold in mind. A full translation removes the obstruction and the exercise along with it. What a reader needs is closer to scaffolding: a discreet hint beside the one word that would otherwise stall them, and nothing at all beside the words they already know.</p>
<p>Scaffolding is meant to be ephemeral. As a word recurs across articles it becomes familiar, the hint grows redundant, and it should quietly disappear. The measure of a good annotation is how soon you can discard it.</p>
</body></html>`;
const server = http.createServer((request, response) => { response.setHeader('content-type', 'text/html; charset=utf-8'); response.end(article); }).listen(0, '127.0.0.1');
await new Promise(resolve => server.once('listening', resolve)); const local = `http://localhost:${server.address().port}/essay`;
const tmp = await mkdtemp(path.join(os.tmpdir(), 'fishtrap-media-')), ext = path.join(tmp, 'ext');
await cp(path.join(project, 'extension'), ext, { recursive: true, filter: source => !source.endsWith('connection.local.json') });
if (conn) { const manifest = JSON.parse(await readFile(path.join(ext, 'manifest.json'), 'utf8')); manifest.host_permissions.push(new URL(conn.endpoint).origin + '/*'); await writeFile(path.join(ext, 'manifest.json'), JSON.stringify(manifest)); }
const browser = await chromium.launchPersistentContext(path.join(tmp, 'profile'), { ...launchOptions, viewport: { width: 900, height: 560 }, deviceScaleFactor: 2,
  args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`] });
const log = {};
try {
  const worker = browser.serviceWorkers()[0] || await browser.waitForEvent('serviceworker'), id = new URL(worker.url()).host;
  await worker.evaluate(() => Store.set({ senseAllSites: false, autoContext: false, glossEnabled: true, readingLevel: 'cet4', glossDisplay: 'inline', cardEnabled: false }));
  if (conn) {   // real model: the glosses in the demo are then the sentence-level ones
    const setup = await browser.newPage(); await setup.goto(`chrome-extension://${id}/popup.html`);
    const send = message => setup.evaluate(m => chrome.runtime.sendMessage(m), message);
    log.saved = (await send({ type: 'connection-save', endpoint: conn.endpoint, format: conn.format || 'openai', model: conn.model, apiKey: conn.apiKey })).ok;
    log.tested = (await send({ type: 'connection-test' })).ok; log.card = (await send({ type: 'reader-connection-save', sameAsGloss: true })).ok;
    await worker.evaluate(() => Store.set({ senseAllSites: true, autoContext: true })); await setup.close();
  }
  const settled = async page => { if (!conn) return; for (let i = 0; i < 45; i++) { const left = await page.evaluate(() => [...document.querySelectorAll('[data-reading-word]')].filter(n => !['confirmed', 'corrected'].includes(n.dataset.readingCorrection)).length); if (!left) break; await page.waitForTimeout(1000); } };
  // Warm the dictionary so the first frame of the demo is the bare page and the second has the glosses.
  const warm = await browser.newPage(); await warm.goto(local + '?warm'); await warm.locator('[data-reading-word]').first().waitFor({ timeout: 30000 }); await settled(warm); await warm.close();
  const page = await browser.newPage(); const frame = name => page.screenshot({ path: path.join(out, 'frames', name + '.png') });
  await page.route('**/essay', async route => { await route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: article }); });
  await worker.evaluate(() => Store.set({ glossEnabled: false }));
  await page.goto(local); await page.waitForTimeout(600); await frame('1-plain');
  await worker.evaluate(() => Store.set({ glossEnabled: true }));
  await page.reload(); await page.locator('[data-reading-word]').first().waitFor({ timeout: 30000 }); await settled(page); await page.waitForTimeout(1200); await frame('2-glossed');
  await page.screenshot({ path: path.join(out, 'notes.png') });
  log.glossed = await page.locator('[data-reading-word]').evaluateAll(nodes => nodes.map(node => node.textContent.trim().replace(/\s+/g, ' ')));
  const target = page.locator('[data-reading-word]', { hasText: 'ephemeral' }).first();
  await (await target.count() ? target : page.locator('[data-reading-word]').nth(3)).click(); await page.waitForTimeout(1600); await frame('3-card');
  await page.screenshot({ path: path.join(out, 'word-card.png') });
  const known = page.getByText('我认识，不再提示').first();
  if (await known.count()) { await known.click(); await page.waitForTimeout(900); await frame('4-known'); await page.keyboard.press('Escape'); await page.waitForTimeout(2600);
    await page.reload(); await page.locator('[data-reading-word]').first().waitFor({ timeout: 30000 }); await settled(page); await page.waitForTimeout(1000); await frame('5-gone'); }
  log.afterKnown = await page.locator('[data-reading-word]').count();
  for (const [name, file, width, height] of [['popup', 'popup.html', 340, 600], ['calibrate', 'calibrate.html', 900, 620], ['data', 'data.html', 900, 620]]) {
    const extra = await browser.newPage(); await extra.setViewportSize({ width, height }); await extra.goto(`chrome-extension://${id}/${file}`); await extra.waitForTimeout(1200);
    await extra.screenshot({ path: path.join(out, name + '.png'), fullPage: name !== 'popup' }); await extra.close();
  }
  if (conn && liveUrl) {
    await worker.evaluate(() => Store.set({ cardEnabled: true }));
    const real = await browser.newPage(); await real.setViewportSize({ width: 1280, height: 800 });
    await real.goto(liveUrl, { waitUntil: 'domcontentloaded', timeout: 60000 }); await real.locator('[data-reading-word]').first().waitFor({ timeout: 40000 });
    await real.waitForTimeout(30000);                                   // sentence-level answers and the page card arrive
    await real.screenshot({ path: path.join(out, 'live-glosses.png') });
    log.liveStates = await real.evaluate(() => { const count = {}; for (const node of document.querySelectorAll('[data-reading-word]')) { const key = node.dataset.readingCorrection || 'preview'; count[key] = (count[key] || 0) + 1; } return count; });
    await real.mouse.move(1270, 800 * 0.42 + 12); await real.waitForTimeout(2500); await real.screenshot({ path: path.join(out, 'page-card.png') });
    await real.screenshot({ path: path.join(out, 'frames', '6-page-card.png') });                  // last frame of the demo
  }
  console.log(JSON.stringify(log));
} finally { await browser.close(); server.close(); await rm(tmp, { recursive: true, force: true }); }
// Assemble the demo animation.
try { execFileSync('python3', ['-c', `
import glob, sys
from PIL import Image, ImageDraw, ImageFont
out = sys.argv[1]
captions = {'1-plain': 'An English page, as it is.', '2-glossed': 'Only the words you probably do not know get a small gloss.', '3-card': 'Click a word for the full entry.',
            '4-known': 'Tell it you know the word ...', '5-gone': '... and it never comes back, on this page or any other.',
            '6-page-card': 'On any article: an AI page card whose points link back to the text.'}
hold = {'1-plain': 1500, '2-glossed': 2600, '3-card': 2400, '4-known': 1600, '5-gone': 2800, '6-page-card': 3600}
try: font = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf', 20)
except Exception: font = ImageFont.load_default()
frames, durations = [], []
for name in sorted(captions):
    files = glob.glob(out + '/frames/' + name + '.png')
    if not files: continue
    image = Image.open(files[0]).convert('RGB'); image = image.resize((900, 560), Image.LANCZOS)
    canvas = Image.new('RGB', (900, 604), (31, 61, 46)); canvas.paste(image, (0, 0))
    ImageDraw.Draw(canvas).text((18, 570), captions[name], fill=(247, 243, 232), font=font)
    frames.append(canvas.quantize(colors=128, method=Image.MEDIANCUT, dither=Image.NONE)); durations.append(hold[name])
if frames: frames[0].save(out + '/demo.gif', save_all=True, append_images=frames[1:], duration=durations, loop=0, optimize=True)
print('demo frames', len(frames))
`, out], { stdio: 'inherit' }); } catch (_) { console.log('demo.gif not built: Python with Pillow is needed (frames are in ' + out + '/frames)'); }
