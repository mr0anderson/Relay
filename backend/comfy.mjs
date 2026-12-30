// Relay's integrated adapter talks only to an already-running local ComfyUI.
// It never starts installers, uses a cloud token, accepts a graph from a step,
// contacts a hostname, follows redirects or interrupts the entire Comfy queue.
import {request} from 'node:http';
import {randomBytes,randomUUID} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {lstat,mkdir,readdir,realpath} from 'node:fs/promises';
import path from 'node:path';
import {saveVideo} from './media.mjs';
import {nodeNames,inventory,selectComfyModel,buildComfyGraph} from './comfyGraph.mjs';
export {selectComfyModel};

const MiB=1024*1024;
const invalid='Enter a local ComfyUI address such as http://127.0.0.1:8188 with no path, password or query.';
const unreachable='Cannot reach ComfyUI. Start a local build and check its address in Connections → Local software.';
const offline='The ComfyUI server stopped responding. Check its queue before starting another job.';
const field=(v,max=100)=>typeof v==='string'?v.replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g,'').trim().slice(0,max):'';
const token=()=>'relay_'+randomBytes(16).toString('hex');
const timeout=(signal,ms)=>signal?AbortSignal.any([signal,AbortSignal.timeout(ms)]):AbortSignal.timeout(ms);
export function comfyURL(value){
 const match=typeof value==='string'&&value.length<=128&&/^(?:http:\/\/)?(127\.0\.0\.1|localhost|\[::1\]):([1-9]\d{0,4})\/?$/i.exec(value.trim());
 if(!match||+match[2]>65535)throw Error(invalid);
 return 'http://'+(match[1]==='[::1]'?'[::1]':'127.0.0.1')+':'+match[2];
}

// Direct sockets avoid system/environment HTTP proxies, even on Windows.
function send(base,route,{signal,data,type='application/json',bytes}={}){
 const [,host,port]=/^http:\/\/(127\.0\.0\.1|\[::1\]):(\d+)$/.exec(comfyURL(base));
 const body=bytes||(data!==undefined?Buffer.from(JSON.stringify(data)):null);
 return new Promise((resolve,reject)=>{
  const req=request({
   hostname:host==='[::1]'?'::1':host,port,agent:false,path:route,signal,
   method:body?'POST':'GET',headers:body?{'Content-Type':type,'Content-Length':body.length}:{}
  },res=>{
   if(res.statusCode<200||res.statusCode>=300){
    res.destroy();
    reject(Object.assign(Error('ComfyUI returned HTTP '+res.statusCode+'.'),{status:res.statusCode}));
   }else resolve(res);
  });
  req.once('error',reject);req.end(body);
 });
}
async function json(base,route,{signal,ms=12000,max=MiB,...rest}={}){
 const res=await send(base,route,{signal:timeout(signal,ms),...rest});
 const chunks=[];let total=0;
 for await(const c of res){
  total+=c.length;
  if(total>max)throw Error('The local ComfyUI response was too large.');
  chunks.push(c);
 }
 const answer=JSON.parse(Buffer.concat(chunks).toString('utf8'));
 if(!answer||typeof answer!=='object'||Array.isArray(answer))throw Error('Unrecognized ComfyUI response.');
 return answer;
}
async function stats(base,signal,ms){
 const data=await json(base,'/system_stats',{signal,ms});
 const version=field(data.system?.comfyui_version,48);
 if(!/^\d+\.\d+(?:\.\d+)?[.a-z0-9+_-]*$/i.test(version)||!Array.isArray(data.devices))throw Error(unreachable);
 const first=data.devices[0],gpu=field(first?.name)||'Unknown device';
 const memory=first?.vram_total;
 const vram=first?.type!=='cpu'&&Number.isFinite(memory)&&memory>0?Math.round(memory/2**30*10)/10:0;
 return {version,gpu,vram};
}
export async function detectComfy(){
 const possibilities=['http://127.0.0.1:8000','http://127.0.0.1:8188'];
 return (await Promise.all(possibilities.map(async url=>{
  try{await stats(url,null,1700);return url}catch{return null}
 }))).filter(Boolean);
}
async function probe(value,signal){
 const url=comfyURL(value);
 const limit=timeout(signal,20000);
 let details;
 try{details=await stats(url,limit,5000)}
 catch{signal?.throwIfAborted();throw Error(unreachable)}
 // Ask only about the core nodes this adapter uses. /object_info with no
 // class filter may also include unrelated custom nodes and private asset names.
 const info=Object.create(null);
 try{
  for(let n=0;n<nodeNames.length;n+=4){
   await Promise.all(nodeNames.slice(n,n+4).map(async key=>{
    const data=await json(url,'/object_info/'+key,{signal:limit,max:8*MiB});
    if(data[key]?.input)info[key]=data[key];
   }));
  }
 }catch{
  signal?.throwIfAborted();
  throw Error('ComfyUI answered, but its local node inventory was unavailable. Check the local API and update ComfyUI.');
 }
 if(!info.UNETLoader&&!info.CLIPLoader&&!info.VAELoader)throw Error('The server did not expose ComfyUI model loaders. Check the local build and address.');
 const inv=inventory(info);
 const {models,missing,webm,flf}=inv;
 return {public:{url,...details,models,missing,webm,flf},inv};
}
export async function testComfy(url,signal){return (await probe(url,signal)).public}
export async function verifyComfy(connection,signal){
 if(!connection?.url)throw Error('Test ComfyUI in Connections → Local software first.');
 return testComfy(connection.url,signal);
}

function reference(image){
 const bytes=image?.bytes;
 if(!Buffer.isBuffer(bytes)||bytes.length<16||bytes.length>32*MiB)
  throw Error('Select an earlier PNG, JPEG or WebP of up to 32 MiB.');
 const png=bytes.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex'));
 const jpg=bytes[0]===255&&bytes[1]===216&&bytes[2]===255;
 const webp=bytes.toString('latin1',0,4)==='RIFF'&&bytes.toString('latin1',8,12)==='WEBP';
 if(!png&&!jpg&&!webp)throw Error('The reference is not a readable PNG, JPEG or WebP image.');
 const type=png?'image/png':jpg?'image/jpeg':'image/webp';
 if(image.mime&&image.mime!==type)throw Error('The reference content does not match the image type.');
 return {bytes,name:token()+(png?'.png':jpg?'.jpg':'.webp'),type};
}
async function upload(base,{bytes,name,type},signal){
 // Always generate a new input name. Never pass an agent path or overwrite
 // a user's existing file. Only accept the exact name back from ComfyUI.
 const boundary='----'+token();
 const start='--'+boundary+'\r\nContent-Disposition: form-data; name="image"; filename="'+name+'"\r\nContent-Type: '+type+'\r\n\r\n';
 const end='\r\n--'+boundary+'\r\nContent-Disposition: form-data; name="type"\r\n\r\ninput\r\n--'+boundary+'--\r\n';
 const body=Buffer.concat([Buffer.from(start),bytes,Buffer.from(end)]);
 try{
  const result=await json(base,'/upload/image',{signal,ms:60000,type:'multipart/form-data; boundary='+boundary,bytes:body});
  if(result.name!==name||result.subfolder||result.type!=='input')throw Error();
 }catch{
  signal.throwIfAborted();
  throw Error('ComfyUI could not accept the reference image. Check its input directory and image format.');
 }
}
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
async function cancelJob(base,id){
 // Modern per-job cancellation also stops a running job. For older servers,
 // only remove our own pending entry. An untargeted interrupt is never safe.
 if(!uuid.test(id))return;
 try{
  const res=await send(base,'/api/jobs/'+id+'/cancel',{signal:AbortSignal.timeout(2000),data:{}});
  res.destroy();
 }catch{
  try{
   const res=await send(base,'/queue',{signal:AbortSignal.timeout(2000),data:{delete:[id]}});
   res.destroy();
  }catch{/* An unreachable server cannot be interrupted. */}
 }
}
export function outputFile(item,prefix,format){
 const extension=format==='WebM'?'.webm':'.mp4';
 if(!/^relay_[a-f0-9]{32}$/.test(prefix))throw Error('Invalid video job.');
 const result=item?.outputs?.['20'];
 // SaveVideo and SaveWEBM use PreviewVideo. Depending on the ComfyUI version
 // this is exposed in the images or videos list.
 const files=[result?.images,result?.videos,result?.gifs].filter(Array.isArray).flat();
 const valid=files.find(f=>f?.type==='output'&&!f.subfolder&&typeof f.filename==='string'&&
  f.filename.startsWith(prefix+'_')&&f.filename.endsWith(extension)&&
  /^\d{1,12}_?$/.test(f.filename.slice(prefix.length+1,-extension.length)));
 if(!valid)throw Error('ComfyUI finished without a matching video. Check its output folder and the SaveVideo node.');
 return valid.filename;
}

async function waitForOutput(base,id,prefix,format,signal,onEvent){
 const start=Date.now();
 let nextReport=0,failures=0,checkJobs=true;
 for(;;){
  await delay(1800,null,{signal});
  let history;
  try{
   history=await json(base,'/history/'+id,{signal,max:4*MiB});
   failures=0;
  }catch{
   signal.throwIfAborted();
   if(++failures>=4)throw Error(offline);
   onEvent('Reconnecting to ComfyUI without resubmitting the job');
   continue;
  }
  const item=history[id];
  if(item){
   const status=item.status||{};
   if(status.status_str==='error'||status.completed===false){
    const failure=(Array.isArray(status.messages)?status.messages:[]).find(m=>m?.[0]==='execution_error')?.[1];
    if(/out of memory|outofmemory/i.test(String(failure?.exception_type)+' '+String(failure?.exception_message)))
      throw Error('ComfyUI ran out of memory. Reduce resolution or duration, or use Wan 2.2 5B.');
    throw Error('ComfyUI stopped the video job. Check its execution history, installed model files and GPU memory.');
   }
   return outputFile(item,prefix,format);
  }
  if(Date.now()>=nextReport){
   let state='Waiting for ComfyUI';
   if(checkJobs){
    try{
     const job=await json(base,'/api/jobs/'+id,{signal,ms:3500,max:2*MiB});
     if(job.status==='running'||job.status==='in_progress')state='Generating in ComfyUI';
     else if(job.status==='pending'||job.status==='queued')state='Queued in ComfyUI';
    }catch{signal.throwIfAborted();checkJobs=false}
   }
   onEvent(state+' · '+Math.floor((Date.now()-start)/1000)+' s');
   nextReport=Date.now()+8500;
  }
 }
}
async function outputFolder(cwd){
 if(typeof cwd!=='string'||!path.isAbsolute(cwd)||process.platform==='win32'&&!/^[a-z]:[\\/]/i.test(cwd))
  throw Error('Choose a local agent folder for ComfyUI.');
 const full=path.resolve(cwd);
 let cursor=path.parse(full).root;
 if(cursor===full)throw Error('Invalid agent folder.');
 for(const segment of full.slice(cursor.length).split(path.sep)){
  cursor=path.join(cursor,segment);
  try{await mkdir(cursor,{mode:0o700})}catch(e){if(e.code!=='EEXIST')throw e}
  if(!(await lstat(cursor)).isDirectory()||path.relative(cursor,await realpath(cursor))!=='')
   throw Error('ComfyUI needs an ordinary local output directory without links.');
 }
 if((await readdir(full)).length)throw Error('Start a fresh run for this video.');
}
async function download(base,filename,format,cwd,signal){
 const query=new URLSearchParams({filename,type:'output',subfolder:''});
 const stop=timeout(signal,180000);
 const stream=await send(base,'/view?'+query,{signal:stop});
 try{
  // Some Windows MIME databases report an unknown type. The name above is
  // verified, and saveVideo independently checks binary headers and size.
  const mime=stream.headers['content-type']?.split(';')[0].trim().toLowerCase();
  const expected=format==='WebM'?'video/webm':'video/mp4';
  if(mime&&mime!=='application/octet-stream'&&mime!==expected)throw Error('Unexpected ComfyUI video type.');
  const headers=new Headers({'content-type':expected,'content-length':stream.headers['content-length']||'0'});
  const body={cancel:()=>stream.destroy(),[Symbol.asyncIterator]:()=>stream[Symbol.asyncIterator]()};
  return await saveVideo({body,headers},cwd,stop);
 }finally{stream.destroy()}
}

export async function runComfy({connection,prompt,settings,image,endImage,cwd,signal,onEvent=()=>{}}){
 signal?.throwIfAborted();
 if(!connection?.url)throw Error('Test ComfyUI in Connections → Local software before running.');
 const limit=AbortSignal.timeout(2*60*60*1000);
 const stop=signal?AbortSignal.any([signal,limit]):limit;
 let job='',base='',done=false;
 try{
  const model=selectComfyModel(connection,settings);
  const local={...settings,model};
  const first=local.mode!=='Text to video'?reference(image):null;
  const last=local.mode==='First and last frames'?reference(endImage):null;
  onEvent('Checking local ComfyUI and '+model);
  const {public:current,inv}=await probe(connection.url,stop);
  base=current.url;
  if(connection.version&&current.version!==connection.version)throw Error('The ComfyUI version changed. Test the connection again.');
  const prefix=token();
  const graph=buildComfyGraph({inventory:inv,prompt,settings:local,input:first?.name,last:last?.name,
    prefix,seed:randomBytes(6).readUIntBE(0,6)});
  await outputFolder(cwd);
  if(first){
   onEvent(last?'Sending two approved reference images to ComfyUI':'Sending the approved reference image to ComfyUI');
   await upload(base,first,stop);
   if(last)await upload(base,last,stop);
  }
  onEvent('Submitting '+model+' to ComfyUI');
  job=randomUUID();
  let queued;
  try{
   queued=await json(base,'/prompt',{signal:stop,ms:60000,data:{prompt:graph,prompt_id:job,client_id:randomUUID()}});
  }catch(e){
   stop.throwIfAborted();
   if(e.status===400)throw Error('ComfyUI rejected the workflow. Update its core nodes and check the installed Wan models.');
   throw Error(offline);
  }
  if(typeof queued.prompt_id!=='string'||!uuid.test(queued.prompt_id))throw Error('ComfyUI did not return a valid job ID. Check its queue before retrying.');
  job=queued.prompt_id;
  onEvent('Queued in ComfyUI');
  const filename=await waitForOutput(base,job,prefix,local.format,stop,onEvent);
  done=true;
  onEvent('Saving the completed '+local.format);
  let result;
  try{result=await download(base,filename,local.format,cwd,stop)}
  catch(e){
   stop.throwIfAborted();
   if(/256 MiB|header/.test(e.message))throw Error(e.message+' Check the ComfyUI output directory.');
   throw Error('Unable to retrieve the finished clip. Check the ComfyUI output folder for '+filename+'.');
  }
  return {text:model+' · '+local.width+' × '+local.height+' · '+local.duration+' s · '+local.fps+' fps\n'+result};
 }catch(e){
  if(job&&!done)await cancelJob(base,job);
  signal?.throwIfAborted();
  if(limit.aborted)throw Error('The ComfyUI job reached the two-hour limit. Check its queue, then try a shorter or smaller clip.');
  if(e.code)throw Error('ComfyUI could not use this output folder or connection. Check the run folder and local server.');
  throw e;
 }
}

