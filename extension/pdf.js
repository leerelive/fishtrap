import { getDocument, GlobalWorkerOptions, TextLayer, AnnotationMode } from './vendor/pdfjs/build/pdf.mjs';
import { assembleTextBlocks } from './pdf-utils.mjs';

GlobalWorkerOptions.workerSrc = chrome.runtime.getURL('vendor/pdfjs/build/pdf.worker.mjs');
const MAX_FILE_BYTES = 30 * 1024 * 1024;
const $ = (id) => document.getElementById(id);
const ui = Object.fromEntries(['file-input', 'prev-page', 'next-page', 'page-number', 'page-total',
  'zoom-select', 'translate-page', 'cancel-translation', 'clear-translations', 'status',
  'document-name', 'page-stage', 'pdf-canvas', 'text-layer', 'highlight-layer', 'blocks', 'empty-state']
  .map((id) => [id, $(id)]));
let pdfDocument;
let loadingTask;
let currentPage;
let renderTask;
let textLayer;
let viewport;
let pageNumber = 1;
let fileEpoch = 0;
let renderEpoch = 0;
let translationEpoch = 0;
let rendering = false;
let translating = false;
let blocks = [];

function setStatus(message, state = 'ready') {
  ui.status.textContent = message;
  ui.status.dataset.state = state;
}

function updateControls() {
  const ready = Boolean(pdfDocument && !rendering && currentPage);
  ui['prev-page'].disabled = !ready || pageNumber <= 1;
  ui['next-page'].disabled = !ready || pageNumber >= pdfDocument.numPages;
  ui['page-number'].disabled = !ready;
  ui['zoom-select'].disabled = !ready;
  ui['translate-page'].disabled = !ready || !blocks.length || translating;
  ui['cancel-translation'].disabled = !translating;
  ui['clear-translations'].disabled = !ready || !blocks.some((block) => block.state !== 'empty');
}

function progressMessage(prefix = '') {
  const completed = blocks.filter((block) => block.state === 'done').length;
  const failed = blocks.filter((block) => block.state === 'error').length;
  const unfinished = blocks.length - completed - failed;
  return `${prefix}第 ${pageNumber} 页：共 ${blocks.length} 块，成功 ${completed}，失败 ${failed}，未完成 ${unfinished}。`;
}

function cancelTranslation(announce = true) {
  translationEpoch++;
  const wasTranslating = translating;
  translating = false;
  for (const block of blocks) {
    if (block.state === 'pending' || block.state === 'running') {
      block.state = 'cancelled';
      block.translationNode.textContent = '已取消，可重新翻译。';
      block.translationNode.dataset.state = 'empty';
      block.labelNode.textContent = `原文块 ${block.id + 1} · 已取消`;
    }
  }
  if (announce && wasTranslating) setStatus(progressMessage('已取消。'), 'cancelled');
  updateControls();
}

function stopRendering() {
  // Invalidate a pending selection popup before removing its source text layer.
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
  window.getSelection()?.removeAllRanges();
  renderEpoch++;
  renderTask?.cancel();
  renderTask = null;
  textLayer?.cancel();
  textLayer = null;
  currentPage?.cleanup();
  currentPage = null;
}

function clearPageDisplay() {
  ui['page-stage'].hidden = true;
  ui['text-layer'].replaceChildren();
  ui['highlight-layer'].replaceChildren();
  ui.blocks.replaceChildren();
  blocks = [];
  viewport = null;
  const canvas = ui['pdf-canvas'];
  canvas.width = canvas.height = 1;
}

function highlightBlock(block) {
  if (!viewport) return;
  ui.blocks.querySelectorAll('.selected').forEach((node) => node.classList.remove('selected'));
  block.card.classList.add('selected');
  const [x1, y1, x2, y2] = viewport.convertToViewportRectangle(block.bbox);
  const mark = document.createElement('div');
  mark.className = 'pdf-highlight';
  mark.style.left = `${Math.min(x1, x2)}px`;
  mark.style.top = `${Math.min(y1, y2)}px`;
  mark.style.width = `${Math.max(2, Math.abs(x2 - x1))}px`;
  mark.style.height = `${Math.max(2, Math.abs(y2 - y1))}px`;
  ui['highlight-layer'].replaceChildren(mark);
  mark.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' });
}

function buildSidebar(textContent, page) {
  const assembled = assembleTextBlocks(textContent.items, { pageWidth: page.view[2] - page.view[0], maxChars: 1600 });
  ui.blocks.replaceChildren();
  blocks = assembled.map((block, id) => {
    const card = document.createElement('section');
    card.className = 'pdf-block';
    card.dataset.blockId = String(id);
    const labelNode = document.createElement('div');
    labelNode.className = 'block-label';
    labelNode.textContent = `原文块 ${id + 1} · ${block.text.length} 字符`;
    const source = document.createElement('button');
    source.className = 'block-source';
    source.type = 'button';
    source.title = '在原页标记此文本区域';
    source.textContent = block.text;
    const translationNode = document.createElement('div');
    translationNode.className = 'block-translation';
    translationNode.dataset.state = 'empty';
    translationNode.textContent = '尚未翻译';
    card.append(labelNode, source, translationNode);
    ui.blocks.appendChild(card);
    const entry = { ...block, id, card, labelNode, translationNode, state: 'empty' };
    source.addEventListener('click', () => highlightBlock(entry));
    return entry;
  });
  if (!blocks.length) {
    const empty = document.createElement('p');
    empty.className = 'placeholder';
    empty.textContent = '本页未检测到可提取文字，可能为空白页或扫描件。OCR 尚未支持。';
    ui.blocks.appendChild(empty);
  }
}

function friendlyError(error) {
  if (error?.name === 'PasswordException') return '该 PDF 已加密或需要密码，当前阅读器暂不支持解密。请选择可直接打开的 PDF。';
  if (error?.name === 'InvalidPDFException') return 'PDF 文件无效或已损坏，无法解析。';
  if (error?.name === 'MissingPDFException') return '无法读取该 PDF 文件，请重新选择。';
  return 'PDF 读取失败，请尝试其他有文字层的 PDF；文件可能损坏或使用了尚不支持的格式。';
}

async function loadFile(file) {
  if (!file) return;
  const ownFile = ++fileEpoch;
  cancelTranslation(false);
  stopRendering();
  rendering = true;
  const previousDocument = pdfDocument;
  pdfDocument = null;
  const previousTask = loadingTask;
  loadingTask = null;
  previousTask?.destroy().catch(() => {});
  if (previousDocument && !previousTask) previousDocument.destroy().catch(() => {});
  clearPageDisplay();
  ui['empty-state'].hidden = false;
  ui['page-total'].textContent = '0';
  ui['document-name'].textContent = file.name;
  updateControls();
  if (file.size > MAX_FILE_BYTES || file.size === 0) {
    rendering = false;
    setStatus(file.size === 0 ? '文件为空，请选择有效 PDF。' : '文件超过 30 MB，请选择更小的 PDF。', 'error');
    updateControls();
    return;
  }
  setStatus('正在本机读取和解析 PDF…', 'loading');
  let encrypted = false;
  try {
    const data = new Uint8Array(await file.arrayBuffer());
    if (ownFile !== fileEpoch) return;
    const task = getDocument({
      data,
      isEvalSupported: false,
      enableXfa: false,
      stopAtErrors: true,
      maxImageSize: 20000000,
      canvasMaxAreaInBytes: 80000000,
      cMapUrl: chrome.runtime.getURL('vendor/pdfjs/cmaps/'),
      cMapPacked: true,
      standardFontDataUrl: chrome.runtime.getURL('vendor/pdfjs/standard_fonts/'),
      wasmUrl: chrome.runtime.getURL('vendor/pdfjs/wasm/')
    });
    loadingTask = task;
    task.onPassword = () => {
      encrypted = true;
      task.destroy().catch(() => {});
    };
    const loaded = await task.promise;
    if (ownFile !== fileEpoch) { loaded.destroy().catch(() => {}); return; }
    pdfDocument = loaded;
    pageNumber = 1;
    ui['page-number'].value = '1';
    ui['page-number'].max = String(loaded.numPages);
    ui['page-total'].textContent = String(loaded.numPages);
    await renderPage();
  } catch (error) {
    if (ownFile !== fileEpoch) return;
    pdfDocument = null;
    rendering = false;
    setStatus(encrypted ? '该 PDF 已加密或需要密码，当前阅读器暂不支持解密。请选择可直接打开的 PDF。' : friendlyError(error), 'error');
    updateControls();
  }
}

async function renderPage() {
  if (!pdfDocument) return;
  cancelTranslation(false);
  stopRendering();
  const ownRender = renderEpoch;
  const ownFile = fileEpoch;
  const documentForRender = pdfDocument;
  rendering = true;
  clearPageDisplay();
  ui['empty-state'].hidden = true;
  ui['page-number'].value = String(pageNumber);
  setStatus(`正在渲染第 ${pageNumber} 页…`, 'loading');
  updateControls();
  try {
    const page = await documentForRender.getPage(pageNumber);
    if (ownRender !== renderEpoch || ownFile !== fileEpoch) return;
    currentPage = page;
    const scale = Number(ui['zoom-select'].value);
    const nextViewport = page.getViewport({ scale });
    if (nextViewport.width > 20000 || nextViewport.height > 20000 || nextViewport.width * nextViewport.height > 100000000) {
      throw new Error('page-dimensions');
    }
    viewport = nextViewport;
    const ratio = Math.min(window.devicePixelRatio || 1, Math.sqrt(20000000 / (viewport.width * viewport.height)), 16000 / Math.max(viewport.width, viewport.height));
    const canvas = ui['pdf-canvas'];
    canvas.width = Math.max(1, Math.floor(viewport.width * ratio));
    canvas.height = Math.max(1, Math.floor(viewport.height * ratio));
    canvas.style.width = `${viewport.width}px`;
    canvas.style.height = `${viewport.height}px`;
    ui['page-stage'].style.width = `${viewport.width}px`;
    ui['page-stage'].style.height = `${viewport.height}px`;
    ui['page-stage'].style.setProperty('--scale-factor', String(scale));
    ui['page-stage'].style.setProperty('--user-unit', String(page.userUnit || 1));
    ui['page-stage'].hidden = false;
    const canvasTask = page.render({
      canvasContext: canvas.getContext('2d', { alpha: false }),
      viewport,
      transform: ratio !== 1 ? [ratio, 0, 0, ratio, 0, 0] : null,
      annotationMode: AnnotationMode.DISABLE
    });
    renderTask = canvasTask;
    // Await the canvas before starting another layer so cancellation cannot leave
    // an unhandled canvas promise rejection while text extraction is pending.
    await canvasTask.promise;
    if (ownRender !== renderEpoch || ownFile !== fileEpoch) return;
    renderTask = null;
    const textContent = await page.getTextContent();
    if (ownRender !== renderEpoch || ownFile !== fileEpoch) return;
    const layer = new TextLayer({ textContentSource: textContent, container: ui['text-layer'], viewport });
    textLayer = layer;
    await layer.render();
    if (ownRender !== renderEpoch || ownFile !== fileEpoch) return;
    buildSidebar(textContent, page);
    rendering = false;
    setStatus(blocks.length ? `第 ${pageNumber} / ${pdfDocument.numPages} 页，已提取 ${blocks.length} 个原文块。可选择文字；点击翻译后显示侧栏对照。`
      : `第 ${pageNumber} 页未检测到可提取文字，可能为空白页或扫描件。OCR 尚未支持。`, 'ready');
    updateControls();
  } catch (error) {
    if (ownRender !== renderEpoch || ownFile !== fileEpoch || error?.name === 'RenderingCancelledException' || error?.name === 'AbortException') return;
    rendering = false;
    clearPageDisplay();
    setStatus(error?.message === 'page-dimensions' ? '该页尺寸过大，无法安全渲染。请使用较低缩放或较小页面。' : friendlyError(error), 'error');
    updateControls();
  }
}

async function translateCurrentPage() {
  if (translating || rendering || !blocks.length) return;
  const ownTranslation = ++translationEpoch;
  const ownRender = renderEpoch;
  const targets = [...blocks];
  translating = true;
  for (const block of targets) {
    block.state = 'pending';
    block.translationNode.dataset.state = 'empty';
    block.translationNode.textContent = '等待翻译…';
    block.labelNode.textContent = `原文块 ${block.id + 1} · 等待`;
  }
  setStatus(progressMessage('翻译中。'), 'translating');
  updateControls();
  let cursor = 0;
  const stillCurrent = () => ownTranslation === translationEpoch && ownRender === renderEpoch;
  async function worker() {
    while (stillCurrent()) {
      const block = targets[cursor++];
      if (!block) return;
      block.state = 'running';
      block.translationNode.textContent = '正在翻译…';
      block.labelNode.textContent = `原文块 ${block.id + 1} · 翻译中`;
      try {
        const response = await chrome.runtime.sendMessage({ type: 'translate', text: block.text, mode: 'sentence' });
        if (!stillCurrent()) return;
        if (!response?.ok || typeof response.translation !== 'string' || !response.translation.trim()) {
          throw new Error(response?.error || '翻译服务没有返回有效译文');
        }
        block.state = 'done';
        block.translationNode.textContent = response.translation;
        block.translationNode.dataset.state = 'done';
        block.labelNode.textContent = `原文块 ${block.id + 1} · 已翻译`;
      } catch (error) {
        if (!stillCurrent()) return;
        block.state = 'error';
        block.translationNode.dataset.state = 'error';
        block.translationNode.textContent = error?.message || '翻译失败，请检查本机连接';
        block.labelNode.textContent = `原文块 ${block.id + 1} · 失败`;
      }
      if (stillCurrent()) setStatus(progressMessage('翻译中。'), 'translating');
    }
  }
  await Promise.all([worker(), worker()]);
  if (!stillCurrent()) return;
  translating = false;
  setStatus(progressMessage('本页翻译结束。'), blocks.some((block) => block.state === 'error') ? 'error' : 'ready');
  updateControls();
}

ui['file-input'].addEventListener('change', () => loadFile(ui['file-input'].files?.[0]));
ui['prev-page'].addEventListener('click', () => { if (pageNumber > 1) { pageNumber--; renderPage(); } });
ui['next-page'].addEventListener('click', () => { if (pdfDocument && pageNumber < pdfDocument.numPages) { pageNumber++; renderPage(); } });
ui['page-number'].addEventListener('change', () => {
  if (!pdfDocument) return;
  const requested = Number(ui['page-number'].value);
  if (!Number.isInteger(requested) || requested < 1 || requested > pdfDocument.numPages) {
    ui['page-number'].value = String(pageNumber);
    setStatus(`请输入 1 到 ${pdfDocument.numPages} 之间的页码。`, 'error');
    return;
  }
  pageNumber = requested;
  renderPage();
});
ui['zoom-select'].addEventListener('change', renderPage);
ui['translate-page'].addEventListener('click', translateCurrentPage);
ui['cancel-translation'].addEventListener('click', () => cancelTranslation());
ui['clear-translations'].addEventListener('click', () => {
  cancelTranslation(false);
  for (const block of blocks) {
    block.state = 'empty';
    block.translationNode.textContent = '尚未翻译';
    block.translationNode.dataset.state = 'empty';
    block.labelNode.textContent = `原文块 ${block.id + 1} · ${block.text.length} 字符`;
  }
  setStatus('已清除本页译文。重新翻译可能命中本机缓存。');
  updateControls();
});
window.addEventListener('beforeunload', () => {
  translationEpoch++;
  renderTask?.cancel();
  textLayer?.cancel();
  loadingTask?.destroy().catch(() => {});
});
