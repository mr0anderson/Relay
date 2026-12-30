import {test} from 'node:test';
import assert from 'node:assert/strict';
import {isEmpty,presetFields,configureJSON} from '../ui/presets.mjs';
import {defaultImageModel,normalizeStep,id,validate,workflow} from '../ui/schema.mjs';

test('unused agents can be filled without replacing configured steps',()=>{
 assert.ok(isEmpty(normalizeStep()));
 for(const key of ['instructions','pause','tools','model','config','write','web','effort']){
   const value={tools:[id()],instructions:'Do something',model:'custom',effort:'low'}[key]??true;
   assert.ok(!isEmpty(normalizeStep({[key]:value})));
 }
});

test('each sidebar preset creates an editable agent without enabling write or config',()=>{
 const tool={id:id(),name:'DeliberatelyChosen',type:'POST'};
 for(const engine of ['api','codex']){
  for(const key of ['search','image','video','tool','draft','analyse','review','human','finish']){
   const s=normalizeStep(presetFields(key,engine,tool));
   validate(workflow({goal:'Unrelated task',steps:[s]}),[tool]);
   assert.equal(s.write,false);
   assert.equal(s.config,false);
   assert.equal(s.web,key==='search');
   assert.equal(s.pause,key==='image');
   assert.ok(s.instructions);
   if(key==='image')assert.equal(s.model,defaultImageModel);
   if(s.engine==='api')assert.ok(s.model);
   if(['tool','video'].includes(key))assert.deepEqual(s.tools,[tool.id]);else assert.deepEqual(s.tools,[]);
  }
 }
});

test('unbound tool presets cannot be executed and JSON connectors get editable templates',()=>{
 for(const key of ['tool','video']){
  const s=normalizeStep(presetFields(key,'codex'));
  assert.throws(()=>validate(workflow({goal:'test',steps:[s]})),/tool/);
  const t=normalizeStep(presetFields(key,'codex',{id:id(),type:'JSON'}));
  assert.equal(JSON.parse(t.instructions).prompt,s.instructions);
  assert.ok(configureJSON(s));
  assert.equal(s.instructions,t.instructions);
  assert.ok(!configureJSON(s));
 }
 const input={instructions:'{{last}}'};
 assert.ok(configureJSON(input));
 assert.equal(JSON.parse(input.instructions).prompt,'{{last}}');
});
