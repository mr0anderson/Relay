import {test} from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import {mkdtemp,realpath,readFile,rm} from 'node:fs/promises';
import {Readable} from 'node:stream';
import {generatePlan} from '../backend/planner.mjs';
import {mediaSettings,mediaStep,directInstructions,mediaIssue} from '../ui/videoStep.mjs';
import {changeRoute} from '../ui/videoUI.mjs';
import {localStep} from '../ui/blenderStep.mjs';
import {id,normalizeStep,workflow,validate} from '../ui/schema.mjs';
import {receiveInput,softwarePrompt,shotPrompt} from '../backend/videoJob.mjs';
import {videoRequest} from '../backend/cloudVideo.mjs';
import {listFiles} from '../backend/artifacts.mjs';
const plan=async task=>(await generatePlan({engine:'local',task,localBlender:true,media:{comfy:true,ffmpeg:true}})).design;
const step=k=>mediaStep({id:id(),name:'Video',preset:k==='ffmpeg'?'video-editor':'video',parents:[]},k);

test('Two planned ComfyUI shots go to a single FFmpeg editor',async()=>{
 const design=await plan('Create two clips using ComfyUI then use FFmpeg to assemble the video');
 const shots=design.steps.filter(s=>s.media==='comfy');
 const edit=design.steps.at(-1);
 assert.equal(shots.length,2);
 assert.equal(edit.media,'ffmpeg');
 assert.deepEqual(edit.parents,shots.map(s=>s.id));
 assert.ok(design.steps.every(s=>!s.write&&!s.config&&!s.shareFiles&&!s.tools.length));
 assert.equal(shotPrompt(shots[0],{goal:'Do not repeat',last:'One shot'}).startsWith('One shot'),true);
 validate(workflow(design,true),[]);
});
test('Editing existing clips uses a file request and a local cut or dissolve',async()=>{
 const {steps}=await plan('Join my clips with FFmpeg using a crossfade');
 assert.deepEqual(steps.map(s=>s.media),['inputs','ffmpeg']);
 assert.equal(mediaSettings(steps[1]).transition,'Crossfade');
});
test('Animation handoff to FFmpeg requests an MP4 from the Blender adapter',async()=>{
 const {steps}=await plan('Create a 3D Blender animation then use FFmpeg');
 const scene=steps.find(s=>s.blender);
 assert.equal(scene.fields.find(f=>f.key==='outputFormat').value,'MP4');
 assert.equal(steps.at(-1).media,'ffmpeg');
 assert.deepEqual(steps.at(-1).parents,[scene.id]);
});
test('Photo workflow needs a picker and a compatible image model',async()=>{
 const {steps}=await plan('Animate my image in ComfyUI');
 const shot=steps.find(s=>s.media==='comfy');
 assert.ok(shot.parents.includes(steps.find(s=>s.media==='inputs').id));
 assert.equal(mediaSettings(shot).mode,'Image to video');
 assert.match(mediaIssue(shot,{comfy:{verified:true,models:['Wan 2.2 14B T2V']}}),/Wan model/);
 assert.equal(mediaIssue(shot,{comfy:{verified:true,models:['Wan 2.2 5B']}}),'');
});
test('Media imports discard local paths and block mixed direct permissions',()=>{
 const s={...step('comfy'),file:'bad',url:'bad',key:'bad',command:'bad'};
 const w=workflow({format:2,steps:[s]},true);
 for(const key of ['file','url','command','key'])assert.ok(!(key in w.steps[0]));
 for(const extra of [{write:true},{config:true},{tools:[id()]},{directApp:'ffmpeg'}]){
  assert.throws(()=>workflow({format:2,steps:[{...s,...extra}]},true));
 }
});
test('Video request fields are provider-specific and reference inputs are mandatory in image mode',()=>{
 for(const k of ['omni','ltx']){
  const s=step(k);
  const settings=mediaSettings(s);
  const {body,endpoint}=videoRequest(k,'A shot',settings,null);
  assert.equal(new URL(endpoint).hostname,k==='omni'?'generativelanguage.googleapis.com':'api.ltx.io');
  assert.equal(body.model,settings.model);
  if(k==='omni')assert.equal(body.response_format.duration,'5s');
  else assert.equal(body.resolution,'1280x720');
  assert.match(mediaIssue(s,{}),/key/);
  assert.throws(()=>videoRequest(k,'A shot',{...settings,mode:'Image to video'},null),/reference image/);
 }
});
test('Direct routes clear tool access and imports discard grants, including older Blender presets',()=>{
 for(const k of ['comfy','ffmpeg']){
  const raw={...step(k),write:true,config:true,tools:[id()]};
  const direct=changeRoute(raw,'codex');
  assert.equal(direct.directApp,k);
  assert.ok(!direct.write&&!direct.config&&!direct.media&&!direct.tools.length);
  const back=changeRoute({...direct,write:true,config:true},k);
  assert.ok(!back.directApp&&!back.write&&!back.config);
  assert.equal(back.media,k);
 }
 const old=normalizeStep({preset:'blender',engine:'codex',requires:'Blender',write:true,config:true},0,true);
 assert.equal(old.directApp,'blender');
 assert.ok(!old.config&&!old.write);
 const restored=localStep(old,{},'codex');
 assert.ok(restored.blender&&!restored.directApp);
});
test('Only selected file handoffs appear in the Codex review and a declined request stops the handoff',async t=>{
 const workspaces=await realpath(await mkdtemp(path.join(os.tmpdir(),'relay-44-')));
 t.after(()=>rm(workspaces,{recursive:true,force:true}));
 const results=[{id:id(),hasFolder:true}];
 const data={id:id(),results};
 const waiting=new Map([['request',{info:{kind:'files',step:results[0].id}}]]);
 const folder=path.join(workspaces,data.id);
 const run={workspaces,data,folder,controller:new AbortController(),waiting,software:{ffmpeg:{file:'ffmpeg.exe',probe:'ffprobe.exe',version:'7'}}};
 const file=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64');
 const request=ext=>Object.assign(Readable.from([file]),{headers:{'x-request':'request','x-extension':ext,'content-length':String(file.length)}});
 await assert.rejects(receiveInput(run,request('exe')),/supported/);
 const copy=await receiveInput(run,request('png'));
 const {files}=await listFiles(workspaces,data);
 assert.equal(copy.name,'input-01.png');
 assert.equal(files[0].path,'01/input-01.png');
 assert.deepEqual(await readFile(path.join(folder,files[0].path)),file);
 const direct={directApp:'ffmpeg'};
 let question;
 run.ask=async(r,kind,info)=>{assert.equal(kind,'permission');question=info;throw Error('Declined')};
 await assert.rejects(softwarePrompt(run,direct,{},results),/Declined/);
 assert.ok(question.payload.includes('ffprobe.exe')&&question.payload.includes(copy.name));
 run.ask=async()=>{};
 const instructions=await softwarePrompt(run,direct,{},[]);
 assert.ok(!instructions.includes(copy.name)&&instructions.includes(directInstructions('ffmpeg')));
 for(const k of ['comfy','blender']){
  const p=await softwarePrompt(run,{directApp:k},{},[]);
  assert.ok(p.includes(directInstructions(k))&&p.includes('no verified location'));
 }
});
