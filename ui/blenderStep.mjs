import {defaultModel} from './providers.mjs';

export const isBlender=s=>s.blender===true||s.preset==='blender'||s.requires==='Blender';
export const installed=db=>!!db.blender?.verified;

// No executable paths, trust decisions, credentials or capabilities in workflows.
// A Blender step uses a text-only author and must get fresh script approval.
export function blenderFlag(s){
 if(s.blender!==true)return {};
 if(!['api','codex'].includes(s.engine))throw Error('Local Blender needs Codex or an API author.');
 if(s.tools?.length||s.web||s.write||s.config||s.shareFiles)throw Error('Local Blender uses a text-only author. Turn off other tools, web access and Codex permissions.');
 return {blender:true};
}
export function localStep(step,db,author){
 const engine=author||(['api','codex'].includes(step.engine)?step.engine:db.provider?'api':'codex');
 if(!['api','codex'].includes(engine))throw Error('Choose a Blender script author.');
 const keep=step.engine===engine;
 const api=engine==='api';
 const s={...step,blender:true,engine,requires:'Blender',
   tools:[],config:false,web:false,write:false,shareFiles:false,
   model:keep&&step.model?step.model:api?defaultModel(db):'',
   effort:keep?step.effort||'':'',
   maxTokens:keep&&api?step.maxTokens||16384:16384};
 delete s.directApp;
 if(api)s.modelProvider=keep&&step.modelProvider||db.provider||'openai';
 else delete s.modelProvider;
 // Remove only the stock wrapper from 4.1/4.2. Preserve the user's actual brief.
 const prefix='Use the locally available Blender integration for this assignment. If it is unavailable, state what needs to be connected. Do not install software or change the original project.\n\n';
 if(s.instructions.startsWith(prefix))s.instructions=s.instructions.slice(prefix.length);
 if(!keep||s.instructions.includes('{{goal}}'))s.instructions=s.instructions.replace(/\{\{(goal|context|settings)\}\}/g,'').trim();
 return s;
}

