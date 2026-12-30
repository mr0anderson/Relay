import test from 'node:test';
import assert from 'node:assert/strict';
import {builtins} from '../ui/catalog.mjs';
import {toolDescriptions} from '../ui/toolDescriptions.mjs';
import {toolName,toolSeed,updateDraft,identifyRole,roleGuidance,toCodexStep} from '../ui/toolTemplates.mjs';
import {makeTool,prepare} from '../backend/tools.mjs';
import {normalizeStep} from '../ui/schema.mjs';
import {presetFields} from '../ui/presets.mjs';

const role=k=>builtins.find(s=>s.key===k);
test('All 82 agent templates supply distinct, valid tool drafts without access details',async()=>{
 const names=new Set(),descriptions=new Set();
 assert.deepEqual(Object.keys(toolDescriptions).sort(),builtins.map(s=>s.key).sort());
 for(const spec of builtins){
  const seed=toolSeed(spec);
  assert.deepEqual(Object.keys(seed).sort(),['description','name','param','templateKey','type']);
  assert.match(seed.name,/^[A-Za-z][A-Za-z0-9_-]{0,47}$/);
  assert.ok(seed.description.trim().length>100&&seed.description.length<=1000);
  assert.notEqual(seed.description,spec.instructions);
  assert.equal(seed.templateKey,spec.key);
  assert.equal(identifyRole(seed),spec);
  names.add(seed.name);descriptions.add(seed.description);
  // Only test registration and serialization. Never contact an endpoint.
  const tool=await makeTool({...seed,type:'POST',url:'https://example.invalid/',auth:'none'});
  assert.equal(tool.description,seed.description);
  assert.equal(tool.templateKey,spec.key);
  assert.equal(JSON.parse(prepare(tool,'approved text').payload)[seed.param],'approved text');
 }
 assert.equal(names.size,82);
 assert.equal(descriptions.size,82);
});
test('A familiar name can identify an older connection without changing the saved object',()=>{
 const old={name:'blender_specialist',description:'Original text',type:'POST'};
 const before=structuredClone(old);
 assert.equal(identifyRole(old).key,'blender');
 assert.deepEqual(old,before);
 assert.equal(identifyRole({name:'unrelated_service'}),undefined);
 assert.equal(toolSeed(role('blender'),[old]).name,'blender_specialist_2');
 assert.equal(toolName('99 red balloons'),'agent_99_red_balloons');
 const stem='a'.repeat(48);
 assert.equal(toolName(stem,[{name:stem}]),'a'.repeat(46)+'_2');
});
test('Changing templates leaves personal edits and configured transports intact',()=>{
 const a=toolSeed(role('search')),b=toolSeed(role('blender'));
 const changed=updateDraft({...a},a,b);
 assert.deepEqual(changed,b);
 const edit={...a,name:'kept',description:'Write this exactly',hasDestination:true};
 assert.deepEqual(updateDraft(edit,a,b),{...edit,templateKey:'blender'});
 const cleared=updateDraft({...edit,description:''},a,b);
 assert.equal(cleared.description,b.description);
 assert.equal(cleared.type,'GET');
 assert.equal(cleared.param,'q');
});
test('Custom connections use only a saved purpose without copying private workflow content',()=>{
 const s={key:'custom-123',label:'Núméro ➜ 1',tip:'Summarize event feedback',instructions:'private prompt',fields:[{value:'private text'}]};
 const seed=toolSeed(s);
 assert.equal(seed.name,'numero_1');
 assert.match(seed.description,/event feedback/);
 assert.doesNotMatch(seed.description,/private/);
 assert.equal(identifyRole(seed,[s]),s);
 assert.ok(roleGuidance(role('human'),'POST').includes('built-in'));
});
test('Switching an unlinked Blender preset to Codex retains parameters and defers permissions',()=>{
 const spec=role('blender'),s=normalizeStep(presetFields('blender','codex'));
 s.instructions+='\nUse the selected lens.';
 const c=toCodexStep(s,spec);
 assert.equal(s.engine,'tool');assert.equal(c.engine,'codex');
 assert.match(c.instructions,/Use the selected lens/);assert.doesNotMatch(c.instructions,/\{\{settings\}\}/);
 assert.deepEqual(c.fields,s.fields);assert.equal(c.id,s.id);
 assert.deepEqual([c.config,c.write,c.shareFiles,c.web,c.pause],[false,false,false,false,true]);
 assert.throws(()=>toCodexStep({...s,tools:['linked']},spec));
 assert.throws(()=>toCodexStep(s,role('email')));
 assert.match(roleGuidance(spec,'exe'),/blender\.exe/);
});
test('Optional template keys cannot contain executable markup or credential strings',async()=>{
 const base={name:'Test',description:'test',type:'POST',url:'https://example.invalid/',auth:'none'};
 const legacy=await makeTool(base);
 assert.ok(!Object.hasOwn(legacy,'templateKey'));
 const saved=await makeTool({...base,templateKey:'excel'});
 const edited=await makeTool({...base,description:'User edit'},saved);
 assert.equal(edited.description,'User edit');
 assert.equal(edited.templateKey,'excel');
 for(const key of ['<div>','a'.repeat(81),'b/p',{}])await assert.rejects(makeTool({...base,templateKey:key}),/template/);
});
