// Stream a single-disk ZIP (stored entries, UTF-8 filenames). Files are
// already compressed in most media workflows. No external archiver is run.
import path from 'node:path';
import {open,unlink} from 'node:fs/promises';
import * as zlib from 'node:zlib';
import {extract} from '../ui/outputs.mjs';
import {listFiles,openArtifact,writableStep} from './artifacts.mjs';

const table=Uint32Array.from({length:256},(_,n)=>{
  for(let i=0;i<8;i++)n=n&1?0xedb88320^(n>>>1):n>>>1;
  return n;
});
const crc=zlib.crc32||((bytes,previous)=>{
  let state=previous^0xffffffff;
  for(const byte of bytes)state=(state>>>8)^table[(state^byte)&255];
  return (state^0xffffffff)>>>0;
});
const limit='The selected files exceed the standard ZIP limits. Select fewer upstream agents.';
class Zip {
  constructor(file,signal){
    this.file=file;
    this.signal=signal;
    this.offset=0;
    this.entries=[];
    this.names=new Set();
    const d=new Date();
    this.time=(d.getHours()<<11)|(d.getMinutes()<<5)|(d.getSeconds()>>1);
    this.date=((Math.max(1980,Math.min(2107,d.getFullYear()))-1980)<<9)|((d.getMonth()+1)<<5)|d.getDate();
  }
  async write(bytes,at=this.offset){
    if(at+bytes.length>=0xffffffff)throw Error(limit);
    for(let i=0;i<bytes.length;){
      this.signal.throwIfAborted();
      const {bytesWritten}=await this.file.write(bytes,i,bytes.length-i,at+i);
      if(!bytesWritten)throw Error('Could not write the ZIP archive.');
      i+=bytesWritten;
    }
    this.offset=Math.max(this.offset,at+bytes.length);
  }
  async entry(name,body,size){
    if(this.entries.length>=65534||size>=0xffffffff)throw Error(limit);
    const normalized=name.normalize('NFKC').toLowerCase();
    if(normalized.split('/').some(v=>!v||v==='.'||v==='..'||/[:\\\0]/.test(v))||this.names.has(normalized))
      throw Error('A filename in the selection is unsafe or duplicated.');
    this.names.add(normalized);
    const start=this.offset,label=Buffer.from(name);
    if(label.length>65535)throw Error(limit);
    const header=Buffer.alloc(30);
    header.writeUInt32LE(0x04034b50);
    header.writeUInt16LE(20,4);
    header.writeUInt16LE(0x800,6);
    header.writeUInt16LE(this.time,10);
    header.writeUInt16LE(this.date,12);
    header.writeUInt32LE(size,18);
    header.writeUInt32LE(size,22);
    header.writeUInt16LE(label.length,26);
    await this.write(header);
    await this.write(label);
    let sum=0,received=0;
    for await(const chunk of body){
      sum=crc(chunk,sum);
      received+=chunk.length;
      await this.write(chunk);
    }
    if(received!==size)throw Error('An output changed during packaging. Check the original file.');
    header.writeUInt32LE(sum,14);
    await this.write(header,start);
    const central=Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50);
    central.writeUInt16LE(20,4);
    header.copy(central,6,4);
    central.writeUInt32LE(start,42);
    this.entries.push(Buffer.concat([central,label]));
  }
  text(name,content){
    const text=Buffer.from(content);
    return this.entry(name,[text],text.length);
  }
  async finish(){
    const start=this.offset;
    for(const entry of this.entries)await this.write(entry);
    const end=Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50);
    end.writeUInt16LE(this.entries.length,8);
    end.writeUInt16LE(this.entries.length,10);
    end.writeUInt32LE(this.offset-start,12);
    end.writeUInt32LE(start,16);
    await this.write(end);
  }
}

export async function makeBundle({workspaces,run,step,upstream,filename,includeText,signal}){
  const folder=await writableStep(workspaces,run,step,filename);
  const selected=new Set(upstream.map(r=>r.id));
  const scope={id:run.id,results:run.results.map(r=>selected.has(r.id)?r:{})};
  const {files,truncated}=await listFiles(workspaces,scope);
  if(truncated)throw Error('Too many files to package safely. Select fewer upstream agents.');
  const output=path.join(folder,filename);
  const file=await open(output,'wx',0o600);
  try{
    const zip=new Zip(file,signal);
    for(const [i,result] of run.results.entries()){
      if(!selected.has(result.id))continue;
      // Checkpoints forward their inputs. Avoid counting them as another
      // deliverable if this archive already includes the original work.
      if((result.engine==='budget'||result.engine==='revision'&&!result.revisions)&&
         result.receivedIds?.length&&result.receivedIds.every(k=>selected.has(k)))continue;
      const number=String(i+1).padStart(2,'0');
      if(includeText)await zip.text(number+'/output.txt',result.text);
      for(const item of extract(result.text,i+1).files){
        // Keep launchable scripts inert when an archive is extracted.
        const name=item.name+(/\.(?:bat|cmd|ps1|sh|js|mjs|cjs)$/i.test(item.name)?'.txt':'');
        await zip.text(number+'/generated/'+name,item.content);
      }
    }
    for(const item of files){
      signal.throwIfAborted();
      const {handle,size}=await openArtifact(workspaces,scope,item.path);
      try{
        const stream=size?handle.createReadStream({start:0,end:size-1,highWaterMark:256*1024,autoClose:false}):[];
        const pathInZip=item.path.replace('/','/files/');
        await zip.entry(pathInZip,stream,size);
      }finally{await handle.close()}
    }
    if(!zip.entries.length)throw Error('No eligible files were found. Include text outputs or select a different agent.');
    await zip.finish();
    await file.close();
    signal.throwIfAborted();
    return {text:'Created '+filename+' with '+zip.entries.length+' file'+(zip.entries.length===1?'':'s')+'.'};
  }catch(error){
    await file.close().catch(()=>{});
    await unlink(output).catch(()=>{});
    throw error;
  }
}
