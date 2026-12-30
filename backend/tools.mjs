import {spawn} from 'node:child_process';
import path from 'node:path';
import {stat} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {saveVideo} from './media.mjs';
import {extract} from '../ui/outputs.mjs';

const limit=128*1024;
const string=(x,max)=>{if(typeof x!=='string'||x.length>max||x.includes('\0'))throw Error('Invalid tool field.');return x.trim()};
export async function makeTool(t,existing){
  const name=string(t.name,48),description=string(t.description,1000);
  if(!/^[A-Za-z][A-Za-z0-9_-]*$/.test(name)||!description)throw Error('Use a name starting with a letter, with no spaces. Include a description.');
  const tool={id:existing?.id||randomUUID(),name,description,type:t.type};
  // This remembers only the source of the suggestion, never a permission.
  const key=t.templateKey??existing?.templateKey;
  if(key){
    if(typeof key!=='string'||!/^[a-zA-Z][a-zA-Z0-9_-]{0,79}$/.test(key))throw Error('Choose a valid agent template.');
    tool.templateKey=key;
  }
  if(t.type==='exe'){
    const file=string(t.file,1024);
    if(process.platform!=='win32'||!/^([a-z]:\\).+\.exe$/i.test(file)||file.slice(2).includes(':')||!(await stat(file).catch(()=>null))?.isFile())throw Error('Choose an existing Windows .exe with a full, local drive path.');
    if(/^(cmd|pwsh|powershell|wscript|cscript|mshta|wsl|bash|sh|rundll32|regsvr32)\.exe$/i.test(path.win32.basename(file)))throw Error('Choose a dedicated application or adapter instead of a command shell.');
    if(!Array.isArray(t.args)||t.args.length>32||t.args.some(a=>typeof a!=='string'||a.length>2048||a.includes('\0')))throw Error('Arguments must be a JSON array of up to 32 strings.');
    return {...tool,file,args:t.args};
  }
  if(!['GET','POST','JSON'].includes(t.type))throw Error('Unsupported tool type.');
  let url;
  try{url=new URL(string(t.url,2048))}catch{throw Error('Enter the complete endpoint URL.')}
  if(url.username||url.password||url.hash||!(url.protocol==='https:'||url.protocol==='http:'&&['127.0.0.1','[::1]','localhost'].includes(url.hostname)))throw Error('Use an HTTPS URL without embedded credentials or fragments. HTTP is allowed for localhost only.');
  const param=string(t.param||'input',64);
  if(!/^[A-Za-z][A-Za-z0-9_.-]*$/.test(param))throw Error('Enter a valid parameter name.');
  if(!['none','bearer','x-api-key'].includes(t.auth))throw Error('Unsupported authentication.');
  return {...tool,url:url.href,param,auth:t.auth};
}
export function prepare(t,input){
  if(typeof input!=='string'||input.length>128000)throw Error('Tool input exceeds 128,000 characters.');
  if(t.type==='exe')return {title:'Run a local application',target:t.file+'\nFixed arguments: '+JSON.stringify(t.args),payload:input,notice:'This program runs under your Windows account outside the Codex sandbox. Review the program and all input. The program can change files and access the network.'};
  const url=new URL(t.url);
  let payload='';
  if(t.type==='GET'){
    url.searchParams.set(t.param,input);
    if(url.href.length>8192)throw Error('This GET request exceeds 8,192 characters. Use a smaller input or a POST connector.');
  }else if(t.type==='JSON'){
    try{payload=JSON.stringify(JSON.parse(input))}catch{throw Error('This endpoint requires a JSON value as its input.')}
  }else payload=JSON.stringify({[t.param]:input});
  return {title:'Send an API request',target:(t.type==='GET'?'GET ':'POST ')+url.href,payload,notice:'Authentication: '+t.auth+'. Check the full destination, content and potential effects. The response can be sent to a model.'};
}
async function request(t,action,key,signal,video,cwd){
  if(t.auth!=='none'&&!key)throw Error('Reconnect the session credential for '+t.name+'.');
  const headers={Accept:video?'video/mp4, video/webm, application/json, text/plain':'application/json, text/plain'};
  if(t.auth==='bearer')headers.Authorization='Bearer '+key;
  if(t.auth==='x-api-key')headers['X-API-Key']=key;
  const post=t.type!=='GET';
  if(post)headers['Content-Type']='application/json';
  const res=await fetch(action.target.slice(action.target.indexOf(' ')+1),{method:post?'POST':'GET',headers,body:post?action.payload:undefined,signal,redirect:'error'});
  if(!res.ok){await res.body?.cancel();throw Error('Tool '+t.name+' returned HTTP '+res.status+'.')}
  if(video){
    const saved=await saveVideo(res,cwd,signal);
    if(saved)return saved;
  }
  let size=0;const chunks=[];
  if(res.body)for await(const chunk of res.body){
    size+=chunk.length;
    if(size>limit)throw Error('Tool response exceeded 128 KiB.');
    chunks.push(chunk);
  }
  const output=Buffer.concat(chunks).toString('utf8');
  if(video)return videoReply(output,key,false);
  return (key?output.replaceAll(key,'[redacted]'):output)||'Success (empty response)';
}
function videoReply(reply,key,local){
  // Decode escaped URLs in provider JSON, then use the same inert link parser
  // as the Final tab. Never fetch a returned URL or poll a job automatically.
  let output=reply;
  try{output=JSON.stringify(JSON.parse(reply))}catch{ /* Plain text reply. */ }
  if(key)output=output.replaceAll(key,'[redacted]');
  if(extract(output).links.length)return output;
  const note=local?'The local program finished. Look for its output in Files & links.':
    'No video file or link was returned. Check the provider for job status.';
  return output.trim()?note+'\n\n'+output:note;
}
function launch(t,input,cwd,signal){
  return new Promise((resolve,reject)=>{
    const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>/^(systemroot|windir|temp|tmp|userprofile|localappdata|appdata|programfiles|programdata|path|homedrive|homepath)$/i.test(k)));
    const child=spawn(t.file,t.args,{cwd,signal,windowsHide:true,env,shell:false,stdio:['pipe','pipe','ignore']});
    const chunks=[];let size=0;
    child.stdout.on('data',b=>{
      size+=b.length;
      if(size>limit){child.kill();reject(Error('Application output exceeds 128 KiB.'));return}
      chunks.push(b);
    });
    child.on('error',reject);
    child.once('close',code=>code===0?resolve(Buffer.concat(chunks).toString('utf8')||'Success (no standard output)'):reject(Error('Application exited with code '+code+'.')));
    child.stdin.on('error',e=>{if(e.code!=='EPIPE')reject(e)});
    child.stdin.end(input,'utf8');
  });
}
export async function invoke(t,input,{approve,secret,cwd,signal,video=false}){
  const action=prepare(t,input);
  if(video)action.notice+=' This video request may incur charges from your provider.';
  await approve(action);
  signal.throwIfAborted();
  const timeout=AbortSignal.any([signal,AbortSignal.timeout(video?1800000:120000)]);
  if(t.type==='exe'){
    const output=await launch(t,input,cwd,timeout);
    return video?videoReply(output,secret,true):output;
  }
  return request(t,action,secret,timeout,video,cwd);
}
