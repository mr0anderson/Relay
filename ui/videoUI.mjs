import {mediaKind,mediaNames,mediaLabels,mediaStep,nativePreset,mediaIssue,mediaSummary,mediaSettings,directInstructions,codexNames,isCloud} from './videoStep.mjs';
import {builtins} from './catalog.mjs';

export function changeRoute(s,value){
 const edit=mediaKind(s)==='edit',k=edit?'ffmpeg':'comfy';
 const role=builtins.find(p=>p.key===(edit?'video-editor':'video'));
 const copy={...s,write:false,config:false,web:false,shareFiles:false,tools:[],model:'',effort:''};
 delete copy.directApp;delete copy.media;delete copy.modelProvider;
 if(value==='custom'){
  copy.engine=role.engine;copy.requires=role.requires;
  copy.fields=structuredClone(role.fields);
  if(s.media&&s.instructions===nativePreset(s,s.media).instructions)copy.instructions=role.instructions;
  return copy;
 }
 if(value==='codex')return {...copy,engine:'codex',directApp:k,requires:codexNames[k],instructions:s.instructions.replace(/\{\{(goal|context|settings|last|note)\}\}/g,'').trim()||role.instructions.split('\n')[0]};
 const stock=!s.media&&(s.instructions===role.instructions||s.instructions===role.instructions.split('\n')[0]);
 return stock?nativePreset(copy,value):mediaStep(copy,value);
}

export function videoPanel(s,ctx){
 const {db,btn,esc,input,select}=ctx;
 const purpose=mediaKind(s);
 if(!purpose||!['video','tool','codex'].includes(s.engine)||s.blender||s.directApp==='blender')return null;
 const edit=purpose==='edit',inputs=purpose==='input',k=edit?'ffmpeg':'comfy';
 const route=s.media||((s.directApp||s.engine==='codex')?'codex':'custom');
 const options={...(edit?{ffmpeg:'FFmpeg · Local'}:{comfy:'ComfyUI · Local',omni:'Gemini Omni Flash · API',ltx:'LTX Video · API'}),custom:'Connected tool',codex:'Codex directly'};
 const title=inputs?'Media files':edit?'Editing engine':'Video engine';
 const fields=`<div class="grid">${input('name','Agent name',s.name,'Give this agent a name','maxlength="100"')}${inputs?'':select('videoRoute',title,options,route)}</div>`;
 const direct=route==='codex';
 const current=direct?k:route;
 const info=mediaIssue(s,db);
 const cloud=isCloud(current);
 const ready=cloud?db.videoKeys?.[current]:db[current]?.verified;
 const connected=ready?cloud?'Session key set':current==='comfy'?(db.comfy.models?.length?db.comfy.models.length+' compatible model'+(db.comfy.models.length===1?'':'s'):'Install a Wan model'):'Version '+db.ffmpeg.version:'Setup needed';
 const action=cloud?btn('videoAccounts',ready?'Manage key':'Set video key','key','sm ghost'):btn('goSoftware',ready?'Manage':'Connect','connections','sm ghost','data-software="'+current+'"');
 const add=inputs||route==='custom'?'':btn('addMedia','Add media files','plus','sm ghost');
 const line=inputs||route==='custom'?'':`<div class="blenderLine"><span>${esc(mediaNames[current])} · ${esc(connected)}</span>${action}</div>`;
 const warning=info&&ready?`<p class="hint mediaWarning">${esc(info)}</p>`:'';
 let summary='';
 if(!direct&&!inputs&&s.media){try{summary=mediaSummary(s)}catch{}}
 const details=summary?`<button class="videoSummary ghost" data-act="tab" data-key="parameters"><span>${esc(summary)}</span>${ctx.icon('next')}</button>`:'';
 const extra=direct?`<p class="hint">Relay passes the verified ${esc(codexNames[k])} location when available. Check access under Tools. Codex may need an existing MCP connection.</p>`:'';
 const custom=route==='custom';
 const controls=line+warning+details+extra+(inputs?'<p class="hint">Choose images, clips and audio in Runs. Each run gets its own copies in filename order.</p>':add);
 const help=s.media?`<p class="hint">${esc(mediaLabels[s.media])}</p>${line}${warning}
 ${edit?'<p class="hint">Use direct parents or select the agents in Routing. Files follow workflow order, then filename. A separate soundtrack uses the first audio file.</p>':inputs?'':'<p class="hint">Use Settings to choose the input mode. The first routed image becomes the reference. For paired frames, Relay selects the first and last image.</p>'}
 ${add}`:'';
 return {fields,controls,custom,direct,inputs,help,title:inputs?'File request':edit&&s.media?'Editing notes':s.media?'Video prompt':'',
  foot:inputs?'Files stay on this PC unless you approve a later handoff.':edit&&s.media?'Settings control FFmpeg. Notes are for your reference.':s.media?'Use {{goal}}, {{last}} or {{context}}. Review the final prompt in Runs.':''};
}
export function videoAccounts({db,btn,esc,icon}){
 const count=Object.values(db.videoKeys||{}).filter(Boolean).length;
 return `<details id="videoAccounts" class="panel pad videoAccounts"><summary><span class="symbol">${icon('video')}</span><h2>Video APIs</h2><span class="hint">${count?count+' key'+(count===1?'':'s')+' set':'Optional'}</span>${icon('chev')}</summary>
 <p class="hint">Only used when a Generate video agent selects one of these services. Keys stay in memory until you quit. Your text provider stays selected. Each approved job can incur charges.</p>
 <div class="videoServices">${['omni','ltx'].map(k=>`<div class="videoService"><label for="key-${k}">${esc(mediaNames[k])}</label>
 <div class="row gap4"><input type="password" id="key-${k}" placeholder="${db.videoKeys[k]?'Key set · paste to replace':k==='omni'?'Google Gemini API key':'LTX API key'}" autocomplete="off" spellcheck="false">
 ${btn('videoKey','Save','','sm','data-key="'+k+'"')}${db.videoKeys[k]?btn('videoClear','Clear','','sm ghost red','data-key="'+k+'"'):''}</div></div>`).join('')}</div></details>`;
}
export function directHelp(s,{btn,esc}){
 if(!s.directApp)return '';
 return `<details class="extraSetup"><summary>${esc(codexNames[s.directApp])} instructions for Codex</summary><p class="hint">${esc(directInstructions(s.directApp))}</p>
 ${btn('copyDirect','Copy instructions','copy','sm ghost')}</details>`;
}
export function fileRequest(q,{esc,btn}){
 return `<section class="request col inputRequest" data-request="${q.id}">
 <h3>${esc(q.title)}</h3><div>${esc(q.target)}</div><p class="hint">${esc(q.notice)}</p>
 <label for="pick-${q.id}">Images, videos or audio</label><input id="pick-${q.id}" type="file" multiple accept=".png,.jpg,.jpeg,.webp,.mp4,.m4v,.mov,.webm,.mkv,.wav,.mp3,.m4a,.aac,.flac,.ogg,.opus,.oga">
 <p class="hint">Up to 25 files, 1 GiB each and 4 GiB total. Use numbered filenames for clip order.</p>
 <p data-copy-status class="hint" role="status"></p><div class="row wrap">${btn('sendMedia','Copy and continue','check','primary')}${btn('deny','Decline and stop','','red')}</div></section>`;
}
export async function uploadMedia(button,token,rpc){
 const box=button.closest('[data-request]'),id=box.dataset.request,picker=box.querySelector('input'),out=box.querySelector('[data-copy-status]');
 const files=[...picker.files].sort((a,b)=>a.name.localeCompare(b.name,undefined,{numeric:true}));
 if(!files.length||files.length>25||files.some(f=>!f.size||f.size>1024**3)||files.reduce((n,f)=>n+f.size,0)>4*1024**3)throw Error('Choose 1–25 nonempty files, up to 1 GiB each and 4 GiB total.');
 if(files.some(f=>!picker.accept.split(',').includes('.'+f.name.split('.').at(-1).toLowerCase())))throw Error('Choose a supported image, video or audio file.');
 picker.disabled=true;
 try{
  for(const [i,f] of files.entries()){
   out.textContent='Copying '+(i+1)+' of '+files.length+' · '+f.name;
   const res=await fetch('/rpc/inputs',{method:'POST',headers:{'X-Relay':token,'X-Request':id,'X-Extension':f.name.split('.').at(-1).toLowerCase(),'Content-Type':'application/octet-stream'},body:f});
   const data=await res.json();if(!res.ok)throw Error(data.error);
  }
  await rpc('decide',{id,allow:true});
 }catch(e){button.hidden=true;out.textContent='Copy interrupted. Stop this run and select the files again.';throw e}
}
