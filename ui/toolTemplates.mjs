// A template describes an expected operation. It never grants access or chooses
// a URL, executable, arguments, credentials, or permission to run anything.
import {toolDescriptions} from './toolDescriptions.mjs';
import {builtins} from './catalog.mjs';

export const allToolRoles=custom=>[...builtins,...(custom||[])];

export function toolName(label,tools=[]){
 const base=String(label||'').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase()
   .replace(/[^a-z0-9]+/g,'_').replace(/^_+|_+$/g,'')||'custom_tool';
 const stem=(/^[a-z]/.test(base)?base:'agent_'+base).slice(0,48).replace(/_+$/,'');
 const used=new Set(tools.map(t=>t.name.toLowerCase()));
 let name=stem;
 for(let i=2;used.has(name);i++){
  const suffix='_'+i;
  name=stem.slice(0,48-suffix.length)+suffix;
 }
 return name;
}
export function identifyRole(tool,custom=[]){
 const roles=allToolRoles(custom);
 const exact=roles.find(s=>s.key===tool.templateKey);
 if(exact)return exact;
 // For old connections, only infer a role when its whole name is recognizable.
 const name=String(tool.name||'').toLowerCase().replace(/[-_ ]+/g,'_');
 if(!name)return;
 return roles.find(s=>toolName(s.label)===name||s.key.replaceAll('-','_')===name);
}

export function toolSeed(spec,tools=[]){
 if(!spec)return {templateKey:'',name:'',description:'',type:'POST',param:'input'};
 const {key,label}=spec;
 const name=toolName(label,tools);
 // Custom descriptions use their public purpose only. Never copy a user's
 // actual instructions, names of private files or runtime values to a tool.
 const purpose=(spec.tip||label).trim().replace(/[.?!]+$/,'');
 const description=Object.hasOwn(toolDescriptions,key)?toolDescriptions[key]:
   (purpose+'. Provide only the task and approved inputs needed for this operation. Return the result and flag missing information.').slice(0,1000);
 const type=['blender','unreal','unity','local-app','files'].includes(key)?'exe':key==='search'?'GET':'POST';
 const param=type==='GET'?'q':['video','image','concept','art'].includes(key)?'prompt':'input';
 return {templateKey:key,name,description,type,param};
}

// Changing an agent suggestion should never undo hand-written text or change
// how an already specified destination will receive data.
export function updateDraft(current,previous,next){
 const out={...current,templateKey:next.templateKey};
 for(const k of ['name','description','type','param']){
  if((k==='type'||k==='param')&&current.hasDestination)continue;
  if(current[k]===previous[k]||!current[k]?.trim())out[k]=next[k];
 }
 return out;
}

export function roleGuidance(spec,type){
 if(!spec)return '';
 if(spec.key==='blender')return type==='exe'?
   'Use Local software for blender.exe or choose Codex directly in the agent. This custom connection needs an adapter that reads text from standard input.':
   'Use a service that can control Blender and accepts this input format.';
 if(type==='exe'&&['unity','unreal'].includes(spec.key))return 'Use a command-line adapter for '+spec.requires+' that accepts text input. A desktop shortcut alone cannot process the request.';
 if(spec.key==='video-editor')return 'For ffmpeg.exe use Connections → Local software. This custom connection needs an editor that accepts a text request and returns a finished export.';
 if(spec.engine==='video')return 'For ComfyUI use Connections → Local software. The /prompt endpoint alone returns a queue ID. A custom renderer should return a finished video or download link.';
 if(['bundle','human','budget','revision'].includes(spec.engine))return 'This agent has a built-in action. The template describes an optional supporting tool for a separate step.';
 if(spec.engine==='image')return 'The image preset uses the OpenAI API directly. Use a separate tool step for another service.';
 if(spec.engine==='codex')return 'Codex uses its own integrations. This optional tool can be used in a separate step or by an API agent.';
 if(spec.engine==='text')return 'This agent also works without a custom tool. Select this connection in Tools on an API step to make it available.';
 if(spec.key==='tool')return 'Choose an agent above for a more specific description, or adapt this one to your service.';
 return '';
}

export function toCodexStep(step,spec){
 if(!spec?.category?.startsWith('3D,')||step.engine!=='tool'||step.tools.length)
  throw Error('Choose an unconnected 3D agent first.');
 const app=spec.requires||spec.label;
 return {...step,engine:'codex',model:'gpt-6.3-astra',effort:'high',tools:[],pause:true,
   write:false,config:false,web:false,shareFiles:false,requires:app,
   instructions:'Use the locally available '+app+' integration for this assignment. If it is unavailable, state what needs to be connected. Do not install software or change the original project.\n\n'+step.instructions.replace(/\{\{(goal|context|settings)\}\}/g,'').trim()};
}
