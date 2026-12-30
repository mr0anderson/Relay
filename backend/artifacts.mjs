// Downloadable output is rooted at the application's own workspace directory.
// Never trust absolute paths recorded by an agent, returned by a tool or sent
// by the browser. Dot-prefixed entries and common private names are omitted.
// Node's standard fs API does not expose the Windows Hidden/System attribute
// bits. A non-dot filename marked hidden only by Windows can still appear.
import path from 'node:path';
import { constants } from 'node:fs';
import { lstat, open, opendir, realpath } from 'node:fs/promises';
import { pipeline } from 'node:stream/promises';

const MAX_FILES=400, MAX_ENTRIES=3000, MAX_DEPTH=12, MAX_PATH=1800;
const UUID=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const unavailable='File unavailable. Refresh the outputs and try again.';
const types=new Map();
function accept(mime,extensions){
  for(const extension of extensions.split(' '))types.set('.'+extension,mime);
}
accept('application/pdf','pdf');
accept('application/zip','zip');
accept('application/gzip','gz tgz');
accept('application/octet-stream','7z rar tar psd ai eps indd xls ppt doc odg epub dxf step stp usd usda usdc dae flv lottie aep prproj');
accept('application/json','geojson topojson');
accept('image/jxl','jxl');
accept('application/rtf','rtf');
accept('application/vnd.openxmlformats-officedocument.wordprocessingml.document','docx');
accept('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','xlsx');
accept('application/vnd.openxmlformats-officedocument.presentationml.presentation','pptx');
accept('application/vnd.oasis.opendocument.text','odt');
accept('application/vnd.oasis.opendocument.spreadsheet','ods');
accept('application/vnd.oasis.opendocument.presentation','odp');
accept('application/json','json ipynb geojson');
accept('application/x-ndjson','jsonl ndjson');
accept('application/xml','xml');
accept('text/plain','txt log rst tex toml sql r c cpp cs cc h hpp java rs go rb php ts tsx jsx kt swift dart lua scss sass less vue svelte graphql glsl wgsl');
accept('text/x-python','py');
accept('text/javascript','js mjs cjs');
accept('text/css','css');
accept('text/html','html htm');
accept('text/markdown','md markdown');
accept('text/csv','csv');
accept('text/tab-separated-values','tsv');
accept('application/yaml','yaml yml');
accept('application/vnd.apache.parquet','parquet');
accept('image/png','png');
accept('image/apng','apng');
accept('image/jpeg','jpg jpeg');
accept('image/gif','gif');
accept('image/webp','webp');
accept('image/avif','avif');
accept('image/bmp','bmp');
accept('image/tiff','tif tiff');
accept('image/svg+xml','svg');
accept('image/x-icon','ico');
accept('image/heic','heic');
accept('video/mp4','mp4 m4v');
accept('video/webm','webm');
accept('video/quicktime','mov');
accept('video/x-matroska','mkv');
accept('video/x-msvideo','avi');
accept('video/mpeg','mpeg mpg');
accept('audio/mpeg','mp3');
accept('audio/wav','wav');
accept('audio/mp4','m4a');
accept('audio/ogg','ogg oga opus');
accept('audio/flac','flac');
accept('audio/aac','aac');
accept('text/vtt','vtt');
accept('application/x-subrip','srt');
accept('model/gltf-binary','glb');
accept('model/gltf+json','gltf');
accept('model/stl','stl');
accept('model/obj','obj');
accept('application/octet-stream','blend fbx usdz exr');

const sensitive=/(?:^|[^a-z0-9])(?:auth(?:entication|orization)?|oauth|secrets?|tokens?|credentials?|passwords?|passwd|cookies?|sessions?|keys?|(?:api|access|auth|oauth|client|private|refresh|bearer|session)[._ -]?(?:keys?|tokens?|secrets?)|service[._ -]?accounts?|id[._ -]?(?:rsa|ed25519|ecdsa|dsa)|env(?:ironment)?|login[._ -]?data|wallet|keychain|keystore|node_modules|__pycache__)(?:[^a-z0-9]|$)/i;
const disguised=/\.(?:exe|com|bat|cmd|ps1|scr|pif|vbs|vbe|msi|lnk|url|hta|dll|sys|reg|jar|wsf|wsh|pem|pfx|key)(?:\.|$)/i;
export function safeName(name){
  return typeof name==='string' && name.length>0 && name.length<=255 && name.isWellFormed() &&
    !/^[.\s~$]|[.\s]$|[\/\\:<>"|?*\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]|~\d+(?:\.|$)/u.test(name) &&
    !/^(?:con|nul|prn|aux|conin\$|conout\$|com[0-9¹²³]|lpt[0-9¹²³])\s*(?:\.|$)/i.test(name) &&
    !sensitive.test(name)&&!disguised.test(name);
}
function kind(name){return types.get(path.extname(name).toLowerCase())}
function same(a,b){return a.dev===b.dev&&a.ino===b.ino}
function regular(stat){return stat.isFile()&&stat.nlink===1n&&stat.size<=BigInt(Number.MAX_SAFE_INTEGER)}
async function inspect(file,folder){
  const stat=await lstat(file,{bigint:true});
  if(stat.isSymbolicLink()||!(folder?stat.isDirectory():regular(stat)))throw Error(unavailable);
  if(path.relative(file,await realpath(file))!=='')throw Error(unavailable);
  return stat;
}
async function runRoot(workspaces,run){
  if(typeof run?.id!=='string'||!UUID.test(run.id)||!Array.isArray(run.results)||!path.isAbsolute(workspaces))
    throw Error(unavailable);
  const base=path.resolve(workspaces);
  // lstat each component separately, so a symlink or junction in the path
  // cannot be hidden by resolving its target before checking the boundary.
  let dir=path.parse(base).root;
  for(const segment of base.slice(dir.length).split(path.sep).filter(Boolean)){
    dir=path.join(dir,segment);
    if(!(await lstat(dir)).isDirectory())throw Error(unavailable);
  }
  await inspect(base,true);
  const root=path.join(base,run.id);
  await inspect(root,true);
  return root;
}

export async function listFiles(workspaces,run){
  let root;
  try{root=await runRoot(workspaces,run)}
  catch(e){if(e.code==='ENOENT')return {files:[],truncated:false};throw Error('This run has no safe workspace.')}
  const files=[];
  let visited=0,truncated=false;
  async function walk(parts,step){
    const dir=path.join(root,...parts);
    try{
      await inspect(dir,true);
      // Include the scene itself before a large subfolder of individual frames.
      const nested=[];
      for await(const entry of await opendir(dir)){
        if(++visited>MAX_ENTRIES||files.length>=MAX_FILES){truncated=true;break}
        if(!safeName(entry.name)||entry.isSymbolicLink())continue;
        const names=[...parts,entry.name],relative=names.join('/');
        if(names.length>MAX_DEPTH||relative.length>MAX_PATH){truncated=true;continue}
        if(entry.isDirectory())nested.push(names);
        else if(entry.isFile()&&kind(entry.name)){
          try{
            const info=await inspect(path.join(dir,entry.name),false);
            files.push({path:relative,name:entry.name,size:Number(info.size),step,mime:kind(entry.name)});
          }catch{ /* Ignore moved, incomplete, hard-linked or unreadable files. */ }
        }
      }
      for(const names of nested){
        if(visited>MAX_ENTRIES||files.length>=MAX_FILES){truncated=true;break}
        await walk(names,step);
      }
    }catch{ /* Agent output directories can disappear while a run is active. */ }
  }
  // Keep the assembled download discoverable even when the source folders
  // already contain the maximum number of individual outputs.
  const steps=[...run.results.slice(0,80).entries()].sort(([,a],[,b])=>Number(b?.engine==='bundle')-Number(a?.engine==='bundle'));
  for(const [position,[index,result]] of steps.entries()){
    if(result?.hasFolder===true)await walk([String(index+1).padStart(2,'0')],index+1);
    if(visited>MAX_ENTRIES||files.length>=MAX_FILES&&position+1<run.results.length){truncated=true;break}
  }
  files.sort((a,b)=>a.step-b.step||a.path.localeCompare(b.path));
  return {files,truncated};
}

async function verifiedFile(workspaces,run,relative){
  if(typeof relative!=='string'||relative.length>MAX_PATH)throw Error(unavailable);
  const parts=relative.split('/'),name=parts.at(-1),step=parts[0];
  if(parts.length<2||parts.length>MAX_DEPTH||!parts.every(safeName)||!kind(name)||
    !/^\d{2}$/.test(step)||Number(step)<1||Number(step)>80||run.results?.[Number(step)-1]?.hasFolder!==true)
    throw Error(unavailable);
  let file=await runRoot(workspaces,run);
  for(const dir of parts.slice(0,-1)){
    file=path.join(file,dir);
    await inspect(file,true);
  }
  file=path.join(file,name);
  return {name,file,stat:await inspect(file,false)};
}

export async function writableStep(workspaces,run,step,name){
  if(!Number.isInteger(step)||step<1||step>run.results.length||!safeName(name)||kind(name)!=='application/zip')
    throw Error('Choose a simple ZIP filename such as deliverables.zip.');
  const folder=path.join(await runRoot(workspaces,run),String(step).padStart(2,'0'));
  await inspect(folder,true);
  return folder;
}

export async function openArtifact(workspaces,run,relative){
  let handle;
  try{
    const before=await verifiedFile(workspaces,run,relative);
    // Revalidate the entire path after opening, compare identities with the
    // held descriptor, and stream only that descriptor. No reopen by filename.
    handle=await open(before.file,constants.O_RDONLY|(constants.O_NOFOLLOW||0)|(constants.O_NONBLOCK||0));
    const stat=await handle.stat({bigint:true});
    const after=await verifiedFile(workspaces,run,relative);
    if(!regular(stat)||!same(before.stat,stat)||!same(after.stat,stat))throw Error(unavailable);
    return {name:before.name,handle,size:Number(stat.size)};
  }catch{
    await handle?.close().catch(()=>{});
    throw Error(unavailable);
  }
}

export async function downloadFile(workspaces,run,relative,res){
  let handle;
  try{
    const opened=await openArtifact(workspaces,run,relative);
    handle=opened.handle;
    const {name,size}=opened,ascii=name.replace(/[^a-zA-Z0-9._ -]/g,'_');
    const encoded=encodeURIComponent(name).replace(/['()*]/g,c=>'%'+c.charCodeAt(0).toString(16).toUpperCase());
    res.writeHead(200,{
      'Content-Type':'application/octet-stream','Content-Length':String(size),
      'Content-Disposition':'attachment; filename="'+ascii+'"; filename*=UTF-8\'\''+encoded,
      'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Cross-Origin-Resource-Policy':'same-origin',
      'Content-Security-Policy':"default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; sandbox",
      'Referrer-Policy':'no-referrer','X-Frame-Options':'DENY'
    });
    if(!size)res.end();
    else await pipeline(handle.createReadStream({start:0,end:size-1,autoClose:true}),res);
  }catch{
    if(res.headersSent){res.destroy();return}
    throw Error(unavailable);
  }finally{await handle?.close().catch(()=>{})}
}
