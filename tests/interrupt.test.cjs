'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const C=require('../src/core.js'), data=require('../godot/example.forgeframe.json');
const original=()=>structuredClone(data.clips[0]);
test('interrupt just before strike cancels both timeline cues; no made-up hit',()=>{
 const c=original(), before=JSON.stringify(c), p=C.inspectInterrupt(c,289.999,'forced');
 assert.equal(p.decision,'stopped');assert.equal(p.frameIndex,2);
 assert.deepEqual(p.rows.map(r=>r.status),Array(6).fill('blocked'));
 assert.equal(JSON.stringify(c),before);
});
test('after entering frame 4: fired timeline cues stay, box closes now, no hit assumed',()=>{
 const p=C.inspectInterrupt(original(),290,'forced');
 assert.equal(p.frameIndex,3);assert.equal(p.beforeBoxes,1);assert.equal(p.afterBoxes,0);
 assert.deepEqual(p.rows.map(r=>r.status),['closed','fired','fired','whiff','whiff','whiff']);
 assert.deepEqual(p.rows.map(r=>[r.start,r.end]),Array(6).fill([290,375]));
 assert.equal(p.rows[0].id,'sample-slash-attack-window');
});
test('voluntary cancellation is denied before threshold, even at active hitbox',()=>{
 const c=original(),p=C.inspectInterrupt(c,374.999,'dodge');
 assert.equal(p.decision,'denied');assert.equal(p.afterBoxes,1);
 assert.deepEqual(p.rows.map(r=>r.status),['active','fired','fired','conditional','conditional','conditional']);
 assert.equal(C.inspectInterrupt(c,375,'dodge').beforeBoxes,0);
 assert.equal(C.inspectInterrupt(c,375,'forced').rows[0].status,'ended');
 assert.equal(C.inspectInterrupt(c,100,'dodge').rows[0].status,'pending');
});
test('fractional cancel threshold and end-exclusive timeline survive JSON and retiming',()=>{
 const c=original(); const t=c.settings.cancelAt*695;
 assert.equal(C.inspectInterrupt(c,t-0.0001,'dodge').decision,'denied');
 assert.equal(C.inspectInterrupt(c,t,'dodge').decision,'stopped');
 assert.equal(C.inspectInterrupt(c,695,'dodge').decision,'finished');
 c.frames[0].duration+=1;assert.equal(C.inspectInterrupt(c,t,'dodge').decision,'denied');
 c.settings.cancelAt=1;assert.equal(C.inspectInterrupt(c,695.999,'dodge').decision,'denied');
 c.settings.cancelAt=0;assert.equal(C.inspectInterrupt(c,0,'dodge').decision,'stopped');
});
test('one shot at t=0 is already fired; open-ended single-frame range, default trigger',()=>{
 const c=original();c.events=[{id:'a',type:'slash',frameId:c.frames[0].id},{id:'x',type:'hitbox',frameId:c.frames[0].id}];
 const p=C.inspectInterrupt(c,0,'forced');assert.equal(p.rows[0].status,'fired');assert.equal(p.rows[1].status,'closed');
 assert.equal(p.rows[1].end,120);assert.equal(C.inspectInterrupt(c,120,'forced').beforeBoxes,0);
 c.events=[];assert.deepEqual(C.inspectInterrupt(c,40,'dodge').rows,[]);
});
test('bad snapshot, malformed ranges and invalid probe times never produce a result',()=>{
 const c=original();
 for (const t of [-1,NaN,'300',Infinity,696])assert.throws(()=>C.inspectInterrupt(c,t,'forced'));
 assert.throws(()=>C.inspectInterrupt(c,300,'invalid'));
 assert.throws(()=>C.inspectInterrupt(null,0,'dodge'));
 c.events[0].frameId='missing';assert.throws(()=>C.inspectInterrupt(c,0,'forced'));
 c.events[0].frameId=c.frames[7].id;assert.throws(()=>C.inspectInterrupt(c,0,'forced'));
 c.events=[];c.frames[1].duration=0;assert.throws(()=>C.inspectInterrupt(c,0,'forced'));
});
