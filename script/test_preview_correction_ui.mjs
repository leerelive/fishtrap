// Synthetic Chinese labels test selection/ownership/state mechanics, not semantics.
import assert from 'node:assert/strict';import {chromium} from 'playwright';
import {project,launchOptions,startFixtureServer,installMockRuntime} from './test_context_ui.mjs';
import {writeFile,mkdir} from 'node:fs/promises';
const server=await startFixtureServer(),browser=await chromium.launch(launchOptions),page=await browser.newPage({viewport:{width:1100,height:900}}),checks=[];
try{
 await installMockRuntime(page,{autoContext:false,senseEnabled:true,senseAllowedSites:[server.origin]});
 await page.addInitScript(()=>{
  window.__previewMock={pending:[],calls:[]};const native=chrome.runtime.sendMessage.bind(chrome.runtime);
  chrome.runtime.sendMessage=(message,callback)=>{
   if(message.type==='auto-gloss-lookup'){
    const response={ok:true,results:message.words.map(word=>({word,normalizedWord:word.toLowerCase(),lemma:word.toLowerCase(),suggested:['suspect','substantial','programming','feedback','loop'].includes(word),translation:'n. 初始名词参考',displayGloss:'初始名词参考',previewCandidates:[{id:'n',pos:'n',gloss:'名词预览'},{id:'v',pos:'v',gloss:'动词预览'},{id:'a',pos:'adj',gloss:'形容预览'}]})),phrasePreviews:[{phrase:'computer programming',translation:'词组测试参考',displayGloss:'词组预览'},{phrase:'feedback loop',translation:'环路测试参考',displayGloss:'环路预览'}]};callback?.(response);return Promise.resolve(response);
   }
   if(message.type==='translate-context-batch'||message.type==='translate'&&message.mode==='context'){window.__previewMock.calls.push(...(message.targets||[message]));return new Promise(resolve=>window.__previewMock.pending.push(()=>{const single=target=>({id:target.id,ok:true,sense:{status:'resolved',validated:true,gloss:target.text==='suspect'?'动词预览':'纠正后短义',evidence:target.context}});const result=message.targets?{ok:true,results:message.targets.map(single)}:single(message);callback?.(result);resolve(result);}));}
   return native(message,callback);
  };
 });
 await page.goto(server.origin+'/data/context-ui-fixtures/reader.html');await page.setContent('<p>Researchers suspect that the effect is real.</p><p>A substantial improvement follows.</p><p>We study computer programming and a feedback loop.</p><p><math><mi>programming</mi></math></p>');
 await page.addStyleTag({path:project+'/extension/content.css'});for(const f of ['auto-gloss.js','content.js','progressive-gloss.js'])await page.addScriptTag({path:project+'/extension/'+f});
 await page.waitForFunction(()=>window.__previewMock.pending.length===1);
 assert.equal(await page.locator('[data-reading-word="suspect"] [data-local-gloss]').textContent(),'动词预览');
 assert.equal(await page.locator('[data-reading-word="substantial"] [data-local-gloss]').textContent(),'形容预览');checks.push('local syntax hints select a Chinese preview by fixture POS before any model reply');
 assert.equal(await page.locator('[data-reading-surface="computer programming"]').count(),1);assert.equal(await page.locator('[data-reading-surface="feedback loop"]').count(),1);assert.equal(await page.locator('[data-reading-surface="programming"]').count(),0);assert.equal(await page.locator('math [data-reading-word]').count(),0);checks.push('dictionary phrase is one target, no overlapping fragment or math annotation');
 await page.evaluate(()=>{window.__sourceBefore=document.querySelector('[data-reading-word="suspect"]').firstChild;window.__previewMock.pending.splice(0).forEach(fn=>fn());});await page.waitForSelector('[data-reading-correction="confirmed"]');
 assert.equal(await page.evaluate(()=>window.__sourceBefore===document.querySelector('[data-reading-word="suspect"]').firstChild),true);checks.push('same short meaning is confirmed without replacing original source node');
 await page.waitForFunction(()=>window.__previewMock.pending.length===1);await page.evaluate(()=>window.__previewMock.pending.splice(0).forEach(fn=>fn()));await page.waitForSelector('[data-reading-correction="corrected"]');checks.push('different short meaning corrects only the note and records correction state');
 const payloads=await page.evaluate(()=>window.__previewMock.calls);for(const m of payloads)assert.equal(m.context.slice(m.targetStart,m.targetEnd),m.text);
 await page.locator('[data-reading-surface="computer programming"]').click();await page.waitForFunction(()=>document.querySelector('#local-gloss-host').shadowRoot.querySelector('.dictionary-gloss'));checks.push('phrase click still opens the original-context word card');
 await mkdir(project+'/logs',{recursive:true});await writeFile(project+'/logs/preview-correction-ui.json',JSON.stringify({checks},null,2));console.log(JSON.stringify({passed:true,checks}));
}finally{await browser.close();await server.close();}
