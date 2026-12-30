import {mediaNames,codexNames} from './videoStep.mjs';
// Shared, public metadata only. API credentials live in the local server.
const labels=Object.freeze({
 openai:'OpenAI',anthropic:'Anthropic',google:'Google Gemini',xai:'xAI',
 deepseek:'DeepSeek',mistral:'Mistral AI',openrouter:'OpenRouter','ollama-cloud':'Ollama Cloud',ollama:'Ollama local'
});
export const providerIds=Object.freeze(Object.keys(labels));
export const providerName=id=>Object.hasOwn(labels,id)?labels[id]:'API';
export const isTextAPI=s=>s.engine==='api'||s.engine==='revision';
export const usesProvider=s=>s.when!=='off'&&(isTextAPI(s)||s.engine==='image');
export const defaultModel=db=>db.providerModel?.trim()||(!db.provider||db.provider==='openai'?'gpt-6.2-sol':'');
export const validModelId=s=>typeof s==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9.:_/-]{0,159}$/.test(s);
export function engineLabel(s,db){
 const id=db?.provider||s.modelProvider||'';
 if(s.media)return mediaNames[s.media];
 if(s.directApp)return codexNames[s.directApp]+' · Codex';
 if(s.blender)return 'Blender · '+(s.engine==='codex'?'Codex':providerName(id));
 if(s.engine==='api')return id?providerName(id)+' API':'Selected API';
 if(s.engine==='revision')return id?'Revision · '+providerName(id):'Revision';
}
export function normalizedProvider(s){
 if(!isTextAPI(s))return {};
 const id=s.modelProvider||'openai';
 if(!providerIds.includes(id))throw Error('Choose a supported model provider.');
 return {modelProvider:id};
}
// A switch changes the run, not the original step or its saved model.
export function routedStep(s,db){
 if(!isTextAPI(s)||!db.provider)return s;
 const other=(s.modelProvider||'openai')!==db.provider;
 const model=other?defaultModel(db):s.model?.trim()||defaultModel(db);
 return {...s,model,modelProvider:db.provider,effort:db.provider==='openai'&&!other?s.effort:''};
}
export function routedDesign(w,db){
 return {...w,steps:w.steps.map(s=>routedStep(s,db))};
}
export function providerIssue(s,id){
 if(!usesProvider(s))return '';
 if(!id)return 'Select one API provider in Connections.';
 if(s.engine==='image'&&id!=='openai')return 'Image generation requires OpenAI. Switch providers or disable the image step.';
 if(isTextAPI(s)&&!s.model?.trim())return 'Choose a '+providerName(id)+' model in Connections or Setup.';
 if(s.engine==='api'&&id!=='openai'){
  if(s.web)return 'Built-in web search requires OpenAI. Turn it off in Setup or use a separate search step.';
  if(s.tools?.length)return 'Attached API tools require OpenAI. Clear them in Tools or use a separate connected tool step.';
 }
 return '';
}
