// Uses the actual versioned background source and real HTTP transport.
// Semantic judgments are made separately by directly reading every input/output.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
const args=process.argv.slice(2);
const arg=(name,fallback)=>{const i=args.indexOf(name);return i>=0?args[i+1]:fallback;};
const root=path.resolve(arg('--project-root',path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..')));
const connectionFile=arg('--connection-file',null);
const connection=connectionFile?JSON.parse(fs.readFileSync(path.resolve(connectionFile),'utf8')):null;
const redact=value=>{
  const secret=connection?.apiKey;
  return typeof secret==='string'&&secret?String(value).split(secret).join('[REDACTED]'):String(value);
};
const variant=arg('--variant','current'),label=arg('--label','v1');
if(!['baseline','current'].includes(variant)||!/^[a-z0-9-]+$/.test(label))throw Error('Invalid variant/label');
const partition=arg('--partition',null);
// Optional: exercise the automatic (progressive) path, which requires an authorized sender origin.
const automaticOrigin=arg('--automatic-origin',null);
const fixturePath=path.resolve(root,arg('--fixture','data/sense-eval-v1.json'));
const fixture=JSON.parse(fs.readFileSync(fixturePath,'utf8'));
const selected=partition?fixture.cases.filter(c=>c.partition===partition):fixture.cases;
if(!selected.length)throw Error('No selected cases');
const output=path.join(root,`data/sense-eval-${variant}-${label}.json`);
if(fs.existsSync(output))throw Error('Result already exists; choose a new --label instead of overwriting evidence');
const sourcePath=variant==='baseline'?path.join(root,'data/baselines/context-v0.3.0/background.js'):path.join(root,'extension/background.js');
const source=fs.readFileSync(sourcePath,'utf8');
const sha=buffer=>crypto.createHash('sha256').update(buffer).digest('hex');
const sourceHash=sha(source);
const dictionaryHash=sha(fs.readFileSync(path.join(root,'extension/dict.json')));
let listener,activeRecord;
const startedAt=new Date().toISOString();
const context={performance,AbortSignal,TextEncoder,URL,crypto:globalThis.crypto,structuredClone,setTimeout,clearTimeout,
  fetch:async(url,options)=>{
    if(String(url).startsWith('chrome-extension:')){
      const pathname=decodeURIComponent(new URL(url).pathname);
      const local=path.resolve(root,'extension','.'+pathname);
      if(!local.startsWith(path.join(root,'extension')+path.sep))throw Error('Invalid local resource path');
      activeRecord?.localResources.push(path.relative(root,local));
      if(pathname==='/connection.local.json'&&connection)return new Response(JSON.stringify(connection),{status:200,headers:{'Content-Type':'application/json'}});
      try{return new Response(fs.readFileSync(local),{status:200,headers:{'Content-Type':'application/json'}});}
      catch(error){if(error.code==='ENOENT')return new Response('{}',{status:404});throw error;}
    }
    const call={url:String(url),method:options?.method||'GET',request:options?.body?JSON.parse(options.body):null,startedAt:new Date().toISOString()};
    activeRecord?.calls.push(call);
    const start=performance.now();
    try{
      const response=await fetch(url,options);
      call.status=response.status;
      call.rawResponse=redact(await response.clone().text());
      try{call.response=JSON.parse(call.rawResponse);}catch{call.response=null;}
      return response;
    }catch(error){call.error=redact(error.message);throw error;}
    finally{call.elapsedMs=performance.now()-start;}
  },
  chrome:{runtime:{getURL:name=>'chrome-extension://lfdjklghmfnpoahophiboajlfcpiiife/'+name,
    onMessage:{addListener:fn=>{listener=fn;}}},
    ...(automaticOrigin?{storage:{local:{get:(defaults,cb)=>{const value={...(typeof defaults==='object'?defaults:{}),senseEnabled:true,senseAllowedSites:[automaticOrigin],senseAllSites:false};cb?.(value);return Promise.resolve(value);},set:(v,cb)=>{cb?.();return Promise.resolve();}}}}:{})}
};
vm.createContext(context);
// The dev-only local updater needs chrome.alarms/management and is irrelevant to sense evaluation.
context.importScripts=(...files)=>files.filter(file=>file!=='local-updater.js').forEach(file=>vm.runInContext(fs.readFileSync(path.join(root,'extension',file),'utf8'),context,{filename:file}));
vm.runInContext(source,context,{filename:path.relative(root,sourcePath)});
const records=[];
for(const sample of selected){
  const record={id:sample.id,partition:sample.partition,input:sample.input,referenceForReview:sample.reference,
    expectedDisposition:sample.expectedDisposition,note:sample.note,localResources:[],calls:[]};
  activeRecord=record;
  const start=performance.now();
  const response=await new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reject(Error('Background response exceeded 90 seconds')),90000);
    const sender=automaticOrigin?{url:automaticOrigin+'/article',tab:{id:1}}:{};
    const accepted=listener({...sample.input,clientRequestId:'eval-'+sample.id+'-'+Date.now()},sender,value=>{clearTimeout(timer);resolve(value);});
    if(accepted!==true){clearTimeout(timer);reject(Error('Background did not accept message'));}
  });
  record.response=response;
  record.wallMs=performance.now()-start;
  record.modelPosts=record.calls.filter(call=>call.url.endsWith('/api/chat')).length;
  records.push(record);console.log(`${records.length}/${selected.length} ${sample.id} ${record.modelPosts} POST ${Math.round(record.wallMs)}ms ${response.sense?.status||response.source||'error'}`);
}
if(sha(fs.readFileSync(sourcePath))!==sourceHash)throw Error('Source changed during evaluation; results not frozen');
const result={schemaVersion:1,variant,label,partition,startedAt,finishedAt:new Date().toISOString(),
  scope:'Node VM running actual versioned project background source and real configured model transport. Serial requests; no browser UI/Origin/performance-load verification. Reference glosses are not sent to the model and are not an automatic quality verdict.',
  source:{path:path.relative(root,sourcePath),sha256:sourceHash,dictionarySha256:dictionaryHash,
    fixtureSha256:sha(fs.readFileSync(fixturePath))},
  records,counts:{cases:records.length,backgroundOk:records.filter(r=>r.response.ok).length,
    modelPosts:records.reduce((sum,r)=>sum+r.modelPosts,0),resolved:records.filter(r=>r.response.sense?.status==='resolved').length,
    uncertain:records.filter(r=>r.response.sense?.status==='uncertain').length}};
fs.writeFileSync(output,redact(JSON.stringify(result,null,2))+'\n');
console.log(JSON.stringify({output,counts:result.counts}));
