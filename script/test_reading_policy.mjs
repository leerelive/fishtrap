#!/usr/bin/env node
/** Priority/transport regression, not a personal-difficulty accuracy claim. */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
const project = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = fs.readFileSync(path.join(project,'extension/store.js'),'utf8')+'\n'+fs.readFileSync(path.join(project,'extension/background.js'),'utf8');
const baseIndex = JSON.parse(fs.readFileSync(path.join(project,'extension/vocabulary-index.json'),'utf8'));
const baseDictionary = JSON.parse(fs.readFileSync(path.join(project,'extension/dict.json'),'utf8'));
const checks = [];
const passed = name => checks.push(name);
function runner({resources, index=baseIndex, dictionary=baseDictionary, supplement={schemaVersion:1,version:'fixture-supplement',words:{}}, feedback=[], failIndex=false}={}) {
  const resourceData=resources || {schemaVersion:1,version:'fixture-learning-v1',sources:[],words:{
    activist:{cefr:[{level:'C1',pos:'n',source:'octanove10'}],morphology:{roots:['act'],suffixes:['ive','ist'],pos:'n'}},
    policy:{cefr:[{level:'B1',pos:'n',source:'cefrj16'}],ngsl:true},
    bank:{cefr:[{level:'A1',pos:'n',source:'cefrj16'}]},
    correct:{cefr:[{level:'A2',pos:'adj',source:'cefrj16'}]},
    incorrectly:{morphology:{roots:['correct'],suffixes:['ly'],pos:'adv'}},
    mixed:{cefr:[{level:'A2',pos:'n',source:'cefrj16'},{level:'C1',pos:'v',source:'octanove10'}]},
    highfreqadvanced:{cefr:[{level:'C1',pos:'n',source:'octanove10'}]},
    taggedadvanced:{cefr:[{level:'C1',pos:'n',source:'octanove10'}]}
  }};
  let listener, remote=0, indexLoads=0;
  const loads=[], state={wordsHelp:feedback};
  const context={console,performance,AbortSignal,URL,TextEncoder,TextDecoder,Intl,
    chrome:{runtime:{getURL:name=>'chrome-extension://priority/'+name,onMessage:{addListener:fn=>listener=fn}},storage:{local:{
      get:(defaults,cb)=>cb({...defaults,...state}),set:(values,cb)=>{Object.assign(state,values);cb?.();}
    }}},
    fetch:async url=>{
      if(!url.startsWith('chrome-extension://priority/')){remote++;throw Error('unexpected model request');}
      const name=url.slice('chrome-extension://priority/'.length);loads.push(name);
      if(name==='dict.json')return{ok:true,json:async()=>dictionary};
      if(name==='dictionary-supplement.json')return{ok:true,json:async()=>supplement};
      if(name==='reading-resources.json')return{ok:resourceData!==false,json:async()=>resourceData};
      if(name==='vocabulary-index.json'){indexLoads++;return{ok:!(failIndex&&indexLoads===1),json:async()=>index};}
      if(name==='gloss-corrections.json'||name==='difficulty-v3.json'||name.startsWith('dict-details/'))return{ok:true,json:async()=>JSON.parse(fs.readFileSync(path.join(project,'extension',name),'utf8'))};
      if(name==='gloss-preferred.json')return{ok:false,status:404}; // optional asset; these fixtures test the first-listed sense
      throw Error('Unexpected local asset '+name);
    }
  };
  if(resources===false)context.fetch=async url=>{
    const name=url.split('/').at(-1);
    if(name==='reading-resources.json'||name==='difficulty-v3.json')return{ok:false};
    if(name==='dictionary-supplement.json')return{ok:true,json:async()=>supplement};
    if(name==='dict.json')return{ok:true,json:async()=>dictionary};
    if(name==='vocabulary-index.json')return{ok:true,json:async()=>index};
    if(name==='gloss-corrections.json')return{ok:true,json:async()=>JSON.parse(fs.readFileSync(path.join(project,'extension',name),'utf8'))};
    if(url.includes('/dict-details/'))return{ok:true,json:async()=>JSON.parse(fs.readFileSync(path.join(project,'extension','dict-details',name),'utf8'))};
    if(name==='gloss-preferred.json')return{ok:false,status:404};
    remote++;throw Error('unexpected remote');
  };
  state.meta={schema:2};state.settings=state;/* flat test fixture presented in the stored layout (extension/store.js) */vm.createContext(context);vm.runInContext(source,context);
  return {context,loads,state,get remoteCalls(){return remote;},send:message=>new Promise(resolve=>listener(message,{},resolve)),
    evaluate:expression=>vm.runInContext(expression,context)};
}
const batch=(words,extra={})=>({type:'auto-gloss-lookup',words,level:'cet4',maxResults:80,...extra});
let r=runner();
let out=await r.send(batch(['activist','policy','incorrectly','bank']));
assert.equal(out.ok,true);assert.equal(out.resourceStatus,'ready');assert.equal(out.localOnly,true);
const rows=Object.fromEntries(out.results.map(row=>[row.normalizedWord,row]));
assert.equal(rows.activist.suggested,true);assert.ok(rows.activist.priorityScore>=60);assert.equal(rows.activist.cefrLevelRange[0],'C1');
assert.equal(rows.policy.suggested,false);assert.equal(rows.bank.suggested,false);
assert.ok(rows.incorrectly.selectionEvidence.some(e=>e.type==='supported_adverb_derivation'));
assert.ok(!rows.activist.selectionEvidence.some(e=>e.type==='supported_adverb_derivation'));
assert.equal(r.remoteCalls,0);
passed('reliable C1 survives high general frequency; basic priors stay low; supported -ly is a discount and noun roots do not imply easy');

const m=vm.runInContext('({tagMask:0,tags:[],bnc:3000,frq:3000})',r.context);
r.context.testMetadata=m;r.context.testIndex=baseIndex;
const scores=[];
for(const rank of [2999,3000,3001,5999,6000,6001]){
  r.context.testRank=rank;scores.push(r.evaluate('readingPriority("unlisted",{...testMetadata,bnc:testRank,frq:testRank},testIndex,"cet4",{words:{},version:"test",resourceStatus:"ready"}).priorityScore'));
}
assert.ok(Math.abs(scores[0]-scores[2])<.03);assert.ok(Math.abs(scores[3]-scores[5])<.03);
assert.equal(r.evaluate('combinedFrequencyRank({bnc:100,frq:10000})'),1000.0000000000007);
passed('rank 3000/6000 has no special discontinuity; independent corpus ranks combine geometrically rather than minimum');

r.context.testResources={words:{mixed:{cefr:[{level:'A2',pos:'n',source:'cefrj16'},{level:'C1',pos:'v',source:'octanove10'}]}}};
const mixed=r.evaluate('readingPriority("mixed",testMetadata,testIndex,"cet4",{...testResources,version:"test",resourceStatus:"ready"})');
assert.deepEqual(Array.from(mixed.cefrLevelRange),['A2','C1']);assert.equal(mixed.suggested,true);
assert.equal(mixed.selectionEvidence[0].scope,'word_and_pos_not_contextual_sense');
const unknown=r.evaluate('readingPriority("unlisted",{...testMetadata,bnc:null,frq:null},testIndex,"cet4",{words:{},version:"test",resourceStatus:"ready"})');
assert.equal(unknown.priorityScore,45);assert.equal(unknown.priorityBand,'medium');assert.ok(unknown.selectionEvidence.some(e=>e.type==='learner_level_unknown'));
passed('POS/CEFR disagreements preserve the range; missing evidence gets neutral medium priority, never fabricated advanced level');

r.context.testResources={words:{incorrectly:{morphology:{roots:['correct'],suffixes:['ly'],pos:'adv'}},correct:{cefr:[{level:'A2',pos:'adj',source:'cefrj16'}]}}};
const morphologyScore=r.evaluate('readingPriority("incorrectly",{...testMetadata,bnc:11146,frq:11146},testIndex,"cet4",{...testResources,version:"test"}).priorityScore');
const noMorphScore=r.evaluate('readingPriority("incorrectly",{...testMetadata,bnc:11146,frq:11146},testIndex,"cet4",{words:{},version:"test"}).priorityScore');
assert.equal(noMorphScore-morphologyScore,15);
r.context.testResources.words.correct={cefr:[{level:'C2',pos:'adj',source:'cefrj16'}]};
assert.equal(r.evaluate('readingPriority("incorrectly",{...testMetadata,bnc:11146,frq:11146},testIndex,"cet4",{...testResources,version:"test"}).priorityScore'),noMorphScore);
passed('morphology only lowers priority when root has supporting basic evidence, not blindly by suffix or root membership');

const feedbackEvent={id:'fixture-event',source:'explicit_card_request',label:'needs_help',word:'policy',lemma:'policy',origin:'https://example.org',at:Date.now(),frequencyRank:300,tagMask:15};
r=runner({feedback:[feedbackEvent]});out=await r.send(batch(['policy','bank']));
assert.equal(out.results[0].suggested,true);assert.ok(out.results[0].knowProbability<0.5);assert.equal(out.results[0].selectionReason,'personal_needs_help');assert.ok(out.results[0].selectionEvidence.some(x=>x.type==='learner_model'));
assert.equal(out.results[1].suggested,false);assert.equal(r.remoteCalls,0);
passed('explicit needs-help overrides basic prior for this word; unclicked words do not acquire personal knowledge labels');

const weak={...feedbackEvent,source:'unannotated_click',contextId:'first'};
r=runner();const baseline=(await r.send(batch(['policy']))).results[0].priorityScore;
r=runner({feedback:[weak]});out=await r.send(batch(['policy']));
const oneScore=out.results[0].priorityScore;assert.ok(oneScore>baseline);
assert.equal(out.results[0].suggested,false);
const second={...weak,id:'second',at:weak.at+31*60*1000,contextId:'different'};
r=runner({feedback:[weak,second]});out=await r.send(batch(['policy']));
const twoScore=out.results[0].priorityScore;assert.ok(twoScore>oneScore);
r=runner({feedback:[weak,{...second,contextId:weak.contextId}]});out=await r.send(batch(['policy']));
assert.equal(out.results[0].priorityScore,oneScore);
passed('one click is weak, later distinct contexts can raise priority, and same-context repetition does not');
r=runner({feedback:[feedbackEvent,{...feedbackEvent,word:'the',lemma:'the'}]});
out=await r.send(batch(['The','the','a','an','policy']));
for(const article of ['the','a','an']){
 const row=out.results.find(row=>row.normalizedWord===article);
 assert.equal(row.suggested,false);
 assert.equal(row.selectionReason,'standalone_article');
 assert.equal(row.eligibleForContext===true,false);
}
assert.equal(out.results.find(row=>row.normalizedWord==='policy').suggested,true);
const articleLookup=await r.send({type:'lookup',text:'the'});
assert.ok(articleLookup.lookup.found);
passed('legacy article feedback cannot promote a standalone article; explicit lookup and content-word selection remain available');

const fixtureDictionary={...baseDictionary,words:{...baseDictionary.words,lowrare:'测试低级',highfreqadvanced:'测试高级',taggedadvanced:'测试高级'}};
const fixtureIndex={...baseIndex,words:{...baseIndex.words,lowrare:[0,50000,50000,0],highfreqadvanced:[0,100,100,0],taggedadvanced:[15,10,10,1]}};
r=runner({dictionary:fixtureDictionary,index:fixtureIndex});out=await r.send(batch(['lowrare','highfreqadvanced','taggedadvanced'],{maxResults:1}));
assert.equal(out.suggestedCount,1);assert.equal(out.results[1].suggested,true);assert.equal(out.results[0].selectionReason,'max_results');
assert.ok(out.results[2].priorityScore>=70);assert.equal(out.results[2].selectionReason,'max_results');assert.equal(out.results[0].inputIndices[0],0);
passed('batch caps choose higher priority later words rather than document order; source tag/closed-list flag cannot suppress reliable C1');

r=runner({supplement:{schemaVersion:1,version:'fixture-fill',words:{elephant:'n. 象',policy:'不得覆盖原词',zorbulator:'not Chinese'}}});
const merged=await r.evaluate('loadDictionary()');assert.equal(merged.words.elephant,'n. 象');assert.equal(merged.words.policy,baseDictionary.words.policy);assert.ok(!merged.words.zorbulator);assert.equal(merged.supplementVersion,'fixture-fill');
passed('dictionary supplement fills valid missing words, never replaces frozen glosses or accepts ungrounded non-Chinese values');

r=runner({resources:false});out=await r.send(batch(['activist','policy']));assert.equal(out.ok,true);assert.equal(out.resourceStatus,'unavailable');assert.match(out.warning,/资源缺失/);assert.ok(!out.results[0].cefrLevelRange.length);assert.equal(r.remoteCalls,0);
passed('missing resources are explicit and degrade to continuous local evidence, not hidden 3000 exclusion or remote calls');

r=runner();out=await r.send(batch(['policy','POLICY',' policy ','42','two words','florbnicator'],{maxResults:0}));
assert.equal(out.uniqueCount,4);assert.deepEqual(Array.from(out.results[0].inputIndices),[0,1,2]);assert.equal(out.suggestedCount,0);
assert.equal(out.results.find(x=>x.normalizedWord==='42').selectionReason,'invalid_token');assert.equal(out.results.find(x=>x.normalizedWord==='florbnicator').source,'none');
for(const extra of [{level:'b1'},{maxResults:81},{maxResults:-1},{maxResults:1.5}])assert.equal((await r.send(batch(['policy'],extra))).ok,false);
assert.equal(r.remoteCalls,0);
passed('input validation, deduplication, zero cap and no invented OOV meaning remain enforced');
console.log(JSON.stringify({passed:true,checks:checks.length,scope:'Synthetic evidence fixtures plus real frozen dictionary/index; engineering assertions, not personal-difficulty accuracy.',details:checks},null,2));
