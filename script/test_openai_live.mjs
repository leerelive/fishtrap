// Live runner: the word-gloss model through a real provider connection, on real pages.
//   node script/test_openai_live.mjs <connection.json> <urls.json> <out.json> [--extension-root DIR]
// connection.json is {format,endpoint,model,apiKey} (never printed, never written to the output).
// Loads a temporary copy of the extension in an isolated profile; your own Chrome is not touched.
// It reports what the model returned for each marked word; judging the Chinese is a reading job, not this script's.
import {mkdtemp,rm,cp,readFile,writeFile} from 'node:fs/promises';
import os from 'node:os';import path from 'node:path';
import {chromium} from 'playwright';
const args=process.argv.slice(2),at=args.indexOf('--extension-root');
const source=path.resolve(at>=0?args[at+1]:new URL('../extension',import.meta.url).pathname);
const [connectionFile,urlsFile,outFile]=args;
// --in-place: load the directory as it is, with its own connection (a control run; a server that allow-lists the
// installed extension's origin rejects a temporary copy, whose extension id differs). connection.json may then be "-".
const inPlace=args.includes('--in-place');
const connection=inPlace?JSON.parse(await readFile(path.join(source,'connection.local.json'),'utf8')):JSON.parse(await readFile(connectionFile,'utf8')),urls=JSON.parse(await readFile(urlsFile,'utf8'));
const work=await mkdtemp(path.join(os.tmpdir(),'gloss-openai-live-')),extension=inPlace?source:path.join(work,'extension'),profile=path.join(work,'profile');
let manifest=JSON.parse(await readFile(path.join(source,'manifest.json'),'utf8'));
if(!inPlace){
 await cp(source,extension,{recursive:true,filter:name=>!/local-update\.json$/.test(name)});
 await writeFile(path.join(extension,'connection.local.json'),JSON.stringify({format:connection.format,endpoint:connection.endpoint,model:connection.model,apiKey:connection.apiKey}),{mode:0o600});
 manifest.host_permissions=[...new Set([...manifest.host_permissions,new URL(connection.endpoint).origin+'/*'])];
 await writeFile(path.join(extension,'manifest.json'),JSON.stringify(manifest));
}
const report={startedAt:new Date().toISOString(),version:manifest.version,format:connection.format||'ollama',model:connection.model||'(default)',host:new URL(connection.endpoint).host,pages:[]};
let context;
try{
 context=await chromium.launchPersistentContext(profile,{headless:false,viewport:{width:1280,height:900},args:['--headless=new',`--disable-extensions-except=${extension}`,`--load-extension=${extension}`]});
 const worker=context.serviceWorkers()[0]||await context.waitForEvent('serviceworker'),id=new URL(worker.url()).host;
 await worker.evaluate(()=>{const native=globalThis.fetch.bind(globalThis);globalThis.__posts=[];
  globalThis.fetch=async(input,options)=>{if(options?.method!=='POST')return native(input,options);const row={at:Date.now(),host:new URL(String(input)).host,bytes:options.body.length};globalThis.__posts.push(row);
   try{const response=await native(input,options);row.status=response.status;row.ms=Date.now()-row.at;return response;}catch(error){row.error=error.name;throw error;}};});
 const control=await context.newPage();await control.goto(`chrome-extension://${id}/popup.html`);
 const status=await control.evaluate(()=>chrome.runtime.sendMessage({type:'connection-test'}));
 report.connectionTest={ok:status.ok,error:status.error,format:status.format,model:status.model,keyConfigured:status.keyConfigured};
 await control.evaluate(()=>Store.set({glossEnabled:true,autoContext:true,readingLevel:'cet4',glossDensity:'normal',pageTranslationEnabled:false,cardEnabled:false}));
 const page=await context.newPage();
 for(const url of urls){
  const before=(await worker.evaluate(()=>globalThis.__posts.length));const row={url};report.pages.push(row);
  try{
   await page.goto(url,{waitUntil:'domcontentloaded',timeout:45000});
   await page.waitForSelector('[data-reading-word]',{timeout:30000});
   // Let the visible screen and the prefetch window settle: no new request for 6 s, 60 s at most.
   for(let quiet=0,last=-1,i=0;i<60&&quiet<6;i++){await page.waitForTimeout(1000);const now=await worker.evaluate(()=>globalThis.__posts.filter(p=>p.status||p.error).length);quiet=now===last?quiet+1:0;last=now;}
   row.words=await page.locator('[data-reading-word]').evaluateAll(nodes=>nodes.slice(0,60).map(el=>{const note=el.querySelector('[data-local-gloss]');const block=el.closest('p,li,h1,h2,h3,td,blockquote,div');
    const text=(block?.cloneNode(true)||el);text.querySelectorAll?.('[data-local-gloss]').forEach(n=>n.remove());const sentence=(text.textContent||'').replace(/\s+/g,' ');const i=sentence.indexOf(el.dataset.readingSurface||'');
    return {word:el.dataset.readingSurface,note:note?.textContent||'',data:Object.fromEntries(Object.entries({...el.dataset,...Object.fromEntries(Object.entries(note?.dataset||{}).map(([k,v])=>['note.'+k,v]))}).filter(([k])=>!/^reading(Word|Surface)$/.test(k))),context:sentence.slice(Math.max(0,i-70),i+90)};}));
   row.posts=(await worker.evaluate(()=>globalThis.__posts)).slice(before).map(({host,status,ms,bytes,error})=>({host,status,ms,bytes,error}));
  }catch(error){row.error=String(error.message||error).slice(0,300);}
  console.log(`${row.error?'FAIL':'ok  '} ${url} words=${row.words?.length||0} posts=${row.posts?.length||0} http=${[...new Set((row.posts||[]).map(p=>p.status||p.error))].join(',')}`);
 }
}finally{await context?.close().catch(()=>{});await rm(work,{recursive:true,force:true});}
if(connection.apiKey&&JSON.stringify(report).includes(connection.apiKey))throw new Error('refusing to write a report that contains the key');
await writeFile(outFile,JSON.stringify(report,null,1));
console.log('connection test:',JSON.stringify(report.connectionTest),'→',outFile);
