#!/usr/bin/env node
/** Real generated resource integration, not a semantic/personal accuracy score. */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
const project=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const extension=path.join(project,'extension');
const source=fs.readFileSync(path.join(extension,'store.js'),'utf8')+'\n'+fs.readFileSync(path.join(extension,'background.js'),'utf8');
const indexRaw=fs.readFileSync(path.join(extension,'vocabulary-index.json'));
const index=JSON.parse(indexRaw);
const resources=JSON.parse(fs.readFileSync(path.join(extension,'reading-resources.json'),'utf8'));
const dictionary=JSON.parse(fs.readFileSync(path.join(extension,'dict.json'),'utf8'));
const supplement=JSON.parse(fs.readFileSync(path.join(extension,'dictionary-supplement.json'),'utf8'));
const checks=[];const passed=name=>checks.push(name);
function setup({firstIndexFailure=false,resourceFailure=false,feedback=[],sessions=9}={}){ // 1.1.1: sessions>2 = past the staged-start warm-up
  let listener,remoteCalls=0,indexAttempts=0;const loads=[],state={wordsHelp:feedback};
  const context={performance,AbortSignal,URL,Intl,console,
    chrome:{runtime:{getURL:name=>`chrome-extension://test/${name}`,onMessage:{addListener:handler=>listener=handler}},storage:{local:{
      get:(defaults,cb)=>cb({...defaults,...state}),set:(values,cb)=>{Object.assign(state,values);cb?.();}
    }}},
    fetch:async url=>{
      if(!url.startsWith('chrome-extension://test/')){remoteCalls++;throw Error('Local annotation must not call the model');}
      const name=url.slice('chrome-extension://test/'.length);loads.push(name);
      if(name==='vocabulary-index.json'&&firstIndexFailure&&++indexAttempts===1)return{ok:false};
      if(name==='reading-resources.json'&&resourceFailure)return{ok:false};
      return{ok:true,json:async()=>JSON.parse(fs.readFileSync(path.join(extension,name),'utf8'))};
    }};
  state.meta={schema:2};state.settings=state;/* flat test fixture presented in the stored layout (extension/store.js) */vm.createContext(context);vm.runInContext(source,context);
  return{loads,context,listener:(...args)=>listener(...args),get remoteCalls(){return remoteCalls;},send:message=>new Promise(resolve=>{assert.equal(listener(message,{},resolve),true);})};
}
const batch=(words,extra={})=>({type:'auto-gloss-lookup',words,level:'cet4',maxResults:80,...extra});
assert.equal(index.meta.sourceCsvSha256,'d1ecbdf9ee2b920afb6f430ca6b6bb9f559588cf0dff86e04bd255f9390843cc');
assert.equal(index.meta.compactDictionarySha256,'7c8ef30b72313b9ac49bb4604cb645e4f6b5f16700f081a17aad35112f113838');
assert.ok(Object.values(index.words).every(row=>Array.isArray(row)&&row.length===3&&row.every(Number.isInteger)));
assert.ok(!/[\u3400-\u9fff]/.test(indexRaw.toString()));
passed('real generated index pins frozen dictionary source and stores metadata separately from Chinese glosses');

assert.equal(resources.schemaVersion,1);assert.ok(resources.version.startsWith('reading-resources-v2-'));
assert.ok(resources.words.coverage.cefr.some(x=>x.level==='C1'&&x.source==='octanove10'));
assert.ok(Object.values(resources.words).every(row=>(row.cefr||[]).every(x=>['cefrj16','octanove10'].includes(x.source))));
assert.deepEqual(resources.words.incorrectly.morphology.roots,['incorrect']);
assert.ok(resources.words.correct.cefr.some(x=>x.level==='A1'&&x.source==='cefrj16'&&x.pos==='adj'));
passed('actual CEFR-J/Octanove sources and the -ly rule contain tested example evidence, not just invented fixtures');

const r=setup();const result=await r.send(batch(['coverage','correct','incorrectly','policy','bank','saw','found','door','elephant','deer','oxygen','ligature','digraph']));
assert.equal(result.ok,true);assert.equal(result.localOnly,true);assert.equal(result.resourceStatus,'ready');
assert.equal(result.resourcesVersion,resources.version);assert.equal(result.dictionarySupplementVersion,supplement.version);
const rows=Object.fromEntries(result.results.map(x=>[x.word,x]));
assert.equal(rows.coverage.suggested,true);assert.ok(rows.coverage.priorityScore>rows.correct.priorityScore+25);assert.ok(rows.coverage.metadata.frequencyRank<3000);
assert.equal(rows.correct.suggested,false);
assert.ok(rows.incorrectly.selectionEvidence.some(x=>x.type==='supported_adverb_derivation'));
assert.ok(rows.incorrectly.priorityScore<60);
passed('actual Octanove C1 coverage is glossed despite its high frequency; correct stays basic and incorrectly is capped by its -ly root');

const correctEvidence=rows.correct.selectionEvidence.find(x=>x.type==='learner_cefr');
assert.ok(correctEvidence.entries.some(x=>x.level==='B2'&&x.source==='cefrj16'&&x.pos==='v'));
assert.ok(correctEvidence.scoringEntries.every(x=>x.source==='cefrj16'));
assert.ok(correctEvidence.scoringEntries.some(x=>x.level==='A1'));
assert.ok(rows.saw.cefrLevelRange.includes('B2'));assert.equal(rows.saw.suggested,false);
assert.equal(rows.saw.selectionReason,'context_required');assert.equal(rows.saw.eligibleForContext,true);assert.equal(rows.saw.displayGloss,'');
assert.equal(rows.saw.suppressionEvidence.root,'see');
assert.equal(rows.found.selectionReason,'context_required');assert.equal(rows.found.displayGloss,'');
passed('POS-level conflicts remain visible in the evidence; irregular independent inflections require context rather than noun glosses');

for(const word of ['door','elephant','deer','oxygen']){
  assert.ok(!Object.hasOwn(dictionary.words,word));assert.ok(Object.hasOwn(supplement.words,word));assert.ok(index.words[word]);
  assert.ok(rows[word].translation.includes(supplement.words[word]));assert.notEqual(rows[word].selectionReason,'no_chinese_gloss');
  // 1.1 learner-2d: these basic nouns are not glossed for a CET-4 reader (KVL-cn Chinese-learner difficulty: door 3.54, elephant 1.27, deer 1.19, oxygen 0.46 vs median 0).
  assert.equal(rows[word].suggested,false);
}
assert.ok(rows.oxygen.knowProbability<rows.door.knowProbability);assert.equal(rows.policy.suggested,false);assert.equal(rows.bank.suggested,false);
passed('missing compact words regain real source glosses/metadata without changing frozen originals; verified learner levels decide priority');

const capped=await r.send(batch(['digraph','ligature','activist'],{maxResults:1}));
// 1.1: the cap keeps exactly the highest-priority word (learner-2d ranks rare digraph/ligature above activist), input positions preserved.
assert.equal(capped.suggestedCount,1);
const cappedTop=capped.results.reduce((a,b)=>b.priorityScore>a.priorityScore?b:a);assert.equal(cappedTop.suggested,true);
for(const row of capped.results)if(row!==cappedTop)assert.equal(row.selectionReason,'max_results');
assert.deepEqual(Array.from(capped.results,row=>row.inputIndices[0]).sort(),[0,1,2]);
passed('real resource batch cap sorts priorities before applying maxResults and preserves original input positions');

const duplicate=await r.send(batch(['policy','POLICY',' policy ','42','two words','florbnicator'],{maxResults:0}));
assert.equal(duplicate.uniqueCount,4);assert.deepEqual(Array.from(duplicate.results[0].inputIndices),[0,1,2]);
assert.equal(duplicate.suggestedCount,0);assert.equal(duplicate.results.find(x=>x.word==='42').selectionReason,'invalid_token');
assert.equal(duplicate.results.find(x=>x.word==='florbnicator').source,'none');
assert.equal(r.loads.filter(x=>x==='dict.json').length,1);assert.equal(r.loads.filter(x=>x==='reading-resources.json').length,1);
passed('normalization/deduplication and zero cap survive; local resources are loaded once and no OOV gloss is invented');

const personal=setup({feedback:[{id:'test-event',label:'needs_help',source:'explicit_card_request',word:'policy',lemma:'policy',origin:'https://example.org',at:Date.now(),frequencyRank:311,tagMask:15}]});
const personalRows=(await personal.send(batch(['policy','bank']))).results;
assert.equal(personalRows[0].suggested,true);assert.ok(personalRows[0].knowProbability<0.5);
assert.equal(personalRows[1].suggested,false);
passed('real basic-word evidence is overridden only by explicit per-word help, with no passive mastery inference');
const single=setup({feedback:[{id:'one-click',label:'needs_help',source:'unannotated_click',word:'policy',lemma:'policy',origin:'https://example.org',at:Date.now(),contextId:'a'}]});
assert.equal((await single.send(batch(['policy']))).results[0].suggested,false);
const twice=setup({feedback:['a','b','c'].map((contextId,i)=>({id:'click-'+i,label:'needs_help',source:'unannotated_click',word:'policy',lemma:'policy',origin:'https://example.org',at:Date.now()-i*3600e3,contextId}))});
assert.equal((await twice.send(batch(['policy']))).results[0].suggested,true);
const stale=setup({feedback:[{id:'old',label:'needs_help',source:'unannotated_click',word:'policy',lemma:'policy',origin:'https://example.org',at:Date.now()-5*365*86400e3,contextId:'a'}]});
assert.equal((await stale.send(batch(['policy']))).results[0].suggested,false);
passed('learner ledger: one stray click on a basic word does not gloss it, repeated lookups do, and very old lookups decay away');

const unavailable=setup({resourceFailure:true});const degraded=await unavailable.send(batch(['activist','policy']));
assert.equal(degraded.ok,true);assert.equal(degraded.resourceStatus,'unavailable');assert.match(degraded.warning,/资源缺失/);
assert.equal(degraded.results[0].cefrEvidence.length,0);assert.ok(degraded.results[0].selectionEvidence.some(x=>x.type==='learner_level_unknown'));
passed('missing learner resources are explicitly reported; fallback does not fabricate CEFR or revert to rank3000 policy');

const invalid=setup();for(const message of [batch(Array(257).fill('policy')),batch([null]),batch(['x'.repeat(81)]),batch(['policy'],{level:'b1'}),batch(['policy'],{maxResults:81}),batch(['policy'],{maxResults:-1}),batch(['policy'],{maxResults:1.5}),batch(['policy'],{maxResults:'4'}),{type:'auto-gloss-lookup',words:'policy'}])assert.equal((await invalid.send(message)).ok,false);
assert.equal(invalid.loads.length,0);assert.equal(invalid.remoteCalls,0);
passed('invalid inputs fail before dictionary or remote access');

const retry=setup({firstIndexFailure:true});assert.equal((await retry.send(batch(['policy']))).ok,false);assert.equal((await retry.send(batch(['policy']))).ok,true);
assert.equal(r.remoteCalls,0);assert.equal(personal.remoteCalls,0);assert.equal(unavailable.remoteCalls,0);assert.equal(retry.remoteCalls,0);
passed('local index loading remains retryable and every automatic dictionary test makes zero model calls');

const lookup=await r.send({type:'lookup',text:'door'});assert.equal(lookup.ok,true);
assert.ok(lookup.lookup.dictVersion.includes(supplement.version));
passed('dictionary supplement identity participates in lookup and downstream sense cache version');
// 1.5.0: the gloss shown before any model answer is the word's most common dictionary sense, not the first listed one.
{
  const common=setup(),answer=await common.send(batch(['calculus','mere','outlier']));
  const shown=Object.fromEntries(answer.results.map(row=>[row.word,row]));
  assert.equal(shown.calculus.displayGloss,'微积分学');assert.equal(shown.calculus.displaySource,'preferred_common_sense');assert.equal(shown.calculus.rawGloss,'结石；微积分学');
  assert.equal(shown.mere.displayGloss,'仅仅的');assert.equal(shown.outlier.displayGloss,'异常值');
  const table=JSON.parse(fs.readFileSync(path.join(project,'extension/gloss-preferred.json'),'utf8')).entries;
  assert.ok(Object.keys(table).length>10000);
  assert.ok(Object.values(table).every(gloss=>typeof gloss==='string'&&/[\u3400-\u9fff]/.test(gloss)&&[...gloss].length<=24&&!/[A-Za-z]{2,}/.test(gloss)));
  passed('common-sense preview: calculus/mere/outlier show their usual meaning, the raw dictionary gloss is kept, every table entry is a short Chinese gloss');
}
// 1.4.0: a fresh install uses the learner table from its first page (the 1.1.1 staged start is gone).
{
  const fresh=setup({sessions:0});const send=(m,url)=>new Promise(r=>fresh.listener(m,{url,tab:{id:1}},r));
  const first=await send(batch(['oxygen','amendment']),'https://a.example/1');
  assert.ok(fresh.loads.includes('difficulty-v3.json'),'first page loads the difficulty table');
  assert.match(first.results[0].selectionEvidence.find(e=>e.type==='learner_model').item.source,/^difficulty-v3/);
  assert.equal(first.results[1].suggested,true,'a C1 exam word is glossed on the very first page');
  passed('fresh install: the first page already uses the difficulty table');
}
// Vocabulary calibration (1.1 adaptive yes/no): the next word is chosen at the current estimate,
// pseudo-words catch indiscriminate "yes" answers, and a saved result changes the learner.
{
  const PSEUDO=new Set(['florbish','crandle','spruntive','mellidate','glorpen','tramblous','vintrify','quorble','bastrel','snorvish','dramplet','ostrible','framulate','wendigrate','crestive','sprindle']);
  // Simulated reader: knows a real word iff its general difficulty is below `cut`; answers v for pseudo-words.
  const table=JSON.parse(fs.readFileSync(path.join(project,'extension/difficulty-v3.json'),'utf8'));
  async function run(c,cut,pseudoAnswer){
    const answers=[];const asked=[];
    for(let i=0;i<40;i++){
      const next=await c.send({type:'calibration-next',answers,level:'cet4'});assert.equal(next.ok,true);
      if(next.done)break;assert.ok(next.word&&!asked.includes(next.word),'no repeated item');asked.push(next.word);
      const v=PSEUDO.has(next.word)?pseudoAnswer:(table.gen[next.word]/100<cut?'know':'unknown');answers.push({word:next.word,v});
    }
    return {answers,asked};
  }
  const c=setup();const strong=await run(c,1.0,'know');
  assert.equal(strong.answers.length,30);assert.equal(strong.asked.filter(w=>PSEUDO.has(w)).length,4);
  const careless=await c.send({type:'calibration-submit',answers:strong.answers});assert.equal(careless.saved,false);assert.ok(careless.falseAlarm>0.25);
  const honest=await run(c,1.0,'unknown');
  const high=await c.send({type:'calibration-submit',answers:honest.answers});assert.equal(high.saved,true);
  assert.ok(high.theta.cet4>-1,`a strong reader is estimated well above the CET-4 default (${high.theta.cet4})`);
  // adaptivity: a weak reader is asked easier words than a strong one
  const c2=setup();const weak=await run(c2,-2.5,'unknown');
  const mean=list=>list.filter(w=>!PSEUDO.has(w)).map(w=>table.gen[w]/100).reduce((a,b)=>a+b,0)/list.filter(w=>!PSEUDO.has(w)).length;
  assert.ok(mean(weak.asked.slice(10))<mean(honest.asked.slice(10)),'items adapt to the reader');
  const low=await c2.send({type:'calibration-submit',answers:weak.answers});assert.equal(low.saved,true);
  assert.ok(low.theta.cet4<high.theta.cet4);
  const words=['distribution','approach','hypothesis','substantial','convict','mandate','incense','extract'];
  const before=(await setup().send(batch(words))).results.filter(row=>row.suggested).length;
  const afterHigh=(await c.send(batch(words))).results.filter(row=>row.suggested).length;
  const afterLow=(await c2.send(batch(words))).results.filter(row=>row.suggested).length;
  assert.ok(afterHigh<before&&afterLow>before,`calibration moves gloss amount both ways (${afterLow} > ${before} > ${afterHigh})`);
  assert.equal((await c.send({type:'calibration-submit',answers:honest.answers.slice(0,5)})).ok,false,'too few answers are refused');
  passed('adaptive calibration: 30 items incl. 4 pseudo-words, careless answering rejected, items adapt, ability moves gloss amount both ways');
}
console.log(JSON.stringify({passed:true,scope:'Real generated resource integration and transport contracts; not personal-difficulty/semantic accuracy.',checks:checks.length,indexSha256:createHash('sha256').update(indexRaw).digest('hex'),resourcesVersion:resources.version,details:checks},null,2));
