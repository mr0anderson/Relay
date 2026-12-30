// Public, serializable configuration. Paths, URLs and permission decisions stay out of agent data.
export const mediaNames={comfy:'ComfyUI',ffmpeg:'FFmpeg',omni:'Gemini Omni Flash',ltx:'LTX Video',inputs:'Media files'};
export const codexNames={blender:'Blender',comfy:'ComfyUI',ffmpeg:'FFmpeg'};
export const isCloud=k=>k==='omni'||k==='ltx';
export const mediaKind=s=>s.media==='ffmpeg'||s.directApp==='ffmpeg'||s.preset==='video-editor'&&!s.media?'edit':s.media==='inputs'?'input':
 s.media||s.directApp==='comfy'||s.engine==='video'||s.preset==='video'?'generate':'';
export const mediaLabels={
 comfy:'Generate locally from text or an earlier image. Relay follows the ComfyUI queue and saves the result.',
 ffmpeg:'Fit and join clips in workflow order. Choose audio, timing and transitions in Settings.',
 inputs:'Select local images, audio or clips when the workflow reaches this step. No paths are saved in the design.',
 omni:'Send a prompt and an optional image to Google. Video generation is billed separately.',
 ltx:'Submit a shot to LTX, wait for the job and save the completed MP4. Video generation is billed separately.'
};
export const directGuides={
 blender:'Use Blender directly for this assignment. Prefer the verified Blender executable provided at run time, or a connected Blender tool if available. Create an original scene in a fresh background session. Keep open projects untouched. Save the editable scene and requested render or export in the current run folder. Check the actual files and report their relative names.',
 comfy:'Use the local ComfyUI server directly. Prefer the verified loopback address provided at run time, or the configured ComfyUI tool when available. Check the installed models and native nodes. Submit one compatible workflow, monitor that job until it finishes and save the finished video in the current run folder. Report the actual saved filename. A queue ID alone is incomplete.',
 ffmpeg:'Use FFmpeg and ffprobe directly. Prefer the verified programs supplied at run time or a connected FFmpeg tool. Inspect only the approved media inputs, keep the specified order, normalize frame size and timing, follow the requested transitions and audio mix, and save a new export in the current run folder. Verify it with ffprobe and report the duration and filename.'
};
export function directInstructions(k){
 if(!Object.hasOwn(directGuides,k))throw Error('Choose a local application.');
 return directGuides[k]+'\nWork only within the permissions granted by the user. If access, assets, models or write permission are missing, stop and identify what is needed. Never install software, change a source file, upload inputs to a third party, bypass permissions or claim a result you did not verify.';
}
export function mediaFlags(s){
 if(s.directApp){
  if(!Object.hasOwn(directGuides,s.directApp)||s.engine!=='codex'||s.blender||s.media||s.tools?.length||s.shareFiles)throw Error('Check the direct Codex software choice.');
  return {directApp:s.directApp};
 }
 if(!s.media)return {};
 if(!Object.hasOwn(mediaNames,s.media)||s.engine!=='video'||s.tools?.length||s.shareFiles||s.write||s.config||s.web||s.blender)
   throw Error('A managed video step cannot also run an external tool or grant Codex permissions.');
 return {media:s.media};
}
const field=(key,label,value,options)=>({key,label,value,...(options?{options}:{})});
const choice=(key,label,options,defaultValue=options[0])=>field(key,label,defaultValue,options);
const values=(n,start=1)=>Array.from({length:n},(_,i)=>String(i+start));
export const modes=['Text to video','Image to video'];
export const wan=['Auto','Wan 2.2 5B','Wan 2.2 14B T2V','Wan 2.2 14B I2V'];
const fps=['24','25','30','50','60'];
const sizes=['Source','1280 × 720','1920 × 1080','2560 × 1440','3840 × 2160','5120 × 2880','720 × 1280','1080 × 1920','2160 × 3840','1080 × 1080'];
const aspect=['16:9','9:16','1:1','3:2','2:3'];
const ltxSize={'720p':['1280x720','720x1280','720x720','1080x720','720x1080'],'1080p':['1920x1080','1080x1920','1080x1080','1620x1080','1080x1620'],'1440p':['2560x1440','1440x2560','1440x1440','2160x1440','1440x2160'],'4K':['3840x2160','2160x3840','2160x2160','3240x2160','2160x3240']};
const prompts={
 comfy:'{{goal}}\n\n{{context}}',
 ltx:'{{goal}}\n\n{{context}}',
 omni:'{{goal}}\n\n{{context}}',
 ffmpeg:'Combine the incoming clips in workflow order. Preserve the originals and return the finished edit.',
 inputs:'Choose the source files for this run. Use numbered filenames to control the order of multiple clips.'
};
export function mediaFields(k){
 if(k==='inputs')return [];
 if(k==='ffmpeg')return [
  choice('resolution','Canvas size',sizes),choice('fps','Frames per second',fps),choice('transition','Transition',['Cut','Crossfade']),
  field('fade','Crossfade length (seconds)','0.5'),choice('audio','Sound',['Keep clip audio','Mute','Use first audio file','Mix first audio file']),
  field('duration','Maximum seconds (0 for full length)','0'),choice('format','Output format',['MP4','MOV','WebM'])];
 const comfy=k==='comfy',ltx=k==='ltx';
 return [
  choice('mode','Input',comfy?[...modes,'First and last frames']:modes),
  choice('model','Video model',comfy?wan:ltx?['ltx-2-5-fast','ltx-2-5-pro']:['gemini-omni-1.2-flash']),
  choice('duration','Duration in seconds',comfy?values(10):ltx?['6','8','10']:values(13,3),ltx?'6':'5'),
  choice('aspect','Aspect ratio',comfy?['16:9','9:16','1:1','4:3']:ltx?aspect:aspect.slice(0,2)),
  choice('resolution','Resolution',comfy?['Standard','High']:ltx?Object.keys(ltxSize):['720p','360p','1080p','4K']),
  ...k==='omni'?[]:[choice('fps','Frames per second',comfy?['16','24','25','30','12','8']:['24','25','48','50'])],
  field('motion','Camera movement','Steady framing with natural motion'),field('style','Visual style','Follow the brief'),
  ...ltx?[choice('audio','Generate audio',['No','Yes'])]:[],
  choice('format','Output format',comfy?['MP4','WebM']:['MP4'])
 ];
}
export function mediaStep(step,k,patch={}){
 const label=mediaNames[k];if(!Object.hasOwn(mediaNames,k))throw Error('Choose a video engine.');
 const prev=Object.fromEntries((step.fields||[]).map(f=>[f.key,f.value]));
 const fields=mediaFields(k).map(f=>{
  let value=String(patch[f.key]??prev[f.key]??f.value);
  if(f.key==='duration'&&k!=='ffmpeg')value=value.replace(/^(\d+) seconds?$/,'$1');
  return f.options&&!f.options.includes(value)?f:{...f,value};
 });
 const s={...step,media:k,engine:'video',requires:label,fields,model:'',effort:'',tools:[],write:false,config:false,web:false,shareFiles:false,
   instructions:step.instructions?.trim()||prompts[k]};
 delete s.directApp;delete s.blender;delete s.modelProvider;
 return s;
}
export function nativePreset(s,k){
 return mediaStep({...s,instructions:prompts[k]},k);
}
export function mediaSettings(s){
 const k=s.media;
 const raw=Object.fromEntries((s.fields||[]).map(f=>[f.key,f.value]));
 const v={};
 for(const f of mediaFields(k)){
  const value=raw[f.key]??f.value;
  if(f.options&&!f.options.includes(value))throw Error('Check '+f.label+' in '+s.name+' → Settings.');
  v[f.key]=value;
 }
 if(k==='ffmpeg'||k==='inputs')return v;
 v.duration=Number(v.duration);
 if(v.fps)v.fps=Number(v.fps);
 if(k==='comfy'){
  // Wan requires dimensions aligned to 32 pixels. Display the exact canvas before queueing.
  const large=v.resolution==='High';
  const dims={'16:9':large?[1280,704]:[832,480],'9:16':large?[704,1280]:[480,832],'1:1':large?[960,960]:[640,640],'4:3':large?[1024,768]:[768,576]};
  [v.width,v.height]=dims[v.aspect];
  if(v.mode==='First and last frames'&&v.model===wan[1]||v.model.endsWith('I2V')&&v.mode===modes[0]||v.model.endsWith('T2V')&&v.mode!==modes[0])throw Error('Match the Wan model to the input mode or select Auto.');
 }
 if(k==='ltx')v.size=ltxSize[v.resolution][aspect.indexOf(v.aspect)];
 return v;
}
export function mediaIssue(s,db){
 if(!s.media)return '';
 const k=s.media;
 if(k==='inputs')return '';
 let v;
 try{v=mediaSettings(s)}catch(e){return e.message}
 if(isCloud(k)&&!db.videoKeys?.[k])return 'Set the '+mediaNames[k]+' key in Connections → Video APIs.';
 if(!isCloud(k)&&!db[k]?.verified)return 'Test '+mediaNames[k]+' in Connections → Local software.';
 if(k==='comfy'){
  if(v.mode==='First and last frames'&&!db.comfy.flf)return 'First and last frames requires Wan 2.2 14B I2V and a compatible ComfyUI installation.';
  const ok=db.comfy.models?.some(m=>v.model==='Auto'?m===wan[1]||m===wan[v.mode===modes[0]?2:3]:m===v.model);
  if(!ok)return 'Install the matching Wan model in ComfyUI, then test the connection again.';
 }
 if(v.format==='WebM'&&db[k]?.webm===false)return 'WebM is unavailable. Select MP4 or update '+mediaNames[k]+'.';
 if((v.mode&&v.mode!==modes[0]||k==='ffmpeg')&&(!s.parents?.length||s.source==='none'))return 'Connect an earlier agent or add a Media files step in Setup.';
 return '';
}
export function mediaSummary(s){
 const v=mediaSettings(s);
 if(s.media==='ffmpeg')return [v.resolution,v.fps+' fps',v.transition,v.audio,v.format].join(' · ');
 if(s.media==='inputs')return 'Choose files at run time';
 return [v.model,v.mode,v.duration+'s',v.width?v.width+' × '+v.height:v.size||v.resolution+' '+v.aspect,v.fps&&v.fps+' fps',v.format].filter(Boolean).join(' · ');
}
