import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,writeFile,realpath} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {setTimeout as delay} from 'node:timers/promises';
import {createHash} from 'node:crypto';
import {approvedSource} from '../backend/blenderJob.mjs';
import {generatePlan} from '../backend/planner.mjs';
import {Execution} from '../backend/engine.mjs';
import {presetFields} from '../ui/presets.mjs';
import {builtins} from '../ui/catalog.mjs';
import {localStep} from '../ui/blenderStep.mjs';
import {toCodexStep} from '../ui/toolTemplates.mjs';
import {workflow} from '../ui/schema.mjs';

const db={blender:null,provider:'openai'};
const scene=author=>({...presetFields('blender',author,null,null,db),model:author==='api'?'test-model':''});
const design=s=>workflow({title:'One scene',goal:'A blue desk',steps:[s]});

test('Local Blender is available as a preset before connection but cannot start without testing',()=>{
 const s=scene('codex');
 assert.equal(s.blender,true);
 assert.equal(s.engine,'codex');
 assert.equal(s.pause,false);
 assert.equal(s.write,false);
 assert.equal(s.config,false);
 assert.doesNotMatch(s.instructions,/\{\{/);
 assert.throws(()=>new Execution({design:design(s),folder:tmpdir()}),/test Blender/);
});
test('Switching a 4.2 Codex agent to local Blender preserves user work and revokes older permissions',()=>{
 const legacy=toCodexStep(presetFields('blender','codex'),builtins.find(p=>p.key==='blender'));
 const s={...legacy,write:true,config:true,web:true,model:'chosen-model',instructions:legacy.instructions+'\nMy blue lamp.'};
 const changed=localStep(s,db);
 assert.equal(changed.blender,true);
 assert.equal(changed.model,s.model);
 assert.deepEqual(changed.fields,s.fields);
 assert.equal(changed.pause,s.pause);
 assert.match(changed.instructions,/My blue lamp\.$/);
 assert.doesNotMatch(changed.instructions,/locally available Blender integration/);
 for(const key of ['web','write','config','shareFiles'])assert.equal(changed[key],false);
 assert.equal(s.config,true);
 assert.equal(design(s).steps[0].blender,undefined);
});
test('Workflow JSON cannot bring its own executable, credentials or previous approval',()=>{
 const s=design(scene('api')).steps[0];
 const w=workflow({...design(s),blender:{file:'untrusted.exe'},steps:[{...s,file:'untrusted.exe',approval:true,confirmScript:true,key:'private'}]},true);
 assert.equal(w.steps[0].blender,true);
 assert.doesNotMatch(JSON.stringify(w),/untrusted|approval|confirmScript|private/);
 for(const opts of [{engine:'tool'},{web:true},{write:true},{config:true},{shareFiles:true},{tools:['bad']}]){
  assert.throws(()=>workflow({...w,steps:[{...s,...opts}]},true),/Blender/);
 }
});
test('Automatic planning carries the local adapter, output, resolution and chosen provider into the editor',async()=>{
 const plan=await generatePlan({task:'Build a Blender scene and export GLB 720p',engine:'local',localBlender:true,provider:'anthropic',providerModel:'fake-model',target:'api'});
 const s=plan.design.steps.find(s=>s.blender);
 assert.equal(s.modelProvider,'anthropic');
 assert.equal(s.model,'fake-model');
 assert.deepEqual(s.tools,[]);
 assert.equal(s.fields.find(f=>f.key==='outputFormat').value,'GLB');
 assert.equal(s.fields.find(f=>f.key==='resolution').value,'1280 × 720');
 assert.match(plan.warnings.join(' '),/review/);
 assert.doesNotMatch(s.instructions,/\{\{|\n{3}/);
});
test('Review presents one exact, readable source and refuses ambiguous fenced output',()=>{
 assert.equal(approvedSource('```python\r\nimport bpy\r\n# tested\r\n```'),'import bpy\n# tested\n');
 for(const code of [null,'','explanation','```\nimport bpy\n```\n```\n#more\n```','import bpy\n# \u202e','import bpy\n# \ud800']){
  assert.throws(()=>approvedSource(code),/Blender/);
 }
});

// Only inert file data is used for the identity check. Both script authors and
// the Blender process runner are replaced with callbacks and never execute it.
for(const author of ['api','codex'])for(const allow of [false,true]){
 test(author+' scene draft needs a fresh, explicit decision before execution ('+(allow?'allow':'decline')+')',async t=>{
  const folder=await realpath(await mkdtemp(join(tmpdir(),'relay scene approval ')));
  t.after(()=>rm(folder,{recursive:true,force:true}));
  const file=join(folder,process.platform==='win32'?'blender.exe':'blender');
  const bytes=Buffer.alloc(100);bytes.write('MZ');bytes.writeUInt32LE(64,60);bytes.write('PE',64);
  await writeFile(file,bytes,{mode:0o700});
  const blender={file,version:'4.3.2',fingerprint:createHash('sha256').update(bytes).digest('hex')};
  const source='import bpy\n# reviewed source\n';
  let authored=0,executed=0;
  const unexpected=()=>assert.fail('wrong runner');
  const draft=async opts=>{
   authored++;
   assert.equal(opts.web,false);
   if(author==='codex'){
    assert.equal(opts.planning,true);
    assert.equal(opts.config,false);
    assert.equal(opts.write,false);
   }else assert.deepEqual(opts.tools,[]);
   assert.match(opts.prompt,/A blue desk/);
   assert.ok(!opts.prompt.includes(file));
   return {text:source,usage:{input:7,output:4}};
  };
  const render=async opts=>{
   executed++;
   assert.equal(opts.script,source);
   assert.equal(opts.connection.file,file);
   return {text:'scene.blend'};
  };
  const run=new Execution({design:design(scene(author)),folder,blender,api:unexpected,codex:unexpected,[author]:draft,render});
  const finish=run.run();
  t.after(()=>{run.stop();return finish});
  const end=Date.now()+15000;
  while(!run.view().pending.length&&run.data.status==='running'&&Date.now()<end)await delay(5);
  const [q]=run.view().pending;
  assert.ok(q,run.data.results[0].message);
  assert.equal(q.kind,'blender');
  assert.equal(q.payload,source);
  assert.equal(q.target,file);
  assert.equal(authored,1);
  assert.throws(()=>run.decide({id:q.id,allow:true}),/confirm/);
  assert.equal(executed,0);
  run.decide({id:q.id,allow,confirmScript:allow});
  assert.throws(()=>run.decide({id:q.id,allow:true,confirmScript:true}),/closed/);
  const result=await finish;
  assert.equal(executed,allow?1:0);
  assert.equal(result.status,allow?'done':'failed');
  assert.equal(result.results[0].usage.input,7);
  assert.ok(!JSON.stringify(result).includes(source));
 });
}

