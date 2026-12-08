// Whole-paper native extension sweep. --live explicitly permits the real model.
// Every run uses a fresh isolated profile, reloads the installed extension and
// checks source text/math/links; never attaches to daily Chrome or changes policy.
import fs from 'node:fs/promises';import{createHash}from'node:crypto';import path from 'node:path';import os from 'node:os';import assert from 'node:assert/strict';import{chromium}from'playwright';import{project,launchOptions}from'./test_context_ui.mjs';
const args=process.argv.slice(2),arg=(key,fallback)=>args.includes(key)?args[args.indexOf(key)+1]:fallback;
const label=arg('--label','');assert.match(label,/^[a-z0-9-]+$/);const live=args.includes('--live'),maxPosts=Number(arg('--max-posts','500')),maxWindows=Number(arg('--max-windows','100')),startWindow=Number(arg('--start-window','0'));
assert.ok(maxPosts>0&&maxPosts<=1600&&maxWindows>0&&maxWindows<=200&&Number.isInteger(startWindow)&&startWindow>=0&&startWindow<maxWindows);
const articleFile=arg('--article-file','/tmp/reading-gloss-arxiv-2609.14858v2.html'),excerptMode=articleFile!=='/tmp/reading-gloss-arxiv-2609.14858v2.html',wordsKnown=args.includes('--known-words-file')?JSON.parse(await fs.readFile(arg('--known-words-file'),'utf8')):[];
const installed=(process.env.READING_GLOSS_INSTALL_DIR||new URL('../extension',import.meta.url).pathname),url='https://arxiv.org/html/2609.14858v2',raw=await fs.readFile(articleFile,'utf8'),out=path.join(project,'logs/paper-sense-0.9.0',label);await fs.mkdir(out,{recursive:false});
const sha=value=>createHash('sha256').update(value).digest('hex');const installedHashes={};for(const file of ['background.js','auto-gloss.js','content.js','progressive-gloss.js','content.css','manifest.json']){const bytes=await fs.readFile(path.join(installed,file));assert.equal(sha(bytes),sha(await fs.readFile(path.join(project,'extension',file))),file+' differs from installed build');installedHashes[file]=sha(bytes);}
const profile=await fs.mkdtemp(path.join(os.tmpdir(),'reading-paper-')),browser=await chromium.launchPersistentContext(profile,{...launchOptions,viewport:{width:1440,height:1000},args:[`--disable-extensions-except=${installed}`,`--load-extension=${installed}`]});
let worker=browser.serviceWorkers()[0]||await browser.waitForEvent('serviceworker'),page;const errors=[],windows=[];let phraseCard=null;
try{
 await worker.evaluate(wordsKnown=>Store.set({glossEnabled:false,autoContext:false,senseEnabled:false,senseAllowedSites:['https://arxiv.org'],pageTranslationEnabled:false,readingLevel:'cet4',glossDensity:'normal',wordsKnown}),wordsKnown);
 // Chromium's command-line unpacked installs can be unloaded by runtime.reload;
 // use its actual extension manager reload control, as a user would.
 const extensionOrigin=worker.url().split('/').slice(0,3).join('/'),manager=await browser.newPage();await manager.goto('chrome://extensions/?id='+extensionOrigin.split('/').at(-1));
 await manager.getByRole('switch',{name:'开发者模式',exact:true}).click();
 const next=browser.waitForEvent('serviceworker').catch(error=>{console.error('RELOAD_EVENT',error.message);return null;});await manager.locator('#dev-reload-button:visible').first().click();
 const wake=await browser.newPage();await wake.goto(extensionOrigin+'/update-status.html');worker=await next;assert.ok(worker,'reloaded worker did not wake');await wake.close();await manager.close();
 await worker.evaluate(({live,maxPosts})=>{const native=fetch;globalThis.__paper={posts:[],active:0,blocked:0};globalThis.fetch=async(input,init)=>{
  if(init?.method!=='POST'||!String(input).endsWith('/api/chat'))return native(input,init);
  const state=globalThis.__paper;if(!live||state.posts.length>=maxPosts){state.blocked++;throw Error('PAPER_TEST_BUDGET');}
  const body=JSON.parse(init.body),post={input:JSON.parse(body.messages[1].content),start:Date.now()};state.posts.push(post);state.active++;
  try{const response=await native(input,init);post.status=response.status;post.output=await response.clone().json();return response;}finally{post.end=Date.now();state.active--;}
 };},{live,maxPosts});
 page=await browser.newPage();page.on('pageerror',error=>errors.push(error.message));await page.route('**/*',route=>route.request().url()===url?route.fulfill({status:200,contentType:'text/html; charset=utf-8',body:raw}):route.abort());await page.goto(url,{waitUntil:'domcontentloaded'});
 const original=()=>page.evaluate(()=>{const root=document.querySelector('.ltx_document').cloneNode(true);root.querySelectorAll('[data-local-gloss],script,style').forEach(node=>node.remove());return{text:root.textContent,math:root.querySelectorAll('math').length,links:[...root.querySelectorAll('a')].map(node=>[node.textContent,node.getAttribute('href')])};});
 const baseline=await original();await page.bringToFront();const tabId=await worker.evaluate(async()=>(await chrome.tabs.query({active:true,currentWindow:true}))[0].id);
 const status=()=>worker.evaluate(id=>chrome.tabs.sendMessage(id,{type:'progressive-status'}),tabId),resume=()=>worker.evaluate(id=>chrome.tabs.sendMessage(id,{type:'progressive-resume'}),tabId);
 await worker.evaluate(live=>Store.set({glossEnabled:true,senseEnabled:live,preloadScreens:5}),live);
 await page.waitForFunction(()=>document.querySelector('[data-reading-word]'),{},{timeout:30000});await page.waitForTimeout(1000);
 const capture=()=>page.evaluate(()=>{document.querySelectorAll('[data-reading-word]').forEach((node,index)=>{if(!node.dataset.paperAuditId)node.dataset.paperAuditId='word-'+(window.__paperAuditCounter=(window.__paperAuditCounter||0)+1);});return{scrollY,height:document.documentElement.scrollHeight,viewport:innerHeight,notes:[...document.querySelectorAll('[data-reading-word]')].map(node=>({id:node.dataset.paperAuditId,surface:node.dataset.readingSurface,lemma:node.dataset.readingWord,state:node.dataset.readingSense,correction:node.dataset.readingCorrection,note:node.querySelector('[data-local-gloss="auto-note"]')?.textContent,hidden:node.querySelector('[data-local-gloss="auto-note"]')?.style.display==='none',title:node.dataset.readingExplanation,paragraph:node.closest('.ltx_para,.ltx_abstract')?.id||'',text:(()=>{const source=node.closest('p,li,td,blockquote,figcaption,.ltx_caption,.ltx_bibitem,.ltx_verbatim')?.cloneNode(true);source?.querySelectorAll('[data-local-gloss]').forEach(n=>n.remove());return source?.textContent;})()})),phrases:[...document.querySelectorAll('[data-local-gloss="phrase-note"]')].map(node=>({text:node.dataset.readingPhrase,note:node.textContent,title:node.dataset.readingExplanation,paragraph:node.closest('.ltx_para,.ltx_abstract')?.id||''})),highlights:CSS.highlights.get('reading-phrases')?.size||0};});
 const settle=async(index)=>{
  let quiet=0,checkpoint=-1,resumes=0;const started=Date.now();
  if(live)while(Date.now()-started<240000){
   const current=await status(),wire=await worker.evaluate(()=>({n:__paper.posts.length,active:__paper.active}));
   if(Math.floor(wire.n/10)>checkpoint){checkpoint=Math.floor(wire.n/10);await fs.writeFile(path.join(out,'transport-checkpoint.json'),JSON.stringify(await worker.evaluate(()=>__paper),null,2));console.log(JSON.stringify({checkpoint:true,window:index,posts:wire.n,completed:current.completed}));}
   if(current.pausedByBudget&&wire.n<maxPosts){if(resumes++>=1)break;await resume();}
   if(!current.inFlight&&!current.queued){quiet++;if(quiet>=3)break;}else quiet=0;
   if(wire.n>=maxPosts&&!wire.active)break;
   await page.waitForTimeout(400);
  }
 };
 for(let index=startWindow;index<maxWindows;index++){
  await page.evaluate(index=>scrollTo(0,index*innerHeight*.8),index);await page.waitForTimeout(600);
  await settle(index);
  const snapshot=await capture();
  windows.push({index,status:await status(),...snapshot});await fs.writeFile(path.join(out,'progress.json'),JSON.stringify({windows:windows.length,latest:windows.at(-1),posts:(await worker.evaluate(()=>__paper.posts)).length},null,2));
  console.log(JSON.stringify({window:index,notes:snapshot.notes.length,phrases:snapshot.phrases.length,used:windows.at(-1).status.used,posts:(await worker.evaluate(()=>__paper.posts)).length}));
  if(index===3||snapshot.scrollY+snapshot.viewport>=snapshot.height-2)await page.screenshot({path:path.join(out,'window-'+index+'.png')});
  if(snapshot.scrollY+snapshot.viewport>=snapshot.height-2)break;
  if(live&&(await worker.evaluate(()=>__paper.posts.length))>=maxPosts)break;
 }
 const forwardReachedBottom=windows.at(-1).scrollY+windows.at(-1).viewport>=windows.at(-1).height-2,forwardWindows=windows.length;let reverseCompleted=false;
 if(args.includes('--reverse-pass')){
  for(let index=startWindow+forwardWindows-2;index>=startWindow;index--){
   if(live&&(await worker.evaluate(()=>__paper.posts.length))>=maxPosts)break;
   await page.evaluate(index=>scrollTo(0,index*innerHeight*.8),index);await page.waitForTimeout(600);await settle(index);
   const snapshot=await capture();windows.push({index,direction:'reverse',status:await status(),...snapshot});await fs.writeFile(path.join(out,'progress.json'),JSON.stringify({windows:windows.length,latest:windows.at(-1),posts:(await worker.evaluate(()=>__paper.posts)).length},null,2));console.log(JSON.stringify({reverse:true,window:index,posts:(await worker.evaluate(()=>__paper.posts)).length}));if(index===startWindow)reverseCompleted=true;
  }
 }
 const beforeReturn=await page.locator('[data-local-gloss=phrase-note]').count();await page.evaluate(()=>scrollTo(0,0));await page.waitForTimeout(1500);if(live){let resumes=0;const start=Date.now();while(Date.now()-start<180000){const current=await status();if(current.pausedByBudget){if(resumes++>=1)break;await resume();}if(!current.inFlight&&!current.queued)break;await page.waitForTimeout(400);}}const returned=await capture();const afterReturn=await page.locator('[data-local-gloss=phrase-note]').count();assert.ok(afterReturn>=beforeReturn,'return scroll must preserve completed phrase annotations');await page.screenshot({path:path.join(out,'return-to-top.png')});
 if(args.includes('--verify-phrase-card')){
  const note=page.locator('[data-local-gloss="phrase-note"]').first();assert.ok(await note.count(),'a corrected phrase is required for its card test');
  const selected=await note.getAttribute('data-reading-phrase'),expected=(await note.textContent()).slice(1,-1);await worker.evaluate(()=>Store.set({autoContext:true}));await note.click();
  await page.waitForFunction(()=>document.querySelector('#local-gloss-host')?.shadowRoot?.querySelector('.sense-context [data-state="resolved"]'),{},{timeout:15000});
  phraseCard=await page.evaluate(()=>{const root=document.querySelector('#local-gloss-host').shadowRoot;return{gloss:root.querySelector('.sense-context [data-state="resolved"]').textContent,text:root.textContent};});
  assert.equal(phraseCard.gloss,expected,'phrase card keeps the exact corrected phrase meaning');assert.ok(phraseCard.text.includes(selected)&&phraseCard.text.includes('缓存'),'phrase card reuses the corrected exact-span cache');await page.screenshot({path:path.join(out,'phrase-card.png')});await page.keyboard.press('Escape');
 }
 await page.evaluate(()=>{Object.defineProperty(document,'hidden',{configurable:true,get:()=>true});document.dispatchEvent(new Event('visibilitychange'));});await page.waitForTimeout(400);
 assert.deepEqual(await original(),baseline,'full original source text, math and link labels/hrefs must survive');assert.deepEqual(errors,[]);assert.equal(await page.locator('.ltx_listing[class*="ltx_lst_language_"] [data-reading-word]').count(),0,'original LaTeXML program listings must remain unannotated');
 const transport=await worker.evaluate(()=>__paper),receipt={scope:excerptMode?'Explicit source excerpts with isolated test-only known-word filtering; native reload/UI checks; NOT whole-paper coverage':'Original arXiv snapshot, unchanged selection policy, native installed extension reloaded in fresh isolated profile; source parity checked; content requires direct review',live,startWindow,fullForwardPass:!excerptMode&&startWindow===0&&forwardReachedBottom,installedHashes,sourceSha256:sha(raw),phraseCard,returnScroll:{beforeReturn,afterReturn,snapshot:returned},version:await worker.evaluate(()=>chrome.runtime.getManifest().version),reloadVerified:true,windows,transport,errors,sourceUnchanged:true,forwardWindows,reverseCompleted,finishedAtBottom:forwardReachedBottom};
 await fs.writeFile(path.join(out,'receipt.json'),JSON.stringify(receipt,null,2));console.log(JSON.stringify({out,posts:transport.posts.length,windows:windows.length,finishedAtBottom:receipt.finishedAtBottom}));
}catch(error){console.error('PAPER_FAILURE',error.stack);throw error;}finally{await browser.close();await fs.rm(profile,{recursive:true,force:true});}
