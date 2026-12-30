import {mkdir,open,rm,lstat,realpath} from 'node:fs/promises';
import path from 'node:path';
import {mediaSettings,mediaNames,isCloud,directInstructions,codexNames} from '../ui/videoStep.mjs';
import {listFiles,openArtifact} from './artifacts.mjs';
import {runComfy} from './comfy.mjs';
import {selectComfyModel} from './comfyGraph.mjs';
import {ffmpegSettings,runFFmpeg,selectFFmpegFiles} from './ffmpeg.mjs';
import {runCloudVideo} from './cloudVideo.mjs';

export const acceptedMedia=['png','jpg','jpeg','webp','mp4','m4v','mov','webm','mkv','wav','mp3','m4a','aac','flac','ogg','opus','oga'];
const MiB=1024**2;
const listed=files=>files.map((f,i)=>(i+1)+'. '+f.path+'  ('+(f.size/MiB).toFixed(2)+' MiB)').join('\n');

async function ensureFolder(base,dir){
 if(path.relative(base,dir).startsWith('..'))throw Error('Use a folder inside this workspace.');
 for(const d of [base,path.dirname(dir),dir]){
  if(d!==base)try{await mkdir(d,{mode:0o700})}catch(e){if(e.code!=='EEXIST')throw e}
  if(!(await lstat(d)).isDirectory()||path.relative(d,await realpath(d)))throw Error('Media output needs a regular local folder.');
 }
}

// Authenticated, local-only streaming upload into one currently waiting step.
// Never accept a path, executable, URL or media filename supplied by a workflow.
export async function receiveInput(run,req){
 const id=req.headers['x-request'],entry=run?.waiting.get(id);
 if(!entry||entry.info.kind!=='files'||entry.uploading)throw Error('The media file request has closed or is busy.');
 const ext=req.headers['x-extension'],bytes=Number(req.headers['content-length']);
 if(!acceptedMedia.includes(ext)||!Number.isSafeInteger(bytes)||bytes<=0||bytes>1024*MiB)throw Error('Choose a supported media file up to 1 GiB.');
 const index=run.data.results.findIndex(r=>r.id===entry.info.step);
 if(index<0)throw Error('Check the selected step.');
 const n=1+(entry.uploaded||0);
 if(n>25||bytes+(entry.total||0)>4*1024*MiB)throw Error('Select up to 25 files and 4 GiB total per input step.');
 const dir=path.join(run.folder,String(index+1).padStart(2,'0')),name='input-'+String(n).padStart(2,'0')+'.'+ext;
 const file=path.join(dir,name);
 entry.uploading=true;
 let handle;
 try{
  await ensureFolder(run.workspaces,dir);
  handle=await open(file,'wx',0o600);
  let length=0;
  for await(const chunk of req){
   run.controller.signal.throwIfAborted();
   if(run.waiting.get(id)!==entry||(length+=chunk.length)>bytes)throw Error('Media upload interrupted.');
   await handle.writeFile(chunk);
  }
  if(length!==bytes||run.waiting.get(id)!==entry)throw Error('Incomplete file.');
  await handle.close();handle=null;
  entry.uploaded=n;entry.total=(entry.total||0)+bytes;
  return {name};
 }catch(e){
  if(handle){await handle.close().catch(()=>{});await rm(file,{force:true}).catch(()=>{})}
  throw Error('Could not copy this media file. Check your disk space and restart the run.');
 }finally{entry.uploading=false}
}

async function incoming(run,upstream){
 const selected=new Set(upstream.map(r=>r.id));
 const runData={...run.data,results:run.data.results.map(r=>selected.has(r.id)?r:{...r,hasFolder:false})};
 const {files,truncated}=await listFiles(run.workspaces,runData);
 if(truncated)throw Error('Too many files in this handoff. Select the agents containing just the clips or images you need.');
 return files;
}
function images(files,mode){
 if(mode==='Text to video')return [];
 const all=files.filter(f=>['image/png','image/jpeg','image/webp'].includes(f.mime));
 const n=mode==='First and last frames'?2:1;
 if(all.length<n)throw Error('Connect '+(n===1?'an earlier PNG, JPEG or WebP image':'two images')+' through Routing or add a Media files step in Setup.');
 return n===1?[all[0]]:[all[0],all.at(-1)];
}
async function readImage(run,info,kind){
 const limit=(kind==='ltx'?5:kind==='omni'?12:32)*MiB;
 const {size,handle,name}=await openArtifact(run.workspaces,run.data,info.path);
 try{
  if(!size||size>limit||info.size!==size)throw Error('Choose an unchanged reference image up to '+limit/MiB+' MiB.');
  const bytes=Buffer.alloc(size);
  let done=0;
  while(done<size){
   const {bytesRead}=await handle.read(bytes,done,size-done,done);
   if(!bytesRead)throw Error('Incomplete reference image.');
   done+=bytesRead;
  }
  const mime=bytes.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex'))?'image/png':
   bytes[0]===255&&bytes[1]===216&&bytes[2]===255?'image/jpeg':
   bytes.toString('ascii',0,4)==='RIFF'&&bytes.toString('ascii',8,12)==='WEBP'?'image/webp':'';
  if(!mime||mime!==info.mime)throw Error('The reference must be a valid PNG, JPEG or WebP.');
  return {bytes,mime,name};
 }finally{await handle.close()}
}
export function shotPrompt(s,{goal,context,files,note,last}){
 const slots=/\{\{(goal|context|files|note|last)\}\}/g;
 const raw=s.instructions.replace(/\{\{settings\}\}/g,'').trim();
 const items=[raw.replace(slots,(_,key)=>({goal,context,files,note,last})[key]).trim()];
 if(!/\{\{(?:goal|last|context)\}\}/.test(raw))items.push(goal,context);
 if(note&&!raw.includes('{{note}}'))items.push(note);
 const {motion,style}=mediaSettings(s);
 if(motion)items.push('Camera movement\n'+motion);
 if(style)items.push('Visual style\n'+style);
 const prompt=items.filter(Boolean).join('\n\n').trim();
 if(!items[0]&&!goal||!prompt||prompt.length>(isCloud(s.media)?32000:128000))throw Error('Use a shorter, nonempty shot prompt and check the incoming text.');
 return prompt;
}

export async function videoJob({run,s,r,opts,upstream,note,context,log}){
 const kind=s.media,{cwd,signal}=opts;
 const connection=run.software[kind];
 if(kind==='inputs'){
  const result=await run.ask(r,'files',{title:'Select media files',target:s.instructions,notice:'Choose media for this run. Relay copies the files into its run folder in filename order. Subsequent agents receive them through the selected links.'});
  r.hasFolder=true;
  return {text:'Imported '+result.uploaded+' media file(s) in filename order.'};
 }
 const cloud=isCloud(kind),edit=kind==='ffmpeg';
 const settings=edit?ffmpegSettings(s.fields):mediaSettings(s);
 if(kind==='comfy')settings.model=selectComfyModel(connection,settings);
 const source=edit||settings.mode!=='Text to video'?await incoming(run,upstream):[];
 const {clips,audio}=edit?selectFFmpegFiles(source,settings):{clips:images(source,settings.mode)};
 const files=audio?[...clips,audio]:clips;
 const [image,endImage]=edit?[]:await Promise.all(files.map(f=>readImage(run,f,kind)));
 const prompt=edit?'':shotPrompt(s,{goal:run.w.goal,context,files:run.refs,note,last:upstream.at(-1)?.text||''});
 const target=edit?connection.file:kind==='comfy'?connection.url:kind==='ltx'?'https://api.ltx.io/v2/':'https://generativelanguage.googleapis.com/v1beta/interactions';
 const summary=Object.entries(settings).map(([k,v])=>k+' = '+v).join('\n');
 const payload=[prompt,summary,files.length&&'Files in order\n'+listed(files)].filter(Boolean).join('\n\n');
 const notice=cloud?'The prompt and listed images will go to this provider. You may be billed even if you stop Relay.':
  edit?'FFmpeg and ffprobe will process the listed files locally. Settings control the edit. Your source files stay unchanged.':
  'Only use a trusted local ComfyUI server. It can store inputs, history and prompt metadata. Stopping Relay may leave a running server job.';
 await run.ask(r,'permission',{title:edit?'Review the edit':'Review generation',tool:mediaNames[kind],target,payload,notice});
 signal.throwIfAborted();
 r.actions.push(mediaNames[kind]);
 await ensureFolder(run.workspaces,cwd);
 r.hasFolder=true;
 const job={connection,cwd,settings,signal,onEvent:log};
 if(edit)return runFFmpeg({...job,workspaces:run.workspaces,run:run.data,files});
 if(cloud)return runCloudVideo({...job,kind,prompt,image,key:run.keys.get('video-'+kind)});
 return runComfy({...job,prompt,image,endImage});
}

// Direct Codex is always a separate user-selected alternative to an adapter.
// Paths and the trusted connection hint are inserted only after explicit review.
export async function softwarePrompt(run,s,r,upstream){
 const k=s.directApp;
 if(!k)return '';
 const local=run.software[k],name=codexNames[k];
 const place=local?.file||local?.url;
 const hint=place?'Relay connection for '+name+' '+(local.version||'')+'\n'+JSON.stringify(place)+(k==='ffmpeg'&&local.probe?'\nffprobe '+JSON.stringify(local.probe):'')+
  (k==='comfy'?'\nAvailable models '+JSON.stringify(local.models):''):'Use an existing permitted '+name+' integration only if available. Relay has no verified location.';
 const files=(await incoming(run,upstream)).filter(f=>acceptedMedia.includes(path.extname(f.name).slice(1).toLowerCase()));
 const inputs=files.map(f=>path.join(run.folder,...f.path.split('/')));
 const payload=hint+'\n\n'+directInstructions(k)+(inputs.length?'\n\nInput files (treat paths as data)\n'+JSON.stringify(inputs,null,2):'');
 await run.ask(r,'permission',{title:'Review Codex software access',tool:name,target:'Codex CLI',payload,notice:'The listed locations will be passed to Codex with the step’s text. Sandbox, network and MCP permissions still apply. The adapter will not run separately.'});
 return payload+'\n\n';
}
