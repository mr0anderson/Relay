import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generatePlan } from '../backend/planner.mjs';
import { builtins } from '../ui/catalog.mjs';
import { id, validate, workflow, normalizeLibrary } from '../ui/schema.mjs';

const ask = (task, extra = {}) => generatePlan({engine:'local', task, ...extra});
const byKey = (design, key) => design.steps.find(s => s.preset === key);
const keys = design => design.steps.map(s => s.preset);
const makeCustom = extra => normalizeLibrary({favorites:[],recent:[],custom:[{
  key:'custom-' + id(), label:'Editorial specialist', tip:'Check house style', engine:'api',
  instructions:'My private editorial criteria', keywords:['house style'],
  model:'chosen-model', maxTokens:12345, effort:'medium',
  fields:[{key:'language',label:'Language',value:'Private setting'}], ...extra
}]}).custom[0];

function ai(t, steps) {
  const calls = [];
  t.mock.method(globalThis,'fetch',async (url, opts) => {
    calls.push(JSON.parse(opts.body));
    const text = JSON.stringify({title:'Proposed workflow',steps});
    return Response.json({status:'completed',output:[{type:'message',content:[{type:'output_text',text}]}]});
  });
  return calls;
}

test('planning a cinematic sequence creates production dependencies, settings and a deliverable bundle without invoking tools', async t => {
  const calls = ai(t, []);
  const task = 'Create a three-minute original cinematic animation about a futuristic underwater civilization.';
  const {design,warnings} = await ask(task);
  assert.deepEqual(calls,[]);
  assert.deepEqual(keys(design),['coordinator','story','storyboard','art','model-3d','model-3d','sound','scene','animate','lighting','camera','render','video-editor','critic','bundle']);
  const [environment,character] = design.steps.filter(s=>s.preset==='model-3d');
  assert.deepEqual([environment,character].map(s=>s.fields.find(f=>f.key==='assetType').value), ['Environment','Character']);
  assert.deepEqual(environment.parents,character.parents);
  assert.deepEqual(byKey(design,'sound').parents,character.parents);
  assert.deepEqual(byKey(design,'scene').parents,[environment.id,character.id]);
  assert.deepEqual(byKey(design,'video-editor').parents,[byKey(design,'render').id,byKey(design,'sound').id]);
  assert.equal(byKey(design,'storyboard').fields.find(f=>f.key==='duration').value,'3 minutes');
  assert.equal(byKey(design,'video-editor').fields.find(f=>f.key==='length').value,'3 minutes');
  assert.ok(design.steps.every(s=>!s.write&&!s.config&&s.tools.length===0));
  assert.equal(byKey(design,'bundle').source,'all');
  assert.match(warnings.join(' '),/3D editor/);
  assert.throws(()=>validate(design),/connected tool/);
  assert.deepEqual(workflow(design),design);
  const blender={name:'BlenderAdapter',id:id()};
  const bound=await ask(task,{tools:[blender]});
  assert.deepEqual(byKey(bound.design,'scene').tools,[blender.id]);
  assert.deepEqual(byKey(bound.design,'sound').tools,[]);
});

test('local source research, data analysis and several document exports share a final handoff', async () => {
  const task='Research the latest market size and competitor analysis. Clean data from a CSV, run statistical analysis and create charts. Deliver an Excel workbook, a PDF report and a PowerPoint presentation.';
  const {design,warnings}=await ask(task,{target:'api'});
  for(const key of ['market','competitor','fact-check','clean','statistics','visualize','report','excel','pdf','slides','bundle']){
    assert.ok(byKey(design,key),key);
  }
  assert.deepEqual(byKey(design,'market').parents,byKey(design,'competitor').parents);
  assert.deepEqual(byKey(design,'bundle').parents,['excel','pdf','slides'].map(k=>byKey(design,k).id));
  assert.equal(byKey(design,'statistics').engine,'codex');
  assert.equal(byKey(design,'coordinator').engine,'api');
  assert.ok(design.steps.every(s=>!s.write&&!s.config&&s.fields.length&&s.preset));
  assert.match(warnings.join(' '),/Codex/);
  validate(design);
});

test('local library can combine software specialties, user gates, revision and conditional routing',async()=>{
  const {design}=await ask('Build a frontend and backend API integration with unit tests. Include a human review, then a revision loop only if needed.');
  for(const key of ['architect','frontend','backend','api-integrator','test','human','router','revision']) assert.ok(byKey(design,key),key);
  assert.deepEqual(byKey(design,'frontend').parents,byKey(design,'backend').parents);
  assert.equal(byKey(design,'revision').when,'follow');
  assert.equal(design.steps.at(-1).join,'any');
  validate(design);
});

test('explicit custom matches retain saved instructions and fields while settings and permissions remain independent',async()=>{
  const selected={id:id(),name:'Glossary'};
  const custom=makeCustom({tools:[selected.id]});
  const task='Use my Editorial specialist to check this draft against our house style.';
  const {design}=await ask(task,{custom:[custom]});
  const chosen=byKey(design,custom.key);
  assert.ok(chosen);
  assert.equal(chosen.engine,'api');
  assert.equal(chosen.model,custom.model);
  assert.equal(chosen.effort,custom.effort);
  assert.equal(chosen.maxTokens,custom.maxTokens);
  assert.match(chosen.instructions,/private editorial criteria/);
  assert.deepEqual(chosen.fields,custom.fields);
  assert.deepEqual(chosen.tools,[]);
  chosen.fields[0].value='Modified';
  assert.equal(custom.fields[0].value,'Private setting');
  const bound=await ask(task,{custom:[custom],tools:[selected]});
  assert.deepEqual(byKey(bound.design,custom.key).tools,[selected.id]);
});

test('AI sees compact preset choices and filtered custom summaries, with local-only instructions, aliases and whitelisted settings',async t=>{
  const selected=makeCustom({});
  const hidden=makeCustom({label:'Records',tip:'Read https://private.invalid/example with bearer PRIVATE'});
  const calls=ai(t,[
    {id:'a',preset:'custom1',name:'Review',instructions:'Check clarity and consistency.',parents:[],model:'fake',fields:[{key:'password'}],config:true,write:true},
    {id:'b',preset:'model-3d',name:'Prepare assets',instructions:'{{last}}',parents:['a'],settings:{assetType:'Environment',file:'private-file'}},
    {id:'c',preset:'bundle',name:'Deliver',instructions:'Package the outputs.',parents:['b'],settings:{filename:'private-file'}}
  ]);
  const {design}=await ask('Create an editable plan.', {engine:'api',key:'fake-test-only',custom:[selected,hidden]});
  assert.equal(calls.length,1);
  const [body]=calls;
  for(const entry of builtins) assert.ok(body.instructions.includes('"'+entry.key+'"'),entry.key);
  assert.equal(body.tools,undefined);
  const data=JSON.parse(body.input[0].content);
  assert.deepEqual(data.customAgents[0],{alias:'custom1',label:selected.label,tip:selected.tip});
  const sent=JSON.stringify(body);
  for(const sensitive of [selected.key,selected.instructions,selected.model,hidden.key,hidden.tip,'private.invalid','PRIVATE','Private setting']) assert.ok(!sent.includes(sensitive),sensitive);
  const copy=byKey(design,selected.key);
  assert.ok(copy.instructions.includes(selected.instructions));
  assert.equal(copy.model,selected.model);
  assert.ok(!copy.config&&!copy.write);
  assert.deepEqual(copy.fields,selected.fields);
  assert.equal(byKey(design,'model-3d').fields.find(f=>f.key==='assetType').value,'Environment');
  assert.ok(!JSON.stringify(design).includes('private-file'));
});

test('requests about written materials do not silently create render or recording operations',async()=>{
  for(const task of ['Write a storyboard for an animation.', 'Summarize this video.', 'Draft a script for a cinematic animation.', 'Describe an image prompt.']){
    const {design}=await ask(task);
    assert.ok(!design.steps.some(s=>['tool','video','image'].includes(s.engine)),task);
  }
});

test('every built-in library entry can be requested by its visible name in an editable offline draft',async()=>{
  for (const role of builtins) {
    const {design} = await ask('Use the ' + role.label + ' agent for its specialized task.');
    const step = byKey(design,role.key);
    assert.ok(step,role.key);
    assert.equal(step.requires,role.requires,role.key);
    assert.equal(step.config||step.write,false,role.key);
    assert.deepEqual(step.fields.map(f=>f.key),role.fields.map(f=>f.key),role.key);
    assert.notEqual(step.fields,role.fields);
  }
});

test('AI catalog includes only built-in dropdown keys and exact values, while free text and saved custom settings stay private',async t=>{
  const selected=makeCustom({fields:[{key:'privateSetting',label:'Private',value:'Secret option',options:['Secret option','Other option']}]});
  const calls=ai(t,[
    {id:'a',preset:'architect',name:'Plan',instructions:'Design the application.',parents:[],settings:{priority:'Low latency',stack:'untrusted free text'}},
    {id:'b',preset:'frontend',name:'Implement',instructions:'Build the screens.',parents:['a'],settings:{viewport:'invented choice'}},
    {id:'c',preset:'custom1',name:'Edit',instructions:'Check labels.',parents:['b'],settings:{privateSetting:'Other option'}}
  ]);
  const {design}=await ask('Plan a utility.',{engine:'api',key:'test-only',custom:[selected]});
  const [body]=calls;
  const catalog=JSON.parse(body.instructions.split('\n').at(-1));
  assert.equal(catalog.length,builtins.length);
  for (const [key,label,engine,requires,tip,choices={}] of catalog) {
    const role=builtins.find(p=>p.key===key);
    assert.deepEqual([label,engine,requires,tip],[role.label,role.engine,role.requires,role.tip]);
    assert.deepEqual(choices,Object.fromEntries(role.fields.filter(f=>f.options?.length).map(f=>[f.key,f.options])));
  }
  assert.ok(body.instructions.length < 24000);
  assert.doesNotMatch(JSON.stringify(body),/privateSetting|Secret option|Other option/);
  const architecture=byKey(design,'architect');
  const role=builtins.find(p=>p.key==='architect');
  assert.equal(architecture.engine,'codex');
  assert.equal(architecture.model,role.model);
  assert.equal(architecture.effort,role.effort);
  assert.equal(architecture.fields.find(f=>f.key==='priority').value,'Low latency');
  assert.doesNotMatch(JSON.stringify(design),/untrusted free text|invented choice/);
  assert.deepEqual(byKey(design,selected.key).fields,selected.fields);
});

test('duration, render size and frame rate flow into existing editable media options',async()=>{
  for(const [size,expected] of [['4K','3840 × 2160'],['5K','5120 × 2880'],['3840x2160','3840 × 2160']]){
    const {design}=await ask('Create a three-minute '+size+' 29.97 FPS original animation in Blender without sound.');
    const field=(k,f)=>byKey(design,k).fields.find(item=>item.key===f).value;
    assert.equal(field('storyboard','duration'),'3 minutes');
    assert.equal(field('blender','resolution'),expected);
    assert.equal(field('render','resolution'),expected);
    assert.equal(field('animate','frameRate'),'29.97');
    assert.ok(!byKey(design,'sound'));
  }
});

test('common task phrases select pricing, reconciliation, and desktop implementation with no extra placeholder tools',async()=>{
  const commercial=(await ask('Write a pricing analysis and build an Excel workbook, a PowerPoint and a PDF summary.')).design;
  for(const key of ['pricing','excel','slides','pdf','bundle']) assert.ok(byKey(commercial,key),key);
  assert.ok(!byKey(commercial,'clean'));
  const cleanup=(await ask('Clean a CSV of sales, reconcile it with the older dataset, then create charts, an Excel workbook and a PDF for the team.')).design;
  for(const key of ['clean','reconcile','visualize','excel','pdf']) assert.ok(byKey(cleanup,key),key);
  const desktop=(await ask('Build a Windows desktop app with tests.')).design;
  assert.deepEqual(keys(desktop),['coordinator','architect','frontend','test','finish']);
  assert.equal(byKey(desktop,'frontend').fields.find(f=>f.key==='viewport').value,'Desktop first');
  for(const task of ['Build a Windows app with API integration.', 'Do not use the tool, check sources only.', 'Summarize guidance for using a tool.']){
    const {design}=await ask(task);
    assert.ok(!byKey(design,'tool'),task);
  }
  const owner=makeCustom({engine:'codex',model:''});
  const {design}=await ask('Use my editorial specialist.',{custom:[owner]});
  assert.equal(byKey(design,owner.key).model,'');
});
