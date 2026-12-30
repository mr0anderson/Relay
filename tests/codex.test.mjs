import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { windowsNpmBinaries, codexStatus, codexLogin, runCodex } from '../backend/codex.mjs';

test('Windows npm lookup includes nested and hoisted native installations and no shell scripts', () => {
  const root = String.raw`C:\Users\User Name\AppData\Roaming\npm`;
  const files = windowsNpmBinaries(root, 'x64');
  assert.ok(files.includes(root + String.raw`\node_modules\@openai\codex\node_modules\@openai\codex-win32-x64\vendor\x86_64-pc-windows-msvc\bin\codex.exe`));
  assert.ok(files.includes(root + String.raw`\node_modules\@openai\codex-win32-x64\vendor\x86_64-pc-windows-msvc\codex\codex.exe`));
  assert.ok(files.every(f => f.endsWith('\\codex.exe')));
  assert.ok(windowsNpmBinaries(root, 'arm64').some(f => f.includes('aarch64-pc-windows-msvc')));
});

// A self-contained, offline CLI double. It will never fall through to a real installation.
const mock = String.raw`
const args = process.argv.slice(2);
const emit = event => process.stdout.write(JSON.stringify(event) + '\r\n');
if (args[0] === '--version') console.log('codex-cli 0.175.0');
else if (args[0] === 'login') console.error('Signed in with ChatGPT [secret from cli]');
else if (args[0] === 'exec') {
  let input = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', chunk => { input += chunk; });
  process.stdin.on('end', () => {
    if (input === 'hang') { setTimeout(()=>{}, 30000); return; }
    if (input === 'auth') {
      console.error('401 Unauthorized [credential]');
      process.exitCode = 1;
      return;
    }
    emit({type:'item.completed', item:{type:'agent_message', text:'draft'}});
    if (input === 'failure') {
      emit({type:'turn.failed', error:{message:'hidden content'}});
      return;
    }
    if (input === 'incomplete') return;
    emit({type:'item.completed',item:{type:'command_execution',command:'sensitive command'}});
    emit({type:'item.completed',item:{type:'web_search',query:'sensitive query'}});
    emit({type:'item.completed',item:{type:'mcp_tool_call',arguments:{value:'sensitive'}}});
    emit({type:'item.completed', item:{type:'agent_message', text:JSON.stringify({
      args, input,
      secrets:[process.env.OPENAI_API_KEY,process.env.CODEX_API_KEY,process.env.SERVICE_TOKEN]
    })}});
    process.stdout.write(JSON.stringify({type:'turn.completed', usage:{input_tokens:154, cached_input_tokens:100, output_tokens:4}}));
  });
} else process.exitCode = 7;
`;

test('offline subprocess integration', { skip: process.platform === 'win32' }, async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'relay-cli-'));
  const bin = path.join(root, 'App Tools');
  const cwd = path.join(root, 'Shared & local');
  const keys = ['PATH','OPENAI_API_KEY','CODEX_API_KEY','SERVICE_TOKEN'];
  const restore = keys.map(k => process.env[k]);
  t.after(async () => {
    keys.forEach((k,i) => { if (restore[i] === undefined) delete process.env[k]; else process.env[k] = restore[i]; });
    await rm(root,{recursive:true,force:true});
  });
  await mkdir(bin);
  await mkdir(cwd);
  process.env.PATH = bin;
  keys.slice(1).forEach(key => { process.env[key] = 'must not propagate'; });
  assert.equal((await codexStatus()).installed, false);
  await writeFile(path.join(bin,'codex'), '#!' + process.execPath + '\n' + mock, {mode:0o700});
  await t.test('probe and login do not send CLI output to the client', async () => {
    const status = await codexStatus();
    assert.deepEqual(status, {installed:true,signedIn:true,version:'0.175.0',detail:'Codex is signed in with ChatGPT.'});
    const result = await codexLogin();
    assert.equal(result.started,true);
    assert.doesNotMatch(JSON.stringify(result),/secret/);
  });
  await t.test('stdin, safe defaults, bounded event summaries and the last answer', async () => {
    const messages = [];
    const prompt = '👋\n" --enable ; $(echo) | Ñ'.repeat(2500);
    const result = await runCodex({cwd,prompt,onEvent:s => messages.push(s)});
    const {args,input,secrets} = JSON.parse(result.text);
    assert.equal(input,prompt);
    assert.deepEqual(secrets, [null,null,null]);
    assert.deepEqual(args,['exec','--json','--ephemeral','--skip-git-repo-check','--cd',cwd,'--sandbox','read-only','-c','web_search="disabled"','--ignore-user-config','-']);
    assert.deepEqual(result.usage,{input:154,output:4,cached:100,searches:1});
    assert.equal(messages.length,3);
    assert.doesNotMatch(messages.join(' '),/sensitive/);
  });
  await t.test('explicit options only', async () => {
    const result = await runCodex({cwd,prompt:'choose',config:true,write:true,web:true,effort:'high',model:'test-model'});
    const {args} = JSON.parse(result.text);
    assert.equal(args.includes('--ignore-user-config'),false);
    assert.equal(args[args.indexOf('--sandbox')+1],'workspace-write');
    assert.equal(args[args.indexOf('--model')+1],'test-model');
    assert.ok(args.includes('model_reasoning_effort="high"'));
    assert.ok(args.includes('web_search="live"'));
    assert.ok(args.includes('sandbox_workspace_write.network_access=false'));
    assert.ok(args.includes('sandbox_workspace_write.writable_roots=[]'));
    assert.doesNotMatch(args.join(' '),/--trust|--approve|--dangerously/);
    const safe = JSON.parse((await runCodex({cwd,prompt:'choose',config:'false',write:'true',web:'true'})).text);
    assert.ok(safe.args.includes('--ignore-user-config'));
    assert.ok(safe.args.includes('read-only'));
    assert.ok(safe.args.includes('web_search="disabled"'));
  });
  await t.test('malformed model IDs, partial runs, failed turns and credentials', async () => {
    await assert.rejects(runCodex({cwd,prompt:'a',model:'--trust'}),/valid Codex model/);
    await assert.rejects(runCodex({cwd,prompt:'a',effort:'high\nother=true'}),/reasoning effort/);
    await assert.rejects(runCodex({cwd,prompt:'auth'}),err=> /Sign in/.test(err.message) && !err.message.includes('credential'));
    for (const prompt of ['incomplete','failure']) {
      await assert.rejects(runCodex({cwd,prompt}),err=> /did not complete/.test(err.message) && !err.message.includes('hidden'));
    }
  });
  await t.test('cancellation while waiting and before starting', async () => {
    const controller = new AbortController();
    const waiting = runCodex({cwd,prompt:'hang',signal:controller.signal});
    setTimeout(() => controller.abort(),120);
    await assert.rejects(waiting,{name:'AbortError'});
    await assert.rejects(runCodex({cwd,prompt:'hang',signal:controller.signal}),{name:'AbortError'});
  });
});
