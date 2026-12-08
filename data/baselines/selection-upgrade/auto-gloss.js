(() => {
  if (globalThis.__readingAutoGloss) return;
  const DEFAULTS = {autoGlossEnabled:true,readingLevel:'cet4',glossDensity:'normal',knownWords:[],readingHelpFeedback:null,inlineContextEnabled:false,preloadScreens:5,inlineContextAllowedOrigins:[]};
  const SKIP = 'script,style,noscript,input,textarea,select,button,pre,code,.ltx_listing[class*="ltx_lst_language_"],.ltx_tag_listingline,.ltx_listing_data,kbd,samp,math,.ltx_Math,.ltx_equation,.ltx_equationgroup,svg,canvas,video,audio,nav,header,footer,[role="navigation"],[role="button"],[role="textbox"],[aria-live],[contenteditable]:not([contenteditable="false"]),[data-local-gloss],[data-reading-word],.textLayer,[data-text-layer],.caption,.captions,.subtitle,.ytp-caption-window-container,ruby,rt,.sheet .g[title]';
  const READING_BLOCK = 'p,li,dd,dt,blockquote,td,th,figcaption';
  let settings={...DEFAULTS,autoGlossEnabled:false}, ready=false, revision=0, timer, running=false, dirty=false, selecting=false;
  let seen=new WeakMap(), progress=new WeakMap(), openSelection;
  // DOM attributes are presentation markers, never an ownership or trust boundary.
  const owned=new Map(),byId=new Map(),listeners=new Set();
  const phraseDisplays=new Map();
  function refreshPhraseHighlights(){if(globalThis.CSS?.highlights&&globalThis.Highlight){CSS.highlights.set('reading-phrases',new Highlight(...Array.from(phraseDisplays.values(),value=>value.range)));}}
  function clearPhraseDisplay(record){
    const display=phraseDisplays.get(record.id);if(!display)return;
    display.note.remove();for(const member of display.members){member.note.style.display='';delete member.word.dataset.readingPhraseOwner;}
    phraseDisplays.delete(record.id);refreshPhraseHighlights();
  }
  function clearAllPhraseDisplays(){for(const id of [...phraseDisplays.keys()])clearPhraseDisplay({id});}
  function findPhraseRange(record,expected,unit){
    const block=record.word.closest('.ltx_listing')||readingBlock(record.word.parentElement),walker=document.createTreeWalker(block,NodeFilter.SHOW_TEXT),points=[];let text='',previousNode;
    for(let node=walker.nextNode();node;node=walker.nextNode()){
      if(node.parentElement?.closest('[data-local-gloss],script,style,math,code,pre,.ltx_tag_listingline,.ltx_listing_data,.ltx_listing[class*="ltx_lst_language_"]'))continue;
      const priorLine=previousNode?.parentElement?.closest('.ltx_listingline'),line=node.parentElement?.closest('.ltx_listingline');
      if(priorLine&&line&&priorLine!==line&&text&&!text.endsWith(' ')&&!/^\s/.test(node.nodeValue)){text+=' ';points.push({node,offset:0});}
      previousNode=node;
      for(let offset=0;offset<node.length;offset++){
        const character=node.nodeValue[offset];if(/\s/.test(character)){if(!text||text.endsWith(' '))continue;text+=' ';}else text+=character;
        points.push({node,offset});
      }
    }
    const wanted=unit.text.replace(/\s+/g,' ').trim();let found=null;
    for(let at=text.indexOf(wanted);at>=0;at=text.indexOf(wanted,at+1)){
      if(/[A-Za-z]/.test(text[at-1]||'')||/[A-Za-z]/.test(text[at+wanted.length]||''))continue;
      const start=points[at],end=points[at+wanted.length-1];if(!start||!end)continue;
      if(owned.has(start.node.parentElement)&&start.offset!==0||owned.has(end.node.parentElement)&&end.offset+1!==end.node.length)continue;
      const range=document.createRange();range.setStart(start.node,start.offset);range.setEnd(end.node,end.offset+1);
      if(range.comparePoint(record.source,0)!==0||range.comparePoint(record.source,record.source.length)!==0)continue;
      const context=contextProvider?.(range);
      if(context?.text!==unit.text)continue;
      if(found)return null;found=range;
    }
    return found;
  }
  function applyPhraseDisplay(record,expected,unit){
    if(!unit?.validated||unit.scope!=='phrase'||!globalThis.CSS?.highlights||!globalThis.Highlight)return false;
    const range=findPhraseRange(record,expected,unit);if(!range)return false;
    const start=unit.originalStart??unit.start,end=unit.originalEnd??unit.end;if(expected.context.slice(start,end)!==unit.text)return false;
    const selectionContext={...expected,text:unit.text,targetStart:start,targetEnd:end};
    const overlapping=[...phraseDisplays.values()].filter(value=>range.comparePoint(value.range.startContainer,value.range.startOffset)===0||range.comparePoint(value.range.endContainer,value.range.endOffset)===0||value.range.comparePoint(range.startContainer,range.startOffset)===0);
    if(overlapping.some(value=>value.text===unit.text&&value.range.comparePoint(record.source,0)===0))return true;
    if(overlapping.length)return false;
    const members=[...owned.values()].filter(member=>validRecord(member)&&range.comparePoint(member.source,0)===0&&range.comparePoint(member.source,member.source.length)===0);
    if(members.some(member=>selected(member.source)))return false;
    const note=document.createElement('span');note.dataset.localGloss='phrase-note';note.title='';note.dataset.readingPhrase=unit.text;note.textContent='〔'+unit.gloss+'〕';note.dataset.readingExplanation='本句短语义 · '+(unit.terminologyCorrection?'Qwen + 已复核术语校订':unit.scopeSource==='reviewed_technical_term'?'Qwen + 术语词表':'Qwen')+'：'+unit.text+' → '+unit.gloss;
    mutate(()=>{for(const member of members){member.note.style.display='none';member.word.dataset.readingPhraseOwner=String(record.id);}
      const end=range.cloneRange();end.collapse(false);end.insertNode(note);phraseDisplays.set(record.id,{note,range:range.cloneRange(),text:unit.text,context:expected.context,selectionContext,members,record});refreshPhraseHighlights();});
    return true;
  }
  // Page-local lexical results only (no original sentences or model meanings).
  // Reflow can reuse them; level/personal-policy changes invalidate the cache.
  const dictionaryResults=new Map(),phraseResults=new Map(),DICTIONARY_CACHE_LIMIT=4096;
  let nextId=0,contextProvider;
  function notify(){for(const listener of listeners){try{listener();}catch(_){}}}
  let traversal=null, pendingNodes=[], restartRequested=true;
  const changedSettingKeys=new Set();
  // Match complete lexical runs before filtering. Apostrophes, Unicode hyphens,
  // letters and digits must never turn a rejected token into smaller words.
  const TOKEN_RUN=/[\p{L}\p{M}\p{N}\p{Pd}'’‘ʼ\uFF07\u00AD\u2212_\u200c\u200d]+/gu;
  const TOKEN_CHARACTER=/[\p{L}\p{M}\p{N}\p{Pd}'’‘ʼ\uFF07\u00AD\u2212_\u200c\u200d]/u;
  function tokenBefore(text,index){return index>0&&TOKEN_CHARACTER.test(Array.from(text.slice(Math.max(0,index-2),index)).at(-1)||'');}
  function tokenAfter(text,index){return index<text.length&&TOKEN_CHARACTER.test(String.fromCodePoint(text.codePointAt(index)));}
  const root=()=>document.body||document.documentElement;
  function store(method,values){return new Promise((resolve,reject)=>{let done=false;const finish=value=>{if(done)return;done=true;const error=chrome.runtime.lastError;error?reject(new Error(error.message)):resolve(value);};try{chrome.storage.local[method](values,finish)?.then?.(finish,reject);}catch(error){reject(error);}});}
  function normalize(values){return {autoGlossEnabled:values.autoGlossEnabled!==false,readingLevel:values.readingLevel==='cet6'?'cet6':'cet4',glossDensity:values.glossDensity==='dense'?'dense':'normal',inlineContextEnabled:values.inlineContextEnabled===true,inlineContextAllowedOrigins:Array.isArray(values.inlineContextAllowedOrigins)?values.inlineContextAllowedOrigins.slice(0,256).filter(value=>typeof value==='string'):[],preloadScreens:Number(values.preloadScreens)===10?10:5,knownWords:Array.isArray(values.knownWords)?values.knownWords.filter(x=>typeof x==='string').map(x=>x.toLowerCase()).slice(0,5000):[],readingHelpFeedback:values.readingHelpFeedback||null};}
  function personalHelp(word){const events=Array.isArray(settings.readingHelpFeedback?.events)?settings.readingHelpFeedback.events:[];return events.slice(-512).some(event=>event?.label==='needs_help'&&(event.word===word||event.lemma===word));}
  function observe(){observer.observe(root(),{childList:true,subtree:true,characterData:true,attributes:true,attributeFilter:['hidden','class','style']});}
  function mutate(fn){observer.disconnect();try{fn();}finally{observe();}}
  function liftOwned(word,record){
    for(const display of [...phraseDisplays.values()])if(display.record===record||display.members.includes(record))clearPhraseDisplay(display.record);
    record.note.remove();
    // Preserve every remaining child, including content the host added or edited.
    if(word.parentNode){const fragment=document.createDocumentFragment();while(word.firstChild)fragment.append(word.firstChild);word.replaceWith(fragment);}
    byId.delete(record.id);owned.delete(word);
  }
  function unwrap(){
    mutate(()=>{for(const [word,record] of owned)liftOwned(word,record);});
    seen=new WeakMap();progress=new WeakMap();
    traversal=null;pendingNodes=[];restartRequested=true;notify();
  }
  function schedule(restart=true){
    dirty=true;if(restart)restartRequested=true;
    if(!ready||!settings.autoGlossEnabled||running)return;
    clearTimeout(timer);timer=setTimeout(scan,180);
  }
  function nextNode(){
    while(pendingNodes.length){const node=pendingNodes.shift();if(node.isConnected)return node;}
    if(!traversal){const walker=document.createTreeWalker(root(),NodeFilter.SHOW_TEXT);traversal={walker,next:walker.nextNode()};}
    // Keep the walker on the following node before replacing a processed source.
    if(traversal.next&&!traversal.next.isConnected){traversal=null;return nextNode();}
    const node=traversal.next;
    if(node)traversal.next=traversal.walker.nextNode();
    return node;
  }
  function advance(node,text,end){
    if(end>=text.length){seen.set(node,text);progress.delete(node);}
    else{progress.set(node,{text,offset:end});pendingNodes.push(node);}
  }
  function readingBlock(parent){return parent.closest(READING_BLOCK)||parent;}
  function adjacentSource(node,direction,limit=8){
    let block=node.parentElement;
    while(block&&block!==document.body&&!/^(block|list-item|table-cell|flex|grid)$/.test(getComputedStyle(block).display))block=block.parentElement;
    if(!block)return '';const walker=document.createTreeWalker(block,NodeFilter.SHOW_TEXT);walker.currentNode=node;let result='';
    for(let count=0;count<64&&result.length<limit;count++){const next=direction<0?walker.previousNode():walker.nextNode();if(!next)break;if(next.parentElement?.closest('[data-local-gloss],script,style,.ltx_tag_listingline,.ltx_listing_data'))continue;const value=next.nodeValue||'';result=direction<0?value+result:result+value;}
    return direction<0?result.slice(-limit):result.slice(0,limit);
  }
  function wholeSourceToken(node,text,start,end,word){
    let before=start===0?adjacentSource(node,-1,256):text.slice(0,start);const after=end===text.length?adjacentSource(node,1,256):text.slice(end);
    if(start>0&&/^[^\s<>]*[/:][^\s<>]*$/.test(before))before=adjacentSource(node,-1,256)+before;
    if(TOKEN_CHARACTER.test(Array.from(before).at(-1)||'')||TOKEN_CHARACTER.test(Array.from(after)[0]||'')||before.endsWith('$'))return false;
    if(/^(?:https?|ftp)$/i.test(word)&&after.startsWith('://'))return false;
    const local=before.slice(-256)+word+after.slice(0,256),at=before.slice(-256).length,urls=[...local.matchAll(/(?:https?|ftp):\/\/[^\s<>]+/gi)];return !urls.some(match=>at>=match.index&&at<match.index+match[0].length);
  }
  function proseLink(parent){
    const link=parent.closest('a');
    if(!link)return true;
    if(/^(?:https?:\/\/|www\.|(?:[A-Za-z0-9-]+\.)+[A-Za-z]{2,}(?:\/|$))/.test(link.textContent.trim()))return false;
    // A semantic link inside prose is reading content. Standalone menu/action
    // links stay untouched; annotation clicks must preserve native navigation.
    return !!link.closest(READING_BLOCK)&&!link.matches('[role="button"],[download]')
      &&!link.closest('[role="menu"],[role="menubar"],[role="tablist"],menu');
  }
  function visible(parent){if(parent.closest(SKIP)||!proseLink(parent)||!parent.getClientRects().length)return false;for(let el=parent;el;el=el.parentElement){const css=getComputedStyle(el);if(css.display==='none'||css.visibility==='hidden'||css.visibility==='collapse'||Number(css.opacity)===0)return false;}return true;}
  function dictionaryText(value){
    return typeof value==='string'?value.replace(/\\n/g,'\n').trim():'';
  }
  function inlineEnabled(){return settings.inlineContextEnabled&&/^https?:$/.test(location.protocol)&&settings.inlineContextAllowedOrigins.includes(location.origin);}
  function nearWindow(rect){return rect.bottom>0&&rect.top<innerHeight*(1+settings.preloadScreens)&&rect.right>0&&rect.left<innerWidth;}
  function tokenNear(node,start,end){
    if(!inlineEnabled())return true;
    const range=document.createRange();range.setStart(node,start);range.setEnd(node,end);return nearWindow(range.getBoundingClientRect());
  }
  function needsContext(item){
    return item?.selectionReason==='context_required'&&item.displayStatus==='context_required'
      &&(item.eligibleForContext===true||['above_level_tag','unranked_dictionary','ranked_beyond_threshold'].includes(item.eligibilityReason))
      &&/[\u3400-\u9fff]/.test(dictionaryText(item.translation));
  }
  function selectionSummary(item){
    const facts=Array.isArray(item.selectionEvidence)?item.selectionEvidence:[],lines=[];
    const add=text=>{if(text&&!lines.includes(text)&&lines.length<5)lines.push(text);};
    if(item.personalPriority==='direct'||facts.some(value=>value?.type==='personal_needs_help'))add('你曾对本词请求帮助，因此优先提示。');
    else if(item.personalPriority==='similar'||facts.some(value=>value?.type==='personal_near_frequency'))add('与曾求助的词常见度接近，小幅优先提示。');
    const entries=facts.filter(value=>value?.type==='learner_cefr').flatMap(value=>Array.isArray(value.entries)?value.entries:[]);
    const positions={n:'名词',v:'动词',adj:'形容词',adv:'副词',pron:'代词',prep:'介词',conj:'连词',det:'限定词',num:'数词',interj:'感叹词',phrase:'短语'};
    for(const [source,name] of [['oxford5000','Oxford'],['cefrj16','CEFR-J']]){
      const labels=[...new Set(entries.filter(value=>value?.source===source&&/^[ABC][12]$/.test(value.level))
        .map(value=>`${value.level}${positions[value.pos]?' '+positions[value.pos]:''}`))];
      if(labels.length)add(`${name}：${labels.slice(0,3).join('、')}${labels.length>3?'等':''}（词条参考，非本句义）。`);
    }
    const derivation=facts.find(value=>value?.type==='supported_adverb_derivation'&&/^[a-z][a-z'-]{0,69}$/.test(value.root||''));
    if(derivation)add(`有可靠派生关系：词根 ${derivation.root}，仅作辅助判断。`);
    if(facts.some(value=>value?.type==='corpus_frequency'))add('语料常见度仅作参考，不据此认定你已认识。');
    const names={zk:'中考',gk:'高考',cet4:'四级',cet6:'六级'};
    const tags=[...new Set(facts.filter(value=>value?.type==='exam_membership').flatMap(value=>Array.isArray(value.tags)?value.tags:[]).map(tag=>names[tag]).filter(Boolean))];
    if(tags.length)add(`词表参照：${tags.join('、')}，不代表个人已掌握。`);
    if(facts.some(value=>value?.type==='ngsl_membership'))add('NGSL 基础词表收录，仅作学习者基础参考。');
    if(facts.some(value=>value?.type==='learner_level_unknown'))add('暂缺可靠学习者分级，未把缺数据当作高级词。');
    if(!lines.length){
      const explanation=item.explanation||item.selectionReasonDetail||'';
      // Unknown diagnostics stay in the backend trace, never stringify them into
      // the product. Keep a short human-authored fallback only when it is plain.
      if(typeof explanation==='string'&&explanation.length<=140&&/[\u3400-\u9fff]/.test(explanation)&&!/[{}\[\]]|schema|scoring|priorityScore|selectionEvidence/i.test(explanation))add(explanation);
      else add('根据词表和常见度综合选择，不是个人掌握测量。');
    }
    return lines.map(line=>'· '+line).join('\n');
  }
  function dictionaryTitleFor(record,contextual=inlineEnabled()){
    const repeat=contextual?'逐出现位置判断本句义，不跨位置套用。':record.repeated?'与前次提示相隔足够阅读距离，再次提供词典参考；不表示已判定换义。':'近邻重复只保留必要提示；远处可再次提示。';
    return `${record.referenceTitle}\n重复策略：${repeat}`;
  }
  function placement(node,start,end,lemma,score,extra={}){
    const range=document.createRange();range.setStart(node,start);range.setEnd(node,end);
    const top=range.getBoundingClientRect().top+scrollY;
    return {lemma,score,top,bucket:Math.floor(top/Math.max(1,innerHeight)),block:readingBlock(node.parentElement),...extra};
  }
  function placeCandidate(candidate,placed,limit){
    const contextual=inlineEnabled(),dense=settings.glossDensity==='dense';
    // This is a reading-distance/display policy, never a mastery estimate. A
    // distant occurrence is eligible again, including within one long block.
    const gap=innerHeight*(dense?.75:1.5);
    if(!contextual&&placed.some(value=>value.lemma===candidate.lemma&&Math.abs(value.top-candidate.top)<gap))return false;
    const remove=new Set();
    const relax=(members,maximum)=>{
      while(members.filter(value=>!remove.has(value)).length>=maximum){
        if(contextual)return false; // Never evict an automatic inference target.
        const lowest=members.filter(value=>!remove.has(value)&&value.replaceable!==false).sort((a,b)=>a.score-b.score||b.top-a.top)[0];
        if(!lowest||lowest.score>=candidate.score)return false;
        remove.add(lowest);
      }
      return true;
    };
    // These ceilings control visual load/performance; they do not declare any
    // word known. Higher-priority later words may displace weaker earlier ones.
    if(!relax(placed.filter(value=>value.block===candidate.block),dense?12:8)
      ||!relax(placed.filter(value=>value.bucket===candidate.bucket),dense?40:24)
      ||!relax(placed,limit))return false;
    for(let i=placed.length-1;i>=0;i--)if(remove.has(placed[i]))placed.splice(i,1);
    placed.push(candidate);return true;
  }
  function shortGloss(item){
    // An explicit empty displayGloss is a deliberate backend decision to omit.
    if(Object.prototype.hasOwnProperty.call(item||{},'displayGloss'))return dictionaryText(item.displayGloss);
    // Compatibility for older local responses: select one complete sense, never
    // truncate a definition or manufacture a shorter paraphrase in the browser.
    const first=dictionaryText(item?.translation).split(/[;；\n]/,1)[0]
      .replace(/^\s*(?:[a-z]+\.)\s*/i,'').trim();
    const chinese=(first.match(/[\u3400-\u9fff]/g)||[]).length;
    return first.length<=24&&chinese<=14?first:'';
  }
  // Local syntax hints are deliberately limited; they rank a preview, not a
  // verified sentence meaning. Full disambiguation remains in the context chain.
  function localPreview(item,text,start,end){
    const before=text.slice(Math.max(0,start-100),start),after=text.slice(end,end+100);
    let pos='';
    if(/\b(?:to|will|would|can|could|should|must|may|might|we|they|you|i)\s+$/i.test(before))pos='v';
    else if(/\b(?:a|an|the|this|that|these|those|their|our|its)\s+$/i.test(before)){
      const next=after.match(/^\s+([A-Za-z-]+)/)?.[1]?.toLowerCase();
      pos=next&&!/^(?:is|was|were|are|has|had|of|in|on|for|to|and|or|that|which)$/.test(next)&&(item.previewCandidates||[]).some(value=>value.pos==='adj')?'adj':'n';
    }
    else if(/^\s+(?:that|whether)\b/i.test(after))pos='v';
    else if(/\b[A-Za-z]+(?:ists|ers)\s+$/i.test(before)&&/^\s+(?:a|an|the)\b/i.test(after))pos='v';
    if(Object.hasOwn(item,'displayGloss')&&!item.displayGloss&&item.displayStatus!=='context_required')return {gloss:'',posHint:'',candidateId:null};
    const candidates=(item.previewCandidates||[]).filter(value=>typeof value.gloss==='string'&&/[\u3400-\u9fff]/.test(value.gloss));
    const matched=pos&&candidates.find(value=>value.pos===pos);
    // Versioned display errata remain the fallback unless a POS hint selects a
    // different grammatical role. No generated Chinese or character slicing.
    const gloss=matched?.gloss||shortGloss(item)||item.previewGloss||candidates[0]?.gloss||'';
    return {gloss,posHint:matched?pos:'',candidateId:matched?.id||null};
  }
  function phraseWindows(job,match){
    const tokens=[...job.text.matchAll(/[A-Za-z]+(?:-[A-Za-z]+)*/g)];
    const index=tokens.findIndex(token=>token.index===match.index&&token[0]===match.word),result=[];
    if(index<0)return result;
    for(const size of [3,2])for(let left=Math.max(0,index-size+1);left<=index&&left+size<=tokens.length;left++){
      const first=tokens[left],last=tokens[left+size-1],end=last.index+last[0].length,text=job.text.slice(first.index,end);
      if(!/^[A-Za-z]+(?:[ -][A-Za-z]+){1,2}$/.test(text)||text.length>80||tokenBefore(job.text,first.index)||tokenAfter(job.text,end))continue;
      result.push({word:text,index:first.index});
    }
    return result;
  }
  function selected(node){
    if(selecting)return true;
    const selection=getSelection();if(!selection||selection.isCollapsed)return false;
    for(let i=0;i<selection.rangeCount;i++){try{if(selection.getRangeAt(i).intersectsNode(node))return true;}catch(_){}}
    return false;
  }
  document.addEventListener('pointerdown',event=>{if(event.isTrusted){selecting=true;clearTimeout(timer);}},true);
  document.addEventListener('pointerup',event=>{if(event.isTrusted){selecting=false;schedule();}},true);
  document.addEventListener('pointercancel',()=>{selecting=false;schedule();},true);
  async function scan(){
    if(selecting||running||!ready||!settings.autoGlossEnabled)return;
    if(restartRequested){traversal=null;pendingNodes=[];restartRequested=false;}
    mutate(()=>{for(const [word,record] of owned){
      if(!word.isConnected||record.source.parentNode!==word||record.source.nodeValue!==record.surface||word.firstChild!==record.source||record.note.parentNode!==word){liftOwned(word,record);continue;}
    }});
    running=true;dirty=false;
    const version=revision,limit=settings.glossDensity==='dense'?320:160;
    const jobs=[];let failed=false;
    try{
      if(inlineEnabled()&&owned.size>=1600)return;
      const words=[],unique=new Set();let examined=0,characters=0,exhausted=false;
      while(examined<12000&&characters<48000&&jobs.length<160&&unique.size<192){
        const node=nextNode();if(!node){exhausted=true;break;}examined++;
        const text=node.nodeValue||'',parent=node.parentElement;
        if(!parent||selected(node)||seen.get(node)===text||!visible(parent)||inlineEnabled()&&!nearWindow(parent.getBoundingClientRect()))continue;
        const previous=progress.get(node),offset=previous?.text===text?previous.offset:0;
        let end=Math.min(text.length,offset+6000);
        // Extend enough to finish an ordinary token; oversized lexical runs stay
        // bounded and are rejected by full-source boundary checks on every chunk.
        if(end<text.length&&/[\uDC00-\uDFFF]/.test(text[end])&&/[\uD800-\uDBFF]/.test(text[end-1]))end++;
        const extensionLimit=end+72;
        while(end<text.length&&end<extensionLimit&&tokenAfter(text,end))end+=String.fromCodePoint(text.codePointAt(end)).length;
        const chunk=text.slice(offset,end);characters+=chunk.length;
        if(!/[A-Za-z]{2}/.test(chunk)||(chunk.match(/[A-Za-z]/g)||[]).length<chunk.replace(/\s/g,'').length*.55){advance(node,text,end);continue;}
        const matches=[];
        for(const match of chunk.matchAll(TOKEN_RUN)){
          const word=match[0],start=offset+match.index,stop=start+word.length;
          if(!/^[A-Za-z][A-Za-z-]{1,35}$/.test(word)||word.length<4&&!personalHelp(word.toLowerCase())||tokenBefore(text,start)||tokenAfter(text,stop)||!wholeSourceToken(node,text,start,stop,word))continue;
          if(/^[A-Z]/.test(word)&&!personalHelp(word.toLowerCase())||settings.knownWords.includes(word.toLowerCase())&&!personalHelp(word.toLowerCase())||!tokenNear(node,start,stop))continue;
          matches.push({word,index:offset+match.index});
          const lower=word.toLowerCase();if(!unique.has(lower)){unique.add(lower);words.push(word);}
          if(unique.size>=192){end=offset+match.index+word.length;break;}
        }
        if(matches.length)jobs.push({node,text,matches,end});else advance(node,text,end);
      }
      dirty=!exhausted;
      if(!words.length)return;
      const missing=words.filter(word=>!dictionaryResults.has(word.toLowerCase()));
      const phraseQueries=[...new Set(jobs.flatMap(job=>job.matches.flatMap(match=>phraseWindows(job,match).map(value=>value.word.toLowerCase()))))].filter(value=>!phraseResults.has(value)).slice(0,256);
      const response=missing.length||phraseQueries.length?await new Promise((resolve,reject)=>{
        chrome.runtime.sendMessage({type:'auto-gloss-lookup',words:missing,phrases:phraseQueries,level:settings.readingLevel,maxResults:80},result=>{
          const error=chrome.runtime.lastError;error?reject(new Error(error.message)):resolve(result);
        });
      }):{ok:true,results:[]};
      if(version!==revision||!settings.autoGlossEnabled)return;
      if(!response?.ok)throw new Error('Local dictionary unavailable');
      for(const phrase of phraseQueries)phraseResults.set(phrase,null);
      for(const item of response.phrasePreviews||[])phraseResults.set(item.phrase,item);
      while(phraseResults.size>DICTIONARY_CACHE_LIMIT)phraseResults.delete(phraseResults.keys().next().value);
      const results=new Map(words.map(word=>[word.toLowerCase(),dictionaryResults.get(word.toLowerCase())]));
      for(const item of response.results||[]){
        const key=(item.normalizedWord||item.word||'').toLowerCase();results.set(key,item);
        // A bounded backend inspection budget is not a lexical decision and
        // must not become a cached rejection on a later independent pass.
        if(item.selectionReason==='max_results')continue;
        dictionaryResults.delete(key);dictionaryResults.set(key,item);
        while(dictionaryResults.size>DICTIONARY_CACHE_LIMIT)dictionaryResults.delete(dictionaryResults.keys().next().value);
      }
      const known=new Set(settings.knownWords);
      const initial=[];
      for(const record of owned.values()){
        if(!validRecord(record)||inlineEnabled()&&!nearWindow(record.word.getBoundingClientRect()))continue;
        initial.push(placement(record.source,0,record.surface.length,record.lemma,record.priorityScore??50,
          {record,replaceable:!record.interactivePinned&&!selected(record.source)&&record.word.dataset.readingSense!=='context'}));
      }
      const placed=[...initial],candidates=[];
      let candidateOrder=0;
      for(const job of jobs){
        if(!job.node.isConnected||job.node.nodeValue!==job.text||!visible(job.node.parentElement)||selected(job.node))continue;
        for(const match of job.matches){
          let item=results.get(match.word.toLowerCase()),target=match;
          const contextRequired=needsContext(item);
          if(!(item?.suggested||contextRequired))continue;
          const phrase=phraseWindows(job,match).find(value=>phraseResults.get(value.word.toLowerCase())&&!known.has(value.word.toLowerCase()));
          if(phrase){const entry=phraseResults.get(phrase.word.toLowerCase());target=phrase;item={...item,lemma:phrase.word.toLowerCase(),translation:entry.translation,displayGloss:entry.displayGloss,previewCandidates:[],previewPhrase:true};}
          const lemma=(item?.lemma||target.word).toLowerCase(),preview=localPreview(item,job.text,target.index,target.index+target.word.length),gloss=preview.gloss;
          if(!/[\u3400-\u9fff]/.test(gloss)||known.has(lemma)&&item.personalPriority!=='direct'
            ||inlineEnabled()&&!tokenNear(job.node,target.index,target.index+target.word.length))continue;
          const score=Number.isFinite(item.priorityScore)?item.priorityScore:item.personalPriority==='direct'?95:50;
          const candidate=placement(job.node,target.index,target.index+target.word.length,lemma,score,{job,match,target,item,gloss,preview,contextRequired,order:candidateOrder++});
          candidates.push(candidate);
        }
      }
      candidates.sort((a,b)=>b.score-a.score||a.order-b.order);
      for(const candidate of candidates){
        if(placed.some(value=>value.job===candidate.job&&value.target&&value.target.index<candidate.target.index+candidate.target.word.length&&candidate.target.index<value.target.index+value.target.word.length))continue;
        placeCandidate(candidate,placed,limit);
      }
      const accepted=new Map(placed.filter(value=>value.job).map(value=>[value.match,value]));
      const evicted=initial.filter(value=>!placed.includes(value));
      mutate(()=>{for(const job of jobs){
        if(!job.node.isConnected||job.node.nodeValue!==job.text||!visible(job.node.parentElement))continue;
        if(selected(job.node)){seen.delete(job.node);progress.delete(job.node);continue;}
        const fragment=document.createDocumentFragment();let cursor=0,changed=false;
        const addProcessedText=text=>{if(!text)return;const node=document.createTextNode(text);seen.set(node,text);fragment.append(node);};
        for(const originalMatch of job.matches){
          const chosen=accepted.get(originalMatch),match=chosen?.target||originalMatch;if(!chosen||inlineEnabled()&&(owned.size>=1600||!tokenNear(job.node,match.index,match.index+match.word.length)))continue;
          const {item,lemma,contextRequired,gloss}=chosen;
          addProcessedText(job.text.slice(cursor,match.index));
          const word=document.createElement('span');word.dataset.readingWord=lemma;word.dataset.readingSurface=match.word;
          const referenceLabel=(item.displaySource==='reviewed_correction'?'已校订词典参考':'词典参考')+' · 中文预览（待语境确认）';
          const raw=dictionaryText(item.translation);
          const referenceContent=item.displaySource==='reviewed_correction'?`${gloss}\n原始词典：${raw||'未提供'}`:raw||gloss;
          const repeated=initial.some(value=>value.lemma===lemma)||Array.from(owned.values()).some(value=>value.lemma===lemma);
          const referenceTitle=`${referenceLabel}：${match.word}（并非本句义；${job.node.parentElement.closest('a')?'保留链接跳转':'点击查看原句释义'}）\n${referenceContent}\n选词依据：\n${selectionSummary(item)}`;
          word.dataset.readingSense='preview';
          const source=document.createTextNode(match.word),note=document.createElement('span');
          note.dataset.localGloss='auto-note';note.setAttribute('aria-hidden','true');note.textContent=gloss;
          word.append(source,note);fragment.append(word);
          const record={id:++nextId,word,source,note,lemma,surface:match.word,dictionaryGloss:gloss,referenceTitle,repeated,contextRequired,preview:chosen.preview,priorityScore:chosen.score};
          record.dictionaryTitle=dictionaryTitleFor(record);word.title='';word.dataset.readingExplanation=record.dictionaryTitle;
          owned.set(word,record);byId.set(record.id,record);
          changed=true;cursor=match.index+match.word.length;
        }
        if(changed){
          const tail=document.createTextNode(job.text.slice(cursor));fragment.append(tail);
          advance(tail,tail.nodeValue,Math.max(0,job.end-cursor));
          job.node.replaceWith(fragment);progress.delete(job.node);seen.delete(job.node);
        }else advance(job.node,job.text,job.end);
      }
      for(const value of evicted){
        if(!validRecord(value.record)||selected(value.record.source)||value.record.word.dataset.readingSense==='context')continue;
        seen.set(value.record.source,value.record.surface);liftOwned(value.record.word,value.record);
      }});
      if(pendingNodes.length)dirty=true;
    }catch(_){
      // Retry only on a later external event/settings change, never a tight loop.
      for(const job of jobs){seen.delete(job.node);progress.delete(job.node);}
      failed=true;dirty=false;traversal=null;pendingNodes=[];
    }finally{
      running=false;notify();
      if(!failed&&dirty)schedule(false);
    }
  }
  const observer=new MutationObserver(records=>{
    const meaningful=records.some(record=>{
      const owner=record.target.nodeType===Node.TEXT_NODE?owned.get(record.target.parentElement):null;
      if(owner&&record.type==='characterData'&&record.target===owner.source)return true;
      return !record.target.parentElement?.closest('[data-reading-word],[data-local-gloss]');
    });
    if(meaningful){mutate(()=>{for(const display of [...phraseDisplays.values()]){const current=validRecord(display.record)?contextProvider?.(display.range):null;if(!current||current.text!==display.text||recordContext(display.record)?.context!==display.context)clearPhraseDisplay(display.record);}});schedule();notify();}
  });
  observe();
  document.addEventListener('click',event=>{
    const phraseNote=event.target.closest?.('[data-local-gloss="phrase-note"]');
    if(event.isTrusted&&phraseNote){const display=[...phraseDisplays.values()].find(value=>value.note===phraseNote);if(display&&!getSelection()?.toString().trim()&&recordContext(display.record)?.context===display.context)openSelection?.(display.range.cloneRange(),display.record.word,display.selectionContext);return;}
    if(!event.isTrusted)return;const word=event.target.closest?.('[data-reading-word]');
    const record=owned.get(word);
    if(!record||!settings.autoGlossEnabled||getSelection()?.toString().trim())return;
    if(word.closest('a'))return; // A prose-link annotation never hijacks its href.
    if(record.source.nodeType!==Node.TEXT_NODE||record.source.parentNode!==word||word.firstChild!==record.source
      ||record.source.nodeValue!==record.surface||!/^[-A-Za-z' ]+$/.test(record.source.nodeValue)
      ||word.dataset.readingWord!==record.lemma||word.dataset.readingSurface!==record.surface)return;
    // Keep a manually opened source anchored while its card/inference may still
    // be active. This is UI stability, not a positive knowledge/feedback signal.
    record.interactivePinned=true;
    const range=document.createRange();range.setStart(record.source,0);range.setEnd(record.source,record.source.length);
    openSelection?.(range,word);
  });
  function validRecord(record){
    return !!record&&owned.get(record.word)===record&&record.word.isConnected
      &&record.source.nodeType===Node.TEXT_NODE&&record.source.parentNode===record.word
      &&record.word.firstChild===record.source&&record.source.nodeValue===record.surface
      &&record.note.parentNode===record.word;
  }
  function recordContext(record){
    if(!validRecord(record)||!contextProvider)return null;
    const range=document.createRange();range.setStart(record.source,0);range.setEnd(record.source,record.source.length);
    const value=contextProvider(range);
    return value&&value.text===record.surface&&value.context.slice(value.targetStart,value.targetEnd)===record.surface?value:null;
  }
  globalThis.__readingAutoGloss={
    connect(handler){openSelection=handler;},
    connectContext(handler){contextProvider=handler;notify();},
    subscribe(handler){listeners.add(handler);return ()=>listeners.delete(handler);},
    refreshWindow(){restartWindow();},
    candidates(){
      if(!ready||!settings.autoGlossEnabled)return [];
      return Array.from(owned.values()).filter(validRecord).map(record=>({id:record.id,word:record.word,surface:record.surface,lemma:record.lemma,rect:record.word.getBoundingClientRect()}));
    },
    context(id){return recordContext(byId.get(id));},
    restoreContext(id){
      mutate(()=>{if(id===undefined)clearAllPhraseDisplays();else clearPhraseDisplay({id});});
      mutate(()=>{for(const record of owned.values()){
        if(id!==undefined&&record.id!==id||!validRecord(record))continue;
        record.note.textContent=record.dictionaryGloss;record.dictionaryTitle=dictionaryTitleFor(record);record.word.dataset.readingExplanation=record.dictionaryTitle;record.word.dataset.readingSense='preview';delete record.word.dataset.readingCorrection;
      }});
    },
    markContextState(id,state){
      const record=byId.get(id);if(!validRecord(record)||record.word.dataset.readingSense==='context')return;
      const labels={queued:'待语境纠正',checking:'正在结合原句纠正',uncertain:'语境仍不确定，保留中文预览',error:'语境暂不可用，保留中文预览'};
      if(!labels[state])return;
      record.word.dataset.readingCorrection=state;record.word.dataset.readingExplanation=`${dictionaryTitleFor(record)}\n${labels[state]}`;
    },
    applyContext(id,expected,response){
      const record=byId.get(id),current=recordContext(record),sense=response?.sense;
      if(!validRecord(record)||selected(record.source)||!current||current.context!==expected.context
        ||current.targetStart!==expected.targetStart||current.targetEnd!==expected.targetEnd
        ||sense?.status!=='resolved'||sense.validated!==true||typeof sense.gloss!=='string'||!sense.gloss.trim())return false;
      const unit=sense.display;
      if(unit?.scope==='phrase'&&unit.validated){
        const owner=Number(record.word.dataset.readingPhraseOwner),existing=phraseDisplays.get(owner);
        if(existing&&contextProvider?.(existing.range)?.text!==existing.text)mutate(()=>clearPhraseDisplay({id:owner}));
        const currentOwner=phraseDisplays.get(Number(record.word.dataset.readingPhraseOwner));
        // Later contextual corrections of the same exact phrase replace its
        // note as one unit, rather than silently retaining the first result.
        if(currentOwner){
          if(currentOwner.text!==unit.text)return false;
          const start=unit.originalStart??unit.start,end=unit.originalEnd??unit.end;if(expected.context.slice(start,end)!==unit.text)return false;
          currentOwner.selectionContext={...expected,text:unit.text,targetStart:start,targetEnd:end};
          mutate(()=>{currentOwner.note.textContent='〔'+unit.gloss+'〕';currentOwner.note.dataset.readingExplanation='本句短语义 · '+(unit.terminologyCorrection?'Qwen + 已复核术语校订':unit.scopeSource==='reviewed_technical_term'?'Qwen + 术语词表':'Qwen')+'：'+unit.text+' → '+unit.gloss;currentOwner.record.word.dataset.readingExplanation=currentOwner.note.dataset.readingExplanation+'\n已从单词预览切换为短语释义\n'+dictionaryTitleFor(currentOwner.record,true)+'\n原句：'+current.context+'\n原文依据：'+(sense.evidence||'');});
        }else if(!applyPhraseDisplay(record,expected,unit)){this.markContextState(id,'uncertain');return false;}
        mutate(()=>{record.word.dataset.readingSense='context';record.word.dataset.readingCorrection='corrected';
          record.word.dataset.readingExplanation=`本句短语义 · Qwen：${unit.text} → ${unit.gloss}\n已从单词预览切换为短语释义${sense.terminologyCorrection?' · 已复核术语校订':''}\n${dictionaryTitleFor(record,true)}\n原句：${current.context}\n原文依据：${sense.evidence||''}`;});return true;
      }
      if(record.word.dataset.readingPhraseOwner)return true;
      // Complete model meanings stay available in the title; never slice a clause.
      const gloss=sense.gloss.trim();if([...gloss].length>24||!/[\u3400-\u9fff]/.test(gloss))return false;
      // Update only the note. Keep the original text node and native link intact.
      const changed=record.dictionaryGloss!==gloss;
      mutate(()=>{if(record.note.textContent!==gloss)record.note.textContent=gloss;record.word.dataset.readingSense='context';record.word.dataset.readingCorrection=changed?'corrected':'confirmed';
        record.word.dataset.readingExplanation=`本句义 · Qwen：${gloss}\n${changed?'已纠正中文预览':'已确认中文预览'}：${record.dictionaryGloss}\n${dictionaryTitleFor(record,true)}\n原句：${current.context}\n原文依据：${sense.evidence||'未提供'}\n${sense.candidateSource==='reviewed_contextual_term'?'语境术语候选 · 模型选择':sense.meaningSource==='model_supplement'?'模型补充义':'词典匹配 · 模型消歧'}`;});
      return true;
    },
    async markKnown(lemma){
      const key=String(lemma||'').toLowerCase();if(key.length>80||!/^[a-z]+(?:[' -][a-z]+)*$/.test(key))return;
      await new Promise((resolve,reject)=>chrome.runtime.sendMessage({type:'reading-help-ignore',lemma:key},result=>{
        const error=chrome.runtime.lastError;error||!result?.ok||result.ignored!==true?reject(new Error('保存失败')):resolve(result);
      }));
    }
  };
  function restartWindow(){
    if(!inlineEnabled())return;
    revision++;seen=new WeakMap();progress=new WeakMap();traversal=null;pendingNodes=[];schedule();notify();
  }
  function reflowDictionary(){
    if(!ready||!settings.autoGlossEnabled)return;
    revision++;
    mutate(()=>{for(const [word,record] of owned){
      // Keep the exact source node/range of manual cards, active selections and
      // resolved contexts. Resizing never rewrites these protected annotations.
      if(record.interactivePinned||selected(record.source)||word.dataset.readingSense==='context')continue;
      liftOwned(word,record);
    }});
    seen=new WeakMap();progress=new WeakMap();traversal=null;pendingNodes=[];schedule();notify();
  }
  let windowTimer,resizeTimer,viewportWidth=innerWidth,viewportHeight=innerHeight;
  window.addEventListener('scroll',()=>{if(!inlineEnabled())return;clearTimeout(windowTimer);windowTimer=setTimeout(restartWindow,120);},{passive:true});
  window.addEventListener('resize',()=>{
    if(viewportWidth===innerWidth&&viewportHeight===innerHeight)return;
    viewportWidth=innerWidth;viewportHeight=innerHeight;
    clearTimeout(resizeTimer);resizeTimer=setTimeout(()=>inlineEnabled()?restartWindow():reflowDictionary(),120);
  },{passive:true});
  chrome.storage.onChanged.addListener((changes,area)=>{
    if(area!=='local'||!Object.keys(DEFAULTS).some(k=>changes[k]))return;
    revision++;
    if(['autoGlossEnabled','readingLevel','knownWords','readingHelpFeedback'].some(key=>changes[key]))dictionaryResults.clear();
    for(const key of Object.keys(DEFAULTS))if(changes[key]){changedSettingKeys.add(key);settings[key]=changes[key].newValue??DEFAULTS[key];}
    settings=normalize(settings);ready=true;clearTimeout(timer);
    if(['autoGlossEnabled','readingLevel','glossDensity','knownWords','readingHelpFeedback'].some(key=>changes[key]))unwrap();
    else{seen=new WeakMap();progress=new WeakMap();traversal=null;pendingNodes=[];notify();}
    schedule();
  });
  const startRevision=revision;
  store('get',DEFAULTS).then(values=>{const merged={...(values||DEFAULTS)};for(const key of changedSettingKeys)merged[key]=settings[key];settings=normalize(merged);ready=true;schedule();}).catch(()=>{if(startRevision===revision){settings.autoGlossEnabled=false;ready=true;}});
})();
