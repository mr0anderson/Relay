import {mediaStep,nativePreset,mediaNames,isCloud} from '../ui/videoStep.mjs';
export const mediaGuidance=active=>!active?'':[
 'Relay can send the video preset to ComfyUI (local Wan 2.2), or Gemini Omni and LTX when explicitly requested. Use the video-editor preset for actual FFmpeg assembly. Leave tool names empty for those built-in adapters.',
 'For generation create one self-contained visual shot prompt per clip. Use {{last}} for a prompt writer or a standalone shot description. Connect the prior image step directly for image-to-video. For user-provided files you can use preset "media-files" with engine "video" to show a file picker at run time.',
 'When combining clips, link each video parent to video-editor. Avoid introducing extra tool steps for text prompts, shot lists or final review. Never choose a paid video service unless explicitly requested. Local access and model availability are checked at run time.'
].join('\n');

const localWan=/\b(?:comfy\s?ui|wan(?:\s?2\.2)?)\b/i;
const assemble=/\b(?:ffmpeg|stitch|assemble|cross[ -]?fade|join|merge|concatenate|combine|splice|montage|transcode|re-?encode|edit|resize|mute|trim)\b/i;
const useExisting=/\b(?:existing|uploaded|attached|my (?:own )?(?:clips?|videos?|footage|files?)|local files?|source (?:files?|footage|clips?))\b/i;
const make=/\b(?:make|create|generate|produce|render|animate|build|turn|design|genereer|maak)\b/i;
const visual=/\b(?:videos?|clips?|animation|movie|mp4|footage|shots?|filmpje)\b/i;
const photo=/\b(?:image[ -]to[ -]video|i2v|animate (?:the |my |an? |this |a supplied )?(?:picture|artwork|photo|image)|reference (?:image|photo)|from (?:an? |the |my )?(?:picture|image|photo))\b/i;
function requested(task){
 if(localWan.test(task)||/\b(?:local only|no cloud|offline only)\b/i.test(task))return 'comfy';
 const t=task.replace(/\b(?:avoid|without|no|do not use|don't use|never use)\s+(?:google\s+)?(?:gemini\s+omni|ltx)/ig,'');
 return /\bgemini[ -]omni\b/i.test(t)?'omni':/\bltx(?:[ .-]?(?:2|video))?\b/i.test(t)?'ltx':'comfy';
}
function settings(k,task,s,role,warnings){
 const patch={};
 const hold=(key,v)=>{if(v)patch[key]=v};
 const seconds=task.match(/\b(\d+)[ -]?(?:seconds?|s|sec)\b/i)?.[1];
 const fps=task.match(/\b(\d+)[ -]?fps\b/i)?.[1];
 const size=task.match(/\b(720p|1080p|1440p|2160p|4k|5k)\b/i)?.[1].toLowerCase();
 const portrait=/\b(?:portrait|vertical|9:16)\b/i.test(task);
 const square=/\b(?:square|1:1)\b/i.test(task);
 hold('fps',k==='omni'?'':fps);
 if(k==='ffmpeg'){
  if(/\bcross[ -]?fade/i.test(task))patch.transition='Crossfade';
  if(/\b(?:mute|silent|without audio|no audio)\b/i.test(task))patch.audio='Mute';
  if(size)patch.resolution=({'720p':'1280 × 720','1080p':'1920 × 1080','1440p':'2560 × 1440','2160p':'3840 × 2160','4k':'3840 × 2160','5k':'5120 × 2880'})[size];
  if(square)patch.resolution='1080 × 1080';
  if(portrait)patch.resolution=size==='720p'?'720 × 1280':size==='4k'?'2160 × 3840':'1080 × 1920';
  if(/\bmov\b/i.test(task))patch.format='MOV';
 }else{
  const pair=k==='comfy'&&/first (?:and|to) last frame/i.test(task);
  if(pair||photo.test(task)||s.settings?.mode==='Image to video')patch.mode=pair?'First and last frames':'Image to video';
  if(portrait||square)patch.aspect=portrait?'9:16':'1:1';
  else hold('aspect',s.settings?.aspect);
  hold('duration',seconds);
  if(size)patch.resolution=k==='comfy'?'High':['4k','2160p'].includes(size)?'4K':size;
  if(k==='ltx'&&/\bpro\b/i.test(task))patch.model='ltx-2-5-pro';
  if(k==='comfy'&&/14b\b/i.test(task))patch.model=patch.mode?'Wan 2.2 14B I2V':'Wan 2.2 14B T2V';
 }
 if(/\bwebm\b/i.test(task))patch.format='WebM';
 if(k==='comfy'&&size)warnings.add('ComfyUI uses a model-compatible canvas. Check the exact pixel dimensions in Setup.');
 return patch;
}
export function attachMedia(step,s,choice,{task,tools,media,warnings}){
 const role=choice.role;
 if(role.directApp&&choice.own){
  warnings.add('Check Codex software access before running '+step.name+'.');
  return {...step,engine:'codex',preset:role.key,requires:role.requires,model:role.model,effort:role.effort,fields:role.fields,instructions:role.instructions,directApp:role.directApp};
 }
 if(!role.media&&(!media||choice.own||tools.some(t=>t.name===s.tool)||!['video','video-editor','media-files'].includes(role.key)))return;
 const k=role.media||(role.key==='media-files'?'inputs':role.key==='video-editor'?'ffmpeg':requested(task));
 if(k!=='inputs'){
  if(isCloud(k))warnings.add('Each '+mediaNames[k]+' generation sends data to the provider and can incur a charge. Review the shot before approving.');
  if(!media?.[k])warnings.add('Set up '+mediaNames[k]+' in Connections before running.');
 }
 const base={...step,preset:role.key};
 if(role.media)return mediaStep({...base,instructions:role.instructions,fields:role.fields,pause:!!role.pause},k);
 if(k==='inputs')return nativePreset(base,k);
 const patch=settings(k,task,s,role,warnings);
 const next=mediaStep(base,k,patch);
 if(k==='ffmpeg')next.instructions=step.instructions.replace(/\{\{.*?\}\}/g,'').trim()||'Join incoming clips in workflow order.';
 for(const [key,val] of Object.entries(patch)){
  if(next.fields.find(f=>f.key===key)?.value!==val)warnings.add('Review '+key+' for '+step.name+'. The requested option is unavailable and the default is selected.');
 }
 return next;
}

export function productionPlan({task,clean,brief,video,image,steps,add,review,localBlender,media,named,videoTool,custom}){
 if(!media||named||custom.length||videoTool&&!/\b(?:comfy\s?ui|wan|ffmpeg|ltx|gemini omni)\b/i.test(clean)||/\b(?:guide|tutorial|explain|analysis|analyze|plan only|instructions only|no video|do not (?:generate|create))\b/i.test(clean))return;
 const doBlender=localBlender&&/\bblender\b/i.test(clean)&&!/\b(?:no|without|avoid|never use|do not use) blender\b/i.test(clean);
 const output=video||photo.test(clean)||make.test(clean)&&(localWan.test(clean)||doBlender&&assemble.test(clean))&&visual.test(clean);
 const assembleOnly=assemble.test(clean)&&visual.test(clean)&&(!make.test(clean)||useExisting.test(clean)&&!localWan.test(clean)&&!photo.test(clean));
 if((!output&&!assembleOnly)||/\b(?:script|storyboard|prompt|ideas?|brief|instructions?) (?:for|of|to)\b|\bvideo (?:script|storyboard|ideas?|prompt|brief)\b/i.test(clean))return;
 if(/\b(?:unreal|unity|maya|after effects|html|webgl|animated film|animation pipeline)\b/i.test(clean)&&!localWan.test(clean))return;
 if(doBlender&&!localWan.test(clean)&&!assemble.test(clean)&&requested(task)==='comfy')return;
 if(!assembleOnly&&!doBlender&&!localWan.test(clean)&&requested(task)==='comfy'&&!media.comfy&&!assemble.test(clean))return;
 const sources=[];
 if(assembleOnly){
  steps.length=0;
  sources.push(add('sourceFiles','Select footage','Choose your clips and optional audio.',[],{preset:'media-files'}));
 }else{
  let plan=add('shots','Outline the shots','Define subject, framing, light, movement, timing and continuity for each requested shot. Keep the shot list concise.',[brief],{preset:'storyboard'});
  if(review)plan=add('approval','Review the shots','Approve or revise the shot list.',[plan],{preset:'human'});
  const pair=/first (?:and|to) last frame/i.test(clean);
  const generateImage=image&&!useExisting.test(clean)&&/\b(?:generate|create|make|draw) (?:an? |the )?(?:reference )?(?:illustration|image|photo|picture)/i.test(clean);
  let ref;
  if(generateImage)ref=add('image','Create the reference','Make the reference frame for the planned shot.',[plan],{preset:'image'});
  else if(photo.test(clean)||pair)ref=add('reference','Choose a reference','Select the input image or frame pair.',[],{preset:'media-files'});
  const wanted=clean.match(/\b([1-9]|two|three|four|five|six)\s+(?:short |separate |distinct |video )?(?:clips?|shots?|videos?)\b/i)?.[1]?.toLowerCase();
  const total=Math.min(6,Number(wanted)||({two:2,three:3,four:4,five:5,six:6}[wanted]||1));
  if(!doBlender||localWan.test(clean)||requested(task)!=='comfy'){
   for(let i=1;i<=total;i++){
    const draft=add('shot'+i,'Write shot '+i,'Write only a self-contained generation prompt for shot '+i+' of '+total+'. Describe the subject, environment and camera movement for that shot. No production notes.',[plan],{preset:'draft'});
    sources.push(add('clip'+i,'Generate clip '+i,ref?'{{context}}':'{{last}}',ref?[draft,ref]:[draft],{preset:'video',...(ref?{settings:{mode:'Image to video'}}:{})}));
   }
  }
  if(doBlender)sources.push(add('scene','Render the 3D shot','Create the requested 3D shot using the storyboard and return a playable clip.',[plan],{preset:'blender',settings:{taskType:'Animate',outputFormat:'MP4'}}));
 }
 let out=sources.at(-1);
 if(assembleOnly||assemble.test(clean)||sources.length>1)out=add('edit','Assemble the video','Combine the clips in workflow order. Review transition timing and audio in Settings.',sources,{preset:'video-editor',source:'all'});
 if(/\b(?:zip|archive)\b/i.test(clean))add('bundle','Package the delivery','Package the completed files and notes.',[out],{preset:'bundle'});
 return {title:task.slice(0,58),steps};
}
