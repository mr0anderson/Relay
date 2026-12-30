import test from 'node:test';
import assert from 'node:assert/strict';
import {ProviderSession} from '../backend/providerSession.mjs';
import {runProvider} from '../backend/providers.mjs';
import {providerPanel,providerChange,settleProviderChanges} from '../ui/providerPanel.mjs';
import {
  providerIds, providerName, validModelId, defaultModel, engineLabel,
  isTextAPI, usesProvider, normalizedProvider, routedStep, routedDesign, providerIssue
} from '../ui/providers.mjs';

const secret=id=>'mock-key-for-'+id+'-test';
const cloud=providerIds.filter(id=>id!=='ollama');
function setup(prefs,env) {
  const session=new ProviderSession(prefs,env);
  const saves=[];
  const set=body=>session.configure(body,prefs=>saves.push(structuredClone(prefs)));
  return {session,saves,set};
}
function assertPrivate(value) {
  assert.doesNotMatch(JSON.stringify(value),/mock-key-for-/);
}

test('the initial selection respects legacy OpenAI setup and an explicitly unchecked preference',()=>{
  const {session}=setup();
  assert.equal(session.selected,'');
  assert.equal(session.ready,false);
  assert.throws(()=>session.activeKey(),/Select/);
  const env=' '+secret('openai')+' ';
  const first=new ProviderSession(undefined,env);
  assert.equal(first.selected,'openai');
  assert.equal(first.activeKey('openai'),env.trim());
  for (const selected of ['',null,'not-a-provider','__proto__']) {
    const restored=new ProviderSession({selected},env);
    assert.equal(restored.selected,'');
    assert.equal(restored.ready,false);
    assert.ok(restored.status().providers.openai.hasKey);
    assert.throws(()=>restored.activeKey('openai'),/changed/);
  }
  const different=new ProviderSession({selected:'google'},env);
  assert.equal(different.selected,'google');
  assert.equal(different.ready,false);
  assert.throws(()=>different.activeKey('google'),/Google/);
  assertPrivate(different.status());
});

test('each key slot is independent and only one provider or none can be selected',()=>{
  const {session,set,saves}=setup();
  for (const provider of cloud) {
    const state=set({provider,key:' '+secret(provider)+' '});
    assert.equal(state.provider,'');
    assert.equal(state.api,false);
    assert.ok(state.providers[provider].hasKey);
  }
  assert.equal(saves.length,0);
  assert.deepEqual(Object.keys(session.status().providers),providerIds);
  for (const provider of providerIds) {
    const state=set({provider,active:true});
    assert.equal(state.provider,provider);
    assert.equal(state.api,true);
    assertPrivate(state);
    assert.equal(session.activeKey(provider),provider==='ollama'?undefined:secret(provider));
    for (const other of providerIds.filter(id=>id!==provider)) {
      assert.throws(()=>session.activeKey(other),/changed/);
      assert.equal(set({provider:other,active:false}).provider,provider);
    }
    assert.equal(set({provider,active:false}).provider,'');
    assert.throws(()=>session.activeKey(),/Select/);
  }
  assertPrivate({saves,session});
});

test('saving, replacing or clearing an inactive credential never switches the active one',()=>{
  const {session,set,saves}=setup();
  set({provider:'google',active:true,key:secret('google')});
  set({provider:'xai',key:secret('xai')});
  set({provider:'xai',key:secret('replaced')});
  assert.equal(session.activeKey('google'),secret('google'));
  assert.equal(saves.length,1);
  set({provider:'xai',active:true});
  assert.equal(session.activeKey('xai'),secret('replaced'));
  const state=set({provider:'google',clear:true});
  assert.equal(state.provider,'xai');
  assert.equal(state.providers.google.hasKey,false);
  assert.equal(state.providers.xai.hasKey,true);
  const cleared=set({provider:'xai',clear:true});
  assert.equal(cleared.provider,'');
  assert.equal(cleared.api,false);
  assert.equal(cleared.providers.xai.hasKey,false);
  assertPrivate({saves,cleared});
});

test('Connections renders one blank password field per remote provider and checks only the selection',()=>{
  const {session,set}=setup();
  for (const provider of cloud) set({provider,key:secret(provider)});
  const empty=()=>'';
  const id=field=>field.match(/data-provider="([^"]+)"/)[1];
  for (const provider of ['',...providerIds]) {
    if (provider) set({provider,active:true});
    const html=providerPanel({db:session.status(),$:()=>null,icon:empty,esc:String,btn:empty,ib:empty});
    const fields=html.match(/<input\b[^>]*>/g);
    const checkboxes=fields.filter(field=>field.includes('type="checkbox"'));
    const passwords=fields.filter(field=>field.includes('type="password"'));
    assert.deepEqual(checkboxes.map(id),providerIds);
    assert.deepEqual(checkboxes.filter(field=>/\schecked\b/.test(field)).map(id),provider?[provider]:[]);
    assert.deepEqual(passwords.map(id),cloud);
    assert.ok(passwords.every(field=>!field.includes('value=')));
    assertPrivate(html);
  }
});

test('rapid checkbox changes uncheck the previous row immediately and persist in order',async()=>{
  const {session,set,saves}=setup();
  const root={querySelectorAll:()=>rows};
  const rows=providerIds.map(provider=>({dataset:{provider,llm:'active'},checked:false,closest:()=>root}));
  const ctx={db:session.status(),$:()=>null,flush:async()=>{},rpc:async(action,body)=>{
    assert.equal(action,'provider');
    return set(body);
  }};
  const checked=()=>rows.filter(r=>r.checked).map(r=>r.dataset.provider);
  function choose(id,on) {
    const row=rows.find(r=>r.dataset.provider===id);
    row.checked=on;
    const pending=providerChange(row,ctx);
    assert.deepEqual(checked(),on?[id]:[]);
    return pending;
  }
  await Promise.all([choose('google',true),choose('ollama',true),choose('ollama',false)]);
  await settleProviderChanges();
  assert.deepEqual(saves.map(s=>s.selected),['google','ollama','']);
  assert.equal(ctx.db.provider,'');
  assert.deepEqual(checked(),[]);
});

test('preferences store only selected ID and independent model IDs across restarts',()=>{
  const {session,set,saves}=setup();
  set({provider:'openrouter',active:true,key:secret('openrouter'),model:' vendor/sample:free '});
  set({provider:'ollama',model:'local:latest'});
  set({provider:'anthropic',key:secret('anthropic'),model:'claude-example'});
  set({provider:'anthropic',model:'   '});
  const persisted=saves.at(-1);
  assert.deepEqual(persisted,{selected:'openrouter',modelIDs:{openrouter:'vendor/sample:free',ollama:'local:latest'}});
  assertPrivate({saves,state:session.status()});
  const restored=setup(persisted);
  assert.equal(restored.session.model,'vendor/sample:free');
  assert.equal(restored.session.ready,false);
  assert.throws(()=>restored.session.activeKey('openrouter'),/API key/);
  assert.ok(Object.values(restored.session.status().providers).every(p=>!p.hasKey));
  const local=restored.set({provider:'ollama',active:true});
  assert.equal(local.providerModel,'local:latest');
  assert.equal(local.api,true);
  assert.equal(restored.session.activeKey('ollama'),undefined);
  assert.equal(restored.set({provider:'ollama-cloud',active:true}).api,false);
});

test('invalid actions and failed persistence leave selection, keys and models unchanged',()=>{
  const {session,set,saves}=setup({selected:'openai',modelIDs:{openai:'invalid id',unknown:'ignored'}},secret('openai'));
  const original=session.status();
  assert.equal(original.providerModel,'');
  assert.equal(original.providers.unknown,undefined);
  for (const change of [
    {provider:'__proto__'},{provider:'https://example.invalid'},{provider:['google']},
    {active:1},{clear:'true'},{clear:true,key:secret('xai')},{key:''},{key:'new\nheader'},
    {key:'a'.repeat(4097)},{key:42},{model:42},{model:'bad<script>'},{model:'a'.repeat(161)},
    {provider:'ollama',key:secret('ollama-cloud')},{provider:'ollama',clear:true}
  ]) {
    assert.throws(()=>set({provider:'xai',active:true,...change}),e=>!e.message.includes('mock-key-for-'));
  }
  assert.throws(()=>session.configure({provider:'xai',active:true,key:secret('xai'),model:'sample'},
    ()=>{throw Error('save failed')}),/save failed/);
  assert.deepEqual(session.status(),original);
  assert.equal(session.activeKey('openai'),secret('openai'));
  assert.equal(saves.length,0);
});

test('model discovery uses the selected credential and resets only the changed catalog',async t=>{
  const {session,set,saves}=setup();
  const calls=[];
  t.mock.method(globalThis,'fetch',async(url,{headers})=>{
    calls.push([url,headers.Authorization]);
    return Response.json({data:[{id:'model-'+calls.length}]});
  });
  set({provider:'xai',active:true,key:secret('xai')});
  assert.deepEqual((await session.load('xai')).models,['model-1']);
  assert.deepEqual(set({provider:'deepseek',active:true,key:secret('deepseek')}).models,[]);
  await assert.rejects(session.load('xai'),/changed/);
  assert.deepEqual((await session.load('deepseek')).models,['model-2']);
  assert.deepEqual(set({provider:'xai',active:true}).models,['model-1']);
  assert.deepEqual(set({provider:'xai',key:secret('replacement')}).models,[]);
  assert.deepEqual((await session.load('xai')).models,['model-3']);
  assert.deepEqual(set({provider:'xai',clear:true}).models,[]);
  assert.deepEqual(set({provider:'deepseek',active:true}).models,['model-2']);
  assert.deepEqual(calls,[
    ['https://api.x.ai/v1/models','Bearer '+secret('xai')],
    ['https://api.deepseek.com/models','Bearer '+secret('deepseek')],
    ['https://api.x.ai/v1/models','Bearer '+secret('replacement')]
  ]);
  assertPrivate({saves,state:session.status()});
});

test('a late model-list response cannot populate another provider or a replacement account',async t=>{
  const {session,set}=setup();
  let resolve;
  t.mock.method(globalThis,'fetch',()=>new Promise(done=>{resolve=done}));
  for (const change of [{provider:'ollama',active:true},{provider:'google',key:secret('replacement')},{provider:'google',clear:true}]) {
    set({provider:'google',active:true,key:secret('google')});
    const pending=session.load('google');
    set(change);
    resolve(Response.json({models:[{name:'models/old'}]}));
    await assert.rejects(pending,/changed/);
    assert.deepEqual(session.status().models,[]);
    assert.deepEqual(set({provider:'google',active:true}).models,[]);
  }
});

test('successful catalog and generation responses that echo a session secret are discarded',async t=>{
  const {session,set}=setup();
  const key=secret('mistral');
  set({provider:'mistral',key,active:true});
  t.mock.method(globalThis,'fetch',async(_url,{method})=>Response.json(method==='GET'
    ?{data:[{id:'model'},{id:key}]}
    :{choices:[{finish_reason:'stop',message:{content:'Echo '+key}}]}));
  const safe=e=>!e.message.includes(key)&&/credential/.test(e.message);
  await assert.rejects(session.load('mistral'),safe);
  assert.deepEqual(session.status().models,[]);
  await assert.rejects(runProvider({provider:'mistral',key,model:'text',prompt:'hello'}),safe);
  assertPrivate(session.status());
});

test('routing preserves the saved workflow and applies per-provider defaults only where needed',()=>{
  const design={title:'Example',steps:[
    {engine:'api',model:'legacy-openai',effort:'high'},
    {engine:'revision',modelProvider:'anthropic',model:'claude-example',effort:'high'},
    {engine:'api',modelProvider:'anthropic',model:''},
    {engine:'image',model:'image-model'},{engine:'codex',model:'codex-model'},{engine:'tool'}
  ]};
  const before=structuredClone(design);
  const reroute=(provider,providerModel)=>routedDesign(design,{provider,providerModel}).steps;
  const anthropic=reroute('anthropic','fallback');
  assert.deepEqual(anthropic.slice(0,3).map(s=>[s.modelProvider,s.model,s.effort]),[
    ['anthropic','fallback',''],['anthropic','claude-example',''],['anthropic','fallback','']
  ]);
  assert.deepEqual(anthropic.slice(3),before.steps.slice(3));
  const openai=reroute('openai','selected-openai');
  assert.equal(openai[0].model,'legacy-openai');
  assert.equal(openai[0].effort,'high');
  assert.equal(openai[1].model,'selected-openai');
  assert.equal(openai[1].effort,'');
  assert.equal(openai[1].modelProvider,'openai');
  assert.deepEqual(reroute('',''),before.steps);
  assert.deepEqual(design,before);
});

test('cross-provider routing never falls back to another service or silently drops required capabilities',()=>{
  const api={engine:'api',model:'text'};
  assert.match(providerIssue(api,''),/Select/);
  for (const provider of providerIds.filter(id=>id!=='openai')) {
    assert.equal(defaultModel({provider}),'');
    const unresolved=routedStep(api,{provider});
    assert.equal(unresolved.model,'');
    assert.match(providerIssue(unresolved,provider),/model/);
    const step=routedStep(api,{provider,providerModel:'text-model'});
    assert.equal(providerIssue(step,provider),'');
    assert.equal(engineLabel(step,{provider}),providerName(provider)+' API');
    assert.match(providerIssue({...step,web:true},provider),/search/);
    assert.match(providerIssue({...step,tools:['tool']},provider),/tools/);
    assert.match(providerIssue({engine:'image'},provider),/OpenAI/);
    assert.equal(providerIssue({engine:'image',when:'off'},provider),'');
  }
  assert.equal(providerIssue({...api,web:true,tools:['tool']},'openai'),'');
  assert.equal(providerIssue({engine:'image'},'openai'),'');
});

test('legacy steps and non-API engines keep their original responsibilities',()=>{
  assert.deepEqual(normalizedProvider({engine:'api'}),{modelProvider:'openai'});
  assert.deepEqual(normalizedProvider({engine:'revision',modelProvider:'google'}),{modelProvider:'google'});
  assert.throws(()=>normalizedProvider({engine:'api',modelProvider:'other'}),/provider/);
  assert.equal(isTextAPI({engine:'revision'}),true);
  assert.equal(usesProvider({engine:'image'}),true);
  assert.equal(usesProvider({engine:'api',when:'off'}),false);
  for (const engine of ['tool','codex','video','human','bundle']) {
    const step={engine};
    assert.deepEqual(normalizedProvider(step),{});
    assert.equal(isTextAPI(step),false);
    assert.equal(usesProvider(step),false);
    assert.equal(providerIssue(step,''),'');
    assert.deepEqual(routedStep(step,{provider:'mistral',providerModel:'m'}),step);
  }
  assert.equal(validModelId('vendor/model:free'),true);
  assert.equal(validModelId('http://host/?key=value'),false);
});

test('pasting an API key into a default model cannot persist a credential',()=>{
 const {session,set,saves}=setup();
 set({provider:'anthropic',key:secret('anthropic')});
 for(const model of [secret('anthropic'),'sk-'+ 'a'.repeat(30),'AIza'+ 'b'.repeat(30)]){
   assert.throws(()=>set({provider:'openai',model,active:true}),/API key/);
 }
 assert.throws(()=>set({provider:'google',key:'new-key-123456',model:'new-key-123456'}),/API key/);
 assert.equal(session.selected,'');
 assert.equal(saves.length,0);
});
