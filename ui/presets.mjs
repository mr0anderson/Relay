import {mediaStep,nativePreset} from './videoStep.mjs';
import {localStep} from './blenderStep.mjs';
import {conditions,engines,id,workflow} from "./schema.mjs";
import {agentDefaults,createAgentLibrary} from './agents.mjs';
import {builtins} from './catalog.mjs';
import {bindPresetDrops} from './graph.mjs';
import {toCodexStep} from './toolTemplates.mjs';
import {defaultModel,engineLabel,isTextAPI,providerIssue,providerName} from './providers.mjs';
export {configureJSON,createAssistant,imageModels,presetFields,isEmpty};

const example='Compare three ways to organize a community workshop. Research venues and activities in parallel. Merge the findings into a one-page plan and ask me to approve it.';
const imageModels={'gpt-image-2.6-flare':'GPT Image 2.6 Flare','gpt-image-2.6-sunburst':'GPT Image 2.6 Sunburst','gpt-image-2.5-flare':'GPT Image 2.5 Flare','gpt-image-2.5-sunburst':'GPT Image 2.5 Sunburst'};
const isEmpty=s=>!s.preset&&!s.requires&&!s.fields?.length&&!s.instructions&&!s.tools.length&&!s.web&&!s.write&&!s.config&&!s.shareFiles&&
 (s.engine==='codex'||s.engine==='api'&&(s.maxTokens===undefined||s.maxTokens===4096))&&!s.model&&!s.effort&&!s.pause;

// Return a proposed edit without touching the old graph. commitGraph captures
// the original in its undo history and validates all links before applying it.
export function placePreset(steps,origin,fields,newAgent,to){
 if(!steps.includes(origin))throw Error('Choose a current agent.');
 if(to&&!steps.some(s=>s.id===to&&s.parents.includes(origin.id)))throw Error('This link is no longer available.');
 if(!to&&isEmpty(origin)){
  if(['revision','bundle'].includes(fields.engine)&&!origin.parents.length)
   throw Error('This agent needs an earlier result. Drop it on a link or after a configured agent.');
  const next={...origin,...fields,name:origin.name&&!/^Agent \d+$/.test(origin.name)?origin.name:fields.name};
  if(!isTextAPI(next))delete next.modelProvider;
  return {next,filled:true,steps:steps.map(s=>s===origin?next:s)};
 }
 const next=newAgent([origin.id],fields);
 const previous=to?steps.map(s=>s.id!==to?s:{...s,parents:s.parents.map(k=>k===origin.id?next.id:k)}):steps;
 return {next,filled:false,steps:[...previous,next]};
}
function presetFields(key,engine,tool,source,db={}){
 const spec=source||builtins.find(x=>x.key===key);
 if(!spec)throw Error('Choose a preset.');
 const defaults=agentDefaults(spec,db,engine),role=defaults.engine;
 const c=['tool','video'].includes(role);
 const s={name:spec.label,...defaults,
  instructions:spec.instructions,tools:c?(tool?[tool.id]:[]):role==='api'?[...spec.tools||[]]:[],web:!!spec.web,pause:!!spec.pause,
  write:false,config:false,preset:key,requires:spec.requires||'',fields:structuredClone(spec.fields||[]),
  maxTokens:spec.maxTokens||(['api','revision'].includes(role)?16384:4096)};
 if(spec.media)return mediaStep(s,spec.media);
 if(spec.directApp)return {...s,directApp:spec.directApp};
 if(!tool&&Object.hasOwn(db,'comfy')&&['video','video-editor'].includes(key))return nativePreset(s,key==='video'?'comfy':'ffmpeg');
 if((key==='blender'&&!tool&&Object.hasOwn(db,'blender'))||spec.blender){
  return localStep(s,db,spec.blender?role:engine);
 }
 if(role==='bundle')s.source='all';
 if(c&&tool?.type==='JSON')configureJSON(s);
 return s;
}
function configureJSON(s){
 if(!s.instructions.trim())return false;
 try{JSON.parse(s.instructions);return false}catch{}
 // A planning model may only see the tool name. Build an editable request body
 // for text-first calls without inferring an endpoint or sending anything.
 if(/^[{[]/.test(s.instructions.trim())&&!s.instructions.trim().startsWith('{{'))return false;
 s.instructions=JSON.stringify({prompt:s.instructions},null,2);return true;
}
function createAssistant(ctx){
 const lib=createAgentLibrary(ctx);
 const {$,modal,btn,ib,check,select,input,icon,esc,pop,rpc,notice,report,getDB,getDesign,agent,commitGraph,newAgent,choose,flush,toolForm,parentsDialog,signedIn,setInitialText}=ctx;
 // A planner override belongs to a single provider, even after reopening Connections.
 const savedModels=new Map();
 const modelSlot=engine=>engine==='api'?'api:'+(getDB().provider||'openai'):engine;
 let request,form=null,preview=null,returning=false;
 const names={get api(){return getDB().provider?providerName(getDB().provider):'API provider'},codex:'Codex',local:'Local rules'};
 const activeTools=()=>getDB().tools;
 const pickText=()=>getDB().provider||getDB().api?'api':'codex';
 const origin=hit=>hit.node||hit.from?getDesign().steps.find(s=>s.id===(hit.node||hit.from)):agent();
 bindPresetDrops({
  begin(key){
   const spec=lib.byKey(key);
   return !modal.open&&spec?{key,label:spec.label,design:getDesign().id}:null;
  },
  describe(item,hit){
   const s=origin(hit);
   if(hit.to)return 'Insert '+item.label+' on this link';
   if(!s)return 'Choose a current agent';
   return isEmpty(s)?'Fill '+s.name+' with '+item.label:'Add '+item.label+' after '+s.name;
  },
  apply(item,hit){
   const spec=lib.byKey(item.key);
   if(modal.open||!spec||item.design!==getDesign().id)return;
   // A saved explicit binding can travel with a reusable agent. Never
   // infer one from a connector name or the order of the tool list.
   const bound=spec.tools?.length===1?activeTools().find(t=>t.id===spec.tools[0]):undefined;
   addPreset(item.key,bound,false,hit);
  },
  report
 });
 function addPreset(key,tool,useCodex=false,hit={}){
  const w=getDesign(),s=origin(hit),spec=lib.byKey(key);
  if(!s||!spec)throw Error('Choose an available agent.');
  const db=getDB(),fields=presetFields(key,pickText(),tool,spec,db);
  if(useCodex)Object.assign(fields,toCodexStep(fields,spec));
  const joining=['finish','consensus','bundle'].includes(key);
  if(!hit.node&&!hit.to&&joining&&!isEmpty(s)&&w.steps.filter(x=>!w.steps.some(y=>y.parents.includes(x.id))).length>1)return parentsDialog(false,fields);
  const edit=placePreset(w.steps,s,fields,newAgent,hit.to);
  if(edit.filled)setInitialText(edit.next);
  commitGraph(edit.steps,edit.next.id);
  lib.remember([key]);
  if(window.innerWidth<=800&&!$('.editing').classList.contains('sideHidden'))$('.sideTitle button')?.click();
  const issue=providerIssue(fields,db.provider);
  if(fields.media){
   if(['comfy','ffmpeg'].includes(fields.media)&&!db[fields.media]?.verified)notice('Choose Connect in Setup or select another engine.');
  }
  else if(fields.blender&&!db.blender?.verified)notice('In Setup, choose Connect Blender and test the installed program.');
  else if(useCodex)notice('Review the model and permissions in Setup and Tools. Codex needs a usable local integration.');
  else if(issue)notice(issue);
  else if((isTextAPI(fields)||fields.engine==='image')&&!db.api)notice('Add the '+names.api+' key in Connections before running.');
  else if(key==='finish'&&agent().parents.length<2)notice('To combine more paths, open Routing and choose Edit links.');
  else if(['video','tool'].includes(fields.engine))notice(tool?'Review the input below. This tool asks for approval on each call.':'Choose a tool in Setup before running.');
 }
 function toolPicker(key){
  const spec=lib.byKey(key),video=spec.engine==='video',tools=activeTools();
  const match=tools.find(t=>spec.tools?.includes(t.id));
  const rank=t=>t===match?0:t.templateKey===key?1:2;
  const linked=[...tools].sort((a,b)=>rank(a)-rank(b));
  const chosen=match?.id||'';
  const supportsCodex=!spec.key.startsWith('custom-')&&spec.category.startsWith('3D,');
  pop(spec.label,`<p>${esc(spec.tip)}</p>
   <div class="note">Add the agent now and choose ${video?'a video service or renderer':'a compatible connection'} in Setup before running.</div>
   ${tools.length?`<div class="stack choiceList">${linked.map(t=>`<button class="entry pickConnector ${t.id===chosen?'chosen':''}" data-act="useConnector" data-key="${key}" data-id="${t.id}">
   <span class="symbol">${icon(t.type==='exe'?'code':'globe')}</span><span class="fill"><b>${esc(t.name)}</b><small>${esc(t.description)}</small><small>${esc(t.type==='exe'?t.file:t.type+' · '+new URL(t.url).host)}</small></span>${icon('plus')}</button>`).join('')}</div>`:
   ''}
   ${supportsCodex?'<p class="hint">Use Codex if your command-line integration or MCP server is already set up. Review permissions under Tools.</p>':''}
   ${tools.length?'<p class="hint">Each custom tool call waits for approval.</p>':''}`,
   btn('presetTool','Add new tool','connections','ghost',`data-key="${key}"`)+(supportsCodex?btn('useCodexPreset','Use Codex','code','',`data-key="${key}"`):'')+btn('placeholder','Add without setup','plus','primary',`data-key="${key}"`));
 }
 function prompt(prefill){
  const db=getDB();
  if(db.designs.length>=100)throw Error('Make room in your library before generating a workflow.');
  const f=form||{engine:db.api?'api':signedIn()?'codex':'local',target:pickText(),task:'',toolIds:[],customIds:[]};
  const task=typeof prefill==='string'?prefill:f.task;
  const goal=getDesign()?.goal?.trim();
  returning=false;
  const tools=activeTools(),custom=db.library.custom;
  const group=(title,glyph,guide,content)=>`<details class="planTools planDisclosure">
   <summary>${icon(glyph)}<span>${title}</span><small></small>${icon('chev')}</summary>
   <div class="planOptional"><p>${guide}</p><div class="options">${content}</div></div>
  </details>`;
  pop('Generate workflow',`<div class="field planBrief">
    <div class="fieldtop"><label for="planTask">Describe your task</label>${goal?btn('goalTask','Use current goal','goal','ghost'):btn('exampleTask','Try example','text','ghost')}</div>
    <textarea maxlength="32000" id="planTask" rows="5" aria-describedby="planPromptHint" placeholder="What should the agents produce? Include any requirements, tools or deadlines.">${esc(task)}</textarea>
    <div class="hint" id="planPromptHint">Review and edit the draft before starting any agents.</div>
   </div>
   <div class="stack planning">
    <b class="label" id="plannerLabel">Planner</b>
    <div class="planModes" role="group" aria-labelledby="plannerLabel">${[['codex','code'],['api','key'],['local','flow']].map(([key,sym])=>`<button data-act="planMode" data-key="${key}" aria-pressed="${key===f.engine}">${icon(sym)}<span>${names[key]}</span></button>`).join('')}</div>
    <div class="note" id="planNote" role="status"></div>
   </div>
   <div class="planSettings">
    <details class="planAdvanced planDisclosure">
     <summary>${icon('builder')}<span>Advanced settings</span><small id="planDefaults"></small>${icon('chev')}</summary>
     <div id="planFields"></div>
    </details>
    ${tools.length?group('Connected tools','connections','Choose the tools the planner may use in your draft. You approve each tool call during a run.',tools.map(t=>check('',t.name,f.toolIds.includes(t.id),`data-plan-tool="${t.id}"`)).join('')):''}
    ${custom.length?group('Custom agents','library','Choose which saved agents the planner can suggest. Select their connected tools separately.',custom.map(s=>check('',s.label,f.customIds.includes(s.key),`data-plan-custom="${s.key}" title="${esc(s.tip)}"`)).join('')):''}
   </div>`,
   btn('planConnections','Connections','connections','ghost')+btn('close','Cancel')+btn('generate','Generate draft','spark','primary'),true);
  modal.classList.add('planner','planForm');
  fields(f.engine,f.target);
  $('#planTask').focus();
 }
 function mode(){return modal.querySelector('[data-act=planMode][aria-pressed=true]').dataset.key}
 function updateOptions(){
  const target=$('#planTarget');
  if(!target)return;
  $('#planDefaults').textContent='Text agents · '+names[target.value];
  for(const item of modal.querySelectorAll('.planTools')){
   const count=item.querySelectorAll('input:checked').length;
   item.querySelector('summary small').textContent=count?`${count} selected`:`${item.querySelectorAll('input').length} available`;
   item.classList.toggle('hasChoices',count>0);
  }
 }
 modal.addEventListener('change',e=>{
  if(e.target.matches('#planTarget,[data-plan-tool],[data-plan-custom]'))updateOptions();
 });
 function fields(engine,target){
  const db=getDB(),offline=engine==='local',api=engine==='api',needsKey=api&&!db.api;
  for(const button of modal.querySelectorAll('[data-act=planMode]'))button.setAttribute('aria-pressed',String(button.dataset.key===engine));
  const models=new Set(!api||db.provider==='openai'?['gpt-6.2-sol','gpt-6.3-astra','gpt-6-luna']:[]);
  if(api&&db.provider)for(const m of [db.providerModel,...db.models])if(m)models.add(m);
  const fallback=api?defaultModel(db):'Codex default';
  const override=savedModels.get(modelSlot(engine))||'';
  $('#planFields').innerHTML=`<div class="${offline?'':'grid'}">
    ${offline?'':input('planModel','Planner model',override,fallback||'Enter a model ID','maxlength="160" spellcheck="false" list="planModels"')}
    ${select('planTarget','Run text agents with',{codex:'Codex',api:names.api},target||engine)}
    </div><datalist id="planModels">${[...models].map(m=>`<option value="${esc(m)}"></option>`).join('')}</datalist>`;
  if(api&&!fallback&&!override&&!needsKey)modal.querySelector('.planAdvanced').open=true;
  const detail=offline?`Local rules match your task to ${builtins.length} agent templates on this PC. No API call is made.`:
   (api?(db.provider==='ollama'?'Planning uses your local Ollama server. ':'Planning uses one API request. Charges may apply. '):'Planning uses your Codex CLI account. ')+
   (api?(db.provider?names.api:'The selected provider'):'OpenAI')+' receives your task, selected tool names and selected agent names and purposes. Leave out secrets.';
  const note=$('#planNote');
  note.className=needsKey?'note amber':'note';
  const setup=db.provider?'Add your '+names.api+' key in Connections first.':'Select a provider in Connections first.';
  note.innerHTML=(needsKey?'<strong>'+esc(setup)+'</strong> ':'')+esc(detail);
  modal.querySelector('[data-act=generate]').disabled=needsKey;
  updateOptions();
 }
 function remember(){
  const engine=mode();
  if(!$('#planModel')&&engine!=='local')throw Error('Reopen the generator.');
  const model=$('#planModel')?.value.trim()||'';
  savedModels.set(modelSlot(engine),model);
  form={task:$('#planTask').value,engine,model,target:$('#planTarget').value,
    customIds:[...modal.querySelectorAll('[data-plan-custom]:checked')].map(e=>e.dataset.planCustom),
    toolIds:[...modal.querySelectorAll('[data-plan-tool]:checked')].map(e=>e.dataset.planTool)};
 }
 function stop(){
  const job=request;
  if(!job)return;
  request=null;
  rpc('cancelPlan',{id:job.id}).catch(report);
 }
 modal.addEventListener('cancel',stop);
 modal.addEventListener('close',()=>{if(!modal.open){stop();preview=null;if(!returning)form=null}});
 async function generate(){
  if(request)return;
  remember();
  if(!form.task.trim()){$('#planTask').focus();throw Error('Describe the task first.')}
  const db=getDB();
  if(form.engine==='api'){
   if(!db.api||!db.provider)throw Error('Connect a provider before planning.');
   if(!form.model&&!defaultModel(db)){
    modal.querySelector('.planAdvanced').open=true;
    $('#planModel').focus();
    throw Error('Enter a planner model or set a default model in Connections.');
   }
  }
  const job={...form,id:id(),provider:db.provider||''};
  request=job;
  pop('Planning your workflow',`<div class="planBusy" role="status"><span class="spin"></span><div><h3>${esc(names[job.engine])} is preparing a draft</h3><p>Choosing agents, models, instructions and branches. No workflow agents have started.</p></div></div>`,btn('stopPlan','Cancel planning'));
  try{
   const result=await rpc('plan',job);
   if(request!==job||!modal.open)return;
   preview={...result,design:workflow(result.design)};
   for(const s of preview.design.steps){
    if(!['video','tool'].includes(s.engine)||activeTools().find(t=>t.id===s.tools[0])?.type!=='JSON')continue;
    configureJSON(s);
    preview.warnings.push('Check the JSON field names for “'+s.name+'” against your provider’s requirements.');
   }
   showPreview();
  }catch(e){
   if(request!==job||!modal.open)return;
   prompt();report(e);$('#problem')?.scrollIntoView({block:'nearest'});
  }finally{if(request===job)request=null}
 }
 function showPreview(){
  const {design:d,usage,warnings=[]}=preview;
  const labels=new Map(d.steps.map((s,i)=>[s.id,String(i+1).padStart(2,'0')]));
  const db=getDB(),links=d.steps.reduce((n,s)=>n+s.parents.length,0);
  const stats=[`${d.steps.length} ${d.steps.length===1?'agent':'agents'}`,`${links} ${links===1?'link':'links'}`,names[form.engine]];
  if(usage?.input||usage?.output)stats.push(`${Number(usage.input||0).toLocaleString()} input tokens · ${Number(usage.output||0).toLocaleString()} output tokens`);
  const rows=d.steps.map(s=>{
   const dependency=s.parents.length?'After '+s.parents.map(p=>labels.get(p)).join(' + '):'Start';
   const label=lib.byKey(s.preset)?.label;
   const source=s.tools.map(k=>activeTools().find(t=>t.id===k)?.name).filter(Boolean);
   const description=[engineLabel(s,db)||engines[s.engine],s.model,...source,s.web?'Web search':'',s.when==='always'?'':conditions[s.when]].filter(Boolean).join(' · ');
   const caption=label&&label!==s.name?label+' instructions':'Instructions';
   return `<details class="disclosure">
    <summary class="entry"><span class="num">${labels.get(s.id)}</span>
     <span class="fill"><b>${esc(s.name)}</b><span class="sub">${esc(description)}</span></span>
     <span class="planRoute">${s.parents.length>1?icon('join'):''}${esc(dependency)}</span>${icon('chev')}
    </summary>
    <div class="result"><b class="planCaption">${esc(caption)}</b>${esc(s.instructions)}${lib.fieldsBlock(s)}</div>
   </details>`;
  }).join('');
  const notes=[...new Set(warnings)];
  const unknown=[...new Set(d.steps.filter(s=>(isTextAPI(s)||s.engine==='image'&&db.provider==='openai')&&s.model&&db.models.length&&!db.models.includes(s.model)).map(s=>s.model))];
  if(unknown.length)notes.push('These suggestions are missing from your loaded model list. Check access or change them in Setup. '+unknown.join(', '));
  if(!db.api&&d.steps.some(isTextAPI))notes.push(db.provider?'Add your '+names.api+' key in Connections before running API agents.':'Select an API provider in Connections before running API agents.');
  if((!db.provider||db.provider==='openai'&&!db.api)&&d.steps.some(s=>s.engine==='image'))notes.push('Image generation requires OpenAI as your selected provider and an OpenAI API key.');
  pop('Workflow draft',`<div class="stack planOverview"><h2>${esc(d.title)}</h2><div class="hint">${esc(stats.join(' · '))}</div></div>
    ${notes.length?`<details class="note amber planSetup"><summary>Setup before running · ${notes.length} ${notes.length===1?'item':'items'}${icon('chev')}</summary><ul class="planWarnings">${notes.map(n=>`<li>${esc(n)}</li>`).join('')}</ul></details>`:''}
    <div class="stack choiceList draftRows">${rows}</div>
    <p class="planNext">Expand an agent to check its instructions. Editing creates a new workflow without running it.</p>`,
    btn('close','Discard','','ghost')+btn('revisePlan','Revise task','edit')+btn('acceptPlan','Edit in builder','arrow','primary'),true);
  modal.classList.add('planner','planPreview');
 }
 async function act(a,b){
  const {key,id:toolId}=b.dataset;
  switch(a){
   
   case 'preset':if(['blender','video','video-editor'].includes(key)||lib.byKey(key)?.media)return addPreset(key);return ['tool','video'].includes(lib.byKey(key).engine)?toolPicker(key):addPreset(key);
   case 'useCodexPreset':return addPreset(key,null,true);
   case 'placeholder':return addPreset(key);
   case 'useConnector':return addPreset(key,activeTools().find(t=>t.id===toolId));
   case 'presetTool':return toolForm({},t=>{modal.close();addPreset(key,t)},lib.byKey(key),'Save and add agent');
   case 'plan':case 'revisePlan':return prompt();
   case 'goalTask':case 'exampleTask':{
    const task=$('#planTask');
    task.value=a==='goalTask'?getDesign().goal:example;
    task.dispatchEvent(new Event('input',{bubbles:true}));
    return task.focus();
   }
   case 'planMode':{
    const previous=mode(),target=$('#planTarget').value;
    if(previous===key)return;
    remember();fields(key,key==='local'?target:key);
    return;
   }
   case 'planConnections':remember();returning=true;return;
   case 'generate':return generate();
   case 'stopPlan':stop();return prompt();
   case 'acceptPlan':{
    if(!preview)return;
    await flush();
    if(!preview||!modal.open)return;
    const d=preview.design;
    const title=d.title;
    let i=2;
    while(getDB().designs.some(x=>x.title===d.title))d.title=title.slice(0,93)+' ('+(i++)+')';
    choose(d,true);lib.remember(d.steps.map(s=>s.preset).filter(Boolean));form=null;preview=null;
    return flush();
   }
  }
 }
 return {lib,sidebar:lib.sidebar,act,prompt};
}
