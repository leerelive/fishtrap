// Explicit live runner: isolated installed extension, actual loopback bridge/Qwen.
// One synthetic sentence only. No user Chrome/CDP and no frozen semantic evaluation data.
import assert from 'node:assert/strict';
import http from 'node:http';
import {mkdtemp,rm,mkdir,readFile,writeFile,access} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import os from 'node:os';import path from 'node:path';
import {chromium} from 'playwright';
import {project,launchOptions} from './test_context_ui.mjs';
const args=process.argv.slice(2),index=args.indexOf('--extension-root');
const extensionRoot=path.resolve(index>=0?args[index+1]:(process.env.READING_GLOSS_INSTALL_DIR||new URL('../extension',import.meta.url).pathname));
const value=(name,fallback)=>{const at=args.indexOf(name);return at<0?fallback:args[at+1];};
const expectedVersion=value('--expected-version','0.5.0'),label=value('--label','auto-gloss-live');assert.match(label,/^[a-z0-9][a-z0-9.-]{0,90}$/);assert.ok(!label.includes('..'));
const outputStem=path.join(project,'logs',label);
if(args.includes('--label')){try{await access(outputStem+'.json');throw Error('Labeled live receipt already exists; refusing to overwrite');}catch(error){if(error.code!=='ENOENT')throw error;}}
const sentence='The meticulous researcher checked every measurement before publishing the results.';
const html=`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Local reading live fixture</title><style>body{font:20px/2 system-ui;margin:32px;min-height:90vh}h1{font-size:26px}p{max-width:70ch}@media(max-width:480px){body{margin:18px}}</style><h1>Reading demonstration</h1><p id="sentence">${sentence}</p></html>`;
const server=http.createServer((req,res)=>{res.writeHead(req.url==='/favicon.ico'?204:200,{'Content-Type':'text/html; charset=utf-8'});res.end(req.url==='/favicon.ico'?'':html);});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const origin=`http://127.0.0.1:${server.address().port}`,profile=await mkdtemp(path.join(os.tmpdir(),'local-auto-gloss-live-')),checks=[],errors=[];let context;
const passed=name=>{checks.push(name);console.log('PASS '+name);};
try{
 const manifest=JSON.parse(await readFile(path.join(extensionRoot,'manifest.json'),'utf8'));assert.equal(manifest.version,expectedVersion,'live test requires the requested deployed extension version');
 context=await chromium.launchPersistentContext(profile,{...launchOptions,viewport:{width:1280,height:900},args:[`--disable-extensions-except=${extensionRoot}`,`--load-extension=${extensionRoot}`]});
 const worker=context.serviceWorkers()[0]||await context.waitForEvent('serviceworker'),id=new URL(worker.url()).host;assert.equal(id,'lfdjklghmfnpoahophiboajlfcpiiife');
 await worker.evaluate(()=>{
  const nativeFetch=globalThis.fetch.bind(globalThis);globalThis.__autoLivePosts=[];
  globalThis.fetch=(input,options)=>{if(String(input)==='http://127.0.0.1:18000/api/chat'){const payload=JSON.parse(options.body);globalThis.__autoLivePosts.push({model:payload.model,structured:!!payload.format,at:Date.now()});}return nativeFetch(input,options);};
 });
 const control=await context.newPage();await control.goto(`chrome-extension://${id}/pdf.html`);
 const status=await control.evaluate(()=>chrome.runtime.sendMessage({type:'status'}));assert.equal(status.ok,true,status.error);assert.equal(status.model,'qwen3.5:9b');
 await control.evaluate(()=>Store.set({glossEnabled:true,autoContext:true,readingLevel:'cet4',glossDensity:'normal',wordsKnown:[],pageTranslationEnabled:false}));
 passed('installed '+expectedVersion+' identity and actual qwen3.5:9b status verified');
 const page=await context.newPage();page.on('pageerror',error=>errors.push(error.message));await page.goto(origin);
 await page.waitForSelector('[data-reading-word="meticulous"]',{timeout:15000});await page.waitForTimeout(450);
 assert.equal(await page.locator('[data-reading-surface="checked"]').count(),0,'official basic root check must prevent misleading automatic checked note');
 const local=await control.evaluate(()=>chrome.runtime.sendMessage({type:'auto-gloss-lookup',words:['meticulous'],level:'cet4',maxResults:80}));assert.equal(local.ok,true);assert.equal(local.results[0].suggested,true);
 assert.equal((await worker.evaluate(()=>globalThis.__autoLivePosts)).length,0);
 const notes=await page.locator('[data-reading-word]').evaluateAll(words=>words.map(el=>({word:el.dataset.readingSurface,lemma:el.dataset.readingWord,note:el.querySelector('[data-local-gloss="auto-note"]')?.textContent,title:el.title})));
 if(Object.hasOwn(local.results[0],'displayGloss')){const meticulous=notes.find(note=>note.word==='meticulous');assert.equal(meticulous.note,local.results[0].displayGloss);assert.ok(meticulous.title.includes(local.results[0].translation));}
 passed('actual local dictionary automatically highlights meticulous with zero model POSTs');
 await mkdir(path.join(project,'logs'),{recursive:true});await page.screenshot({path:outputStem+'-desktop.png'});await page.setViewportSize({width:390,height:844});await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));await page.waitForTimeout(120);assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));assert.equal(await page.locator('h1').count(),1);await page.screenshot({path:outputStem+'-mobile.png'});await page.setViewportSize({width:1280,height:900});await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
 passed('live notes captured at desktop and 390px without horizontal overflow');
 const terminal=()=>page.waitForFunction(()=>['resolved','uncertain'].includes(document.querySelector('#local-gloss-host')?.shadowRoot?.querySelector('.sense-status')?.dataset.state),{},{timeout:90000});
 const output=()=>page.evaluate(()=>{const root=document.querySelector('#local-gloss-host').shadowRoot;return {state:root.querySelector('.sense-status').dataset.state,dictionary:root.querySelector('.dictionary-gloss').textContent,gloss:root.querySelector('.sense-status').textContent,source:root.querySelector('.sense-source').textContent,evidence:root.querySelector('.sense-evidence blockquote')?.textContent};});
 await page.locator('[data-reading-word="meticulous"]').click();await terminal();const automatic=await output();
 let posts=await worker.evaluate(()=>globalThis.__autoLivePosts);assert.equal(posts.length,1);assert.equal(posts[0].model,'qwen3.5:9b');assert.equal(posts[0].structured,true);
 passed('trusted automatic-note click performs exactly one actual structured sentence-sense generation');
 await page.screenshot({path:outputStem+'-sense.png'});
 await control.evaluate(()=>Store.set({autoContext:false}));await page.keyboard.press('Escape');await page.locator('[data-reading-word="meticulous"]').click();await page.waitForFunction(()=>document.querySelector('#local-gloss-host')?.shadowRoot?.querySelector('.sense-status')?.dataset.state==='idle');await page.waitForTimeout(450);
 assert.equal((await worker.evaluate(()=>globalThis.__autoLivePosts)).length,1);
 passed('autoContext false preserves dictionary card without automatic model generation on click');
 await page.locator('.sense-retry').click();await terminal();const manual=await output();posts=await worker.evaluate(()=>globalThis.__autoLivePosts);assert.equal(posts.length,2);assert.ok(posts.every(x=>x.model==='qwen3.5:9b'&&x.structured));
 passed('explicit manual sense adds exactly one actual Qwen generation with automatic sense disabled');
 const preferences=await control.evaluate(()=>Store.get(['pageTranslationEnabled','autoContext','glossEnabled']));assert.equal(preferences.pageTranslationEnabled,false);assert.deepEqual(errors,[]);
 passed('whole-page translation remains disabled and there are no uncaught page errors');
 const hashes=Object.fromEntries(await Promise.all(['manifest.json','auto-gloss.js','background.js','content.js','content.css','popup.js','popup.html'].map(async file=>[file,createHash('sha256').update(await readFile(path.join(extensionRoot,file))).digest('hex')])));
 const receipt={at:new Date().toISOString(),label,expectedVersion,scope:'Installed-path isolated Chromium with actual local dictionary, real fetch spy (no stub), real Qwen; one synthetic sentence, not a semantic accuracy estimate',id,sourcePath:extensionRoot,browser:context.browser()?.version(),hashes,sentence,status,preferences,notes,local,automatic,manual,posts,checks,errors};
 await writeFile(outputStem+'.json',JSON.stringify(receipt,null,2)+'\n');console.log(JSON.stringify({checks:checks.length,posts:posts.length,id,hashes,automatic,manual,errors},null,2));
}finally{await context?.close();await new Promise(resolve=>server.close(resolve));await rm(profile,{recursive:true,force:true});}
