// Coordinates are in canvas units. Pan and zoom belong to the viewport.
export const W=204, H=88, DX=292, DY=128;
const margin=44;
const mean=values=>values.reduce((sum,n)=>sum+n,0)/values.length;

// Assign each agent its longest upstream depth, independent of array order.
// The workflow validator owns cycle and missing-reference errors. During an
// incomplete edit we can still give every card a stable position.
function columns(steps){
  const nodes=steps.map(s=>({s,parents:[],children:[],depth:0}));
  const index=new Map(nodes.map(n=>[n.s.id,n]));
  for(const n of nodes){
    for(const id of new Set(n.s.parents??[])){
      const p=index.get(id);
      if(!p||p===n)continue;
      n.parents.push(p);
      p.children.push(n);
    }
    n.remaining=n.parents.length;
  }
  const queue=nodes.filter(n=>!n.remaining);
  for(const n of queue)for(const child of n.children){
    child.depth=Math.max(child.depth,n.depth+1);
    if(!--child.remaining)queue.push(child);
  }
  const levels=[];
  for(const n of nodes)(levels[n.depth]??=[]).push(n);
  return levels;
}

// Alternate left-to-right and right-to-left sweeps. Prefer the order of near
// neighbours, using stable sorts so identical branches keep their input order.
function arrange(levels){
  const span=Math.max(0,...levels.map(level=>level.length-1));
  function center(level){
    level.forEach((n,i)=>n.row=(span+1-level.length)/2+i);
  }
  levels.forEach(center);
  function sweep(level,side){
    if(level.length<2)return;
    for(const n of level){
      const neighbors=n[side];
      let total=0,weight=0;
      for(const other of neighbors){
        const w=1/Math.max(1,Math.abs(n.depth-other.depth));
        total+=w*other.row;
        weight+=w;
      }
      n.key=weight?total/weight:n.row;
    }
    level.sort((a,b)=>a.key-b.key);
    center(level);
  }
  for(let pass=0;pass<2;pass++){
    for(let i=1;i<levels.length;i++)sweep(levels[i],'parents');
    for(let i=levels.length-2;i>0;i--)sweep(levels[i],'children');
  }
  // Align smaller layers with their branches. Keep single starts, merges and
  // ends on the centre line and leave at least one row between neighbours.
  for(const level of levels){
    if(level.length<=1||level.length===span+1)continue;
    let prev=-1;
    level.forEach((n,i)=>{
      const peers=[...n.parents,...n.children];
      const goal=peers.length?mean(peers.map(p=>p.row)):n.row;
      const last=span-(level.length-1-i);
      n.row=Math.max(prev+1,Math.min(last,goal));
      prev=n.row;
    });
    const offset=(span-level[0].row-level.at(-1).row)/2;
    for(const n of level)n.row+=offset;
  }
}

// Find the closest free vertical slot, including around off-grid manual cards.
function freeY(x,y,placed){
  const occupied=[];
  for(const p of placed.values())if(Math.abs(p.x-x)<W+24)occupied.push(p.y);
  if(!occupied.some(v=>Math.abs(v-y)<DY))return y;
  const candidates=occupied.flatMap(v=>[v+DY,v-DY]).filter(v=>v>=0);
  candidates.sort((a,b)=>Math.abs(a-y)-Math.abs(b-y)||b-a);
  return candidates.find(v=>occupied.every(t=>Math.abs(v-t)>=DY-1e-7));
}

export function layout(steps,{auto=false}={}){
  const levels=columns(steps);
  arrange(levels);
  const placed=new Map();
  if(!auto)for(const {id,x,y} of steps){
    if(Number.isFinite(x)&&Number.isFinite(y))placed.set(id,{x:Math.max(0,x),y:Math.max(0,y)});
  }
  const baseY=n=>margin+Math.round(n.row*DY);
  for(const level of levels)for(const n of level){
    if(placed.has(n.s.id))continue;
    const parents=n.parents.filter(p=>placed.has(p.s.id));
    const x=parents.length?Math.max(...parents.map(p=>placed.get(p.s.id).x))+DX:margin;
    // Inherit the parents' displacement when extending a manually moved branch.
    const delta=parents.length?mean(parents.map(p=>placed.get(p.s.id).y-baseY(p))):0;
    const y=freeY(x,Math.max(0,baseY(n)+delta),placed);
    placed.set(n.s.id,{x,y});
  }
  return new Map(steps.map(s=>[s.id,placed.get(s.id)]));
}

// A rounded polyline preserves a horizontal tangent at both connection ports.
function rounded(points,radius){
  const path=[points[0]];
  for(let i=1;i<points.length-1;i++){
    const [x,y]=points[i], [u,v]=path.at(-1), [a,b]=points[i+1];
    if((x!==u||y!==v)&&!(x===u&&x===a)&&!(y===v&&y===b))path.push(points[i]);
  }
  path.push(points.at(-1));
  let d='M '+path[0].join(' ');
  for(let i=1;i<path.length-1;i++){
    const [x,y]=path[i], [u,v]=path[i-1], [a,b]=path[i+1];
    const r=Math.min(radius,(Math.abs(x-u)+Math.abs(y-v))/2,(Math.abs(x-a)+Math.abs(y-b))/2);
    d+=' L '+(x+Math.sign(u-x)*r)+' '+(y+Math.sign(v-y)*r);
    d+=' Q '+x+' '+y+' '+(x+Math.sign(a-x)*r)+' '+(y+Math.sign(b-y)*r);
  }
  return d+' L '+path.at(-1).join(' ');
}

// A clear horizontal lane between the two vertical port segments can often
// take an edge over or under a whole set of cards without a grid search.
function lane(boxes,x1,y1,x2,y2,pad){
  let low=pad,high=Infinity;
  const blocked=[];
  for(const p of boxes){
    const l=p.x-pad,r=p.x+W+pad,t=p.y-pad,b=p.y+H+pad;
    if(l>=Math.max(x1,x2)||r<=Math.min(x1,x2))continue;
    blocked.push([t,b]);
    for(const [x,y] of [[x1,y1],[x2,y2]]){
      if(x<=l||x>=r)continue;
      if(y<=t)high=Math.min(high,t);
      else if(y>=b)low=Math.max(low,b);
      else return null;
    }
  }
  if(low>high)return null;
  const middle=(y1+y2)/2;
  let y=null;
  function consider(lo,hi){
    if(lo>hi)return;
    const v=Math.max(lo,Math.min(middle,hi));
    if(y===null||Math.abs(v-middle)<Math.abs(y-middle))y=v;
  }
  blocked.sort((a,b)=>a[0]-b[0]);
  for(const [a,b] of blocked){
    consider(low,Math.min(a,high));
    low=Math.max(low,b);
  }
  consider(low,high);
  return y;
}

// Staggered manual cards can require more than one detour. In that case,
// search only the rows and columns at card boundaries, centres and ports.
// Including every centre prevents an edge from skipping a narrow obstacle.
function detour(boxes,x1,y1,x2,y2,pad){
  const axis=(points)=>[...new Set(points)].sort((a,b)=>a-b);
  const xs=axis([x1,x2,...boxes.flatMap(p=>[p.x-pad,p.x+W/2,p.x+W+pad])]);
  const ys=axis([y1,y2,...boxes.flatMap(p=>[p.y-pad,p.y+H/2,p.y+H+pad])]);
  const width=xs.length;
  const prev=new Int32Array(width*ys.length).fill(-1);
  for(const p of boxes){
    const l=xs.indexOf(p.x-pad)+1,r=xs.indexOf(p.x+W+pad);
    const t=ys.indexOf(p.y-pad)+1,b=ys.indexOf(p.y+H+pad);
    for(let i=t;i<b;i++)prev.fill(-2,i*width+l,i*width+r);
  }
  const start=ys.indexOf(y1)*width+xs.indexOf(x1);
  const goal=ys.indexOf(y2)*width+xs.indexOf(x2);
  if(prev[start]===-2||prev[goal]===-2)return null;
  const queue=[start];
  prev[start]=start;
  // Breadth-first expansion along straight lines favours fewer turns.
  for(const current of queue){
    if(prev[goal]>=0)break;
    const left=current-current%width,right=left+width;
    for(const delta of [-width,width,1,-1]){
      const horizontal=Math.abs(delta)===1;
      const lo=horizontal?left:0,hi=horizontal?right:prev.length;
      for(let j=current+delta;j>=lo&&j<hi&&prev[j]!==-2;j+=delta){
        if(prev[j]!==-1)continue;
        prev[j]=current;
        queue.push(j);
      }
    }
  }
  if(prev[goal]===-1)return null;
  const points=[];
  for(let j=goal;j!==start;j=prev[j])points.push([xs[j%width],ys[Math.floor(j/width)]]);
  points.push([x1,y1]);
  return points.reverse();
}

export function wire(a,b,positions=new Map()){
  const sx=a.x+W, sy=a.y+H/2, tx=b.x, ty=b.y+H/2;
  const gap=tx-sx;
  const others=[];
  let clear=gap>0;
  for(const p of positions.values()){
    if((p.x===a.x&&p.y===a.y)||(p.x===b.x&&p.y===b.y))continue;
    others.push(p);
    if(p.x<tx&&p.x+W>sx&&p.y<Math.max(sy,ty)+8&&p.y+H>Math.min(sy,ty)-8)clear=false;
  }
  if(clear){
    const bend=Math.min(gap/2,110);
    return 'M '+sx+' '+sy+' C '+(sx+bend)+' '+sy+' '+(tx-bend)+' '+ty+' '+tx+' '+ty;
  }
  const boxes=[a,b,...others];
  for(const [lead,pad] of [[30,18],[18,10],[9,4],[6,3]]){
    const x1=sx+lead, x2=tx-lead;
    if(boxes.some(p=>
      (p.x>=sx&&p.x<x1+pad&&sy>p.y-pad&&sy<p.y+H+pad)||
      (p.x+W<=tx&&p.x+W>x2-pad&&ty>p.y-pad&&ty<p.y+H+pad)))continue;
    const y=lane(boxes,x1,sy,x2,ty,pad);
    if(y!==null)return rounded([[sx,sy],[x1,sy],[x1,y],[x2,y],[x2,ty],[tx,ty]],Math.min(pad,13));
  }
  const alternate=detour(boxes,sx+8,sy,tx-8,ty,5);
  if(alternate)return rounded([[sx,sy],...alternate,[tx,ty]],5);
  // A pair of overlapping or tightly surrounded ports may have no clear
  // lane. Keep the link visible even while the user is dragging through it.
  const y=Math.max(...boxes.map(p=>p.y+H))+20;
  return rounded([[sx,sy],[sx+18,sy],[sx+18,y],[tx-18,y],[tx-18,ty],[tx,ty]],9);
}
