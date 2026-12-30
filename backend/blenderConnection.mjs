// Relay's desktop service is the only component that resolves or opens programs.
// Discovery only lists paths. A connection is created by an explicit version test.
import path from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {createHash} from 'node:crypto';
import {access, open, opendir, realpath, stat} from 'node:fs/promises';
import {constants} from 'node:fs';

const windows=process.platform==='win32';
const runFile=promisify(execFile);
const filename=windows?'blender.exe':'blender';
const badPath='Select the full path to a local '+filename+' installation.';
const changed='The Blender installation changed. Test the connection again in Local software.';

function localDrive(dir){
  if(typeof dir!=='string'||!/^[a-z]:[\\/]/i.test(dir)||/[<>:"|?*\x00-\x1f]/.test(dir.slice(2)))return false;
  return !dir.slice(3).split(/[\\/]/).some(s=>/[ .]$/.test(s)||/^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i.test(s));
}
function localPath(value){
  return typeof value==='string'&&value.length<=2048&&!/[\x00-\x1f]/.test(value)&&
    (windows?localDrive(value):value.startsWith('/')&&!value.startsWith('//'));
}
function clean(value){
  if(typeof value!=='string')throw Error(badPath);
  const file=value.trim().replace(/^"([^"]+)"$/,'$1');
  if(!localPath(file)||(windows?path.basename(file).toLowerCase():path.basename(file))!==filename||
    /[\\/]$/.test(file))throw Error(badPath);
  return path.normalize(file);
}

// Build the Windows roots separately so discovery can be checked without Windows.
// There is no recursive drive scan, install command or lookup via a shell.
export function windowsBlenderRoots(env){
  const roots=new Set(),fixed=new Set(),join=path.win32.join;
  const programs=[env.ProgramW6432,env.ProgramFiles,env['ProgramFiles(x86)'],'C:\\Program Files','C:\\Program Files (x86)'];
  for(const base of programs.filter(localDrive)){
    roots.add(join(base,'Blender Foundation'));
    roots.add(join(base,'Blender'));
    fixed.add(join(base,'Steam','steamapps','common','Blender','blender.exe'));
  }
  if(localDrive(env.LOCALAPPDATA)){
    for(const dir of ['Blender Foundation','Blender','Programs\\Blender Foundation','Programs\\Blender']){
      roots.add(join(env.LOCALAPPDATA,dir));
    }
    fixed.add(join(env.LOCALAPPDATA,'Microsoft','WinGet','Links','blender.exe'));
  }
  for(const dir of ['C:\\Steam','C:\\SteamLibrary','D:\\SteamLibrary','D:\\Steam']){
    fixed.add(join(dir,'steamapps','common','Blender','blender.exe'));
  }
  return {roots:[...roots],fixed:[...fixed]};
}

async function nearby(root,files){
  files.add(path.join(root,filename));
  try{
    let count=0;
    for await(const entry of await opendir(root)){
      if(++count>128)break;
      if(entry.isDirectory()&&/^(?:blender(?:[ _-].*)?|\d+\.\d+.*)$/i.test(entry.name)){
        files.add(path.join(root,entry.name,filename));
      }
    }
  }catch{/* An absent or inaccessible optional installation root is normal. */}
}
async function resolveExecutable(value){
  const requested=clean(value);
  let file;
  try{
    file=clean(await realpath(requested));
    if(!(await stat(file)).isFile())throw Error();
    await access(file,constants.X_OK);
  }catch{
    throw Error('Could not find a usable local '+filename+' at that location. Browse to your Blender installation.');
  }
  return file;
}
function versionInPath(file){
  const v=path.dirname(file).match(/(?:^|[\\/])(?:Blender[ _-]*)?(\d{1,3})\.(\d{1,3})(?:\.(\d{1,3}))?(?:[\\/ _-]|$)/i);
  return v?Number(v[1])*1e6+Number(v[2])*1e3+Number(v[3]||0):0;
}
export async function detectBlender(){
  const {roots,fixed}=windows?windowsBlenderRoots(process.env):{roots:[],fixed:[]};
  const files=new Set(fixed);
  await Promise.all(roots.map(root=>nearby(root,files)));
  for(const item of (process.env.PATH||'').split(path.delimiter,128)){
    const dir=item.trim().replace(/^"([^"]+)"$/,'$1');
    if(localPath(dir))files.add(path.join(dir,filename));
  }
  const found=new Map(),list=[...files].slice(0,512);
  for(let n=0;n<list.length;n+=12){
    await Promise.all(list.slice(n,n+12).map(async candidate=>{
      try{
        const file=await resolveExecutable(candidate);
        found.set(windows?file.toLowerCase():file,file);
      }catch{/* This candidate is not installed. */}
    }));
  }
  // Sorting only uses folder names. Never start a discovered executable here.
  return [...found.values()].sort((a,b)=>versionInPath(b)-versionInPath(a)||a.localeCompare(b)).slice(0,32);
}

function systemRoot(){
  const root=process.env.SystemRoot||'C:\\Windows';
  if(!localDrive(root))throw Error('Windows system directory unavailable.');
  return root;
}
export function blenderEnv(){
  // No API keys, proxy credentials, PYTHONPATH, BLENDER_* overrides or inherited PATH.
  const allowed=new Set(('USERPROFILE APPDATA LOCALAPPDATA PROGRAMDATA PROGRAMFILES PROGRAMFILES(X86) '+
    'PROGRAMW6432 SYSTEMROOT SYSTEMDRIVE WINDIR TEMP TMP TMPDIR HOMEDRIVE HOMEPATH USERNAME '+
    'USER HOME LANG LC_ALL XDG_RUNTIME_DIR').split(' '));
  const env=Object.fromEntries(Object.entries(process.env).filter(([key])=>allowed.has(key.toUpperCase())));
  env.PATH=windows?[path.join(systemRoot(),'System32'),systemRoot()].join(';'):'/usr/bin:/bin';
  return env;
}

// Windows PowerShell ships with Windows. Use a fixed system path, STA, no profile
// and unchanging command text. The starting folder is passed only as data.
const picker=String.raw`
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$dialog = [System.Windows.Forms.OpenFileDialog]::new()
try {
    $dialog.Title = 'Select Blender for Relay Studio'
    $dialog.Filter = 'Blender (blender.exe)|blender.exe'
    $dialog.CheckFileExists = $true
    $dialog.Multiselect = $false
    $dialog.RestoreDirectory = $true
    if ($env:RELAY_BLENDER_START) { $dialog.InitialDirectory = $env:RELAY_BLENDER_START }
    if ($dialog.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) {
        [Console]::Write($dialog.FileName)
    }
} finally {
    $dialog.Dispose()
}
`;
async function systemDialog(command,extra,timeout){
  const cwd=path.join(systemRoot(),'System32','WindowsPowerShell','v1.0');
  const {stdout}=await runFile(path.join(cwd,'powershell.exe'),
    ['-NoLogo','-NoProfile','-NonInteractive','-STA','-Command',command],{
      env:{...blenderEnv(),...extra},cwd,timeout,maxBuffer:16384,windowsHide:true,shell:false,encoding:'utf8'
    });
  return stdout.replace(/^\uFEFF/,'').trim();
}
let browsing=false;
export async function browseBlender(initialPath=''){
  if(!windows)throw Error('Browse is available on Windows. You can paste the executable path instead.');
  if(browsing)throw Error('The Blender picker is already open. Check the Windows taskbar.');
  let dir=process.env.ProgramFiles||'';
  try{dir=path.dirname(clean(initialPath))}catch{/* Start at Program Files. */}
  browsing=true;
  let file;
  try{
    file=await systemDialog(picker,{RELAY_BLENDER_START:localDrive(dir)?dir:''},300000);
  }catch{
    throw Error('The Windows file picker could not open or timed out. Paste the path to blender.exe instead.');
  }finally{browsing=false}
  return file?clean(file):'';
}

async function checkDrive(file){
  if(!windows)return;
  // A mapped network share can have a drive letter. Confirm the selected
  // executable is local before starting it even if the spelling looks local.
  const check="[Console]::Write([System.IO.DriveInfo]::new($env:RELAY_BLENDER_DRIVE).DriveType.ToString())";
  let kind;
  try{
    kind=await systemDialog(check,{RELAY_BLENDER_DRIVE:path.parse(file).root},10000);
  }catch{
    throw Error('Windows could not verify the Blender drive. Check that Windows PowerShell is available.');
  }
  if(!['Fixed','Removable','Ram'].includes(kind))throw Error(badPath);
}
async function identity(value){
  const file=await resolveExecutable(value);
  await checkDrive(file);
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
    for await(const chunk of handle.createReadStream({autoClose:false,start:0,end:info.size-1,signal:AbortSignal.timeout(30000)})){
      hash.update(chunk);
    }
    const after=await handle.stat();
    if(after.size!==info.size||after.mtimeMs!==info.mtimeMs)throw Error();
    return {file,fingerprint:hash.digest('hex')};
  }catch{
    throw Error('Cannot verify this Blender executable. Choose your installed copy and test it again.');
  }finally{await handle?.close().catch(()=>{})}
}

export async function testBlender(value){
  const connection=await identity(value);
  const {file}=connection;
  let output;
  try{
    const result=await runFile(file,['--version'],{cwd:path.dirname(file),env:blenderEnv(),shell:false,
      windowsHide:true,timeout:15000,killSignal:'SIGKILL',maxBuffer:128*1024,encoding:'utf8'});
    output=result.stdout+'\n'+result.stderr;
  }catch(error){
    if(error.killed)throw Error('The Blender version check timed out or produced too much output.');
    throw Error('Blender could not start. Check the installation and choose the correct executable.');
  }
  const version=output.match(/^\s*Blender[ \t]+(\d{1,3}\.\d{1,3}(?:\.\d{1,4})?)(?=\s|$)/im)?.[1];
  if(!version)throw Error('The program did not report a Blender version. Select the installed Blender executable.');
  return {...connection,version};
}

export async function verifyBlender(connection){
  if(!connection?.file||!(/^[a-f0-9]{64}$/.test(connection.fingerprint||''))||
    !/^\d{1,3}\.\d{1,3}(?:\.\d{1,4})?$/.test(connection.version||'')){
    throw Error('Test Blender in Connections → Local software first.');
  }
  const {file,fingerprint}=await identity(connection.file);
  if(file!==connection.file||fingerprint!==connection.fingerprint)throw Error(changed);
  return file;
}
