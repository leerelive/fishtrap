// Capture local reflow of downloaded NASA article text. No model calls or user Chrome.
import assert from 'node:assert/strict';
import http from 'node:http';
import {readFile,writeFile,mkdir,mkdtemp,rm,access} from 'node:fs/promises';
import path from 'node:path';import os from 'node:os';import {createHash} from 'node:crypto';
import {chromium} from 'playwright';
import {launchOptions} from './test_context_ui.mjs';
const args=process.argv.slice(2),arg=(key,fallback)=>{const i=args.indexOf(key);return i<0?fallback:args[i+1];};
const inputRoot=path.resolve(arg('--input-root',new URL('../data/reading-quality-20261114',import.meta.url).pathname));
const extensionRoot=path.resolve(arg('--extension-root',(process.env.READING_GLOSS_INSTALL_DIR||new URL('../extension',import.meta.url).pathname)));
const tag=arg('--tag','baseline');assert.match(tag,/^[a-z0-9][a-z0-9-]{0,70}$/);
const output=path.join(inputRoot,tag);try{await access(output);throw new Error('Capture tag already exists; refusing to overwrite '+output);}catch(e){if(e.code!=='ENOENT')throw e;}
const definitions=[{id:'nasa-black-holes',url:'https://science.nasa.gov/universe/black-holes/types/'},{id:'nasa-climate-evidence',url:'https://science.nasa.gov/climate-change/evidence/'}];
const hash=value=>createHash('sha256').update(value).digest('hex');
const escape=value=>String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const profile=await mkdtemp(path.join(os.tmpdir(),'reading-article-capture-'));let context,server;
const documents=new Map(),errors=[];
try{
 const manifest=JSON.parse(await readFile(path.join(extensionRoot,'manifest.json'),'utf8'));
 if(tag==='baseline')assert.equal(manifest.version,'0.5.0');
 const sourceHashes=Object.fromEntries(await Promise.all(['manifest.json','auto-gloss.js','content.js','content.css','background.js'].map(async f=>[f,hash(await readFile(path.join(extensionRoot,f)))])));
 context=await chromium.launchPersistentContext(profile,{...launchOptions,viewport:{width:1280,height:1000},args:[`--disable-extensions-except=${extensionRoot}`,`--load-extension=${extensionRoot}`]});
 const worker=context.serviceWorkers()[0]||await context.waitForEvent('serviceworker'),id=new URL(worker.url()).host;
 await worker.evaluate(()=>{const native=globalThis.fetch.bind(globalThis);globalThis.__articleCalls={model:[],batch:0};globalThis.fetch=(input,options)=>{if(String(input)==='http://127.0.0.1:18000/api/chat')globalThis.__articleCalls.model.push({at:Date.now(),model:JSON.parse(options.body).model});return native(input,options);};});
 const control=await context.newPage();await control.goto(`chrome-extension://${id}/pdf.html`);
 await control.evaluate(()=>Store.set({glossEnabled:true,autoContext:false,readingLevel:'cet4',glossDensity:'normal',wordsKnown:[],pageTranslationEnabled:false}));
 for(const definition of definitions){
  const raw=await readFile(path.join(inputRoot,definition.id+'.html'));
  const extraction=await control.evaluate(raw=>{
   const doc=new DOMParser().parseFromString(raw,'text/html'),root=doc.querySelector('article')||doc.querySelector('main');if(!root)throw Error('No article/main root');
   const end=[...root.querySelectorAll('h2')].find(el=>el.textContent.trim()==='Discover More Topics From NASA');
   const seen=new Set(),blocks=[],excluded=[];
   for(const el of root.querySelectorAll('p,li,h2,h3')){
    if(el.closest('nav,footer,aside,header,[role="navigation"],.usa-article-scroll-wrapper,.usa-list__article-content,.hds-topic-card'))continue;
    if(end&&(el===end||end.compareDocumentPosition(el)&Node.DOCUMENT_POSITION_FOLLOWING))continue;
    if(el.tagName==='LI'&&el.querySelector('p,li,h2,h3'))continue;
    const originalText=el.textContent||'',text=originalText.replace(/\s+/g,' ').trim();if(!text||seen.has(text))continue;seen.add(text);
    const reason=/^\d+\.\s/.test(text)?'bibliography':/^Header image shows/.test(text)?'image-credit':el.className.includes('blockquote-credit')?'quotation-attribution':null;
    const record={sourceTag:el.tagName.toLowerCase(),sourceClass:el.className,text,originalText};
    if(reason)excluded.push({...record,reason});else blocks.push({...record,paragraphNumber:blocks.length+1});
   }
   return {title:root.querySelector('h1')?.textContent.trim()||doc.title,selector:root.tagName.toLowerCase(),blocks,excluded};
  },raw.toString('utf8'));
  assert.ok(extraction.blocks.length>=10,'unexpectedly short article extraction');
  const provenance={...definition,rawPath:path.join(inputRoot,definition.id+'.html'),rawSha256:hash(raw),rawBytes:raw.length,...extraction};
  const html=`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escape(extraction.title)}</title><style>body{font:19px/1.85 system-ui;margin:32px;color:#172b35}article{max-width:none}p{max-width:100ch}h2{margin-top:1.8em}header{font-size:14px;border-bottom:1px solid #ccd6dc}a{color:#245a89}@media(max-width:600px){body{margin:16px;font-size:18px}}</style><header><h1>${escape(extraction.title)}</h1><p>NASA 官方正文的本地重排；不代表原站完整布局。来源：<a href="${escape(definition.url)}">${escape(definition.url)}</a></p></header><article>${extraction.blocks.map(b=>`<${b.sourceTag==='li'?'p':b.sourceTag} data-article-block="${b.paragraphNumber}">${escape(b.text)}</${b.sourceTag==='li'?'p':b.sourceTag}>`).join('\n')}</article></html>`;
  documents.set('/'+definition.id,{html,provenance});
 }
 await mkdir(output,{recursive:false});
 server=http.createServer((req,res)=>{const doc=documents.get(new URL(req.url,'http://localhost').pathname);if(req.url==='/favicon.ico'){res.writeHead(204);res.end();return;}res.writeHead(doc?200:404,{'Content-Type':'text/html; charset=utf-8'});res.end(doc?.html||'not found');});await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const origin=`http://127.0.0.1:${server.address().port}`,summary=[];
 for(const [route,{html,provenance}] of documents){
  const page=await context.newPage();page.on('pageerror',e=>errors.push({article:provenance.id,message:e.message}));const loadStart=performance.now();await page.goto(origin+route);
  await page.waitForSelector('#local-gloss-host',{state:'attached'});
  await page.waitForSelector('[data-reading-word]',{state:'attached'});const loadToFirstAnnotationMs=performance.now()-loadStart;
  // A stable snapshot across six 250ms intervals allows bounded follow-up scans.
  let previous='',stable=0;for(let i=0;i<100&&stable<6;i++){await page.waitForTimeout(250);const current=await page.locator('[data-reading-word]').evaluateAll(words=>words.map(el=>el.dataset.readingWord+':'+el.textContent).join('|'));if(current===previous)stable++;else{previous=current;stable=0;}}
  assert.ok(stable>=6,'annotation snapshot did not settle');
  const loadToSettledSnapshotMs=performance.now()-loadStart;
  const captured=await page.evaluate(()=>{
   const paragraphs=[...document.querySelectorAll('[data-article-block]')].map(block=>{
    let source='',spans=[];const walker=document.createTreeWalker(block,NodeFilter.SHOW_TEXT);for(let node=walker.nextNode();node;node=walker.nextNode()){if(node.parentElement.closest('[data-local-gloss]'))continue;const start=source.length;source+=node.nodeValue;const word=node.parentElement.closest('[data-reading-word]');if(word&&word.firstChild===node)spans.push({word:word.dataset.readingSurface,lemma:word.dataset.readingWord,note:word.querySelector('[data-local-gloss="auto-note"]')?.textContent,title:word.dataset.readingExplanation,targetStart:start,targetEnd:source.length});}
    return {paragraphNumber:Number(block.dataset.articleBlock),source,annotations:spans.map(span=>({...span,context:source}))};
   });return {paragraphs,annotations:paragraphs.flatMap(p=>p.annotations.map(a=>({...a,paragraphNumber:p.paragraphNumber}))),bodyWidth:document.documentElement.scrollWidth,viewport:innerWidth};
  });
  assert.deepEqual(captured.paragraphs.map(p=>p.source),provenance.blocks.map(b=>b.text),'annotations must preserve every extracted source paragraph');
  assert.ok(captured.annotations.length>0);for(const a of captured.annotations)assert.equal(a.context.slice(a.targetStart,a.targetEnd),a.word);
  const stem=path.join(output,provenance.id);await page.screenshot({path:stem+'-desktop-first-screen.png'});await page.screenshot({path:stem+'-desktop.png',fullPage:true});await page.setViewportSize({width:390,height:844});await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));await page.waitForTimeout(120);assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));await page.screenshot({path:stem+'-mobile-first-screen.png'});await page.screenshot({path:stem+'-mobile.png',fullPage:true});
  const calls=await worker.evaluate(()=>globalThis.__articleCalls);assert.equal(calls.model.length,0,'article automatic annotation must not call a model');
  const receipt={at:new Date().toISOString(),tag,scope:'Real NASA article text parsed from downloaded HTML and locally reflowed; actual extension dictionary; no original-site layout claim and no semantic quality grading',extensionRoot,extensionVersion:manifest.version,id,sourceHashes,...provenance,...captured,loadToFirstAnnotationMs,loadToSettledSnapshotMs,timingScope:'Observed monotonic elapsed time starting immediately before goto; first annotation includes browser observation latency; settled snapshot includes at least six fixed 250ms stable-observation intervals and is not pure rendering time. Historical baseline did not measure either field.',screenshots:{desktop:{firstScreen:stem+'-desktop-first-screen.png',fullPage:stem+'-desktop.png'},mobile:{firstScreen:stem+'-mobile-first-screen.png',fullPage:stem+'-mobile.png'}},modelPosts:calls.model};
  await writeFile(stem+'.json',JSON.stringify(receipt,null,2)+'\n');await writeFile(stem+'-fixture.html',html);await writeFile(stem+'-source.txt',provenance.blocks.map(b=>`[${b.paragraphNumber}] ${b.text}`).join('\n\n')+'\n');
  await writeFile(stem+'-review-input.txt',`Source: ${provenance.url}\nRaw SHA256: ${provenance.rawSha256}\nScope: locally reflowed article text; annotations are ungraded actual outputs.\n\n`+captured.paragraphs.map(p=>`[${p.paragraphNumber}] ${p.source}\n`+p.annotations.map(a=>`  ${a.word} -> ${a.note} [${a.targetStart},${a.targetEnd}) lemma=${a.lemma}`).join('\n')).join('\n\n')+'\n');
  summary.push({id:provenance.id,paragraphs:captured.paragraphs.length,annotations:captured.annotations.length,rawSha256:provenance.rawSha256,result:stem+'.json'});console.log(JSON.stringify(summary.at(-1)));await page.close();
 }
 assert.deepEqual(errors,[]);await writeFile(path.join(output,'summary.json'),JSON.stringify({at:new Date().toISOString(),tag,extensionRoot,sourceHashes,summary,errors},null,2)+'\n');console.log('Saved '+output);
}finally{await context?.close();if(server)await new Promise(resolve=>server.close(resolve));await rm(profile,{recursive:true,force:true});}
