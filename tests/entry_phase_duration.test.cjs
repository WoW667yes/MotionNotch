'use strict';
// Delivered HTML event wiring, minimal DOM adapter only (not real browser layout).
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
test('packaged phase panel: open, exact readout, invalid/no-op, apply, undo, redo and stale snapshot',()=>{
 const html=fs.readFileSync(path.join(__dirname,'../forgeframe.html'),'utf8');
 const js=html.match(/<script>\s*([\s\S]*?)<\/script>/i)[1], elements=new Map();
 const get=id=>{assert.ok(html.includes('id="'+id+'"'),'control exists: '+id);if(!elements.has(id))elements.set(id,element());return elements.get(id)};
 function element(tag='',style='',text=''){return{tag,className:style,textContent:text,value:'',style:{},children:[],handlers:{},open:false,focus(){},showModal(){this.open=true},close(){this.open=false},append(n){this.children.push(n)},replaceChildren(){this.children=[]},
 addEventListener(t,fn){this.handlers[t]=fn},dispatch(t,e={}){this.handlers[t](e)},click(){this.dispatch('click')}}}
 const env=vm.createContext({console,$:get,el:element,fixture:fs.readFileSync(path.join(__dirname,'../godot/example.forgeframe.json'),'utf8'),note:''});
 vm.runInContext(js.split('\n;\n')[0],env);
 const extract=k=>{const m=js.match(new RegExp('^  function '+k+'\\(','m'));assert.ok(m);let e=js.indexOf('\n  function ',m.index+5);const ae=js.indexOf('\n  async function ',m.index+5);if(ae!==-1&&(e===-1||ae<e))e=ae;return js.slice(m.index,e)};
 vm.runInContext("const C=FFCore,phaseNames={ready:'准备',windup:'蓄势',strike:'出刃',recover:'收势'};let project=JSON.parse(fixture),selectedId=project.clips[0].frames[0].id,selection=new Set(),playTime=0,undo=[],redo=[],baselineRevision=0;function clip(){return project.clips.find(c=>c.id===project.activeClipId)};const quiet=()=>{};let stop=quiet,ensureSelection=quiet,scheduleSave=quiet,renderAll=quiet;const thumbCache=new Map(),imageCache=new Map();function notify(s){note=s}"+['wirePhaseEditor','commit','history'].map(extract).join('\n')+';wirePhaseEditor();',env);
 const v=x=>vm.runInContext(x,env),before=v('JSON.stringify(project)'),reset=()=>get('phaseDialog').close();
 get('openPhaseEditor').click();assert.equal(get('phaseDialog').open,true);
 assert.match(get('phaseSummary').textContent,/695 ms · 4/);
 assert.equal(get('phaseList').children.length,4);assert.match(get('phaseList').children[0].textContent,/290 ms/);
 assert.equal(get('phaseBar').children.length,4);assert.ok(Math.abs(get('phaseBar').children.reduce((sum,x)=>sum+Number(x.style.flexGrow),0)-1)<1e-10);
 assert.equal(get('phaseTarget').value,'290');
 get('applyPhase').click();assert.equal(v('undo.length'),0);
 for(const target of ['', '2', '410.25','9000000']){
   get('phaseTarget').value=target;get('applyPhase').click();assert.equal(v('JSON.stringify(project)'),before);assert.equal(v('undo.length'),0);assert.match(get('phaseHint').textContent,/帧|整数/);
 }
 get('phaseTarget').value='410';get('applyPhase').click();
 assert.equal(v('C.duration(clip())'),815);assert.equal(v('undo.length'),1);assert.match(get('phaseHint').textContent,/已将蓄势调整为 410 ms/);assert.match(get('phaseSummary').textContent,/815 ms/);
 const applied=v('JSON.stringify(project)');reset();v("history('undo')");assert.equal(v('JSON.stringify(project)'),before);v("history('redo')");assert.equal(v('JSON.stringify(project)'),applied);
 get('openPhaseEditor').click();v('project.activeClipId=project.clips[1].id');get('phaseTarget').value='500';get('applyPhase').click();assert.match(get('phaseHint').textContent,/当前动作已变化/);assert.equal(v('undo.length'),1);reset();
 v('project.activeClipId=project.clips[0].id');get('openPhaseEditor').click();
 get('phaseList').value=get('phaseList').children[1].value;get('phaseList').dispatch('change');
 assert.equal(get('phaseTarget').value,'85');get('phaseTarget').value='31';let prevent=false;get('phaseTarget').dispatch('keydown',{key:'Enter',isComposing:true,preventDefault(){prevent=true}});assert.equal(v('C.duration(clip())'),815);assert.equal(prevent,false);
 get('phaseTarget').dispatch('keydown',{key:'Enter',isComposing:false,preventDefault(){prevent=true}});assert.equal(prevent,true);assert.equal(v('C.duration(clip())'),761);assert.equal(v('undo.length'),2);
});
