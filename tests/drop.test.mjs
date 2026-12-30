import test from 'node:test';
import assert from 'node:assert/strict';
import {isEmpty,placePreset,presetFields} from '../ui/presets.mjs';
import {normalizeStep,ordered} from '../ui/schema.mjs';

const fresh=(parents,fields)=>normalizeStep({...fields,parents});
const fields=presetFields('human','codex');
test('dropping on an unused step preserves user naming, identity, placement and routing',()=>{
 const first=normalizeStep({instructions:'Prepare'});
 const empty=normalizeStep({name:'Existing review',x:200,y:40,when:'ready',parents:[first.id]});
 const end=normalizeStep({parents:[empty.id],instructions:'Finish'});
 const original=[first,empty,end],copy=structuredClone(original);
 const edit=placePreset(original,empty,fields,fresh);
 assert.equal(edit.filled,true);
 assert.equal(edit.steps.length,3);
 assert.deepEqual(edit.next,{...empty,...fields,name:empty.name});
 assert.deepEqual(edit.steps.at(-1).parents,[empty.id]);
 assert.deepEqual(original,copy);
});

test('configured agents are never overwritten and unbound connector steps can be edited without running',()=>{
 for(const seed of [{instructions:'My instructions'},{shareFiles:true},{preset:'draft'},{tools:[crypto.randomUUID()]},{requires:'Blender'}]){
  const source=normalizeStep(seed);
  assert.equal(isEmpty(source),false);
  const edit=placePreset([source],source,presetFields('blender','codex'),fresh);
  assert.equal(edit.filled,false);
  assert.equal(edit.steps.length,2);
  assert.equal(edit.steps[0],source);
  assert.deepEqual(edit.next.parents,[source.id]);
  assert.equal(edit.next.engine,'tool');
  assert.equal(edit.next.requires,'Blender');
  assert.deepEqual(edit.next.tools,[]);
  assert.equal(edit.next.write||edit.next.config||edit.next.shareFiles,false);
 }
});

test('inserting on a wire replaces precisely one incoming connection while preserving other paths',()=>{
 const a=normalizeStep(),b=normalizeStep({instructions:'Analyze'});
 const c=normalizeStep({parents:[a.id,b.id],source:'pick',inputs:[a.id],join:'all',when:'contains',match:'ready'});
 const d=normalizeStep({parents:[a.id]});
 const graph=[a,b,c,d],copy=structuredClone(graph);
 const edit=placePreset(graph,a,fields,fresh,c.id);
 assert.deepEqual(graph,copy);
 assert.equal(edit.filled,false);
 assert.equal(edit.next.parents[0],a.id);
 const next=ordered(edit.steps);
 assert.deepEqual(next.find(s=>s.id===c.id),{...c,parents:[edit.next.id,b.id]});
 assert.deepEqual(next.find(s=>s.id===d.id),d);
 assert.throws(()=>placePreset(graph,c,fields,fresh,a.id),/link/);
 assert.throws(()=>placePreset(graph,normalizeStep(),fields,fresh),/current agent/);
});

test('revision and bundle need an upstream result even when placed by drag',()=>{
 for(const key of ['revision','bundle']){
  const a=normalizeStep();
  assert.throws(()=>placePreset([a],a,presetFields(key,'api'),fresh),/earlier result/);
  const b=normalizeStep({parents:[a.id]});
  const edit=placePreset([a,b],a,presetFields(key,'api'),fresh,b.id);
  assert.deepEqual(edit.next.parents,[a.id]);
 }
});
