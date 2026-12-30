// A deliberately limited local timeline. No user text ever becomes ffmpeg
// arguments, filter text, file names, URLs or programs to execute.
import path from 'node:path';
import {spawn,execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {lstat,mkdir,mkdtemp,realpath,readdir,open,rm} from 'node:fs/promises';
import {constants,createWriteStream} from 'node:fs';
import {pipeline} from 'node:stream/promises';
import {openArtifact,safeName} from './artifacts.mjs';
import {blenderEnv as localEnv} from './blenderConnection.mjs';
import {verifyFFmpeg} from './ffmpegConnection.mjs';
export {detectFFmpeg,browseFFmpeg,testFFmpeg,verifyFFmpeg} from './ffmpegConnection.mjs';

const invoke=promisify(execFile);
const windows=process.platform==='win32';
const MAX_CLIPS=24,MAX_SECONDS=7200;
const videos=new Map(Object.entries({mp4:'mov',m4v:'mov',mov:'mov',webm:'matroska',mkv:'matroska'}));
const sounds=new Map(Object.entries({aac:'aac',wav:'wav',flac:'flac',mp3:'mp3',m4a:'mov',ogg:'ogg',oga:'ogg',opus:'ogg'}));
const choices={
  fps:['24','25','30','50','60'],
  transition:['Cut','Crossfade'],
  audio:['Keep clip audio','Mute','Use first audio file','Mix first audio file'],
  format:['MP4','MOV','WebM']
};
function decimal(value,min,max,label){
  if(typeof value==='string')value=value.trim().replace(',','.').replace(/^\./,'0.');
  if(!['number','string'].includes(typeof value)||!/^\d{1,4}(?:\.\d{1,3})?$/.test(String(value))||
     !Number.isFinite(+value)||+value<min||+value>max)throw Error('Use '+label+' between '+min+' and '+max+' seconds.');
  return String(+value);
}
function checkedSize(w,h){
  if(!Number.isInteger(w)||!Number.isInteger(h)||w<16||h<16||w%2||h%2||Math.max(w,h)>5120||w*h>5120*2880)
    throw Error('Choose an even FFmpeg resolution up to 5120 × 2880, or a smaller output than the first clip.');
  return [w,h];
}
export function ffmpegSettings(fields=[]){
  const values=Array.isArray(fields)?Object.fromEntries(fields.map(f=>[f?.key,f?.value])):fields;
  if(!values||typeof values!=='object')throw Error('Check the FFmpeg settings.');
  const result={};
  for(const [key,allowed] of Object.entries(choices)){
    let value=values[key]??allowed[0];
    if(key==='fps'&&typeof value==='number')value=String(value);
    if(!allowed.includes(value))throw Error('Invalid FFmpeg '+key+'. Choose a listed value.');
    result[key]=value;
  }
  result.resolution=values.resolution??'Source';
  if(result.resolution!=='Source'){
    const match=typeof result.resolution==='string'&&/^(\d{2,4})\s*[x×]\s*(\d{2,4})$/.exec(result.resolution);
    if(!match)throw Error('Choose a valid FFmpeg resolution.');
    result.resolution=checkedSize(+match[1],+match[2]).join(' × ');
  }
  result.fade=decimal(values.fade??'0.5',0.1,5,'a crossfade');
  result.duration=decimal(values.duration??'0',0,MAX_SECONDS,'a maximum duration');
  if(+result.duration&&+result.duration<1/(+result.fps))throw Error('Allow at least one frame in the final video.');
  return result;
}
const ext=f=>path.extname(f.path).slice(1).toLowerCase();
export function selectFFmpegFiles(files,settings){
  const opts=ffmpegSettings(settings);
  if(!Array.isArray(files))throw Error('Select incoming clips for FFmpeg.');
  const clips=[];
  let audio=null;
  const needsTrack=opts.audio==='Use first audio file'||opts.audio==='Mix first audio file';
  for(const f of files){
    const parts=typeof f?.path==='string'?f.path.split('/'):[];
    if(parts.length<2||parts.length>12||!/^(?:0[1-9]|[1-7]\d|80)$/.test(parts[0])||!parts.every(safeName))
      throw Error('FFmpeg can use only approved files from the current run.');
    if(videos.has(ext(f)))clips.push(f);
    if(!audio&&needsTrack&&sounds.has(ext(f)))audio=f;
  }
  if(!clips.length)throw Error('FFmpeg needs a video from a selected earlier agent. Choose MP4, M4V, WebM, MOV or MKV files.');
  if(clips.length>MAX_CLIPS)throw Error('Choose up to '+MAX_CLIPS+' clips per edit. Assemble a longer project in groups.');
  if(needsTrack&&!audio)throw Error('Add an audio file from an earlier agent, or change the FFmpeg audio setting.');
  return {clips,audio};
}

// Never trust content sniffing to choose a playlist or nested protocol. Read
// only numbered files from the private staging area using a fixed demuxer.
function mediaInput(i,extension){
  const format=videos.get(extension)||sounds.get(extension);
  if(!format||!Number.isInteger(i)||i<0||i>MAX_CLIPS)throw Error('Unrecognized FFmpeg media input.');
  return ['-protocol_whitelist','file','-f',format,
    ...(format==='mov'?['-enable_drefs','0','-use_absolute_path','0']:[]),'-i','in'+i+'.'+extension];
}
function sizeForFirstClip(clip){
  const [w,h]=clip.rotate?[clip.height,clip.width]:[clip.width,clip.height];
  return checkedSize(2*Math.ceil(w/2),2*Math.ceil(h/2));
}
const time=n=>String(Number(n.toFixed(6)));
function soundChain(duration){
  return 'aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo,asetpts=PTS-STARTPTS,apad,atrim=duration='+time(duration);
}

// All branches start at zero on the same frame clock. Transition offsets
// count whole output frames, including the overlaps from previous cuts.
export function assemblyPlan({clips,audio=null,settings}){
  const s=ffmpegSettings(settings),fps=+s.fps;
  if(!Array.isArray(clips)||!clips.length||clips.length>MAX_CLIPS||
    clips.some(c=>!videos.has(c?.ext)||!(c.seconds>0&&c.seconds<=MAX_SECONDS)||!Number.isFinite(c.seconds)||
      !Number.isInteger(c.video)||c.video<0||c.video>999||typeof c.sound!=='boolean')||
    (audio&&!sounds.has(audio.ext))||!!audio!==['Use first audio file','Mix first audio file'].includes(s.audio))
    throw Error('Check the approved clips, their lengths and audio selection.');
  const [w,h]=s.resolution==='Source'?sizeForFirstClip(clips[0]):s.resolution.split(' × ').map(Number);
  const frames=clips.map(c=>Math.max(1,Math.round(c.seconds*fps)));
  const overlap=s.transition==='Crossfade'&&clips.length>1?Math.max(1,Math.round(+s.fade*fps)):0;
  if(overlap&&frames.some((n,i)=>n<=overlap*(i===0||i===frames.length-1?1:2)))
    throw Error('The crossfade is too long for the shortest clip. Shorten it or use Cut.');
  const total=frames.reduce((sum,n)=>sum+n,0)-overlap*(clips.length-1);
  if(total/fps>MAX_SECONDS)throw Error('Keep each assembled timeline within two hours.');
  const seconds=Math.min(total/fps,+s.duration||Infinity);
  const muted=s.audio==='Mute';
  const keep=!muted&&s.audio!=='Use first audio file'&&clips.some(c=>c.sound);
  const args=['-hide_banner','-nostdin','-n','-loglevel','error','-nostats','-progress','pipe:1','-filter_complex_threads','2'];
  const graph=[];
  const scale=`scale=w='max(2,trunc(min(${w},${h}*dar)/2)*2)':h='max(2,trunc(min(${h},${w}/dar)/2)*2)':flags=lanczos`;
  for(const [i,c] of clips.entries()){
    args.push('-threads','2',...mediaInput(i,c.ext));
    graph.push(`[${i}:${c.video}]setpts=PTS-STARTPTS,fps=${fps}:start_time=0,${scale},setsar=1,`+
      `pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2:black,format=${overlap?'yuv444p':'yuv420p'},`+
      `tpad=stop_mode=clone:stop=${fps},trim=end_frame=${frames[i]},settb=1/${fps},setpts=N[v${i}]`);
    if(keep){
      const src=c.sound?`[${i}:a:0]`:'anullsrc=r=48000:cl=stereo,';
      graph.push(src+soundChain(frames[i]/fps)+`[a${i}]`);
    }
  }
  let v='[v0]',a=keep?'[a0]':'';
  if(overlap){
    let elapsed=frames[0];
    for(let i=1;i<clips.length;i++){
      const fade=time(overlap/fps),offset=time((elapsed-overlap)/fps);
      graph.push(`${v}[v${i}]xfade=transition=fade:duration=${fade}:offset=${offset}[vx${i}]`);
      v=`[vx${i}]`;
      if(keep){
        graph.push(`${a}[a${i}]acrossfade=d=${fade}[ax${i}]`);
        a=`[ax${i}]`;
      }
      elapsed+=frames[i]-overlap;
    }
  }else if(clips.length>1){
    const inputs=clips.map((_,i)=>`[v${i}]`+(keep?`[a${i}]`:'')).join('');
    v='[joined]';a=keep?'[joinedAudio]':'';
    graph.push(`${inputs}concat=n=${clips.length}:v=1:a=${keep?1:0}${v}${a}`);
  }
  if(audio){
    args.push(...mediaInput(clips.length,audio.ext));
    graph.push(`[${clips.length}:a:0]${soundChain(seconds)}[track]`);
    if(a){
      graph.push(a+'[track]amix=inputs=2:duration=shortest:dropout_transition=0[mixed]');
      a='[mixed]';
    }else a='[track]';
  }
  graph.push(v+'format=yuv420p[out]');
  args.push('-filter_complex',graph.join(';'),'-map','[out]');
  const webm=s.format==='WebM',extension=s.format.toLowerCase(),name='assembly.'+extension;
  if(a)args.push('-map',a,'-c:a',webm?'libopus':'aac','-b:a','192k');else args.push('-an');
  args.push('-map_metadata','-1','-map_chapters','-1','-sn','-dn','-r',s.fps,'-t',time(seconds),
    '-c:v',webm?'libvpx-vp9':'libx264','-threads','4','-pix_fmt','yuv420p',
    ...(webm?['-b:v','0','-crf','30','-row-mt','1','-cpu-used','4']:['-preset','medium','-crf','18','-movflags','+faststart']),
    '-f',extension,name);
  return {args,name,seconds,width:w,height:h,fps,withAudio:!!a};
}

async function inspectDir(dir){
  if(!(await lstat(dir)).isDirectory()||path.relative(dir,await realpath(dir)))
    throw Error('FFmpeg needs a regular local run folder without links.');
}
async function freshStage(workspaces,run,cwd){
  if(!path.isAbsolute(workspaces)||!path.isAbsolute(cwd)||windows&&!/^[a-z]:[\\/]/i.test(workspaces)||
      !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(run?.id)||
      !Array.isArray(run?.results)||path.relative(path.join(workspaces,run.id),path.dirname(cwd))||
      !/^\d\d$/.test(path.basename(cwd))||Number(path.basename(cwd))<1||Number(path.basename(cwd))>run.results.length)
    throw Error('FFmpeg requires the current agent’s run folder.');
  const base=path.resolve(cwd);
  let current=path.parse(base).root;
  for(const name of base.slice(current.length).split(path.sep)){
    current=path.join(current,name);
    if(current===base)try{await mkdir(current,{mode:0o700})}catch(e){if(e.code!=='EEXIST')throw e}
    await inspectDir(current);
  }
  if((await readdir(base)).length)throw Error('FFmpeg requires an empty agent folder. Start a new run.');
  return mkdtemp(path.join(base,'.ffmpeg-'));
}
async function stageInput(workspaces,run,file,i,dir,signal){
  signal.throwIfAborted();
  const staged=path.join(dir,'in'+i+'.'+ext(file));
  const {handle,size}=await openArtifact(workspaces,run,file.path);
  try{
    if(!size||size!==file.size)throw Error('An approved input changed or is empty. Review the input files again.');
    const before=await handle.stat({bigint:true});
    await pipeline(handle.createReadStream({start:0,end:size-1,autoClose:false}),
      createWriteStream(staged,{flags:'wx',mode:0o600}),{signal});
    const after=await handle.stat({bigint:true});
    if(after.nlink!==1n||after.mtimeNs!==before.mtimeNs||after.size!==before.size||(await lstat(staged)).size!==size)
      throw Error('The approved file changed while preparing the edit.');
  }finally{await handle.close()}
}

async function probeMedia(connection,dir,file,i,signal,isSound,isExport=false){
  const suffix=ext(file);
  let data;
  signal.throwIfAborted();
  try{
    const source=mediaInput(i,suffix);
    if(isExport)source[source.length-1]='assembly.'+suffix;
    const args=['-hide_banner','-v','error','-show_entries',
      'format=duration:stream=index,codec_type,width,height,duration:stream_disposition=attached_pic:stream_side_data=rotation:stream_tags=rotate',
      '-of','json',...source];
    const {stdout}=await invoke(connection.probe,args,{cwd:dir,env:localEnv(),shell:false,windowsHide:true,
      signal,timeout:60000,killSignal:'SIGKILL',maxBuffer:512*1024,encoding:'utf8'});
    data=JSON.parse(stdout);
    if(!Array.isArray(data?.streams))throw Error();
  }catch{
    signal.throwIfAborted();
    if(isExport)throw Error('ffprobe could not verify the completed export. Check your encoder and free disk space.');
    throw Error('ffprobe could not read input '+(i+1)+'. Check the actual file format and try a fresh clip.');
  }
  const sound=data.streams.some(st=>st.codec_type==='audio');
  if(isSound){
    if(!sound)throw Error('The selected audio file has no sound track.');
    return {ext:suffix};
  }
  const video=data.streams.find(st=>st.codec_type==='video'&&!st.disposition?.attached_pic);
  if(isExport&&!video)throw Error('No video stream was found in the FFmpeg export.');
  if(!video||!(video.width>0&&video.height>0)||video.width*video.height>8192*8192)
    throw Error('Choose a clip with a valid video stream for input '+(i+1)+'.');
  const seconds=Number(video.duration)>0?Number(video.duration):Number(data.format?.duration);
  if(isExport&&(!Number.isFinite(seconds)||seconds<=0||seconds>MAX_SECONDS+1))
    throw Error('The finished edit has no valid duration.');
  if(!isExport&&(!Number.isFinite(seconds)||seconds<=0||seconds>MAX_SECONDS))
    throw Error('Input '+(i+1)+' needs a known duration up to two hours. Re-export it as a complete MP4 or WebM.');
  const rotation=video.side_data_list?.find(x=>x.rotation!==undefined)?.rotation??video.tags?.rotate??0;
  return {ext:suffix,video:video.index,sound,width:video.width,height:video.height,seconds,rotate:Math.abs(Number(rotation))%180===90};
}

function encode(program,plan,dir,signal,onEvent){
  signal.throwIfAborted();
  return new Promise((resolve,reject)=>{
    const child=spawn(program,plan.args,{cwd:dir,env:localEnv(),shell:false,windowsHide:true,stdio:['ignore','pipe','pipe']});
    const abort=()=>child.kill('SIGKILL');
    signal.addEventListener('abort',abort,{once:true});
    let tail='',shown=-1,detail='';
    child.stdout.on('data',bytes=>{
      const lines=(tail+bytes.toString('utf8')).split('\n');
      tail=lines.pop().slice(-160);
      for(const line of lines){
        const match=/^out_time_us=(\d+)$/.exec(line.trim());
        if(!match)continue;
        const percent=Math.max(0,Math.min(99,Math.floor(+match[1]/(plan.seconds*10000))));
        if(shown<percent){shown=percent;onEvent('Encoding '+plan.name+' · '+percent+'%')}
      }
    });
    // Report fixed messages only. Raw tool output can include private paths.
    child.stderr.on('data',bytes=>{
      const line=bytes.toString('utf8');
      if(/no space left|not enough space/i.test(line))detail='Free disk space for the staged clips and the output.';
      else if(/out of memory|allocate memory/i.test(line))detail='Try fewer clips or a lower resolution.';
      else if(/no such filter|unknown encoder|option not found|unrecognized option/i.test(line))
        detail='Choose a current full FFmpeg build with the required filters and encoders.';
      else if(/invalid data|error.*decod/i.test(line))detail='An input could not be decoded. Check the source files.';
    });
    child.once('error',()=>{
      signal.removeEventListener('abort',abort);
      reject(Error('FFmpeg could not start. Test the connection or choose fewer clips.'));
    });
    child.once('close',code=>{
      signal.removeEventListener('abort',abort);
      if(signal.aborted)return reject(signal.reason);
      if(code===0)return resolve();
      reject(Error('FFmpeg failed. '+(detail||'Check the source clips, free disk space and selected encoder.')));
    });
  });
}
async function publish(plan,dir,cwd,signal){
  signal.throwIfAborted();
  await inspectDir(dir);
  await inspectDir(cwd);
  const source=path.join(dir,plan.name);
  const before=await lstat(source,{bigint:true});
  if(!before.isFile()||before.nlink!==1n||before.size<64n||path.relative(source,await realpath(source)))
    throw Error('FFmpeg did not create an output file.');
  const handle=await open(source,constants.O_RDONLY|(constants.O_NOFOLLOW||0)|(constants.O_NONBLOCK||0));
  try{
    const info=await handle.stat({bigint:true});
    if(info.ino!==before.ino||info.dev!==before.dev||info.size!==before.size||info.nlink!==1n)
      throw Error('The FFmpeg output changed before it could be saved.');
    const buf=Buffer.alloc(16);
    await handle.read(buf,0,16,0);
    const valid=plan.name.endsWith('.webm')?buf.readUInt32BE(0)===0x1a45dfa3:buf.toString('latin1',4,8)==='ftyp';
    if(!valid)throw Error('FFmpeg produced an unreadable file. Check your selected export format.');
    // Use this verified handle even if a different file appears at its path.
    const target=path.join(cwd,plan.name);
    const output=await open(target,'wx',0o600);
    let completed=false;
    try{
      await pipeline(handle.createReadStream({start:0,end:Number(info.size)-1,autoClose:false}),
        output.createWriteStream({autoClose:true}),{signal});
      completed=(await lstat(target,{bigint:true})).size===info.size;
      if(!completed)throw Error('The finished export was not fully saved. Check available disk space.');
    }finally{
      await output.close().catch(()=>{});
      if(!completed)await rm(target,{force:true}).catch(()=>{});
    }
  }finally{await handle.close()}
}

export async function runFFmpeg({connection,workspaces,run,files,cwd,settings,signal,onEvent=()=>{}}){
  signal?.throwIfAborted();
  const opts=ffmpegSettings(settings),{clips,audio}=selectFFmpegFiles(files,opts);
  const program=await verifyFFmpeg(connection);
  if(opts.format==='WebM'&&!connection.webm)throw Error('This FFmpeg build lacks WebM encoders. Use MP4 or install libvpx-vp9 and libopus support.');
  const limit=AbortSignal.timeout(MAX_SECONDS*1000);
  const stop=signal?AbortSignal.any([limit,signal]):limit;
  stop.throwIfAborted();
  const dir=await freshStage(workspaces,run,cwd);
  try{
    await inspectDir(dir);
    const inputs=audio?[...clips,audio]:clips;
    const metadata=[];
    for(const [i,file] of inputs.entries()){
      stop.throwIfAborted();
      onEvent('Preparing FFmpeg input '+(i+1)+' of '+inputs.length);
      await stageInput(workspaces,run,file,i,dir,stop);
      metadata.push(await probeMedia(connection,dir,file,i,stop,i===clips.length));
    }
    const plan=assemblyPlan({clips:metadata.slice(0,clips.length),audio:metadata[clips.length],settings:opts});
    onEvent('Assembling '+clips.length+' clip'+(clips.length===1?'':'s'));
    await verifyFFmpeg(connection);
    await encode(program,plan,dir,stop,onEvent);
    stop.throwIfAborted();
    onEvent('Verifying '+plan.name);
    const result=await probeMedia(connection,dir,{path:plan.name},0,stop,false,true);
    if(result.width!==plan.width||result.height!==plan.height||result.sound!==plan.withAudio||
       Math.abs(result.seconds-plan.seconds)>Math.max(0.5,2/plan.fps))
      throw Error('The finished edit did not match the requested size, sound or duration. Check that the clips have complete timestamps.');
    await publish(plan,dir,cwd,stop);
    stop.throwIfAborted();
    onEvent('Saved '+plan.name);
    return {text:'FFmpeg '+connection.version+' · '+plan.width+' × '+plan.height+' · '+plan.fps+' fps · '+
      result.seconds.toFixed(2)+' s · '+clips.length+' clip'+(clips.length===1?'':'s')+' · '+(plan.withAudio?'With audio':'Silent')+'\n'+plan.name};
  }catch(e){
    signal?.throwIfAborted();
    if(limit.aborted)throw Error('FFmpeg reached its two-hour limit. Try a shorter timeline or a lower resolution.');
    if(e.code==='ENOSPC')throw Error('FFmpeg needs more free disk space for staging and export.');
    if(e.code)throw Error('Could not access the FFmpeg inputs or output folder. Start a new run.');
    throw e;
  }finally{await rm(dir,{recursive:true,force:true,maxRetries:3,retryDelay:200}).catch(()=>{})}
}
