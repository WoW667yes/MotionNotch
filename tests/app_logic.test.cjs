'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const C = require('../src/core.js');
const source = fs.readFileSync(path.join(__dirname, '../src/app.js'), 'utf8');

// Exercise the actual editor functions without a renderer or browser. No copied timing implementation.
function extract(name) {
  const marker = new RegExp('^  (?:async )?function ' + name + '\\(', 'm');
  const found = marker.exec(source);
  assert.ok(found, 'Editor function exists: ' + name);
  const next = /\n  (?:async )?function [A-Za-z_$]/g;
  next.lastIndex = found.index + found[0].length;
  const end = next.exec(source);
  return source.slice(found.index, end ? end.index : source.length);
}

class FakeElement {
  constructor() {
    this.listeners = new Map(); this.attrs = {}; this.style = {}; this.children = [];
    this.dataset = {}; this.checked = false; this.value = ''; this.textContent = '';
    this.captured = new Set(); this.classList = { toggle() {} };
  }
  addEventListener(type, handler) { if (!this.listeners.has(type)) this.listeners.set(type, []); this.listeners.get(type).push(handler); }
  setAttribute(key, value) { this.attrs[key] = value; }
  getBoundingClientRect() { return { left: 0, top: 0, width: 900, height: 420 }; }
  setPointerCapture(id) { this.captured.add(id); }
  hasPointerCapture(id) { return this.captured.has(id); }
  releasePointerCapture(id) { this.captured.delete(id); }
  dispatch(type, changes = {}) {
    const event = { pointerId: 1, isPrimary: true, button: 0, clientX: 20, clientY: 20, preventDefault() {}, ...changes };
    return Promise.all((this.listeners.get(type) || []).map(fn => fn(event)));
  }
}

function fixture(events = []) {
  const project = C.newProject();
  project.assets.sheet = { id: 'sheet', name: 'sheet.png', width: 100, height: 100, dataUrl: 'first-image', mime: 'image/png' };
  const frames = [40, 60, 80].map((duration, i) => C.makeFrame('sheet', { x: 0, y: 0, w: 100, h: 100 }, { id: 'f' + i, duration }));
  const clip = C.makeClip('test', frames); clip.id = 'action'; clip.events = events;
  project.clips = [clip]; project.activeClipId = clip.id;
  project.rig = { keyframes: [{ id: 'pose-a', time: 0, pose: { hand: { angle: 30 } } }] };
  return project;
}

function event(id, type, frameId, trigger = 'hit', value = 40, endFrameId = null) {
  return { id, type, frameId, endFrameId, trigger, value, name: id, position: { x: 0.8, y: 0.5 }, rect: { x: 0.6, y: 0.45, w: 0.35, h: 0.45 } };
}

function harness(project = fixture(), decoder) {
  const elements = new Map();
  const get = id => { if (!elements.has(id)) elements.set(id, new FakeElement()); return elements.get(id); };
  get('playSpeed').value = '1'; get('targetToggle').checked = true;
  const context = vm.createContext({
    C, initialProject: project, getElement: get,
    IO: { decodeImage: decoder || (() => Promise.resolve({ naturalWidth: 100, naturalHeight: 100 })) },
    performance: { now: () => 100 }, requestAnimationFrame() {},
    console
  });
  const names = ['clip', 'frame', 'ensureSelection', 'stop', 'commit', 'history', 'loadImage', 'changeFrame', 'defaultEvent', 'resetCombat', 'startPlayback', 'visualMap', 'eventPoint', 'fireEvent', 'checkHit', 'ageFeedback', 'advance', 'stagePoint', 'wireStage', 'tick', 'remapAtlasEvents'];
  vm.runInContext(`
    const $=getElement, clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
    const imageCache=new Map(),thumbCache=new Map();
    const eventNames={hitbox:'攻击判定',slash:'刀光',spark:'命中火花',sound:'声音',hitstop:'命中停顿'};
    let project=initialProject,selectedId='f0',selection=new Set(['f0']),view='clips',tool='select',inspector='frame';
    let undo=[],redo=[],playing=false,paused=false,pausedClipId=null,probeFloor=-1,playTime=0,compareTime=0,previousTick=0,freeze=0,compare=false;
    let targetX=400,targetHealth=100,targetKnock=0,targetFlash=0,hitThisAttack=false,hitCount=0;
    let effects=[],executed=new Set(),selectedEventId=null,pointer=null,draft=null,stageMapping=null,initialized=true,baselineRevision=0;
    let messages=[],sounds=[],draws=0;
    const notify=message=>messages.push(message),sound=(kind,strength)=>sounds.push({kind,strength});
    const renderTimeline=()=>{},renderInspector=()=>{},renderPlayback=()=>{},scheduleSave=()=>{};
    const renderAll=()=>ensureSelection(),drawStage=()=>{draws++},setInspector=value=>{inspector=value},prepareImport=()=>{};
    async function run(fn){try{return await fn()}catch(error){messages.push(error.message)}}
    ${names.map(extract).join('\n')}
    globalThis.app={
      ensureSelection,stop,commit,history,loadImage,changeFrame,startPlayback,checkHit,advance,wireStage,tick,remapAtlasEvents,
      getProject:()=>project,clearCache:()=>imageCache.clear(),cached:id=>imageCache.get(id),
      state:()=>({playing,paused,playTime,compareTime,freeze,selectedId,selection:[...selection],targetHealth,targetKnock,targetFlash,hitCount,
        effects:effects.map(x=>({...x})),executed:[...executed],messages:[...messages],sounds:[...sounds],pointer,draft,undo:undo.length,redo:redo.length,view,draws})
    };
  `, context);
  return { api: context.app, elements, get, evaluate: code => vm.runInContext(code, context) };
}

test('deletion preserves a visible selected frame and undo/redo restores IDs and clocks', () => {
  const h = harness();
  h.evaluate("selectedId='f2';selection=new Set(['f1','f2']);commit('delete',()=>C.removeFrame(clip(),'f2'))");
  assert.equal(h.api.state().selectedId, 'f1');
  assert.deepEqual([...h.api.state().selection], ['f1']);
  assert.equal(h.api.state().playTime, 40);
  h.api.history('undo');
  assert.equal(h.api.state().selectedId, 'f2');
  assert.equal(h.api.state().playTime, 100);
  assert.equal(h.api.getProject().clips[0].frames[2].id, 'f2');
  h.api.history('redo');
  assert.equal(h.api.state().selectedId, 'f1');
  assert.equal(h.api.getProject().clips[0].frames.length, 2);
});

test('retiming before the selected frame updates both clocks and history reverses it', () => {
  const h = harness();
  h.api.changeFrame('f2');
  h.evaluate("commit('retime',()=>C.retime(clip(),['f1'],2))");
  assert.equal(h.api.state().playTime, 160);
  assert.equal(h.api.state().compareTime, 160);
  h.api.history('undo');
  assert.equal(h.api.state().playTime, 100);
  assert.equal(h.api.state().compareTime, 100);
  h.api.history('redo');
  assert.equal(h.api.state().playTime, 160);
});

test('pause and resume retain sub-frame time and freeze state; natural completion restarts', () => {
  const h = harness();
  h.api.startPlayback(); h.api.advance(15);
  h.evaluate('freeze=17;effects=[{type:"spark",age:4,life:100,power:1,x:0,y:0}]');
  h.api.startPlayback();
  assert.equal(h.api.state().paused, true);
  assert.equal(h.get('playButton').textContent, '继续');
  h.api.tick(200);
  assert.equal(h.api.state().playTime, 15);
  assert.equal(h.api.state().freeze, 17);
  assert.equal(h.api.state().effects[0].age, 4);
  h.api.startPlayback(); h.api.advance(20);
  assert.equal(h.api.state().playTime, 18);
  assert.equal(h.api.state().freeze, 0);
  h.api.advance(1000);
  assert.equal(h.api.state().playing, false);
  assert.equal(h.api.state().paused, false);
  assert.equal(h.api.state().playTime, 180);
  assert.equal(h.api.state().compareTime, 180);
  assert.equal(h.api.state().selectedId, 'f2');
  h.api.startPlayback();
  assert.equal(h.api.state().playTime, 0);
  assert.equal(h.api.state().playing, true);
});

test('leaving the clip tab pauses without advancing or modifying bone keyframes', () => {
  const h = harness();
  const original = JSON.stringify(h.api.getProject().rig);
  h.api.startPlayback(); h.api.advance(55);
  h.evaluate("view='rig'"); h.api.tick(150);
  assert.equal(h.api.state().playing, false);
  assert.equal(h.api.state().paused, true);
  assert.equal(h.api.state().playTime, 55);
  assert.equal(h.api.state().selectedId, 'f1');
  assert.equal(JSON.stringify(h.api.getProject().rig), original);
  h.evaluate("view='clips'"); h.api.startPlayback(); h.api.advance(10);
  assert.equal(h.api.state().playTime, 65);
});

test('hitbox entry resolves damage on the same boundary, limits hit events to their inclusive frame range, and takes max hitstop', () => {
  const project = fixture([
    event('box', 'hitbox', 'f1', 'timeline', 1, 'f2'),
    event('expired-stop', 'hitstop', 'f0', 'hit', 500),
    event('future-stop', 'hitstop', 'f2', 'hit', 500),
    event('short-stop', 'hitstop', 'f1', 'hit', 15),
    event('ranged-stop', 'hitstop', 'f0', 'hit', 75, 'f1'),
    event('spark', 'spark', 'f1'),
    event('expired-spark', 'spark', 'f0'),
    event('future-spark', 'spark', 'f2')
  ]);
  project.clips[0].settings.hitstop = 90;
  const h = harness(project); h.api.startPlayback(); h.api.advance(40);
  const state = h.api.state();
  assert.equal(state.playTime, 40);
  assert.equal(state.hitCount, 1, 'Damage must not wait for another RAF at a frame boundary');
  assert.equal(state.targetHealth, 90);
  assert.equal(state.freeze, 90, 'Default hitstop applies even when a shorter authored event is active');
  assert.equal(state.effects.length, 1, 'Expired and future hit-only effects must not trigger');
  assert.equal(h.api.checkHit(h.api.getProject().clips[0], 41), false);
  assert.equal(h.api.state().hitCount, 1);
  assert.equal(h.api.state().targetHealth, 90);

  const h2 = harness(C.clone(project));
  h2.api.getProject().clips[0].settings.hitstop = 40;
  h2.api.startPlayback(); h2.api.advance(40);
  assert.equal(h2.api.state().freeze, 75, 'The final included frame of a ranged hit effect is active');
});

test('hitstop holds actor time, knockback and effects together and carries leftover time exactly', () => {
  const h = harness(fixture([event('box', 'hitbox', 'f1', 'timeline', 1), event('spark', 'spark', 'f1')]));
  h.api.startPlayback(); h.api.advance(40);
  assert.equal(h.api.state().freeze, 40);
  assert.equal(h.api.state().targetKnock, 24);
  h.api.advance(20);
  assert.equal(h.api.state().playTime, 40);
  assert.equal(h.api.state().compareTime, 40);
  assert.equal(h.api.state().targetKnock, 24);
  assert.equal(h.api.state().effects[0].age, 0);
  h.api.advance(30);
  assert.equal(h.api.state().playTime, 50);
  assert.equal(h.api.state().compareTime, 50);
  assert.equal(h.api.state().effects[0].age, 10);
  assert.ok(Math.abs(h.api.state().targetKnock - 24 * Math.exp(-10 / 400)) < 1e-10);
});

test('timeline start and boundary effects execute exactly once across separate advance calls', () => {
  const h = harness(fixture([event('first', 'sound', 'f0', 'timeline', 50), event('boundary', 'slash', 'f1', 'timeline', 100)]));
  h.api.startPlayback(); h.api.advance(40);
  assert.deepEqual([...h.api.state().executed], ['first', 'boundary']);
  assert.equal(h.api.state().sounds.length, 1);
  assert.equal(h.api.state().effects.length, 1);
  assert.equal(h.api.state().effects[0].age, 0);
  h.api.advance(1);
  assert.deepEqual([...h.api.state().executed], ['first', 'boundary']);
  assert.equal(h.api.state().effects.length, 1);
  assert.equal(h.api.state().effects[0].age, 1);
});

test('stale image decode success or failure cannot replace or erase a fresh cache entry', async () => {
  const pending = [];
  const h = harness(fixture(), () => new Promise((resolve, reject) => pending.push({ resolve, reject })));
  const old = h.api.loadImage('sheet');
  h.api.clearCache(); h.api.getProject().assets.sheet = { ...h.api.getProject().assets.sheet, dataUrl: 'new-image' };
  const current = h.api.loadImage('sheet');
  pending[0].resolve({ naturalWidth: 100, naturalHeight: 100, tag: 'old' }); await old;
  assert.notEqual(h.api.cached('sheet').tag, 'old');
  pending[1].resolve({ naturalWidth: 100, naturalHeight: 100, tag: 'new' }); await current;
  assert.equal(h.api.cached('sheet').tag, 'new');

  h.api.clearCache(); const staleFailure = h.api.loadImage('sheet').catch(error => error);
  h.api.clearCache(); const latest = h.api.loadImage('sheet');
  pending[3].resolve({ naturalWidth: 100, naturalHeight: 100, tag: 'latest' }); await latest;
  pending[2].reject(new Error('bad old image')); await staleFailure;
  assert.equal(h.api.cached('sheet').tag, 'latest');
});

test('concurrent users of the same pending image both receive metadata validation failures', async () => {
  let resolve;
  const h = harness(fixture(), () => new Promise(done => { resolve = done; }));
  const results = Promise.allSettled([h.api.loadImage('sheet'), h.api.loadImage('sheet')]);
  resolve({ naturalWidth: 99, naturalHeight: 100 });
  assert.deepEqual((await results).map(x => x.status), ['rejected', 'rejected']);
  assert.equal(h.api.cached('sheet'), undefined);
});

test('drawing during playback captures the visible frame and stays bound through keyboard selection changes and history', async () => {
  const h = harness(); h.api.wireStage();
  h.evaluate("tool='rect';playing=true;playTime=55;stageMapping={left:0,top:0,w:100,h:100,scale:1,screenScale:1,ox:0,oy:0,panel:{x:0,y:0,w:900,h:420},frameId:'f1'}");
  await h.get('stageCanvas').dispatch('pointerdown');
  assert.equal(h.api.state().selectedId, 'f1');
  assert.equal(h.api.state().playing, false);
  h.api.changeFrame('f2');
  h.evaluate("stageMapping={left:100,top:0,w:200,h:100,scale:1,screenScale:1,ox:0,oy:0,panel:{x:0,y:0,w:900,h:420},frameId:'f2'}");
  await h.get('stageCanvas').dispatch('pointermove', { clientX: 60, clientY: 70 });
  await h.get('stageCanvas').dispatch('pointerup');
  const frames = h.api.getProject().clips[0].frames;
  assert.equal(frames[0].annotations.length, 0);
  assert.equal(frames[1].annotations.length, 1);
  assert.equal(frames[2].annotations.length, 0);
  assert.equal(frames[1].annotations[0].points[1].x, 0.6, 'Coordinates use the captured frame mapping');
  assert.equal(frames[1].annotations[0].points[1].y, 0.7);
  const id = frames[1].annotations[0].id;
  h.api.history('undo'); assert.equal(h.api.getProject().clips[0].frames[1].annotations.length, 0);
  h.api.history('redo'); assert.equal(h.api.getProject().clips[0].frames[1].annotations[0].id, id);
});

test('hitbox and origin edits target the displayed/captured frame, and degenerate edge boxes are discarded', async () => {
  const h = harness(); h.api.wireStage();
  h.evaluate("tool='hitbox';stageMapping={left:0,top:0,w:100,h:100,scale:1,screenScale:1,ox:0,oy:0,panel:{x:0,y:0,w:900,h:420},frameId:'f0'}");
  await h.get('stageCanvas').dispatch('pointerdown'); h.api.changeFrame('f2');
  await h.get('stageCanvas').dispatch('pointermove', { clientX: 80, clientY: 90 });
  await h.get('stageCanvas').dispatch('pointerup');
  assert.equal(h.api.getProject().clips[0].events[0].frameId, 'f0');
  assert.ok(h.api.getProject().clips[0].events[0].rect.x + h.api.getProject().clips[0].events[0].rect.w <= 1);
  await h.get('stageCanvas').dispatch('pointerdown', { clientX: 100, clientY: 20 });
  await h.get('stageCanvas').dispatch('pointermove', { clientX: 100, clientY: 90 });
  await h.get('stageCanvas').dispatch('pointerup');
  assert.equal(h.api.getProject().clips[0].events.length, 1);

  h.evaluate("tool='origin';playing=true;playTime=55;selectedId='f0';stageMapping.frameId='f1'");
  await h.get('stageCanvas').dispatch('pointerdown', { clientX: 50, clientY: 80 });
  assert.equal(h.api.getProject().clips[0].frames[0].origin.y, 0.9);
  assert.equal(h.api.getProject().clips[0].frames[1].origin.y, 0.8);
});

test('the real demo builder produces a complete project accepted by runtimeExport and rig validation', async () => {
  const png = require('../godot/example.forgeframe.json').assets['sample-sheet'].dataUrl;
  let draws = 0;
  const context = vm.createContext({
    console,
    document: {
      createElement(tag) {
        assert.equal(tag, 'canvas');
        const canvasContext = new Proxy({}, { get(target, key) { return key in target ? target[key] : (() => { draws++; }); } });
        return { width: 0, height: 0, getContext: () => canvasContext, toDataURL: () => png };
      }
    },
    // This test checks schema, not rasterization. Browser QA checks actual PNG dimensions and rendering.
    decodeDemoImage: async () => ({ naturalWidth: 1024, naturalHeight: 768 })
  });
  vm.runInContext('globalThis.window=globalThis;', context);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../src/i18n.js'), 'utf8'), context);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../src/core.js'), 'utf8'), context);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../src/rig.js'), 'utf8'), context);
  vm.runInContext(`
    const C=FFCore,IO={decodeImage:decodeDemoImage},imageCache=new Map();let project;
    ${extract('addAsset')}
    ${extract('paintDemoPose')}
    ${extract('demoProject')}
    globalThis.buildDemo=demoProject;
    globalThis.exportDemo=()=>C.runtimeExport(project);
    globalThis.validateDemoRig=()=>FFRig.validateRig(project.rig);
  `, context);
  await context.buildDemo();
  const exported = context.exportDemo();
  assert.equal(exported.clips.length, 2);
  assert.equal(Object.keys(exported.assets).length, 2);
  assert.equal(exported.clips[0].frames.length, 12);
  assert.equal(exported.clips[1].frames.length, 12);
  assert.equal(exported.clips[0].baseline.frames.length, 12);
  assert.equal(exported.clips[0].baseline.baseline, null);
  assert.equal(context.validateDemoRig().ok, true);
  assert.ok(draws > 100, 'The real procedural pose drawing code is exercised');
  const roundtrip = C.validateProject(JSON.parse(JSON.stringify(exported)));
  assert.equal(roundtrip.ok, true, roundtrip.errors.join('\n'));
  assert.ok(roundtrip.project.clips.every(clip => clip.events.every(e => e.type === 'hitstop' || e.value <= 100)));
});

test('atlas event remapping preserves physical rectangles and effect positions across unequal frame sizes and origins', () => {
  const h = harness();
  const c = C.makeClip('mixed frames', [
    C.makeFrame('sheet', { x: 0, y: 0, w: 80, h: 120 }, { id: 'a', origin: { x: 0.2, y: 0.9 }, offset: { x: -10, y: 2 }, duration: 40 }),
    C.makeFrame('sheet', { x: 80, y: 0, w: 160, h: 64 }, { id: 'b', origin: { x: 0.75, y: 0.4 }, offset: { x: 5, y: -12 }, duration: 20 }),
    C.makeFrame('sheet', { x: 0, y: 120, w: 50, h: 200 }, { id: 'c', origin: { x: 0.4, y: 0.7 }, offset: { x: 20, y: 0 }, duration: 90 })
  ]);
  c.settings.damage = 27; c.settings.hitstop = 65;
  c.events = [
    event('sweep', 'hitbox', 'a', 'timeline', 1, 'c'),
    event('impact', 'spark', 'a', 'hit', 80, 'b'),
    event('pause', 'hitstop', 'b', 'hit', 120, 'c'),
    event('sweep_atlas_0_0', 'sound', 'a', 'timeline', 35, 'c'),
    event('trail', 'slash', 'c', 'timeline', 100)
  ];
  const before = JSON.stringify(c);
  const left = Math.ceil(Math.max(...c.frames.map(f => f.origin.x * f.rect.w)));
  const right = Math.ceil(Math.max(...c.frames.map(f => (1 - f.origin.x) * f.rect.w)));
  const top = Math.ceil(Math.max(...c.frames.map(f => f.origin.y * f.rect.h)));
  const bottom = Math.ceil(Math.max(...c.frames.map(f => (1 - f.origin.y) * f.rect.h)));
  const cellW = left + right, cellH = top + bottom;
  const mapped = h.api.remapAtlasEvents(c, cellW, cellH, left, top);
  assert.equal(mapped.length, 9, 'Only hitbox and hit-trigger ranges are expanded');
  assert.equal(new Set(mapped.map(e => e.id)).size, mapped.length, 'Split IDs cannot collide with existing source IDs');
  assert.ok(mapped.every(e => /^[A-Za-z0-9_][A-Za-z0-9_.:-]{0,127}$/.test(e.id)));
  assert.equal(mapped.filter(e => e.sourceEventId === 'sweep_atlas_0_0').length, 1, 'Timeline effects remain one-shot');
  assert.equal(mapped.find(e => e.sourceEventId === 'sweep_atlas_0_0').id, 'sweep_atlas_0_0');
  assert.equal(JSON.stringify(c), before, 'The original clip, frame IDs, damage and hitstop settings remain unchanged');
  const close = (actual, expected, label) => assert.ok(Math.abs(actual - expected) < 1e-9, label + ': ' + actual + ' != ' + expected);
  for (const e of mapped) {
    const original = c.events.find(sourceEvent => sourceEvent.id === e.sourceEventId);
    const f = c.frames.find(frame => frame.id === e.frameId);
    assert.ok(f, 'Stable source frame ID is retained');
    assert.equal(e.value, original.value);
    assert.equal(e.trigger, original.trigger);
    if (e.type === 'hitbox' || e.trigger === 'hit') assert.equal(e.endFrameId, null, 'Expanded ranges are single-frame events');
    close((e.rect.x - left / cellW) * cellW + f.offset.x, (original.rect.x - f.origin.x) * f.rect.w + f.offset.x, e.id + ' rect x');
    close((e.rect.y - top / cellH) * cellH + f.offset.y, (original.rect.y - f.origin.y) * f.rect.h + f.offset.y, e.id + ' rect y');
    close(e.rect.w * cellW, original.rect.w * f.rect.w, e.id + ' rect width');
    close(e.rect.h * cellH, original.rect.h * f.rect.h, e.id + ' rect height');
    close((e.position.x - left / cellW) * cellW + f.offset.x, (original.position.x - f.origin.x) * f.rect.w + f.offset.x, e.id + ' position x');
    close((e.position.y - top / cellH) * cellH + f.offset.y, (original.position.y - f.origin.y) * f.rect.h + f.offset.y, e.id + ' position y');
  }
  const atlasClip = { ...c, frames: c.frames.map(f => ({ ...f, rect: { x: 0, y: 0, w: cellW, h: cellH }, origin: { x: left / cellW, y: top / cellH } })), events: mapped };
  for (const time of [0, 39.999, 40, 59.999, 60, 149.999, 150]) {
    assert.deepEqual([...C.activeHitboxes(atlasClip, time)].map(e => e.sourceEventId), C.activeHitboxes(c, time).map(e => e.id));
  }
});

// Exact probe mode deliberately differs from clicking a frame card (play from 0).
test('silent probe: repeated forward/backward scrubs keep sub-frame time; no retroactive hit, sound or FX', () => {
  const h=harness(fixture([
    event('s0','sound','f0','timeline'),event('s1','sound','f1','timeline'),
    event('box','hitbox','f1','timeline',1,'f2'),event('spark','spark','f1','hit',40,'f2'),
    event('sound','sound','f1','hit'),event('freeze','hitstop','f1','timeline',50),
    event('future','slash','f2','timeline')
  ]));
  const old=JSON.stringify(h.api.getProject());
  for(const [frame,t] of [['f2',120],['f0',2],['f1',40],['f1',40],['f1',48.75]]){
    h.api.changeFrame(frame,false,t); h.api.advance(300);h.api.tick(120);
    const s=h.api.state();
    assert.equal(s.playTime,t); assert.equal(s.compareTime,t); assert.equal(s.paused,true);
    assert.equal(s.hitCount,0);assert.equal(s.targetHealth,100);assert.equal(s.freeze,0);
    assert.equal(s.effects.length,0);assert.equal(s.sounds.length,0);assert.equal(s.executed.length,0);
    assert.equal(s.undo,0);assert.equal(s.redo,0);
  }
  h.api.startPlayback();h.api.advance(0);h.api.advance(51.25);
  const s=h.api.state();assert.equal(s.playTime,100);assert.deepEqual([...s.executed],['future']);
  assert.equal(s.effects.length,1);assert.equal(s.hitCount,0);assert.equal(s.sounds.length,0);
  assert.equal(JSON.stringify(h.api.getProject()),old);
});
test('probe: a new hitbox opening after a skipped window is real, including hitstop, once only',()=>{
 const h=harness(fixture([event('early','hitbox','f1','timeline',1,'f2'),
   event('late','hitbox','f2','timeline'),event('chime','sound','f2','timeline'),
   event('impact','spark','f2','hit'),event('pause','hitstop','f2','hit',50)]));
 h.api.changeFrame('f1',false,40);h.api.startPlayback();h.api.advance(0);h.api.advance(59.75);
 assert.equal(h.api.state().playTime,99.75);assert.equal(h.api.state().hitCount,0);
 h.api.advance(.25);
 const s=h.api.state();assert.equal(s.hitCount,1);assert.equal(s.targetHealth,90);
 assert.equal(s.freeze,50);assert.equal(s.effects.length,1);assert.equal(s.sounds.length,2);
 h.api.startPlayback();h.api.advance(100);h.api.startPlayback();h.api.advance(51);
 assert.equal(h.api.state().playTime,101);assert.equal(h.api.state().hitCount,1);assert.equal(h.api.state().sounds.length,2);
});
test('probe: same-take rewind does not award a second hit or replay cues, normal restart still works',()=>{
 const h=harness(fixture([event('box','hitbox','f1','timeline'),event('ding','sound','f1','timeline'),event('spark','spark','f1','hit')]));
 h.api.startPlayback();h.api.advance(40);h.api.stop(true);
 assert.equal(h.api.state().hitCount,1);assert.equal(h.api.state().sounds.length,2);
 h.api.changeFrame('f0',false,10);
 const s=h.api.state();assert.equal(s.targetHealth,90);assert.equal(s.hitCount,1);
 assert.equal(s.freeze,0);assert.equal(s.targetKnock,0);assert.equal(s.targetFlash,0);assert.equal(s.effects.length,0);
 h.api.startPlayback();h.api.advance(31);
 assert.equal(h.api.state().playTime,41);assert.equal(h.api.state().sounds.length,2);assert.equal(h.api.state().hitCount,1);
 h.api.changeFrame('f1');h.api.startPlayback();h.api.advance(40);
 assert.equal(h.api.state().playTime,40);assert.equal(h.api.state().sounds.length,4);
});
test('probe at zero does not replay t=0; loop deliberately starts a new pass',()=>{
 const h=harness(fixture([event('start','sound','f0','timeline'),event('late','sound','f1','timeline')]));
 h.get('loopToggle').checked=true;h.api.changeFrame('f0',false,0);h.api.startPlayback();h.api.advance(0);
 assert.equal(h.api.state().sounds.length,0);
 h.api.advance(180);assert.equal(h.api.state().sounds.length,2);assert.equal(h.api.state().playTime,0);
 h.api.advance(0);assert.equal(h.api.state().sounds.length,2);
});
test('probe rejects end, NaN or mismatched frame without disturbing running take',()=>{
 const h=harness();h.api.startPlayback();h.api.advance(21); const s=h.api.state();
 for(const [id,t] of [['f2',180],['f1',NaN],['f0',-1],['f1',0],['f0',Infinity]]){
   h.api.changeFrame(id,false,t);assert.deepEqual(h.api.state(),s);
 }
});
test('probe visibility: while playing, an old box is hidden without hiding a later one; paused pose may still inspect both',()=>{
 const c=fixture([event('activeAtProbe','hitbox','f1','timeline',1,'f2'),event('new','hitbox','f2','timeline')]).clips[0];
 assert.deepEqual(C.activeHitboxes(c,100,40).map(e=>e.id),['new']);
 assert.deepEqual(C.activeHitboxes(c,100).map(e=>e.id),['activeAtProbe','new']);
 assert.deepEqual(C.activeHitboxes(c,100,100),[]);
});
