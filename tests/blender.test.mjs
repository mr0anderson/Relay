import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, mkdir, writeFile, rm, symlink, readFile, access} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {blenderPrompt,blenderSettings,runBlender} from '../backend/blender.mjs';
import {testBlender} from '../backend/blenderConnection.mjs';
import {builtins} from '../ui/catalog.mjs';

const settings=blenderSettings();
const script='import bpy\n# Approved source integrity fixture. Contains no scene commands.\n';
const hash=data=>createHash('sha256').update(data).digest('hex');
const posix={skip:process.platform==='win32'?'This process fixture uses a POSIX shebang.':false};

test('Blender settings match the category template and constrain command-line values',()=>{
  const preset=builtins.find(s=>s.key==='blender');
  assert.deepEqual(settings,blenderSettings(preset.fields));
  assert.deepEqual(settings,{taskType:'Build environment',renderer:'Cycles',outputFormat:'BLEND',
    resolution:'1920 × 1080',workingDirectory:'blender'});
  for(const field of preset.fields)for(const value of field.options||[]){
    assert.equal(blenderSettings({[field.key]:value})[field.key],value);
    assert.throws(()=>blenderSettings({[field.key]:'--python-expr'}),/setting/);
  }
  assert.equal(blenderSettings({workingDirectory:'Deliverables\\Set 3\\Scène'}).workingDirectory,'Deliverables/Set 3/Scène');
  const prompt=blenderPrompt(settings,'5.2.0');
  assert.match(prompt,/5\.2\.0/);
  assert.match(prompt,/bpy/);
  assert.match(prompt,/rendering, exporting/);
});

test('Blender adapter rejects unsafe relative paths and unreadable scripts before launching anything',async()=>{
  for(const folder of ['', '.', '..', '.hidden','../file','safe/../../file','..\\file','C:\\desktop',
    'C:test', '/etc', '\\\\host\\path','foo//bar','CON','album/aux.txt','scene.',
    'secret','credentials','auth','NUL','A\\COM².txt','pictures\\shell.exe','blender:stream','a'.repeat(97),
    'folder ', 'a/b/c/d/e/f/g','A\nB', 'build_scene.py', 'test#','\u202eoverride',12]){
    assert.throws(()=>blenderSettings({workingDirectory:folder}),/folder/,String(folder));
  }
  for(const raw of [null,{},' ','a'.repeat(256001),'ab\0cc','a\u202eb','\ud800']){
    await assert.rejects(runBlender({script:raw}),/Python script/);
  }
  await assert.rejects(runBlender({script}),/Test Blender/);
  await assert.rejects(runBlender({script,signal:AbortSignal.abort()}),{name:'AbortError'});
});

// These subprocesses never start Blender or run Python. The fixture records
// the process arguments and supplies only synthetic file headers in a temp dir.
async function fixture(t,body){
  const root=await mkdtemp(path.join(tmpdir(),'relay adapter '));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const file=path.join(root,'blender'),cwd=path.join(root,'run','01');
  const src=[
    '#!'+process.execPath,
    "const fs=require('node:fs'),path=require('node:path'),argv=process.argv.slice(2);",
    "if(argv[0]==='--version'){console.log('Blender 5.2.0');process.exit(0)}",
    "const folder=argv[argv.indexOf('--')+4];",
    "const head=(name,magic)=>fs.writeFileSync(path.join(folder,name),Buffer.concat([Buffer.from(magic),Buffer.alloc(32)]));",
    body
  ].join('\n');
  await writeFile(file,src,{mode:0o700});
  const connection=await testBlender(file);
  return {connection,script,cwd,settings};
}

test('Blender adapter launches only the selected installation with the approved script and clean environment',posix,async t=>{
  const job=await fixture(t,[
    "fs.writeFileSync('arguments.json', JSON.stringify({argv,secret:process.env.OPENAI_API_KEY!==undefined}));",
    "head('scene.blend','BLENDER-v');head('preview.png',[137,80,78,71,13,10,26,10]);",
    "console.log('untrusted status and links');console.log('RELAY_STAGE save');console.log('RELAY_COMPLETE 1');"
  ].join('\n'));
  const events=[];
  const answer=await runBlender({...job,onEvent:message=>events.push(message)});
  assert.match(answer.text,/blender\/scene\.blend\nblender\/preview\.png/);
  assert.doesNotMatch(answer.text,/untrusted/);
  assert.ok(events.includes('Saving scene.blend'));
  assert.ok(events.every(e=>!e.includes('untrusted')));
  const {argv,secret}=JSON.parse(await readFile(path.join(job.cwd,'arguments.json'),'utf8'));
  assert.equal(secret,false);
  assert.deepEqual(argv.slice(0,7),['--background','--factory-startup','--disable-autoexec','--offline-mode','--python-exit-code','17','--python-expr']);
  const i=argv.indexOf('--');
  assert.ok(argv[i+1].endsWith('blender_driver.py'));
  assert.equal(hash(await readFile(argv[i+1])),argv[i+2]);
  assert.equal(argv[i+3],hash(script));
  assert.deepEqual(argv.slice(i+4),['blender','BLEND','Cycles','1920','1080']);
  assert.ok(!argv.join('\n').includes(script));
  assert.equal(await readFile(path.join(job.cwd,'build_scene.py'),'utf8'),script);
  await assert.rejects(runBlender(job),/empty agent folder/);
});

test('a symlink workspace or modified executable cannot be used for a Blender run',posix,async t=>{
  const job=await fixture(t,'process.exit(0)');
  const root=path.dirname(path.dirname(job.cwd)),other=path.join(root,'real');
  await mkdir(other);
  await symlink(other,path.dirname(job.cwd));
  await assert.rejects(runBlender(job),/symbolic links|junctions/);
  await assert.rejects(access(path.join(other,'01')));
  await writeFile(job.connection.file,'different');
  await assert.rejects(runBlender(job),/installation changed/i);
});
test('a reported success cannot promote a missing, invalid or redirected Blender output',posix,async t=>{
  for(const statement of [
    '', "head('preview.png','plain text');",
    "fs.symlinkSync('scene.blend',path.join(folder,'preview.png'));",
    "fs.linkSync(path.join(folder,'scene.blend'),path.join(folder,'preview.png'));"
  ]){
    const job=await fixture(t,"head('scene.blend','BLENDER-v');"+statement+"console.log('RELAY_COMPLETE 1');");
    await assert.rejects(runBlender(job),/usable (preview.png|scene.blend)/);
  }
});

test('Blender script errors expose a useful location without forwarding arbitrary logs',posix,async t=>{
  const job=await fixture(t,[
    "console.log('RELAY_STAGE script');console.log('RELAY_FAILURE AttributeError 21');",
    "console.error('sensitive raw data');process.exitCode=17;"
  ].join('\n'));
  await assert.rejects(runBlender(job),e=>/AttributeError at line 21/.test(e.message)&&!e.message.includes('sensitive'));
});

test('an unfinished Blender subprocess is stopped when the user cancels the workflow',posix,async t=>{
  const job=await fixture(t,"console.log('RELAY_STAGE script');setTimeout(()=>process.exit(1),10000);");
  const controller=new AbortController();
  await assert.rejects(runBlender({...job,signal:controller.signal,onEvent:m=>{
    if(m==='Building the scene')controller.abort();
  }}),{name:'AbortError'});
});
