'use strict';
// Actual distributed control handlers with a small element adapter, not rendering QA.
const test=require('node:test'), assert=require('node:assert/strict'), vm=require('node:vm'), fs=require('node:fs'), path=require('node:path');
const html=fs.readFileSync(path.join(__dirname,'../forgeframe.html'),'utf8');
const js=html.match(/<script>\s*([\s\S]*?)<\/script>/i)[1];
function setup(){
 const nodes=new Map();
 function el(tag='',className='',textContent=''){
  return {tag,className,textContent,style:{},listeners:{},value:'',children:[],open:false,
   addEventListener(k,fn){this.listeners[k]=fn},send(k){this.listeners[k]()},click(){this.send('click')},
   append(...args){this.children.push(...args)},replaceChildren(...args){this.children=[...args]},
   showModal(){this.open=true},close(){this.open=false},focus(){},setAttribute(k,v){this[k]=v}
  };
 }
 const get=id=>{
  assert.ok(html.includes('id="'+id+'"'),'missing control: '+id);
  if(!nodes.has(id))nodes.set(id,el());return nodes.get(id);
 };
 const sandbox=vm.createContext({el,$:get,fixture:fs.readFileSync(path.join(__dirname,'../godot/example.forgeframe.json'),'utf8'),message:''});
 const run=s=>vm.runInContext(s,sandbox);
 run(js.split('\n;\n')[0]);
 assert.match(js,/\bwireInterrupt\(\);/);
 const ui=js.split('  function wireInterrupt() {')[1].split('\n  function ')[0];
 run("const C=FFCore;let project=JSON.parse(fixture),playTime=0,selectedId='',paused=false,probeFloor=-1;const clip=()=>project.clips.find(c=>c.id===project.activeClipId); function stop(x){paused=x};function changeFrame(id){selectedId=id};function setThumb(im,f){im.src=f.id};function notify(s){message=s};const phaseNames={windup:'蓄势',strike:'出刃',recover:'收势'}, eventNames={hitbox:'攻击框'};function wireInterrupt() {"+ui+"\nwireInterrupt();");
 return {get,run};
}
test('actual HTML: interrupt, failed dodge, exact cancel, go to source frame without editing',()=>{
 const {get,run}=setup(), before=run('JSON.stringify(project)');
 get('openInterrupt').click();assert.ok(get('interruptDialog').open);assert.equal(run('paused'),true);
 assert.equal(get('interruptTime').value,'290');assert.equal(get('interruptTrack').children.length,6);
 assert.match(get('interruptResult').textContent,/攻击框 1 → 0/);
 assert.equal(get('interruptPose').children[0].src,'sample-slash-f3');
 get('interruptMode').value='dodge';get('interruptMode').send('change');
 assert.match(get('interruptResult').textContent,/攻击框 1 → 1/);
 get('interruptThreshold').click();assert.equal(+get('interruptTime').value,695*.74);
 assert.match(get('interruptResult').textContent,/闪避成功/);
 get('interruptRange').value='375';get('interruptRange').send('input');
 assert.match(get('interruptResult').textContent,/攻击框 0 → 0/);
 assert.equal(get('interruptPose').children[0].src,'sample-slash-f5');
 get('interruptJump').click();assert.equal(get('interruptDialog').open,false);
 assert.equal(run('selectedId'),'sample-slash-f5');assert.equal(run('JSON.stringify(project)'),before);
});
test('invalid times, changed clip and empty selection fail closed; no stale details',()=>{
 const {get,run}=setup();get('openInterrupt').click();
 for(const input of ['','999','-1']){
  get('interruptTime').value=input;get('interruptTime').send('input');
  assert.equal(get('interruptJump').disabled,true);assert.equal(get('interruptTrack').children.length,0);
  assert.equal(get('interruptPose').children.length,0);assert.match(get('interruptResult').textContent,/毫秒/);
 }
 get('interruptFirst').click();assert.equal(get('interruptJump').disabled,false);
 run('project.activeClipId=project.clips[1].id');get('interruptJump').click();
 assert.equal(run('selectedId'),'');assert.match(get('interruptResult').textContent,/变化/);
 get('interruptDialog').close();run('project.clips=[]');get('openInterrupt').click();
 assert.equal(get('interruptDialog').open,false);assert.match(run('message'),/动作/);
});
test('large clips are paged, event names treated as text, last page and no events',()=>{
 const {get,run}=setup();run("clip().events=Array.from({length:51},(_,i)=>({...clip().events[0],id:'x'+i,name:'<img>'+i}))");
 get('openInterrupt').click();assert.equal(get('interruptTrack').children.length,24);
 assert.equal(get('interruptTrack').children[0].children[0].textContent,'<img>0');
 get('interruptNext').click();get('interruptNext').click();assert.equal(get('interruptTrack').children.length,3);
 assert.equal(get('interruptNext').disabled,true);get('interruptPrev').click();assert.equal(get('interruptTrack').children.length,24);
 get('interruptDialog').close();run('clip().events=[]');get('openInterrupt').click();
 assert.equal(get('interruptFirst').disabled,true);assert.match(get('interruptPage').textContent,/暂无/);
});
test('actual bundled beginner demo clip: default first box, gap to dodge, end; paint adapter only',async()=>{
 const {get,run}=setup();
 const demo=js.split('  async function demoProject() {')[1].split('\n  function changeFrame')[0];
 await run("const window={},ctx={save(){},restore(){},translate(){},beginPath(){},rect(){},clip(){}};const document={createElement(){return {getContext:()=>ctx,toDataURL:()=>''}}};async function addAsset(){return 'sprite'}; function paintDemoPose(){};async function demoProject() {"+demo+"\ndemoProject()");
 get('openInterrupt').click();assert.equal(get('interruptTime').value,'305');
 assert.match(get('interruptResult').textContent,/攻击框 1 → 0/);
 get('interruptMode').value='dodge';get('interruptMode').send('change');
 assert.match(get('interruptResult').textContent,/再等 299.8 ms · 攻击框 1 → 1/);
 get('interruptThreshold').click();assert.equal(get('interruptTime').value,'604.8');
 assert.match(get('interruptResult').textContent,/闪避成功/);
 get('interruptTime').value='840';get('interruptTime').send('input');
 assert.match(get('interruptResult').textContent,/动作已结束/);
});
test('actual HTML: scrub is inert; silent location passes exact time only on request; no endpoint restart',()=>{
 const {get,run}=setup();
 run("let calls=[];changeFrame=(...a)=>calls.push(a)");
 get('openInterrupt').click();
 for(const t of [0,329.375,695,290,290,300.125]){
   get('interruptRange').value=String(t);get('interruptRange').send('input');
   assert.equal(run('calls.length'),0);
   assert.equal(get('interruptSeek').disabled,t===695);
 }
 get('interruptSeek').click();assert.equal(run('JSON.stringify(calls)'),'[["sample-slash-f3",false,300.125]]');
 get('openInterrupt').click();get('interruptTime').value='695';get('interruptTime').send('input');get('interruptSeek').click();
 assert.equal(run('calls.length'),1);assert.equal(get('interruptDialog').open,true);
 get('interruptTime').value='';get('interruptTime').send('input');assert.equal(get('interruptSeek').disabled,true);
});
test('actual HTML flow: range -> quiet seek -> continue -> no old damage, exact next boundary only',()=>{
 // Execute the shipped app closure; replace startup/paint and audio I/O only.
 const nodes=new Map(),element=()=>({listeners:{},style:{},classList:{toggle(){}},children:[],value:'',open:false,
  addEventListener(k,fn){this.listeners[k]=fn},send(k){this.listeners[k]()},click(){this.send('click')},
  setAttribute(k,v){this[k]=v},append(...args){this.children.push(...args)},replaceChildren(...args){this.children=[...args]},
  showModal(){this.open=true},close(){this.open=false;this.listeners.close?.()}});
 const get=id=>{assert.ok(html.includes('id="'+id+'"'),id);if(!nodes.has(id))nodes.set(id,element());return nodes.get(id)};
 const env=vm.createContext({input:fs.readFileSync(path.join(__dirname,'../godot/example.forgeframe.json'),'utf8'),
   performance:{now:()=>1000},document:{getElementById:get,createElement:element,querySelectorAll:()=>[],addEventListener(){}},
   addEventListener(){},TextEncoder,TextDecoder,feedback:[]});
 vm.runInContext('globalThis.window=globalThis;',env);
 vm.runInContext(js.replace('  run(init);',`  project=JSON.parse(input);selectedId=clip().frames[0].id;initialized=true;
  setThumb=()=>{};renderTimeline=()=>{};renderInspector=()=>{};sound=(s)=>feedback.push(s);
  wireUI();globalThis.probe={advance,read:()=>({playTime,paused,playing,hitCount,freeze,fx:effects.length,undo:undo.length,selectedId})};`),env);
 const p=env.probe;
 get('targetToggle').checked=true;
 get('openInterrupt').click();
 for(const t of [375,0,290,310.125]){get('interruptRange').value=String(t);get('interruptRange').send('input')}
 assert.equal(p.read().playTime,0);assert.equal(p.read().hitCount,0);assert.equal(env.feedback.length,0);
 get('interruptSeek').click();
 assert.equal(get('interruptDialog').open,false);assert.equal(get('playButton').textContent,'继续');
 assert.equal(p.read().playTime,310.125);assert.equal(p.read().paused,true);assert.equal(p.read().undo,0);
 assert.match(get('timeDisplay').textContent,/310\.125/);get('playButton').click();p.advance(40);
 assert.equal(p.read().playTime,350.125);assert.equal(p.read().hitCount,0);assert.equal(p.read().freeze,0);
 assert.equal(p.read().fx,0);assert.equal(env.feedback.length,0);
 get('openInterrupt').click();get('interruptTime').value='289.875';get('interruptTime').send('input');get('interruptSeek').click();
 get('playButton').click();p.advance(.125);
 assert.equal(p.read().playTime,290);assert.equal(p.read().hitCount,1);assert.equal(p.read().freeze,45);
 assert.deepEqual([...env.feedback],['swing','hit']);p.advance(45);assert.equal(p.read().hitCount,1);assert.equal(env.feedback.length,2);
});
