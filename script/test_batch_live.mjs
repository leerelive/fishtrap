// Real Qwen through the existing installation; isolated Node VM, no daily CDP.
// Outputs original inputs/responses locally, never connection credentials.
import fs from 'node:fs/promises';import vm from 'node:vm';import path from 'node:path';import assert from 'node:assert/strict';
if(!process.argv.includes('--live')){console.log('Use --live to call the configured model on eight frozen arXiv targets.');process.exit(0);}
const root=path.resolve(new URL('../',import.meta.url).pathname),installed=(process.env.READING_GLOSS_INSTALL_DIR||new URL('../extension',import.meta.url).pathname);
const label=process.argv[process.argv.indexOf('--label')+1];assert.match(label,/^[a-z0-9-]+$/);assert.ok(label!=='--live');
const out=path.join(root,'logs/batch-0.8.1',label);await fs.mkdir(out,{recursive:false});
const receipt=JSON.parse(await fs.readFile(path.join(root,'logs/preview-native-arxiv-final/receipt.json'),'utf8'));
const targets=receipt.transport.posts.map((post,index)=>({id:String(index),text:post.target,context:post.context,targetStart:post.context.indexOf(post.target),targetEnd:post.context.indexOf(post.target)+post.target.length}));
function sentence(target){for(const part of new Intl.Segmenter('en',{granularity:'sentence'}).segment(target.context))if(part.index<=target.targetStart&&part.index+part.segment.length>=target.targetEnd)return part.segment.trim();return target.context;}
const groups=[];const remaining=[...targets];groups.push([remaining.shift()]);while(remaining.length){const first=remaining.shift(),group=[first];for(let i=0;i<remaining.length&&group.length<4;)if(sentence(remaining[i])===sentence(first))group.push(...remaining.splice(i,1));else i++;groups.push(group);}
const ordered=groups.flat();
const source=(await fs.readFile(path.join(root,'extension/store.js'),'utf8'))+'\n'+(await fs.readFile(path.join(root,'extension/background.js'),'utf8'));
async function run(mode){
 let listener;const posts=[],began=performance.now(),outputs=[];
 const sandbox={performance,AbortSignal,URL,Intl,setTimeout,clearTimeout,chrome:{runtime:{getURL:name=>'chrome-extension://test/'+name,onMessage:{addListener:fn=>listener=fn}},storage:{local:{get:(defaults,cb)=>{const value={...defaults,senseAllowedSites:['https://arxiv.org']};cb?.(value);return Promise.resolve(value);}}}},fetch:async(url,options)=>{
  if(url.startsWith('chrome-extension:')){const name=new URL(url).pathname.slice(1),file=path.join(name==='connection.local.json'?installed:path.join(root,'extension'),name);try{const bytes=await fs.readFile(file,'utf8');return{ok:true,json:async()=>JSON.parse(bytes)};}catch(_){return{ok:false,status:404};}}
  assert.ok(options?.method==='POST'&&String(url).endsWith('/api/chat'),'Unexpected network operation');assert.ok(posts.length<16,'POST budget exhausted');
  const body=JSON.parse(options.body),record={startMs:performance.now()-began,input:JSON.parse(body.messages[1].content),options:body.options};posts.push(record);
  const response=await fetch(url,options);const result=await response.clone().json();record.elapsedMs=performance.now()-began-record.startMs;record.output=result;return response;
 }};vm.createContext(sandbox);vm.runInContext(mode==='parallel-two'?source.replace('automaticActive < 1','automaticActive < 2'):source,sandbox);
 const send=message=>new Promise(resolve=>listener(message,{url:'https://arxiv.org/html/2609.14858v2',tab:{id:1}},resolve));
 const start=performance.now();let firstMs;
 const plan=mode==='serial'?ordered.map(target=>[target]):groups;
 const dispatch=async(i,group)=>{const response=await send(mode==='serial'||group.length===1?{type:'translate',...group[0],mode:'context',priority:'visible',clientRequestId:mode+i}:{type:'translate-context-batch',targets:group,priority:'visible',clientRequestId:mode+i});
  assert.equal(response.ok,true,JSON.stringify(response));if(firstMs===undefined)firstMs=performance.now()-start;
  outputs.push(...(mode==='serial'||group.length===1?[{id:group[0].id,...response}]:response.results));
 };
 for(let i=0;i<plan.length;){const count=mode==='parallel-two'&&i>0?2:1;await Promise.all(plan.slice(i,i+count).map((group,index)=>dispatch(i+index,group)));i+=count;}
 const result={mode,firstMs,totalMs:performance.now()-start,posts,outputs};await fs.writeFile(path.join(out,mode+'.json'),JSON.stringify(result,null,2));
 console.log(JSON.stringify({mode,firstMs:result.firstMs,totalMs:result.totalMs,posts:posts.length,resolved:outputs.filter(row=>row.sense?.status==='resolved').length}));return result;
}
const modes=process.argv.includes('--reverse')?['batch','serial']:['serial','batch'];if(process.argv.includes('--compare-parallel'))modes.push('parallel-two');const results=[];for(const mode of modes)results.push(await run(mode));
await fs.writeFile(path.join(out,'receipt.json'),JSON.stringify({scope:'Eight frozen arXiv targets, current backend, new VM/cache per mode; shared live server is not cold-start controlled. Payload and content review are separate from timing.',targets,modes,summary:results.map(({mode,firstMs,totalMs,posts,outputs})=>({mode,firstMs,totalMs,posts:posts.length,resolved:outputs.filter(row=>row.sense?.status==='resolved').length}))},null,2));
