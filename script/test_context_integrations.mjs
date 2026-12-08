// Real isolated extension runtime and real bundled dictionary; Ollama generation is mocked.
// No semantic model-quality claim and no access to a user's running Chrome profile.
import assert from 'node:assert/strict';
import { mkdtemp, rm, mkdir, writeFile, readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { chromium } from 'playwright';
import { ensureFixtures } from './test_pdf_fixtures.mjs';
import { project,launchOptions,startFixtureServer,selectText } from './test_context_ui.mjs';
const fixture=await startFixtureServer(),profile=await mkdtemp(path.join(os.tmpdir(),'local-context-integration-')),extensionRoot=path.join(project,'extension');
let context;const checks=[],errors=[];
const passed=name=>{checks.push(name);console.log('PASS '+name);};
try{
 context=await chromium.launchPersistentContext(profile,{...launchOptions,viewport:{width:1280,height:960},args:[`--disable-extensions-except=${extensionRoot}`,`--load-extension=${extensionRoot}`]});
 const worker=context.serviceWorkers()[0]||await context.waitForEvent('serviceworker');const id=new URL(worker.url()).host;
 await worker.evaluate(async()=>{
  await Store.set({senseAllSites:false});await saveStoredConnection({endpoint:'https://model.example.invalid',apiKey:'synthetic-integration-only'});
  const nativeFetch=globalThis.fetch.bind(globalThis);
  globalThis.__integrationModel={requests:[],hold:false,pending:[]};
  globalThis.fetch=async(input,options)=>{
   const url=String(input);
   if(url.endsWith('/connection.local.json'))return new Response('{}',{status:404});
   if(url==='https://model.example.invalid/api/tags')return new Response(JSON.stringify({models:[{name:'qwen3.5:9b'}]}),{status:200});
   if(url!=='https://model.example.invalid/api/chat')return nativeFetch(input,options);
   const payload=JSON.parse(options.body);globalThis.__integrationModel.requests.push(payload);
   let content='模型传输模拟译文';
   if(payload.format){
    const request=JSON.parse(payload.messages[1].content),candidate=request.candidates.find(item=>item.gloss.length<=24&&!/[;；/／、\n]|\.\.\./.test(item.gloss));
    if(!candidate)throw Error('No structurally valid fixture candidate');
    content=JSON.stringify({sentenceTranslation:'模拟整句译文',status:'resolved',lemma:candidate.lemma,phrase:request.context.slice(request.targetStart,request.targetEnd),pos:candidate.pos||'n',gloss:candidate.gloss,candidateId:candidate.id,evidence:request.context,meaningSource:'dictionary'});
   }
   const reply=()=>new Response(JSON.stringify({message:{content},done_reason:'stop'}),{status:200,headers:{'Content-Type':'application/json'}});
   if(globalThis.__integrationModel.hold)return new Promise(resolve=>globalThis.__integrationModel.pending.push(()=>resolve(reply())));
   return reply();
  };
 });
 const waitModelPending=async()=>{const until=Date.now()+10000;while(Date.now()<until){if(await worker.evaluate(()=>globalThis.__integrationModel.pending.length>0))return;await new Promise(resolve=>setTimeout(resolve,20));}throw Error('mocked model pending timeout');};
 const page=await context.newPage();page.on('pageerror',error=>errors.push(error.message));
 const control=await context.newPage();await control.goto(`chrome-extension://${id}/pdf.html`);
 const lookup=await control.evaluate(()=>chrome.runtime.sendMessage({type:'lookup',text:'policy'}));
 assert.equal(lookup.ok,true);assert.equal(lookup.source,'dictionary');assert.ok(lookup.lookup.candidates.length>=2);assert.equal(await worker.evaluate(()=>globalThis.__integrationModel.requests.length),0);passed('real extension lookup returns detailed dictionary without any model request');
 await page.goto(fixture.origin+'/data/context-ui-fixtures/reader.html');await page.waitForSelector('#local-gloss-host',{state:'attached'});
 // Automatic local annotations may split text nodes during the initial scan.
 // This legacy selection suite starts after that scan; initial-drag races are
 // checked separately by the auto-gloss suite.
 await page.locator('[data-reading-word]').first().waitFor({state:'attached',timeout:20000}).catch(()=>{}); // cold start takes seconds on slow machines
 await page.waitForTimeout(650);
 assert.ok(await page.locator('[data-reading-word]').count()>0,'actual dictionary should annotate at least one fixture word');
 assert.equal(await worker.evaluate(()=>globalThis.__integrationModel.requests.length),0);
 passed('default automatic notes use real bundled dictionary through extension runtime with zero model requests');
 await mkdir(path.join(project,'logs'),{recursive:true});
 await page.screenshot({path:path.join(project,'logs/auto-gloss-real-dictionary-desktop.png')});
 await page.setViewportSize({width:390,height:844});
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
 await page.screenshot({path:path.join(project,'logs/auto-gloss-real-dictionary-mobile.png')});
 await page.setViewportSize({width:1280,height:960});
 passed('real dictionary automatic note page fits a 390px mobile viewport');
 await selectText(page,'#policy','policy');
 await page.waitForFunction(()=>document.querySelector('#local-gloss-host').shadowRoot.querySelector('.sense-status')?.dataset.state==='resolved');
 const displayed=await page.evaluate(()=>{const root=document.querySelector('#local-gloss-host').shadowRoot;return {dictionary:root.querySelector('.dictionary-gloss').textContent,source:root.querySelector('.sense-source').textContent,candidates:root.querySelectorAll('.dictionary-details li').length,evidence:root.querySelector('.sense-evidence blockquote').textContent};});
 assert.match(displayed.dictionary,/政策|方针|策略|保险单/);assert.match(displayed.source,/词典匹配.*模型/);assert.ok(displayed.candidates>=2);assert.ok(displayed.evidence.includes('policy'));passed('actual content/background contract presents dictionary and validated structured sentence sense together');
 const payload=await worker.evaluate(()=>globalThis.__integrationModel.requests.at(-1));assert.equal(payload.think,false);assert.equal(payload.stream,false);assert.equal(payload.options.num_ctx,8192);assert.equal(payload.format.type,'object');assert.ok(payload.format.required.includes('sentenceTranslation'));assert.equal(payload.options.num_predict,768);passed('real background constructs constrained schema and disabled thinking for mocked Ollama');
 await page.screenshot({path:path.join(project,'logs/context-real-runtime-mock-model.png')});
 const before=await worker.evaluate(()=>globalThis.__integrationModel.requests.length);await selectText(page,'#policy','policy');await page.waitForFunction(()=>document.querySelector('#local-gloss-host').shadowRoot.querySelector('.sense-status')?.dataset.state==='resolved');assert.equal(await worker.evaluate(()=>globalThis.__integrationModel.requests.length),before);passed('same exact sentence selection reuses real background cache');
 await page.locator('.selection-card .sense-retry').click();await page.waitForFunction(()=>document.querySelector('#local-gloss-host').shadowRoot.querySelector('.sense-status')?.dataset.state==='resolved');assert.equal(await worker.evaluate(()=>globalThis.__integrationModel.requests.length),before+1);passed('trusted manual recompute bypasses a real background cached sense');
 await selectText(page,'#repeat','policy',1);await page.waitForFunction(()=>document.querySelector('#local-gloss-host').shadowRoot.querySelector('.sense-status')?.dataset.state==='resolved');
 const repeated=await worker.evaluate(()=>JSON.parse(globalThis.__integrationModel.requests.at(-1).messages[1].content));assert.equal(repeated.targetStart,repeated.context.lastIndexOf('policy'));assert.equal(repeated.context.slice(repeated.targetStart,repeated.targetEnd),'policy');passed('real runtime preserves the second repeated target occurrence');
 const popup=await context.newPage();await popup.goto(`chrome-extension://${id}/popup.html`);await popup.waitForFunction(()=>!document.querySelector('#auto-context').disabled);assert.equal(await popup.locator('#auto-context').isChecked(),true);await popup.locator('#auto-context').uncheck();await popup.waitForFunction(()=>!document.querySelector('#auto-context').disabled);await selectText(page,'#inline','policy');await page.waitForFunction(()=>document.querySelector('#local-gloss-host').shadowRoot.querySelector('.sense-status')?.dataset.state==='idle');const disabled=await worker.evaluate(()=>globalThis.__integrationModel.requests.length);await page.waitForTimeout(330);assert.equal(await worker.evaluate(()=>globalThis.__integrationModel.requests.length),disabled);passed('trusted actual popup setting updates Chrome storage and disables content automatic inference');
 await page.locator('.selection-card .sense-retry').click();await page.waitForFunction(()=>document.querySelector('#local-gloss-host').shadowRoot.querySelector('.sense-status')?.dataset.state==='resolved');
 const inline=await worker.evaluate(()=>JSON.parse(globalThis.__integrationModel.requests.at(-1).messages[1].content));assert.equal(inline.context.slice(inline.targetStart,inline.targetEnd),'policy');assert.ok(inline.context.includes('😀'));passed('actual runtime manual override and cross-inline UTF16 offsets agree with backend validation');
 await control.evaluate(()=>Store.set({autoContext:true}));const beforeOov=await worker.evaluate(()=>globalThis.__integrationModel.requests.length);await selectText(page,'#oov','zzqvblorp');await page.waitForFunction(()=>document.querySelector('#local-gloss-host').shadowRoot.querySelector('.sense-status')?.dataset.state==='uncertain');assert.equal(await worker.evaluate(()=>globalThis.__integrationModel.requests.length),beforeOov);passed('unknown word without definition is uncertain without invoking the model');
 const pdfFiles=await ensureFixtures();
 await control.locator('#file-input').setInputFiles(pdfFiles['reading-three-pages.pdf']);
 await control.waitForFunction(()=>document.querySelector('#text-layer').textContent.includes('policy'));
 await selectText(control,'#text-layer','policy');
 await control.waitForFunction(()=>document.querySelector('#local-gloss-host').shadowRoot.querySelector('.sense-status')?.dataset.state==='resolved');
 const pdfTarget=await worker.evaluate(()=>JSON.parse(globalThis.__integrationModel.requests.at(-1).messages[1].content));
 assert.equal(pdfTarget.context.slice(pdfTarget.targetStart,pdfTarget.targetEnd),'policy');
 assert.match(await control.evaluate(()=>document.querySelector('#local-gloss-host').shadowRoot.querySelector('.sense-source').textContent),/词典匹配/);
 passed('actual PDF text layer selection maps into the structured sense contract');
 await worker.evaluate(()=>globalThis.__integrationModel.hold=true);
 await selectText(control,'#text-layer','hypotheses');await waitModelPending();
 await control.locator('#next-page').click();await control.waitForFunction(()=>document.querySelector('#text-layer').textContent.includes('The second page'));
 await worker.evaluate(()=>globalThis.__integrationModel.pending.splice(0).forEach(done=>done()));await control.waitForTimeout(30);
 assert.equal(await control.evaluate(()=>document.querySelector('#local-gloss-host').shadowRoot.querySelectorAll('.selection-card').length),0);
 passed('PDF page change prevents an actual runtime pending word sense from reappearing');
 await selectText(control,'#text-layer','cancellation');await waitModelPending();
 await control.locator('#file-input').setInputFiles(pdfFiles['replacement.pdf']);await control.waitForFunction(()=>document.querySelector('#text-layer').textContent.includes('A new document'));
 await worker.evaluate(()=>globalThis.__integrationModel.pending.splice(0).forEach(done=>done()));await control.waitForTimeout(30);
 assert.equal(await control.evaluate(()=>document.querySelector('#local-gloss-host').shadowRoot.querySelectorAll('.selection-card').length),0);
 passed('PDF file replacement invalidates actual runtime pending word sense');
 await worker.evaluate(()=>globalThis.__integrationModel.hold=false);
 await control.evaluate(()=>Store.set({autoContext:false}));
 // Opt-in is independently enforced by real popup storage and content commands.
 await page.keyboard.press('Escape');await page.bringToFront();
 const tabId=await control.evaluate(async()=>{const [tab]=await chrome.tabs.query({active:true,currentWindow:true});return tab.id;});
 const pageCommand=()=>control.evaluate(tabId=>chrome.tabs.sendMessage(tabId,{type:'page-translate'}),tabId);
 assert.equal(await popup.locator('#page-translation-enabled').isChecked(),false);assert.equal(await popup.locator('#translate').isDisabled(),true);
 const beforePage=await worker.evaluate(()=>globalThis.__integrationModel.requests.length);assert.equal((await pageCommand()).ok,false);assert.equal(await worker.evaluate(()=>globalThis.__integrationModel.requests.length),beforePage);passed('actual default-off popup and direct content command do not generate page requests');
 await popup.locator('#page-translation-enabled').check();await popup.waitForFunction(()=>!document.querySelector('#page-translation-enabled').disabled);assert.equal((await pageCommand()).ok,true);await page.waitForFunction(()=>document.querySelectorAll('[data-local-gloss="translation"]').length>0);await page.waitForFunction(()=>document.querySelector('#local-gloss-host').shadowRoot.textContent.includes('已完成：'));passed('actual popup opt-in enables page translation through real storage and message routing');
 await popup.locator('#page-translation-enabled').uncheck();await page.waitForFunction(()=>document.querySelectorAll('[data-local-gloss="translation"]').length===0);const afterOff=await worker.evaluate(()=>globalThis.__integrationModel.requests.length);assert.equal((await pageCommand()).ok,false);assert.equal(await worker.evaluate(()=>globalThis.__integrationModel.requests.length),afterOff);passed('actual popup off clears page output and blocks direct content requests');
 await page.evaluate(()=>{for(let index=0;index<4;index++){const node=document.createElement('p');node.textContent='New pending paragraph number '+index+' remains queued for cancellation.';document.body.appendChild(node);}});
 await worker.evaluate(()=>globalThis.__integrationModel.hold=true);await popup.locator('#page-translation-enabled').check();await popup.waitForFunction(()=>!document.querySelector('#page-translation-enabled').disabled);await pageCommand();await waitModelPending();await page.waitForTimeout(30);const countBeforeOff=await worker.evaluate(()=>globalThis.__integrationModel.requests.length);
 await popup.locator('#page-translation-enabled').uncheck();await page.waitForFunction(()=>document.querySelectorAll('[data-local-gloss="translation"]').length===0);await worker.evaluate(()=>globalThis.__integrationModel.pending.splice(0).forEach(done=>done()));await page.waitForTimeout(40);assert.equal(await worker.evaluate(()=>globalThis.__integrationModel.requests.length),countBeforeOff);assert.equal(await page.locator('[data-local-gloss="translation"]').count(),0);await worker.evaluate(()=>globalThis.__integrationModel.hold=false);passed('actual opt-out during in-flight page work discards responses and prevents remaining requests');
 const regression=await context.newPage();regression.on('pageerror',error=>errors.push(error.message));await regression.goto(fixture.origin+'/script/test_content_dom.html');
 await regression.waitForFunction(()=>['passed','failed'].includes(document.querySelector('#results')?.dataset.status));const prior=await regression.locator('#results').innerText();assert.equal(await regression.locator('#results').getAttribute('data-status'),'passed',prior);passed('prior whole-page/subtitle/current-caption/fullscreen/stale-selection DOM regression passes');
 // The PDF runner launches its own isolated browser, with mocked runtime explicitly recorded.
 const pdf=spawnSync(process.execPath,[path.join(project,'script/test_pdf_viewer.mjs')],{cwd:project,encoding:'utf8',timeout:150000,env:process.env});process.stdout.write(pdf.stdout||'');process.stderr.write(pdf.stderr||'');assert.equal(pdf.status,0,'PDF engineering regression failed');passed('PDF rendering, pagination, file replacement and cancellation regression passes');
 assert.deepEqual(errors,[]);passed('no uncaught extension/content integration errors');
 const receipt={time:new Date().toISOString(),sourceMode:'extension-real-runtime-mocked-ollama',scope:'Actual content script, Chrome runtime/storage, background routing and bundled dictionary; mocked model transport only, no semantic model evaluation',profile,sourcePath:extensionRoot,sourceHashes:Object.fromEntries(await Promise.all(['background.js','content.js','content.css','auto-gloss.js','manifest.json','pdf.js'].map(async file=>[file,createHash('sha256').update(await readFile(path.join(extensionRoot,file))).digest('hex')]))),id,browserVersion:context.browser()?.version(),checks,errors,priorDomOutput:prior,pdfReceipt:JSON.parse(await readFile(path.join(project,'logs/pdf-viewer-test.json'),'utf8'))};
 await mkdir(path.join(project,'logs'),{recursive:true});await writeFile(path.join(project,'logs/context-integrations-mock.json'),JSON.stringify(receipt,null,2)+'\n');console.log(JSON.stringify({passed:true,checks:checks.length,id,browserVersion:receipt.browserVersion}));
}catch(error){console.error(JSON.stringify({checks,errors,failure:error.message}));if(context){for(const p of context.pages()){console.error(await p.evaluate(()=>({url:location.href,state:document.querySelector('#local-gloss-host')?.shadowRoot?.querySelector('.sense-status')?.dataset.state,source:document.querySelector('#local-gloss-host')?.shadowRoot?.querySelector('.sense-source')?.textContent})).catch(()=>({})));}}throw error;}finally{await context?.close();await fixture.close();await rm(profile,{recursive:true,force:true});}
