'use strict';
// Small adapter for the shipped page and its own handlers. Not a browser:
// storage, file selection, decoded sizes, layout, RAF and canvas are controlled.
// The exporter, parser, state, translation bindings, dialogs, event dispatch
// inside the app and the generated JavaScript are not replaced.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const assert=require('node:assert/strict'),z=require('node:zlib');
const root=path.resolve(__dirname,'..');
const pngCache=new Map();
function blankPNG(w,h){
  const id=w+'x'+h;
  if(!pngCache.has(id)){
    const u=n=>{const b=Buffer.alloc(4);b.writeUInt32BE(n);return b};
    function chunk(kind,payload){
      const data=Buffer.concat([Buffer.from(kind),payload]);let c=0xffffffff;
      for(const byte of data){c^=byte;for(let i=0;i<8;i++)c=c&1?0xedb88320^(c>>>1):c>>>1}
      return Buffer.concat([u(payload.length),data,u((c^0xffffffff)>>>0)]);
    }
    pngCache.set(id,Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),
      chunk('IHDR',Buffer.concat([u(w),u(h),Buffer.from([8,6,0,0,0])])),
      chunk('IDAT',z.deflateSync(Buffer.alloc(h*(4*w+1)))),chunk('IEND',Buffer.alloc(0))]));
  }
  return pngCache.get(id);
}
function match(el,q){
  if(q.startsWith('.'))return el.className.split(' ').includes(q.slice(1));
  if(q.startsWith('[data-'))return Object.hasOwn(el.attrs,q.slice(1,-1));
  if(q==='dialog[open]')return el.tagName==='DIALOG'&&el.open;
  return el.tagName===q.toUpperCase();
}
async function boot({preference=null,deny=false,htmlPath=path.join(root,'forgeframe.html')}={}){
  const page=fs.readFileSync(htmlPath,'utf8');
  const js=page.match(/<script>([\s\S]*?)<\/script>/i)[1];
  const notices=[],errors=[],wrote=[],downloads=[],blobs=new Map(),timers=new Map(),frames=new Map();
  let serial=0,stagePaint=[];
  const text=s=>({nodeType:3,nodeValue:String(s),get textContent(){return this.nodeValue}});
  class N {
    constructor(tag){
      this.nodeType=1;this.tagName=tag.toUpperCase();this.childNodes=[];this.attrs={};this.style={};
      this.className='';this.dataset={};this.listeners={};this.isConnected=true;this.hidden=false;
      this._value='';this._default='';this.open=false;this.width=300;this.height=150;
      this.classList={toggle:(c,want)=>{const a=new Set(this.className.split(' ').filter(Boolean));if(want??!a.has(c))a.add(c);else a.delete(c);this.className=[...a].join(' ')},
        add:c=>this.classList.toggle(c,true),remove:c=>this.classList.toggle(c,false)};
    }
    get value(){return this._value}
    set value(v){this.dirty=true;this._value=String(v)}
    get defaultValue(){return this._default}
    set defaultValue(v){this._default=String(v);if(!this.dirty)this._value=String(v)}
    get children(){return this.childNodes.filter(n=>n.nodeType===1)}
    get textContent(){return this.childNodes.map(n=>n.textContent).join('')}
    set textContent(s){this.replaceChildren(String(s))}
    setAttribute(k,v){
      this.attrs[k]=String(v);
      if(k.startsWith('data-'))this.dataset[k.slice(5).replace(/-([a-z])/g,(_,c)=>c.toUpperCase())]=v;
      else if(k==='class')this.className=v;
      else if(k==='value')this.defaultValue=v;
      else if(['hidden','checked','selected','disabled'].includes(k))this[k]=true;
      else this[k]=v;
    }
    getAttribute(k){return this.attrs[k]??null}
    append(...xs){for(const x of xs){const n=x?.nodeType?x:text(x);n.parentNode=this;this.childNodes.push(n)}}
    appendChild(x){this.append(x);return x}
    replaceChildren(...xs){this.childNodes=[];this.append(...xs)}
    remove(){this.isConnected=false;const p=this.parentNode;if(p)p.childNodes=p.childNodes.filter(x=>x!==this)}
    all(){return this.children.flatMap(x=>[x,...x.all()])}
    querySelectorAll(q){return this.all().filter(x=>match(x,q))}
    querySelector(q){return this.querySelectorAll(q)[0]||null}
    addEventListener(k,f){(this.listeners[k]??=[]).push(f)}
    async send(k,props={}){for(const f of this.listeners[k]||[])await f({target:this,currentTarget:this,preventDefault(){},...props});await new Promise(r=>setImmediate(r))}
    click(){
      if(this.tagName==='A'&&this.download)downloads.push({name:this.download,blob:blobs.get(this.href)});
      return this.send('click');
    }
    close(){this.open=false;return this.send('close')}
    showModal(){this.open=true}
    focus(){}
    getBoundingClientRect(){return {x:0,y:0,left:0,top:0,width:840,height:450}}
    getContext(){
      return new Proxy({canvas:this,createRadialGradient:()=>({addColorStop(){}}),
        getImageData:(_x,_y,w,h)=>({data:new Uint8ClampedArray(w*h*4)}),
        fillText:s=>stagePaint.push(String(s))},{get:(obj,key)=>obj[key]??(()=>{})});
    }
    toDataURL(){return 'data:image/png;base64,'+blankPNG(this.width,this.height).toString('base64')}
    toBlob(cb){cb(new Blob([blankPNG(this.width,this.height)],{type:'image/png'}))}
  }
  const doc=new N('doc'),stack=[doc];
  // Only decode the simple syntax used by this project's checked-in shell.
  const shell=page.replace(/<!--[\s\S]*?-->|<!doctype[^>]*>|<(style|script)>[\s\S]*?<\/\1>/gi,'');
  for(const [s] of shell.matchAll(/<[^>]+>|[^<]+/g)){
    const p=stack.at(-1);
    if(s.startsWith('</')){assert.equal(stack.pop().tagName,s.slice(2,-1).toUpperCase());continue}
    if(!s.startsWith('<')){p.append(text(s));continue}
    const tag=s.match(/^<([a-z0-9]+)/i)[1],n=new N(tag);
    for(const [,k,v] of s.slice(tag.length+1).matchAll(/\s+([\w-]+)(?:="([^"]*)")?/g))n.setAttribute(k,v??'');
    p.append(n);if(!['input','meta','img','br','link'].includes(tag))stack.push(n);
    if(tag==='body')doc.body=n;if(tag==='html')doc.documentElement=n;
    if(tag==='option'&&(!p.children.slice(0,-1).length||n.selected))p.defaultValue=n.value;
  }
  assert.equal(stack.length,1);
  doc.getElementById=id=>doc.all().find(n=>n.id===id)||null;
  doc.createTextNode=text;doc.createElement=tag=>new N(tag);
  const $=id=>{const n=doc.getElementById(id);assert.ok(n,'missing control: '+id);return n};
  assert.ok($('languageSelect'));
  class FakeImage{
    set src(url){if(!url)return;const b=Buffer.from(url.split(',')[1],'base64');this.naturalWidth=this.width=b.readUInt32BE(16);this.naturalHeight=this.height=b.readUInt32BE(20);queueMicrotask(()=>this.onload?.())}
  }
  class Reader{async readAsDataURL(f){this.result='data:'+f.type+';base64,'+Buffer.from(await f.arrayBuffer()).toString('base64');this.onload()}}
  const ctx=vm.createContext({TextEncoder,TextDecoder,Blob,atob,btoa,Image:FakeImage,HTMLImageElement:FakeImage,FileReader:Reader,
    // A deterministic clock only advances on an explicit frame() call.
    performance:{now:()=>100},document:doc,devicePixelRatio:1,
    console:{error:e=>errors.push(e.message||String(e)),warn:msg=>notices.push(msg),log(){}},
    URL:{createObjectURL:b=>{const u='blob:test-'+(++serial);blobs.set(u,b);return u},revokeObjectURL:u=>blobs.delete(u)},
    localStorage:{getItem(k){assert.equal(k,'motionnotch.ui.language.v1');if(deny)throw Error('storage blocked');return preference},
      setItem(k,v){if(deny)throw Error('storage blocked');wrote.push([k,v]);preference=v}},
    addEventListener(){},clearTimeout:i=>timers.delete(i),setTimeout:(fn,ms)=>{timers.set(++serial,[fn,ms]);return serial},
    requestAnimationFrame:f=>{frames.set(++serial,f);return serial},cancelAnimationFrame:i=>frames.delete(i),
    confirm:s=>{notices.push(s);return true},prompt:(s,v)=>{notices.push(s);return v}});
  vm.runInContext('globalThis.window=globalThis;',ctx);
  // Keep the real startup, await it, expose a read-only view of transient state.
  vm.runInContext(js.replace('  run(init);',
    '  globalThis.observe=()=>JSON.stringify({undo:undo.length,redo:redo.length,compareTime,probeFloor,paused,executed:[...executed],effects,selectedEventId,playing,hitCount,freeze,playTime,targetHealth});globalThis.started=run(init);'),ctx);
  await ctx.started;await new Promise(r=>setImmediate(r));
  assert.deepEqual(errors,[]);assert.ok(ctx.ForgeFrame);
  const project=()=>JSON.stringify(ctx.ForgeFrame.snapshot());
  const state=()=>JSON.stringify([project(),ctx.ForgeFrame.status(),ctx.observe(),downloads.length,[...timers.values()].filter(x=>x[1]===600).length]);
  async function language(code){
    const before=state();$('languageSelect').value=code;await $('languageSelect').send('change');
    assert.equal(state(),before,'locale must not mutate the scene, playback state, history, downloads or autosave');
    assert.equal(doc.documentElement.lang,code);
  }
  async function frame(ms){stagePaint=[];for(const [id,fn] of [...frames]){frames.delete(id);await fn(ms)}return stagePaint.slice()}
  async function load(raw){const input=$('projectFile');input.files=[{size:Buffer.byteLength(raw),text:async()=>raw}];await input.send('change')}
  const action=(field,value)=>doc.all().find(n=>n.dataset[field]===value);
  return {root,ctx,doc,$,errors,notices,wrote,downloads,project,state,language,frame,load,action};
}
async function replay(locale){
  const x=await boot({preference:locale}),{$,doc,ctx,load,project,errors,downloads,language}=x;
  const source=fs.readFileSync(path.join(root,'godot/example.forgeframe.json'),'utf8');
  assert.equal(doc.documentElement.lang,locale);
  await load(source);assert.deepEqual(errors,[]);
  const before=project(),cards=$('frameTrack').children,transfer=new Map(),dataTransfer={getData:k=>transfer.get(k),setData:(k,v)=>transfer.set(k,v)};
  await cards[3].send('dragstart',{dataTransfer});await cards[5].send('drop',{dataTransfer});
  const edited=project();assert.notEqual(edited,before);
  assert.match($('eventTrack').children.map(n=>n.title).join(' '),locale==='en'?/Once · 430 ms/:/单次 · 430 ms/);
  await language(locale==='en'?'zh-CN':'en');
  await $('undoButton').click();assert.equal(project(),before);
  assert.match($('toast').textContent,locale==='en'?/已撤销：重排画面/:/Undone: Reorder frames/);
  await $('redoButton').click();assert.equal(project(),edited);
  await language(locale);
  await $('saveProject').click();assert.equal(downloads.length,1);
  await load(source);await load(await downloads[0].blob.text());assert.equal(project(),edited);
  await $('exportButton').click();await $('exportRuntime').click();
  assert.equal(downloads.length,2);assert.deepEqual(errors,[]);
  const output=await downloads.at(-1).blob.text();
  assert.deepEqual(JSON.parse(output),JSON.parse(edited));
  assert.equal(output,fs.readFileSync(path.join(root,'examples/reordered.forgeframe.json'),'utf8'));
  assert.equal(ctx.ForgeFrame.validate().ok,true);
  return output;
}
module.exports={boot,replay};
if(require.main===module)(async()=>{
  for (const lang of ['zh-CN','en']){
    const runtime=await replay(lang);
    fs.writeFileSync(path.join(process.argv[2],lang+'.json'),runtime,{flag:'wx'});
    console.log(lang,'open → drag 4 to 6 → switch → undo → redo → switch back → save → re-open → export: OK');
  }
})().catch(e=>{console.error(e);process.exitCode=1});
