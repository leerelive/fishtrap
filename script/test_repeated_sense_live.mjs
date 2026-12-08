#!/usr/bin/env node
// Explicit two-POST actual-Qwen probe. The controlled ignore list isolates two
// positions; it is not a natural word-selection or personal-vocabulary study.
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,readFile,writeFile,rm} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import path from 'node:path';
import os from 'node:os';
import {chromium} from 'playwright';
import {project,launchOptions,startFixtureServer} from './test_context_ui.mjs';
const args=process.argv.slice(2),option=(name,fallback)=>{const i=args.indexOf(name);return i<0?fallback:args[i+1];};
assert.ok(args.includes('--run-live'),'Requires --run-live: at most two real model POSTs');
const label=option('--label','');assert.match(label,/^[a-z0-9][a-z0-9.-]{0,80}$/);assert.ok(!label.includes('..'));
const extensionRoot=path.resolve(option('--extension-root',(process.env.READING_GLOSS_INSTALL_DIR||new URL('../extension',import.meta.url).pathname)));
const output=path.join(project,'logs','repeated-sense-live',label);
await mkdir(path.dirname(output),{recursive:true});await mkdir(output);
const manifest=JSON.parse(await readFile(path.join(extensionRoot,'manifest.json'),'utf8'));
assert.equal(manifest.version,'0.7.0');
const fixture=await startFixtureServer(),profile=await mkdtemp(path.join(os.tmpdir(),'repeated-sense-live-'));
const sentence='We rested on the bank of the river, then went to the bank to deposit cash.';
let browser,worker;
const receipt={at:new Date().toISOString(),scope:'Actual installed extension, isolated Chromium, two-position constructed sentence, controlled ignore list and needs_help seed; not natural selection quality. Root directly judges meaning after reading raw results.',sentence,checks:[],errors:[],sourceHashes:{}};
for(const file of ['background.js','auto-gloss.js','progressive-gloss.js'])receipt.sourceHashes[file]=createHash('sha256').update(await readFile(path.join(extensionRoot,file))).digest('hex');
try{
 browser=await chromium.launchPersistentContext(profile,{...launchOptions,viewport:{width:1280,height:900},args:[`--disable-extensions-except=${extensionRoot}`,`--load-extension=${extensionRoot}`]});
 worker=browser.serviceWorkers()[0]||await browser.waitForEvent('serviceworker');const id=new URL(worker.url()).host;
 assert.equal(id,'lfdjklghmfnpoahophiboajlfcpiiife');
 await worker.evaluate(async origin=>{
  await Store.set({glossEnabled:true,autoContext:false,pageTranslationEnabled:false,senseEnabled:false,readingLevel:'cet4',glossDensity:'normal',
   wordsKnown:['rest','rested','river','deposit','cash','went','go','then','the','we','on','of','to'],
   wordsHelp:{schemaVersion:1,events:[{id:'isolated-repetition-probe',label:'needs_help',source:'unannotated_double_click',word:'bank',lemma:'bank',origin,at:Date.now(),frequencyRank:null,tagMask:0}]}});
  const native=fetch.bind(globalThis);globalThis.__repeatedLive={attempts:0,calls:[]};
  globalThis.fetch=async(input,options)=>{
   const url=String(input);if(!url.endsWith('/api/chat')||options?.method!=='POST')return native(input,options);
   if(++__repeatedLive.attempts>2)throw Error('Two-model-POST hard budget exceeded');
   if(new URL(url).protocol!=='https:')throw Error('Live model probe requires HTTPS');
   const row={path:new URL(url).pathname,body:JSON.parse(options.body),startedAt:Date.now()};__repeatedLive.calls.push(row);
   const response=await native(input,options);row.status=response.status;
   try{row.response=await response.clone().json();}catch{row.parseFailure=true;}
   row.elapsedMs=Date.now()-row.startedAt;return response;
  };
 },fixture.origin);
 const control=await browser.newPage();await control.goto(`chrome-extension://${id}/pdf.html`);
 const page=await browser.newPage();page.on('pageerror',e=>receipt.errors.push(e.message));
 await page.route(fixture.origin+'/repeated-sense',route=>route.fulfill({status:200,contentType:'text/html',body:`<!doctype html><meta charset="utf-8"><style>body{font:22px/2 sans-serif;padding:32px}</style><p>${sentence}</p>`}));
 await page.goto(fixture.origin+'/repeated-sense');
 await page.waitForSelector('[data-reading-word="bank"]');
 assert.equal(await page.locator('[data-reading-word="bank"]').count(),1);
 assert.equal(await worker.evaluate(()=>__repeatedLive.attempts),0);receipt.checks.push('nearby same-lemma dictionary notes suppressed; zero automatic model POSTs while inline off');
 await control.evaluate(origin=>Store.set({senseEnabled:true,senseAllowedSites:[origin]}),fixture.origin);
 await page.waitForFunction(()=>document.querySelectorAll('[data-reading-word="bank"]').length===2,{},{timeout:15000});
 await page.waitForFunction(()=>[...document.querySelectorAll('[data-reading-word="bank"]')].every(e=>e.dataset.readingSense==='context'),{},{timeout:60000});
 receipt.annotations=await page.locator('[data-reading-word="bank"]').evaluateAll(elements=>elements.map(e=>({surface:e.dataset.readingSurface,gloss:e.querySelector('[data-local-gloss]')?.textContent,title:e.title})));
 receipt.transport=await worker.evaluate(()=>__repeatedLive);
 receipt.positions=receipt.transport.calls.map(call=>({context:JSON.parse(call.body.messages.find(message=>message.role==='user').content)}));
 assert.equal(receipt.transport.attempts,2);assert.equal(receipt.transport.calls.length,2);
 assert.ok(receipt.transport.calls.every(c=>c.status===200));assert.equal(receipt.positions.length,2);
 assert.notEqual(receipt.positions[0].context.targetStart,receipt.positions[1].context.targetStart);
 assert.deepEqual(receipt.errors,[]);receipt.checks.push('two distinct original target offsets retain separate validated model results; no cross-position meaning reuse');
 await page.screenshot({path:path.join(output,'two-positions.png')});
 await control.evaluate(()=>Store.set({senseEnabled:false}));
 assert.equal((await worker.evaluate(()=>__repeatedLive.attempts)),2);
 receipt.success=true;
}catch(error){receipt.failure=error.stack||error.message;throw error;}
finally{
 if(worker&&!receipt.transport)try{receipt.transport=await worker.evaluate(()=>__repeatedLive);}catch{}
 receipt.finishedAt=new Date().toISOString();await writeFile(path.join(output,'receipt.json'),JSON.stringify(receipt,null,2)+'\n');
 await browser?.close();await fixture.close();await rm(profile,{recursive:true,force:true});
 console.log(JSON.stringify({output,success:receipt.success===true,annotations:receipt.annotations,attempts:receipt.transport?.attempts,failure:receipt.failure||null}));
}
