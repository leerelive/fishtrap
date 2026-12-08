// One trusted double click, actual installed source, one public model POST budget.
import assert from 'node:assert/strict';
import { mkdtemp,rm,mkdir,readFile,writeFile,access } from 'node:fs/promises';
import path from 'node:path';import os from 'node:os';import {createHash} from 'node:crypto';
import {chromium} from 'playwright';
import {project,launchOptions,startFixtureServer} from './test_context_ui.mjs';
const args=process.argv.slice(2),option=(name,fallback)=>{const at=args.indexOf(name);return at<0?fallback:args[at+1];};
assert.ok(args.includes('--run-live'),'Explicit --run-live is required for one actual model POST');
const label=option('--label','');assert.match(label,/^[a-z0-9][a-z0-9.-]{0,80}$/);assert.ok(!label.includes('..'));
const extensionRoot=path.resolve(option('--extension-root',path.join(project,'extension'))),expected=option('--expected-version','0.6.1');
const output=path.join(project,'logs/help-feedback-live',label);await mkdir(path.dirname(output),{recursive:true});await mkdir(output,{recursive:false});
const manifest=JSON.parse(await readFile(path.join(extensionRoot,'manifest.json'),'utf8'));assert.equal(manifest.version,expected);
const fixture=await startFixtureServer(),profile=await mkdtemp(path.join(os.tmpdir(),'help-feedback-live-'));
const sentence='Her insurance policy covers damage caused by storms.',target='policy',targetStart=sentence.indexOf(target),checks=[],errors=[];
let browser,worker;const receipt={at:new Date().toISOString(),scope:'One isolated Chromium profile, actual extension, native public HTTPS transport, hard budget one POST; one lexical example, not personal difficulty or general model accuracy evaluation',label,extensionRoot,version:expected,input:{text:target,context:sentence,targetStart,targetEnd:targetStart+target.length},checks,errors,sourceHashes:{}};
for(const file of ['background.js','content.js','auto-gloss.js'])receipt.sourceHashes[file]=createHash('sha256').update(await readFile(path.join(extensionRoot,file))).digest('hex');
try{
 browser=await chromium.launchPersistentContext(profile,{...launchOptions,viewport:{width:1280,height:900},args:[`--disable-extensions-except=${extensionRoot}`,`--load-extension=${extensionRoot}`]});
 worker=browser.serviceWorkers()[0]||await browser.waitForEvent('serviceworker');const id=new URL(worker.url()).host;
 await worker.evaluate(async()=>{
  await Store.set({autoContext:true,glossEnabled:true,senseEnabled:false,pageTranslationEnabled:false,readingLevel:'cet4',wordsHelp:null,wordsKnown:[]});
  const native=fetch.bind(globalThis);globalThis.__helpLive={attempts:0,calls:[]};
  globalThis.fetch=async(input,options)=>{
   const url=String(input),model=url.endsWith('/api/chat')&&options?.method==='POST';
   if(!model)return native(input,options);
   globalThis.__helpLive.attempts++;
   if(globalThis.__helpLive.attempts>1)throw Error('One-model-POST budget exceeded');
   const endpoint=new URL(url);if(endpoint.protocol!=='https:')throw Error('Live feedback test requires public HTTPS transport');
   const start=performance.now(),row={endpoint:endpoint.origin,path:endpoint.pathname};globalThis.__helpLive.calls.push(row);
   const response=await native(input,options);row.status=response.status;
   try{const body=await response.clone().json();row.modelContent=body.message?.content||'';try{row.modelOutput=JSON.parse(row.modelContent);}catch(_){}row.metrics={promptTokens:body.prompt_eval_count,outputTokens:body.eval_count};}catch(_){}
   row.elapsedMs=performance.now()-start;return response;
  };
 });
 const control=await browser.newPage();await control.goto(`chrome-extension://${id}/pdf.html`);
 const page=await browser.newPage();page.on('pageerror',error=>errors.push(error.message));
 await page.route(fixture.origin+'/help-feedback-live',route=>route.fulfill({status:200,contentType:'text/html',body:`<!doctype html><meta charset="utf-8"><style>body{font:22px/2 sans-serif;padding:40px}</style><p>Her insurance <span id="target">policy</span> covers damage caused by storms.</p>`}));
 await page.goto(fixture.origin+'/help-feedback-live');await page.waitForSelector('#local-gloss-host',{state:'attached'});await page.waitForTimeout(650);
 assert.equal(await page.locator('#target [data-reading-word]').count(),0);assert.equal(await worker.evaluate(()=>__helpLive.attempts),0);checks.push('common policy baseline is unannotated and makes zero model POSTs');
 await page.locator('#target').dblclick();
 await page.waitForFunction(()=>document.querySelector('#local-gloss-host')?.shadowRoot?.querySelector('.help-feedback-undo'),{},{timeout:20000});
 await page.waitForFunction(()=>['resolved','uncertain','error'].includes(document.querySelector('#local-gloss-host')?.shadowRoot?.querySelector('.sense-status')?.dataset.state),{},{timeout:25000});
 receipt.card=await page.evaluate(()=>{const root=document.querySelector('#local-gloss-host').shadowRoot;return {dictionary:root.querySelector('.dictionary-gloss')?.textContent,gloss:root.querySelector('.sense-status')?.textContent,status:root.querySelector('.sense-status')?.dataset.state,evidence:root.querySelector('.sense-evidence blockquote')?.textContent,feedback:root.querySelector('.help-feedback')?.textContent};});
 const feedback=await control.evaluate(async()=> (await Store.get('wordsHelp')).wordsHelp);
 assert.equal(feedback.events.length,1);assert.equal(feedback.events[0].word,target);assert.equal(feedback.events[0].label,'needs_help');assert.equal(receipt.card.status,'resolved');checks.push('trusted double click persists one needs_help event and presents an actual resolved contextual sense');
 await page.screenshot({path:path.join(output,'context-1280.png')});
 await page.locator('.help-feedback-undo').click();assert.equal((await control.evaluate(async()=> (await Store.get('wordsHelp')).wordsHelp)).events.length,0);checks.push('single undo removes the new personal feedback');
 receipt.transport=await worker.evaluate(()=>__helpLive);assert.equal(receipt.transport.attempts,1);assert.equal(receipt.transport.calls.length,1);assert.equal(receipt.transport.calls[0].status,200);assert.deepEqual(errors,[]);checks.push('mouseup and dblclick share one model request; one actual public HTTPS POST total');
 receipt.success=true;
}catch(error){receipt.failure=error.message;throw error;}
finally{
 if(worker&&!receipt.transport){try{receipt.transport=await worker.evaluate(()=>__helpLive);}catch(_){}}
 receipt.finishedAt=new Date().toISOString();await writeFile(path.join(output,'receipt.json'),JSON.stringify(receipt,null,2)+'\n');await browser?.close();await fixture.close();await rm(profile,{recursive:true,force:true});console.log(JSON.stringify({output,success:receipt.success===true,checks:checks.length,failure:receipt.failure||null}));
}
