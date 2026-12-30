import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, mkdir, writeFile, rm, symlink, realpath, readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import path from 'node:path';
import {tmpdir} from 'node:os';
import {windowsBlenderRoots, detectBlender, browseBlender, testBlender, verifyBlender, blenderEnv}
  from '../backend/blenderConnection.mjs';

test('Windows roots include Foundation, per-user, Steam and WinGet installations, excluding network roots',()=>{
  const {roots,fixed}=windowsBlenderRoots({
    ProgramFiles:'D:\\Apps','ProgramFiles(x86)':'E:\\Apps (x86)',
    ProgramW6432:'\\\\share\\Apps',LOCALAPPDATA:'C:\\Users\\Zoë\\AppData\\Local'
  });
  assert.ok(roots.includes('D:\\Apps\\Blender Foundation'));
  assert.ok(roots.includes('C:\\Users\\Zoë\\AppData\\Local\\Programs\\Blender Foundation'));
  assert.ok(fixed.includes('E:\\Apps (x86)\\Steam\\steamapps\\common\\Blender\\blender.exe'));
  assert.ok(fixed.includes('C:\\Users\\Zoë\\AppData\\Local\\Microsoft\\WinGet\\Links\\blender.exe'));
  assert.ok(fixed.includes('D:\\SteamLibrary\\steamapps\\common\\Blender\\blender.exe'));
  for(const name of [...roots,...fixed])assert.match(name,/^[a-z]:\\/i);
  const hostile=windowsBlenderRoots({
    ProgramFiles:'C:\\Apps\\..\\malformed',ProgramW6432:'\\\\?\\C:\\malformed',
    'ProgramFiles(x86)':'X:\\malformed:other',LOCALAPPDATA:'relative\\malformed'
  });
  assert.ok(![...hostile.roots,...hostile.fixed].join().includes('malformed'));
});

test('rejects malformed, remote, relative and wrong program paths before probing',async()=>{
  for(const file of [null,undefined,1234,{},'', 'blender.exe','./blender', '../blender', 'C:blender.exe',
    '//remote/share/blender','\\\\server\\share\\blender.exe','\\\\?\\C:\\Apps\\blender.exe',
    'C:\\Apps\\example.cmd','C:\\Apps\\program.exe:blender.exe','C:\\Apps\\blender.exe --version',
    'C:\\Apps\\program.exe\\..\\blender.exe','C:\\dir" & script\\blender.exe',
    '/etc/hosts','/bin/sh','/usr/bin/blender --version','/usr/bin/blender\0']){
    await assert.rejects(testBlender(file),/local/i);
  }
  await assert.rejects(verifyBlender(null),/Local software/);
  await assert.rejects(verifyBlender({file:'blender',version:'4.2.1',fingerprint:'xyz'}),/Local software/);
  if(process.platform!=='win32')await assert.rejects(browseBlender(),/available on Windows/);
});

test('Blender environment includes basic system paths and excludes inherited credentials and Python overrides',t=>{
  for(const key of ['OPENAI_API_KEY','PROXY_KEY','ANTHROPIC_API_KEY','CODEX_HOME','NODE_OPTIONS',
                  'BLENDER_USER_SCRIPTS','BLENDER_SYSTEM_PYTHON','PYTHONHOME','PYTHONPATH','HTTP_PROXY']){
    const prior=process.env[key];
    t.after(()=>{if(prior===undefined)delete process.env[key];else process.env[key]=prior});
    process.env[key]='never-forward-me';
  }
  const env=blenderEnv();
  assert.ok(env.PATH);
  assert.ok(!JSON.stringify(env).includes('never-forward-me'));
  if(process.platform==='win32')assert.match(env.PATH,/System32/);
  else assert.equal(env.PATH,'/usr/bin:/bin');
});

test('discovery never starts candidates, deduplicates entries and orders Blender version folders numerically',
    {skip:process.platform==='win32'},async t=>{
  const dir=await mkdtemp(path.join(tmpdir(),'relay-scan-')),old=process.env.PATH;
  t.after(async()=>{process.env.PATH=old;await rm(dir,{recursive:true,force:true})});
  const names=['Blender 4.9','Blender 4.10','Blender 5.1.1','Blender 5.1.3','Steam Blender'];
  const folders=[];
  for(const name of names){
    const folder=path.join(dir,name);
    folders.push(folder);
    await mkdir(folder);
    await writeFile(path.join(folder,'blender'),'#!'+process.execPath+'\nrequire("node:fs").writeFileSync("started","yes");\n',{mode:0o700});
  }
  const other=path.join(dir,'alias');
  await symlink(folders[0],other);
  process.env.PATH=[...folders,other,folders[0],'.',''].join(':');
  assert.deepEqual(await detectBlender(),[3,2,1,0,4].map(n=>path.join(folders[n],'blender')));
  for(const folder of folders)await assert.rejects(readFile(path.join(folder,'started')),{code:'ENOENT'});
});

test('version check passes just --version, accepts spaces and quotes around a full path and remembers the file identity',
    {skip:process.platform==='win32'},async t=>{
  const root=await mkdtemp(path.join(tmpdir(),"relay 模型 & user's Blender-"));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const file=path.join(root,'blender');
  const write=js=>writeFile(file,'#!'+process.execPath+'\n'+js+'\n',{mode:0o700});
  await write(`
    const fs=require('node:fs');
    if(JSON.stringify(process.argv.slice(2))!=='["--version"]')process.exit(2);
    fs.appendFileSync('starts','x');
    console.log("Blender 4.3.2 LTS\\n  Build info should not leak");
  `);
  const connection=await testBlender('"'+file+'"');
  assert.deepEqual(connection,{
    file:await realpath(file), version:'4.3.2',fingerprint:createHash('sha256').update(await readFile(file)).digest('hex')
  });
  assert.equal(await verifyBlender(connection),connection.file);
  await write('console.log("Blender 4.3.2");');
  await assert.rejects(verifyBlender(connection),/installation changed/);
  assert.equal(await readFile(path.join(root,'starts'),'utf8'),'x');
  await write('console.log("Blender Bridge 4.4.0 credential");');
  await assert.rejects(testBlender(file),e=>/report a Blender version/.test(e.message)&&!e.message.includes('credential'));
  await write('console.error("credential");process.exit(5);');
  await assert.rejects(testBlender(file),e=>/could not start/.test(e.message)&&!e.message.includes('credential'));
  await write('process.stdout.write("x".repeat(300000));');
  await assert.rejects(testBlender(file),/output|start/);
  await rm(file);
  await assert.rejects(verifyBlender(connection),/Could not find/);
  await symlink(process.execPath,file);
  await assert.rejects(testBlender(file),/Could not find/);
});
