#!/usr/bin/env node
/** Rebuild ignored runtime assets. No browser, bridge, SSH, or model is accessed. */
import { createReadStream, createWriteStream } from 'node:fs';
import { access, mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { createHash, randomUUID } from 'node:crypto';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CSV_SHA256 = 'd1ecbdf9ee2b920afb6f430ca6b6bb9f559588cf0dff86e04bd255f9390843cc';
const COMPACT_SHA256 = '7c8ef30b72313b9ac49bb4604cb645e4f6b5f16700f081a17aad35112f113838';
const ECDICT_COMMIT = '9c46923fb81a2eb6c264a3a1689562ea7bc56b6a';
const CSV_URL = `https://raw.githubusercontent.com/skywind3000/ECDICT/${ECDICT_COMMIT}/ecdict.csv`;
const CACHE_CSV = path.join(PROJECT, 'data/cache', `ecdict-${CSV_SHA256}.csv`);
const MAX_DOWNLOAD_BYTES = 96 * 1024 * 1024;

async function digest(filename) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(filename)) hash.update(chunk);
  return hash.digest('hex');
}

async function exists(filename) {
  try { await access(filename); return true; } catch (_) { return false; }
}

async function verifiedCsv(filename) {
  const actual = await digest(filename);
  if (actual !== CSV_SHA256) throw new Error(`ECDICT CSV SHA256不匹配，拒绝构建：${filename}\n期望 ${CSV_SHA256}\n实际 ${actual}\n请提供冻结版本的CSV；不要修改校验值来迁就新数据。`);
  return filename;
}

async function downloadCsv() {
  if (await exists(CACHE_CSV)) return verifiedCsv(CACHE_CSV);
  await mkdir(path.dirname(CACHE_CSV), { recursive: true });
  const partial = `${CACHE_CSV}.part-${randomUUID()}`;
  console.log(`下载官方ECDICT CSV：${CSV_URL}`);
  try {
    const response = await fetch(CSV_URL, { signal: AbortSignal.timeout(300000), redirect: 'follow' });
    if (!response.ok || !response.body) throw new Error(`官方下载失败：HTTP ${response.status}`);
    let received = 0;
    const limit = new Transform({
      transform(chunk, _encoding, callback) {
        received += chunk.length;
        callback(received > MAX_DOWNLOAD_BYTES ? new Error('CSV下载超过96MiB上限，已停止') : null, chunk);
      }
    });
    await pipeline(Readable.fromWeb(response.body), limit, createWriteStream(partial, { flags: 'wx', mode: 0o600 }));
    await verifiedCsv(partial);
    await rename(partial, CACHE_CSV);
    return CACHE_CSV;
  } catch (error) {
    // Only this invocation's randomly named partial file is removed.
    await unlink(partial).catch(() => {});
    throw error;
  }
}

function run(command, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd: PROJECT, stdio: 'inherit', shell: false });
    child.once('error', reject);
    child.once('exit', (code, signal) => code === 0 ? resolve() : reject(new Error(`${path.basename(command)}构建失败（exit=${code}, signal=${signal || 'none'}）`)));
  });
}

async function main() {
  const args = process.argv.slice(2);
  let csv;
  let readingSources;
  let offline = false;
  for (let index = 0; index < args.length; index++) {
    if (args[index] === '--help' || args[index] === '-h') {
      console.log('Usage: npm run prepare:resources -- [--csv /path/to/ecdict.csv] [--reading-sources /cached/source/directory] [--offline]\n词典CSV及学习者来源均校验固定SHA256；--offline要求所有输入已缓存。\n先执行npm ci；需要Node.js 22.13.0+和Python 3.7+与curl。仅生成词典/分级/词族/PDF.js资源，不访问浏览器或模型。');
      return;
    }
    if (args[index] === '--csv' && args[index + 1] && !csv) csv = path.resolve(args[++index]);
    else if (args[index] === '--reading-sources' && args[index + 1] && !readingSources) readingSources = path.resolve(args[++index]);
    else if (args[index] === '--offline') offline = true;
    else throw new Error(`未知或缺值参数：${args[index]}。使用--help查看用法。`);
  }
  const [major, minor] = process.versions.node.split('.').map(Number);
  if (major < 22 || (major === 22 && minor < 13)) throw new Error('需要Node.js 22.13.0+；请升级后重试。');
  const compactPath = path.join(PROJECT, 'extension/dict.json');
  if (await digest(compactPath) !== COMPACT_SHA256) throw new Error('冻结静态词库extension/dict.json已改变；该文件没有重建器，请先恢复原始静态输入。');
  const licensePath = path.join(PROJECT, 'extension/dict-details/LICENSE.txt');
  const license = await readFile(licensePath);
  if (!license.length) throw new Error('缺少随源码保留的ECDICT MIT LICENSE，拒绝生成无许可资源。');
  if (offline && !csv && !await exists(CACHE_CSV)) throw new Error('--offline缺少冻结ECDICT CSV；请提供--csv或先缓存。');
  csv = csv ? await verifiedCsv(csv) : await downloadCsv();
  console.log(`ECDICT CSV校验通过：${CSV_SHA256}`);
  const python = process.env.PYTHON || 'python3';
  try {
    await run(python, [path.join(PROJECT, 'script/build_dictionary_details.py'), csv]);
  } finally {
    // The builder can discover a neighboring license. Preserve the reviewed,
    // tracked license byte-for-byte regardless of that local environment.
    await writeFile(licensePath, license);
  }
  const readingArgs = [path.join(PROJECT, 'script/build_reading_resources.py'), '--csv', csv];
  if (readingSources) readingArgs.push('--sources-dir', readingSources);
  if (offline) readingArgs.push('--offline');
  await run(python, readingArgs);
  await run(python, [path.join(PROJECT, 'script/build_vocabulary_index.py'), csv]);
  await run(process.execPath, [path.join(PROJECT, 'script/vendor_pdfjs.mjs')]);
  const metadata = JSON.parse(await readFile(path.join(PROJECT, 'extension/dict-details/meta.json'), 'utf8'));
  const vocabulary = JSON.parse(await readFile(path.join(PROJECT, 'extension/vocabulary-index.json'), 'utf8'));
  const reading = JSON.parse(await readFile(path.join(PROJECT, 'extension/reading-resources.json'), 'utf8'));
  const supplement = JSON.parse(await readFile(path.join(PROJECT, 'extension/dictionary-supplement.json'), 'utf8'));
  const pdf = JSON.parse(await readFile(path.join(PROJECT, 'extension/vendor/pdfjs/version.json'), 'utf8'));
  if (metadata.sourceCsvSha256 !== CSV_SHA256 || vocabulary.meta?.sourceCsvSha256 !== CSV_SHA256 || supplement.sourceCsvSha256 !== CSV_SHA256 || reading.schemaVersion !== 1 || pdf.version !== '6.5.438') throw new Error('生成资源版本与冻结输入不一致。');
  console.log(JSON.stringify({ prepared: true, csvSha256: CSV_SHA256, compactDictionarySha256: COMPACT_SHA256,
    ecdictCommit: ECDICT_COMMIT, dictionaryVersion: metadata.version, vocabularyIndexVersion: vocabulary.meta.version, readingResourcesVersion: reading.version, dictionarySupplementVersion: supplement.version, pdfjsVersion: pdf.version,
    scope: '仅本机资源重建，未访问Chrome、SSH桥接或模型服务。' }, null, 2));
}

main().catch((error) => { console.error(error.message); process.exitCode = 1; });
