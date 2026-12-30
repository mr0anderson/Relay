import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile, readFile, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { generatePlan } from '../backend/planner.mjs';
import { defaultImageModel, groups, id, validate, workflow } from '../ui/schema.mjs';

const tool = { id: id(), name: 'DisplayAdapter', description: 'private-purpose',
  url: 'https://private.invalid/example', secret: 'private-secret' };
const task = 'Compare two travel options using public sources and deliver a short summary.';
const ask = extra => generatePlan({ task, engine: 'local', ...extra });
const step = (id, parents = [], extra = {}) => ({ id, parents, name: id, instructions: 'Complete ' + id, ...extra });
const plan = (...steps) => ({ title: 'Plan', steps });
const simple = plan(step('one'), step('two', ['one']));
const api = { engine: 'api', key: 'dummy-api-key' };

function stub(t, ...responses) {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    calls.push({ url, body: JSON.parse(opts.body) });
    const data = responses.shift();
    return Response.json({ status: 'completed', usage: { input_tokens: 31, output_tokens: 200 },
      output: [{ type: 'message', content: [{ type: 'output_text', text: typeof data === 'string' ? data : JSON.stringify(data) }] }] });
  });
  return calls;
}

test('local research uses independent searches, real model choices and a shared handoff without network access', async t => {
  const calls = stub(t);
  const a = await ask();
  const b = await ask();
  assert.equal(a.design.goal, task);
  assert.equal(a.design.format, 2);
  assert.notEqual(a.design.id, b.design.id);
  assert.equal(a.usage.output, 0);
  assert.deepEqual(a.warnings, []);
  assert.equal(calls.length, 0);
  assert.deepEqual(groups(a.design), [[0], [1,2], [3]]);
  assert.equal(a.design.steps.filter(s => s.web).length, 2);
  assert.ok(a.design.steps.every(s => s.engine === 'codex' && s.instructions && s.model && !s.config && !s.write));
  assert.equal(new Set(a.design.steps.map(s => s.model)).size, 2);
  assert.match(a.design.steps[0].instructions, /travel options/);
  assert.deepEqual(workflow(a.design), a.design);
  validate(a.design);
});

test('user-selected provider, serial execution, human input and offline constraints are reflected in the draft', async () => {
  const { design } = await ask({ task: 'Compare the options sequentially without using web search. Ask me for approval.', target: 'api' });
  assert.equal(design.steps.filter(s => s.engine === 'human').length, 1);
  assert.ok(design.steps.some(s => s.engine === 'api'));
  assert.ok(design.steps.every(s => !s.web && s.engine !== 'codex'));
  assert.ok(groups(design).every(g => g.length === 1));
  validate(design);
});

test('named parallel topics get separate agents and a merged draft before the user approves', async () => {
  const { design } = await ask({ task: 'Research travel, venues and catering in parallel. Prepare a proposal and ask me to approve.' });
  const topics = design.steps.filter(s => s.web);
  assert.deepEqual(topics.map(s => s.name), ['Research travel', 'Research venues', 'Research catering']);
  const human = design.steps.find(s => s.engine === 'human');
  const draft = design.steps.find(s => s.id === human.parents[0]);
  assert.deepEqual(draft.parents, topics.map(s => s.id));
  assert.deepEqual(design.steps.at(-1).parents, [human.id]);
  validate(design);
});

test('local conditional branches use the same parent and rejoin completed alternatives', async () => {
  const { design } = await ask({ task: 'Draft a meeting agenda and revise only if needed.' });
  const gates = design.steps.filter(s => s.when !== 'always');
  assert.deepEqual(gates.map(s => s.when), ['follow','ready']);
  assert.deepEqual(gates[0].parents, gates[1].parents);
  assert.deepEqual(design.steps.at(-1).parents, gates.map(s => s.id));
  assert.equal(design.steps.at(-1).join, 'any');
  validate(design);
});

test('offline planner generates distinct prompt writers and media paths, requires missing video connector before running', async () => {
  const request = { task: 'Generate an image and a 15-second video showing a ferry.' };
  const draft = await ask(request);
  const { design } = draft;
  const image = design.steps.find(s => s.engine === 'image');
  const video = design.steps.find(s => s.engine === 'video');
  assert.equal(image.model, defaultImageModel);
  assert.equal(image.pause, true);
  assert.equal(video.instructions, '{{last}}');
  assert.notDeepEqual(image.parents, video.parents);
  assert.deepEqual(video.tools, []);
  assert.deepEqual(groups(design).map(g => g.length), [1,2,2,1]);
  assert.match(draft.warnings.join(' '), /video tool/);
  assert.throws(() => validate(design), /video tool/);
  const connected = await ask({ ...request, tools: [tool] });
  assert.deepEqual(connected.warnings, []);
  const selected = connected.design.steps.find(s => s.engine === 'video');
  assert.deepEqual(selected.tools, [tool.id]);
  validate(connected.design, [tool]);
});

test('creative writing, existing media and negative requests do not create unintended media steps', async () => {
  for (const task of ['Write a video script.', 'Summarize this video.', 'Create an image prompt.', 'Write an article without generating an image.']) {
    const { design } = await ask({ task });
    assert.ok(!design.steps.some(s => ['video','image'].includes(s.engine)), task);
  }
  const { design } = await ask({ task: 'Use the connected tool for project documents.', tools: [tool] });
  assert.deepEqual(design.steps.find(s => s.engine === 'tool').tools, [tool.id]);
});

test('single stateless planning call sends only the task and selected connector names, never invokes them', async t => {
  const forgedID = id();
  const raw = {
    ...plan(step('join', ['yes','no'], { join:'any' }),
      step('one', [], { engine:'api', model:'arbitrary', write:true, config:true, tools:[forgedID], web:true, maxTokens:123456 }),
      step('yes', ['one'], { when:'follow', engine:'tool', tool:tool.name, tools:[forgedID], instructions:'{{last}}' }),
      step('no', ['one'], { when:'ready', engine:'text', model:'gpt-6-luna' })),
    id: forgedID, goal: 'replacement goal'
  };
  const calls = stub(t, '\x60\x60\x60json\n' + JSON.stringify(raw) + '\n\x60\x60\x60');
  const result = await ask({ ...api, model: 'planner-model', tools: [tool], target: 'codex' });
  assert.equal(calls.length, 1);
  const { url, body } = calls[0];
  assert.equal(url, 'https://api.openai.com/v1/responses');
  assert.equal(body.model, 'planner-model');
  assert.equal(body.max_output_tokens, 16384);
  assert.equal(body.tools, undefined);
  assert.equal(body.store, false);
  assert.deepEqual(JSON.parse(body.input[0].content), { task, allowedToolNames:[tool.name] });
  assert.doesNotMatch(JSON.stringify(body), /private-|private\.invalid|dummy-api-key/);
  assert.ok(!JSON.stringify(body).includes(tool.id));
  assert.equal(result.usage.output, 200);
  const { design } = result;
  assert.equal(design.goal, task);
  assert.notEqual(design.id, forgedID);
  assert.deepEqual(design.steps.map(s => s.name), ['one','yes','no','join']);
  const [first, yes, no] = design.steps;
  assert.equal(first.engine, 'codex');
  assert.equal(first.web, true);
  assert.equal(first.write || first.config, false);
  assert.equal(first.model, 'gpt-6.2-sol');
  assert.equal(no.model, 'gpt-6-luna');
  assert.deepEqual(first.tools, []);
  assert.deepEqual(yes.tools, [tool.id]);
  assert.ok(first.maxTokens < 123456);
  assert.ok(!JSON.stringify(result).includes(forgedID));
  validate(design, [tool]);
});

test('unapproved planner connections remain empty and multiple result paths gain a final join', async t => {
  stub(t, plan(step('one'), step('video', ['one'], { engine:'video', tool:'notSelected' }),
    step('call', ['one'], { engine:'tool', tool:tool.id })));
  const { design, warnings } = await ask({ ...api, tools: [tool] });
  assert.equal(warnings.length, 2);
  assert.equal(design.steps[0].engine, 'api');
  assert.ok(design.steps.every(s => !s.tools.length));
  assert.equal(design.steps.at(-1).parents.length, 2);
  assert.throws(() => validate(design, [tool]), /video tool/);
});

test('unusable AI results fail without paid retries, fabricated edges or unsafe fallback', async t => {
  const bad = ['private-response', 'null', plan(), plan(step('a'),step('a')),
    plan(step('a'),step('b',['missing'])), plan(step('a',['b']),step('b',['a'])),
    plan(step('a'),step('b',['a'],{join:'maybe'})), plan(step('a'),step('b',['a'],{when:'contains'})),
    plan(step('a'),step('b',['a'],{engine:'shell'})), plan(step('a'),step('b',['a'],{source:'pick'})),
    plan(step('a'),step('b',['a'],{engine:'tool',instructions:'{{files}}'})),
    plan(step('a',[],{engine:'image'}),step('b',['a'],{when:'ready'}))];
  const calls = stub(t, ...bad);
  for (const _ of bad) await assert.rejects(ask(api), e => !e.message.includes('private-response'));
  assert.equal(calls.length, bad.length);
});

test('validation and pre-cancelled planning reject before reaching any provider', async t => {
  const calls = stub(t);
  for (const bad of [{ task:' ' },{ task:'x'.repeat(32001) },{ model:'bad model' },{ engine:'shell' },
    { target:'unknown' },{ tools:[{ ...tool, id:'invalid' }] },{ signal:AbortSignal.abort() }]) {
    await assert.rejects(ask({ ...api, ...bad }));
  }
  assert.equal(calls.length, 0);
});

test('Codex planner uses a temporary read-only folder, disables command and web tools, and cleans up', { skip: process.platform === 'win32' }, async t => {
  const root = await mkdtemp(join(tmpdir(), 'relay-plan-cli-'));
  const original = process.env.PATH;
  t.after(async () => { process.env.PATH = original; await rm(root,{ recursive:true, force:true }); });
  const argsFile = join(root, 'args.json');
  const fake = [
    '#!' + process.execPath,
    'const fs=require("node:fs");',
    'fs.writeFileSync(' + JSON.stringify(argsFile) + ',JSON.stringify(process.argv.slice(2)));',
    'const emit=o=>console.log(JSON.stringify(o));',
    'emit({type:"item.completed",item:{type:"agent_message",text:' + JSON.stringify(JSON.stringify(simple)) + '}});',
    'emit({type:"turn.completed",usage:{input_tokens:7,output_tokens:8}});'
  ].join('\n');
  await writeFile(join(root,'codex'), fake, { mode:0o700 });
  process.env.PATH = root;
  const { design, usage } = await ask({ engine:'codex', target:'api' });
  assert.equal(design.steps[0].engine, 'api');
  assert.equal(usage.input, 7);
  const args = JSON.parse(await readFile(argsFile,'utf8'));
  assert.equal(args[args.indexOf('--sandbox') + 1], 'read-only');
  for (const flag of ['--ignore-user-config','--ephemeral','web_search="disabled"','features.shell_tool=false','features.apps=false','features.view_image=false','features.multi_agent=false']) {
    assert.ok(args.includes(flag),flag);
  }
  await assert.rejects(stat(args[args.indexOf('--cd') + 1]), { code:'ENOENT' });
});

test('mutually exclusive incoming paths cannot both be required by a generated join',async t=>{
  stub(t, plan(step('review'),step('accept',['review'],{when:'ready'}),step('revise',['review'],{when:'follow'}),step('deliver',['accept','revise'],{join:'all'})));
  const {design,warnings}=await ask(api);
  assert.equal(design.steps.at(-1).join,'any');
  assert.match(warnings[0],/either outcome/);
});
