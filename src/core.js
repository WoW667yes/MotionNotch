(function (root) {
  'use strict';
  const t = (root.MNLocale || require('./i18n.js')).t;

  const FORMAT = 'forgeframe.project';
  const VERSION = 1;
  const VIEW_KEYS = ['front', 'frontRight', 'right', 'backRight', 'back', 'backLeft', 'left', 'frontLeft'];
  const PHASES = ['ready', 'windup', 'strike', 'recover'];
  const EVENT_TYPES = ['hitbox', 'spark', 'slash', 'sound', 'hitstop'];
  const SETTINGS = Object.freeze({ damage: 10, knockback: 24, hitstop: 40, cancelAt: 0.72, bufferMs: 120 });
  const LIMITS = Object.freeze({
    assets: 1024, clips: 128, framesPerClip: 4096, totalFrames: 32768,
    eventsPerClip: 16384, annotationsPerFrame: 64, annotationPoints: 4096,
    totalAnnotationPoints: 262144, totalAnnotations: 8192, totalEvents: 65536, totalRevisions: 32768,
    totalTextChars: 8 * 1024 * 1024,
    maxAssetChars: 64 * 1024 * 1024, totalAssetChars: 200 * 1024 * 1024,
    dimension: 16384, pixels: 64 * 1024 * 1024, duration: 60000,
    clipDuration: 3600000, genericNodes: 150000, genericDepth: 18
  });
  const FORBIDDEN = new Set(['__proto__', 'prototype', 'constructor']);
  let serial = 0;
  const own = (value, key) => Object.prototype.hasOwnProperty.call(value, key);
  const finite = value => typeof value === 'number' && Number.isFinite(value);
  const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

  function uid(prefix = 'id') {
    const safe = String(prefix).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 28) || 'id';
    let suffix;
    if (root.crypto && typeof root.crypto.randomUUID === 'function') suffix = root.crypto.randomUUID();
    else if (root.crypto && typeof root.crypto.getRandomValues === 'function') {
      const bytes = new Uint32Array(3);
      root.crypto.getRandomValues(bytes);
      suffix = Array.from(bytes, n => n.toString(36)).join('-');
    } else suffix = Date.now().toString(36) + '-' + (++serial).toString(36) + '-' + Math.random().toString(36).slice(2, 12);
    return safe + '_' + suffix;
  }

  function clone(value) {
    if (value === undefined) return undefined;
    if (typeof root.structuredClone === 'function') return root.structuredClone(value);
    return JSON.parse(JSON.stringify(value));
  }

  function newProject() {
    return {
      format: FORMAT, version: VERSION, id: uid('project'), name: t('project.default'),
      assets: {}, clips: [], rig: null, references: Object.fromEntries(VIEW_KEYS.map(key => [key, null])),
      parts: [], activeClipId: null
    };
  }

  function makeFrame(assetId, rect, options = {}) {
    if (!rect || !finite(rect.x) || !finite(rect.y) || !finite(rect.w) || !finite(rect.h) || rect.x < 0 || rect.y < 0 || rect.w <= 0 || rect.h <= 0) {
      throw new TypeError(t('error.sliceRect'));
    }
    const ms = options.duration === undefined ? 80 : options.duration;
    if (!finite(ms) || ms <= 0 || ms > LIMITS.duration) throw new RangeError(t('error.frameTime'));
    return {
      id: options.id || uid('frame'), assetId, rect: { x: rect.x, y: rect.y, w: rect.w, h: rect.h }, duration: ms,
      origin: clone(options.origin || { x: 0.5, y: 0.9 }), offset: clone(options.offset || { x: 0, y: 0 }),
      phase: PHASES.includes(options.phase) ? options.phase : 'ready',
      label: typeof options.label === 'string' ? options.label : '',
      note: typeof options.note === 'string' ? options.note : '',
      annotations: clone(options.annotations || []), revisions: clone(options.revisions || [])
    };
  }

  function makeClip(name, frames, kind = 'normal') {
    return {
      id: uid('clip'), name: String(name || t('clip.new')), kind: ['normal', 'skill', 'baked'].includes(kind) ? kind : 'normal',
      frames: clone(frames || []), events: [], settings: { ...SETTINGS }, baseline: null
    };
  }

  // Local visual timing recipes; no generator, network service, or third-party art.
  // Frame allocation preserves the source order. Keep user artwork and the source clip untouched.
  function recipeClip(source, instruction) {
    // Input grammar is independent of the current interface language.
    const text = String(instruction || '').trim();
    const m = /^(快斩|重击|闪避)\s*(\d{2,4})\s*(?:毫秒|ms)\s*(无特效|刀光|火花)$/iu.exec(text)
      || /^(quick\s+slash|heavy\s+strike|dodge)\s+(\d{2,4})\s*ms\s+(none|trail|spark)$/iu.exec(text);
    if (!m) throw new Error(t('error.recipe'));
    const action = ({快斩:'quick',重击:'heavy',闪避:'dodge',quickslash:'quick',heavystrike:'heavy',dodge:'dodge'})[m[1].toLowerCase().replace(/\s+/g,'')];
    const effect = ({无特效:'none',刀光:'trail',火花:'spark',none:'none',trail:'trail',spark:'spark'})[m[3].toLowerCase()];
    const ms = Number(m[2]);
    const motion = t({quick:'recipe.quick',heavy:'recipe.heavy',dodge:'recipe.dodge'}[action]);
    const cue = t({none:'recipe.none',trail:'event.trail',spark:'recipe.spark'}[effect]);
    const frames = source && source.frames, n = frames && frames.length;
    if (!Number.isInteger(n) || n < 3 || n > LIMITS.framesPerClip) throw new Error(t('error.recipeClip'));
    if (ms < 120 || ms > 4000 || ms < n) throw new Error(t('error.recipeDuration'));
    const split = action === 'heavy' ? [.48, .66] : action === 'dodge' ? [.18, .64] : [.28, .48];
    const first = clamp(Math.round(n * split[0]), 1, n - 2);
    const last = clamp(Math.round(n * split[1]), first + 1, n - 1);
    const weights = action === 'heavy' ? [.55, .11, .34] : action === 'dodge' ? [.15, .35, .50] : [.34, .13, .53];
    const sizes = [first, last-first, n-last];
    const c = makeClip(motion + ' · ' + ms + 'ms · ' + cue, frames, 'skill');
    const phases = ['windup', 'strike', 'recover'];
    // Cumulative rounding gives a stable integer-ms timeline with exactly the requested endpoint.
    let allocated = 0;
    c.frames.forEach((f, i) => {
      const g = i < first ? 0 : i < last ? 1 : 2;
      const priorSize = g === 2 ? last : g === 1 ? first : 0;
      const priorWeight = weights.slice(0,g).reduce((a,b)=>a+b,0);
      const fraction = priorWeight + weights[g]*(i+1-priorSize)/sizes[g];
      const end = i === n-1 ? ms-n : Math.round((ms-n)*fraction);
      f.id=uid('frame'); f.phase=phases[g]; f.duration=1+end-allocated; allocated=end;
    });
    // Purely visual preset: no inferred hitbox, combat values, or inherited timeline/old hit triggers.
    Object.assign(c.settings,{damage:0,knockback:0,hitstop:0});
    if (effect !== 'none') c.events.push({id:uid('event'),type:effect==='trail'?'slash':'spark',frameId:c.frames[first].id,endFrameId:null,
      trigger:'timeline',position:{x:.68,y:.48},rect:{x:0,y:0,w:1,h:1},value:action==='heavy'?95:65,name:cue+t('recipe.adjustable')});
    return c;
  }

  function duration(clip) {
    return (clip && Array.isArray(clip.frames) ? clip.frames : []).reduce((sum, frame) => sum + (finite(frame.duration) && frame.duration > 0 ? frame.duration : 0), 0);
  }

  function frameAt(clip, timeMs) {
    const frames = clip && clip.frames;
    if (!Array.isArray(frames) || frames.length === 0) return { frame: null, index: -1, start: 0, end: 0, local: 0 };
    const t = finite(timeMs) ? Math.max(0, timeMs) : (timeMs === Infinity ? duration(clip) : 0);
    let start = 0;
    for (let index = 0; index < frames.length; index++) {
      const frame = frames[index];
      const end = start + Math.max(0, Number(frame.duration) || 0);
      if (t < end || index === frames.length - 1) return { frame, index, start, end, local: clamp(t - start, 0, end - start) };
      start = end;
    }
    return { frame: null, index: -1, start: 0, end: 0, local: 0 };
  }

  function frameStart(clip, frameId) {
    let time = 0;
    for (const frame of (clip && clip.frames) || []) {
      if (frame.id === frameId) return time;
      time += finite(frame.duration) ? frame.duration : 0;
    }
    return -1;
  }

  // A hitbox is always a window, even when trigger is "timeline".
  // One-shot cues use their authored frame, not a dormant end left by an edit.
  function eventKind(e) {
    return e.type==='hitbox'?'box':(e.trigger??(e.type==='slash'?'timeline':'hit'));
  }

  function eventTime(clip, event) { return event ? frameStart(clip, event.frameId) : -1; }

  function eventsBetween(clip, fromMs, toMs) {
    if (!finite(fromMs) || !finite(toMs) || toMs < fromMs || toMs < 0) return [];
    return ((clip && clip.events) || [])
      .filter(event => eventKind(event) === 'timeline')
      .map((event, order) => ({ event, order, time: eventTime(clip, event) }))
      .filter(item => item.time >= 0 && item.time > fromMs && item.time <= toMs)
      .sort((a, b) => a.time - b.time || a.order - b.order)
      .map(item => item.event);
  }

  function activeHitboxes(clip, timeMs, startedAfter = -1) {
    if (!finite(timeMs) || timeMs < 0 || timeMs >= duration(clip)) return [];
    const ranges = new Map();
    let time = 0;
    for (const frame of clip.frames || []) { ranges.set(frame.id, { start: time, end: time + frame.duration }); time += frame.duration; }
    return (clip.events || []).filter(event => {
      if (event.type !== 'hitbox') return false;
      const start = ranges.get(event.frameId);
      const end = ranges.get(event.endFrameId || event.frameId);
      return !!start && !!end && start.start > startedAfter && timeMs >= start.start && timeMs < end.end;
    });
  }

  // Snapshot just AFTER arrival at authored time t. No scene collisions are
  // fabricated: a hit-only event is a possibility, never a confirmed contact.
  function inspectInterrupt(clip, timeMs, mode) {
    if (!clip || !Array.isArray(clip.frames) || !clip.frames.length ||
        !['dodge','forced'].includes(mode)) throw new Error(t('error.interrupt'));
    const ranges=new Map();
    let total=0;
    for (const f of clip.frames) {
      const end=total+f.duration;
      if (!f.id || ranges.has(f.id) || !finite(f.duration) || !(end>total) || !finite(end))
        throw new Error(t('error.numberOrTime'));
      ranges.set(f.id,{start:total,end});
      total=end;
    }
    const ratio=clip.settings?.cancelAt ?? SETTINGS.cancelAt;
    if (!finite(ratio) || ratio<0 || ratio>1) throw new Error(t('error.cancelPoint'));
    if (!finite(timeMs) || timeMs<0 || timeMs>total) throw new Error(t('error.outOfRange'));
    const threshold=total*ratio;
    const decision=timeMs===total?'finished':mode==='forced'||timeMs>=threshold?'stopped':'denied';
    const stopped=decision==='stopped';
    let beforeBoxes=0;
    const rows=(clip.events||[]).map(e=>{
      const first=ranges.get(e.frameId), last=ranges.get(e.endFrameId??e.frameId);
      if (!first || !last || first.start>last.start) throw new Error(t('error.binding'));
      const {start}=first,{end}=last;
      const kind=eventKind(e);
      let status;
      if (timeMs<start) status=stopped?'blocked':'pending';
      else if (kind==='timeline') status='fired';
      else if (kind==='hit') status=!stopped && timeMs<end?'conditional':'whiff';
      else if (timeMs>=end) status='ended';
      else { beforeBoxes++; status=stopped?'closed':'active'; }
      return {id:e.id,type:e.type,name:e.name||'',kind,start,end,status};
    });
    return {timeMs,total,threshold,mode,decision,frameIndex:frameAt(clip,timeMs).index,
      beforeBoxes,afterBoxes:stopped?0:beforeBoxes,rows};
  }

  function cloneFrame(clip, frameId) {
    const index = clip.frames.findIndex(frame => frame.id === frameId);
    if (index < 0) return null;
    const result = clone(clip.frames[index]);
    result.id = uid('frame');
    result.annotations = (result.annotations || []).map(item => ({ ...item, id: uid('annotation') }));
    clip.frames.splice(index + 1, 0, result);
    // Events are intentionally not copied: duplicating a held pose must not add damage or sounds.
    return result;
  }

  function removeFrame(clip, frameId) {
    if (!clip || !Array.isArray(clip.frames) || clip.frames.length <= 1) return false;
    const index = clip.frames.findIndex(frame => frame.id === frameId);
    if (index < 0) return false;
    const predecessor = index > 0 ? clip.frames[index - 1].id : null;
    clip.frames.splice(index, 1);
    clip.events = (clip.events || []).filter(event => event.frameId !== frameId).map(event => {
      if (event.endFrameId !== frameId) return event;
      return { ...event, endFrameId: predecessor && predecessor !== event.frameId ? predecessor : null };
    });
    normalizeRanges(clip);
    return true;
  }

  function normalizeRanges(clip) {
    const indices = new Map(clip.frames.map((frame, index) => [frame.id, index]));
    clip.events = (clip.events || []).filter(event => indices.has(event.frameId));
    for (const event of clip.events) {
      if (!event.endFrameId) continue;
      if (!indices.has(event.endFrameId) || event.endFrameId === event.frameId) { event.endFrameId = null; continue; }
      if (indices.get(event.endFrameId) < indices.get(event.frameId)) {
        // A dormant end may cross the bound pose. Never swap a point cue
        // onto an unrelated earlier frame; undo retains the original data.
        if (eventKind(event)==='timeline') { event.endFrameId=null; continue; }
        // Preserve both endpoint identities for an actual continuous window.
        const oldStart = event.frameId;
        event.frameId = event.endFrameId;
        event.endFrameId = oldStart;
      }
    }
  }

  function reorderFrame(clip, frameId, toIndex) {
    const from = clip.frames.findIndex(frame => frame.id === frameId);
    if (from < 0 || !finite(toIndex)) return false;
    const destination = clamp(Math.trunc(toIndex), 0, clip.frames.length - 1);
    if (from === destination) return false;
    const [frame] = clip.frames.splice(from, 1);
    clip.frames.splice(destination, 0, frame);
    normalizeRanges(clip);
    return true;
  }

  // Compatibility helper for existing scripts with the old 10..5000 ms clamp.
  // Editor controls use planHolds instead: imported v1 holds can be outside it.
  function retime(clip, frameIds, factor) {
    if (!finite(factor) || factor <= 0) throw new RangeError(t('error.scale'));
    const ids = frameIds == null ? null : new Set(frameIds);
    let changed = 0;
    for (const frame of clip.frames || []) {
      if (ids && !ids.has(frame.id)) continue;
      const next = Math.round(clamp(frame.duration * factor, 10, 5000) * 1000) / 1000;
      if (next !== frame.duration) { frame.duration = next; changed++; }
    }
    return changed;
  }

  // A positive frame also needs a distinct end on the running clip clock.
  // Validate the proposed durations in playback order before touching undo or state.
  function checkHolds(durations) {
    let elapsed=0;
    for (const ms of durations) {
      if (!finite(ms) || ms<=0 || ms>LIMITS.duration) throw new RangeError(t('error.frameTime'));
      const end=elapsed+ms;
      if (end<=elapsed) throw new RangeError(t('error.holdPrecision'));
      if (end>LIMITS.clipDuration) throw new RangeError(t('error.longest'));
      elapsed=end;
    }
    return elapsed;
  }

  function planHolds(clip, frameIds, edit) {
    const ids=new Set(frameIds), changes=new Map();
    const scale=own(edit,'factor');
    if (scale===own(edit,'durationMs') || (scale&&(!finite(edit.factor)||edit.factor<=0)))
      throw new RangeError(t('error.scale'));
    if (!ids.size) throw new Error(t('error.selectFrame'));
    const holds=clip.frames.map(f=>{
      if (!ids.delete(f.id)) return f.duration;
      // Limit binary multiplication noise, not the user's typed precision.
      const ms=scale ? Number((f.duration*edit.factor).toPrecision(15)) : edit.durationMs;
      if (ms!==f.duration) changes.set(f.id,ms);
      return ms;
    });
    if (ids.size) throw new Error(t('error.selectFrame'));
    checkHolds(holds);
    return changes;
  }

  // Derive contiguous runs, not a global bag of equally labelled poses.
  // No schema change: the existing frame phase is the source of truth.
  function phaseRuns(clip) {
    const runs = [];
    let clock = 0;
    for (const [i, f] of ((clip && clip.frames) || []).entries()) {
      let run = runs[runs.length - 1];
      if (!run || run.phase !== f.phase) {
        run = { phase: f.phase, firstId: f.id, lastId: f.id, fromIndex:i, toIndex:i, count:0, startMs:clock, durationMs:0 };
        runs.push(run);
      }
      run.lastId = f.id; run.toIndex = i; run.count++;
      run.durationMs += f.duration; clock += f.duration;
    }
    return runs;
  }

  // Pure planning: validate before the editor enters undo history.
  // Reserve 1 ms per frame; distribute the remaining whole milliseconds by the old time proportions.
  // Cumulative rounding keeps the last endpoint exact without independently rounding every duration.
  // An over-cap request is refused, not silently shortened or spread into another phase.
  function planPhaseDuration(clip, firstId, lastId, targetMs) {
    if (!Number.isSafeInteger(targetMs) || targetMs < 1 || targetMs > LIMITS.clipDuration)
      throw new Error(t('error.duration'));
    const run = phaseRuns(clip).find(r => r.firstId === firstId && r.lastId === lastId);
    if (!run) throw new Error(t('error.phaseChanged'));
    if (!finite(run.durationMs) || run.durationMs <= 0) throw new Error(t('error.phaseTime'));
    if (targetMs === run.durationMs) return [];
    if (targetMs < run.count) throw new Error(t('error.minRun',run.count));
    const frames = clip.frames.slice(run.fromIndex, run.toIndex+1);
    const budget = targetMs - run.count;
    let allocated = 0, weight = 0;
    const updates = frames.map((f,i) => {
      if (!finite(f.duration)||f.duration<=0||f.duration>LIMITS.duration) throw new Error(t('error.sourceFrame'));
      weight += f.duration;
      const end = i === frames.length-1 ? budget : clamp(Math.round(budget*(weight/run.durationMs)),allocated,budget);
      const durationMs = 1+end-allocated; allocated=end;
      if (durationMs>LIMITS.duration) throw new Error(t('error.phaseLong'));
      return {frameId:f.id,durationMs};
    });
    const next = clip.frames.reduce((sum,f,i)=>sum+(i>=run.fromIndex&&i<=run.toIndex?updates[i-run.fromIndex].durationMs:f.duration),0);
    if (!finite(next)||next>LIMITS.clipDuration) throw new Error(t('error.longest'));
    return updates;
  }

  function validId(value) {
    return typeof value === 'string' && /^[A-Za-z0-9_][A-Za-z0-9_.:-]{0,127}$/.test(value) && !FORBIDDEN.has(value);
  }

  function plain(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
    const proto = Object.getPrototypeOf(value);
    if (proto !== Object.prototype && proto !== null) return false;
    return Object.entries(Object.getOwnPropertyDescriptors(value)).every(([key, d]) => !FORBIDDEN.has(key) && !d.get && !d.set);
  }

  function dataArray(value, max) {
    if (!Array.isArray(value) || value.length > max || Object.getPrototypeOf(value) !== Array.prototype) return false;
    const keys = Reflect.ownKeys(value);
    if (keys.length !== value.length + 1) return false; // JSON arrays are dense and have no named properties.
    return keys.every(key => {
      if (key === 'length') return true;
      if (typeof key !== 'string' || String(Number(key)) !== key || Number(key) < 0 || Number(key) >= value.length) return false;
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      return !descriptor.get && !descriptor.set;
    });
  }

  function imageHeader(data, mime) {
    try {
      const prefix = data.slice(0, Math.min(32, data.length));
      let bytes;
      if (typeof root.atob === 'function') bytes = Array.from(root.atob(prefix), char => char.charCodeAt(0));
      else if (typeof Buffer !== 'undefined') bytes = Array.from(Buffer.from(prefix, 'base64'));
      else return true; // Browser and supported Node provide atob; actual decoder is the final check.
      if (mime === 'image/png') return [137, 80, 78, 71, 13, 10, 26, 10].every((n, i) => bytes[i] === n);
      if (mime === 'image/jpeg') return bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
      return bytes[0] === 82 && bytes[1] === 73 && bytes[2] === 70 && bytes[3] === 70 && bytes[8] === 87 && bytes[9] === 69 && bytes[10] === 66 && bytes[11] === 80;
    } catch (_) { return false; }
  }

  function validateProject(raw) {
    const errors = [];
    const err = (path, message) => { if (errors.length < 80) errors.push(path + t('validate.colon') + message); };
    const budget = { nodes: 0, points: 0, annotations: 0, frames: 0, chars: 0, text: 0, events: 0, revisions: 0 };
    const checkObj = (value, path) => { if (!plain(value)) { err(path, t('validate.object')); return false; } return true; };
    const text = (value, path, fallback = '', max = 1024) => {
      if (value === undefined) return fallback;
      if (typeof value !== 'string' || value.length > max) { err(path, t('validate.textLimit', max)); return fallback; }
      budget.text += value.length;
      if (budget.text > LIMITS.totalTextChars) { err(path, t('validate.textBudget')); return fallback; }
      return value;
    };
    const num = (value, path, fallback, min, max, integer = false) => {
      if (value === undefined) return fallback;
      if (!finite(value) || value < min || value > max || (integer && !Number.isInteger(value))) { err(path, t('validate.range')); return fallback; }
      return value;
    };
    const ident = (value, path) => { if (!validId(value)) { err(path, t('validate.id')); return ''; } return value; };
    const enumValue = (value, values, path, fallback) => {
      if (value === undefined) return fallback;
      if (!values.includes(value)) { err(path, t('validate.enum')); return fallback; } return value;
    };
    const list = (value, path, max, optional = false) => {
      if (value === undefined && optional) return [];
      if (!dataArray(value, max)) { err(path, t('validate.arrayLimit', max)); return []; }
      return value;
    };
    function point(value, path, fallback, normalized = true) {
      if (value === undefined) return { ...fallback };
      if (!checkObj(value, path)) return { ...fallback };
      return { x: num(value.x, path + '.x', fallback.x, normalized ? 0 : -100000, normalized ? 1 : 100000), y: num(value.y, path + '.y', fallback.y, normalized ? 0 : -100000, normalized ? 1 : 100000) };
    }
    function rect(value, path, normalized, asset) {
      if (!checkObj(value, path)) return { x: 0, y: 0, w: normalized ? 1 : 1, h: normalized ? 1 : 1 };
      const out = {
        x: num(value.x, path + '.x', 0, 0, normalized ? 1 : LIMITS.dimension),
        y: num(value.y, path + '.y', 0, 0, normalized ? 1 : LIMITS.dimension),
        w: num(value.w, path + '.w', 1, Number.MIN_VALUE, normalized ? 1 : LIMITS.dimension),
        h: num(value.h, path + '.h', 1, Number.MIN_VALUE, normalized ? 1 : LIMITS.dimension)
      };
      if (normalized && (out.x + out.w > 1.0000001 || out.y + out.h > 1.0000001)) err(path, t('validate.bounds'));
      if (asset && (out.x + out.w > asset.width + 0.000001 || out.y + out.h > asset.height + 0.000001)) err(path, t('validate.slice'));
      return out;
    }
    function safeJson(value, path, depth = 0, seen = new Set()) {
      if (++budget.nodes > LIMITS.genericNodes || depth > LIMITS.genericDepth) { err(path, t('validate.depth')); return null; }
      if (value === null || typeof value === 'boolean') return value;
      if (typeof value === 'string') return text(value, path, '', 65536);
      if (typeof value === 'number') { if (!finite(value)) err(path, t('validate.finite')); return finite(value) ? value : 0; }
      if (!value || typeof value !== 'object') { err(path, t('validate.json')); return null; }
      if (seen.has(value)) { err(path, t('validate.cycle')); return null; }
      seen.add(value);
      let out;
      if (Array.isArray(value)) {
        if (!dataArray(value, 32768)) { err(path, t('validate.arrayKind')); out = []; }
        else out = value.map((item, i) => safeJson(item, path + '[' + i + ']', depth + 1, seen));
      } else if (checkObj(value, path)) {
        out = {};
        const keys = Object.keys(value);
        if (keys.length > 8192) err(path, t('validate.fields'));
        else for (const key of keys) out[key] = safeJson(value[key], path + '.' + key, depth + 1, seen);
      } else out = null;
      seen.delete(value);
      return out;
    }
    if (!checkObj(raw, t('validate.project'))) return { ok: false, errors, project: null };
    if (raw.format !== FORMAT) err('format', t('validate.format'));
    if (raw.version !== VERSION) err('version', t('validate.version'));
    const project = {
      format: FORMAT, version: VERSION, id: ident(raw.id, 'id'), name: text(raw.name, 'name', t.source('project.default'), 256),
      assets: {}, clips: [], rig: null, references: {}, parts: [], activeClipId: null
    };
    if (checkObj(raw.assets, 'assets')) {
      const keys = Object.keys(raw.assets);
      if (keys.length > LIMITS.assets) err('assets', t('validate.assetCount'));
      else for (const key of keys) {
        const path = 'assets.' + key, value = raw.assets[key];
        ident(key, path);
        if (!checkObj(value, path)) continue;
        const id = ident(value.id, path + '.id');
        if (id !== key) err(path, t('validate.key'));
        const data = value.dataUrl;
        let mime = 'image/png';
        if (typeof data !== 'string' || data.length > LIMITS.maxAssetChars) err(path + '.dataUrl', t('validate.image'));
        else if (budget.chars + data.length > LIMITS.totalAssetChars) err(path + '.dataUrl', t('validate.assets'));
        else {
          budget.chars += data.length;
          const match = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/]*={0,2})$/i.exec(data);
          if (!match || !match[2] || match[2].length % 4 !== 0) err(path + '.dataUrl', t('validate.embedded'));
          else {
            mime = match[1].toLowerCase();
            if (!imageHeader(match[2], mime)) err(path + '.dataUrl', t('validate.header'));
          }
        }
        if (value.mime !== undefined && value.mime !== mime) err(path + '.mime', t('validate.mime'));
        const width = num(value.width, path + '.width', 0, 1, LIMITS.dimension, true);
        const height = num(value.height, path + '.height', 0, 1, LIMITS.dimension, true);
        if (!width || !height) err(path, t('validate.size'));
        if (width * height > LIMITS.pixels) err(path, t('validate.pixels'));
        project.assets[key] = { id, name: text(value.name, path + '.name', t.source('assets.count'), 512), dataUrl: typeof data === 'string' ? data : '', width, height, mime };
      }
    }
    if (budget.chars > LIMITS.totalAssetChars) err('assets', t('validate.assets'));

    function assetRef(value, path) {
      const id = ident(value, path);
      if (!own(project.assets, id)) err(path, t('validate.ref'));
      return id;
    }
    function frame(value, path, ids) {
      if (!checkObj(value, path)) return null;
      const id = ident(value.id, path + '.id');
      if (ids.has(id)) err(path, t('validate.frameId'));
      ids.add(id);
      const assetId = assetRef(value.assetId, path + '.assetId');
      const out = {
        id, assetId, rect: rect(value.rect, path + '.rect', false, project.assets[assetId]),
        duration: num(value.duration, path + '.duration', 80, Number.MIN_VALUE, LIMITS.duration),
        origin: point(value.origin, path + '.origin', { x: 0.5, y: 0.9 }),
        offset: point(value.offset, path + '.offset', { x: 0, y: 0 }, false),
        phase: enumValue(value.phase, PHASES, path + '.phase', 'ready'),
        label: text(value.label, path + '.label', '', 512), note: text(value.note, path + '.note', '', 32768), annotations: [], revisions: []
      };
      const annotationIds = new Set();
      const annotations = list(value.annotations, path + '.annotations', LIMITS.annotationsPerFrame, true);
      budget.annotations += annotations.length;
      if (budget.annotations > LIMITS.totalAnnotations) { err(path + '.annotations', t('validate.notes')); return out; }
      for (const [i, item] of annotations.entries()) {
        const p = path + '.annotations[' + i + ']';
        if (!checkObj(item, p)) continue;
        const aid = ident(item.id, p + '.id');
        if (annotationIds.has(aid)) err(p, t('validate.noteId'));
        annotationIds.add(aid);
        const sourcePoints = list(item.points, p + '.points', LIMITS.annotationPoints);
        budget.points += sourcePoints.length;
        if (budget.points > LIMITS.totalAnnotationPoints) { err(p + '.points', t('validate.points')); continue; }
        const points = sourcePoints.map((n, j) => point(n, p + '.points[' + j + ']', { x: 0, y: 0 }));
        const tool = enumValue(item.tool, ['rect', 'arrow', 'pen'], p + '.tool', 'rect');
        if (points.length < (tool === 'pen' ? 1 : 2)) err(p, t('validate.emptyPoints'));
        out.annotations.push({ id: aid, tool, points, text: text(item.text, p + '.text', '', 8192) });
      }
      const revisions = list(value.revisions, path + '.revisions', 100, true);
      budget.revisions += revisions.length;
      if (budget.revisions > LIMITS.totalRevisions) { err(path + '.revisions', t('validate.revisions')); return out; }
      for (const [i, rev] of revisions.entries()) {
        const p = path + '.revisions[' + i + ']';
        if (!checkObj(rev, p)) continue;
        const rid = assetRef(rev.assetId, p + '.assetId');
        const revision = { assetId: rid, rect: rect(rev.rect, p + '.rect', false, project.assets[rid]), versionId: ident(rev.versionId, p + '.versionId') };
        // Optional origin records allow future asset revisions to preserve registration explicitly.
        if (rev.origin !== undefined) revision.origin = point(rev.origin, p + '.origin', { x: 0.5, y: 0.9 });
        if (rev.name !== undefined) revision.name = text(rev.name, p + '.name', '', 512);
        if (rev.createdAt !== undefined) revision.createdAt = text(rev.createdAt, p + '.createdAt', '', 100);
        out.revisions.push(revision);
      }
      return out;
    }
    function clip(value, path, baseline = false) {
      if (!checkObj(value, path)) return null;
      const frames = list(value.frames, path + '.frames', LIMITS.framesPerClip);
      if (!frames.length) err(path + '.frames', t('validate.emptyClip'));
      budget.frames += frames.length;
      if (budget.frames > LIMITS.totalFrames) { err(path + '.frames', t('validate.frames')); return null; }
      const frameIds = new Set(), eventIds = new Set();
      const out = {
        id: ident(value.id, path + '.id'), name: text(value.name, path + '.name', t.source('clip.item'), 256),
        kind: enumValue(value.kind, ['normal', 'skill', 'baked'], path + '.kind', 'normal'),
        frames: frames.map((f, i) => frame(f, path + '.frames[' + i + ']', frameIds)).filter(Boolean),
        events: [], settings: { ...SETTINGS }, baseline: null
      };
      const frameIndices = new Map(out.frames.map((f, i) => [f.id, i]));
      if (duration(out) > LIMITS.clipDuration) err(path, t('validate.hour'));
      const events = list(value.events, path + '.events', LIMITS.eventsPerClip, true);
      budget.events += events.length;
      if (budget.events > LIMITS.totalEvents) { err(path + '.events', t('validate.eventCount')); return out; }
      for (const [i, valueEvent] of events.entries()) {
        const p = path + '.events[' + i + ']';
        if (!checkObj(valueEvent, p)) continue;
        const id = ident(valueEvent.id, p + '.id');
        if (eventIds.has(id)) err(p, t('validate.eventId'));
        eventIds.add(id);
        const frameId = ident(valueEvent.frameId, p + '.frameId');
        if (!frameIds.has(frameId)) err(p, t('validate.start'));
        const endFrameId = valueEvent.endFrameId == null ? null : ident(valueEvent.endFrameId, p + '.endFrameId');
        if (endFrameId && !frameIds.has(endFrameId)) err(p, t('validate.end'));
        if (endFrameId && frameIndices.get(endFrameId) < frameIndices.get(frameId)) err(p, t('validate.reversed'));
        const type = enumValue(valueEvent.type, EVENT_TYPES, p + '.type', 'spark');
        const event = {
          id, frameId, endFrameId, type,
          trigger: enumValue(valueEvent.trigger, ['timeline', 'hit'], p + '.trigger', type === 'hitbox' || type === 'slash' ? 'timeline' : 'hit'),
          position: point(valueEvent.position, p + '.position', { x: 0.8, y: 0.5 }),
          rect: valueEvent.rect === undefined ? { x: 0.55, y: 0.2, w: 0.4, h: 0.5 } : rect(valueEvent.rect, p + '.rect', true),
          value: num(valueEvent.value, p + '.value', 40, 0, type === 'hitstop' ? 5000 : 100),
          name: text(valueEvent.name, p + '.name', '', 512)
        };
        out.events.push(event);
      }
      if (value.settings !== undefined && checkObj(value.settings, path + '.settings')) {
        const s = value.settings;
        out.settings = {
          damage: num(s.damage, path + '.settings.damage', SETTINGS.damage, 0, 100000),
          knockback: num(s.knockback, path + '.settings.knockback', SETTINGS.knockback, -10000, 10000),
          hitstop: num(s.hitstop, path + '.settings.hitstop', SETTINGS.hitstop, 0, 5000),
          cancelAt: num(s.cancelAt, path + '.settings.cancelAt', SETTINGS.cancelAt, 0, 1),
          bufferMs: num(s.bufferMs, path + '.settings.bufferMs', SETTINGS.bufferMs, 0, 5000)
        };
      }
      if (value.baseline != null) {
        if (baseline) err(path + '.baseline', t('validate.nested'));
        else out.baseline = clip(value.baseline, path + '.baseline', true);
      }
      return out;
    }
    const clipIds = new Set();
    project.clips = list(raw.clips, 'clips', LIMITS.clips).map((value, i) => {
      const out = clip(value, 'clips[' + i + ']');
      if (out) { if (clipIds.has(out.id)) err('clips[' + i + ']', t('validate.clipId')); clipIds.add(out.id); }
      return out;
    }).filter(Boolean);
    if (budget.frames > LIMITS.totalFrames) err('clips', t('validate.frames'));
    if (budget.points > LIMITS.totalAnnotationPoints || budget.annotations > LIMITS.totalAnnotations) err('annotations', t('validate.notes'));
    if (raw.activeClipId != null) {
      const active = ident(raw.activeClipId, 'activeClipId');
      if (!clipIds.has(active)) err('activeClipId', t('validate.active'));
      project.activeClipId = active;
    } else project.activeClipId = project.clips.length ? project.clips[0].id : null;
    if (raw.references !== undefined && !checkObj(raw.references, 'references')) { /* issue already collected */ }
    for (const key of VIEW_KEYS) {
      const value = plain(raw.references) ? raw.references[key] : null;
      project.references[key] = value == null ? null : assetRef(value, 'references.' + key);
    }
    project.rig = raw.rig == null ? null : safeJson(raw.rig, 'rig');
    project.parts = list(raw.parts, 'parts', 1024, true).map((value, i) => safeJson(value, 'parts[' + i + ']'));
    const partIds = new Set();
    for (const [i, part] of project.parts.entries()) {
      if (!plain(part)) { err('parts[' + i + ']', t('validate.part')); continue; }
      const id = ident(part.id, 'parts[' + i + '].id');
      if (partIds.has(id)) err('parts[' + i + ']', t('validate.partId'));
      partIds.add(id);
      assetRef(part.assetId, 'parts[' + i + '].assetId');
    }
    return { ok: errors.length === 0, errors, project: errors.length ? null : project };
  }

  function aiRequest(project, clip, frameId, options = {}) {
    const index = clip.frames.findIndex(frame => frame.id === frameId);
    if (index < 0) throw new Error(t('error.noEditFrame'));
    const frame = clip.frames[index];
    const count = clamp(Math.trunc(Number(options.neighborCount) || 2), 1, 4);
    function metadata(f) {
      return {
        frameId: f.id, assetId: f.assetId, assetName: project.assets[f.assetId] ? project.assets[f.assetId].name : '',
        rect: clone(f.rect), origin: clone(f.origin), offset: clone(f.offset), durationMs: f.duration,
        startMs: frameStart(clip, f.id), phase: f.phase, label: f.label || ''
      };
    }
    const constraints = options.constraints === undefined
      ? [t('request.character'), t('request.canvas'), t('request.region'), t('request.neighbors')]
      : (Array.isArray(options.constraints) ? options.constraints.map(String) : [String(options.constraints)]);
    const instruction = options.instruction ?? options.instructions ?? options.note ?? frame.note ?? '';
    return {
      format: 'forgeframe.ai-request', version: 1, id: uid('task'), createdAt: new Date().toISOString(),
      task: 'edit_frame', project: { id: project.id, name: project.name },
      clip: { id: clip.id, name: clip.name, kind: clip.kind, durationMs: duration(clip) },
      target: metadata(frame), instruction: String(instruction), constraints,
      annotations: clone(frame.annotations || []),
      neighbors: {
        previous: clip.frames.slice(Math.max(0, index - count), index).map(metadata),
        next: clip.frames.slice(index + 1, index + 1 + count).map(metadata)
      },
      timing: { frameOrder: clip.frames.map(f => f.id), durationsMs: clip.frames.map(f => f.duration), events: clone(clip.events || []) },
      images: {},
      expectedReturn: {
        targetFrameId: frame.id, projectId: project.id, clipId: clip.id,
        format: 'transparent PNG, same canvas size as current cropped frame',
        width: frame.rect.w, height: frame.rect.h,
        preserveTimingAndEvents: true, replaceOriginalAutomatically: false
      }
    };
  }

  function runtimeExport(project) {
    const result = validateProject(project);
    if (!result.ok) throw new Error(t('error.invalidProject') + result.errors.slice(0, 4).join(t('validate.join')));
    return result.project;
  }

  function downloadName(name, ext) {
    let base = String(name || 'forgeframe').normalize('NFC').replace(/[\x00-\x1f\x7f<>:"/\\|?*]/g, '-').replace(/^[.\s]+|[.\s]+$/g, '');
    base = Array.from(base).slice(0, 100).join('') || 'forgeframe';
    if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(base)) base = '_' + base;
    const extension = String(ext || '').replace(/^\.+/, '').replace(/[^a-zA-Z0-9._-]/g, '').replace(/\.+$/g, '');
    if (!extension || base.toLowerCase().endsWith('.' + extension.toLowerCase())) return base;
    return base + '.' + extension;
  }

  const api = Object.freeze({
    t, FORMAT, VERSION, VIEW_KEYS, SETTINGS, LIMITS, uid, clone, newProject, makeFrame, makeClip, recipeClip,
    duration, frameAt, frameStart, eventTime, eventKind, eventsBetween, activeHitboxes, inspectInterrupt, cloneFrame, removeFrame,
    reorderFrame, retime, checkHolds, planHolds, phaseRuns, planPhaseDuration, validateProject, aiRequest, runtimeExport, downloadName
  });
  root.FFCore = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
