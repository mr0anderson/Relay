import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdir,mkdtemp,readFile,readdir,rm,writeFile} from 'node:fs/promises';
import {spawn} from 'node:child_process';
import {createServer} from 'node:http';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {once} from 'node:events';
import {setTimeout as delay} from 'node:timers/promises';

test('Local session, workflow storage, approved loopback connector, run history and cancellation',{timeout:20000},async t=>{
  const root=await mkdtemp(join(tmpdir(),'relay-qa-'));
  const child=spawn(process.execPath,[fileURLToPath(new URL('../studio.mjs',import.meta.url)),'--no-open'],{
    env:{...process.env,OPENAI_API_KEY:'',LOCALAPPDATA:root}
  });
  const calls=[];
  const endpoint=createServer(async(req,res)=>{
    let body='';
    for await(const buf of req)body+=buf;
    calls.push({auth:req.headers.authorization,body});
    res.end('received '+JSON.parse(body).input);
  });
  t.after(async()=>{
    endpoint.closeAllConnections();endpoint.close();
    if(child.exitCode===null){child.kill();await once(child,'close')}
    await rm(root,{force:true,recursive:true});
  });
  endpoint.listen(0,'127.0.0.1');
  const log=String((await once(child.stdout,'data'))[0]);
  const url=new URL(log.match(/http:\/\/[^\s]+/)[0]);
  const send=async(a,data={},headers={})=>fetch(url.origin+'/rpc/'+a,{method:'POST',
    headers:{origin:url.origin,'Content-Type':'application/json','X-Relay':url.hash.slice(1),...headers},body:JSON.stringify(data)});
  const call=async(...args)=>{const res=await send(...args);const body=await res.json();assert.equal(res.status,200,body.error);return body};
  const wait=async pred=>{
    for(let i=0;i<100;i++){const s=await call('watch');if(pred(s))return s;await delay(15)}
    throw Error('Run state did not change');
  };
  assert.equal((await send('init',{}, {'X-Relay':''})).status,403);
  assert.equal((await send('init',{}, {origin:'https://example.invalid'})).status,403);
  assert.equal((await fetch(url.origin+'/studio.mjs')).status,403);
  const x=await call('init');
  assert.equal(x.designs.length,1);
  assert.equal(x.designs[0].goal,'');
  const tool={name:'adapter',description:'Read the input',url:'http://127.0.0.1:'+endpoint.address().port+'/read',type:'POST',param:'input',auth:'bearer'};
  const {tools,version}=await call('tool',{tool,secret:'session-secret'});
  assert.equal(tools.length,1);
  assert(!JSON.stringify(tools).includes('session-secret'));
  const design=x.designs[0];
  design.goal='Pass the chosen text';
  design.steps[0]={...design.steps[0],engine:'human',instructions:'Enter text'};
  design.steps.push({...design.steps[0],id:crypto.randomUUID(),engine:'tool',parents:[design.steps[0].id],tools:[tools[0].id],name:'Send',instructions:'{{last}}'});
  const request={current:design.id,designs:[design],version};
  await call('save',request);
  assert.equal((await send('save',request)).status,400);
  const settings=await readFile(join(root,'RelayStudio','studio.json'),'utf8');
  assert(!settings.includes('session-secret'));
  assert.equal(JSON.parse(settings).designs[0].steps.length,2);
  const {id}=await call('start',{design});
  assert.equal((await send('start',{design})).status,400);
  const human=(await wait(x=>x.active?.pending[0]?.kind==='human')).active.pending[0];
  await call('decide',{id:human.id,reply:'local reply',allow:true});
  const approval=(await wait(x=>x.active?.pending[0]?.kind==='permission')).active.pending[0];
  assert.equal(approval.payload,'{"input":"local reply"}');
  assert.equal(calls.length,0);
  assert(!JSON.stringify(approval).includes('session-secret'));
  await call('decide',{id:approval.id,allow:true});
  await wait(x=>!x.active);
  assert.deepEqual(calls,[{auth:'Bearer session-secret',body:approval.payload}]);
  const result=await call('run',{id});
  assert.equal(result.status,'done');
  assert.equal(result.results[1].text,'received local reply');
  assert(!(await readFile(join(root,'RelayStudio','history',id+'.json'),'utf8')).includes('session-secret'));
  await call('delete',{id});
  assert.equal((await call('init')).runs.length,0);
  await call('start',{design});
  await call('stop');
  const stopped=await wait(x=>!x.active);
  assert.equal(stopped.runs[0].status,'stopped');
  assert.equal(calls.length,1);
});

// Give each integration case its own Windows data directory. All HTTP calls
// here are restricted to the child application's ephemeral loopback port.
async function previousLibrary(t,contents){
  const root=await mkdtemp(join(tmpdir(),'relay-migration-'));
  const directory=join(root,'RelayStudio');
  const settings=join(directory,'studio.json'),backup=join(directory,'studio.v1.backup.json');
  await mkdir(join(directory,'history'),{recursive:true});
  await writeFile(settings,contents);
  const children=new Set();
  t.after(async()=>{
    await Promise.all([...children].map(close=>close()));
    await rm(root,{force:true,recursive:true});
  });
  async function open(){
    const child=spawn(process.execPath,[fileURLToPath(new URL('../studio.mjs',import.meta.url)),'--no-open'],{
      env:{...process.env,OPENAI_API_KEY:'',LOCALAPPDATA:root}
    });
    const closed=once(child,'close');
    const close=async()=>{
      if(child.exitCode===null&&child.signalCode===null)child.kill();
      await closed;
      children.delete(close);
    };
    children.add(close);
    let output='',errors='';
    child.stderr.on('data',chunk=>{errors+=chunk});
    const url=await new Promise((resolve,reject)=>{
      child.once('error',reject);
      child.once('close',()=>reject(Error(errors||'Server exited during startup.')));
      child.stdout.on('data',chunk=>{
        output+=chunk;
        const link=output.match(/http:\/\/127\.0\.0\.1:\d+\/#\w{64}/);
        if(link)resolve(new URL(link[0]));
      });
    });
    const call=async(route,body={},expected=200)=>{
      const response=await fetch(url.origin+'/rpc/'+route,{method:'POST',
        headers:{origin:url.origin,'Content-Type':'application/json','X-Relay':url.hash.slice(1)},
        body:JSON.stringify(body)});
      const value=await response.json();
      assert.equal(response.status,expected,value.error);
      return value;
    };
    return {call,close,origin:url.origin};
  }
  return {open,settings,backup,directory};
}

function legacyLibrary(){
  const id=()=>crypto.randomUUID();
  const tool={id:id(),name:'local',description:'Connected endpoint',type:'POST',url:'https://example.invalid/',param:'input',auth:'bearer'};
  const step={name:'Step',instructions:'Keep this text',engine:'human',source:'all',parallel:false,when:'always',inputs:[],tools:[]};
  const first={format:1,id:id(),title:'Blank',goal:'',steps:[{...step,id:id(),instructions:''}]};
  const selected={format:1,id:id(),title:'Saved workflow',goal:'A goal',steps:[
    {...step,id:id(),name:'Start',engine:'codex',write:true,config:true},
    {...step,id:id(),name:'Left'},
    {...step,id:id(),name:'Right',parallel:true},
    {...step,id:id(),name:'Join',engine:'tool',tools:[tool.id],pause:true}
  ]};
  return {version:id(),designs:[first,selected],current:selected.id,tools:[tool],preference:{keep:true}};
}

test('Version 1 upgrade, graph round trip, stale session, restart and history preservation',{timeout:20000},async t=>{
  const old=legacyLibrary(),original=JSON.stringify(old,null,2)+'\r\n';
  const lib=await previousLibrary(t,original);
  const run={id:crypto.randomUUID(),title:'Old run',started:100,ended:200,status:'done',results:[{text:'Prior output'}]};
  const runFile=join(lib.directory,'history',run.id+'.json');
  await writeFile(runFile,JSON.stringify(run));
  const first=await lib.open();
  const state=await first.call('init');
  assert.equal(await readFile(lib.backup,'utf8'),original);
  assert.notEqual(state.version,old.version);
  assert.equal(state.current,old.current);
  assert.deepEqual(state.designs.map(w=>w.id),old.designs.map(w=>w.id));
  assert.deepEqual(state.designs.map(w=>w.format),[2,2]);
  assert.deepEqual(state.preference,old.preference);
  assert.deepEqual(state.tools,[{...old.tools[0],hasKey:false}]);
  assert.deepEqual(state.runs.map(r=>r.id),[run.id]);
  assert.deepEqual(await first.call('run',{id:run.id}),run);
  const steps=state.designs[1].steps;
  assert.deepEqual(steps.map(s=>s.id),old.designs[1].steps.map(s=>s.id));
  const [a,b,c]=steps.map(s=>s.id);
  assert.deepEqual(steps.map(s=>s.parents),[[],[a],[a],[b,c]]);
  assert.ok(steps.every(s=>s.join==='settled'&&s.source==='all'));
  assert.ok(steps[0].write&&steps[0].config);
  assert.deepEqual(steps[3].tools,[old.tools[0].id]);
  assert.ok(steps[3].pause);
  assert.ok(steps.every(s=>s.instructions==='Keep this text'));
  const stale=await lib.open();
  const request={current:state.current,designs:state.designs,version:state.version};
  steps[3].source='direct';
  steps[3].parents=[a,c];
  steps[3].join='any';
  steps[3].x=527;
  steps[3].y=119;
  const {version}=await first.call('save',request);
  assert.notEqual(version,state.version);
  const conflict=await stale.call('save',request,400);
  assert.match(conflict.error,/Another instance/);
  await Promise.all([first.close(),stale.close()]);
  const before=await readFile(lib.settings,'utf8');
  assert.deepEqual(JSON.parse(before).tools,old.tools);
  const restarted=await lib.open();
  const loaded=await restarted.call('init');
  assert.equal(loaded.version,version);
  assert.deepEqual(loaded.designs,state.designs);
  assert.equal(loaded.current,state.current);
  assert.equal(await readFile(lib.settings,'utf8'),before);
  assert.equal(await readFile(lib.backup,'utf8'),original);
  assert.equal(await readFile(runFile,'utf8'),JSON.stringify(run));
  assert.deepEqual((await readdir(lib.directory)).filter(name=>name.startsWith('studio.v1.')),['studio.v1.backup.json']);
});

test('A restored version 1 library cannot overwrite an existing backup',{timeout:12000},async t=>{
  const raw=JSON.stringify(legacyLibrary());
  const lib=await previousLibrary(t,raw);
  await writeFile(lib.backup,'first backup');
  await lib.open();
  assert.equal(await readFile(lib.backup,'utf8'),'first backup');
  const files=(await readdir(lib.directory)).filter(n=>/^studio\.v1\.backup\.[0-9a-f-]{36}\.json$/.test(n));
  assert.equal(files.length,1);
  assert.equal(await readFile(join(lib.directory,files[0]),'utf8'),raw);
});

test('Unreadable data is backed up as-is and never replaced with an empty library',{timeout:12000},async t=>{
  const broken='{"designs":[{"format":1,"incomplete":';
  const lib=await previousLibrary(t,broken);
  await assert.rejects(lib.open(),/Could not read the library/);
  assert.equal(await readFile(lib.settings,'utf8'),broken);
  assert.equal(await readFile(lib.backup,'utf8'),broken);
});

test('A damaged legacy step cannot be silently assigned a new identity',{timeout:12000},async t=>{
  const old=legacyLibrary();
  old.designs[1].steps[0].id='invalid';
  const original=JSON.stringify(old);
  const lib=await previousLibrary(t,original);
  await assert.rejects(lib.open(),/could not preserve workflow IDs/);
  assert.equal(await readFile(lib.settings,'utf8'),original);
  assert.equal(await readFile(lib.backup,'utf8'),original);
});

test('Graph modules and stylesheet are served by the guarded asset list',{timeout:12000},async t=>{
  const lib=await previousLibrary(t,JSON.stringify(legacyLibrary()));
  const first=await lib.open();
  for(const [asset,type] of [['graph.mjs','text/javascript'],['layout.mjs','text/javascript'],['builder.css','text/css'],['toolTemplates.mjs','text/javascript'],['toolDescriptions.mjs','text/javascript']]){
    const response=await fetch(first.origin+'/'+asset);
    assert.equal(response.status,200,asset);
    assert.ok(response.headers.get('content-type').startsWith(type),asset);
    assert.ok((await response.text()).length>0,asset);
  }
  assert.equal((await fetch(first.origin+'/studio.v1.backup.json')).status,403);
});

test('switches providers in a real local session and only restores the selection and models on restart',{timeout:20000},async t=>{
  const root=await mkdtemp(join(tmpdir(),'relay-providers-'));
  let proc;
  async function stop(){
    if(proc?.exitCode===null){proc.kill();await once(proc,'close')}
    proc=null;
  }
  t.after(async()=>{await stop();await rm(root,{force:true,recursive:true})});
  async function launch(){
    proc=spawn(process.execPath,[fileURLToPath(new URL('../studio.mjs',import.meta.url)),'--no-open'],{
      env:{...process.env,OPENAI_API_KEY:'',LOCALAPPDATA:root}
    });
    const output=String((await once(proc.stdout,'data'))[0]);
    const url=new URL(output.match(/http:\/\/[^\s]+/)[0]);
    return async (name,b={},code=200)=>{
      const r=await fetch(url.origin+'/rpc/'+name,{method:'POST',
       headers:{origin:url.origin,'Content-Type':'application/json','X-Relay':url.hash.slice(1)},body:JSON.stringify(b)});
      const data=await r.json();
      assert.equal(r.status,code,data.error);
      assert.doesNotMatch(JSON.stringify(data),/secret-credential/);
      return data;
    };
  }
  let call=await launch();
  const first=await call('init');
  assert.equal(first.provider,'');
  const a=await call('provider',{provider:'openai',active:true,key:'secret-credential-A',model:'example-one',version:first.version});
  assert.equal(a.api,true);
  await call('provider',{provider:'google',active:true,version:first.version},400);
  const b=await call('provider',{provider:'google',active:true,key:'secret-credential-B',model:'example-two',version:a.version});
  assert.equal(b.provider,'google');
  assert.equal(b.providers.openai.hasKey,true);
  const design=first.designs[0];
  Object.assign(design.steps[0],{engine:'api',model:'example-one',modelProvider:'openai',instructions:'Draft a plan.'});
  design.goal='Prepare notes';
  assert.match((await call('start',{design,provider:'openai'},400)).error,/provider changed/);
  design.steps[0].web=true;
  assert.match((await call('start',{design,provider:'google'},400)).error,/web search/);
  await stop();
  const raw=await readFile(join(root,'RelayStudio','studio.json'),'utf8');
  assert.doesNotMatch(raw,/secret-credential/);
  call=await launch();
  const restored=await call('init');
  assert.equal(restored.provider,'google');
  assert.equal(restored.providerModel,'example-two');
  assert.equal(restored.providers.openai.model,'example-one');
  assert.equal(restored.api,false);
  assert.ok(Object.values(restored.providers).every(p=>!p.hasKey));
  assert.match((await call('start',{design,provider:'google'},400)).error,/API key/);
  const none=await call('provider',{provider:'google',active:false});
  assert.equal(none.provider,'');
});
