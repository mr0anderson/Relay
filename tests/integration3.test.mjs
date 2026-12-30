import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdtemp, readFile, readdir, rm, stat, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {Execution} from '../backend/engine.mjs';
import {defaultImageModel,id,validate,workflow} from '../ui/schema.mjs';

const step=(engine,options={})=>({id:id(),name:'Agent',engine,instructions:'My instructions',parents:[],...options});
const design=(...steps)=>workflow({format:2,goal:'A test brief',steps});
const connector={type:'POST',id:id(),name:'adapter'};
const unexpected=async()=>{throw Error('Unexpected provider call')};
async function temp(t){
  const folder=await mkdtemp(join(tmpdir(),'relay-3-'));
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
    await sleep(20);
  }
  assert.fail('Timed out waiting for a test condition.');
}

test('Media settings round trip, default image model and detached imports',()=>{
  const image=step('image'),video=step('video',{tools:[connector.id],parents:[image.id]});
  const w=design(image,video);
  assert.equal(w.steps[0].model,defaultImageModel);
  assert.deepEqual(workflow(w),w);
  validate(w,[connector]);
  assert.throws(()=>validate(design({...image,model:'text-only'})),/Image model/);
  assert.throws(()=>validate(w,[]),/missing tool/);
  const imported=workflow(w,true);
  assert.deepEqual(imported.steps[1].tools,[]);
  assert.deepEqual(imported.steps[1].parents,[image.id]);
  assert.throws(()=>validate(imported,[connector]),/one video tool/);
  imported.steps[1].when='off';
  validate(imported);
});

test('Image uses the selected handoff, brief and review note, with a dedicated folder',async t=>{
  const a=step('api',{model:'test'}),b=step('image',{parents:[a.id],pause:true});
  let sent;
  const run=await execution(t,design(a,b),{
    refs:'User reference',keys:new Map([['openai','unit-test-key']]),
    api:async()=>({text:'Previous answer'}),
    image:async details=>{sent=details;return {text:'Saved in the step folder',usage:{output:101}}}
  });
  const result=run.run();
  const review=await waitFor(()=>run.view().pending[0]);
  assert.equal(review.kind,'review');
  assert.equal(sent,undefined);
  run.decide({id:review.id,allow:true,reply:'Test guidance'});
  const data=await result;
  assert.equal(data.status,'done');
  assert.equal(sent.key,'unit-test-key');
  assert.equal(sent.model,defaultImageModel);
  assert.equal(sent.folder,join(data.folder,'02'));
  assert.ok((await stat(sent.folder)).isDirectory());
  for(const part of ['My instructions','A test brief','User reference','Previous answer','Test guidance'])assert.ok(sent.prompt.includes(part));
  assert.doesNotMatch(sent.prompt,/fenced block|FOLLOW_UP/);
  assert.equal(data.results[1].hasFolder,true);
  assert.deepEqual(data.results[1].usage,{output:101});
  assert.doesNotMatch(JSON.stringify(data),/unit-test-key/);
});

test('Video calls only the selected connector after approval and supports ordinary prompts',async t=>{
  const a=step('api',{model:'test'}),b=step('video',{parents:[a.id],tools:[connector.id]});
  let approved=false;
  const run=await execution(t,design(a,b),{
    tools:[{...connector,id:id(),name:'other'},connector],
    api:async()=>({text:'Previous text'}),
    tool:async(tool,text,options)=>{
      assert.equal(tool.id,connector.id);
      assert.equal(options.video,true);
      assert.ok((await stat(options.cwd)).isDirectory());
      await options.approve({payload:text});
      approved=true;
      return 'https://example.invalid/video.mp4';
    }
  });
  const running=run.run();
  const approval=await waitFor(()=>run.view().pending[0]);
  assert.equal(approval.kind,'permission');
  assert.equal(approved,false);
  assert.match(approval.payload,/My instructions.*A test brief.*Previous text/s);
  assert.doesNotMatch(approval.payload,/fenced block/);
  run.decide({id:approval.id,allow:true});
  const result=await running;
  assert.equal(result.status,'done');
  assert.equal(approved,true);
  assert.equal(result.results[1].hasFolder,true);
  assert.deepEqual(result.results[1].actions,[connector.name]);
});

test('JSON tool and video placeholders preserve arbitrary strings and raw JSON handoffs',async t=>{
  const tool={...connector,type:'JSON'};
  const a=step('api',{model:'test'}),answer='{"title":"A \\"quoted\\" value"}';
  const options={parents:[a.id],tools:[tool.id],instructions:'{"message":"{{goal}}\\n{{context}}","structured":{{last}}}'};
  const b=step('video',options),c=step('tool',options),d=step('tool',{...options,instructions:'{{last}}'});
  const values=[];
  const run=await execution(t,design(a,b,c,d),{
    tools:[tool],api:async()=>({text:answer}),
    tool:async(_,text,{video})=>{values.push({video,value:JSON.parse(text)});return 'received'}
  });
  const result=await run.run();
  assert.equal(result.status,'done');
  const structured=JSON.parse(answer);
  assert.equal(values.length,3);
  assert.equal(values.filter(x=>x.video).length,1);
  assert.equal(values.filter(x=>x.value.structured).length,2);
  for(const {value} of values){
    assert.deepEqual(value,value.structured?{message:'A test brief\n## Agent\n'+answer,structured}:structured);
  }
});

async function session(t){
  const root=await temp(t);
  // A local, abortable fetch stub records the planner request. It cannot
  // open an external connection, generate media or spend account credit.
  const path=join(root,'fetch.mjs');
  await writeFile(path,[
    "import {writeFileSync} from 'node:fs';",
    "globalThis.fetch=async (url,{body,signal})=>{",
    "  writeFileSync(new URL('./request.json',import.meta.url),body);",
    "  signal.throwIfAborted();",
    "  return new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(signal.reason),{once:true}));",
    "};"
  ].join('\n'));
  const child=spawn(process.execPath,['--import',pathToFileURL(path).href,fileURLToPath(new URL('../studio.mjs',import.meta.url)),'--no-open'],{
    env:{...process.env,OPENAI_API_KEY:'',LOCALAPPDATA:root}
  });
  const closed=once(child,'close');
  t.after(async()=>{if(child.exitCode===null&&child.signalCode===null)child.kill();await closed});
  let errors='',log='';
  child.stderr.on('data',v=>{errors+=v});
  child.stdout.on('data',v=>{log+=v});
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
  return {root,rpc,origin:url.origin};
}

test('Planning creates an editable draft without saving, starting work or exposing ignored tools',{timeout:15000},async t=>{
  const {root,rpc,origin}=await session(t);
  const state=await rpc('init');
  const file=join(root,'RelayStudio','studio.json'),before=await readFile(file,'utf8');
  assert.equal((await fetch(origin+'/presets.mjs')).status,200);
  const spec={id:id(),task:'Plan a written guide and arrange a final review.',engine:'local',target:'api'};
  for(const bad of [{id:'bogus'},{task:' '},{task:'A'.repeat(32001)},{engine:'other'},{target:'other'},{model:'--bad'},{toolIds:[id()]}]){
    await rpc('plan',{...spec,...bad},400);
  }
  assert.match((await rpc('plan',{...spec,engine:'api'},400)).error,/API key/);
  const {design:draft,warnings}=await rpc('plan',spec);
  assert.equal(draft.goal,spec.task);
  assert.notEqual(draft.id,state.current);
  assert.ok(draft.steps.some(a=>a.engine==='api'));
  assert.ok(Array.isArray(warnings));
  assert.equal(await readFile(file,'utf8'),before);
  assert.deepEqual((await rpc('init')).runs,[]);
  assert.deepEqual(await readdir(join(root,'RelayStudio','workspaces')),[]);
  draft.steps[0].instructions='Editable before execution.';
  await rpc('save',{current:draft.id,designs:[...state.designs,draft],version:state.version});
  assert.deepEqual((await rpc('init')).designs[1],draft);
  assert.match((await rpc('start',{design:design(step('image'))},400)).error,/API key/);
  assert.match((await rpc('start',{design:design(step('video'))},400)).error,/video tool/);
});

test('Planner allows one request, sends selected names, ignores mismatched cancellations and releases on abort',{timeout:15000},async t=>{
  const {root,rpc}=await session(t);
  const connection={type:'POST',name:'OnlyThisTool',url:'https://example.invalid/private-destination',auth:'bearer',description:'Private tool description'};
  const {tools}=await rpc('tool',{tool:connection,secret:'never-share-this'});
  await rpc('tool',{tool:{...connection,name:'OtherTool'}});
  await rpc('key',{key:'test-planner-key'});
  const request={engine:'api',id:id(),task:'Draft a short guide using the chosen tool.',toolIds:[tools[0].id]};
  const underway=rpc('plan',request,400);
  const body=await waitFor(()=>readFile(join(root,'request.json'),'utf8').catch(()=>null));
  assert.match(body,/OnlyThisTool/);
  assert.doesNotMatch(body,/OtherTool|private-destination|Private tool description|never-share-this|test-planner-key/);
  assert.deepEqual(await rpc('cancelPlan',{id:id()}),{cancelled:false});
  assert.match((await rpc('plan',{...request,id:id()},400)).error,/being generated/);
  assert.deepEqual(await rpc('cancelPlan',{id:request.id}),{cancelled:true});
  assert.match((await underway).error,/cancelled/);
  assert.deepEqual(await rpc('cancelPlan',{id:request.id}),{cancelled:false});
  assert.ok((await rpc('plan',{...request,engine:'local',id:id()})).design);
  assert.deepEqual((await rpc('init')).runs,[]);
});
