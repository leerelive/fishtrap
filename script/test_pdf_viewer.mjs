import assert from 'node:assert/strict';
import http from 'node:http';
import { readFile, mkdir, writeFile, mkdtemp, rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { selectText } from './test_context_ui.mjs';
import os from 'node:os';
import { ensureFixtures } from './test_pdf_fixtures.mjs';

const project=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const args=process.argv.slice(2),live=args.includes('--live-model');
const rootIndex=args.indexOf('--extension-root');
if(rootIndex>=0 && !args[rootIndex+1])throw new Error('--extension-root requires a path');
const extensionRoot=path.resolve(rootIndex>=0?args[rootIndex+1]:path.join(project,'extension'));
const sourceMode=live?'extension-live-model':'http-mocked-runtime';
const files=await ensureFixtures(),checks=[],errors=[],liveResults=[];
const profile=await mkdtemp(path.join(os.tmpdir(),'local-reading-pdf-test-'));
let context,browser,id=null,browserVersion='';
const launchOptions={channel:'chromium',headless:true,...(process.env.PDF_TEST_BROWSER?{executablePath:process.env.PDF_TEST_BROWSER}:{})};
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.json':'application/json','.wasm':'application/wasm','.pdf':'application/pdf'};
const server=http.createServer(async(req,res)=>{
 try{
  const pathname=decodeURIComponent(new URL(req.url,'http://localhost').pathname);
  const servingRoot=pathname.startsWith('/extension/')?extensionRoot:project;
  const filename=pathname.startsWith('/extension/')?path.resolve(extensionRoot,'.'+pathname.slice('/extension'.length)):path.resolve(project,'.'+pathname);
  if(!filename.startsWith(servingRoot+path.sep))throw Error('bad path');
  const data=await readFile(filename);res.writeHead(200,{'Content-Type':mime[path.extname(filename)]||'application/octet-stream'});res.end(data);
 }catch{res.writeHead(404);res.end('not found');}
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const origin=`http://127.0.0.1:${server.address().port}`;
try{
 if(live){
  context=await chromium.launchPersistentContext(profile,{...launchOptions,viewport:{width:1440,height:1000},args:[`--disable-extensions-except=${extensionRoot}`,`--load-extension=${extensionRoot}`]});
  browser=context.browser();
  const worker=context.serviceWorkers()[0]||await context.waitForEvent('serviceworker',{timeout:20000});
  id=new URL(worker.url()).host;
 }else{
  browser=await chromium.launch(launchOptions);
  context=await browser.newContext({viewport:{width:1440,height:1000}});
 }
 browserVersion=browser?.version()||'unknown';
 console.log(JSON.stringify({browserVersion,profile,sourcePath:extensionRoot,id,sourceMode}));
 const page=await context.newPage();
 page.on('pageerror',error=>{errors.push(error.message);console.error('PAGE ERROR',error.message);});
 page.on('console',message=>{if(message.type()==='error')console.error('PAGE CONSOLE',message.text());});
 if(!live)await page.addInitScript(()=>{
  const state=window.__mockPdf={hold:false,pending:[],calls:[]};
  const runtime={getURL:file=>location.origin+'/extension/'+file,lastError:null,onMessage:{addListener(){}},sendMessage(message,callback){
   state.calls.push(message);
   const response=message.type==='translate'?{ok:true,translation:'MOCK translation: '+message.text,source:'model',elapsedMs:25}:{ok:true,online:true,model:'qwen3.5:9b'};
   return new Promise(resolve=>{const done=()=>{callback?.(response);resolve(response);};if(state.hold&&message.type==='translate')state.pending.push(done);else setTimeout(done,5);});
  }};
  if(window.chrome)Object.defineProperty(window.chrome,'runtime',{configurable:true,value:runtime});
  else Object.defineProperty(window,'chrome',{configurable:true,value:{runtime}});
 });
 const passed=label=>{checks.push(label);console.log('PASS '+label);};
 const load=async name=>{
  await page.locator('#file-input').setInputFiles(files[name]);
  await page.waitForFunction(()=>document.querySelector('#page-total')?.textContent.trim()==='3'||document.querySelector('#page-total')?.textContent.trim()==='1');
  await page.waitForFunction(()=>document.querySelector('#text-layer')?.textContent.includes('The first page')||document.querySelector('#text-layer')?.textContent.includes('A new document'));
 };
 const translated=()=>page.locator('.block-translation').allTextContents();
 await page.goto(live?`chrome-extension://${id}/pdf.html`:origin+'/extension/pdf.html');
 await load('reading-three-pages.pdf');
 assert.equal((await page.locator('#page-total').innerText()).trim(),'3');passed('valid PDF file loads and exposes three pages');
 assert.match(await page.locator('#text-layer').innerText(),/The first page/);passed('PDF.js produces selectable text layer');
 assert.ok(await page.locator('#blocks [data-block-id]').count()>0);passed('text blocks are assembled');
 const painted=await page.locator('#pdf-canvas').evaluate(canvas=>{const ctx=canvas.getContext('2d'),data=ctx.getImageData(0,0,canvas.width,canvas.height).data;let dark=0;for(let i=0;i<data.length;i+=4)if(data[i+3]&&data[i]<200&&data[i+1]<200&&data[i+2]<200)dark++;return {dark,width:canvas.width,height:canvas.height};});
 assert.ok(painted.dark>50&&painted.width>0&&painted.height>0);passed('actual PDF canvas contains rendered glyph pixels');
 assert.equal(await page.evaluate(()=>window.__pdfXss),undefined);passed('HTML-shaped PDF source remains inert');
 if(live){
  await selectText(page,'#text-layer','policy');
  await page.waitForFunction(()=>document.querySelector('#local-gloss-host')?.shadowRoot?.textContent.includes('本地词典'));
  await mkdir(path.join(project,'logs'),{recursive:true});await page.screenshot({path:path.join(project,'logs/pdf-viewer-live-dictionary.png'),fullPage:true});
  passed('actual PDF selection resolves policy through packaged local dictionary');
  await page.evaluate(()=>{getSelection().removeAllRanges();document.body.dispatchEvent(new MouseEvent('mouseup',{bubbles:true}));});
 }
 await page.locator('#translate-page').click();
 await page.waitForFunction(()=>{const nodes=Array.from(document.querySelectorAll('.block-translation'));return nodes.length>0&&nodes.every(el=>el.dataset.state==='done');},{},{timeout:90000});
 if(live){
  await page.waitForFunction(()=>!document.querySelector('#cancel-translation')||document.querySelector('#cancel-translation').disabled,{},{timeout:90000});
  const values=await page.locator('#blocks [data-block-id]').evaluateAll(blocks=>blocks.map(block=>({source:block.querySelector('.block-source')?.textContent,translation:block.querySelector('.block-translation')?.textContent})));
  liveResults.push(...values);assert.ok(values.some(item=>/[\u4e00-\u9fff]/.test(item.translation||'')));
 }
 passed(live?'real extension runtime returns Qwen Chinese translations':'mock translation transport renders model text');
 await mkdir(path.join(project,'logs'),{recursive:true});
 await page.screenshot({path:path.join(project,live?'logs/pdf-viewer-live-translated.png':'logs/pdf-viewer-translated.png'),fullPage:true});
 await page.setViewportSize({width:390,height:844});
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'mobile body must not scroll horizontally; canvas may scroll locally');
 await page.screenshot({path:path.join(project,live?'logs/pdf-viewer-live-mobile.png':'logs/pdf-viewer-mobile.png'),fullPage:true});passed('390px mobile viewport keeps body within screen width');
 await page.setViewportSize({width:1440,height:1000});
 await page.locator('#clear-translations').click();
 assert.ok((await translated()).every(t=>!t.trim()||/^(尚未翻译|未翻译|待翻译|等待翻译|点击.*翻译|—)$/.test(t.trim())), 'clear must remove all model output');passed('clear removes all translations');
 const before=await page.locator('#pdf-canvas').evaluate(canvas=>canvas.width);
 await page.locator('#zoom-select').selectOption('1.5');
 await page.waitForFunction(width=>document.querySelector('#pdf-canvas').width>width,before);passed('zoom rerenders canvas at larger dimensions');
 if(!live){
 await page.evaluate(()=>{window.__mockPdf.hold=true;});await page.locator('#translate-page').click();
 await page.waitForFunction(()=>window.__mockPdf.pending.length>0);
 await page.locator('#cancel-translation').click();await page.evaluate(()=>{window.__mockPdf.pending.splice(0).forEach(done=>done());});await page.waitForTimeout(50);
 assert.ok((await translated()).every(t=>!t.includes('MOCK translation')));passed('cancel rejects pending response');
 await page.locator('#translate-page').click();await page.waitForFunction(()=>window.__mockPdf.pending.length>0);
 await page.locator('#next-page').click();await page.waitForFunction(()=>document.querySelector('#text-layer').textContent.includes('The second page'));
 await page.evaluate(()=>{window.__mockPdf.pending.splice(0).forEach(done=>done());});await page.waitForTimeout(50);
 assert.ok((await translated()).every(t=>!t.includes('MOCK translation')));passed('page switch rejects previous-page response');
 }else{
  await page.locator('#next-page').click();await page.waitForFunction(()=>document.querySelector('#text-layer').textContent.includes('The second page'));
 }
 await page.locator('#next-page').click();await page.waitForFunction(()=>document.querySelector('#page-number').value==='3'||document.querySelector('#page-number').textContent.trim()==='3');
 await page.waitForFunction(()=>/无.*文本|没有.*文本|扫描|OCR/.test(document.querySelector('#status').textContent+' '+document.querySelector('#empty-state').textContent));
 assert.equal(await page.locator('#blocks [data-block-id]').count(),0);passed('page without text reports OCR limitation without fabricating text');
 if(!live){
 await page.locator('#prev-page').click();await page.waitForFunction(()=>document.querySelector('#text-layer').textContent.includes('The second page'));
 await page.locator('#translate-page').click();await page.waitForFunction(()=>window.__mockPdf.pending.length>0);
 await load('replacement.pdf');await page.evaluate(()=>{window.__mockPdf.pending.splice(0).forEach(done=>done());});await page.waitForTimeout(50);
 assert.match(await page.locator('#document-name').innerText(),/replacement/);assert.ok((await translated()).every(t=>!t.includes('MOCK translation')));passed('file replacement rejects old-document response');
 }else{
  await load('replacement.pdf');passed('replacement PDF loads through actual extension runtime');
 }
 await page.locator('#file-input').setInputFiles(files['corrupt.pdf']);
 await page.waitForFunction(()=>/失败|无效|错误|无法|损坏/.test(document.querySelector('#status').textContent));passed('corrupt PDF reports an actionable failure');
 assert.equal(await page.evaluate(()=>window.__pdfXss),undefined);assert.deepEqual(errors,[]);passed('no injected HTML executes and no uncaught page errors');
 await page.locator('#file-input').setInputFiles(files['reading-three-pages.pdf']);await page.waitForFunction(()=>document.querySelector('#text-layer').textContent.includes('The first page'));
 await mkdir(path.join(project,'logs'),{recursive:true});await page.screenshot({path:path.join(project,live?'logs/pdf-viewer-live-test.png':'logs/pdf-viewer-test.png'),fullPage:true});
 const receipt=JSON.stringify({time:new Date().toISOString(),browserVersion,profile,sourcePath:extensionRoot,id,sourceMode,transport:live?'real chrome.runtime → local Qwen':'mock chrome.runtime',checks,errors,liveResults},null,2)+'\n';
 await writeFile(path.join(project,live?'logs/pdf-viewer-live-test.json':'logs/pdf-viewer-test.json'),receipt);
 await writeFile(path.join(project,`logs/pdf-viewer-${live?'live-':''}test-${browserVersion}.json`),receipt);
 console.log(JSON.stringify({ok:true,checks:checks.length,browserVersion,sourceMode,id}));
}catch(error){console.error(error);console.error(JSON.stringify({errors,checks}));if(context){for(const page of context.pages()){console.error(await page.locator('#status').textContent().catch(()=>''));}}process.exitCode=1;}
finally{await context?.close();await browser?.close();await new Promise(resolve=>server.close(resolve));await rm(profile,{recursive:true,force:true});}
