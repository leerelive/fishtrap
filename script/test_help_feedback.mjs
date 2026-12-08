// Isolated actual extension runtime; no model calls and no daily Chrome/CDP.
import assert from 'node:assert/strict';
import { mkdtemp,rm,mkdir,readFile,writeFile } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { createHash } from 'node:crypto';
import { chromium } from 'playwright';
import { project,launchOptions,startFixtureServer,selectText } from './test_context_ui.mjs';
const fixture=await startFixtureServer(),profile=await mkdtemp(path.join(os.tmpdir(),'reading-help-'));
const extensionRoot=path.join(project,'extension'),checks=[],errors=[];let browser;
const passed=name=>{checks.push(name);console.log('PASS '+name);};
export const helpFixture=`<!doctype html><meta charset="utf-8"><style>body{font:20px/2 sans-serif;padding:32px}p{margin:20px 0}</style>
<p>The agency revised its <span id="word">policy</span> after the experiment.</p>
<p>A new <span id="neighbor">celebrity</span> attended the event.</p>
<p>The proposed <span id="seed">amendment</span> changed the plan.</p>
<p>They <span id="ordinary">work</span> in this office.</p>
<a id="link" href="#keep">policy</a><p contenteditable id="editable">policy</p><div class="textLayer" id="pdf">policy</div><pre id="code">policy</pre>
<p id="fragment">policyholder</p><p id="article-example"><span id="article-word">The</span> taxonomy classifies the data.</p><p id="phrases">The insurance policy covers damage near the river bank.</p>`;
try{
 browser=await chromium.launchPersistentContext(profile,{...launchOptions,viewport:{width:1280,height:900},args:[`--disable-extensions-except=${extensionRoot}`,`--load-extension=${extensionRoot}`]});
 const worker=browser.serviceWorkers()[0]||await browser.waitForEvent('serviceworker'),id=new URL(worker.url()).host;
 await worker.evaluate(async()=>{
  await Store.set({clickVocabulary:false,autoContext:false,pageTranslationEnabled:false,senseEnabled:false,senseAllSites:false,readingLevel:'cet4',wordsHelp:null,wordsKnown:[]});
  const nativeFetch=fetch.bind(globalThis);globalThis.__feedbackNetwork=[];
  globalThis.fetch=async(input,options)=>{if(/^https?:/.test(String(input))){globalThis.__feedbackNetwork.push(String(input));throw Error('No network permitted in feedback test');}return nativeFetch(input,options);};
 });
 const control=await browser.newPage();await control.goto(`chrome-extension://${id}/pdf.html`);
 const state=()=>control.evaluate(async()=>({events:(await Store.get({wordsHelp:null})).wordsHelp||[]}));
 const clear=()=>control.evaluate(()=>Store.set({wordsHelp:null,wordsKnown:[]}));
 const page=await browser.newPage();page.on('pageerror',error=>errors.push(error.message));
 await page.route(fixture.origin+'/help-feedback-fixture',route=>route.fulfill({status:200,contentType:'text/html',body:helpFixture}));
 const reader=async()=>{await page.goto(fixture.origin+'/help-feedback-fixture');await page.waitForSelector('#local-gloss-host',{state:'attached'});await page.waitForTimeout(600);};
 // Use a fresh document so extension scripts initialize their real isolated world.
 await reader();assert.equal(await page.locator('#word [data-reading-word]').count(),0);
 // v1.0: a native double click is the select/copy gesture. It may show the selection
 // card, but it never trains the learner model (kiss-translator/Saladict practice).
 await page.locator('#word').dblclick();await page.waitForTimeout(1900);
 assert.equal((await state())?.events?.length||0,0);
 assert.equal(await page.locator('#local-gloss-host').evaluate(host=>Boolean(host.shadowRoot.querySelector('.help-feedback-undo'))),false);
 passed('a trusted double click (copy gesture) records nothing, even after the dwell time');
 await page.getByRole('button',{name:'以后优先提示',exact:true}).click();
 await page.locator('.help-feedback-undo').waitFor();
 assert.equal((await state()).events[0].source,'explicit_card_request');
 await page.locator('.help-feedback-undo').click();await page.locator('.help-feedback-undo').waitFor({state:'detached'});
 assert.equal((await state()).events.length,0);
 passed('explicit prefer button records a trusted local request and supports undo');
 await page.locator('#word').evaluate(el=>el.dispatchEvent(new MouseEvent('dblclick',{bubbles:true})));await page.waitForTimeout(100);assert.equal((await state()).events.length,0);passed('synthetic double click cannot train');
 for(const selector of ['#link','#editable','#pdf','#code']){
  // A previous selection can leave the dictionary card over the next target.
  // Close that unrelated presentation state before each trusted native gesture.
  await page.keyboard.press('Escape');
  await page.locator(selector).dblclick();await page.waitForTimeout(100);assert.equal((await state()).events.length,0,selector);
 }
 passed('links, editor, PDF text and code double clicks do not train');
 // The trusted gesture and selected source must agree even if a host capture
 // handler changes selection between the native double click and our handler.
 for(const mode of ['cross-element','same-text-node']){
  await clear();await reader();
  await page.evaluate(mode=>{
   if(mode==='same-text-node')document.querySelector('#word').parentElement.innerHTML='policy research';
   const paragraph=mode==='same-text-node'?document.querySelector('p'):document.querySelector('#word').parentElement;
   const clicked=mode==='same-text-node'?paragraph.firstChild:document.querySelector('#word').firstChild;
   const victim=mode==='same-text-node'?paragraph.firstChild:document.querySelector('#ordinary').firstChild;
   // Same-node mode keeps target.contains(selectedNode) true, so only exact
   // pointer-to-selected-word geometry can reject that attempted relabeling.
   document.addEventListener('dblclick',()=>{const range=document.createRange();range.setStart(victim,mode==='same-text-node'?7:0);range.setEnd(victim,mode==='same-text-node'?15:4);const selection=getSelection();selection.removeAllRanges();selection.addRange(range);},{capture:true,once:true});
   const range=document.createRange();range.setStart(clicked,0);range.setEnd(clicked,6);const rect=range.getBoundingClientRect();window.__feedbackProbePoint={x:rect.left+rect.width/2,y:rect.top+rect.height/2};
  },mode);
  const point=await page.evaluate(()=>window.__feedbackProbePoint);await page.mouse.dblclick(point.x,point.y);await page.waitForTimeout(180);assert.equal((await state())?.events?.length||0,0,mode);
 }
 passed('host capture selection changes across elements or within one paragraph text node cannot relabel the trusted double click');
 await clear();await reader();assert.equal(await page.locator('#word [data-reading-word="policy"]').count(),0);
 await selectText(page,'#word','policy');
 await page.getByRole('button',{name:'以后优先提示',exact:true}).click();
 await page.locator('.help-feedback-undo').waitFor();
 await reader();await page.waitForSelector('#word [data-reading-word="policy"]');assert.match(await page.locator('#word [data-reading-word]').getAttribute('data-reading-explanation'),/曾对本词请求帮助，因此优先提示/);passed('next page scan gives the explicitly requested common word a dictionary note');
 const before=(await state()).events.length;await page.locator('#word [data-reading-word]').dblclick();await page.waitForTimeout(200);assert.equal((await state()).events.length,before);passed('double clicking an existing annotation adds no training event');
 await page.keyboard.press('Escape');await page.locator('#ordinary').click();await page.waitForTimeout(400);await page.keyboard.press('Escape');
 await page.locator('#word [data-reading-word]').click();await page.locator('.sense-known').click();
 await page.waitForSelector('#word [data-reading-word][data-reading-mastered]');
 const knownKeys=await worker.evaluate(async()=>(await Store.get({wordsMastered:[]})).wordsMastered.map(entry=>entry.key));
 assert.ok(knownKeys.includes('sense:policy|已认识'));assert.equal(await page.locator('#word').innerText(),'policy');
 await page.locator('.mastery-undo').click();await page.locator('.mastery-undo').waitFor({state:'detached'});
 await page.waitForFunction(()=>!document.querySelector('#word [data-reading-word][data-reading-mastered]'));
 passed('"我认识" records lemma-level mastery, hides the note in place without rebuilding the page, and undo restores it');
 const learner=await worker.evaluate(()=>{
  const now=Date.now(),item=word=>({easy:{g:-2,t:0},mid:{g:0,t:0},hard:{g:2,t:0}}[word]??null),prior=LEARNER_MODEL.levelTheta.cet4;
  const none=buildLearner({events:[]},[],item,now,prior);
  const knows=buildLearner({events:[]},[{key:'sense:mid|已认识',at:now},{key:'preview:hard|难',at:now}],item,now,prior);
  const helps=buildLearner({events:[{id:'h',label:'needs_help',source:'explicit_card_request',word:'easy',lemma:'easy',origin:'https://x.example',at:now}]},[],item,now,prior);
  return {prior,none:none.theta,knows:knows.theta,helps:helps.theta,omega:none.omega};
 });
 assert.equal(learner.none,learner.prior);assert.equal(learner.omega,0);assert.ok(learner.knows>learner.prior);assert.ok(learner.helps<learner.prior);assert.ok(Math.abs(learner.knows-learner.prior)<=4);
 passed('Rasch ability estimate starts at the chosen band, rises with mastery and falls with explicit help');
 await clear();
 await worker.evaluate(()=>Store.set({clickVocabulary:true}));
 await worker.evaluate(()=>Store.set({wordsHelp:[{
  id:'legacy-article',label:'needs_help',word:'the',lemma:'the',origin:'https://example.org',at:Date.now()
 }]}));
 await reader();
 assert.equal(await page.locator('#article-word [data-reading-word]').count(),0);
 await page.locator('#article-word').click();
 await page.waitForTimeout(350);
 assert.equal(await page.locator('.selection-card').count(),0);
 assert.deepEqual((await state()).events.map(event=>event.id),['legacy-article']);
 await clear();
 passed('clicking The in a sentence does not open a card or record feedback, even with legacy article feedback');
 await reader();
 assert.equal(await page.locator('#word [data-reading-word]').count(),0);
 await page.evaluate(()=>{
  const lead=document.createElement('div');
  lead.style.height='2400px';
  document.body.prepend(lead);
  const tail=document.createElement('div');
  tail.style.height='1600px';
  document.body.append(tail);
  window.scrollTo(0,2400);
  window.testClickScroll=scrollY;
  window.testClickNote=document.querySelector('#seed [data-reading-word]');
  window.testClickBodyHeight=document.body.scrollHeight;
  window.testClickPage=performance.timeOrigin;
 });
 await page.locator('#word').click();
 await page.locator('.selection-card').waitFor();await page.keyboard.press('Escape');await page.waitForTimeout(1700);
 assert.equal((await state())?.events?.length||0,0);
 await page.locator('#word').click();
 await page.getByText('已记为查词',{exact:true}).waitFor();
 assert.equal((await state()).events[0].source,'unannotated_click');
 await page.keyboard.press('Escape');
 await page.getByText('已记为查词',{exact:true}).waitFor();
 await page.waitForTimeout(350);
 assert.ok(await page.evaluate(()=>scrollY===window.testClickScroll&&
  document.querySelector('#seed [data-reading-word]')===window.testClickNote&&
  document.body.scrollHeight===window.testClickBodyHeight&&performance.timeOrigin===window.testClickPage));
 await page.locator('.help-feedback-undo').click();
 await page.locator('.help-feedback-undo').waitFor({state:'detached'});
 assert.equal((await state()).events.length,0);
 passed('single click opens the card after the double-click window; closing it within 1.5s records nothing, staying records one lookup; toast survives closing its card, and long-page scroll and annotation DOM stay unchanged');
 await page.keyboard.press('Escape');
 await page.locator('#seed [data-local-gloss="auto-note"]').dblclick();
 await page.getByText('已掌握此释义',{exact:true}).waitFor();
 const mastery=()=>worker.evaluate(async()=> (await Store.get({wordsMastered:[]})).wordsMastered);
 assert.match((await mastery())[0].key,/^preview:amendment[|]/);
 await page.locator('#seed [data-local-gloss="auto-note"]').waitFor({state:'hidden'});
 assert.ok(await page.evaluate(()=>scrollY===window.testClickScroll&&document.body.scrollHeight===window.testClickBodyHeight));
 assert.equal(await page.locator('.selection-card').count(),0);
 await page.locator('.mastery-undo').click();
 await page.locator('.mastery-undo').waitFor({state:'detached'});
 assert.deepEqual(await mastery(),[]);
 await page.locator('#seed [data-local-gloss="auto-note"]').waitFor();
 passed('double-clicking the Chinese note suppresses its current gloss and undo restores the annotation');
 await page.keyboard.press('Escape');
 await page.locator('#link').click();
 assert.equal((await state()).events.length,0);
 assert.ok(page.url().endsWith('#keep'));
 await page.locator('#phrases [data-reading-surface="insurance policy"] [data-local-gloss="auto-note"]').dblclick();
 await page.getByText('已掌握此释义',{exact:true}).waitFor();
 assert.equal((await mastery())[0].key,'unit:insurance policy');
 await page.reload();
 await page.locator('#phrases [data-reading-surface="river bank"]').waitFor();
 assert.equal(await page.locator('#phrases [data-reading-surface="insurance policy"]').count(),0);
 assert.equal(await page.locator('#word [data-reading-word]').count(),0);
 await selectText(page,'#phrases','insurance');
 const insurancePoint=await page.evaluate(()=>{
  const range=getSelection().getRangeAt(0),rect=range.getBoundingClientRect();
  getSelection().removeAllRanges();
  return {x:rect.left+rect.width/2,y:rect.top+rect.height/2};
 });
 await page.keyboard.press('Escape');
 await page.mouse.click(insurancePoint.x,insurancePoint.y);
 await page.getByText('已记为查词',{exact:true}).waitFor();
 const scoped=(await state()).events.at(-1);
 assert.equal(scoped.scope,'unit:insurance policy');
 assert.equal(scoped.word,'insurance policy');
 assert.equal(Object.hasOwn(scoped,'context'),false);
 assert.equal(await page.locator('#phrases [data-reading-surface="insurance policy"]').count(),0);
 await page.locator('.help-feedback-undo').click();
 await page.locator('.help-feedback-undo').waitFor({state:'detached'});
 await page.waitForFunction(()=>!document.querySelector('#phrases [data-reading-surface="insurance policy"]'));
 passed('querying a mastered phrase records only that scope without reflow, and undo restores its previous mastery');
 await worker.evaluate(()=>Store.set({wordsMastered:[]}));
 passed('phrase mastery persists across reload while a different phrase and native link still work');
 await worker.evaluate(()=>Store.set({clickVocabulary:false}));
 // Direct worker calls below test actual backend serialization and validation,
 // with explicit synthetic senders, separate from trusted UI gesture tests.
 const backend=await worker.evaluate(async()=>{
  await Store.set({wordsHelp:null,wordsKnown:[]});
  const sender={url:'https://fixture.example/reader',tab:{id:123}};
  const record=text=>updateHelpFeedback({type:'reading-help-record',text,context:`A ${text} remains.`,targetStart:2,targetEnd:2+text.length},sender);
  const results=await Promise.all([record('policy'),record('research')]);
  const both=(await Store.get('wordsHelp')).wordsHelp.map(x=>x.word);
  await updateHelpFeedback({type:'reading-help-undo',eventId:results[0].eventId},sender);
  const after=(await Store.get('wordsHelp')).wordsHelp.map(x=>x.word);
  let partialRejected=false;try{await updateHelpFeedback({type:'reading-help-record',text:'policy',context:'policyholder',targetStart:0,targetEnd:6},sender);}catch(_){partialRejected=true;}
  let originRejected=false;try{await record.call(null,'work');await updateHelpFeedback({type:'reading-help-record',text:'policy',context:'policy',targetStart:0,targetEnd:6},{url:'chrome-extension://fixture/x'});}catch(_){originRejected=true;}
  const fileSender={url:'file:///fixture/local-reader.html',tab:{id:124}};
  const fileIgnore=await updateHelpFeedback({type:'reading-help-ignore',lemma:'policy'},fileSender);
  const fileKnown=(await Store.get('wordsKnown')).wordsKnown.includes('policy');
  let fileRecordRejected=false,fileUndoRejected=false;
  try{await updateHelpFeedback({type:'reading-help-record',text:'policy',context:'policy',targetStart:0,targetEnd:6},fileSender);}catch(_){fileRecordRejected=true;}
  try{await updateHelpFeedback({type:'reading-help-undo',eventId:results[1].eventId},fileSender);}catch(_){fileUndoRejected=true;}
  return {both,after,partialRejected,originRejected,fileIgnore,fileKnown,fileRecordRejected,fileUndoRejected};
 });
 assert.deepEqual(backend.both.sort(),['policy','research']);assert.deepEqual(backend.after,['research']);assert.equal(backend.partialRejected,true);assert.equal(backend.originRejected,true);passed('serialized concurrent feedback preserves both records, undo preserves the other, partial words and non-web training requests are rejected');
 assert.equal(backend.fileIgnore.ignored,true);assert.equal(backend.fileKnown,true);assert.equal(backend.fileRecordRejected,true);assert.equal(backend.fileUndoRejected,true);passed('file source retains legacy ignore preference while file needs-help recording and undo remain prohibited');
 const duplicate=await worker.evaluate(async()=>{
  const sender={url:'https://fixture.example/text'};
  const record=context=>updateHelpFeedback({type:'reading-help-record',text:'policy',context,
    targetStart:context.indexOf('policy'),targetEnd:context.indexOf('policy')+6,source:'unannotated_click'},sender);
  await Store.set({wordsHelp:null});
  const first=await record('The policy applies to all claims.');
  const quick=await record('A policy may change next year.');
  const state=await helpFeedbackState();
  state.events[0].at-=HELP_REPEAT_INTERVAL+1000;
  await Store.set({wordsHelp:state.events});
  const sameSentence=await record('The policy applies to all claims.');
  const later=await record('A policy may change next year.');
  const events=(await helpFeedbackState()).events;
  return {first,quick,sameSentence,later,events};
 });
 assert.equal(duplicate.first.created,true);
 assert.equal(duplicate.quick.created,false);
 assert.equal(duplicate.sameSentence.created,false);
 assert.equal(duplicate.later.created,true);
 assert.ok(duplicate.events.every(event=>event.contextId&&!Object.hasOwn(event,'context')));
 passed('rapid rereads merge, the same sentence does not add evidence later, and a later distinct sentence does');
 assert.deepEqual(await worker.evaluate(()=>globalThis.__feedbackNetwork),[]);assert.deepEqual(errors,[]);passed('all feedback and selection tests make zero remote/model requests and raise no page errors');
 await mkdir(path.join(project,'logs'),{recursive:true});const hashes={};for(const file of ['background.js','content.js','auto-gloss.js'])hashes[file]=createHash('sha256').update(await readFile(path.join(extensionRoot,file))).digest('hex');
 await writeFile(path.join(project,'logs/help-feedback-runtime.json'),JSON.stringify({at:new Date().toISOString(),scope:'Actual isolated Chromium extension runtime and bundled dictionary; zero model/network requests; engineering checks, not personal prediction accuracy validation',checks,sourceHashes:hashes,errors},null,2)+'\n');
 console.log(JSON.stringify({checks:checks.length,errors}));
}finally{await browser?.close();await fixture.close();await rm(profile,{recursive:true,force:true});}
