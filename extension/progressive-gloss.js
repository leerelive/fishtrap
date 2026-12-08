(() => {
  if(globalThis.__readingProgressiveGloss||!globalThis.__readingAutoGloss)return;
  const words=globalThis.__readingAutoGloss;
  const clientSession=globalThis.crypto?.randomUUID?.()||Date.now().toString(36)+'-'+Math.random().toString(36).slice(2);
  const LIMITS=Object.freeze({snapshotTargets:16,pending:8,inFlight:2,batchTargets:4,modelTargetsPerRound:80,roundMs:60000,localWindowNormal:160,localWindowDense:320,ownedNodes:1600});
  let options={senseEnabled:false,glossEnabled:true,preloadScreens:5,senseAllowedSites:[],senseAllSites:true,senseBlockedSites:[]},ready=false,generation=0;
  let queue=[],actives=new Set(),firstAnswered=false,timer,refillTimer,used=0,totalStarted=0,round=1,roundStartedAt=Date.now(),lastUrl=location.href,settingsRevision=0;
  const completed=new Map(),attempted=new Map(),changesBeforeRead=new Set();
  let latestCandidates=new Map();
  function message(payload){return new Promise((resolve,reject)=>{let done=false;const finish=value=>{if(done)return;done=true;const error=chrome.runtime.lastError;error?reject(new Error('扩展连接暂不可用')):resolve(value);};try{chrome.runtime.sendMessage(payload,finish)?.then?.(finish,()=>reject(new Error('扩展连接暂不可用')));}catch(_){reject(new Error('扩展连接暂不可用'));}});}
  function readSettings(){return Store.get({senseEnabled:false,glossEnabled:true,preloadScreens:5,senseAllowedSites:[],senseAllSites:true,senseBlockedSites:[]}).catch(()=>{throw new Error('设置暂不可用');});}
  function siteAllowed(){
    if(!/^https?:$/.test(location.protocol))return false;
    if(options.senseAllSites!==false)return !(Array.isArray(options.senseBlockedSites)&&options.senseBlockedSites.includes(location.origin));
    return options.senseEnabled===true&&Array.isArray(options.senseAllowedSites)&&options.senseAllowedSites.includes(location.origin);
  }
  function enabled(){return ready&&options.glossEnabled&&siteAllowed()&&!document.hidden;}
  function key(context){return JSON.stringify([context.text,context.context,context.targetStart,context.targetEnd,context.documentContext||'']);}
  function position(candidate){
    const r=candidate.rect;if(r.width<=0||r.height<=0||r.right<=0||r.left>=innerWidth||r.bottom<=0||r.top>=innerHeight*(1+options.preloadScreens))return null;
    return {priority:r.top<innerHeight?'visible':'prefetch',distance:Math.max(0,r.top)};
  }
  // A sent request stays useful while its word is within one screen above the view (the
  // text just read) or inside the forward window; only a bigger jump cancels it.
  function keepRange(candidate){const r=candidate.rect;return r.width>0&&r.height>0&&r.bottom>-innerHeight&&r.top<innerHeight*(1+options.preloadScreens);}
  function cancelTask(task){
    if(!task||task.cancelled)return;task.cancelled=true;
    message({type:'cancel-context',clientRequestIds:[task.clientRequestId]}).catch(()=>{});
  }
  function cancelActive(){for(const task of actives)cancelTask(task);}
  const activeJob=id=>[...actives].some(task=>task.jobs.some(job=>job.id===id));
  function invalidate({restore=false}={}){
    generation++;queue=[];latestCandidates.clear();cancelActive();clearTimeout(timer);
    if(restore){completed.clear();attempted.clear();words.restoreContext();}
  }
  // Rolling budget: at most 80 target positions per minute. A spent round refills by itself
  // a minute after it started (only words near the viewport are ever requested, so this
  // follows the reader instead of stopping for good after the first 80 positions).
  function budgetOpen(){
    if(used<LIMITS.modelTargetsPerRound)return true;
    const wait=roundStartedAt+LIMITS.roundMs-Date.now();
    if(wait<=0){used=0;round++;roundStartedAt=Date.now();return true;}
    if(!refillTimer)refillTimer=setTimeout(()=>{refillTimer=0;schedule(0);},wait+20);
    return false;
  }
  function schedule(delay=100){clearTimeout(timer);timer=setTimeout(refresh,delay);}
  function status(){return {ok:true,enabled:enabled(),configured:options.senseAllSites!==false||options.senseEnabled,siteAllowed:siteAllowed(),origin:/^https?:$/.test(location.protocol)?location.origin:null,preloadScreens:options.preloadScreens,limits:LIMITS,queued:queue.length,inFlight:actives.size,round,used,totalStarted,completed:completed.size,pausedByBudget:used>=LIMITS.modelTargetsPerRound,resumesInMs:used>=LIMITS.modelTargetsPerRound?Math.max(0,roundStartedAt+LIMITS.roundMs-Date.now()):0,gpuStopGuaranteed:false};}
  function refresh(){
    // An anchor jump changes the viewport, not the document or its word senses.
    if(location.href!==lastUrl){const prior=new URL(lastUrl),next=new URL(location.href);lastUrl=location.href;if(prior.origin+prior.pathname+prior.search!==next.origin+next.pathname+next.search)invalidate({restore:true});}
    if(!enabled()){queue=[];cancelActive();return;}
    const all=words.candidates(),liveIds=new Set(all.map(candidate=>candidate.id));
    for(const id of completed.keys())if(!liveIds.has(id))completed.delete(id);
    for(const id of attempted.keys())if(!liveIds.has(id))attempted.delete(id);
    const candidates=all.map(candidate=>({...candidate,position:position(candidate)})).filter(candidate=>candidate.position);
    latestCandidates=new Map(candidates.map(candidate=>[candidate.id,candidate]));
    // The oldest outstanding request is most likely already on the GPU: keep it while its
    // words are within keepRange. Later ones are probably still queued (free to cancel), so
    // they must still be near the current view, letting the new screen go first.
    const kept=new Set(all.filter(keepRange).map(candidate=>candidate.id));
    const oldest=[...actives].find(task=>!task.cancelled);
    for(const task of actives){const allowed=task===oldest?kept:latestCandidates;
      if(!task.jobs.some(job=>{const current=words.context(job.id);return allowed.has(job.id)&&current&&key(current)===job.key;})||task.generation!==generation)cancelTask(task);}
    const pending=[];
    for(const candidate of candidates.sort((a,b)=>(a.position.priority==='visible'?0:1)-(b.position.priority==='visible'?0:1)||a.position.distance-b.position.distance)){
      const context=words.context(candidate.id);if(!context)continue;
      const contextKey=key(context),cached=completed.get(candidate.id);
      if(cached&&cached.key===contextKey){words.applyContext(candidate.id,context,cached.response);continue;}
      if(cached){completed.delete(candidate.id);words.restoreContext(candidate.id);}
      const prior=attempted.get(candidate.id);
      if(prior&&prior!==contextKey)attempted.delete(candidate.id);
      if(activeJob(candidate.id)||attempted.get(candidate.id)===contextKey)continue;
      pending.push({id:candidate.id,context,key:contextKey,priority:candidate.position.priority});
      if(pending.length>=LIMITS.snapshotTargets)break;
    }
    queue=budgetOpen()?pending.slice(0,LIMITS.pending):[];
    pump();
  }
  function pump(){
    while(actives.size<LIMITS.inFlight&&enabled()&&queue.length&&budgetOpen()){const started=startOne();if(started===false)break;}
  }
  function startOne(){
    // The very first request stays a single word so the first correction appears fast.
    if(!firstAnswered&&actives.size)return false;
    const job=queue.shift(),current=words.context(job.id);
    if(!current||key(current)!==job.key){schedule();return false;}
    // Never let prefetch delay visible words or exceed the remaining budget.
    function sentence(context){try{for(const part of new Intl.Segmenter('en',{granularity:'sentence'}).segment(context.context))if(part.index<=context.targetStart&&part.index+part.segment.length>=context.targetEnd)return part.segment.trim();}catch(_){}return context.context;}
    // Same sentence first, then the next nearest targets at the same priority (the batch
    // prompt carries separate contexts/sentence ids per target).
    const same=sentence(job.context),jobs=[job];
    const peers=queue.filter(value=>value.priority===job.priority);
    const nearby=totalStarted===0?[]:[...peers.filter(value=>sentence(value.context)===same),...peers.filter(value=>sentence(value.context)!==same)];
    for(const candidate of nearby){
      if(jobs.length>=LIMITS.batchTargets||used+jobs.length>=LIMITS.modelTargetsPerRound)break;
      const context=words.context(candidate.id);if(context&&key(context)===candidate.key)jobs.push(candidate);
    }
    queue=queue.filter(candidate=>!jobs.includes(candidate));
    const task={jobs,generation,cancelled:false,clientRequestId:`inline-${clientSession}-${++totalStarted}`};
    actives.add(task);used+=jobs.length;run(task,job);return true;
  }
  async function run(task,job){
    const jobs=task.jobs;for(const item of jobs){attempted.set(item.id,item.key);words.markContextState?.(item.id,'checking');}
    try{
      const batch=jobs.length>1;
      const response=await message(batch?{type:'translate-context-batch',targets:jobs.map(item=>({id:String(item.id),...item.context})),priority:job.priority,clientRequestId:task.clientRequestId}
        :{type:'translate',...job.context,mode:'context',domain:'general',priority:job.priority,clientRequestId:task.clientRequestId});
      const live=new Set(words.candidates().filter(keepRange).map(candidate=>candidate.id));
      for(const item of jobs){
        const result=batch?response?.results?.find(value=>value.id===String(item.id)):response;
        const now=words.context(item.id),stillNear=live.has(item.id);
        if(!task.cancelled&&enabled()&&task.generation===generation&&stillNear&&now&&key(now)===item.key
          &&response?.ok&&result?.sense?.status==='resolved'&&result.sense.validated===true){
          completed.set(item.id,{key:item.key,response:result});words.applyContext(item.id,now,result);
        }else if(!task.cancelled&&task.generation===generation&&now&&key(now)===item.key){words.markContextState?.(item.id,response?.ok?'uncertain':'error');
          // A moved or edited sibling must remain eligible after it returns.
          if(!stillNear)attempted.delete(item.id);
        }
      }
    }catch(_){if(!task.cancelled&&task.generation===generation)for(const item of jobs)words.markContextState?.(item.id,'error');}
    finally{
      if(task.cancelled)for(const item of jobs)if(attempted.get(item.id)===item.key)attempted.delete(item.id);
      actives.delete(task);firstAnswered=true;schedule(40);
    }
  }
  words.subscribe(()=>schedule());
  window.addEventListener('scroll',()=>schedule(100),{passive:true});
  window.addEventListener('resize',()=>schedule(),{passive:true});
  document.addEventListener('visibilitychange',()=>{if(document.hidden)invalidate();else schedule();});
  document.addEventListener('selectionchange',()=>schedule(120));
  window.addEventListener('pagehide',()=>invalidate());window.addEventListener('pageshow',()=>schedule());
  window.addEventListener('popstate',()=>schedule());window.addEventListener('hashchange',()=>schedule());
  const observer=new MutationObserver(records=>{
    if(records.some(record=>!record.target.parentElement?.closest('[data-reading-word],[data-local-gloss]')))schedule();
  });
  observer.observe(document.body||document.documentElement,{childList:true,subtree:true,characterData:true});
  // Detect history-only SPA transitions without modifying the host's history API.
  setInterval(()=>{if(enabled()&&location.href!==lastUrl)schedule(0);},1000);
  Store.onChanged((changes,area)=>{
    if(area!=='local')return;
    const relevant=['senseEnabled','glossEnabled','preloadScreens','senseAllowedSites','senseAllSites','senseBlockedSites','readingLevel','glossDensity','wordsKnown','revGloss'];
    if(!relevant.some(name=>changes[name]))return;
    settingsRevision++;
    for(const name of ['senseEnabled','glossEnabled','preloadScreens','senseAllowedSites','senseAllSites','senseBlockedSites'])if(changes[name]){changesBeforeRead.add(name);options[name]=changes[name].newValue;}
    options.senseEnabled=options.senseEnabled===true;options.glossEnabled=options.glossEnabled!==false;options.preloadScreens=Number(options.preloadScreens)===10?10:5;
    invalidate({restore:!!changes.revGloss||!siteAllowed()||changes.senseEnabled&&options.senseEnabled===false||changes.glossEnabled&&options.glossEnabled===false});schedule();
  });
  chrome.runtime.onMessage.addListener((request,_sender,respond)=>{
    if(request.type==='progressive-status'){respond(status());return false;}
    if(request.type==='progressive-resume'){
      used=0;round++;roundStartedAt=Date.now();words.refreshWindow?.();for(const [id,contextKey] of attempted)if(completed.get(id)?.key!==contextKey)attempted.delete(id);
      schedule(0);respond({...status(),message:'已开始下一轮；每分钟最多80个词的位置，用完会在下一分钟自动继续；已有本句义保留。'});return false;
    }
    return false;
  });
  globalThis.__readingProgressiveGloss={status};
  const startRevision=settingsRevision;
  readSettings().then(stored=>{for(const name of ['senseEnabled','glossEnabled','preloadScreens','senseAllowedSites','senseAllSites','senseBlockedSites'])if(!changesBeforeRead.has(name))options[name]=stored?.[name];options.senseEnabled=options.senseEnabled===true;options.glossEnabled=options.glossEnabled!==false;options.preloadScreens=Number(options.preloadScreens)===10?10:5;ready=true;schedule();}).catch(()=>{if(settingsRevision===startRevision){options.senseEnabled=false;options.senseAllSites=false;options.senseAllowedSites=[];}ready=true;});
})();
