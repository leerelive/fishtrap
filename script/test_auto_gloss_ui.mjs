// Isolated browser engineering tests. Fixture dictionary responses are not semantic evaluation.
import assert from 'node:assert/strict';
import { readFile,writeFile,mkdir } from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { chromium } from 'playwright';
import { project,launchOptions,startFixtureServer,installMockRuntime } from './test_context_ui.mjs';

const fixture=await startFixtureServer(),browser=await chromium.launch(launchOptions),checks=[],errors=[];
const passed=name=>{checks.push(name);console.log('PASS '+name);};
const markup=`<!doctype html><html lang="en"><meta charset="utf-8"><style>body{font:20px/2 sans-serif;padding:32px}p{margin:20px}#hidden{display:none}</style><body>
<p id="source">A hypothesis guides falsifiability while hypothesis and hypothesis recur.</p>
<p id="common">A policy supports research with ordinary wording.</p>
<p id="forms">Several hypotheses support the hypothesis.</p>
<p id="hidden">A clandestine mechanism waits.</p>
<a id="link" href="#unchanged">falsifiability inside a link</a><button>hypothesis</button>
<pre>falsifiability in code</pre><p contenteditable>hypothesis editable</p><ruby>hypothesis<rt>existing annotation</rt></ruby>
<div class="sheet"><span class="g" title="epistemology — 认识论">epistemology existing gloss</span></div><div class="textLayer">falsifiability PDF text</div>
<div class="ytp-caption-window-container">hypothesis caption</div><p id="after">A final calibration remains.</p></body></html>`;
const count=(page,lemma)=>page.locator(lemma?`[data-reading-word="${lemma}"]`:'[data-reading-word]').count();
const set=async(page,values)=>page.evaluate(values=>Store.set(values),values);
const settle=page=>page.waitForTimeout(450);

async function reader(initial={},bodyMarkup=markup){
 const page=await browser.newPage({viewport:{width:1100,height:850}});page.on('pageerror',error=>errors.push(error.message));
 await installMockRuntime(page,initial);
 await page.addInitScript(()=>{
  const native=chrome.runtime.sendMessage.bind(chrome.runtime);
  window.__autoFixture={hold:false,pending:[],fail:false};
  chrome.runtime.sendMessage=(message,callback)=>{
   if(message.type!=='auto-gloss-lookup')return native(message,callback);
   window.__contextMock.calls.push({message:structuredClone(message),at:performance.now()});
   const gloss={hypothesis:'假设',hypotheses:'假设',falsifiability:'可证伪性',clandestine:'秘密的',calibration:'校准',epistemology:'认识论'};
   const results=message.words.map(word=>({word,normalizedWord:word.toLowerCase(),lemma:word==='hypotheses'?'hypothesis':word.toLowerCase(),translation:gloss[word]||'常用词',suggested:!!gloss[word]&&(message.level!=='cet6'||word!=='hypothesis'&&word!=='hypotheses'),source:'dictionary'}));
   const response=window.__autoFixture.fail?{ok:false,error:'fixture dictionary failure'}:{ok:true,results};
   return new Promise(resolve=>{const done=()=>{callback?.(response);resolve(response);};window.__autoFixture.hold?window.__autoFixture.pending.push(done):setTimeout(done,5);});
  };
 });
 await page.goto(fixture.origin+'/data/context-ui-fixtures/reader.html');await page.setContent(bodyMarkup);
 await page.addStyleTag({url:fixture.origin+'/extension/content.css'});
 await page.evaluate(initial=>{window.__contextMock.storageGetDelay=initial.__getDelay||0;window.__autoFixture.hold=initial.__batchHold===true;window.__autoFixture.fail=initial.__batchFail===true;},initial);
 await page.addScriptTag({url:fixture.origin+'/extension/auto-gloss.js'});
 await page.addScriptTag({url:fixture.origin+'/extension/content.js'});return page;
}
try{
 const page=await reader();await page.waitForSelector('[data-reading-word="falsifiability"]');
 assert.equal(await count(page,'hypothesis'),1);assert.equal(await count(page,'policy'),0);
 assert.equal(await page.locator('[data-local-gloss="auto-note"]').count(),await count(page));
 assert.equal(await page.locator('[data-reading-word="falsifiability"]').first().getAttribute('data-reading-surface'),'falsifiability');
 assert.match(await page.locator('[data-reading-word="falsifiability"]').first().getAttribute('data-reading-explanation'),/词典参考.*并非本句义/);
 assert.equal(await page.locator('[data-local-gloss="auto-note"]').first().getAttribute('aria-hidden'),'true');
 passed('default scanning keeps nearby repetitions sparse and labels dictionary reference');
 const calls=await page.evaluate(()=>window.__contextMock.calls);
 assert.ok(calls.some(x=>x.message.type==='auto-gloss-lookup'));assert.equal(calls.filter(x=>x.message.type==='translate').length,0);
 await page.locator('[data-reading-word="falsifiability"]').first().hover();await settle(page);
 assert.equal((await page.evaluate(()=>window.__contextMock.calls)).filter(x=>x.message.type==='translate').length,0);
 passed('automatic scans and hover make zero model translation requests');
 await page.locator('[data-reading-word="falsifiability"]').first().evaluate(el=>el.click());await settle(page);
 assert.equal((await page.evaluate(()=>window.__contextMock.calls)).filter(x=>x.message.type==='translate').length,0);
 passed('synthetic clicks on an owned annotation never invoke contextual model inference');
 await page.locator('[data-reading-word="falsifiability"]').first().click();
 await page.waitForFunction(()=>document.querySelector('#local-gloss-host')?.shadowRoot?.querySelector('.sense-status')?.dataset.state==='resolved');
 const sense=await page.evaluate(()=>window.__contextMock.calls.find(x=>x.message.mode==='context')?.message);
 assert.ok(sense);assert.equal(sense.text,'falsifiability');assert.equal(sense.context.slice(sense.targetStart,sense.targetEnd),'falsifiability');assert.ok(!/[\u3400-\u9fff]/.test(sense.context));
 passed('trusted annotation click opens existing word card with exact English context and no note contamination');
 const knownBefore=await page.locator('#source').textContent();
 await page.locator('.sense-known').click();await page.waitForSelector('[data-reading-word="falsifiability"][data-reading-mastered]');
 assert.ok(await page.evaluate(()=>window.__contextMock.storage.wordsMastered.some(entry=>entry.key==='sense:falsifiability|已认识')));
 assert.equal(await page.locator('#source').textContent(),knownBefore,'marking known hides the note in place without rebuilding prose');
 await page.keyboard.press('Escape');await set(page,{wordsMastered:[]});await page.waitForFunction(()=>!document.querySelector('[data-reading-word="falsifiability"][data-reading-mastered]'));
 passed('trusted "我认识" button records lemma mastery and hides the note in place; clearing mastery restores it');
 for(const selector of ['#hidden','#link','button','pre','[contenteditable]','ruby','.g','.textLayer','.ytp-caption-window-container'])assert.equal(await page.locator(selector+' [data-reading-word]').count(),0,selector);
 assert.equal(await page.locator('#link').getAttribute('href'),'#unchanged');
 passed('hidden, interactive, code, existing gloss, PDF and subtitle nodes remain untouched');
 await page.evaluate(()=>{const p=document.createElement('p');p.id='dynamic';p.textContent='An epistemology emerges.';document.body.append(p);});
 await page.waitForSelector('#dynamic [data-reading-word="epistemology"]');
 await settle(page);assert.equal(await page.locator('[data-reading-word] [data-reading-word]').count(),0);
 await page.locator('#hidden').evaluate(el=>el.style.display='block');await page.waitForSelector('#hidden [data-reading-word="clandestine"]');
 passed('dynamic additions and newly visible text are annotated without nested wrappers');
 await page.evaluate(()=>{document.querySelector('#dynamic').remove();const p=document.createElement('p');p.id='replacement';p.textContent='A replacement epistemology appears.';document.body.append(p);});
 await page.waitForSelector('#replacement [data-reading-word="epistemology"]');
 passed('SPA removal releases lemma counts so replacement article text can annotate the same word');
 await set(page,{glossDensity:'dense'});await page.waitForSelector('[data-reading-word="hypothesis"]');await settle(page);
 assert.equal(await count(page,'hypothesis'),1);
 passed('dense setting still avoids redundant nearby repeats instead of filling an arbitrary three-per-lemma quota');
 await set(page,{wordsKnown:['hypothesis']});await page.waitForFunction(()=>!document.querySelector('[data-reading-word="hypothesis"]'));
 assert.equal(await page.locator('#forms').textContent(),'Several hypotheses support the hypothesis.');
 passed('known lemma excludes inflected forms and restores readable source text');
 await set(page,{wordsKnown:[],readingLevel:'cet6'});await settle(page);assert.equal(await count(page,'hypothesis'),0);assert.ok(await count(page,'falsifiability')>0);
 passed('difficulty setting is forwarded to the local batch selector');
 await set(page,{glossEnabled:false});await page.waitForFunction(()=>!document.querySelector('[data-reading-word]'));
 assert.equal(await page.locator('#source').textContent(),'A hypothesis guides falsifiability while hypothesis and hypothesis recur.');
 assert.equal(await page.locator('[data-local-gloss="auto-note"]').count(),0);
 assert.equal(await page.locator('#link').getAttribute('href'),'#unchanged');
 passed('disabling auto gloss removes only its wrappers and preserves original text and links');
 await page.evaluate(()=>{window.__autoFixture.hold=true;});await set(page,{glossEnabled:true,readingLevel:'cet4'});
 await page.waitForFunction(()=>window.__autoFixture.pending.length>0);await set(page,{glossEnabled:false});
 await page.evaluate(()=>{window.__autoFixture.pending.splice(0).forEach(done=>done());window.__autoFixture.hold=false;});await settle(page);assert.equal(await count(page),0);
 passed('disabled setting discards an in-flight dictionary response');
 await page.evaluate(()=>window.__autoFixture.hold=true);await set(page,{glossEnabled:true});
 await page.waitForFunction(()=>window.__autoFixture.pending.length>0);await set(page,{readingLevel:'cet6'});
 await page.evaluate(()=>window.__autoFixture.pending.splice(0).forEach(done=>done()));
 await page.waitForFunction(()=>window.__autoFixture.pending.length>0);
 await page.evaluate(()=>{window.__autoFixture.hold=false;window.__autoFixture.pending.splice(0).forEach(done=>done());});
 await page.waitForSelector('[data-reading-word="falsifiability"]');assert.equal(await count(page,'hypothesis'),0);
 passed('changing level during pending lookup schedules a fresh pass and rejects stale suggestions');
 const delayed=await reader({__getDelay:500});await set(delayed,{glossEnabled:false});await delayed.waitForTimeout(650);assert.equal(await count(delayed),0);
 passed('late initial storage read cannot re-enable annotations after a newer disabled setting');
 const partial=await reader({__getDelay:500});await set(partial,{wordsKnown:['hypothesis']});await partial.waitForSelector('[data-reading-word="falsifiability"]');assert.equal(await count(partial,'hypothesis'),0);
 passed('partial known-word change during initial read preserves default enabled state and newer exclusions');
 const dragging=await reader({__batchHold:true});await dragging.waitForFunction(()=>window.__autoFixture.pending.length>0);
 const dragRect=await dragging.locator('#source').boundingBox();await dragging.mouse.move(dragRect.x+10,dragRect.y+12);await dragging.mouse.down();
 await dragging.evaluate(()=>{window.__autoFixture.hold=false;window.__autoFixture.pending.splice(0).forEach(done=>done());});await dragging.waitForTimeout(80);assert.equal(await count(dragging),0);
 await dragging.mouse.up();await dragging.waitForSelector('[data-reading-word="hypothesis"]');
 passed('trusted pointer drag postpones annotation writes until mouse release');
 const selected=await reader({__batchHold:true});await selected.waitForFunction(()=>window.__autoFixture.pending.length>0);
 await selected.evaluate(()=>{const node=document.querySelector('#source').firstChild,range=document.createRange();range.setStart(node,2);range.setEnd(node,12);getSelection().removeAllRanges();getSelection().addRange(range);window.__autoFixture.hold=false;window.__autoFixture.pending.splice(0).forEach(done=>done());});
 await settle(selected);assert.equal(await selected.locator('#source [data-reading-word]').count(),0);assert.equal(await selected.evaluate(()=>getSelection().toString()),'hypothesis');
 passed('late dictionary response preserves an existing noncollapsed source selection');
 const forged=await reader({},'<body><p id="forged" data-reading-word="hypothesis" data-reading-surface="hypothesis">original <b>valuable original body</b><span data-local-gloss="auto-note">host note</span></p><p>More falsifiability appears.</p></body>');
 const forgedHtml=await forged.locator('#forged').innerHTML;
 await forged.locator('#forged').click();await settle(forged);assert.equal((await forged.evaluate(()=>window.__contextMock.calls)).filter(x=>x.message.mode==='context').length,0);
 await set(forged,{readingLevel:'cet6'});await settle(forged);assert.equal(await forged.locator('#forged').innerHTML,forgedHtml);
 await set(forged,{glossEnabled:false});await settle(forged);assert.equal(await forged.locator('#forged').innerHTML,forgedHtml);
 passed('host-forged marker attributes never authorize word-card requests or destructive cleanup');
 const modified=await reader();await modified.waitForSelector('[data-reading-word="falsifiability"]');
 await modified.locator('[data-reading-word="falsifiability"]').first().evaluate(el=>{const b=document.createElement('b');b.id='host-added';b.textContent='valuable original body';el.append(b);el.firstChild.nodeValue='modified original body';});
 await modified.locator('[data-reading-word="falsifiability"]').first().click();await settle(modified);
 assert.equal((await modified.evaluate(()=>window.__contextMock.calls)).filter(x=>x.message.mode==='context').length,0);
 await set(modified,{glossEnabled:false});await settle(modified);assert.equal(await modified.locator('#host-added').textContent(),'valuable original body');assert.ok((await modified.locator('#source').textContent()).includes('modified original body'));assert.equal(await modified.locator('[data-local-gloss="auto-note"]').count(),0);
 passed('changed owned source fails closed on click and disabling lifts all host-added children without losing text');
 const retry=await reader({__batchFail:true});await retry.waitForFunction(()=>window.__contextMock.calls.some(x=>x.message.type==='auto-gloss-lookup'));await settle(retry);
 const failedBatches=(await retry.evaluate(()=>window.__contextMock.calls)).filter(x=>x.message.type==='auto-gloss-lookup').length;
 assert.equal(failedBatches,1);assert.equal(await count(retry),0);
 await retry.evaluate(()=>{window.__autoFixture.fail=false;const p=document.createElement('p');p.textContent='An unrelated common sentence changes.';document.body.append(p);});await retry.waitForSelector('[data-reading-word="falsifiability"]');
 passed('failed local dictionary batch does not loop and a later external mutation retries prior source text');
 const deep=await reader({},'<body><div hidden>'+Array.from({length:12100},()=>'<span>common prefix words</span>').join('')+'</div><p id="deep">A falsifiability criterion remains.</p></body>');
 await deep.waitForSelector('#deep [data-reading-word="falsifiability"]',{timeout:15000});
 passed('bounded traversal progresses past more than 12000 hidden prefix nodes to visible article text');
 const alphabetic=index=>{let value='';do{value=String.fromCharCode(97+index%26)+value;index=Math.floor(index/26);}while(index);return 'ordinary'+value;};
 const long=await reader({},'<body><p id="long-budget">'+Array.from({length:240},(_,i)=>alphabetic(i)).join(' ')+' epistemology remains.</p></body>');
 await long.waitForSelector('#long-budget [data-reading-word="epistemology"]',{timeout:15000});
 passed('single-node vocabulary batches resume after 192 unique prefix words and reach a rare tail word');
 const off=await reader({glossEnabled:false});await settle(off);assert.equal(await count(off),0);assert.equal((await off.evaluate(()=>window.__contextMock.calls)).filter(x=>x.message.type==='auto-gloss-lookup').length,0);
 passed('persisted disabled setting does not scan or request dictionary batches');
 const failed=await reader({__storageGetCallbackError:true});await settle(failed);assert.equal(await count(failed),0);
 passed('storage callback errors fail closed without automatic annotations');
 const popup=await browser.newPage();await installMockRuntime(popup,{wordsKnown:['hypothesis']});
 await popup.goto(fixture.origin+'/extension/popup.html');await popup.waitForFunction(()=>!document.querySelector('#auto-gloss-enabled').disabled);
 assert.equal(await popup.locator('#auto-gloss-enabled').isChecked(),true);assert.equal(await popup.locator('#page-translation-enabled').isChecked(),false);assert.equal(await popup.locator('#translate').isDisabled(),true);
 await popup.locator('#auto-gloss-enabled').uncheck();await popup.waitForFunction(()=>window.__contextMock.storage.glossEnabled===false);
 await popup.locator('#reading-level').selectOption('cet6');await popup.waitForFunction(()=>window.__contextMock.storage.readingLevel==='cet6');
 await popup.locator('#gloss-density').selectOption('dense');await popup.waitForFunction(()=>window.__contextMock.storage.glossDensity==='dense');
 assert.equal(await popup.locator('#page-translation-enabled').isChecked(),false);
 passed('popup independently persists word-gloss preferences while whole-page translation stays disabled');
 await popup.locator('#reset-known-words').click();await popup.waitForFunction(()=>window.__contextMock.storage.wordsKnown.length===0);assert.match(await popup.locator('#result').textContent(),/清空|恢复/);
 await popup.evaluate(()=>{window.__contextMock.storage.wordsKnown=['hypothesis'];window.__contextMock.storageSetReject=true;});
 await popup.locator('#reset-known-words').click();await popup.waitForFunction(()=>document.querySelector('#result').className==='error');assert.deepEqual(await popup.evaluate(()=>window.__contextMock.storage.wordsKnown),['hypothesis']);
 passed('clearing known words is reversible and rejected writes retain the list with a visible error');
 assert.equal(errors.length,0,errors.join('\n'));
 await mkdir(path.join(project,'logs'),{recursive:true});
 const hashes={};for(const file of ['auto-gloss.js','content.js','content.css','popup.js','popup.html'])hashes[file]=createHash('sha256').update(await readFile(path.join(project,'extension',file))).digest('hex');
 await writeFile(path.join(project,'logs/auto-gloss-ui-mock.json'),JSON.stringify({at:new Date().toISOString(),browser:browser.version(),scope:'isolated Chromium; mock local batch dictionary; no real model or user Chrome',checks,errors,hashes},null,2));
 console.log(JSON.stringify({checks:checks.length,errors}));
}finally{await browser.close();await fixture.close();}
