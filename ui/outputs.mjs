// Parse user-visible output as inert strings only. No DOM parsing, execution,
// filesystem access, URL resolution against the local app, or network calls.
const types=new Map();
function type(aliases,ext,mime,kind){
  for(const name of aliases.split(' '))types.set(name,{ext,mime,kind});
}
type('html htm html5','html','text/html','html');
type('svg','svg','image/svg+xml','svg');
type('css','css','text/css','style');
type('js javascript es6 node nodejs','js','text/javascript','script');
type('mjs','mjs','text/javascript','script');
type('cjs','cjs','text/javascript','script');
type('ts typescript','ts','text/plain','script');
type('py python python3 py3','py','text/x-python','script');
type('rb ruby','rb','text/plain','script');
type('rs rust','rs','text/plain','script');
type('cs csharp c#','cs','text/plain','script');
type('cpp c++','cpp','text/plain','script');
type('ps1 powershell pwsh','ps1','text/plain','script');
type('bash sh shell zsh','sh','text/plain','script');
for(const lang of ['java','c','h','go','lua','php','r','sql','swift','jsx','tsx','vue','svelte','bat','cmd'])type(lang,lang,'text/plain','script');
type('json','json','application/json','data');
type('jsonl ndjson','jsonl','application/x-ndjson','data');
type('csv','csv','text/csv','data');
type('tsv','tsv','text/tab-separated-values','data');
type('yaml yml','yaml','application/yaml','data');
type('xml','xml','application/xml','data');
type('toml','toml','text/plain','data');
type('md markdown','md','text/markdown','document');
type('txt text plain plaintext','txt','text/plain','text');

// Only the whitelisted type determines the extension. Never use a path,
// arbitrary extension, control character or Windows device name as a filename.
function leaf(path){return path.split(/[\\/]/).at(-1)}
function stemOf(path){
  let stem=leaf(path).replace(/\.[^.]*$/,'').normalize('NFKC').replace(/[^a-zA-Z0-9_-]+/g,'-')
    .slice(0,64).replace(/^[-_]+|[-_]+$/g,'');
  if(/^(?:con|prn|aux|nul|com\d|lpt\d)$/i.test(stem))stem='file-'+stem;
  return stem;
}
function info(raw,previous){
  const header=raw.trim().slice(0,512);
  const token=header.split(/\s/,1)[0].toLowerCase();
  const lang=types.get(token);
  const rest=lang?header.slice(token.length).trim():header;
  const explicit=rest.match(/(?:^|\s)(?:file(?:name)?|title)\s*[:=]\s*(?:"([^"]+)"|'([^']+)'|(\S+))/i);
  let hint=explicit?.slice(1).find(Boolean)??'';
  if(!hint&&/^[^\s]+\.[a-z\d]+$/i.test(rest))hint=rest;
  if(!hint){
    const line=previous.slice(-300).trim().replace(/^#{1,6}\s*/,'').replace(/[*`]/g,'').trim();
    hint=line.match(/^(?:file(?:name)?\s*:\s*)?([a-z0-9_./\\-]+\.[a-z0-9]+):?$/i)?.[1]??'';
  }
  const ext=hint.split('.').at(-1).toLowerCase();
  const named=types.get(ext);
  return {format:lang??named,hint:named&&(!lang||named.ext===lang.ext)?leaf(hint):''};
}

function standalone(raw){
  let text=raw.trim();
  if(text.startsWith('<?xml')){
    const end=text.indexOf('?>');
    if(end<0)return;
    text=text.slice(end+2).trimStart();
  }
  while(text.startsWith('<!--')){
    const end=text.indexOf('-->');
    if(end<0)return;
    text=text.slice(end+3).trimStart();
  }
  const doctype=/^<!doctype\s+html\b[^>]*>/i;
  const declared=doctype.test(text);
  if(declared)text=text.replace(doctype,'').trimStart();
  if((/^<html(?:\s|>)/i.test(text)&&/<\/html\s*>$/i.test(text))||
    (declared&&/^<(?:head|body)(?:\s|>)/i.test(text)&&/<\/body\s*>$/i.test(text)))return types.get('html');
  if(/^<svg(?:\s|\/?>)/i.test(text)&&(/<\/svg\s*>$/i.test(text)||/^<svg\b[^>]*\/>$/i.test(text)))return types.get('svg');
}

function findLinks(text){
  const found=new Map();
  const scheme=/https?:\/\//ig;
  let match;
  while((match=scheme.exec(text))){
    const i=match.index;
    if(i>0&&!/[\s([<{"'`>]/.test(text[i-1]))continue;
    let end=scheme.lastIndex,paren=0,bracket=0;
    while(end<text.length){
      const ch=text[end];
      if(/[\s<>"'`{}]/.test(ch))break;
      if(ch==='(')paren++;
      if(ch===')'&&--paren<0)break;
      if(ch==='[')bracket++;
      if(ch===']'&&--bracket<0)break;
      end++;
    }
    scheme.lastIndex=end;
    if(end-i>8192)continue;
    const raw=text.slice(i,end).replace(/[.,;:!?]+$/,'');
    if(/[\\\x00-\x1f\x7f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/.test(raw)||!/^https?:\/\/[^/?#]/i.test(raw))continue;
    let url;
    try{url=new URL(raw)}catch{continue}
    if(!['https:','http:'].includes(url.protocol)||!url.hostname||url.username||url.password)continue;
    const prefix=text.slice(Math.max(0,i-280),i);
    const label=prefix.match(/\[([^\[\]\r\n]{1,250})\]\([ \t]*<?$/)?.[1].trim();
    const old=found.get(url.href);
    if(!old||label&&old.label===old.url)found.set(url.href,{label:label||url.href,url:url.href});
  }
  return [...found.values()];
}

// Accept a small, unambiguous subset of page components. Assemble an extra
// copy only when each dependency matches one local reference or a selector
// present on the page. Original content and component files stay untouched.
function matchesPage(html,source){
  const selectors=new Set();
  for(const token of source.matchAll(/[.#][a-zA-Z_][\w-]*/g))selectors.add(token[0]);
  for(const token of source.matchAll(/getElementById\(\s*['"]([a-zA-Z_][\w-]*)['"]\s*\)/g))selectors.add('#'+token[1]);
  for(const m of html.matchAll(/\s(id|class)\s*=\s*(['"])([^'"<>]{1,250})\2/gi)){
    for(const word of m[3].split(/\s+/)){
      if(selectors.has((m[1].toLowerCase()==='id'?'#':'.')+word))return true;
    }
  }
  return false;
}
function localRef(tag,attr,extension,part){
  const refs=[...tag.matchAll(/\s(href|src)\s*=\s*(?:"([^"<>]+)"|'([^'<>]+)'|([^\s>]+))/gi)];
  if(refs.length!==1||refs[0][1].toLowerCase()!==attr)return false;
  const ref=refs[0].slice(2).find(Boolean);
  if(!ref||!/^([.][/])?([a-zA-Z0-9_-]+[/])*[a-zA-Z0-9_.-]+$/.test(ref)||!ref.toLowerCase().endsWith('.'+extension))return false;
  return !part.hint||leaf(ref)===part.hint;
}
function combine(parts){
  if(parts.length<2||parts.length>3)return '';
  const page=parts.find(p=>p.ext==='html'),style=parts.find(p=>p.ext==='css'),script=parts.find(p=>p.ext==='js');
  if(!page||[page,style,script].filter(Boolean).length!==parts.length)return '';
  let html=page.content;
  if(standalone(html)?.ext!=='html'){
    // A single named HTML element plus matching CSS/JS is common in
    // component answers. Never repair arbitrary or partial documents.
    const fragment=html.trim();
    const root=fragment.match(/^<(div|main|article|section|p|pre|span|button|table|form|ol|ul|canvas)(?:\s|>)/i);
    if(!root||!fragment.toLowerCase().endsWith('</'+root[1].toLowerCase()+'>')||
      /<(?:html|head|body|script|link)\b/i.test(fragment))return '';
    html='<!doctype html>\n<html><head><meta charset="utf-8"></head><body>\n'+html+'\n</body></html>';
  }
  if(!/<body(?:\s|>)/i.test(html)||!/<\/body\s*>/i.test(html)||/<!--|<(?:iframe|embed|object|base|style|template|noscript)\b/i.test(html))return '';
  if(style&&(/<\/style\b|@import\b|url\s*\(/i.test(style.content)||!style.content.trim()))return '';
  if(script&&(/<\/script\b|\b(?:import|export|fetch|require|XMLHttpRequest|WebSocket|importScripts)\b/i.test(script.content)||!script.content.trim()))return '';
  const links=html.match(/<link\b[^<>]*>/gi)??[];
  const scripts=html.match(/<script\b[^<>]*>\s*<\/script\s*>/gi)??[];
  if(links.length>1||scripts.length>1)return '';
  let css='',js='';
  if(style){
    if(links.length){
      if(!/\srel\s*=\s*(?:["']stylesheet["']|stylesheet(?=\s|\/?>))/i.test(links[0])||
        !localRef(links[0],'href','css',style)||/\s(?:media|disabled|integrity)\b/i.test(links[0]))return '';
      html=html.replace(links[0],'');
    }else if(!matchesPage(html,style.content))return '';
    css='<style>\n'+style.content+'\n</style>\n';
  }
  if(script){
    if(scripts.length){
      if(!localRef(scripts[0],'src','js',script)||/\s(?:async|integrity|nomodule)\b/i.test(scripts[0]))return '';
      if(/\stype\s*=/i.test(scripts[0])&&!/\stype\s*=\s*["'](?:text|application)\/javascript["']/i.test(scripts[0]))return '';
      html=html.replace(scripts[0],'');
    }else if(!matchesPage(html,script.content))return '';
    js='<script>\n'+script.content+'\n</script>\n';
  }
  if(/<(?:link|script)\b|\s(?:src|srcset|poster)\s*=|@import\b|url\s*\(/i.test(html))return '';
  if(css){
    if(/<\/head\s*>/i.test(html))html=html.replace(/<\/head\s*>/i,tag=>css+tag);
    else html=html.replace(/<body(?:\s|>)/i,tag=>'<head>\n'+css+'</head>\n'+tag);
  }
  if(js)html=html.replace(/<\/body\s*>/i,tag=>js+tag);
  return html;
}

/** Return only inert strings. The caller must render prose and labels as text
 * and offer untrusted files only via explicit user-initiated downloads. */
export function extract(text,step=1){
  const source=typeof text==='string'?text:'';
  const number=String(Number.isSafeInteger(step)&&step>0?step:1).padStart(2,'0');
  const names=new Set(),suffixes=new Map(),files=[],parts=[];
  function add(content,format,hint='',combined=false){
    const base=combined?'combined-'+number:stemOf(hint)||'agent-'+number;
    const key=(base+'.'+format.ext).toLowerCase();
    let suffix=suffixes.get(key)??1,name;
    do{name=base+(suffix===1?'':'-'+suffix)+'.'+format.ext;suffix++}while(names.has(name.toLowerCase()));
    suffixes.set(key,suffix);names.add(name.toLowerCase());
    const file={name,content,mime:format.mime,kind:combined?'combined':format.kind};
    if(combined)files.unshift(file);
    else{files.push(file);parts.push({ext:format.ext,hint,content})}
    return 'Download '+name;
  }
  const whole=standalone(source);
  if(whole)return {links:[],files,prose:add(source,whole)};
  const lines=/[^\r\n]*(?:\r\n|\r|\n|$)/g;
  let match,opened=null,previous='',cursor=0;
  const prose=[];
  while((match=lines.exec(source))&&match[0]){
    const line=match[0].replace(/[\r\n]+$/,'');
    if(opened){
      const end=line.match(/^ {0,3}([~]+|[`]+)[ \t]*$/);
      if(end&&end[1][0]===opened.mark&&end[1].length>=opened.size){
        const body=source.slice(opened.body,match.index).replace(/(?:\r\n|\n|\r)$/,'');
        const format=opened.format??standalone(body)??types.get('txt');
        prose.push(source.slice(cursor,opened.start),add(body,format,opened.hint));
        cursor=match.index+line.length;
        opened=null;
      }
    }else{
      const start=line.match(/^ {0,3}(`{3,}|~{3,})(.*)$/);
      if(start&&!(start[1][0]==='`'&&start[2].includes('`'))){
        opened={start:match.index,body:lines.lastIndex,mark:start[1][0],size:start[1].length,...info(start[2],previous)};
      }
    }
    if(line.trim())previous=line;
  }
  prose.push(source.slice(cursor,opened?.start??source.length));
  let readable=prose.join('');
  const links=findLinks(readable);
  if(opened)readable+=source.slice(opened.start);
  const combined=opened?'':combine(parts);
  if(combined)readable=add(combined,types.get('html'),'',true)+'\n\n'+readable;
  return {links,files,prose:readable};
}
