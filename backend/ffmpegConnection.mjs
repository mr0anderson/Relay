// Relay discovers FFmpeg on the local PC without launching any candidate.
// A successful explicit test pins the encoder and its sibling ffprobe together.
import path from 'node:path';
import {constants} from 'node:fs';
import {access,open,opendir,realpath,stat} from 'node:fs/promises';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {createHash} from 'node:crypto';
import {blenderEnv as localEnv} from './blenderConnection.mjs';

const windows=process.platform==='win32';
const invoke=promisify(execFile);
const filename=windows?'ffmpeg.exe':'ffmpeg';
const probeName=windows?'ffprobe.exe':'ffprobe';
const invalid='Choose the full path to a local '+filename+' installation.';
const missing='Choose an FFmpeg installation with '+filename+' and '+probeName+' in the same folder.';
const changed='The FFmpeg installation changed. Test FFmpeg again in Local software.';

function localDrive(dir){
  if(typeof dir!=='string'||!/^[a-z]:[\\/]/i.test(dir)||/[<>:"|?*\x00-\x1f]/.test(dir.slice(2)))return false;
  return !dir.slice(3).split(/[\\/]/).some(s=>/[ .]$/.test(s)||/^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i.test(s));
}
function localPath(value){
  return typeof value==='string'&&value.length<=2048&&!/[\x00-\x1f]/.test(value)&&
    (windows?localDrive(value):value.startsWith('/')&&!value.startsWith('//')&&!/(?:^|\/)\.{1,2}(?:$|\/)/.test(value));
}
function clean(value,name=filename){
  if(typeof value!=='string')throw Error(invalid);
  const file=value.trim().replace(/^"([^"]+)"$/,'$1');
  if(!localPath(file)||/[\\/]$/.test(file)||(windows?path.basename(file).toLowerCase():path.basename(file))!==name)
    throw Error(invalid);
  return path.normalize(file);
}

export function windowsFFmpegRoots(env){
  const join=path.win32.join,roots=new Set(),fixed=new Set();
  const add=dir=>{
    fixed.add(join(dir,'bin','ffmpeg.exe'));
    fixed.add(join(dir,'ffmpeg.exe'));
  };
  for(const base of ['C:\\','D:\\',env.SystemDrive&&env.SystemDrive+'\\',env.ProgramW6432,env.ProgramFiles,
    env['ProgramFiles(x86)'],'C:\\Program Files','C:\\Program Files (x86)','C:\\Tools','D:\\Tools',env.USERPROFILE,
    env.LOCALAPPDATA,env.LOCALAPPDATA&&join(env.LOCALAPPDATA,'Programs')].filter(localDrive)){
    add(join(base,'ffmpeg'));
    roots.add(join(base,'ffmpeg'));
    if(!base.endsWith('\\'))roots.add(base);
  }
  if(localDrive(env.LOCALAPPDATA)){
    fixed.add(join(env.LOCALAPPDATA,'Microsoft','WinGet','Links','ffmpeg.exe'));
    roots.add(join(env.LOCALAPPDATA,'Microsoft','WinGet','Packages'));
  }
  if(localDrive(env.ProgramFiles))roots.add(join(env.ProgramFiles,'WinGet','Packages'));
  if(localDrive(env.USERPROFILE)){
    for(const dir of ['Desktop','Downloads']){
      roots.add(join(env.USERPROFILE,dir));
      add(join(env.USERPROFILE,dir));
    }
    for(const id of ['ffmpeg','ffmpeg-shared','ffmpeg-essentials'])
      add(join(env.USERPROFILE,'scoop','apps',id,'current'));
  }
  for(const base of [env.ChocolateyInstall,'C:\\ProgramData\\chocolatey'].filter(localDrive))
    for(const id of ['ffmpeg','ffmpeg-shared','ffmpeg-full'])roots.add(join(base,'lib',id,'tools'));
  return {fixed:[...fixed],roots:[...roots]};
}
async function scan(dir,files,nested=false){
  try{
    let count=0,matches=0;
    for await(const entry of await opendir(dir)){
      if(++count>512||matches>=16)break;
      if(!entry.isDirectory()||!/^(?:(?:gyan|btbn)\.)?ffmpeg(?:[._ -].*)?$/i.test(entry.name))continue;
      matches++;
      const child=path.join(dir,entry.name);
      files.add(path.join(child,'bin',filename));
      files.add(path.join(child,filename));
      if(nested)await scan(child,files);
    }
  }catch{ /* A missing or unreadable optional installation root is normal. */ }
}
async function resolveExecutable(value,name=filename){
  const requested=clean(value,name);
  try{
    const file=clean(await realpath(requested),name);
    if(!(await stat(file)).isFile())throw Error();
    await access(file,constants.X_OK);
    return file;
  }catch{throw Error(missing)}
}
export async function detectFFmpeg(){
  const {fixed,roots}=windows?windowsFFmpegRoots(process.env):{fixed:[],roots:[]};
  const files=new Set(fixed);
  for(const item of (process.env.PATH||'').split(path.delimiter,160)){
    const dir=item.trim().replace(/^"([^"]+)"$/,'$1');
    if(localPath(dir))files.add(path.join(dir,filename));
  }
  // Windows Extract All may nest the downloaded build under a second folder
  // of the same name. Only descend into FFmpeg-named folders, at most once.
  await Promise.all(roots.map(dir=>scan(dir,files,/\\(?:WinGet\\Packages|Desktop|Downloads)$/i.test(dir))));
  const found=new Map(),list=[...files].slice(0,768);
  for(let n=0;n<list.length;n+=12){
    await Promise.all(list.slice(n,n+12).map(async candidate=>{
      try{
        const file=await resolveExecutable(candidate);
        if(windows&&/[\\/](?:shims|chocolatey[\\/]bin)[\\/]/i.test(file))return;
        const probe=await resolveExecutable(path.join(path.dirname(file),probeName),probeName);
        if(path.relative(path.dirname(file),path.dirname(probe)))return;
        found.set(windows?file.toLowerCase():file,file);
      }catch{ /* Both binaries must be available. */ }
    }));
  }
  // Prefer installed binaries over files in a download folder.
  const rank=file=>/[\\/](?:Desktop|Downloads)[\\/]/i.test(file)?2:/[\\/]bin[\\/]ffmpeg/i.test(file)?0:1;
  return [...found.values()].sort((a,b)=>rank(a)-rank(b)||a.localeCompare(b,undefined,{numeric:true})).slice(0,32);
}

const picker=String.raw`
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$dialog = [System.Windows.Forms.OpenFileDialog]::new()
try {
    $dialog.Title = 'Select FFmpeg for Relay Studio'
    $dialog.Filter = 'FFmpeg (ffmpeg.exe)|ffmpeg.exe'
    $dialog.CheckFileExists = $true
    $dialog.Multiselect = $false
    $dialog.RestoreDirectory = $true
    if ($env:RELAY_FFMPEG_START) { $dialog.InitialDirectory = $env:RELAY_FFMPEG_START }
    if ($dialog.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) {
        [Console]::Write($dialog.FileName)
    }
} finally {
    $dialog.Dispose()
}
`;
async function systemDialog(command,extra,timeout){
  const root=process.env.SystemRoot||'C:\\Windows';
  if(!localDrive(root))throw Error('Windows system directory unavailable.');
  const cwd=path.join(root,'System32','WindowsPowerShell','v1.0');
  const {stdout}=await invoke(path.join(cwd,'powershell.exe'),
    ['-NoLogo','-NoProfile','-NonInteractive','-STA','-Command',command],{
      env:{...localEnv(),...extra},cwd,timeout,maxBuffer:16384,windowsHide:true,shell:false,encoding:'utf8'
    });
  return stdout.replace(/^\uFEFF/,'').trim();
}
let browsing=false;
export async function browseFFmpeg(initialPath=''){
  if(!windows)throw Error('Browse is available on Windows. You can paste the executable path instead.');
  if(browsing)throw Error('The FFmpeg picker is already open. Check the Windows taskbar.');
  let dir=process.env.ProgramFiles||'';
  try{dir=path.dirname(clean(initialPath))}catch{ /* Start at Program Files. */ }
  browsing=true;
  let file;
  try{
    file=await systemDialog(picker,{RELAY_FFMPEG_START:localDrive(dir)?dir:''},300000);
  }catch{
    throw Error('The Windows file picker could not open or timed out. Paste the path to ffmpeg.exe instead.');
  }finally{browsing=false}
  return file?clean(file):'';
}
async function checkDrive(root){
  if(!windows)return;
  const check="[Console]::Write([System.IO.DriveInfo]::new($env:RELAY_FFMPEG_DRIVE).DriveType.ToString())";
  let kind;
  try{kind=await systemDialog(check,{RELAY_FFMPEG_DRIVE:root},10000)}
  catch{throw Error('Windows could not verify the FFmpeg drive. Check that Windows PowerShell is available.')}
  if(!['Fixed','Removable','Ram'].includes(kind))throw Error(invalid);
}
async function digest(file){
  let handle;
  try{
    handle=await open(file,'r');
    const info=await handle.stat();
    if(!info.isFile()||!info.size||info.size>1024*1024*1024)throw Error();
    if(windows){
      const header=Buffer.alloc(64);
      await handle.read(header,0,64,0);
      if(header.readUInt16LE(0)!==0x5a4d)throw Error();
      const pe=Buffer.alloc(4);
      await handle.read(pe,0,4,header.readUInt32LE(60));
      if(pe.readUInt32LE(0)!==0x4550)throw Error();
    }
    const hash=createHash('sha256');
    for await(const chunk of handle.createReadStream({start:0,end:info.size-1,autoClose:false,signal:AbortSignal.timeout(30000)}))
      hash.update(chunk);
    const after=await handle.stat();
    if(after.size!==info.size||after.mtimeMs!==info.mtimeMs)throw Error();
    return hash.digest('hex');
  }catch{throw Error('Cannot verify FFmpeg and ffprobe. Choose a trusted installation and test again.')}
  finally{await handle?.close().catch(()=>{})}
}
async function identity(value){
  const requested=clean(value);
  const root=path.parse(requested).root;
  await checkDrive(root);
  const file=await resolveExecutable(requested);
  if(root!==path.parse(file).root)await checkDrive(path.parse(file).root);
  const probe=await resolveExecutable(path.join(path.dirname(file),probeName),probeName);
  if(path.relative(path.dirname(file),path.dirname(probe)))throw Error(missing);
  if(windows&&/[\\/](?:shims|chocolatey[\\/]bin)[\\/]/i.test(file))
    throw Error('Select ffmpeg.exe inside the installation’s bin folder instead of the package manager shortcut.');
  const [fingerprint,probeFingerprint]=await Promise.all([digest(file),digest(probe)]);
  return {file,probe,fingerprint,probeFingerprint};
}
async function query(file,flag){
  try{
    const {stdout,stderr}=await invoke(file,['-hide_banner',flag],{cwd:path.dirname(file),env:localEnv(),
      windowsHide:true,shell:false,timeout:15000,killSignal:'SIGKILL',maxBuffer:512*1024,encoding:'utf8'});
    return stdout+'\n'+stderr;
  }catch{throw Error('FFmpeg or ffprobe could not start. Check the installation and test the connection again.')}
}
export async function testFFmpeg(value){
  const result=await identity(value);
  const [main,other,encoders]=await Promise.all([
    query(result.file,'-version'),query(result.probe,'-version'),query(result.file,'-encoders')
  ]);
  const version=main.match(/^ffmpeg version ([A-Za-z0-9._+~-]{1,128})(?:\s|$)/im)?.[1];
  if(!version||!/^ffprobe version [A-Za-z0-9._+~-]+(?:\s|$)/im.test(other))
    throw Error('Expected FFmpeg and ffprobe to report their versions. Check your selected installation.');
  const codes=new Set([...encoders.matchAll(/^\s*[AV][A-Z.]{5}\s+([\w-]+)\s/gm)].map(m=>m[1]));
  if(!codes.has('libx264')||!codes.has('aac'))throw Error('Choose an FFmpeg build with the libx264 and AAC encoders.');
  return {...result,version,encoder:'libx264',webm:codes.has('libvpx-vp9')&&codes.has('libopus')};
}
export async function verifyFFmpeg(connection){
  if(!connection?.file||!connection.probe||connection.encoder!=='libx264'||
     !/^[A-Za-z0-9._+~-]{1,128}$/.test(connection.version||'')||
     ![connection.fingerprint,connection.probeFingerprint].every(d=>/^[a-f0-9]{64}$/.test(d||'')))
    throw Error('Test FFmpeg in Connections → Local software first.');
  const current=await identity(connection.file);
  if(Object.keys(current).some(key=>connection[key]!==current[key]))throw Error(changed);
  return current.file;
}
