async function refreshUpdateStatus() {
  try {
    const result = await chrome.runtime.sendMessage({type: 'local-update-status'});
    document.querySelector('#status').textContent = JSON.stringify(result, null, 2);
  } catch (_) {
    document.querySelector('#status').textContent = '扩展正在更新，请稍后重新打开本状态页。';
  }
}
void refreshUpdateStatus();
