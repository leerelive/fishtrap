// Local-updater state machine tests with simulated browser APIs. No daily Chrome.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import vm from 'node:vm';
const source=await fs.readFile(new URL('../extension/local-updater.js',import.meta.url),'utf8');
const KEY='update',alarm='local-reading-deployment-check';
const revision=n=>String(n).padStart(32,'0');
const marker=(n,version='1.0.0')=>({schema:1,revision:revision(n),version});
const tick=async()=>{for(let i=0;i<8;i++)await new Promise(resolve=>setImmediate(resolve));};
async function setup(options={}){
 const db=options.db||{},events={},stats={reloads:0,alarms:0};
 let currentMarker=options.marker??marker(1),documents=options.documents||[];
 const runtime={id:'test',getURL:p=>`chrome-extension://test/${p}`,getManifest:()=>({version:options.version||'1.0.0'}),reload:()=>{stats.reloads++;},getContexts:async()=>documents};
 for(const name of ['onMessage','onInstalled','onStartup'])runtime[name]={addListener:fn=>{events[name]=fn;}};
 const context={active:0,queue:[],chrome:{runtime,management:{getSelf:async()=>({installType:options.installType||'development'})},storage:{local:{get:async()=>structuredClone(db),set:async value=>{Object.assign(db,structuredClone(value));options.onSet?.(value,context);}}},alarms:{create:async()=>{stats.alarms++;},onAlarm:{addListener:fn=>{events.alarm=fn;}}}},fetch:async(url,request)=>{assert.equal(request.cache,'no-store');return{ok:currentMarker!==false,text:async()=>typeof currentMarker==='string'?currentMarker:JSON.stringify(currentMarker)};},console};
 vm.createContext(context);vm.runInContext(source,context);await tick();
 return{db,events,stats,context,setMarker:value=>{currentMarker=value;},setDocuments:value=>{documents=value;},check:async()=>{events.alarm({name:alarm});await tick();},status:async(sender={id:'test',url:'chrome-extension://test/update-status.html'})=>{let answer;events.onMessage({type:'local-update-status'},sender,value=>{answer=value;});await tick();return answer;}};
}
const checks=[];
{
 let intervened=false;
 const app=await setup({onSet:(value,context)=>{if(!intervened&&value[KEY]?.state==='reload_requested'){intervened=true;context.__readingFeedbackBusy=()=>true;}}});
 app.setMarker(marker(2));await app.check();assert.equal(app.stats.reloads,0);assert.equal(app.db[KEY].deferredReason,'feedback_busy');assert.equal(app.db[KEY].requestedRevision,undefined);app.context.__readingFeedbackBusy=()=>false;await app.check();assert.equal(app.stats.reloads,1);checks.push('feedback starting during pending-state persistence postpones reload and remains retryable');
}
{
 const app=await setup();assert.equal(app.stats.reloads,0);assert.equal(app.db[KEY].acceptedRevision,revision(1));assert.equal(app.stats.alarms,1);checks.push('initial marker accepted without reload');
 app.setMarker(marker(2));await app.check();assert.equal(app.stats.reloads,1);assert.equal(app.db[KEY].state,'reload_requested');await app.check();assert.equal(app.stats.reloads,1);checks.push('new revision requests exactly one reload');
 const next=await setup({db:app.db,marker:marker(2)});assert.equal(next.db[KEY].state,'reloaded');assert.equal(next.db[KEY].acceptedRevision,revision(2));await next.check();assert.equal(next.stats.reloads,0);checks.push('new worker acknowledges same-version revision and does not loop');
}
{
 const app=await setup();app.setMarker(marker(2));app.context.active=1;await app.check();assert.equal(app.db[KEY].deferredReason,'model_busy');assert.equal(app.stats.reloads,0);app.context.active=0;app.context.__readingFeedbackBusy=()=>true;await app.check();assert.equal(app.db[KEY].deferredReason,'feedback_busy');app.context.__readingFeedbackBusy=()=>false;app.setDocuments([{documentUrl:'chrome-extension://test/pdf.html'}]);await app.check();assert.equal(app.db[KEY].deferredReason,'extension_page_open');app.setDocuments([{documentUrl:'chrome-extension://test/update-status.html'}]);await app.check();assert.equal(app.stats.reloads,1);checks.push('defers model jobs, queued feedback and PDF pages, excluding status page');
}
{
 const app=await setup({installType:'normal'});app.setMarker(marker(2));await app.check();assert.equal(app.stats.reloads,0);assert.equal(app.stats.alarms,0);checks.push('packed installations do not run updater');
}
{
 for(const invalid of [false,'x'.repeat(2049),{schema:1,revision:'bad',version:'1.0.0'},{schema:1,revision:revision(3),version:'invalid'}]){
  const app=await setup({marker:invalid});assert.equal(app.stats.reloads,0);assert.equal(app.db[KEY],undefined);
 }
 checks.push('missing, oversized and invalid markers do not trigger reload');
}
{
 const app=await setup();app.setMarker(marker(2));app.db[KEY].apiKey='synthetic-private-value';const reply=await app.status();assert.equal(reply.ok,true);assert.equal(JSON.stringify(reply).includes('synthetic-private-value'),false);
 let answer;app.events.onMessage({type:'local-update-check'},{id:'test',url:'https://example.test/'},value=>{answer=value;});await tick();assert.equal(answer.ok,false);assert.equal(app.stats.reloads,0);checks.push('status has explicit fields and page senders cannot request checks');
}
{
 const app=await setup({marker:marker(2,'1.0.1'),version:'1.0.1',db:{[KEY]:{acceptedRevision:revision(1),requestedRevision:revision(2),desiredVersion:'1.0.1',reloadCount:1}}});assert.equal(app.db[KEY].state,'reloaded');assert.equal(app.db[KEY].runningVersion,'1.0.1');
 const failed=await setup({marker:marker(3,'1.0.2'),version:'1.0.1',db:{[KEY]:{acceptedRevision:revision(2),requestedRevision:revision(3),desiredVersion:'1.0.2',reloadCount:2}}});assert.equal(failed.db[KEY].state,'version_mismatch');assert.equal(failed.stats.reloads,0);checks.push('startup confirms actual runtime version or reports mismatch without loops');
}
console.log(JSON.stringify({scope:'Mock browser API state machine, no actual Chrome reload',passed:checks.length,checks},null,2));
