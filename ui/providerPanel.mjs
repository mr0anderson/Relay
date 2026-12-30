import {providerIds,providerName,defaultModel} from './providers.mjs';

// Serialize edits because selection and model preferences share the design
// revision. Model discovery is a separate, optional network call.
let writes=Promise.resolve(), revision=0, reading=null;
export const settleProviderChanges=()=>writes;
const fieldId=id=>id==='openai'?'key':'key-'+id;
const savedHint=set=>set?'Key set · paste to replace':'Paste API key';
const selectedName=id=>({ollama:'Ollama local server',anthropic:'Anthropic Claude',xai:'xAI Grok'})[id]||providerName(id);
const modelOptions=(models,esc)=>models.map(id=>`<option value="${esc(id)}"></option>`).join('');

function providerRow(id,{db,esc,btn,ib}){
 const name=esc(selectedName(id)),checked=id===db.provider,stored=db.providers[id].hasKey;
 const attr=`data-provider="${id}"`;
 return `<div class="llmRow" ${attr}>
  <label class="check">
   <input type="checkbox" data-llm="active" ${attr} ${checked?'checked':''} aria-label="Use ${name}" aria-describedby="llmChoice">
   <span>${name}</span>
  </label>
  ${id==='ollama'?`<small class="llmLocal">No key needed · Uses Ollama on this PC at 127.0.0.1:11434</small>`:`
  <input id="${fieldId(id)}" type="password" aria-label="${name} API key" placeholder="${savedHint(stored)}" autocomplete="off" spellcheck="false" maxlength="4096" ${attr}>
  <div class="llmButtons">
   ${btn('llm-saveKey','Save','','ghost',attr+' aria-label="Save '+name+' API key"')}
   ${ib('llm-clearKey','Clear '+providerName(id)+' API key','close','ghost',attr+(stored?'':' hidden'))}
  </div>`}
 </div>`;
}

function status(db){
 const id=db.provider;
 if(!id)return 'No provider selected';
 if(id==='ollama')return 'Ollama · Local';
 return providerName(id)+(db.providers[id]?.hasKey?' · Key set':' · Key needed');
}
function modelHint(db){
 if(!db.provider)return '';
 if(!db.api)return 'Save your '+providerName(db.provider)+' key to load available models.';
 if(db.models.length)return db.models.length.toLocaleString()+' model ID'+(db.models.length===1?'':'s')+' loaded. Choose a compatible text model or enter its ID.';
 if(db.provider==='ollama')return 'Start Ollama on this PC and choose a locally installed model.';
 return 'Enter a text model ID or load the models available to your account.';
}
function modelBox(ctx){
 const {db,esc,btn}=ctx;
 const id=db.provider;
 if(!id)return '';
 const name=esc(selectedName(id)),waiting=reading?.provider===id;
 return `<div class="llmModelLine">
   <label for="providerModel">Default model <small>· ${name}</small></label>
   <div class="llmModelControls">
    <input id="providerModel" data-llm="model" data-provider="${id}" list="llmCatalog" value="${esc(db.providerModel||'')}" spellcheck="false" autocomplete="off" maxlength="160" placeholder="${esc(defaultModel(db)||'Enter a model ID')}">
    <datalist id="llmCatalog">${modelOptions(db.models,esc)}</datalist>
    ${btn('llm-models',waiting?'Loading…':'Load models','refresh','sm',`data-provider="${id}" ${!db.api||waiting?'disabled':''}`)}
   </div>
   <p class="hint" id="llmModelHint">${esc(modelHint(db))}</p>
  </div>`;
}

// Retain unsaved password inputs if another Connections card is refreshed.
// The typed values remain on their DOM nodes, never in the app state or HTML.
function keepDrafts($){
 const old=$('#llmPanel');
 if(!old)return;
 const drafts=[...old.querySelectorAll('input[type=password]')].filter(el=>el.value);
 if(drafts.length)queueMicrotask(()=>{
  if(old.isConnected)return;
  for(const el of drafts){
   const next=$('#'+el.id);
   if(next?.type==='password'&&!next.value)next.replaceWith(el);
  }
 });
}
export function providerPanel(ctx){
 const {db,$,esc,icon}=ctx;
 keepDrafts($);
 return `<section class="panel pad llmPanel" id="llmPanel" aria-labelledby="llmHeading">
  <div class="split wrap">
   <div class="row"><span class="symbol">${icon('key')}</span><h2 id="llmHeading">API providers</h2></div>
   <span id="llmStatus" role="status" class="tag ${db.provider?(db.api?'':'gold'):'grey'}">${esc(status(db))}</span>
  </div>
  <p class="sub" id="llmChoice">Check one provider for API text agents, revisions and API planning. Uncheck it to turn these off. Codex and connected tools have separate settings.</p>
  <div class="llmRows" role="group" aria-labelledby="llmHeading">${providerIds.map(id=>providerRow(id,ctx)).join('')}</div>
  <div class="llmModel" id="llmModel">${modelBox(ctx)}</div>
  <p class="hint llmPrivacy">Keys stay in memory until you quit. Saving a key does not test it. Provider charges may apply.</p>
 </section>`;
}

function selectOnly(root,id){
 for(const el of root.querySelectorAll('[data-llm="active"]'))el.checked=el.dataset.provider===id;
}
function refresh(ctx){
 const {db,$,esc}=ctx,root=$('#llmPanel');
 if(!root)return;
 selectOnly(root,db.provider);
 const badge=$('#llmStatus');
 badge.className='tag '+(db.provider?(db.api?'':'gold'):'grey');
 badge.textContent=status(db);
 for(const id of providerIds){
  const field=$('#'+fieldId(id));
  if(!field)continue;
  const set=db.providers[id].hasKey;
  field.placeholder=savedHint(set);
  field.closest('.llmRow').querySelector('[data-act="llm-clearKey"]').hidden=!set;
 }
 const current=$('#providerModel');
 if(!current||current.dataset.provider!==db.provider){
  $('#llmModel').innerHTML=modelBox(ctx);
 }else{
  // Preserve focus and typing when a request completes while editing a model.
  if(document.activeElement!==current)current.value=db.providerModel||'';
  current.placeholder=defaultModel(db)||'Enter a model ID';
  $('#llmCatalog').innerHTML=modelOptions(db.models,esc);
  $('#llmModelHint').textContent=modelHint(db);
  const load=root.querySelector('[data-act="llm-models"]'),waiting=reading?.provider===db.provider;
  load.disabled=!db.api||waiting;
  load.querySelector('span').textContent=waiting?'Loading…':'Load models';
 }
 root.removeAttribute('aria-busy');
}

function update(ctx,body,field=null){
 const {db,$,rpc,flush}=ctx;
 const stamp=++revision,raw=field?.value;
 const root=$('#llmPanel');
 root?.setAttribute('aria-busy','true');
 reading=null;
 const task=async()=>{
  try{
   await flush();
   const data=await rpc('provider',{...body,version:db.version});
   Object.assign(db,data);
   if(field&&field.value===raw)field.value='';
  }finally{
   if(stamp===revision)refresh(ctx);
  }
 };
 const done=writes.then(task);
 writes=done.catch(()=>{});
 return done;
}

export async function providerChange(el,ctx){
 const id=el.dataset.provider;
 if(!providerIds.includes(id))return;
 if(el.dataset.llm==='active'){
  const active=el.checked,root=el.closest('#llmPanel');
  selectOnly(root,active?id:'');
  const field=ctx.$('#'+fieldId(id));
  const key=active&&field?.value.trim();
  await update(ctx,{provider:id,active,...(key?{key}:{})},key?field:null);
 }else if(el.dataset.llm==='model'&&id===ctx.db.provider){
  const model=el.value.trim();
  el.value=model;
  if(model===ctx.db.providerModel)return;
  try{await update(ctx,{provider:id,model})}
  catch(err){
   if(el.isConnected&&el.value===model)el.value=ctx.db.providerModel||'';
   throw err;
  }
 }
}

export async function providerAction(action,button,ctx){
 const {db,$,rpc,notice}=ctx;
 const id=button.dataset.provider;
 if(!providerIds.includes(id))return;
 const field=$('#'+fieldId(id));
 if(action==='llm-saveKey'||action==='llm-clearKey'){
  if(!field)return;
  const clear=action==='llm-clearKey',key=field.value.trim();
  if(!clear&&!key){field.focus();throw Error('Enter a '+providerName(id)+' API key.')}
  await update(ctx,{provider:id,...(clear?{clear:true}:{key})},field);
  notice(providerName(id)+(clear?' key cleared.':db.provider===id?' key saved for this session.':' key saved. Check this provider to use it.'));
 }else if(action==='llm-models'){
  await settleProviderChanges();
  if(id!==db.provider||!db.api||!button.isConnected)return;
  if(field?.value.trim()){
   field.focus();
   throw Error('Save or remove the replacement key before loading models.');
  }
  const ticket={provider:id};
  reading=ticket;
  refresh(ctx);
  try{
   const data=await rpc('models',{provider:id});
   if(reading!==ticket||id!==db.provider)return;
   // Do not copy a design revision from a slow model-list request.
   db.models=data.models;
   if(!data.models.length)notice('No model IDs were returned. Enter an available model ID manually.');
  }catch(err){
   if(reading===ticket)throw err;
  }finally{
   if(reading===ticket){reading=null;refresh(ctx)}
  }
 }
}
