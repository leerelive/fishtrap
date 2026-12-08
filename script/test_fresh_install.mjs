// Live, end to end, as a new user: an extension copy with NO private defaults, everything set through the popup.
//   node script/test_fresh_install.mjs <connection.json> <out.json> [article-url]
// connection.json = {format:'openai',endpoint,model,apiKey}. The key is typed into the popup like a user would;
// it is never printed or written to the output. Isolated profile; your own Chrome is not touched.
// Not covered: Chrome's own host-permission prompt (automation cannot click it; the copy is pre-granted that one host).
import assert from 'node:assert/strict';
import {mkdtemp,rm,cp,readFile,writeFile} from 'node:fs/promises';
import os from 'node:os';import path from 'node:path';
import {chromium} from 'playwright';
const [connectionFile,outFile,articleUrl='https://en.wikipedia.org/wiki/Transformer_(deep_learning_architecture)']=process.argv.slice(2);
const connection=JSON.parse(await readFile(connectionFile,'utf8')),source=new URL('../extension',import.meta.url).pathname;
const work=await mkdtemp(path.join(os.tmpdir(),'gloss-fresh-')),extension=path.join(work,'extension'),checks=[],shots=path.dirname(path.resolve(outFile));
await cp(source,extension,{recursive:true,filter:name=>!/(connection\.local|local-update)\.json$/.test(name)});
const manifest=JSON.parse(await readFile(path.join(extension,'manifest.json'),'utf8'));
assert.deepEqual(manifest.host_permissions.filter(host=>!/127\.0\.0\.1/.test(host)),[],'tracked manifest must name no private server');
manifest.host_permissions.push(new URL(connection.endpoint).origin+'/*');await writeFile(path.join(extension,'manifest.json'),JSON.stringify(manifest));
// Right after the extension reloads itself its pages are refused for a moment.
const open=async(context,url)=>{for(let i=0;;i++){const page=await context.newPage();try{await page.goto(url);return page;}catch(error){await page.close().catch(()=>{});if(i>=20)throw error;await new Promise(resolve=>setTimeout(resolve,1500));}}};
const pass=name=>{checks.push(name);console.log('PASS '+name);};let context;
try{
 context=await chromium.launchPersistentContext(path.join(work,'profile'),{headless:false,acceptDownloads:true,viewport:{width:1280,height:900},args:['--headless=new',`--disable-extensions-except=${extension}`,`--load-extension=${extension}`]});
 const worker=context.serviceWorkers()[0]||await context.waitForEvent('serviceworker'),id=new URL(worker.url()).host;
 await worker.evaluate(()=>{const native=globalThis.fetch.bind(globalThis);globalThis.__posts=[];globalThis.fetch=async(input,options)=>{if(options?.method==='POST')globalThis.__posts.push(new URL(String(input)).host);return native(input,options);};});
 const popup=await context.newPage();await popup.goto(`chrome-extension://${id}/popup.html`);
 await popup.waitForFunction(()=>/尚未配置/.test(document.getElementById('connection-meta').textContent));
 assert.equal(await popup.inputValue('#connection-endpoint'),'');assert.equal(await popup.inputValue('#connection-format'),'openai');
 pass('new install: no connection, no address prefilled, OpenAI-compatible format preselected');

 // 1. Before any model is configured the page still gets dictionary glosses.
 const page=await context.newPage();await page.goto(articleUrl,{waitUntil:'domcontentloaded',timeout:45000});
 await page.waitForSelector('[data-reading-word]',{timeout:30000});await page.waitForTimeout(6000);
 const offline=await page.locator('[data-reading-word]').evaluateAll(nodes=>({words:nodes.length,withNote:nodes.filter(el=>el.querySelector('[data-local-gloss]')?.textContent).length,context:nodes.filter(el=>el.dataset.readingSense==='context').length}));
 assert.ok(offline.withNote>=10,'dictionary glosses without a model');assert.equal(offline.context,0);
 const remote=(await worker.evaluate(()=>globalThis.__posts));assert.equal(remote.length,0,'no model request at all, not even to this machine, before a model is configured');
 pass(`without a model: ${offline.withNote} dictionary glosses on a real article, no request to any remote host`);

 // 2. Presets fill the form; a wrong key is reported as a key problem.
 await popup.bringToFront();await popup.selectOption('#connection-preset','DeepSeek');
 assert.match(await popup.inputValue('#connection-endpoint'),/^https:\/\/api\.deepseek\.com\//);assert.ok(await popup.inputValue('#connection-model'));
 pass('provider preset fills address and model name');
 const fill=async key=>{await popup.selectOption('#connection-preset','');await popup.selectOption('#connection-format','openai');await popup.fill('#connection-endpoint',connection.endpoint);await popup.fill('#connection-model',connection.model);await popup.fill('#connection-api-key',key);await popup.evaluate(()=>{document.getElementById('connection-result').textContent='';});await popup.click('#connection-save');await popup.waitForFunction(()=>/已保存|失败|拒绝|请/.test(document.getElementById('connection-result').textContent));};
 const result=()=>popup.textContent('#connection-result');
 await fill('sk-definitely-wrong-key-000000000000');assert.match(await result(),/已保存/);
 await popup.evaluate(()=>{document.getElementById('connection-result').textContent='';});await popup.click('#connection-test');await popup.waitForFunction(()=>{const text=document.getElementById('connection-result').textContent;return text&&!/正在处理/.test(text);});
 assert.match(await result(),/密钥/,'wrong key must be named as the problem: '+await result());
 pass('wrong key: the popup says the service rejected the key');
 await fill(connection.apiKey);assert.match(await result(),/已保存/);await popup.evaluate(()=>{document.getElementById('connection-result').textContent='';});await popup.click('#connection-test');await popup.waitForFunction(()=>/已连接|失败|拒绝/.test(document.getElementById('connection-result').textContent));
 assert.match(await result(),/已连接词义模型/,await result());
 assert.equal(await popup.inputValue('#connection-api-key'),'');assert.equal((await popup.content()).includes(connection.apiKey),false,'key must not be echoed into the popup');
 pass('right key typed into the popup: saved, test passes, key not echoed back');

 // 3. The same article now gets sentence-level corrections from that provider.
 await page.bringToFront();await page.reload({waitUntil:'domcontentloaded'});await page.waitForSelector('[data-reading-word]',{timeout:30000});
 await page.waitForFunction(()=>document.querySelectorAll('[data-reading-word][data-reading-sense="context"]').length>=8,null,{timeout:90000});
 const live=await page.locator('[data-reading-word][data-reading-sense="context"]').evaluateAll(nodes=>nodes.slice(0,12).map(el=>el.dataset.readingSurface+'='+(el.querySelector('[data-local-gloss]')?.textContent||'')));
 assert.ok((await worker.evaluate(()=>globalThis.__posts)).includes(new URL(connection.endpoint).host));
 await page.screenshot({path:path.join(shots,'fresh-install-article.png')});
 pass('after configuring: sentence-level glosses arrive from the configured provider ('+live.slice(0,6).join('，')+')');

 // 4. Cards reuse the same connection with one click.
 await popup.bringToFront();await popup.reload();await popup.evaluate(()=>{document.querySelector('.reader-connection').open=true;});
 await popup.click('#reader-same');await popup.waitForFunction(()=>/已改用|请先|失败/.test(document.getElementById('reader-result').textContent));
 assert.match(await popup.textContent('#reader-result'),/已改用/);
 await popup.click('#reader-test');await popup.waitForFunction(()=>/连接正常|失败|无效|错误|繁忙|超时|连不上/.test(document.getElementById('reader-result').textContent),null,{timeout:60000});
 assert.match(await popup.textContent('#reader-result'),/连接正常/,await popup.textContent('#reader-result'));
 await page.bringToFront();await page.reload({waitUntil:'domcontentloaded'});
 const tab=await page.waitForFunction(()=>{const host=[...document.querySelectorAll('*')].find(el=>el.tagName.toLowerCase().includes('reading-reader')||el.id==='reading-reader-layer'||el.className==='reading-reader-layer');return Boolean(host);},null,{timeout:90000}).then(()=>true,()=>false);
 await page.screenshot({path:path.join(shots,'fresh-install-card.png')});
 pass('cards: one click copies the gloss connection, test passes'+(tab?', card tab appears on the article':'; card tab not detected by this script (see screenshot)'));

 // 5. My data: usage, export without the key, restore into storage, erase.
 const data=await context.newPage();await data.goto(`chrome-extension://${id}/data.html`);
 await data.waitForFunction(()=>/请求 \d+ 次/.test(document.getElementById('usage').textContent),null,{timeout:15000});
 const usage=await data.textContent('#usage');
 await popup.evaluate(()=>Store.set({wordsKnown:['fresh','install']}));
 const [download]=await Promise.all([data.waitForEvent('download'),data.click('#export')]);const saved=path.join(work,'backup.json');await download.saveAs(saved);
 const text=await readFile(saved,'utf8'),backup=JSON.parse(text);assert.equal(text.includes(connection.apiKey),false);assert.deepEqual(backup.data.wordsKnown,['fresh','install']);assert.equal(Object.hasOwn(backup.data,'connection'),false);
 pass('my data: '+usage.trim()+' Export downloaded, contains records and no key');
 await data.click('#clear-cache');await data.waitForFunction(()=>/已清除模型结果缓存/.test(document.getElementById('result').textContent));
 await data.waitForFunction(()=>document.getElementById('cached').textContent.trim()==='0 条');
 pass('clearing the model-result cache leaves 0 cached results');
 await popup.evaluate(()=>Store.set({wordsKnown:[]}));
 // chrome.runtime.reload() takes a command-line-loaded extension away for good under automation, so the reload call
 // itself is recorded instead of executed here; what it is for (dropping stale in-memory copies) is not tested.
 const stubReload=page=>page.evaluate(()=>{chrome.runtime.reload=()=>{window.__reloadAsked=true;};});
 await stubReload(data);
 await data.setInputFiles('#file',saved);await data.waitForFunction(()=>/已导入 \d+ 项/.test(document.getElementById('result').textContent));
 await data.waitForFunction(()=>window.__reloadAsked===true,null,{timeout:8000});
 const restored=await data.evaluate(()=>Store.get({wordsKnown:[]}));assert.deepEqual(restored.wordsKnown,['fresh','install']);
 pass('import restores the records and asks the extension to reload');
 const data2=await open(context,`chrome-extension://${id}/data.html`);data2.on('dialog',dialog=>dialog.accept());await stubReload(data2);
 await data2.click('#clear-all');await data2.waitForFunction(()=>/已清除全部数据/.test(document.getElementById('result').textContent));await data2.waitForFunction(()=>window.__reloadAsked===true,null,{timeout:8000});
 const popup2=await open(context,`chrome-extension://${id}/popup.html`);await popup2.waitForFunction(()=>/尚未配置|已配置/.test(document.getElementById('connection-meta').textContent));
 const left={keys:await popup2.evaluate(async()=>Object.keys(await Store.get(null)).filter(key=>!/^(localReadingUpdate|revGloss)/.test(key)))};
 assert.equal(left.keys.includes('wordsKnown'),false);
 assert.match(await popup2.textContent('#connection-meta'),/尚未配置/);assert.equal(await popup2.inputValue('#connection-endpoint'),'');
 pass('clear everything: settings gone ('+left.keys.length+' keys left), stored key and address gone');
 await writeFile(outFile,JSON.stringify({passed:true,at:new Date().toISOString(),version:manifest.version,model:connection.model,checks,sampleGlosses:live},null,1));
}catch(error){for(const p of context?.pages()||[]){if(p.url().endsWith('popup.html'))console.log('popup says:',JSON.stringify(await p.evaluate(()=>[document.getElementById('connection-result').textContent,document.getElementById('connection-meta').textContent,document.getElementById('reader-result').textContent]).catch(()=>null)));}await writeFile(outFile,JSON.stringify({passed:false,checks,failure:String(error.message||error).slice(0,600)},null,1));console.log('FAIL '+String(error.message||error).slice(0,600));process.exitCode=1;}
finally{await context?.close().catch(()=>{});await rm(work,{recursive:true,force:true});}
