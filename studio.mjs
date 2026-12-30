import {receiveInput} from './backend/videoJob.mjs';
import {testComfy,detectComfy,verifyComfy,selectComfyModel} from './backend/comfy.mjs';
import {testFFmpeg,verifyFFmpeg,browseFFmpeg,detectFFmpeg,ffmpegSettings} from './backend/ffmpeg.mjs';
import {mediaIssue,mediaSettings,isCloud} from './ui/videoStep.mjs';
import {detectBlender,browseBlender,testBlender,verifyBlender} from './backend/blenderConnection.mjs';
import http from 'node:http';
import fs from 'node:fs';
import {homedir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFile,spawn} from 'node:child_process';
import {randomBytes,randomUUID} from 'node:crypto';
import {normalizeLibrary,workflow} from './ui/schema.mjs';
import {Execution} from './backend/engine.mjs';
import {generatePlan} from './backend/planner.mjs';
import {makeTool} from './backend/tools.mjs';
import {codexStatus,codexLogin} from './backend/codex.mjs';
import {ProviderSession} from './backend/providerSession.mjs';
import {routedDesign,usesProvider,providerIssue} from './ui/providers.mjs';
import {downloadFile,listFiles} from './backend/artifacts.mjs';

if(Number(process.versions.node.split('.')[0])<22)throw Error('Relay Studio requires Node.js 22 or later.');
const root=fileURLToPath(new URL('./ui/',import.meta.url));
const data=path.join(process.env.LOCALAPPDATA||path.join(homedir(),'.local','share'),'RelayStudio');
const history=path.join(data,'history'),folder=path.join(data,'workspaces');
for(const dir of [data,history,folder])fs.mkdirSync(dir,{recursive:true,mode:0o700});
const settings=path.join(data,'studio.json');
const read=file=>JSON.parse(fs.readFileSync(file,'utf8'));
function store(file,obj,checkRevision){
  const tmp=file+'.'+randomUUID()+'.tmp';
  try{
    fs.writeFileSync(tmp,JSON.stringify(obj),{mode:0o600,flag:'wx'});
    checkRevision?.();
    fs.renameSync(tmp,file);
  }catch(error){fs.rmSync(tmp,{force:true});throw error}
}
// A migration backup is an exact copy, including unrecognized settings. Never
// overwrite a previous backup if someone restores an older library later.
function backup(raw){
  let file=path.join(data,'studio.v1.backup.json');
  try{fs.writeFileSync(file,raw,{mode:0o600,flag:'wx',flush:true})}
  catch(error){
    if(error.code!=='EEXIST')throw error;
    if(fs.readFileSync(file).equals(raw))return file;
    file=path.join(data,'studio.v1.backup.'+randomUUID()+'.json');
    fs.writeFileSync(file,raw,{mode:0o600,flag:'wx',flush:true});
  }
  if(!fs.readFileSync(file).equals(raw))throw Error('Could not verify the library backup. The original was left unchanged.');
  return file;
}
function commit(previous,changes){
  const next={...previous,...changes,version:randomUUID()};
  if(Buffer.byteLength(JSON.stringify(next))>15000000)throw Error('Workflow storage is full. Export and remove older designs.');
  store(settings,next,()=>{
    if(read(settings).version!==previous.version)throw Error('Another instance changed the library. Export unsaved work and reopen the app.');
  });
  return next;
}
function loadLibrary(){
  if(!fs.existsSync(settings)){
    const initial=workflow();
    const fresh={version:randomUUID(),designs:[initial],current:initial.id,tools:[],library:normalizeLibrary()};
    try{fs.writeFileSync(settings,JSON.stringify(fresh),{mode:0o600,flag:'wx'});return fresh}
    catch(error){if(error.code!=='EEXIST')throw error}
  }
  const raw=fs.readFileSync(settings);
  let old;
  try{
    old=JSON.parse(raw.toString('utf8'));
    if(typeof old?.version!=='string'||!old.version||!Array.isArray(old.tools)||!Array.isArray(old.designs)||
      !old.designs.some(w=>w.id===old.current)||new Set(old.designs.map(w=>w.id)).size!==old.designs.length||
      old.designs.some(w=>![1,2].includes(w.format)||!Array.isArray(w.steps)||!w.steps.length))throw Error();
  }catch{
    const copy=backup(raw);
    throw Error('Could not read the library. The original was left unchanged. A copy was saved at '+copy);
  }
  if(old.designs.every(w=>w.format===2))return old;
  backup(raw);
  // This is the user's own library, not an external import. Preserve step IDs,
  // trusted local connections, the selected workflow and unrelated settings.
  const designs=old.designs.map(w=>w.format===1?workflow(w):w);
  if(designs.some((w,i)=>w.format!==2||w.id!==old.designs[i].id||
    w.steps.length!==old.designs[i].steps.length||w.steps.some((s,j)=>s.id!==old.designs[i].steps[j].id)))
    throw Error('The library upgrade could not preserve workflow IDs. The original was left unchanged.');
  return commit(old,{designs});
}
let db=loadLibrary();
// Older format-2 libraries receive new field defaults in memory. Persist them
// with the next user edit, leaving existing files untouched during startup.
db.library=normalizeLibrary(db.library);
db.designs=db.designs.map(w=>workflow(w));
function update(changes){db=commit(db,changes)}
let active=null,tick=0,storageProblem='',lastSeen=Date.now();
const keys=new Map();
const session=new ProviderSession(db.providerPreferences,process.env.OPENAI_API_KEY);
function configureProvider(b){
  noRun();
  if(b.version!==undefined&&b.version!==db.version)throw Error('Settings changed in another window. Reload Relay Studio before changing providers.');
  const status=session.configure(b,providerPreferences=>update({providerPreferences}));
  return {...status,version:db.version};
}
const publicTools=()=>db.tools.map(t=>({...t,hasKey:keys.has(t.id)}));
const validId=s=>typeof s==='string'&&/^[a-f0-9-]{36}$/.test(s);
function brief(x){return {id:x.id,title:x.title,started:x.started,ended:x.ended,status:x.status,count:x.results.length}}
const fileOf=id=>{if(!validId(id))throw Error('Invalid run.');return path.join(history,id+'.json')};
let recents=[];
for(const file of fs.readdirSync(history)){
  if(!file.endsWith('.json')||!validId(file.slice(0,-5)))continue;
  try{
    const x=read(path.join(history,file));
    if(x.status==='running'){x.status='interrupted';for(const r of x.results)if(['queued','running','waiting'].includes(r.status))r.status='stopped'}
    recents.push(brief(x));
  }catch{console.warn('A history entry could not be read.')}
}
recents.sort((a,b)=>b.started-a.started);
const runs=()=>active?[brief(active.data),...recents]:recents;
function getRun(id){
  if(active&&id===active.data.id)return active.view();
  if(!recents.some(x=>x.id===id))throw Error('Run not found.');
  const data=read(fileOf(id));
  if(data.status==='running'){data.status='interrupted';for(const r of data.results)if(['queued','running','waiting'].includes(r.status))r.status='stopped'}
  return data;
}
function outputRun(id){
  if(!validId(id))throw Error('Invalid run.');
  const run=getRun(id);
  if(run.id!==id)throw Error('Run not found.');
  return run;
}
function saveRun(){
  if(!active)return;
  try{store(fileOf(active.data.id),active.data);storageProblem=''}catch{storageProblem='Could not save this run to disk. Export the result before closing.'}
}
let lastFinished;
// Connection paths belong to this PC only. The client cannot supply an executable
// in a workflow, a planning response or a run request.
let checking=false, browsing=false, verified=false;
async function restoreBlender(){
  const connection=db.blender;
  if(!connection)return;
  try {await verifyBlender(connection);if(db.blender===connection)verified=true}
  catch {if(db.blender===connection)verified=false}
}
const linked={comfy:false,ffmpeg:false};
let currentComfy=null;
const videoKeys=()=>({omni:keys.has('video-omni'),ltx:keys.has('video-ltx')});
const publicLink=k=>{
 const item=db[k];if(!item)return null;
 if(k==='ffmpeg')return {verified:linked.ffmpeg,file:item.file,version:item.version,encoder:item.encoder,webm:item.webm};
 return {...(currentComfy||item),verified:linked.comfy};
};
async function restoreLink(k){
 if(!db[k])return;
 try{
  if(k==='ffmpeg')await verifyFFmpeg(db.ffmpeg);
  else currentComfy=await verifyComfy(db.comfy,AbortSignal.timeout(6000));
  linked[k]=true;
 }catch{linked[k]=false}
}
await Promise.all([restoreBlender(),restoreLink('ffmpeg'),restoreLink('comfy')]);

async function changeMedia(k,b,forget){
 ensureCurrent(b);
 if(checking)throw Error('Wait for the connection test to finish.');
 checking=true;
 try{
  const c=forget?null:k==='comfy'?await testComfy(b.url):await testFFmpeg(b.file);
  ensureCurrent(b);
  update({[k]:c});
  linked[k]=!!c;
  if(k==='comfy')currentComfy=c;
  return {version:db.version,[k]:publicLink(k)};
 }finally{checking=false}
}
async function approvedSoftware(steps,b){
 const used=steps.filter(s=>s.when!=='off'&&(s.media||s.directApp));
 const result={};
 if(!used.length)return result;
 ensureCurrent(b);
 for(const k of ['comfy','ffmpeg','blender']){
  if(!used.some(s=>s.media===k||s.directApp===k))continue;
  const needs=used.some(s=>s.media===k);
  if(!db[k]&&!needs)continue;
  const connection=db[k];
  try{
   if(k==='comfy')result[k]=await verifyComfy(connection);
   else{await (k==='ffmpeg'?verifyFFmpeg:verifyBlender)(connection);result[k]=connection}
  }catch(e){
   if(b.version===db.version){if(k==='blender')verified=false;else linked[k]=false}
   throw e;
  }
  ensureCurrent(b);
 }
 for(const s of used.filter(s=>s.media)){
  const k=s.media;
  if(k==='comfy')selectComfyModel(result.comfy,mediaSettings(s));
  if(k==='ffmpeg')ffmpegSettings(s.fields);
  const issue=mediaIssue(s,{videoKeys:videoKeys(),[k]:{...result[k],verified:true}});
  if(issue)throw Error(issue);
 }
 ensureCurrent(b);
 return result;
}
function publicBlender(){
 return db.blender?{file:db.blender.file,version:db.blender.version,verified}:null;
}
function ensureCurrent(b){
 noRun();
 if(!b.version||b.version!==db.version)throw Error('Settings changed. Reload Relay Studio and try again.');
}
async function setBlender(b,forget=false){
 ensureCurrent(b);
 if(checking)throw Error('A Blender connection test is already running.');
 checking=true;
 try{
  const blender=forget?null:await testBlender(b.file);
  ensureCurrent(b);
  update({blender});verified=!!blender;
  return {version:db.version,blender:publicBlender()};
 }finally{checking=false}
}
async function start(b){
  if(active)throw Error('Another workflow is running.');
  const design=routedDesign(workflow(b.design),session.status());
  const local=design.steps.some(s=>s.blender&&s.when!=='off');
  if(local){
    if(!verified||!db.blender)throw Error('Test Blender in Connections → Local software first.');
    ensureCurrent(b);
    try{await verifyBlender(db.blender)}catch(error){if(b.version===db.version)verified=false;throw error}
    ensureCurrent(b);
  }
  const software=design.steps.some(s=>s.when!=='off'&&(s.directApp||s.media))?await approvedSoftware(design.steps,b):{};
  if(active)throw Error('Another workflow is running.');
  const api=design.steps.filter(usesProvider);
  const runKeys=new Map(keys);
  if(api.length){
    const secret=session.activeKey(b.provider);
    if(secret)runKeys.set(session.selected,secret);
    for(const step of api){
      session.checkModel(step.model);
      const error=providerIssue(step,session.selected);
      if(error)throw Error(step.name+' · '+error);
    }
  }
  for(const s of design.steps.filter(s=>s.when!=='off'&&['api','tool','video'].includes(s.engine))){
    for(const t of db.tools.filter(t=>s.tools.includes(t.id)))if(t.auth&&t.auth!=='none'&&!keys.has(t.id))throw Error('Add the session credential for '+t.name+' in Connections.');
  }
  const task=new Execution({design,software,blender:local?db.blender:null,refs:b.refs,tools:db.tools,keys:runKeys,provider:session.selected||'openai',folder,onChange:()=>{tick++}});
  active=task;
  tick++;
  saveRun();
  task.run().catch(()=>{task.data.status='failed';task.data.ended=Date.now()}).finally(()=>{
    saveRun();lastFinished=task.data;recents.unshift(brief(task.data));active=null;tick++;lastSeen=Date.now();
  });
  return {id:task.data.id};
}
const token=randomBytes(32).toString('hex');
let host,link;
function desktopEnv(){
  return Object.fromEntries(Object.entries(process.env).filter(([k])=>
    /^(systemroot|systemdrive|windir|temp|tmp|userprofile|username|userdomain|localappdata|appdata|programfiles|programfiles\(x86\)|programw6432|programdata|path|homedrive|homepath|comspec|pathext)$/i.test(k)));
}
function ensureKey(raw){
  if(typeof raw!=='string'||!/^[!-~]{1,4096}$/.test(raw.trim()))throw Error('Enter a valid secret with no spaces.');
  return raw.trim();
}
function noRun(){
  if(active)throw Error('Wait for the current run to finish or stop it first.');
  if(planning)throw Error('Finish or cancel the workflow draft first.');
}
let planning=null;
const recentPlans=[];
async function plan(b,res){
  if(planning)throw Error('A draft is being generated. Wait for it to finish or cancel it first.');
  const {id,task,engine,target,model='',toolIds=[],customIds=[]}=b;
  if(typeof id!=='string'||!/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(id))throw Error('Invalid draft request ID.');
  if(!['api','codex','local'].includes(engine))throw Error('Choose a workflow planner.');
  if(target!==undefined&&!['api','codex'].includes(target))throw Error('Choose a supported agent provider.');
  if(typeof task!=='string'||!task.trim()||task.length>32000)throw Error('Describe your task in 1–32,000 characters.');
  if(typeof model!=='string'||model.length>160||model.trim()&&!/^[a-zA-Z0-9][a-zA-Z0-9.:_/-]*$/.test(model.trim()))throw Error('Choose a valid planner model ID.');
  session.checkModel(model);
  const key=engine==='api'?session.activeKey(b.provider):undefined;
  if(!Array.isArray(toolIds)||toolIds.length>100||toolIds.some(x=>!db.tools.some(t=>t.id===x)))throw Error('Choose a connected tool from the list.');
  // Pass only the names and IDs explicitly selected for this draft. Connection
  // settings, previous workflows, run history and credentials stay local.
  const tools=db.tools.filter(t=>toolIds.includes(t.id)).map(({id,name})=>({id,name}));
  if(!Array.isArray(customIds)||customIds.length>100||customIds.some(k=>!db.library.custom.some(c=>c.key===k)))throw Error('Choose a saved custom agent from the list.');
  // Keep the presence of a saved binding visible to the local compiler, even
  // when its tool wasn't selected. It must not substitute a different tool.
  const custom=db.library.custom.filter(c=>customIds.includes(c.key)).map(c=>({...c,tools:c.tools.map(t=>toolIds.includes(t)?t:'')}));
  if(engine!=='local'){
    const now=Date.now();
    while(recentPlans.length&&recentPlans[0]<=now-60000)recentPlans.shift();
    if(recentPlans.length>=15)throw Error('Too many planning requests. Wait a minute before retrying.');
    recentPlans.push(now);
  }
  const controller=new AbortController();
  planning={id,controller};
  const disconnect=()=>controller.abort();
  res.once('close',disconnect);
  try{
    const result=await generatePlan({task,engine,target,model:model.trim(),tools,custom,signal:controller.signal,
      key,provider:session.selected||'openai',providerModel:session.model,localBlender:verified,media:{comfy:linked.comfy&&!!currentComfy?.models?.length,ffmpeg:linked.ffmpeg, ...videoKeys()}});
    controller.signal.throwIfAborted();
    // Saving a design and starting a run remain separate, explicit commands.
    return result;
  }catch(error){
    if(controller.signal.aborted)throw Error('Draft generation cancelled.');
    throw error;
  }finally{
    res.off('close',disconnect);
    planning=null;
    lastSeen=Date.now();
  }
}
async function command(route,b,res){
  switch(route){
    case 'videoKey':{
      noRun();
      if(!isCloud(b.kind))throw Error('Unknown video service.');
      const slot='video-'+b.kind;
      if(b.clear)keys.delete(slot);else keys.set(slot,ensureKey(b.secret));
      return {videoKeys:videoKeys()};
    }
    case 'ffmpegDetect':return {files:await detectFFmpeg()};
    case 'comfyDetect':return {urls:await detectComfy()};
    case 'ffmpegTest':return changeMedia('ffmpeg',b,false);
    case 'ffmpegForget':return changeMedia('ffmpeg',b,true);
    case 'comfyTest':return changeMedia('comfy',b,false);
    case 'comfyForget':return changeMedia('comfy',b,true);
    case 'blenderDetect':return {files:await detectBlender()};
    case 'ffmpegBrowse':case 'blenderBrowse':{
      if(browsing)throw Error('A file dialog is already open.');
      browsing=true;
      try{return {file:await (route==='ffmpegBrowse'?browseFFmpeg:browseBlender)(b.file||'')}}finally{browsing=false}
    }
    case 'blenderTest':return setBlender(b);
    case 'blenderForget':return setBlender(b,true);
    case 'init':return {...db,ffmpeg:publicLink('ffmpeg'),comfy:publicLink('comfy'),videoKeys:videoKeys(),blender:publicBlender(),tools:publicTools(),...session.status(),runs:runs(),active:active?.data.id||'',data};
    case 'save':{
      if(b.version!==db.version)throw Error('This design changed in another window. Export your edits and reload.');
      if(!Array.isArray(b.designs)||!b.designs.length||b.designs.length>100)throw Error('Keep 1–100 workflows in the library.');
      const designs=b.designs.map(w=>workflow(w));
      if(new Set(designs.map(d=>d.id)).size!==designs.length||!designs.some(d=>d.id===b.current))throw Error('Invalid workflow selection.');
      const library=b.library===undefined?db.library:normalizeLibrary(b.library);
      for(const design of designs)for(const step of design.steps)session.checkModel(step.model);
      for(const agent of library.custom)session.checkModel(agent.model);
      update({designs,current:b.current,library});return {version:db.version};
    }
    case 'codex':return codexStatus();
    case 'login':return codexLogin();
    case 'provider':return configureProvider(b);
    // Compatibility for earlier local OpenAI clients.
    case 'key':return configureProvider(b.clear?{provider:'openai',clear:true}:{provider:'openai',key:b.key,active:true});
    case 'models':return session.load(b.provider);
    case 'tool':{
      noRun();
      const old=db.tools.find(t=>t.id===b.tool?.id);
      const t=await makeTool(b.tool,old);
      noRun();
      if(db.tools.some(x=>x.name===t.name&&x.id!==t.id))throw Error('That tool name is already in use.');
      const secret=b.secret?ensureKey(b.secret):'';
      if(db.tools.length>=100&&!old)throw Error('Remove a tool before adding another.');
      update({tools:[...db.tools.filter(x=>x.id!==t.id),t]});
      if(t.auth&&t.auth!=='none'&&secret)keys.set(t.id,secret);
      else if(b.clear||old?.url!==t.url||old?.auth!==t.auth)keys.delete(t.id);
      return {tools:publicTools(),version:db.version};
    }
    case 'removeTool':noRun();update({tools:db.tools.filter(x=>x.id!==b.id)});keys.delete(b.id);return {tools:publicTools(),version:db.version};
    case 'plan':return plan(b,res);
    case 'cancelPlan':{
      if(!planning||planning.id!==b.id)return {cancelled:false};
      planning.controller.abort();
      return {cancelled:true};
    }
    case 'start':return start(b);
    case 'watch':return b.tick===tick?{tick}:{tick,runs:runs(),active:active?.view()||null,storageProblem};
    case 'run':return lastFinished?.id===b.id?lastFinished:getRun(b.id);
    case 'files':return listFiles(folder,outputRun(b.id));
    case 'decide':if(!active)throw Error('This run has finished.');active.decide(b);tick++;return {};
    case 'stop':active?.stop();return {};
    case 'delete':{
      if(!recents.some(x=>x.id===b.id))throw Error('Select a finished run.');
      fs.rmSync(fileOf(b.id),{force:true});recents=recents.filter(x=>x.id!==b.id);if(lastFinished?.id===b.id)lastFinished=null;tick++;return {runs:runs()};
    }
    case 'folder':{
      if(process.platform!=='win32')throw Error('Folder shortcuts require Windows.');
      let dir=data;
      if(b.id){if(!runs().some(x=>x.id===b.id))throw Error('Select a run.');dir=path.join(folder,b.id);if(!fs.existsSync(dir))throw Error('This run has no local files.')}
      execFile(path.join(process.env.SystemRoot,'explorer.exe'),[dir],{env:desktopEnv()},()=>{});return {};
    }
    case 'quit':noRun();setTimeout(()=>process.exit(0),300);return {};
    default:throw Error('Unknown local command.');
  }
}
const assets=new Map([['/videoStep.mjs','videoStep.mjs'],['/videoUI.mjs','videoUI.mjs'],['/video.css','video.css'],['/blenderStep.mjs','blenderStep.mjs'],['/localSoftware.mjs','localSoftware.mjs'],['/localSoftware.css','localSoftware.css'],['/','index.html'],['/style.css','style.css'],['/builder.css','builder.css'],['/app.mjs','app.mjs'],['/presets.mjs','presets.mjs'],['/schema.mjs','schema.mjs'],['/graph.mjs','graph.mjs'],['/layout.mjs','layout.mjs'],['/outputs.mjs','outputs.mjs'],['/icon.svg','icon.svg'],['/catalog.mjs','catalog.mjs'],['/agents.mjs','agents.mjs'],['/agents.css','agents.css'],['/studio.css','studio.css'],['/providers.mjs','providers.mjs'],['/providerPanel.mjs','providerPanel.mjs'],['/providerPanel.css','providerPanel.css'],['/toolTemplates.mjs','toolTemplates.mjs'],['/toolDescriptions.mjs','toolDescriptions.mjs']]);
const mime={html:'text/html',mjs:'text/javascript',css:'text/css',svg:'image/svg+xml'};
const server=http.createServer(async(req,res)=>{
  const reply=(status,body,type='application/json')=>{
    res.writeHead(status,{'Content-Type':type+'; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff',
      'Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' blob:; media-src blob:; connect-src 'self'; base-uri 'none'; object-src 'none'; frame-ancestors 'none'; form-action 'none'",
      'Referrer-Policy':'no-referrer','Cross-Origin-Resource-Policy':'same-origin','X-Frame-Options':'DENY'});
    res.end(type==='application/json'?JSON.stringify(body):body);
  };
  if(req.headers.host!==host)return reply(403,{error:'Unrecognized address.'});
  try{
    if(req.method==='GET'&&assets.has(req.url)){
      const file=assets.get(req.url);
      return reply(200,fs.readFileSync(path.join(root,file)),mime[file.split('.').pop()]);
    }
    if(req.method==='POST'&&req.url==='/rpc/inputs'&&req.headers['x-relay']===token&&req.headers.origin==='http://'+host&&req.headers['content-type']==='application/octet-stream'){
      lastSeen=Date.now();
      return reply(200,await receiveInput(active,req));
    }
    if(req.method!=='POST'||!req.url.startsWith('/rpc/')||req.headers['x-relay']!==token||req.headers.origin!=='http://'+host||req.headers['content-type']!=='application/json')return reply(403,{error:'Reopen Relay Studio from the launcher.'});
    lastSeen=Date.now();
    const chunks=[];let size=0;
    for await(const buf of req){size+=buf.length;if(size>16000000)throw Error('This request exceeds 16 MB.');chunks.push(buf)}
    const body=JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if(req.url==='/rpc/file')return await downloadFile(folder,outputRun(body.id),body.path,res);
    const result=await command(req.url.slice(5),body,res);
    reply(200,result);
  }catch(e){reply(400,{error:e.message||'Local command failed.'})}
});
function launch(){
  if(process.platform!=='win32'||process.argv.includes('--no-open'))return;
  const edge=[process.env['ProgramFiles(x86)'],process.env.ProgramFiles,process.env.LOCALAPPDATA].filter(Boolean).map(d=>path.join(d,'Microsoft','Edge','Application','msedge.exe')).find(p=>fs.existsSync(p));
  const open=()=>execFile(path.join(process.env.SystemRoot,'explorer.exe'),[link],{env:desktopEnv()},()=>{});
  if(!edge)return open();
  const child=spawn(edge,['--app='+link,'--window-size=1360,940'],{detached:true,windowsHide:false,stdio:'ignore',env:desktopEnv()});
  child.on('error',open);child.unref();
}
server.listen(0,'127.0.0.1',()=>{
  host='127.0.0.1:'+server.address().port;
  link='http://'+host+'/#'+token;
  console.log('\n  Relay Studio   /   Local session\n\n  Keep this window open while working.\n  If the app does not open, paste this private session link in Edge.\n\n  '+link+'\n\n  Press Ctrl+C to exit.\n');
  launch();
});
let lastHeartbeat=Date.now();
setInterval(()=>{
  const now=Date.now();
  // Give an editor that was suspended along with Windows time to reconnect.
  if(now-lastHeartbeat>90000)lastSeen=now;
  lastHeartbeat=now;
  if(!active&&!planning&&now-lastSeen>30*60*1000)process.exit(0);
  if(active)saveRun();
},15000).unref();
for(const sig of ['SIGINT','SIGTERM'])process.on(sig,()=>{active?.stop();planning?.controller.abort();setTimeout(()=>process.exit(0),600)});
