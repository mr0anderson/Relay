// Called exclusively after an explicit review of the Python that will run.
// Blender is a separate local process with the current user's permissions.
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {spawn} from 'node:child_process';
import {constants,readFileSync} from 'node:fs';
import {mkdir,lstat,open,opendir,realpath,readdir,writeFile} from 'node:fs/promises';
import {safeName} from './artifacts.mjs';
import {verifyBlender,blenderEnv} from './blenderConnection.mjs';

const windows=process.platform==='win32';
const digest=source=>createHash('sha256').update(source).digest('hex');
const driver=fileURLToPath(new URL('./blender_driver.py',import.meta.url));
// Capture the shipped driver's identity when Relay starts, before generating
// a script. Verify the bytes inside Blender immediately before compiling them.
const driverHash=digest(readFileSync(driver));
const bootstrap=[
  'import sys, hashlib',
  'driver, expected = sys.argv[sys.argv.index("--")+1:][:2]',
  'with open(driver, "rb") as handle: source = handle.read()',
  'if hashlib.sha256(source).hexdigest() != expected: raise RuntimeError("Blender adapter changed")',
  'exec(compile(source.decode("utf-8"), driver, "exec"), {"__name__":"__main__", "__file__":driver})'
].join('\n');

const outputs={
  BLEND:'preview.png',GLB:'scene.glb',FBX:'scene.fbx',MP4:'movie.mp4',
  'PNG sequence':'png','OpenEXR sequence':'exr'
};
const choices={
  taskType:['Build environment','Model asset','Assemble scene','Animate','Render'],
  outputFormat:Object.keys(outputs),
  renderer:['Cycles','EEVEE','Workbench'],
  resolution:['1920 × 1080','1280 × 720','2560 × 1440','3840 × 2160','5120 × 2880']
};
export function blenderSettings(fields=[]){
  const values=Array.isArray(fields)?Object.fromEntries(fields.map(f=>[f?.key,f?.value])):fields;
  if(!values||typeof values!=='object')throw Error('Check the Blender settings.');
  const result={};
  for(const [key,allowed] of Object.entries(choices)){
    const value=values[key]??allowed[0];
    if(!allowed.includes(value))throw Error('Invalid Blender setting for '+key+'. Choose a listed value.');
    result[key]=value;
  }
  const folder=values.workingDirectory??'blender';
  const parts=typeof folder==='string'?folder.split(/[\\/]/):[];
  if(!parts.length||parts.length>6||folder.length>96||parts.some(part=>!safeName(part)||
    !/^[\p{L}\p{N}_ -][\p{L}\p{M}\p{N}_ .()-]*$/u.test(part))||/^build_scene\.py$/i.test(parts[0]))
    throw Error('Use a relative Blender output folder such as blender or assets/scene. Avoid reserved names, hidden folders, drive letters and parent paths.');
  result.workingDirectory=parts.join('/');
  return result;
}

export function blenderPrompt(settings,version){
  const s=blenderSettings(settings);
  return [
    'Write only the complete Python source for Blender '+version+' using bpy. The user will review it before Relay executes it. Do not execute code, run commands, use any tools, or call Blender yourself.',
    'Your response must be one plain UTF-8 Python script without commentary, Markdown or a follow-up marker. Do not claim files exist. The script runs as __main__ in a fresh background session with an empty scene. Build the actual requested scene in bpy.context.scene.',
    'Use built-in Blender data and Python modules. Use compatible headless operations and version-specific APIs. Include intentional camera framing and lighting. Set an appropriate frame range and fps if animated. The starting range is 1 through 1.',
    'Use no file or network access, third-party packages, subprocesses, shell commands, add-ons, linked resources, external assets, script handlers, dynamic code evaluation or external dependencies. Never modify other projects.',
    'Leave saving, rendering, exporting, choosing output paths, and quitting to Relay. Do not call these operations in your script. Do not reset factory settings. Do not add audio.',
    'Task: '+s.taskType+'. Renderer: '+s.renderer+'. Resolution: '+s.resolution+'. Output: '+s.outputFormat+'.',
    s.outputFormat==='MP4'?'Set scene.frame_start and scene.frame_end for at least two frames and animate the requested elements.':'',
    'This execution contract supersedes any request to use an external integration, install software, write files directly or provide an explanatory report.'
  ].filter(Boolean).join('\n');
}

const checkDir=async dir=>{
  if(!(await lstat(dir)).isDirectory()||path.relative(dir,await realpath(dir))!=='')
    throw Error('Blender needs a regular local agent folder without symbolic links or junctions.');
};
async function freshWorkspace(cwd,folder){
  if(typeof cwd!=='string'||!path.isAbsolute(cwd)||windows&&!/^[a-z]:[\\/]/i.test(cwd))
    throw Error('Blender requires an absolute local agent folder.');
  const base=path.resolve(cwd);
  let current=path.parse(base).root;
  if(base===current)throw Error('A drive root cannot be a Blender agent folder.');
  // Check each component before creating a descendant. New output directories
  // must be exclusive, never reused paths from another step.
  for(const name of base.slice(current.length).split(path.sep)){
    current=path.join(current,name);
    try{await mkdir(current,{mode:0o700})}catch(e){if(e.code!=='EEXIST')throw e}
    await checkDir(current);
  }
  if((await readdir(base)).length)throw Error('Blender needs an empty agent folder. Start a new run.');
  for(const name of folder.split('/')){
    current=path.join(current,name);
    await mkdir(current,{mode:0o700});
    await checkDir(current);
  }
  return current;
}

// Capture fixed progress markers only. Arbitrary stdout/stderr from approved
// Python must not be copied into a status message or passed to the next model.
const stages={
  setup:'Preparing Blender',script:'Building the scene',save:'Saving scene.blend',
  preview:'Rendering preview.png',export:'Exporting the model',frames:'Rendering frames',movie:'Encoding movie.mp4'
};
const advice={
  setup:'Check the Blender installation, selected renderer and Relay adapter files.',
  script:'Review build_scene.py for unsupported Blender operations or missing dependencies.',
  save:'Check that the scene has geometry and that the run folder is writable.',
  preview:'Check the camera, renderer and available memory. Try a lower resolution.',
  export:'Check Blender’s bundled exporter and the objects in the scene.',
  frames:'Check the frame range, render settings and available disk space.',
  movie:'Check the animation range and the availability of the MPEG-4 and H.264 encoder.'
};
function killTree(child){
  if(!child.pid||child.exitCode!==null||child.signalCode!==null)return;
  if(!windows){
    try{process.kill(-child.pid,'SIGKILL')}catch{child.kill('SIGKILL')}
    return;
  }
  const root=process.env.SystemRoot||'C:\\Windows';
  const killer=spawn(path.join(root,'System32','taskkill.exe'),['/PID',String(child.pid),'/T','/F'],
    {shell:false,windowsHide:true,stdio:'ignore',env:blenderEnv(),timeout:5000});
  killer.once('error',()=>child.kill('SIGKILL'));
  killer.once('close',code=>{if(code!==0)child.kill('SIGKILL')});
}
function execute(file,args,cwd,signal,onEvent){
  signal.throwIfAborted();
  return new Promise((resolve,reject)=>{
    const child=spawn(file,args,{cwd,env:blenderEnv(),windowsHide:true,detached:!windows,
      shell:false,stdio:['ignore','pipe','ignore']});
    let stage='setup',reason='',done=0,tail='';
    const marker=line=>{
      const match=/^RELAY_STAGE (setup|script|save|preview|export|frames|movie)$/.exec(line);
      if(match){
        stage=match[1];
        onEvent(stages[stage]);
        return;
      }
      const error=/^RELAY_FAILURE (SyntaxError|NameError|TypeError|AttributeError|ValueError|KeyError|IndexError|ImportError|RuntimeError|MemoryError|Exception) (\d{1,7})$/.exec(line);
      if(error)reason=error[1]+(Number(error[2])?' at line '+error[2]:'')+'. ';
      const count=/^RELAY_COMPLETE ([1-9]\d{0,6})$/.exec(line);
      if(count)done=Number(count[1]);
    };
    child.stdout.on('data',bytes=>{
      const lines=(tail+bytes.toString('utf8')).split('\n');
      tail=lines.pop().slice(-160);
      for(const line of lines)marker(line.trim());
    });
    const abort=()=>{
      killTree(child);
      child.stdout.destroy();
    };
    signal.addEventListener('abort',abort,{once:true});
    child.once('error',()=>{
      signal.removeEventListener('abort',abort);
      reject(Error('Blender could not launch. Test the connection and check the run folder.'));
    });
    child.once('close',code=>{
      signal.removeEventListener('abort',abort);
      if(signal.aborted)return reject(signal.reason);
      if(code===0&&done)return resolve(done);
      reject(Error('Blender stopped during '+stages[stage].toLowerCase()+'. '+reason+advice[stage]));
    });
  });
}

function validHeader(ext,b){
  switch(ext){
    case '.blend':return b.toString('ascii',0,7)==='BLENDER';
    case '.png':return b.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex'));
    case '.exr':return b.readUInt32LE(0)===20000630;
    case '.glb':return b.toString('ascii',0,4)==='glTF';
    case '.fbx':return b.toString('ascii',0,18)==='Kaydara FBX Binary';
    case '.mp4':return b.toString('ascii',4,8)==='ftyp';
    default:return false;
  }
}
async function checkOutput(dir,name){
  const file=path.join(dir,name);
  let handle;
  try{
    const before=await lstat(file,{bigint:true});
    if(!before.isFile()||before.nlink!==1n||before.size<24n||path.relative(file,await realpath(file))!=='')throw Error();
    handle=await open(file,constants.O_RDONLY|(constants.O_NOFOLLOW||0)|(constants.O_NONBLOCK||0));
    const stat=await handle.stat({bigint:true});
    if(stat.dev!==before.dev||stat.ino!==before.ino||stat.size!==before.size||stat.nlink!==1n)throw Error();
    const buf=Buffer.alloc(24);
    if((await handle.read(buf,0,24,0)).bytesRead!==24||!validHeader(path.extname(name),buf))throw Error();
  }catch{throw Error('Blender did not produce a usable '+name+'.')}
  finally{await handle?.close()}
}
async function checkFrames(out,suffix,count,signal){
  const dir=path.join(out,'frames');
  await checkDir(dir);
  let found=0,example='';
  for await(const entry of await opendir(dir)){
    signal.throwIfAborted();
    if(!/^frame_-?\d{6,8}\.(png|exr)$/.test(entry.name)||!entry.name.endsWith('.'+suffix))continue;
    await checkOutput(dir,entry.name);
    if(!example||entry.name<example)example=entry.name;
    found++;
  }
  if(found!==count)throw Error('The rendered sequence is incomplete. Check your disk space and available memory.');
  return 'frames/ ('+found+' frames, including '+example+')';
}

export async function runBlender({connection,script,cwd,settings,signal,onEvent=()=>{}}){
  signal?.throwIfAborted();
  if(typeof script!=='string'||!script.trim()||!script.isWellFormed()||script.length>256000||
    /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\u202a-\u202e\u2066-\u2069]/u.test(script))
    throw Error('Use one complete, readable Python script of up to 256,000 characters.');
  const opts=blenderSettings(settings);
  const {workingDirectory:folder,outputFormat:format}=opts;
  const file=await verifyBlender(connection);
  const [major,minor]=connection.version.split('.').map(Number);
  const limit=AbortSignal.timeout(2*60*60*1000);
  const stop=signal?AbortSignal.any([signal,limit]):limit;
  stop.throwIfAborted();
  const out=await freshWorkspace(cwd,folder);
  const source=path.join(cwd,'build_scene.py');
  await writeFile(source,script,{flag:'wx',mode:0o600});
  const args=['--background','--factory-startup','--disable-autoexec'];
  if(major>4||major===4&&minor>=2)args.push('--offline-mode');
  args.push('--python-exit-code','17','--python-expr',bootstrap,'--',
    driver,driverHash,digest(script),folder,format,opts.renderer,...opts.resolution.split(' × '));
  let saved=false;
  try{
    onEvent('Starting Blender '+connection.version);
    const count=await execute(file,args,cwd,stop,onEvent);
    stop.throwIfAborted();
    await checkDir(out);
    await checkOutput(out,'scene.blend');
    saved=true;
    const product=outputs[format];
    let detail;
    if(format.endsWith(' sequence'))detail=await checkFrames(out,product,count,stop);
    else{await checkOutput(out,product);detail=product}
    return {text:'Blender '+connection.version+' · '+opts.renderer+' · '+opts.resolution+
      '\n'+folder+'/scene.blend\n'+folder+'/'+detail};
  }catch(e){
    signal?.throwIfAborted();
    if(limit.aborted)throw Error('Blender reached the two-hour run limit. Try fewer frames or a lower resolution.');
    if(!saved){
      try{await checkDir(out);await checkOutput(out,'scene.blend');saved=true}catch{/* No usable scene. */}
    }
    const message=e.code?'Could not verify the Blender outputs in the run folder.':e.message;
    throw Error(message+(saved?' The saved scene is available at '+folder+'/scene.blend.':''));
  }
}
