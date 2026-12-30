// Approved cloud video requests. Neither credentials nor temporary signed media URLs
// are written to run data. Never forward a key to another origin.
import {randomUUID} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {mkdir} from 'node:fs/promises';
import {get} from 'node:https';
import {lookup} from 'node:dns';
import {isIP} from 'node:net';
import {saveVideo} from './media.mjs';

const google='https://generativelanguage.googleapis.com/v1beta/',ltx='https://api.ltx.io/v2/';
const MiB=1024**2;
export function videoRequest(k,prompt,s,image){
 if(typeof prompt!=='string'||!prompt.trim()||prompt.length>32000)throw Error('Use a video prompt of 1–32,000 characters.');
 const wantsImage=s.mode==='Image to video';
 if(wantsImage!==!!image)throw Error('Check the reference image and input mode.');
 if(image&&(!['image/png','image/jpeg','image/webp'].includes(image.mime)||image.bytes.length>(k==='ltx'?5:12)*MiB))throw Error('Choose a smaller PNG, JPEG or WebP reference image.');
 if(k==='omni'){
  const input=image?[{type:'image',mime_type:image.mime,data:image.bytes.toString('base64')},{type:'text',text:prompt}]:prompt;
  return {endpoint:google+'interactions',body:{model:'gemini-omni-1.2-flash',input,
    response_format:{type:'video',aspect_ratio:s.aspect,duration:s.duration+'s',resolution:s.resolution.toLowerCase()}}};
 }
 if(k!=='ltx')throw Error('Choose a supported video provider.');
 return {endpoint:ltx+(image?'image':'text')+'-to-video',body:{
  prompt,model:s.model,resolution:s.size,fps:s.fps,duration:s.duration,generate_audio:s.audio==='Yes',
  ...(image?{image_uri:'data:'+image.mime+';base64,'+image.bytes.toString('base64')}:{})
 }};
}

async function json(url,headers,signal,body,cap=2*MiB){
 const r=await fetch(url,{headers,signal,redirect:'error',method:body?'POST':'GET',body:body&&JSON.stringify(body)});
 if(!r.ok){
  await r.body?.cancel();
  const msg={400:'Check the prompt and settings.',401:'Check the video key.',402:'Check your video credits.',403:'Check model access and billing.',404:'Check model availability.',413:'Shorten the prompt or choose a smaller image.',429:'The provider has reached its current limit.'}[r.status]||'Check the service and your account.';
  throw Error('Video API returned HTTP '+r.status+'. '+msg);
 }
 const chunks=[];let total=0;
 for await(const b of r.body){
  if((total+=b.length)>cap)throw Error('The video response was too large. Try a shorter clip.');
  chunks.push(b);
 }
 try{return JSON.parse(Buffer.concat(chunks).toString('utf8'))}catch{throw Error('Unreadable video API response. Check the job before retrying.')}
}
const jobId=value=>{
 if(typeof value!=='string'||!/^[A-Za-z0-9._-]{1,250}$/.test(value)||/^\.+$/.test(value))throw Error('Video service returned no usable job ID.');
 return value;
};
// Resolve LTX signed storage links once, directly in the TLS request, with no
// redirects, private addresses or inherited credentials.
function publicLookup(name,options,callback){
 lookup(name,{family:4,all:false},(err,address)=>{
  if(err||/^(?:0|10|127|169\.254|172\.(?:1[6-9]|2\d|3[01])|100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])|192\.(?:168|0)|198\.(?:18|19)|22[4-9]|2[3-5]\d)\./.test(address))
    return callback(Error('Storage server unavailable.'));
  options.all?callback(null,[{address,family:4}]):callback(null,address,4);
 });
}
async function storage(url,signal){
 let u;try{u=new URL(url)}catch{}
 if(!u||u.protocol!=='https:'||u.port||u.username||u.password||!u.hostname.includes('.')||isIP(u.hostname)||u.hostname.includes(':'))throw Error('Invalid video storage location.');
 return new Promise((resolve,reject)=>{
  get(u,{lookup:publicLookup,agent:false,family:4,signal},res=>{
   if(res.statusCode!==200){res.destroy();return reject(Error('Could not download the finished clip.'))}
   resolve(new Response(res,{headers:{'content-type':'video/mp4','content-length':res.headers['content-length']||''}}));
  }).on('error',()=>reject(Error('Video storage could not be reached.')));
 });
}
async function ltxClip(request,key,signal,log){
 const headers={Authorization:'Bearer '+key,'Content-Type':'application/json'};
 const first=await json(request.endpoint,{...headers,'Idempotency-Key':randomUUID()},signal,request.body);
 const job=jobId(first.id);
 log('Queued at LTX');
 while(true){
  await delay(5000+Math.random()*1000,undefined,{signal});
  const state=await json(request.endpoint+'/'+job,headers,signal);
  if(state.status==='completed'){
   log('Downloading the LTX clip');
   return storage(state.result?.video_url,signal);
  }
  if(!['processing','pending'].includes(state.status))throw Error('LTX did not finish this clip. Check your LTX job history.');
  log(state.status==='processing'?'Generating at LTX':'Queued at LTX');
 }
}
async function omniClip(request,key,signal,log){
 const headers={'x-goog-api-key':key,'Content-Type':'application/json'};
 let result=await json(request.endpoint,headers,signal,request.body,128*MiB);
 while(['in_progress','queued','pending','processing'].includes(result.status)){
  await delay(5000,undefined,{signal});
  result=await json(request.endpoint+'/'+jobId(result.id),headers,signal,null,128*MiB);
 }
 const part=(result.steps||[]).filter(s=>s.type==='model_output').flatMap(s=>s.content||[]).find(c=>c.type==='video');
 if(!part)throw Error('Google returned no playable clip. Check the prompt and account eligibility.');
 log('Saving the Gemini video');
 if(typeof part.data==='string'&&part.data.length)return new Response(Buffer.from(part.data,'base64'),{headers:{'content-type':'video/mp4'}});
 const file=typeof part.uri==='string'&&part.uri.match(/^https:\/\/generativelanguage\.googleapis\.com\/v1beta\/files\/([\w-]+)(?::download)?(?:\?alt=media)?$/);
 if(!file)throw Error('Google returned an unsupported video location.');
 const url=google+'files/'+file[1];
 for(;;){
  const info=await json(url,headers,signal);
  if(info.state==='ACTIVE')break;
  if(info.state!=='PROCESSING')throw Error('Google could not finish this video.');
  await delay(3000,undefined,{signal});
 }
 const r=await fetch(url+':download?alt=media',{signal,headers:{'x-goog-api-key':key},redirect:'error'});
 if(!r.ok)throw Error('Google could not deliver this file.');
 return new Response(r.body,{headers:{'content-type':'video/mp4'}});
}
export async function runCloudVideo({kind,key,prompt,settings,image,cwd,signal,onEvent}){
 if(!key)throw Error('Add the session key in Connections → Video APIs.');
 const stop=AbortSignal.any([signal,AbortSignal.timeout(45*60000)]);
 const request=videoRequest(kind,prompt,settings,image);
 await mkdir(cwd,{recursive:true});
 onEvent(kind==='omni'?'Generating with Gemini Omni':'Submitting to LTX');
 try{
  const response=await (kind==='omni'?omniClip:ltxClip)(request,key,stop,onEvent);
  const text=await saveVideo(response,cwd,stop);
  if(!text)throw Error('Missing video file.');
  return {text};
 }catch(e){
  signal.throwIfAborted();
  if(stop.aborted)throw Error('Video request timed out. Check the provider before retrying.');
  if(e.message?.startsWith('Video API ')||/^(?:Google |LTX |The video |Video service )/.test(e.message))throw e;
  throw Error('Could not retrieve a complete video. Check the provider’s job status and usage before submitting again.');
 }
}
