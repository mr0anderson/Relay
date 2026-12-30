import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdtemp, readdir, readFile, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';
import {Execution} from '../backend/engine.mjs';
import {prepare} from '../backend/tools.mjs';
import {listFiles} from '../backend/artifacts.mjs';
import {id,normalizeLibrary,validate,workflow} from '../ui/schema.mjs';

const step=(engine,options={})=>({id:id(),name:'Agent',engine,instructions:'Follow this brief.',parents:[],...options});
const design=(...steps)=>workflow({format:2,goal:'A test brief',steps});
const fields=settings=>Object.entries(settings).map(([key,value])=>({key,label:key,value:String(value)}));
const api=()=>step('api',{model:'test'});
const unexpected=async()=>{throw Error('Unexpected provider call')};
const custom=()=>({key:'custom-'+id(),engine:'api',label:'Example',instructions:'Deliver requested output.',model:'test',fields:fields({tone:'Direct'})});

async function temp(t){
  const folder=await mkdtemp(join(tmpdir(),'relay-4-'));
  t.after(()=>rm(folder,{recursive:true,force:true}));
  return folder;
}
async function execution(t,w,options={}){
  const folder=await temp(t);
  const run=new Execution({folder,design:w,image:unexpected,api:unexpected,codex:unexpected,tool:unexpected,...options});
  t.after(()=>run.stop());
  return run;
}
async function waitFor(get){
  for(let n=0;n<250;n++){
    const value=await get();
    if(value)return value;
    await delay(10);
  }
  assert.fail('Timed out waiting for a test condition.');
}
const pending=(run,kind)=>waitFor(()=>run.view().pending.find(q=>q.kind===kind));

test('New agent fields survive import while machine access stays detached',()=>{
  const a=step('codex',{requires:'MCP',preset:'connected',write:true,config:true,tools:[id()],
    fields:[{key:'speed',label:'Speed',value:'Fast',options:['Slow','Fast']}]});
  const imported=workflow(design(a),true);
  assert.deepEqual(imported.steps[0].fields,a.fields);
  assert.equal(imported.steps[0].preset,a.preset);
  assert.equal(imported.steps[0].config,false);
  assert.equal(imported.steps[0].write,false);
  assert.deepEqual(imported.steps[0].tools,[]);
  assert.throws(()=>validate(imported),/MCP/);
  imported.steps[0].config=true;
  validate(imported);
  assert.throws(()=>design({...a,fields:[...a.fields,...a.fields]}),/unique/);
  assert.throws(()=>design({...a,fields:fields({tone:'x'.repeat(2001)})}),/2,000/);
  assert.throws(()=>design({...a,fields:fields({'_private':'x'})}),/unique/);
  assert.throws(()=>design({...a,fields:[{...a.fields[0],value:'Other'}]}),/listed/);
});

test('Custom agent records are normalized and invalid library saves are rejected',()=>{
  const spec={...custom(),write:true,config:true,secret:'ignored',icon:'<script>'};
  const raw={custom:[spec],recent:[spec.key,'search'],favorites:['search']};
  const lib=normalizeLibrary(raw);
  assert.deepEqual(normalizeLibrary(lib),lib);
  assert.equal(lib.custom[0].icon,'human');
  assert.equal(lib.custom[0].category,'Custom');
  for(const key of ['config','write','secret'])assert.ok(!(key in lib.custom[0]));
  for(const change of [{label:' '},{key:'invalid'},{instructions:''},{maxTokens:0},{engine:'bad'},{fields:123},{tools:['unknown']}]){
    assert.throws(()=>normalizeLibrary({...raw,custom:[{...spec,...change}]}));
  }
  assert.throws(()=>normalizeLibrary({...raw,custom:[spec,spec]}));
  assert.throws(()=>normalizeLibrary({...raw,recent:['custom-'+id()]}));
  assert.throws(()=>normalizeLibrary({...raw,favorites:['search','search']}));
});

test('Settings reach text and human steps and expand as escaped tool input only on request',async t=>{
  const connector={id:id(),name:'translator',type:'JSON'};
  const a={...api(),fields:fields({tone:'Direct'})};
  const b=step('human',{parents:[a.id],fields:fields({decision:'Pass?'})});
  const c=step('tool',{parents:[b.id],tools:[connector.id],instructions:'{"settings":"{{settings}}","answer":"{{last}}"}',
    fields:fields({text:'a "quotation"\nline'})});
  let incoming;
  const run=await execution(t,design(a,b,c),{
    tools:[connector],api:async({instructions})=>({text:instructions}),
    tool:async(_,raw)=>{incoming=JSON.parse(raw);return 'received'}
  });
  const result=run.run();
  const question=await pending(run,'human');
  assert.match(question.payload,/tone: Direct/);
  assert.match(question.target,/decision: Pass\?/);
  run.decide({id:question.id,allow:true,reply:'Fine'});
  assert.equal((await result).status,'done');
  assert.deepEqual(incoming,{settings:'text: a "quotation"\nline',answer:'Fine'});
});

test('Budget uses reported usage and entered rates, preserves the handoff and blocks excess or unknown spend',async t=>{
  const a=api();
  const b=step('budget',{parents:[a.id]});
  const options={api:async()=>({text:'Original draft',usage:{input:12000,output:3000}})};
  for(const [settings,review] of [
    [{tokenLimit:20000,usdLimit:1,inputRate:10,outputRate:20},false],
    [{tokenLimit:15000,usdLimit:0},true],
    [{tokenLimit:0,usdLimit:0.1,inputRate:10,outputRate:20},true],
    [{tokenLimit:20000,usdLimit:1},true]
  ]){
    const run=await execution(t,design(a,{...b,fields:fields(settings)}),options);
    const result=run.run();
    if(review){
      const request=await pending(run,'permission');
      assert.match(request.payload,/15,000 reported tokens/);
      run.decide({id:request.id,allow:true});
    }
    const data=await result;
    assert.equal(data.status,'done');
    assert.equal(data.results[1].text,'Original draft');
    assert.equal(data.results[1].budget.estimated,settings.inputRate?0.18:0);
  }
  assert.throws(()=>validate(design(a,{...b,fields:fields({tokenLimit:0,usdLimit:0})})),/limit/);
  assert.throws(()=>validate(design(a,{...b,fields:fields({tokenLimit:-1})})),/nonnegative/);
  const declined=await execution(t,design(a,b),{api:async()=>({text:'No usage'})});
  const result=declined.run();
  declined.decide({id:(await pending(declined,'permission')).id,allow:false});
  assert.equal((await result).status,'failed');
});

test('Revision accepts early or performs bounded user-directed API calls and combines usage',async t=>{
  const a=api(),b=step('revision',{parents:[a.id],model:'revision-model',web:true,fields:fields({passes:2,focus:'Clarity'})});
  assert.throws(()=>validate(design(a,{...b,fields:fields({passes:4})})),/revision/);
  assert.throws(()=>validate(design({...b,parents:[]})),/incoming/);
  for(const rounds of [0,1,2]){
    const calls=[];
    const run=await execution(t,design(a,b),{api:async opts=>{
      if(opts.model==='test')return {text:'Draft 0'};
      calls.push(opts);
      return {text:'Draft '+calls.length,usage:{input:123,output:23}};
    }});
    const result=run.run();
    for(let i=0;i<2;i++){
      const request=await pending(run,'revision');
      assert.equal(request.payload,'Draft '+i);
      assert.match(request.target,/focus: Clarity/);
      run.decide({id:request.id,allow:true,reply:i<rounds?'Improve section '+i:''});
      if(i>=rounds)break;
    }
    const data=await result;
    assert.equal(data.status,'done');
    assert.equal(data.results[1].text,'Draft '+rounds);
    assert.equal(data.results[1].usage.output,23*rounds);
    assert.equal(calls.length,rounds);
    for(const [i,call] of calls.entries()){
      assert.match(call.prompt,new RegExp('Draft '+i));
      assert.match(call.prompt,new RegExp('Improve section '+i));
      assert.equal(call.web,false);
      assert.deepEqual(call.tools,[]);
    }
  }
});

// Check the ordinary central directory, CRC-32, stored file bytes and local
// offsets independently of the packaging implementation, on all platforms.
function unpack(bytes){
  const end=bytes.length-22;
  assert.equal(bytes.readUInt32LE(end),0x06054b50);
  let p=bytes.readUInt32LE(end+16);
  const files=new Map();
  for(let i=0;i<bytes.readUInt16LE(end+10);i++){
    assert.equal(bytes.readUInt32LE(p),0x02014b50);
    const n=bytes.readUInt16LE(p+28),offset=bytes.readUInt32LE(p+42);
    const name=bytes.toString('utf8',p+46,p+46+n);
    assert.equal(bytes.readUInt32LE(offset),0x04034b50);
    assert.equal(bytes.readUInt16LE(offset+8),0);
    assert.equal(bytes.toString('utf8',offset+30,offset+30+n),name);
    const content=bytes.subarray(offset+30+n,offset+30+n+bytes.readUInt32LE(p+24));
    let state=0xffffffff;
    for(const byte of content){
      state^=byte;
      for(let j=0;j<8;j++)state=(state>>>1)^(state&1?0xedb88320:0);
    }
    assert.equal(bytes.readUInt32LE(p+16),(state^0xffffffff)>>>0);
    assert.equal(bytes.readUInt32LE(offset+14),bytes.readUInt32LE(p+16));
    files.set(name,content);
    p+=46+n;
  }
  assert.equal(p,end);
  return files;
}
test('ZIP bundle streams only selected safe artifacts plus generated files and optional text',async t=>{
  const a=step('codex'),b=step('codex');
  const bytes=Buffer.alloc(270001,17);
  for(const includeText of ['Yes','No']){
    const c=step('bundle',{parents:[a.id,b.id],source:'pick',inputs:[a.id],fields:fields({filename:'My files.zip',includeText})});
    const run=await execution(t,design(a,b,c),{codex:async({cwd})=>{
      await writeFile(join(cwd,'data.csv'),bytes);
      await writeFile(join(cwd,'credentials.txt'),'Private');
      await writeFile(join(cwd,'ignored.exe'),'Not for inclusion');
      return {text:'Summary\n~~~json filename=items.json\n{"a":1}\n~~~'};
    }});
    const data=await run.run();
    assert.equal(data.status,'done',data.results[2].message);
    const items=await listFiles(run.workspaces,data);
    assert.ok(items.files.some(f=>f.path==='03/My files.zip'));
    const output=unpack(await readFile(join(run.folder,'03','My files.zip')));
    assert.equal(output.size,includeText==='Yes'?3:2);
    assert.deepEqual(output.get('01/files/data.csv'),bytes);
    assert.equal(output.get('01/generated/items.json').toString(),'{"a":1}');
    assert.equal(output.has('01/output.txt'),includeText==='Yes');
  }
  for(const filename of ['../test.zip','con.zip','report.txt','c:\\path.zip']){
    assert.throws(()=>validate(design(a,step('bundle',{parents:[a.id],fields:fields({filename})}))),/filename/);
  }
  const run=await execution(t,design(a,step('bundle',{parents:[a.id],fields:fields({includeText:'No'})})),
    {codex:async()=>({text:'Plain answer'})});
  assert.equal((await run.run()).status,'failed');
  assert.deepEqual(await readdir(join(run.folder,'02')),[]);
});

async function session(t,root){
  const child=spawn(process.execPath,[fileURLToPath(new URL('../studio.mjs',import.meta.url)),'--no-open'],{
    env:{...process.env,OPENAI_API_KEY:'',LOCALAPPDATA:root}
  });
  const closed=once(child,'close');
  let log='',errors='';
  child.stdout.on('data',v=>{log+=v});
  child.stderr.on('data',v=>{errors+=v});
  const close=async()=>{if(child.exitCode===null&&child.signalCode===null)child.kill();await closed};
  t.after(close);
  const address=await waitFor(()=>{
    if(child.exitCode!==null)assert.fail(errors);
    return log.match(/http:\/\/127\.0\.0\.1:\d+\/#\w{64}/)?.[0];
  });
  const url=new URL(address);
  async function rpc(route,payload={},expected=200){
    const res=await fetch(url.origin+'/rpc/'+route,{method:'POST',
      headers:{'Content-Type':'application/json',origin:url.origin,'X-Relay':url.hash.slice(1)},body:JSON.stringify(payload)});
    const answer=await res.json();
    assert.equal(res.status,expected,answer.error);
    return answer;
  }
  return {rpc,close};
}

test('Agent library is revision-checked, persists on restart and cannot grant model or tool access',async t=>{
  const root=await temp(t);
  const first=await session(t,root);
  const state=await first.rpc('init');
  assert.deepEqual(state.library,{custom:[],favorites:[],recent:[]});
  const agent={...custom(),config:true,write:true,secret:'test-secret'};
  const library={custom:[agent],favorites:[agent.key],recent:['search',agent.key]};
  const request={version:state.version,designs:state.designs,current:state.current,library};
  await first.rpc('save',{...request,library:{...library,custom:[agent,agent]}},400);
  assert.equal((await first.rpc('init')).version,state.version);
  await first.rpc('save',request);
  await first.rpc('save',request,400);
  await first.close();
  const second=await session(t,root);
  const saved=await second.rpc('init');
  assert.deepEqual(saved.library,normalizeLibrary(library));
  assert.doesNotMatch(JSON.stringify(saved),/test-secret/);
  await second.rpc('plan',{id:id(),task:'Draft a guide',engine:'local',customIds:['missing']},400);
  const a=api(),b=step('revision',{parents:[a.id],model:'test'});
  assert.match((await second.rpc('start',{design:design(a,b)},400)).error,/API key/);
  await second.close();
});

test('Codex file permissions require explicit opt-in and default ZIP packaging stays local',async t=>{
  const a=step('codex',{preset:'excel',fields:fields({tab:'Totals'})});
  const b=step('bundle',{parents:[a.id],pause:true});
  for(const write of [false,true]){
    const calls=[];
    const run=await execution(t,design({...a,write},b),{
      codex:async opts=>{
        calls.push(opts);
        if(opts.write)await writeFile(join(opts.cwd,'totals.csv'),'Total\n5');
        return {text:'Computed total'};
      }
    });
    const running=run.run();
    const question=await pending(run,'review');
    assert.equal(calls.length,1);
    assert.equal(calls[0].write,write);
    assert.equal(calls[0].config,false);
    assert.match(calls[0].prompt,/tab: Totals/);
    run.decide({id:question.id,allow:true});
    const result=await running;
    assert.equal(result.status,'done',result.results[1].message);
    const files=unpack(await readFile(join(run.folder,'02','deliverables.zip')));
    assert.equal(files.has('01/files/totals.csv'),write);
    assert.equal(files.get('01/output.txt').toString(),'Computed total');
  }
});

test('Local draft includes only explicitly allowed saved connectors and never substitutes or runs another',async t=>{
  const root=await temp(t);
  const local=await session(t,root);
  const make=name=>local.rpc('tool',{tool:{name,description:'No connection expected',param:'input',
    auth:'bearer',url:'https://example.invalid/'+name,type:'POST'},secret:'not-for-planning'});
  await make('DesiredAdapter');
  const {tools}=await make('OtherAdapter');
  const [chosen,other]=tools;
  const role={...custom(),engine:'tool',model:'',label:'My tool specialist',instructions:'{{last}}',tools:[chosen.id],shareFiles:true};
  const initial=await local.rpc('init');
  await local.rpc('save',{version:initial.version,designs:initial.designs,current:initial.current,
    library:{custom:[role],favorites:[],recent:[]}});
  for(const toolIds of [[],[other.id],[chosen.id]]){
    const draft=await local.rpc('plan',{id:id(),task:'Ask My tool specialist to review the draft.',engine:'local',customIds:[role.key],toolIds});
    const own=draft.design.steps.find(s=>s.preset===role.key);
    assert.ok(own);
    assert.deepEqual(own.tools,toolIds.includes(chosen.id)?[chosen.id]:[]);
    assert.ok(draft.design.steps.every(s=>!s.write&&!s.config&&!s.shareFiles));
    assert.doesNotMatch(JSON.stringify(draft),/not-for-planning|example\.invalid/);
  }
  assert.deepEqual((await local.rpc('init')).runs,[]);
  await local.close();
});

const adapter={id:id(),name:'local',type:'exe',file:'C:\\Program Files\\Example\\adapter.exe',args:[]};
test('Sharing is opt-in per step, limited to a connected local tool or video and disabled on imports',()=>{
  const a=api(),b=step('tool',{tools:[adapter.id],parents:[a.id]});
  assert.equal(design(a,b).steps[1].shareFiles,false);
  b.shareFiles=true;
  for(const engine of ['tool','video']){
    const w=design(a,{...b,engine});
    validate(w,[adapter]);
    assert.equal(w.steps[1].shareFiles,true);
    for(const type of ['GET','POST','JSON'])assert.throws(()=>validate(w,[{...adapter,type}]),/local Windows/);
    assert.equal(workflow(w,true).steps[1].shareFiles,false);
    const role={...custom(),engine,tools:[adapter.id],shareFiles:true};
    assert.ok(!normalizeLibrary({custom:[role],favorites:[],recent:[]}).custom[0].shareFiles);
  }
  assert.throws(()=>validate(design(a,{...b,source:'none'}),[adapter]),/incoming agents/);
  assert.throws(()=>validate(design(a,{...b,engine:'api',model:'test'}),[adapter]),/local Windows/);
});

test('Local adapters get the approved path list only for selected public files, with no manifest in model prompts',async t=>{
  for(const [engine,shareFiles] of [['tool',false],['tool',true],['video',true]]){
    const a=step('codex'),b=step('codex');
    const c=step(engine,{parents:[a.id,b.id],source:'pick',inputs:[a.id],tools:[adapter.id],shareFiles,instructions:'Read selected files. {{goal}}'});
    const d={...api(),parents:[c.id]};
    let received,downstream;
    const run=await execution(t,design(a,b,c,d),{
      tools:[adapter],codex:async({cwd})=>{
        await writeFile(join(cwd,cwd.endsWith('01')?'selected.txt':'unrelated.txt'),'only-in-file');
        await writeFile(join(cwd,'credentials.txt'),'private');
        await writeFile(join(cwd,'unsafe.cmd'),'ignored');
        return {text:'Report mentions a made-up path C:\\other\\not-real.csv'};
      },
      tool:async(tool,text,{approve})=>{
        await approve(prepare(tool,text));
        received=text;
        const path=join(run.folder,'01','selected.txt');
        return shareFiles?text+'\nReturned '+path+' '+JSON.stringify(path):'Finished';
      },
      api:async({prompt})=>{downstream=prompt;return {text:'Done'}}
    });
    const result=run.run();
    const approval=await pending(run,'permission');
    assert.equal(received,undefined);
    const [instructions,manifest]=approval.payload.split('\n\nRelay Studio files (JSON)\n');
    assert.equal(instructions,'Read selected files. A test brief');
    if(shareFiles)assert.deepEqual(JSON.parse(manifest),[join(run.folder,'01','selected.txt')]);
    else assert.equal(manifest,undefined);
    assert.doesNotMatch(approval.payload,/only-in-file|unrelated|credentials|unsafe\.cmd|not-real/);
    run.decide({id:approval.id,allow:true});
    const data=await result;
    assert.equal(data.status,'done',data.results[2].message);
    assert.equal(received,approval.payload);
    assert.ok(!downstream.includes(run.folder));
    assert.ok(!downstream.includes(run.data.id));
    assert.doesNotMatch(downstream,/Relay Studio files|only-in-file/);
  }
});

test('Changing the selected files during the review prevents the local call',async t=>{
  const a=step('codex'),b=step('tool',{parents:[a.id],tools:[adapter.id],shareFiles:true});
  let invoked=false;
  const run=await execution(t,design(a,b),{
    tools:[adapter],codex:async({cwd})=>{await writeFile(join(cwd,'old.txt'),'old');return {text:'Report'}},
    tool:async(tool,text,{approve})=>{await approve(prepare(tool,text));invoked=true;return 'Finished'}
  });
  const running=run.run();
  const approval=await pending(run,'permission');
  await writeFile(join(run.folder,'01','new.txt'),'new');
  run.decide({id:approval.id,allow:true});
  const data=await running;
  assert.equal(data.status,'failed');
  assert.match(data.results[1].message,/changed during approval/);
  assert.equal(invoked,false);
});
