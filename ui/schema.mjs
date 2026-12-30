import {mediaFlags,mediaSettings} from './videoStep.mjs';
import {blenderFlag} from './blenderStep.mjs';
import {normalizedProvider} from './providers.mjs';
// Canonical workflow format. The same normalizer is used on both sides of the local connection.
export const id=()=>crypto.randomUUID();
export const engines={codex:'Codex',api:'Selected API',human:'Human input',tool:'Connected tool',image:'Generate image',video:'Generate video',budget:'Budget check',bundle:'Bundle files',revision:'Revision loop'};
export const defaultImageModel='gpt-image-2.6-flare';
export const conditions={always:'Always',follow:'If follow-up is requested',ready:'If no follow-up is requested',contains:'If input contains',excludes:'Unless input contains',empty:'If no output was received',present:'If output was received',off:'Disabled'};
export const sources={direct:'Direct parents',all:'All upstream outputs',last:'Last upstream output',pick:'Selected agents',none:'No earlier outputs'};
export const joins={any:'At least one incoming agent completed',all:'Every incoming agent completed',settled:'Wait for all, including skipped'};
export const efforts={'':'Model default',low:'Low',medium:'Medium',high:'High',xhigh:'Extra high'};
export const hints=['gpt-6.3-astra','gpt-6.2-sol','gpt-6-luna','gpt-5.4','gpt-5.4-mini'];
const field=(v,max,def='')=>{if(typeof v!=='string')return def;if(v.length>max)throw Error('A field exceeds '+max.toLocaleString('en-US')+' characters.');return v};
const isUUID=v=>typeof v==='string' && /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(v);
const uuid=v=>isUUID(v)?v:id();
function pick(obj,v){return typeof v==='string' && Object.hasOwn(obj,v)?v:Object.keys(obj)[0]}
function ids(v){return Array.isArray(v)?[...new Set(v.filter(isUUID))].slice(0,100):[]}
function position(value){return Number.isFinite(value)?Math.min(100000,Math.max(0,value)):null}
function parentIds(v){
  if(v===undefined)return [];
  if(!Array.isArray(v)||v.length>80||v.some(x=>!isUUID(x)))throw Error('Each incoming connection needs a valid agent ID.');
  return [...new Set(v)];
}
function text(value,limit,required=false){
  if(value===undefined&&!required)return '';
  if(typeof value!=='string'||value.includes('\0')||required&&!value.trim())throw Error('Check the text in the agent settings.');
  return field(value,limit);
}
function stringList(value,max,limit){
  if(!Array.isArray(value)||value.length>max)throw Error('Use up to '+max+' values in this list.');
  return value.map(v=>text(v,limit,true));
}
function parameters(values=[]){
  if(!Array.isArray(values)||values.length>20)throw Error('Use up to 20 settings per agent.');
  const keys=new Set();
  return values.map(item=>{
    if(typeof item?.key!=='string'||!/^[a-zA-Z][a-zA-Z0-9_-]{0,47}$/.test(item.key)||keys.has(item.key))
      throw Error('Each agent setting needs a unique key beginning with a letter.');
    keys.add(item.key);
    const result={key:item.key,label:text(item.label,80,true),value:text(item.value,2000)};
    if(item.options!==undefined){
      const options=stringList(item.options,30,120);
      if(options.length&&!options.includes(result.value))throw Error('Choose a listed value for '+result.label+'.');
      if(options.length)result.options=options;
    }
    return result;
  });
}
export function normalizeLibrary(value={custom:[],favorites:[],recent:[]}){
  if(!Array.isArray(value?.custom)||value.custom.length>100)throw Error('Save up to 100 custom agents.');
  const known=new Set();
  const custom=value.custom.map(c=>{
    if(typeof c?.key!=='string'||!c.key.startsWith('custom-')||!isUUID(c.key.slice(7))||known.has(c.key))
      throw Error('Each custom agent needs a different ID.');
    known.add(c.key);
    if(typeof c.engine!=='string'||!Object.hasOwn(engines,c.engine))throw Error('Choose an engine for this custom agent.');
    if(c.effort!==undefined&&(typeof c.effort!=='string'||!Object.hasOwn(efforts,c.effort)))throw Error('Choose a supported reasoning level.');
    for(const k of ['pause','web'])if(c[k]!==undefined&&typeof c[k]!=='boolean')throw Error('Check the custom agent options.');
    if(c.tools!==undefined&&(!Array.isArray(c.tools)||ids(c.tools).length!==c.tools.length))throw Error('Check the selected tools.');
    if(c.maxTokens!==undefined&&(!Number.isInteger(c.maxTokens)||c.maxTokens<128||c.maxTokens>128000))throw Error('Use a token limit from 128 to 128,000.');
    const model=text(c.model,160).trim();
    if(['api','revision'].includes(c.engine)&&!model)throw Error('Choose a model for this API agent.');
    if(c.engine==='image'&&!/^gpt-image-[a-zA-Z0-9._-]+$/.test(model))throw Error('Choose a GPT Image model for this agent.');
    if(model&&!/^[a-zA-Z0-9][a-zA-Z0-9.:_/-]*$/.test(model))throw Error('Choose a valid model ID.');
    return {...blenderFlag(c),...mediaFlags(c),...normalizedProvider(c),key:c.key,label:text(c.label,100,true).trim(),tip:text(c.tip,500),engine:c.engine,
      model,effort:c.effort??'',web:c.web===true,pause:c.pause===true,requires:text(c.requires,100),
      instructions:text(c.instructions,64000,true),fields:parameters(c.fields),tools:ids(c.tools),
      maxTokens:c.maxTokens??4096,category:'Custom',keywords:c.keywords===undefined?[]:stringList(c.keywords,30,120),icon:'human'};
  });
  const clean=(list,max)=>{
    const result=stringList(list,max,80);
    if(new Set(result).size!==result.length||result.some(k=>!/^[a-zA-Z0-9][a-zA-Z0-9_-]*$/.test(k)||
      k.startsWith('custom-')&&!known.has(k)))throw Error('Check the saved agent IDs.');
    return result;
  };
  return {custom,favorites:clean(value.favorites,1000),recent:clean(value.recent,100)};
}
export function normalizeStep(s={},i=0,importing=false){
  if(!s||typeof s!=='object'||Array.isArray(s))throw Error('Invalid agent configuration.');
  // Preserve the explicit Codex route of older Blender presets. Locations still require run-time approval.
  if(s.preset==='blender'&&!s.blender&&!s.directApp&&s.engine==='codex'&&s.requires==='Blender'&&!s.tools?.length&&!s.shareFiles)
    s={...s,directApp:'blender'};
  return {...blenderFlag(s),...mediaFlags(s),...normalizedProvider(s),id:uuid(s.id),name:field(s.name,100,'Agent '+(i+1)),engine:pick(engines,s.engine),
    preset:text(s.preset,80),requires:text(s.requires,100),fields:parameters(s.fields),
    instructions:field(s.instructions,64000),model:field(s.model,160,s.engine==='image'?defaultImageModel:''),effort:pick(efforts,s.effort),
    when:pick(conditions,s.when),match:field(s.match,512),source:pick(sources,s.source),inputs:ids(s.inputs),
    parents:parentIds(s.parents),join:pick(joins,s.join),x:position(s.x),y:position(s.y),
    web:s.web===true,pause:s.pause===true,
    write:!importing&&s.write===true,config:!importing&&s.config===true,shareFiles:!importing&&s.shareFiles===true,
    tools:importing?[]:ids(s.tools),maxTokens:Number.isInteger(s.maxTokens)?s.maxTokens:4096};
}

// Stable topological ordering. Select the earliest ready agent in design order,
// preserving the original objects and leaving the editor's array untouched.
export function ordered(steps){
  if(!Array.isArray(steps)||!steps.length||steps.length>80)throw Error('Use 1 to 80 agents per workflow.');
  const known=new Set();
  for(const s of steps){
    if(!isUUID(s?.id))throw Error('Every agent needs a valid ID.');
    if(known.has(s.id))throw Error('Each agent needs a different ID.');
    known.add(s.id);
  }
  for(const s of steps){
    for(const parent of parentIds(s.parents)){
      if(parent===s.id)throw Error('An agent cannot connect to itself.');
      if(!known.has(parent))throw Error('A connection refers to a missing agent.');
    }
  }
  const done=new Set(),out=[];
  while(out.length<steps.length){
    const next=steps.find(s=>!done.has(s.id)&&(s.parents??[]).every(p=>done.has(p)));
    if(!next)throw Error('These connections form a cycle. Remove a connection to continue.');
    done.add(next.id);
    out.push(next);
  }
  return out;
}

export function workflow(w={},importing=false){
  if(!w||typeof w!=='object'||Array.isArray(w)||
    (importing&&(!Array.isArray(w.steps)||![1,2].includes(w.format)))||
    (w.format!==undefined&&![1,2].includes(w.format)))throw Error('Choose a Relay Studio workflow JSON file.');
  if(w.steps!==undefined&&(!Array.isArray(w.steps)||w.steps.length>80))throw Error('Use up to 80 agents per workflow.');
  const raw=w.steps?.length?w.steps:[normalizeStep()];
  const legacy=w.format===1||(w.format===undefined&&w.steps?.length&&!raw.some(s=>s?.parents!==undefined));
  // Legacy parallel groups had a barrier between every pair of groups. A
  // settled join and all earlier outputs preserve this even after a skipped group.
  let previous=[],current=[];
  const normalized=raw.map((s,i)=>{
    if(!s||typeof s!=='object'||Array.isArray(s))throw Error('Invalid agent configuration.');
    if(!legacy){
      if(!isUUID(s.id))throw Error('Every agent needs a valid ID.');
      // Unknown routing values could turn a restricted or disabled agent into
      // an unconditional one. Defaults apply to omitted values only.
      for(const [key,choices] of [['join',joins],['source',sources],['when',conditions],['engine',engines]]){
        if(s[key]!==undefined&&(typeof s[key]!=='string'||!Object.hasOwn(choices,s[key])))throw Error('Agent '+(i+1)+' has an invalid '+key+' setting.');
      }
      return normalizeStep(s,i,importing);
    }
    if(i>0&&s.parallel!==true){previous=current;current=[]}
    const source=Object.hasOwn(sources,s.source)&&s.source!=='direct'?s.source:'all';
    const node=normalizeStep({...s,parents:previous,join:'settled',source},i,importing);
    current.push(node.id);
    return node;
  });
  return {format:2,id:importing?id():uuid(w.id),title:field(w.title,100,'Untitled workflow'),goal:field(w.goal,32000),steps:ordered(normalized)};
}

// Layers are for layout only. The runner schedules each branch independently.
export function groups(w){
  const indices=new Map(w.steps.map((s,i)=>[s.id,i]));
  const levels=new Map(),out=[];
  for(const s of ordered(w.steps)){
    const level=(s.parents??[]).reduce((n,p)=>Math.max(n,1+levels.get(p)),0);
    levels.set(s.id,level);
    (out[level]??=[]).push(indices.get(s.id));
  }
  return out;
}

export function available(w,index){
  if(!w.steps[index])return [];
  const sorted=ordered(w.steps);
  const ancestors=new Set(w.steps[index].parents??[]);
  for(let i=sorted.length-1;i>=0;i--){
    const s=sorted[i];
    if(ancestors.has(s.id))for(const p of s.parents??[])ancestors.add(p);
  }
  return sorted.filter(s=>ancestors.has(s.id));
}

export function validate(w,tools=[]){
  if(!w.goal.trim())throw Error('Enter a workflow goal.');
  ordered(w.steps);
  if(!w.steps.some(s=>s.when!=='off'))throw Error('Enable an agent to start.');
  for(const [i,s] of w.steps.entries()){
    const name='Agent '+(i+1);
    if(!Object.hasOwn(joins,s.join)||!Object.hasOwn(sources,s.source)||!Object.hasOwn(conditions,s.when))throw Error(name+' has invalid routing settings.');
    if(s.when==='off')continue;
    if(!s.name.trim())throw Error(name+' needs a name.');
    if(!s.instructions.trim())throw Error(name+' needs instructions.');
    if(s.requires==='MCP'&&(s.engine!=='codex'||!s.config))throw Error(name+' needs Codex with local configuration enabled for MCP.');
    if(['codex','api','image','revision'].includes(s.engine)){
      if(s.engine!=='codex'&&!s.model.trim())throw Error(name+' needs a model ID.');
      if(s.model&&!/^[a-zA-Z0-9][a-zA-Z0-9.:_/-]*$/.test(s.model.trim()))throw Error(name+' needs a valid model ID.');
      if(s.engine==='image'&&!/^gpt-image-[a-zA-Z0-9._-]+$/.test(s.model.trim()))throw Error(name+' needs a GPT Image model ID.');
      if(['api','revision'].includes(s.engine)&&(s.maxTokens<128||s.maxTokens>128000))throw Error(name+' needs an output limit between 128 and 128,000 tokens.');
    }
    const settings=new Map(parameters(s.fields).map(f=>[f.key,f.value]));
    if(['revision','bundle'].includes(s.engine)&&(!s.parents.length||s.source==='none'))throw Error(name+' needs an incoming connection and an earlier output.');
    if(s.engine==='revision'&&!['1','2','3'].includes(settings.get('passes')??'1'))throw Error(name+' needs 1, 2 or 3 revision passes.');
    if(s.engine==='bundle'){
      const file=settings.get('filename')??'deliverables.zip';
      if(!/^[\p{L}\d _-][\p{L}\d ._-]{0,99}\.zip$/iu.test(file)||file!==file.trim()||/^(?:con|nul|prn|aux|com\d|lpt\d)\s*\./i.test(file))
        throw Error(name+' needs a simple ZIP filename such as deliverables.zip.');
      if(!['Yes','No'].includes(settings.get('includeText')??'Yes'))throw Error(name+' needs a Yes or No setting for text outputs.');
    }
    if(s.engine==='budget'){
      const limits=['tokenLimit','usdLimit','inputRate','outputRate'].map((k,i)=>settings.get(k)??['50000','5','0','0'][i]);
      if(limits.some(v=>!/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(v.trim())||!Number.isFinite(Number(v)))||
        !Number.isSafeInteger(Number(limits[0]))||!(Number(limits[0])||Number(limits[1])))
        throw Error(name+' needs nonnegative rates and at least one positive limit. Use a whole number for tokens.');
    }
    if(s.source==='pick'){
      const ancestors=new Set(available(w,i).map(a=>a.id));
      if(!s.inputs.length||s.inputs.some(x=>!ancestors.has(x)))throw Error(name+' must select inputs from its upstream agents. Check its handoff settings.');
    }
    if(['contains','excludes'].includes(s.when)&&!s.match.trim())throw Error(name+' needs text for its condition.');
    if(s.engine==='tool'&&s.tools.length!==1)throw Error(name+' needs one connected tool.');
    if(s.media){mediaFlags(s);mediaSettings(s)}
    if(s.engine==='video'&&!s.media&&s.tools.length!==1)throw Error(name+' needs one video tool. Select a connected video API or local program.');
    if(['api','tool','video'].includes(s.engine)&&s.tools.some(x=>!tools.some(t=>t.id===x)))throw Error(name+' has a missing tool. Reconnect it or clear the selection.');
    if(s.shareFiles){
      if(!['tool','video'].includes(s.engine)||s.tools.length!==1||tools.find(t=>t.id===s.tools[0])?.type!=='exe')
        throw Error(name+' can share file paths only with a connected local Windows application.');
      if(!s.parents.length||s.source==='none')throw Error(name+' needs incoming agents to share files. Connect a source or turn off file sharing.');
    }
  }
}
