/* Generate the exact Win32 resource table for this launcher. No external
   images or libraries are required. The node diagram is drawn at each size
   in device-independent units on a 100 x 100 grid. */
const u16 = n => {const b=Buffer.alloc(2);b.writeUInt16LE(n);return b};
const u32 = n => {const b=Buffer.alloc(4);b.writeUInt32LE(n);return b};
const join = (...blocks) => Buffer.concat(blocks);
const text = s => Buffer.from(s+'\0', 'utf16le');
const align = b => join(b,Buffer.alloc((4-b.length%4)%4));

const nodes = [[23,73],[51,50],[77,27]];
const edges = [[23,73,23,50],[23,50,51,50],[51,50,77,50],[77,50,77,27]];
function mint(x,y) {
  for (const [a,b] of nodes) {
    const d = (x-a)**2+(y-b)**2;
    if (d < 122) return d >= 16;
  }
  for(const [x1,y1,x2,y2] of edges) {
    const dx=Math.max(0, Math.min(x1,x2)-x, x-Math.max(x1,x2));
    const dy=Math.max(0, Math.min(y1,y2)-y, y-Math.max(y1,y2));
    if (dx*dx+dy*dy <= 14) return true;
  }
  return false;
}
function icon(size) {
  const header = join(u32(40),u32(size),u32(size*2),u16(1),u16(32),Buffer.alloc(24));
  const color = Buffer.alloc(4*size*size);
  const stride = 4*Math.ceil(size/32);
  const mask = Buffer.alloc(stride*size);
  for(let row=0; row<size; ++row) for(let col=0; col<size; ++col) {
    let count = 0, accent = 0;
    for(let i=0;i<8;i++) for(let j=0;j<8;j++){
      const x = (col+(i+0.5)/8)*100/size, y = 100-(row+(j+0.5)/8)*100/size;
      const dx=Math.max(0, Math.abs(x-50)-28), dy=Math.max(0, Math.abs(y-50)-28);
      if(dx*dx+dy*dy <= 21*21){ count++; if(mint(x,y))accent++; }
    }
    const p = (row*size+col)*4;
    if(!count){ mask[row*stride+(col>>3)] |= 128>>(col%8);continue; }
    for(const [i,n,m] of [[0,0x33,0xb4],[1,0x23,0xe1],[2,0x13,0x62]])
      color[p+i] = Math.round(n+(m-n)*accent/count);
    color[p+3] = Math.round(count*255/64);
  }
  return join(header, color, mask);
}
const sizes = [16,24,32,48,64];
const icons = sizes.map(icon);
const group = join(u16(0),u16(1),u16(icons.length),
  ...icons.map((i,n)=>join(Buffer.from([sizes[n],sizes[n],0,0]),u16(1),u16(32),u32(i.length),u16(n+1))));

function block(key, value = Buffer.alloc(0), type=1, children=[]) {
  const head = align(join(u16(0),u16(type ? value.length/2 : value.length),u16(type),text(key)));
  let b = join(head,value);
  for(const c of children) b=join(align(b),c);
  b.writeUInt16LE(b.length);
  return b;
}
const fields={
  FileDescription:'Relay Studio launcher', ProductName:'Relay Studio',
  FileVersion:'4.4.0.0', ProductVersion:'4.4.0.0', OriginalFilename:'Relay Studio.exe',
  InternalName:'Relay Studio'
};
const strings=Object.entries(fields).map(([k,v])=>block(k,text(v)));
const fixed=join(...[0xfeef04bd, 0x10000, 0x40004, 0, 0x40004, 0, 63, 0, 0x40004, 1, 0, 0, 0].map(u32));
const version=block('VS_VERSION_INFO',fixed,0,[
  block('StringFileInfo',undefined,1,[block('040904b0',undefined,1,strings)]),
  block('VarFileInfo',undefined,1,[block('Translation', join(u16(0x0409),u16(1200)),0)])
]);
const manifest=Buffer.from(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<assembly xmlns="urn:schemas-microsoft-com:asm.v1" manifestVersion="1.0">
  <assemblyIdentity type="win32" name="RelayStudio.Launcher" version="4.4.0.0" processorArchitecture="amd64" />
  <description>Relay Studio</description>
  <trustInfo xmlns="urn:schemas-microsoft-com:asm.v3">
    <security><requestedPrivileges>
      <requestedExecutionLevel level="asInvoker" uiAccess="false" />
    </requestedPrivileges></security>
  </trustInfo>
  <compatibility xmlns="urn:schemas-microsoft-com:compatibility.v1">
    <application><supportedOS Id="{8e0f7a12-bfb3-4fe8-b9a5-48fd50a15a9a}" /></application>
  </compatibility>
</assembly>`);
const types=[[3,icons],[14,[group]],[16,[version]],[24,[manifest]]];
const emit=s=>console.log(s);
const directory=(name,count)=>{
  emit(name+':');emit('.long 0,0,0');emit('.short 0,'+count);
};
emit('.section .rsrc,"dr"');
directory('root',types.length);
for(const [id] of types) emit('.long '+id+', 0x80000000+(kind'+id+'-root)');
for(const [id,items] of types){
  directory('kind'+id,items.length);
  items.forEach((v,n)=>emit('.long '+(n+1)+', 0x80000000+(lang'+id+'_'+n+'-root)'));
  items.forEach((v,n)=>{
    const key=id+'_'+n;
    directory('lang'+key,1);
    emit('.long 1033, leaf'+key+'-root');
    emit('leaf'+key+':'); emit('.rva data'+key);emit('.long '+v.length+', 0, 0');
  });
}
for(const [id,items] of types) items.forEach((v,n)=>{
  emit('.balign 4');emit('data'+id+'_'+n+':');
  for(let pos=0;pos<v.length;pos+=32)emit('.byte '+Array.from(v.subarray(pos,pos+32)).join(','));
});
