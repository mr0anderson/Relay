import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,rm,writeFile,symlink,link,rename,truncate} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {listFiles} from '../backend/artifacts.mjs';

const windows=process.platform==='win32';
async function fixture(t){
  const root=await mkdtemp(path.join(tmpdir(),'relay-outputs-'));
  const app=path.join(root,'RelayStudio'),work=path.join(app,'workspaces');
  const run={id:randomUUID(),title:'Finished',status:'done',started:1,ended:2,folder:root,
    results:[{hasFolder:true},{hasFolder:false},{hasFolder:true}]};
  const directory=path.join(work,run.id);
  const history=path.join(app,'history');
  await mkdir(history,{recursive:true});
  await writeFile(path.join(history,run.id+'.json'),JSON.stringify(run));
  await mkdir(work);
  async function add(relative,body='contents'){
    const file=path.join(directory,relative);
    await mkdir(path.dirname(file),{recursive:true});
    await writeFile(file,body);
    return file;
  }
  let child;
  t.after(async()=>{
    if(child&&child.exitCode===null&&child.signalCode===null){
      const ended=once(child,'close');child.kill();await ended;
    }
    await rm(root,{force:true,recursive:true});
  });
  async function server(mock=false){
    // No browser launch, real Codex installation or API credentials.
    const bin=path.join(root,'bin');
    await mkdir(bin);
    if(mock){
      assert.ok(!windows);
      await writeFile(path.join(bin,'codex'),'#!'+process.execPath+'\n'+`
        const fs=require('node:fs'),path=require('node:path');
        const args=process.argv,dir=args[args.indexOf('--cd')+1];
        fs.writeFileSync(path.join(dir,'live.txt'),'output');
        process.stdin.resume();
        console.log(JSON.stringify({type:'item.completed',item:{type:'agent_message',text:'created'}}));
        console.log(JSON.stringify({type:'turn.completed'}));`,{mode:0o700});
    }
    child=spawn(process.execPath,[fileURLToPath(new URL('../studio.mjs',import.meta.url)),'--no-open'],{
      env:{...process.env,OPENAI_API_KEY:'',LOCALAPPDATA:root,PATH:bin}
    });
    const output=String((await once(child.stdout,'data'))[0]);
    const url=new URL(output.match(/http:\/\/127\.0\.0\.1:\d+\/#\w{64}/)[0]);
    const post=(route,body={},headers={})=>fetch(url.origin+'/rpc/'+route,{method:'POST',
      headers:{'X-Relay':url.hash.slice(1),'Content-Type':'application/json',origin:url.origin,...headers},
      body:JSON.stringify(body)});
    const json=async(route,body)=>{
      const response=await post(route,body);
      const data=await response.json();
      assert.equal(response.status,200,data.error);
      return data;
    };
    return {origin:url.origin,post,json};
  }
  return {root,work,run,directory,add,server};
}

test('Discovery accepts user outputs in the right step, omits private names and blocked file types',async t=>{
  const {work,run,add}=await fixture(t);
  assert.deepEqual(await listFiles(work,run),{files:[],truncated:false});
  const names={
    '01/chart.SVG':'image/svg+xml','01/nested/animation.gif':'image/gif',
    '01/presentation.pptx':'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    '01/plan.pdf':'application/pdf','01/site/index.html':'text/html','01/site/style.css':'text/css',
    '01/site/app.mjs':'text/javascript','01/data/summary.csv':'text/csv','03/sequence.webm':'video/webm',
    '03/movie.mp4':'video/mp4','03/scene.glb':'model/gltf-binary','03/voice.wav':'audio/wav'
  };
  for(const name of Object.keys(names))await add(name,'aé');
  for(const name of ['01/.env.json','01/readme.exe','01/hidden.cmd','01/start.ps1','01/launch.lnk','01/hidden.exe.txt',
    '01/.git/info.txt','01/.cache/cache.md','01/tokens.json','01/Auth.json','01/API-KEY.txt','01/private_key.csv',
    '01/passwords.txt','01/credentials/info.json','01/not-a-file.unknown','01/confuse\u202epdf.txt','01/node_modules/index.js',
    '02/absent.txt','04/no-step.txt','1/other.pdf','00/other.txt','at-root.md'])await add(name);
  const data=await listFiles(work,run);
  assert.equal(data.truncated,false);
  assert.deepEqual(Object.fromEntries(data.files.map(f=>[f.path,f.mime])),names);
  for(const f of data.files){
    assert.equal(f.name,f.path.split('/').at(-1));
    assert.equal(f.step,Number(f.path.slice(0,2)));
    assert.equal(f.size,3);
  }
  await assert.rejects(listFiles(work,{...run,id:'../history'}));
});

test('Discovery is bounded and counts byte sizes without loading large files',async t=>{
  const {work,run,add}=await fixture(t);
  const movie=await add('01/big.mp4','');
  await truncate(movie,24*1024*1024);
  await add('01/'+'sub/'.repeat(13)+'too-deep.txt');
  const limited=await listFiles(work,run);
  assert.equal(limited.truncated,true);
  assert.deepEqual(limited.files,[{name:'big.mp4',path:'01/big.mp4',size:24*1024*1024,step:1,mime:'video/mp4'}]);
  for(let n=0;n<410;n+=10)await Promise.all(Array.from({length:10},(_,i)=>add('01/'+(n+i)+'.md')));
  const many=await listFiles(work,run);
  assert.equal(many.files.length,400);
  assert.equal(many.truncated,true);
});

test('Only authenticated requests can stream attachments. No inline HTML, raw paths or deleted runs',{timeout:15000},async t=>{
  const {run,add,server}=await fixture(t);
  const id=run.id;
  const html='<script>never execute</script>\n';
  const filename='01/folder/Résumé (1).html';
  await add(filename,html);
  await add('01/empty.md','');
  await add('01/credentials.json','sensitive');
  await add('01/bad.bat','blocked');
  await add('02/extra.csv','wrong step');
  const bytes=Buffer.alloc(3*1024*1024+57,0x93);
  await add('03/film.mp4',bytes);
  const {origin,post,json}=await server();
  const csp=(await fetch(origin)).headers.get('content-security-policy');
  assert.match(csp,/img-src 'self' blob:;/);
  assert.match(csp,/media-src blob:;/);
  assert.match(csp,/script-src 'self';/);
  assert.match(csp,/frame-ancestors 'none'/);
  assert.equal((await fetch(origin+'/outputs.mjs')).status,200);
  assert.equal((await fetch(origin+'/rpc/file')).status,403);
  for(const route of ['files','file']){
    const req={id,path:filename};
    assert.equal((await post(route,req,{'X-Relay':''})).status,403);
    assert.equal((await post(route,req,{origin:'https://example.invalid'})).status,403);
    assert.equal((await post(route,{...req,id:randomUUID()})).status,400);
  }
  const files=(await json('files',{id})).files;
  assert.equal(files.length,3);
  assert.ok(files.some(f=>f.path===filename));
  const result=await post('file',{id,path:filename});
  assert.equal(result.status,200);
  assert.equal(result.headers.get('content-type'),'application/octet-stream');
  assert.equal(result.headers.get('x-content-type-options'),'nosniff');
  assert.match(result.headers.get('content-disposition'),/^attachment;.*filename\*=UTF-8''R%C3%A9sum%C3%A9%20%281%29\.html$/);
  assert.match(result.headers.get('content-security-policy'),/default-src 'none'.*sandbox/);
  assert.equal(await result.text(),html);
  const movie=await post('file',{id,path:'03/film.mp4'});
  assert.equal(movie.status,200);
  assert.equal(Number(movie.headers.get('content-length')),bytes.length);
  assert.deepEqual(Buffer.from(await movie.arrayBuffer()),bytes);
  assert.equal(await (await post('file',{id,path:'01/empty.md'})).text(),'');
  for(const p of [undefined,null,5,{},['01/empty.md'],'01/../empty.md','../history/'+id+'.json','01/./empty.md',
    '01//empty.md','01/%2e%2e/test.txt','01/empty.md:secret.txt','/etc/passwd','01\\empty.md','C:\\test.txt',
    '01/credentials.json','01/bad.bat','01/CON.txt','02/extra.csv','00/empty.md','1/empty.md','01/.hidden.md']){
    const r=await post('file',{id,path:p});
    assert.equal(r.status,400,JSON.stringify(p));
    assert.doesNotMatch(await r.text(),/sensitive|blocked|wrong step/);
  }
  await json('delete',{id});
  assert.equal((await post('file',{id,path:filename})).status,400);
  assert.equal((await post('files',{id})).status,400);
});

test('Junctions, linked workspaces and files replaced after discovery are not served',{timeout:15000},async t=>{
  const {run,root,work,directory,add,server}=await fixture(t);
  const outside=path.join(root,'private');
  await mkdir(outside);
  const target=path.join(outside,'original.txt');
  await writeFile(target,'private bytes');
  const file=await add('01/download.txt');
  const {post,json}=await server();
  const id=run.id;
  assert.equal((await json('files',{id})).files.length,1);
  await rm(file);
  await link(target,file);
  assert.equal((await post('file',{id,path:'01/download.txt'})).status,400);
  await rm(file);
  if(!windows){
    await symlink(target,file);
    assert.equal((await post('file',{id,path:'01/download.txt'})).status,400);
  }
  const makeLink=(from,to)=>symlink(from,to,windows?'junction':'dir');
  await makeLink(outside,path.join(directory,'01','redirect'));
  await makeLink(outside,path.join(directory,'03'));
  assert.equal((await json('files',{id})).files.length,0);
  for(const p of ['01/redirect/original.txt','03/original.txt']){
    assert.equal((await post('file',{id,path:p})).status,400);
  }
  await add('01/plain.txt');
  await rename(directory,directory+'-moved');
  await makeLink(directory+'-moved',directory);
  assert.equal((await post('file',{id,path:'01/plain.txt'})).status,400);
  assert.equal((await post('files',{id})).status,400);
  await rm(directory);
  await rename(directory+'-moved',directory);
  await rename(work,work+'-moved');
  await makeLink(work+'-moved',work);
  assert.equal((await post('file',{id,path:'01/plain.txt'})).status,400);
  assert.equal((await post('files',{id})).status,400);
});

test('Running and completed workflow outputs are available from the same route',{skip:windows,timeout:15000},async t=>{
  const {server}=await fixture(t),{json,post}=await server(true);
  const design=(await json('init')).designs[0];
  design.goal='Offline test';
  design.steps[0].instructions='Create a file';
  design.steps.push({...design.steps[0],id:randomUUID(),parents:[design.steps[0].id],name:'Wait',engine:'human'});
  const {id}=await json('start',{design});
  let pending;
  for(let n=0;n<150&&!pending;n++){
    const current=await json('run',{id});
    assert.equal(current.status,'running');
    pending=current.pending?.[0];
    if(!pending)await new Promise(r=>setTimeout(r,20));
  }
  assert.ok(pending);
  assert.equal((await json('files',{id})).files[0].path,'01/live.txt');
  assert.equal(await (await post('file',{id,path:'01/live.txt'})).text(),'output');
  await json('decide',{id:pending.id,allow:true,reply:'done'});
  assert.equal((await json('run',{id})).status,'done');
  assert.equal((await json('files',{id})).files[0].path,'01/live.txt');
});
