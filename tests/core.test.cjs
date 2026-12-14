'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const Core = require('../src/core.js');

const PNG = require('../godot/example.forgeframe.json').assets['sample-sheet'].dataUrl;

function fixture() {
  const project = Core.newProject();
  project.assets.sheet = { id: 'sheet', name: '动作.png', dataUrl: PNG, width: 64, height: 64, mime: 'image/png' };
  const frames = [40, 120, 20, 80].map((ms, i) => Core.makeFrame('sheet', { x: 0, y: 0, w: 64, h: 64 }, { id: 'f' + i, duration: ms, phase: ['ready', 'windup', 'strike', 'recover'][i] }));
  const clip = Core.makeClip('横斩', frames);
  clip.id = 'clip_slash';
  clip.events = [
    { id: 'e0', frameId: 'f0', endFrameId: null, type: 'sound', trigger: 'timeline', value: 20 },
    { id: 'e1', frameId: 'f2', endFrameId: null, type: 'slash', trigger: 'timeline', value: 40 },
    { id: 'e2', frameId: 'f2', endFrameId: null, type: 'spark', trigger: 'hit', value: 40 },
    { id: 'e3', frameId: 'f2', endFrameId: 'f3', type: 'hitbox', trigger: 'timeline', value: 40 }
  ];
  project.clips = [clip];
  project.activeClipId = clip.id;
  return { project, clip };
}

test('new project is a valid empty portable project', () => {
  const data = Core.newProject();
  const result = Core.validateProject(JSON.parse(JSON.stringify(data)));
  assert.equal(result.ok, true, result.errors.join('\n'));
  assert.equal(Object.keys(result.project.references).length, 8);
  assert.equal(result.project.activeClipId, null);
});

test('unequal frame timing uses half-open intervals and clamps the last frame', () => {
  const { clip } = fixture();
  assert.equal(Core.duration(clip), 260);
  assert.equal(Core.frameAt(clip, -10).frame.id, 'f0');
  assert.equal(Core.frameAt(clip, 39.999).frame.id, 'f0');
  assert.equal(Core.frameAt(clip, 40).frame.id, 'f1');
  assert.equal(Core.frameAt(clip, 159.999).frame.id, 'f1');
  assert.equal(Core.frameAt(clip, 160).frame.id, 'f2');
  assert.deepEqual(Core.frameAt(clip, 260), { frame: clip.frames[3], index: 3, start: 180, end: 260, local: 80 });
  assert.equal(Core.frameAt(clip, 999).local, 80);
  assert.equal(Core.frameStart(clip, 'f3'), 180);
  assert.equal(Core.frameStart(clip, 'gone'), -1);
  assert.equal(Core.frameAt({ frames: [] }, 10).frame, null);
});

test('timeline events execute exactly once across adjacent windows, excluding hit-only effects', () => {
  const { clip } = fixture();
  assert.deepEqual(Core.eventsBetween(clip, -1, 0).map(e => e.id), ['e0']);
  assert.deepEqual(Core.eventsBetween(clip, 0, 40), []);
  assert.deepEqual(Core.eventsBetween(clip, 40, 160).map(e => e.id), ['e1']);
  assert.deepEqual(Core.eventsBetween(clip, 160, 260), []);
  assert.deepEqual(Core.eventsBetween(clip, -1, 260).map(e => e.id), ['e0', 'e1']);
  assert.deepEqual(Core.eventsBetween(clip, 200, 0), []);
});

test('ranged hitboxes include their final named frame but stop at its end', () => {
  const { clip } = fixture();
  assert.equal(Core.activeHitboxes(clip, 159).length, 0);
  assert.equal(Core.activeHitboxes(clip, 160)[0].id, 'e3');
  assert.equal(Core.activeHitboxes(clip, 180)[0].id, 'e3');
  assert.equal(Core.activeHitboxes(clip, 259.99).length, 1);
  assert.equal(Core.activeHitboxes(clip, 260).length, 0);
  clip.events[3].endFrameId = null;
  assert.equal(Core.activeHitboxes(clip, 180).length, 0);
});

test('retiming changes times while preserving source frames, images, annotations and event IDs', () => {
  const { clip } = fixture();
  clip.frames[1].annotations.push({ id: 'a1', tool: 'arrow', points: [{ x: 0.1, y: 0.2 }, { x: 0.3, y: 0.4 }], text: '手抬高' });
  const oldEvents = JSON.stringify(clip.events);
  assert.equal(Core.retime(clip, ['f1'], 0.5), 1);
  assert.equal(clip.frames[1].duration, 60);
  assert.equal(clip.frames[1].annotations[0].id, 'a1');
  assert.equal(Core.eventTime(clip, clip.events[1]), 100);
  assert.equal(JSON.stringify(clip.events), oldEvents);
  assert.equal(clip.frames[1].assetId, 'sheet');
  Core.retime(clip, ['f1'], 0.001);
  assert.equal(clip.frames[1].duration, 10);
  Core.retime(clip, ['f1'], 100000);
  assert.equal(clip.frames[1].duration, 5000);
  assert.throws(() => Core.retime(clip, ['f1'], 0), RangeError);
});

test('duplicate held pose has unique frame and annotation IDs and no extra combat events', () => {
  const { clip } = fixture();
  clip.frames[2].annotations = [{ id: 'ann1', tool: 'pen', points: [{ x: 0.5, y: 0.5 }], text: '刀柄' }];
  const result = Core.cloneFrame(clip, 'f2');
  assert.equal(clip.frames[3], result);
  assert.notEqual(result.id, 'f2');
  assert.notEqual(result.annotations[0].id, 'ann1');
  assert.equal(clip.events.length, 4);
  result.annotations[0].text = '修改';
  assert.equal(clip.frames[2].annotations[0].text, '刀柄');
});

test('deleting a frame cleans events and preserves a valid range and at least one frame', () => {
  const { clip } = fixture();
  assert.equal(Core.removeFrame(clip, 'f3'), true);
  assert.equal(clip.events.find(e => e.id === 'e3').endFrameId, null);
  assert.equal(Core.activeHitboxes(clip, 180).length, 0);
  assert.equal(Core.removeFrame(clip, 'f2'), true);
  assert.deepEqual(clip.events.map(e => e.id), ['e0']);
  Core.removeFrame(clip, 'f1');
  assert.equal(Core.removeFrame(clip, 'f0'), false);
});

test('reordering retains frame/annotation identities and normalizes reversed range endpoints', () => {
  const { clip } = fixture();
  Core.reorderFrame(clip, 'f2', 3);
  assert.deepEqual(clip.frames.map(f => f.id), ['f0', 'f1', 'f3', 'f2']);
  assert.equal(clip.events.find(e => e.id === 'e1').frameId, 'f2');
  assert.equal(clip.events.find(e => e.id === 'e3').frameId, 'f3');
  assert.equal(clip.events.find(e => e.id === 'e3').endFrameId, 'f2');
});

test('project roundtrip preserves authored tiny durations, rig, parts, references and baseline', () => {
  const { project, clip } = fixture();
  clip.frames[0].duration = 4.167;
  project.rig = { version: 1, bones: [{ id: 'root', name: '身体', parentId: null, x: 0, y: 0, length: 30, angle: 15, width: 12, color: '#9ee0c4', shape: 'capsule', z: 1 }], pose: { root: { angle: 15, x: 0, y: 0, length: 30 } }, keyframes: [], duration: 1000, fps: 12, bake: { width: 320, height: 320, originX: 0.45, originY: 0.88, scale: 1 } };
  project.parts = [{ id: 'part1', name: '胸甲', assetId: 'sheet', boneId: 'root', pivot: { x: 0.5, y: 0.2 }, offset: { x: 0, y: 0 }, scaleX: 1, scaleY: 1, angle: 0, z: 1, visible: true }];
  project.references.front = 'sheet';
  clip.baseline = Core.clone(clip);
  const check = Core.validateProject(JSON.parse(JSON.stringify(project)));
  assert.equal(check.ok, true, check.errors.join('\n'));
  assert.equal(check.project.clips[0].frames[0].duration, 4.167);
  assert.deepEqual(check.project.rig, project.rig);
  assert.deepEqual(check.project.parts, project.parts);
  assert.equal(check.project.references.front, 'sheet');
  assert.equal(check.project.clips[0].baseline.frames[0].id, 'f0');
  const exported = Core.runtimeExport(check.project);
  exported.clips[0].frames[0].duration = 55;
  assert.equal(check.project.clips[0].frames[0].duration, 4.167);
});

test('invalid imports return no partially usable project and never mutate previous input', () => {
  const { project } = fixture();
  const before = JSON.stringify(project);
  const bad = Core.clone(project);
  bad.clips[0].events[0].frameId = 'missing';
  const result = Core.validateProject(bad);
  assert.equal(result.ok, false);
  assert.equal(result.project, null);
  assert.match(result.errors.join('\n'), /事件绑定/);
  assert.equal(JSON.stringify(project), before);
});

test('image URL policy rejects external URLs, SVG, mislabeled data and non-finite dimensions', () => {
  for (const url of ['https://example.com/a.png', 'javascript:alert(1)', 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=', 'data:image/png;base64,SGVsbG8=']) {
    const { project } = fixture();
    project.assets.sheet.dataUrl = url;
    assert.equal(Core.validateProject(project).ok, false, url);
  }
  const { project } = fixture();
  project.assets.sheet.width = Infinity;
  assert.equal(Core.validateProject(project).ok, false);
});

test('malicious prototype keys, accessors, cycles and oversized generic metadata are rejected', () => {
  const { project } = fixture();
  project.rig = JSON.parse('{"__proto__":{"polluted":true}}');
  assert.equal(Core.validateProject(project).ok, false);
  assert.equal({}.polluted, undefined);
  let invoked = false;
  const raw = Core.newProject();
  Object.defineProperty(raw, 'assets', { enumerable: true, get() { invoked = true; return {}; } });
  assert.equal(Core.validateProject(raw).ok, false);
  assert.equal(invoked, false);
  const cyclic = fixture().project;
  cyclic.rig = {}; cyclic.rig.self = cyclic.rig;
  assert.equal(Core.validateProject(cyclic).ok, false);
  const nested = fixture().project;
  nested.rig = Array(33000).fill(0);
  assert.equal(Core.validateProject(nested).ok, false);
  const arrayAccess = fixture().project;
  Object.defineProperty(arrayAccess.clips, '0', { enumerable: true, get() { invoked = true; return {}; } });
  assert.equal(Core.validateProject(arrayAccess).ok, false);
  assert.equal(invoked, false);
  const sparse = fixture().project;
  sparse.clips[0].frames = new Array(3);
  assert.equal(Core.validateProject(sparse).ok, false);
  const nestedAccess = fixture().project;
  nestedAccess.rig = { bones: [] };
  Object.defineProperty(nestedAccess.rig.bones, '0', { enumerable: true, get() { invoked = true; return {}; } });
  assert.equal(Core.validateProject(nestedAccess).ok, false);
  assert.equal(invoked, false);
});

test('cumulative frame limits reject a large graph before decoding its repeated frame contents', () => {
  const { project, clip } = fixture();
  clip.frames = Array.from({ length: 4096 }, (_, i) => ({ ...Core.clone(clip.frames[0]), id: 'f' + i }));
  clip.events = [];
  project.clips = Array.from({ length: 9 }, (_, i) => ({ ...clip, id: 'clip' + i }));
  project.activeClipId = 'clip0';
  const result = Core.validateProject(project);
  assert.equal(result.ok, false);
  assert.match(result.errors.join('\n'), /总画面数量/);
});

test('missing assets, duplicate identities, out-of-bounds rectangles and nested baselines are rejected', () => {
  const mutations = [
    p => { p.clips[0].frames[0].assetId = 'gone'; },
    p => { p.clips[0].frames[1].id = p.clips[0].frames[0].id; },
    p => { p.clips[0].frames[0].rect.x = 1; },
    p => { p.clips[0].events[3].rect = { x: 0.8, y: 0.1, w: 0.8, h: 0.5 }; },
    p => { p.parts = [{ id: 'part1', assetId: 'missing' }]; },
    p => { p.references.back = 'missing'; },
    p => { p.clips[0].frames[0].duration = 0; },
    p => { p.clips[0].baseline = Core.clone(p.clips[0]); p.clips[0].baseline.baseline = Core.clone(p.clips[0].baseline); }
  ];
  for (const mutate of mutations) {
    const { project } = fixture(); mutate(project);
    assert.equal(Core.validateProject(project).ok, false, mutate.toString());
  }
});

test('AI task contains stable identity, neighboring frames, constraints, timing and exact annotation coordinates', () => {
  const { project, clip } = fixture();
  clip.frames[2].note = '手臂抬高，脚保持原位';
  clip.frames[2].annotations = [{ id: 'ann1', tool: 'rect', points: [{ x: 0.2, y: 0.3 }, { x: 0.5, y: 0.6 }], text: '' }];
  const request = Core.aiRequest(project, clip, 'f2');
  assert.equal(request.target.frameId, 'f2');
  assert.equal(request.target.startMs, 160);
  assert.equal(request.instruction, clip.frames[2].note);
  assert.deepEqual(request.neighbors.previous.map(f => f.frameId), ['f0', 'f1']);
  assert.deepEqual(request.neighbors.next.map(f => f.frameId), ['f3']);
  assert.equal(request.expectedReturn.preserveTimingAndEvents, true);
  assert.equal(request.expectedReturn.replaceOriginalAutomatically, false);
  request.annotations[0].points[0].x = 0.7;
  assert.equal(clip.frames[2].annotations[0].points[0].x, 0.2);
});

test('safe download names support Chinese and compound extensions without path escapes', () => {
  assert.equal(Core.downloadName('测试帧', 'forgeframe.json'), '测试帧.forgeframe.json');
  assert.equal(Core.downloadName('CON', '.png'), '_CON.png');
  assert.equal(Core.downloadName('../../x\\a:*?', 'png'), '-..-x-a---.png');
  assert.equal(Core.downloadName('动作.png', 'png'), '动作.png');
  assert.equal(Core.downloadName('', ''), 'forgeframe');
});
