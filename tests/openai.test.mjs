import test from 'node:test';
import assert from 'node:assert/strict';
import { listModels, runOpenAI } from '../backend/openai.mjs';

const key = 'fake-only-no-network';
const base = { key, prompt: 'Task', instructions: 'Agent instructions', model: 'example-model' };
const tools = [{ name: 'lookup', description: 'Get an item by ID', private: 'do not expose' }];
const call = (id = '1') => ({ type: 'function_call', call_id: id, name: 'lookup', arguments: '{"input":"id123"}' });
const message = (text = 'Done.', annotations = []) => ({
  type: 'message', role: 'assistant', phase: 'final_answer', content: [{ type: 'output_text', text, annotations }]
});
const completed = (...output) => ({ status: 'completed', output,
  usage: { input_tokens: 40, output_tokens: 20, input_tokens_details: { cached_tokens: 10 } } });

function fake(t, ...replies) {
  const requests = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    requests.push({ ...options, url, json: options.body && JSON.parse(options.body) });
    const reply = replies.shift();
    if (reply instanceof Response) return reply;
    if (typeof reply === 'function') return reply(options);
    if (!reply) throw new Error('Unexpected request');
    return Response.json(reply);
  });
  return requests;
}

test('model list uses the official endpoint and retrieves cursor pages', async t => {
  const requests = fake(t, { data: [{ id: 'm2' }], last_id: 'm2:1', has_more: true },
    { data: [{ id: 'm1' }, { id: 'm2' }, {}] });
  assert.deepEqual(await listModels(key), ['m2', 'm1']);
  assert.deepEqual(requests.map(r => r.url), ['https://api.openai.com/v1/models', 'https://api.openai.com/v1/models?after=m2%3A1']);
  for (const r of requests) {
    assert.equal(r.method, 'GET');
    assert.equal(r.headers.Authorization, 'Bearer ' + key);
    assert.equal(r.redirect, 'error');
  }
});

test('plain text request sends no tools or effort, and only returns final answer text', async t => {
  const requests = fake(t, completed({ ...message('On it'), phase: 'commentary' }, message()));
  const answer = await runOpenAI({ ...base, maxTokens: 2000, effort: '' });
  assert.equal(requests[0].method, 'POST');
  assert.equal(requests[0].url, 'https://api.openai.com/v1/responses');
  assert.deepEqual(requests[0].json, {
    model: base.model, instructions: base.instructions, store: false, max_output_tokens: 2000,
    input: [{ role: 'user', content: base.prompt }]
  });
  assert.deepEqual(answer, { text: 'Done.', usage: { input: 40, output: 20, cached: 10, searches: 0 } });
});

test('stateless tool loop replays exact outputs, requests approval, accumulates usage and adds inline links', async t => {
  const output = [
    { type: 'reasoning', encrypted_content: 'opaque', summary: [] },
    { type: 'web_search_call', action: { type: 'search' } },
    { type: 'web_search_call', action: { type: 'open_page' } }, call()
  ];
  const inline = '[source](https://example.net/)';
  const requests = fake(t, completed(...output), {
    ...completed(message('Abc. ' + inline, [
      { type: 'url_citation', url: 'https://example.org/a(b)', end_index: 4 },
      { type: 'url_citation', url: 'https://example.net/' },
      { type: 'url_citation', url: 'javascript:alert()' }
    ])), tool_usage: { web_search: { num_requests: 2 } }
  });
  const approvals = [], events = [];
  const answer = await runOpenAI({
    ...base, effort: 'low', web: true, tools, onEvent: e => events.push(e),
    callTool: async (...args) => { approvals.push(args); return 'item contents'; }
  });
  assert.deepEqual(approvals, [['lookup', 'id123']]);
  assert.equal(requests.length, 2);
  assert.equal(requests[0].json.max_tool_calls, 8);
  assert.equal(requests[1].json.max_tool_calls, 6);
  assert.deepEqual(requests[1].json.input, [
    { role: 'user', content: 'Task' }, ...output,
    { type: 'function_call_output', call_id: '1', output: 'item contents' }
  ]);
  for (const { json, body } of requests) {
    assert.ok(!body.includes('do not expose') && !body.includes(key));
    assert.equal(json.store, false);
    assert.equal(json.parallel_tool_calls, false);
    assert.deepEqual(json.reasoning, { effort: 'low' });
    assert.equal(json.tools[0].strict, true);
    assert.equal(json.tools[0].parameters.additionalProperties, false);
    assert.deepEqual(json.tools[0].parameters.required, ['input']);
    assert.equal(json.tools[1].type, 'web_search');
    assert.deepEqual(json.include, ['reasoning.encrypted_content']);
  }
  assert.equal(answer.text, 'Abc. [example.org](https://example.org/a%28b%29) ' + inline);
  assert.deepEqual(answer.usage, { input: 80, output: 40, cached: 20, searches: 3 });
  assert.doesNotMatch(events.join(' '), /opaque|id123|fake-only|item contents/);
});

test('tool refusal stops the run and never resubmits', async t => {
  const requests = fake(t, completed(call()));
  await assert.rejects(runOpenAI({ ...base, tools, callTool: async () => { throw new Error('Denied'); } }), /Denied/);
  assert.equal(requests.length, 1);
});

test('malformed, unknown, multiple, or replayed function calls are never executed', async t => {
  fake(t,
    completed({ ...call(), arguments: '{"input":"a","extra":"b"}' }),
    completed({ ...call(), name: 'unavailable' }),
    completed(call(), call('2')),
    completed(call()), completed(call())
  );
  let times = 0;
  const run = () => runOpenAI({ ...base, tools, callTool: async () => { times++; return 'ok'; } });
  await assert.rejects(run(), /invalid tool input/);
  await assert.rejects(run(), /unavailable/);
  await assert.rejects(run(), /limit/);
  assert.equal(times, 0);
  await assert.rejects(run(), /repeated/);
  assert.equal(times, 1);
});

test('one agent can execute at most five custom actions and eight built-in web actions', async t => {
  const requests = fake(t, completed(call(), ...Array.from({ length: 8 }, () => ({ type: 'web_search_call' }))),
    ...[2,3,4,5,6].map(i => completed(call(String(i)))));
  let count = 0;
  await assert.rejects(runOpenAI({ ...base, tools, web: true, callTool: async () => { count++; return 'ok'; } }), /limit/);
  assert.equal(count, 5);
  assert.equal(requests.length, 6);
  assert.equal(requests[1].json.tools.length, 1);
  assert.equal(requests[5].json.tools, undefined);
});

test('cancel before fetch or while awaiting tool approval prevents subsequent requests', async t => {
  const requests = fake(t, completed(call()));
  const controller = new AbortController();
  await assert.rejects(runOpenAI({ ...base, signal: AbortSignal.abort() }), { name: 'AbortError' });
  assert.equal(requests.length, 0);
  await assert.rejects(runOpenAI({ ...base, tools, signal: controller.signal,
    callTool: async () => { controller.abort(); return 'cancelled'; }
  }), { name: 'AbortError' });
  assert.equal(requests.length, 1);
});

test('authentication failures and transport errors expose no echoed secrets', async t => {
  fake(t, Response.json({ error: { message: key } }, { status: 401 }), () => { throw new Error(key); });
  await assert.rejects(listModels(key), err => /401/.test(err.message) && !err.message.includes(key));
  await assert.rejects(runOpenAI(base), err => !err.message.includes(key));
});

test('incomplete or refused output never becomes a handoff', async t => {
  fake(t, { ...completed(call()), status: 'incomplete', incomplete_details: { reason: 'max_output_tokens' } },
    completed({ type: 'message', content: [{ type: 'refusal', refusal: 'declined' }] }));
  await assert.rejects(runOpenAI(base), /token limit/);
  await assert.rejects(runOpenAI(base), /declined/);
});
