import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generatePlan } from '../backend/planner.mjs';
import { builtins } from '../ui/catalog.mjs';
import { isEmpty, placePreset, presetFields } from '../ui/presets.mjs';
import { status } from '../ui/agents.mjs';
import { isTextAPI, providerIds } from '../ui/providers.mjs';
import { defaultImageModel, id, normalizeLibrary, normalizeStep, validate } from '../ui/schema.mjs';

const task = 'Draft an outline and run a revision loop.';
const local = extra => generatePlan({engine:'local', task, ...extra});
const custom = extra => normalizeLibrary({favorites:[], recent:[], custom:[{
  key:'custom-' + id(), label:'Manuscript editor', tip:'Apply editorial guidance', engine:'api',
  model:'my-saved-model', effort:'medium', instructions:'Private instructions', ...extra
}]}).custom[0];

test('empty API placeholders accept a drop without carrying provider metadata onto other engines', () => {
  const origin = normalizeStep({engine:'api',modelProvider:'google'});
  assert.ok(isEmpty(origin));
  assert.ok(!isEmpty({...origin,model:'chosen-model'}));
  assert.ok(!isEmpty({...origin,maxTokens:2048}));
  assert.ok(!isEmpty({...origin,instructions:'Configured'}));
  const fields = presetFields('human','api');
  const edit = placePreset([origin],origin,fields);
  assert.equal(edit.filled,true);
  assert.equal(edit.next.engine,'human');
  assert.equal(edit.next.modelProvider,undefined);
  assert.equal(origin.modelProvider,'google');
});

test('library readiness follows the active provider and its model list, including local and unsupported features', () => {
  const find = key => builtins.find(s => s.key === key);
  const db = {provider:'ollama',providerModel:'local-model',models:['local-model'],api:true};
  assert.deepEqual(status(find('draft'),{api:true}),['ready','API key set']);
  assert.deepEqual(status(find('draft'),db),['ready','Ollama local']);
  assert.deepEqual(status(find('search'),db),['need','Check web search']);
  assert.deepEqual(status(find('image'),db),['need','OpenAI required']);
  assert.deepEqual(status(custom({}),db),['ready','Ollama local']);
  assert.deepEqual(status(custom({modelProvider:'ollama'}),db),['need','Check model']);
  assert.deepEqual(status(find('revision'),{...db,providerModel:''}),['need','Choose a model']);
  assert.equal(status(find('draft'),{...db,provider:'mistral',api:false},true)[0],'need');
  assert.deepEqual(status(find('draft'),{provider:'',api:false},true),['ready','Codex signed in']);
});

test('all provider defaults apply to new text and revision agents in both the library and local planner', async t => {
  const net = t.mock.method(globalThis,'fetch', () => { throw Error('unexpected network call'); });
  for (const provider of providerIds) {
    const db = {provider, providerModel:'my-default-model'};
    for (const spec of builtins) {
      const fields = presetFields(spec.key, 'api', undefined, spec, db);
      if (isTextAPI(fields)) {
        assert.equal(fields.modelProvider, provider, spec.key);
        assert.equal(fields.model, db.providerModel, spec.key);
        if (provider !== 'openai') assert.equal(fields.effort,'');
      } else {
        assert.equal(fields.modelProvider, undefined);
        assert.notEqual(fields.model, db.providerModel);
      }
    }
    const {design} = await local({...db, target:'api'});
    validate(design);
    assert.ok(design.steps.some(s => s.engine === 'revision'));
    assert.ok(design.steps.some(s => s.engine === 'api'));
    for (const s of design.steps.filter(isTextAPI)) {
      assert.equal(s.modelProvider, provider);
      assert.equal(s.model,db.providerModel);
    }
  }
  assert.equal(net.mock.callCount(),0);
});

test('local plans keep image and Codex-only specialists separate and warn about unsupported search', async () => {
  const {design, warnings} = await local({task:'Research sources online, create a PDF and generate an image.',
    provider:'anthropic', providerModel:'text-model'});
  const api = design.steps.filter(isTextAPI);
  assert.ok(api.some(s => s.web));
  assert.ok(api.every(s => s.model === 'text-model' && s.modelProvider === 'anthropic'));
  const image = design.steps.find(s => s.engine === 'image');
  assert.equal(image.model,defaultImageModel);
  assert.equal(image.modelProvider,undefined);
  const pdf = design.steps.find(s => s.preset === 'pdf');
  assert.equal(pdf.engine,'codex');
  assert.notEqual(pdf.model,'text-model');
  assert.equal(pdf.modelProvider,undefined);
  for (const item of [/Codex/, /web search/i, /image generation requires OpenAI/i]) assert.match(warnings.join(' '), item);
});

test('saved API models stay with their provider. A different provider gets its own model without modifying the saved agent', async () => {
  const tool = {id:id(),name:'Glossary'};
  const editor = custom({modelProvider:'google',tools:[tool.id]});
  const old = structuredClone(editor);
  for (const provider of ['google','openai','mistral']) {
    const db = {provider,providerModel:'my-default-model'};
    const expected = provider === 'google' ? editor.model : db.providerModel;
    const drop = presetFields(editor.key,'api',undefined,editor,db);
    const {design,warnings} = await local({...db, task:'Use my Manuscript editor on this draft.',
      target:'api', custom:[editor],tools:[tool]});
    const step = design.steps.find(s => s.preset === editor.key);
    for (const s of [step,drop]) {
      assert.equal(s.model,expected);
      assert.equal(s.modelProvider,provider);
      assert.equal(s.effort,'');
      assert.deepEqual(s.tools,[tool.id]);
    }
    if (provider !== 'google') assert.match(warnings.join(' '),/saved template is unchanged/);
    if (provider !== 'openai') assert.match(warnings.join(' '),/optional API tools/);
    assert.deepEqual(editor,old);
  }
  const legacy = custom({});
  assert.equal(presetFields(legacy.key,'api',undefined,legacy,{provider:'openai',providerModel:'new-default'}).model,legacy.model);
});

test('unconfigured API planning is blocked before a request. Local drafts stay editable with explicit missing models', async t => {
  const net = t.mock.method(globalThis,'fetch', () => { throw Error('unexpected call'); });
  const api = {engine:'api',task,key:'test'};
  await assert.rejects(generatePlan({...api, provider:''}),/provider/);
  await assert.rejects(generatePlan({...api, provider:'unknown'}),/provider/);
  await assert.rejects(generatePlan({...api, provider:'ollama'}),/model/);
  await assert.rejects(generatePlan({...api, provider:'openrouter', providerModel:'bad model'}),/model/);
  const draft = await local({provider:'ollama'});
  assert.ok(draft.design.steps.some(isTextAPI));
  assert.ok(draft.design.steps.filter(isTextAPI).every(s => !s.model && s.modelProvider === 'ollama'));
  assert.match(draft.warnings.join(' '),/model in Setup/);
  assert.throws(() => validate(draft.design),/model/);
  const disabled = await local({provider:'',task:'Draft an outline.'});
  assert.ok(disabled.design.steps.every(s => !isTextAPI(s)));
  assert.equal(net.mock.callCount(),0);
});

test('one API planning request uses only the chosen service. Response data cannot reroute the model or unselected tools', async t => {
  const tool = {id:id(), name:'TextFilter', url:'https://private.invalid'};
  const editor = custom({modelProvider:'anthropic'});
  const steps = [
    {id:'a',preset:'custom1',name:'Review',instructions:'Review the text.',parents:[],modelProvider:'openai',model:'gpt-6.3-astra'},
    {id:'b',preset:'tool',name:'Filter',instructions:'{{last}}',parents:['a'],tool:tool.name},
    {id:'c',preset:'revision',name:'Revise',instructions:'Revise the text.',parents:['a'],provider:'google',model:'different-model'}
  ];
  const content = '```json\n' + JSON.stringify({title:'Review a text',steps}) + '\n```';
  const calls = [];
  t.mock.method(globalThis,'fetch', async (url, opts) => {
    calls.push({url,headers:opts.headers,body:JSON.parse(opts.body)});
    return Response.json({choices:[{finish_reason:'stop',message:{role:'assistant',content}}],
      usage:{prompt_tokens:123,completion_tokens:45}});
  });
  const {design,usage} = await generatePlan({engine:'api', task, provider:'mistral', model:'planner-model',
    providerModel:'worker-model', key:'selected-key', custom:[editor], tools:[tool]});
  assert.equal(calls.length,1);
  const {url,headers,body} = calls[0];
  assert.equal(url,'https://api.mistral.ai/v1/chat/completions');
  assert.equal(headers.Authorization,'Bearer selected-key');
  assert.equal(body.model,'planner-model');
  assert.match(body.messages[0].content,/Relay assigns models locally/);
  assert.deepEqual(JSON.parse(body.messages[1].content),{task,allowedToolNames:[tool.name],
    customAgents:[{alias:'custom1',label:editor.label,tip:editor.tip}]});
  for (const value of ['selected-key',editor.model,editor.instructions,editor.modelProvider,editor.key,tool.url,tool.id,'worker-model'])
    assert.ok(!JSON.stringify(body).includes(value),value);
  assert.equal(usage.input,123);
  assert.equal(usage.output,45);
  assert.equal(design.steps.at(-1).parents.length,2);
  assert.deepEqual(design.steps.find(s => s.engine === 'tool').tools,[tool.id]);
  assert.ok(design.steps.filter(isTextAPI).every(s => s.model === 'worker-model' && s.modelProvider === 'mistral'));
  validate(design,[tool]);
});

test('malformed provider plans fail without retrying or falling back to another service', async t => {
  const net = t.mock.method(globalThis,'fetch',async () => Response.json({
    stop_reason:'end_turn',content:[{type:'text',text:'not workflow JSON'}]
  }));
  await assert.rejects(generatePlan({engine:'api',task,provider:'anthropic',model:'chosen-model',key:'test'}),/valid workflow JSON/);
  assert.equal(net.mock.callCount(),1);
});
