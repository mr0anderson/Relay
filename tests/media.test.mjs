import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runImage } from '../backend/media.mjs';
import { invoke, makeTool } from '../backend/tools.mjs';
import { extract } from '../ui/outputs.mjs';

const key = 'fake-key-only';
const image = {key, model:'gpt-image-2.6-flare', prompt:'Sample prompt'};
const fakePng = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=', 'base64');
// Container marker fixtures only. No provider calls, rendering or playback.
const mp4 = Buffer.from('00000014667479706d7034320000000069736f6d', 'hex');
const webm = Buffer.from('1a45dfa3874282847765626d', 'hex');
const controller = () => new AbortController().signal;
const tool = await makeTool({name:'VideoTool', description:'Approved renderer', type:'POST',
  auth:'bearer', url:'https://renderer.invalid/start', param:'prompt'});
const invokeVideo = (opts={}) => invoke(tool,'Brief',{video:true, signal:controller(), secret:key, approve:async()=>{}, ...opts});

async function workspace(t){
  const folder = await mkdtemp(join(tmpdir(), 'relay-media-'));
  t.after(() => rm(folder, {recursive:true, force:true}));
  return folder;
}

test('images use the official endpoint and write one PNG with usage, no inline bytes or user filenames', async t => {
  const folder = await workspace(t), events=[];
  const request = t.mock.method(globalThis, 'fetch', async () => Response.json({
    data:[{b64_json:fakePng.toString('base64'), filename:'../unsafe.exe'}],
    usage:{input_tokens:14,output_tokens:52,input_tokens_details:{cached_tokens:2}}
  }));
  const result = await runImage({...image, folder, onEvent:event=>events.push(event)});
  assert.equal(request.mock.callCount(),1);
  const [url,opts] = request.mock.calls[0].arguments;
  assert.equal(url,'https://api.openai.com/v1/images/generations');
  assert.equal(opts.headers.Authorization, 'Bearer ' + key);
  assert.equal(opts.method, 'POST');
  assert.equal(opts.redirect,'error');
  assert.deepEqual(JSON.parse(opts.body),{prompt:image.prompt,model:image.model,n:1,output_format:'png'});
  assert.deepEqual(result.usage,{input:14,output:52,cached:2,searches:0});
  assert.equal(events.length,2);
  const names = await readdir(folder);
  assert.equal(names.length,1);
  assert.match(names[0],/^image-[a-f0-9]{8}\.png$/);
  assert(result.text.includes(names[0]));
  assert.deepEqual(await readFile(join(folder,names[0])),fakePng);
  assert.doesNotMatch(JSON.stringify({result,events}),/fake-key|iVBOR/);
});

test('missing image credentials, unsupported model, invalid prompts and cancellation prevent sending', async t => {
  const request = t.mock.method(globalThis,'fetch',async()=>{throw Error('should not be called')});
  await assert.rejects(runImage({...image, key:''}), /API key/);
  await assert.rejects(runImage({...image, model:'text-model'}), /GPT Image model/);
  await assert.rejects(runImage({...image, prompt:' '}), /Describe/);
  await assert.rejects(runImage({...image, prompt:'x'.repeat(32001)}), /32,000/);
  await assert.rejects(runImage({...image, folder:'../bad'}), /output folder/);
  await assert.rejects(runImage({...image, signal:AbortSignal.abort()}), {name:'AbortError'});
  assert.equal(request.mock.callCount(),0);
});

test('image provider errors are sanitized, bad data is not saved and returned URLs are never fetched', async t => {
  const folder = await workspace(t);
  const replies = [
    new Response('body showing '+key, {status:401}),
    new Response(key, {status:429}),
    Response.json({data:[{url:'https://renderer.invalid/secret'}]}),
    Response.json({data:[{b64_json:fakePng.subarray(0,-6).toString('base64')}]}),
    Response.json({data:[{b64_json:Buffer.from('bad data').toString('base64')}]}),
    new Response('not json')
  ];
  const request=t.mock.method(globalThis,'fetch',async()=>replies.shift());
  for(const pattern of [/401/,/429/,/valid PNG/,/valid PNG/,/valid PNG/,/valid PNG/]){
    await assert.rejects(runImage({...image,folder}),e=>pattern.test(e.message)&&!e.message.includes(key));
  }
  assert.equal(request.mock.callCount(),6);
  assert.deepEqual(await readdir(folder),[]);
});

test('video requests wait for approval and only accept the approved target', async t => {
  const cwd = await workspace(t);
  const request = t.mock.method(globalThis,'fetch',async()=>new Response('https://renderer.invalid/example.mp4'));
  await assert.rejects(invokeVideo({cwd,approve:async action=>{
    assert.equal(action.target,'POST '+tool.url);
    assert.deepEqual(JSON.parse(action.payload),{prompt:'Brief'});
    assert.match(action.notice,/charges/);
    assert(!JSON.stringify(action).includes(key));
    throw Error('Denied');
  }}),/Denied/);
  assert.equal(request.mock.callCount(),0);
  assert.equal(await invokeVideo({cwd}),'https://renderer.invalid/example.mp4');
  assert.equal(request.mock.callCount(),1);
  const [url,opts] = request.mock.calls[0].arguments;
  assert.equal(url,tool.url);
  assert.match(opts.headers.Accept,/video\/mp4/);
  assert.equal(opts.headers.Authorization,'Bearer '+key);
  assert.equal(opts.redirect,'error');
  assert.deepEqual(await readdir(cwd),[]);
});

test('approved local video adapters receive stdin in the step folder with no session credential', async t => {
  const cwd = await workspace(t);
  const adapter = {name:'LocalVideo',type:'exe',file:process.execPath,args:['-e',
    "const fs=require('node:fs');fs.writeFileSync('input.txt',fs.readFileSync(0));console.log('https://renderer.invalid/file.mp4')"
  ]};
  let approved=false;
  const output=await invoke(adapter,'Brief with spaces',{video:true, signal:controller(), secret:key, cwd, approve:async action=>{
    assert.equal(action.payload,'Brief with spaces');
    assert(!JSON.stringify(action).includes(key));
    assert.deepEqual(await readdir(cwd),[]);
    approved=true;
  }});
  assert(approved);
  assert.equal(await readFile(join(cwd,'input.txt'),'utf8'),'Brief with spaces');
  assert.equal(extract(output).links[0].url,'https://renderer.invalid/file.mp4');
});

test('direct MP4 and WebM responses stream to files in the agent folder', async t => {
  const cwd=await workspace(t);
  for (const [type,bytes] of [['mp4',mp4],['webm',webm]]){
    const fixture = new ReadableStream({start(stream){
      stream.enqueue(bytes.subarray(0,2));stream.enqueue(bytes.subarray(2));stream.close();
    }});
    const request=t.mock.method(globalThis,'fetch', async()=>new Response(fixture,{
      headers:{'Content-Type':'video/'+type+'; parameters=xyz', 'Content-Disposition':'attachment; filename="../../unsafe"'}
    }));
    const text=await invokeVideo({cwd});
    const file=(await readdir(cwd)).find(f=>f.endsWith('.'+type));
    assert.match(file, /^video-[a-f0-9]{8}\.(mp4|webm)$/);
    assert(text.includes(file));
    assert.deepEqual(await readFile(join(cwd,file)),bytes);
    request.mock.restore();
  }
  assert.equal((await readdir(cwd)).length,2);
});

test('video tool handles JSON links, redacts credentials, reports pending jobs, and never polls', async t => {
  const cwd=await workspace(t);
  const responses=[
    new Response(String.raw`{"asset":"https:\/\/renderer.invalid\/file.webm?a=1\u0026b=2","echo":"fake-\u006bey-only"}`),
    Response.json({status:'queued',id:'job1'}),
    new Response('https://name:password@renderer.invalid/unsafe.mp4')
  ];
  const request=t.mock.method(globalThis,'fetch',async()=>responses.shift());
  const output=await invokeVideo({cwd});
  assert(!output.includes(key));
  assert.deepEqual(extract(output).links.map(l=>l.url),['https://renderer.invalid/file.webm?a=1&b=2']);
  assert.match(await invokeVideo({cwd}),/No video file or link was returned[\s\S]*job1/);
  assert.match(await invokeVideo({cwd}),/No video file or link was returned/);
  assert.equal(request.mock.callCount(),3);
  assert.deepEqual(await readdir(cwd),[]);
});

test('video rejects invalid media types, invalid headers, overlarge data and interrupted downloads without partial files',async t=>{
  const cwd=await workspace(t);
  const interrupted=new ReadableStream({start(stream){
    stream.enqueue(mp4);
  },pull(stream){stream.error(Error('Interrupted'))}});
  const responses=[
    new Response('other',{headers:{'Content-Type':'application/octet-stream'}}),
    new Response('bad format',{headers:{'Content-Type':'video/mp4'}}),
    new Response(mp4,{headers:{'Content-Type':'video/webm'}}),
    new Response(mp4,{headers:{'Content-Type':'video/mp4','Content-Length':String(256*1024*1024+1)}}),
    new Response('x'.repeat(131073)),
    new Response(interrupted,{headers:{'Content-Type':'video/mp4'}})
  ];
  t.mock.method(globalThis,'fetch',async()=>responses.shift());
  for(const pattern of [/must return/,/MP4 header/,/WebM header/,/256 MiB/,/128 KiB/,/Interrupted/]){
    await assert.rejects(invokeVideo({cwd}),pattern);
    assert.deepEqual(await readdir(cwd),[]);
  }
});
