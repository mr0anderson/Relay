import test from 'node:test';
import assert from 'node:assert/strict';
import { builtins } from '../ui/catalog.mjs';
import { presetFields } from '../ui/presets.mjs';
import { defaultImageModel, efforts, engines, id, normalizeLibrary, normalizeStep, validate, workflow } from '../ui/schema.mjs';

const byKey = new Map(builtins.map(p => [p.key,p]));
const expected = {
  'General':'search tool draft analyse review human finish',
  'Research & intelligence':'deep-research literature fact-check market competitor monitor evidence-gaps',
  'Data & analytics':'excel clean statistics visualize database extract reconcile',
  'Software & development':'architect frontend backend api-integrator debug optimize test build',
  'Creative & multimedia':'art concept image image-editor storyboard video video-editor voice sound music story',
  '3D, animation & game development':'blender unreal unity model-3d material animate lighting camera physics render scene',
  'Documents & presentations':'report pdf slides format summary translate references',
  'Business & strategy':'strategy finance business-case risk project marketing pricing',
  'Automation & integrations':'browser files email calendar api-operator local-app codex mcp',
  'Workflow coordination':'coordinator decompose router critic consensus context budget revision bundle'
};
const isExternal = p => ['tool','video'].includes(p.engine);

test('the ten categories contain 82 distinct library agents with stable workflow IDs', () => {
  assert.equal(builtins.length,82);
  assert.equal(byKey.size,builtins.length);
  for (const prop of ['label','tip','instructions']) {
    assert.equal(new Set(builtins.map(p=>p[prop])).size,builtins.length,prop);
  }
  for(const [category,keys] of Object.entries(expected)){
    const actual=builtins.filter(p=>p.category===category).map(p=>p.key);
    assert.deepEqual(actual.sort(),keys.split(' ').sort(),category);
  }
  const favorites = [...byKey.keys()];
  assert.deepEqual(normalizeLibrary({favorites,recent:[],custom:[]}).favorites,favorites);
});

test('each library entry has searchable metadata and at least two valid, editable settings',()=>{
  for(const p of builtins){
    for (const key of ['label','tip','icon','instructions']) assert(p[key]?.trim(),p.key+' '+key);
    assert.equal(typeof p.web,'boolean');
    assert.equal(typeof p.pause,'boolean');
    assert(Object.hasOwn(efforts,p.effort));
    assert(Object.hasOwn(engines,p.engine)||p.engine==='text');
    assert(p.keywords.length>=2,p.key);
    assert(p.keywords.every(k=>k.trim()===k&&k.length>0&&k.length<=120));
    assert.equal(new Set(p.keywords).size,p.keywords.length,p.key);
    assert(p.fields.length>=2,p.key);
    const step = normalizeStep({...p,preset:p.key});
    assert.deepEqual(step.fields,p.fields,p.key);
    for(const f of p.fields){
      assert(f.value.trim(),p.key+' '+f.key);
      if(f.options){
        assert(f.options.length>=2);
        assert.equal(new Set(f.options).size,f.options.length);
        assert(f.options.includes(f.value));
      }
    }
    const original=p.fields[0].value;
    step.fields[0].value='Temporary edit';
    assert.equal(p.fields[0].value,original);
  }
});

test('all agents validate as connected workflows and imports strip local privileges',()=>{
  const tool={id:id(),name:'ChosenAdapter'};
  for(const p of builtins){
    const first = normalizeStep({engine:'human',name:'Input',instructions:'Enter the brief.'});
    const step = normalizeStep({...p,name:p.label,preset:p.key,parents:[first.id],engine:p.engine==='text'?'codex':p.engine});
    assert(!step.write&&!step.config&&!step.tools.length,p.key);
    const w=workflow({goal:'Example only',steps:[first,step]});
    if(isExternal(p)){
      assert(p.requires);
      for(const token of ['{{goal}}','{{context}}','{{settings}}']) assert(p.instructions.includes(token),p.key);
      assert.throws(()=>validate(w,[tool]),/tool/);
      w.steps[1].tools=[tool.id];
    }else{
      assert(!p.instructions.includes('{{'),p.key);
      if(p.key==='mcp'){
        assert.equal(p.requires,'MCP');
        assert.throws(()=>validate(w),/MCP/);
        w.steps[1].config=true;
      }else assert.equal(p.requires,'',p.key);
    }
    assert.doesNotThrow(()=>validate(w,[tool]),p.key);
    const copy=workflow(JSON.parse(JSON.stringify(w)),true).steps[1];
    assert.equal(copy.preset,p.key);
    assert.deepEqual(copy.fields,p.fields);
    assert(!copy.write&&!copy.config&&!copy.tools.length);
  }
});

test('model recommendations distinguish focused work, general writing and complex reasoning',()=>{
  const tiers = new Set(['gpt-6-luna','gpt-6.2-sol','gpt-6.3-astra']);
  for(const p of builtins){
    if(['text','codex'].includes(p.engine)){
      assert(tiers.has(p.model),p.key);
      if(p.model==='gpt-6.3-astra')assert(['medium','high'].includes(p.effort),p.key);
      else assert.equal(p.effort,'',p.key);
    }else if(!['revision','image'].includes(p.engine)){
      assert.equal(p.model,'',p.key);
      assert.equal(p.effort,'',p.key);
    }
  }
  assert.equal(byKey.get('extract').model,'gpt-6-luna');
  assert.equal(byKey.get('draft').model,'gpt-6.2-sol');
  assert.equal(byKey.get('backend').effort,'medium');
  assert.equal(byKey.get('statistics').effort,'high');
});

test('all sidebar presets are independent editable copies for either text provider',()=>{
  const tool={id:id(),name:'Approved',type:'JSON'};
  for(const p of builtins){
    for(const provider of ['api','codex']){
      const step=presetFields(p.key,provider,tool);
      assert.equal(step.preset,p.key);
      assert.equal(step.engine,p.engine==='text'?provider:p.engine,p.key);
      assert.equal(step.model,p.model,p.key);
      assert.equal(step.effort,p.effort,p.key);
      assert.deepEqual(step.fields,p.fields,p.key);
      assert.deepEqual(step.tools,isExternal(p)?[tool.id]:[],p.key);
      assert(!step.write&&!step.config,p.key);
      if(isExternal(p)) assert.equal(JSON.parse(step.instructions).prompt,p.instructions,p.key);
      else assert.equal(step.instructions,p.instructions,p.key);
      step.fields[0].value='Temporary edit';
      assert.notEqual(step.fields[0].value,p.fields[0].value,p.key);
    }
  }
});

test('control agents, media settings and Blender match the execution contracts',()=>{
  const values=key=>Object.fromEntries(byKey.get(key).fields.map(f=>[f.key,f.value]));
  assert.deepEqual(values('budget'),{tokenLimit:'50000',usdLimit:'5',inputRate:'0',outputRate:'0'});
  assert.equal(values('revision').passes,'1');
  assert.deepEqual(byKey.get('revision').fields.find(f=>f.key==='passes').options,['1','2','3']);
  assert.deepEqual(values('bundle'),{filename:'deliverables.zip',includeText:'Yes'});
  for(const key of ['review','router','critic']) assert(byKey.get(key).instructions.includes('[[FOLLOW_UP]]'));
  for(const key of ['image','concept']){
    const p=byKey.get(key);
    assert.equal(p.engine,'image');
    assert.equal(p.model,defaultImageModel);
    assert(p.pause);
  }
  assert.equal(byKey.get('video').engine,'video');
  assert.equal(byKey.get('music').engine,'tool');
  assert.match(byKey.get('music').instructions,/original/);
  const blender=values('blender');
  assert.deepEqual(Object.keys(blender).sort(),['taskType','outputFormat','renderer','resolution','workingDirectory'].sort());
  assert.match(blender.workingDirectory,/^[a-zA-Z0-9_-]+$/);
  for(const type of ['Character','Environment']){
    assert(byKey.get('model-3d').fields.find(f=>f.key==='assetType').options.includes(type));
  }
});
