'use strict';
const test=require('node:test'), assert=require('node:assert/strict'), fs=require('node:fs');
const C=require('../src/core.js');
const fixture=()=>JSON.parse(fs.readFileSync(__dirname+'/../godot/example.forgeframe.json','utf8'));
test('快斩480毫秒刀光 creates a non-destructive, editable, exactly timed visual copy',()=>{
 const p=fixture(), s=p.clips[0], original=JSON.stringify(p);
 const c=C.recipeClip(s,'快斩 480 毫秒 刀光');
 assert.equal(C.duration(c),480);assert.equal(c.frames.length,s.frames.length);
 assert.equal(c.events.length,1);assert.equal(c.events[0].type,'slash');assert.equal(c.events[0].trigger,'timeline');
 assert.equal(c.events[0].frameId,c.frames.find(f=>f.phase==='strike').id);
 assert.notEqual(c.id,s.id);assert.ok(c.frames.every((f,i)=>f.id!==s.frames[i].id && f.duration>=1 && f.assetId===s.frames[i].assetId));
 c.frames[0].duration++;assert.equal(JSON.stringify(p),original);p.clips.push(c);
 assert.ok(C.validateProject(JSON.parse(JSON.stringify(p))).ok);assert.equal(C.runtimeExport(p).clips.at(-1).frames[0].duration,c.frames[0].duration);
});
test('all 3 presets work and accept explicit no effect',()=>{
 const s=fixture().clips[0];
 for(const [action,ms,effect,expected] of [['重击',900,'火花','spark'],['闪避',360,'无特效',null],['快斩',480,'无特效',null]]){
 const c=C.recipeClip(s,action+ms+'ms'+effect);assert.equal(C.duration(c),ms);assert.equal(c.events[0]?.type||null,expected);
 assert.equal(c.settings.damage,0);assert.equal(c.settings.knockback,0);assert.equal(c.settings.hitstop,0);
 }});
test('reject unsupported phrases, contradictory/unparsed tokens and insufficient frames/time',()=>{
 const s=fixture().clips[0];for(const q of ['','猫跑步','快斩但不要刀光','重击5000秒','快斩400ms刀光并闪避','快斩120ms刀光火花','闪避-60ms无特效'])
 assert.throws(()=>C.recipeClip(s,q));assert.throws(()=>C.recipeClip({frames:s.frames.slice(0,2)},'快斩480ms刀光'));
 assert.throws(()=>C.recipeClip({frames:Array(481).fill(s.frames[0])},'快斩480ms刀光'));
});
