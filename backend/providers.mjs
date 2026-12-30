// Server-only adapters. A workflow supplies an ID and a model, never a base URL,
// credential name, header set or redirect target. Only a selected key is passed in.
import {listModels, runOpenAI} from './openai.mjs';

const services = new Map([
  ['anthropic', {name:'Anthropic', base:'https://api.anthropic.com/v1/', chat:'messages'}],
  ['google', {name:'Google Gemini', base:'https://generativelanguage.googleapis.com/v1beta/'}],
  ['xai', {name:'xAI', base:'https://api.x.ai/v1/'}],
  ['deepseek', {name:'DeepSeek', base:'https://api.deepseek.com/'}],
  ['mistral', {name:'Mistral', base:'https://api.mistral.ai/v1/'}],
  ['openrouter', {name:'OpenRouter', base:'https://openrouter.ai/api/v1/'}],
  ['ollama-cloud', {name:'Ollama Cloud', base:'https://ollama.com/api/', chat:'chat', models:'tags'}],
  ['ollama', {name:'Ollama', base:'http://127.0.0.1:11434/api/', chat:'chat', models:'tags'}]
]);

// Only the payload format is shared. The local service never gets any key.
const ollama = id => id==='ollama' || id==='ollama-cloud';

function service(id) {
  const descriptor = services.get(id);
  if (!descriptor) throw Error('Select a supported API provider in Connections.');
  return descriptor;
}

function credentials(id,key) {
  if (id === 'ollama') return {};
  if (typeof key !== 'string' || !/^[!-~]{1,4096}$/.test(key.trim()))
    throw Error('Enter a valid '+service(id).name+' API key in Connections.');
  if (id === 'anthropic') return {'x-api-key':key.trim(), 'anthropic-version':'2026-10-21'};
  if (id === 'google') return {'x-goog-api-key':key.trim()};
  return {Authorization:'Bearer '+key.trim()};
}

// A response that reflects a real session key must not reach history, another
// agent or the model picker. Do not treat short test keys as common substrings.
function publicText(id,key,text) {
  const secret=id==='ollama'?'':key?.trim();
  if (secret && (text===secret || (secret.length>=8 && text.includes(secret))))
    throw Error('The provider returned a credential. Relay discarded the response.');
  return text;
}

function failure(id,status) {
  let detail = 'Check the model and request settings.';
  if (status===401 || status===403) detail='Check the API key and model access in Connections.';
  if (status===404) detail=id==='ollama'?'Select a model installed in Ollama.':'Choose an available model in Connections.';
  if (status===402) detail='Check the provider’s credits and billing.';
  if (status===429) detail='Check the provider’s rate and usage limits before retrying.';
  if (status===413) detail='Reduce the input size or the amount of earlier output.';
  if (status>=500) detail='The service is temporarily unavailable.';
  return Error(service(id).name+' ('+status+'). '+detail);
}

async function request(id,path,key,signal,body) {
  const {name,base}=service(id);
  signal?.throwIfAborted();
  const headers={Accept:'application/json',...credentials(id,key)};
  if (body) headers['Content-Type']='application/json';
  const timeout=AbortSignal.timeout(body?300000:25000);
  const combined=signal?AbortSignal.any([signal,timeout]):timeout;
  let response,result;
  try {
    response=await fetch(base+path,{
      method:body?'POST':'GET',headers,redirect:'error',signal:combined,
      body:body?JSON.stringify(body):undefined
    });
    if (response.ok) result=await response.json();
    else await response.body?.cancel();
  } catch {
    // Network exceptions and provider error bodies can echo private request data.
    signal?.throwIfAborted();
    if (timeout.aborted) throw Error(name+' timed out. Check usage before retrying.');
    if (response&&!response.ok) throw failure(id,response.status);
    if (response) throw Error(name+' did not return valid JSON.');
    if (id==='ollama') throw Error('Could not reach Ollama. Start its local server on port 11434.');
    throw Error('Could not reach '+name+'. Check the connection.');
  }
  signal?.throwIfAborted();
  if (!response.ok) throw failure(id,response.status);
  if (!result || typeof result!=='object' || Array.isArray(result) || result.error)
    throw Error(name+' did not return a usable response. Check the provider and model.');
  return result;
}

function modelId(id,value) {
  if (typeof value !== 'string') return '';
  const model=id==='google'?value.trim().replace(/^models\//,''):value.trim();
  // Only a single model segment can appear in the Gemini URL.
  if (id==='google'&&!/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(model)) return '';
  return /^[a-zA-Z0-9][a-zA-Z0-9.:_/-]{0,159}$/.test(model)?model:'';
}

function catalogEntry(id,item) {
  if (id==='google') {
    if (Array.isArray(item?.supportedGenerationMethods) && !item.supportedGenerationMethods.includes('generateContent')) return '';
    return modelId(id,item?.name);
  }
  if (ollama(id)) return modelId(id,item?.name||item?.model);
  if (id==='mistral'&&item?.capabilities?.completion_chat===false) return '';
  const outputs=item?.architecture?.output_modalities;
  if (id==='openrouter'&&Array.isArray(outputs)&&!outputs.includes('text')) return '';
  return modelId(id,item?.id);
}

// Never let a provider's next-page field choose a destination. Cursor values are
// opaque, encoded parameters on the original provider's catalog endpoint.
export async function listProviderModels(provider,key,signal) {
  if (provider==='openai') return (await listModels(key,signal)).map(id=>publicText(provider,key,id));
  const {name,models='models'}=service(provider);
  const found=new Set(),cursors=new Set();
  let path=models;
  for (;;) {
    const page=await request(provider,path,key,signal);
    const entries=provider==='google'||ollama(provider)?page.models:page.data;
    if (!Array.isArray(entries)) throw Error(name+' returned an invalid model list.');
    for (const item of entries) {
      const model=catalogEntry(provider,item);
      if (model) found.add(publicText(provider,key,model));
    }
    const google=provider==='google';
    if (!(google?page.nextPageToken:provider==='anthropic'&&page.has_more)) break;
    const cursor=google?page.nextPageToken:page.last_id;
    if (typeof cursor!=='string'||!cursor||cursor.length>4096||cursors.has(cursor)||cursors.size>=99)
      throw Error(name+' returned an incomplete model list. Refresh the list.');
    cursors.add(cursor);
    path=models+(google?'?pageToken=':'?after_id=')+encodeURIComponent(cursor);
  }
  return [...found];
}

function generation(id,model,prompt,instructions,limit) {
  const user={role:'user',content:prompt};
  if (id==='anthropic') return {
    model,max_tokens:limit,stream:false,messages:[user],...(instructions?{system:instructions}:{})
  };
  if (id==='google') return {
    contents:[{role:'user',parts:[{text:prompt}]}],
    ...(instructions?{systemInstruction:{parts:[{text:instructions}]}}:{}),
    generationConfig:{maxOutputTokens:limit}
  };
  const messages=instructions?[{role:'system',content:instructions},user]:[user];
  if (ollama(id)) return {model,messages,stream:false,options:{num_predict:limit}};
  return {model,messages,stream:false,[id==='xai'?'max_completion_tokens':'max_tokens']:limit};
}

const count=n=>Number.isSafeInteger(n)&&n>=0?n:0;
function usage(id,result) {
  const u=result.usage||{};
  let input=0,output=0,cached=0;
  if (id==='anthropic') {
    cached=count(u.cache_read_input_tokens);
    input=count(u.input_tokens)+count(u.cache_creation_input_tokens)+cached;
    output=count(u.output_tokens);
  } else if (id==='google') {
    const g=result.usageMetadata||{};
    input=count(g.promptTokenCount);
    cached=count(g.cachedContentTokenCount);
    output=count(g.candidatesTokenCount)+count(g.thoughtsTokenCount);
  } else if (ollama(id)) {
    input=count(result.prompt_eval_count);
    output=count(result.eval_count);
  } else {
    input=count(u.prompt_tokens);
    output=count(u.completion_tokens);
    cached=count(u.prompt_tokens_details?.cached_tokens??u.prompt_cache_hit_tokens);
    // xAI can report reasoning tokens separately from visible completion tokens.
    if (id==='xai'&&input) output=Math.max(output,count(u.total_tokens)-input);
  }
  return {input,output,cached,searches:0};
}

function finalText(id,result) {
  const {name}=service(id);
  const partial=()=>Error(name+' did not complete the text response. No partial result was passed on.');
  const refused=()=>Error(name+' declined or blocked the request.');
  function check(reason,allowed) {
    if (['length','max_tokens','MAX_TOKENS','model_context_window_exceeded'].includes(reason))
      throw Error(name+' reached its token limit. Reduce the input or increase the output limit.');
    if (['content_filter','refusal','SAFETY','PROHIBITED_CONTENT','RECITATION','BLOCKLIST','SPII'].includes(reason))
      throw refused();
    if (!allowed.includes(reason)) throw partial();
  }
  function blocks(items,google=false) {
    if (!Array.isArray(items)) throw partial();
    const parts=[];
    for (const item of items) {
      if (item?.type==='refusal') throw refused();
      if (google?item?.thought===true:['thinking','redacted_thinking'].includes(item?.type)) continue;
      if ((!google&&item?.type!=='text')||typeof item?.text!=='string'||item.functionCall) throw partial();
      parts.push(item.text);
    }
    return parts.join('');
  }
  let text;
  if (id==='anthropic') {
    check(result.stop_reason,['end_turn','stop_sequence']);
    text=blocks(result.content);
  } else if (id==='google') {
    if (result.promptFeedback?.blockReason) throw refused();
    const candidate=result.candidates?.[0];
    check(candidate?.finishReason,['STOP']);
    text=blocks(candidate.content?.parts,true);
  } else {
    let message;
    if (ollama(id)) {
      if (result.done!==true) throw partial();
      check(result.done_reason,['stop']);
      message=result.message;
    } else {
      const choice=result.choices?.[0];
      if (choice?.error) throw partial();
      check(choice?.finish_reason,['stop']);
      message=choice.message;
    }
    if (message?.refusal) throw refused();
    if (message?.tool_calls?.length||message?.function_call) throw partial();
    text=Array.isArray(message?.content)?blocks(message.content):message?.content;
  }
  if (typeof text!=='string'||!text.trim()) throw Error(name+' returned no final text.');
  return text;
}

export async function runProvider({provider='openai',...opts}) {
  if (provider==='openai') {
    const answer=await runOpenAI(opts);
    publicText(provider,opts.key,answer.text);
    return answer;
  }
  const {name,chat='chat/completions'}=service(provider);
  const {key,prompt,instructions,web,tools,maxTokens=4096,signal,onEvent=()=>{}}=opts;
  if (web||tools?.length) throw Error(name+' text agents do not support built-in web search or function tools in Relay. Use a separate connected tool step.');
  const model=modelId(provider,opts.model);
  if (!model) throw Error('Select a valid '+name+' model ID.');
  if (!Number.isSafeInteger(maxTokens)||maxTokens<16) throw Error('Set a valid API output token limit of at least 16.');
  const path=provider==='google'?'models/'+model+':generateContent':chat;
  const body=generation(provider,model,prompt,instructions,maxTokens);
  onEvent('Requesting a response from '+name);
  const result=await request(provider,path,key,signal,body);
  return {text:publicText(provider,key,finalText(provider,result)),usage:usage(provider,result)};
}
