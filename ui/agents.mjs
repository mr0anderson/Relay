import {mediaNames,mediaSummary,nativePreset,isCloud} from './videoStep.mjs';
import {installed} from './blenderStep.mjs';
import {builtins} from './catalog.mjs';
import {engines,efforts,hints,defaultImageModel,normalizeLibrary,id} from './schema.mjs';
import {defaultModel,engineLabel,providerName,routedStep} from './providers.mjs';
export {searchAgents,status,createAgentLibrary,fieldSummary};

const topics=[...new Set(builtins.map(p=>p.category))];
const topicIcons=['flow','globe','analyse','code','image','cube','text','briefcase','connections','branch'];
const topicShort=['General','Research & intelligence','Data & analytics','Software & development','Creative & multimedia','3D, animation & games','Documents & slides','Business & strategy','Automation & integrations','Workflow coordination'];
const localEngines=['human','budget','bundle'];
const connector=s=>['video','tool'].includes(s.engine);
const tokenEngines=['api','revision'];
const selectedProvider=db=>db.provider??(db.api?'openai':'');
const apiLabel=provider=>provider?providerName(provider)+' API':'Selected API';

// Keep the preview, readiness badge, and dropped copy in agreement without
// changing the original template or attaching the selected provider to Codex.
export function agentDefaults(s,db,engine=selectedProvider(db)?'api':'codex'){
 const role=s.engine==='text'?engine:s.engine;
 const model=s.model||(role==='image'?defaultImageModel:'');
 const effort=s.effort||'';
 if(!tokenEngines.includes(role))return {engine:role,model,effort};
 const provider=selectedProvider(db)||s.modelProvider||'openai';
 const builtin=s.key&&!s.key.startsWith('custom-');
 const preferDefault=builtin&&db.providerModel&&db.providerModel!==model;
 return routedStep({engine:role,model:preferDefault?'':model,modelProvider:s.modelProvider||'openai',
  effort:preferDefault?'':effort},{provider,providerModel:db.providerModel});
}
const searchable=s=>[s.label,s.category,s.key,s.tip,s.requires,s.model,...s.keywords||[]].join(' ').toLowerCase();
function searchAgents(items,query){
 const words=query.toLowerCase().trim().split(/\s+/).filter(Boolean);
 if(!words.length)return items;
 return items.filter(s=>words.every(word=>searchable(s).includes(word)))
  .sort((a,b)=>Number(b.label.toLowerCase().includes(words[0]))-Number(a.label.toLowerCase().includes(words[0])));
}
function status(s,db,signedIn=false){
 const tools=db.tools||[],linked=(s.tools||[]).map(k=>tools.find(t=>t.id===k));
 const missing=linked.some(t=>!t||t.auth&&t.auth!=='none'&&!t.hasKey);
 if(s.media||Object.hasOwn(db,'comfy')&&['video','video-editor'].includes(s.key)){
  const k=s.media||(s.key==='video'?'comfy':'ffmpeg');
  if(k==='inputs')return ['ready','Choose in Runs'];
  if(isCloud(k))return db.videoKeys[k]?['ready',mediaNames[k]]:['need','Set a video key'];
  if(!db[k]?.verified)return ['need','Connect '+mediaNames[k]];
  return k==='comfy'&&!db.comfy.models?.length?['need','Install Wan models']:['ready',mediaNames[k]];
 }
 if(s.key==='blender'||s.blender){
  if(!installed(db))return ['need','Connect Blender'];
  const api=s.blender?s.engine==='api':!!selectedProvider(db);
  if(api&&!db.api)return ['need','Check API provider'];
  if(api&&!defaultModel(db)&&!(s.blender&&s.model&&s.modelProvider===db.provider))return ['need','Choose a model'];
  return ['ready','Blender '+db.blender.version];
 }
 if(localEngines.includes(s.engine))return ['ready','Local'];
 if(connector(s)){
  if(missing)return ['need','Check connection'];
  if(linked.length===1)return ['ready',linked[0].name];
  return tools.length?['need','Choose a tool']:['unknown','No tool linked'];
 }
 if(s.requires==='MCP'&&!s.config)return ['need','Enable MCP'];
 const provider=selectedProvider(db);
 if(s.engine==='text'&&!provider)return signedIn?['ready','Codex signed in']:['unknown','Choose a provider'];
 if(s.engine==='codex'&&s.requires&&s.requires!=='MCP')return ['unknown','Check '+s.requires];
 if(s.engine==='codex')return signedIn?['ready','Codex signed in']:['unknown','Check Codex'];
 if(db.provider==='')return ['need','Choose a provider'];
 if(s.engine==='image'&&provider&&provider!=='openai')return ['need','OpenAI required'];
 if(!db.api)return ['need','API key needed'];
 const defaults=agentDefaults(s,db);
 if(defaults.engine==='api'&&provider!=='openai'){
  if(s.web)return ['need','Check web search'];
  if(linked.length)return ['need','Check API tools'];
 }
 if(missing)return ['need','Check tools'];
 if(!defaults.model)return ['need','Choose a model'];
 if(db.models?.length&&!db.models.includes(defaults.model))return ['need','Check model'];
 return ['ready',db.provider?providerName(provider):'API key set'];
}
const fieldSummary=s=>(s.fields||[]).filter(f=>f.value).map(f=>f.label+' · '+f.value).join('\n');
function createAgentLibrary(ctx){

 const {$,modal,btn,ib,check,select,input,icon,esc,pop,notice,getDB,agent,flush,dirty,signedIn}=ctx;
 const library=()=>getDB().library;
 const catalog=()=>[...builtins,...library().custom];
 const byKey=k=>catalog().find(s=>s.key===k);
 const recent=keys=>keys.map(byKey).filter(Boolean);
 const isCustom=s=>s.key.startsWith('custom-');
 let topicsOpen=false,openGroup='',filter='',browseGroup='all',query='',browseOffset=0,editing=null;
 const topicsList=()=>[
  {key:'all',name:'All agents',icon:'library',items:catalog()},
  {key:'favorites',name:'Favorites',icon:'star',items:recent(library().favorites)},
  {key:'recent',name:'Recently used',icon:'clock',items:recent(library().recent)},
  {key:'custom',name:'My custom agents',icon:'human',items:library().custom},
  ...topics.map((title,i)=>({key:'g'+i,name:topicShort[i]||title,title,icon:topicIcons[i],items:builtins.filter(x=>x.category===title)}))
 ];
 const favorite=k=>library().favorites.includes(k);
 const star=s=>ib('lib-star',favorite(s.key)?'Remove from favorites':'Add to favorites','star','ghost favBtn',`data-key="${s.key}" aria-pressed="${favorite(s.key)}"`);
 const glyph=s=>`<span class="agentMark tone${topics.indexOf(s.category)+1}">${icon(s.icon||'human')}</span>`;
 function stateBadge(s,dotOnly=false){
  const [type,title]=status(s,getDB(),signedIn());
  return `<span class="availability ${type}" title="${esc(title)}" aria-label="${esc(title)}"><i></i>${dotOnly?'':esc(title)}</span>`;
 }
 function sideItem(s){
  const attrs=`data-key="${s.key}"`;
  return `<div class="agentLine"><button data-act="preset" draggable="true" ${attrs} title="${esc('Click to add or drag onto the canvas · '+s.label+' · '+s.tip)}">${stateBadge(s,true)}<span>${esc(s.label)}</span></button>
   ${isCustom(s)?ib('lib-edit','Edit custom agent','edit','ghost',attrs):''}${star(s)}${ib('preset','Add '+s.label,'plus','ghost quickAdd',attrs+' draggable="true"')}</div>`;
 }
 function groupHead(g,expanded=false,large=false){
  return `<button data-act="${large?'lib-topic':'lib-toggle'}" class="libGroup ${expanded?'chosen':''}" data-key="${g.key}" ${large?'aria-pressed':'aria-expanded'}="${expanded}" title="${esc(g.title||g.name)}">
  <span class="categoryIcon ${g.key}">${icon(g.icon)}</span><span class="fill">${esc(g.name)}</span><span class="libCount">${g.items.length}</span>${large?'':icon(expanded?'chev':'next')}</button>`;
 }
 function sideRows(){
  const q=filter.trim();
  if(q){
   const results=searchAgents(catalog(),q);
   return `<div class="libCountLabel">${results.length} ${results.length===1?'match':'matches'}</div>`+results.map(sideItem).join('')+(results.length?'':'<p class="libEmpty">Try a role or application.</p>');
  }
  const list=topicsList();
  const rows=groups=>groups.map(g=>{
   const open=openGroup===g.key;
   return `<div class="agentGroup">${groupHead(g,open)}${!open?'':`<div class="quickAgents">${g.items.length?g.items.map(sideItem).join(''):`<p class="libEmpty">${g.key==='favorites'?'Select a star to pin an agent.':g.key==='recent'?'Agents you add appear here.':'Use Create custom agent below to save your first preset.'}</p>`}</div>`}</div>`;
  }).join('');
  const quick=['search','image','video','tool','human'].map(byKey);
  const own=rows(list.slice(1,4).filter(g=>g.items.length));
  return `${own?'<div class="myGroups">'+own+'</div>':''}
   <button class="topicsToggle" data-act="lib-topics" aria-expanded="${topicsOpen}">
    ${icon('library')}<span class="fill">Browse by topic</span>${icon(topicsOpen?'chev':'next')}
   </button>
   ${topicsOpen?`<div class="topicGroups">${rows(list.slice(4))}</div>`:
   `<div class="quickRoles"><small>Quick add<span class="dragTip">${icon('grip')}Click or drag</span></small>${quick.map(s=>`<button data-act="preset" data-key="${s.key}" draggable="true" title="${esc('Click to add or drag onto the canvas · '+s.tip)}">${glyph(s)}<span class="fill">${esc(s.label)}</span>${icon('plus')}</button>`).join('')}</div>`}`;
 }
 function sidebar(){
  return `<section id="presets" aria-label="Agent library">
   <div class="split libHeading"><h2>Agent library</h2><span class="libSize">${catalog().length}</span>${ib('sizePresets','Browse full library','expand','ghost')}</div>
   <div class="searchBox">${icon('search')}<input id="agentFilter" type="search" aria-label="Search agents" placeholder="Search agents" value="${esc(filter)}" autocomplete="off"></div>
   <div id="agentGroups" aria-label="Click an agent to add it or drag it onto a card, link or canvas">${sideRows()}</div>
   ${btn('lib-new','Create custom agent','plus','sideCreateAgent')}</section>`;
 }
 function refresh(reset=false){
  const host=$('#agentGroups');
  if(host){
   const previous=host.scrollTop;
   host.innerHTML=sideRows();host.scrollTop=reset?0:previous;
   $('.libSize').textContent=catalog().length;
  }
 }
 function remember(keys){
  const k=[...new Set(keys)].filter(byKey);if(!k.length)return;
  library().recent=[...new Set([...k,...library().recent])].slice(0,12);
  dirty();refresh();
 }
 function browserContent(reset=false){
  const nav=$('#libNav'),results=$('#libResults');if(!nav||!results)return;
  const groups=topicsList(),g=groups.find(g=>g.key===browseGroup)||groups[0];
  const y=nav.scrollTop;
  nav.innerHTML=groups.map(s=>groupHead(s,s.key===g.key,true)).join('');nav.scrollTop=y;
  const found=searchAgents(g.items,query);
  $('#libSection').innerHTML=`<h3>${esc(g.title||g.name)}</h3><span>${found.length} ${found.length===1?'agent':'agents'}</span>`;
  results.innerHTML=found.map(s=>{
   const k=`data-key="${s.key}"`;
   return `<article class="agentTile">
    <div class="row">${glyph(s)}<button class="libName" data-act="lib-detail" ${k} title="View agent details">${esc(s.label)}</button>${star(s)}</div>
    <p>${esc(s.tip)}</p>
    <div class="libSub">${stateBadge(s)}<span class="fill"></span>${isCustom(s)?ib('lib-edit','Edit','edit','ghost',k):''}${ib('lib-detail','View instructions and settings','info','ghost',k)}${btn('preset','Add','plus','sm',k)}</div>
   </article>`;
  }).join('')||`<div class="emptyAgents"><h3>${query?'No matches in this category':'No agents here yet'}</h3>
  <p>${g.key==='favorites'?'Use the star to save favorites.':g.key==='recent'?'Recently added agents will appear here.':'Choose another category or create your own agent.'}</p>
  ${btn('lib-showAll','Browse all agents','library','sm')}</div>`;
  results.scrollTop=reset?0:browseOffset;
 }
 function browse(initial=false){
  if(initial){query=filter;browseGroup=query?'all':openGroup||'all';browseOffset=0}
  pop('Agent library',`<div class="libBar"><div class="searchBox fill">${icon('search')}<input id="libQuery" type="search" value="${esc(query)}" placeholder="Search roles, applications and tasks" aria-label="Search this category" autocomplete="off"></div>${btn('lib-new','Create custom agent','plus','primary')}</div>
    <div class="libGrid"><div id="libNav"></div><div class="libMain"><div id="libSection"></div><div id="libResults"></div></div></div>
    <div class="libLegend"><span class="availability ready"><i></i>Local or configured</span><span class="availability need"><i></i>Setup needed</span><span class="availability unknown"><i></i>Unlinked or unchecked</span></div>`,'',true);
  modal.classList.add('libraryDialog');browserContent();
  if(initial)$('#libQuery').focus();
 }
 function fieldsBlock(s){
  return (s.fields||[]).length?`<div class="settingList">${s.fields.map(f=>`<div><small>${esc(f.label)}</small><b>${esc(f.value||'Choose in the editor')}</b></div>`).join('')}</div>`:'';
 }
 function detail(s){
  if($('#libResults'))browseOffset=$('#libResults').scrollTop;
  const k=`data-key="${s.key}"`;
  const db=getDB(),active=agentDefaults(s,db);
  const kMedia=s.media||(s.key==='video'?'comfy':s.key==='video-editor'?'ffmpeg':'');
  if(kMedia&&!s.media)s=nativePreset(s,kMedia);
  const label=kMedia?mediaNames[kMedia]:s.key==='blender'||s.blender?'Local Blender':engineLabel(active,db)||engines[active.engine];
  pop(s.label,`<div class="row">${glyph(s)}<div class="fill"><b>${esc(s.category==='Custom'?'My custom agents':s.category)}</b><div class="hint">${esc([label,active.model,active.effort,s.web&&'Web search',s.requires].filter(Boolean).join(' · '))}</div></div>${star(s)}</div>
    <p>${esc(s.tip)}</p>${stateBadge(s)}
    ${kMedia?'<div class="note">Select the engine in Setup. Review the input in Runs before processing.</div>':s.key==='blender'||s.blender?'<div class="note">Test Blender in Connections → Local software. Review the model’s script before Relay starts a new Blender process.</div>':s.requires?`<div class="note">Requires ${esc(s.requires)}. ${s.requires==='MCP'?'Connect a server in Codex and enable your configuration manually.':'Select a compatible integration and review the payload before approving a call.'}</div>`:''}
    ${fieldsBlock(s)}
    <div class="stack"><b>Default instructions</b><pre class="libText">${esc(s.instructions)}</pre></div>`,
    btn('lib-back','Library','library','ghost')+(kMedia?(isCloud(kMedia)||kMedia==='inputs'?'':btn('goSoftware','Local software','connections','','data-software="'+kMedia+'"')):(s.key==='blender'||s.blender)?btn('goSoftware','Local software','cube'):btn('toolTemplate','Tool setup','connections','',k))+btn('lib-clone','Customize','copy','',k)+btn('preset','Add to workflow','plus','primary',k),true);
  modal.classList.add('detailDialog');
 }

 function formField(f={}){
  return `<div class="customField">
   <label>Field label<input data-label maxlength="80" placeholder="Audience" value="${esc(f.label)}"></label>
   <label>Default value<input data-value maxlength="2000" placeholder="General reader" value="${esc(f.value)}"></label>
   <label>Choices, optional<input data-options maxlength="3650" placeholder="Choice A | Choice B" value="${esc(f.options?.join(' | ')||'')}"></label>
   ${ib('lib-remove-field','Remove field','close','ghost')}
  </div>`;
 }
 function customForm(s={},update=false){
  const db=getDB(),selected=selectedProvider(db),fromStep=!!s.name;
  if(['video','video-editor'].includes(s.key))s=nativePreset(s,s.key==='video'?'comfy':'ffmpeg');
  const source=s.key==='blender'?{...s,blender:true,engine:selected?'api':'codex',model:selected?defaultModel(db):'',modelProvider:selected||'openai'}:s.engine?s:{engine:selected?'api':'codex'};
  // Editing retains the saved model even if another provider is selected.
  // Cloning a template or saving a workflow step uses the active provider.
  const current=update?source:agentDefaults(source,db),role=current.engine;
  const base=(fromStep?byKey(s.preset):s)||{};
  let label=update?s.label:fromStep?s.name||'':s.label?s.label.slice(0,92)+' copy':'';
  if(!update&&label){
   const base=label.slice(0,90);let n=1;
   while(catalog().some(a=>a.label.toLowerCase()===label.toLowerCase()))label=base+' '+(++n);
  }
  editing={media:s.media,directApp:s.directApp,blender:!!source.blender,key:update?s.key:'custom-'+id(),update,engine:role,requires:s.requires||'',
   provider:current.modelProvider||selected||'openai',mode:role,models:new Map()};
  const supports=Object.fromEntries(Object.entries(engines).filter(([k])=>!['budget','revision','bundle'].includes(k)||k===role));
  supports.api=apiLabel(editing.provider);
  if(editing.blender)for(const mode of Object.keys(supports))if(!['api','codex'].includes(mode))delete supports[mode];
  const controls=!!s.media||!!s.directApp||['budget','revision','bundle'].includes(role);
  pop(update?'Edit custom agent':'Create custom agent',`
   <div class="grid">${input('customName','Agent name',label,'Name this reusable agent','maxlength="100"')}${select('customEngine',editing.blender?'Blender script author':'Run with',supports,role,controls?'disabled':'')}</div>
   ${input('customTip','Purpose for search and planning',base.tip||'','Describe when this agent is useful','maxlength="500"')}
   <div class="field"><label for="customText">Instructions or tool input</label><textarea id="customText" maxlength="64000" placeholder="Specify the role, expected input, constraints and output format.">${esc(s.instructions)}</textarea></div>
   <details class="customOptions" ${(s.tools?.length||s.web||s.pause||role==='image'||role==='api'||role==='revision')?'open':''}><summary>Model, tools and preferences</summary><div class="stack">
   <div class="grid" id="customModelGrid">${input('customModel','Model ID',current.model||'','Codex default','maxlength="160" spellcheck="false" list="customModels"')}${select('customEffort','Reasoning effort',efforts,current.effort||'')}</div>
   <datalist id="customModels"></datalist>
   <div id="customProviderNote" class="note" hidden></div>
   <div id="customConnect">${select('customTool','Preferred connector',{'':'Choose when adding to a workflow',...Object.fromEntries(getDB().tools.map(t=>[t.id,t.name]))},s.tools?.[0]||'')}</div>
   <div id="customCap">${input('customTokens','Output token limit per API response',s.maxTokens||16384,'','type="number" min="128" max="128000"')}</div>
   <div id="customFunctionTools"><p class="hint">Optional API tools</p><div class="options">${getDB().tools.map(t=>check('',t.name,s.tools?.includes(t.id),`data-custom-tool="${t.id}"`)).join('')}</div></div>
   <div class="options">${check('customPause','Review before running',s.pause)}${check('customWeb','Web search',s.web)}</div>
   ${input('customTags','Search keywords',base.keywords?.join(', ')||'','Optional, separated by commas','maxlength="3650"')}
   </div></details>
   <div class="stack"><div class="split"><b>Editable fields</b>${controls?'':btn('lib-add-field','Add field','plus','ghost')}</div>
   <div id="customFields"></div><small id="fieldAdvice"></small></div>
   <div class="note">Saved locally. Leave secrets out of all fields. Each workflow gets a copy. Codex write access and personal configuration must be enabled per step.</div>`,
   (update?btn('lib-confirm-delete','Delete','delete','red ghost'):'')+btn('close','Cancel')+btn('lib-save','Save agent','check','primary'),true);
  modal.classList.add('customDialog');
  $('#customFields').innerHTML=(s.fields||[]).map(formField).join('');
  [...$('#customFields').children].forEach((el,i)=>el.dataset.fieldKey=s.fields[i].key);
  if(controls)for(const element of modal.querySelectorAll('[data-label],[data-options],button[data-act=lib-remove-field]'))element.disabled=true;
  customMode();$('#customName').select();
 }
 function customMode(switched=false){
  const db=getDB(),provider=editing.provider,selected=selectedProvider(db);
  const engine=$('#customEngine').value,tools=['tool','video'].includes(engine),text=['codex','api'].includes(engine);
  const model=$('#customModel'),effort=$('#customEffort'),api=tokenEngines.includes(engine);
  const openai=provider==='openai',image=engine==='image',other=api&&provider!==selected;
  const available=db.models||[];
  const choices=image?[defaultImageModel,'gpt-image-2.6-sunburst',...(selected==='openai'?available.filter(m=>m.startsWith('gpt-image-')):[])]:
   api?[...(openai?hints:[]),...(!other?[db.providerModel,...available.filter(m=>!m.startsWith('gpt-image-'))]:[])]:hints;
  $('#customModels').innerHTML=[...new Set(choices.filter(Boolean))].map(m=>`<option value="${esc(m)}"></option>`).join('');
  $('#customEngine').querySelector('[value=api]').textContent=apiLabel(provider);
  if(switched){
   editing.models.set(editing.mode,{model:model.value,effort:effort.value});
   editing.mode=engine;
   const cached=editing.models.get(engine);
   model.value=cached?.model??(image?defaultImageModel:api?defaultModel(db):'');
   effort.value=cached?.effort||'';
   if(image)$('#customPause').checked=true;
  }
  if(switched&&['api','image','tool','video'].includes(engine))$('.customOptions').open=true;
  $('.customOptions summary').textContent=tools?'Connector and keywords':text||engine==='image'||engine==='revision'?'Model and preferences':'Search keywords';
  $('#customModelGrid').hidden=!(text||engine==='image'||engine==='revision');
  effort.parentElement.hidden=image||api&&!openai;
  $('#customModelGrid').classList.toggle('grid',!effort.parentElement.hidden);
  $('#customCap').hidden=!tokenEngines.includes(engine);
  $('#customConnect').hidden=!!editing.media||!tools;
  const hasTools=!!modal.querySelector('[data-custom-tool]:checked');
  $('#customFunctionTools').hidden=editing.blender||engine!=='api'||!db.tools.length||!openai&&!hasTools;
  $('#customWeb').parentElement.hidden=editing.blender||!text||api&&!openai&&!$('#customWeb').checked;
  $('#customPause').parentElement.hidden=['human','revision','bundle','budget'].includes(engine);
  model.placeholder=engine==='codex'?'Codex default':image?'GPT Image model ID':providerName(provider)+' model ID';
  const note=$('#customProviderNote');
  const messages=[];
  if(image&&(selected!=='openai'||!db.api))messages.push('Select OpenAI and add its API key before generating images.');
  if(api&&!selected)messages.push('This template uses '+providerName(provider)+'. Select a provider in Connections before running.');
  if(api&&selected&&other)messages.push('This template stores a model for '+providerName(provider)+'. New steps will use the default model for '+providerName(selected)+'.');
  if(api&&!other&&!db.api)messages.push('Add your '+providerName(provider)+' key in Connections before running.');
  if(engine==='api'&&!openai&&(hasTools||$('#customWeb').checked))messages.push('Web search and attached API tools require OpenAI in Relay. Clear these options or switch providers before running.');
  note.hidden=!messages.length;
  note.innerHTML=esc(messages.join(' '))+(other&&selected?' '+btn('lib-current-provider','Use '+providerName(selected)+' for this template','refresh','sm'):'');
  $('#fieldAdvice').textContent=editing.media?'Change the defaults here. Select the video engine in the builder.':tools?'Include {{settings}} in the input to send field values. You can also use {{goal}}, {{last}} or {{context}}.':'Values are passed to the agent with its instructions. Separate menu choices with a vertical bar ( | ).';
 }
 function customFields(){
  const seen=new Set();
  return [...$('#customFields').children].map(el=>{
   const label=el.querySelector('[data-label]').value.trim(),value=el.querySelector('[data-value]').value;
   if(!label||seen.has(label.toLowerCase()))throw Error('Use a different, nonempty label for every field.');
   seen.add(label.toLowerCase());
   const options=[...new Set(el.querySelector('[data-options]').value.split('|').map(v=>v.trim()).filter(Boolean))];
   if(options.length&&value&&!options.includes(value))throw Error('Add the default value for “'+label+'” to its choices.');
   return {key:el.dataset.fieldKey||'f'+id(),label,value:value||options[0]||'',...(options.length?{options}:{})};
  });
 }
 async function writeLibrary(next){
  const db=getDB(),prior=db.library;
  db.library=normalizeLibrary(next);dirty();
  try{await flush()}catch(e){db.library=prior;dirty();throw e}
  modal.close();filter='';openGroup='custom';
  if($('#agentFilter'))$('#agentFilter').value='';
  refresh(true);
  $('.agentGroup [data-key="custom"]')?.scrollIntoView({block:'nearest'});
 }
 async function saveCustom(){
  const engine=$('#customEngine').value,linked=$('#customTool').value,label=$('#customName').value.trim(),tip=$('#customTip').value.trim();
  const instructions=$('#customText').value.trim();
  if(!label||!instructions)throw Error('Give the agent a name and instructions.');
  if(catalog().some(s=>s.key!==editing.key&&s.label.trim().toLowerCase()===label.toLowerCase()))throw Error('That name is in use. Choose another name.');
  const model=$('#customModelGrid').hidden?'':$('#customModel').value.trim();
  if(tokenEngines.includes(engine)&&!model)throw Error('Enter a model for this API agent.');
  if(engine==='image'&&!/^gpt-image-[a-zA-Z0-9._-]+$/.test(model))throw Error('Choose a GPT Image model ID.');
  const keywords=[...new Set($('#customTags').value.split(',').map(t=>t.trim()).filter(Boolean))];
  const tools=editing.blender||editing.media||editing.directApp?[]:engine==='api'?[...modal.querySelectorAll('[data-custom-tool]:checked')].map(t=>t.dataset.customTool):['video','tool'].includes(engine)&&linked?[linked]:[];
  const item={...(editing.media?{media:editing.media}:{}),...(editing.directApp?{directApp:editing.directApp}:{}),...(editing.blender?{blender:true}:{}),key:editing.key,label,category:'Custom',tip:tip||label,icon:'human',keywords,engine,model,instructions,fields:customFields(),
    ...(tokenEngines.includes(engine)?{modelProvider:editing.provider}:{}),
    requires:editing.blender?'Blender':engine===editing.engine?editing.requires:'',web:!$('#customWeb').parentElement.hidden&&$('#customWeb').checked,
    effort:['api','codex','revision'].includes(engine)&&!$('#customEffort').parentElement.hidden?$('#customEffort').value:'',pause:!$('#customPause').parentElement.hidden&&$('#customPause').checked,tools,maxTokens:tokenEngines.includes(engine)?Number($('#customTokens').value):16384};
  const lib=library();
  await writeLibrary({...lib,custom:editing.update?lib.custom.map(a=>a.key===item.key?item:a):[item,...lib.custom]});
  notice('Saved to My custom agents. Existing workflow steps are unchanged.');
 }
 async function removeCustom(){
  const lib=structuredClone(library()),key=editing.key;
  lib.custom=lib.custom.filter(s=>s.key!==key);
  for(const field of ['recent','favorites'])lib[field]=lib[field].filter(k=>k!==key);
  await writeLibrary(lib);notice('Custom agent deleted. Your workflows keep their copies.');
 }

 function act(a,b){
  const k=b.dataset.key;
  switch(a){
   case 'lib-start':{
    filter='';openGroup='';
    if($('#agentFilter'))$('#agentFilter').value='';
    refresh(true);return browse(true);
   }
   case 'sizePresets':return browse(true);
   case 'lib-topics':{
    topicsOpen=!topicsOpen;openGroup='';refresh(true);
    $('#agentGroups .topicsToggle')?.focus({preventScroll:true});return;
   }
   case 'lib-toggle':{
    openGroup=openGroup===k?'':k;refresh();
    const row=$('#agentGroups [data-key="'+k+'"]');
    if(openGroup&&row){
     const visible=$('#agentGroups');visible.scrollTop+=row.getBoundingClientRect().top-visible.getBoundingClientRect().top;
    }
    return;
   }
   case 'lib-star':{
    const lib=library();
    lib.favorites=favorite(k)?lib.favorites.filter(v=>v!==k):[k,...lib.favorites];
    dirty();refresh();if($('#libResults')){browseOffset=$('#libResults').scrollTop;browserContent()}else if(modal.open)detail(byKey(k));return;
   }
   case 'lib-showAll':browseGroup='all';query='';$('#libQuery').value='';return browserContent(true);
   case 'lib-topic':browseGroup=k;query='';$('#libQuery').value='';return browserContent(true);
   case 'lib-detail':return detail(byKey(k));
   case 'lib-back':return browse();
   case 'lib-new':return customForm();
   case 'lib-from-step':return customForm(agent());
   case 'lib-edit':return customForm(byKey(k),true);
   case 'lib-current-provider':{
    const db=getDB(),provider=selectedProvider(db);
    if(!provider||!editing)throw Error('Select a provider in Connections.');
    editing.provider=provider;
    $('#customModel').value=defaultModel(db);
    $('#customEffort').value='';
    customMode();
    return $('#customModel').focus();
   }
   case 'lib-clone':return customForm(byKey(k));
   case 'lib-add-field':{
    if($('#customFields').children.length>=20)throw Error('Each agent supports up to 20 fields.');
    $('#customFields').insertAdjacentHTML('beforeend',formField());
    $('#customFields').lastElementChild.querySelector('[data-label]').focus();return;
   }
   case 'lib-remove-field':return b.closest('.customField').remove();
   case 'lib-save':return saveCustom();
   case 'lib-confirm-delete':return pop('Delete custom agent?',`<p>Remove ${esc(byKey(editing.key).label)} from your library and favorites? Existing workflows will keep their copies.</p>`,btn('close','Cancel')+btn('lib-delete','Delete agent','delete','warning'));
   case 'lib-delete':return removeCustom();
  }
 }
 function parameters(s){
  const list=s.fields||[];
  let meta='';
  if(s.media)try{meta=mediaSummary(s)}catch{}
  const hint=s.media?(meta+(s.media==='ffmpeg'?' · Edit settings apply to all incoming clips.':s.media==='comfy'?' · Auto selects an installed model for this input.':'')):connector(s)?'Place {{settings}} in the tool input to include these values.':s.engine==='budget'?'Thresholds apply at this checkpoint. Zero disables a limit. Unknown spend prompts for approval.':s.engine==='revision'?'Enter feedback to request a revision. Leave it empty to accept.':s.engine==='bundle'?'Save a ZIP of the files and selected text from earlier steps in Final.':'These values accompany the instructions when this agent runs.';
  return `<div class="grid specFields">${list.map((f,i)=>{
   const key='sf-'+i,attr=`data-setting="${i}"`;
   return f.options?.length?select(key,f.label,Object.fromEntries(f.options.map(v=>[v,v])),f.value,attr):
    input(key,f.label,f.value,'Optional',attr+' maxlength="2000"');
  }).join('')}</div><div class="hint">${esc(hint)}</div>`;
 }
 document.addEventListener('input',e=>{
  if(e.target.id==='agentFilter'){filter=e.target.value;refresh(true)}
  if(e.target.id==='libQuery'){query=e.target.value;browserContent(true)}
 });
 document.addEventListener('change',e=>{if(e.target.id==='customEngine')customMode(true)});
 return {act,sidebar,byKey,remember,parameters,stateBadge,fieldsBlock,refresh};
}
