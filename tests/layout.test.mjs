import test from 'node:test';
import assert from 'node:assert/strict';
import {layout,wire,W,H,DX,DY} from '../ui/layout.mjs';

const node=(id,...parents)=>({id,parents});
const at=(id,x,y,...parents)=>({...node(id,...parents),x,y});
const center=({x,y},side)=>[x+(side==='right'?W:0),y+H/2];

function checkCards(map){
  for(const [id,p] of map){
    assert.ok(Number.isFinite(p.x)&&Number.isFinite(p.y)&&p.x>=0&&p.y>=0);
    for(const [other,q] of map)if(id!==other){
      assert.ok(Math.abs(p.x-q.x)>=W||Math.abs(p.y-q.y)>=H,id+' overlaps '+other);
    }
  }
}

test('Column constants, blank canvas, single card and chain in reverse input order',()=>{
  assert.deepEqual([W,H,DX,DY],[204,88,292,128]);
  assert.equal(layout([]).size,0);
  assert.deepEqual(layout([node('a')]).get('a'),{x:44,y:44});
  const steps=[node('c','a','b'),node('b','a'),node('a')];
  const map=layout(steps);
  assert.deepEqual([...map.keys()],steps.map(s=>s.id));
  assert.deepEqual(map.get('c'),{x:44+2*DX,y:44});
  checkCards(map);
});

test('Stable branch order and centered split and merge, without mutating steps',()=>{
  const steps=[node('start'),node('b','start'),node('a','start'),node('end','a','b')];
  const before=structuredClone(steps);
  const map=layout(steps);
  assert.deepEqual(steps,before);
  assert.deepEqual(layout(steps),map);
  assert.equal(map.get('a').y-map.get('b').y,DY);
  assert.equal(map.get('start').y,(map.get('a').y+map.get('b').y)/2);
  assert.equal(map.get('start').y,map.get('end').y);
  checkCards(map);
});

test('Branch order follows the parents to avoid unnecessary crossings',()=>{
  const map=layout([node('a'),node('b'),node('d','b'),node('c','a'),node('z','c','d')]);
  assert.equal(map.get('a').y,map.get('c').y);
  assert.equal(map.get('b').y,map.get('d').y);
  checkCards(map);
});

test('Only complete manual positions are pinned, and Auto ignores every pin',()=>{
  const steps=[at('a',0,0),at('b',14.5,160.75),at('c',44,300),at('d',null,500),
    at('e',900,null),at('f',0,NaN),at('g',Infinity,80),node('child','b')];
  const map=layout(steps);
  checkCards(map);
  for(const {id,x,y} of steps.slice(0,3))assert.deepEqual(map.get(id),{x,y});
  for(const {id} of steps.slice(3,7))assert.equal(map.get(id).x,44);
  assert.equal(map.get('child').x,14.5+DX);
  const automatic=layout(steps,{auto:true});
  assert.deepEqual(automatic,layout(steps.map(({id,parents})=>({id,parents}))));
  checkCards(automatic);
});

test('Converging, branching, disconnected and partially manual 80-card workflows',()=>{
  let seed=1911;
  const random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
  for(let trial=0;trial<8;trial++){
    const steps=Array.from({length:80},(_,i)=>{
      const parents=[];
      for(let j=0;j<i;j++)if(random()<0.04)parents.push(j);
      return i%9===0?at(i,(i/9)%3*DX,Math.floor(i/27)*DY,...parents):node(i,...parents);
    });
    checkCards(layout(steps));
    const auto=layout(steps,{auto:true});
    checkCards(auto);
    for(const {id,parents} of steps){
      for(const p of parents)assert.ok(auto.get(id).x>=auto.get(p).x+DX);
    }
  }
});

// Sample each SVG segment, including the actual curves. The line may touch
// its endpoint rectangles but must never enter a card's interior.
function checkWire(map,from,to){
  const a=map.get(from),b=map.get(to),d=wire(a,b,map);
  assert.equal(d,wire(a,b,map));
  const parts=d.trim().split(/\s+/);
  const read=()=>[Number(parts.shift()),Number(parts.shift())];
  assert.equal(parts.shift(),'M');
  let point=read();
  assert.deepEqual(point,center(a,'right'));
  while(parts.length){
    const op=parts.shift();
    assert.ok(['L','Q','C'].includes(op));
    const controls=[point,...Array.from({length:{L:1,Q:2,C:3}[op]},read)];
    for(let k=0;k<=100;k++){
      const t=k/100;
      let curve=controls;
      while(curve.length>1)curve=curve.slice(1).map(([x,y],j)=>[
        curve[j][0]*(1-t)+x*t,curve[j][1]*(1-t)+y*t
      ]);
      const [[x,y]]=curve;
      assert.ok(Number.isFinite(x)&&Number.isFinite(y));
      for(const [id,p] of map){
        const inside=x>p.x+1e-6&&x<p.x+W-1e-6&&y>p.y+1e-6&&y<p.y+H-1e-6;
        assert.ok(!inside,'Edge '+from+' to '+to+' enters '+id+' via '+d);
      }
    }
    point=controls.at(-1);
  }
  assert.deepEqual(point,center(b,'left'));
  return d;
}

test('Neighboring split and merge edges are tangent cubic curves',()=>{
  const map=layout([node('a'),node('b','a'),node('c','a'),node('d','a'),node('e','b','c','d')]);
  for(const id of ['b','c','d']){
    assert.match(checkWire(map,'a',id),/ C /);
    assert.match(checkWire(map,id,'e'),/ C /);
  }
});

test('Long links turn around middle cards, including reversed and stacked links',()=>{
  const map=layout([node('a'),node('b','a'),node('c','b'),node('d','c','a')]);
  assert.match(checkWire(map,'a','d'),/ Q /);
  checkWire(map,'d','a');
  const manual=layout([at('a',44,44),at('b',44,172),at('c',336,44),at('d',628,44)]);
  checkWire(manual,'b','a');
  checkWire(manual,'a','b');
  checkWire(manual,'d','b');
  checkWire(manual,'b','d');
  const topEdge=layout([at('a',0,0),at('b',DX,0),at('c',2*DX,0)]);
  checkWire(topEdge,'a','c');
});

test('Offset manual cards allow a second detour when a straight lane is blocked',()=>{
  const map=layout([
    at('a',308,16),at('b',623,397),at('c',348,270),at('d',600,130),
    at('e',636,258),at('f',295,143),at('g',633,2)
  ]);
  checkCards(map);
  checkWire(map,'a','b');
  checkWire(map,'b','a');
  checkWire(map,'e','f');
});
