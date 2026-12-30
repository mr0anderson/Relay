// Server-side only. Requests always go directly to OpenAI. A tool call never
// receives a credential, fetch options, or arbitrary request fields.
const ROOT = 'https://api.openai.com/v1/';
const FUNCTION_LIMIT = 5;
const WEB_LIMIT = 8;

function failure(status, error) {
  // Avoid echoing provider messages: some include parts of keys or input.
  let explanation = 'The request could not be completed. Check your connection and account settings.';
  if (status === 401) explanation = 'Check your OpenAI API key.';
  else if (status === 403) explanation = 'Check project permissions and model access for this API key.';
  else if (status === 404 || error?.code === 'model_not_found') explanation = 'Choose a model available to this OpenAI project.';
  else if (error?.code === 'insufficient_quota') explanation = 'Check API credit and project spending limits.';
  else if (status === 429) explanation = 'API rate or usage limit reached. Check your limits before retrying.';
  else if (status >= 500) explanation = 'OpenAI is temporarily unavailable. Try again later.';
  else if (status === 413 || error?.code === 'context_length_exceeded') explanation = 'Shorten the prompt or reduce the amount of earlier output passed to this agent.';
  else if (status === 400 || status === 422) {
    if (error?.param?.startsWith?.('reasoning')) explanation = 'Try the default reasoning setting for this model.';
    else if (error?.param?.startsWith?.('tools') || error?.param === 'max_tool_calls') explanation = 'Check tool settings or choose a model that supports the enabled tools.';
    else if (error?.param === 'max_output_tokens') explanation = 'Check this model’s output token limit.';
    else explanation = 'Check that the model supports the Responses API and the selected tools, reasoning and token limit.';
  }
  return new Error(`OpenAI API (${status}). ${explanation}`);
}

async function request(path, key, signal, data) {
  const secret = typeof key === 'string' ? key.trim() : '';
  if (!secret || /[^\x21-\x7e]/.test(secret)) throw new Error('Provide a valid OpenAI API key.');
  signal?.throwIfAborted();
  const timeout = AbortSignal.timeout(data ? 300_000 : 25_000);
  const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;
  const headers = { Authorization: `Bearer ${secret}`, Accept: 'application/json' };
  if (data) headers['Content-Type'] = 'application/json';
  let response, body;
  try {
    response = await fetch(ROOT + path, {
      method: data ? 'POST' : 'GET', headers, redirect: 'error',
      signal: combined, body: data ? JSON.stringify(data) : undefined
    });
    body = await response.json();
  } catch {
    signal?.throwIfAborted();
    if (timeout.aborted) throw new Error('OpenAI API timed out. Check usage before retrying.');
    if (response && !response.ok) throw failure(response.status);
    throw new Error('Could not read the OpenAI API response. Check your connection before retrying.');
  }
  signal?.throwIfAborted();
  if (!response.ok || body?.error) throw failure(response.status, body?.error);
  if (!body || typeof body !== 'object') throw new Error('OpenAI returned an invalid response.');
  return body;
}

export async function listModels(key, signal) {
  // Preserve catalog order (newest first). Visibility does not guarantee
  // compatibility with Responses, function tools or a given effort setting.
  const models = new Set(), cursors = new Set();
  let path = 'models';
  do {
    const page = await request(path, key, signal);
    if (!Array.isArray(page.data)) throw new Error('OpenAI returned an invalid model list.');
    for (const model of page.data) {
      if (typeof model?.id === 'string' && model.id.trim()) models.add(model.id);
    }
    if (!page.has_more) break;
    if (!page.last_id || cursors.has(page.last_id) || cursors.size >= 99) {
      throw new Error('OpenAI did not return a complete model list. Refresh the list.');
    }
    cursors.add(page.last_id);
    path = 'models?after=' + encodeURIComponent(page.last_id);
  } while (true);
  return [...models];
}

function withCitations(part) {
  // Keep original inline Markdown. If only offsets and URL annotations were
  // provided, add links at those offsets without deleting any model text.
  const text = part.text;
  const additions = [];
  for (const note of part.annotations ?? []) {
    if (note?.type !== 'url_citation' || typeof note.url !== 'string') continue;
    let url;
    try { url = new URL(note.url); } catch { continue; }
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) continue;
    const target = url.href.replaceAll('(', '%28').replaceAll(')', '%29');
    if (text.includes('](' + note.url + ')') || text.includes('](' + target + ')')) continue;
    additions.push({ end: note.end_index, link: ` [${url.hostname}](${target})` });
  }
  if (!additions.length) return text;
  const chars = Array.from(text);
  const at = item => Number.isSafeInteger(item.end) && item.end >= 0 ? Math.min(item.end, chars.length) : chars.length;
  additions.sort((a, b) => at(a) - at(b));
  let from = 0, out = '';
  for (const item of additions) {
    out += chars.slice(from, at(item)).join('') + item.link;
    from = at(item);
  }
  return out + chars.slice(from).join('');
}

function finalText(items) {
  const messages = items.filter(item => item.type === 'message' && item.phase !== 'commentary');
  const parts = messages.flatMap(item => item.content ?? []);
  if (parts.some(part => part.type === 'refusal')) throw new Error('The model declined this request. Review the agent instructions.');
  const text = parts.filter(p => p.type === 'output_text' && typeof p.text === 'string')
    .map(withCitations).join('\n\n').trim();
  if (!text) throw new Error('The model did not return a final text answer.');
  return text;
}

function functionSpecs(tools) {
  const names = new Set();
  return tools.map(({ name, description }) => {
    if (typeof name !== 'string' || !/^[a-zA-Z0-9_-]{1,64}$/.test(name) || names.has(name)) {
      throw new Error('Use unique tool names of 1–64 letters, digits, hyphens or underscores.');
    }
    names.add(name);
    return {
      type: 'function', name, description: String(description ?? ''), strict: true,
      parameters: {
        type: 'object', additionalProperties: false, required: ['input'],
        properties: { input: { type: 'string' } }
      }
    };
  });
}

function validatedInput(call, available, seen) {
  if (!available.some(tool => tool.type === 'function' && tool.name === call.name)) {
    throw new Error('The model requested a tool that is unavailable to this agent.');
  }
  if (!call.call_id || typeof call.call_id !== 'string' || seen.has(call.call_id)) {
    throw new Error('Rejected a missing or repeated tool call ID.');
  }
  let args;
  try { args = JSON.parse(call.arguments); } catch { /* Invalid requested input. */ }
  if (typeof args?.input !== 'string' || Object.keys(args).length !== 1) {
    throw new Error('The model returned invalid tool input.');
  }
  seen.add(call.call_id);
  return args.input;
}

export async function runOpenAI({
  key, prompt, instructions, model, effort, web, maxTokens = 4096,
  signal, onEvent = () => {}, tools = [], callTool
}) {
  if (typeof model !== 'string' || !model.trim()) throw new Error('Select an OpenAI API model.');
  if (!Number.isSafeInteger(maxTokens) || maxTokens < 16) throw new Error('Set a valid API output token limit of at least 16.');
  if (tools.length && typeof callTool !== 'function') throw new Error('Tool approval is unavailable.');
  const definitions = functionSpecs(tools);
  const history = [{ role: 'user', content: prompt }];
  const usage = { input: 0, output: 0, cached: 0, searches: 0 };
  const seen = new Set();
  let webLeft = web ? WEB_LIMIT : 0;
  for (let turn = 0; turn <= FUNCTION_LIMIT; turn++) {
    signal?.throwIfAborted();
    const available = turn < FUNCTION_LIMIT ? [...definitions] : [];
    if (webLeft) available.push({ type: 'web_search' });
    const body = { model: model.trim(), store: false, input: history, max_output_tokens: maxTokens };
    if (instructions) body.instructions = instructions;
    if (effort) body.reasoning = { effort };
    if (available.length) {
      body.tools = available;
      body.parallel_tool_calls = false;
      if (webLeft) body.max_tool_calls = webLeft;
      if (definitions.length) body.include = ['reasoning.encrypted_content'];
    }
    onEvent(turn ? 'Sending approved tool results to OpenAI' : 'Requesting an OpenAI response');
    const result = await request('responses', key, signal, body);
    if (result.status === 'incomplete' && result.incomplete_details?.reason === 'max_output_tokens') {
      throw new Error('The model reached its token limit. Increase the output limit or reduce reasoning effort.');
    }
    if ((result.status && result.status !== 'completed') || !Array.isArray(result.output)) {
      throw new Error('OpenAI did not complete this agent. Partial results were not passed on.');
    }
    const webCalls = result.output.filter(item => item.type === 'web_search_call');
    const searches = result.tool_usage?.web_search?.num_requests ??
      webCalls.filter(call => !call.action || call.action.type === 'search').length;
    webLeft = Math.max(0, webLeft - Math.max(webCalls.length, searches));
    usage.searches += searches;
    usage.input += result.usage?.input_tokens ?? 0;
    usage.output += result.usage?.output_tokens ?? 0;
    usage.cached += result.usage?.input_tokens_details?.cached_tokens ?? 0;
    const calls = result.output.filter(item => item.type === 'function_call');
    if (!calls.length) return { text: finalText(result.output), usage };
    if (turn >= FUNCTION_LIMIT || calls.length > 1) throw new Error('The agent exceeded its tool call limit.');
    const call = calls[0];
    const input = validatedInput(call, available, seen);
    signal?.throwIfAborted();
    onEvent('Waiting for tool approval');
    const output = await callTool(call.name, input);
    signal?.throwIfAborted();
    if (typeof output !== 'string') throw new Error('The tool did not return text.');
    // Stateless replay keeps opaque reasoning and message phases in memory
    // for this agent only. Never hand this array to another agent or the UI.
    history.push(...result.output, { type: 'function_call_output', call_id: call.call_id, output });
  }
  throw new Error('The agent exceeded its tool call limit.');
}
