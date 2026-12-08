(() => {
  if (globalThis.__readingAutoGloss) return;
  const DEFAULTS = {glossDisplay:'auto',glossEnabled:true,readingLevel:'cet4',glossDensity:'normal',wordsKnown:[],wordsHelp:[],wordsMastered:[],senseEnabled:false,preloadScreens:5,senseAllowedSites:[],senseAllSites:true,senseBlockedSites:[]};
  const SKIP = 'script,style,noscript,input,textarea,select,button,pre,code,.ltx_listing[class*="ltx_lst_language_"],.ltx_tag_listingline,.ltx_listing_data,kbd,samp,math,.ltx_Math,.ltx_equation,.ltx_equationgroup,svg,canvas,video,audio,nav,header,footer,[role="navigation"],[role="button"],[role="textbox"],[aria-live],[contenteditable]:not([contenteditable="false"]),[data-local-gloss],[data-reading-word],.textLayer,[data-text-layer],.caption,.captions,.subtitle,.ytp-caption-window-container,ruby,rt,.sheet .g[title]';
  const READING_BLOCK = 'p,li,dd,dt,blockquote,td,th,figcaption';
  let settings={...DEFAULTS,glossEnabled:false}, ready=false, revision=0, timer, running=false, dirty=false, selecting=false;
  let seen=new WeakMap(), progress=new WeakMap(), openSelection;
  // DOM attributes are presentation markers, never an ownership or trust boundary.
  const owned=new Map(),byId=new Map(),listeners=new Set();
  const phraseDisplays=new Map();
  // ---- Overlay display (framework pages) -------------------------------------
  // On React/Vue/Svelte/Angular pages we never replace or split host text nodes
  // (the Google-Translate-breaks-React failure). Words are marked with the CSS
  // Custom Highlight API and notes are drawn in our own layer above each word,
  // like Kindle Word Wise, following Grammarly's overlay approach.
  const FRAMEWORK_MARKERS='#__next,#__nuxt,#___gatsby,[data-reactroot],[data-v-app],[ng-version],[data-server-rendered],astro-island,[data-sveltekit-hydrate],[data-svelte-h],[data-turbo-permanent],script[src*="/_next/static/"],script[src*="/_nuxt/"],script[src*="/_app/immutable/"]';
  let displayMode=null,overlayLayer=null,overlayRoot=null,overlayTimer=0;
  function frameworkPage(){
    if(document.querySelector(FRAMEWORK_MARKERS))return true;
    const mount=document.querySelector('body > #root, body > #app, body > #__app');
    return Boolean(mount?.firstElementChild&&document.querySelector('script[type="module"],script[src*="react"],script[src*="vue"],script[src*="chunk"]'));
  }
  function resolveDisplayMode(){
    if(displayMode)return displayMode;
    displayMode=settings.glossDisplay==='overlay'||settings.glossDisplay!=='inline'&&frameworkPage()?'overlay':'inline';
    return displayMode;
  }
  const overlayMode=()=>resolveDisplayMode()==='overlay';
  function ensureOverlay(){
    if(overlayLayer?.isConnected)return overlayRoot;
    overlayLayer=document.createElement('reading-gloss-layer');
    overlayLayer.dataset.localGloss='layer';
    overlayLayer.style.cssText='all:initial;position:absolute;top:0;left:0;width:0;height:0;z-index:2147483645;pointer-events:none';
    overlayRoot=overlayLayer.attachShadow({mode:'open'});
    const style=document.createElement('style');
    style.textContent=`.n{position:absolute;left:0;top:0;white-space:nowrap;font:normal 11px/1 system-ui,-apple-system,"PingFang SC",sans-serif;color:#2f6b4c;background:#ffffffd9;border-radius:3px;padding:1px 3px;pointer-events:auto;cursor:pointer;user-select:none;transform-origin:0 100%}
.n[data-sense="context"]{color:#2c5aa0}.n[data-tentative][data-sense="preview"]{opacity:.6}.n[data-tentative][data-sense="preview"]::after{content:"?";opacity:.7}
.n[data-reading-mastered],.n[hidden]{display:none}.n.p{color:#365f9d}
.n[data-tone="dark"]{background:#14181cd9;color:#9fd8b3}.n[data-tone="dark"][data-sense="context"],.n[data-tone="dark"].p{color:#a9c6f5}`;
    overlayRoot.append(style);document.documentElement.append(overlayLayer);
    overlayRoot.addEventListener('click',event=>{if(event.isTrusted)overlayNoteClick(event);});
    overlayRoot.addEventListener('dblclick',event=>{if(event.isTrusted)overlayNoteDoubleClick(event);});
    return overlayRoot;
  }
  function overlayNote(text,className='n'){const note=document.createElement('span');note.className=className;note.dataset.localGloss=className==='n'?'auto-note':'phrase-note';note.textContent=text;ensureOverlay().append(note);return note;}
  const recordStart=record=>record.overlay?record.start:0;
  const recordEnd=record=>record.overlay?record.end:record.source.length;
  function recordRange(record){const range=document.createRange();range.setStart(record.source,recordStart(record));range.setEnd(record.source,recordEnd(record));return range;}
  function virtualWord(record){
    const attributes=new Set();
    return {overlay:true,dataset:{},title:'',
      get isConnected(){return record.source.isConnected;},get parentElement(){return record.source.parentElement;},get parentNode(){return record.source.parentNode;},
      closest(selector){return record.source.parentElement?.closest(selector)||null;},
      getBoundingClientRect(){return recordRange(record).getBoundingClientRect();},
      hasAttribute(name){return attributes.has(name);},
      toggleAttribute(name,force){const on=force===undefined?!attributes.has(name):Boolean(force);on?attributes.add(name):attributes.delete(name);scheduleOverlayLayout();return on;}};
  }
  // Topmost page element at a point, ignoring our own note layer and card host.
  function hostElementAt(x,y){return document.elementsFromPoint(x,y).find(element=>element!==overlayLayer&&element.id!=='local-gloss-host')||null;}
  const fontSizes=new WeakMap();
  function layoutOverlay(){
    overlayTimer=0;if(!overlayRoot)return;
    const items=[];
    for(const record of owned.values())if(record.overlay)items.push({record,note:record.note,range:validRecord(record)?recordRange(record):null});
    for(const display of phraseDisplays.values())if(display.overlay)items.push({note:display.note,range:display.range,phrase:true});
    // Batch all reads, then all writes, to avoid layout thrashing.
    const reads=items.map(item=>{
      if(!item.range)return null;const rects=item.range.getClientRects();const rect=item.phrase?rects[rects.length-1]:rects[0];
      if(!rect||rect.width===0)return null;const parent=(item.record?.source||item.range.endContainer).parentElement;
      // Hide notes whose word is covered by something else (sticky headers, menus).
      if(rect.bottom>0&&rect.top<innerHeight&&parent){const hit=hostElementAt(Math.min(innerWidth-1,Math.max(0,rect.left+rect.width/2)),Math.min(innerHeight-1,Math.max(0,rect.top+rect.height/2)));
        if(hit&&hit!==parent&&!parent.contains(hit)&&!hit.contains(parent))return null;
        // The note is drawn just above the word: that spot must also belong to the text's
        // own block (not a sticky header or overlapping widget).
        const aboveY=rect.top-6;if(aboveY>0){const above=hostElementAt(Math.min(innerWidth-1,Math.max(0,rect.left+2)),aboveY);
          if(above&&above!==parent&&!parent.contains(above)&&!above.contains(parent))return null;}}
      // Font size and tone come from the page itself (light text => dark page), not the OS theme.
      let style=parent&&fontSizes.get(parent);
      if(parent&&!style){const css=getComputedStyle(parent),rgb=(css.color.match(/[\d.]+/g)||[0,0,0]).map(Number);
        style={size:parseFloat(css.fontSize)||16,dark:(0.2126*rgb[0]+0.7152*rgb[1]+0.0722*rgb[2])/255>0.6};fontSizes.set(parent,style);}
      return {rect,size:style?.size||16,dark:Boolean(style?.dark)};
    });
    const sx=scrollX,sy=scrollY,highlights=[];
    items.forEach((item,index)=>{
      const read=reads[index],note=item.note;if(!read){note.hidden=true;return;}
      note.hidden=false;const fontPx=Math.max(9,Math.min(14,read.size*.62));note.style.fontSize=fontPx+'px';
      if(read.dark)note.dataset.tone='dark';else delete note.dataset.tone;
      if(item.record){
        const word=item.record.word;note.dataset.sense=word.dataset.readingSense||'preview';
        note.toggleAttribute('data-tentative',Object.hasOwn(word.dataset,'readingTentative'));
        if(!word.hasAttribute('data-reading-mastered'))highlights.push(item.range);
        note.style.transform=`translate(${Math.round(read.rect.left+sx)}px,${Math.round(read.rect.top+sy-fontPx-3)}px)`;
      }else note.style.transform=`translate(${Math.round(read.rect.right+sx+2)}px,${Math.round(read.rect.top+sy-fontPx-3)}px)`;
    });
    if(globalThis.CSS?.highlights&&globalThis.Highlight)CSS.highlights.set('reading-words',new Highlight(...highlights));
  }
  function scheduleOverlayLayout(){if(overlayRoot&&!overlayTimer)overlayTimer=requestAnimationFrame(layoutOverlay);}
  addEventListener('scroll',()=>{if(overlayRoot)scheduleOverlayLayout();},{passive:true});
  addEventListener('resize',scheduleOverlayLayout,{passive:true});
  addEventListener('scroll',event=>{if(event.target!==document&&overlayRoot)scheduleOverlayLayout();},{passive:true,capture:true});
  document.fonts?.ready?.then(scheduleOverlayLayout);
  new ResizeObserver(scheduleOverlayLayout).observe(document.documentElement);
  function overlayRecordForNote(note){return [...owned.values()].find(record=>record.overlay&&record.note===note);}
  function refreshPhraseHighlights(){if(globalThis.CSS?.highlights&&globalThis.Highlight){CSS.highlights.set('reading-phrases',new Highlight(...Array.from(phraseDisplays.values()).filter(value=>!value.note.hasAttribute('data-reading-mastered')).map(value=>value.range)));}}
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
      if(range.comparePoint(record.source,recordStart(record))!==0||range.comparePoint(record.source,recordEnd(record))!==0)continue;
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
    if(overlapping.some(value=>value.text===unit.text&&value.range.comparePoint(record.source,recordStart(record))===0))return true;
    if(overlapping.length)return false;
    const members=[...owned.values()].filter(member=>validRecord(member)&&range.comparePoint(member.source,recordStart(member))===0&&range.comparePoint(member.source,recordEnd(member))===0);
    if(members.some(member=>selected(member.source)))return false;
    const note=document.createElement('span');note.dataset.localGloss='phrase-note';note.title='';note.dataset.readingPhrase=unit.text;note.textContent='〔'+String(unit.gloss).replace(/^\s*\[[^\]]{1,6}\]\s*/,'')+'〕';note.dataset.readingExplanation='本句短语义 · '+(unit.terminologyCorrection?'模型 + 已复核术语校订':unit.scopeSource==='reviewed_technical_term'?'模型 + 术语词表':'模型')+'：'+unit.text+' → '+unit.gloss;
    const overlay=Boolean(record.overlay);
    if(overlay){note.remove();note.className='n p';ensureOverlay().append(note);}
    mutate(()=>{for(const member of members){member.note.style.display='none';member.word.dataset.readingPhraseOwner=String(record.id);}
      if(!overlay){const end=range.cloneRange();end.collapse(false);end.insertNode(note);}
      phraseDisplays.set(record.id,{note,overlay,range:range.cloneRange(),text:unit.text,context:expected.context,selectionContext,members,record});refreshPhraseHighlights();});
    return true;
  }
  // Page-local lexical results only (no original sentences or model meanings).
  // Reflow can reuse them; level/personal-policy changes invalidate the cache.
  const dictionaryResults=new Map(),phraseResults=new Map(),DICTIONARY_CACHE_LIMIT=4096;
  let nextId=0,contextProvider,onMastery;
  function notify(){for(const listener of listeners){try{listener();}catch(_){}}}
  let traversal=null, pendingNodes=[], restartRequested=true;
  const changedSettingKeys=new Set();
  // Match complete lexical runs before filtering. Apostrophes, Unicode hyphens,
  // letters and digits must never turn a rejected token into smaller words.
  const TOKEN_RUN=/[\p{L}\p{M}\p{N}\p{Pd}'’‘ʼ\uFF07\u00AD\u2212_\u200c\u200d]+/gu;
  const TOKEN_CHARACTER=/[\p{L}\p{M}\p{N}\p{Pd}'’‘ʼ\uFF07\u00AD\u2212_\u200c\u200d]/u;
  function tokenBefore(text,index){return index>0&&TOKEN_CHARACTER.test(Array.from(text.slice(Math.max(0,index-2),index)).at(-1)||'');}
  function tokenAfter(text,index){return index<text.length&&TOKEN_CHARACTER.test(String.fromCodePoint(text.codePointAt(index)));}
  // Reviewed reading units can compete even when each component is familiar.
  // Single-word additions require a nearby cue for the intended sense.
  // Reviewed multi-word reading units that ECDICT lacks. Domain-specific units are
  // only offered when the page is recognisably in that domain (>=3 distinct cues).
  const technicalUnits = [
    ['model-based reinforcement learning', '基于模型的强化学习', 84, null, null, 'ml'],
    ['reinforcement learning', '强化学习', 78, null, null, 'ml'],
    ['recursive self-improvement', '递归自我改进', 80, null, null, 'ml'],
    ['off-policy evaluation', '离策略评估', 83, null, null, 'ml'],
    ['credit assignment', '贡献归因', 79, null, null, 'ml'],
    ['execution traces?', '执行轨迹', 70, 'execution trace', null, 'ml'],
    ['alternative explanations?', '替代解释', 66, 'alternative explanation'],
    ['power consumption', '功耗', 68],
    ['insurance polic(?:y|ies)', '保险单', 73, 'insurance policy'],
    ['river banks?', '河岸', 65, 'river bank'],
    ['in parallel', '并行', 60],
    ['harness(?:es)?', '运行框架', 72, 'harness:software', /(?:\btest\s+@|@\s+(?:for (?:the )?(?:agent|model)\b|to run (?:the )?(?:agent|tests)\b))/i, 'ml'],
    ['credit', '贡献度', 70, 'credit:attribution', /\b(?:assign(?:s|ed|ing)?|allocat(?:e|es|ed|ing))\s+@\s+(?:across|among|to)\s+(?:the\s+)?(?:branches|agents|hypotheses|contributors)\b/i],
  ].map(([pattern,gloss,score,key,cue,domain])=>({pattern:new RegExp(pattern,'gi'),gloss,score,key,cue,domain:domain||null}));
  const DOMAIN_CUES={ml:/\b(?:machine learning|deep learning|neural networks?|language models?|LLMs?|reinforcement learning|gradient|training data|fine-tun\w*|benchmarks?|datasets?|transformers?|inference|GPU|optimi[sz]ation|algorithms?|agents?|policy|reward)\b/gi,
    code:/\b(?:JavaScript|TypeScript|Python|Rust|Java|C\+\+|APIs?|repos?|repositor(?:y|ies)|git|GitHub|npm|compil(?:e|er|ed)|runtime|frameworks?|databases?|servers?|deploy\w*|commits?|browsers?|CSS|HTML|React|components?|quer(?:y|ies)|cache|backend|frontend|syntax|debug\w*|source code|codebase|config\w*|variables?|functions?)\b/gi};
  let domainCache={key:'',domains:new Set()};
  function pageDomains(){
    const key=location.href+'|'+(document.body?.childElementCount||0);if(domainCache.key===key)return domainCache.domains;
    const text=(document.title+' '+(document.querySelector('meta[name="description"]')?.content||'')+' '+(document.body?.innerText||'').slice(0,6000));
    const domains=new Set();for(const [domain,cue] of Object.entries(DOMAIN_CUES)){const hits=new Set([...text.matchAll(cue)].map(match=>match[0].toLowerCase().replace(/s$/,'')));if(hits.size>=3)domains.add(domain);}
    domainCache={key,domains};return domains;
  }
  function matchesSenseCue(cue,text,start,end){
    const before=text.slice(Math.max(0,start-120),start).split(/[.!?;\n]/).at(-1);
    const after=text.slice(end,end+120).split(/[.!?;\n]/)[0];
    return cue.test(before+'@'+after);
  }
  function reviewedUnits(node,text,offset,end){
    // A bounded window keeps local sense cues near this occurrence.
    const slice=text.slice(offset,end),matches=[];
    const domains=pageDomains();
    for(const unit of technicalUnits){
      if(unit.domain&&!domains.has(unit.domain))continue;
      for(const hit of slice.matchAll(unit.pattern)){
        const word=hit[0],index=offset+hit.index,stop=index+word.length;
        if(tokenBefore(text,index)||tokenAfter(text,stop)||!wholeSourceToken(node,text,index,stop,word)||!tokenNear(node,index,stop))continue;
        if(unit.cue&&!matchesSenseCue(unit.cue,text,index,stop))continue;
        matches.push({word,index,unit});
      }
    }
    const covered=new Set();
    return matches.filter(match=>{
      if(covered.has(match.index))return false;
      covered.add(match.index);
      return true;
    });
  }
  const root=()=>document.body||document.documentElement;
  function store(method,values){return Store[method](values);}
  function normalize(values){return {glossDisplay:['inline','overlay'].includes(values.glossDisplay)?values.glossDisplay:'auto',glossEnabled:values.glossEnabled!==false,readingLevel:values.readingLevel==='cet6'?'cet6':'cet4',glossDensity:values.glossDensity==='dense'?'dense':'normal',senseEnabled:values.senseEnabled===true,senseAllowedSites:Array.isArray(values.senseAllowedSites)?values.senseAllowedSites.slice(0,256).filter(value=>typeof value==='string'):[],senseAllSites:values.senseAllSites!==false,senseBlockedSites:Array.isArray(values.senseBlockedSites)?values.senseBlockedSites.slice(0,256).filter(value=>typeof value==='string'):[],preloadScreens:Number(values.preloadScreens)===10?10:5,wordsKnown:Array.isArray(values.wordsKnown)?values.wordsKnown.filter(x=>typeof x==='string').map(x=>x.toLowerCase()).slice(0,5000):[],wordsMastered:Array.isArray(values.wordsMastered)?values.wordsMastered.slice(-2048):[],wordsHelp:Array.isArray(values.wordsHelp)?values.wordsHelp.slice(-512):[]};}
  const senseKey=(kind,lemma,gloss)=>kind+':'+lemma.toLowerCase()+'|'+gloss.trim();
  let masteredKeys=new Map(),helpKeys=new Map(),unitHelpScores=new Map();
  function refreshFeedbackKeys(){
    masteredKeys=new Map(settings.wordsMastered.map(entry=>[entry?.key,entry?.at]));
    const events=settings.wordsHelp;
    helpKeys=new Map();
    unitHelpScores=new Map();
    const groups=new Map();
    for(const event of Array.isArray(events)?events:[]){
      if(!event?.scope)continue;
      helpKeys.set(event.scope,event.at);
      if(!groups.has(event.scope))groups.set(event.scope,[]);
      groups.get(event.scope).push(event);
    }
    for(const [key,group] of groups){
      const repeated=group.some((event,index)=>event.contextId&&group.slice(0,index).some(prior=>
        prior.contextId&&prior.contextId!==event.contextId&&event.at-prior.at>=30*60*1000));
      unitHelpScores.set(key,group.some(event=>event.source==='explicit_card_request')?95:repeated?15:4);
    }
  }
  const mastered=key=>masteredKeys.has(key)&&masteredKeys.get(key)>=(helpKeys.get(key)??0);
  const knownKey=lemma=>'sense:'+String(lemma||'').toLowerCase()+'|已认识';
  const knownLemma=lemma=>masteredKeys.has(knownKey(lemma));
  function previewKey(lemma,gloss,readingKey){
    return readingKey?'unit:'+readingKey:senseKey('preview',lemma,gloss);
  }
  function personalHelp(word,explicit=false){const events=settings.wordsHelp;return events.some(event=>event&&!event.scope&&(!explicit||event.source==='explicit_card_request')&&(event.word===word||event.lemma===word));}
  function observe(){observer.observe(root(),{childList:true,subtree:true,characterData:true,attributes:true,attributeFilter:['hidden','class','style']});}
  function mutate(fn){observer.disconnect();try{fn();}finally{observe();scheduleOverlayLayout();}}
  function liftOwned(word,record){
    for(const display of [...phraseDisplays.values()])if(display.record===record||display.members.includes(record))clearPhraseDisplay(display.record);
    record.note.remove();
    if(record.overlay){byId.delete(record.id);owned.delete(word);scheduleOverlayLayout();return;}
    // Preserve every remaining child, including content the host added or edited.
    if(word.parentNode){const fragment=document.createDocumentFragment();while(word.firstChild)fragment.append(word.firstChild);word.replaceWith(fragment);}
    byId.delete(record.id);owned.delete(word);
  }
  function unwrap(){
    mutate(()=>{for(const [word,record] of owned)liftOwned(word,record);
      for(const block of document.querySelectorAll('[data-reading-gloss-lines]'))block.removeAttribute('data-reading-gloss-lines');});
    displayMode=null;
    seen=new WeakMap();progress=new WeakMap();
    traversal=null;pendingNodes=[];restartRequested=true;notify();
  }
  function schedule(restart=true){
    dirty=true;if(restart)restartRequested=true;
    if(!ready||!settings.glossEnabled||running)return;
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
  function inlineEnabled(){if(!/^https?:$/.test(location.protocol))return false;return settings.senseAllSites?!settings.senseBlockedSites.includes(location.origin):settings.senseEnabled&&settings.senseAllowedSites.includes(location.origin);}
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
    if(item.selectionEvidence?.some(value=>value.type==='personal_repeated_lookup'))return '· 此词曾在不同句子中多次查阅。';
    if(item.selectionEvidence?.some(value=>value.type==='personal_single_lookup'))return '· 此词曾查阅，小幅提高提示优先级。';
    if(item.reviewedReadingUnit)return '· 当前表达匹配已校订术语。';
    const facts=Array.isArray(item.selectionEvidence)?item.selectionEvidence:[],lines=[];
    const add=text=>{if(text&&!lines.includes(text)&&lines.length<5)lines.push(text);};
    if(item.personalPriority==='direct'||facts.some(value=>value?.type==='personal_needs_help'))add('你曾对本词请求帮助，因此优先提示。');
    else if(item.personalPriority==='similar'||facts.some(value=>value?.type==='personal_near_frequency'))add('与曾求助的词常见度接近，小幅优先提示。');
    const entries=facts.filter(value=>value?.type==='learner_cefr').flatMap(value=>Array.isArray(value.entries)?value.entries:[]);
    const positions={n:'名词',v:'动词',adj:'形容词',adv:'副词',pron:'代词',prep:'介词',conj:'连词',det:'限定词',num:'数词',interj:'感叹词',phrase:'短语'};
    for(const [source,name] of [['octanove10','Octanove'],['cefrj16','CEFR-J']]){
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
    // Very long blocks (old-style pages that put a whole essay in one <td> with <br><br>
    // between paragraphs) are split into ~paragraph-sized vertical bands for the density cap.
    const block=readingBlock(node.parentElement),segment=blockWords(block)>LONG_BLOCK_WORDS?Math.floor(top/LONG_BLOCK_BAND_PX):-1;
    return {lemma,score,top,bucket:Math.floor(top/Math.max(1,innerHeight)),block,segment,...extra};
  }
  const blockWordCache=new WeakMap(),LONG_BLOCK_WORDS=250,LONG_BLOCK_BAND_PX=260,LONG_BLOCK_BAND_WORDS=90;
  function blockWords(block){
    if(!block)return 100;
    const cached=blockWordCache.get(block),text=block.textContent||'';
    if(cached&&cached.length===text.length)return cached.words;
    const words=(text.match(/[A-Za-z]+(?:['’-][A-Za-z]+)*/g)||[]).length;blockWordCache.set(block,{length:text.length,words});return words;
  }
  function placeCandidate(candidate,placed,limit){
    const contextual=inlineEnabled(),dense=settings.glossDensity==='dense';
    // This is a reading-distance/display policy, never a mastery estimate. A
    // distant occurrence is eligible again, including within one long block.
    const gap=innerHeight*(dense?.75:1.5);
    if(placed.some(value=>{
      const nearby=Math.abs(value.top-candidate.top)<gap;
      if(!nearby)return false;
      if(candidate.readingKey)return value.readingKey===candidate.readingKey;
      return !contextual&&!value.readingKey&&value.lemma===candidate.lemma;
    }))return false;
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
    // Density safety valve (lexical-coverage research: below ~85-90% known words a
    // text becomes frustrating, and gloss floods hurt comprehension). The learner
    // model decides which words; this only caps a block at ~15% (normal) / 25%
    // (dense) of its running words, between 4-8 / 6-12 glosses.
    const words=candidate.segment>=0?LONG_BLOCK_BAND_WORDS:blockWords(candidate.block);
    const blockCap=dense?Math.min(12,Math.max(6,Math.ceil(words*.25))):Math.min(8,Math.max(4,Math.ceil(words*.15)));
    if(!relax(placed.filter(value=>value.block===candidate.block&&value.segment===candidate.segment),blockCap)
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
    // Full ECDICT candidates (with POS) beat the frozen compact list, whose first
    // short sense is often a rare one (species→外形, carbon→副本). Grammar notes
    // such as "xx的复数" are not glosses; leading domain tags like [计] are dropped.
    const clean=value=>String(value||'').replace(/^\s*\[[^\]]{1,6}\]\s*/,'').trim();
    const candidates=(item.previewCandidates||[]).map(value=>({...value,gloss:clean(value.gloss)}))
      .filter(value=>/[\u3400-\u9fff]/.test(value.gloss)&&!/(?:复数|第三人称|过去式|过去分词|现在分词|的变体|单数)/.test(value.gloss));
    const matched=pos&&candidates.find(value=>value.pos===pos);
    // Versioned display errata stay authoritative; otherwise POS match, then the
    // first full-dictionary sense, then the compact entry. No generated Chinese.
    const reviewed=item.displaySource==='reviewed_correction'?clean(item.displayGloss):'';
    // On programming / ML pages the dictionary's computing sense ([计]) is usually the
    // right preview (closure→闭包, not 倒闭); the model still confirms it in context.
    let technical=null;
    if(!reviewed){const domains=pageDomains();if(domains.has('code')||domains.has('ml')){
      const tagged=(item.previewCandidates||[]).filter(value=>/^\s*\[计\]/.test(String(value.gloss||''))).map(value=>({...value,gloss:clean(value.gloss)})).filter(value=>/[\u3400-\u9fff]/.test(value.gloss)&&value.gloss.length<=8&&!/命令|指令|DOS|的缩写|函数名/.test(value.gloss));
      technical=(pos&&tagged.find(value=>value.pos===pos))||tagged[0]||null;}}
    const chosen=technical||matched;
    const gloss=reviewed||chosen?.gloss||candidates[0]?.gloss||clean(shortGloss(item))||clean(item.previewGloss)||'';
    return {gloss,posHint:matched?pos:'',candidateId:chosen?.id||null};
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
  document.addEventListener('pointerup',event=>{if(event.isTrusted){selecting=false;if(dirty)schedule(false);}},true);
  document.addEventListener('pointercancel',()=>{selecting=false;if(dirty)schedule(false);},true);
  async function scan(){
    if(selecting||running||!ready||!settings.glossEnabled)return;
    if(restartRequested){traversal=null;pendingNodes=[];restartRequested=false;}
    mutate(()=>{for(const [word,record] of owned){
      if(!validRecord(record)){if(record.overlay)seen.delete(record.source);liftOwned(word,record);continue;}
    }});
    running=true;dirty=false;
    const version=revision,limit=settings.glossDensity==='dense'?600:400;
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
          if(/^[A-Z]/.test(word)&&!personalHelp(word.toLowerCase())||settings.wordsKnown.includes(word.toLowerCase())&&!personalHelp(word.toLowerCase(),true)||!tokenNear(node,start,stop))continue;
          matches.push({word,index:offset+match.index});
          const lower=word.toLowerCase();if(!unique.has(lower)){unique.add(lower);words.push(word);}
          if(unique.size>=192){end=offset+match.index+word.length;break;}
        }
        const units=reviewedUnits(node,text,offset,end);
        if(matches.length||units.length)jobs.push({node,text,matches,units,end});else advance(node,text,end);
      }
      dirty=!exhausted;
      if(!jobs.length)return;
      const missing=words.filter(word=>!dictionaryResults.has(word.toLowerCase()));
      const phraseQueries=[...new Set(jobs.flatMap(job=>job.matches.flatMap(match=>phraseWindows(job,match).map(value=>value.word.toLowerCase()))))].filter(value=>!phraseResults.has(value)).slice(0,256);
      const response=missing.length||phraseQueries.length?await new Promise((resolve,reject)=>{
        chrome.runtime.sendMessage({type:'auto-gloss-lookup',words:missing,phrases:phraseQueries,level:settings.readingLevel,maxResults:80},result=>{
          const error=chrome.runtime.lastError;error?reject(new Error(error.message)):resolve(result);
        });
      }):{ok:true,results:[]};
      if(version!==revision||!settings.glossEnabled)return;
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
      if(selecting){
        // A response arrived during a drag. Retry precisely these source nodes
        // after release instead of restarting the entire document traversal.
        pendingNodes.unshift(...jobs.map(job=>job.node));
        dirty=true;
        return;
      }
      const known=new Set(settings.wordsKnown);
      const initial=[];
      for(const record of owned.values()){
        if(!validRecord(record)||inlineEnabled()&&!nearWindow(record.word.getBoundingClientRect()))continue;
        initial.push(placement(record.source,recordStart(record),recordEnd(record),record.lemma,record.priorityScore??50,
          {record,readingKey:record.readingKey,replaceable:false}));
      }
      const placed=[...initial],candidates=[];
      let candidateOrder=0;
      for(const job of jobs){
        if(!job.node.isConnected||job.node.nodeValue!==job.text||!visible(job.node.parentElement)||selected(job.node))continue;
        const reviewedRanges=new Set(job.units.map(({index,word})=>index+':'+word.length));
        for(const match of job.units){
          const {unit,word}=match,lemma=word.toLowerCase().replace(/\s+/g,' ');
          if(known.has(lemma)||(unit.key&&known.has(unit.key)))continue;
          if(mastered(previewKey(lemma,unit.gloss,unit.key||lemma)))continue;
          const boost=unitHelpScores.get(previewKey(lemma,unit.gloss,unit.key||lemma))||0;
          const score=boost===95?95:Math.min(100,unit.score+boost);
          const item={lemma,translation:unit.gloss,displayGloss:unit.gloss,reviewedReadingUnit:true};
          candidates.push(placement(job.node,match.index,match.index+word.length,lemma,score,{
            job,match,target:match,item,gloss:unit.gloss,contextRequired:false,readingKey:unit.key||lemma,senseCue:unit.cue,order:candidateOrder++
          }));
        }
        for(const match of job.matches){
          let item=results.get(match.word.toLowerCase()),target=match;
          const contextRequired=needsContext(item);
          if(!(item?.suggested||contextRequired))continue;
          // found/making/known/lower…: the surface is also a form of a basic word the reader
          // knows; showing the independent entry's first sense (found→建立) is usually wrong.
          if(item?.rejectionReason==='independent_inflection_sense'&&item.personalPriority!=='direct')continue;
          const phrase=phraseWindows(job,match).find(value=>phraseResults.get(value.word.toLowerCase())&&!known.has(value.word.toLowerCase()));
          if(phrase){const entry=phraseResults.get(phrase.word.toLowerCase());target=phrase;item={...item,lemma:phrase.word.toLowerCase(),translation:entry.translation,displayGloss:entry.displayGloss,previewCandidates:[],previewPhrase:true};}
          if(reviewedRanges.has(target.index+':'+target.word.length))continue;
          const lemma=(item?.lemma||target.word).toLowerCase(),preview=localPreview(item,job.text,target.index,target.index+target.word.length),gloss=preview.gloss;
          if(!/[\u3400-\u9fff]/.test(gloss)||known.has(lemma)&&item.personalPriority!=='direct'
            ||inlineEnabled()&&!tokenNear(job.node,target.index,target.index+target.word.length))continue;
          if(knownLemma(lemma)||knownLemma(match.word)||!inlineEnabled()&&mastered(previewKey(lemma,gloss)))continue;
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
      const accepted=new Map();
      for(const value of placed.filter(value=>value.job)){
        if(!accepted.has(value.job))accepted.set(value.job,[]);
        accepted.get(value.job).push(value);
      }
      const evicted=initial.filter(value=>!placed.includes(value));
      const overlay=overlayMode();
      mutate(()=>{for(const job of jobs){
        if(!job.node.isConnected||job.node.nodeValue!==job.text||!visible(job.node.parentElement))continue;
        if(selected(job.node)){seen.delete(job.node);progress.delete(job.node);continue;}
        if(overlay){
          for(const chosen of (accepted.get(job)||[])){
            const match=chosen.target,{item,lemma,contextRequired,gloss}=chosen;
            if(inlineEnabled()&&(owned.size>=1600||!tokenNear(job.node,match.index,match.index+match.word.length)))continue;
            const repeated=Array.from(owned.values()).some(value=>value.lemma===lemma);
            const referenceTitle=`${item.reviewedReadingUnit?'术语参考':'词典参考'} · 中文预览（待语境确认）：${match.word}\n${dictionaryText(item.translation)||gloss}\n选词依据：\n${selectionSummary(item)}`;
            const record={id:++nextId,overlay:true,source:job.node,start:match.index,end:match.index+match.word.length,lemma,surface:match.word,dictionaryGloss:gloss,referenceTitle,repeated,contextRequired,preview:chosen.preview,priorityScore:chosen.score,readingKey:chosen.readingKey,senseCue:chosen.senseCue,selectionReason:selectionSummary(item)};
            record.word=virtualWord(record);record.word.dataset.readingWord=lemma;record.word.dataset.readingSurface=match.word;record.word.dataset.readingSense='preview';
            const senseCount=new Set((item.previewCandidates||[]).map(value=>value.gloss)).size;
            if(!item.reviewedReadingUnit&&!chosen.preview?.posHint&&senseCount>2)record.word.dataset.readingTentative='';
            record.note=overlayNote(gloss);
            job.node.parentElement?.closest(READING_BLOCK)?.setAttribute('data-reading-gloss-lines','');
            record.dictionaryTitle=dictionaryTitleFor(record);record.word.dataset.readingExplanation=record.dictionaryTitle;
            owned.set(record.word,record);byId.set(record.id,record);
          }
          advance(job.node,job.text,job.end);
          continue;
        }
        const fragment=document.createDocumentFragment();let cursor=0,changed=false;
        const addProcessedText=text=>{if(!text)return;const node=document.createTextNode(text);seen.set(node,text);fragment.append(node);};
        const selectedUnits=(accepted.get(job)||[]).sort((a,b)=>a.target.index-b.target.index);
        for(const chosen of selectedUnits){
          const match=chosen.target;
          if(inlineEnabled()&&(owned.size>=1600||!tokenNear(job.node,match.index,match.index+match.word.length)))continue;
          const {item,lemma,contextRequired,gloss}=chosen;
          addProcessedText(job.text.slice(cursor,match.index));
          const word=document.createElement('span');word.dataset.readingWord=lemma;word.dataset.readingSurface=match.word;
          const referenceLabel=item.reviewedReadingUnit?'术语参考 · 中文预览（待语境确认）':(item.displaySource==='reviewed_correction'?'已校订词典参考':'词典参考')+' · 中文预览（待语境确认）';
          const raw=dictionaryText(item.translation);
          const referenceContent=item.displaySource==='reviewed_correction'?`${gloss}\n原始词典：${raw||'未提供'}`:raw||gloss;
          const repeated=initial.some(value=>value.lemma===lemma)||Array.from(owned.values()).some(value=>value.lemma===lemma);
          const referenceTitle=`${referenceLabel}：${match.word}（并非本句义；${job.node.parentElement.closest('a')?'保留链接跳转':'点击查看原句释义'}）\n${referenceContent}\n选词依据：\n${selectionSummary(item)}`;
          word.dataset.readingSense='preview';
          // Kindle Word Wise style: a preview chosen among several senses without
          // a syntax hint is shown as tentative until context correction confirms it.
          const senseCount=new Set((item.previewCandidates||[]).map(value=>value.gloss)).size;
          if(!item.reviewedReadingUnit&&!chosen.preview?.posHint&&senseCount>2)word.dataset.readingTentative='';
          const source=document.createTextNode(match.word),note=document.createElement('span');
          note.dataset.localGloss='auto-note';note.setAttribute('aria-hidden','true');note.textContent=gloss;
          word.append(source,note);fragment.append(word);
          const record={id:++nextId,word,source,note,lemma,surface:match.word,dictionaryGloss:gloss,referenceTitle,repeated,contextRequired,preview:chosen.preview,priorityScore:chosen.score,readingKey:chosen.readingKey,senseCue:chosen.senseCue,selectionReason:selectionSummary(item)};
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
      if(overlay){refreshMasteryVisibility();scheduleOverlayLayout();}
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
    scheduleOverlayLayout();
    if(!meaningful)return;
    mutate(()=>{
      for(const display of phraseDisplays.values()){
        const current=validRecord(display.record)?contextProvider?.(display.range):null;
        if(!current||current.text!==display.text||recordContext(display.record)?.context!==display.context)clearPhraseDisplay(display.record);
      }
      for(const [word,record] of owned){
        if(!record.senseCue||!validRecord(record)||!contextProvider)continue;
        const block=readingBlock(word.parentElement);
        if(!records.some(change=>block.contains(change.target)))continue;
        const context=recordContext(record);
        if(context&&matchesSenseCue(record.senseCue,context.context,context.targetStart,context.targetEnd))continue;
        if(selected(record.source))continue;
        liftOwned(word,record);
        seen.delete(record.source);
      }
    });
    schedule();
    notify();
  });
  observe();
  function setMasteryVisibility(record,hidden){
    record.word.toggleAttribute('data-reading-mastered',Boolean(hidden));
    record.note.toggleAttribute('data-reading-mastered',Boolean(hidden));
  }
  function refreshMasteryVisibility(){
    for(const record of owned.values()){
      const key=record.masteryKey||previewKey(record.lemma,record.dictionaryGloss,record.readingKey);
      const hidden=mastered(key)||knownLemma(record.lemma)||knownLemma(record.surface)||(record.confirmedGloss&&mastered(previewKey(record.lemma,record.confirmedGloss,record.readingKey)));
      setMasteryVisibility(record,hidden);
    }
    for(const display of phraseDisplays.values()){
      const gloss=display.note.textContent.replace(/^〔|〕$/g,'');
      display.note.toggleAttribute('data-reading-mastered',mastered(senseKey('sense',display.text,gloss)));
    }
    if(phraseDisplays.size)refreshPhraseHighlights();
  }
  let pendingNoteClick;
  document.addEventListener('pointerdown',()=>clearTimeout(pendingNoteClick),true);
  document.addEventListener('dblclick',event=>{
    if(!event.isTrusted||!/^https?:$/.test(location.protocol))return;
    const note=event.target.closest?.('[data-local-gloss="auto-note"],[data-local-gloss="phrase-note"]');
    if(!note||note.closest('a'))return;
    const phrase=[...phraseDisplays.values()].find(display=>display.note===note);
    const record=phrase?.record||owned.get(note.parentElement);
    if(!validRecord(record)||(!phrase&&record.note!==note))return;
    if(phrase&&recordContext(record)?.context!==phrase.context)return;
    const text=phrase?.text||record.surface;
    const gloss=note.textContent.replace(/^〔|〕$/g,'');
    const key=phrase?senseKey('sense',text,gloss)
      :record.masteryKey||previewKey(record.lemma,record.dictionaryGloss,record.readingKey);
    clearTimeout(pendingNoteClick);
    event.preventDefault();
    getSelection()?.removeAllRanges();
    onMastery?.(key,text,note.getBoundingClientRect());
  });
  function overlayRecordAt(x,y){
    if(!overlayRoot)return null;const point=document.caretRangeFromPoint?.(x,y);const node=point?.startContainer;if(node?.nodeType!==Node.TEXT_NODE)return null;
    return [...owned.values()].find(record=>record.overlay&&record.source===node&&record.start<=point.startOffset&&point.startOffset<=record.end&&validRecord(record)
      &&Array.from(recordRange(record).getClientRects()).some(rect=>x>=rect.left&&x<=rect.right&&y>=rect.top&&y<=rect.bottom))||null;
  }
  function openRecordCard(record){
    if(!validRecord(record))return;record.interactivePinned=true;
    openSelection?.(recordRange(record),record.word,null,record.selectionReason,record.readingKey,record.word.hasAttribute('data-reading-mastered'));
  }
  function overlayNoteClick(event){
    const note=event.composedPath()[0]?.closest?.('.n');if(!note||event.detail>1)return;
    const phrase=[...phraseDisplays.values()].find(display=>display.note===note);
    clearTimeout(pendingNoteClick);
    pendingNoteClick=setTimeout(()=>{
      if(phrase){if(recordContext(phrase.record)?.context===phrase.context)openSelection?.(phrase.range.cloneRange(),phrase.record.word,phrase.selectionContext,phrase.record.selectionReason);return;}
      openRecordCard(overlayRecordForNote(note));
    },300);
  }
  function overlayNoteDoubleClick(event){
    const note=event.composedPath()[0]?.closest?.('.n');if(!note||!/^https?:$/.test(location.protocol))return;
    const phrase=[...phraseDisplays.values()].find(display=>display.note===note);
    const record=phrase?.record||overlayRecordForNote(note);if(!validRecord(record))return;
    const gloss=note.textContent.replace(/^〔|〕$/g,'');
    const key=phrase?senseKey('sense',phrase.text,gloss):record.masteryKey||previewKey(record.lemma,record.dictionaryGloss,record.readingKey);
    clearTimeout(pendingNoteClick);event.preventDefault();getSelection()?.removeAllRanges();
    onMastery?.(key,phrase?.text||record.surface,note.getBoundingClientRect());
  }
  document.addEventListener('click',event=>{
    if(event.isTrusted&&overlayRoot&&!event.composedPath().includes(overlayLayer)&&settings.glossEnabled&&event.detail===1&&!getSelection()?.toString().trim()){
      const hit=overlayRecordAt(event.clientX,event.clientY);
      if(hit&&!hit.source.parentElement?.closest('a')){openRecordCard(hit);return;}
    }
    const phraseNote=event.target.closest?.('[data-local-gloss="phrase-note"]');
    if(event.isTrusted&&phraseNote){if(event.detail>1)return;pendingNoteClick=setTimeout(()=>{const display=[...phraseDisplays.values()].find(value=>value.note===phraseNote);if(display&&!getSelection()?.toString().trim()&&recordContext(display.record)?.context===display.context)openSelection?.(display.range.cloneRange(),display.record.word,display.selectionContext,display.record.selectionReason);},300);return;}
    if(!event.isTrusted)return;const word=event.target.closest?.('[data-reading-word]');
    const record=owned.get(word);
    if(!record||!settings.glossEnabled||getSelection()?.toString().trim())return;
    if(word.closest('a'))return; // A prose-link annotation never hijacks its href.
    if(record.source.nodeType!==Node.TEXT_NODE||record.source.parentNode!==word||word.firstChild!==record.source
      ||record.source.nodeValue!==record.surface||!/^[-A-Za-z' ]+$/.test(record.source.nodeValue)
      ||word.dataset.readingWord!==record.lemma||word.dataset.readingSurface!==record.surface)return;
    // Keep a manually opened source anchored while its card/inference may still
    // be active. This is UI stability, not a positive knowledge/feedback signal.
    record.interactivePinned=true;
    const range=document.createRange();range.setStart(record.source,0);range.setEnd(record.source,record.source.length);
    const open=()=>{
      if(validRecord(record))openSelection?.(range,word,null,record.selectionReason,record.readingKey,word.hasAttribute('data-reading-mastered'));
    };
    if(event.target===record.note){
      if(event.detail===1)pendingNoteClick=setTimeout(open,300);
      return;
    }
    open();
  });
  function validRecord(record){
    if(record?.overlay)return owned.get(record.word)===record&&record.source.isConnected&&record.source.nodeValue?.slice(record.start,record.end)===record.surface&&record.note.isConnected;
    return !!record&&owned.get(record.word)===record&&record.word.isConnected
      &&record.source.nodeType===Node.TEXT_NODE&&record.source.parentNode===record.word
      &&record.word.firstChild===record.source&&record.source.nodeValue===record.surface
      &&record.note.parentNode===record.word;
  }
  function recordContext(record){
    if(!validRecord(record)||!contextProvider)return null;
    const range=recordRange(record);
    const value=contextProvider(range);
    return value&&value.text===record.surface&&value.context.slice(value.targetStart,value.targetEnd)===record.surface?value:null;
  }
  globalThis.__readingAutoGloss={
    connect(handler){openSelection=handler;},
    annotatedAt(node,start,end){return [...owned.values()].some(record=>record.overlay&&record.source===node&&record.start<end&&start<record.end);},
    displayMode(){return resolveDisplayMode();},
    connectMastery(handler){onMastery=handler;},
    reviewedTarget(node,start,end){
      if(!node?.parentElement||!visible(node.parentElement))return null;
      const text=node.nodeValue;
      const candidates=reviewedUnits(node,text,Math.max(0,start-80),Math.min(text.length,end+80));
      const hit=candidates.find(match=>match.index<=start&&match.index+match.word.length>=end);
      return hit?{start:hit.index,end:hit.index+hit.word.length,scope:'unit:'+(hit.unit.key||hit.word.toLowerCase())}:null;
    },
    connectContext(handler){contextProvider=handler;notify();},
    subscribe(handler){listeners.add(handler);return ()=>listeners.delete(handler);},
    refreshWindow(){restartWindow();},
    candidates(){
      if(!ready||!settings.glossEnabled)return [];
      return Array.from(owned.values()).filter(record=>validRecord(record)&&!record.word.hasAttribute('data-reading-mastered')).map(record=>({id:record.id,word:record.word,surface:record.surface,lemma:record.lemma,rect:record.word.getBoundingClientRect()}));
    },
    context(id){return recordContext(byId.get(id));},
    restoreContext(id){
      mutate(()=>{if(id===undefined)clearAllPhraseDisplays();else clearPhraseDisplay({id});});
      mutate(()=>{for(const record of owned.values()){
        if(id!==undefined&&record.id!==id||!validRecord(record))continue;
        delete record.masteryKey;
        delete record.confirmedGloss;
        setMasteryVisibility(record,mastered(previewKey(record.lemma,record.dictionaryGloss,record.readingKey)));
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
      const record=byId.get(id);
      if(record?.word.hasAttribute('data-reading-mastered'))return false;
      const current=recordContext(record),sense=response?.sense;
      if(!validRecord(record)||selected(record.source)||!current||current.context!==expected.context
        ||current.targetStart!==expected.targetStart||current.targetEnd!==expected.targetEnd
        ||sense?.status!=='resolved'||sense.validated!==true||typeof sense.gloss!=='string'||!sense.gloss.trim())return false;
      const unit=sense.display;
      if(unit?.scope==='phrase'&&unit.validated){
        const key=senseKey('sense',unit.text,unit.gloss);
        if(mastered(key)){
          record.masteryKey=key;
          setMasteryVisibility(record,true);
          return true;
        }
        const owner=Number(record.word.dataset.readingPhraseOwner),existing=phraseDisplays.get(owner);
        if(existing&&contextProvider?.(existing.range)?.text!==existing.text)mutate(()=>clearPhraseDisplay({id:owner}));
        const currentOwner=phraseDisplays.get(Number(record.word.dataset.readingPhraseOwner));
        // Later contextual corrections of the same exact phrase replace its
        // note as one unit, rather than silently retaining the first result.
        if(currentOwner){
          if(currentOwner.text!==unit.text)return false;
          const start=unit.originalStart??unit.start,end=unit.originalEnd??unit.end;if(expected.context.slice(start,end)!==unit.text)return false;
          currentOwner.selectionContext={...expected,text:unit.text,targetStart:start,targetEnd:end};
          mutate(()=>{currentOwner.note.textContent='〔'+String(unit.gloss).replace(/^\s*\[[^\]]{1,6}\]\s*/,'')+'〕';currentOwner.note.dataset.readingExplanation='本句短语义 · '+(unit.terminologyCorrection?'模型 + 已复核术语校订':unit.scopeSource==='reviewed_technical_term'?'模型 + 术语词表':'模型')+'：'+unit.text+' → '+unit.gloss;currentOwner.record.word.dataset.readingExplanation=currentOwner.note.dataset.readingExplanation+'\n已从单词预览切换为短语释义\n'+dictionaryTitleFor(currentOwner.record,true)+'\n原句：'+current.context+'\n原文依据：'+(sense.evidence||'');});
        }else if(!applyPhraseDisplay(record,expected,unit)){this.markContextState(id,'uncertain');return false;}
        mutate(()=>{record.word.dataset.readingSense='context';record.word.dataset.readingCorrection='corrected';
          record.word.dataset.readingExplanation=`本句短语义 · 模型：${unit.text} → ${unit.gloss}\n已从单词预览切换为短语释义${sense.terminologyCorrection?' · 已复核术语校订':''}\n${dictionaryTitleFor(record,true)}\n原句：${current.context}\n原文依据：${sense.evidence||''}`;});return true;
      }
      if(record.word.dataset.readingPhraseOwner)return true;
      // Complete model meanings stay available in the title; never slice a clause.
      const gloss=sense.gloss.replace(/^\s*\[[^\]]{1,6}\]\s*/,'').trim();if([...gloss].length>24||!/[\u3400-\u9fff]/.test(gloss))return false;
      // Update only the note. Keep the original text node and native link intact.
      record.masteryKey=record.readingKey?'unit:'+record.readingKey:senseKey('sense',record.lemma,gloss);
      record.confirmedGloss=gloss;
      if(mastered(record.masteryKey)||mastered(previewKey(record.lemma,gloss,record.readingKey))){
        setMasteryVisibility(record,true);
        return true;
      }
      const changed=record.dictionaryGloss!==gloss;
      mutate(()=>{if(record.note.textContent!==gloss)record.note.textContent=gloss;record.word.dataset.readingSense='context';record.word.dataset.readingCorrection=changed?'corrected':'confirmed';
        record.word.dataset.readingExplanation=`本句义 · 模型：${gloss}\n${changed?'已纠正中文预览':'已确认中文预览'}：${record.dictionaryGloss}\n${dictionaryTitleFor(record,true)}\n原句：${current.context}\n原文依据：${sense.evidence||'未提供'}\n${sense.candidateSource==='reviewed_contextual_term'?'语境术语候选 · 模型选择':sense.meaningSource==='model_supplement'?'模型补充义':'词典匹配 · 模型消歧'}`;});
      return true;
    },
    async markKnown(lemma){
      const key=String(lemma||'').toLowerCase();if(key.length>80||!(/^[a-z]+(?:[' -][a-z]+)*$/.test(key)||['harness:software','credit:attribution'].includes(key)))throw new Error('忽略词格式无效');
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
    if(!ready||!settings.glossEnabled)return;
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
  Store.onChanged((changes,area)=>{
    if(area!=='local'||!Object.keys(DEFAULTS).some(k=>changes[k]))return;
    const onlyFeedback=Object.keys(DEFAULTS).filter(key=>changes[key]).every(key=>key==='wordsMastered'||key==='wordsHelp');
    if(onlyFeedback){
      for(const key of ['wordsMastered','wordsHelp']){
        if(!changes[key])continue;
        changedSettingKeys.add(key);
        settings[key]=changes[key].newValue??DEFAULTS[key];
      }
      settings=normalize(settings);
      refreshFeedbackKeys();
      if(changes.wordsHelp)dictionaryResults.clear();
      // Learning actions never rebuild visible prose or move the reading position.
      refreshMasteryVisibility();
      return;
    }
    revision++;
    if(['glossEnabled','readingLevel','wordsKnown','wordsHelp'].some(key=>changes[key]))dictionaryResults.clear();
    for(const key of Object.keys(DEFAULTS))if(changes[key]){changedSettingKeys.add(key);settings[key]=changes[key].newValue??DEFAULTS[key];}
    settings=normalize(settings);refreshFeedbackKeys();ready=true;clearTimeout(timer);
    if(['glossEnabled','readingLevel','glossDensity','wordsKnown','wordsHelp','wordsMastered','glossDisplay'].some(key=>changes[key]))unwrap();
    else{seen=new WeakMap();progress=new WeakMap();traversal=null;pendingNodes=[];notify();}
    schedule();
  });
  // Keep the extension service worker warm while the reader is actively reading:
  // a cold worker re-parses ~28 MB of word lists (~1 s in Chrome). Extension API
  // calls reset the 30 s idle timer; nothing is sent while the tab is hidden/idle.
  let lastActivity=Date.now();
  for(const type of ['scroll','pointerdown','keydown','wheel'])addEventListener(type,()=>{lastActivity=Date.now();},{passive:true,capture:true});
  setInterval(()=>{
    if(document.hidden||!ready||!settings.glossEnabled||Date.now()-lastActivity>180000)return;
    try{chrome.runtime.sendMessage({type:'keepalive'},()=>void chrome.runtime.lastError);}catch(_){}
  },20000);
  const startRevision=revision;
  store('get',DEFAULTS).then(values=>{const merged={...(values||DEFAULTS)};for(const key of changedSettingKeys)merged[key]=settings[key];settings=normalize(merged);refreshFeedbackKeys();ready=true;schedule();}).catch(()=>{if(startRevision===revision){settings.glossEnabled=false;settings.senseAllSites=false;ready=true;}});
})();
