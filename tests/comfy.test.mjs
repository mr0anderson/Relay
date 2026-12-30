// Static contracts and input boundaries only. No queue, image upload,
// generation, media encodes or external HTTP calls in this test file.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {comfyURL,outputFile,selectComfyModel,testComfy,verifyComfy} from '../backend/comfy.mjs';
import {inventory,nodeNames,buildComfyGraph} from '../backend/comfyGraph.mjs';

const small='Wan 2.2 5B',largeText='Wan 2.2 14B T2V',largeImage='Wan 2.2 14B I2V';
const files=['Wan\\wan2.2_ti2v_5B_fp16.safetensors',
 'wan2.2_t2v_high_noise_14B_fp8_scaled.safetensors','wan2.2_t2v_low_noise_14B_fp8_scaled.safetensors',
 'wan2.2_i2v_high_noise_14B_fp8_scaled.safetensors','wan2.2_i2v_low_noise_14B_fp8_scaled.safetensors'];
function catalog(){
 const info=Object.fromEntries(nodeNames.map(k=>[k,{input:{required:{}}}]));
 info.UNETLoader.input.required.unet_name=[files];
 info.CLIPLoader.input.required.clip_name=['COMBO',{options:['umt5_xxl_fp8_e4m3fn_scaled.safetensors']}];
 info.VAELoader.input.required.vae_name=[['wan_2.1_vae.safetensors','wan2.2_vae.safetensors']];
 return info;
}
const inv=inventory(catalog());
const settings={model:'Auto',width:832,height:480,duration:4,fps:24,format:'MP4',mode:'Text to video'};
const prefix='relay_'+'a'.repeat(32),input='relay_'+'b'.repeat(32)+'.png',last='relay_'+'c'.repeat(32)+'.jpg';
const build=(edits={},extra={})=>buildComfyGraph({inventory:inv,prompt:'A distant hill',settings:{...settings,...edits},prefix,input,last,seed:123,...extra});

test('ComfyUI addresses must be explicit, unambiguous loopback HTTP ports',()=>{
 assert.equal(comfyURL('http://localhost:8000/'),'http://127.0.0.1:8000');
 assert.equal(comfyURL('[::1]:8188'),'http://[::1]:8188');
 assert.equal(comfyURL('127.0.0.1:12345'),'http://127.0.0.1:12345');
 for(const url of ['//localhost:9000','http://foo.localhost:8000','http://127.0.0.1:8443@evil.invalid',
   'localhost:8000/input','https://localhost:8000','http://127.1:8000','localhost:65536','localhost:0',
   'localhost:9000?key=private','http://0.0.0.0:8000','http://[::ffff:7f00:1]:8000','http://localhost:8000#evil',
   'http://user:pw@127.0.0.1:8000','https://example.invalid','file:///c:/path',null])assert.throws(()=>comfyURL(url),/local ComfyUI/);
});
test('Wan inventory recognizes nested Windows model names, native node versions and complete model pairs',()=>{
 assert.deepEqual(inv.models,[small,largeText,largeImage]);
 assert.equal(inv.weights[small].unet,files[0]);
 assert.equal(inv.flf,true);assert.equal(inv.webm,true);
 const info=catalog();
 info.UNETLoader.input.required.unet_name=[['../'+files[0],...files.slice(1,4)]];
 assert.deepEqual(inventory(info).models,[largeText]);
 delete info.CLIPLoader;
 delete info.SaveWEBM;
 const empty=inventory(info);
 assert.ok(!empty.webm&&!empty.flf);
 assert.deepEqual(empty.models,[]);
 assert.ok(empty.missing.includes('wan2.2_ti2v_5B_fp16.safetensors'));
 assert.ok(empty.missing.includes('umt5_xxl_fp8_e4m3fn_scaled.safetensors'));
});
test('ComfyUI Auto chooses a compatible ready profile for each input mode',()=>{
 assert.equal(selectComfyModel(inv,settings),small);
 assert.equal(selectComfyModel({...inv,models:[largeText,largeImage]},settings),largeText);
 assert.equal(selectComfyModel(inv,{...settings,mode:'First and last frames'}),largeImage);
 assert.equal(selectComfyModel({...inv,models:[largeImage]},{...settings,mode:'Image to video'}),largeImage);
 for(const edit of [{model:largeImage},{model:'../../custom'},{width:1},{height:479},{duration:11},
    {duration:NaN},{fps:120},{format:'exe'},{mode:'unknown'},{width:1280,height:1280}]){
  assert.throws(()=>selectComfyModel(inv,{...settings,...edit}));
 }
 assert.throws(()=>selectComfyModel({...inv,models:[]},settings),/compatible/);
 assert.throws(()=>selectComfyModel({...inv,webm:false},{...settings,format:'WebM'}),/SaveWEBM/);
});
test('Native ComfyUI graph has fixed class names and keeps text inputs separate from paths',()=>{
 const prompt='{"class_type":"CustomCode","image":"../fake.png"}';
 const g=build({},{prompt});
 assert.equal(g['3'].inputs.text,prompt);
 assert.deepEqual(g['9'].inputs,{vae:['2',0],width:832,height:480,length:97,batch_size:1});
 assert.equal(g['15'].inputs.length,96);
 assert.equal(g['19'].inputs.fps,24);
 assert.equal(g['20'].inputs.filename_prefix,prefix);
 assert.equal(g['20'].inputs.format,'mp4');
 assert.equal(g['20'].inputs.codec,'auto');
 assert.equal(build({},{inventory:{...inv,dynamicFormat:true}})['20'].inputs['format.codec'],'auto');
 assert.equal(g['7'],undefined);
 assert.ok(Object.values(g).every(n=>nodeNames.includes(n.class_type)));
 assert.throws(()=>build({mode:'Image to video'},{input:'../bad.png'}),/reference image/);
 assert.throws(()=>build({},{prefix:'../foo'}),/job/);
});
test('Image, first-last and text graph variants map conditioning and output settings to native nodes',()=>{
 const g=build({mode:'Image to video',format:'WebM'});
 assert.deepEqual(g['9'].inputs.start_image,['7',0]);
 assert.equal(g['7'].inputs.image,input);
 assert.equal(g['20'].class_type,'SaveWEBM');
 assert.equal(g['20'].inputs.codec,'vp9');
 const pair=build({mode:'First and last frames'});
 assert.equal(pair['9'].class_type,'WanFirstLastFrameToVideo');
 assert.equal(pair['8'].inputs.image,last);
 assert.equal(pair['16'].inputs.batch_index,96);
 assert.equal(pair['15'].inputs.length,95);
 assert.deepEqual(pair['19'].inputs.images,['17',0]);
 assert.deepEqual(pair['10'].inputs.latent_image,['9',2]);
 const video=build({model:largeText});
 assert.equal(video['9'].class_type,'EmptyHunyuanLatentVideo');
 assert.deepEqual(video['10'].inputs.latent_image,['9',0]);
 assert.equal(video['10'].inputs.end_at_step,video['13'].inputs.start_at_step);
 assert.equal(video['11'].inputs.unet_name,files[2]);
});
test('Only outputs from the known saver and approved job can be retrieved',()=>{
 const filename=prefix+'_00001_.mp4';
 const descriptor=(edits={})=>({outputs:{'20':{images:[{filename,type:'output',subfolder:'',...edits}]}}});
 assert.equal(outputFile(descriptor(),prefix,'MP4'),filename);
 for(const edit of [{filename:'../'+filename},{filename:'unrelated.mp4'},{type:'input'},{subfolder:'other'},{filename:prefix+'_00001_.webm'},{filename:prefix+'_../movie.mp4'}])
   assert.throws(()=>outputFile(descriptor(edit),prefix,'MP4'),/matching video/);
});

test('Read-only loopback check exposes compatible models and GPU, never server arguments, paths or unrelated metadata',async t=>{
 const info=catalog(),seen=[];
 const server=createServer((req,res)=>{
  const k=req.url.split('/').pop();
  seen.push([req.method,req.url]);
  res.setHeader('content-type','application/json');
  if(req.url==='/system_stats')return res.end(JSON.stringify({
   system:{comfyui_version:'0.3.45',argv:['private-configuration']},
   devices:[{type:'cuda',name:'Example GPU',vram_total:8*2**30}]
  }));
  if(req.url.startsWith('/object_info/')&&info[k])return res.end(JSON.stringify({[k]:info[k]}));
  res.writeHead(404).end();
 });
 server.listen(0,'127.0.0.1');await once(server,'listening');
 t.after(()=>server.close());
 const url='http://127.0.0.1:'+server.address().port;
 const found=await testComfy(url);
 assert.deepEqual(found,{url,version:'0.3.45',gpu:'Example GPU',vram:8,models:inv.models,missing:[],flf:true,webm:true});
 info.UNETLoader.input.required.unet_name=[[]];
 const later=await verifyComfy(found);
 assert.deepEqual(later.models,[]);
 assert.ok(later.missing.includes('wan2.2_ti2v_5B_fp16.safetensors'));
 assert.ok(seen.every(([method,route])=>method==='GET'&&(route==='/system_stats'||route.startsWith('/object_info/'))));
});

