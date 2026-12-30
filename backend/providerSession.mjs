import {providerIds,providerName,validModelId} from '../ui/providers.mjs';
import {listProviderModels} from './providers.mjs';

const validId=id=>typeof id==='string'&&providerIds.includes(id);
function secretValue(raw){
 if(typeof raw!=='string'||!/^[!-~]{1,4096}$/.test(raw.trim()))throw Error('Provide a valid API key without spaces.');
 return raw.trim();
}
// Selection is represented once as an ID, never as independent checkbox flags.
// Only model IDs and the selected provider can be written to studio.json.
export class ProviderSession{
 #keys=new Map();
 #catalogs=new Map();
 #models=new Map();
 #selected='';
 #serial=0;
 constructor(prefs,envKey){
  if(envKey?.trim())this.#keys.set('openai',envKey.trim());
  this.#selected=validId(prefs?.selected)?prefs.selected:!prefs&&this.#keys.has('openai')?'openai':'';
  for(const id of providerIds){
   const model=prefs?.modelIDs?.[id];
   if(validModelId(model))this.#models.set(id,model);
  }
 }
 get selected(){return this.#selected}
 checkModel(model,extra){
  if(typeof model!=='string'||!model.trim())return;
  const value=model.trim();
  if(/^(?:sk-|AIza)[a-zA-Z0-9_-]{20,}$/.test(value)||
     [...this.#keys.values(),extra].some(key=>key&&(value===key||key.length>=8&&value.includes(key))))
   throw Error('This looks like an API key. Use the private key field and enter a model ID in Model.');
 }
 get model(){return this.#models.get(this.#selected)||''}
 get ready(){return this.#selected==='ollama'||this.#keys.has(this.#selected)}
 status(){
  return {
   provider:this.#selected,api:this.ready,providerModel:this.model,
   models:this.#catalogs.get(this.#selected)||[],
   providers:Object.fromEntries(providerIds.map(id=>[id,{hasKey:this.#keys.has(id),model:this.#models.get(id)||''}]))
  };
 }
 configure(b,save){
  const id=b.provider;
  if(!validId(id))throw Error('Choose a supported provider.');
  if(['clear','active'].some(k=>b[k]!==undefined&&typeof b[k]!=='boolean'))throw Error('Invalid provider selection.');
  if(id==='ollama'&&(b.key!==undefined||b.clear))throw Error('The local Ollama server does not use a key.');
  if(b.clear&&b.key!==undefined)throw Error('Choose whether to clear or set the key.');
  const key=b.key===undefined?undefined:secretValue(b.key);
  let selected=this.#selected;
  if(b.active===true)selected=id;
  if((b.active===false||b.clear)&&selected===id)selected='';
  const models=new Map(this.#models);
  if(b.model!==undefined){
   this.checkModel(b.model,key);
   if(typeof b.model!=='string'||b.model.trim()&&!validModelId(b.model.trim()))throw Error('Enter a valid model ID.');
   if(b.model.trim())models.set(id,b.model.trim());else models.delete(id);
  }
  if(selected!==this.#selected||models.get(id)!==this.#models.get(id)){
   save({selected,modelIDs:Object.fromEntries(models)});
  }
  if(b.clear||key!==undefined){
   this.#catalogs.delete(id);
   if(b.clear)this.#keys.delete(id);else this.#keys.set(id,key);
  }
  this.#models=models;this.#selected=selected;this.#serial++;
  return this.status();
 }
 activeKey(expected){
  if(expected!==undefined&&expected!==this.#selected)throw Error('The selected provider changed. Reload Relay Studio and review the request again.');
  if(!this.#selected)throw Error('Select one provider in Connections and add its API key, or choose Ollama local.');
  if(!this.ready)throw Error('Set the '+providerName(this.#selected)+' API key in Connections.');
  return this.#keys.get(this.#selected);
 }
 async load(expected){
  const key=this.activeKey(expected);
  const stamp=this.#serial;
  const models=await listProviderModels(this.#selected,key,AbortSignal.timeout(45000));
  if(stamp!==this.#serial)throw Error('Connection changed while loading models. Refresh the list.');
  this.#catalogs.set(this.#selected,models);
  return this.status();
 }
}
