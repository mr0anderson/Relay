import test from 'node:test';
import assert from 'node:assert/strict';
import {extract} from '../ui/outputs.mjs';

const ticks=String.fromCharCode(96).repeat(3);
const block=(lang,body,mark=ticks)=>[mark+lang,body,mark].join('\n');
const sample='https://example.invalid/path';
const html='<!doctype html><html><head></head><body><p id="entry">Text</p></body></html>';

test('plain text stays intact and repeated HTTP(S) links prefer the Markdown label',()=>{
  const text='See '+sample+'. [Reference]('+sample+') and <http://example.invalid>.';
  assert.deepEqual(extract(text),{
    prose:text,files:[],links:[
      {label:'Reference',url:sample},
      {label:'http://example.invalid/',url:'http://example.invalid/'}
    ]
  });
  assert.deepEqual(extract(null),{prose:'',files:[],links:[]});
});

test('URL boundaries retain balanced parentheses, query strings and adjacent Markdown links',()=>{
  const a=sample+'_(test)?p=2&v=1',b=sample+'#section';
  assert.deepEqual(extract('[First]('+a+')[Second]('+b+' "Details")').links,[
    {label:'First',url:a},{label:'Second',url:b}
  ]);
  assert.equal(extract('('+sample+'_(one)).').links[0].url,sample+'_(one)');
});

test('rejects credentials, non-web schemes, broken authorities and control characters',()=>{
  const text=[
    '[Local](file:///report.txt)', 'data:text/plain,abc', 'javascript:void(0)',
    'ftp://example.invalid','//example.invalid','https://me:password@example.invalid',
    'https:///bad.invalid', 'https://a.invalid\\file', 'https://ex\u202eample.invalid',
    'https://', 'http://[', 'file:///path/https://example.invalid'
  ].join('\n');
  assert.deepEqual(extract(text).links,[]);
});

test('fences preserve internal line endings and replace code with download indications',()=>{
  const code='const a = 1;\r\nconst b = 2;';
  const text=['Summary',ticks+'javascript',code,ticks,'Done.'].join('\r\n');
  const result=extract(text,4);
  assert.deepEqual(result.files,[{name:'agent-04.js',content:code,mime:'text/javascript',kind:'script'}]);
  assert.equal(result.prose,'Summary\r\nDownload agent-04.js\r\nDone.');
  assert.equal(result.links.length,0);
});

test('supports tildes, nested shorter fences and incomplete trailing snippets without mislabeling links',()=>{
  const nested=block('json','{"inside":1}');
  const text=[sample,block('markdown',nested,ticks+'\u0060'),block('python','value = 1','~~~'),ticks+'js',sample+'/omitted'].join('\n');
  const {files,prose,links}=extract(text);
  assert.deepEqual(files.map(f=>f.name),['agent-01.md','agent-01.py']);
  assert.equal(files[0].content,nested);
  assert.ok(prose.endsWith(ticks+'js\n'+sample+'/omitted'));
  assert.deepEqual(links,[{label:sample,url:sample}]);
  assert.deepEqual(extract(block('js','const path = "'+sample+'";')).links,[]);
});

test('names from metadata and headings are unique, Windows-safe and have approved extensions',()=>{
  const result=extract([
    '### settings.json',block('json','{}'),
    block('json file=SETTINGS.json','{"x":0}'),
    block('python filename="../../NUL.py"','value=0'),
    block('js title="C:\\folder\\file with space.js"','const value=1;'),
    block('js file=hidden.exe.js','const value=2;'),
    block('unknown file=bad.exe','Unknown'),
    block('CON.md','Note')
  ].join('\n'),3);
  assert.deepEqual(result.files.map(f=>f.name),[
    'settings.json','SETTINGS-2.json','file-NUL.py','file-with-space.js','hidden-exe.js','agent-03.txt','file-CON.md'
  ]);
  for(const file of result.files)assert.match(file.name,/^[a-zA-Z0-9_-]+\.[a-z0-9]+$/);
  assert.equal(result.files[0].mime,'application/json');
  assert.equal(result.files[5].kind,'text');
});

test('raw full documents are inert file payloads, and incomplete or mixed text stays prose',()=>{
  for(const [text,kind,mime] of [
    [html,'html','text/html'],
    ['<?xml version="1.0"?>\n<svg></svg>','svg','image/svg+xml'],
    ['<svg/>','svg','image/svg+xml']
  ]){
    const value=extract(text,12);
    assert.deepEqual(value.files,[{name:'agent-12.'+kind,kind,mime,content:text}]);
    assert.deepEqual(value.links,[]);
    assert.doesNotMatch(value.prose,/<|>/);
  }
  for(const text of ['<html><body>Incomplete', 'Summary\n'+html, 'No file']){
    assert.deepEqual(extract(text),{links:[],files:[],prose:text});
  }
});

test('one page with matching local references keeps original files and adds one combined download',()=>{
  const markup=html.replace('</head>','<link rel="stylesheet" href="./layout.css"></head>')
    .replace('</body>','<script defer src="main.js"></script></body>');
  const css='p { margin: 0; }',js='const marker = "$&";';
  const text=[block('html index.html',markup),block('css layout.css',css),block('javascript main.js',js)].join('\n');
  const {files,prose}=extract(text,5);
  assert.deepEqual(files.map(f=>f.name),['combined-05.html','index.html','layout.css','main.js']);
  assert.equal(files[0].kind,'combined');
  assert.equal(files[0].mime,'text/html');
  assert.ok(files[0].content.includes(js));
  assert.ok(files[0].content.includes(css));
  assert.doesNotMatch(files[0].content,/src=|href=/);
  assert.deepEqual(files.slice(1).map(f=>f.content),[markup,css,js]);
  for(const f of files)assert.ok(prose.includes(f.name));
});

test('unlinked components can combine only when selectors visibly match the page',()=>{
  const text=[block('html',html),block('css','#entry { margin: 0 }'),block('js','const line = document.getElementById("entry");')].join('\n');
  assert.equal(extract(text).files[0].kind,'combined');
  assert.equal(extract(text.replace('#entry','#different')).files.length,3);
  assert.equal(extract(text.replace('#entry','#entryExtra')).files.length,3);
});

test('a complete, matching single-element component can be wrapped without modifying the source',()=>{
  const fragment='<p class="line">Sample</p>';
  const value=extract(block('html',fragment)+'\n'+block('css','.line { margin: 0; }'));
  assert.equal(value.files[0].kind,'combined');
  assert.equal(value.files[1].content,fragment);
  assert.ok(value.files[0].content.includes(fragment));
  assert.equal(extract(block('html',fragment.slice(0,-4))+'\n'+block('css','.line {}')).files.length,2);
});

test('ambiguous, externally dependent or conflicting components stay separate',()=>{
  const content='const x = 1;';
  for(const [markup,code] of [
    [html,content],
    [html.replace('</body>','<script src="'+sample+'.js"></script></body>'),content],
    [html.replace('</body>','<script src="other.js"></script></body>'),content],
    [html.replace('</body>','<script type="application/json" src="main.js"></script></body>'),content],
    [html.replace('</body>','<script src="main.js"></script></body>'),'const end = "</script>";']
  ]){
    const result=extract([block('html',markup),block('js main.js',code)].join('\n'));
    assert.equal(result.files.length,2);
    assert.deepEqual(result.links,[]);
    assert.ok(result.files.every(f=>f.kind!=='combined'));
  }
  const multiple=[block('html',html),block('css','#entry {}'),block('css','#entry {}')].join('\n');
  assert.equal(extract(multiple).files.length,3);
});
