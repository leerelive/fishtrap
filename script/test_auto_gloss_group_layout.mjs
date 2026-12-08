// Regression for grouped word/note wrapping and full-sentence targeting.
// Isolated Chromium and mocked extension runtime only; no real model calls.
// Usage: node script/test_auto_gloss_group_layout.mjs [--label NAME]
import assert from 'node:assert/strict';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {chromium} from 'playwright';
import {project,launchOptions,startFixtureServer,installMockRuntime} from './test_context_ui.mjs';
const args=process.argv.slice(2);
if(args.length&&!(args.length===2&&args[0]==='--label'&&/^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/.test(args[1])))throw new Error('Usage: node script/test_auto_gloss_group_layout.mjs [--label NAME]');
const label=args[1]||'',artifactStem='auto-gloss-group-css'+(label?'-'+label:'');
await mkdir(project+'/logs',{recursive:true});
const fixture=await startFixtureServer(),browser=await chromium.launch(launchOptions),checks=[],errors=[];
const long='abcdefghijklmnopqrstuvwxyzabcdefghij';assert.equal(long.length,36);
const sentences={supermassive:'Astronomers discover a supermassive black hole in this distant galaxy.',[long]:`Researchers examine ${long} carefully within the complete original sentence.`};
try{
 for(const width of [1280,390]){
  const page=await browser.newPage({viewport:{width,height:850}});page.on('pageerror',e=>errors.push(e.message));
  await installMockRuntime(page,{autoContext:true});
  await page.addInitScript(()=>{const native=chrome.runtime.sendMessage.bind(chrome.runtime);chrome.runtime.sendMessage=(message,callback)=>{
   if(message.type!=='auto-gloss-lookup')return native(message,callback);
   window.__contextMock.calls.push({message:structuredClone(message)});
   const response={ok:true,results:message.words.map(word=>({word,normalizedWord:word,lemma:word,suggested:word==='supermassive'||word==='abcdefghijklmnopqrstuvwxyzabcdefghij',translation:'原始完整词典释义',displayGloss:word==='supermassive'?'特大质量的':'一二三四五六七八九十一二'}))};
   callback?.(response);return Promise.resolve(response);
  };});
  await page.goto(fixture.origin+'/data/context-ui-fixtures/reader.html');
  await page.setContent(`<meta charset="utf-8"><style>*{box-sizing:border-box}body{margin:0;padding:24px;font:20px/1.8 Arial,sans-serif}p{margin:24px 0}#ordinary{max-inline-size:250px}#long{max-inline-size:520px}</style><p id="ordinary">${sentences.supermassive}</p><p id="long">${sentences[long]}</p>`);
  await page.addStyleTag({url:fixture.origin+'/extension/content.css'});
  await page.addScriptTag({url:fixture.origin+'/extension/auto-gloss.js'});await page.addScriptTag({url:fixture.origin+'/extension/content.js'});
  await page.waitForSelector(`[data-reading-word="${long}"]`);
  const layout=await page.evaluate(()=>({documentFits:document.documentElement.scrollWidth<=innerWidth+1,words:Array.from(document.querySelectorAll('[data-reading-word]')).map(word=>{
   const note=word.querySelector('[data-local-gloss="auto-note"]'),range=document.createRange();range.selectNodeContents(note);
   const a=word.getBoundingClientRect(),p=word.parentElement.getBoundingClientRect();return {word:word.dataset.readingWord,display:getComputedStyle(word).display,noteWhiteSpace:getComputedStyle(note).whiteSpace,noteRects:range.getClientRects().length,within:a.left>=p.left-1&&a.right<=p.right+1,width:a.width,parentWidth:p.width};
  })}));
  assert.equal(layout.documentFits,true);assert.equal(layout.words.length,2);for(const word of layout.words){assert.equal(word.display,'inline-block');assert.equal(word.noteWhiteSpace,'nowrap');assert.equal(word.noteRects,1);assert.equal(word.within,true);}
  checks.push({width,layout});
  for(const word of ['supermassive',long]){
   const point=await page.evaluate(word=>{const el=document.querySelector(`[data-reading-word="${word}"]`);const r=document.createRange();r.setStart(el.firstChild,0);r.setEnd(el.firstChild,1);const rect=r.getBoundingClientRect();return {x:rect.left+2,y:rect.top+rect.height/2};},word);
   await page.mouse.click(point.x,point.y);await page.waitForFunction(word=>window.__contextMock.calls.some(x=>x.message.mode==='context'&&x.message.text===word),word);
   const call=await page.evaluate(word=>window.__contextMock.calls.find(x=>x.message.mode==='context'&&x.message.text===word).message,word);
   assert.equal(call.context,sentences[word]);assert.equal(call.context.slice(call.targetStart,call.targetEnd),word);assert.equal(/[\u3400-\u9fff]/.test(call.context),false);
   checks.push({width,word,context:call.context,targetStart:call.targetStart,targetEnd:call.targetEnd});await page.keyboard.press('Escape');
  }
  await page.screenshot({path:project+`/logs/${artifactStem}-${width}.png`,fullPage:true});await page.close();
 }
 assert.deepEqual(errors,[]);const hash=createHash('sha256').update(await readFile(project+'/extension/content.css')).digest('hex');
 await writeFile(project+`/logs/${artifactStem}.json`,JSON.stringify({at:new Date().toISOString(),label,scope:'isolated Chromium, mocked runtime, real trusted clicks, no real model or user Chrome',browser:browser.version(),cssSha256:hash,checks,errors},null,2));console.log(JSON.stringify({pass:true,label,checks:checks.length,hash,errors,receipt:project+`/logs/${artifactStem}.json`}));
}finally{await browser.close();await fixture.close();}
