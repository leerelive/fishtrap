(() => {
  if (globalThis.__localReadingGloss) return;
  globalThis.__localReadingGloss = true;
  const HOST_ID = 'local-gloss-host';
  const MAX_CHARS = 1600;
  const MAX_BLOCKS = 300;
  const ENGLISH_ARTICLES=/^(?:a|an|the)$/i;
  const OWN = '[data-local-gloss]';
  const SKIP = 'input,textarea,select,[contenteditable]:not([contenteditable="false"]),[role="textbox"],pre,code,.ltx_listing[class*="ltx_lst_language_"],.ltx_tag_listingline,.ltx_listing_data,kbd,samp,nav,header,footer,button,script,style,noscript,' + OWN;
  const BLOCKS = 'p,li,h1,h2,h3,h4,h5,h6,blockquote,td,.textLayer > span,[data-text-layer] > span';
  const CONTEXT_CHARS = 1200;
  const AUTO_SENSE_DELAY = 250;
  const HELP_SKIP = SKIP + ',a,label,summary,[role="button"],[role="link"],[role="tab"],[role="menuitem"],[data-reading-word],.textLayer,[data-text-layer],.caption,.captions,.subtitle,.ytp-caption-window-container,ruby,rt';
  const styles = `:host{all:initial;font:14px/1.65 -apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif;color:#19333b}*{box-sizing:border-box}.card{pointer-events:auto;background:#fff;border:1px solid #d8e4e7;border-radius:12px;box-shadow:0 8px 32px #132c3c24;padding:14px;overflow:auto;max-height:min(420px,70vh)}.head{display:flex;align-items:center;gap:12px;justify-content:space-between;font-weight:600;margin-bottom:7px}.body{white-space:pre-wrap;overflow-wrap:anywhere}.meta{font-size:11px;color:#657a80;margin-top:8px}button{font:inherit;font-size:12px;cursor:pointer;border:1px solid #cedcde;border-radius:6px;background:#f4f9f9;color:#274851;padding:4px 8px}button:hover{background:#e3f0ee}.tools{display:flex;gap:8px;margin-top:10px}.original{font-size:13px;color:#bad2dc;margin-bottom:5px}.subtitle{background:#15282dec;color:#fff;text-align:center;font-size:19px;max-height:30vh}.subtitle .meta{color:#b5cbd0}.inline{background:#edf6f3;border-left:3px solid #419d86;color:#264b43;padding:8px 12px;margin:6px 0 12px;font-size:15px;white-space:pre-wrap;overflow-wrap:anywhere}.status{font-size:13px}.close{flex:none}`;
  const selectionStyles = `.head>span{min-width:0;overflow-wrap:anywhere}.selection-term{font-size:16px;font-weight:650;overflow-wrap:anywhere;margin-bottom:10px}.sense-panel{border-top:1px solid #e4ecee;padding:10px 0 0;margin-top:10px}.sense-heading{display:flex;align-items:center;justify-content:space-between;gap:12px;font-size:12px;font-weight:650;color:#536e77;margin-bottom:5px}.sense-gloss{font-size:18px;color:#173f3b}.sense-status[data-state="uncertain"],.sense-status[data-state="error"]{color:#8b5b1d}.sense-status[data-state="pending"],.sense-status[data-state="cancelled"]{color:#657a80}.sense-phrase{font-size:12px;color:#526f7d;margin-top:5px}.sense-tools{display:flex;gap:8px;flex-wrap:wrap;margin-top:10px}.dictionary-details{margin-top:7px;font-size:12px;color:#45626c}.dictionary-details summary{cursor:pointer}.dictionary-details ol{padding-left:20px;margin:5px 0}.dictionary-details li{margin:4px 0}.dictionary-phonetic{font-size:12px;color:#687d84;margin-bottom:4px}.sense-evidence{margin-top:7px;font-size:12px;color:#526c77}.sense-evidence summary{cursor:pointer}.sense-evidence blockquote{margin:5px 0;padding-left:9px;border-left:2px solid #cbdde2;white-space:pre-wrap;overflow-wrap:anywhere}.selection-card .body{white-space:normal}.selection-card .dictionary-gloss,.selection-card .sense-status{white-space:pre-wrap;overflow-wrap:anywhere}`;
  const outer = document.createElement('div');
  outer.id = HOST_ID;
  outer.dataset.localGloss = 'overlay';
  const shadow = outer.attachShadow({mode:'open'});
  const style = document.createElement('style'); style.textContent = styles + selectionStyles;
  shadow.appendChild(style);
  document.documentElement.appendChild(outer);
  const selectionPanel = document.createElement('section');
  const feedbackPanel=document.createElement('section');
  feedbackPanel.style.cssText='position:fixed;right:16px;bottom:16px;width:max-content;max-width:calc(100vw - 32px);pointer-events:none';
  const statusPanel = document.createElement('section');
  const subtitlePanel = document.createElement('section');
  for (const panel of [selectionPanel,statusPanel,subtitlePanel]) {
    panel.style.position = 'fixed'; panel.style.pointerEvents = 'none'; shadow.appendChild(panel);
  }
  shadow.appendChild(feedbackPanel);
  statusPanel.style.cssText += ';right:16px;top:16px;width:min(360px,calc(100vw - 32px))';
  subtitlePanel.style.cssText += ';bottom:8%;left:10%;width:80%';
  let selectionVersion = 0, pageVersion = 0, subtitleVersion = 0;
  let activeSelection;
  let pageState = {running:false,total:0,done:0,failed:0,truncated:false};
  let clickVocabulary=false,clickSettingsChanged=false;
  let autoContext=true,settingsVersion=0,pageTranslationEnabled=false,pageSettingsVersion=0;
  const settingsPromise=new Promise(resolve=>{
    if(!chrome.storage?.local?.get||typeof Store==='undefined'){resolve();return;}
    const version=settingsVersion,pageSettingsAtRead=pageSettingsVersion;let settled=false;
    const done=values=>{
      if(settled)return;settled=true;
      const failed=Boolean(chrome.runtime?.lastError);
      if(!clickSettingsChanged)clickVocabulary=!failed&&values?.clickVocabulary!==false;
      if(version===settingsVersion)autoContext=!failed && values?.autoContext!==false;
      if(pageSettingsAtRead===pageSettingsVersion)pageTranslationEnabled=!failed && values?.pageTranslationEnabled===true;
      if(!pageTranslationEnabled)clearPage();
      resolve();
    };
    try{
      Store.get({autoContext:true,pageTranslationEnabled:false,clickVocabulary:true}).then(done,()=>done({autoContext:false,pageTranslationEnabled:false,clickVocabulary:false}));
    }catch{done({autoContext:false,pageTranslationEnabled:false,clickVocabulary:false});}
  });
  if(typeof Store!=='undefined')Store.onChanged((changes,area)=>{
    if(area!=='local')return;
    if(changes?.clickVocabulary){clickSettingsChanged=true;clickVocabulary=changes.clickVocabulary.newValue!==false;}
    if(changes?.autoContext){
      settingsVersion++;autoContext=changes.autoContext.newValue!==false;
      if(!autoContext)activeSelection?.cancelAutomatic?.();
    }
    if(changes?.pageTranslationEnabled){
      pageSettingsVersion++;pageTranslationEnabled=changes.pageTranslationEnabled.newValue===true;
      if(!pageTranslationEnabled)clearPage();
    }
  });
  let subtitleEnabled = false, subtitleTimer, lastSubtitle = '', captionGeneration = 0, subtitleInFlight = false;
  const subtitleCache = new Map();
  let renderedSubtitle='';
  let fullscreenUnsupported=false;
  function syncOverlayHost(){
    const fullscreen=document.fullscreenElement;
    fullscreenUnsupported=!!fullscreen && /^(VIDEO|AUDIO|IFRAME|EMBED|OBJECT)$/.test(fullscreen.tagName);
    const target=fullscreen && !fullscreenUnsupported ? fullscreen : document.documentElement;
    if(outer.parentNode!==target)target.appendChild(outer);
    if(fullscreenUnsupported){
      if(subtitleEnabled)toggleSubtitles(false);
      pageStatus('原生视频全屏不支持网页字幕浮层。请退出全屏，或使用播放器的网页全屏，再重新开启字幕翻译。');
    }
  }
  document.addEventListener('fullscreenchange',syncOverlayHost);
  syncOverlayHost();

  const shortcutActions = new WeakMap();
  function button(label, action) {
    const b = document.createElement('button'); b.type='button'; b.textContent=label;
    b.addEventListener('click', action);
    // Keyboard shortcuts call the action from our own trusted keydown handler only;
    // kept in a closure map so page scripts cannot trigger it through the open shadow root.
    shortcutActions.set(b, action); return b;
  }
  function card(panel, title, close) {
    panel.replaceChildren();
    const box = document.createElement('div'); box.className='card';
    const head = document.createElement('div'); head.className='head';
    const label = document.createElement('span'); label.textContent=title;
    head.append(label,button('关闭', close));
    const body = document.createElement('div'); body.className='body';
    box.append(head,body); panel.append(box); return {box,body};
  }
  function send(message) {
    return new Promise((resolve,reject) => {
      try {
        chrome.runtime.sendMessage(message, response => {
          const error = chrome.runtime.lastError;
          if(error) return reject(new Error('扩展连接失效，请刷新网页'));
          if(!response?.ok) return reject(new Error(response?.error || '翻译失败'));
          resolve(response);
        });
      } catch { reject(new Error('扩展连接失效，请刷新网页')); }
    });
  }
  function request(text, context='', mode='sentence') {
    return send({type:'translate',text,context,mode});
  }
  function meta(result) {
    const source = /dict/i.test(result.source || '') ? '本地词典' : '词义模型';
    return `${source}${Number.isFinite(result.elapsedMs) ? ` · ${Math.round(result.elapsedMs)} ms` : ''}`;
  }
  function isEnglish(text) {
    return /[a-zA-Z]{2}/.test(text) && (text.match(/[a-zA-Z]/g)||[]).length > text.replace(/\s/g,'').length * 0.45;
  }
  function ignored(node) { return !node || !!node.closest(SKIP); }
  function normalizeWhitespaceWithOffsets(text,start,end) {
    let result='';
    const positions=new Array(text.length+1);
    for(let index=0;index<text.length;index++){
      positions[index]=result.length;
      if(/\s/.test(text[index])){
        if(result && !result.endsWith(' '))result+=' ';
      }else result+=text[index];
    }
    positions[text.length]=result.length;
    result=result.trimEnd();
    return {context:result,targetStart:Math.min(result.length,positions[start]),targetEnd:Math.min(result.length,positions[end])};
  }
  let documentContextTitle='',documentContextBase='';
  const readingLineKinds=new WeakMap();
  function readingDocumentContext(element){
    if(documentContextTitle!==document.title||!documentContextBase){
      documentContextTitle=document.title;const abstract=document.querySelector('.ltx_abstract,article .abstract,[role="doc-abstract"]')?.cloneNode(true);
      abstract?.querySelectorAll('[data-local-gloss],script,style').forEach(node=>node.remove());
      documentContextBase=('文档标题：'+document.title.slice(0,200)+(abstract?'\n原文摘要：'+abstract.textContent.replace(/\s+/g,' ').trim().slice(0,900):'')).slice(0,1200);
    }
    const section=element?.closest('section')?.querySelector(':scope > h1,:scope > h2,:scope > h3,:scope > .ltx_title')?.cloneNode(true);
    section?.querySelectorAll('[data-local-gloss]').forEach(node=>node.remove());
    return documentContextBase+(section?'\n当前小节：'+section.textContent.trim().slice(0,160):'');
  }
  function contextAround(range) {
    const element=node=>node.nodeType===Node.ELEMENT_NODE?node:node.parentElement;
    const startElement=element(range.startContainer);
    const endElement=element(range.endContainer);
    const paragraphSelector='p,li,blockquote,td,h1,h2,h3,h4,h5,h6,.ltx_listingline';
    let fallback=startElement;
    while(fallback && fallback!==document.body && !/^(block|list-item|table-cell|flex|grid)$/.test(getComputedStyle(fallback).display))fallback=fallback.parentElement;
    const listing=startElement?.closest('.ltx_listing'),listingLine=startElement?.closest('.ltx_listingline');
    const listingLines=listing?[...listing.querySelectorAll('.ltx_listingline')]:[];
    const apiLine=line=>{const raw=line.textContent,cached=readingLineKinds.get(line);if(cached?.raw===raw)return cached.api;const copy=line.cloneNode(true);copy.querySelectorAll('[data-local-gloss],.ltx_tag_listingline,.ltx_listing_data').forEach(node=>node.remove());const api=/^\s*(?:[A-Za-z_]\w*\.)+[A-Za-z_]\w*(?:\([^\r\n#]*\))?\s*(?:->[^#]*)?(?:#.*)?$/.test(copy.textContent.replace(/\s+/g,' ').trim());readingLineKinds.set(line,{raw,api});return api;};
    let allowedLines=null;
    const signatureLine=listingLine&&apiLine(listingLine);
    if(listingLine&&!signatureLine){
      const index=listingLines.indexOf(listingLine);let left=index,right=index;
      while(left>0&&!apiLine(listingLines[left-1]))left--;
      while(right+1<listingLines.length&&!apiLine(listingLines[right+1]))right++;
      if(left>0||right+1<listingLines.length)allowedLines=new Set(listingLines.slice(left,right+1));
    }
    // API rows separate logical prose units. Keep an API comment local, and
    // join ordinary wrapped prose only within its surrounding API boundaries.
    let root=startElement?.closest('.textLayer,[data-text-layer]') || (signatureLine?listingLine:null) || listing || startElement?.closest(paragraphSelector) || fallback || startElement;
    if(!root || !root.contains(range.endContainer))root=element(range.commonAncestorContainer);
    if(!root || ignored(root) || !endElement)return null;
    const pdf=!!root.closest('.textLayer,[data-text-layer]');
    const walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);
    const parts=[];
    let raw='',previous;
    for(let node=walker.nextNode();node;node=walker.nextNode()){
      const parent=node.parentElement;
      if(ignored(parent)||!isVisible(parent))continue;
      if(allowedLines&&parent.closest('.ltx_listingline')&&!allowedLines.has(parent.closest('.ltx_listingline')))continue;
      const value=node.nodeValue||'';
      if(!value)continue;
      const differentPdfSpan=pdf && previous && previous.parentElement?.closest('span')!==parent.closest('span');
      const differentBlock=previous && previous.parentElement?.closest(paragraphSelector)!==parent.closest(paragraphSelector);
      const afterBreak=previous?.nextSibling?.nodeName==='BR'||node.previousSibling?.nodeName==='BR';
      if(raw && !/\s$/.test(raw) && !/^\s/.test(value) && (differentPdfSpan||differentBlock||afterBreak))raw+=' ';
      const start=raw.length;raw+=value;parts.push({node,start,end:raw.length});previous=node;
    }
    function pointOffset(container,offset){
      if(container.nodeType===Node.TEXT_NODE){
        const part=parts.find(item=>item.node===container);
        return part?part.start+Math.min(offset,part.end-part.start):null;
      }
      const children=container.childNodes;
      for(let index=offset;index<children.length;index++){
        const child=children[index];
        const part=parts.find(item=>item.node===child||child.contains?.(item.node));
        if(part)return part.start;
      }
      const contained=parts.filter(item=>container.contains(item.node));
      return contained.length?contained.at(-1).end:null;
    }
    let start=pointOffset(range.startContainer,range.startOffset),end=pointOffset(range.endContainer,range.endOffset);
    if(start===null||end===null||end<=start)return null;
    while(start<end && /\s/.test(raw[start]))start++;
    while(end>start && /\s/.test(raw[end-1]))end--;
    // Layout line breaks do not terminate a rendered prose sentence. Normalize
    // before segmentation, carrying exact UTF16 offsets through the projection.
    const prose=normalizeWhitespaceWithOffsets(raw,start,end);raw=prose.context;start=prose.targetStart;end=prose.targetEnd;
    let left=0,right=raw.length;
    if(typeof Intl.Segmenter==='function'){
      const sentences=Array.from(new Intl.Segmenter('en',{granularity:'sentence'}).segment(raw));
      const first=sentences.findIndex(item=>start>=item.index && start<item.index+item.segment.length);
      const last=sentences.findIndex(item=>end>item.index && end<=item.index+item.segment.length);
      if(first>=0 && last>=first){
        left=sentences[first].index;right=sentences[last].index+sentences[last].segment.length;
        if(first>0 && right-sentences[first-1].index<=CONTEXT_CHARS)left=sentences[first-1].index;
        if(last+1<sentences.length && sentences[last+1].index+sentences[last+1].segment.length-left<=CONTEXT_CHARS)right=sentences[last+1].index+sentences[last+1].segment.length;
      }
    }
    if(right-left>CONTEXT_CHARS){
      left=Math.max(left,Math.min(start-Math.floor((CONTEXT_CHARS-(end-start))/2),right-CONTEXT_CHARS));
      left=Math.max(0,Math.min(left,start));right=Math.min(raw.length,left+CONTEXT_CHARS);
      if(right<end){right=end;left=Math.max(0,right-CONTEXT_CHARS);}
    }
    // Do not cut a Unicode surrogate pair at the bounded context edges.
    if(left>0 && /[\uDC00-\uDFFF]/.test(raw[left]) && /[\uD800-\uDBFF]/.test(raw[left-1]))left++;
    if(right<raw.length && /[\uD800-\uDBFF]/.test(raw[right-1]) && /[\uDC00-\uDFFF]/.test(raw[right]))right--;
    const result=normalizeWhitespaceWithOffsets(raw.slice(left,right),start-left,end-left);
    const text=result.context.slice(result.targetStart,result.targetEnd);
    if(!text || result.context.length>CONTEXT_CHARS)return null;
    return {text,...result,documentContext:readingDocumentContext(startElement)};
  }
  function dismissSelection(){
    stopPronunciation();
    selectionVersion++;
    if(activeSelection)clearTimeout(activeSelection.timer);
    activeSelection=null;selectionPanel.replaceChildren();
  }
  function selectionCard(title,text,rect){
    selectionPanel.style.left=`${Math.max(8,Math.min(rect.left,innerWidth-368))}px`;
    const below=Math.max(8,rect.bottom+10);
    const spaceBelow=innerHeight-below-8;
    const spaceAbove=(rect.top??rect.bottom)-18;
    const above=spaceBelow<260&&spaceAbove>spaceBelow;
    selectionPanel.style.top=above?'auto':`${below}px`;
    selectionPanel.style.bottom=above?`${innerHeight-spaceAbove-8}px`:'auto';
    selectionPanel.style.width='min(360px,calc(100vw - 16px))';
    const result=card(selectionPanel,title,dismissSelection);
    result.box.classList.add('selection-card');
    result.box.style.maxHeight=`${Math.max(40,Math.min(520,above?spaceAbove:spaceBelow))}px`;
    result.box.style.overscrollBehavior='contain';
    if(text){const term=document.createElement('div');term.className='selection-term';term.textContent=text;result.body.append(term);}
    return result;
  }
  async function showLongSelection(text,rect) {
    const session={id:selectionVersion};activeSelection=session;
    const {box,body}=selectionCard('选句翻译','',rect);
    body.textContent='翻译中…';
    try {
      const result=await request(text,'','sentence');
      if(activeSelection!==session||session.id!==selectionVersion)return;
      body.textContent=result.translation;
      const info=document.createElement('div');info.className='meta';info.textContent=meta(result);box.append(info);
    } catch(error){if(activeSelection===session&&session.id===selectionVersion)body.textContent=error.message;}
  }
  function friendlySenseReason(reason){
    if(typeof reason==='string' && /[\u3400-\u9fff]/.test(reason))return reason.slice(0,220);
    const reasons={
      no_context:'缺少可靠上下文，可选择整句翻译。',
      insufficient_context:'当前上下文不足以确定词义。',
      unknown_word:'该词未收录，当前原文也没有给出可靠定义。',
      ambiguous_target:'同一个词在原文出现多次，无法确定对应位置。',
      invalid_model_response:'模型结果缺少可靠依据，已保留词典参考。',
      invalid_evidence:'模型给出的依据无法与当前原文对应，已保留词典参考。'
    };
    return reasons[reason]||'当前原文不足以可靠确定这个词或短语的含义。';
  }
  let readingSpeech;
  function stopPronunciation(){
    if(!readingSpeech)return;
    readingSpeech.button.setAttribute('aria-pressed','false');
    readingSpeech=null;
    window.speechSynthesis?.cancel();
  }
  function addPronunciation(term,text){
    const status=document.createElement('span');
    status.setAttribute('role','status');
    status.style.cssText='font-size:12px;color:#536e77';
    const speak=button('',event=>{
      if(!event.isTrusted)return;
      const engine=window.speechSynthesis;
      if(!engine||!window.SpeechSynthesisUtterance){
        status.textContent='浏览器发音不可用';
        return;
      }
      const wasPlaying=readingSpeech?.button===speak;
      stopPronunciation();
      speak.setAttribute('aria-pressed','false');
      if(wasPlaying)return;
      const utterance=new SpeechSynthesisUtterance(text);
      const voices=engine.getVoices();
      const english=voices.filter(voice=>/^en(?:[-_]|$)/i.test(voice.lang));
      const voice=english.find(voice=>voice.localService&&/^en[-_]US$/i.test(voice.lang))
        ||english.find(voice=>voice.localService)||english[0];
      if(voice)utterance.voice=voice;
      utterance.lang=voice?.lang||'en-US';
      utterance.rate=0.8;
      readingSpeech={utterance,button:speak};
      status.textContent='';
      speak.setAttribute('aria-pressed','true');
      const finish=message=>{
        if(readingSpeech?.utterance!==utterance)return;
        readingSpeech=null;
        speak.setAttribute('aria-pressed','false');
        status.textContent=message;
      };
      utterance.onend=()=>finish('');
      utterance.onerror=()=>finish('无法播放，请检查浏览器语音设置');
      try{engine.speak(utterance);}catch(_){finish('无法播放，请检查浏览器语音设置');}
    });
    speak.className='sense-pronounce';
    speak.setAttribute('aria-label','播放英文发音');
    speak.setAttribute('aria-pressed','false');
    speak.title='播放英文发音';
    speak.style.cssText='display:inline-flex;align-items:center;margin-inline-start:8px;vertical-align:middle';
    const icon=document.createElementNS('http://www.w3.org/2000/svg','svg');
    icon.setAttribute('viewBox','0 0 24 24');
    icon.setAttribute('width','16');icon.setAttribute('height','16');icon.setAttribute('aria-hidden','true');
    const path=document.createElementNS('http://www.w3.org/2000/svg','path');
    path.setAttribute('d','M3 9h4l5-4v14l-5-4H3zM16 8a6 6 0 0 1 0 8m3-11a10 10 0 0 1 0 14');
    path.setAttribute('fill','none');path.setAttribute('stroke','currentColor');path.setAttribute('stroke-width','1.7');
    icon.append(path);speak.append(icon);term.append(speak,status);
  }
  function showShortSelection(text,context,rect,autoWord=null,selectionReason=null,readingKey=null,offerHelp=false){
    const session={id:selectionVersion,senseRun:0,timer:null,autoWanted:true,senseOrigin:'auto',text,context};activeSelection=session;
    const current=()=>activeSelection===session && session.id===selectionVersion;
    const {body}=selectionCard('阅读释义',text,rect);
    session.body=body;
    addPronunciation(body.querySelector('.selection-term'),text);
    const dictionaryBox=document.createElement('section');dictionaryBox.className='sense-panel sense-dictionary';
    const dictHeading=document.createElement('div');dictHeading.className='sense-heading';dictHeading.textContent='词典义 · 通用释义';
    const dictPhonetic=document.createElement('div');dictPhonetic.className='dictionary-phonetic';
    const dictGloss=document.createElement('div');dictGloss.className='dictionary-gloss';dictGloss.textContent='正在查本地词典…';
    const dictDetails=document.createElement('details');dictDetails.className='dictionary-details';dictDetails.open=true;dictDetails.hidden=true;
    const dictSummary=document.createElement('summary'),dictList=document.createElement('ol');dictDetails.append(dictSummary,dictList);
    const originalDetails=document.createElement('details');originalDetails.className='dictionary-details dictionary-original';originalDetails.hidden=true;
    const originalSummary=document.createElement('summary');originalSummary.textContent='查看原始词典对照';
    const originalBody=document.createElement('div');originalDetails.append(originalSummary,originalBody);
    dictionaryBox.append(dictHeading,dictPhonetic,dictGloss,dictDetails,originalDetails);
    const senseBox=document.createElement('section');senseBox.className='sense-panel sense-context';
    const senseHeading=document.createElement('div');senseHeading.className='sense-heading';senseHeading.textContent='本句义';
    const senseGloss=document.createElement('div');senseGloss.className='sense-status';senseGloss.dataset.state='pending';senseGloss.textContent='正在准备句中释义…';
    const phrase=document.createElement('div');phrase.className='sense-phrase';
    const source=document.createElement('div');source.className='meta sense-source';
    const evidence=document.createElement('details');evidence.className='sense-evidence';evidence.hidden=true;
    const evidenceLabel=document.createElement('summary');evidenceLabel.textContent='查看原文依据';
    const evidenceQuote=document.createElement('blockquote');evidence.append(evidenceLabel,evidenceQuote);
    const tools=document.createElement('div');tools.className='sense-tools';
    const cancel=button('取消本句释义',()=>{
      clearTimeout(session.timer);session.autoWanted=false;session.senseRun++;
      senseGloss.className='sense-status';senseGloss.dataset.state='cancelled';senseGloss.textContent='已取消本句释义。';
      source.textContent='词典义仍可参考。';cancel.hidden=true;retry.hidden=false;
    });cancel.className='sense-cancel';
    const retry=button('重新判断本句义',event=>{
      if(event.isTrusted)runSense('manual');
    });retry.className='sense-retry';retry.hidden=true;
    if(autoWord && globalThis.__readingAutoGloss){
      // Explicit "I know this" feeds the learner model (mastery) instead of the old
      // ignore list, so the page is not rebuilt and the decision can be undone.
      const known=button(readingKey?'不再提示这个用法':'我认识，不再提示',async event=>{
        if(!event.isTrusted)return;known.disabled=true;
        try{
          if(readingKey){await globalThis.__readingAutoGloss.markKnown(readingKey);known.textContent='已加入本地忽略列表';}
          else await recordKnown(autoWord,known);
        }catch(_){known.textContent='保存失败，请重试';known.disabled=false;}
      });known.className='sense-known';known.dataset.shortcut='a';tools.append(known);session.known=known;session.knownAction=()=>known.disabled||shortcutActions.get(known)({isTrusted:true,shortcut:true});
    }else if(offerHelp){
      const known=button('我认识',async event=>{
        if(!event.isTrusted||!current())return;known.disabled=true;
        session.knownMarked=true;clearTimeout(session.helpTimer);
        try{
          if(session.helpEventId)await send({type:'reading-help-undo',eventId:session.helpEventId});
          await recordKnown(text.toLowerCase(),known);
        }catch(_){known.textContent='保存失败，请重试';known.disabled=false;}
      });known.className='sense-known';known.dataset.shortcut='a';tools.append(known);session.known=known;session.knownAction=()=>known.disabled||shortcutActions.get(known)({isTrusted:true,shortcut:true});
    }
    if(selectionReason){
      const reason=document.createElement('details');
      reason.className='sense-evidence';
      const summary=document.createElement('summary');
      summary.textContent='为什么提示这里';
      const explanation=document.createElement('div');
      explanation.style.whiteSpace='pre-line';
      explanation.textContent=selectionReason;
      reason.append(summary,explanation);
      tools.append(reason);
    }
    if(offerHelp){
      const prefer=button('以后优先提示',async event=>{
        if(!event.isTrusted||!current())return;
        prefer.disabled=true;
        const saved=await saveReadingHelp(session,'explicit_card_request',session.helpScope);
        if(!saved){prefer.textContent='暂未保存，重试';prefer.disabled=false;}
      });
      prefer.className='sense-prefer';prefer.dataset.shortcut='d';session.preferAction=()=>prefer.disabled||shortcutActions.get(prefer)({isTrusted:true,shortcut:true});
      session.prefer=prefer;
      tools.append(prefer);
    }
    tools.append(cancel,retry);senseBox.append(senseHeading,senseGloss,phrase,source,evidence,tools);body.append(dictionaryBox,senseBox);
    session.cancelAutomatic=()=>{
      if(!current()||session.senseOrigin==='manual')return;
      clearTimeout(session.timer);session.autoWanted=false;
      if(senseGloss.dataset.state==='resolved'||senseGloss.dataset.state==='uncertain'||senseGloss.dataset.state==='error')return;
      session.senseRun++;
      senseGloss.className='sense-status';senseGloss.dataset.state='idle';senseGloss.textContent='自动句中义已关闭';
      source.textContent='可点“按句意”，结合当前原文判断。';cancel.hidden=true;retry.hidden=false;retry.textContent='按句意';
    };
    function renderDictionary(response){
      const lookup=response.lookup||response;
      const corrections=lookup.reviewedCorrections||response.reviewedCorrections||[];
      dictHeading.textContent=corrections.length?'词典义 · 已校订词典参考':'词典义 · 通用释义';
      const original=lookup.originalTranslation||response.originalTranslation;
      originalDetails.hidden=!corrections.length||typeof original!=='string';
      originalBody.textContent=typeof original==='string'?original.replace(/\\n/g,'\n'):'';
      const candidates=Array.isArray(lookup.candidates)?lookup.candidates:Array.isArray(response.candidates)?response.candidates:[];
      const found=lookup.found===true || response.source==='dictionary' || response.source==='dictionary_fallback' || candidates.length>0;
      const unavailable=candidates.length?'参见下方词典候选':'词典没有可展示的中文释义。';
      const raw=typeof lookup.translationRaw==='string'?lookup.translationRaw.replace(/\\n/g,'\n'):'';
      dictGloss.textContent=found?(response.source==='model'?lookup.translation||raw||unavailable:response.translation||lookup.translation||raw||unavailable):'本地词典未收录这个词或短语。';
      const lemma=lookup.lemma||response.lemma,phonetic=lookup.phonetic||response.phonetic;
      dictPhonetic.textContent=[lemma&&lemma.toLowerCase()!==text.toLowerCase()?`原形：${lemma}`:'',phonetic?`/${phonetic}/`:''].filter(Boolean).join(' · ');
      dictList.replaceChildren();
      for(const candidate of candidates){
        if(typeof candidate.gloss!=='string'||!candidate.gloss.trim())continue;
        const item=document.createElement('li');item.textContent=[candidate.pos,candidate.gloss,candidate.source==='reviewed_correction'?'（已校订）':candidate.source==='reviewed_contextual_term'?'（语境术语候选）':''].filter(Boolean).join(' ');dictList.appendChild(item);
      }
      dictDetails.hidden=!dictList.childElementCount;dictSummary.textContent=`词典候选（${dictList.childElementCount}项）`;
      dictionaryBox.dataset.source=found?'dictionary':'none';
    }
    async function runSense(origin='manual'){
      if(!current())return;
      if(origin==='auto'&&!autoContext){session.cancelAutomatic();return;}
      session.senseOrigin=origin;session.autoWanted=false;retry.textContent='重新判断本句义';
      clearTimeout(session.timer);const run=++session.senseRun;
      phrase.textContent='';source.textContent='';evidence.hidden=true;
      if(!context || !context.context || context.context.slice(context.targetStart,context.targetEnd)!==text){
        senseGloss.className='sense-status';senseGloss.dataset.state='uncertain';senseGloss.textContent='上下文不足，含义不确定。';
        source.textContent='可选择包含该词的完整句子翻译。';cancel.hidden=true;retry.hidden=false;return;
      }
      senseGloss.className='sense-status';senseGloss.dataset.state='pending';senseGloss.textContent='正在结合原文判断…';
      cancel.hidden=false;retry.hidden=true;
      try{
        const response=await send({type:'translate',text,context:context.context,targetStart:context.targetStart,targetEnd:context.targetEnd,documentContext:context.documentContext||'',mode:'context',domain:'general',priority:'interactive',...(origin==='manual'?{forceRecompute:true}:{})});
        if(!current()||run!==session.senseRun)return;
        if(response.lookup)renderDictionary(response);
        const sense=response.sense;
        if(sense?.status==='resolved' && sense.validated===true && typeof sense.gloss==='string' && sense.gloss.trim()){
          senseGloss.className='sense-status sense-gloss';senseGloss.dataset.state='resolved';senseGloss.textContent=sense.gloss.replace(/^\s*\[[^\]]{1,6}\]\s*/,'');
          const readingPhrase=sense.display?.scope==='phrase'&&sense.display.validated
            ? sense.display.text : sense.phrase;
          if(typeof readingPhrase==='string'&&readingPhrase.trim().toLowerCase()!==text.trim().toLowerCase()){
            phrase.textContent=`搭配：${readingPhrase}`;
            if(/[a-z]/i.test(readingPhrase))addPronunciation(phrase,readingPhrase);
          }
          const origin=sense.terminologyCorrection?'已复核术语校订 · 模型语境判断':sense.scopeSource==='reviewed_technical_term'?'术语词表 · 模型语境判断':sense.meaningSource==='dictionary'?(sense.candidateSource==='reviewed_correction'?'已校订词典匹配 · 模型消歧':'词典匹配 · 模型消歧'):'模型补充义 · 请结合原文';
          source.textContent=`${origin}${Number.isFinite(response.elapsedMs)?` · ${Math.round(response.elapsedMs)} ms`:''}${response.cached?' · 缓存':''}`;
          if(sense.evidence){evidence.hidden=false;evidenceQuote.textContent=sense.evidence;}
        }else{
          senseGloss.className='sense-status';senseGloss.dataset.state='uncertain';senseGloss.textContent='含义不确定';
          source.textContent=friendlySenseReason(sense?.reason);
        }
        cancel.hidden=true;retry.hidden=false;
      }catch(error){
        if(!current()||run!==session.senseRun)return;
        senseGloss.className='sense-status';senseGloss.dataset.state='error';senseGloss.textContent='本句义暂不可用';
        source.textContent=error.message;cancel.hidden=true;retry.hidden=false;
      }
    }
    send({type:'lookup',text}).then(response=>{if(current())renderDictionary(response);}).catch(error=>{
      if(!current())return;
      dictGloss.textContent='本地词典暂不可用';dictPhonetic.textContent=error.message;
    });
    settingsPromise.then(()=>{
      if(!current()||!session.autoWanted)return;
      if(!autoContext){session.cancelAutomatic();return;}
      session.timer=setTimeout(()=>runSense('auto'),AUTO_SENSE_DELAY);
    });
    return session;
  }
  // Single click = look up. Following Saladict/kiss-translator we wait out the
  // double-click interval first (a double click is a copy/select gesture), and only
  // record "needs help" once the card has stayed open long enough to be read.
  const CLICK_SETTLE_MS=320,HELP_DWELL_MS=1500;
  let pendingLookup;
  const cancelPendingLookup=()=>{clearTimeout(pendingLookup);pendingLookup=null;};
  document.addEventListener('dblclick',cancelPendingLookup,true);
  document.addEventListener('selectionchange',()=>{if(pendingLookup&&getSelection()?.toString().trim())cancelPendingLookup();});
  document.addEventListener('click',event=>{
    if(event.isTrusted&&event.detail>1){cancelPendingLookup();return;}
    if(!clickVocabulary||!event.isTrusted||event.button!==0||event.detail!==1||event.ctrlKey||event.metaKey||event.altKey||event.shiftKey
      ||event.defaultPrevented||!/^https?:$/.test(location.protocol)||event.composedPath().includes(outer)||getSelection()?.toString())return;
    const target=event.target;
    if(!target?.closest||target.closest(HELP_SKIP))return;
    const point=document.caretRangeFromPoint(event.clientX,event.clientY);
    const node=point?.startContainer,parent=node?.parentElement;
    if(node?.nodeType!==Node.TEXT_NODE||!target.contains(node)||parent?.closest(HELP_SKIP)||!isVisible(parent))return;
    const source=node.nodeValue,offset=point.startOffset;
    const run=/[\p{L}\p{M}\p{N}\p{Pd}'’‘ʼ_]+/gu;
    for(const hit of source.matchAll(run)){
      const start=hit.index,end=start+hit[0].length;
      if(start>offset)break;
      if(end<offset||!/^[A-Za-z][A-Za-z'-]{1,35}$/.test(hit[0]))continue;
      const range=document.createRange();
      range.setStart(node,start);range.setEnd(node,end);
      if(!Array.from(range.getClientRects()).some(rect=>rect.width>0&&event.clientX>=rect.left&&event.clientX<=rect.right&&event.clientY>=rect.top&&event.clientY<=rect.bottom))continue;
      const context=contextAround(range);
      if(!context||context.text!==hit[0])return;
      const lexical=/[\p{L}\p{M}\p{N}\p{Pd}'’‘ʼ_]/u;
      if(lexical.test(context.context[context.targetStart-1]||'')||lexical.test(context.context[context.targetEnd]||''))return;
      const around=context.context.slice(0,context.targetStart);
      if(/(?:https?:\/\/|www\.)[^\s]*$/i.test(around)||/^:\/\//.test(context.context.slice(context.targetEnd)))return;
      if(globalThis.__readingAutoGloss?.annotatedAt?.(node,start,end))return; // overlay-glossed word: auto-gloss opens its card
      const unit=globalThis.__readingAutoGloss?.reviewedTarget(node,start,end);
      if(!unit&&ENGLISH_ARTICLES.test(context.text))return;
      let chosen=context;
      if(unit){
        const fullRange=document.createRange();
        fullRange.setStart(node,unit.start);fullRange.setEnd(node,unit.end);
        chosen=contextAround(fullRange)||context;
      }
      const rect=range.getBoundingClientRect(),scope=chosen!==context?unit.scope:undefined;
      cancelPendingLookup();
      pendingLookup=setTimeout(()=>{
        pendingLookup=null;
        if(getSelection()?.toString().trim()||!node.isConnected||node.nodeValue!==source)return;
        dismissSelection();
        const session=showShortSelection(chosen.text,chosen,rect,null,null,null,true);
        session.helpScope=scope;
        scheduleHelp(session,'unannotated_click',scope);
      },CLICK_SETTLE_MS);
      return;
    }
  });
  function scheduleHelp(session,source,scope){
    clearTimeout(session.helpTimer);
    session.helpTimer=setTimeout(()=>{
      if(activeSelection!==session||session.knownMarked||getSelection()?.toString().trim())return;
      void saveReadingHelp(session,source,scope);
    },HELP_DWELL_MS);
  }
  async function recordKnown(word,control){
    const key='sense:'+String(word).toLowerCase()+'|已认识';
    const result=await send({type:'reading-mastery-record',key});
    if(!result.recorded)throw new Error('保存失败');
    if(control)control.textContent='已记为认识';
    showFeedback('已记为认识，不再提示',{undoType:'reading-mastery-undo',eventId:result.eventId,buttonClass:'mastery-undo'});
  }
  let feedbackTimer;
  function showFeedback(message,{undoType,eventId,buttonClass}={}){
    clearTimeout(feedbackTimer);
    const box=document.createElement('div');
    box.className='card';
    box.style.cssText='display:flex;align-items:center;gap:10px;padding:8px 12px';
    const status=document.createElement('span');
    status.setAttribute('role','status');
    status.textContent=message;
    box.append(status);
    const dismissLater=()=>{feedbackTimer=setTimeout(()=>box.remove(),10000);};
    if(eventId&&undoType){
      const undo=button('撤销',async event=>{
        if(!event.isTrusted)return;
        clearTimeout(feedbackTimer);
        undo.disabled=true;
        try{
          const response=await send({type:undoType,eventId});
          if(!response.undone)throw new Error('撤销失败');
          status.textContent='已撤销';undo.remove();
        }catch(_){status.textContent='撤销失败，可重试';undo.disabled=false;}
        dismissLater();
      });
      undo.className=buttonClass;
      box.append(undo);
    }
    feedbackPanel.replaceChildren(box);
    dismissLater();
  }
  globalThis.__readingAutoGloss?.connectMastery?.(async(key,text)=>{
    dismissSelection();
    showFeedback('正在保存…');
    try{
      const result=await send({type:'reading-mastery-record',key});
      if(!result.recorded)throw new Error('保存失败');
      showFeedback('已掌握此释义',{undoType:'reading-mastery-undo',eventId:result.eventId,buttonClass:'mastery-undo'});
    }catch(_){showFeedback('掌握状态未保存，请重试');}
  });
  // A double click on prose is a select/copy gesture and never trains the learner model.
  async function saveReadingHelp(session,source,scope){
    if(session.helpBox&&source!=='explicit_card_request')return true;
    if(session.helpPending||!session.context)return false;
    const {text,context}=session;
    session.helpPending=true;
    try{
      const result=await send({type:'reading-help-record',text,context:context.context,targetStart:context.targetStart,targetEnd:context.targetEnd,source,scope});
      if(!result.recorded){
        if(source==='unannotated_click')showFeedback('生词未保存，请重试');
        return false;
      }
      session.helpEventId=result.eventId;
      if(source==='unannotated_click'){
        showFeedback('已记为查词',{undoType:'reading-help-undo',eventId:result.eventId,buttonClass:'help-feedback-undo'});
        return true;
      }
      if(activeSelection!==session)return false;
      const box=document.createElement('div');box.className='help-feedback';box.style.cssText='display:flex;align-items:center;gap:8px;font-size:12px;color:#536e77;margin-top:10px';
      const label=document.createElement('span');label.textContent=source==='explicit_card_request'?'以后优先提示':'已记录查词';box.append(label);
      if(result.created&&result.eventId){
        const undo=button('撤销',async event=>{
          if(!event.isTrusted)return;undo.disabled=true;
          try{await send({type:'reading-help-undo',eventId:result.eventId});label.textContent='已撤销';undo.remove();}
          catch(_){label.textContent='撤销失败';undo.disabled=false;}
        });undo.className='help-feedback-undo';box.append(undo);
      }
      if(source==='explicit_card_request'){session.prefer?.remove();session.helpBox?.remove();}
      session.helpBox=box;session.body.append(box);
      return true;
    }catch(_){if(source==='unannotated_click')showFeedback('生词未保存，请重试');return false;}
    finally{session.helpPending=false;}
  }
  globalThis.__readingAutoGloss?.connectContext?.(contextAround);
  globalThis.__readingAutoGloss?.connect((range,word,phraseContext,selectionReason,readingKey,wasMastered)=>{
    const fresh=contextAround(range);if(!fresh)return;
    const context=phraseContext&&phraseContext.text===fresh.text&&phraseContext.context.slice(phraseContext.targetStart,phraseContext.targetEnd)===fresh.text?phraseContext:fresh;
    dismissSelection();const r=range.getBoundingClientRect();
    const session=showShortSelection(context.text,context,{left:r.left,top:r.top,bottom:r.bottom},word.dataset.readingWord,selectionReason,readingKey);
    if(clickVocabulary&&wasMastered&&readingKey){
      session.helpScope='unit:'+readingKey;
      scheduleHelp(session,'unannotated_click',session.helpScope);
    }
  });
  document.addEventListener('mouseup',event=>{
    if(event.composedPath().includes(outer))return;
    if(!event.isTrusted)return;
    dismissSelection();
    if(ignored(event.target))return;
    const selection=getSelection(),text=selection?.toString().trim()||'';
    if(!text)return;
    if(!selection.rangeCount || text.length>MAX_CHARS || !isEnglish(text))return;
    const range=selection.getRangeAt(0);
    if(ignored(range.startContainer.parentElement)||ignored(range.endContainer.parentElement))return;
    const r=range.getBoundingClientRect(),rect={left:r.left,top:r.top,bottom:r.bottom};
    if(text.split(/\s+/).length<=5 && text.length<=100){
      const context=contextAround(range);
      const offerHelp=context&&!ENGLISH_ARTICLES.test(context.text)&&/^https?:$/.test(location.protocol)&&/^[A-Za-z][A-Za-z'-]{1,35}$/.test(context.text)
        &&range.startContainer===range.endContainer&&!range.startContainer.parentElement?.closest(HELP_SKIP);
      showShortSelection(context?.text||text,context,rect,null,null,null,offerHelp);
    }else showLongSelection(text,rect);
  });
  document.addEventListener('keydown',event=>{
    if(event.key==='Escape')dismissSelection();
    // a = 我认识, d = 以后优先提示, only while a word card is open and not typing.
    if(activeSelection&&event.isTrusted&&!event.ctrlKey&&!event.metaKey&&!event.altKey&&['a','d'].includes(event.key)
      &&!event.target?.closest?.('input,textarea,select,[contenteditable]:not([contenteditable="false"])')){
      const action=event.key==='a'?activeSelection.knownAction:activeSelection.preferAction;
      if(action){event.preventDefault();action();}
    }
  });

  function pageStatus(message) {
    const {body,box}=card(statusPanel,'整页双语',()=>statusPanel.replaceChildren());
    body.className='body status';body.textContent=message;
    const tools=document.createElement('div');tools.className='tools';
    tools.append(button(pageState.running?'取消并清理':'清理译文',clearPage));box.append(tools);
  }
  function clearPage() {
    pageVersion++;pageState={running:false,total:0,done:0,failed:0,truncated:false};
    document.querySelectorAll('[data-local-gloss="translation"]').forEach(el=>el.remove());
    statusPanel.replaceChildren();
  }
  function splitText(text) {
    const parts=[];
    for(let rest=text.trim();rest;) {
      if(rest.length<=MAX_CHARS){parts.push(rest);break;}
      const slice=rest.slice(0,MAX_CHARS);
      let cut=Math.max(slice.lastIndexOf('. ')+1,slice.lastIndexOf('; ')+1,slice.lastIndexOf(' '));
      if(cut<MAX_CHARS/2)cut=MAX_CHARS;
      parts.push(rest.slice(0,cut).trim());rest=rest.slice(cut).trim();
    }
    return parts;
  }
  function insertTranslation(block,text,result,anchor) {
    const el=document.createElement('div');el.dataset.localGloss='translation';
    const root=el.attachShadow({mode:'open'}),css=document.createElement('style');css.textContent=styles;
    const translated=document.createElement('div');translated.className='inline';translated.textContent=text;
    translated.title=meta(result);root.append(css,translated);(anchor&&anchor.isConnected?anchor:block).after(el);
  }
  function isVisible(el){
    if(!el || !el.getClientRects().length)return false;
    for(let node=el;node && node.nodeType===1;node=node.parentElement){
      const style=getComputedStyle(node);
      if(style.display==='none' || style.visibility==='hidden' || style.visibility==='collapse' || Number(style.opacity)===0)return false;
    }
    return true;
  }
  function collectBlocks(){
    const groups=new Map();
    const walker=document.createTreeWalker(document.body || document.documentElement,NodeFilter.SHOW_TEXT);
    for(let node=walker.nextNode();node;node=walker.nextNode()){
      const parent=node.parentElement;
      if(ignored(parent) || !isVisible(parent))continue;
      const block=parent.closest(BLOCKS);
      if(!block || ignored(block))continue;
      if(!groups.has(block))groups.set(block,[]);
      groups.get(block).push(node.nodeValue || '');
    }
    const jobs=[];
    for(const [block,parts] of groups){
      const text=parts.join('').replace(/\s+/g,' ').trim();
      // Old-style pages put a whole essay in one cell, paragraphs separated by <br><br>:
      // translate each paragraph and put its translation right after it.
      if(text.length>2400&&block.querySelector('br'))jobs.push(...splitAtBreaks(block));
      else jobs.push({block,text});
    }
    return jobs.filter(job=>isEnglish(job.text));
  }
  function splitAtBreaks(block){
    const out=[];let text='',last=null,breaks=0;
    const flush=()=>{const value=text.replace(/\s+/g,' ').trim();if(value&&last)out.push({block,anchor:last,text:value});text='';last=null;};
    const walker=document.createTreeWalker(block,NodeFilter.SHOW_TEXT|NodeFilter.SHOW_ELEMENT,{acceptNode:node=>node.nodeType===1&&ignored(node)?NodeFilter.FILTER_REJECT:NodeFilter.FILTER_ACCEPT});
    for(let node=walker.nextNode();node;node=walker.nextNode()){
      if(node.nodeType===1){if(node.tagName==='BR'){breaks++;if(breaks>=2)flush();}continue;}
      if(!node.nodeValue.trim()){continue;}
      breaks=0;text+=node.nodeValue;
      // Anchor at the top-level child of the block that holds this text, so the inserted
      // translation is not placed inside a link or inline span.
      let top=node;
      while(top.parentNode&&top.parentNode!==block&&top.parentNode.nodeType===1&&!top.parentNode.querySelector('br')&&getComputedStyle(top.parentNode).display.startsWith('inline'))top=top.parentNode;
      last=top;
    }
    flush();return out;
  }
  async function translatePage() {
    clearPage();const version=pageVersion;pageState.running=true;
    // Translate what the reader is looking at first, then further down, then above.
    const position=job=>{const r=(job.anchor?.nodeType===3?(()=>{const g=document.createRange();g.selectNode(job.anchor);return g.getBoundingClientRect();})():(job.anchor||job.block).getBoundingClientRect());return r.bottom<0?2e6-r.bottom:r.top<innerHeight?r.top-1e6:r.top;};
    const candidates=collectBlocks().map(job=>({...job,order:position(job)})).sort((a,b)=>a.order-b.order);
    const jobs=[];let characters=0;
    for(const {block,text,anchor} of candidates){
      // Skip giant containers; a malformed page must not monopolize the model.
      if(text.length>12000){pageState.truncated=true;continue;}
      if(jobs.length>=MAX_BLOCKS || characters+text.length>240000){pageState.truncated=true;break;}
      jobs.push({block,text,anchor});characters+=text.length;
    }
    pageState.total=jobs.length;
    if(!jobs.length){pageState.running=false;pageStatus('没有找到可翻译的英文正文。Chrome 内置 PDF 阅读器不支持；仅支持网页中的 PDF 文本层。');return;}
    let cursor=0;
    const update=()=>pageStatus(`${pageState.running?'翻译中':'已完成'}：${pageState.done}/${jobs.length} 块，失败 ${pageState.failed} 块。${pageState.truncated?'本次已按最多300块、总计24万字符限制截取（从当前屏开始）。':''}`);
    update();
    async function worker(){
      while(cursor<jobs.length && version===pageVersion){
        const {block,text,anchor}=jobs[cursor++];
        try{
          const results=[];
          for(const part of splitText(text)){
            if(version!==pageVersion)return;
            results.push(await request(part,'','sentence'));
          }
          if(version!==pageVersion)return;
          if(block.isConnected)insertTranslation(block,results.map(r=>r.translation).join('\n'),results[0],anchor);
        }catch{if(version!==pageVersion)return;pageState.failed++;}
        pageState.done++;update();
      }
    }
    await Promise.all([worker(),worker()]);
    if(version===pageVersion){pageState.running=false;update();}
  }

  function readSubtitle(){
    const youtube=Array.from(document.querySelectorAll('.ytp-caption-segment')).filter(isVisible).map(el=>el.textContent).join(' ');
    if(youtube.trim())return youtube.trim();
    const netflix=Array.from(document.querySelectorAll('.player-timedtext')).filter(isVisible).map(el=>el.textContent).join(' ');
    if(netflix.trim())return netflix.trim();
    for(const video of document.querySelectorAll('video')){
      if(!isVisible(video))continue;
      for(const track of Array.from(video.textTracks||[])){
        if(track.mode!=='showing')continue;
        const text=Array.from(track.activeCues||[]).map(cue=>cue.text||'').join(' ');
        if(text.trim())return text.replace(/<[^>]*>/g,'').trim();
      }
    }
    return '';
  }
  function subtitleDisplay(original,translation,info=''){
    subtitlePanel.replaceChildren();
    const box=document.createElement('div');box.className='card subtitle';
    const origin=document.createElement('div');origin.className='original';origin.textContent=original;
    const translated=document.createElement('div');translated.className='body';translated.textContent=translation;
    const details=document.createElement('div');details.className='meta';details.textContent=info;
    const close=button('关闭字幕翻译',()=>toggleSubtitles(false));
    box.append(origin,translated,details,close);subtitlePanel.append(box);
  }
  async function subtitleTick(){
    if(!subtitleEnabled)return;
    const text=readSubtitle().replace(/\s+/g,' ').slice(0,MAX_CHARS);
    if(text!==lastSubtitle){
      lastSubtitle=text;renderedSubtitle='';captionGeneration++;
      if(!text){subtitleDisplay('','未检测到已有字幕。请手动打开播放器英文字幕。','仅读取字幕文字，不进行语音识别');return;}
      if(subtitleInFlight){subtitleDisplay(text,'等待当前请求结束…');return;}
    }else if(!text || subtitleInFlight)return;
    const generation=captionGeneration,version=subtitleVersion;
    if(!text){subtitleDisplay('','未检测到已有字幕。请手动打开播放器英文字幕。','仅读取字幕文字，不进行语音识别');return;}
    if(text===renderedSubtitle)return;
    if(!isEnglish(text)){renderedSubtitle=text;subtitleDisplay(text,'当前字幕不是英文，等待英文字幕…');return;}
    if(subtitleCache.has(text)){const result=subtitleCache.get(text);renderedSubtitle=text;subtitleDisplay(text,result.translation,meta(result)+' · 缓存');return;}
    subtitleDisplay(text,'翻译中…');
    subtitleInFlight=true;
    const stillCurrent=()=>subtitleEnabled && version===subtitleVersion && generation===captionGeneration && text===readSubtitle().replace(/\s+/g,' ').slice(0,MAX_CHARS);
    try{
      const result=await request(text,'','sentence');
      if(subtitleCache.size>=200)subtitleCache.delete(subtitleCache.keys().next().value);
      subtitleCache.set(text,result);
      if(stillCurrent()){renderedSubtitle=text;subtitleDisplay(text,result.translation,meta(result));}
    }catch(error){if(stillCurrent()){renderedSubtitle=text;subtitleDisplay(text,error.message);}}
    finally{subtitleInFlight=false;}
  }
  function toggleSubtitles(force){
    subtitleEnabled=typeof force==='boolean'?force:!subtitleEnabled;
    subtitleVersion++;captionGeneration++;clearInterval(subtitleTimer);lastSubtitle='';renderedSubtitle='';subtitlePanel.replaceChildren();
    if(subtitleEnabled && fullscreenUnsupported){subtitleEnabled=false;pageStatus('原生视频全屏无法显示网页浮层，请退出全屏后开启字幕翻译。');}
    if(subtitleEnabled){
      subtitleDisplay('','未检测到已有字幕。请手动打开播放器英文字幕。','支持 YouTube、Netflix 和网页 video 字幕轨；不进行语音识别');
      subtitleTimer=setInterval(subtitleTick,650);subtitleTick();
    }
    return subtitleEnabled;
  }
  chrome.runtime.onMessage.addListener((message,_sender,sendResponse)=>{
    switch(message?.type){
      case 'page-translate':
        settingsPromise.then(()=>{
          if(!pageTranslationEnabled){sendResponse({ok:false,error:'整页翻译未开启，请先在扩展中启用整页翻译。'});return;}
          translatePage().catch(error=>{pageState.running=false;pageStatus(error.message);});
          sendResponse({ok:true,...pageState});
        });
        return true;
      case 'page-clear':clearPage();sendResponse({ok:true,...pageState});break;
      case 'subtitle-toggle':sendResponse({ok:true,enabled:toggleSubtitles(message.enabled)});break;
      case 'page-status':sendResponse({ok:true,...pageState,subtitleEnabled,fullscreenUnsupported,pageTranslationEnabled});break;
    }
  });
})();
