import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { available, groups, id, normalizeStep, ordered, validate, workflow } from '../ui/schema.mjs';
import { Execution } from '../backend/engine.mjs';

const step=(name,parents=[],options={})=>({
  id:id(),name,parents:parents.map(p=>p.id),engine:'api',instructions:name,model:'fake',...options
});
const graph=steps=>workflow({format:2,goal:'Offline task',steps});
const key=({instructions})=>instructions.split('\n')[0];
const unexpected=async()=>{throw Error('Unexpected runner')};
const byName=data=>Object.fromEntries(data.results.map(r=>[r.name,r]));

async function setup(t,steps,api=async options=>({text:'Output '+key(options)})){
  const folder=await mkdtemp(join(tmpdir(),'relay-graph-'));
  const run=new Execution({design:graph(steps),folder,api,codex:unexpected,tool:unexpected});
  t.after(async()=>{
    run.stop();
    await rm(folder,{recursive:true,force:true});
  });
  return run;
}
async function waitFor(get){
  for(let i=0;i<200;i++){
    const value=get();
    if(value)return value;
    await delay(5);
  }
  assert.fail('Timed out waiting for graph state');
}

test('blank workflow starts with a single unconnected agent and explicit routing defaults',()=>{
  const w=workflow();
  assert.equal(w.format,2);
  assert.equal(w.steps.length,1);
  const [a]=w.steps;
  assert.equal(a.join,'any');
  assert.equal(a.source,'direct');
  assert.deepEqual(a.parents,[]);
  assert.equal(a.x,null);
  assert.equal(a.y,null);
  assert.equal(normalizeStep({x:Infinity}).x,null);
  assert.equal(normalizeStep({x:-2}).x,0);
  assert.equal(normalizeStep({y:1e10}).y,100000);
  assert.deepEqual(workflow(w),w);
});

test('topological order is stable, nonmutating and independent of incoming connection order',()=>{
  const a=step('A'),b=step('B'),c=step('C',[a]),d=step('D',[b,c]),e=step('E',[a]);
  const input=[d,c,a,b,e];
  const sorted=ordered(input);
  assert.deepEqual(sorted,[a,c,b,d,e]);
  assert.equal(sorted[0],a);
  assert.equal(sorted[3],d);
  assert.deepEqual(input,[d,c,a,b,e]);
  const w=graph(input);
  assert.deepEqual(w.steps.map(s=>s.id),sorted.map(s=>s.id));
  assert.deepEqual(groups(w),[[0,2],[1,4],[3]]);
  assert.deepEqual(groups({steps:input}),[[2,3],[1,4],[0]]);
  assert.deepEqual(available(w,3).map(s=>s.id),[a.id,c.id,b.id]);
  assert.deepEqual(available(w,4).map(s=>s.id),[a.id]);
  assert.deepEqual(available(w,2),[]);
  assert.deepEqual(workflow(w),w);
});

test('invalid edges, duplicate identifiers and cycles are rejected before execution',()=>{
  const a=step('A'),b=step('B',[a]),c=step('C',[b]);
  assert.throws(()=>graph([{...a,id:undefined}]),/valid ID/);
  assert.throws(()=>graph([a,a]),/different ID/);
  assert.throws(()=>graph([b]),/missing agent/);
  assert.throws(()=>graph([{...a,parents:[a.id]}]),/itself/);
  assert.throws(()=>graph([{...a,parents:[c.id]},b,c]),/cycle/);
  assert.throws(()=>graph([{...a,parents:[null]}]),/connection/);
  assert.throws(()=>graph([{...a,parents:'bad'}]),/connection/);
  for(const field of ['join','source','when','engine']){
    assert.throws(()=>graph([{...a,[field]:'unknown'}]),/invalid/);
  }
  assert.deepEqual(graph([a,{...b,parents:[a.id,a.id]}]).steps[1].parents,[a.id]);
  const invalid=graph([a,b,c]);
  invalid.steps[0].parents=[c.id];
  assert.throws(()=>validate(invalid),/cycle/);
  const sibling=step('Other');
  assert.throws(()=>validate(graph([a,sibling,{...b,source:'pick',inputs:[sibling.id]}])),/upstream/);
});

test('format 2 import keeps graph structure, position and picks while clearing local permissions',()=>{
  const a=step('A',[],{x:0,y:52.25,engine:'codex',write:true,config:true});
  const b=step('B',[a],{x:105,y:240,join:'all',source:'pick',inputs:[a.id],tools:[id()]});
  const saved=graph([b,a]);
  const imported=workflow(saved,true);
  assert.notEqual(imported.id,saved.id);
  assert.equal(imported.steps[0].write,false);
  assert.equal(imported.steps[0].config,false);
  assert.deepEqual(imported.steps[1].tools,[]);
  assert.equal(imported.steps[0].x,0);
  assert.equal(imported.steps[0].y,52.25);
  assert.equal(imported.steps[1].join,'all');
  assert.deepEqual(imported.steps[1].parents,[a.id]);
  assert.deepEqual(imported.steps[1].inputs,[a.id]);
  validate(imported);
});

test('legacy groups convert to complete bipartite links and preserve earlier outputs across skipped groups',async t=>{
  const raw=['A','B','C','D','E'].map(name=>({id:id(),name,instructions:name,model:'fake',engine:'api'}));
  raw[1].parallel=true;
  raw[2].when='off';
  raw[3].parallel=true;
  raw[3].when='contains';
  raw[3].match='missing';
  const w=workflow({format:1,goal:'Old task',steps:raw},true);
  assert.equal(w.format,2);
  assert.deepEqual(w.steps.map(s=>s.parents),[[],[],[raw[0].id,raw[1].id],[raw[0].id,raw[1].id],[raw[2].id,raw[3].id]]);
  assert.ok(w.steps.every(s=>s.join==='settled'&&s.source==='all'));
  assert.deepEqual(workflow({steps:raw}).steps,w.steps);
  const result=await (await setup(t,w.steps)).run();
  assert.deepEqual(result.results.map(r=>r.status),['done','done','skipped','skipped','done']);
  assert.deepEqual(result.results[4].received,['A','B']);
});

test('terminal joins distinguish any, all and settled without reading a skipped branch',async t=>{
  const first=step('First'),other=step('Other'),blocked=step('Blocked',[first],{when:'contains',match:'no match'});
  const loose=step('Loose',[other,blocked],{source:'all'}),strict=step('Strict',[other,blocked],{join:'all'});
  const dependent=step('Dependent',[strict]),fallback=step('Fallback',[blocked],{join:'settled',when:'empty'});
  const result=byName(await (await setup(t,[strict,first,other,blocked,loose,dependent,fallback])).run());
  assert.equal(result.Blocked.status,'skipped');
  assert.equal(result.Loose.status,'done');
  assert.deepEqual(result.Loose.parents,[other.id,blocked.id]);
  assert.equal(result.Loose.join,'any');
  assert.deepEqual(result.Loose.received,['Other']);
  assert.equal(result.Strict.status,'skipped');
  assert.match(result.Strict.message,/1 of 2/);
  assert.equal(result.Dependent.status,'skipped');
  assert.match(result.Dependent.message,/No incoming/);
  assert.equal(result.Fallback.status,'done');
  assert.deepEqual(result.Fallback.received,[]);
});

test('direct, all, last, pick and none exclude unrelated branches and deduplicate common ancestors',async t=>{
  const a=step('A'),b=step('B',[a]),c=step('C',[a]),unrelated=step('X');
  const links=[c,b];
  const targets=['direct','all','last','pick','none'].map(source=>step(source,links,{source,inputs:[a.id,c.id]}));
  const result=byName(await (await setup(t,[a,b,c,unrelated,...targets])).run());
  assert.deepEqual(result.direct.received,['B','C']);
  assert.deepEqual(result.all.received,['A','B','C']);
  assert.deepEqual(result.all.receivedIds,[a.id,b.id,c.id]);
  assert.deepEqual(result.last.received,['C']);
  assert.deepEqual(result.pick.received,['A','C']);
  assert.deepEqual(result.none.received,[]);
});

test('follow-up markers only go to possible input agents and only the matched route runs',async t=>{
  const a=step('A'),unrelated=step('X');
  const yes=step('Yes',[a],{when:'follow'}),no=step('No',[a],{when:'ready'});
  const join=step('Join',[yes,no]);
  const prompts={};
  const run=await setup(t,[a,unrelated,yes,no,join],async opts=>{
    prompts[key(opts)]=opts.instructions;
    return {text:key(opts)==='A'?'Review\n[[FOLLOW_UP]]':'Answer'};
  });
  const result=byName(await run.run());
  assert.match(prompts.A,/FOLLOW_UP/);
  assert.doesNotMatch(prompts.X,/FOLLOW_UP/);
  assert.equal(result.A.text,'Review');
  assert.equal(result.A.follow,true);
  assert.equal(result.Yes.status,'done');
  assert.equal(result.No.status,'skipped');
  assert.deepEqual(result.Join.received,['Yes']);
});

test('an unrelated waiting branch does not block a ready child, and a join waits for both parents',async t=>{
  const a=step('Wait',[],{engine:'human'}),b=step('Fast'),c=step('Child',[b]),d=step('Join',[a,c]);
  const run=await setup(t,[a,b,c,d]);
  const done=run.run();
  await waitFor(()=>byName(run.view()).Child.status==='done');
  assert.equal(byName(run.view()).Wait.status,'waiting');
  assert.equal(byName(run.view()).Join.status,'queued');
  run.decide({id:run.view().pending[0].id,allow:true,reply:'Reply'});
  const data=await done;
  assert.equal(data.status,'done');
  assert.deepEqual(byName(data).Join.received,['Wait','Child']);
});

test('more than four roots queue and refill slots incrementally, then cancel cleanly',async t=>{
  const roots=Array.from({length:8},(_,i)=>step('Question '+i,[],{engine:'human'}));
  const run=await setup(t,roots);
  const done=run.run();
  assert.equal(run.view().pending.length,4);
  assert.equal(run.view().results.filter(r=>r.status==='queued').length,4);
  run.decide({id:run.view().pending[1].id,allow:true,reply:'Answer'});
  await waitFor(()=>run.view().pending.some(q=>q.step===roots[4].id));
  assert.equal(run.view().pending.length,4);
  assert.equal(run.view().results.filter(r=>r.status==='queued').length,3);
  run.stop();
  const data=await done;
  assert.equal(data.status,'stopped');
  assert.equal(data.results.filter(r=>r.status==='done').length,1);
  assert.equal(data.results.filter(r=>r.status==='stopped').length,7);
  assert.deepEqual(run.view().pending,[]);
});

test('a failed branch aborts running siblings and prevents queued agents from starting',async t=>{
  const a=step('A'),b=step('B'),c=step('C',[b]),d=step('D',[a]);
  let aborted=false;
  const run=await setup(t,[a,b,c,d],async opts=>{
    if(key(opts)==='A')throw Error('No result');
    if(key(opts)!=='B')assert.fail('Child unexpectedly ran');
    return new Promise((resolve,reject)=>opts.signal.addEventListener('abort',()=>{
      aborted=true;reject(Error('Cancelled'));
    },{once:true}));
  });
  const data=await run.run();
  assert.equal(aborted,true);
  assert.equal(data.status,'failed');
  assert.deepEqual(data.results.map(r=>r.status),['failed','stopped','stopped','stopped']);
  assert.equal(data.results[0].message,'No result');
});
