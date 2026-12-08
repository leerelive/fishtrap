#!/usr/bin/env node
// Real-site layout verification, actual isolated extension and packaged dictionary.
// No article proxy/fixture, semantic scoring, user Chrome/CDP, or model generation.
import { chromium } from 'playwright';
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { launchOptions } from './test_context_ui.mjs';

const project = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const extensionRoot = path.join(project, 'extension');
const logRoot = path.join(project, 'logs');
const args = process.argv.slice(2);
const labelIndex = args.indexOf('--label');
const label = labelIndex < 0 ? 'real-article-layout-0.5.1' : args[labelIndex + 1];
if (typeof label !== 'string' || !/^[a-z0-9][a-z0-9.-]{0,100}$/.test(label) || label.includes('..')) throw new Error('Invalid or missing --label; use a simple lowercase artifact label');
const receiptPath = path.join(logRoot, `${label}.json`);
if (labelIndex >= 0) {
  try { await readFile(receiptPath); throw new Error('Labeled receipt already exists; choose a new label to preserve previous evidence'); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
}
const manifest = JSON.parse(await readFile(path.join(extensionRoot, 'manifest.json'), 'utf8'));
const expectedAt = args.indexOf('--expected-version');
const expectedVersion = expectedAt < 0 ? '0.7.0' : args[expectedAt + 1];
if (manifest.version !== expectedVersion) throw new Error(`Expected canonical ${expectedVersion}, got ${manifest.version}`);
const sites = [
  { label: 'nasa-black-holes-types', url: 'https://science.nasa.gov/universe/black-holes/types/' },
  { label: 'nasa-climate-evidence', url: 'https://science.nasa.gov/climate-change/evidence/' }
];
const widths = [{ width: 1280, height: 900 }, { width: 390, height: 844 }];
const sha256 = (value) => createHash('sha256').update(value).digest('hex');
const sourceFiles = ['manifest.json', 'background.js', 'auto-gloss.js', 'content.js', 'content.css', 'gloss-corrections.json'];
const hashes = Object.fromEntries(await Promise.all(sourceFiles.map(async (file) => [file, sha256(await readFile(path.join(extensionRoot, file)))])));
const profile = await mkdtemp(path.join(os.tmpdir(), 'nasa-reading-layout-'));
const receipt = { label, startedAt: new Date().toISOString(), scope: 'Original NASA pages loaded in isolated Chromium with actual canonical extension and local dictionaries; layout/text/link preservation only, no semantic grading.',
  sourcePath: extensionRoot, extensionVersion: manifest.version, sourceHashes: hashes,
  userChromeOrRemoteCDPUsed: false, responseFulfillmentOrArticleFixtureUsed: false, ignoreHTTPSErrors: false,
  browser: null, extensionId: null, modelPostAttempts: [], modelWirePosts: [], sites: [], errors: [] };
let context, worker;
await mkdir(logRoot, { recursive: true });

async function preferences(enabled) {
  await worker.evaluate(async (glossEnabled) => Store.set({ glossEnabled, autoContext: false,
    pageTranslationEnabled: false, readingLevel: 'cet4', glossDensity: 'normal', wordsKnown: [] }), enabled);
}
async function annotationCount(page) { return page.locator('[data-reading-word]').count(); }
async function settleAnnotations(page) {
  let previous = -1, stable = 0, count = 0;
  for (let attempt = 0; attempt < 60; attempt++) {
    await page.waitForTimeout(350);
    count = await annotationCount(page);
    stable = count === previous ? stable + 1 : 0; previous = count;
    if (count > 0 && stable >= 4) break;
  }
  return count;
}
async function resetOff(page) {
  await preferences(false);
  await page.waitForFunction(() => !document.querySelector('[data-reading-word]'), {}, { timeout: 15000 });
  await page.waitForTimeout(250);
}

function selectArticleRoot() {
  const selectors = ['main article', 'article', '.wp-block-post-content', '.entry-content', '.smd-article-body', '.article-content', 'main'];
  for (const selector of selectors) {
    const candidates = [...document.querySelectorAll(selector)].filter((element) => element.getClientRects().length && element.querySelectorAll('p').length >= 3 && (element.innerText || '').length >= 900);
    if (candidates.length) return { selector, root: candidates.sort((a, b) => (b.innerText || '').length - (a.innerText || '').length)[0] };
  }
  return null;
}
async function prepareBaseline(page) {
  return page.evaluate((selectRootSource) => {
    const selectRoot = (0, eval)('(' + selectRootSource + ')');
    const chosen = selectRoot();
    if (!chosen) return { articleDetected: false, bodyTextLength: (document.body?.innerText || '').length };
    const root = chosen.root;
    const skip = 'nav,header,footer,button,script,style,[data-local-gloss],#local-gloss-host';
    const clean = (node) => {
      const clone = node.cloneNode(true);
      clone.querySelectorAll('[data-local-gloss],#local-gloss-host').forEach((element) => element.remove());
      return (clone.textContent || '').replace(/\s+/g, ' ').trim();
    };
    const paragraphs = [...root.querySelectorAll('p')].filter((element) => !element.closest(skip) && element.getClientRects().length && clean(element).length >= 25);
    const links = [...root.querySelectorAll('a[href]')].filter((element) => !element.closest('[data-local-gloss],#local-gloss-host'));
    const scrollTarget = paragraphs.find((element) => clean(element).length >= 80 && element.getBoundingClientRect().top + scrollY > innerHeight * 0.8)
      || paragraphs.find((element) => clean(element).length >= 80) || paragraphs[0];
    window.__realLayout = { root, paragraphs, links, scrollTarget,
      beforeParagraphs: paragraphs.map(clean), beforeLinks: links.map((element) => ({ href: element.getAttribute('href'), text: clean(element) })) };
    scrollTarget?.scrollIntoView({ block: 'start', behavior: 'instant' });
    window.scrollBy({ top: -150, behavior: 'instant' });
    return { articleDetected: paragraphs.length >= 3, selector: chosen.selector, paragraphCount: paragraphs.length,
      articleTextLength: clean(root).length, originalText: clean(root), originalParagraphs: paragraphs.map(clean),
      originalLinks: window.__realLayout.beforeLinks, originalLinkCount: links.length,
      title: document.title, headings: [...root.querySelectorAll('h1,h2')].slice(0, 8).map((element) => clean(element)),
      viewport: { width: innerWidth, height: innerHeight }, documentWidth: document.documentElement.scrollWidth,
      scrollY };
  }, selectArticleRoot.toString());
}
async function afterSnapshot(page) {
  return page.evaluate(() => {
    const baseline = window.__realLayout;
    if (!baseline) return { baselineMissing: true };
    const clean = (node) => {
      const clone = node.cloneNode(true);
      clone.querySelectorAll('[data-local-gloss],#local-gloss-host').forEach((element) => element.remove());
      return (clone.textContent || '').replace(/\s+/g, ' ').trim();
    };
    const paragraphs = baseline.paragraphs.map((element) => ({ connected: element.isConnected, text: clean(element) }));
    const links = baseline.links.map((element) => ({ connected: element.isConnected, href: element.getAttribute('href'), text: clean(element) }));
    const notes = [...baseline.root.querySelectorAll('[data-reading-word]')].map((element) => ({ word: element.dataset.readingSurface, lemma: element.dataset.readingWord,
      note: element.querySelector('[data-local-gloss="auto-note"]')?.textContent || '', title: element.title }));
    baseline.scrollTarget?.scrollIntoView({ block: 'start', behavior: 'instant' }); window.scrollBy({ top: -150, behavior: 'instant' });
    return { originalTextIgnoringNotes: clean(baseline.root), paragraphs, links, notes,
      originalParagraphsPreserved: paragraphs.every((value, index) => value.connected && value.text === baseline.beforeParagraphs[index]),
      originalLinksPreserved: links.every((value, index) => value.connected && value.href === baseline.beforeLinks[index].href && value.text === baseline.beforeLinks[index].text),
      articleAnnotationCount: notes.length, allPageAnnotationCount: document.querySelectorAll('[data-reading-word]').length,
      viewport: { width: innerWidth, height: innerHeight }, documentWidth: document.documentElement.scrollWidth,
      scrollY };
  });
}

try {
  context = await chromium.launchPersistentContext(profile, { ...launchOptions, viewport: widths[0], ignoreHTTPSErrors: false,
    args: [`--disable-extensions-except=${extensionRoot}`, `--load-extension=${extensionRoot}`] });
  receipt.browser = context.browser()?.version() || 'unknown';
  context.on('request', (request) => {
    if (request.method() === 'POST' && /\/(?:api\/chat|v1\/chat\/completions)$/.test(request.url())) receipt.modelWirePosts.push({ url: request.url(), method: request.method() });
  });
  worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker', { timeout: 20000 });
  receipt.extensionId = new URL(worker.url()).host;
  await worker.evaluate(() => {
    const nativeFetch = globalThis.fetch.bind(globalThis); globalThis.__realLayoutModelAttempts = [];
    globalThis.fetch = (input, options = {}) => {
      const url = typeof input === 'string' ? input : input.url;
      if (String(options.method || 'GET').toUpperCase() === 'POST' && /^http:\/\/127\.0\.0\.1:18000\/(?:api\/chat|v1\/chat\/completions)/.test(url)) {
        globalThis.__realLayoutModelAttempts.push({ url, method: 'POST', blockedByReadOnlyLayoutTest: true });
        return Promise.reject(new Error('Real-site layout verification forbids model generation'));
      }
      return nativeFetch(input, options);
    };
  });
  await preferences(false);
  for (const site of sites) {
    const result = { label: site.label, requestedUrl: site.url, actualUrl: null, status: null, documentReady: null,
      originalSiteDisplayed: false, navigationError: null, pageErrors: [], widths: [] };
    receipt.sites.push(result);
    const page = await context.newPage(); page.on('pageerror', (error) => result.pageErrors.push(error.message));
    try {
      await preferences(false);
      try {
        const response = await page.goto(site.url, { waitUntil: 'domcontentloaded', timeout: 60000 });
        result.status = response?.status() ?? null;
        await page.waitForLoadState('load', { timeout: 20000 }).catch(() => {});
        await page.waitForTimeout(1500);
      } catch (error) { result.navigationError = error.message; }
      result.actualUrl = page.url();
      result.documentReady = await page.evaluate(() => document.readyState).catch(() => null);
      const rootDetected = await page.evaluate((source) => {
        const fn = (0, eval)('(' + source + ')'); const chosen = fn();
        return chosen ? { selector: chosen.selector, textLength: (chosen.root.innerText || '').length } : null;
      }, selectArticleRoot.toString()).catch(() => null);
      result.originalSiteDisplayed = !result.navigationError && result.status >= 200 && result.status < 400 && new URL(result.actualUrl).hostname === 'science.nasa.gov' && Boolean(rootDetected);
      if (!result.originalSiteDisplayed) {
        result.failureScreenshot = `${label}-${site.label}-1280-navigation-failure.png`;
        await page.screenshot({ path: path.join(logRoot, result.failureScreenshot) }).catch(() => {});
        console.log(`SITE FAILURE ${site.label}: ${result.navigationError || `HTTP ${result.status}; article root ${Boolean(rootDetected)}`}`);
        continue;
      }
      for (const size of widths) {
        await page.setViewportSize(size); await resetOff(page); await page.waitForTimeout(300);
        const before = await prepareBaseline(page);
        const beforeName = `${label}-${site.label}-${size.width}-before.png`;
        const afterName = `${label}-${site.label}-${size.width}-after.png`;
        await page.screenshot({ path: path.join(logRoot, beforeName), animations: 'disabled' });
        await preferences(true); const notes = await settleAnnotations(page);
        const after = await afterSnapshot(page);
        await page.screenshot({ path: path.join(logRoot, afterName), animations: 'disabled' });
        result.widths.push({ width: size.width, height: size.height, beforeScreenshot: beforeName, afterScreenshot: afterName,
          before: { ...before, originalTextSha256: sha256(before.originalText || '') },
          after: { ...after, originalTextSha256: sha256(after.originalTextIgnoringNotes || '') },
          wholeArticleTextExactIgnoringNotes: before.originalText === after.originalTextIgnoringNotes,
          articleAnnotationsObserved: after.articleAnnotationCount > 0, allPageAnnotations: notes,
          widthChange: after.documentWidth - before.documentWidth,
          overflowBefore: before.documentWidth > size.width + 1, overflowAfter: after.documentWidth > size.width + 1 });
        console.log(JSON.stringify({ site: site.label, width: size.width, ready: result.documentReady,
          notes: after.articleAnnotationCount, paragraphsPreserved: after.originalParagraphsPreserved,
          linksPreserved: after.originalLinksPreserved, overflowBefore: before.documentWidth > size.width + 1, overflowAfter: after.documentWidth > size.width + 1 }));
      }
    } catch (error) { result.verificationError = error.stack || error.message; }
    finally { await page.close(); }
  }
  receipt.modelPostAttempts = await worker.evaluate(() => globalThis.__realLayoutModelAttempts || []).catch(() => [{ monitorUnavailable: true }]);
  receipt.modelPostCount = receipt.modelPostAttempts.length;
  receipt.sourceUnchanged = (await Promise.all(sourceFiles.map(async (file) => sha256(await readFile(path.join(extensionRoot, file))) === hashes[file]))).every(Boolean);
} catch (error) { receipt.errors.push(error.stack || error.message); }
finally {
  await context?.close(); await rm(profile, { recursive: true, force: true });
  receipt.finishedAt = new Date().toISOString(); receipt.isolatedProfileRemoved = true;
  receipt.summary = { originalSitesLoaded: receipt.sites.filter((site) => site.originalSiteDisplayed).length,
    requestedSites: sites.length, testedWidths: receipt.sites.reduce((count, site) => count + site.widths.length, 0),
    modelPostAttempts: receipt.modelPostAttempts.length, modelWirePosts: receipt.modelWirePosts.length,
    note: 'Site failures and pre-existing page overflow are reported explicitly. This is not a semantic or full-site compatibility certification.' };
  await writeFile(receiptPath, JSON.stringify(receipt, null, 2) + '\n');
  console.log(JSON.stringify({ receiptPath, summary: receipt.summary, errors: receipt.errors }, null, 2));
}
