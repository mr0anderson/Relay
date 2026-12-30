import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {tmpdir} from 'node:os';
import {mkdtemp,rm,writeFile,mkdir,readFile,symlink} from 'node:fs/promises';
import {windowsFFmpegRoots} from '../backend/ffmpegConnection.mjs';
import {browseFFmpeg,detectFFmpeg,testFFmpeg,verifyFFmpeg,ffmpegSettings,selectFFmpegFiles,assemblyPlan,runFFmpeg} from '../backend/ffmpeg.mjs';
import {mediaFields} from '../ui/videoStep.mjs';

// Configuration and argument tests only. No FFmpeg media processing, sample
// media or model calls. Discovery and metadata test programs are isolated.
test('Windows FFmpeg discovery includes per-user and machine locations without accepting non-local roots',()=>{
  const {fixed,roots}=windowsFFmpegRoots({
    ProgramFiles:'D:\\My Apps',LOCALAPPDATA:'D:\\Users\\Zoë\\AppData\\Local',
    USERPROFILE:'D:\\Users\\Zoë',ProgramW6432:'\\\\share\\X','ProgramFiles(x86)':'E:\\Apps (x86)'
  });
  assert.ok(fixed.includes('C:\\ffmpeg\\bin\\ffmpeg.exe'));
  assert.ok(fixed.includes('D:\\My Apps\\ffmpeg\\bin\\ffmpeg.exe'));
  assert.ok(fixed.includes('D:\\Users\\Zoë\\scoop\\apps\\ffmpeg\\current\\bin\\ffmpeg.exe'));
  assert.ok(fixed.includes('D:\\Users\\Zoë\\AppData\\Local\\Microsoft\\WinGet\\Links\\ffmpeg.exe'));
  assert.ok(roots.includes('D:\\Users\\Zoë\\AppData\\Local\\Microsoft\\WinGet\\Packages'));
  assert.ok(roots.includes('D:\\Users\\Zoë\\Desktop'));
  for(const name of [...roots,...fixed])assert.match(name,/^[a-z]:\\/i);
});
test('FFmpeg rejects wrong executables, URLs, network paths and absent trust decisions',async()=>{
  for(const file of [null,'','ffmpeg.exe','./ffmpeg','//share/bin/ffmpeg','\\\\server\\media\\ffmpeg.exe',
     'C:\\Users\\..\\ffmpeg.exe','C:\\path\\other.exe:ffmpeg.exe','C:\\path\\ffmpeg.exe -version','/usr/bin/ffprobe',
     '/usr/bin/../ffmpeg','https://server/ffmpeg','file:///usr/bin/ffmpeg','/missing/ffmpeg\0']){
    await assert.rejects(testFFmpeg(file),/local/i);
  }
  await assert.rejects(verifyFFmpeg({file:'/tmp/ffmpeg',version:'fake'}),/Test FFmpeg/);
  if(process.platform!=='win32')await assert.rejects(browseFFmpeg(),/available on Windows/);
  await assert.rejects(runFFmpeg({signal:AbortSignal.abort()}),{name:'AbortError'});
});
test('FFmpeg checks both program identities and encoders. Discovery and verification never run a program',
 {skip:process.platform==='win32'},async t=>{
  const dir=await mkdtemp(path.join(tmpdir(),'relay & ffmpeg ')),old=process.env.PATH;
  const prev=process.env.OPENAI_API_KEY;
  t.after(async()=>{
    process.env.PATH=old;
    if(prev===undefined)delete process.env.OPENAI_API_KEY;else process.env.OPENAI_API_KEY=prev;
    await rm(dir,{recursive:true,force:true});
  });
  const a=path.join(dir,'A'),b=path.join(dir,'B'),alias=path.join(dir,'alias');
  await mkdir(a);await mkdir(b);await symlink(a,alias);
  process.env.PATH=[a,b,alias].join(path.delimiter);
  process.env.OPENAI_API_KEY='sensitive';
  const program=(name,text)=>writeFile(path.join(a,name),'#!'+process.execPath+'\n'+`
    const fs=require('node:fs');
    if(process.env.OPENAI_API_KEY||process.argv.length!==4||process.argv[2]!=='-hide_banner')process.exit(2);
    fs.appendFileSync('starts','x');
    if(process.argv[3]==='-version')console.log('${name} version 7.1.1-windows-64');
    else if(process.argv[3]==='-encoders')console.log(${JSON.stringify(text)});
    else process.exit(3);
  `,{mode:0o700});
  const base=' V....D libx264   H264\n A....D aac   AAC';
  await program('ffmpeg',base+'\n V....D libvpx-vp9 VP9\n A..... libopus Opus');
  await program('ffprobe','');
  await writeFile(path.join(b,'ffmpeg'),'incomplete',{mode:0o700});
  assert.deepEqual(await detectFFmpeg(),[path.join(a,'ffmpeg')]);
  const starts=path.join(a,'starts');
  await assert.rejects(readFile(starts),{code:'ENOENT'});
  const connection=await testFFmpeg('"'+path.join(alias,'ffmpeg')+'"');
  assert.equal(connection.version,'7.1.1-windows-64');
  assert.equal(connection.encoder,'libx264');
  assert.equal(connection.webm,true);
  assert.equal(await verifyFFmpeg(connection),path.join(a,'ffmpeg'));
  assert.equal(await readFile(starts,'utf8'),'xxx');
  await program('ffprobe','different');
  await assert.rejects(verifyFFmpeg(connection),/installation changed/);
  assert.equal(await readFile(starts,'utf8'),'xxx');
  await program('ffmpeg',base);
  assert.equal((await testFFmpeg(connection.file)).webm,false);
  await program('ffmpeg',' V....D libx264rgb H264\n A....D aac AAC');
  await assert.rejects(testFFmpeg(connection.file),/libx264/);
});
test('FFmpeg fields round-trip all advertised editor choices and reject command text',()=>{
  assert.deepEqual(ffmpegSettings(),ffmpegSettings(mediaFields('ffmpeg')));
  assert.equal(ffmpegSettings({fade:'0,5'}).fade,'0.5');
  for(const f of mediaFields('ffmpeg')){
    for(const value of f.options||[])assert.equal(ffmpegSettings({[f.key]:value})[f.key],value);
    for(const value of ['1;movie=other','-i input','http://x','1\n0',{},[]])
      assert.throws(()=>ffmpegSettings({[f.key]:value}));
  }
  for(const candidate of [{duration:-1},{duration:7201},{fps:0},{fade:'0'},{fade:6},
     {resolution:'9999x9999'},{resolution:'1921 × 1080'},{format:'mov;cmd'}])assert.throws(()=>ffmpegSettings(candidate));
});
test('Only incoming local files are eligible, and extra audio requires an explicit selection',()=>{
  const files=['04/studio/speech.wav','03/clip.WEBM','02/other.mp3','03/thumb.png','01/lamp.mp4'].map(path=>({path}));
  assert.deepEqual(selectFFmpegFiles(files),{clips:[files[1],files[4]],audio:null});
  assert.deepEqual(selectFFmpegFiles(files,{audio:'Mix first audio file'}),{clips:[files[1],files[4]],audio:files[0]});
  assert.throws(()=>selectFFmpegFiles([files[1]],{audio:'Use first audio file'}),/audio file/);
  for(const path of ['01/../../elsewhere.mp4','00/a.mp4','01/secret.mp4','C:\\a.mp4','01/test.m3u8','https://example.com/a.mp4'])
    assert.throws(()=>selectFFmpegFiles([{path}]));
});
const meta={ext:'mp4',video:0,seconds:6,width:1920,height:1080,sound:true};
const filters=plan=>plan.args[plan.args.indexOf('-filter_complex')+1];
test('Cut and crossfade argument plans resample, pad and align incoming audio and video',()=>{
  const clips=[meta,{...meta,sound:false,ext:'webm'},{...meta,video:1}];
  const cut=assemblyPlan({clips});
  assert.equal(cut.seconds,18);
  assert.match(filters(cut),/concat=n=3:v=1:a=1/);
  assert.match(filters(cut),/anullsrc=/);
  assert.equal(cut.name,'assembly.mp4');
  assert.equal(cut.args.filter(x=>x==='-protocol_whitelist').length,3);
  assert.ok(cut.args.includes('matroska')&&cut.args.includes('mov')&&cut.args.includes('-nostdin'));
  const cross=assemblyPlan({clips,settings:{transition:'Crossfade',fade:'0.5',audio:'Mix first audio file',format:'WebM'},audio:{ext:'wav'}});
  assert.equal(cross.seconds,17);
  assert.match(filters(cross),/xfade=transition=fade:duration=0.5:offset=5.5/);
  assert.match(filters(cross),/xfade=transition=fade:duration=0.5:offset=11\[/);
  assert.match(filters(cross),/acrossfade=d=0.5/);
  assert.match(filters(cross),/amix=inputs=2/);
  assert.equal(cross.name,'assembly.webm');
  assert.ok(cross.args.includes('libopus')&&cross.args.includes('libvpx-vp9'));
  assert.throws(()=>assemblyPlan({clips,settings:{transition:'Crossfade',fade:4}}),/too long/);
});
test('Single clip supports portrait orientation, duration caps, muted and external tracks',()=>{
  const clips=[{...meta,rotate:true}];
  const silent=assemblyPlan({clips,settings:{audio:'Mute',duration:2.5,format:'MOV'}});
  assert.equal(silent.width,1080);
  assert.equal(silent.height,1920);
  assert.equal(silent.seconds,2.5);
  assert.equal(silent.name,'assembly.mov');
  assert.ok(silent.args.includes('-an'));
  assert.doesNotMatch(filters(silent),/xfade|concat|aformat/);
  const external=assemblyPlan({clips,audio:{ext:'mp3'},settings:{audio:'Use first audio file',resolution:'1080 × 1080'}});
  assert.match(filters(external),/pad=1080:1080/);
  assert.match(filters(external),/\[1:a:0\]/);
  assert.doesNotMatch(filters(external),/\[0:a:0\]/);
  assert.equal(external.withAudio,true);
});
