// Isolated Chromium engineering checks with a mocked extension transport.
// These tests assess UI/contracts/target offsets, never model semantic quality.
import assert from 'node:assert/strict';
import http from 'node:http';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { chromium } from 'playwright';
export const project=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
export const launchOptions={channel:'chromium',headless:true,...(process.env.PDF_TEST_BROWSER?{executablePath:process.env.PDF_TEST_BROWSER}:{})};
export async function startFixtureServer(){
 const types={'.html':'text/html; charset=utf-8','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.json':'application/json','.wasm':'application/wasm','.pdf':'application/pdf'};
 const server=http.createServer(async(req,res)=>{
  try{const pathname=decodeURIComponent(new URL(req.url,'http://localhost').pathname);if(pathname==='/favicon.ico'){res.writeHead(204);res.end();return;}
   const file=path.resolve(project,'.'+pathname);if(!file.startsWith(project+path.sep))throw Error('bad path');
   res.writeHead(200,{'Content-Type':types[path.extname(file)]||'application/octet-stream'});res.end(await readFile(file));
  }catch{res.writeHead(404);res.end('not found');}
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 return {server,origin:`http://127.0.0.1:${server.address().port}`,close:()=>new Promise(resolve=>server.close(resolve))};
}
export async function installMockRuntime(page,initial={}){
 // The real storage layer (extension/store.js) runs on top of the mocked chrome.storage below.
 await page.addInitScript('(()=>{'+await readFile(path.join(project,'extension/store.js'),'utf8')+';globalThis.Store=Store;})()');
 await page.addInitScript(initial=>{
  const state=window.__contextMock={calls:[],pending:[],holdContext:false,holdLookup:false,holdTranslations:false,lookupDelay:5,senseDelay:5,senseKind:'dictionary',lookupError:false,storage:{senseAllSites:false,...initial},storageListeners:[],messageListeners:[],holdTabQuery:false,pendingTabQueries:[],holdStorageSet:false,pendingStorageSets:[],tabMessages:[],tabQueries:[],storageGetDelay:0,storageGetCallbackError:initial.__storageGetCallbackError===true,storageGetReject:initial.__storageGetReject===true,storageSetReject:false};
  const lookup=text=>{
   const missing=text==='zzqvblorp';
   const details={found:!missing,lemma:text.toLowerCase(),lemmas:[text.toLowerCase()],phonetic:'mock',translationRaw:missing?'':`n. ${text}词典参考\nv. 第二项完整参考`,translation:missing?'':`${text}词典参考`,candidates:missing?[]:[{id:text+':0',lemma:text.toLowerCase(),pos:'n',gloss:text+'第一候选'},{id:text+':1',lemma:text.toLowerCase(),pos:'v',gloss:'第二候选完整义'}],dictVersion:'mock-v1'};
   if(state.lookupRawOnly&&!missing){details.translation='';details.translationRaw=['n. '+text+'完整参考','v. 另一项完整参考'].join(String.fromCharCode(92)+'n');}
   return {ok:true,translation:details.translation,source:missing?'none':'dictionary',lookup:details,elapsedMs:3};
  };
  const runtime={lastError:null,getURL:file=>location.origin+'/extension/'+file,onMessage:{addListener:fn=>state.messageListeners.push(fn)},sendMessage(message,callback){
   const entry={message:structuredClone(message),at:performance.now()};state.calls.push(entry);
   let response;
   if(message.type==='reading-help-ignore'){
    const events=(state.storage.wordsHelp||[]).filter(event=>event.word!==message.lemma&&event.lemma!==message.lemma);
    return storage.local.set({wordsKnown:[...new Set([...(state.storage.wordsKnown||[]),message.lemma])],wordsHelp:events}).then(()=>{const result={ok:true,ignored:true};callback?.(result);return result;},()=>{const result={ok:false,error:'MOCK storage write rejected'};callback?.(result);return result;});
   }
   if(message.type==='reading-mastery-record'||message.type==='reading-mastery-undo'){
    const entries=state.storage.wordsMastered||[],eventId='mock-mastery-'+entries.length;
    const next=message.type==='reading-mastery-record'?[...entries,{key:message.key,id:eventId,origin:location.origin,at:Date.now()}]:entries.filter(entry=>entry.id!==message.eventId);
    return storage.local.set({wordsMastered:next}).then(()=>{const result=message.type==='reading-mastery-record'?{ok:true,recorded:true,eventId}:{ok:true,undone:next.length!==entries.length};callback?.(result);return result;});
   }
   if(message.type==='lookup')response=state.lookupError?{ok:false,error:'MOCK dictionary unavailable'}:lookup(message.text);
   else if(message.type==='translate'&&message.mode==='context'){
    const base=lookup(message.text),kind=state.senseKind;
    const resolved=!['uncertain','network'].includes(kind)&&base.lookup.found;
    response=kind==='network'?{ok:false,error:'MOCK network unavailable'}:{...base,source:resolved?'model':base.lookup.found?'dictionary_fallback':'none',translation:resolved?'句义-'+message.text:base.translation,elapsedMs:20,sense:{sentenceTranslation:'模拟整句译文',status:resolved?'resolved':'uncertain',validated:kind!=='invalid',lemma:message.text.toLowerCase(),gloss:resolved?'句义-'+message.text:'',phrase:message.text,pos:'n',candidateId:resolved?message.text+':0':null,meaningSource:resolved?kind==='model_supplement'?'model_supplement':'dictionary':'none',evidence:message.context,reason:resolved?'':'insufficient_context'}};
   }else if(message.type==='translate')response={ok:true,translation:'MOCK translation: '+message.text,source:'model',elapsedMs:10};
   else response={ok:true,model:'mock-qwen',duration:1};
   return new Promise(resolve=>{const done=()=>{callback?.(response);resolve(response);};
    if((message.type==='lookup'&&state.holdLookup)||(message.mode==='context'&&state.holdContext)||(message.type==='translate'&&message.mode!=='context'&&state.holdTranslations))state.pending.push({message,done});
    else setTimeout(done,message.type==='lookup'?state.lookupDelay:message.mode==='context'?state.senseDelay:5);
   });
  }};
  const storage={local:{get(defaults,callback){const result={...defaults,...state.storage};if(defaults&&'settings' in defaults)result.settings={...state.storage};if(defaults&&'meta' in defaults)result.meta={schema:2};return new Promise((resolve,reject)=>setTimeout(()=>{if(state.storageGetReject){reject(new Error('MOCK storage read rejected'));return;}if(state.storageGetCallbackError){runtime.lastError={message:'MOCK storage callback failure'};callback?.(undefined);runtime.lastError=null;resolve(undefined);}else{callback?.(result);resolve(result);}},state.storageGetDelay));},set(values,callback){if(state.storageSetReject)return Promise.reject(new Error('MOCK storage write rejected'));if(values.settings){const {settings,...rest}=values;values={...rest,...Object.fromEntries(Object.entries(settings).filter(([key,value])=>JSON.stringify(state.storage[key])!==JSON.stringify(value)))};}const commit=()=>{const changes={};for(const [key,value]of Object.entries(values)){changes[key]={oldValue:state.storage[key],newValue:value};state.storage[key]=value;}for(const fn of state.storageListeners)fn(changes,'local');callback?.();};if(state.holdStorageSet)return new Promise(resolve=>state.pendingStorageSets.push(()=>{commit();resolve();}));commit();return Promise.resolve();}},onChanged:{addListener:fn=>state.storageListeners.push(fn)}};
  const tabs={query(query){state.tabQueries.push(structuredClone(query));return new Promise(resolve=>{if(state.holdTabQuery)state.pendingTabQueries.push(()=>resolve([{id:1}]));else resolve([{id:1}]);});},async sendMessage(id,message){state.tabMessages.push({id,message:structuredClone(message)});return {ok:true};},async create(){return {id:2};}};
  if(!window.chrome)Object.defineProperty(window,'chrome',{configurable:true,value:{}});
  Object.defineProperty(window.chrome,'runtime',{configurable:true,value:runtime});Object.defineProperty(window.chrome,'storage',{configurable:true,value:storage});Object.defineProperty(window.chrome,'tabs',{configurable:true,value:tabs});
 },initial);
}
export async function selectText(page,selector,text,occurrence=0){
 const points=await page.evaluate(async({selector,text,occurrence})=>{
  const root=document.querySelector(selector);if(!root)throw Error('selection root missing: '+selector);
  const raw=root.textContent;let at=-1;for(let i=0;i<=occurrence;i++)at=raw.indexOf(text,at+1);if(at<0)throw Error('target missing');
  const walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT),nodes=[];let offset=0;
  for(let node=walker.nextNode();node;node=walker.nextNode()){nodes.push({node,start:offset,end:offset+node.textContent.length});offset+=node.textContent.length;}
  const start=nodes.find(part=>at>=part.start&&at<part.end),end=nodes.find(part=>at+text.length>part.start&&at+text.length<=part.end);
  const first=document.createRange();first.setStart(start.node,at-start.start);first.setEnd(start.node,Math.min(start.node.textContent.length,at-start.start+1));
  const last=document.createRange();last.setStart(end.node,Math.max(0,at+text.length-end.start-1));last.setEnd(end.node,at+text.length-end.start);
  start.node.parentElement.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'});
  await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
  let rect=first.getBoundingClientRect();if(!root.closest('.textLayer,[data-text-layer]'))window.scrollBy({top:rect.top-90,behavior:'instant'});
  await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
  const a=first.getBoundingClientRect(),b=last.getBoundingClientRect();
  return {x1:a.left+0.2,y1:a.top+a.height/2,x2:b.right-0.2,y2:b.top+b.height/2,at,raw};
 },{selector,text,occurrence});
 // Clear a prior highlight so the native gesture selects text rather than dragging it.
 await page.evaluate(()=>{getSelection().removeAllRanges();document.activeElement?.blur?.();});
 await page.mouse.move(points.x1,points.y1);await page.mouse.down();await page.mouse.move(points.x2,points.y2,{steps:12});await page.mouse.up();
 const selected=await page.evaluate(()=>getSelection().toString());if(selected!==text)console.error('SELECTION DEBUG',JSON.stringify({selector,text,points,probes:await page.evaluate(p=>[p.x1,p.y1,p.x2,p.y2].length&&[document.caretPositionFromPoint(p.x1,p.y1),document.caretPositionFromPoint(p.x2,p.y2)].map(v=>({text:v?.offsetNode?.textContent?.slice(0,120),offset:v?.offset,element:document.elementFromPoint(p.x1,p.y1)?.outerHTML?.slice(0,200)})),points)}));assert.equal(selected,text,'real mouse drag must select the exact target');return {...points,selected};
}
export async function programmaticSelectText(page,selector,text,occurrence=0){
 return page.evaluate(({selector,text,occurrence})=>{
  const root=document.querySelector(selector);if(!root)throw Error('selection root missing: '+selector);
  const raw=root.textContent;let at=-1;for(let i=0;i<=occurrence;i++)at=raw.indexOf(text,at+1);if(at<0)throw Error('target missing');
  const walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT),nodes=[];let offset=0;
  for(let node=walker.nextNode();node;node=walker.nextNode()){nodes.push({node,start:offset,end:offset+node.textContent.length});offset+=node.textContent.length;}
  const start=nodes.find(part=>at>=part.start&&at<part.end),end=nodes.find(part=>at+text.length>part.start&&at+text.length<=part.end);
  const range=document.createRange();range.setStart(start.node,at-start.start);range.setEnd(end.node,at+text.length-end.start);
  getSelection().removeAllRanges();getSelection().addRange(range);
  const element=range.startContainer.parentElement;element.dispatchEvent(new MouseEvent('mouseup',{bubbles:true,composed:true}));
  return {selected:getSelection().toString(),at,raw};
 },{selector,text,occurrence});
}
export const shadowText=page=>page.evaluate(()=>document.getElementById('local-gloss-host')?.shadowRoot?.textContent||'');
export const calls=page=>page.evaluate(()=>window.__contextMock.calls);
export const contextCalls=async page=>(await calls(page)).filter(entry=>entry.message.mode==='context');
export const releasePending=page=>page.evaluate(()=>window.__contextMock.pending.splice(0).forEach(entry=>entry.done()));
export async function runContextUi(){
 await mkdir(path.join(project,'logs'),{recursive:true});
 const fixture=await startFixtureServer(),browser=await chromium.launch(launchOptions),checks=[],errors=[];
 const passed=name=>{checks.push(name);console.log('PASS '+name);};
 try{
  const page=await browser.newPage({viewport:{width:1280,height:900}});page.on('pageerror',error=>errors.push(error.message));
  await installMockRuntime(page);
  await page.goto(fixture.origin+'/extension/popup.html');
  // The popup is discarded here; test the actual content source in an ordinary UTF-8 page.
  await page.setContent('<!doctype html><meta charset="utf-8"><style>body{min-height:3000px;padding-top:100px}#chinese{margin-left:600px}</style><p id="p">A policy guides this engineering example.</p><p id="inline">😀 The <b>pol</b><i>icy</i> is explicit.</p><p id="repeat">The policy changes while another policy remains.</p><p id="chinese">这是中文测试文本。</p><p id="long"></p><p id="middle"></p><input id="editor"><div id="pdf-layer" class="textLayer"><span>😀 The</span><span>policy</span><span>is recorded.</span></div>');
  // setContent keeps the document global; clear globals installed by the discarded popup.
  await page.evaluate(()=>{window.__contextMock.calls=[];document.getElementById('long').textContent='An introductory line. '+('fillerword '.repeat(260))+'The final policy remains explicit.';document.getElementById('middle').textContent='beforeword '.repeat(180)+'The middle policy remains explicit. '+'afterword '.repeat(180);});
  await page.addStyleTag({path:path.join(project,'extension/content.css')});await page.addScriptTag({path:path.join(project,'extension/content.js')});
  const set=values=>page.evaluate(values=>Object.assign(window.__contextMock,values),values);
  const clear=()=>page.evaluate(()=>{document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}));window.__contextMock.calls=[];});
  const state=()=>page.evaluate(()=>document.getElementById('local-gloss-host').shadowRoot.querySelector('.sense-status')?.dataset.state);
  const waitState=desired=>page.waitForFunction(desired=>document.getElementById('local-gloss-host').shadowRoot.querySelector('.sense-status')?.dataset.state===desired,desired);
  await programmaticSelectText(page,'#p','policy');await page.waitForTimeout(330);assert.equal((await calls(page)).length,0);passed('programmatic selection and synthetic mouseup cannot lookup or invoke the model');
  await selectText(page,'#p','policy');await page.waitForFunction(()=>document.getElementById('local-gloss-host').shadowRoot.querySelector('.dictionary-gloss')?.textContent.includes('词典参考'));
  assert.equal((await contextCalls(page)).length,0);assert.match(await shadowText(page),/词典义/);
  assert.ok(!(await page.evaluate(()=>document.getElementById('local-gloss-host').shadowRoot.querySelector('.sense-source').textContent)).includes('Qwen'));
  assert.equal(await page.evaluate(()=>document.getElementById('local-gloss-host').shadowRoot.querySelector('.dictionary-details').open),true);passed('lookup appears before inference with dictionary attribution and expanded candidates');
  await page.evaluate(()=>{
   window.__pronunciation={calls:[],stops:0};
   Object.defineProperty(window,'speechSynthesis',{configurable:true,value:{
    cancel(){window.__pronunciation.stops++;},
    getVoices(){return [{lang:'zh-CN',localService:true},{lang:'en-US',localService:false},{lang:'en-GB',localService:true}];},
    speak(utterance){window.__pronunciation.calls.push({text:utterance.text,lang:utterance.lang,rate:utterance.rate});window.__pronunciation.last=utterance;}
   }});
   window.SpeechSynthesisUtterance=class{constructor(text){this.text=text;}};
  });
  const pronounce=page.getByRole('button',{name:'播放英文发音'});
  await pronounce.evaluate(button=>button.click());
  assert.deepEqual(await page.evaluate(()=>window.__pronunciation.calls),[]);
  await pronounce.click();
  assert.deepEqual(await page.evaluate(()=>window.__pronunciation.calls),[{text:'policy',lang:'en-GB',rate:0.8}]);
  assert.equal(await pronounce.getAttribute('aria-pressed'),'true');
  await pronounce.click();
  assert.equal(await pronounce.getAttribute('aria-pressed'),'false');
  assert.equal(await page.evaluate(()=>window.__pronunciation.stops),1);
  await pronounce.click();
  await page.evaluate(()=>window.__pronunciation.last.onerror());
  await page.getByText('无法播放，请检查浏览器语音设置',{exact:true}).waitFor();
  assert.equal(await pronounce.getAttribute('aria-pressed'),'false');
  passed('speaker uses selected English text and an English system voice, supports stop and surfaces playback errors');
  const candidateDetails=page.locator('#local-gloss-host details.dictionary-details:not(.dictionary-original)');
  await candidateDetails.locator('summary').click();
  await waitState('resolved');let recorded=await calls(page);const first=recorded.find(entry=>entry.message.type==='lookup'),sense=recorded.find(entry=>entry.message.mode==='context');
  assert.ok(sense.at-first.at>=230&&sense.at-first.at<1600);assert.equal((await contextCalls(page)).length,1);assert.match(await shadowText(page),/词典匹配 · 模型消歧/);assert.match(await shadowText(page),/第二候选完整义/);assert.equal(await page.evaluate(()=>document.querySelector('#local-gloss-host').shadowRoot.querySelector('.dictionary-gloss').textContent),'policy词典参考');passed('default autoContext triggers one debounced sense and preserves dictionary short gloss plus full candidates');
  assert.equal(await candidateDetails.evaluate(node=>node.open),false,'the context response preserves the manually collapsed state');
  await candidateDetails.locator('summary').click();
  await page.screenshot({path:path.join(project,'logs/context-ui-dictionary-and-sense.png')});
  await clear();
  await page.evaluate(()=>{
   document.getElementById('p').textContent='We measured power consumption.';
   const send=chrome.runtime.sendMessage.bind(chrome.runtime);
   chrome.runtime.sendMessage=(message,callback)=>{
    if(message.mode!=='context'||message.text!=='power')return send(message,callback);
    const response={ok:true,sense:{status:'resolved',validated:true,gloss:'功耗',phrase:'power consumption',
     display:{scope:'phrase',text:'power consumption',validated:true}}};
    callback?.(response);
    return Promise.resolve(response);
   };
  });
  await selectText(page,'#p','power');
  await waitState('resolved');
  await page.locator('.sense-phrase').getByRole('button',{name:'播放英文发音'}).click();
  assert.deepEqual(await page.evaluate(()=>window.__pronunciation.calls.at(-1)),{text:'power consumption',lang:'en-GB',rate:0.8});
  await clear();
  await page.evaluate(()=>document.getElementById('p').textContent='A policy guides this engineering example.');
  passed('a phrase discovered after looking up one word has a speaker for the entire phrase');
  for(const kind of ['model_supplement','uncertain','invalid','network']){
   await clear();await set({senseKind:kind});await selectText(page,'#p','policy');await waitState(kind==='network'?'error':kind==='uncertain'||kind==='invalid'?'uncertain':'resolved');
   assert.match(await shadowText(page),/policy词典参考/);
   if(kind==='model_supplement')assert.match(await shadowText(page),/模型补充义 · 请结合原文/);
   else assert.notEqual(await page.evaluate(()=>document.getElementById('local-gloss-host').shadowRoot.querySelector('.sense-status').textContent),'policy词典参考');
   passed(kind+' sense state keeps dictionary reference and distinct source/status');
  }
  await clear();await set({senseKind:'dictionary',lookupRawOnly:true});await selectText(page,'#p','policy');await waitState('resolved');
  const rawFallback=await page.evaluate(()=>document.querySelector('#local-gloss-host').shadowRoot.querySelector('.dictionary-gloss').textContent);assert.ok(rawFallback.includes(String.fromCharCode(10))&&!rawFallback.includes(String.fromCharCode(92)+'n'));assert.ok(!rawFallback.includes('句义-'));passed('raw-only dictionary fallback decodes literal newline escapes and never uses model gloss as dictionary');await set({lookupRawOnly:false});
  await clear();await set({senseKind:'uncertain'});await page.evaluate(()=>document.getElementById('p').textContent='A zzqvblorp appears in this invented input.');await selectText(page,'#p','zzqvblorp');await waitState('uncertain');assert.match(await shadowText(page),/本地词典未收录/);assert.ok(!(await shadowText(page)).includes('句义-zzqvblorp'));passed('OOV shows absent dictionary and uncertain sense without invented confirmed gloss');
  await page.evaluate(()=>document.getElementById('p').textContent='A policy guides this engineering example.');await set({senseKind:'dictionary'});
  await clear();await page.evaluate(()=>Store.set({autoContext:false}));await selectText(page,'#p','policy');await waitState('idle');await page.waitForTimeout(330);assert.equal((await contextCalls(page)).length,0);passed('storage false disables automatic inference');
  await page.evaluate(()=>document.getElementById('local-gloss-host').shadowRoot.querySelector('.sense-retry').click());await page.waitForTimeout(80);assert.equal((await contextCalls(page)).length,0);passed('programmatic shadow button click cannot invoke manual inference');
  await page.locator('.selection-card .sense-retry').click();await waitState('resolved');assert.equal((await contextCalls(page)).length,1);assert.equal((await contextCalls(page))[0].message.forceRecompute,true);passed('trusted manual sense works with forceRecompute when automatic inference is off');
  await clear();await page.evaluate(()=>Store.set({autoContext:true}));await set({holdContext:true});await selectText(page,'#p','policy');await page.waitForFunction(()=>window.__contextMock.pending.some(entry=>entry.message.mode==='context'));
  await page.evaluate(()=>Store.set({autoContext:false}));await releasePending(page);await page.waitForTimeout(20);assert.equal(await state(),'idle');assert.ok(!(await shadowText(page)).includes('句义-policy'));passed('disabling autoContext invalidates automatic in-flight result');
  await clear();await selectText(page,'#p','policy');await waitState('idle');await page.locator('.selection-card .sense-retry').click();await page.waitForFunction(()=>window.__contextMock.pending.length>0);await page.evaluate(()=>Store.set({autoContext:false}));await releasePending(page);await waitState('resolved');passed('storage changes do not cancel an explicitly manual in-flight sense');
  await page.evaluate(()=>Store.set({autoContext:true}));
  for(const dismissal of ['close','escape','editor','chinese','newselection']){
   await clear();await selectText(page,'#p','policy');await page.waitForFunction(()=>window.__contextMock.pending.some(entry=>entry.message.mode==='context'));
   if(dismissal==='close')await page.evaluate(()=>document.getElementById('local-gloss-host').shadowRoot.querySelector('.selection-card .head button').click());
   if(dismissal==='escape')await page.keyboard.press('Escape');
   if(dismissal==='editor')await page.locator('#editor').click();
   if(dismissal==='chinese')await selectText(page,'#chinese','中文测试');
   if(dismissal==='newselection')await selectText(page,'#p','engineering');
   await releasePending(page);await page.waitForTimeout(20);
   const text=await shadowText(page);assert.ok(!text.includes('句义-policy'));
   if(dismissal!=='newselection')assert.equal(await page.evaluate(()=>document.getElementById('local-gloss-host').shadowRoot.querySelectorAll('.selection-card').length),0);
   passed(dismissal+' invalidates stale selected-word inference');
  }
  await clear();await set({holdContext:false});
  for(const [selector,target,occurrence]of [['#inline','policy',0],['#repeat','policy',1],['#long','policy',0],['#middle','policy',0],['#pdf-layer','policy',0]]){
   await clear();await selectText(page,selector,target,occurrence);await waitState('resolved');const message=(await contextCalls(page)).at(-1).message;
   assert.equal(message.context.slice(message.targetStart,message.targetEnd),target);assert.ok(message.context.length<=1200);
   if(selector==='#inline'||selector==='#pdf-layer')assert.ok(message.context.includes('😀')&&message.targetStart>='😀'.length);
   if(selector==='#repeat')assert.equal(message.targetStart,message.context.lastIndexOf(target));
   if(selector==='#long')assert.ok(message.context.includes('The final policy remains explicit.')&&!message.context.startsWith('An introductory'));
   passed(selector+' maps UTF16 target offsets to the selected occurrence inside a bounded context');
  }
  await clear();await set({holdLookup:true,holdContext:false});await selectText(page,'#p','policy');await waitState('resolved');await releasePending(page);assert.equal(await state(),'resolved');assert.match(await shadowText(page),/句义-policy/);passed('late dictionary response cannot overwrite resolved sentence sense');
  await clear();await set({holdLookup:false,holdContext:true});await selectText(page,'#p','policy');await page.waitForFunction(()=>window.__contextMock.pending.length>0);await page.evaluate(()=>document.getElementById('local-gloss-host').shadowRoot.querySelector('.sense-cancel').click());await releasePending(page);assert.equal(await state(),'cancelled');assert.match(await shadowText(page),/policy词典参考/);passed('manual cancel preserves dictionary and rejects late sentence sense');
  await clear();await set({holdContext:false});
  await page.evaluate(()=>document.getElementById('p').textContent='These five chosen words remain consistent throughout this sentence.');
  await selectText(page,'#p','These five chosen words remain');await waitState('resolved');assert.equal((await calls(page)).filter(entry=>entry.message.type==='lookup').length,1);assert.equal((await contextCalls(page)).length,1);passed('five-word short selection uses lookup plus automatic contextual sense');
  await clear();await selectText(page,'#p','These five chosen words remain consistent');await page.waitForFunction(()=>document.getElementById('local-gloss-host').shadowRoot.querySelector('.selection-card .body')?.textContent.includes('MOCK translation'));
  assert.equal((await calls(page)).length,1);assert.equal((await calls(page))[0].message.mode,'sentence');passed('six-word selection routes to one sentence translation without lookup');
  const initialFalse=await browser.newPage();await installMockRuntime(initialFalse,{autoContext:false});await initialFalse.goto(fixture.origin+'/data/context-ui-fixtures/reader.html');await initialFalse.addStyleTag({path:path.join(project,'extension/content.css')});await initialFalse.addScriptTag({path:path.join(project,'extension/content.js')});await selectText(initialFalse,'#policy','policy');await initialFalse.waitForFunction(()=>document.querySelector('#local-gloss-host').shadowRoot.querySelector('.sense-status')?.dataset.state==='idle');await initialFalse.waitForTimeout(320);assert.equal((await contextCalls(initialFalse)).length,0);await initialFalse.close();passed('persisted autoContext false is respected at initial load');
  const storageFailure=await browser.newPage();await installMockRuntime(storageFailure,{__storageGetCallbackError:true});await storageFailure.goto(fixture.origin+'/data/context-ui-fixtures/reader.html');await storageFailure.addStyleTag({path:path.join(project,'extension/content.css')});await storageFailure.addScriptTag({path:path.join(project,'extension/content.js')});await selectText(storageFailure,'#policy','policy');await storageFailure.waitForFunction(()=>document.querySelector('#local-gloss-host').shadowRoot.querySelector('.sense-status')?.dataset.state==='idle');await storageFailure.waitForTimeout(320);assert.equal((await contextCalls(storageFailure)).length,0);await storageFailure.locator('.selection-card .sense-retry').click();await storageFailure.waitForFunction(()=>document.querySelector('#local-gloss-host').shadowRoot.querySelector('.sense-status')?.dataset.state==='resolved');assert.equal((await contextCalls(storageFailure)).length,1);await storageFailure.close();passed('storage callback lastError fails closed while explicit manual sense still works');
  const popup=await browser.newPage();await installMockRuntime(popup);await popup.goto(fixture.origin+'/extension/popup.html');await popup.waitForFunction(()=>!document.querySelector('#auto-context').disabled);assert.equal(await popup.locator('#auto-context').isChecked(),true);passed('popup automatic context setting defaults to checked after storage read');
  await popup.evaluate(()=>window.__contextMock.storageSetReject=true);await popup.locator('#auto-context').click();await popup.waitForFunction(()=>!document.querySelector('#auto-context').disabled);assert.equal(await popup.locator('#auto-context').isChecked(),true);assert.match(await popup.locator('#result').innerText(),/保存失败/);passed('popup storage write failure rolls the checkbox back');await popup.close();
  const brokenPopup=await browser.newPage();await installMockRuntime(brokenPopup,{__storageGetReject:true});await brokenPopup.goto(fixture.origin+'/extension/popup.html');await brokenPopup.waitForFunction(()=>document.querySelector('#result').textContent.includes('无法读取'));assert.equal(await brokenPopup.locator('#auto-context').isDisabled(),true);assert.equal(await brokenPopup.evaluate(()=>window.__contextMock.storage.autoContext),undefined);await brokenPopup.close();passed('popup storage read failure keeps settings disabled without writing a default');
  assert.deepEqual(errors,[]);passed('no uncaught content script errors');
  const receipt={time:new Date().toISOString(),sourceMode:'http-mocked-runtime',scope:'UI ordering, contracts, source labels, storage races, stale-result isolation, UTF16 selection mapping; not semantic model validation',browserVersion:browser.version(),sourcePath:path.join(project,'extension/content.js'),sourceSha256:createHash('sha256').update(await readFile(path.join(project,'extension/content.js'))).digest('hex'),checks,errors};
  await mkdir(path.join(project,'logs'),{recursive:true});await writeFile(path.join(project,'logs/context-ui-mock.json'),JSON.stringify(receipt,null,2)+'\n');console.log(JSON.stringify({passed:true,checks:checks.length,browserVersion:browser.version()}));return receipt;
 }finally{await browser.close();await fixture.close();}
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))await runContextUi();
