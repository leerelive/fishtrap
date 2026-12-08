// "我的数据" page: usage, what is stored where, backup/restore, erase. All work happens in the background worker.
const $ = id => document.getElementById(id), result = $('result');
const show = (text, error = false) => { result.className = error ? 'error' : ''; result.textContent = text; };
const ask = async message => { const data = await chrome.runtime.sendMessage(message); if (!data?.ok) throw new Error(data?.error || '操作失败'); return data; };
async function refresh() {
  try {
    const data = await ask({ type: 'data-summary' }), u = data.usage;
    $('usage').textContent = u.requests ? `请求 ${u.requests} 次，输入约 ${u.input.toLocaleString()} token，输出约 ${u.output.toLocaleString()} token。` : '今天还没有调用词义模型。';
    $('records').textContent = `查过 ${data.records.helpWords} 词 · 已掌握 ${data.records.mastered} 词 · ${data.records.calibrated ? '已校准' : '未校准'}`;
    $('cached').textContent = `${data.cachedResults} 条`;
  } catch (error) { show(error.message, true); }
}
// After a restore or a full erase the worker holds stale copies; reloading the extension is the simple, safe reset.
function reloadSoon(text) { show(text + ' 扩展将重新载入，已打开的网页刷新后生效。'); setTimeout(() => chrome.runtime.reload(), 1500); }
$('export').addEventListener('click', async () => {
  try {
    const { file } = await ask({ type: 'data-export' }), link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([JSON.stringify(file, null, 1)], { type: 'application/json' }));
    link.download = `fishtrap-backup-${file.exportedAt.slice(0, 10)}.json`; link.click(); setTimeout(() => URL.revokeObjectURL(link.href), 5000);
    show(`已导出 ${Object.keys(file.data).length} 项（不含密钥）。`);
  } catch (error) { show(error.message, true); }
});
$('import').addEventListener('click', () => $('file').click());
$('file').addEventListener('change', async event => {
  const chosen = event.target.files[0]; event.target.value = ''; if (!chosen) return;
  try {
    if (chosen.size > 8 * 1024 * 1024) throw new Error('文件过大');
    let file; try { file = JSON.parse(await chosen.text()); } catch (_) { throw new Error('文件不是有效的 JSON'); }
    const data = await ask({ type: 'data-import', file }); reloadSoon(`已导入 ${data.imported} 项。`);
  } catch (error) { show(error.message, true); }
});
$('clear-cache').addEventListener('click', async () => { try { await ask({ type: 'data-clear', scope: 'cache' }); show('已清除模型结果缓存。'); refresh(); } catch (error) { show(error.message, true); } });
$('clear-all').addEventListener('click', async () => {
  if (!confirm('删除全部设置、学习记录、密钥和缓存？此操作无法恢复。')) return;
  try { await ask({ type: 'data-clear', scope: 'all' }); reloadSoon('已清除全部数据。'); } catch (error) { show(error.message, true); }
});
refresh();
