'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const C=require('../src/core.js'),source=require('../godot/example.forgeframe.json'),handoff=require('./event_handoff.cjs');
const mk=()=>C.runtimeExport(structuredClone(source)),at=(c,from,to)=>C.eventsBetween(c,from,to).map(e=>e.name);
test('one-shot events stay anchored to original pose when a stale end precedes it',()=>{
 const p=mk(), c=p.clips[0];C.reorderFrame(c,'sample-slash-f3',5);
 assert.equal(C.frameStart(c,'sample-slash-f3'),430);
 assert.deepEqual(at(c,0,429.999),[]);
 assert.deepEqual(at(c,429.999,430),['blade-trail','swing']);
 assert.deepEqual(at(c,430,695),[]);
 assert.ok(c.events.filter(e=>e.trigger==='timeline'&&e.type!=='hitbox').every(e=>e.frameId==='sample-slash-f3'&&e.endFrameId===null));
});
test('hitbox and hit-bound cues still span both original endpoints across recovery',()=>{
 const p=mk(),c=p.clips[0];C.reorderFrame(c,'sample-slash-f3',5);
 for(const e of c.events.filter(e=>e.type==='hitbox'||e.trigger==='hit'))assert.deepEqual([e.frameId,e.endFrameId],['sample-slash-f4','sample-slash-f3']);
 for(const [t,count] of [[289.999,0],[290,1],[409,1],[464.999,1],[465,0]])assert.equal(C.activeHitboxes(c,t).length,count);
 assert.equal(C.activeHitboxes(c,430,300).length,0,'RC4 silent-resume floor remains effective');
 assert.deepEqual(C.runtimeExport(JSON.parse(JSON.stringify(p))),p);
});
test('timeline conversion and omitted trigger defaults are consistent without migrating unrelated metadata',()=>{
 const p=mk(),c=p.clips[0], [box,slash,sound,spark,impact,stop]=c.events;
 delete slash.trigger;delete impact.trigger;spark.trigger='timeline';stop.trigger='timeline';
 C.reorderFrame(c,'sample-slash-f4',1);
 for(const e of [slash,sound,spark,stop])assert.equal(e.frameId,'sample-slash-f3');
 for(const e of [box,impact])assert.equal(e.frameId,'sample-slash-f4');
 assert.deepEqual(at(c,-1,695),['blade-trail','swing','contact','hitstop']);
 assert.deepEqual(at(C.runtimeExport(p).clips[0],-1,695),at(c,-1,695));
});
test('delete moved interval endpoint cannot erase an independent cue; limits and invalid imports remain strict',()=>{
 const p=mk(),c=p.clips[0];C.reorderFrame(c,'sample-slash-f3',5);
 C.removeFrame(c,'sample-slash-f4');
 assert.deepEqual(at(c,-1,695),['blade-trail','swing']);
 assert.ok(C.validateProject(p).ok);
 const q=mk();q.clips[0].events[1].endFrameId='missing';assert.equal(C.validateProject(q).ok,false);
 const r=mk();r.clips[0].events[0].endFrameId='sample-slash-f0';assert.equal(C.validateProject(r).ok,false);
});
test('built HTML file roundtrip, atlas remap, labels, AI timing and second clip agree',async()=>{
 const {runtime,labels,atlas,original}=await handoff(),p=JSON.parse(runtime),c=p.clips[0];
 assert.deepEqual(p.clips[1],original.clips[1]);assert.deepEqual(at(c,-1,429.999),[]);
 const point=atlas.filter(e=>e.trigger==='timeline'&&e.type!=='hitbox');
 assert.equal(point.length,2);assert.ok(point.every(e=>e.frameId==='sample-slash-f3'));
 for(const e of c.events.filter(e=>e.type==='hitbox'||e.trigger==='hit'))
  assert.deepEqual(atlas.filter(x=>x.sourceEventId===e.id).map(x=>x.frameId),['sample-slash-f4','sample-slash-f5','sample-slash-f3']);
 assert.deepEqual(C.aiRequest(p,c,'sample-slash-f3').timing.events,c.events);
 assert.match(labels[1][1],/430 ms/);assert.match(labels[0][1],/290.*465/);
});
test('two bundled clips: all 112 nontrivial single-frame moves preserve anchors, windows and unrelated data through JSON',()=>{
 const canonical=mk();let moves=0;
 for(const [ci,origin] of canonical.clips.entries()){
  for(const [i,frame] of origin.frames.entries())for(let dest=0;dest<origin.frames.length;dest++){
   if(i===dest)continue;
   const p=structuredClone(canonical);assert.equal(C.reorderFrame(p.clips[ci],frame.id,dest),true);
   const q=JSON.parse(JSON.stringify(C.runtimeExport(p))),c=q.clips[ci];
   assert.deepEqual(q.clips[1-ci],canonical.clips[1-ci]);assert.deepEqual(c.settings,origin.settings);
   assert.deepEqual(c.baseline,origin.baseline);assert.equal(c.events.length,origin.events.length);
   const order=c.frames.map(x=>x.id);assert.equal(order[dest],frame.id);
   for(const [n,e] of origin.events.entries()){
    const expected={...e},start=order.indexOf(e.frameId),last=order.indexOf(e.endFrameId);
    if(e.endFrameId&&last<start){
     if(e.type==='hitbox'||e.trigger==='hit'){expected.frameId=e.endFrameId;expected.endFrameId=e.frameId;}
     else expected.endFrameId=null;
    }
    assert.deepEqual(c.events[n],expected);
    if(e.type!=='hitbox'&&e.trigger==='timeline'){
     const wanted=c.frames.slice(0,start).reduce((sum,f)=>sum+f.duration,0);
     assert.equal(C.eventTime(c,c.events[n]),wanted);
     assert.equal(C.eventsBetween(c,wanted-.125,wanted).filter(x=>x.id===e.id).length,1);
     assert.equal(C.eventsBetween(c,wanted,C.duration(c)).filter(x=>x.id===e.id).length,0);
    }
   }
   moves++;
  }
 }
 assert.equal(moves,112);
});
