#!/usr/bin/env node
// Replay real packaged data without model/network access. Output is evidence for
// direct content review, not a script-generated semantic accuracy judgement.
import fs from 'node:fs/promises';
import path from 'node:path';
import vm from 'node:vm';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const project = path.resolve(import.meta.dirname, '..');
const extension = path.join(project, 'extension');
const label = process.argv[2];
assert.match(label || '', /^[a-z0-9][a-z0-9.-]{0,70}$/);
assert.ok(!label.includes('..'));
const output = path.join(project, 'logs', 'reading-policy-audit', label);
await fs.mkdir(path.dirname(output), {recursive: true});
await fs.mkdir(output); // Refuse to overwrite earlier results.
const words = ['activist','incorrectly','correct','incorrect','bank','policy','script','digraph','ligature','denomination',
  'meticulous','ostensibly','counterfactual','epistemic','parsimonious','elephant','deer','door','oxygen','county','porridge',
  'gravitational','photosynthesis','biodiversity','algorithm','neuroscience','genus','species','checked','studied','invented',
  'harnesses','went','saw','economy','economic','economically','transparency','transparent','obfuscation','ubiquitous',
  'coherent','subtle','river','deposit','insurance','threshold','measurement'];
let listener, remoteCalls = 0;
const loads = [];
const context = {performance, AbortSignal, console,
  chrome: {runtime: {getURL: name => `chrome-extension://audit/${name}`, onMessage: {addListener: fn => {listener=fn;}}}},
  fetch: async input => {
    const url = String(input), prefix = 'chrome-extension://audit/';
    if (!url.startsWith(prefix)) {remoteCalls++; throw Error('Network/model forbidden in policy audit');}
    const relative = url.slice(prefix.length);
    assert.ok(!relative.includes('..') && !path.isAbsolute(relative));
    loads.push(relative);
    try {const raw=await fs.readFile(path.join(extension, relative), 'utf8');return {ok:true,json:async()=>JSON.parse(raw)};}
    catch {return {ok:false,status:404};}
  }};
vm.createContext(context);
const source = (await fs.readFile(path.join(extension,'store.js'),'utf8'))+'\n'+(await fs.readFile(path.join(extension, 'background.js'), 'utf8'));
vm.runInContext(source, context);
const send = message => new Promise(resolve => listener(message, {}, resolve));
const batches = [];
for (const level of ['cet4','cet6']) {
  const response = await send({type:'auto-gloss-lookup',words,level,maxResults:80});
  assert.equal(response.ok,true,response.error);
  batches.push({level,response});
}
assert.equal(remoteCalls,0);
const result={at:new Date().toISOString(),scope:'48 words x two reading presets, actual packaged data, zero network/model; author must directly review content and limits',
  backgroundSha256:createHash('sha256').update(source).digest('hex'),words,remoteCalls,loads,batches};
await fs.writeFile(path.join(output,'raw.json'),JSON.stringify(result,null,2)+'\n');
for(const batch of batches) for(const row of batch.response.results) console.log(JSON.stringify({level:batch.level,word:row.normalizedWord,
  lemma:row.lemma,suggested:row.suggested,score:row.priorityScore,cefr:row.cefrLevelRange,gloss:row.displayGloss,
  reason:row.selectionReason,morphology:row.selectionEvidence?.filter(e=>e.type==='supported_adverb_derivation'),resourceStatus:row.resourceStatus}));
console.log(JSON.stringify({output,words:words.length,decisions:batches.reduce((n,b)=>n+b.response.results.length,0),remoteCalls}));
