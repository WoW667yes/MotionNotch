'use strict';
// Run the shipped editor's open/drag/save/reopen/export handlers, not a copy of
// the timing algorithm. Only paint, browser file I/O and storage are adapted.
const fs=require('node:fs'), path=require('node:path'), vm=require('node:vm'), assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..');
async function handoff(){
 const html=fs.readFileSync(path.join(root,'forgeframe.html'),'utf8');
 const js=html.match(/<script>([\s\S]*?)<\/script>/i)[1];
 const source=fs.readFileSync(path.join(root,'godot/example.forgeframe.json'),'utf8');
 const [asset]=Object.values(JSON.parse(source).assets);
 const nodes=new Map(), downloads=[], errors=[];
 function element(){return {listeners:{},style:{},dataset:{},classList:{toggle(){},add(){},remove(){}},children:[],textContent:'',value:'',
  addEventListener(k,fn){this.listeners[k]=fn},send(k,e={}){return this.listeners[k](e)},click(){return this.send('click')},
  setAttribute(k,v){this[k]=v},append(...args){this.children.push(...args)},replaceChildren(...args){this.children=[...args]}}}
 function get(id){assert.ok(html.includes('id="'+id+'"'),id);if(!nodes.has(id))nodes.set(id,element());return nodes.get(id)}
 const env=vm.createContext({TextEncoder,TextDecoder,console:{error:e=>errors.push(String(e))},performance:{now:()=>100},
  document:{getElementById:get,querySelectorAll:()=>[],addEventListener(){},createElement:element},addEventListener(){},
  decode:async data=>{assert.equal(data,asset.dataUrl);return {naturalWidth:asset.width,naturalHeight:asset.height}},
  save:data=>downloads.push(data)});
 vm.runInContext('globalThis.window=globalThis;',env);
 const boot=js.replace('const C = window.FFCore, IO = window.FFIO;',
   'const C=window.FFCore,IO={...window.FFIO,decodeImage:decode,download:save};').replace('  run(init);',`
   project=C.newProject();scheduleSave=notify=setThumb=renderInspector=()=>{};
   renderAll=()=>{ensureSelection();renderTimeline();};wireUI();
   globalThis.snapshot=()=>JSON.stringify(C.runtimeExport(project));
   globalThis.atlasEvents=()=>JSON.stringify(remapAtlasEvents(clip(),192,192,96,173));
 `);
 vm.runInContext(boot,env);
 async function open(raw){const el=get('projectFile');el.files=[{size:Buffer.byteLength(raw),text:async()=>raw}];await el.send('change');assert.deepEqual(errors,[])}
 get('timelineZoom').value='1';
 await open(source);
 const original=env.snapshot(),frames=get('frameTrack').children;
 const transfer=new Map(),dataTransfer={getData:k=>transfer.get(k),setData:(k,v)=>transfer.set(k,v)};
 frames[3].send('dragstart',{dataTransfer});frames[5].send('drop',{dataTransfer,preventDefault(){}});
 const reordered=env.snapshot(),labels=get('eventTrack').children.map(x=>[x.textContent,x.title]);
 assert.equal(JSON.parse(reordered).clips[0].frames[5].id,'sample-slash-f3');
 get('undoButton').click();assert.equal(env.snapshot(),original,'undo restores all original event metadata');
 get('redoButton').click();assert.equal(env.snapshot(),reordered,'redo restores precise edited project');
 await get('saveProject').click();assert.equal(downloads.length,1);
 await open(source);await open(downloads[0]);assert.equal(env.snapshot(),reordered,'stable through save and re-open');
 await get('exportRuntime').click();assert.equal(downloads.length,2);assert.deepEqual(errors,[]);
 assert.deepEqual(JSON.parse(downloads[1]),JSON.parse(reordered),'Godot export matches re-opened project');
 return {runtime:downloads[1],labels,atlas:JSON.parse(env.atlasEvents()),original:JSON.parse(original)};
}
module.exports=handoff;
if(require.main===module)handoff().then(({runtime})=>{
 const c=JSON.parse(runtime).clips[0];
 fs.writeFileSync(process.argv[2],runtime,{flag:'wx'});
 console.log('HTML open -> timeline drag 4 to 6 -> undo -> redo -> save -> re-open -> Godot export OK');
 for(const e of c.events)console.log(e.name+'/'+e.trigger+': '+e.frameId+' .. '+(e.endFrameId??'point'));
}).catch(e=>{console.error(e);process.exitCode=1});
