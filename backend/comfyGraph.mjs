// Only fixed, native ComfyUI nodes are used. No workflow JSON, custom nodes,
// asset paths, remote services, output prefixes or commands come from the LLM.
// References: docs.comfy.org/tutorials/video/wan/wan2_2 and the Comfy-Org
// workflow_templates for video_wan2_2_5B_ti2v and 14B t2v, i2v and flf2v.
const small='Wan 2.2 5B',largeText='Wan 2.2 14B T2V',largeImage='Wan 2.2 14B I2V';
const modelIds=[small,largeText,largeImage];
const core=['UNETLoader','CLIPLoader','VAELoader','CLIPTextEncode','ModelSamplingSD3','VAEDecode','ImageFromBatch','CreateVideo','SaveVideo'];
const smallNodes=['KSampler','Wan22ImageToVideoLatent','LoadImage'];
const largeNodes=['KSamplerAdvanced','WanImageToVideo','EmptyHunyuanLatentVideo'];
export const nodeNames=[...core,...smallNodes,...largeNodes,'SaveWEBM','WanFirstLastFrameToVideo','ImageBatch'];

const textModel=['umt5_xxl_fp8_e4m3fn_scaled.safetensors','umt5_xxl_fp16.safetensors','umt5_xxl_bf16.safetensors'];
const vae14=['wan_2.1_vae.safetensors','wan2.1_vae.safetensors'];
const unet14=(mode,half)=>['fp8_scaled','fp16','bf16'].map(type=>'wan2.2_'+mode+'_'+half+'_noise_14B_'+type+'.safetensors');
const assets={
 [small]:{unet:['wan2.2_ti2v_5B_fp16.safetensors','wan2.2_ti2v_5B_fp8_scaled.safetensors','wan2.2_ti2v_5B_bf16.safetensors'],
          vae:['wan2.2_vae.safetensors','wan_2.2_vae.safetensors'],clip:textModel},
 [largeText]:{high:unet14('t2v','high'),low:unet14('t2v','low'),vae:vae14,clip:textModel},
 [largeImage]:{high:unet14('i2v','high'),low:unet14('i2v','low'),vae:vae14,clip:textModel}
};
function choices(info,node,name){
 const value=info[node]?.input?.required?.[name];
 const options=Array.isArray(value?.[0])?value[0]:value?.[1]?.options;
 if(!Array.isArray(options))return new Map();
 const list=new Map();
 for(const path of options){
  if(typeof path!=='string'||path.length>512||/[<>:"|?*\x00-\x1f\u202a-\u202e\u2066-\u2069]/u.test(path))continue;
  const parts=path.split(/[\\/]/);
  if(parts.some(part=>!part||/^[. ]|[. ]$/.test(part)))continue;
  const file=parts.at(-1).toLowerCase();
  if(!list.has(file)||parts.length===1)list.set(file,path);
 }
 return list;
}
export function inventory(info){
 const unets=choices(info,'UNETLoader','unet_name');
 const lists={unet:unets,high:unets,low:unets,vae:choices(info,'VAELoader','vae_name'),clip:choices(info,'CLIPLoader','clip_name')};
 const models=[],missing=[],weights={};
 const commonMissing=core.filter(node=>!info[node]);
 for(const id of modelIds){
  const files={};
  const nodes=id===small?smallNodes:id===largeText?['KSamplerAdvanced','EmptyHunyuanLatentVideo']:['KSamplerAdvanced','WanImageToVideo','LoadImage'];
  const absent=[...commonMissing,...nodes.filter(node=>!info[node])].map(node=>'ComfyUI node '+node);
  for(const [key,names] of Object.entries(assets[id])){
   const match=names.map(name=>lists[key].get(name.toLowerCase())).find(Boolean);
   if(match)files[key]=match;
   else absent.push(names[0]);
  }
  if(!absent.length){weights[id]=files;models.push(id)}
  if(id===small)missing.push(...absent);
 }
 // Newer builds use a dynamic format with codec nested under it.
 const format=info.SaveVideo?.input?.required?.format?.[0];
 return {models,missing:models.length?[]:missing,weights,
  dynamicFormat:typeof format==='string'&&format.toLowerCase().includes('dynamic'),
  webm:!!info.SaveWEBM,flf:models.includes(largeImage)&&!!info.WanFirstLastFrameToVideo&&!!info.ImageBatch};
}

export function selectComfyModel(connection,settings){
 const {mode,format,model,width,height,duration,fps}=settings||{};
 const allowed=mode==='Text to video'?[small,largeText]:mode==='Image to video'?[small,largeImage]:mode==='First and last frames'?[largeImage]:[];
 if(!allowed.length)throw Error('Choose a supported ComfyUI generation mode.');
 if(!['MP4','WebM'].includes(format))throw Error('Choose MP4 or WebM for ComfyUI.');
 if(format==='WebM'&&!connection?.webm)throw Error('The SaveWEBM node is missing. Update ComfyUI or select MP4.');
 if(mode==='First and last frames'&&!connection?.flf)throw Error('First and last frames need Wan 2.2 14B I2V and the WanFirstLastFrameToVideo node. Install the models and update ComfyUI.');
 if(![width,height].every(n=>Number.isInteger(n)&&n>=256&&n<=1280&&n%32===0)||width*height>1280*736)
  throw Error('Use a listed ComfyUI resolution such as 832 × 480.');
 if(!Number.isInteger(duration)||duration<1||duration>10||!Number.isInteger(fps)||fps<8||fps>30)
  throw Error('Choose a clip length of 1–10 seconds and a frame rate of 8–30 fps.');
 const ready=allowed.filter(id=>connection?.models?.includes(id));
 if(model&&model!=='Auto'&&!allowed.includes(model))throw Error('Choose a ComfyUI model that supports the selected mode.');
 if(!ready.length)throw Error('No compatible Wan models found. Install the files for '+allowed.join(' or ')+' through ComfyUI templates, then retest the connection.');
 if(model&&model!=='Auto'&&!ready.includes(model))throw Error('The selected model is unavailable. Check your ComfyUI model files and test the connection again.');
 return !model||model==='Auto'?ready[0]:model;
}

const node=(class_type,inputs)=>({class_type,inputs});
const loadModel=unet_name=>node('UNETLoader',{unet_name,weight_dtype:'default'});
const inputName=/^relay_[0-9a-f]{32}\.(?:png|jpg|webp)$/;
export function buildComfyGraph({inventory:inv,prompt,settings,input,last,prefix,seed}){
 const model=selectComfyModel(inv,settings);
 const {duration,fps,width,height,mode,format}=settings;
 const image=mode!=='Text to video',pair=mode==='First and last frames';
 if(typeof prompt!=='string'||!prompt.trim()||prompt.length>128000||/[\0]/.test(prompt))
   throw Error('Use a video prompt of 1–128,000 characters.');
 if(!/^relay_[a-f0-9]{32}$/.test(prefix)||!Number.isSafeInteger(seed)||seed<0)throw Error('Invalid local job data.');
 if(image&&!inputName.test(input)||pair&&!inputName.test(last))throw Error('A reference image was not uploaded correctly.');
 const files=inv.weights[model];
 if(!files)throw Error('Retest your ComfyUI connection.');
 // Wan uses batches of 4n+1 frames. Keep the requested clip duration exact.
 const frames=duration*fps,length=Math.ceil((frames-1)/4)*4+1;
 const shape={width,height,length,batch_size:1};
 const graph={
  '1':node('CLIPLoader',{clip_name:files.clip,type:'wan',device:'default'}),
  '2':node('VAELoader',{vae_name:files.vae}),
  '3':node('CLIPTextEncode',{clip:['1',0],text:prompt}),
  '4':node('CLIPTextEncode',{clip:['1',0],text:'flicker, visual glitches, distorted proportions, unintended duplicates, watermarks, compression artifacts'}),
  '5':loadModel(files.unet||files.high),
  '6':node('ModelSamplingSD3',{model:['5',0],shift:model===small||pair?8:5})
 };
 if(image)graph['7']=node('LoadImage',{image:input});
 if(pair)graph['8']=node('LoadImage',{image:last});
 let samples;
 if(model===small){
  graph['9']=node('Wan22ImageToVideoLatent',{...shape,vae:['2',0],...(image?{start_image:['7',0]}:{})});
  graph['10']=node('KSampler',{model:['6',0],positive:['3',0],negative:['4',0],latent_image:['9',0],
    seed,steps:20,cfg:5,sampler_name:'uni_pc',scheduler:'simple',denoise:1});
  samples=['10',0];
 }else{
  graph['9']=image?node(pair?'WanFirstLastFrameToVideo':'WanImageToVideo',{
     ...shape,positive:['3',0],negative:['4',0],vae:['2',0],start_image:['7',0],...(pair?{end_image:['8',0]}:{})
   }):node('EmptyHunyuanLatentVideo',shape);
  graph['11']=loadModel(files.low);
  graph['12']=node('ModelSamplingSD3',{model:['11',0],shift:pair?8:5});
  const conditioning={positive:image?['9',0]:['3',0],negative:image?['9',1]:['4',0],
    steps:20,cfg:pair?4:3.5,sampler_name:'euler',scheduler:'simple'};
  graph['10']=node('KSamplerAdvanced',{...conditioning,model:['6',0],latent_image:['9',image?2:0],
    noise_seed:seed,add_noise:'enable',start_at_step:0,end_at_step:10,return_with_leftover_noise:'enable'});
  graph['13']=node('KSamplerAdvanced',{...conditioning,model:['12',0],latent_image:['10',0],
    noise_seed:0,add_noise:'disable',start_at_step:10,end_at_step:20,return_with_leftover_noise:'disable'});
  samples=['13',0];
 }
 graph['14']=node('VAEDecode',{samples,vae:['2',0]});
 let images=['14',0];
 if(frames!==length){
  graph['15']=node('ImageFromBatch',{image:['14',0],batch_index:0,length:pair?frames-1:frames});
  images=['15',0];
  if(pair){
   graph['16']=node('ImageFromBatch',{image:['14',0],batch_index:length-1,length:1});
   graph['17']=node('ImageBatch',{image1:['15',0],image2:['16',0]});
   images=['17',0];
  }
 }
 if(format==='WebM')graph['20']=node('SaveWEBM',{images,codec:'vp9',fps,crf:30,filename_prefix:prefix});
 else{
  graph['19']=node('CreateVideo',{images,fps});
  graph['20']=node('SaveVideo',{video:['19',0],filename_prefix:prefix,format:'mp4',
    [inv.dynamicFormat?'format.codec':'codec']:'auto'});
 }
 return graph;
}

