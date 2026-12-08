// UI contracts for complete short senses and lexical boundaries; no semantic grading.
import assert from 'node:assert/strict';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';import path from 'node:path';
import {chromium} from 'playwright';
import {project,launchOptions,startFixtureServer,installMockRuntime} from './test_context_ui.mjs';
const fixture=await startFixtureServer(),browser=await chromium.launch(launchOptions),checks=[],errors=[];
const passed=name=>{checks.push(name);console.log('PASS '+name);};
async function reader(markup,overrides={}){
 const page=await browser.newPage();page.on('pageerror',e=>errors.push(e.message));await installMockRuntime(page,{autoContext:false});
 await page.addInitScript(overrides=>{const native=chrome.runtime.sendMessage.bind(chrome.runtime);chrome.runtime.sendMessage=(message,callback)=>{
  if(message.type!=='auto-gloss-lookup')return native(message,callback);
  window.__contextMock.calls.push({message:structuredClone(message)});
  const results=message.words.map(word=>({word,normalizedWord:word.toLowerCase(),lemma:word.toLowerCase(),translation:'原始短义；完整第二义',suggested:true,source:'dictionary',...(overrides[word]||{})}));
  const response={ok:true,results};callback?.(response);return Promise.resolve(response);
 };},overrides);
 await page.goto(fixture.origin+'/data/context-ui-fixtures/reader.html');await page.setContent('<style>body{font:20px/1.8 sans-serif;margin:30px}p{margin:20px}</style><article>'+markup+'</article>');
 await page.addStyleTag({url:fixture.origin+'/extension/content.css'});
 await page.addScriptTag({url:fixture.origin+'/extension/auto-gloss.js'});await page.waitForTimeout(900);return page;
}
const source=page=>page.locator('article').evaluate(article=>{const clone=article.cloneNode(true);clone.querySelectorAll('[data-local-gloss="auto-note"]').forEach(el=>el.remove());return clone.textContent;});
const words=page=>page.locator('[data-reading-word]').evaluateAll(items=>items.map(el=>el.dataset.readingSurface));
try{
 const display=await reader('<p>explicitword emptyword legacyword.</p><p>longword correctedword newlineword.</p>',{
  explicitword:{displayGloss:'明确短义',translation:'原始第一义；原始第二义'},emptyword:{displayGloss:'',translation:'不应回退'},
  legacyword:{translation:'n. 第一完整义；第二完整义'},longword:{translation:'这是超过十四个汉字的完整释义因此不应截取后展示；第二项'},
  correctedword:{displayGloss:'审阅校订义',displaySource:'reviewed_correction',translation:'有问题的原始义；第二原始义'},newlineword:{translation:'第一行完整义\\n第二行完整义'}
 });
 const note=word=>display.locator(`[data-reading-word="${word}"] [data-local-gloss="auto-note"]`);
 assert.equal(await note('explicitword').textContent(),'明确短义');assert.equal(await display.locator('[data-reading-word="emptyword"]').count(),0);passed('explicit displayGloss wins and explicit empty displayGloss never falls back');
 assert.equal(await note('legacyword').textContent(),'第一完整义');assert.equal(await note('newlineword').textContent(),'第一行完整义');assert.equal(await display.locator('[data-reading-word="longword"]').count(),0);passed('legacy responses choose a complete first sense and omit oversized senses without truncation');
 const corrected=await display.locator('[data-reading-word="correctedword"]').getAttribute('data-reading-explanation');assert.match(corrected,/已校订词典参考/);assert.match(corrected,/审阅校订义/);assert.match(corrected,/原始词典：有问题的原始义；第二原始义/);assert.match(corrected,/并非本句义/);assert.match(await display.locator('[data-reading-word="explicitword"]').getAttribute('data-reading-explanation'),/原始第一义；原始第二义/);passed('reviewed correction is attributed distinctly while tooltip preserves full raw dictionary references');
 const forbidden=["aren't","haven't","actor's",'aren’t','haven’t','actor’s','actors’','actorʼs','actor＇s','rare–suffix','rare‑suffix','rare‐suffix','rare—suffix','rare\u00adsuffix','123rareword','rareword123','x_rareword','rareword_suffix','érareword','rarewordé','rareword\u0301','中rareword','rareword中','a'.repeat(90)+'tail'];
 const boundary=await reader('<p id="bad">'+forbidden.join(' ')+'</p><p id="allowed">meticulous heat-trapping (criterion), quasar.</p><p id="allowed-emoji">🌍 neutron</p>');
 assert.equal(await boundary.locator('#bad [data-reading-word]').count(),0);passed('apostrophes, possessives, Unicode hyphens, adjacent digits/letters and oversized runs never create partial-word notes');
 assert.deepEqual((await words(boundary)).sort(),['meticulous','heat-trapping','criterion','quasar','neutron'].sort());passed('whole ASCII words and ASCII hyphenated words retain valid punctuation and emoji boundaries');
 const oversized=await reader('<p id="oversized">'+'a'.repeat(18000)+' tailsentinel</p>');assert.deepEqual(await words(oversized),['tailsentinel']);passed('oversized lexical runs spanning scan chunks stay intact while a later complete word is reached');
 const original=await source(boundary);await boundary.evaluate(()=>Store.set({glossEnabled:false}));await boundary.waitForTimeout(300);assert.equal(await source(boundary),original);assert.equal(await boundary.locator('[data-reading-word]').count(),0);passed('disabling annotations exactly restores source including all Unicode token boundaries');
 for(const page of [display,boundary,oversized])assert.equal((await page.evaluate(()=>window.__contextMock.calls)).filter(x=>x.message.type==='translate').length,0);passed('display projection and tokenizer checks invoke no model translations');
 assert.deepEqual(errors,[]);await mkdir(path.join(project,'logs'),{recursive:true});
 const hashes=Object.fromEntries(await Promise.all(['auto-gloss.js','content.js','content.css'].map(async file=>[file,createHash('sha256').update(await readFile(path.join(project,'extension',file))).digest('hex')])));
 await writeFile(path.join(project,'logs/reading-quality-ui-mock.json'),JSON.stringify({at:new Date().toISOString(),scope:'Isolated Chromium; synthetic dictionary projection and lexical contracts; no model and no semantic quality grading',checks,errors,hashes},null,2)+'\n');console.log(JSON.stringify({checks:checks.length,errors,hashes}));
}finally{await browser.close();await fixture.close();}
