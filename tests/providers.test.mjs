import test from 'node:test';
import assert from 'node:assert/strict';
import {listProviderModels, runProvider} from '../backend/providers.mjs';

const key='relay-test-key-123';
const opts={model:'sample',key,prompt:'user content',instructions:'agent instructions',maxTokens:231,effort:'high'};
const messages=[{role:'system',content:opts.instructions},{role:'user',content:opts.prompt}];
const completion={
  choices:[{finish_reason:'stop',message:{content:'answer',reasoning_content:'private'}}],
  usage:{prompt_tokens:7,completion_tokens:5}
};
const localChat={
  done:true,done_reason:'stop',message:{content:'answer',thinking:'private'},
  prompt_eval_count:7,eval_count:5
};
const bearer={authorization:'Bearer '+key};

function mock(t,...responses) {
  const calls=[];
  t.mock.method(globalThis,'fetch',async(url,options)=>{
    calls.push({url, ...options, headers:Object.fromEntries(new Headers(options.headers)),
      body:options.body && JSON.parse(options.body)});
    const result=responses.shift();
    if (result instanceof Error) throw result;
    if (result===undefined) throw new Error('Unexpected request');
    return result instanceof Response?result:Response.json(result);
  });
  return calls;
}

for (const [provider,base,auth,catalog='models',chat='chat/completions'] of [
  ['openai','https://api.openai.com/v1/',bearer,'models','responses'],
  ['anthropic','https://api.anthropic.com/v1/',{'x-api-key':key,'anthropic-version':'2026-10-21'},'models','messages'],
  ['google','https://generativelanguage.googleapis.com/v1beta/',{'x-goog-api-key':key},'models','models/sample:generateContent'],
  ['xai','https://api.x.ai/v1/',bearer],
  ['mistral','https://api.mistral.ai/v1/',bearer],
  ['deepseek','https://api.deepseek.com/',bearer],
  ['openrouter','https://openrouter.ai/api/v1/',bearer],
  ['ollama-cloud','https://ollama.com/api/',bearer,'tags','chat'],
  ['ollama','http://127.0.0.1:11434/api/',{},'tags','chat']
]) test(provider+' uses its own origin, credentials, catalog and protocol',async t=>{
  const model=provider==='openrouter'?'vendor/model:free':catalog==='tags'?'sample:latest':'sample';
  let models={data:[{id:model}]},result=completion;
  let expected={model,messages,stream:false,max_tokens:231};
  let cached=0;
  if (provider==='openai') {
    expected={model,store:false,instructions:opts.instructions,input:messages.slice(1),max_output_tokens:231,reasoning:{effort:'high'}};
    result={status:'completed',output:[{type:'message',content:[{type:'output_text',text:'answer'}]}],
      usage:{input_tokens:7,output_tokens:5}};
  } else if (provider==='google') {
    models={models:[{name:'models/sample',supportedGenerationMethods:['generateContent']},
      {name:'models/embed',supportedGenerationMethods:['embedContent']}]};
    expected={contents:[{role:'user',parts:[{text:opts.prompt}]}],
      systemInstruction:{parts:[{text:opts.instructions}]},generationConfig:{maxOutputTokens:231}};
    result={candidates:[{finishReason:'STOP',content:{parts:[{thought:true,text:'private'},{text:'ans'},{text:'wer'}]}}],
      usageMetadata:{promptTokenCount:7,candidatesTokenCount:3,thoughtsTokenCount:2,cachedContentTokenCount:1}};
    cached=1;
  } else if (provider==='anthropic') {
    expected={model,messages:messages.slice(1),system:opts.instructions,stream:false,max_tokens:231};
    result={stop_reason:'end_turn',content:[{type:'thinking',thinking:'private'},{type:'text',text:'answer'}],
      usage:{input_tokens:4,cache_creation_input_tokens:1,cache_read_input_tokens:2,output_tokens:5}};
    cached=2;
  } else if (catalog==='tags') {
    models={models:[{name:model},{model}]};
    expected={model,messages,stream:false,options:{num_predict:231}};
    result=localChat;
  } else if (provider==='xai') {
    expected={model,messages,stream:false,max_completion_tokens:231};
    result={...completion,usage:{prompt_tokens:7,completion_tokens:2,total_tokens:12}};
  } else if (provider==='mistral') {
    models.data.push({id:'embed',capabilities:{completion_chat:false}});
  } else if (provider==='openrouter') {
    models.data.push({id:'visual',architecture:{output_modalities:['image']}});
  } else if (provider==='deepseek') {
    result={...completion,usage:{...completion.usage,prompt_cache_hit_tokens:3}};
    cached=3;
  }
  const calls=mock(t,models,result), events=[];
  assert.deepEqual(await listProviderModels(provider,key),[model]);
  const answer=await runProvider({...opts,provider,model:provider==='google'?'models/'+model:model,
    onEvent:event=>events.push(event)});
  assert.deepEqual(answer,{text:'answer',usage:{input:7,output:5,cached,searches:0}});
  assert.equal(calls.length,2);
  assert.equal(calls[0].url,base+catalog);
  assert.equal(calls[0].method,'GET');
  assert.equal(calls[0].body,undefined);
  assert.equal(calls[1].url,base+chat);
  assert.equal(calls[1].method,'POST');
  assert.deepEqual(calls[1].body,expected);
  assert.ok(events.length && !events.join('').includes(key));
  for (const call of calls) {
    assert.equal(call.redirect,'error');
    assert.ok(call.signal instanceof AbortSignal);
    assert.deepEqual(call.headers,{accept:'application/json',...auth,...(call.body?{'content-type':'application/json'}:{})});
  }
});

test('missing selections, invalid keys and unsafe model paths fail before network access',async t=>{
  const calls=mock(t);
  for (const provider of ['__proto__','https://example.org','unknown','']) {
    await assert.rejects(runProvider({...opts,provider}),/provider/);
    await assert.rejects(listProviderModels(provider,key),/provider/);
  }
  for (const provider of ['google','anthropic','ollama-cloud','openrouter','deepseek','mistral','xai']) {
    await assert.rejects(runProvider({...opts,provider,key:''}),/API key/);
    await assert.rejects(listProviderModels(provider,'bad\nheader'),/API key/);
    await assert.rejects(runProvider({...opts,provider,web:true}),/web search/);
    await assert.rejects(runProvider({...opts,provider,tools:[{name:'call'}]}),/function tools/);
  }
  for (const model of ['models/../bad','sample:generateContent?test','models//outside','https://other.invalid']) {
    await assert.rejects(runProvider({...opts,model,provider:'google'}),/model ID/);
  }
  await assert.rejects(runProvider({...opts,provider:'ollama',maxTokens:0}),/token/);
  assert.equal(calls.length,0);
});

test('catalog cursors are encoded and never used as URLs',async t=>{
  const cursor='https://else.invalid/?token=x&extra=y';
  const calls=mock(t,
    {models:[{name:'models/sample'}],nextPageToken:cursor},{models:[{name:'sample'},{name:'other'}]},
    {data:[{id:'one'}],has_more:true,last_id:cursor},{data:[{id:'two'}]},
    {models:[],nextPageToken:'loop'},{models:[],nextPageToken:'loop'},
    {data:[{id:'missing'}],has_more:true},{wrong:[]});
  assert.deepEqual(await listProviderModels('google',key),['sample','other']);
  assert.deepEqual(await listProviderModels('anthropic',key),['one','two']);
  assert.equal(calls[1].url,'https://generativelanguage.googleapis.com/v1beta/models?pageToken='+encodeURIComponent(cursor));
  assert.equal(calls[3].url,'https://api.anthropic.com/v1/models?after_id='+encodeURIComponent(cursor));
  await assert.rejects(listProviderModels('google',key),/incomplete/);
  await assert.rejects(listProviderModels('anthropic',key),/incomplete/);
  await assert.rejects(listProviderModels('ollama'),/invalid model list/);
});

test('errors and redirects cannot return a key, send a second request or fall back to another provider',async t=>{
  const calls=mock(t,
    Response.json({error:key},{status:401}),new Response(key,{status:307,headers:{location:'https://else.invalid/'}}),
    new Error(key),new Response(key),{error:{message:key}},{choices:[{error:{message:key}}]});
  for (const message of [/401/,/307/,/reach/,/valid JSON/,/usable response/,/partial/]) {
    await assert.rejects(runProvider({...opts,provider:'mistral'}),e=>message.test(e.message)&&!e.message.includes(key));
  }
  assert.equal(calls.length,6);
  assert.ok(calls.every(call=>call.url==='https://api.mistral.ai/v1/chat/completions'));
});

test('cancellation stops both catalogs and generation',async t=>{
  const calls=mock(t);
  const signal=AbortSignal.abort();
  await assert.rejects(runProvider({...opts,provider:'google',signal}),{name:'AbortError'});
  await assert.rejects(listProviderModels('google',key,signal),{name:'AbortError'});
  assert.equal(calls.length,0);
});

test('never hand off partial, blocked, malformed or tool-only responses',async t=>{
  const cases=[
    ['anthropic',{stop_reason:'max_tokens',content:[{type:'text',text:'partial'}]},/token limit/],
    ['anthropic',{stop_reason:'refusal'},/declined/],
    ['anthropic',{stop_reason:'end_turn',content:[{type:'tool_use'}]},/partial/],
    ['google',{promptFeedback:{blockReason:'SAFETY'}},/blocked/],
    ['google',{candidates:[{finishReason:'MAX_TOKENS'}]},/token limit/],
    ['google',{candidates:[{finishReason:'STOP',content:{parts:[{thought:true,text:'hidden'}]}}]},/no final text/],
    ['ollama-cloud',{...localChat,done:false},/partial/],
    ['ollama',{...localChat,done_reason:'length'},/token limit/],
    ['xai',{choices:[{finish_reason:'length'}]},/token limit/],
    ['deepseek',{choices:[{finish_reason:'stop',message:{refusal:'no'}}]},/declined/],
    ['mistral',{choices:[{finish_reason:'stop',message:{content:'   '}}]},/no final text/],
    ['openrouter',{choices:[{finish_reason:'stop',message:{content:'text',tool_calls:[{}]}}]},/partial/],
    ['openrouter',{choices:[]},/partial/]
  ];
  const calls=mock(t,...cases.map(([,result])=>result));
  for (const [provider,,pattern] of cases) await assert.rejects(runProvider({...opts,provider}),pattern);
  assert.equal(calls.length,cases.length);
});

test('default provider continues to support OpenAI web search',async t=>{
  const calls=mock(t,{output:[{type:'message',content:[{type:'output_text',text:'answer'}]}]});
  assert.equal((await runProvider({...opts,web:true})).text,'answer');
  assert.equal(calls[0].url,'https://api.openai.com/v1/responses');
  assert.deepEqual(calls[0].body.tools,[{type:'web_search'}]);
});
