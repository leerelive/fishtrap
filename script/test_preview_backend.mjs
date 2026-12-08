// Real dictionary + synthetic transport: data contracts and bounded recovery only.
import fs from 'node:fs';import path from 'node:path';import vm from 'node:vm';import assert from 'node:assert/strict';import{fileURLToPath}from'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),source=fs.readFileSync(path.join(root,'extension/store.js'),'utf8')+'\n'+fs.readFileSync(path.join(root,'extension/background.js'),'utf8');
function setup(kind='recover'){
 let listener;const calls=[],stored={connection:{endpoint:'http://127.0.0.1:18000'},senseAllSites:false,senseAllowedSites:['https://test.example']};const sandbox={performance,AbortSignal,URL,setTimeout,clearTimeout,
 chrome:{runtime:{getURL:name=>'chrome-extension://test/'+name,onMessage:{addListener:fn=>listener=fn}},storage:{local:{get:(defaults,cb)=>{const result={...defaults,...stored};cb?.(result);return Promise.resolve(result);}}}},
 fetch:async(url,options)=>{
  if(url.endsWith('/connection.local.json'))return {ok:false,status:404}; // never the developer's private file
  if(url.startsWith('chrome-extension:')){const file=path.join(root,'extension',new URL(url).pathname);return fs.existsSync(file)?{ok:true,json:async()=>JSON.parse(fs.readFileSync(file,'utf8'))}:{ok:false,status:404};}
  const body=JSON.parse(options.body);calls.push(body);const data=JSON.parse(body.messages[1].content),candidate=data.candidates.find(value=>value.pos==='n')||data.candidates[0];
  const sense={sentenceTranslation:'此处是工程测试译文。',status:'resolved',lemma:candidate.lemma,phrase:data.target,pos:candidate.pos||'n',gloss:candidate.gloss,candidateId:candidate.id,evidence:data.context,meaningSource:'dictionary'};
  if(kind==='uncertain')Object.assign(sense,{status:'uncertain',gloss:'',candidateId:null,meaningSource:'none'});
  else if(calls.length===1||kind==='always-invalid')sense.evidence='not present in the original context';
  return{ok:true,json:async()=>({message:{content:JSON.stringify(sense)},done:true})};
 }};stored.meta={schema:2};stored.settings=stored;/* flat test fixture presented in the stored layout (extension/store.js) */vm.createContext(sandbox);vm.runInContext(source,sandbox);
 return{calls,send:message=>new Promise(resolve=>listener(message,{url:'https://test.example/article',tab:{id:1}},resolve))};
}
const local=setup();const result=await local.send({type:'auto-gloss-lookup',words:['convict','programming','substantial'],phrases:['computer programming','feedback loop','imaginary unrecorded phrase']});
assert.equal(result.ok,true);assert.equal(result.localOnly,true);assert.equal(local.calls.length,0);assert.ok(result.results.find(row=>row.word==='convict').previewCandidates.some(c=>c.pos==='v') /* 1.1: was 'suspect', which the learner-2d model no longer glosses at CET-4 (KVL-cn: easier than median); any glossed n./v. word exercises the same POS path */);
assert.deepEqual(Array.from(result.phrasePreviews,row=>row.phrase).sort(),['computer programming','feedback loop']);assert.ok(result.phrasePreviews.every(row=>/[\u3400-\u9fff]/.test(row.displayGloss)));
const details=await local.send({type:'lookup',text:'loop'});assert.equal(details.lookup.candidates.find(c=>c.id==='loop:zh:0:3:0').pos,'','an untagged line cannot inherit the previous verb POS');
const input={type:'translate',text:'policy',mode:'context',context:'The government announced a new policy for public schools.',priority:'visible'};
const recovered=setup();let output=await recovered.send(input);assert.equal(output.sense.status,'resolved');assert.equal(recovered.calls.length,2);assert.equal(output.sense.recovery.attempts,1);assert.equal(recovered.calls[1].messages.length,4);assert.ok(JSON.parse(recovered.calls[1].messages.at(-1).content).validationError);
const failed=setup('always-invalid');output=await failed.send(input);assert.equal(output.sense.status,'uncertain');assert.equal(failed.calls.length,2);
const uncertain=setup('uncertain');output=await uncertain.send(input);assert.equal(output.sense.status,'uncertain');assert.equal(uncertain.calls.length,1,'genuine uncertainty is not a repair loop');
console.log(JSON.stringify({passed:true,checks:['real POS candidates and exact dictionary phrase previews are local-only','untagged domain line does not inherit prior POS','automatic validation failure gets one contextual repair','repeated invalid response stops after two calls','genuine uncertainty is not retried']}));
