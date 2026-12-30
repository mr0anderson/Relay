import {engineLabel} from './providers.mjs';
import {engines,efforts} from './schema.mjs';
import {layout,wire,W,H} from './layout.mjs';
export {createGraph};

// The library and graph are rebuilt independently. Delegate once per app so
// search results, saved agents and newly opened workflows all behave alike.
// Put only a one-use marker on the native clipboard. The preset key and target
// never come from dropped text, a file, an external tab or another window.
export function bindPresetDrops({begin,describe,apply,report}){
 const type='application/x-relay-studio-agent';
 let active=null;
 function reset(){
  if(!active)return;
  active.source.classList.remove('dragSource');
  active.root.classList.remove('draggingPreset');
  active.highlight?.classList.remove('presetTarget');
  active.hint.remove();
  active=null;
 }
 function underline(el){
  if(active.highlight===el)return;
  active.highlight?.classList.remove('presetTarget');
  el?.classList.add('presetTarget');
  active.highlight=el;
 }
 function target(e){
  const tile=e.target.closest('.tile[data-node]');
  const link=e.target.closest('.edge[data-from][data-to]');
  if(tile)return {el:tile,node:tile.dataset.node};
  if(link)return {el:link,from:link.dataset.from,to:link.dataset.to};
  return {el:active.viewport};
 }
 document.addEventListener('dragstart',e=>{
  if(!e.isTrusted||!e.dataTransfer)return;
  reset();
  const source=e.target.closest('#agentGroups button[data-act="preset"][draggable=true]');
  const root=document.querySelector('.graphPane'),viewport=root?.querySelector('.viewport');
  if(!source||!viewport||source.disabled)return;
  const item=begin(source.dataset.key);
  if(!item){e.preventDefault();return}
  const token=crypto.randomUUID();
  e.dataTransfer.effectAllowed='copy';
  e.dataTransfer.setData(type,token);
  const hint=document.createElement('span');
  hint.className='presetDropHint';
  hint.textContent='Drop on an agent, a link or the canvas';
  root.querySelector('.canvasFoot').append(hint);
  active={root,viewport,hint,item,source,token};
  source.classList.add('dragSource');
  root.classList.add('draggingPreset');
 });
 document.addEventListener('dragover',e=>{
  if(!active||!e.isTrusted||!e.dataTransfer?.types.includes(type))return;
  if(!active.viewport.contains(e.target)){
   underline(null);
   active.hint.textContent='Drop on an agent, a link or the canvas';
   return;
  }
  e.preventDefault();
  e.dataTransfer.dropEffect='copy';
  const hit=target(e);
  if(active.highlight!==hit.el){
   underline(hit.el);
   active.hint.textContent=describe(active.item,hit);
  }
 });
 document.addEventListener('drop',e=>{
  // Ignore unrelated files, URLs and text without navigating away.
  if(e.target.closest('.graphPane .viewport'))e.preventDefault();
  if(!active||!e.isTrusted)return;
  const {viewport,item,source,token}=active;
  const allowed=source.isConnected&&viewport.contains(e.target)&&e.dataTransfer?.getData(type)===token;
  const hit=allowed&&target(e);
  reset();
  if(allowed)try{apply(item,hit)}catch(error){report(error)}
 });
 document.addEventListener('dragend',reset);
 window.addEventListener('blur',reset);
}

// This module keeps camera and pointer state separate from workflow data.
const svgNS='http://www.w3.org/2000/svg';
const clamp=(v,min,max)=>Math.min(max,Math.max(min,v));
const number=x=>String(x).padStart(2,'0');
const kinds={api:'globe',codex:'code',human:'human',tool:'connections',image:'image',video:'video',budget:'analyse',bundle:'folder',revision:'refresh'};
const pretty={follow:'Follow-up requested',ready:'No follow-up',contains:'Contains',excludes:'Excludes',off:'Disabled',present:'Has input',empty:'No input'};
function condition(s){
 const label=pretty[s.when];if(!label)return '';
 return ['contains','excludes'].includes(s.when)?label+' “'+(s.match||'…')+'”':label;
}
function createGraph(root,{esc,icon,roleIcon=()=>'',mediaState=()=>'',toolName=()=>'',onSelect,onLink,onEdge,onMove,notify}){
 const outer=root.querySelector('.viewport'),world=outer.querySelector('.world');
 const edges=world.querySelector('svg.wires'),tiles=world.querySelector('.tiles');
 const indicator=root.querySelector('.zoom'),mode=root.querySelector('.linkmode');
 const plus=root.querySelector('[data-act=linkMode]');
 let steps=[],byId=new Map(),positions=new Map(),selected,linkFrom=null,drag=null,ghost=null,target=null;
 let camera={x:0,y:0,k:1},auto=true,ignoreClick=false,dying=false,queued=0;
 const rect=()=>outer.getBoundingClientRect();
 function client(x,y){const box=rect();return {x:(x-box.left-camera.x)/camera.k,y:(y-box.top-camera.y)/camera.k}}
 function transform(){
  world.style.transform=`translate(${camera.x}px,${camera.y}px) scale(${camera.k})`;
  // At overview scales the task name takes priority over model metadata.
  outer.classList.toggle('overview',camera.k<.82);
  outer.classList.toggle('smallCards',camera.k<.64);
  const d=clamp(18*camera.k,14,26);
  outer.style.backgroundSize=`${d}px ${d}px`;
  outer.style.backgroundPosition=`${camera.x}px ${camera.y}px`;
  indicator.textContent=Math.round(camera.k*100)+'%';
 }
 function fit(){
  auto=true;
  const points=[...positions.values()];if(!points.length)return;
  const minX=Math.min(...points.map(p=>p.x)),minY=Math.min(...points.map(p=>p.y));
  const maxX=Math.max(...points.map(p=>p.x))+W,maxY=Math.max(...points.map(p=>p.y))+H;
  const w=outer.clientWidth,h=outer.clientHeight;
  const k=clamp(Math.min((w-94)/(maxX-minX),(h-20)/(maxY-minY+(steps.some(s=>s.when!=='always')?30:0))),.1,1);
  camera={x:(w-k*(maxX+minX))/2,y:(h-k*(maxY+minY+(steps.some(s=>s.when!=='always')?26:0)))/2,k};
  transform();
 }
 function reveal(id){
  const pos=positions.get(id);if(!pos)return;
  const k=camera.k,w=outer.clientWidth,h=outer.clientHeight;
  const x=pos.x*k+camera.x,y=pos.y*k+camera.y;
  if(x<28||x+W*k>w-28)camera.x=w/2-(pos.x+W/2)*k;
  if(y<16||y+H*k>h-16)camera.y=h/2-(pos.y+H/2)*k;
  transform();
 }
 function zoom(mult,x=outer.clientWidth/2,y=outer.clientHeight/2){
  auto=false;
  const k=clamp(camera.k*mult,.1,2),ratio=k/camera.k;
  camera={x:x+(camera.x-x)*ratio,y:y+(camera.y-y)*ratio,k};
  transform();
 }
 function drawPaths(){
  const output=[];
  for(const s of steps)for(const parent of s.parents){
   const start=positions.get(parent),end=positions.get(s.id);
   if(!start||!end)continue;
   const hot=parent===selected||s.id===selected;
   const d=wire(start,end,positions);
   const desc='Edit connection from '+byId.get(parent).name+' to '+s.name;
   output.push(`<g data-from="${parent}" data-to="${s.id}" class="edge ${hot?'hot':''} ${s.when!=='always'?'conditional':''}"><title>${esc(desc)}</title><path d="${d}" class="edge-line" marker-end="url(#${hot?'selectedArrow':'normalArrow'})"/><path d="${d}" class="edge-hit"/></g>`);
  }
  edges.querySelector('.paths').innerHTML=output.join('');
 }
 function position(el,pos){el.style.left=pos.x+'px';el.style.top=pos.y+'px'}
 function drawCards(){
  tiles.innerHTML=steps.map((s,i)=>{
   const issue=s.media?mediaState(s):'';
   const needsTool=s.when!=='off'&&(s.media?!!issue:['tool','video'].includes(s.engine)&&!toolName(s.tools[0]));
   const value=k=>s.fields?.find(f=>f.key===k)?.value;
   const mediaInfo=s.media==='inputs'?'Choose files in Runs':s.media==='ffmpeg'?[value('transition'),value('format')].filter(Boolean).join(' · '):
     [value('duration')&&value('duration')+'s',value('aspect'),value('format')].filter(Boolean).join(' · ');
   const current=selected===s.id,ai=['codex','api','revision'].includes(s.engine),route=condition(s);
   const meta=ai?[s.model||(s.engine==='codex'?'Codex default':'Choose model'),s.effort&&efforts[s.effort]].filter(Boolean).join(' · '):
    s.engine==='image'?s.model:s.media?mediaInfo:
    ['video','tool'].includes(s.engine)?toolName(s.tools[0])||(s.requires?'Link '+s.requires:'Choose a tool'):s.engine==='bundle'?'Save ZIP':s.engine==='budget'?'Usage checkpoint':engines[s.engine];
   return `<div class="tile ${s.engine} ${needsTool?'needsTool':''} ${current?'chosen':''} ${s.when==='off'?'muted':''}" data-node="${s.id}">
    <button class="card" data-pick="${s.id}" aria-pressed="${current}" title="${esc([s.name,meta,needsTool?issue||'Choose a tool in Setup':'',route].filter(Boolean).join(' · '))}">
     <span class="card-top"><span class="type-mark">${icon(roleIcon(s.preset)||kinds[s.engine])}</span><span class="node-id">${number(i+1)} &nbsp; ${esc(engineLabel(s)||engines[s.engine])}</span>
     ${s.pause&&s.engine!=='human'?icon('pause'):''}${s.parents.length>1?icon('join'):''}${s.web&&ai?icon('globe'):''}</span>
     <b>${esc(s.name||'Unnamed agent')}</b><span class="card-model">${esc(meta)}</span>
    </button>
    <div class="inlet ${s.parents.length?'wired':''}" aria-hidden="true"></div>
    <button class="outlet" data-port="${s.id}" aria-label="Connect from ${esc(s.name)}" title="Drag to another agent or click to connect">${icon('plus')}</button>
    ${route?`<span class="route-label" title="${esc(route)}">${icon('condition')}${esc(route)}</span>`:''}
   </div>`;
  }).join('');
  for(const tile of tiles.children)position(tile,positions.get(tile.dataset.node));
  const n=steps.length,connections=steps.reduce((a,b)=>a+b.parents.length,0);
  root.querySelector('.graphStats').textContent=`${n} agent${n===1?'':'s'} · ${connections} link${connections===1?'':'s'}`;
  showLink();
 }
 function showLink(){
  mode.hidden=!linkFrom;outer.classList.toggle('connecting',!!linkFrom);
  plus.classList.toggle('activeTool',!!linkFrom);
  if(linkFrom)mode.querySelector('span').textContent=`From ${byId.get(linkFrom)?.name||'this agent'} · Select destination`;
  for(const tile of tiles.children)tile.classList.toggle('from',linkFrom===tile.dataset.node);
 }
 function link(id){linkFrom=linkFrom===id?null:id;showLink()}
 function cancel(){if(!linkFrom)return false;linkFrom=null;showLink();return true}
 function choose(id){
  if(linkFrom){
   const source=linkFrom;cancel();
   if(source!==id)onLink(source,id);
  }else onSelect(id);
 }
 function draw(design,focus,action='keep'){
  if(dying)return;
  steps=design.steps;selected=focus;
  byId=new Map(steps.map(s=>[s.id,s]));
  if(!byId.has(linkFrom)||action==='structure')linkFrom=null;
  positions=layout(steps);drawPaths();drawCards();
  if(action==='fit'||action==='structure'&&auto)fit();
  else if(action==='reveal'||action==='structure')reveal(focus);
  else transform();
 }
 function clearPreview(){
  ghost?.remove();ghost=null;target?.classList.remove('target');target=null;
  if(queued)cancelAnimationFrame(queued);queued=0;
 }
 function motion(e){
  if(!drag||drag.pointer!==e.pointerId)return;
  const dx=e.clientX-drag.x,dy=e.clientY-drag.y;
  if(!drag.moved&&Math.hypot(dx,dy)<4)return;
  if(!drag.moved){
   drag.moved=true;outer.setPointerCapture(e.pointerId);
   if(drag.kind==='pan'){auto=false;outer.classList.add('panning')}
   if(drag.kind==='move')drag.el.classList.add('moving');
  }
  if(drag.kind==='pan'){camera.x=drag.old.x+dx;camera.y=drag.old.y+dy;transform();return}
  if(drag.kind==='move'){
   const pos={x:clamp(Math.round(drag.old.x+dx/camera.k),-100000,100000),y:clamp(Math.round(drag.old.y+dy/camera.k),-100000,100000)};
   positions.set(drag.id,pos);position(drag.el,pos);
   if(!queued)queued=requestAnimationFrame(()=>{queued=0;drawPaths()});
   return;
  }
  const end=client(e.clientX,e.clientY),start=positions.get(drag.id);
  if(!ghost){ghost=document.createElementNS(svgNS,'path');ghost.setAttribute('class','draft-link');edges.appendChild(ghost)}
  const x=start.x+W,y=start.y+H/2,dx2=Math.max(42,Math.abs(x-end.x)/2);
  ghost.setAttribute('d',`M${x} ${y} C${x+dx2} ${y} ${end.x-dx2} ${end.y} ${end.x} ${end.y}`);
  target?.classList.remove('target');
  target=document.elementFromPoint(e.clientX,e.clientY)?.closest('[data-node]');
  if(target?.dataset.node===drag.id)target=null;
  target?.classList.add('target');
 }
 function endMove(e,abort){
  if(!drag||drag.pointer!==e.pointerId)return;
  const d=drag,other=target?.dataset.node;drag=null;
  clearPreview();outer.classList.remove('panning');
  if(outer.hasPointerCapture(e.pointerId))outer.releasePointerCapture(e.pointerId);
  if(!d.moved)return;
  ignoreClick=true;setTimeout(()=>ignoreClick=false,50);
  if(d.kind==='wire'){
   cancel();
   if(!abort&&other)onLink(d.id,other);
  }
  if(d.kind==='move'){
   d.el.classList.remove('moving');
   const p=positions.get(d.id);
   const collision=[...positions].some(([k,q])=>k!==d.id&&Math.abs(q.x-p.x)<W+14&&Math.abs(q.y-p.y)<H+16);
   if(abort||collision){
    positions.set(d.id,d.old);position(d.el,d.old);drawPaths();
    if(collision&&!abort)notify('Leave a little space between agents.');
   }else{
    // Rebase at the left/top boundary so a drag can use the entire viewport.
    const all=[...positions.values()];
    const sx=Math.max(0,44-Math.min(...all.map(p=>p.x)));
    const sy=Math.max(0,44-Math.min(...all.map(p=>p.y)));
    if(all.some(p=>p.x+sx>100000||p.y+sy>100000)){
     positions.set(d.id,d.old);position(d.el,d.old);drawPaths();
     notify('This canvas is at its size limit. Arrange the workflow to recenter it.');return;
    }
    for(const p of all){p.x+=sx;p.y+=sy}
    camera.x-=sx*camera.k;camera.y-=sy*camera.k;
    auto=false;onMove(d.id,new Map(positions));
   }
  }
 }
 outer.addEventListener('pointerdown',e=>{
  if(drag||!e.isPrimary||e.button!==0||e.target.closest('.edge'))return;
  const el=e.target.closest('[data-node]'),id=el?.dataset.node;
  const kind=e.target.closest('[data-port]')?'wire':el?'move':'pan';
  if(linkFrom&&kind==='move')return;
  drag={pointer:e.pointerId,x:e.clientX,y:e.clientY,old:{...(el?positions.get(id):camera)},id,el,kind};
 });
 outer.addEventListener('pointermove',motion);
 outer.addEventListener('pointerup',e=>endMove(e,false));
 outer.addEventListener('pointercancel',e=>endMove(e,true));
 outer.addEventListener('lostpointercapture',e=>endMove(e,true));
 outer.addEventListener('click',e=>{
  if(ignoreClick)return;
  const port=e.target.closest('[data-port]'),tile=e.target.closest('[data-node]'),edge=e.target.closest('.edge');
  if(port){link(port.dataset.port);return}
  if(tile){choose(tile.dataset.node);return}
  if(edge){cancel();onEdge(edge.dataset.from,edge.dataset.to);return}
  cancel();
 });
 outer.addEventListener('wheel',e=>{
  e.preventDefault();const box=rect();
  if(e.ctrlKey||e.metaKey)zoom(Math.exp(-e.deltaY*.005),e.clientX-box.left,e.clientY-box.top);
  else{auto=false;camera.x-=e.shiftKey?e.deltaY:e.deltaX;camera.y-=e.shiftKey?e.deltaX:e.deltaY;transform()}
 },{passive:false});
 outer.addEventListener('focusin',e=>{if(e.target.matches(':focus-visible')&&e.target.closest('.tile'))reveal(e.target.closest('.tile').dataset.node)});
 const observer=new ResizeObserver(()=>{if(!dying&&positions.size){if(auto)fit();else reveal(selected)}});
 observer.observe(outer);
 return {draw,fit,zoom,cancel,link,resetZoom(){zoom(1/camera.k);reveal(selected)},dispose(){dying=true;clearPreview();observer.disconnect()}};
}

