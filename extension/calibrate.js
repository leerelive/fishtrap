const stage = document.getElementById('stage'), prog = document.getElementById('prog'), count = document.getElementById('count'), result = document.getElementById('result');
let answers = [], current = null, busy = false, level = 'cet4';
async function next() {
  busy = true;
  const data = await chrome.runtime.sendMessage({ type: 'calibration-next', answers, level });
  busy = false;
  if (!data?.ok) { stage.textContent = '题目准备失败：' + (data?.error || '后台无响应'); return; }
  prog.style.width = (100 * answers.length / data.total) + '%'; count.textContent = `${answers.length} / ${data.total}`;
  if (data.done || !data.word) return submit();
  current = data.word;
  stage.innerHTML = '';
  const word = document.createElement('div'); word.className = 'word'; word.textContent = current;
  const btns = document.createElement('div'); btns.className = 'btns';
  for (const [v, label, key, cls] of [['know', '认识', 'F', 'k'], ['fuzzy', '模糊', '空格', 'm'], ['unknown', '不认识', 'J', 'u']]) {
    const b = document.createElement('button'); b.className = cls; b.append(label); const kbd = document.createElement('kbd'); kbd.textContent = key; b.append(kbd);
    b.addEventListener('click', () => answer(v)); btns.append(b);
  }
  stage.append(word, btns);
}
function answer(v) { if (busy || !current) return; answers.push({ word: current, v }); current = null; next(); }
async function submit() {
  stage.textContent = '正在计算…';
  const data = await chrome.runtime.sendMessage({ type: 'calibration-submit', answers });
  if (!data?.ok) { stage.textContent = '保存失败：' + (data?.error || '后台无响应'); return; }
  if (!data.saved) {
    stage.textContent = data.reason + `（假词误选率 ${Math.round(data.falseAlarm * 100)}%）`;
    const again = document.createElement('button'); again.textContent = '重新开始'; again.addEventListener('click', () => { answers = []; result.textContent = ''; next(); }); stage.append(document.createElement('br'), again); return;
  }
  prog.style.width = '100%';
  const offset = data.theta[level] - ({ cet4: -3.36, cet6: -2.52 })[level];
  const describe = offset > 0.75 ? '明显高于' : offset > 0.25 ? '略高于' : offset < -0.75 ? '明显低于' : offset < -0.25 ? '略低于' : '大致相当于';
  const domain = data.omega[level] >= 0.4 ? '你的词汇明显偏向 AI/技术文献：论文里常见的术语多半认识，生活和人文类词更需要提示。' : data.omega[level] >= 0.2 ? '你的词汇略偏向 AI/技术文献。' : '你的词汇没有明显的领域偏向。';
  stage.textContent = `已保存。真词中认识 ${data.knownReal}/${data.realItems} 个，假词误选率 ${Math.round(data.falseAlarm * 100)}%。整体水平${describe}所选档位。${domain}以后自动小字会据此增减。可以关闭本页。`;
}
document.addEventListener('keydown', e => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.key === 'f' || e.key === 'F') answer('know');
  else if (e.key === 'j' || e.key === 'J') answer('unknown');
  else if (e.key === ' ') { e.preventDefault(); answer('fuzzy'); }
  else if (e.key === 'Backspace' && answers.length && !busy) { answers.pop(); next(); }
});
Store.get({ readingLevel: 'cet4' }).then(s => { level = s.readingLevel === 'cet6' ? 'cet6' : 'cet4'; next(); }).catch(() => next());
