// Installed-path live smoke test: real Chrome runtime, actual bridge and Qwen.
// This does not assess semantic accuracy and never reads the frozen evaluation set.
import assert from 'node:assert/strict';
import { mkdtemp,rm,mkdir,writeFile,readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import os from 'node:os';import path from 'node:path';
import { chromium } from 'playwright';
import { project,launchOptions,startFixtureServer,selectText } from './test_context_ui.mjs';
const args=process.argv.slice(2),at=args.indexOf('--extension-root');
const extensionRoot=path.resolve(at>=0?args[at+1]:(process.env.READING_GLOSS_INSTALL_DIR||new URL('../extension',import.meta.url).pathname));
const expectedPromptVersion=(await readFile(path.join(extensionRoot,'background.js'),'utf8')).match(/^const PROMPT_VERSION\s*=\s*['"]([^'"]+)['"]/m)?.[1];assert.ok(expectedPromptVersion,'installed background must declare its prompt version');
const expectedId='lfdjklghmfnpoahophiboajlfcpiiife',profile=await mkdtemp(path.join(os.tmpdir(),'local-context-live-')),fixture=await startFixtureServer(),checks=[];
let context;
try{
 context=await chromium.launchPersistentContext(profile,{...launchOptions,viewport:{width:1280,height:960},args:[`--disable-extensions-except=${extensionRoot}`,`--load-extension=${extensionRoot}`]});
 const worker=context.serviceWorkers()[0]||await context.waitForEvent('serviceworker'),id=new URL(worker.url()).host;
 assert.equal(id,expectedId,'live runner requires the installed extension identity accepted by the loopback bridge');
 const control=await context.newPage();await control.goto(`chrome-extension://${id}/pdf.html`);
 const status=await control.evaluate(()=>chrome.runtime.sendMessage({type:'status'}));assert.equal(status.ok,true,status.error);assert.equal(status.model,'qwen3.5:9b');assert.equal(status.promptVersion,expectedPromptVersion);checks.push('installed identity and actual model status verified');
 const lookup=await control.evaluate(()=>chrome.runtime.sendMessage({type:'lookup',text:'policy'}));assert.equal(lookup.source,'dictionary');assert.ok(lookup.candidates.length>1);checks.push('real installed dictionary lookup exposes candidates');
 const page=await context.newPage();const errors=[];page.on('pageerror',error=>errors.push(error.message));
 await page.goto(fixture.origin+'/data/context-ui-fixtures/reader.html');await page.locator('#policy').evaluate(element=>element.textContent='The agent revised its search policy after the failed experiments.');await page.waitForSelector('#local-gloss-host',{state:'attached'});
 await selectText(page,'#policy','policy');await page.waitForFunction(()=>document.querySelector('#local-gloss-host').shadowRoot.querySelector('.dictionary-gloss')?.textContent.includes('政策'));
 await page.waitForFunction(()=>document.querySelector('#local-gloss-host').shadowRoot.querySelector('.sense-status')&&['resolved','uncertain'].includes(document.querySelector('#local-gloss-host').shadowRoot.querySelector('.sense-status').dataset.state),{},{timeout:90000});
 const actual=await page.evaluate(()=>{const root=document.querySelector('#local-gloss-host').shadowRoot;return {state:root.querySelector('.sense-status').dataset.state,dictionary:root.querySelector('.dictionary-gloss').textContent,gloss:root.querySelector('.sense-status').textContent,source:root.querySelector('.sense-source').textContent,evidence:root.querySelector('.sense-evidence blockquote').textContent,candidateCount:root.querySelectorAll('.dictionary-details li').length};});
 if(actual.state==='resolved')assert.match(actual.source,/Qwen|模型补充义/);else assert.ok(actual.source.trim());assert.ok(actual.gloss.trim()&&actual.candidateCount>1);checks.push('actual automatic request reaches a recorded terminal state beside dictionary reference; semantic accuracy not asserted');
 await mkdir(path.join(project,'logs'),{recursive:true});await page.screenshot({path:path.join(project,'logs/context-live-desktop.png')});await page.setViewportSize({width:390,height:844});await selectText(page,'#policy','policy');await page.waitForFunction(()=>document.querySelector('#local-gloss-host').shadowRoot.querySelector('.sense-status')&&['resolved','uncertain'].includes(document.querySelector('#local-gloss-host').shadowRoot.querySelector('.sense-status').dataset.state),{},{timeout:90000});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));await page.screenshot({path:path.join(project,'logs/context-live-mobile.png')});checks.push('live dictionary/sense card captured at desktop and mobile widths');
 assert.deepEqual(errors,[]);
 const receipt={time:new Date().toISOString(),sourceMode:'extension-live-model',scope:'Installed-path engineering smoke test with actual local bridge and Qwen; output is recorded for review, not a semantic-quality score',profile,sourcePath:extensionRoot,id,browserVersion:context.browser()?.version(),sourceHashes:Object.fromEntries(await Promise.all(['background.js','content.js'].map(async file=>[file,createHash('sha256').update(await readFile(path.join(extensionRoot,file))).digest('hex')]))),status,checks,actual,errors};
 await writeFile(path.join(project,'logs/context-live.json'),JSON.stringify(receipt,null,2)+'\n');console.log(JSON.stringify(receipt,null,2));
}finally{await context?.close();await fixture.close();await rm(profile,{recursive:true,force:true});}
