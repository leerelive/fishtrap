#!/usr/bin/env node
// Explicit live benchmark. Default --plan is offline: no browser or network.
// Uses only a disposable Chromium profile and the original Downloads extension.
// Never reads connection.local.json, fetch headers, bearer keys or a user's Chrome.
import assert from 'node:assert/strict';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import {readFile,writeFile,mkdir,mkdtemp,rm,access} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {chromium} from 'playwright';
import {project,launchOptions} from './test_context_ui.mjs';

const args=process.argv.slice(2);
const allowedFlags=new Set(['--plan','--run-live','--lifecycle-only','--label','--extension-root','--research-root','--baseline-root','--output-root','--expected-version','--timeout-ms','--max-posts']);
for(let i=0;i<args.length;i++){assert.ok(allowedFlags.has(args[i]),'Unknown CLI option');if(!['--plan','--run-live','--lifecycle-only'].includes(args[i])){assert.ok(args[i+1]&&!args[i+1].startsWith('--'),'Missing CLI option value');i++;}}
const value=(name,fallback)=>{const at=args.indexOf(name);return at<0?fallback:args[at+1];};
const label=value('--label','');assert.match(label,/^[a-z0-9][a-z0-9.-]{0,85}$/,'Use a new --label');assert.ok(!label.includes('..'));
assert.ok(!(args.includes('--plan')&&args.includes('--run-live')),'Select --plan OR --run-live');
const live=args.includes('--run-live');
const order=args.includes('--lifecycle-only')?[5]:[5,10,10,5];
const research=path.resolve(value('--research-root',path.resolve(project,'../../../..','research/en-gloss-ext-202611')));
const baseline=path.resolve(value('--baseline-root',path.join(research,'data/reading-quality-20261114/baseline')));
const outputRoot=path.resolve(value('--output-root',path.join(research,'data/progressive-20261114')));
const output=path.join(outputRoot,label);
const extensionRoot=path.resolve(value('--extension-root',(process.env.READING_GLOSS_INSTALL_DIR||new URL('../extension',import.meta.url).pathname)));
const expectedVersion=value('--expected-version','0.6.0');
const timeoutMs=Number(value('--timeout-ms','120000')),maxPosts=Number(value('--max-posts','16'));
assert.ok(Number.isInteger(timeoutMs)&&timeoutMs>=10000&&timeoutMs<=120000,'Run timeout must be 10–120 seconds');
assert.ok(Number.isInteger(maxPosts)&&maxPosts>=1&&maxPosts<=16,'Per-run hard wire budget must be 1–16');
const viewport={width:1280,height:900};
const challengeWords=Object.freeze(['reassessing','threshold','monster','continuum','definitive','dissipated','millennia','cryosphere','heat-trapping','sedimentary','tons','anthropogenic']);
const sha=value=>createHash('sha256').update(value).digest('hex');
const normalize=text=>text.replace(/\s+/g,' ').trim();
const escapeHTML=text=>text.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
const lexical=/[\p{L}\p{M}\p{N}\p{Pd}'’‘ʼ\uFF07\u00AD\u2212_\u200c\u200d]+/gu;
const sourceFiles=['manifest.json','background.js','auto-gloss.js','progressive-gloss.js','content.js','content.css','popup.js','popup.html','gloss-corrections.json'];
const scope='Actual public HTTPS Qwen gateway, actual installed extension and local dictionary; frozen NASA sentences in artificial viewport-spaced geometry; explicit experiment-only ignored-word mask; scheduling/recorded semantic outputs, not a natural word-selection quality estimate.';
const sources=await Promise.all(['nasa-black-holes','nasa-climate-evidence'].map(async id=>{const bytes=await readFile(path.join(baseline,id+'.json'));return {id,path:path.join(baseline,id+'.json'),sha256:sha(bytes),document:JSON.parse(bytes)};}));
const sentences=challengeWords.map((word,index)=>{
 for(const source of sources){
  for(const [blockIndex,block] of source.document.blocks.entries()){
   const paragraph=block.originalText||block.text||'';
   if(!paragraph.toLowerCase().includes(word))continue;
   for(const segment of new Intl.Segmenter('en',{granularity:'sentence'}).segment(paragraph)){
    const matches=[...segment.segment.matchAll(lexical)].filter(match=>match[0].toLowerCase()===word);
    if(!matches.length)continue;
    return {id:'target-'+index,primaryWord:word,screen:index<2?0:index-1,sourceId:source.id,sourceUrl:source.document.url,blockIndex,paragraphNumber:block.paragraphNumber,
     originalParagraph:paragraph,originalSentence:segment.segment,sourceSentenceStartUTF16:segment.index,originalSentenceSha256:sha(segment.segment),context:normalize(segment.segment)};
   }
  }
 }
 throw new Error('Frozen source sentence missing for '+word);
});
const positions=sentences.flatMap(sentence=>[...sentence.context.matchAll(lexical)].filter(match=>challengeWords.includes(match[0].toLowerCase())).map(match=>({id:sentence.id+':'+match.index,sentenceId:sentence.id,screen:sentence.screen,word:match[0],normalizedWord:match[0].toLowerCase(),context:sentence.context,targetStart:match.index,targetEnd:match.index+match[0].length})));
assert.ok(positions.length<=maxPosts,'Frozen challenge contains more possible target positions than --max-posts');
const plan={label,liveRequested:live,scope,order,viewport,screenDefinition:'one current viewport height; window=current screen plus N forward screens',
 extensionRoot,expectedVersion,timeoutMs,maxWirePostsPerRun:maxPosts,modelTargetsPerRound:80,applicationProfiles:'one fresh Chromium profile per run, storage/cache cleared before use',
 serverCacheControl:'none: no server cold-start, KV/prefix-cache flush or GPU isolation claim; 5/10 and reversed 10/5 order only',
 artifacts:output,sources:sources.map(({id,path,sha256})=>({id,path,sha256})),sentences,positions,
 expectedGeometricPositions:{current:positions.filter(p=>p.screen===0).length,preload5:positions.filter(p=>p.screen<=5).length,preload10:positions.filter(p=>p.screen<=10).length},
 lifecycleIntervention:'first 5-screen run only: after clean initial-window measurement, begin new late request, rapid-scroll and close; reopen same granted mode, then resume. This phase is separately labeled and may add at most budget-limited real POSTs.'};
if(!live){console.log(JSON.stringify({...plan,mode:'offline-plan-only; no extension launch or network'},null,2));process.exit(0);}

await mkdir(outputRoot,{recursive:true});
try{await access(output);throw new Error('Refusing to overwrite existing benchmark label');}catch(error){if(error.code!=='ENOENT')throw error;}
await mkdir(output,{recursive:false});
await writeFile(path.join(output,'plan.json'),JSON.stringify(plan,null,2));
const manifest=JSON.parse(await readFile(path.join(extensionRoot,'manifest.json'),'utf8'));assert.equal(manifest.version,expectedVersion,'Requested installed extension version must already be deployed');
assert.ok(manifest.content_scripts?.some(entry=>entry.js?.includes('progressive-gloss.js')),'Installed extension must include progressive controller');
const installedHashes=Object.fromEntries(await Promise.all(sourceFiles.map(async file=>[file,sha(await readFile(path.join(extensionRoot,file)))])));
const fixtureHTML='<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Frozen NASA scheduling fixture</title><style>*{box-sizing:border-box}html{scroll-behavior:auto}body{margin:0;font:20px/1.8 Arial,sans-serif}section{block-size:100vh;min-block-size:100vh;padding:48px 32px 20px}p{max-width:100ch;margin:0 0 24px}@media(max-width:480px){body{font-size:18px}section{padding:32px 18px}}</style><body>'+Array.from({length:11},(_,screen)=>'<section data-lb-screen="'+screen+'">'+sentences.filter(s=>s.screen===screen).map(sentence=>'<p data-lb-key="'+sentence.id+'">'+escapeHTML(sentence.originalSentence)+'</p>').join('')+'</section>').join('')+'</body></html>';
await writeFile(path.join(output,'fixture.html'),fixtureHTML);
const server=http.createServer((request,response)=>{if(request.url==='/favicon.ico'){response.writeHead(204);response.end();return;}if(request.url!=='/fixture'){response.writeHead(404);response.end();return;}response.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'});response.end(fixtureHTML);});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const origin='http://127.0.0.1:'+server.address().port;
const receipts=[];

function domObserver(){
 const state=window.__progressiveLiveDOM={events:[],firstContextAt:null,previous:new Map()};
 const clean=value=>value.replace(/\s+/g,' ').trim();
 state.snapshot=()=>{
  const rows=[];
  for(const paragraph of document.querySelectorAll('p[data-lb-key]')){
   const walker=document.createTreeWalker(paragraph,NodeFilter.SHOW_TEXT),parts=[];let raw='';
   for(let node=walker.nextNode();node;node=walker.nextNode()){
    if(node.parentElement?.closest('[data-local-gloss]'))continue;
    parts.push({node,start:raw.length});raw+=node.nodeValue||'';
   }
   const context=clean(raw),rect=paragraph.getBoundingClientRect(),section=paragraph.closest('section');
   for(const word of paragraph.querySelectorAll('[data-reading-word]')){
    const source=word.firstChild,part=parts.find(item=>item.node===source);if(!part)continue;
    const surface=source.nodeValue||'',targetStart=raw.slice(0,part.start).replace(/\s+/g,' ').replace(/^\s+/, '').length;
    const wr=word.getBoundingClientRect(),note=word.querySelector('[data-local-gloss="auto-note"]');
    const row={id:paragraph.dataset.lbKey+':'+targetStart,sentenceId:paragraph.dataset.lbKey,screen:Number(section.dataset.lbScreen),word:surface,lemma:word.dataset.readingWord,
     context,targetStart,targetEnd:targetStart+surface.length,note:note?.textContent||'',state:word.dataset.readingSense||'dictionary',title:word.dataset.readingExplanation,
     visible:wr.bottom>0&&wr.top<innerHeight&&wr.right>0&&wr.left<innerWidth,top:wr.top,bottom:wr.bottom,documentY:wr.top+scrollY};
    rows.push(row);
    const previous=state.previous.get(row.id),signature=JSON.stringify([row.note,row.state,row.title]);
    if(previous?.signature!==signature){
     if(state.events.length<5000)state.events.push({at:Date.now(),performanceMs:performance.now(),id:row.id,word:row.word,context:row.context,targetStart:row.targetStart,targetEnd:row.targetEnd,from:previous?.row||null,to:{note:row.note,state:row.state,title:row.title}});
     state.previous.set(row.id,{signature,row:{note:row.note,state:row.state,title:row.title}});
    }
    if(row.state==='context'&&state.firstContextAt===null)state.firstContextAt=Date.now();
   }
  }
  return {at:Date.now(),viewport:{width:innerWidth,height:innerHeight},scrollY,documentWidth:document.documentElement.scrollWidth,rows,firstContextAt:state.firstContextAt,
   paragraphs:Array.from(document.querySelectorAll('p[data-lb-key]')).map(p=>{const clone=p.cloneNode(true);clone.querySelectorAll('[data-local-gloss]').forEach(el=>el.remove());const r=p.getBoundingClientRect(),s=p.closest('section').getBoundingClientRect();return {id:p.dataset.lbKey,context:clean(clone.textContent),top:r.top,bottom:r.bottom,sectionTop:s.top,sectionBottom:s.bottom,fitsSection:r.bottom<=s.bottom+1};})};
 };
 let scheduled=false;const observer=new MutationObserver(()=>{if(!scheduled){scheduled=true;requestAnimationFrame(()=>{scheduled=false;state.snapshot();});}});
 observer.observe(document.body,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:['data-reading-sense','title']});
 state.snapshot();
}

async function instrumentWorker(worker){
 await worker.evaluate(({maxPosts})=>{
  const state=globalThis.__progressiveLiveBench={posts:[],requests:[],cancellations:[],guardBlocked:0};
  const nativeFetch=globalThis.fetch.bind(globalThis);
  const safeURL=value=>{try{const u=new URL(value);return u.origin+u.pathname;}catch(_){return '[unparseable-url]';}};
  const safeError=value=>String(value||'').replace(/Bearer\s+\S+/gi,'Bearer [redacted]').replace(/(api[_ -]?key\s*[:=]\s*)[^\s,;]+/gi,'$1[redacted]').replace(/https?:\/\/[^\s]+/g,url=>safeURL(url));
  globalThis.fetch=async(input,init)=>{
   const originalURL=typeof input==='string'?input:input?.url||String(input),method=String(init?.method||input?.method||'GET').toUpperCase();
   let url;try{url=new URL(originalURL);}catch(_){return nativeFetch(input,init);}
   if(method!=='POST'||!url.pathname.endsWith('/api/chat'))return nativeFetch(input,init);
   if(state.posts.length>=maxPosts){state.guardBlocked++;throw new Error('BENCH_MODEL_POST_LIMIT');}
   let user={};try{const payload=JSON.parse(init?.body||'{}');user=JSON.parse(payload.messages?.find(item=>item.role==='user')?.content||'{}');}catch(_){}
   const entry={index:state.posts.length,startedAt:Date.now(),url:safeURL(originalURL),method,target:user.target||null,context:user.context||null,targetStart:user.targetStart,targetEnd:user.targetEnd};
   state.posts.push(entry);
   try{
    const response=await nativeFetch(input,init);entry.headersReceivedAt=Date.now();entry.httpStatus=response.status;
    response.clone().json().then(data=>{
     entry.bodyCompleteAt=Date.now();entry.wallMs=entry.bodyCompleteAt-entry.startedAt;entry.metrics={};
     for(const name of ['prompt_eval_count','eval_count','load_duration','prompt_eval_duration','eval_duration','total_duration'])if(Number.isFinite(data[name]))entry.metrics[name]=data[name];
     if(typeof data.message?.content==='string'){
      entry.modelContent=data.message.content;
      try{const parsed=JSON.parse(data.message.content);entry.modelOutput=Object.fromEntries(['sentenceTranslation','status','lemma','phrase','pos','gloss','candidateId','evidence','meaningSource'].filter(key=>key in parsed).map(key=>[key,parsed[key]]));}catch(_){entry.modelJSONParseFailed=true;}
     }
    }).catch(()=>{entry.bodyReadFailed=true;});
    return response;
   }catch(error){entry.fetchFailed=true;entry.fetchErrorName=error?.name||'Error';entry.bodyCompleteAt=Date.now();throw error;}
  };
  if(typeof translate!=='function'||typeof cancelContext!=='function')throw new Error('Benchmark observer cannot locate native background functions');
  const nativeTranslate=translate;
  translate=async function(message,token,sender){
   if(message.mode!=='context'||!['visible','prefetch'].includes(message.priority))return nativeTranslate(message,token,sender);
   const entry={startedAt:Date.now(),clientRequestId:message.clientRequestId,priority:message.priority,word:message.text,context:message.context,targetStart:message.targetStart,targetEnd:message.targetEnd};state.requests.push(entry);
   try{const result=await nativeTranslate(message,token,sender);entry.finishedAt=Date.now();entry.result={source:result.source,cached:result.cached===true,cancelled:result.cancelled===true,
    dictionary:result.lookup?.translation,originalDictionary:result.lookup?.originalTranslation,sense:result.sense||null};return result;}
   catch(error){entry.finishedAt=Date.now();entry.error={name:error?.name||'Error',message:safeError(error?.message)};throw error;}
  };
  const nativeCancel=cancelContext;
  cancelContext=function(...argumentsList){const result=nativeCancel(...argumentsList);state.cancellations.push({at:Date.now(),results:result.results||[],gpuStopGuaranteed:false});return result;};
 },{maxPosts});
}

async function runtimeMessage(control,message){return control.evaluate(message=>chrome.runtime.sendMessage(message),message);}
async function buildMask(control){
 const allWords=[...new Set(sentences.flatMap(sentence=>[...sentence.originalSentence.matchAll(lexical)].map(match=>match[0].toLowerCase())).filter(word=>/^[a-z][a-z-]{3,35}$/.test(word)))];
 const map=new Map();
 for(let at=0;at<allWords.length;at+=192){const result=await runtimeMessage(control,{type:'auto-gloss-lookup',words:allWords.slice(at,at+192),level:'cet4',maxResults:80});assert.equal(result.ok,true,'Actual bundled vocabulary lookup failed');for(const row of result.results)map.set(row.normalizedWord,row);}
 const protectedWords=new Set(challengeWords);
 for(const word of challengeWords){const row=map.get(word);for(const candidate of [row?.lemma,row?.metadataLemma])if(candidate)protectedWords.add(candidate.toLowerCase());const detail=await runtimeMessage(control,{type:'lookup',text:word});for(const lemma of detail.lookup?.lemmas||detail.lemmas||[])protectedWords.add(String(lemma).toLowerCase());}
 const ignored=new Set();
 for(const word of allWords){const row=map.get(word);for(const candidate of [word,row?.normalizedWord,row?.lemma])if(candidate&&!protectedWords.has(candidate.toLowerCase()))ignored.add(candidate.toLowerCase());}
 const wordsKnown=[...ignored].sort();assert.ok(wordsKnown.length<=5000);for(const word of protectedWords)assert.ok(!ignored.has(word),'Experimental mask must not ignore target or official root');
 const eligible=positions.filter(position=>{const row=map.get(position.normalizedWord);return row&&(row.suggested||row.selectionReason==='context_required'&&row.displayStatus==='context_required'&&['above_level_tag','unranked_dictionary','ranked_beyond_threshold'].includes(row.eligibilityReason));});
 assert.ok(eligible.length<=maxPosts&&eligible.length>0,'Eligible model-position count must fit explicit wire budget');
 assert.equal(eligible.filter(row=>row.screen===0).length,2,'Experiment requires two actual eligible initial-screen targets');
 assert.ok(eligible.filter(row=>row.screen<=5).length<eligible.filter(row=>row.screen<=10).length,'5 and 10 horizons must actually contain different candidate counts');
 return {wordsKnown,protectedWords:[...protectedWords].sort(),eligible,eligibility:challengeWords.map(word=>({word,...map.get(word)})),note:'Artificial experiment-only ignored-word mask excludes other lexical tokens; no claim about natural difficulty selection or personal mastery.'};
}

function summarizePositions(expected,state){
 return expected.map(position=>{
  const requests=state.transport.requests.filter(row=>row.startedAt>=(state.epochSince||0)&&row.context===position.context&&row.targetStart===position.targetStart&&row.targetEnd===position.targetEnd&&row.word===position.word);
  const last=requests.at(-1),dom=state.dom.rows.find(row=>row.id===position.id);
  const presented=dom?.state==='context'&&!!dom.note;
  return {...position,requestCount:requests.length,lastRequest:last||null,terminal:!!last?.finishedAt,presented,display:dom||null,
   outcome:presented?'presented_context':last?.error?'backend_error':last?.result?.sense?.status==='uncertain'?'uncertain':last?.result?.cancelled?'cancelled':last?.finishedAt?'completed_not_presented':last?'pending':dom?'dictionary_or_pending':'not_registered'};
 });
}

async function run(number,preload){
 const name=String(number).padStart(2,'0')+'-preload-'+preload,folder=path.join(output,name);await mkdir(folder);
 const startedAt=Date.now(),deadline=startedAt+timeoutMs,profile=await mkdtemp(path.join(os.tmpdir(),'progressive-livebench-'));
 const receipt={name,number,preload,startedAt,scope,viewport,timeoutMs,maxWirePosts:maxPosts,extensionRoot,installedHashes,fixtureSha256:sha(fixtureHTML),explicitFixtureOriginGrant:origin,ignoreHTTPSErrors:false,userChromeOrRemoteCDPUsed:false,
  applicationCache:'fresh profile and extension storage clear; no previous model requests in this profile',serverCacheControl:'none; server/GPU/prefix cache state uncontrolled',stages:[],errors:[],samples:[],scrolls:[],lifecycle:null};
 let context,worker,control,page,tabId,modeEnabledAt,epochSince;
 const remaining=()=>Math.max(1,deadline-Date.now());
 const guard=()=>{if(Date.now()>=deadline)throw new Error('RUN_TIMEOUT_120S_OR_CONFIGURED_LIMIT');};
 const status=()=>control.evaluate(tabId=>chrome.tabs.sendMessage(tabId,{type:'progressive-status'}),tabId);
 const snapshot=async()=>{
  const [dom,transport,controller]=await Promise.all([page.evaluate(()=>window.__progressiveLiveDOM.snapshot()),worker.evaluate(()=>globalThis.__progressiveLiveBench),status()]);
  receipt.samples.push({at:Date.now(),used:controller.used,queued:controller.queued,inFlight:controller.inFlight,completed:controller.completed,pausedByBudget:controller.pausedByBudget,wirePosts:transport.posts.length});
  return {dom,transport,controller,epochSince};
 };
 const waitStage=async(stage,expected,{maxWait=remaining(),drain=true}={})=>{
  const stageStart=Date.now(),until=Math.min(deadline,stageStart+maxWait);let state,rows;
  while(Date.now()<until){
   state=await snapshot();rows=summarizePositions(expected,state);
   if(receipt.firstContextObservedMs===undefined&&state.dom.firstContextAt!==null)receipt.firstContextObservedMs=state.dom.firstContextAt-modeEnabledAt;
   if(rows.every(row=>row.terminal)&&(!drain||state.controller.inFlight===0&&state.controller.queued===0)){await page.waitForTimeout(50);state=await snapshot();rows=summarizePositions(expected,state);if(rows.every(row=>row.terminal)&&(!drain||state.controller.inFlight===0&&state.controller.queued===0))break;}
   if(state.transport.guardBlocked||state.controller.pausedByBudget)break;
   await page.waitForTimeout(Math.min(150,Math.max(1,until-Date.now())));
  }
  if(!state)state=await snapshot();rows=summarizePositions(expected,state);
  const result={stage,startedAt:stageStart,observedAt:Date.now(),elapsedMs:Date.now()-modeEnabledAt,stageMs:Date.now()-stageStart,expected:expected.length,terminal:rows.filter(row=>row.terminal).length,presented:rows.filter(row=>row.presented).length,
   readyRate:rows.length?rows.filter(row=>row.presented).length/rows.length:null,allTerminal:rows.every(row=>row.terminal),allPresented:rows.every(row=>row.presented),timedOut:Date.now()>=until&&!rows.every(row=>row.terminal),controller:state.controller,wirePosts:state.transport.posts.length,positions:rows};
  receipt.stages.push(result);return result;
 };
 try{
  context=await chromium.launchPersistentContext(profile,{...launchOptions,timeout:Math.min(30000,remaining()),ignoreHTTPSErrors:false,viewport,args:[`--disable-extensions-except=${extensionRoot}`,`--load-extension=${extensionRoot}`]});
  worker=context.serviceWorkers()[0]||await context.waitForEvent('serviceworker',{timeout:Math.min(20000,remaining())});
  receipt.extensionId=new URL(worker.url()).host;receipt.browser=context.browser()?.version();
  await worker.evaluate(()=>chrome.storage.local.clear());await instrumentWorker(worker);
  control=await context.newPage();await control.goto('chrome-extension://'+receipt.extensionId+'/pdf.html',{timeout:Math.min(15000,remaining())});
  await control.evaluate(()=>Store.set({glossEnabled:false,senseEnabled:false,autoContext:false,pageTranslationEnabled:false,wordsKnown:[],senseAllowedSites:[]}));
  const connection=await runtimeMessage(control,{type:'connection-get'});assert.equal(connection.ok,true,'Private connection metadata unavailable');const endpoint=new URL(connection.endpoint);
  assert.ok(endpoint.protocol==='https:'&&!['localhost','127.0.0.1','[::1]'].includes(endpoint.hostname),'Benchmark requires configured public HTTPS endpoint');
  receipt.connection={configured:connection.configured,endpoint:endpoint.origin+endpoint.pathname,keyConfigured:connection.keyConfigured,source:connection.source,model:connection.model};
  const service=await runtimeMessage(control,{type:'status'});assert.equal(service.ok,true,'Public HTTPS model status is not ready; no benchmark model requests started');receipt.initialService={model:service.model,cacheEntries:service.cacheEntries,promptVersion:service.promptVersion,validationVersion:service.validationVersion};
  const mask=await buildMask(control);receipt.experimentalMask=mask;
  await control.evaluate(({wordsKnown,preload,origin})=>Store.set({glossEnabled:true,senseEnabled:false,senseAllowedSites:[origin],preloadScreens:preload,autoContext:false,pageTranslationEnabled:false,readingLevel:'cet4',glossDensity:'dense',wordsKnown}),{wordsKnown:mask.wordsKnown,preload,origin});
  page=await context.newPage();page.on('pageerror',error=>receipt.errors.push({type:'pageerror',name:error.name,message:'Uncaught page error; see browser during controlled reproduction'}));await page.bringToFront();await page.goto(origin+'/fixture',{timeout:Math.min(15000,remaining())});await page.waitForSelector('#local-gloss-host',{state:'attached',timeout:Math.min(15000,remaining())});
  tabId=await control.evaluate(async()=>{const [tab]=await chrome.tabs.query({active:true,currentWindow:true});return tab?.id;});assert.ok(tabId);
  await page.evaluate(domObserver);receipt.before=await page.evaluate(()=>window.__progressiveLiveDOM.snapshot());
  for(const paragraph of receipt.before.paragraphs){const frozen=sentences.find(sentence=>sentence.id===paragraph.id);assert.equal(paragraph.context,frozen.context,'Frozen original sentence was modified');assert.ok(paragraph.fitsSection,'Artificial screen layout must fit its original sentence');}
  assert.equal((await worker.evaluate(()=>globalThis.__progressiveLiveBench.posts.length)),0,'Mask construction and initial local notes must not call model');
  modeEnabledAt=Date.now();epochSince=modeEnabledAt;receipt.modeEnabledAt=modeEnabledAt;receipt.modeEpochs=[epochSince];
  await control.evaluate(()=>Store.set({senseEnabled:true}));
  const current=mask.eligible.filter(row=>row.screen===0),initialWindow=mask.eligible.filter(row=>row.screen<=preload);
  receipt.initialCurrent=await waitStage('initial-current-screen',current,{drain:false});
  receipt.initialWindow=await waitStage('initial-forward-window',initialWindow);
  receipt.initialHorizonPixels={screenHeight:viewport.height,currentTop:0,currentBottom:viewport.height,forwardBottom:viewport.height*(1+preload),plannedEligible:initialWindow.length};
  guard();
  // First run only: lifecycle manipulation occurs AFTER clean initial-window timing.
  if(number===1){
   const before=await snapshot(),postsBefore=before.transport.posts.length;await page.evaluate(height=>scrollTo(0,6*height),viewport.height);
   const immediate=await snapshot();let activeObserved=false;
   const until=Math.min(deadline,Date.now()+8000);
   while(Date.now()<until){const state=await snapshot();if(state.transport.posts.length>postsBefore&&!state.transport.posts.at(-1).bodyCompleteAt){activeObserved=true;break;}await page.waitForTimeout(50);}
   await page.evaluate(height=>scrollTo(0,10*height),viewport.height);await page.waitForTimeout(30);await page.evaluate(()=>scrollTo(0,0));
   const closedAt=Date.now();await control.evaluate(()=>Store.set({senseEnabled:false}));await page.waitForTimeout(Math.min(400,remaining()));
   const closed=await snapshot();receipt.lifecycle={phase:'post-initial-window only; not part of initial first-meaning timing',startedAt:immediate.dom.at,activeWireRequestObserved:activeObserved,closedAt,afterClose:closed,
    lateContextNotesAfterClose:closed.dom.rows.filter(row=>row.state==='context').length,gpuStopGuaranteed:false,note:'Client detachment/absence of late DOM updates is not proof of GPU cancellation; wire work may finish after close. Reopening may reuse application cache and is recorded.'};
   epochSince=Date.now();receipt.modeEpochs.push(epochSince);await control.evaluate(()=>Store.set({senseEnabled:true}));
  }
  for(const screen of [6,9,0]){
   guard();const before=await snapshot(),at=Date.now();await page.evaluate(({screen,height})=>scrollTo(0,screen*height),{screen,height:viewport.height});await page.waitForTimeout(25);
   const immediate=await snapshot(),expectedCurrent=mask.eligible.filter(row=>row.screen===screen),nowRows=summarizePositions(expectedCurrent,immediate);
   const scroll={screen,at,postsBefore:before.transport.posts.length,immediateObservedAt:Date.now(),immediateReady:nowRows.filter(row=>row.presented).length,expectedCurrent:expectedCurrent.length,immediateReadyRate:expectedCurrent.length?nowRows.filter(row=>row.presented).length/expectedCurrent.length:null,alreadyCompletedBeforeScroll:summarizePositions(expectedCurrent,before).filter(row=>row.presented).map(row=>row.id)};
   const expectedWindow=mask.eligible.filter(row=>row.screen>=screen&&row.screen<=screen+preload);scroll.afterWindow=await waitStage('scroll-'+screen,expectedWindow);const after=await snapshot();
   const oldReady=new Set(scroll.alreadyCompletedBeforeScroll);scroll.reRequestedAlreadyCompleted=after.transport.requests.filter(request=>request.startedAt>=at&&expectedCurrent.some(position=>oldReady.has(position.id)&&request.context===position.context&&request.targetStart===position.targetStart&&request.targetEnd===position.targetEnd)).length;
   receipt.scrolls.push(scroll);
  }
  const final=await snapshot();receipt.final=final;receipt.presentationSnapshotPhase='Current active mode epoch, before explicit mobile-layout shutdown';receipt.finalPositions=summarizePositions(mask.eligible,final);
  receipt.rawDOMTransitions=await page.evaluate(()=>window.__progressiveLiveDOM.events);
  receipt.actualSuccessfulPresentations=receipt.finalPositions.filter(row=>row.presented).length;
  receipt.modelTerminalOutcomes=receipt.finalPositions.reduce((counts,row)=>(counts[row.outcome]=(counts[row.outcome]||0)+1,counts),{});
  receipt.firstContextObservedMs=final.dom.firstContextAt===null?null:final.dom.firstContextAt-modeEnabledAt;
  receipt.initialCurrentAllTerminalMs=receipt.initialCurrent.allTerminal?receipt.initialCurrent.elapsedMs:null;
  receipt.initialWindowAllTerminalMs=receipt.initialWindow.allTerminal?receipt.initialWindow.elapsedMs:null;
  receipt.initialWindowAllPresentedMs=receipt.initialWindow.allPresented?receipt.initialWindow.elapsedMs:null;
  receipt.maxObservedQueue=Math.max(0,...receipt.samples.map(sample=>sample.queued||0));receipt.maxObservedInFlight=Math.max(0,...receipt.samples.map(sample=>sample.inFlight||0));
  if(number===1){
   await page.evaluate(()=>scrollTo(0,0));await page.screenshot({path:path.join(folder,'context-1280.png'),fullPage:false});
   await control.evaluate(()=>Store.set({senseEnabled:false}));await page.waitForTimeout(250);
   const beforeMobile=(await worker.evaluate(()=>globalThis.__progressiveLiveBench.posts.length));
   await page.setViewportSize({width:390,height:844});await page.waitForTimeout(400);receipt.mobile=await page.evaluate(()=>window.__progressiveLiveDOM.snapshot());await page.screenshot({path:path.join(folder,'dictionary-reference-390.png'),fullPage:false});
   receipt.mobileLayoutOnly={mode:'inline-disabled; contextual notes explicitly restored to dictionary references before resize',postsBefore:beforeMobile,postsAfter:await worker.evaluate(()=>globalThis.__progressiveLiveBench.posts.length),horizontalOverflow:receipt.mobile.documentWidth>390};
  }
 }catch(error){receipt.failure={name:error?.name||'Error',message:/API|Bearer|key/i.test(String(error?.message))?'Benchmark failed; sensitive transport details omitted':String(error?.message||'Benchmark failure').replace(/https?:\/\/[^\s]+/g,'[endpoint]')};}
 finally{
  if(control)await control.evaluate(()=>Store.set({senseEnabled:false})).catch(()=>{});
  if(worker)receipt.transportAtStop=await worker.evaluate(()=>globalThis.__progressiveLiveBench).catch(()=>null);
  if(page){receipt.domAtStop=await page.evaluate(()=>window.__progressiveLiveDOM?.snapshot()).catch(()=>null);receipt.transitionsAtStop=await page.evaluate(()=>window.__progressiveLiveDOM?.events).catch(()=>null);}
  receipt.finishedAt=Date.now();receipt.wallMs=receipt.finishedAt-startedAt;receipt.timedOut=receipt.failure?.message?.includes('TIMEOUT')||receipt.wallMs>=timeoutMs;
  const posts=receipt.transportAtStop?.posts||[];receipt.wirePostCount=posts.length;
  receipt.metricTotals={};for(const metric of ['prompt_eval_count','eval_count','load_duration','prompt_eval_duration','eval_duration','total_duration']){const values=posts.map(post=>post.metrics?.[metric]).filter(Number.isFinite);receipt.metricTotals[metric]={sum:values.length?values.reduce((a,b)=>a+b,0):null,observedResponses:values.length,totalPosts:posts.length};}
  receipt.lateDropObservations={requestedClientCancellations:receipt.transportAtStop?.cancellations?.flatMap(item=>item.results||[])||[],resolvedNotPresented:receipt.finalPositions?.filter(row=>row.lastRequest?.result?.sense?.status==='resolved'&&!row.presented).map(row=>row.id)||[],interpretation:'No inferred GPU-stop or exact drop count: some responses may be invalid, cancelled, selected, outside the window or unfinished. Native cancellation states and actual DOM are recorded separately.'};
  await writeFile(path.join(folder,'receipt.json'),JSON.stringify(receipt,null,2));
  await context?.close();await rm(profile,{recursive:true,force:true});
 }
 console.log(JSON.stringify({name,wirePosts:receipt.wirePostCount,presented:receipt.actualSuccessfulPresentations??null,plannedEligible:receipt.experimentalMask?.eligible?.length??null,firstContextObservedMs:receipt.firstContextObservedMs??null,timedOut:receipt.timedOut,failure:receipt.failure?receipt.failure.name:null,receipt:path.join(folder,'receipt.json')}));
 return receipt;
}

try{
 for(const [index,preload] of order.entries())receipts.push(await run(index+1,preload));
 const summary={label,scope,startedAt:receipts[0]?.startedAt,finishedAt:Date.now(),order,installedHashes,fixtureSha256:sha(fixtureHTML),serverCacheControlled:false,runnerScriptSha256:sha(await readFile(new URL(import.meta.url))),
  comparisonBoundary:'Initial-window timings are recorded before lifecycle intervention. Different preload values process different candidate counts; total run time is not an equal-work speed comparison. First-run post-initial-window lifecycle intervention is separately labeled.',
  semanticEvaluation:'Raw NASA source sentences, original/dictionary notes, native model output and validation result plus actual rendered notes are provided for root direct reading; this runner never grades semantic correctness.',
  measurementBoundary:'First render is MutationObserver+rAF observed time; terminal timing sampled about every150ms; only actual data-reading-sense=context is counted as presentation; unavailable measurements are null. Browser profiles/application caches reset; server cold/KV/prefix cache and GPU exclusive load are not controlled.',
  runs:receipts.map(row=>({name:row.name,preload:row.preload,wirePosts:row.wirePostCount,actualSuccessfulPresentations:row.actualSuccessfulPresentations??null,plannedEligible:row.experimentalMask?.eligible?.length??null,firstContextObservedMs:row.firstContextObservedMs??null,initialCurrentAllTerminalMs:row.initialCurrentAllTerminalMs??null,initialWindowAllTerminalMs:row.initialWindowAllTerminalMs??null,initialWindowAllPresentedMs:row.initialWindowAllPresentedMs??null,maxObservedQueue:row.maxObservedQueue??null,maxObservedInFlight:row.maxObservedInFlight??null,metricTotals:row.metricTotals,timedOut:row.timedOut,failure:row.failure||null,receipt:path.relative(output,path.join(output,row.name,'receipt.json'))}))};
 await writeFile(path.join(output,'summary.json'),JSON.stringify(summary,null,2));
 const review=receipts.map(receipt=>({run:receipt.name,preload:receipt.preload,sourceHashes:receipt.installedHashes,positions:receipt.finalPositions||[],domTransitions:receipt.rawDOMTransitions||receipt.transitionsAtStop||[],modelPosts:receipt.transportAtStop?.posts||[],requests:receipt.transportAtStop?.requests||[]}));
 await writeFile(path.join(output,'review-input.json'),JSON.stringify(review,null,2));
}finally{await new Promise(resolve=>server.close(resolve));}
