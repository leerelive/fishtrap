const clickVocabularyNode=document.getElementById('click-vocabulary');
const statusNode = document.getElementById("status");
const resultNode = document.getElementById("result");
const autoContextNode = document.getElementById("auto-context");
const pageTranslationNode = document.getElementById("page-translation-enabled");
const translateButton = document.getElementById("translate");
const autoGlossNode=document.getElementById('auto-gloss-enabled');
const levelNode=document.getElementById('reading-level');
const densityNode=document.getElementById('gloss-density');
const displayNode=document.getElementById('gloss-display');
const inlineContextNode=document.getElementById('inline-context-enabled');
const preloadNode=document.getElementById('preload-screens');
const progressiveResume=document.getElementById('progressive-resume');
const allSitesNode=document.getElementById('context-all-sites');
const preferences = {clickVocabulary:true, senseEnabled:false,preloadScreens:5,senseAllowedSites:[],senseAllSites:true,senseBlockedSites:[],autoContext: true, pageTranslationEnabled: false, glossEnabled:true, readingLevel:'cet4', glossDensity:'normal', glossDisplay:'auto' };
const preferenceVersions = Object.fromEntries(Object.keys(preferences).map(key=>[key,0]));
const pendingPreferences = new Set();
const pendingDisplay=new Map();
const busyActions = new Set();
let currentOrigin=null,originReady=false;
let preferencesReady = false;
let autoGlossReadFailed = false;

const storageCall = (method, values) => Store[method](values);

// Contextual correction is on for every http(s) site by default (own model server);
// a site can be opted out, or the reader can switch back to an explicit allow-list.
function siteAllowed(origin){
  if(!origin)return false;
  return preferences.senseAllSites?!preferences.senseBlockedSites.includes(origin)
    :preferences.senseEnabled&&preferences.senseAllowedSites.includes(origin);
}
function updatePreferenceControls() {
  allSitesNode.checked=pendingDisplay.get('senseAllSites')??preferences.senseAllSites;
  allSitesNode.disabled=!preferencesReady||pendingPreferences.has('senseAllSites');
  clickVocabularyNode.checked=pendingDisplay.get('clickVocabulary')??preferences.clickVocabulary;
  clickVocabularyNode.disabled=!preferencesReady||pendingPreferences.has('clickVocabulary');
  inlineContextNode.checked=pendingDisplay.has('senseEnabled')?pendingDisplay.get('senseEnabled'):siteAllowed(currentOrigin);preloadNode.value=String(preferences.preloadScreens);
  inlineContextNode.disabled=!preferencesReady||!originReady||!currentOrigin||pendingPreferences.has('senseEnabled');
  preloadNode.disabled=!preferencesReady||pendingPreferences.has('preloadScreens');
  progressiveResume.disabled=!preferencesReady||!siteAllowed(currentOrigin)||!preferences.glossEnabled||busyActions.has('progressive-resume');
  autoGlossNode.checked=pendingDisplay.has('glossEnabled')?pendingDisplay.get('glossEnabled'):preferences.glossEnabled;
  levelNode.value=preferences.readingLevel;densityNode.value=preferences.glossDensity;displayNode.value=preferences.glossDisplay;displayNode.disabled=!preferencesReady||pendingPreferences.has('glossDisplay');
  for(const [key,node] of [['glossEnabled',autoGlossNode],['readingLevel',levelNode],['glossDensity',densityNode]])node.disabled=(!preferencesReady&&!(key==='glossEnabled'&&autoGlossReadFailed))||pendingPreferences.has(key);
  autoContextNode.checked = pendingDisplay.has('autoContext')?pendingDisplay.get('autoContext'):preferences.autoContext;
  pageTranslationNode.checked = pendingDisplay.has('pageTranslationEnabled')?pendingDisplay.get('pageTranslationEnabled'):preferences.pageTranslationEnabled;
  autoContextNode.disabled = !preferencesReady || pendingPreferences.has("autoContext");
  pageTranslationNode.disabled = !preferencesReady || pendingPreferences.has("pageTranslationEnabled");
  translateButton.disabled = !preferencesReady || !preferences.pageTranslationEnabled || pendingPreferences.has("pageTranslationEnabled") || busyActions.has("translate");
}

async function loadPreferences() {
  const versions = { ...preferenceVersions };
  try {
    const stored = await storageCall("get", { clickVocabulary:true,autoContext: true, pageTranslationEnabled: false, glossEnabled:true, readingLevel:"cet4", glossDensity:"normal", glossDisplay:"auto",senseEnabled:false,preloadScreens:5,senseAllowedSites:[],senseAllSites:true,senseBlockedSites:[] });
    if(versions.clickVocabulary===preferenceVersions.clickVocabulary)preferences.clickVocabulary=stored?.clickVocabulary!==false;
    if (versions.autoContext === preferenceVersions.autoContext) preferences.autoContext = stored?.autoContext !== false;
    if (versions.pageTranslationEnabled === preferenceVersions.pageTranslationEnabled) preferences.pageTranslationEnabled = stored?.pageTranslationEnabled === true;
    for(const key of ['glossEnabled','readingLevel','glossDensity'])if(versions[key]===preferenceVersions[key])preferences[key]=key==='glossEnabled'?stored?.[key]!==false:key==='readingLevel'?(stored?.[key]==='cet6'?'cet6':'cet4'):(stored?.[key]==='dense'?'dense':'normal');
    if(versions.senseEnabled===preferenceVersions.senseEnabled)preferences.senseEnabled=stored?.senseEnabled===true;
    if(versions.glossDisplay===preferenceVersions.glossDisplay)preferences.glossDisplay=['inline','overlay'].includes(stored?.glossDisplay)?stored.glossDisplay:'auto';
    if(versions.preloadScreens===preferenceVersions.preloadScreens)preferences.preloadScreens=Number(stored?.preloadScreens)===10?10:5;
    if(versions.senseAllSites===preferenceVersions.senseAllSites)preferences.senseAllSites=stored?.senseAllSites!==false;
    if(versions.senseBlockedSites===preferenceVersions.senseBlockedSites)preferences.senseBlockedSites=Array.isArray(stored?.senseBlockedSites)?stored.senseBlockedSites:[];
    if(versions.senseAllowedSites===preferenceVersions.senseAllowedSites)preferences.senseAllowedSites=Array.isArray(stored?.senseAllowedSites)?stored.senseAllowedSites:[];
    preferencesReady = true;
  } catch (_) {
    preferences.senseEnabled=false;
    autoGlossReadFailed = true;
    preferences.glossEnabled = false;
    preferences.autoContext = false;
    preferences.pageTranslationEnabled = false;
    preferencesReady = false;
    resultNode.className = "error";
    resultNode.textContent = "无法读取翻译设置，已关闭整页翻译。请重新打开扩展弹窗。";
  } finally { updatePreferenceControls();refreshProgressiveStatus(); }
}

async function savePreference(key, desired) {
  if ((!preferencesReady&&!(key==='glossEnabled'&&autoGlossReadFailed)) || pendingPreferences.has(key)) { updatePreferenceControls(); return; }
  const previous = preferences[key];
  // A new page-toggle intent invalidates an earlier click even if saving fails
  // or the setting is switched off and back on while tabs.query is pending.
  if (key === "pageTranslationEnabled") preferenceVersions[key]++;
  const version = preferenceVersions[key];
  pendingPreferences.add(key);pendingDisplay.set(key,desired);
  updatePreferenceControls();
  try {
    let payload={ [key]: desired };
    if(key==='senseEnabled'){
      const [tab]=await chrome.tabs.query({active:true,currentWindow:true});
      const origin=tab?.url?new URL(tab.url):null;
      if(!origin||!/^https?:$/.test(origin.protocol)||origin.origin!==currentOrigin)throw new Error('Site changed');
      const stored=await storageCall('get',{senseAllowedSites:[],senseBlockedSites:[],senseAllSites:true});
      if(stored?.senseAllSites!==false){
        const blocked=Array.isArray(stored?.senseBlockedSites)?stored.senseBlockedSites.filter(value=>typeof value==='string'):[];
        payload={senseBlockedSites:desired?blocked.filter(value=>value!==origin.origin):[...new Set([...blocked,origin.origin])].slice(-256)};
      }else{
        const allowed=Array.isArray(stored?.senseAllowedSites)?stored.senseAllowedSites.filter(value=>typeof value==='string'):[];
        const next=desired?[...new Set([...allowed,origin.origin])].slice(-256):allowed.filter(value=>value!==origin.origin);
        payload={senseEnabled:desired||next.length>0,senseAllowedSites:next};
      }
    }
    await storageCall("set", payload);
    if (preferenceVersions[key] === version)Object.assign(preferences,payload);
    resultNode.className = "";
    resultNode.textContent = key==='senseAllSites'?(desired?'所有网站默认按句意纠正中文预览':'改为只在明确授权的网站纠正'):key==='clickVocabulary'?(desired?'已开启单击查词':'已关闭单击查词'):key==='senseEnabled'?(desired?'已允许此站点发送窗口原文到自有模型':'已撤销此站点逐屏词注授权，保留词典参考'):key==='preloadScreens'?`已将前方预加载设为${preferences.preloadScreens}屏`:key === 'glossEnabled' ? (preferences.glossEnabled?'已开启本地自动词注':'已关闭自动词注并恢复原文') : key==='readingLevel'||key==='glossDensity'||key==='glossDisplay' ? '已更新本地词注设置' : key === "pageTranslationEnabled"
      ? (preferences.pageTranslationEnabled ? "已启用整页翻译，可点击翻译当前网页" : "已关闭整页翻译并通知网页清除译文")
      : (preferences.autoContext ? "已开启自动判断本句义" : "已关闭自动判断；浮层仍可手动按句意");
  } catch (_) {
    if (preferenceVersions[key] === version) preferences[key] = previous;
    resultNode.className = "error";
    resultNode.textContent = "设置保存失败，已恢复之前的已确认状态。请重试。";
  } finally {
    pendingPreferences.delete(key);pendingDisplay.delete(key);
    updatePreferenceControls();
  }
}

clickVocabularyNode.addEventListener('change',()=>savePreference('clickVocabulary',clickVocabularyNode.checked));
inlineContextNode.addEventListener('change',()=>savePreference('senseEnabled',inlineContextNode.checked));
allSitesNode.addEventListener('change',()=>savePreference('senseAllSites',allSitesNode.checked));
preloadNode.addEventListener('change',()=>savePreference('preloadScreens',Number(preloadNode.value)));
progressiveResume.addEventListener('click',event=>sendAction('progressive-resume',event.currentTarget));
autoGlossNode.addEventListener('change',()=>savePreference('glossEnabled',autoGlossNode.checked));
levelNode.addEventListener('change',()=>savePreference('readingLevel',levelNode.value));
densityNode.addEventListener('change',()=>savePreference('glossDensity',densityNode.value));
displayNode.addEventListener('change',()=>savePreference('glossDisplay',displayNode.value));
autoContextNode.addEventListener("change", () => savePreference("autoContext", autoContextNode.checked));
pageTranslationNode.addEventListener("change", () => savePreference("pageTranslationEnabled", pageTranslationNode.checked));
Store.onChanged((changes, area) => {
  if (area !== "local") return;
  for (const key of Object.keys(preferences)) {
    if (!changes[key]) continue;
    preferenceVersions[key]++;
    preferences[key] = key==='senseAllowedSites'||key==='senseBlockedSites'?(Array.isArray(changes[key].newValue)?changes[key].newValue:[]):key==='senseEnabled'?changes[key].newValue===true:key==='preloadScreens'?(Number(changes[key].newValue)===10?10:5):key === 'readingLevel' ? (changes[key].newValue==='cet6'?'cet6':'cet4') : key==='glossDensity' ? (changes[key].newValue==='dense'?'dense':'normal') : key==='glossDisplay' ? (['inline','overlay'].includes(changes[key].newValue)?changes[key].newValue:'auto') : key === "pageTranslationEnabled" ? changes[key].newValue === true : changes[key].newValue !== false;
  }
  updatePreferenceControls();
});

async function checkStatus() {
  statusNode.className = "";
  statusNode.textContent = "正在检查模型连接…";
  try {
    // Nothing configured is a normal state, not an error: the dictionary glosses work without a model.
    const saved = await chrome.runtime.sendMessage({ type: "connection-get" }).catch(() => null);
    if (saved?.ok && !saved.configured) { statusNode.textContent = "还没有配置模型：小字显示本地词典的释义。填好下面的「模型与密钥」后可按句意纠正。"; return; }
    const result = await chrome.runtime.sendMessage({ type: "status" });
    if (!result?.ok) throw new Error(result?.error || "扩展后台没有响应");
    statusNode.className = "ok";
    statusNode.textContent = `已连接 ${result.model} · ${result.duration} ms`;
  } catch (error) {
    statusNode.className = "error";
    statusNode.textContent = error.message;
  }
}

async function sendAction(type, button) {
  if (type === "page-translate" && (!preferencesReady || !preferences.pageTranslationEnabled || pendingPreferences.has("pageTranslationEnabled"))) {
    resultNode.className = "error";
    resultNode.textContent = "整页翻译未开启，请先启用整页翻译。";
    updatePreferenceControls();
    return;
  }
  const pageRequestVersion = preferenceVersions.pageTranslationEnabled;
  busyActions.add(button.id);
  button.disabled = true;
  resultNode.className = "";
  resultNode.textContent = "正在处理…";
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id) throw new Error("没有找到当前网页");
    if (type === "page-translate" && (!preferencesReady || !preferences.pageTranslationEnabled
        || pendingPreferences.has("pageTranslationEnabled") || pageRequestVersion !== preferenceVersions.pageTranslationEnabled)) {
      throw new Error("整页翻译开关已变化，本次操作未发送。请确认设置后重试。");
    }
    const result = await chrome.tabs.sendMessage(tab.id, { type });
    if (!result?.ok) throw new Error(result?.error || "页面没有响应，请刷新网页后重试");
    resultNode.textContent = result.message || (type === "page-clear" ? "已清除网页译文" : "操作已启动，请查看网页");
  } catch (error) {
    resultNode.className = "error";
    resultNode.textContent = /Receiving end|Could not establish|message port/i.test(error.message)
      ? "当前页面尚未加载扩展。请刷新普通网页后重试；Chrome 内置页面和内置 PDF 阅读器不支持。"
      : error.message;
  } finally {
    busyActions.delete(button.id);
    if (button === translateButton) updatePreferenceControls();
    else if(button===progressiveResume)updatePreferenceControls();
    else button.disabled = false;
  }
}

document.getElementById("check").addEventListener("click", checkStatus);
for (const [id, type] of [["translate", "page-translate"], ["clear", "page-clear"], ["subtitle", "subtitle-toggle"]]) {
  document.getElementById(id).addEventListener("click", (event) => sendAction(type, event.currentTarget));
}
document.getElementById("pdf").addEventListener("click", async () => {
  try { await chrome.tabs.create({ url: chrome.runtime.getURL("pdf.html") }); }
  catch (error) { resultNode.className = "error"; resultNode.textContent = error.message || "无法打开 PDF 阅读器"; }
});
checkStatus();
loadPreferences();

document.getElementById('reset-known-words').addEventListener('click', async event=>{
  const button=event.currentTarget;button.disabled=true;
  try{
    await storageCall('set',{wordsKnown:[]});
    resultNode.className='';resultNode.textContent='已清空本地忽略列表；开启自动词注的网页将重新标注。';
  }catch(_){resultNode.className='error';resultNode.textContent='清空忽略列表失败，原记录仍保留，请重试。';}
  finally{button.disabled=false;}
});

async function refreshProgressiveStatus(){
  if(!preferencesReady||!siteAllowed(currentOrigin))return;
  try{
    const [tab]=await chrome.tabs.query({active:true,currentWindow:true});if(!tab?.id)return;
    const state=await chrome.tabs.sendMessage(tab.id,{type:'progressive-status'});if(!state?.ok)return;
    document.getElementById('progressive-status').textContent=state.configured&&state.siteAllowed?`本轮已处理位置 ${state.used}/80，已得本句义 ${state.completed}，待发 ${state.queued}，在途 ${state.inFlight} 批。${state.pausedByBudget?`本分钟额度已用完，约 ${Math.ceil((state.resumesInMs||0)/1000)} 秒后自动继续，也可立即继续。`:''}`:'此站点尚未允许发送窗口原文。';
  }catch(_){document.getElementById('progressive-status').textContent='刷新普通网页后可查看逐屏词注进度。';}
}
const endpointNode=document.getElementById('connection-endpoint');
const keyNode=document.getElementById('connection-api-key');
const connectionMeta=document.getElementById('connection-meta');
const connectionResult=document.getElementById('connection-result');
const formatNode=document.getElementById('connection-format'),modelNode=document.getElementById('connection-model');
let connectionPublic=null,connectionBusy=false;
function showFormat(){
  const openai=formatNode.value==='openai';
  document.getElementById('connection-endpoint-label').textContent=openai?'完整接口地址':'服务器基础地址';
  endpointNode.placeholder=openai?'https://api.deepseek.com/v1/chat/completions':'https://your-server.example';
  modelNode.placeholder=openai?'deepseek-chat':'qwen3.5:9b';
}
formatNode.addEventListener('change',showFormat);
// Starting points only: addresses and model names change, so both stay editable and the provider's own page is the authority.
const PRESETS=[['DeepSeek','openai','https://api.deepseek.com/v1/chat/completions','deepseek-flash'],['阿里云百炼（通义）','openai','https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions','qwen-plus'],['硅基流动','openai','https://api.siliconflow.cn/v1/chat/completions',''],['OpenRouter','openai','https://openrouter.ai/api/v1/chat/completions',''],['OpenAI','openai','https://api.openai.com/v1/chat/completions',''],['本机 Ollama','ollama','http://127.0.0.1:11434','qwen3.5:9b']];
const presetNode=document.getElementById('connection-preset');
for(const [name] of PRESETS){const option=document.createElement('option');option.value=name;option.textContent=name;presetNode.appendChild(option);}
presetNode.addEventListener('change',()=>{const preset=PRESETS.find(item=>item[0]===presetNode.value);if(!preset)return;formatNode.value=preset[1];endpointNode.value=preset[2];modelNode.value=preset[3];showFormat();connectionResult.textContent=preset[3]?'已填入地址和示例模型名，请核对后填写密钥并保存。':'已填入地址，请填写该平台上的模型名和密钥后保存。';});
document.getElementById('my-data').addEventListener('click',()=>chrome.tabs.create({url:chrome.runtime.getURL('data.html')}));
function endpointUrl(value){
  const url=new URL(value);const loopback=['localhost','[::1]'].includes(url.hostname)||/^(?:127|10)\.\d+\.\d+\.\d+$/.test(url.hostname)||/^192\.168\.\d+\.\d+$/.test(url.hostname)||/^172\.(?:1[6-9]|2\d|3[01])\.\d+\.\d+$/.test(url.hostname);
  if(url.protocol!=='https:'&&!(loopback&&url.protocol==='http:')||url.username||url.password||url.search||url.hash)throw new Error('Invalid endpoint');
  return url;
}
async function requestConnectionHost(endpoint){
  const url=endpointUrl(endpoint);
  if(!chrome.permissions?.request)throw new Error('Host authorization unavailable');
  if(chrome.permissions.contains&&await chrome.permissions.contains({origins:[url.origin+'/*']}).catch(()=>false))return;
  const granted=await chrome.permissions.request({origins:[url.origin+'/*']});if(!granted)throw new Error('Host authorization declined');
}
function showConnection(data){
  connectionPublic=data;
  formatNode.value=data.configured?data.format||'ollama':'openai';modelNode.value=data.configured?data.model||'':'';showFormat();
  try{endpointNode.value=data.configured&&data.endpoint?endpointUrl(data.endpoint).href:'';}catch(_){endpointNode.value='';}
  keyNode.value='';
  connectionMeta.textContent=data.keyConfigured?'已配置 API key，密钥不会显示；留空保留。':'尚未配置 API key。';
}
async function loadConnection(){
  try{const data=await chrome.runtime.sendMessage({type:'connection-get'});if(!data?.ok)throw new Error('Unavailable');showConnection(data);}
  catch(_){connectionMeta.textContent='暂时无法读取连接设置，请重新打开弹窗。';}
}
async function connectionAction(type){
  if(connectionBusy)return;
  let endpoint;
  try{endpoint=endpointUrl(type==='connection-save'?endpointNode.value.trim():connectionPublic?.endpoint||'');}
  catch(_){connectionResult.textContent='请填写有效的接口地址（公网须 HTTPS）；地址不能带账号、查询参数或片段。';return;}
  const apiKey=keyNode.value;keyNode.value='';connectionBusy=true;
  for(const id of ['connection-save','connection-test'])document.getElementById(id).disabled=true;
  connectionResult.textContent='正在处理连接…';
  try{
    await requestConnectionHost(endpoint.href);
    const payload=type==='connection-save'?{type,endpoint:endpoint.href,format:formatNode.value,model:modelNode.value.trim(),...(apiKey?{apiKey}:{}),...(document.getElementById('connection-clear-key').checked?{clearApiKey:true}:{})}:{type};
    const data=await chrome.runtime.sendMessage(payload);if(!data?.ok){const failure=new Error('Connection failed');const text=String(data?.error||'');
      // Only the extension's own fixed diagnoses are shown; anything else (it could quote a server reply) stays generic.
      if(/^(?:模型服务拒绝了密钥（HTTP \d+）|模型服务返回 HTTP \d+，请检查接口地址和模型名|连不上模型服务，请检查接口地址和网络|该地址返回的不是 OpenAI 兼容格式，请填写完整的 chat\/completions 地址|请填写模型名|翻译服务未连接，请检查连接配置和网络|模型服务状态异常：HTTP \d+|已连接服务，但没有找到模型 [\w.:\/-]{1,80})$/.test(text))failure.detail=text;throw failure;}
    if(type==='connection-save'){showConnection(data);document.getElementById('connection-clear-key').checked=false;connectionResult.textContent='连接设置已保存，密钥不会显示。';}
    else{connectionResult.textContent='已连接词义模型。';await loadConnection();}
  }catch(error){connectionResult.textContent=error?.detail?error.detail+'。密钥不会回显。':'连接操作失败或未获服务器访问授权，请检查地址、密钥及网络后重试。密钥不会回显。';}
  finally{connectionBusy=false;keyNode.value='';for(const id of ['connection-save','connection-test'])document.getElementById(id).disabled=false;}
}

// Quick setup: one platform choice, one key, one button. It drives the same saved connections as the detailed
// forms below (word-gloss connection, and optionally the page-card connection through "same as gloss").
// Addresses and key pages are starting points; the provider's own page is the authority.
const QUICK_PROVIDERS=[
  ['DeepSeek','https://api.deepseek.com/v1/chat/completions','deepseek-flash','https://platform.deepseek.com/api_keys'],
  ['阿里云百炼（通义）','https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions','qwen-plus','https://bailian.console.aliyun.com/?tab=model#/api-key'],
  ['硅基流动','https://api.siliconflow.cn/v1/chat/completions','','https://cloud.siliconflow.cn/account/ak'],
  ['智谱','https://open.bigmodel.cn/api/paas/v4/chat/completions','','https://bigmodel.cn/usercenter/proj-mgmt/apikeys'],
  ['月之暗面 Kimi','https://api.moonshot.cn/v1/chat/completions','','https://platform.moonshot.cn/console/api-keys'],
  ['OpenRouter','https://openrouter.ai/api/v1/chat/completions','','https://openrouter.ai/keys'],
  ['OpenAI','https://api.openai.com/v1/chat/completions','','https://platform.openai.com/api-keys'],
  ['自定义（OpenAI 兼容）','','','']];
const CONNECTION_DIAGNOSES=/^(?:模型服务拒绝了密钥（HTTP \d+）|模型服务返回 HTTP \d+，请检查接口地址和模型名|连不上模型服务，请检查接口地址和网络|该地址返回的不是 OpenAI 兼容格式，请填写完整的 chat\/completions 地址|请填写模型名)$/;
(()=>{
  const $=id=>document.getElementById(id),provider=$('quick-provider');if(!provider)return;
  const result=$('quick-result'),show=text=>{result.textContent=text;};
  const ask=message=>chrome.runtime.sendMessage(message).catch(()=>({ok:false,error:''}));
  const reason=data=>CONNECTION_DIAGNOSES.test(String(data?.error||''))?data.error:'操作没有成功，请检查地址、密钥和网络';
  for(const [name] of QUICK_PROVIDERS){const option=document.createElement('option');option.value=name;option.textContent=name;provider.appendChild(option);}
  const current=()=>QUICK_PROVIDERS.find(item=>item[0]===provider.value)||QUICK_PROVIDERS[0];
  function showProvider(keepModel){
    const [,endpoint,model,keyUrl]=current(),custom=!endpoint;
    $('quick-endpoint-row').hidden=!custom;$('quick-key-link').hidden=!keyUrl;if(keyUrl)$('quick-key-link').href=keyUrl;
    if(!keepModel){$('quick-model').value=model;$('quick-model-list').replaceChildren();}
  }
  provider.addEventListener('change',()=>{showProvider(false);show('');});
  $('quick-show-key').addEventListener('change',()=>{$('quick-key').type=$('quick-show-key').checked?'text':'password';});
  // Start from what is already saved, so reopening the popup shows the current platform and model.
  chrome.runtime.sendMessage({type:'connection-get'}).then(data=>{
    if(data?.ok&&data.configured&&data.format==='openai'&&data.endpoint){
      const known=QUICK_PROVIDERS.find(item=>item[1]&&item[1]===data.endpoint);
      provider.value=known?known[0]:QUICK_PROVIDERS.at(-1)[0];showProvider(false);
      if(!known)$('quick-endpoint').value=data.endpoint;
      $('quick-model').value=data.model||'';
      if(data.keyConfigured){$('quick-key').placeholder='已保存，留空则不改';show('已配置：'+provider.value+' · '+(data.model||''));}
    }else showProvider(false);
  }).catch(()=>showProvider(false));
  function endpointOrExplain(){
    const text=(current()[1]||$('quick-endpoint').value.trim());
    try{return endpointUrl(text);}catch(_){show('请填写有效的接口地址（公网须 HTTPS）。');return null;}
  }
  let busy=false;
  async function run(action){
    if(busy)return;const endpoint=endpointOrExplain();if(!endpoint)return;
    busy=true;for(const id of ['quick-save','quick-models'])$(id).disabled=true;
    try{
      try{await requestConnectionHost(endpoint.href);}catch(_){show('没有获得访问该地址的授权，无法连接。');return;}
      await action(endpoint);
    }finally{busy=false;for(const id of ['quick-save','quick-models'])$(id).disabled=false;}
  }
  async function loadModels(endpoint){
    show('正在读取模型列表…');
    const data=await ask({type:'connection-models',endpoint:endpoint.href,apiKey:$('quick-key').value});
    if(!data.ok){show(reason(data)+'。');return [];}
    $('quick-model-list').replaceChildren(...data.models.map(id=>{const option=document.createElement('option');option.value=id;return option;}));
    show(data.models.length?`读到 ${data.models.length} 个模型，点「模型」输入框可选择。`:'这个平台没有返回模型列表，请手动填写模型名。');
    return data.models;
  }
  $('quick-models').addEventListener('click',()=>run(loadModels));
  $('quick-save').addEventListener('click',()=>run(async endpoint=>{
    const apiKey=$('quick-key').value.trim();
    if(!$('quick-model').value.trim()){const models=await loadModels(endpoint);if(models.length)show(`读到 ${models.length} 个模型，请在「模型」里选一个，再点「保存并测试」。`);else if(!result.textContent)show('请填写模型名。');$('quick-model').focus();return;}
    show('正在保存并测试…');
    let data=await ask({type:'connection-save',endpoint:endpoint.href,format:'openai',model:$('quick-model').value.trim(),...(apiKey?{apiKey}:{})});
    if(!data.ok){show(reason(data)+'。');return;}
    $('quick-key').value='';
    if(!data.keyConfigured){show('已保存地址和模型，但还没有 API key，请填写后再点一次。');loadConnection();return;}
    data=await ask({type:'connection-test'});
    if(!data.ok){show('已保存，但测试没有通过：'+reason(data)+'。');loadConnection();return;}
    let text='已保存并连通：'+provider.value+' · '+data.model+'。';
    if($('quick-reader').checked){
      const saved=await ask({type:'reader-connection-save',sameAsGloss:true}),tested=saved.ok?await ask({type:'reader-connection-test'}):saved;
      text+=tested.ok?'阅读卡片也已连通。':'阅读卡片没有配置成功，可在下方「卡片模型连接」里单独设置。';
    }
    $('quick-key').placeholder='已保存，留空则不改';show(text);loadConnection();
  }));
})();
document.getElementById('connection-save').addEventListener('click',()=>connectionAction('connection-save'));
document.getElementById('connection-test').addEventListener('click',()=>connectionAction('connection-test'));
loadConnection();

async function loadCurrentOrigin(){
  try{const [tab]=await chrome.tabs.query({active:true,currentWindow:true});const url=tab?.url?new URL(tab.url):null;currentOrigin=url&&/^https?:$/.test(url.protocol)?url.origin:null;}
  catch(_){currentOrigin=null;}
  originReady=true;document.getElementById('inline-origin').textContent=currentOrigin?'此站点：'+currentOrigin+'。开启表示允许向你自己的模型服务器发送当前窗口附近的原句。':'当前页面不支持逐屏模型词注；只允许明确授权的 HTTP/HTTPS 站点。';updatePreferenceControls();refreshProgressiveStatus();
}
loadCurrentOrigin();

// Learner model summary and vocabulary calibration entry.
async function loadLearner(){
  const node=document.getElementById('learner-status');
  try{const data=await chrome.runtime.sendMessage({type:'learner-summary'});if(!data?.ok)throw new Error();
    const offset=data.offset>0.25?'高于':data.offset<-0.25?'低于':'接近';const domain=data.omega>=0.4?'，词汇明显偏向 AI/技术文献':data.omega>=0.2?'，词汇略偏向 AI/技术文献':'';node.textContent=`选词模型：${data.level==='cet6'?'六级':'四级'}档起点，当前估计${offset}该档${domain}；已用 ${data.observations} 条记录、${data.words} 个词。`+(data.calibration?.current?`已于 ${new Date(data.calibration.at).toLocaleDateString()} 校准。`:data.calibration?'旧版校准已失效，建议重新做一次（约 1 分钟）。':'尚未校准，建议做一次（约 1 分钟）。');
  }catch(_){node.textContent='学习者模型暂不可用。';}
}
document.getElementById('calibrate').addEventListener('click',()=>chrome.tabs.create({url:chrome.runtime.getURL('calibrate.html')}));
loadLearner();

// 1.1.1 Chinese-page review toggle (independent of the main preferences form).
(() => { const node = document.getElementById('zh-review-enabled'); if (!node) return;
  Store.get({ reviewEnabled: true }).then(v => { node.checked = v.reviewEnabled !== false; }).catch(() => {});
  node.addEventListener('change', () => Store.set({ reviewEnabled: node.checked }).catch(() => {})); })();

// Page cards (1.2.0): switches, manual trigger and the separate cloud-model connection.
(() => {
  const $ = id => document.getElementById(id), result = $('reader-result'); if (!$('reader-enabled')) return;
  const ask = message => chrome.runtime.sendMessage(message).catch(error => ({ ok: false, error: error?.message || '扩展后台没有响应' }));
  const show = text => { result.textContent = text; };
  Store.get({ cardEnabled: true, readingLogEnabled: false }).then(v => { $('reader-enabled').checked = v.cardEnabled !== false; $('reader-log-enabled').checked = v.readingLogEnabled === true; }).catch(() => {});
  $('reader-enabled').addEventListener('change', () => Store.set({ cardEnabled: $('reader-enabled').checked }).catch(() => {}));
  $('reader-log-enabled').addEventListener('change', () => Store.set({ readingLogEnabled: $('reader-log-enabled').checked }).catch(() => {}));
  async function refresh() {
    const data = await ask({ type: 'reader-stats' }); if (!data.ok) return;
    if (data.configured) { $('reader-format').value = data.format; $('reader-endpoint').value = data.endpoint; $('reader-model').value = data.model; $('reader-api-key').placeholder = data.keyConfigured ? '已保存，留空则不改' : '尚未保存密钥'; }
    else { document.querySelector('.reader-connection').open = true; show('还没有配置卡片模型，卡片不会出现。'); }
    $('reader-stats').textContent = ` 今天自动判断 ${data.autoToday}/${data.dayLimit} 次；已记录 ${data.logRows} 条。`;
  }
  $('reader-save').addEventListener('click', async () => {
    let url; try { url = new URL($('reader-endpoint').value.trim()); } catch (_) { show('接口地址格式无效。'); return; }
    try { if (!(await chrome.permissions.contains({ origins: [url.origin + '/*'] })) && !(await chrome.permissions.request({ origins: [url.origin + '/*'] }))) { show('没有获得访问该地址的授权。'); return; } } catch (error) { show('无法为该地址申请授权：' + (error?.message || '')); return; }
    const data = await ask({ type: 'reader-connection-save', format: $('reader-format').value, endpoint: url.href, model: $('reader-model').value.trim(), apiKey: $('reader-api-key').value });
    $('reader-api-key').value = ''; show(data.ok ? '卡片模型连接已保存，密钥不会显示。' : data.error || '保存失败'); if (data.ok) refresh();
  });
  $('reader-same').addEventListener('click', async () => {
    const data = await ask({ type: 'reader-connection-save', sameAsGloss: true });
    show(data.ok ? '已改用词义模型的地址、模型和密钥。' : data.error || '保存失败'); if (data.ok) refresh();
  });
  $('reader-test').addEventListener('click', async () => {
    show('正在测试…'); const data = await ask({ type: 'reader-connection-test' });
    show(data.ok ? `连接正常，${data.ms} 毫秒` + (data.modelMismatch ? `；注意：服务实际返回的模型是 ${data.modelMismatch}` : `，模型 ${data.served || data.model}`) : data.error || '测试失败');
  });
  $('reader-force').addEventListener('click', async () => {
    show('正在生成…');
    try { const [tab] = await chrome.tabs.query({ active: true, currentWindow: true }); const data = await chrome.tabs.sendMessage(tab.id, { type: 'reader-force' }); show(data?.ok ? '已生成，见网页右侧。' : data?.error || '这页无法生成卡片'); }
    catch (_) { show('请先刷新这个网页再试。'); }
  });
  refresh();
})();

// Compact layout for the real popup (narrow window): long explanations fold behind a "说明" toggle and the
// advanced sections stay closed. Opened as a full tab, everything is expanded.
(() => {
  const wide = window.innerWidth > 500, advanced = document.getElementById('advanced');
  if (advanced) advanced.open = wide;
  if (wide) return;
  for (const hint of document.querySelectorAll('section > p.hint')) {
    if (hint.id || hint.getAttribute('role') || hint.querySelector('[id]') || hint.textContent.trim().length < 45) continue;
    const fold = document.createElement('details'); fold.className = 'why'; fold.appendChild(document.createElement('summary'));
    hint.replaceWith(fold); fold.appendChild(hint);
  }
})();
