import {videoAccounts,videoPanel,changeRoute,directHelp,fileRequest,uploadMedia} from './videoUI.mjs';
import {mediaIssue,mediaNames,mediaKind,nativePreset,directInstructions} from './videoStep.mjs';
import {localSoftware,mountSoftware,softwareAction,softwareChange,settleSoftwareChanges} from './localSoftware.mjs';
import {installed,isBlender,localStep} from './blenderStep.mjs';
import {providerPanel,providerAction,providerChange,settleProviderChanges} from './providerPanel.mjs';
import {providerName,defaultModel,isTextAPI,engineLabel,routedStep,routedDesign,providerIssue,usesProvider} from './providers.mjs';
import {allToolRoles,toolSeed,updateDraft,roleGuidance,identifyRole,toCodexStep} from './toolTemplates.mjs';
import {fieldSummary} from './agents.mjs';
import {createGraph} from './graph.mjs';
import {createAssistant,imageModels,presetFields,configureJSON} from './presets.mjs';
import {defaultImageModel} from './schema.mjs';
import {extract} from './outputs.mjs';
import {ordered,joins,workflow,normalizeStep,id,engines,conditions,sources,efforts,hints,available,validate,groups} from './schema.mjs';

const $=q=>document.querySelector(q);
const main=$('#main'),modal=$('#modal');
const svg={
 star:'M12 2.7l2.95 6 6.65.97-4.8 4.7 1.13 6.62L12 17.85 6.07 21l1.13-6.63-4.8-4.7 6.65-.97Z',
 info:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 11v5m0-9v.4',
 briefcase:'M3 7h18v13H3zM8 7V4h8v3M3 11l9 3 9-3M12 12v4',
 cube:'M12 2 3 7v10l9 5 9-5V7zM3 7l9 5 9-5M12 12v10',
 bookmark:'M6 3h12v18l-6-4-6 4z',
 spark:'M10 3c1 6 2 7 8 8-6 1-7 2-8 9-1-7-2-8-8-9 6-1 7-2 8-8M19 2v5m-2.5-2.5h5M19 15v6m-3-3h6',
 video:'M3 5h12v14H3zM15 10l6-4v12l-6-4',
 analyse:'M3 3v18h18M8 16v-4m5 4V6m5 10V9',
 side:'M3 4h18v16H3zM9 4v16',search:'M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0m-2 5 6 6',
 flow:'M3 3h6v6H3zM15 15h6v6h-6zM6 9v6q0 3 3 3h6',help:'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M9 9a3 3 0 0 1 6 0c0 3-3 2-3 5m0 3h.1',
 pause:'M8 5v14m8-14v14',minus:'M5 12h14',fit:'M9 4H4v5m11-5h5v5M9 20H4v-5m11 5h5v-5M9 10h6v4H9z',
 branch:'M3 10h4v4H3zM17 3h4v4h-4zM17 17h4v4h-4zM7 12c8 0 3-7 10-7M7 12c8 0 3 7 10 7',
 join:'M17 10h4v4h-4zM3 3h4v4H3zM3 17h4v4H3zM7 5c7 0 3 7 10 7M7 19c7 0 3-7 10-7',
 link:'M8 11l-3 3a4 4 0 0 0 6 6l3-3m2-4 3-3a4 4 0 0 0-6-6l-3 3m-2 9 8-8',
 arrange:'M2 9h6v6H2zM16 3h6v6h-6zM16 15h6v6h-6zM8 12h4M16 6h-4v12h4',
 condition:'m12 2 10 10-10 10L2 12z',undo:'m9 4-6 6 6 6M3 10h12a6 6 0 0 1 6 6v3',
 redo:'m15 4 6 6-6 6m6-6H9a6 6 0 0 0-6 6v3',external:'M13 4h7v7m0-7L10 14M9 6H4v14h14v-5',
 image:'M3 4h18v16H3zM3 17l6-6 6 6 3-3 3 3M15 8h1',clock:'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M12 6v6l4 2',

 builder:'M3 3h7v6H3z M14 15h7v6h-7z M6 9v9h8 M17 15V6h-7',
 runs:'M3 11a9 9 0 1 1 2.4 7 M3 4v7h7 M12 7v5l3 2',
 connections:'M8 3v5m8-5v5M5 8h14v2a7 7 0 0 1-14 0zM12 17v4',
 library:'M3 5h5v15H3zM11 5v15M15 5l4-1 3 15-4 1z',
 plus:'M12 5v14M5 12h14',arrow:'M5 12h14m-6-6 6 6-6 6',
 goal:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M16 12a4 4 0 1 1-8 0 4 4 0 1 1 8 0M12 12h.01',
 down:'M12 3v18m-6-6 6 6 6-6',up:'M12 21V3m-6 6 6-6 6 6',chev:'m6 9 6 6 6-6',
 next:'m9 6 6 6-6 6',copy:'M8 8h12v13H8zM15 5V3H4v13h1',
 delete:'M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7',
 run:'M6 4l14 8-14 8z',stop:'M5 5h14v14H5z',grip:'M9 5h.2M15 5h.2M9 12h.2M15 12h.2M9 19h.2M15 19h.2',
 more:'M5 12h.1M12 12h.1M19 12h.1',
 check:'m4 12 5 5L20 6',close:'M6 6l12 12M6 18 18 6',
 expand:'M9 4H4v5m11-5h5v5M9 20H4v-5m11 5h5v-5',
 attach:'M20 11 11 20a6 6 0 0 1-8-8L13 2a4 4 0 0 1 6 6L9 18a2.1 2.1 0 0 1-3-3l9-9',
 load:'M5 15v5h14v-5M12 16V3M7 8l5-5 5 5',download:'M5 16v4h14v-4M12 3v13M7 11l5 5 5-5',
 parallel:'M5 6h5v11H5zM14 6h5v11h-5z',
 key:'M21 8a5 5 0 1 1-10 0 5 5 0 0 1 10 0M12 12l-9 9m2-2 2 2m1-5 2 2',
 code:'M4 5h16v14H4zM8 9l3 3-3 3m5 0h3',
 globe:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M3 12h18M12 3c-6 4-6 14 0 18 6-4 6-14 0-18',
 folder:'M3 5h7l2 3h9v12H3z',text:'M5 3h10l4 4v14H5zM9 12h6m-6 4h6M14 3v5h5',
 edit:'M15 5l4 4M4 20l5-1L21 7l-4-4L5 15z',
 human:'M16 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0M4 21v-2a8 6 0 0 1 16 0v2',
 refresh:'M20 4v6h-6M4 20v-6h6M5 9a8 8 0 0 1 15 1M4 14a8 8 0 0 0 15 1',
};
const icon=k=>k?`<svg aria-hidden="true" viewBox="0 0 24 24" fill="${k==='run'||k==='stop'?'currentColor':'none'}" stroke="currentColor" stroke-width="${['more','grip'].includes(k)?3.7:1.75}" stroke-linecap="round" stroke-linejoin="round"><path d="${svg[k]}"/></svg>`:'';
const esc=v=>String(v??'').replace(/[<>&"']/g,x=>({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;',"'":'&#39;'}[x]));
const btn=(a,t,k='',cls='',attrs='')=>`<button data-act="${a}" class="${cls}" ${attrs}>${icon(k)}${t?`<span>${esc(t)}</span>`:''}</button>`;
const ib=(a,t,k,cls='',attrs='')=>btn(a,'',k,'icon '+cls,`title="${esc(t)}" aria-label="${esc(t)}" ${attrs}`);
const tag=(t,c='')=>`<span class="tag ${c}">${esc(t)}</span>`;
const select=(key,label,values,current,other='')=>`<div class="field"><label for="${key}">${esc(label)}</label><select id="${key}" ${other}>${Object.entries(values).map(([v,t])=>`<option value="${esc(v)}" ${v===current?'selected':''}>${esc(t)}</option>`).join('')}</select></div>`;
const input=(key,label,value,ph='',other='')=>`<div class="field"><label for="${key}">${esc(label)}</label><input id="${key}" value="${esc(value)}" placeholder="${esc(ph)}" ${other}></div>`;
const check=(key,label,on,other='')=>`<label class="check"><input type="checkbox" ${key?`id="${key}"`:''} ${on?'checked':''} ${other}>${esc(label)}</label>`;
const fnum=n=>Number(n).toLocaleString();
const shortdate=t=>new Date(t).toLocaleString(undefined,{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'});
const fileBase=s=>(s.replace(/[^\p{L}\d _-]/gu,'').trim().slice(0,65)||'Workflow');
const ext=(url,t)=>`<a href="${esc(url)}" target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer">${esc(t)}</a>`;


function linked(str){
 let html='',pos=0;
 const pattern=/\[([^\]\n]{1,250})\]\((https?:\/\/[^\s)]+)\)|\bhttps?:\/\/[^\s<>"'`]+/gi;
 for(const m of str.matchAll(pattern)){
  const raw=m[2]||m[0].replace(/[.,;:!?)}\]]+$/,'');
  let url;try{url=new URL(raw)}catch{continue}
  if(!['http:','https:'].includes(url.protocol)||url.username||url.password||raw.includes('\\'))continue;
  html+=esc(str.slice(pos,m.index))+ext(url.href,m[1]||raw);
  pos=m.index+(m[2]?m[0].length:raw.length);
 }
 return html+esc(str.slice(pos));
}

const token=location.hash.slice(1)||sessionStorage.relay||'';
sessionStorage.relay=token;history.replaceState(null,'','/');
const rpc=async(name,body={})=>{
 let res;
 try{res=await fetch('/rpc/'+name,{method:'POST',headers:{'Content-Type':'application/json','X-Relay':token},body:JSON.stringify(body)})}
 catch{throw Error('Local session disconnected. Reopen Relay Studio.')}
 const obj=await res.json();if(!res.ok)throw Error(obj.error||'Request failed.');return obj;
};
let db,w,idx=0,page='builder',tick=-1,active=null,shown=null,shownId='',codex=null,saveTimer,toastTimer,queue=Promise.resolve(),changes=0,written=0,stopped=false,polling=false;
let drafts=new Map(),files=new Map(),editingTool=null,modelsMode='',runningStart=false;
const agent=()=>w.steps[idx];
const refs=()=>files.get(w.id)||[];
const filesText=()=>refs().map(f=>`--- ${f.name} ---\n${f.text}`).join('\n\n');
function notice(t,bad=false){
 clearTimeout(toastTimer);
 const target=modal.open?$('#problem'):$('#toast');
 if(!target)return;
 target.textContent=t;target.hidden=false;target.className=target.id==='problem'?'note '+(bad?'problem':''):bad?'error':'';
 toastTimer=setTimeout(()=>target.hidden=true,bad?8500:3400);
}
function report(e){notice(e.message||String(e),true)}
function saved(t='Saved locally'){$('#saved').innerHTML=icon(t==='Saved locally'?'check':'')+esc(t)}
function dirty(){
 changes++;saved('Saving…');clearTimeout(saveTimer);
 saveTimer=setTimeout(()=>flush().catch(report),400);
}
function flush(){
 clearTimeout(saveTimer);
 queue=queue.catch(()=>{}).then(async()=>{
  if(written===changes)return;
  const n=changes;
  try{
   const r=await rpc('save',{version:db.version,designs:db.designs,current:w.id,library:db.library});
   written=n;db.version=r.version;if(changes===n)saved();
  }catch(e){saved('Save failed');throw e}
 });
 return queue;
}
window.addEventListener('beforeunload',e=>{if(changes!==written){e.preventDefault();e.returnValue=true}});
function download(name,content,type='text/plain'){
 const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([content],{type:type+';charset=utf-8'}));a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),3000);
}
function pop(title,body,foot='',wide=false){
 modal.className=wide?'wide':'';
 modal.innerHTML=`<div class="modalHead split"><h2 id="modalHeading">${esc(title)}</h2>${ib('close','Close','close','ghost')}</div><div class="modalBody">${body}<div id="problem" role="alert" hidden></div></div>${foot?`<div class="modalFoot">${foot}</div>`:''}`;
 if(!modal.open)modal.showModal();
 modal.scrollTop=0;
}
const cancel=()=>btn('close','Cancel');
const providerCtx=()=>({db,$,rpc,notice,report,icon,esc,btn,ib,flush,connections});
const effective=s=>routedStep(s,db);
const engineText=s=>engineLabel(s)||engines[s.engine];
function setModel(s,value){
 if(isTextAPI(s)){
  if(db.provider&&s.modelProvider!==db.provider){s.modelProvider=db.provider;s.effort=''}
  s.modelProvider||='openai';
 }
 s.model=value;
}
const defaultAgent=()=>db.provider?{engine:'api',modelProvider:db.provider}:{};
const assistant=createAssistant({dirty,$,modal,btn,ib,check,select,input,icon,esc,pop,rpc,notice,report,getDB:()=>db,getDesign:()=>w,agent,commitGraph,newAgent,choose,flush,toolForm,parentsDialog,signedIn:()=>!!codex?.signedIn,setInitialText:s=>drafts.set(s.id,s.instructions)});
const confirm=(title,body,a,t,red=false)=>pop(title,body,cancel()+btn(a,t,'',red?'warning':'primary'));
modal.addEventListener('close',()=>{if(!modal.open)modal.innerHTML=''});
function draw(){
 if(page!=='runs'){clearDownloadURLs()}
 if(page!=='builder'||home){canvas?.dispose();canvas=null;sizeWatcher?.disconnect()}
 main.className=page==='builder'?'editing'+(sideHidden?' sideHidden':''):page==='runs'?'monitor':'frame';
 $('#nav').innerHTML=Object.entries({builder:'Builder',runs:'Runs',connections:'Connections'}).map(([key,title])=>`<button data-act="nav" data-page="${key}" class="${page===key?'active':''}" ${page===key?'aria-current="page"':''}>${icon(key)}${title}${active&&key==='runs'?'<i class="dot"></i>':''}</button>`).join('');
 live();
 if(page==='builder')home?welcome():builder();
 if(page==='connections')connections();
 if(page==='runs')runs();
}
function navigate(p){
 if(page==='runs'&&p!=='runs'){
  rememberView();
  const request=$('.request[data-request]');
  if(request)draftsByRequest.set(request.dataset.request,request);
 }
 if(modal.open)modal.close();page=p;draw();scrollTo(0,0);
}
function live(){
 const el=$('#live');
 el.hidden=!active||page==='runs';
 if(!el.hidden)el.innerHTML=`<div class="live"><i class="dot"></i><b>${active.pending?.length?'Action needed':'Running'}</b> ${esc(active.title)} ${btn('viewLive','View run','arrow','sm')}</div>`;
}


let home=false,homeText='',emptyDesign='';
let canvas=null,tab='setup',folded=false,sideHidden=window.innerWidth<=800,panelHeight=0,edgeChoice=null;
const selectedByDesign=new Map();
const historyByDesign=new Map();
const numbered=s=>`${String(w.steps.findIndex(step=>step.id===s.id)+1).padStart(2,'0')} · ${s.name||'Unnamed agent'}`;
const labelById=k=>{const s=w.steps.find(a=>a.id===k);return s?numbered(s):'Missing agent'};
const parentNames=s=>s.parents.length?s.parents.map(labelById).join(', '):'Start';
const countLabel=n=>`${n} agent${n===1?'':'s'}`;
function sideList(){
 const host=$('#designList');if(!host)return;
 const q=$('#searchDesign').value.trim().toLowerCase();
 const found=db.designs.filter(d=>(d.title||'Untitled workflow').toLowerCase().includes(q));
 host.innerHTML=found.map(d=>`<button data-act="switch" data-id="${d.id}" class="design ${w===d?'active':''}" aria-current="${d===w}" title="${esc(d.title)}">
 <span class="designMark">${icon('flow')}</span><span class="fill"><b>${esc(d.title||'Untitled workflow')}</b><small>${countLabel(d.steps.length)}${d.steps.some(s=>s.parents.length>1||d.steps.filter(other=>other.parents.includes(s.id)).length>1)?' · Branched':''}</small></span></button>`).join('')||'<p class="hint">No workflows found.</p>';
}
function getHistory(){
 if(!historyByDesign.has(w.id))historyByDesign.set(w.id,{undo:[],redo:[],last:null});
 return historyByDesign.get(w.id);
}
function historyUI(){
 const h=getHistory();
 for(const a of ['undo','redo']){
  const b=$(`[data-act="${a}"]`);if(b)b.disabled=!h[a].length;
 }
}
function snapshot(){return {state:structuredClone(w),selected:agent().id}}
function checkpoint(field=''){
 const h=getHistory(),now=Date.now();
 if(!field||h.last?.field!==field||now-h.last.time>1100){
  h.undo.push(snapshot());
  if(h.undo.length>25)h.undo.shift();
 }
 h.redo=[];h.last={field,time:now};historyUI();
}
function rewind(action){
 const h=getHistory(),past=h[action].pop();if(!past)return;
 h[action==='undo'?'redo':'undo'].push(snapshot());h.last=null;
 Object.assign(w,past.state);idx=Math.max(0,w.steps.findIndex(s=>s.id===past.selected));
 $('#title').value=w.title;$('#goal').value=w.goal;grow();dirty();
 canvas.cancel();rail('fit');editor();sideList();historyUI();
}
function selectAgent(key,mode='keep',show=true){
 idx=Math.max(0,w.steps.findIndex(s=>s.id===key));selectedByDesign.set(w.id,agent().id);
 if(show&&!agent().media&&['tool','video'].includes(agent().engine)&&!db.tools.some(t=>t.id===agent().tools[0])&&mode==='keep')tab='setup';
 if(folded&&show)toggleEditor(false);
 rail(mode);editor();
}
function rail(mode='keep'){
 if(page!=='builder'||!canvas)return;
 canvas.draw(routedDesign(w,db),agent().id,mode);historyUI();
 $('.graphPane').classList.toggle('single',w.steps.length===1);
 const menu=$('#jumpBox');
 menu.hidden=w.steps.length<5;
 $('.canvasHint').hidden=!menu.hidden;
 if(!menu.hidden)menu.innerHTML=`<select id="jumpAgent" aria-label="Find an agent on the canvas" title="Focus an agent at 100% zoom">${w.steps.map((s,i)=>`<option value="${s.id}" ${i===idx?'selected':''}>${esc(numbered(s))}</option>`).join('')}</select>`;
}
// An untouched first-install design is only a placeholder. Never replace a saved design.
function firstBlank(){
 if(db.designs.length!==1||refs().length||w.steps.length!==1)return false;
 const fresh=workflow();fresh.id=w.id;fresh.steps[0].id=w.steps[0].id;
 return JSON.stringify(w)===JSON.stringify(fresh);
}
function welcome(){
 main.className='welcome';
 const savedDesign=emptyDesign!==w.id;
 main.innerHTML=`<section class="startPage" aria-label="Start a workflow">
  ${savedDesign?`<button class="backToWork" data-act="resume">${icon('arrow')}<span>Back to ${esc(w.title||'workflow')}</span></button>`:''}
  <div class="startBox">
   <div class="welcomeArt" aria-hidden="true">
     <span>${icon('goal')}</span>
     <svg viewBox="0 0 62 92"><path d="M0 46H13C36 46 25 19 47 19H62M13 46C36 46 25 73 47 73H62"/></svg>
     <div><span>${icon('globe')}</span><span>${icon('edit')}</span></div>
     <svg viewBox="0 0 62 92"><path d="M0 19H15C37 19 26 46 49 46H62M0 73H15C37 73 26 46 49 46"/></svg>
     <span>${icon('check')}</span>
   </div>
   <h1>What should your workflow do?</h1>
   <p>Describe a task and review the agents, instructions and branches before you run it.</p>
   <div class="composer">
    <textarea id="startTask" aria-label="Task description" placeholder="Describe the result you want and any steps you have in mind…" maxlength="32000">${esc(homeText)}</textarea>
    <div class="split">
     ${btn('tryTask','Try an example','spark','ghost',homeText.trim()?'hidden':'')}
     <button data-act="beginPlan" class="primary">Plan workflow ${icon('arrow')}</button>
    </div>
   </div>
   <div class="startDivider">or</div>
   <div class="otherStarts">
    ${btn('new','Start from scratch','plus')}
    ${btn('fromLibrary','Browse agents','library')}
    ${btn('import','Import workflow','load')}
   </div>
  </div>
 </section>`;
}
function blankCanvas(){
 if(emptyDesign===w.id){
  if(homeText.trim())w.goal=homeText.trim();
  Object.assign(w.steps[0],defaultAgent());
  choose(w);homeText='';
 }else{
  const next=workflow({goal:home?homeText.trim():''});
  Object.assign(next.steps[0],defaultAgent());
  let n=2;while(db.designs.some(d=>d.title===next.title))next.title='Untitled workflow '+n++;
  choose(next,true);
 }
 if(!$('#title').matches(':focus'))$('#title').select();
}
function builder(){
 canvas?.dispose();
 main.innerHTML=`<aside class="workflowSide" id="workflowSide">
 <div class="split sideTitle"><h2>Workflows</h2>${ib('collapseSide','Hide sidebar','side','ghost')}</div>
 <div class="sideCreate">${btn('plan','Generate workflow','spark','primary')}${btn('new','New workflow','plus','sideNew','title="New workflow" aria-label="New workflow"')}</div>
 <div class="searchBox wfSearch" ${db.designs.length<4?'hidden':''}>${icon('search')}<input id="searchDesign" placeholder="Find workflow" aria-label="Find workflow"></div>
 <div id="designList"></div>
 ${assistant.sidebar()}
 <div class="sideFoot">${btn('import','Import workflow','load','ghost')}</div></aside>
 <section class="workbench" aria-label="Workflow builder">
 <div class="workInfo">
 <div class="toolbar split"><div class="titlebox">${ib('collapseSide','Show workflows','side','ghost openSide')}
 <input id="title" maxlength="100" aria-label="Workflow name" title="Rename workflow" placeholder="Untitled workflow" value="${esc(w.title)}"></div>
 <div class="row gap4">${ib('more','Workflow options','more','ghost')}${btn(active?'viewLive':'review',active?'View run':'Run workflow',active?'runs':'run','primary')}</div></div>
 <div class="goalRow">${icon('goal')}<label for="goal">Goal</label><textarea rows="1" id="goal" maxlength="32000" placeholder="What should these agents accomplish together?">${esc(w.goal)}</textarea>${btn('attach','Attach text','attach','ghost')}</div>
 ${refs().length?`<div class="refrow row wrap gap4">${refs().map((f,i)=>btn('detach',f.name,'close','chip',`data-i="${i}" title="Remove reference"`)).join('')}</div>`:''}</div>
 <section class="graphPane" aria-label="Workflow canvas">
 <div class="graphBar row"><div class="actionSet row">${btn('add','Add agent','plus','addAction','title="Add a step after the selected agent"')}${btn('branch','Branch','branch')}${btn('join','Join','join')}${btn('linkMode','Connect','link')}</div>
 <div class="row actionSet">${ib('undo','Undo','undo')}${ib('redo','Redo','redo')}${btn('arrange','Arrange','arrange','','title="Arrange left to right"')}</div></div>
 <div class="viewport" tabindex="0" aria-label="Drag cards to move them, drag the background to pan, Ctrl and scroll to zoom">
 <div class="world"><svg class="wires" xmlns="http://www.w3.org/2000/svg"><defs>${['normal','selected'].map(a=>`<marker id="${a}Arrow" markerWidth="7" markerHeight="7" refX="8" refY="5" orient="auto" viewBox="0 0 10 10"><path class="${a}Tip" d="M0 0 L9 5 L0 10 Z"/></marker>`).join('')}</defs><g class="paths"></g></svg><div class="tiles"></div></div></div>
 <div class="linkmode row" hidden><span></span>${ib('cancelLink','Cancel connection','close','ghost')}</div>
 <div class="canvasFoot"><span class="graphStats"></span><span class="canvasHint">Drag to move · Click a line to edit</span><div id="jumpBox" hidden></div>
 <div class="zoomBar row">${ib('zoomOut','Zoom out','minus','ghost')}<button class="zoom" data-act="zoomReset" title="Actual size">100%</button>${ib('zoomIn','Zoom in','plus','ghost')}${ib('fit','Fit workflow to screen','fit','ghost')}</div></div></section>
 <div class="resizeLine" role="separator" aria-label="Resize agent editor" aria-orientation="horizontal" tabindex="0" title="Drag to resize the editor. Double-click to reset."></div>
 <section id="editor" class="inspector" aria-label="Selected agent"></section>
 </section>`;
 main.classList.toggle('sideHidden',sideHidden);
 sideList();$('#designList .active')?.scrollIntoView({block:'nearest'});
 grow();initResize();
 canvas=createGraph($('.graphPane'),{esc,icon,mediaState:s=>mediaIssue(s,db),roleIcon:k=>assistant.lib.byKey(k)?.icon,toolName:id=>db.tools.find(t=>t.id===id)?.name,onSelect:selectAgent,onLink:connectAgents,onEdge:edgeDialog,notify:notice,onMove:(key,coords)=>{
  checkpoint();for(const s of w.steps){const p=coords.get(s.id);s.x=p.x;s.y=p.y}
  dirty();selectAgent(key,'keep',false);
 }});
 editor();rail('fit');
}
function grow(){
 const f=$('#goal');if(f){f.style.height='auto';f.style.height=Math.min(92,f.scrollHeight+2)+'px'}
}
function sizePanel(){
 const box=$('.workbench');if(!box)return;
 const room=box.clientHeight-$('.workInfo').offsetHeight;
 const line=$('.resizeLine');
 const max=Math.max(130,room-155),min=Math.min(198,max);
 const height=folded?45:Math.round(Math.min(max,Math.max(min,panelHeight||Math.min(327,room*.445))));
 box.style.setProperty('--panel',height+'px');
 box.classList.toggle('folded',folded);
 line.setAttribute('aria-valuenow',height);line.setAttribute('aria-valuemin',45);line.setAttribute('aria-valuemax',max);
}
let sizeWatcher;
function toggleEditor(value=!folded){folded=value;sizePanel();editor()}
function initResize(){
 const bar=$('.resizeLine');
 sizeWatcher?.disconnect();sizeWatcher=new ResizeObserver(sizePanel);sizeWatcher.observe($('.workbench'));sizeWatcher.observe($('.workInfo'));
 sizePanel();
 let grab;
 bar.addEventListener('pointerdown',e=>{
  if(e.button!==0)return;bar.setPointerCapture(e.pointerId);
  grab={start:e.clientY,h:$('#editor').clientHeight};bar.classList.add('grabbing');
 });
 bar.addEventListener('pointermove',e=>{
  if(!grab)return;panelHeight=grab.h+grab.start-e.clientY;
  if(folded)toggleEditor(false);sizePanel();
 });
 bar.addEventListener('lostpointercapture',()=>{grab=null;bar.classList.remove('grabbing');panelHeight=$('#editor').clientHeight});
 bar.addEventListener('dblclick',()=>{panelHeight=0;toggleEditor(false)});
 bar.addEventListener('keydown',e=>{
  if(['ArrowUp','ArrowDown'].includes(e.key)){e.preventDefault();panelHeight=$('#editor').clientHeight+(e.key==='ArrowUp'?30:-30);toggleEditor(false)}
 });
}
function useLocalBlender(){
 const s=agent();
 if(!isBlender(s))return;
 const next=localStep(s,db);delete next.directApp;
 commitGraph(w.steps.map(obj=>obj===s?next:obj),s.id);
 if(!installed(db)){focusSoftware=true;return navigate('connections')}
 notice('Local Blender is ready. Review the script in Runs before it executes.');
}
function blenderControls(s){
 if(!isBlender(s)||!['codex','api','tool'].includes(s.engine))return '';
 const ready=installed(db);
 if(s.blender)return `<div class="blenderLine">
  <span>${icon('cube')} ${ready?'Blender '+esc(db.blender.version):'Blender setup needed'}</span>
  ${btn('goSoftware',ready?'Manage':'Connect Blender',ready?'':'connections',ready?'sm ghost':'sm primary')}
 </div>`;
 return `<div class="blenderLine"><span>${icon('cube')} ${ready?'Blender '+esc(db.blender.version):'Integrated adapter'}</span>${btn('enableBlender','Use local Blender','','sm primary')}</div>`;
}
function blenderTools(s){
 return `${blenderControls(s)}
 <p class="hint">Your model drafts the scene in Python without shell access, web search or MCP. After your approval, Relay starts a separate Blender process to save the scene and export your files. Your open scene is unchanged.</p>
 ${s.engine==='api'?input('maxTokens','Output token limit per API response',s.maxTokens,'','type="number" min="128" max="128000"'):''}
 <details class="extraSetup"><summary>Other connection methods</summary>
 <p class="hint">Switching turns off the local adapter for this step. You can then set up a separate integration.</p>
 <div class="row wrap">${btn('directBlender','Use Codex directly','','sm')}${btn('externalBlender','Connected tool','','sm')}</div></details>`;
}
function editor(){
 const s=effective(agent()),other=isTextAPI(s)&&s.modelProvider!=='openai',isRevision=s.engine==='revision',isLocal=['budget','bundle'].includes(s.engine),ai=['api','codex','revision'].includes(s.engine),isApi=['api','revision'].includes(s.engine),isTool=['tool','video'].includes(s.engine),isHuman=s.engine==='human',isImage=s.engine==='image',isVideo=s.engine==='video',up=available(w,idx);
 const role=assistant.lib.byKey(s.preset);
 const canUseCodex=isTool&&!s.tools.length&&role?.category.startsWith('3D,');
 const sortedTools=role?[...db.tools].sort((a,b)=>Number(b.templateKey===role.key)-Number(a.templateKey===role.key)):db.tools;
 const toolSet=sortedTools.map(t=>check('',t.name,s.tools.includes(t.id),`data-tool="${t.id}" title="${esc(t.description)}"`)).join('');
 if(!drafts.has(s.id))drafts.set(s.id,s.instructions);
 if(tab==='parameters'&&!s.fields?.length)tab='setup';
 const slot=$('#editor'),same=slot.dataset.current===s.id+tab,scroll=same?slot.querySelector('.setBody')?.scrollTop||0:0;
 const prior=same?$('#instructions'):null,scrollText=prior?.scrollTop||0;
 const optionsOpen=same?!!$('.extraSetup')?.open:!!(s.web||s.pause);
 slot.dataset.current=s.id+tab;
 const viewCtx={...providerCtx(),input,select};
 const mediaUI=videoPanel(s,viewCtx);
 const config=`${mediaUI?mediaUI.fields:`<div class="grid">${input('name','Agent name',s.name,'Give this agent a name','maxlength="100"')}${select('engine',s.blender?'Script author':'Run with',Object.fromEntries(Object.entries({...engines,api:db.provider?providerName(db.provider)+' API':'Selected API'}).filter(([k])=>s.blender?['api','codex'].includes(k):!['budget','bundle','revision'].includes(k)||k===s.engine)),s.engine,isLocal||isRevision?'disabled':'')}</div>`}
 ${mediaUI?.controls||''}
 ${blenderControls(s)}
 ${ai?`<div class="field"><label for="model">Model</label><div class="modelBox"><input id="model" spellcheck="false" maxlength="160" placeholder="${isApi?'Choose model ID':'Codex default'}" value="${esc(s.model)}">${ib('pickModel','Choose a model','chev','ghost')}</div></div>${isRevision&&!other?select('effort','Reasoning effort',efforts,s.effort):''}`:''}
 ${isImage?`<div class="row"><div class="fill">${select('imageModel','Image model',{...imageModels,...Object.fromEntries([...db.models,s.model].filter(m=>m?.startsWith('gpt-image-')&&!Object.hasOwn(imageModels,m)).map(m=>[m,m]))},s.model)}</div>${btn('connections',db.provider==='openai'&&db.api?'OpenAI key set':'Connect OpenAI','key','ghost')}</div>`:''}
 ${isTool&&!s.media?`<div class="row"><div class="fill">${select('direct',s.requires|| (isVideo?'Video service or local renderer':'Connected tool'),{'':'Choose a tool',...Object.fromEntries(sortedTools.map(t=>[t.id,t.name+(role&&t.templateKey===role.key?' · '+role.label:'')]))},s.tools[0]||'')}</div>${btn('inlineTool','Add tool','plus','ghost')}</div>`:''}
 ${canUseCodex?`<div class="adapterOption">${btn('switch3d','Use Codex','code','ghost')}<span>Requires a working ${esc(role.requires)} integration.</span></div>`:''}
 ${s.media?'':isRevision?'<p class="hint">Enter feedback during a run to request a revision. A blank reply accepts the current draft.</p>':isLocal?`<p class="hint">${s.engine==='budget'?'Review usage against your rates and thresholds at this checkpoint. Other paths may continue.':'Packages earlier files and selected outputs as a ZIP in Final.'}</p>`:isHuman?'<p class="hint">Runs will pause for a response from you. That reply goes to the next connected agents.</p>':`<details class="extraSetup" ${optionsOpen?'open':''}>
 <summary>${s.blender&&!other?'Reasoning and review':ai&&!other?'Reasoning, review and search':'Review options'}${s.web||s.pause||s.effort?'<span class="setDot" aria-label="Custom options enabled"></span>':''}</summary>
 ${ai&&!other?select('effort','Reasoning effort',efforts,s.effort):''}
 <div class="options">${check('pause','Review before running',s.pause)}${!s.blender&&ai&&(!other||s.web)?check('web',other?'Web search · requires OpenAI':'Web search',s.web):''}</div></details>`}
 ${usesProvider(s)&&providerIssue(s,db.provider)?`<p class="hint">${esc(providerIssue(s,db.provider))} ${btn('connections','Connections','','sm ghost')}</p>`:''}
 ${s.requires==='MCP'?'<p class="hint">Enable Codex configuration in Tools to connect your MCP servers.</p>':''}
 ${!s.blender&&s.engine==='codex'&&s.requires&&s.requires!=='MCP'?`<p class="hint">Check that Codex can reach ${esc(s.requires)}. Review permissions under Tools.</p>`:''}
 ${!s.blender&&s.engine==='codex'&&s.preset&&!s.write?'<p class="hint">To create files in the agent folder, enable edits in Tools.</p>':''}`;
 const routing=`<div class="incoming"><div class="split"><b>Incoming links</b>${btn('editParents','Edit links','edit','ghost')}</div>
 <div class="chips">${s.parents.length?s.parents.map(k=>btn('parentChip',labelById(k),'','chip',`data-id="${k}"`)).join(''):'<span class="hint">Start agent · no incoming links</span>'}</div></div>
 ${s.parents.length?select('join','When incoming paths finish',joins,s.join):''}
 <div class="grid">${select('when','Run this agent',conditions,s.when)}${select('source','Receive output from',sources,s.source)}</div>
 ${['contains','excludes'].includes(s.when)?input('match','Text to match in input',s.match,'Case-insensitive','maxlength="512"'):''}
 ${['follow','ready'].includes(s.when)?'<p class="hint">This rule checks follow-up flags on the selected outputs. Humans can set the flag in Runs.</p>':''}
 ${s.source==='pick'?`<div class="stack"><b>Include outputs from</b>${up.map(a=>check('',numbered(a),s.inputs.includes(a.id),`data-previous="${a.id}"`)).join('')||'Connect an earlier agent first.'}${s.inputs.some(x=>!up.some(a=>a.id===x))?`<div class="red">Some inputs are unavailable. ${btn('clearInputs','Clear selection','','sm')}</div>`:''}</div>`:''}`;
 const tools=s.media?mediaUI.help:s.blender?blenderTools(s):isLocal?`<p class="hint">${s.engine==='budget'?'Uses completed steps and your manually entered rates. This cannot enforce an account spending cap.':'Files stay in this run’s folder. Check the incoming links and selected outputs under Routing.'}</p>`:isRevision?`${input('maxTokens','Output token limit per API response',s.maxTokens,'','type="number" min="128" max="128000"')}<p class="hint">Each requested revision calls the selected provider and may incur charges. You can accept the draft without requesting one.</p>`:other?`${input('maxTokens','Output token limit per API response',s.maxTokens,'','type="number" min="128" max="128000"')}
 <p class="hint">${esc(providerName(s.modelProvider))} accepts text in Relay. Add a separate Connected tool step for services or local programs. Attaching tools directly to an API agent requires OpenAI.</p>
 ${s.tools.length?btn('detachTools','Clear attached tools','','sm'):''}`:ai?isApi?`${input('maxTokens','Output token limit per API response',s.maxTokens,'','type="number" min="128" max="128000"')}
 <p class="hint">Includes reasoning and visible text. The limit resets per response. Higher limits can increase usage.</p>
 <div class="split"><b>Available tools</b><div class="row gap4">${btn('inlineApiTool','Add tool','plus','ghost')}${ib('connections','Manage tools','connections','ghost')}</div></div>
 <div class="options">${toolSet||'<p class="hint">Add a connection to make it available to this agent.</p>'}</div><p class="hint">Each custom call waits for approval. Enabled web searches can run automatically.</p>
 ${s.tools.some(x=>!db.tools.some(t=>t.id===x))?btn('clearTools','Clear missing tools','','sm'):''}`:
 `${directHelp(s,viewCtx)}${check('write','Allow edits in the agent’s run folder',s.write)}
 ${check('config','Load my Codex configuration and MCP servers',s.config)}
 <p class="hint">Codex can read files and run permitted commands. Configured servers and hooks can act outside the shell sandbox without Relay approval.</p>`:
 isHuman?'<p class="hint">No model or external tool is invoked for this agent.</p>':
 isImage?`<p class="hint">Generates one PNG using your OpenAI API key. Image usage is billed separately. The prompt, goal, reference text and handoff must fit in 32,000 characters together. The file appears in Final.</p>${btn('connections','Connections','key','sm')}`:
 `${btn('connections','Manage tools','connections','sm')}
 ${s.shareFiles||db.tools.some(t=>t.id===s.tools[0]&&t.type==='exe')?`${check('shareFiles','Pass earlier file paths to this program',s.shareFiles)}<p class="hint">Adds a JSON list of eligible local files from the selected inputs. Review the paths before approving the call. The program runs with your Windows permissions.</p>`:''}
 <p class="hint">Review every tool request in Runs before it is sent. ${isVideo?'Choose a tool that accepts the input and returns a playable video, a link, or a file in its working folder. Job IDs require follow-up with the provider.':''}</p>`;
 slot.innerHTML=`<div class="split inspectTop"><div class="row fill"><span class="num">${String(idx+1).padStart(2,'0')}</span><h2 id="agentTitle">${esc(s.name||'Unnamed agent')}</h2><span class="engineTag">${esc(engineText(s))}</span></div>
 <div class="row gap4">${btn('lib-from-step','Save as agent','bookmark','ghost','title="Save this step to My custom agents"')}<details class="agentMenu"><summary aria-label="Agent actions" title="Agent actions">${icon('more')}</summary><div>${btn('duplicate','Duplicate','copy','ghost')}${btn('remove','Remove agent','delete','red ghost')}</div></details>${ib('fold',folded?'Show editor':'Minimize editor',folded?'up':'chev','ghost')}</div></div>
 <div class="editLayout">
 <div class="setColumn"><div class="tabs">${[['setup','Setup'],...(s.fields?.length?[['parameters','Settings']]:[]),['routing','Routing'],['tools','Tools']].map(([key,label])=>btn('tab',label,'',tab===key?'current':'',`data-key="${key}" aria-pressed="${key===tab}"`)).join('')}</div>
 <div class="setBody">${tab==='setup'?config:tab==='parameters'?assistant.lib.parameters(s):tab==='routing'?routing:tools}</div></div>
 <div class="instructionBox"><div class="fieldtop"><label for="instructions">${mediaUI?.title|| (s.blender?'Blender scene instructions':isLocal?'Checkpoint notes':isVideo?'Video tool input':isTool?'Tool input':isImage?'Image prompt':isHuman?'Request for the reviewer':'Agent instructions')}</label><div class="row gap4">
 ${btn('restore','Restore','refresh','ghost',`title="Restore the instructions from the start of this session" ${drafts.get(s.id)===s.instructions?'disabled':''}`)}
 ${ib('load','Load instructions from a file','load','ghost')}${ib('expand','Expand editor','expand','ghost')}</div></div>
 <textarea id="instructions" maxlength="64000" placeholder="${isTool?'Use {{goal}}, {{last}}, {{context}}, {{files}} or {{note}} to insert values.':isHuman?'What should the reviewer decide or contribute?':'Describe what this agent should do and what it should pass to the next agent.'}">${esc(s.instructions)}</textarea>
 <div class="split"><span class="counts" id="count">${fnum(s.instructions.length)} / 64,000</span><span class="counts">${mediaUI?.foot|| (isTool?(db.tools.find(t=>t.id===s.tools[0])?.type==='JSON'?'Raw JSON · put {{goal}} or {{context}} inside quoted values.':'Use {{goal}}, {{last}}, {{context}}, {{settings}}, {{files}} or {{note}}.'):isImage?'One PNG · API billing · 32,000 characters including context':'Keep passwords and keys out of this field.')}</span></div></div></div>`;
 slot.querySelector('.setBody').scrollTop=scroll;$('#instructions').scrollTop=scrollText;
}


const docs={
 cli:'https://developers.openai.com/codex/cli/',mcp:'https://developers.openai.com/codex/mcp/',
 key:'https://platform.openai.com/api-keys',prices:'https://openai.com/api/pricing/',models:'https://developers.openai.com/codex/models/'
};
let focusSoftware=false;
function connections(){
 main.innerHTML=`<div class="heading"><h1>Connections</h1></div>
 ${localSoftware(providerCtx())}
 ${videoAccounts(providerCtx())}
 ${providerPanel(providerCtx())}
 <div class="connects">
 <section class="panel pad col"><div class="row"><span class="symbol">${icon('code')}</span><h2 class="fill">Codex CLI</h2>${codex?tag(codex.signedIn?'Signed in':codex.installed?'Sign in needed':'Not found',codex.signedIn?'':'gold'):tag('Not checked','grey')}</div>
 <p class="sub">Use your ChatGPT account through the official Codex CLI. If Codex uses an API key, API charges apply.</p>
 ${codex?`<div class="note ${codex.signedIn?'':'amber'}">${esc(codex.detail)} ${esc(codex.version)}</div>`:''}
 ${!codex?.installed?`<details class="connectionHelp" ${codex?'open':''}><summary>Install Codex CLI</summary><div class="row note"><code class="fill">npm install -g @openai/codex@latest</code>${ib('copyInstall','Copy installation command','copy','ghost')}</div></details>`:''}
 <div class="row wrap actions">${btn('checkCodex','Check connection','refresh',codex?.installed?'':'primary')}${btn('login','Sign in with ChatGPT','arrow',codex?.installed?'primary':'',codex?.signedIn?'disabled':'')}</div>
 <p class="hint">${ext(docs.cli,'Setup guide')} · ${ext(docs.mcp,'Connect MCP servers')} · ${ext(docs.models,'Model choices')}</p>
 </section>
 <section class="panel pad col"><div class="split wrap"><h2>Connected tools</h2>${btn('tool','Add tool','plus','primary')}</div>
 <p class="sub">Start from an agent template, then choose your own service or Windows adapter. Each call waits for approval.</p>
 ${db.tools.length?db.tools.map(t=>`<div class="entry"><span class="symbol">${icon(t.type==='exe'?'code':'globe')}</span><div class="fill"><b>${esc(t.name)}</b><div class="sub">${esc(t.type==='exe'?t.file:t.type+' · '+new URL(t.url).host)} ${t.auth&&t.auth!=='none'?t.hasKey?' · Credential set':' · Credential needed':''}</div></div>${btn('tool','Edit','edit','sm',`data-id="${t.id}"`)}${ib('deleteTool','Remove tool','delete','red',`data-id="${t.id}"`)}</div>`).join(''):'<details class="connectionHelp"><summary>Using a Codex plugin?</summary><p class="sub">Configure it in Codex. In the agent’s Tools tab, enable your Codex configuration only where needed.</p></details>'}</section></div>`;
 mountSoftware(providerCtx(),focusSoftware).catch(report);
 focusSoftware=false;
}
let afterTool=null,toolSuggestion=null;
function roleForStep(s){
 return assistant.lib.byKey(s.preset)||assistant.lib.byKey(s.engine==='video'?'video':s.engine==='image'?'image':'tool');
}
function roleList(selected){
 const groups=new Map();
 for(const role of allToolRoles(db.library.custom)){
  if(!groups.has(role.category))groups.set(role.category,[]);
  groups.get(role.category).push(role);
 }
 return `<div class="field"><label for="toolPreset">Agent template</label><select id="toolPreset">
  <option value="" ${!selected?'selected':''}>Blank tool</option>
  ${[...groups].map(([label,roles])=>`<optgroup label="${esc(label)}">${roles.map(s=>`<option value="${esc(s.key)}" ${s.key===selected?'selected':''}>${esc(s.label)}</option>`).join('')}</optgroup>`).join('')}
 </select></div>`;
}
function toolForm(t={},onSaved=null,source=null,submit='Save tool'){
 afterTool=onSaved;
 editingTool=t;
 const role=t.id?identifyRole(t,db.library.custom):source||roleForStep(agent());
 const seed=toolSuggestion=toolSeed(role,db.tools.filter(r=>r.id!==t.id));
 const name=t.name||seed.name;
 const description=t.description?.trim()?t.description:seed.description;
 const extra=(t.id||source)&&role?`<div class="toolBased">${icon(role.icon||'library')}<b>${esc(role.label)}</b><span>Tool template</span></div>`:roleList(seed.templateKey);
 pop(t.id?'Edit tool':'Add tool',`
 ${extra}
 <div class="grid">${input('toolName','Tool name',name,'Letters, digits, _ or -','maxlength="48"')}${select('type','Connection',{'GET':'GET · query parameter',POST:'POST · named JSON field',JSON:'POST · raw JSON',exe:'Local Windows adapter'},t.type||seed.type)}</div>
 <div class="field"><div class="fieldtop"><label for="description">Description for the agent</label>${btn('useSuggestion','Use suggestion','refresh','ghost','hidden')}</div>
 <textarea id="description" rows="4" maxlength="1000" placeholder="Describe the action, required input and expected output.">${esc(description)}</textarea></div>
 <div class="toolGuide" id="roleGuide" hidden></div>
 <div id="apiFields" class="col">${input('url','Endpoint URL',t.url,'https://','maxlength="2048"')}
 <div class="grid"><div id="paramBox">${input('param','Parameter name',t.param||seed.param,'input')}</div>${select('auth','Authentication',{none:'No authentication',bearer:'Bearer token','x-api-key':'X-API-Key header'},t.auth||'none')}</div>
 <div id="authFields" class="stack">${input('secret','Session credential','',t.hasKey?'Leave blank to keep the current credential':'Paste credential','type="password" autocomplete="off"')}${t.hasKey?check('clearSecret','Forget the current credential',false):''}</div>
 <p class="hint" id="toolHelp"></p>
 <details class="toolNotes"><summary>Connection and privacy</summary><p>Only localhost can use HTTP. Keep secrets out of the URL and description. Changing the endpoint or authentication clears the saved session credential.</p></details></div>
 <div id="exeFields" class="col">${input('exe','Full path to a trusted .exe',t.file,'C:\\…\\adapter.exe')}
 <details class="toolNotes" ${t.args?.length?'open':''}><summary>Fixed arguments</summary>${input('args','Arguments as a JSON array',JSON.stringify(t.args||[]),'[]','spellcheck="false"')}<p>Arguments are saved on this computer. Leave passwords and keys out.</p></details>
 <div class="note amber">The adapter reads UTF-8 text through standard input and returns text through standard output. It runs with your Windows permissions. Never use a command shell or pass untrusted code to an interpreter.</div></div>`,cancel()+btn('saveTool',submit,'','primary'));
 modal.classList.add('toolDialog');
 toolFields();
}
function updateSuggestion(){
 const next=toolSeed(assistant.lib.byKey($('#toolPreset').value),db.tools);
 const draft=updateDraft({name:$('#toolName').value,description:$('#description').value,type:$('#type').value,param:$('#param').value,
  hasDestination:!!($('#url').value||$('#exe').value||$('#secret').value||$('#auth').value!=='none'||$('#args').value!=='[]')},toolSuggestion,next);
 $('#toolName').value=draft.name;$('#type').value=draft.type;
 $('#description').value=draft.description;$('#param').value=draft.param;
 toolSuggestion=next;toolFields();
}
function showSuggestion(){
 const button=modal.querySelector('[data-act=useSuggestion]');
 if(button)button.hidden=!toolSuggestion.description||$('#description').value===toolSuggestion.description;
}
function toolFields(){
 const type=$('#type').value;
 $('#apiFields').hidden=type==='exe';$('#exeFields').hidden=type!=='exe';
 $('#paramBox').hidden=type==='JSON';$('#authFields').hidden=$('#auth').value==='none';
 $('#toolHelp').textContent=type==='JSON'?'Specify the exact JSON format in the description. Review the request body in your workflow step.':type==='GET'?'Use a short, non-sensitive query. The text is sent in the URL.':'The input is sent as text inside the named JSON field.';
 const guide=$('#roleGuide');
 guide.textContent=roleGuidance(assistant.lib.byKey(toolSuggestion.templateKey),type);guide.hidden=!guide.textContent;
 showSuggestion();
}
async function saveTool(){
 await flush();
 const type=$('#type').value;
 let args=[];if(type==='exe')try{args=JSON.parse($('#args').value||'[]')}catch{throw Error('Use a JSON array of quoted strings for arguments.')}
 const tool={id:editingTool.id,templateKey:toolSuggestion.templateKey,type,name:$('#toolName').value,description:$('#description').value,url:$('#url').value,param:$('#param').value,auth:$('#auth').value,file:$('#exe').value,args};
 Object.assign(db,await rpc('tool',{tool,secret:type!=='exe'?$('#secret').value:'',clear:$('#clearSecret')?.checked}));
 const callback=afterTool;afterTool=null;
 if(callback)return callback(db.tools.at(-1));
 modal.close();connections();notice('Tool saved.');
}
function bindTool(key){
 const s=agent(),previous=db.tools.find(t=>t.id===s.tools[0]),tool=db.tools.find(t=>t.id===key);
 checkpoint();s.tools=tool?[key]:[];s.shareFiles=false;
 const standard=presetFields(s.engine,'codex',previous).instructions;
 if(s.instructions===standard)s.instructions=presetFields(s.engine,'codex',tool).instructions;
 else if(!previous&&tool?.type==='JSON'&&configureJSON(s))notice('Review the JSON template and field names required by your provider.');
 dirty();rail();editor();
}
function modelDialog(){
 const isApi=['api','revision'].includes(agent().engine);
 modelsMode=isApi&&db.models.length?'catalog':'suggestions';
 pop('Choose a model',`<p>${modelsMode==='catalog'?'From your API project. Some models may not support text responses or the selected tools.':isApi?'Enter an exact model ID or load the selected provider’s model list in Connections.':'Choose an ID supported by your Codex account, or leave it at the CLI default. Availability depends on your plan and CLI version.'}</p>
 ${input('filter','Search or enter an exact model ID','','Filter models','spellcheck="false" maxlength="160"')}
 <div id="models" class="stack choiceList"></div>`,
 btn('connections','Connections','connections','ghost')+btn('useModel','Use entered ID','','primary'));
 modelList();$('#filter').focus();
}
function modelList(){
 const q=$('#filter').value.toLowerCase(),items=modelsMode==='catalog'?db.models:isTextAPI(agent())&&effective(agent()).modelProvider!=='openai'?[...new Set([effective(agent()).model,db.providerModel].filter(Boolean))]:hints;
 $('#models').innerHTML=(!q&&agent().engine==='codex'?btn('model','Codex default','','entry','data-name=""'):'')+
 items.filter(m=>m.toLowerCase().includes(q)).slice(0,200).map(m=>btn('model',m,'',`entry ${effective(agent()).model===m?'chosen':''}`,`data-name="${esc(m)}"`)).join('');
}
function library(){
 pop('Workflows',`<div class="row wrap">${btn('new','New workflow','plus','primary')}${btn('import','Import JSON','load')}</div><div class="stack choiceList">${db.designs.map(d=>`<button class="entry ${d===w?'chosen':''}" data-act="switch" data-id="${d.id}"><span class="symbol">${icon('builder')}</span><span class="fill"><b>${esc(d.title||'Untitled workflow')}</b><span class="sub">${d.steps.length} agent${d.steps.length===1?'':'s'}</span></span>${icon(d===w?'check':'next')}</button>`).join('')}</div>`);
}
function more(){
 pop('Workflow options',`<div class="stack listButtons">
 ${btn('plan','Generate workflow','spark')}
 ${btn('root','New independent start','plus')}${btn('clone','Duplicate workflow','copy')}${btn('import','Import workflow JSON','load')}${btn('export','Export workflow JSON','download')}${btn('brief','Export instructions as Markdown','text')}${btn('deleteDesign','Delete this workflow','delete','red')}</div><p>Exports include your goal and instructions. They exclude attached text, connection details and keys. Review instructions before sharing.</p>`);
}
function choose(next,add=false){
 if(add&&emptyDesign===w.id&&firstBlank()){db.designs[0]=next}
 else if(add){if(db.designs.length>=100)throw Error('The library holds 100 designs. Remove one first.');db.designs.push(next)}
 home=false;emptyDesign='';if(add||next.goal===homeText.trim())homeText='';
 w=next;idx=Math.max(0,w.steps.findIndex(s=>s.id===selectedByDesign.get(w.id)));tab='setup';folded=false;
 if(window.innerWidth<=800)sideHidden=true;
 dirty();navigate('builder');
 if(add&&/^Untitled workflow( \d+)?$/.test(w.title))$('#title').select();
}
function pickFiles(mode){
 const f=$('#upload');f.value='';f.multiple=mode==='attach';
 f.accept=mode==='import'?'.json':'.txt,.md,.csv,.tsv,.json,.xml,.log,.yaml,.yml,.js,.py,.html,.css';
 f.onchange=async()=>{
  try{
   if(!f.files.length)return;
   const read=async file=>{
    if(file.size>(mode==='import'?15000000:850000))throw Error('File is too large.');
    const text=new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer());
    if(text.includes('\0'))throw Error('Use UTF-8 plain text.');
    return {name:file.name,text};
   };
   if(mode==='attach'){
    const next=[...refs(),...await Promise.all([...f.files].map(read))];
    if(next.map(f=>f.name+f.text).join('').length+next.length*13>200000)throw Error('Attach up to 200,000 characters in total.');
    files.set(w.id,next);builder();notice('Attached for this session. Text is shared with every model step.');
   }else{
    const {text}=await read(f.files[0]);
    if(mode==='import'){
     const next=workflow(JSON.parse(text),true);
     remap(next);
     choose(next,true);
     notice('Imported. Check all instructions. Tool links, write access and personal Codex configuration were reset.');
    }else{
     if(text.length>64000)throw Error('Instructions can contain up to 64,000 characters.');
     pop('Load instructions',`<p>Replace this agent’s instructions with the following text?</p><textarea class="large" id="large" maxlength="64000">${esc(text)}</textarea>`,cancel()+btn('applyText','Use instructions','','primary'),true);
    }
   }
  }catch(e){report(e)}
 };
 f.click();
}
function brief(){
 const rows=routedDesign(w,db).steps.map((s,i)=>`## ${i+1}. ${s.name}\n\n- Run with ${engineText(s)}${['api','codex','image','revision'].includes(s.engine)?' / '+(s.model||'default')+' / '+efforts[s.effort]:''}\n- Schedule ${parentNames(s)}\n- Join rule ${joins[s.join]}\n- Condition ${conditions[s.when]}${['contains','excludes'].includes(s.when)?' “'+s.match+'”':''}\n- Inputs ${s.source==='pick'?w.steps.filter(x=>s.inputs.includes(x.id)).map(x=>x.name).join(', '):sources[s.source]}\n- Review first ${s.pause?'yes':'no'}\n- Web search ${s.web?'on':'off'}\n\n${s.directApp?directInstructions(s.directApp)+'\n\n':''}${s.instructions}\n\n${fieldSummary(s)}`);
 return '# '+(w.title||'Untitled workflow')+'\n\n'+w.goal+'\n\n'+rows.join('\n\n')+'\n';
}


function commitGraph(steps,focus,section='setup'){
 const sorted=ordered(steps); // Validate before touching the design or its history.
 checkpoint();
 w.steps=sorted;
 if(modal.open)modal.close();
 tab=section;dirty();sideList();canvas.cancel();selectAgent(focus,'structure');
}
function newAgent(parents,extra={},steps=w.steps){
 let i=steps.length+1;
 while(steps.some(s=>s.name==='Agent '+i))i++;
 return normalizeStep({name:'Agent '+i,parents,...(extra.engine?{}:defaultAgent()),...extra},i-1);
}
function addStep(copy=false,root=false){
 const s=agent();
 const next=copy?normalizeStep({...structuredClone(s),id:id(),name:s.name.slice(0,93)+' copy',x:null,y:null}):newAgent(root?[]:[s.id]);
 commitGraph([...w.steps,next],next.id);
 $('#name').select();
}
function branchDialog(){
 pop('Branch from '+(agent().name||'this agent'),`
 <p>Two new agents will receive this agent’s output. Existing connections stay in place.</p>
 ${select('branchKind','Choose a rule',{both:'Run both paths in parallel',flag:'Split by follow-up status',text:'Split by text in the output'},'both')}
 <div id="branchFields" class="stack"></div>
 <div class="grid">${input('leftName','First agent','',`Agent ${w.steps.length+1}`,'maxlength="100"')}${input('rightName','Second agent','',`Agent ${w.steps.length+2}`,'maxlength="100"')}</div>
 ${check('autoJoin','Add a joining agent after these paths',false)}
 <p class="hint">You can continue either path with Add agent or combine paths later with Join.</p>`,cancel()+btn('branchCreate','Create branches','branch','primary'));
 branchFields();
}
function branchFields(){
 const kind=$('#branchKind').value;
 $('#branchFields').innerHTML=kind==='text'?input('testText','Text to look for','','Enter text','maxlength="512"')+'<p class="note">The first path runs on a match. The second runs otherwise. Matching ignores case.</p>':kind==='flag'?'<p class="note">The first path runs when follow-up is requested. The second runs when no follow-up is needed.</p>':'<p class="note">Both agents can start as soon as the selected agent finishes.</p>';
}
function branchCreate(){
 const kind=$('#branchKind').value,match=$('#testText')?.value.trim()||'';
 if(kind==='text'&&!match)throw Error('Enter text for the branch rule.');
 const paths={both:['always','always'],flag:['follow','ready'],text:['contains','excludes']}[kind];
 const next=[...w.steps];
 const kids=paths.map((when,i)=>{
  const child=newAgent([agent().id],{when,match},next);
  child.name=$(i?'#rightName':'#leftName').value.trim()||child.name;
  next.push(child);return child;
 });
 if($('#autoJoin').checked)next.push(newAgent(kids.map(x=>x.id),{join:kind==='both'?'all':'any'},next));
 commitGraph(next,kids[0].id);
}
let joinPreset=null;
function parentsDialog(edit=false,preset=null){
 joinPreset=preset;
 const target=agent();
 const leaves=w.steps.filter(a=>!w.steps.some(s=>s.parents.includes(a.id)));
 const pool=edit?w.steps.filter((s,i)=>s!==target&&!available(w,i).includes(target)):w.steps;
 if(!edit&&pool.length<2)throw Error('Create two paths before joining them.');
 const checked=edit?target.parents:leaves.map(s=>s.id);
 pop(edit?'Edit incoming links':'Join paths',`<p>${edit?'Choose the agents that must finish before this agent. Clear all links to make it an independent start.':'Select at least two agents. The new agent waits for all selected paths to finish or skip.'}</p>
 <div class="stack choiceList">${pool.map(a=>check('',numbered(a),checked.includes(a.id),`data-incoming="${a.id}"`)).join('')||'<p class="hint">No eligible agents. Linking a descendant back to this agent would create a loop.</p>'}</div>
 ${!edit?input('joinName','New agent name',preset?.name||'',`Agent ${w.steps.length+1}`,'maxlength="100"'):''}
 ${select('joinMode','Run when',joins,edit?target.join:'any')}
 <p class="hint">Choose “At least one” for alternative paths or “Every” when all results are required. The third option also runs after all paths skip.</p>`,
 cancel()+btn(edit?'applyParents':'joinCreate',edit?'Save links':'Create join','join','primary'));
}
function setParents(edit){
 const parents=[...modal.querySelectorAll('[data-incoming]:checked')].map(e=>e.dataset.incoming),join=$('#joinMode').value;
 if(!edit&&parents.length<2)throw Error('Choose at least two agents to join.');
 if(edit){
  const key=agent().id;
  commitGraph(w.steps.map(s=>s.id===key?{...s,parents,join}:s),key,'routing');
 }else{
  const fresh=newAgent(parents,{...joinPreset,join});
  fresh.name=$('#joinName').value.trim()||fresh.name;
  commitGraph([...w.steps,fresh],fresh.id);if(fresh.preset)assistant.lib.remember([fresh.preset]);
 }
}
function connectAgents(from,to){
 try{
  if(w.steps.find(s=>s.id===to).parents.includes(from))return edgeDialog(from,to);
  commitGraph(w.steps.map(s=>s.id===to?{...s,parents:[...s.parents,from]}:s),to,'routing');
 }catch(e){report(e)}
}
function edgeDialog(from,to){
 edgeChoice={from,to};
 const s=w.steps.find(x=>x.id===to);
 pop('Edit connection',`<div class="note stack"><b>${esc(labelById(from))}</b><span>${icon('arrow')} ${esc(labelById(to))}</span></div>
 <p>Insert an agent between these steps, or remove just this link. ${s.parents.length===1?'Removing it turns the destination into an independent starting point.':''}</p>`,
 btn('unlink','Remove link','delete','red')+btn('insert','Insert agent','plus','primary'));
}
function editWire(insert){
 const {from,to}=edgeChoice,mid=insert?newAgent([from]):null;
 const next=w.steps.map(s=>s.id===to?{...s,parents:s.parents.flatMap(x=>x===from?mid?[mid.id]:[]:[x])}:s);
 if(mid)next.push(mid);
 commitGraph(next,mid?.id||to,mid?'setup':'routing');
}
function confirmRemove(){
 const s=agent(),children=w.steps.filter(a=>a.parents.includes(s.id));
 const bypass=children.length&&s.parents.length;
 pop('Remove agent?',`<p>Remove ${esc(numbered(s))} and its instructions?</p>
 ${bypass?check('bypass','Reconnect its incoming paths to the next agents',true):''}
 ${children.length?`<p class="note amber">Review the routing of ${esc(children.map(numbered).join(', '))}. Agents without incoming links become independent starting points.</p>`:''}`,cancel()+btn('removed','Remove agent','delete','warning'));
}
function remove(){
 const old=agent(),parents=$('#bypass')?.checked?old.parents:[];
 const next=w.steps.filter(s=>s!==old).map(s=>({...s,parents:[...new Set(s.parents.flatMap(x=>x===old.id?parents:[x]))],inputs:s.inputs.filter(x=>x!==old.id)}));
 if(!next.length)next.push(normalizeStep());
 commitGraph(next,next[Math.min(idx,next.length-1)].id);
}
function arrange(){
 checkpoint();
 for(const s of w.steps){s.x=null;s.y=null}
 dirty();rail('fit');
}
function graphAction(a,button){
 switch(a){
  case 'collapseSide':sideHidden=!sideHidden;main.classList.toggle('sideHidden',sideHidden);return;
  case 'fold':return toggleEditor();
  case 'tab':tab=button.dataset.key;return editor();
  case 'add':return addStep();
  case 'root':return addStep(false,true);
  case 'branch':return branchDialog();
  case 'branchCreate':return branchCreate();
  case 'join':return parentsDialog();
  case 'editParents':return parentsDialog(true);
  case 'applyParents':return setParents(true);
  case 'parentChip':return edgeDialog(button.dataset.id,agent().id);
  case 'joinCreate':return setParents(false);
  case 'linkMode':return canvas.link(agent().id);
  case 'cancelLink':return canvas.cancel();
  case 'unlink':return editWire(false);
  case 'insert':return editWire(true);
  case 'arrange':return arrange();
  case 'zoomIn':return canvas.zoom(1.2);
  case 'zoomOut':return canvas.zoom(1/1.2);
  case 'zoomReset':return canvas.resetZoom();
  case 'fit':return canvas.fit();
  case 'undo':case 'redo':return rewind(a);
  case 'duplicate':return addStep(true);
  case 'remove':return confirmRemove();
  case 'removed':return remove();
 }
}


// Display metadata for this distribution. It never enters a workflow or an API request.
const edition=Object.freeze({
 version:'4.4',creator:'Alexander Jansma, MSc',license:'RS-2026-0001'
});
function about(){
 pop('About Relay Studio',`
 <div class="editionBanner">
  <img src="/icon.svg" width="48" height="48" alt="">
  <div><strong>Relay Studio</strong><span>Version ${esc(edition.version)} · Windows x64</span></div>
  ${tag('Personal copy')}
 </div>
 <div class="editionAuthor">
  <span class="editionLabel">Created by</span>
  <strong>${esc(edition.creator)}</strong>
  <p>Biomedical Sciences · Leiden University<br>Specialisation in Science-Based Business</p>
 </div>
 <div class="editionLicense">
  <div class="split wrap">
   <div><span class="editionLabel">License number</span><code id="licenseNumber">${esc(edition.license)}</code></div>
   ${btn('copyLicense','Copy','copy','sm','aria-label="Copy license number"')}
  </div>
  <p role="status" id="licenseStatus">Local reference for this copy. No activation required.</p>
 </div>`,
 btn('help','Back to help','','ghost')+btn('close','Done','','primary'));
 modal.querySelector('[data-act="close"].primary').focus({preventScroll:true});
}
async function copyLicense(){
 const status=$('#licenseStatus');
 try{
  await navigator.clipboard.writeText(edition.license);
  status.textContent='License number copied.';
 }catch{
  if(!status.isConnected)return;
  const range=document.createRange(),selection=window.getSelection();
  range.selectNodeContents($('#licenseNumber'));
  selection.removeAllRanges();selection.addRange(range);
  status.textContent='Press Ctrl + C to copy the selected number.';
 }
}
function help(){
 pop('Help and settings',`
 <div class="split wrap"><div class="row"><img src="/icon.svg" width="32" height="32" alt=""><b>Relay Studio ${esc(edition.version)}</b></div>${btn('about','About','info','sm')}</div>
 <p>Choose Relay Studio at the top left to return to the start screen. Type your task and choose Plan workflow, or start with a blank canvas.</p>
 <div class="stack"><h3>Agent library</h3><p>Search in the sidebar or press Ctrl + K to browse the full library. Choose Browse by topic, open a category, click a role to add it and open Settings to tune that agent. Use the star to pin a favorite. Save as agent copies the selected step into your own library.</p></div>
 <div class="stack"><h3>Generate and edit video</h3><p>Start ComfyUI locally and test it in Connections. Add Generate video, choose an engine and open Settings. To use your own files, choose Add media files. Use Video editor to connect FFmpeg to earlier clips. For optional cloud services, expand Video APIs in Connections.</p></div>
 <div class="stack"><h3>Connect Blender</h3><p>In Connections → Local software, choose the installed program and test it. Add Blender specialist or select Use local Blender in an older agent. Review the generated Python in Runs. Each approved job opens a separate background process.</p>${btn('goSoftware','Local software','cube','sm')}</div>
 <div class="stack"><h3>Drag and connect</h3><p>Drag a role from the sidebar onto a blank card to fill it or onto a configured card to add the next step. Drop it on a line to insert it between agents. Tool steps can stay unconnected while you design. Use Setup → Add tool to review the suggested name, description and connection type. Supply a compatible service or adapter before running.</p></div>
 <div class="stack"><h3>Start with a description</h3><p>Choose Generate workflow. Use Codex or your selected API provider for AI planning, or Local rules for an offline draft. Review each step, then select Edit in builder. Run workflow opens a separate review.</p><p>Selections from the library fill an unused agent or add a new step after your selection. Choose the same parent again to create a parallel path. Images use a separate API key. For video, link a service or local renderer.</p></div>
 <div class="stack"><h3>Build a workflow</h3><p>Click the title to rename it. Set the shared goal, add agents and give each its own instructions. Attach UTF-8 text for this session. Switch designs in the sidebar. Drag cards to arrange them, drag the dotted background to pan, and use Ctrl + scroll to zoom.</p></div>
 <div class="stack"><h3>Connect a model or work manually</h3><p>In Connections, check one provider for API agents, save its key and choose a text model. Uncheck it to turn API access off. Codex uses its own sign-in. Choose Human input to collect a decision without calling a model. Use Connected tool for an approved API or local program.</p></div>
 <div class="stack"><h3>Control the handoff</h3><p>Add agent continues the selected path. Branch creates two paths. Join waits for the selected paths. Use Connect or drag the small + to a destination. Click an arrow to insert an agent or remove the link. Routing controls conditions, incoming links and shared outputs. Drag the divider to resize the bottom editor.</p></div>
 <div class="note">Designs, tool settings and run history are stored as plain text in <span class="break">${esc(db.data)}</span>. Do not enter secrets in saved fields. Quit to clear session keys. Closing the window alone may leave the local service running for 30 minutes after the last contact or the end of an active run.</div>`,
 btn('folder','Data folder','folder')+btn('connections','Connections','connections')+btn('quit','Quit app','','red',active?'disabled':''));
 modal.querySelector('[data-act="about"]').focus({preventScroll:true});
}


const statusText={running:'Running',done:'Completed',stopped:'Stopped',failed:'Failed',interrupted:'Interrupted',skipped:'Skipped',waiting:'Waiting',queued:'Queued'};
function badge(s){return tag(statusText[s]||s,({done:'',running:'blue',waiting:'gold',failed:'red',interrupted:'gold'})[s]??'grey')}
const finished=r=>r.results.filter(x=>x.status==='done');
function duration(r){const secs=Math.floor(((r.ended||Date.now())-r.started)/1000);return secs<60?secs+'s':Math.floor(secs/60)+'m '+secs%60+'s'}
function review(){
 w.steps.forEach(s=>s.model=s.model.trim());
 if(!w.goal.trim()){$('#goal').focus();throw Error('Enter a workflow goal.')}
 const design=routedDesign(w,db),blockers=[];
 for(const s of design.steps.filter(s=>s.when!=='off')){
  const link=['tool','video'].includes(s.engine),missing=s.tools.some(k=>!db.tools.some(t=>t.id===k));
  let problem='',section='setup';
  if(s.media)problem=mediaIssue(s,db);
  else if(s.blender&&!installed(db))problem='Open Connections → Local software and test Blender.';
  else if(link&&isBlender(s)&&!s.tools.length)problem='Choose Use local Blender in Setup or link a custom tool.';
  else if(s.requires==='MCP'&&!s.config){problem='Review your Codex configuration for MCP';section='tools'}
  else if(link&&(!s.tools.length||missing))problem='Choose a tool for '+(s.requires||s.name);
  else if(providerIssue(s,db.provider)){
   problem=providerIssue(s,db.provider);
   if(s.engine==='api'&&s.tools.length&&!s.web&&db.provider&&s.model)section='tools';
  }
  else if(s.engine==='api'&&missing){problem='Check the enabled tools';section='tools'}
  else if(!s.instructions.trim())problem='Enter instructions';
  else if(!s.name.trim())problem='Enter an agent name';
  if(problem)blockers.push(`<button data-act="fixStep" class="entry" data-id="${s.id}" data-section="${section}"><span class="fill"><b>${esc(numbered(s))}</b><span class="sub">${esc(problem)}</span></span>${icon('next')}</button>`);
 }
 if(blockers.length)return pop('Finish setting up the workflow',`<p>Select a step below to edit it. These steps need attention before you can run the workflow.</p><div class="stack choiceList">${blockers.join('')}</div>`,cancel()+btn('connections','Connections','connections'));
 validate(design,db.tools);
 const enabled=design.steps.filter(s=>s.when!=='off'),cli=enabled.some(s=>s.engine==='codex'),api=enabled.some(s=>['api','image','revision'].includes(s.engine));
 const missing=api&&!db.api;
 const tools=enabled.filter(s=>['api','tool','video'].includes(s.engine)).flatMap(s=>s.tools).map(id=>db.tools.find(t=>t.id===id));
 const needs=tools.filter(t=>t.auth&&t.auth!=='none'&&!t.hasKey);
 const web=enabled.filter(s=>s.web&&['api','codex'].includes(s.engine));
 const lines=design.steps.map((s,i)=>`<details class="disclosure"><summary class="entry"><span class="num">${i+1}</span><div class="fill"><b>${esc(s.name)}</b><div class="sub">${esc([engineText(s),...(['api','codex','image','revision'].includes(s.engine)?[s.model||'Default',s.effort&&efforts[s.effort],s.web?'Web search':'']:[]),s.parents.length?'After '+parentNames(s):'Start',s.parents.length>1?joins[s.join]:'',s.when!=='always'?conditions[s.when]:'',s.pause?'Review':'',s.engine==='codex'&&s.write?'Can write':'',s.engine==='codex'&&s.config?'Personal configuration':'',s.shareFiles?'Share local file paths':'',...(['tool','video','api'].includes(s.engine)?db.tools.filter(t=>s.tools.includes(t.id)).map(t=>t.name):[])].filter(Boolean).join(' · '))}</div></div>${icon('chev')}</summary><div class="result">${esc(s.instructions)}${assistant.lib.fieldsBlock(s)}</div></details>`).join('');
 pop('Review workflow',`<div class="stack"><h3>${esc(w.title||'Untitled workflow')}</h3><pre>${esc(w.goal)}</pre>${api?`<b>API provider · ${esc(providerName(db.provider))}</b>`:''}${refs().length?`<p>Attached for this run · ${esc(refs().map(f=>f.name).join(', '))}</p>`:''}</div>
 <div class="stack choiceList">${lines}</div>
 ${cli||api?`<div class="note">Each model receives the goal, attached text, its instructions and selected outputs. ${cli?'Codex uses the CLI account and can read files and run commands according to its permissions. ':''}${api&&db.provider!=='ollama'?'API calls may incur usage charges. ':''}${web.length?'Enabled web searches can send queries automatically.':''}</div>`:''}
 ${enabled.some(s=>s.media||s.directApp)?`<div class="note"><b>${esc([...new Set(enabled.map(s=>s.media?mediaNames[s.media]:s.directApp?'Codex software access':'').filter(Boolean))].join(' · '))}</b><p>Review media destinations and files in Runs. Cloud video jobs can incur separate charges. Stopping Relay may leave submitted jobs running.</p></div>`:''}
 ${enabled.some(s=>s.blender)?`<div class="note amber"><b>Local Blender ${esc(db.blender.version)}</b><p class="break">${esc(db.blender.file)}</p>Each script waits for your approval. Python runs under your Windows account and can access files outside the run folder.</div>`:''}
 ${enabled.some(s=>s.engine==='codex'&&s.config)?'<div class="note amber">Personal Codex configuration is enabled. Configured servers and hooks can act outside the shell sandbox without individual approval here.</div>':''}
 ${tools.length?'<p>Custom tools will wait for your approval before each call.</p>':''}
 ${missing||needs.length?'<div class="note problem">Open Connections and set the missing '+(missing?esc(providerName(db.provider))+' API key':'tool credential')+'.</div>':''}
 ${cli?`<div class="hint" id="cliStatus">Checking Codex sign-in…</div>`:''}`,
 btn('connections','Connections','connections','ghost')+cancel()+btn('start','Start run','run','primary',missing||needs.length||cli?'disabled':''),true);
 if(cli){
  const el=$('#cliStatus'),start=modal.querySelector('[data-act=start]');
  rpc('codex').then(result=>{
   codex=result;
   if(!el.isConnected)return;
   el.textContent=result.detail;
   if(result.signedIn&&!missing&&!needs.length)start.disabled=false;
   else if(!result.signedIn)el.className='note amber';
  }).catch(report);
 }
}
async function startRun(){
 if(runningStart||active)return;
 runningStart=true;
 try{
  await flush();
  const r=await rpc('start',{version:db.version,design:routedDesign(w,db),provider:db.provider,refs:filesText()});
  shownId=r.id;shown=null;tick=-1;resetRunView();
  await watch(true);
  if(!shown)shown=await rpc('run',{id:shownId});
  navigate('runs');
 }finally{runningStart=false}
}
function total(r){
 const n={input:0,output:0,searches:0};
 for(const a of r.results)for(const k of Object.keys(n))n[k]+=a.usage?.[k]||0;
 return n;
}


let runContext='',runTab='activity',focusStep='',autoFollow=true,selectedRaw=false,previousStatus='',loadSerial=0;
let previewItem=null,filesState=null,finalItems=[],mediaURL='',clientURLs=[],restoredListScroll=0;
const draftsByRequest=new Map(),outputScroll=new Map();
const extractionCache=new Map();
function readOutput(s,i){
 const k=s.id;
 if(!extractionCache.has(k))extractionCache.set(k,extract(s.text,i+1));
 return extractionCache.get(k);
}
function clearDownloadURLs(){for(const url of clientURLs)URL.revokeObjectURL(url);clientURLs=[]}
function closeMedia(){previewItem=null;if(mediaURL)URL.revokeObjectURL(mediaURL);mediaURL=''}
modal.addEventListener('close',closeMedia);
function resetRunView(){
 runContext='';runTab='activity';autoFollow=true;focusStep='';previousStatus='';selectedRaw=false;filesState=null;
 finalItems=[];restoredListScroll=0;loadSerial++;extractionCache.clear();clearDownloadURLs();outputScroll.clear();draftsByRequest.clear();
}
function formatBytes(n){return n<1024?n+' B':n<1048576?(n/1024).toFixed(1)+' KB':(n/1048576).toFixed(1)+' MB'}
function shortTime(s){return s.started?duration(s):''}
function runPicker(){
 pop('Run history',`<div class="stack choiceList">${db.runs.map(r=>`<button data-act="showRun" class="entry ${shownId===r.id?'chosen':''}" data-id="${r.id}"><span class="fill"><b>${esc(r.title)}</b><span class="sub">${shortdate(r.started)} · ${countLabel(r.count)}</span></span>${badge(r.status)}</button>`).join('')}</div>`);
}
function rememberView(){
 const panel=$('#viewPane');
 if(panel&&panel.dataset.context===runContext){
  outputScroll.set(panel.dataset.view,panel.scrollTop);
  restoredListScroll=$('.stepList')?.scrollTop||0;
 }
}
function statusIcon(s,i){
 const k={done:'check',running:'run',waiting:'pause',failed:'close',skipped:'next',stopped:'stop'}[s.status];
 return `<span class="trackIcon ${s.status}">${k?icon(k):i+1}</span>`;
}
function trackRow(s,i){
 return `<button class="trackStep ${s.id===focusStep?'selected':''}" data-act="inspectStep" data-id="${s.id}" aria-pressed="${s.id===focusStep}" title="${esc(s.name)}">
 ${statusIcon(s,i)}<span class="fill"><b>${esc(s.name)}</b><span class="statusLine ${s.status}">${esc(statusText[s.status])} · ${esc(engineText(s))}</span></span><small data-time="${i}">${shortTime(s)}</small></button>`;
}
function stepPanel(r,s){
 if(!s)return '';
 const i=r.results.indexOf(s),q=r.pending?.find(a=>a.step===s.id),detail=s.text?readOutput(s,i):null;
 const paths=Array.isArray(s.parents)?s.parents.map(p=>r.results.find(a=>a.id===p)?.name||'').filter(Boolean):[];
 return `<div class="split wrap"><div class="fill"><div class="eyebrow">Agent ${String(i+1).padStart(2,'0')}</div>
 <h2 class="trackTitle">${esc(s.name)}</h2></div>${badge(s.status)}</div>
 <div class="trace">
 ${[engineText(s),['codex','api','image','revision'].includes(s.engine)&&s.model,s.follow?'Follow-up requested':'',s.usage&&`${fnum(s.usage.input)} in · ${fnum(s.usage.output)} out · ${fnum(s.usage.searches)} searches`].filter(Boolean).map(t=>`<span>${esc(t)}</span>`).join('')}</div>
 ${s.received?.length?`<p class="hint">Inputs from ${esc(s.received.join(', '))}</p>`:paths.length?`<p class="hint">After ${esc(paths.join(', '))}</p>`:''}
 ${s.actions?.length?`<p class="hint">Activity · ${esc(s.actions.join(', '))}</p>`:''}
 ${q?requestHTML(q):s.text?`<div class="split wrap outputHead"><h3>Output</h3><div class="row gap4">${detail.files.length||s.hasFolder?btn('runFinal','View files','folder','ghost'):''}${btn('raw',selectedRaw?'Readable view':'Raw text','text','ghost')}${btn('copyResult','Copy','copy','ghost',`data-i="${i}"`)}</div></div>
 <div class="result ${selectedRaw?'raw':''}">${selectedRaw?esc(s.text):renderProse(detail.prose)}</div>`:
 `<div class="note ${s.status==='failed'?'problem':''}">${esc(s.message||(s.status==='queued'?'Waiting for an available slot or earlier agents.':s.status==='running'?'Working on this step…':statusText[s.status]))}</div>`}`;
}
function renderProse(text){
 // Keep generated code out of the default reading pane. All HTML is inert.
 return linked(text.replace(/^Download [a-zA-Z0-9._-]+$/gm,'').replace(/!?\[([^\]\n]+)\]\((?:sandbox:|file:|[a-zA-Z]:[\\/]|\/mnt\/data\/)[^)\n]*\)/gi,'$1').trim())||'<span class="hint">Open Final to download the files.</span>';
}
function requestHTML(q){
 if(q.kind==='files')return fileRequest(q,{esc,btn});
 if(q.kind==='blender')return `<section class="request col scriptReview" data-request="${q.id}">
  <div class="split wrap"><h3>${esc(q.title)}</h3>${tag(q.tool)}</div>
  <div><b>${esc(q.label)}</b><p class="hint break">Program · ${esc(q.target)}</p><p class="hint break">Output · ${esc(q.output)}</p></div>
  <div class="note amber">${esc(q.notice)}</div>
  <div class="split"><b>Python · ${fnum(q.payload.split('\n').length-1)} lines</b>${btn('copyScene','Copy script','copy','ghost sm')}</div>
  <pre class="blenderSource" tabindex="0" aria-label="Full Python script to review"><code>${esc(q.payload)}</code></pre>
  ${check('trust-'+q.id,'I reviewed this script and trust it to run on my computer.',false,'data-confirm-script')}
  <div class="row wrap">${btn('approve','Run Blender once','run','primary','disabled')}${btn('deny','Decline and stop','','red')}</div>
 </section>`;
 return `<section class="request col" data-request="${q.id}"><h3>${esc(q.title)}</h3>
 ${q.tool?`<b>${esc(q.tool)}</b>`:''}
 <div><div class="label">${q.kind==='permission'?(q.tool?'Destination':'Decision'):'Instructions'}</div><pre>${esc(q.target)}</pre></div>
 ${q.payload?`<details class="context" ${['permission','revision'].includes(q.kind)?'open':''}><summary>${q.kind==='permission'?(q.tool?'Exact input':'Usage and limits'):q.kind==='revision'?'Current draft':'View incoming context'}</summary><pre>${esc(q.payload)}</pre></details>`:''}
 <p class="hint">${esc(q.notice)}</p>
 ${q.kind!=='permission'?`<div class="field"><label for="reply-${q.id}">${q.kind==='human'?'Your response':q.kind==='revision'?'Revision feedback (leave blank to accept)':'Additional guidance (optional)'}</label><textarea maxlength="64000" id="reply-${q.id}"></textarea></div>`:''}
 ${q.kind==='human'?check('flag-'+q.id,'Request follow-up',false):''}
 <div class="row wrap">${btn('approve',q.kind==='permission'?'Approve once':'Continue','check','primary')}${btn('deny','Decline and stop','','red')}</div></section>`;
}
function progressPanel(r){
 const s=r.results.find(s=>s.id===focusStep);
 return `<div class="activityGrid"><aside class="stepTrack">
 <div class="split trackHead"><h3>Agents</h3>${btn('follow',autoFollow?'Following':'Follow live','',`sm ${autoFollow?'following':''}`,`aria-pressed="${autoFollow}" ${r.status!=='running'?'hidden':''}`)}</div>
 <div class="stepList">${r.results.map(trackRow).join('')}</div></aside>
 <section class="detailPane" id="viewPane" data-context="${r.id}" data-view="${focusStep}">${stepPanel(r,s)}</section></div>`;
}
function gather(r){
 const allLinks=new Map(),files=[];
 const raw=filesState?.files||[];
 for(const f of raw)files.push({...f,source:'local'});
 for(const [i,s] of r.results.entries()){
  if(!s.text)continue;
  if((s.engine==='budget'||s.engine==='revision'&&!s.revisions)&&s.receivedIds?.length)continue;
  const detail=readOutput(s,i);
  for(const item of detail.links)if(!allLinks.has(item.url))allLinks.set(item.url,{...item,step:i+1});
  for(const item of detail.files){
   if(raw.some(a=>a.step===i+1&&a.name===item.name))continue;
   files.push({...item,source:'extracted',step:i+1,size:new Blob([item.content]).size});
  }
 }
 return {files,urls:[...allLinks.values()]};
}
function previewKind(f){
 if(f.source!=='local')return '';
 if(/^image\/(png|apng|gif|webp|jpeg|avif|bmp)$/.test(f.mime))return 'img';
 if(/^video\/(mp4|webm|ogg|quicktime)$/.test(f.mime))return 'video';
 if(/^audio\/(mpeg|wav|ogg|mp4|webm|flac)$/.test(f.mime))return 'audio';
 return '';
}
function fileRow(f,i,r){
 const media=previewKind(f);
 const src=r.results[f.step-1]?.name||'Agent '+f.step;
 const source=f.source==='local'?f.path:f.kind==='combined'?'Combined HTML':f.kind==='html'?'HTML file':f.kind==='script'?'Source code':'From response';
 const kind=media==='video'||media==='audio'?'run':media==='img'?'image':f.kind==='script'?'code':'text';
 const info=`<span class="fileIcon">${icon(kind)}</span><span class="fill"><b>${esc(f.name)}</b><small>${esc(source)} · ${esc(src)} · ${formatBytes(f.size)}</small></span>${icon('download')}`;
 const preview=media&&f.size<268435456?btn('preview','Preview',media==='img'?'image':'run','sm',`data-i="${i}"`):'';
 if(f.source==='local')return `<div class="fileRow"><button class="fileLink" role="link" data-act="downloadFile" data-i="${i}" title="Download ${esc(f.path)}">${info}</button>${preview}</div>`;
 const url=URL.createObjectURL(new Blob([f.content],{type:'application/octet-stream'}));clientURLs.push(url);
 return `<div class="fileRow"><a class="fileLink" href="${url}" download="${esc(f.name)}" title="Download ${esc(f.name)}">${info}</a></div>`;
}
function finalPanel(r){
 clearDownloadURLs();
 const {files,urls}=gather(r);finalItems=files;
 const done=finished(r),withSuccessors=new Set(done.flatMap(s=>s.parents||[]));
 const outputs=done.every(s=>Array.isArray(s.parents))?done.filter(s=>!withSuccessors.has(s.id)):done.slice(-1);
 const items=outputs.map(s=>{
  const i=r.results.indexOf(s),data=readOutput(s,i);
  const prose=data.prose.replace(/^Download [a-zA-Z0-9._-]+$/gm,'').trim();
  return `<section class="answerCard"><div class="split wrap"><h3>${esc(s.name)}</h3>${btn('saveOne','Save text','download','ghost',`data-i="${i}"`)}</div>
  ${prose?`<div class="result">${renderProse(prose)}</div>`:`<div class="hint">${data.files.length?'Files are available above.':'No text returned.'}</div>`}</section>`;
 });
 const material=files.some(x=>x.kind==='script'||x.kind==='html'||x.kind==='combined'||/\.(html?|js|py|ps1|bat|cmd)$/i.test(x.name));
 return `<section class="finalPane" id="viewPane" data-context="${r.id}" data-view="final">
 <div class="split wrap"><h2>Files & links</h2><div class="row gap4">${r.results.some(s=>s.hasFolder)?btn('runFolder','Run folder','folder','ghost'):''}${btn('refreshFiles','Refresh','refresh','ghost')}</div></div>
 ${r.status==='running'?'<p class="hint">This run is in progress. Completed outputs appear here as they become available.</p>':''}
 ${r.status==='failed'||r.status==='stopped'||r.status==='interrupted'?'<div class="note amber">Partial run. Check Activity for the last completed steps.</div>':''}
 ${filesState?.error?`<div class="note problem">${esc(filesState.error)}</div>`:''}
 ${filesState?.truncated?'<div class="note amber">Only part of this folder could be listed. Open Run folder to see more.</div>':''}
 ${files.length?`<div class="fileGrid">${files.map((f,i)=>fileRow(f,i,r)).join('')}</div>`:''}
 ${material?'<p class="hint">Source and HTML files download without running. Review them before opening. Only rendered media has a playback preview.</p>':''}
 ${urls.length?`<div class="fileGrid">${urls.map(t=>`<a class="fileLink webLink" href="${esc(t.url)}" title="${esc(t.url)}" target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer"><span class="fileIcon">${icon('link')}</span><span class="fill"><b>${esc(t.label)}</b><small>${esc(new URL(t.url).hostname)} · ${esc(r.results[t.step-1]?.name)}</small></span>${icon('external')}</a>`).join('')}</div>`:''}
 ${!files.length&&!urls.length?`<div class="note">${filesState?.loading?'Looking for saved files…':'No downloadable files or web links found in this run.'}</div>`:''}
 ${items.length?`<h2>${items.length===1?'Final response':'Branch results'}</h2>${items.join('')}`:r.status==='skipped'?'<p class="hint">No path met its conditions.</p>':''}</section>`;
}
async function scanFiles(r){
 const n=++loadSerial,k=r.id;
 filesState={...(filesState||{}),loading:true,status:r.status};
 try{
  const result=await rpc('files',{id:k});if(loadSerial!==n)return;
  filesState={...result,status:r.status};
 }catch(e){if(loadSerial!==n)return;filesState={files:[],error:e.message,status:r.status}}
 if(page==='runs'&&shownId===k&&runTab==='final')runs();
}
async function downloadFile(f,preview=false){
 if(!f||f.source!=='local')return;
 const id=shown.id;
 let handle;
 if(!preview&&f.size>=64*1024*1024&&window.showSaveFilePicker){
  try{handle=await showSaveFilePicker({suggestedName:f.name})}catch(e){if(e.name==='AbortError')return;throw e}
 }
 const res=await fetch('/rpc/file',{method:'POST',headers:{'Content-Type':'application/json','X-Relay':token},body:JSON.stringify({id,path:f.path})});
 if(!res.ok)throw Error('This file is unavailable. Refresh the list or open the run folder.');
 if(handle){await res.body.pipeTo(await handle.createWritable());notice('File saved.');return}
 if(!preview){download(f.name,await res.blob(),'application/octet-stream');return}
 const kind=previewKind(f);if(!kind||Number(res.headers.get('Content-Length'))>=268435456){await res.body.cancel();throw Error('Download this file to open it.')}
 const blob=await res.blob();if(shown?.id!==id||page!=='runs')return;
 closeMedia();previewItem={name:f.name,blob};mediaURL=URL.createObjectURL(blob.slice(0,blob.size,f.mime));
 pop(f.name,`<div class="mediaFrame"></div><p class="hint">If your browser cannot play this format, save it and open it with a compatible application.</p>`,btn('close','Close')+btn('savePreview','Save file','download','primary'),true);
 const v=document.createElement(kind);if(kind!=='img')v.controls=true;v.src=mediaURL;v.alt=f.name;
 $('.mediaFrame').append(v);
}
function runs(){
 if(!db.runs.length){
  main.innerHTML=`<div class="panel empty col"><span class="symbol">${icon('runs')}</span><h2>No runs yet</h2><p>Start a workflow to review progress, respond to agent requests and open the results here.</p>${btn('builder','Open builder','builder','primary')}</div>`;return;
 }
 const current=db.runs.find(x=>x.id===shownId)||db.runs[0];
 if(current.id!==shownId){shownId=current.id;shown=null}
 if(active?.id===shownId)shown=active;
 if(!shown){main.innerHTML='<div class="panel pad">Opening run…</div>';loadRun(shownId).catch(report);return}
 const r=shown,live=r.status==='running',pending=r.pending||[],metrics=total(r);
 if(runContext!==r.id){resetRunView();runContext=r.id}
 rememberView();
 const prompt=$('.request[data-request]'),focused=document.activeElement,restoreFocus=prompt?.contains(focused);
 if(prompt&&pending.some(q=>q.id===prompt.dataset.request))draftsByRequest.set(prompt.dataset.request,prompt);
 for(const id of draftsByRequest.keys())if(!pending.some(q=>q.id===id))draftsByRequest.delete(id);
 if(autoFollow||!r.results.some(s=>s.id===focusStep)){
  const next=pending[0]?.step||r.results.find(x=>x.status==='running'||x.status==='failed')?.id||finished(r).at(-1)?.id||r.results[0]?.id;
  if(focusStep!==next)selectedRaw=false;
  focusStep=next;
 }
 if(r.status==='done'&&previousStatus!=='done'&&autoFollow)runTab='final';
 previousStatus=r.status;
 const seen=r.results.filter(s=>['skipped','done','failed','stopped'].includes(s.status)).length;
 const count=finished(r).length,skips=r.results.filter(s=>s.status==='skipped').length;
 if(runTab==='final'&&(!filesState||filesState.status!==r.status))scanFiles(r);
 if(runTab!=='final')clearDownloadURLs();
 main.innerHTML=`<section class="runShell">
 <div class="runHead">
 <div class="split wrap"><div class="fill"><div class="row"><h1 title="${esc(r.title)}">${esc(r.title)}</h1>${badge(r.status)}</div>
 <div class="runMeta"><span>${shortdate(r.started)}</span><span id="runTime">${duration(r)}</span><span>${count} of ${r.results.length} complete${skips?' · '+skips+' skipped':''}</span></div></div>
 <div class="row wrap">${btn('runPicker','Run history','runs','sm')}${live?btn('stop','Stop run','stop','sm red'):''}${btn('builder','Open builder','builder','sm')}${!live?ib('deleteRun','Delete run history','delete','red ghost'):''}</div></div>
 <progress value="${seen}" max="${r.results.length}" aria-label="Workflow progress"></progress>
 <div class="runTools"><div class="tabs">${btn('runActivity','Activity','runs',runTab==='activity'?'current':'')}${btn('runFinal','Final','folder',runTab==='final'?'current':'')}</div>
 ${pending.length?btn('follow',pending.length+' waiting for you','pause','sm waitingPill'):''}
 <div class="row gap4 end">${btn('runInfo','Details','text','ghost')}${count?btn('report','Export all','download','ghost'):''}</div></div>
 </div>
 <div class="runBody">${runTab==='activity'?progressPanel(r):finalPanel(r)}</div>
 <div class="runFoot"><span>${metrics.input||metrics.output?`${fnum(metrics.input)} input · ${fnum(metrics.output)} output tokens · ${fnum(metrics.searches)} searches`:'Usage appears when a model reports it.'}</span>
 <span>${live?r.results.filter(s=>s.status==='running').length+' running · '+r.results.filter(s=>s.status==='queued').length+' queued':statusText[r.status]}</span></div>
 </section>`;
 const newRequest=$('.request[data-request]');
 if(newRequest&&draftsByRequest.has(newRequest.dataset.request)){
  newRequest.replaceWith(draftsByRequest.get(newRequest.dataset.request));
  if(restoreFocus&&focused.isConnected)focused.focus({preventScroll:true});
 }
 const view=$('#viewPane');
 view.scrollTop=outputScroll.get(view.dataset.view)||0;
 const list=$('.stepList');
 if(list){list.scrollTop=restoredListScroll;if(autoFollow)list.querySelector('.selected')?.scrollIntoView({block:'nearest'})}
}
async function loadRun(id){
 const r=await rpc('run',{id});
 if(shownId!==id||page!=='runs')return;
 shown=active?.id===id?active:r;runs();
}
setInterval(()=>{
 if(page!=='runs'||shown?.status!=='running'||!$('#runTime'))return;
 $('#runTime').textContent=duration(shown);
 document.querySelectorAll('[data-time]').forEach(n=>n.textContent=shortTime(shown.results[Number(n.dataset.time)]));
},1000);


function exportRun(){
 const body=`# ${shown.title}\n\n${new Date(shown.started).toISOString()} · ${statusText[shown.status]}\n\n${shown.goal}\n\n`+
 shown.results.map((s,i)=>`## ${i+1}. ${s.name}\n\n${engineText(s)} · ${statusText[s.status]}${s.follow?' · Follow-up requested':''}\n\n${s.text||s.message||''}\n`).join('\n');
 download(fileBase(shown.title)+' - run.md',body,'text/markdown');
}
async function watch(force=false){
 if(stopped||!db||polling&&!force)return;
 polling=true;
 try{
 const r=await rpc('watch',{tick:force?-1:tick});
 if(!r.runs||r.tick<tick)return;
 const prior=active;
 tick=r.tick;db.runs=r.runs;active=r.active;
 if(r.storageProblem)notice(r.storageProblem,true);
 if(active?.id===shownId)shown=active;
 else if(prior?.id===shownId||!shown&&shownId&&db.runs.some(run=>run.id===shownId)){
   const current=shownId,data=await rpc('run',{id:current});if(shownId===current)shown=data;
 }
 if(prior&&!active&&page!=='runs'&&!modal.open)notice('Run finished. Open Runs to review the results.');
 const nav=$('#nav [data-page=runs]');
 nav?.querySelector('.dot')?.remove();
 if(active&&nav)nav.insertAdjacentHTML('beforeend','<i class="dot"></i>');
 live();
 if(page==='runs')runs();
 if(page==='builder'&&Boolean(active)!==Boolean(prior)){
   const run=$('.toolbar .primary');
   if(run)run.outerHTML=btn(active?'viewLive':'review',active?'View run':'Run workflow',active?'runs':'run','primary');
 }
 }finally{polling=false}
}
async function poll(){
 if(stopped)return;
 try{await watch()}catch(e){if(!stopped)report(e)}
 setTimeout(poll,active?850:2200);
}


async function act(button){
 const {act:a,i,id:key}=button.dataset;
 if(page==='connections')await settleSoftwareChanges();
 if(a.startsWith('llm-'))return providerAction(a,button,providerCtx());
 if(page==='connections')await settleProviderChanges();
 if(a.startsWith('local-'))return softwareAction(a,button,providerCtx());
 if(a.startsWith('lib-')||a==='sizePresets')return assistant.lib.act(a,button);
 switch(a){
  case 'home':home=true;return navigate('builder');
  case 'resume':home=false;return navigate('builder');
  case 'tryTask':{
   const el=$('#startTask');
   if(el.value.trim())return;
   button.hidden=true;
   el.value=homeText='Plan a community workshop. Research venues and activities in parallel, compare the options, then ask me to approve the plan before drafting an invitation.';
   el.focus();return;
  }
  case 'beginPlan':return homeText.trim()?assistant.prompt(homeText):assistant.prompt();
  case 'fromLibrary':blankCanvas();return assistant.lib.act('lib-start',button);
  case 'nav':return navigate(button.dataset.page);
  case 'planConnections':await assistant.act(a,button);return navigate('connections');
  case 'inlineTool':return toolForm({},t=>{modal.close();bindTool(t.id)},roleForStep(agent()),'Save and connect');
  case 'inlineApiTool':return toolForm({},t=>{
   modal.close();checkpoint();agent().tools=[...agent().tools,t.id];dirty();editor();
   notice('Added '+t.name+' to this API agent. Each call needs approval.');
  },roleForStep(agent()),'Save and enable');
  case 'toolTemplate':return toolForm({},()=>{
   modal.close();notice('Connection saved. Select it in Setup on a tool step or in Tools on an API step.');
  },assistant.lib.byKey(button.dataset.key));
  case 'useSuggestion':$('#description').value=toolSuggestion.description;showSuggestion();return;
  case 'goSoftware':focusSoftware=button.dataset.software||true;return navigate('connections');
  case 'videoAccounts':{
   navigate('connections');const panel=$('#videoAccounts');panel.open=true;panel.scrollIntoView({block:'center'});
   $('#key-'+agent().media)?.focus({preventScroll:true});return;
  }
  case 'videoKey':case 'videoClear':{
   const kind=button.dataset.key,el=$('#key-'+kind),clear=a==='videoClear';
   Object.assign(db,await rpc('videoKey',{kind,secret:clear?'':el.value.trim(),clear}));
   el.value='';$('#videoAccounts').outerHTML=videoAccounts(providerCtx());$('#videoAccounts').open=true;
   notice(clear?'Video key cleared.':'Video key set for this session. Access is checked when you approve a request.');return;
  }
  case 'sendMedia':await uploadMedia(button,token,rpc);return watch(true);
  case 'copyDirect':return copy(directInstructions(agent().directApp));
  case 'addMedia':{
   const current=agent();
   const inputStep=newAgent([],nativePreset({name:'Media files',preset:'media-files'},'inputs'));
   const next={...current,parents:[...current.parents,inputStep.id],source:current.source==='none'?'direct':current.source};
   if(next.source==='pick')next.inputs=[...next.inputs,inputStep.id];
   const list=[...w.steps];list.splice(idx,1,inputStep,next);commitGraph(list,next.id);
   notice('Media files connected. You’ll choose them in Runs.');return;
  }
  case 'enableBlender':{
   const item=agent();
   if(!isBlender(item))return;
   if(item.tools.length||item.config||item.write||item.web)
    return pop('Switch to local Blender?', '<p>Keep this agent’s instructions, settings and links. The local adapter will replace its tool selection and Codex permissions. You will review the script before each Blender run.</p>',cancel()+btn('confirmBlender','Use local Blender','cube','primary'));
   return useLocalBlender();
  }
  case 'confirmBlender':return useLocalBlender();
  case 'directBlender':case 'externalBlender':{
   if(!agent().blender)return;
   checkpoint();
   const s=agent();delete s.blender;delete s.modelProvider;
   if(a==='directBlender')s.directApp='blender';else delete s.directApp;
   s.engine=a==='directBlender'?'codex':'tool';s.model='';s.effort='';s.pause=false;
   tab='setup';dirty();editor();rail();return;
  }
  case 'switch3d':{
   const next=toCodexStep(agent(),assistant.lib.byKey(agent().preset));
   if(next.preset==='blender')next.directApp='blender';
   if(next.instructions.length>64000)throw Error('Shorten the instructions before switching to Codex.');
   commitGraph(w.steps.map(s=>s.id===next.id?next:s),next.id);
   notice('Check the local integration and permissions in Tools before running.');return;
  }
  case 'plan':case 'planMode':case 'exampleTask':case 'goalTask':case 'generate':case 'stopPlan':case 'revisePlan':case 'acceptPlan':
  case 'preset':case 'useCodexPreset':case 'placeholder':case 'useConnector':case 'presetTool':return assistant.act(a,button);
  case 'close':return modal.close();
  case 'help':return help();
  case 'about':return about();
  case 'copyLicense':return copyLicense();
  case 'folder':return rpc('folder');
  case 'quit':await flush();await rpc('quit');stopped=true;modal.close();document.body.innerHTML='<main class="frame"><div class="panel empty col"><h1>Relay Studio has closed</h1><p>You can close this window.</p></div></main>';return;
  case 'builder':case 'connections':return navigate(a);
  case 'new':return blankCanvas();
  case 'library':return library();
  case 'more':return more();
  case 'switch':return choose(db.designs.find(d=>d.id===key));
  case 'clone':{
   const next=structuredClone(w);next.title=(w.title||'Untitled workflow').slice(0,93)+' copy';next.id=id();
   remap(next);choose(next,true);return;
  }
  case 'deleteDesign':return confirm('Delete workflow?',`<p>Remove ${esc(w.title||'this design')} from your library? Earlier runs will stay in Runs.</p>`,'deleted','Delete workflow',true);
  case 'deleted':db.designs=db.designs.filter(d=>d!==w);files.delete(w.id);if(!db.designs.length)db.designs.push(workflow());return choose(db.designs[0]);
  case 'export':download(fileBase(w.title)+'.relay.json',JSON.stringify({...w,steps:w.steps.map(s=>({...s,tools:[],config:false,write:false,shareFiles:false}))},null,2),'application/json');return modal.close();
  case 'brief':download(fileBase(w.title)+' - instructions.md',brief(),'text/markdown');return modal.close();
  case 'attach':case 'import':case 'load':return pickFiles(a);
  case 'detach':refs().splice(Number(i),1);return builder();

  case 'expand':pop('Edit instructions',`<textarea class="large" id="large" maxlength="64000">${esc(agent().instructions)}</textarea>`,cancel()+btn('applyText','Apply changes','check','primary'),true);$('#large').focus();return;
  case 'applyText':checkpoint();agent().instructions=$('#large').value;dirty();modal.close();editor();return;
  case 'restore':return confirm('Restore instructions?','<p>Restore the text from when you first opened this agent during this session?</p>','restored','Restore');
  case 'restored':checkpoint();agent().instructions=drafts.get(agent().id)||'';dirty();modal.close();editor();return;
  case 'pickModel':return modelDialog();
  case 'useModel':case 'model':{
   const val=a==='useModel'?$('#filter').value.trim():button.dataset.name;
   if(!val&&['api','revision'].includes(agent().engine))throw Error('Choose or enter a model ID.');
   checkpoint();setModel(agent(),val);dirty();modal.close();editor();rail();return;
  }
  case 'detachTools':checkpoint();agent().tools=[];dirty();editor();return;
  case 'clearTools':checkpoint();agent().tools=agent().tools.filter(x=>db.tools.some(t=>t.id===x));dirty();editor();return;
  case 'clearInputs':checkpoint();agent().inputs=[];dirty();editor();return;
  case 'copyInstall':return copy('npm install -g @openai/codex@latest');
  case 'checkCodex':codex=await rpc('codex');if(page==='connections')connections();return;
  case 'login':{
   const status=await rpc('login');notice(status.detail);
   let count=0;
   const check=async()=>{
    if(stopped||page!=='connections'||++count>40)return;
    const c=await rpc('codex');if(c.signedIn&&page==='connections'){codex=c;connections();return}
    setTimeout(()=>check().catch(report),3500);
   };
   setTimeout(()=>check().catch(report),2500);return;
  }
  case 'tool':return toolForm(db.tools.find(t=>t.id===key));
  case 'saveTool':return saveTool();
  case 'deleteTool':editingTool=db.tools.find(t=>t.id===key);return confirm('Remove tool?',`<p>Remove ${esc(editingTool.name)} and its session credential? Workflows using it will need a new selection.</p>`,'removeTool','Remove tool',true);
  case 'removeTool':await flush();Object.assign(db,await rpc('removeTool',{id:editingTool.id}));modal.close();connections();return;
    case 'runPicker':return runPicker();
  case 'inspectStep':focusStep=key;autoFollow=false;selectedRaw=false;return runs();
  case 'follow':autoFollow=button.classList.contains('following')?false:true;runTab='activity';return runs();
  case 'runActivity':runTab='activity';return runs();
  case 'runFinal':runTab='final';return runs();
  case 'raw':selectedRaw=!selectedRaw;return runs();
  case 'savePreview':if(previewItem)download(previewItem.name,previewItem.blob,'application/octet-stream');return;
  case 'preview':case 'downloadFile':return downloadFile(finalItems[Number(i)],a==='preview');
  case 'refreshFiles':return scanFiles(shown);
  case 'saveOne':return download(fileBase(shown.results[Number(i)].name)+' - output.md',shown.results[Number(i)].text,'text/markdown');
  case 'runInfo':return pop('Run details','<div class="stack"><b>Workflow goal</b><pre>'+esc(shown.goal)+'</pre><p>Usage includes completed responses reported by each model. Some failed requests may still incur charges.</p></div>',(shown.results.some(s=>s.hasFolder)?btn('runFolder','Run folder','folder'):'')+btn('close','Close'));

  case 'review':return review();
  case 'fixStep':modal.close();tab=button.dataset.section||'setup';selectAgent(key,'reveal');canvas.resetZoom();return;
  case 'start':return startRun();
  case 'viewLive':if(runContext!==active?.id)resetRunView();shownId=active?.id||'';shown=active;return navigate('runs');
  case 'showRun':{
   if(modal.open)modal.close();
   if(key===shownId)return;
   resetRunView();shownId=key;shown=null;runs();return;
  }
  case 'stop':return confirm('Stop this run?','<p>Earlier actions and any charges already incurred will remain. Unstarted steps will be cancelled.</p>','stopNow','Stop run',true);
  case 'stopNow':await rpc('stop');modal.close();return watch(true);
  case 'copyScene':return copy(button.closest('.request').querySelector('.blenderSource code').textContent);
  case 'approve':case 'deny':{
   const id=button.closest('[data-request]').dataset.request;
   await rpc('decide',{id,allow:a==='approve',confirmScript:!!$('#trust-'+id)?.checked,reply:$('#reply-'+id)?.value||'',follow:!!$('#flag-'+id)?.checked});
   return watch(true);
  }
  case 'report':return exportRun();
  case 'result':return download(fileBase(shown.title)+' - output.md',finished(shown).at(-1).text,'text/markdown');
  case 'copyResult':return copy(shown.results[Number(i)].text);
  case 'runFolder':return rpc('folder',{id:shown.id});
  case 'deleteRun':return confirm('Delete run history?','<p>The saved history for this run will be removed. Generated files in the workspace folder will remain.</p>','deleteHistory','Delete history',true);
  case 'deleteHistory':resetRunView();db.runs=(await rpc('delete',{id:shownId})).runs;shown=null;shownId='';modal.close();runs();return;
  default:return graphAction(a,button);
 }
}
function remap(w){
 const mapping=new Map(w.steps.map(s=>[s.id,id()]));
 for(const s of w.steps){s.id=mapping.get(s.id);s.parents=s.parents.map(x=>mapping.get(x));s.inputs=s.inputs.map(x=>mapping.get(x)||x)}
}
async function copy(text){await navigator.clipboard.writeText(text);notice('Copied.')}
document.addEventListener('click',async e=>{
 const menu=$('.agentMenu[open]');
 if(menu&&!e.target.closest('.agentMenu summary'))menu.open=false;
 const button=e.target.closest('button[data-act]');if(!db||!button||button.disabled)return;
 try{
  button.disabled=true;await act(button);
 }catch(e){report(e)}
 finally{if(button.isConnected)button.disabled=false;if(page==='builder')historyUI()}
});
document.addEventListener('input',e=>{
 const el=e.target,k=el.id;if(!w)return;
 if(el.hasAttribute('data-local'))return softwareChange(el,providerCtx());
 if(el.dataset.setting!==undefined){
  const n=Number(el.dataset.setting);checkpoint(agent().id+'setting'+n);agent().fields[n].value=el.value;dirty();if(agent().media)rail();return;
 }
 if(k==='startTask'){
  homeText=el.value;
  $('[data-act=tryTask]').hidden=!!el.value.trim();
  return;
 }
 if(k==='planTask'&&home){homeText=el.value;const field=$('#startTask');if(field)field.value=homeText;
  const example=$('[data-act=tryTask]');if(example)example.hidden=!!homeText.trim();return}
 if(k==='description'){showSuggestion();return}
 if(k==='filter'){modelList();return}
 if(k==='searchDesign'){sideList();return}
 if(k==='name'||k==='model'||k==='instructions'||k==='match'||k==='maxTokens'){
  checkpoint(agent().id+k);if(k==='model')setModel(agent(),el.value);else agent()[k]=k==='maxTokens'?Number(el.value):el.value;
  if(k==='instructions'){$('#count').textContent=fnum(el.value.length)+' / 64,000';$('[data-act=restore]').disabled=el.value===drafts.get(agent().id)}
  if(k==='name')$('#agentTitle').textContent=el.value||'Unnamed agent';
  if(k!=='instructions'&&k!=='maxTokens')rail();dirty();
 }
 if(k==='title'||k==='goal'){checkpoint(k);w[k]=el.value;if(k==='goal')grow();else sideList();dirty()}
});
document.addEventListener('change',e=>{
 const el=e.target,k=el.id,s=agent();
 if(el.hasAttribute('data-local'))return softwareChange(el,providerCtx());
 if(el.matches('[data-confirm-script]')){
  el.closest('.request').querySelector('[data-act=approve]').disabled=!el.checked;return;
 }
 if(el.hasAttribute('data-llm'))return providerChange(el,providerCtx()).catch(report);
 if(k==='jumpAgent'){selectAgent(el.value,'reveal');canvas.resetZoom();return}
 if(k==='branchKind'){branchFields();return}
 if(k==='toolPreset'){updateSuggestion();return}
 if(k==='type'||k==='auth'){toolFields();return}
 if(el.dataset.previous||el.dataset.tool){
  const key=el.dataset.previous?'inputs':'tools',val=el.dataset.previous||el.dataset.tool;
  checkpoint();s[key]=el.checked?[...s[key],val]:s[key].filter(x=>x!==val);dirty();editor();return;
 }
 if(el.dataset.setting!==undefined&&s.media&&el.tagName==='SELECT'){editor();return}
 if(k==='videoRoute'){
  const updated=changeRoute(s,el.value);
  commitGraph(w.steps.map(x=>s===x?updated:x),updated.id);
  if(s.tools?.length||s.web||s.config||s.write)notice('Previous connections and permissions cleared for this agent. Undo restores them.');
  return;
 }
 if(k==='direct')return bindTool(el.value);
 if(k==='imageModel'){checkpoint();s.model=el.value;dirty();rail();return}
 if(['source','when','engine','effort','web','write','config','shareFiles','pause','join'].includes(k)){
  checkpoint();
  if(k==='engine'){
   delete s.directApp;delete s.media;
   s.tools=[];s.config=false;s.write=false;s.web=false;s.shareFiles=false;
   if(!s.blender&&s.requires&&s.engine!==el.value){
    s.requires='';
    if(['tool','video'].includes(s.engine)&&['api','codex'].includes(el.value)){
     s.instructions=s.instructions.replace(/\{\{(goal|context|settings)\}\}/g,'').trim();
    }
   }
   if(el.value==='human')s.pause=false;
   if(el.value==='image'){s.model=defaultImageModel;s.effort='';s.pause=true}
   else if(s.engine==='image'||!['api','codex'].includes(el.value)){s.model='';s.effort=''}
   if(el.value==='api'){
    s.modelProvider=db.provider||'openai';s.model=defaultModel(db);s.effort='';
   }else{
    if(isTextAPI(s)){s.model='';s.effort=''}
    delete s.modelProvider;
   }
  }
  s[k]=el.type==='checkbox'?el.checked:el.value;
  dirty();rail();editor();
 }
});

document.addEventListener('keydown',e=>{
 if(!db||stopped)return;
 if(e.key==='Enter'&&e.target.matches('#llmPanel input[type=password]')){
  e.preventDefault();e.target.closest('.llmRow').querySelector('[data-act=llm-saveKey]').click();return;
 }
 if(e.key==='Enter'&&e.target.id==='providerModel'){e.preventDefault();e.target.blur();return}
 if(!modal.open&&page==='builder'&&home){
  if(e.ctrlKey&&e.key==='Enter'){e.preventDefault();$('[data-act=beginPlan]').click();return}
  if(e.ctrlKey&&e.key.toLowerCase()==='k'){e.preventDefault();$('[data-act=fromLibrary]').click();return}
 }
 if(!modal.open&&page==='builder'&&!home){
  if(e.ctrlKey&&e.key.toLowerCase()==='k'){e.preventDefault();assistant.lib.act('sizePresets',{dataset:{}});return}
  if(e.key==='Escape'){
    const menu=$('.agentMenu[open]');
    if(menu){menu.open=false;menu.querySelector('summary').focus()}
    else canvas.cancel();
   }
  if(!e.target.matches('input,textarea,select')){
   if(e.ctrlKey&&['z','y'].includes(e.key.toLowerCase())){e.preventDefault();rewind(e.key.toLowerCase()==='y'||e.shiftKey?'redo':'undo')}
   if(e.key==='Delete'&&!e.target.closest('summary'))confirmRemove();
  }
 }
 if(e.key==='Enter'&&e.target.id==='filter'){e.preventDefault();modal.querySelector('[data-act=useModel]').click()}
 if(e.ctrlKey&&e.key.toLowerCase()==='s'){
  e.preventDefault();if($('#large'))modal.querySelector('[data-act=applyText]').click();flush().then(()=>notice('Saved locally.')).catch(report);
 }
 if(!modal.open&&page==='builder'&&!home&&e.ctrlKey&&e.key==='Enter'){e.preventDefault();$('.toolbar .primary').click()}
});
async function init(){
 db=await rpc('init');w=db.designs.find(d=>d.id===db.current)||db.designs[0];shownId=db.active||'';
 home=firstBlank()&&!db.active;if(home)emptyDesign=w.id;
 saved();draw();await watch();poll();
}
init().catch(e=>{saved('Disconnected');main.innerHTML=`<div class="panel pad"><h2>Unable to open the workspace</h2><p>${esc(e.message)}</p></div>`});

