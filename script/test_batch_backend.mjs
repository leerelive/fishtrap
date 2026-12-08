// Mocked transport; these checks establish contracts, not semantic accuracy.
import fs from 'node:fs';import vm from 'node:vm';import assert from 'node:assert/strict';
const root=new URL('../',import.meta.url),source=fs.readFileSync(new URL('extension/store.js',root),'utf8')+'\n'+fs.readFileSync(new URL('extension/background.js',root),'utf8');
function setup(kind='valid'){
 let listener,release;const calls=[],stored={connection:{endpoint:'http://127.0.0.1:18000'},senseAllSites:false,senseAllowedSites:['https://test.example']};
 const sandbox={performance,AbortSignal,URL,setTimeout,clearTimeout,Intl,chrome:{runtime:{getURL:name=>'chrome-extension://test/'+name,onMessage:{addListener:fn=>listener=fn}},storage:{local:{get:(defaults,cb)=>{const value={...defaults,...stored};cb?.(value);return Promise.resolve(value);}}}},fetch:async(url,options)=>{
  if(url.endsWith('/connection.local.json'))return {ok:false,status:404}; // never the developer's private file
  if(url.startsWith('chrome-extension:')){const file=new URL('extension'+new URL(url).pathname,root);return fs.existsSync(file)?{ok:true,json:async()=>JSON.parse(fs.readFileSync(file,'utf8'))}:{ok:false,status:404};}
  const body=JSON.parse(options.body),data=JSON.parse(body.messages[1].content);calls.push(body);
  if(kind==='hold')await new Promise(resolve=>release=resolve);
  if(kind==='transport')throw Error('synthetic transport failure');
  function sense(input,context){return {sentenceTranslation:'测试整句译文',status:'resolved',lemma:input.lemmaCandidates[0],phrase:input.target,pos:'n',gloss:'测试短义',candidateId:null,evidence:context,meaningSource:'model_supplement'};}
  let output;
  if(data.targets){output={sentences:Object.fromEntries(data.sentences.map(row=>[row.id,'测试整句译文'])),results:Object.fromEntries(data.targets.map((input,index)=>{const value=sense(input,data.contexts[input.contextId]),candidate=input.candidates.find(row=>row.pos==='n')||input.candidates[0];return [input.id,{status:kind==='uncertain'&&index===1?'uncertain':value.status,pos:kind==='dictionary'?candidate.pos||'n':value.pos,gloss:kind==='uncertain'&&index===1?'':value.gloss,candidateId:kind==='dictionary'?candidate.id:null,evidence:kind==='invalid'&&index===1?'not in source':value.evidence,meaningSource:kind==='dictionary'?'dictionary':kind==='uncertain'&&index===1?'none':value.meaningSource,scope:'word',phrase:input.target}];}))};}
  else output=sense(data,data.context);
  return {ok:true,json:async()=>({message:{content:JSON.stringify(output)}})};
 }};stored.meta={schema:2};stored.settings=stored;/* flat test fixture presented in the stored layout (extension/store.js) */vm.createContext(sandbox);vm.runInContext(source,sandbox);
 return {calls,stored,release:()=>release?.(),send:(message,sender={url:'https://test.example/article',tab:{id:1}})=>new Promise(resolve=>listener(message,sender,resolve))};
}
const context='The government policy and research strategy guide the experiment.';
const targets=['policy','strategy'].map((text,index)=>({id:String(index),text,context,targetStart:context.indexOf(text),targetEnd:context.indexOf(text)+text.length}));
const input={type:'translate-context-batch',targets,priority:'visible',clientRequestId:'batch'};
const valid=setup();let output=await valid.send(input);assert.equal(output.ok,true);assert.ok(output.results.every(row=>row.sense.validated));assert.equal(valid.calls.length,1);assert.equal(JSON.parse(valid.calls[0].messages[1].content).sentences.length,1);
output=await valid.send({...input,clientRequestId:'warm'});assert.ok(output.results.every(row=>row.cached));assert.equal(valid.calls.length,1);
output=await valid.send({type:'translate',...targets[0],mode:'context'});assert.equal(output.cached,false);assert.equal(valid.calls.length,2);
const dictionary=setup('dictionary');output=await dictionary.send(input);assert.equal(dictionary.calls.length,1);assert.ok(output.results.every(row=>row.sense.candidateId.includes(':')&&row.sense.phraseSource==='model_quote'));assert.ok(JSON.parse(dictionary.calls[0].messages[1].content).targets.every(row=>row.candidates.every(candidate=>/^\d+$/.test(candidate.id))));
const invalid=setup('invalid');output=await invalid.send(input);assert.equal(invalid.calls.length,2);assert.equal(JSON.parse(invalid.calls[1].messages[1].content).target,'strategy');assert.ok(output.results.every(row=>row.sense.validated));assert.equal(output.results[1].sense.recovery.attempts,1);
const uncertain=setup('uncertain');output=await uncertain.send(input);assert.equal(uncertain.calls.length,1);assert.equal(output.results[1].sense.status,'uncertain');assert.equal(output.results[0].sense.status,'resolved');
const transport=setup('transport');output=await transport.send(input);assert.equal(transport.calls.length,1);assert.ok(output.results.every(row=>row.sense.status==='uncertain'));
const denied=setup();output=await denied.send(input,{url:'https://denied.example/article',tab:{id:2}});assert.equal(output.ok,false);assert.equal(denied.calls.length,0);
output=await denied.send({...input,targets:[...targets,...targets,...targets]});assert.equal(output.ok,false);assert.equal(denied.calls.length,0);
output=await denied.send({...input,targets:[{...targets[0],targetStart:-1}]});assert.equal(output.ok,false);
const held=setup('hold'),pending=held.send(input);while(!held.calls.length)await new Promise(resolve=>setTimeout(resolve,5));await held.send({type:'cancel-context',clientRequestIds:['batch']});assert.equal((await pending).cancelled,true);held.release();
console.log(JSON.stringify({passed:true,checks:['one POST for two targets and one shared sentence translation','warm automatic cache reuse with manual word contract isolated','only malformed sibling recovers once','genuine uncertainty does not retry','transport failure never fans out','sender authorization and strict batch/range bounds','whole-batch cancellation detaches late response']}));
