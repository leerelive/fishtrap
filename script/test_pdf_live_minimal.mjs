// One-page public-TLS PDF integration smoke, hard limit one model POST.
// Does not score content quality or connect a daily Chrome profile.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';
import {ensureFixtures} from './test_pdf_fixtures.mjs';
import {selectText} from './test_context_ui.mjs';
const project=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const args=process.argv.slice(2),arg=(name,fallback)=>{const i=args.indexOf(name);return i>=0?args[i+1]:fallback;};
if(!args.includes('--live-model'))throw Error('Explicit --live-model required');
const label=arg('--label','public-tls-060');if(!/^[a-z0-9-]+$/.test(label))throw Error('Invalid label');
const extensionRoot=path.resolve(arg('--extension-root',path.join(project,'extension')));
const output=path.join(project,`logs/pdf-live-minimal-${label}.json`);
try{await fs.access(output);throw Error('Receipt exists; choose a new label');}catch(e){if(e.code!=='ENOENT')throw e;}
const fixtures=await ensureFixtures(),profile=await fs.mkdtemp(path.join(os.tmpdir(),'reading-pdf-public-'));
const hashes=async()=>Object.fromEntries(await Promise.all(['background.js','content.js','pdf.js','manifest.json'].map(async n=>[n,crypto.createHash('sha256').update(await fs.readFile(path.join(extensionRoot,n))).digest('hex')])));
const before=await hashes();let context;
try{
 context=await chromium.launchPersistentContext(profile,{channel:'chromium',headless:true,viewport:{width:1280,height:960},args:[`--disable-extensions-except=${extensionRoot}`,`--load-extension=${extensionRoot}`]});
 const worker=context.serviceWorkers()[0]||await context.waitForEvent('serviceworker');const id=new URL(worker.url()).host;
 await worker.evaluate(async()=>{
  await Store.set({autoContext:false});
  globalThis.__pdfLiveProbe={posts:0,calls:[]};const nativeFetch=globalThis.fetch.bind(globalThis);
  globalThis.fetch=async(input,options={})=>{
   const url=new URL(String(input));
   if(url.pathname==='/api/chat'){
    if(url.protocol!=='https:'||url.hostname!==(process.env.READING_GATEWAY_IP||'203.0.113.10')||(url.port&&url.port!=='443'))throw Error('Unexpected public model endpoint');
    if(++globalThis.__pdfLiveProbe.posts>1)throw Error('One-model-POST test budget exceeded');
    const call={endpoint:url.origin,path:url.pathname,startedAt:Date.now()};globalThis.__pdfLiveProbe.calls.push(call);const r=await nativeFetch(input,options);call.status=r.status;call.elapsedMs=Date.now()-call.startedAt;return r;
   }
   return nativeFetch(input,options);
  };
 });
 const page=await context.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(`chrome-extension://${id}/pdf.html`);await page.locator('#file-input').setInputFiles(fixtures['replacement.pdf']);
 await page.waitForFunction(()=>document.querySelector('#text-layer').textContent.includes('A new document'));
 assert.equal((await page.locator('#page-total').innerText()).trim(),'1');assert.equal(await page.locator('#blocks [data-block-id]').count(),1);
 await selectText(page,'#text-layer','document');await page.waitForFunction(()=>document.querySelector('#local-gloss-host')?.shadowRoot?.textContent.includes('本地词典'));
 assert.equal(await worker.evaluate(()=>globalThis.__pdfLiveProbe.posts),0);
 await page.keyboard.press('Escape');await page.locator('#translate-page').click();
 await page.waitForFunction(()=>document.querySelector('.block-translation')?.dataset.state==='done',{},{timeout:90000});
 const values=await page.locator('#blocks [data-block-id]').evaluateAll(nodes=>nodes.map(n=>({source:n.querySelector('.block-source').textContent,translation:n.querySelector('.block-translation').textContent})));
 assert.ok(/[\u3400-\u9fff]/.test(values[0].translation));const transport=await worker.evaluate(()=>globalThis.__pdfLiveProbe);assert.equal(transport.posts,1);assert.equal(transport.calls[0].status,200);assert.deepEqual(errors,[]);assert.deepEqual(await hashes(),before);
 const receipt={scope:'One-page isolated real extension/PDF.js runtime, packaged dictionary and one actual public TLS+Bearer model POST; no semantic-quality score or performance comparison',sourceMode:'extension-real-public-tls-model',sourcePath:extensionRoot,sourceHashes:before,id,time:new Date().toISOString(),checks:['single-page PDF text layer and one block','trusted PDF dictionary card uses zero model POST','PDF page translation via actual public TLS transport','hard model POST budget=1','source hashes unchanged and no page errors'],transport,values};
 const config=JSON.parse(await fs.readFile(path.join(extensionRoot,'connection.local.json'),'utf8'));let raw=JSON.stringify(receipt,null,2);if(config.apiKey&&raw.includes(config.apiKey))throw Error('Secret found in receipt');await fs.mkdir(path.dirname(output),{recursive:true});await fs.writeFile(output,raw+'\n',{flag:'wx'});console.log(JSON.stringify({passed:true,output,modelPosts:transport.posts,keyOccurrences:0,sourceHashes:before}));
}finally{await context?.close();await fs.rm(profile,{recursive:true,force:true});}
