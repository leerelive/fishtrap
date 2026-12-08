// Mocked transport. Checks the wire contract of the word-gloss model in OpenAI-compatible mode
// (any provider's API key), and that the Ollama mode is unchanged. Not a check of gloss quality.
import fs from 'node:fs';import vm from 'node:vm';import assert from 'node:assert/strict';
const root=new URL('../',import.meta.url),source=fs.readFileSync(new URL('extension/store.js',root),'utf8')+'\n'+fs.readFileSync(new URL('extension/background.js',root),'utf8');
function setup(connection,kind='valid'){
 let listener;const calls=[],stored={senseAllSites:false,senseAllowedSites:['https://test.example'],...(connection?{connection}:{})};
 const sandbox={performance,AbortSignal,URL,setTimeout,clearTimeout,Intl,chrome:{runtime:{id:'test',getURL:name=>'chrome-extension://test/'+name,onMessage:{addListener:fn=>listener=fn}},storage:{local:{get:(defaults,cb)=>{const value={...defaults,...stored};cb?.(value);return Promise.resolve(value);},set:(value,cb)=>{Object.assign(stored,value);cb?.();return Promise.resolve();},remove:(key,cb)=>{delete stored[key];cb?.();return Promise.resolve();}}}},fetch:async(url,options={})=>{
  if(url.startsWith('chrome-extension:')){const name=new URL(url).pathname;if(name==='/connection.local.json')return {ok:false,status:404};const file=new URL('extension'+name,root);return fs.existsSync(file)?{ok:true,json:async()=>JSON.parse(fs.readFileSync(file,'utf8'))}:{ok:false,status:404};}
  const body=options.body?JSON.parse(options.body):null;calls.push({url,headers:options.headers||{},body});
  if(kind==='denied')return {ok:false,status:401,headers:{get:()=>null}};
  if(!body)return {ok:true,json:async()=>({models:[{name:'qwen3.5:9b'}]})};
  let text='好';
  const user=body.messages[body.messages.length-1].content;
  if(user.startsWith('{')){const data=JSON.parse(user);
   text=JSON.stringify({sentences:Object.fromEntries(data.sentences.map(row=>[row.id,'测试整句译文'])),results:Object.fromEntries(data.targets.map(input=>[input.id,{status:'resolved',pos:'n',gloss:'测试短义',candidateId:null,evidence:data.contexts[input.contextId],meaningSource:'model_supplement',scope:'word',phrase:input.target}]))});
   if(kind==='fenced')text='```json\n'+text+'\n```';}
  else if(body.messages[0].content.includes('翻译成中文'))text='这是译文。';
  if(String(url).includes('/api/'))return {ok:true,json:async()=>({message:{content:text},done_reason:'stop'})};
  return {ok:true,json:async()=>({choices:[{message:{role:'assistant',content:text},finish_reason:kind==='length'?'length':'stop'}]})};
 }};stored.meta={schema:2};stored.settings=stored;/* flat test fixture presented in the stored layout (extension/store.js) */vm.createContext(sandbox);vm.runInContext(source,sandbox);
 return {calls,stored,send:(message,sender={url:'https://test.example/article',tab:{id:1}})=>new Promise(resolve=>listener(message,sender,resolve))};
}
const endpoint='https://api.example.invalid/v1/chat/completions',openai={format:'openai',endpoint,model:'vendor-model-1',apiKey:'synthetic-key'};
const context='The government policy and research strategy guide the experiment.';
const targets=['policy','strategy'].map((text,index)=>({id:String(index),text,context,targetStart:context.indexOf(text),targetEnd:context.indexOf(text)+text.length}));
const batch={type:'translate-context-batch',targets,priority:'visible',clientRequestId:'batch'};

for(const kind of ['valid','fenced']){
 const run=setup(openai,kind),output=await run.send(batch);
 assert.equal(output.ok,true);assert.ok(output.results.every(row=>row.sense.validated),kind);assert.equal(run.calls.length,1);
 const call=run.calls[0];
 assert.equal(call.url,endpoint);assert.equal(call.headers.Authorization,'Bearer synthetic-key');
 assert.equal(call.body.model,'vendor-model-1');assert.deepEqual(call.body.response_format,{type:'json_object'});assert.equal(call.body.stream,false);assert.equal(call.body.temperature,0);assert.ok(call.body.max_tokens>=1024);
 for(const key of ['keep_alive','think','format','options'])assert.equal(Object.hasOwn(call.body,key),false,key);
 assert.match(call.body.messages[0].content,/JSON Schema：\{/);
}
let run=setup(openai),output=await run.send({type:'translate',text:'A short sentence to translate.',mode:'sentence'});
assert.equal(output.ok,true);assert.equal(output.translation,'这是译文。');assert.equal(Object.hasOwn(run.calls[0].body,'response_format'),false);
output=await run.send({type:'connection-test'},{id:'test',url:'chrome-extension://test/popup.html'});assert.equal(output.ok,true);assert.equal(output.format,'openai');assert.equal(output.model,'vendor-model-1');assert.equal(output.keyConfigured,true);assert.equal(JSON.stringify(output).includes('synthetic-key'),false);
run=setup(openai,'length');output=await run.send(batch);assert.ok(output.results.every(row=>row.sense.status==='uncertain'));
run=setup(openai,'denied');output=await run.send({type:'connection-test'},{id:'test',url:'chrome-extension://test/popup.html'});assert.equal(output.ok,false);assert.match(output.error,/密钥/);
run=setup({format:'openai',endpoint,apiKey:'k'});output=await run.send({type:'connection-get'},{id:'test',url:'chrome-extension://test/popup.html'});assert.equal(output.ok,false);

// Nothing configured: no request goes anywhere (not even to a local default address), for automatic and manual paths alike.
run=setup(null);output=await run.send(batch);assert.equal(run.calls.length,0);assert.ok(!output.ok||output.results.every(row=>!row.sense?.validated));
output=await run.send({type:'translate',text:'A short sentence to translate.',mode:'sentence'});assert.equal(output.ok,false);assert.equal(run.calls.length,0);
output=await run.send({type:'connection-test'},{id:'test',url:'chrome-extension://test/popup.html'});assert.equal(output.ok,false);assert.equal(run.calls.length,0);

// Saving from the popup: format and model are stored; the key is dropped when the host changes.
run=setup(openai);output=await run.send({type:'connection-save',endpoint:'https://other.example.invalid/v1/chat/completions',format:'openai',model:'m2'},{id:'test',url:'chrome-extension://test/popup.html'});
assert.equal(output.ok,true);assert.equal(output.model,'m2');assert.equal(output.keyConfigured,false);

// Ollama mode keeps its native request.
run=setup({endpoint:'https://ollama.example.invalid',apiKey:'k'});output=await run.send(batch);assert.ok(output.results.every(row=>row.sense.validated));
assert.equal(run.calls[0].url,'https://ollama.example.invalid/api/chat');assert.equal(run.calls[0].body.model,'qwen3.5:9b');assert.equal(run.calls[0].body.think,false);assert.ok(run.calls[0].body.format);
run=setup({endpoint:'https://ollama.example.invalid',apiKey:'k',model:'other:7b'});await run.send(batch);assert.equal(run.calls[0].body.model,'other:7b');
console.log(JSON.stringify({passed:true,checks:['unconfigured install sends no model request at all','OpenAI-compatible batch: exact address, Bearer key, own model name, JSON-object mode, schema in prompt, no Ollama-only fields','fenced JSON answers accepted','plain translation without JSON mode','connection test reports format/model and never the key','truncated answer leaves glosses uncertain','401 reported as a key problem','OpenAI format without a model name is rejected','saving to another host drops the stored key','Ollama mode unchanged; model name overridable']}));
