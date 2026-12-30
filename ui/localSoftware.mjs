// Discovery offers candidates only. A connection is saved after an explicit
// test, and only the server can decide that an installation is verified.
const apps=[
 {key:'blender',name:'Blender',agent:'Blender specialist',icon:'cube',
  hint:'Relay checks the version. You review each scene script before it runs.'},
 {key:'comfy',name:'ComfyUI',agent:'Generate video',icon:'spark',
  hint:'Keep your local ComfyUI server running. A test checks its GPU and installed video models.'},
 {key:'ffmpeg',name:'FFmpeg',agent:'Video editor',icon:'video',
  hint:'Keep ffmpeg.exe and ffprobe.exe in the same folder. Relay checks both programs and the available encoders.'}
];
const clean=value=>value.trim().replace(/^"([^"]+)"$/,'$1');
const groups=new WeakMap();
let pending=null;
export const settleSoftwareChanges=()=>pending?.promise||Promise.resolve();
const valueFor=(key,connection)=>connection?.[key==='comfy'?'url':'file']||'';
const ready=(key,connection)=>!!connection?.verified&&(key!=='comfy'||!!connection.models?.length);
const modelHelp='https://docs.comfy.org/tutorials/video/wan/wan2_2#wan2-2-ti2v-5b-hybrid-version-workflow-example';

function softwareRow({key,name,agent,icon:badge},{db,$,esc,icon,btn}){
 // Preserve in-progress input if a Codex status check rebuilds this page.
 const path=$('#'+key+'Path')?.value??valueFor(key,db[key]);
 const url=key==='comfy';
 const placeholder=url?'http://127.0.0.1:8000':'Browse or paste the full path to '+key+'.exe';
 return `<section class="softwareRow${key==='blender'?' localBlender':''}" data-software="${key}" tabindex="-1" aria-labelledby="${key}Label">
  <div class="softwareIdentity">
   <span class="softwareGlyph">${icon(badge)}</span>
   <div><label id="${key}Label" for="${key}Path">${name}</label><small>${agent}</small></div>
  </div>
  <div class="softwareFields">
   <div class="localControls">
    <select id="${key}Installations" data-local="installations" aria-label="Detected ${name} ${url?'servers':'installations'}" hidden></select>
    <input id="${key}Path" data-local="path" type="text" aria-label="${name} ${url?'local server address':'executable path'}" aria-describedby="${key}Hint ${key}Message" autocomplete="off" spellcheck="false" maxlength="2048" placeholder="${placeholder}" value="${esc(path)}">
    ${url?'':btn('local-browse','Browse…','folder','','aria-label="Browse for '+name+'"')}
    ${btn('local-test','Test connection','connections','','aria-label="Test connection to '+name+'" disabled')}
   </div>
   <div class="softwareMeta">
    <span id="${key}Status" class="tag grey" role="status">Scanning…</span>
    <span id="${key}Hint" class="hint softwareHint"></span>
    ${btn('local-forget','Forget connection','','ghost red','aria-label="Forget connection to '+name+'" hidden')}
   </div>
   <p id="${key}Message" role="status" hidden></p>
   ${url?`<div class="softwareModels" hidden>
    <span></span>
    <a href="${modelHelp}" target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer">Model setup ${icon('external')}</a>
   </div>`:''}
  </div>
 </section>`;
}

export function localSoftware(ctx){
 const {icon,btn}=ctx;
 return `<section class="panel pad localSoftware" id="localSoftware" tabindex="-1" aria-labelledby="softwareHeading">
  <div class="split wrap">
   <div class="row wrap"><span class="symbol">${icon('connections')}</span><h2 id="softwareHeading">Local software</h2><span class="tag grey" id="softwareCount"></span></div>
   ${btn('local-detect','Scan again','refresh','ghost','aria-label="Scan again for local software"')}
  </div>
  <div class="softwareList">${apps.map(app=>softwareRow(app,ctx)).join('')}</div>
  <p class="hint softwareNote">${icon('info')}<span>Test only software you trust. Successful tests save the connection on this PC. Scanning never launches an application.</span></p>
 </section>`;
}

function renderGroup(group){
 const {panel,views,ctx:{db}}=group;
 if(!panel.isConnected)return;
 const count=views.filter(v=>ready(v.key,db[v.key])).length;
 const counter=panel.querySelector('#softwareCount');
 counter.textContent=count+' of '+views.length+' ready';
 counter.className='tag'+(count?'':' grey');
 const scanning=views.some(v=>v.scanning);
 const scan=panel.querySelector('[data-act=local-detect]');
 scan.disabled=scanning||!!pending||views.some(v=>v.busy);
 scan.querySelector('span').textContent=scanning?'Scanning…':'Scan again';
 for(const view of views)render(view);
}

function details(view,saved){
 if(view.key==='blender')return 'Runs in a separate Blender process after you approve each script.';
 if(view.key==='ffmpeg')return [saved.encoder,saved.webm?'MP4 and WebM export':'MP4 export'].filter(Boolean).join(' · ');
 return [saved.gpu,saved.vram>0?Math.round(saved.vram*10)/10+' GB VRAM':'',...(saved.models||[])].filter(Boolean).join(' · ');
}

function render(view){
 const {root,key,group:{ctx:{db}},path,choices,files,busy,scanning,error,message}=view;
 const file=clean(path.value),saved=db[key],same=!!saved&&file===valueFor(key,saved);
 const url=key==='comfy',connected=same&&saved.verified;
 const status=root.querySelector('#'+key+'Status'),note=root.querySelector('#'+key+'Message');
 const missing=connected&&url&&!ready(key,saved);
 let label=url?'Enter server address':'Choose '+key+'.exe',color='grey';
 if(busy==='local-test')label='Testing…';
 else if(busy==='local-forget')label='Forgetting…';
 else if(view.failed){label='Test failed';color='red'}
 else if(connected){
  label=(missing?'Connected · Model needed':'Connected')+(saved.version?' · '+saved.version:'');
  color=missing?'gold':'';
 }
 else if(same){label='Test again';color='gold'}
 else if(file){label=files.includes(file)?'Detected · Test to connect':'Ready to test';color='gold'}
 else if(scanning)label='Scanning…';
 else if(!files.length)label=url?'No server found':'No installation found';
 if(status.textContent!==label)status.textContent=label;
 status.className='tag '+color;

 const hint=same&&!connected?'Verify the saved connection again before running.':
  saved&&!same?'The previous connection stays saved until a new test succeeds.':
  connected?details(view,saved):
  url&&!file&&!scanning?'Start a local ComfyUI build, then scan again or enter its address.':view.hint;
 const description=root.querySelector('#'+key+'Hint');
 description.textContent=hint;
 description.hidden=!hint||!!error||!!view.failed;
 if(url){
  const models=root.querySelector('.softwareModels');
  models.hidden=!missing||!!error;
  if(missing){
   const names=saved.missing||[],nodes=names.filter(s=>s.startsWith('ComfyUI node '));
   const files=names.filter(s=>!nodes.includes(s));
   const instructions=[];
   if(nodes.length)instructions.push('Update ComfyUI to add '+nodes.map(s=>s.slice(13)).join(', ')+'.');
   if(files.length)instructions.push('Open the Wan 2.2 5B template in ComfyUI and install '+files.join(', ')+'.');
   if(!instructions.length)instructions.push('Open the Wan 2.2 5B template in ComfyUI and install its models.');
   models.querySelector('span').textContent=instructions.join(' ')+' Then test again.';
  }
 }
 note.textContent=error||message||'';
 note.hidden=!note.textContent;
 note.className=error?'localError':'';
 const locked=!!(busy||pending);
 root.setAttribute('aria-busy',String(locked||scanning));
 path.title=file;
 path.disabled=choices.disabled=locked;
 const action=name=>root.querySelector('[data-act="local-'+name+'"]');
 const forget=action('forget'),test=action('test'),browse=action('browse');
 forget.hidden=!saved;
 forget.disabled=locked;
 test.disabled=locked||!file;
 test.classList.toggle('primary',!!file&&(!connected||missing||!!view.failed));
 test.querySelector('span').textContent=busy==='local-test'?'Testing…':'Test connection';
 if(browse){
  browse.disabled=locked;
  browse.querySelector('span').textContent=busy==='local-browse'?'Opening…':'Browse…';
 }
 choices.value=file;
 if(choices.selectedIndex<0)choices.value='';
 // One detected location already occupies the text field. The selector adds
 // value when there are alternatives or the user has typed a custom one.
 choices.hidden=choices.options.length<2||choices.options.length===2&&!!choices.value;
 choices.title=choices.value;
}

function fillChoices(view){
 const {choices,files,key,group:{ctx:{db}}}=view;
 const saved=valueFor(key,db[key]);
 const paths=[...new Set([saved,...files].filter(Boolean))];
 const name=path=>key==='comfy'?path.replace(/^http:\/\//,''):path.split(/[\\/]/).at(-2)||path;
 choices.replaceChildren(new Option(key==='comfy'?'Custom address':'Custom path',''));
 for(const path of paths){
  const label=paths.filter(other=>name(other)===name(path)).length>1?path:name(path);
  const item=new Option(label+(saved===path?' · Saved':''),path);
  item.title=path;
  choices.add(item);
 }
}

async function detect(view){
 const {root,path,key,group}=view;
 const seq=++view.seq;
 view.scanning=true;view.error=view.message='';view.failed=false;
 renderGroup(group);
 try{
  const result=await group.ctx.rpc(key+'Detect');
  if(!root.isConnected||seq!==view.seq)return;
  view.files=key==='comfy'?result.urls:result.files;
  if(!view.edited&&!valueFor(key,group.ctx.db[key])&&(!path.value||path.value===view.suggested)){
   view.suggested=view.files[0]||'';
   path.value=view.suggested;
  }
  fillChoices(view);
 }catch(e){
  if(seq===view.seq)view.error=e.message+(key==='comfy'?' You can enter the address manually.':' You can still browse or paste a path.');
 }finally{
  if(seq===view.seq){view.scanning=false;renderGroup(group)}
 }
}

export async function mountSoftware(ctx,focus=false){
 const panel=ctx.$('#localSoftware');
 if(!panel)return;
 const group={ctx,panel,views:[]};
 groups.set(panel,group);
 for(const app of apps){
  const root=panel.querySelector('[data-software="'+app.key+'"]');
  const path=root.querySelector('[data-local=path]'),choices=root.querySelector('[data-local=installations]');
  group.views.push({...app,root,group,path,choices,files:[],seq:0,edited:false});
 }
 if(focus){
  const target=group.views.find(v=>v.key===focus)?.root||panel;
  target.focus({preventScroll:true});
  target.scrollIntoView({block:'center'});
 }
 if(pending){
  renderGroup(group);
  const {key,promise}=pending;
  await promise;
  if(!panel.isConnected)return;
  group.views.find(v=>v.key===key).path.value=valueFor(key,ctx.db[key]);
 }
 group.views.forEach(fillChoices);
 await Promise.all(group.views.map(detect));
}

function viewOf(element){
 const group=groups.get(element.closest('#localSoftware'));
 return group?.views.find(v=>v.root.contains(element));
}

export function softwareChange(el){
 const view=viewOf(el);
 if(!view||view.busy||pending)return;
 if(el===view.choices){
  view.path.value=el.value;
  if(!el.value)view.path.focus();
 }
 view.edited=true;
 view.error=view.message='';
 view.failed=false;
 render(view);
}

async function save(view,forget,file){
 const {group:{ctx:{db,rpc,flush}},root,key}=view;
 await flush();
 if(!root.isConnected)return;
 const version=db.version;
 const data=await rpc(key+(forget?'Forget':'Test'),forget?{version}:{version,[key==='comfy'?'url':'file']:file});
 if(db.version!==version&&db.version!==data.version)
  throw Error('Settings changed while connecting. Reload Relay Studio to see the saved connection.');
 Object.assign(db,data);
 view.path.value=valueFor(key,db[key]);
 view.edited=!forget;
 view.message=forget?'Connection removed. '+view.name+' remains installed.':
   ready(key,db[key])?'Connection tested and saved.':'Server connection saved.';
 fillChoices(view);
}

export async function softwareAction(a,button,ctx){
 const group=groups.get(button.closest('#localSoftware'));
 if(!group||!group.panel.isConnected||pending)return;
 if(a==='local-detect')return Promise.all(group.views.map(detect));
 const view=viewOf(button);
 if(!view||view.busy)return;
 const file=clean(view.path.value);
 if(a==='local-test'&&!file){view.path.focus();return}
 view.busy=a;view.failed=false;
 view.message=view.error='';
 // Let a scan finish if Browse is canceled. A successful selection has
 // priority over discovery, even if discovery finishes later.
 if(a!=='local-browse'){++view.seq;view.scanning=false}
 renderGroup(group);
 try{
  if(a==='local-browse'){
   const result=await ctx.rpc(view.key+'Browse',{file});
   if(result.file&&view.root.isConnected){
    view.path.value=result.file;view.edited=true;view.error='';
   }
  }else if(a==='local-test'||a==='local-forget'){
   const task=save(view,a==='local-forget',file);
   pending={key:view.key,promise:task.catch(()=>{})};
   renderGroup(group);
   try{await task}finally{pending=null}
  }
 }catch(e){
  view.failed=a==='local-test';
  view.error=e.message;
  if(!view.root.isConnected)ctx.report(e);
 }finally{
  view.busy='';
  renderGroup(group);
 }
}
