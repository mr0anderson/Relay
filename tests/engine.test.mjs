import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { checkInputs, splitOutput, Execution } from '../backend/engine.mjs';
import { runOpenAI } from '../backend/openai.mjs';
import { makeTool, prepare, invoke } from '../backend/tools.mjs';
import { available, groups, id, normalizeStep, validate, workflow } from '../ui/schema.mjs';

const step = (name, options = {}) => ({ id: id(), name, engine: 'api', model: 'test-model', instructions: 'Do ' + name, ...options });
const design = (...steps) => workflow({ goal: 'Test goal', title: 'Offline', steps });
const connector = (options = {}) => makeTool({
  type: 'GET', name: 'lookup', url: 'https://example.invalid/path?fixed=1',
  param: 'query', auth: 'none', description: 'Read one value', ...options
});
const unexpected = async () => { throw Error('Unexpected runner'); };
const statuses = data => data.results.map(r => r.status);

// Never call the real API, a local program or a Codex executable.
async function setup(t, steps, options = {}) {
  const folder = await mkdtemp(join(tmpdir(), 'relay engine '));
  const run = new Execution({ folder, api: unexpected, codex: unexpected, tool: unexpected, design: design(...steps), ...options });
  t.after(async () => {
    run.stop();
    await rm(folder, { recursive: true, force: true });
  });
  return run;
}

async function until(get, reason) {
  const end = Date.now() + 3000;
  while (Date.now() < end) {
    const value = get();
    if (value) return value;
    await delay(5);
  }
  assert.fail(reason);
}
const pending = (run, kind) => until(() => run.view().pending.find(q => q.kind === kind), 'Expected ' + kind + ' request');

test('imports detach machine-specific permissions, tools, credentials and unknown fields while keeping handoffs', () => {
  const a = step('A', { engine: 'codex', config: true, write: true, parallel: true, tools: [id()], secret: 'private' });
  const b = step('B', { source: 'pick', inputs: [a.id, a.id, 'invalid'], tools: [id()], key: 'secret' });
  const incoming = { ...design(a, b), format: 1, steps: [a, b], keys: { openai: 'secret' } };
  const clean = workflow(incoming, true);
  assert.notEqual(clean.id, incoming.id);
  assert.deepEqual(clean.steps[0].parents, []);
  assert.equal(clean.steps[0].config, false);
  assert.equal(clean.steps[0].write, false);
  assert.deepEqual(clean.steps.map(s => s.tools), [[], []]);
  assert.deepEqual(clean.steps[1].inputs, [a.id]);
  assert.doesNotMatch(JSON.stringify(clean), /private|secret/);
  validate(clean);
  assert.equal(workflow(incoming).steps[0].config, true);
  assert.throws(() => workflow({ ...incoming, format: 99 }, true), /workflow JSON/);
  assert.throws(() => workflow({ ...incoming, steps: [a,a] }, true), /different ID/);
  assert.throws(() => workflow({ steps: Array.from({ length: 81 }, () => ({})) }), /80 agents/);
  assert.throws(() => normalizeStep({ instructions: 'x'.repeat(64001) }), /field exceeds/);
});

test('schema validates grouped dependencies, required choices and tool bindings', () => {
  const a = step('A'), b = step('B'), c = step('C', { parallel: true }), d = step('D');
  const w = design(a,b,c,d);
  assert.deepEqual(groups(w), [[0], [1,2], [3]]);
  assert.deepEqual(available(w, 2).map(s => s.name), ['A']);
  assert.deepEqual(available(w, 3).map(s => s.name), ['A','B','C']);
  for (const target of [b.id, c.id, d.id]) {
    assert.throws(() => validate(design(a,b,{ ...c, source:'pick', inputs: [target] },d)), /upstream agents/);
  }
  assert.doesNotThrow(() => validate(design(...Array.from({ length: 5 }, (_,i) => step(String(i), { parallel:true })))));
  assert.throws(() => validate(design(step('X', { model: '' }))), /model ID/);
  assert.throws(() => validate(design(step('X', { maxTokens: 127 }))), /output limit/);
  assert.throws(() => validate(design(step('X', { when: 'contains' }))), /condition/);
  assert.throws(() => validate(design(step('X', { when: 'off' }))), /Enable/);
  assert.throws(() => validate(design(step('X', { engine: 'tool' }))), /one connected/);
  assert.throws(() => validate(design(step('X', { tools: [id()] }))), /missing tool/);
  assert.throws(() => validate({ ...w, goal: '  ' }), /workflow goal/);
});

test('conditions inspect completed upstream results only and use literal case-insensitive matching', () => {
  const first = { id: id(), status: 'done', text: 'Need A+B', follow: true };
  const second = { id: id(), status: 'done', text: 'Finished', follow: false };
  const previous = [first, second, { id: id(), status:'skipped', text: 'ignored', follow: true }];
  const filter = (when, source = 'all', match = ' a+b ') => checkInputs({ source, when, match, inputs: [first.id] }, previous);
  assert.deepEqual(filter('always').upstream, [first, second]);
  assert.deepEqual(filter('ready','last'), { run:true, upstream:[second] });
  assert.deepEqual(filter('follow','pick'), { run:true, upstream:[first] });
  assert.deepEqual(filter('empty','none'), { run:true, upstream:[] });
  assert.equal(filter('off').run, false);
  assert.equal(filter('present').run, true);
  assert.equal(filter('present','none').run, false);
  assert.equal(filter('ready').run, false);
  assert.equal(filter('ready','none').run, false);
  assert.equal(filter('contains').run, true);
  assert.equal(filter('contains','all','ignored').run, false);
  assert.equal(filter('excludes','last').run, true);
  assert.equal(filter('excludes','pick').run, false);
});

test('only an isolated final marker raises the follow-up flag', () => {
  assert.deepEqual(splitOutput('Output\r\n  [[FOLLOW_UP]] \r\n'), { text:'Output', follow:true });
  for (const text of ['Inline [[FOLLOW_UP]]', '[[FOLLOW_UP]]\nMore', '[[follow_up]]']) {
    assert.deepEqual(splitOutput(text), { text, follow:false });
  }
});

test('agent branches use selected inputs, strip follow-up protocol and record usage and received names', async t => {
  const a = step('A', { maxTokens: 777, effort: 'medium', web: true }), b = step('B', { when:'follow' });
  const c = step('C', { when:'ready', source:'pick', inputs:[a.id] });
  const d = step('D', { when:'ready', source:'last' });
  const seen = [], keys = new Map([['openai','test-key']]);
  const run = await setup(t, [a,b,c,d], { keys, refs:'Reference', api: async options => {
    seen.push(options);
    options.onEvent('Working');
    return { text: ['A output\n[[FOLLOW_UP]]','B output','Final'][seen.length - 1], usage:{ input: 20, output: 4 } };
  } });
  const data = await run.run();
  assert.equal(data.status, 'done');
  assert.deepEqual(statuses(data), ['done','done','skipped','done']);
  assert.equal(data.results[0].follow, true);
  assert.equal(data.results[0].text, 'A output');
  assert.deepEqual(data.results[3].received, ['B']);
  assert.deepEqual(data.results[3].usage, { input:20, output:4 });
  assert.equal(seen[0].maxTokens, 777);
  assert.equal(seen[0].key, 'test-key');
  assert.equal(seen[0].web, true);
  assert.equal(seen[0].effort, 'medium');
  assert.match(seen[0].instructions, /\[\[FOLLOW_UP\]\]/);
  assert.match(seen[1].prompt, /A output/);
  assert.match(seen[1].prompt, /Reference/);
  assert.doesNotMatch(seen[1].prompt, /\[\[FOLLOW_UP\]\]/);
  assert.match(seen[2].prompt, /B output/);
  assert.doesNotMatch(seen[2].prompt, /A output/);
  assert.equal(run.keys.size, 0);
  assert.equal(run.refs, '');
  assert.equal(keys.size, 1);
  assert.doesNotMatch(JSON.stringify(run.view()), /test-key/);
});

test('parallel siblings see the same inputs and join in design order even if the second finishes first', async t => {
  const releases = [], prompts = [];
  const run = await setup(t, [step('Start'), step('Left'), step('Right',{parallel:true}), step('Join')], {
    api: async ({ prompt }) => {
      const index = prompts.push(prompt) - 1;
      if (index === 0) return { text:'Seed' };
      if (index === 3) return { text:'Merged' };
      return new Promise(resolve => releases.push(text => resolve({ text })));
    }
  });
  const done = run.run();
  await until(() => releases.length === 2, 'Siblings did not start concurrently');
  assert.equal(prompts[1], prompts[2]);
  assert.match(prompts[1], /Seed/);
  releases[1]('Right output');
  await until(() => run.view().results[2].status === 'done', 'Second sibling did not complete');
  assert.equal(prompts.length, 3);
  releases[0]('Left output');
  const data = await done;
  assert.equal(data.status, 'done');
  assert.match(prompts[3], /Left output[\s\S]*Right output/);
  assert.deepEqual(data.results[3].received, ['Start','Left','Right']);
});

test('human input, optional review guidance, Codex settings and isolated step folders follow the design', async t => {
  let options;
  const run = await setup(t, [
    step('Input', { engine: 'human' }),
    step('Work', { engine: 'codex', when:'follow', pause:true, write:true, config:true, model:'' })
  ], { codex: async opts => { options = opts; return { text:'Ready' }; } });
  const done = run.run();
  const question = await pending(run, 'human');
  assert.match(question.payload, /Test goal/);
  assert.throws(() => run.decide({ id:question.id, allow:true, reply:' ' }), /response/);
  assert.throws(() => run.decide({ id:question.id, allow:true, reply:'x'.repeat(64001) }), /64,000/);
  run.decide({ id:question.id, allow:true, reply:'Human answer', follow:true });
  assert.throws(() => run.decide({ id:question.id, allow:true }), /closed/);
  const review = await pending(run, 'review');
  assert.equal(options, undefined);
  assert.match(review.payload, /Human answer/);
  run.decide({ id:review.id, allow:true, reply:'New guidance' });
  const data = await done;
  assert.equal(data.status, 'done');
  assert.match(options.prompt, /New guidance/);
  assert.match(options.prompt, /Human answer/);
  assert.equal(options.write, true);
  assert.equal(options.config, true);
  assert.equal(options.cwd, join(data.folder, '02'));
  assert.ok((await stat(options.cwd)).isDirectory());
  assert.deepEqual(run.view().pending, []);
});

test('denial fails the selected step and stops waiting siblings and downstream work', async t => {
  const run = await setup(t, [step('Review',{pause:true}), step('Input',{engine:'human',parallel:true}), step('Later')]);
  const done = run.run();
  const review = await pending(run, 'review');
  assert.equal(run.view().pending.length, 2);
  run.decide({id:review.id,allow:false});
  const data = await done;
  assert.equal(data.status, 'failed');
  assert.deepEqual(statuses(data), ['failed','stopped','stopped']);
  assert.match(data.results[0].message, /declined/);
  assert.deepEqual(run.view().pending, []);
});

test('cancellation closes all open questions and prevents the next group from running', async t => {
  const run = await setup(t, [step('A',{engine:'human'}), step('B',{engine:'human',parallel:true}), step('C')]);
  const done = run.run();
  await pending(run, 'human');
  run.stop();
  const data = await done;
  assert.equal(data.status, 'stopped');
  assert.deepEqual(statuses(data), ['stopped','stopped','stopped']);
  assert.deepEqual(run.view().pending, []);
});

test('filtered runs, empty replies, oversized replies and excessive handoffs are handled explicitly', async t => {
  const skipped = await setup(t, [step('A',{when:'present'})]);
  assert.equal((await skipped.run()).status, 'skipped');
  for (const text of ['  ', 'x'.repeat(500001)]) {
    const run = await setup(t, [step('A'),step('B')], { api: async () => ({text}) });
    assert.deepEqual(statuses(await run.run()), ['failed','stopped']);
    assert.match(run.view().results[0].message, /no usable output|exceeds/);
  }
  const run = await setup(t, [step('A'),step('B')], { api:async () => ({ text:'x'.repeat(400000) }) });
  assert.deepEqual(statuses(await run.run()), ['done','failed']);
  assert.match(run.view().results[1].message, /Handoff too large/);
});

test('connector validation rejects unsafe URLs, unsupported authentication and invalid fields', async () => {
  for (const url of ['http://example.invalid', 'https://u:p@example.invalid/', 'https://example.invalid/#f', 'file:///path']) {
    await assert.rejects(connector({url}), /HTTPS/);
  }
  for (const url of ['http://localhost:9000', 'http://127.0.0.1:8080', 'http://[::1]:8000']) {
    assert.equal((await connector({url})).url, url + '/');
  }
  await assert.rejects(connector({ name:'two words' }), /name/);
  await assert.rejects(connector({ auth:'other' }), /authentication/);
  await assert.rejects(connector({ param:'x&y' }), /parameter/);
  await assert.rejects(connector({ type:'exe', file:'relative.exe', args:[] }), /drive path/);
});

test('approval previews show URL-encoded GET parameters, exact JSON payloads and fixed application arguments', async () => {
  const get = await connector();
  const query = prepare(get, 'value & more=1');
  assert.equal(query.target, 'GET https://example.invalid/path?fixed=1&query=value+%26+more%3D1');
  const post = await connector({type:'POST'});
  assert.deepEqual(JSON.parse(prepare(post, 'line\n"quote"').payload), {query:'line\n"quote"'});
  const raw = await connector({type:'JSON'});
  assert.equal(prepare(raw, '{ "a": [1] }').payload, '{"a":[1]}');
  assert.throws(() => prepare(raw, '{'), /JSON/);
  assert.throws(() => prepare(get, 'x'.repeat(9000)), /8,192/);
  assert.throws(() => prepare(post, 'x'.repeat(128001)), /128,000/);
  const preview = prepare({ type:'exe', file:'example.exe', args:['--read','A B'] }, 'stdin');
  assert.match(preview.target, /example.exe[\s\S]*--read/);
  assert.equal(preview.payload, 'stdin');
});

test('tool steps render placeholders literally and request separate approval after review', async t => {
  const tool = await connector({type:'POST',auth:'bearer'});
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    calls.push({url,opts});
    return new Response('Received credential-placeholder');
  });
  const run = await setup(t, [
    step('A'), step('Send', {engine:'tool',pause:true,tools:[tool.id],
      instructions:'{{goal}} / {{context}} / {{files}} / {{note}} / {{last}}'})
  ], { refs:'Reference', tools:[tool], tool:invoke, keys:new Map([[tool.id,'credential-placeholder']]),
    api:async () => ({ text:'$& {{goal}}' }) });
  const done = run.run();
  const review = await pending(run, 'review');
  run.decide({id:review.id,allow:true,reply:'Note'});
  const approval = await pending(run, 'permission');
  assert.equal(calls.length, 0);
  assert.equal(approval.tool, tool.name);
  assert.doesNotMatch(JSON.stringify(approval), /credential-placeholder/);
  assert.equal(JSON.parse(approval.payload).query, 'Test goal / ## A\n$& {{goal}} / Reference / Note / $& {{goal}}');
  run.decide({ id:approval.id,allow:true });
  const data = await done;
  assert.equal(data.status, 'done');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, tool.url);
  assert.equal(calls[0].opts.body, approval.payload);
  assert.equal(calls[0].opts.redirect, 'error');
  assert.equal(calls[0].opts.headers.Authorization, 'Bearer credential-placeholder');
  assert.deepEqual(data.results[1].actions, [tool.name]);
  assert.equal(data.results[1].text, 'Received [redacted]');
});

test('model tools see only allowed descriptions, ask before network access and respect denial', async t => {
  const enabled = await connector(), disabled = await connector({ name:'unavailable' });
  let attempted = 0;
  t.mock.method(globalThis, 'fetch', async () => { attempted++; return new Response('unexpected'); });
  const run = await setup(t, [step('A',{tools:[enabled.id]})], { tools:[enabled,disabled], tool:invoke,
    api: async ({tools,callTool}) => {
      assert.deepEqual(tools, [{ name:enabled.name,description:enabled.description }]);
      await assert.rejects(callTool(disabled.name, 'input'), /unavailable/);
      return {text:await callTool(enabled.name,'input')};
    }
  });
  const done = run.run();
  const approval = await pending(run, 'permission');
  run.decide({ id:approval.id,allow:false });
  assert.equal((await done).status, 'failed');
  assert.equal(attempted, 0);
});

test('connectors reject missing credentials, failed HTTP status and oversized output', async t => {
  const tool = await connector({ auth:'x-api-key' });
  const options = { signal:new AbortController().signal, approve:async () => {}, secret:'fake-key' };
  const requests = [];
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    requests.push(opts);
    return requests.length === 1 ? new Response('private body', {status:403}) : new Response('x'.repeat(131073));
  });
  await assert.rejects(invoke(tool,'q',{ ...options,secret:'' }), /Reconnect/);
  assert.equal(requests.length, 0);
  await assert.rejects(invoke(tool,'q',options), err => /403/.test(err.message) && !err.message.includes('private body'));
  assert.equal(requests[0].headers['X-API-Key'], 'fake-key');
  await assert.rejects(invoke(tool,'q',options), /128 KiB/);
});

test('mocked end-to-end API agent requests permission, resumes after a connector reply and hands off only final text', async t => {
  const tool = await connector({ type:'JSON', auth:'bearer' });
  const requests = [];
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    requests.push({url,headers:opts.headers,body:JSON.parse(opts.body)});
    if (url === tool.url) return new Response('Read value');
    if (requests.length === 1) return Response.json({
      status:'completed',output:[{
        type:'function_call',name:tool.name,arguments:JSON.stringify({input:'{"id":7}'}),call_id:'test_1'
      }]
    });
    return Response.json({
      status:'completed',output:[{ type:'message',role:'assistant',
        content:[{ type:'output_text',text:'Approved result' }] }]
    });
  });
  const run = await setup(t, [step('Read',{tools:[tool.id]}),step('Review',{engine:'human'})], {
    api:runOpenAI,tool:invoke,tools:[tool],keys:new Map([['openai','fake-model-key'],[tool.id,'fake-tool-key']])
  });
  const done = run.run();
  const approval = await pending(run,'permission');
  assert.equal(approval.target, 'POST ' + tool.url);
  assert.equal(approval.payload, '{"id":7}');
  assert.equal(requests.length, 1);
  run.decide({id:approval.id,allow:true});
  const question = await pending(run,'human');
  assert.match(question.payload, /Approved result/);
  assert.doesNotMatch(question.payload, /Read value|fake-model-key|fake-tool-key/);
  assert.equal(requests.length, 3);
  assert.deepEqual(requests.map(r => r.headers.Authorization), ['Bearer fake-model-key','Bearer fake-tool-key','Bearer fake-model-key']);
  assert.deepEqual(requests[1].body,{id:7});
  assert.deepEqual(requests[2].body.input.at(-1), {type:'function_call_output',call_id:'test_1',output:'Read value'});
  assert.doesNotMatch(JSON.stringify(requests.map(r => r.body)), /fake-model-key|fake-tool-key/);
  run.decide({id:question.id,allow:true,reply:'Accepted'});
  const data = await done;
  assert.deepEqual(statuses(data),['done','done']);
  assert.doesNotMatch(JSON.stringify(data), /Read value|fake-model-key|fake-tool-key/);
});
