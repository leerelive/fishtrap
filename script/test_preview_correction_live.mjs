// Actual content sources + actual background in Node VM, isolated Chromium.
// --live enables real Qwen transport; it does not use the user's Chrome/profile.
import fs from 'node:fs/promises';import path from 'node:path';import vm from 'node:vm';
import assert from 'node:assert/strict';import {createHash} from 'node:crypto';
import {chromium} from 'playwright';import {project,launchOptions} from './test_context_ui.mjs';
const args=process.argv.slice(2),arg=(name,fallback)=>{const i=args.indexOf(name);return i<0?fallback:args[i+1];};
const live=args.includes('--live'),label=arg('--label','preview-local'),url=arg('--url','https://arxiv.org/html/2609.14858v2');
assert.match(label,/^[a-z0-9-]+$/);const output=path.join(project,'logs',label);await fs.mkdir(output,{recursive:false});
const raw=await fs.readFile(arg('--article','/tmp/reading-gloss-arxiv-2609.14858v2.html'),'utf8');
const sourceFiles=['auto-gloss.js','background.js','progressive-gloss.js','content.js','content.css'];
const loadedSources=Object.fromEntries(await Promise.all(sourceFiles.map(async file=>[file,await fs.readFile(path.join(project,'extension',file),'utf8')])));
const sourceHashes=Object.fromEntries(Object.entries(loadedSources).map(([file,text])=>[file,createHash('sha256').update(text).digest('hex')]));
const origin=new URL(url).origin,storage={senseEnabled:false,senseAllowedSites:[origin],glossEnabled:true,autoContext:false,pageTranslationEnabled:false,readingLevel:'cet4',glossDensity:'normal',wordsKnown:[]};
let listener,wire=0,active=0;const modelLog=[],requests=[];
const sandbox={performance,AbortSignal,TextEncoder,URL,crypto:globalThis.crypto,structuredClone,setTimeout,clearTimeout,
 chrome:{runtime:{getURL:name=>'chrome-extension://lfdjklghmfnpoahophiboajlfcpiiife/'+name,onMessage:{addListener:fn=>listener=fn}},storage:{local:{get:(defaults,cb)=>{const value={...defaults,...storage};cb?.(value);return Promise.resolve(value);},set:(values,cb)=>{Object.assign(storage,values);cb?.();return Promise.resolve();}}}},
 fetch:async(input,init)=>{
  if(String(input).startsWith('chrome-extension:')){try{return new Response(await fs.readFile(path.join(project,'extension',new URL(input).pathname)),{status:200});}catch{return new Response('{}',{status:404});}}
  const isModel=String(init?.method).toUpperCase()==='POST';
  if(isModel){if(!live||wire>=24)throw Error('TEST_MODEL_BUDGET');wire++;active++;}
  const entry=isModel?{index:wire,startedAt:Date.now(),input:JSON.parse(init.body)}:null;if(entry)modelLog.push(entry);
  try{const res=await fetch(input,init);if(entry){entry.status=res.status;entry.body=await res.clone().json();entry.endedAt=Date.now();}return res;}finally{if(isModel)active--;}
 }};
vm.createContext(sandbox);vm.runInContext(loadedSources['background.js'],sandbox);
const send=(message,sender={url,tab:{id:1,url}})=>new Promise(resolve=>listener(message,sender,resolve));
const browser=await chromium.launch(launchOptions);const context=await browser.newContext({viewport:{width:1440,height:1000},bypassCSP:true});
let page;
try{
 page=await context.newPage();await page.route(url,route=>route.fulfill({status:200,contentType:'text/html; charset=utf-8',body:raw}));
 await page.exposeFunction('__readingTestSend',async message=>{const result=await send(message);if(message.type==='translate')requests.push({input:message,response:result});return result;});
 await page.exposeFunction('__readingTestGet',defaults=>({...defaults,...storage}));
 await page.goto(url,{waitUntil:'domcontentloaded'});await page.waitForTimeout(1200);
 const original=await page.evaluate(()=>({title:document.title,math:document.querySelectorAll('math').length,links:[...document.querySelectorAll('a')].map(a=>[a.textContent,a.getAttribute('href')]),text:(()=>{const clone=document.body.cloneNode(true);clone.querySelectorAll('script,style').forEach(el=>el.remove());return clone.textContent;})()}));
 await page.setViewportSize({width:390,height:844});await page.waitForTimeout(300);const baselineMobile=await page.evaluate(()=>({viewport:innerWidth,scroll:document.documentElement.scrollWidth}));await page.setViewportSize({width:1440,height:1000});
 await page.evaluate(()=>{
  const listeners=[],messages=[];window.__previewTest={listeners,messages,events:[]};
  window.chrome={runtime:{getURL:name=>'/__extension/'+name,onMessage:{addListener:fn=>messages.push(fn)},sendMessage:(message,cb)=>{const promise=window.__readingTestSend(message);promise.then(value=>cb?.(value));return promise;}},storage:{local:{get:(defaults,cb)=>{const promise=window.__readingTestGet(defaults);promise.then(value=>cb?.(value));return promise;}},onChanged:{addListener:fn=>listeners.push(fn)}}};
  const snapshot=()=>[...document.querySelectorAll('[data-reading-word]')].map(word=>({surface:word.dataset.readingSurface,lemma:word.dataset.readingWord,note:word.querySelector('[data-local-gloss]')?.textContent,state:word.dataset.readingSense,correction:word.dataset.readingCorrection,title:word.dataset.readingExplanation,top:word.getBoundingClientRect().top}));
  window.__previewTest.snapshot=snapshot;
  new MutationObserver(()=>{for(const row of snapshot()){const key=row.surface+'|'+row.title;const events=window.__previewTest.events;if(events.length<3000&&!events.some(e=>e.key===key))events.push({at:performance.now(),key,...row});}}).observe(document.body,{childList:true,subtree:true,characterData:true,attributes:true,attributeFilter:['data-reading-sense','data-reading-correction']});
 });
 await page.addStyleTag({content:loadedSources['content.css']});
 for(const file of ['auto-gloss.js','content.js','progressive-gloss.js'])await page.addScriptTag({content:loadedSources[file]});
 await page.waitForSelector('[data-reading-word]',{timeout:30000});await page.waitForTimeout(1500);
 const preview=await page.evaluate(()=>window.__previewTest.snapshot());assert.ok(preview.every(row=>/[\u3400-\u9fff]/.test(row.note)));assert.equal(wire,0);
 await page.screenshot({path:path.join(output,'article-preview.png')});
 if(live){storage.senseEnabled=true;await page.evaluate(()=>{for(const listener of window.__previewTest.listeners)listener({senseEnabled:{newValue:true}},'local');});
  const start=Date.now();while(Date.now()-start<240000){await page.waitForTimeout(500);const state=await page.evaluate(()=>window.__readingProgressiveGloss.status());if(wire>=12&&!active)break;if(state.used>=24&&!state.inFlight)break;}
  // Pause the scheduler without revoking its grant or restoring corrected notes.
  await page.evaluate(()=>{Object.defineProperty(document,'hidden',{configurable:true,get:()=>true});document.dispatchEvent(new Event('visibilitychange'));});await page.waitForTimeout(500);
 }
 const final=await page.evaluate(()=>({contexts:window.__readingAutoGloss.candidates().map(candidate=>({id:candidate.id,context:window.__readingAutoGloss.context(candidate.id)})),rows:window.__previewTest.snapshot(),events:window.__previewTest.events,status:window.__readingProgressiveGloss.status(),text:(()=>{const clone=document.body.cloneNode(true);clone.querySelectorAll('script,style,[data-local-gloss],#local-gloss-host').forEach(el=>el.remove());return clone.textContent;})(),math:document.querySelectorAll('math').length,links:[...document.querySelectorAll('a')].map(a=>[a.textContent.replace(/\s+/g,' '),a.getAttribute('href')])}));
 assert.equal(final.text,original.text,'original article text must survive preview and correction');assert.equal(final.math,original.math);
 await page.screenshot({path:path.join(output,'article-corrected.png')});
 await page.setViewportSize({width:390,height:844});await page.waitForTimeout(500);const width=await page.evaluate(()=>({viewport:innerWidth,scroll:document.documentElement.scrollWidth}));await page.screenshot({path:path.join(output,'article-mobile.png')});
 const regression=[];
 if(live){for(const [text,context] of [
 ['mass','Black holes are classified according to their mass.'],['suspect','Cosmologists suspect a fourth type of black hole.'],['ligature','The symbol is a ligature of the Latin script.'],['denomination','It is a Christian denomination in the United States.'],['programming','Object-oriented programming is a computer programming paradigm.'],
 ['mass','The priest celebrated Mass in the church.'],['suspect','The police questioned the suspect after the robbery.'],['denomination','The bank issued notes in a denomination of twenty dollars.'],['programming','The channel changed its television programming for the weekend.'],['ligature','The surgeon tied a ligature around the bleeding vessel.']]){
  if(wire>=24)break;const targetStart=context.toLowerCase().indexOf(text.toLowerCase()),surface=context.slice(targetStart,targetStart+text.length),input={type:'translate',mode:'context',text:surface,context,targetStart,targetEnd:targetStart+surface.length};
  regression.push({input,response:await send(input,{})});console.log('regression',text,regression.at(-1).response.sense?.status,regression.at(-1).response.sense?.gloss);
 }}
 const hashes=sourceHashes;
 await fs.writeFile(path.join(output,'receipt.json'),JSON.stringify({scope:'Actual arXiv HTML snapshot at original URL, actual UI sources and real background in Node VM; isolated Chromium; not native extension transport or user Chrome. Optional real Qwen; no semantic scoring by script.',url,title:original.title,rawHash:createHash('sha256').update(raw).digest('hex'),live,hashes,wire,preview,final,width,requests,regression,modelLog,baselineMobile},null,2));
 console.log(JSON.stringify({output,title:original.title,preview:preview.length,context:final.rows.filter(r=>r.state==='context').length,wire,regression:regression.length,width}));
}finally{await context.close();await browser.close();}
