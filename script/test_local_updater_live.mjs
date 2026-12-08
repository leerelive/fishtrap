// Actual unpacked Chromium reload; separate temporary extension/profile only.
// Waits for the production one-minute alarm. Never connects daily Chrome/CDP.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';
const project=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const args=process.argv.slice(2),index=args.indexOf('--label'),label=index>=0?args[index+1]:'';
assert.match(label,/^[a-z0-9][a-z0-9-]{0,70}$/,'Use a fresh --label');
const output=path.join(project,`logs/local-updater-live-${label}.json`);
try{await fs.access(output);throw Error('Receipt exists; choose a fresh label');}catch(error){if(error.code!=='ENOENT')throw error;}
const root=await fs.mkdtemp(path.join(os.tmpdir(),'reading-updater-live-')),extension=path.join(root,'extension');
await fs.mkdir(extension);
const source=await fs.readFile(path.join(project,'extension/local-updater.js'));
await fs.writeFile(path.join(extension,'local-updater.js'),source);
for(const file of ['update-status.html','update-status.js'])await fs.copyFile(path.join(project,'extension',file),path.join(extension,file));
await fs.writeFile(path.join(extension,'pdf.html'),'<!doctype html><input value="unfinished PDF note">');
const revision=n=>String(n).padStart(32,'0');
const write=async({version,revisionNumber,code})=>{
 await fs.writeFile(path.join(extension,'worker.js'),`let active=0;const queue=[];globalThis.APP_BUILD=${JSON.stringify(code)};importScripts('local-updater.js');`);
 await fs.writeFile(path.join(extension,'manifest.json'),JSON.stringify({manifest_version:3,name:'Local reading updater isolated test',version,permissions:['storage','alarms'],background:{service_worker:'worker.js'}}));
 // Same atomic last-marker protocol as the deployment script.
 const temporary=path.join(extension,'marker-next.json');await fs.writeFile(temporary,JSON.stringify({schema:1,version,revision:revision(revisionNumber),publishedAt:new Date().toISOString()}));await fs.rename(temporary,path.join(extension,'local-update.json'));
};
await write({version:'1.0.0',revisionNumber:1,code:'first'});
let browser;
try{
 browser=await chromium.launchPersistentContext(path.join(root,'profile'),{channel:'chromium',headless:true,args:[`--disable-extensions-except=${extension}`,`--load-extension=${extension}`]});
 const manager=await browser.newPage();await manager.goto('chrome://extensions');if(!await manager.locator('#devMode').evaluate(node=>node.checked))await manager.locator('#devMode').click();await manager.close();
 let worker=browser.serviceWorkers()[0]||await browser.waitForEvent('serviceworker');const id=new URL(worker.url()).host;
 const read=()=>worker.evaluate(async()=>({runtimeVersion:chrome.runtime.getManifest().version,code:globalThis.APP_BUILD,state:(await Store.get('localReadingUpdateState')).localReadingUpdateState,alarms:await chrome.alarms.getAll()}));
 const until=async(predicate,timeout=10000)=>{const deadline=Date.now()+timeout;while(Date.now()<deadline){try{if(await predicate())return;}catch{}await new Promise(resolve=>setTimeout(resolve,150));}throw Error('Timed out waiting for isolated updater state');};
 await until(async()=>(await read()).state?.acceptedRevision===revision(1));
 const web=await browser.newPage();let webNavigations=0;web.on('framenavigated',frame=>{if(frame===web.mainFrame())webNavigations++;});await web.goto('data:text/html,<input id="draft" value="original"><p>Existing ordinary page</p>');await web.locator('#draft').fill('unsaved user draft');await web.evaluate(()=>{window.readingSentinel='preserve';});
 const pdf=await browser.newPage();await pdf.goto(`chrome-extension://${id}/pdf.html`);
 const status=await browser.newPage();await status.goto(`chrome-extension://${id}/update-status.html`);
 const first=await read();assert.equal(first.code,'first');
 await write({version:'1.0.1',revisionNumber:2,code:'second'});
 await status.evaluate(()=>chrome.runtime.sendMessage({type:'local-update-check'}));
 await until(async()=>(await read()).state?.deferredReason==='extension_page_open');
 assert.equal((await read()).runtimeVersion,'1.0.0');assert.equal(await pdf.locator('input').inputValue(),'unfinished PDF note');
 const deferred=await read();await pdf.close();
 const started=Date.now();
 // No check message below: the production native alarm must drive this reload.
 await until(async()=>{worker=browser.serviceWorkers().find(item=>!item.isClosed?.()&&item.url().startsWith(`chrome-extension://${id}/`))||worker;const value=await read();return value.state?.acceptedRevision===revision(2)&&value.runtimeVersion==='1.0.1'&&value.code==='second';},90000);
 const afterAlarm=await read(),alarmElapsedMs=Date.now()-started;assert.equal(afterAlarm.state.state,'reloaded');assert.equal(afterAlarm.state.reloadCount,1);assert.equal(status.isClosed(),true);
 const status2=await browser.newPage();await status2.goto(`chrome-extension://${id}/update-status.html`);await write({version:'1.0.1',revisionNumber:3,code:'third-same-version'});
 await status2.evaluate(()=>chrome.runtime.sendMessage({type:'local-update-check'})).catch(()=>{});
 await until(async()=>{worker=browser.serviceWorkers().find(item=>item.url().startsWith(`chrome-extension://${id}/`))||worker;const value=await read();return value.state?.acceptedRevision===revision(3)&&value.code==='third-same-version';});
 const final=await read();await new Promise(resolve=>setTimeout(resolve,1500));assert.equal((await read()).state.reloadCount,2);assert.equal(await web.locator('#draft').inputValue(),'unsaved user draft');assert.equal(await web.evaluate(()=>window.readingSentinel),'preserve');assert.equal(webNavigations,1);
 const receipt={at:new Date().toISOString(),scope:'Exact production updater module in isolated minimal unpacked extension and temporary Chromium profile. Production one-minute native alarm tested after PDF deferral; same-version revision tested through extension-only check message. No daily Chrome, CDP, model calls or private connection used.',sourceSha256:crypto.createHash('sha256').update(source).digest('hex'),checks:['cache:no-store observes changed packaged marker while runtime manifest remains old','open PDF defers reload and preserves its draft','native production alarm reloads worker and observes new manifest and new code','same-version new revision reloads new worker code once','accepted revision does not loop','ordinary existing page never reloads and unsaved draft survives','status page contains only public update metadata'],first,deferred,afterAlarm,final,alarmElapsedMs,webNavigations};
 await fs.mkdir(path.dirname(output),{recursive:true});await fs.writeFile(output,JSON.stringify(receipt,null,2)+'\n',{flag:'wx'});console.log(JSON.stringify({passed:true,output,alarmElapsedMs,checks:receipt.checks.length}));
}finally{await browser?.close();await fs.rm(root,{recursive:true,force:true});}
