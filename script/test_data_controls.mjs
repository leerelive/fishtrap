// Mocked storage and transport. Contracts of the reader's own data: usage counting, backup, restore, erase.
import fs from 'node:fs';import vm from 'node:vm';import assert from 'node:assert/strict';
const root=new URL('../',import.meta.url),source=fs.readFileSync(new URL('extension/store.js',root),'utf8')+'\n'+fs.readFileSync(new URL('extension/background.js',root),'utf8');
function setup(initial={}){
 let listener;const {settings={},...records}=initial,stored={meta:{schema:2},settings:{senseAllSites:false,senseAllowedSites:['https://test.example'],...settings},...records},calls=[];
 const local={get:(defaults,cb)=>{const value=defaults===null?{...stored}:{...defaults,...stored};cb?.(value);return Promise.resolve(value);},set:(value,cb)=>{Object.assign(stored,JSON.parse(JSON.stringify(value)));cb?.();return Promise.resolve();},remove:(key,cb)=>{for(const name of [].concat(key))delete stored[name];cb?.();return Promise.resolve();},clear:cb=>{for(const key of Object.keys(stored))delete stored[key];cb?.();return Promise.resolve();}};
 const sandbox={performance,AbortSignal,URL,setTimeout:(fn,ms)=>setTimeout(fn,Math.min(ms,20)),clearTimeout,Intl,chrome:{runtime:{id:'test',getURL:name=>'chrome-extension://test/'+name,getManifest:()=>({version:'9.9.9'}),onMessage:{addListener:fn=>listener=fn}},storage:{local}},fetch:async(url,options={})=>{
  if(url.startsWith('chrome-extension:')){const name=new URL(url).pathname;if(name==='/connection.local.json')return {ok:false,status:404};const file=new URL('extension'+name,root);return fs.existsSync(file)?{ok:true,json:async()=>JSON.parse(fs.readFileSync(file,'utf8'))}:{ok:false,status:404};}
  calls.push(url);return {ok:true,json:async()=>({choices:[{message:{content:'这是译文。'},finish_reason:'stop'}],usage:{prompt_tokens:120,completion_tokens:30}})};
 }};vm.createContext(sandbox);vm.runInContext(source,sandbox);
 const page={id:'test',url:'chrome-extension://test/data.html'},web={url:'https://test.example/article',tab:{id:1}};
 return {stored,calls,page,web,send:(message,sender=page)=>new Promise(resolve=>listener(message,sender,resolve))};
}
const connection={format:'openai',endpoint:'https://api.example.invalid/v1/chat/completions',model:'m',apiKey:'synthetic-secret-key'};
const learner={settings:{readingLevel:'cet6',glossDensity:'dense'},wordsKnown:['alpha','beta'],wordsMastered:[{key:'gamma',id:'g',at:1}]};

// usage: two model calls are counted with the provider's own token numbers
let run=setup({connection,...learner});
for(const text of ['The first sentence to translate here.','A second, different sentence to translate.'])assert.equal((await run.send({type:'translate',text,mode:'sentence'},run.web)).ok,true);
await new Promise(resolve=>setTimeout(resolve,80));
let summary=await run.send({type:'data-summary'});assert.equal(summary.ok,true);assert.deepEqual({...summary.usage,day:undefined},{day:undefined,requests:2,input:240,output:60});assert.equal(summary.records.mastered,1);assert.equal(summary.version,'9.9.9');

// export: learner data and settings, never the key, usage counters or update bookkeeping
let exported=await run.send({type:'data-export'});assert.equal(exported.ok,true);
const file=exported.file;assert.equal(file.app,'fishtrap');assert.equal(file.schema,2);assert.deepEqual(file.data.wordsKnown,['alpha','beta']);assert.equal(file.data.settings.readingLevel,'cet6');assert.deepEqual(Object.keys(file.data).sort(),['settings','wordsKnown','wordsMastered']);
assert.equal(JSON.stringify(exported).includes('synthetic-secret-key'),false);for(const key of ['connection','usageGloss','revGloss','meta'])assert.equal(Object.hasOwn(file.data,key),false,key);

// only the extension's own pages may read, restore or erase
for(const type of ['data-summary','data-export','data-import','data-clear'])assert.equal((await run.send({type,file,scope:'all'},run.web)).ok,false,type);
assert.deepEqual(run.stored.wordsKnown,['alpha','beta']);

// import into a fresh profile restores the records; a connection smuggled into the file is ignored
const fresh=setup();let imported=await fresh.send({type:'data-import',file:{...file,data:{...file.data,connection:{endpoint:'https://evil.example.invalid',apiKey:'x'},'bad key!':1}}});
assert.equal(imported.ok,true);assert.equal(imported.reload,true);assert.deepEqual(fresh.stored.wordsKnown,['alpha','beta']);assert.equal(fresh.stored.settings.readingLevel,'cet6');assert.equal(Object.hasOwn(fresh.stored,'connection'),false);assert.equal(Object.hasOwn(fresh.stored,'bad key!'),false);
for(const bad of [null,{app:'other',schema:1,data:{a:1}},{app:'local-reading-gloss',schema:3,data:{wordsKnown:['a']}},{app:'fishtrap',schema:2,data:{a:1}},{app:'fishtrap',schema:2,data:{wordsKnown:{not:'a list'}}},{app:'local-reading-gloss',schema:1,data:[]},{app:'local-reading-gloss',schema:1,data:{connection:{}}}]){const out=await fresh.send({type:'data-import',file:bad});assert.equal(out.ok,false);assert.ok(out.error);}

// erase: cache only keeps records; everything removes records and the stored connection
let cleared=await run.send({type:'data-clear',scope:'cache'});assert.equal(cleared.ok,true);assert.equal(cleared.cleared,'cache');assert.deepEqual(run.stored.wordsKnown,['alpha','beta']);assert.ok(run.stored.connection);
const before=run.calls.length;await run.send({type:'translate',text:'The first sentence to translate here.',mode:'sentence'},run.web);assert.equal(run.calls.length,before+1,'cleared cache must ask the model again');
cleared=await run.send({type:'data-clear',scope:'all'});assert.equal(cleared.ok,true);assert.equal(cleared.reload,true);assert.deepEqual(run.stored,{meta:{schema:2}});
// a backup written under the project's earlier name is still accepted
const legacyImport=setup();const legacyResult=await legacyImport.send({type:'data-import',file:{app:'local-reading-gloss',schema:1,data:{glossDensity:'dense',autoGlossEnabled:false,knownWords:['old'],readingHelpFeedback:{schemaVersion:1,events:[{id:'e',label:'needs_help',source:'unannotated_click',word:'old',lemma:'old',origin:'https://site.example',at:5,contextId:'c'}]}}}});assert.equal(legacyResult.ok,true);assert.deepEqual(legacyImport.stored.settings,{glossDensity:'dense',glossEnabled:false});assert.deepEqual(legacyImport.stored.wordsKnown,['old']);assert.deepEqual(legacyImport.stored.wordsHelp,[{id:'e',source:'unannotated_click',word:'old',lemma:'old',at:5,contextId:'c'}]);
// leftovers of another program under the same extension id: removed at start-up, never exported
const foreign=setup({'persist:other-app-v2':JSON.stringify({account:{token:'not-ours'}}),wordsKnown:['alpha']});
await new Promise(resolve=>setTimeout(resolve,30));
assert.equal(Object.hasOwn(foreign.stored,'persist:other-app-v2'),false);assert.deepEqual(foreign.stored.wordsKnown,['alpha']);
foreign.stored['persist:late']='x';const foreignExport=await foreign.send({type:'data-export'});
assert.equal(foreignExport.ok,true);assert.equal(JSON.stringify(foreignExport.file).includes('persist:'),false);assert.ok(foreignExport.file.data.wordsKnown);
console.log(JSON.stringify({passed:true,checks:['storage keys this extension did not write are removed at start-up and never exported','usage counts requests and provider-reported tokens','export carries settings and learner records, never key/usage/update state','web pages cannot read, restore or erase','import restores into a fresh profile and drops connection or malformed keys','foreign, future-schema and empty files are rejected with a reason','clearing the cache keeps records and forces a fresh model call','clearing everything empties storage','a schema-1 backup is converted on import']}));
