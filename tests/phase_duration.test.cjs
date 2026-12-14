'use strict';
const test=require('node:test'),assert=require('node:assert/strict'), C=require('../src/core.js');
const original=require('../godot/example.forgeframe.json');
const sample=()=>C.clone(original);
function appendPlan(c,p){const byId=new Map(p.map(x=>[x.frameId,x.durationMs]));for(const f of c.frames)if(byId.has(f.id))f.duration=byId.get(f.id);}
test('contiguous phase runs use real half-open milliseconds; repeated names remain separate',()=>{
  const c=sample().clips[0];c.frames[5].phase='windup';
  const r=C.phaseRuns(c);
  assert.deepEqual(r.map(x=>[x.phase,x.count,x.startMs,x.durationMs]),[['windup',3,0,290],['strike',2,290,85],['windup',1,375,90],['recover',1,465,140],['ready',1,605,90]]);
  assert.equal(r[2].firstId,c.frames[5].id);assert.equal(r[2].lastId,r[2].firstId);assert.deepEqual(C.phaseRuns(null),[]);
});
test('one integer phase target leaves source untouched, preserves pose identity and moves exact event boundary',()=>{
  const p=sample(),c=p.clips[0],before=C.clone(p),run=C.phaseRuns(c)[0];
  const plan=C.planPhaseDuration(c,run.firstId,run.lastId,410);
  assert.deepEqual(p,before);assert.equal(plan.reduce((s,x)=>s+x.durationMs,0),410);
  assert.ok(plan[0].durationMs>plan[1].durationMs && plan[1].durationMs>plan[2].durationMs);
  appendPlan(c,plan);assert.equal(C.duration(c),815);assert.equal(C.eventTime(c,c.events[0]),410);
  assert.equal(C.frameAt(c,409).index,2);assert.equal(C.frameAt(c,410).index,3);
  assert.equal(C.activeHitboxes(c,409).length,0);assert.equal(C.activeHitboxes(c,410).length,1);
  assert.equal(C.activeHitboxes(c,494).length,1);assert.equal(C.activeHitboxes(c,495).length,0);
  const clean=C.runtimeExport(p);
  assert.deepEqual(clean.clips[0].events,before.clips[0].events);
  const after=C.clone(p);after.clips[0].frames.forEach((f,i)=>f.duration=before.clips[0].frames[i].duration);
  assert.deepEqual(after,before);
});
test('rescaling minimum one millisecond, exact sum and no-op preserve valid tiny source frame durations',()=>{
  const c=sample().clips[0];c.frames[0].duration=.2;c.frames[1].duration=.3;c.frames[2].duration=.5;
  const r=C.phaseRuns(c)[0], id=[r.firstId,r.lastId];
  assert.deepEqual(C.planPhaseDuration(c,...id,1),[]);
  assert.deepEqual(C.planPhaseDuration(c,...id,3).map(x=>x.durationMs),[1,1,1]);
  for(let n=4;n<=150;n++){const p=C.planPhaseDuration(c,...id,n);assert.equal(p.reduce((s,x)=>s+x.durationMs,0),n);assert.ok(p.every(x=>x.durationMs>=1&&Number.isInteger(x.durationMs)));}
  assert.equal(c.frames[0].duration,.2);
});
test('rejected stale/invalid/excess targets do not alter the source or adjacent runs',()=>{
  const c=sample().clips[0];const r=C.phaseRuns(c)[0], id=[r.firstId,r.lastId];const b=C.clone(c);
  for(const v of [0,-1,2,1.25,NaN,Infinity,1e9,'20',180000])assert.throws(()=>C.planPhaseDuration(c,...id,v));
  assert.throws(()=>C.planPhaseDuration(c,r.firstId,c.frames[1].id,200));
  assert.deepEqual(c,b);
  c.frames[1].phase='ready';assert.throws(()=>C.planPhaseDuration(c,...id,200));
});
test('full duration quota verified before edits, phase equality and bounds respected',()=>{
  const c=sample().clips[0],r=C.phaseRuns(c)[0];const f=c.frames[0];
  c.frames=Array.from({length:60},(_,i)=>({...f,id:'big'+i,phase:i%2?'strike':'ready',duration:60000}));c.frames[0].duration=59999;
  assert.throws(()=>C.planPhaseDuration(c,'big0','big0',60001));
  assert.deepEqual(C.planPhaseDuration(c,'big0','big0',60000),[{frameId:'big0',durationMs:60000}]);
  c.frames.push({...f,id:'last',phase:'windup',duration:1});
  assert.throws(()=>C.planPhaseDuration(c,'big0','big0',60000));
});
