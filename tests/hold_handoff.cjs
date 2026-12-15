'use strict';
// Feed the real bundled handlers, not a copy of their retiming algorithm.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {boot}=require('./bilingual_dom.cjs');
const demo=require('../godot/example.forgeframe.json');
const clone=()=>structuredClone(demo);
const frameInput=x=>x.$('inspectorContent').querySelector('input');
const current=x=>JSON.parse(x.project()).clips[0];
async function open(locale='en',data=clone()){
  const x=await boot({preference:locale});
  await x.load(JSON.stringify(data));assert.deepEqual(x.errors,[]);
  return x;
}
async function edit(x,index,value) {
  await x.$('frameTrack').children[index].click();
  const input=frameInput(x);input.value=String(value);await input.send('change');
}
async function range(x,first,last){
  await x.$('frameTrack').children[first].click();
  await x.$('frameTrack').children[last].send('click',{shiftKey:true});
}
async function roundTrip(x){
  const original=x.project(),{$,downloads}=x;
  await $('saveProject').click();
  const saved=await downloads.at(-1).blob.text();
  await x.load(JSON.stringify(demo));await x.load(saved);
  assert.equal(x.project(),original);
  await $('exportButton').click();await $('exportRuntime').click();
  assert.deepEqual(x.errors,[]);assert.equal(x.ctx.ForgeFrame.validate().ok,true);
  const exported=await downloads.at(-1).blob.text();
  assert.deepEqual(JSON.parse(exported),JSON.parse(original));
  return exported;
}
async function hold(locale){
  const x=await open(locale),{$,language,project}=x,initial=JSON.parse(project());
  await edit(x,0,.3125);await edit(x,1,7500);await edit(x,2,3.125);
  await range(x,0,2);
  const before=project();await $('fasterButton').click();
  const after=project(),c=current(x),C=x.ctx.FFCore;
  assert.deepEqual(c.frames.slice(0,3).map(f=>f.duration),[.25,6000,2.5]);
  assert.equal(C.frameStart(c,'sample-slash-f3'),6002.75);
  assert.equal(C.duration(c),6407.75);
  assert.deepEqual(c.events,initial.clips[0].events);
  assert.deepEqual(c.baseline,initial.clips[0].baseline);
  assert.deepEqual(JSON.parse(after).clips[1],initial.clips[1]);
  assert.deepEqual(JSON.parse(after).assets,initial.assets);
  assert.equal($('frameTrack').children[0].querySelector('.frame-duration').textContent,'0.25 ms');
  assert.match($('eventTrack').children[1].title,/6002\.75 ms/);
  await language(locale==='en'?'zh-CN':'en');await $('undoButton').click();assert.equal(project(),before);
  await $('redoButton').click();assert.equal(project(),after);await language(locale);
  const exported=await roundTrip(x);
  console.log(locale,'mixed holds → ×0.8 → switch → undo/redo → save → reopen → export:',[.25,6000,2.5],'ms; trail + sound 6002.75 ms.');
  return exported;
}
async function reuse(locale){
  const x=await open(locale),{$,project}=x,before=project();
  await $('frameTrack').children[3].click();
  const buttons=()=>$('inspectorContent').querySelector('.action-row').querySelectorAll('button');
  await buttons()[1].click();assert.equal(current(x).events.length,0);
  await $('frameTrack').children[2].click();await buttons()[0].click();
  const after=project(),c=current(x);
  assert.equal(c.frames.length,8);assert.notEqual(c.frames[3].id,'sample-slash-f3');
  assert.equal(c.events.length,0);assert.deepEqual(c.baseline,JSON.parse(before).clips[0].baseline);
  await $('undoButton').click();await $('undoButton').click();assert.equal(project(),before);
  await $('redoButton').click();await $('redoButton').click();assert.equal(project(),after);
  const exported=await roundTrip(x);
  assert.equal(JSON.parse(exported).clips[0].events.length,0);
  console.log(locale,'deleted pose 4 → inserted new pose 4 → undo ×2 → redo ×2 → save → reopen → export: no reattached events.');
  return exported;
}
module.exports={open,clone,frameInput,edit,range,current,hold,reuse};
if(require.main===module)(async()=>{
  for(const lang of ['zh-CN','en'])for(const [name,fn] of Object.entries({hold,reuse})){
    fs.writeFileSync(path.join(process.argv[2],lang+'-'+name+'.json'),await fn(lang),{flag:'wx'});
  }
})().catch(e=>{console.error(e);process.exitCode=1});
