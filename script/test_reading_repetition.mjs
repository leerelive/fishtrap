// Engineering fixtures only: priorities and meanings below are explicit mock
// inputs, not a claim about the reader or the model's semantic accuracy.
import assert from 'node:assert/strict';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {chromium} from 'playwright';
import {project,startFixtureServer,installMockRuntime} from './test_context_ui.mjs';

const fixture=await startFixtureServer();
const browser=await chromium.launch({channel:'chrome',headless:true});
const checks=[],errors=[];
const pass=name=>{checks.push(name);console.log('PASS '+name);};
const count=(page,word)=>page.locator(word?`[data-reading-word="${word}"]`:'[data-reading-word]').count();
async function reader(body,settings={}){
  const page=await browser.newPage({viewport:{width:1000,height:600}});
  page.on('pageerror',error=>errors.push(error.message));
  await installMockRuntime(page,settings);
  await page.addInitScript(()=>{
    const native=chrome.runtime.sendMessage.bind(chrome.runtime);
    chrome.runtime.sendMessage=(message,callback)=>{
      if(message.type!=='auto-gloss-lookup')return native(message,callback);
      window.__contextMock.calls.push({message:structuredClone(message)});
      const results=message.words.map(word=>{
        const key=word.toLowerCase();
        const suggested=['hypothesis','hypotheses','bank','falsifiability'].includes(key)||key.startsWith('rareword');
        return {word,normalizedWord:key,lemma:key==='hypotheses'?'hypothesis':key,
          suggested,translation:key==='bank'?'银行；河岸':'测试参考',displayGloss:key==='bank'?'银行':'测试参考',
          priorityScore:key==='rarewordcritical'?99:50,explanation:'明确的测试选词依据',
          selectionEvidence:key==='bank'?[
            {type:'learner_cefr',entries:[{source:'octanove10',level:'C1',pos:'n'},{source:'cefrj16',level:'A2',pos:'v'}],internalDebug:{schema:'not product text'}},
            {type:'corpus_frequency',combinedRank:900,combination:'internal-combination'},
            {type:'exam_membership',tags:['zk','gk']},{type:'ngsl_membership'},
            {type:'learner_level_unknown'}, {type:'unsupported_debug',value:{secret:'fixture-only'}}
          ]:[{kind:'fixture',source:'mock-priority'}]};
      });
      const response={ok:true,results};callback?.(response);return Promise.resolve(response);
    };
  });
  await page.goto(fixture.origin+'/data/context-ui-fixtures/reader.html');
  await page.setContent(`<meta charset="utf-8"><style>body{font:18px/1.8 Arial;margin:0;padding:16px}p{margin:0}</style>${body}`);
  await page.addStyleTag({url:fixture.origin+'/extension/content.css'});
  await page.addScriptTag({url:fixture.origin+'/extension/auto-gloss.js'});
  await page.addScriptTag({url:fixture.origin+'/extension/content.js'});
  return page;
}
const settle=page=>page.waitForTimeout(500);
try{
  const repeated=await reader('<p id="first">A hypothesis and hypothesis guide this paragraph.</p><p id="near">Another hypothesis recurs nearby.</p><div style="height:1300px"></div><p id="far">A hypothesis returns after a long reading distance.</p>');
  await repeated.waitForSelector('#far [data-reading-word="hypothesis"]');
  assert.equal(await repeated.locator('#first [data-reading-word="hypothesis"]').count(),1);
  assert.equal(await repeated.locator('#near [data-reading-word="hypothesis"]').count(),0);
  assert.equal(await repeated.locator('#far [data-reading-word="hypothesis"]').count(),1);
  assert.match(await repeated.locator('#far [data-reading-word]').getAttribute('data-reading-explanation'),/阅读距离.*再次提供词典参考/);
  assert.match(await repeated.locator('#first [data-reading-word]').getAttribute('data-reading-explanation'),/选词依据：\n· 明确的测试选词依据/);
  assert.equal((await repeated.evaluate(()=>window.__contextMock.calls)).filter(c=>c.message.type==='translate').length,0);
  pass('nearby repetitions stay sparse while the same lemma is annotated again after reading distance, with no model request');

  const density=await reader('<p id="first" style="min-height:700px">A hypothesis appears.</p><p id="later">A hypothesis appears again.</p>');
  await density.waitForSelector('#first [data-reading-word]');await settle(density);
  assert.equal(await density.locator('#later [data-reading-word]').count(),0);
  await density.evaluate(()=>Store.set({glossDensity:'dense'}));
  await density.waitForSelector('#later [data-reading-word]');
  assert.equal(await count(density,'hypothesis'),2);
  pass('density changes the reminder distance rather than a lifetime one-or-three occurrence cap');

  const resize=await reader('<p id="first" style="min-height:700px">A hypothesis appears.</p><p id="later">A hypothesis appears again.</p>');
  await resize.waitForSelector('#first [data-reading-word]');await settle(resize);
  assert.equal(await count(resize,'hypothesis'),1);
  const initialBatches=await resize.evaluate(()=>window.__contextMock.calls.filter(call=>call.message.type==='auto-gloss-lookup').length);
  await resize.setViewportSize({width:1000,height:400});
  await resize.waitForFunction(()=>document.querySelectorAll('[data-reading-word="hypothesis"]').length===2);
  await resize.setViewportSize({width:1000,height:600});
  await resize.waitForFunction(()=>document.querySelectorAll('[data-reading-word="hypothesis"]').length===1);await settle(resize);
  assert.equal(await resize.evaluate(()=>window.__contextMock.calls.filter(call=>call.message.type==='auto-gloss-lookup').length),initialBatches);
  assert.equal((await resize.evaluate(()=>window.__contextMock.calls)).filter(call=>call.message.type==='translate').length,0);
  pass('offline 600→400→600 resize recalculates reminder distance in both directions using cached lexical results and zero model requests');

  const protectedPage=await reader('<p id="protected">A hypothesis explains falsifiability.</p><p style="margin-top:700px">Another hypothesis appears.</p>');
  await protectedPage.waitForSelector('[data-reading-word="falsifiability"]');
  await protectedPage.locator('[data-reading-word="hypothesis"]').first().click();
  await protectedPage.waitForFunction(()=>document.querySelector('#local-gloss-host')?.shadowRoot?.querySelector('.sense-status')?.dataset.state==='resolved');
  await protectedPage.evaluate(()=>{
    window.__pinnedSource=document.querySelector('[data-reading-word="hypothesis"]');
    window.__selectedSource=document.querySelector('[data-reading-word="falsifiability"]');
    const range=document.createRange();range.selectNodeContents(window.__selectedSource.firstChild);
    getSelection().removeAllRanges();getSelection().addRange(range);
  });
  const beforeResizeCalls=await protectedPage.evaluate(()=>window.__contextMock.calls.length);
  await protectedPage.setViewportSize({width:900,height:400});await settle(protectedPage);await settle(protectedPage);
  assert.deepEqual(await protectedPage.evaluate(()=>({
    pinned:document.querySelector('[data-reading-word="hypothesis"]')===window.__pinnedSource,
    selected:document.querySelector('[data-reading-word="falsifiability"]')===window.__selectedSource,
    text:getSelection().toString(),
    card:document.querySelector('#local-gloss-host')?.shadowRoot?.querySelector('.sense-status')?.dataset.state
  })),{pinned:true,selected:true,text:'falsifiability',card:'resolved'});
  assert.equal(await protectedPage.evaluate(()=>window.__contextMock.calls.length),beforeResizeCalls);
  pass('offline reflow preserves the exact manually opened and selected annotation nodes, live selection and completed word card without new calls');

  const budget=await reader('<p>'+Array.from({length:9},(_,i)=>i===8?'rarewordcritical':'rareword'+String.fromCharCode(97+i)).join(' ')+'</p>');
  await budget.waitForSelector('[data-reading-word="rarewordcritical"]');
  // Nine running words -> density valve allows max(4, ceil(9*15%)) = 4 glosses.
  assert.equal(await count(budget),4);
  pass('within a paragraph the highest priority late word survives the visual budget');

  const name=index=>'rareword'+String.fromCharCode(97+Math.floor(index/26),97+index%26);
  const late=await reader(Array.from({length:220},(_,i)=>`<p style="min-height:90px" id="row${i}">${name(i)} remains.</p>`).join('')+'<p id="critical">rarewordcritical remains.</p>');
  await late.waitForSelector('#critical [data-reading-word="rarewordcritical"]',{timeout:20000});await settle(late);
  // v1.0: notes already shown are never evicted (no reading-position jumps); the
  // page ceiling is 400, so all 221 one-word paragraphs keep their gloss.
  assert.equal(await count(late),221);
  assert.equal(await late.locator('#critical [data-reading-word]').count(),1);
  assert.equal(await late.locator('#row0 [data-reading-word]').count(),1);
  const original=await late.locator('#row159').textContent();assert.ok(original.includes(name(159)));
  pass('late high-priority words are added without evicting earlier visible glosses');

  const prose=await reader('<nav><a id="nav" href="#destination">falsifiability</a></nav><a id="standalone" href="#destination">falsifiability</a><p>Read <a id="prose" href="#destination"><em>falsifiability</em></a> inside this paragraph.</p><p id="destination">Destination.</p>');
  await prose.waitForSelector('#prose [data-reading-word="falsifiability"]');
  assert.equal(await prose.locator('#nav [data-reading-word]').count(),0);
  assert.equal(await prose.locator('#standalone [data-reading-word]').count(),0);
  assert.equal(await prose.locator('#prose').getAttribute('href'),'#destination');
  await prose.locator('#prose [data-reading-word]').click();await settle(prose);
  assert.equal(await prose.evaluate(()=>location.hash),'#destination');
  assert.equal((await prose.evaluate(()=>window.__contextMock.calls)).filter(c=>c.message.mode==='context').length,0);
  await prose.locator('#prose [data-reading-word]').dblclick();await settle(prose);
  assert.equal((await prose.evaluate(()=>window.__contextMock.calls)).filter(c=>c.message.type==='reading-help-record').length,0);
  pass('prose links participate, menu/standalone links do not, and native navigation plus feedback safeguards remain intact');

  const contextual=await reader('<p id="banks">We rested on the bank of the river, then went to the bank to deposit cash.</p>');
  await contextual.waitForSelector('[data-reading-word="bank"]');
  assert.equal(await count(contextual,'bank'),1);
  await contextual.evaluate(origin=>Store.set({senseEnabled:true,senseAllowedSites:[origin]}),fixture.origin);
  await contextual.waitForFunction(()=>document.querySelectorAll('[data-reading-word="bank"]').length===2);
  const meanings=await contextual.evaluate(()=>{
    const api=window.__readingAutoGloss,candidates=api.candidates().filter(value=>value.lemma==='bank');
    return candidates.map((candidate,index)=>{
      const context=api.context(candidate.id);
      const applied=api.applyContext(candidate.id,context,{sense:{status:'resolved',validated:true,gloss:index?'银行':'河岸',evidence:context.context,meaningSource:'dictionary'}});
      return {start:context.targetStart,end:context.targetEnd,applied};
    });
  });
  assert.ok(meanings.every(value=>value.applied));assert.notEqual(meanings[0].start,meanings[1].start);
  assert.deepEqual(await contextual.locator('#banks [data-local-gloss]').allTextContents(),['河岸','银行']);
  for(const title of await contextual.locator('#banks [data-reading-word]').evaluateAll(nodes=>nodes.map(node=>node.dataset.readingExplanation))){
    assert.match(title,/Octanove：C1 名词（词条参考，非本句义）/);
    assert.match(title,/CEFR-J：A2 动词（词条参考，非本句义）/);
    assert.match(title,/语料常见度仅作参考/);
    assert.ok(title.split('\n').filter(line=>line.startsWith('· ')).length<=5);
    assert.doesNotMatch(title,/[{}]|internalDebug|combinedRank|selectionEvidence|schema|priorityScore|近邻重复只保留/);
    assert.match(title,/重复策略：逐出现位置判断本句义，不跨位置套用/);
  }
  pass('authorized contextual mode keeps two occurrences of one lemma and applies each validated fixture sense only at its exact target');

  await repeated.evaluate(()=>Store.set({glossEnabled:false}));
  await repeated.waitForFunction(()=>!document.querySelector('[data-reading-word]'));
  assert.equal(await repeated.locator('#first').textContent(),'A hypothesis and hypothesis guide this paragraph.');
  assert.equal(await repeated.locator('#far').textContent(),'A hypothesis returns after a long reading distance.');
  pass('disabling the new selection policy restores all original prose');

  assert.deepEqual(errors,[]);
  await mkdir(project+'/logs',{recursive:true});
  const sha256=createHash('sha256').update(await readFile(project+'/extension/auto-gloss.js')).digest('hex');
  await writeFile(project+'/logs/reading-repetition-ui.json',JSON.stringify({at:new Date().toISOString(),scope:'isolated headless Chrome; explicit mock priorities and contextual outputs; no real model or personal knowledge claims',sha256,checks,errors},null,2));
  console.log(JSON.stringify({checks:checks.length,errors}));
}finally{await browser.close();await fixture.close();}
