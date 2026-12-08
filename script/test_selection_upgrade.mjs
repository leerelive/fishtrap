// Actual unpacked extension and actual dictionary, isolated profiles and no model.
// The target cases are qualitative regression cases, not personal accuracy labels.
import assert from 'node:assert/strict';
import {constants} from 'node:fs';
import {cp,mkdtemp,rm,writeFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {chromium} from 'playwright';
import {project,launchOptions,startFixtureServer} from './test_context_ui.mjs';

const fixture=await startFixtureServer();
const workspace=await mkdtemp(path.join(os.tmpdir(),'reading-selection-'));
const current=path.join(project,'extension');
const baseline=path.join(workspace,'baseline');
const url=fixture.origin+'/selection-upgrade';
const html=`<!doctype html><meta charset="utf-8"><style>body{font:18px/1.8 sans-serif;width:930px;padding:16px}p{margin:12px 0}</style>
<p id="paper1">We evaluate Dream-RSI on algorithm engineering, kernel optimization, mathematical optimization, and harness optimization.</p>
<p id="paper2">The second term measures the average number of completed sequential rounds per call across the budget sweep, thereby favoring policies that execute more calls in parallel.</p>
<p id="attribution">We assign credit to the hypotheses and then compare alternative explanations.</p>
<p id="ordinary">She borrowed money on credit and adjusted the harness on her horse.</p>
<p id="sense">A harness for the agent runs the tests. A harness for the horse is leather.</p>
<p id="short">Off-policy evaluation estimates how a different strategy performs.</p>
<p id="repeat">Alternative explanation and alternative explanations are the same term here.</p>
<p id="other">The insurance policy covers damage. We sat on a river bank and then went to the bank to deposit cash.</p>
<p id="edge">The web link is https://example.org/credit-assignment. The horse harness is sturdy.</p>
<div style="height:1200px"></div><p id="far">Another alternative explanation deserves attention.</p>
<pre id="excluded">credit assignment and harness optimization</pre>`;

async function run(extension, name){
  const profile=path.join(workspace,name);
  const browser=await chromium.launchPersistentContext(profile,{
    ...launchOptions,viewport:{width:1000,height:700},
    args:[`--disable-extensions-except=${extension}`,`--load-extension=${extension}`],
  });
  try{
    const worker=browser.serviceWorkers()[0]||await browser.waitForEvent('serviceworker');
    await worker.evaluate(async()=>{
      // The baseline build predates store.js: it reads the same settings as flat keys under their old names.
      if(typeof Store==='undefined')await chrome.storage.local.set({autoGlossEnabled:true,autoContext:false,inlineContextEnabled:false,contextCorrectionAllSites:false,
        pageTranslationEnabled:false,readingLevel:'cet4',glossDensity:'normal',knownWords:[]});
      else await Store.set({glossEnabled:true,autoContext:false,senseEnabled:false,senseAllSites:false,
        pageTranslationEnabled:false,readingLevel:'cet4',glossDensity:'normal',wordsKnown:[]});
      const localFetch=fetch.bind(globalThis);
      globalThis.remoteCount=0;
      globalThis.fetch=(input,options)=>{
        if(/^https?:/.test(String(input))){globalThis.remoteCount++;throw new Error('Offline comparison');}
        return localFetch(input,options);
      };
    });
    const page=await browser.newPage(),errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    await page.route(url,route=>route.fulfill({contentType:'text/html; charset=utf-8',body:html}));
    const snapshot=()=>page.locator('p,pre').evaluateAll(blocks=>blocks.map(node=>{
      const original=node.cloneNode(true);
      for(const note of original.querySelectorAll('[data-local-gloss]'))note.remove();
      return {id:node.id,text:original.textContent,notes:[...node.querySelectorAll('[data-reading-word]')].map(word=>({
        target:word.dataset.readingSurface,gloss:word.querySelector('[data-local-gloss="auto-note"]')?.textContent
      }))};
    }));
    await page.goto(url);
    await page.locator('#paper1 [data-reading-word]').first().waitFor();
    await page.waitForTimeout(650);
    const selected=await snapshot();
    assert.deepEqual(errors,[]);
    if(name==='current'){
      const span=(id,text)=>selected.find(block=>block.id===id).notes.find(note=>note.target===text);
      // v1.0 removed paper-specific hand-written units (overfitting guard): they are
      // no longer forced locally; the general phrase 'in parallel' replaces 并列.
      assert.ok(!span('paper1','harness optimization'));
      assert.ok(!span('paper2','budget sweep'));
      assert.notEqual(span('paper2','in parallel')?.gloss,'并列');
      assert.equal(span('attribution','credit')?.gloss,'贡献度');
      assert.ok(!span('ordinary','credit')&&!span('ordinary','harness'));
      assert.equal(span('short','Off-policy evaluation')?.gloss,'离策略评估');
      assert.ok(!span('repeat','Alternative explanation'));
      assert.ok(span('far','alternative explanation'));
      assert.equal(span('other','insurance policy')?.gloss,'保险单');
      assert.equal(span('other','river bank')?.gloss,'河岸');
      assert.deepEqual(selected.find(block=>block.id==='excluded').notes,[]);
      const credit=page.locator('#attribution [data-reading-surface="credit"]');
      await credit.click();
      await page.getByText('为什么提示这里',{exact:true}).click();
      await page.getByText('当前表达匹配已校订术语。',{exact:false}).waitFor();
      await page.getByRole('button',{name:'不再提示这个用法'}).click();
      await page.waitForFunction(()=>!document.querySelector('#attribution [data-reading-surface="credit"]'));
      assert.deepEqual(await worker.evaluate(async()=> (await Store.get('wordsKnown')).wordsKnown),['credit:attribution']);
      await page.locator('#sense').evaluate(block=>{
        const tail=[...block.childNodes].find(node=>node.nodeType===Node.TEXT_NODE&&node.nodeValue.startsWith(' for the agent'));
        tail.nodeValue=tail.nodeValue.replace(' for the agent',' for the horse');
      });
      await page.waitForFunction(()=>!document.querySelector('#sense [data-reading-surface="harness"]'));
      await worker.evaluate(()=>Store.set({wordsKnown:['off-policy','evaluation']}));
      await page.locator('#short [data-reading-surface="Off-policy evaluation"]').waitFor();
    }
    assert.equal(await worker.evaluate(()=>remoteCount),0);
    return selected;
  }finally{await browser.close();}
}

try{
  await cp(current,baseline,{recursive:true,mode:constants.COPYFILE_FICLONE});
  for(const name of ['auto-gloss.js','background.js','content.js']){
    // The pre-upgrade scripts are kept as files, so the test also runs in a checkout without the old history.
    await cp(path.join(project,'data/baselines/selection-upgrade',name),path.join(baseline,name));
  }
  const before=await run(baseline,'baseline');
  const after=await run(current,'current');
  assert.deepEqual(after.map(({id,text})=>({id,text})),before.map(({id,text})=>({id,text})));
  console.log(JSON.stringify({before,after},null,2));
}finally{
  await fixture.close();
  await rm(workspace,{recursive:true,force:true});
}
