(function (root) {
  'use strict';
  const DEG = Math.PI / 180;
  const VIEW_DEFS = [
    ['front', '正面', 0], ['frontRight', '右前', 45], ['right', '右侧', 90],
    ['backRight', '右后', 135], ['back', '背面', 180], ['backLeft', '左后', 225],
    ['left', '左侧', 270], ['frontLeft', '左前', 315]
  ];
  const clone = value => JSON.parse(JSON.stringify(value));
  const clamp = (value, lo, hi) => Math.max(lo, Math.min(hi, value));
  const num = (value, fallback = 0) => Number.isFinite(Number(value)) ? Number(value) : fallback;
  const uid = prefix => root.FFCore ? root.FFCore.uid(prefix) : `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 9)}`;
  const angleDelta = (a, b) => ((b - a + 540) % 360 + 360) % 360 - 180;
  const basePose = bones => Object.fromEntries(bones.map(b => [b.id, {angle: b.angle, x: b.x, y: b.y, length: b.length}]));
  const completePose = (bones,pose) => Object.fromEntries(bones.map(b=>[b.id,{angle:b.angle,x:b.x,y:b.y,length:b.length,...((pose||{})[b.id]||{})}]));

  function defaultRig() {
    const bone = (id, name, parentId, length, angle, width, color, shape, z, x = 0, y = 0) =>
      ({id, name, parentId, length, angle, width, color, shape, z, x, y, visible: true});
    const bones = [
      bone('pelvis', '骨盆 · 根', null, 0, 0, 22, '#355f62', 'hips', 0, 0, -82),
      bone('thigh_l', '后腿 · 大腿', 'pelvis', 39, 116, 13, '#253d49', 'limb', -5),
      bone('shin_l', '后腿 · 小腿', 'thigh_l', 40, -26, 11, '#304b56', 'limb', -5),
      bone('foot_l', '后脚', 'shin_l', 18, -90, 12, '#1c2b37', 'boot', -4),
      bone('torso', '躯干', 'pelvis', 57, -90, 26, '#6bafa1', 'torso', 0),
      bone('scarf', '披巾', 'torso', 65, -80, 14, '#d8b16f', 'ribbon', -6, -5, -4),
      bone('head', '头部', 'torso', 27, 0, 24, '#e8c4a0', 'head', 4),
      bone('arm_l', '后臂 · 上臂', 'torso', 31, -112, 10, '#477d7d', 'limb', -3, -9, -7),
      bone('forearm_l', '后臂 · 前臂', 'arm_l', 30, 60, 9, '#59978b', 'limb', -3),
      bone('thigh_r', '前腿 · 大腿', 'pelvis', 41, 65, 15, '#3c6568', 'limb', 2),
      bone('shin_r', '前腿 · 小腿', 'thigh_r', 39, 25, 12, '#416f70', 'limb', 2),
      bone('foot_r', '前脚', 'shin_r', 21, -90, 13, '#243b44', 'boot', 3),
      bone('arm_r', '持剑 · 上臂', 'torso', 32, 120, 13, '#7ab9a5', 'limb', 5, -8, 8),
      bone('forearm_r', '持剑 · 前臂', 'arm_r', 33, -55, 11, '#95cdb3', 'limb', 6),
      bone('sword', '剑', 'forearm_r', 84, -30, 5, '#dbe8e5', 'blade', 7)
    ];
    const rest = basePose(bones);
    const wind = clone(rest);
    Object.assign(wind.pelvis, {x: -6, y: -79});
    wind.torso.angle = -102;
    wind.arm_r.angle = 64;
    wind.forearm_r.angle = -100;
    wind.sword.angle = -36;
    wind.scarf.angle = -65;
    const strike = clone(rest);
    Object.assign(strike.pelvis, {x: 8, y: -80});
    strike.torso.angle = -74;
    strike.arm_r.angle = 55;
    strike.forearm_r.angle = 17;
    strike.sword.angle = 0;
    strike.scarf.angle = -105;
    const follow = clone(strike);
    follow.arm_r.angle = 105;
    follow.forearm_r.angle = -4;
    follow.sword.angle = 28;
    follow.torso.angle = -69;
    return {
      version: 1, bones, pose: clone(rest), duration: 1000, fps: 12,
      keyframes: [
        {id: 'pose_ready', time: 0, name: '准备', easing: 'smooth', pose: clone(rest)},
        {id: 'pose_wind', time: 260, name: '蓄势', easing: 'linear', pose: wind},
        {id: 'pose_hit', time: 380, name: '出刃', easing: 'linear', pose: strike},
        {id: 'pose_follow', time: 560, name: '随势', easing: 'smooth', pose: follow},
        {id: 'pose_end', time: 1000, name: '收势', easing: 'smooth', pose: clone(rest)}
      ],
      bake: {width: 320, height: 320, originX: 0.4, originY: 0.85, scale: 1},
      referenceNotes: ''
    };
  }

  function validateRig(value) {
    const errors = [];
    if (!value || typeof value !== 'object' || !Array.isArray(value.bones)) return {ok: false, errors: ['骨架数据缺少 bones。'], rig: null};
    if (!value.bones.length || value.bones.length > 96) errors.push('骨骼数量应在 1—96 之间。');
    const ids = new Set();
    const bones = value.bones.map((b, i) => {
      if (!b || typeof b !== 'object') {errors.push(`第 ${i + 1} 根骨骼无效。`); return {};}
      if (typeof b.id !== 'string' || !b.id || ids.has(b.id) || ['__proto__','constructor','prototype'].includes(b.id)) errors.push('骨骼 ID 无效或重复。');
      ids.add(b.id);
      for (const key of ['x', 'y', 'length', 'angle']) if (!Number.isFinite(b[key])) errors.push(`${b.name || b.id} 的 ${key} 不是数值。`);
      if (b.length < 0 || b.length > 2000) errors.push('骨骼长度超出 0—2000。');
      return {...b, name: String(b.name || '骨骼').slice(0, 100), width: clamp(num(b.width, 12), 1, 300), z: clamp(num(b.z), -100, 100),
        color: /^#[0-9a-fA-F]{6}$/.test(b.color) ? b.color : '#81bea9', shape: ['hips','torso','head','ribbon','limb','boot','blade'].includes(b.shape) ? b.shape : 'limb', visible: b.visible !== false};
    });
    const byId = Object.fromEntries(bones.map(b => [b.id, b]));
    for (const b of bones) {
      if (b.parentId != null && !ids.has(b.parentId)) errors.push(`骨骼 ${b.id} 的父级不存在。`);
      const seen = new Set([b.id]);
      let parent = b.parentId;
      while (parent && byId[parent]) {
        if (seen.has(parent)) {errors.push('骨架存在循环父子关系。'); break;}
        seen.add(parent); parent = byId[parent].parentId;
      }
    }
    const duration = num(value.duration, 1000);
    if (duration < 100 || duration > 30000) errors.push('骨架动画时长应在 100—30000 毫秒之间。');
    const checkPose = (pose, label) => {
      if (!pose || typeof pose !== 'object' || Array.isArray(pose)) {errors.push(`${label} 缺少姿势数据。`); return;}
      for (const [id, v] of Object.entries(pose)) {
        if (!ids.has(id)) {errors.push(`${label} 引用不存在的骨骼。`); continue;}
        if (!v || typeof v !== 'object') {errors.push(`${label} 姿势格式无效。`); continue;}
        for (const key of ['angle','x','y','length']) if (Object.prototype.hasOwnProperty.call(v,key) && (!Number.isFinite(v[key]) || Math.abs(v[key]) > 100000)) errors.push(`${label} 含无效数值。`);
        if (v.length != null && v.length < 0) errors.push(`${label} 含负骨长。`);
      }
    };
    checkPose(value.pose || basePose(bones), '编辑姿势');
    const keyframes = Array.isArray(value.keyframes) ? value.keyframes : [];
    if (keyframes.length > 500) errors.push('关键帧数量超过 500。');
    const keyIds = new Set(), keyTimes = new Set();
    for (const k of keyframes) {
      if (!k || typeof k.id !== 'string' || !k.id || keyIds.has(k.id)) {errors.push('关键帧 ID 缺失或重复。'); continue;}
      keyIds.add(k.id);
      if (!Number.isFinite(k.time) || k.time < 0 || k.time > duration) errors.push('关键帧时间超出动画范围。');
      if(keyTimes.has(k.time))errors.push('同一时间不能有多个关键帧。');keyTimes.add(k.time);
      checkPose(k.pose, '关键帧');
    }
    if (errors.length) return {ok: false, errors: [...new Set(errors)], rig: null};
    const bake = value.bake || {};
    return {ok: true, errors: [], rig: {
      version: 1, bones, pose: clone(value.pose || basePose(bones)),
      keyframes: keyframes.map(k => ({id: k.id, time: k.time, name: String(k.name || '姿势').slice(0, 80), easing: ['linear','smooth','hold'].includes(k.easing) ? k.easing : 'linear', pose: clone(k.pose)})).sort((a,b) => a.time-b.time),
      duration, fps: clamp(num(value.fps, 12), 1, 60),
      bake: {width: clamp(Math.round(num(bake.width, 320)), 64, 2048), height: clamp(Math.round(num(bake.height, 320)), 64, 2048), originX: clamp(num(bake.originX, .4), 0, 1), originY: clamp(num(bake.originY, .85), 0, 1), scale: clamp(num(bake.scale, 1), .1, 8)},
      referenceNotes: String(value.referenceNotes || '').slice(0, 5000)
    }};
  }

  function samplePose(rig, timeMs) {
    const base = basePose(rig.bones || []);
    const keys = (rig.keyframes || []).slice().sort((a, b) => a.time - b.time);
    if (!keys.length) return completePose(rig.bones,rig.pose);
    const t = clamp(num(timeMs), 0, num(rig.duration, 1000));
    if (t <= keys[0].time) return completePose(rig.bones,keys[0].pose);
    if (t >= keys[keys.length - 1].time) return completePose(rig.bones,keys[keys.length - 1].pose);
    let a = keys[0], b = keys[1];
    for (let i = 0; i < keys.length - 1; i++) if (t >= keys[i].time && t < keys[i + 1].time) {a = keys[i]; b = keys[i+1]; break;}
    let f = clamp((t - a.time) / Math.max(1e-6, b.time - a.time), 0, 1);
    if (a.easing === 'hold') f = 0;
    else if (a.easing === 'smooth') f = f * f * (3 - 2 * f);
    const result = {};
    for (const bone of rig.bones) {
      const av = {...base[bone.id], ...(a.pose[bone.id] || {})};
      const bv = {...base[bone.id], ...(b.pose[bone.id] || {})};
      result[bone.id] = {
        angle: av.angle + angleDelta(av.angle, bv.angle) * f,
        x: av.x + (bv.x - av.x) * f, y: av.y + (bv.y - av.y) * f,
        length: av.length + (bv.length - av.length) * f
      };
    }
    return result;
  }

  function worldBones(rig, pose) {
    const bones = rig.bones || [], byId = Object.fromEntries(bones.map(b => [b.id, b])), result = Object.create(null);
    const visiting = new Set();
    function resolve(b) {
      if (result[b.id]) return result[b.id];
      if (visiting.has(b.id)) return null;
      visiting.add(b.id);
      const p = {...b, ...((pose || rig.pose || {})[b.id] || {})};
      const parent = b.parentId && byId[b.parentId] ? resolve(byId[b.parentId]) : null;
      const pa = parent ? parent.angle * DEG : 0;
      const x = (parent ? parent.ex : 0) + num(p.x) * Math.cos(pa) - num(p.y) * Math.sin(pa);
      const y = (parent ? parent.ey : 0) + num(p.x) * Math.sin(pa) + num(p.y) * Math.cos(pa);
      const angle = (parent ? parent.angle : 0) + num(p.angle);
      const length = Math.max(0, num(p.length));
      const out = {id: b.id, x, y, ex: x + Math.cos(angle*DEG)*length, ey: y + Math.sin(angle*DEG)*length, angle, length, bone: b};
      visiting.delete(b.id); result[b.id] = out; return out;
    }
    bones.forEach(resolve);
    return result;
  }

  function drawBuiltin(ctx, b, w) {
    const length = w.length, width = num(b.width, 12);
    ctx.save(); ctx.translate(w.x,w.y); ctx.rotate(w.angle*DEG);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.fillStyle = b.color || '#81bea9'; ctx.strokeStyle = '#17282f';
    if (b.shape === 'blade') {
      ctx.fillStyle = '#dbe9e6'; ctx.beginPath(); ctx.moveTo(6,-3); ctx.lineTo(length-10,-4); ctx.lineTo(length,0); ctx.lineTo(length-10,4); ctx.lineTo(6,3); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = '#95bfc1'; ctx.lineWidth = 1; ctx.stroke();
      ctx.strokeStyle = '#d7b36f'; ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(3,-9); ctx.lineTo(3,9); ctx.stroke();
      ctx.strokeStyle = '#44596a'; ctx.lineWidth = 5; ctx.beginPath(); ctx.moveTo(-9,0); ctx.lineTo(1,0); ctx.stroke();
    } else if (b.shape === 'head') {
      ctx.beginPath(); ctx.ellipse(length-10,0,16,13,0,0,Math.PI*2); ctx.fill();
      ctx.fillStyle = '#243740'; ctx.beginPath(); ctx.moveTo(length-21,-13); ctx.lineTo(length+4,-12); ctx.lineTo(length+6,2); ctx.lineTo(length-6,8); ctx.lineTo(length-8,-4); ctx.lineTo(length-22,3); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#f5d4ae'; ctx.beginPath(); ctx.moveTo(length-12,11); ctx.lineTo(length-9,17); ctx.lineTo(length-17,12); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#223c43'; ctx.fillRect(length-7,7,2,3);
      ctx.fillStyle = '#d8b16f'; ctx.fillRect(-2,-10,8,20);
    } else if (b.shape === 'torso') {
      ctx.beginPath(); ctx.moveTo(-7,-width*.58); ctx.lineTo(length-4,-width*.5); ctx.lineTo(length+2,width*.43); ctx.lineTo(-7,width*.7); ctx.closePath(); ctx.fill();
      ctx.lineWidth=2; ctx.stroke();
      ctx.fillStyle='#b8d5bd'; ctx.beginPath(); ctx.moveTo(length-2,4); ctx.lineTo(length-18,-5); ctx.lineTo(-3,-5); ctx.lineTo(-3,2); ctx.closePath();ctx.fill();
      ctx.fillStyle='#c2a268'; ctx.fillRect(1,-width*.6,7,width*1.25);
    } else if (b.shape === 'hips') {
      ctx.beginPath();ctx.moveTo(-17,-7);ctx.lineTo(18,-7);ctx.lineTo(29,24);ctx.lineTo(-9,30);ctx.lineTo(-25,22);ctx.closePath();ctx.fill();
      ctx.lineWidth=2;ctx.stroke();ctx.fillStyle='#d4b77f';ctx.fillRect(-17,-7,35,6);
    } else if (b.shape === 'ribbon') {
      ctx.beginPath();ctx.moveTo(0,-6);ctx.quadraticCurveTo(length*.4,-width,length,4);ctx.lineTo(length-10,12);ctx.quadraticCurveTo(length*.4,3,0,6);ctx.closePath();ctx.fill();
    } else if (b.shape === 'boot') {
      ctx.beginPath();ctx.moveTo(-5,-width/2);ctx.lineTo(length-3,-width/2);ctx.lineTo(length+5,3);ctx.lineTo(length+5,8);ctx.lineTo(-5,8);ctx.closePath();ctx.fill();
    } else {
      ctx.lineWidth=width+3;ctx.beginPath();ctx.moveTo(0,0);ctx.lineTo(length,0);ctx.stroke();
      ctx.strokeStyle=b.color||'#81bea9';ctx.lineWidth=width;ctx.stroke();
      ctx.fillStyle=b.color||'#81bea9';ctx.beginPath();ctx.arc(length,0,width*.52,0,Math.PI*2);ctx.fill();
    }
    ctx.restore();
  }

  function render(ctx, rig, parts, images, timeMs, opts = {}) {
    const pose = opts.pose || samplePose(rig,timeMs);
    const world = worldBones(rig,pose);
    const visibleParts = (parts || []).filter(p => p.visible !== false && world[p.boneId]);
    const bound = new Set(visibleParts.filter(p => images && (images[p.assetId] || (images.get && images.get(p.assetId)))).map(p => p.boneId));
    const items = [];
    for (const b of rig.bones) if (b.visible !== false && !bound.has(b.id)) items.push({z: num(b.z), bone:b});
    for (const part of visibleParts) items.push({z:num(part.z,world[part.boneId].bone.z),part});
    items.sort((a,b)=>a.z-b.z);
    for (const item of items) {
      if (item.bone) drawBuiltin(ctx,item.bone,world[item.bone.id]);
      else {
        const part=item.part, img=images && (images[part.assetId] || (images.get && images.get(part.assetId)));
        if(!img || !img.width) continue;
        const w=world[part.boneId], off=part.offset||{}, pivot=part.pivot||{};
        ctx.save();ctx.translate(w.x,w.y);ctx.rotate(w.angle*DEG);ctx.translate(num(off.x),num(off.y));ctx.rotate(num(part.angle)*DEG);
        ctx.scale(num(part.scaleX,1),num(part.scaleY,1));
        ctx.drawImage(img,-num(pivot.x,.5)*img.width,-num(pivot.y,.5)*img.height);ctx.restore();
      }
    }
    if(opts.showBones) {
      for(const b of rig.bones) {
        const w=world[b.id], selected=b.id===opts.selectedBoneId;
        ctx.strokeStyle=selected?'#f0c58a':'rgba(186,235,221,.65)';ctx.lineWidth=selected?2.4:1.2;
        ctx.beginPath();ctx.moveTo(w.x,w.y);ctx.lineTo(w.ex,w.ey);ctx.stroke();
        ctx.beginPath();ctx.arc(w.ex,w.ey,selected?4.5:3,0,Math.PI*2);ctx.fillStyle=selected?'#efc58a':'#9ee0c4';ctx.fill();
        if(selected){ctx.strokeStyle='#131c20';ctx.lineWidth=1;ctx.stroke();}
      }
    }
    return world;
  }

  function element(tag, attrs = {}, ...children) {
    const node=document.createElement(tag);
    for(const [k,v] of Object.entries(attrs)) {
      if(k==='class')node.className=v;
      else if(k==='text')node.textContent=v;
      else if(k.startsWith('on'))node.addEventListener(k.slice(2),v);
      else if(k==='checked')node.checked=!!v;
      else if(k==='value')node.value=v;
      else if(v!=null)node.setAttribute(k,String(v));
    }
    children.flat().forEach(c=>{if(c!=null)node.append(typeof c==='string'?document.createTextNode(c):c);});
    return node;
  }
  const button=(label,action,cls='')=>element('button',{type:'button',class:`button ${cls}`,onclick:action},label);
  function field(label, input) {return element('label',{class:'ff-rig-field'},element('span',{class:'muted'},label),input);}
  function numberInput(value, onChange, attrs={}) {return element('input',{class:'field',type:'number',value,step:1,...attrs,onchange:e=>onChange(num(e.target.value,value))});}
  function selectInput(options, value, onChange) {
    const s=element('select',{class:'field',onchange:e=>onChange(e.target.value)});
    options.forEach(([v,l])=>s.append(element('option',{value:v},l)));s.value=value;return s;
  }
  function canvasMetrics(canvas) {
    const rect=canvas.getBoundingClientRect(), ratio=Math.min(2,root.devicePixelRatio||1);
    const w=Math.max(280,rect.width),h=Math.max(260,rect.height);
    if(canvas.width!==Math.round(w*ratio)||canvas.height!==Math.round(h*ratio)){canvas.width=Math.round(w*ratio);canvas.height=Math.round(h*ratio);}
    const ctx=canvas.getContext('2d');ctx.setTransform(ratio,0,0,ratio,0,0);return {ctx,w,h,ratio};
  }
  function notify(api,msg){if(api.notify)api.notify(msg);}
  function fileInput(multiple,onFiles){
    const input=element('input',{type:'file',accept:'image/png,image/jpeg,image/webp',style:'display:none'});
    input.multiple=multiple;input.addEventListener('change',()=>{if(input.files.length)onFiles([...input.files]);input.value='';});return input;
  }
  function createAssetCache(api,onLoad){
    const images=Object.create(null),pending=new Set();let epoch=0;
    function load(id){
      if(!id||images[id]||pending.has(id))return;
      const requestEpoch=epoch;pending.add(id);
      Promise.resolve(api.loadImage(id)).then(img=>{if(requestEpoch!==epoch)return;images[id]=img;pending.delete(id);if(onLoad)onLoad();}).catch(()=>{if(requestEpoch===epoch)pending.delete(id);});
    }
    async function all(ids){const requestEpoch=epoch,out=Object.create(null);await Promise.all([...new Set(ids)].filter(Boolean).map(async id=>{const img=images[id]||await api.loadImage(id);out[id]=img;if(requestEpoch===epoch)images[id]=img;}));return out;}
    function clear(){epoch++;pending.clear();Object.keys(images).forEach(id=>delete images[id]);}
    return {images,load,all,clear};
  }
  function descendants(rig,id){
    const ids=new Set([id]);let changed=true;while(changed){changed=false;for(const b of rig.bones)if(ids.has(b.parentId)&&!ids.has(b.id)){ids.add(b.id);changed=true;}}
    return ids;
  }
  function prepareRig(project,fallback){if(!project.rig)project.rig=clone(fallback);if(!Array.isArray(project.parts))project.parts=[];return project.rig;}
  function fitViewport(rig,width,height,zoomOverride) {
    const b=rig.bake,frameWidth=b.width/b.scale,frameHeight=b.height/b.scale;
    const top=width<560?90:58,bottom=34,availableHeight=Math.max(40,height-top-bottom);
    const zoom=zoomOverride==null?Math.max(.005,Math.min((width-40)/frameWidth,availableHeight/frameHeight,5)):zoomOverride;
    return {zoom,x:(width-frameWidth*zoom)/2+frameWidth*b.originX*zoom,y:top+(availableHeight-frameHeight*zoom)/2+frameHeight*b.originY*zoom};
  }

  function mount(container, api) {
    const fallback=defaultRig();
    const state={bone:'arm_r',part:null,key:'pose_ready',time:0,playing:false,poseMode:true,draft:null,zoom:1,autoFit:true,bones:true,onion:false,loop:true,destroyed:false,baking:false};
    const host=element('section',{class:'ff-rig','aria-label':'骨骼与部件编辑器'});
    const bonePanel=element('aside',{class:'ff-rig-panel ff-rig-bones'});
    const main=element('div',{class:'ff-rig-main'});
    const inspector=element('aside',{class:'ff-rig-panel ff-rig-inspector'});
    const top=element('div',{class:'ff-rig-stage-tools'});
    const canvas=element('canvas',{class:'ff-rig-canvas',tabindex:0,'aria-label':'拖动骨骼末端摆姿势，按住 Shift 可改变骨长'});
    const stage=element('div',{class:'ff-rig-stage'},top,canvas);
    const stageHint=element('div',{class:'ff-rig-stage-hint'},'拖动末端旋转 · Shift + 拖动改变骨长 · 选择骨盆可平移');
    stage.append(stageHint);
    const timeline=element('div',{class:'ff-rig-timeline'});
    const bakePanel=element('div',{class:'ff-rig-bake ff-rig-panel'});
    main.append(stage,timeline,bakePanel);host.append(bonePanel,main,inspector);container.replaceChildren(host);
    const cache=createAssetCache(api,()=>{if(!state.destroyed)draw();});
    let raf=0,lastTimestamp=0,lastWorld={},lastViewport={x:0,y:0,zoom:1},projectIdentity=api.getProject();
    const rig=()=>api.getProject().rig||fallback;
    const parts=()=>api.getProject().parts||[];
    const pose=()=>state.draft||(state.poseMode?completePose(rig().bones,rig().pose):samplePose(rig(),state.time));
    function change(label,fn){api.commit(label,p=>fn(prepareRig(p,fallback),p));refresh();}
    function stop(){state.playing=false;lastTimestamp=0;if(raf)cancelAnimationFrame(raf);raf=0;}
    function setPoseValue(key,value){
      const current=pose(),id=state.bone;stop();state.poseMode=true;
      current[id]={...current[id],[key]:value};
      change('调整骨骼姿势',r=>{r.pose=current;});
    }
    function editBone(key,value){change('修改骨骼属性',r=>{const b=r.bones.find(b=>b.id===state.bone);if(b)b[key]=value;});}
    function editPart(key,value){change('调整部件绑定',(_,p)=>{const part=p.parts.find(p=>p.id===state.part);if(part)part[key]=value;});}
    function row(...children){return element('div',{class:'ff-rig-row'},...children);}
    function grid(...children){return element('div',{class:'ff-rig-grid'},...children);}
    function section(title,sub){return element('div',{class:'ff-rig-section-head'},element('h3',{},title),sub?element('span',{class:'muted'},sub):null);}
    function checkbox(label,checked,onchange){return element('label',{class:'ff-rig-check'},element('input',{type:'checkbox',checked,onchange:e=>onchange(e.target.checked)}),label);}
    function selectBone(id){state.bone=id;state.part=null;refresh();}
    function addBone(){
      if(rig().bones.length>=96){notify(api,'最多支持 96 根骨骼。');return;}
      const id=uid('bone'),parentId=state.bone||null;
      const b={id,name:'新骨骼',parentId,x:0,y:0,length:36,angle:0,width:10,color:'#81bea9',shape:'limb',z:8,visible:true};
      const transform={x:0,y:0,length:36,angle:0};state.bone=id;state.poseMode=true;
      change('添加子骨骼',r=>{r.bones.push(b);r.pose[id]=clone(transform);r.keyframes.forEach(k=>{k.pose[id]=clone(transform);});});
    }
    function removeBone(){
      const ids=descendants(rig(),state.bone);
      if(ids.size===rig().bones.length){notify(api,'至少保留一根骨骼。可以先新增一个根骨骼。');return;}
      const next=rig().bones.find(b=>!ids.has(b.id));state.bone=next.id;state.part=null;
      change('删除骨骼与子级绑定',(r,p)=>{
        r.bones=r.bones.filter(b=>!ids.has(b.id));ids.forEach(id=>{delete r.pose[id];r.keyframes.forEach(k=>delete k.pose[id]);});
        p.parts=p.parts.filter(part=>!ids.has(part.boneId));
      });notify(api,`已删除 ${ids.size} 根骨骼及其绑定部件；可撤销恢复。`);
    }
    function capture(){
      const p=pose(),time=Math.round(state.time),existing=rig().keyframes.find(k=>Math.abs(k.time-time)<1);
      const id=existing?existing.id:uid('pose');state.key=id;state.poseMode=false;stop();
      change(existing?'更新当前关键帧':'记录关键帧',r=>{
        r.pose=clone(p);
        const key=r.keyframes.find(k=>k.id===id);
        if(key)key.pose=clone(p);else r.keyframes.push({id,time,name:`姿势 ${r.keyframes.length+1}`,easing:'linear',pose:clone(p)});
        r.keyframes.sort((a,b)=>a.time-b.time);
      });
      notify(api,existing?'当前关键帧已更新。':`已在 ${time} ms 记录姿势。`);
    }
    function play(){
      if(state.playing){stop();refresh();return;}
      if(!rig().keyframes.length){notify(api,'先记录至少一个关键帧。');return;}
      state.poseMode=false;if(state.time>=rig().duration)state.time=0;state.playing=true;lastTimestamp=0;refresh();raf=requestAnimationFrame(tick);
    }
    function tick(now){
      if(state.destroyed||!state.playing)return;
      if(container.hidden||!host.isConnected){stop();return;}
      if(lastTimestamp)state.time+=Math.min(100,now-lastTimestamp);lastTimestamp=now;
      if(state.time>=rig().duration){if(state.loop)state.time%=rig().duration;else{state.time=rig().duration;stop();refresh();return;}}
      updateTransport();draw();raf=requestAnimationFrame(tick);
    }
    let scrub=null,timeLabel=null;
    function updateTransport(){if(scrub)scrub.value=state.time;if(timeLabel)timeLabel.textContent=`${Math.round(state.time)} / ${rig().duration} ms`;}
    function refreshBones(){
      const r=rig(),list=element('div',{class:'ff-rig-bone-list'});
      const depth=b=>{let d=0,parent=b.parentId;const seen=new Set();while(parent&&d<12&&!seen.has(parent)){seen.add(parent);d++;parent=r.bones.find(x=>x.id===parent)?.parentId;}return d;};
      r.bones.forEach(b=>{
        const item=button('',()=>selectBone(b.id),`ff-rig-bone-item ${state.bone===b.id?'is-active':''}`);
        item.style.paddingLeft=`${12+depth(b)*12}px`;
        item.append(element('span',{class:'ff-rig-bone-dot',style:`background:${/^#[\da-f]{6}$/i.test(b.color)?b.color:'#81bea9'}`}),element('span',{},b.name),element('small',{class:'muted'},parts().some(p=>p.boneId===b.id)?'▧':'○'));
        list.append(item);
      });
      bonePanel.replaceChildren(section('骨架结构',`${r.bones.length} 根`),element('p',{class:'ff-rig-help'},'父骨骼带动子骨骼。先选中，再在画布拖动末端。'),list,row(button('＋ 子骨骼',addBone),button('＋ 根',()=>{state.bone=null;addBone();},'quiet')),
        button('删除选中及子级',removeBone,'quiet ff-rig-delete'),element('p',{class:'ff-rig-help'},'删除会一起移除该分支的部件绑定，可通过顶部撤销恢复。'));
    }
    function refreshTop(){
      const badge=element('span',{class:`ff-rig-mode ${state.poseMode?'is-edit':''}`},state.poseMode?'编辑姿势 · 点击记录写入动画':'关键帧插值预览');
      top.replaceChildren(badge,row(checkbox('骨骼',state.bones,v=>{state.bones=v;draw();}),checkbox('洋葱皮',state.onion,v=>{state.onion=v;draw();}),
        button('−',()=>{state.autoFit=false;state.zoom=clamp(state.zoom-.15,.03,5);refreshTop();draw();},'quiet'),element('span',{class:'ff-rig-zoom'},`${Math.round(state.zoom*100)}%`),button('＋',()=>{state.autoFit=false;state.zoom=clamp(state.zoom+.15,.03,5);refreshTop();draw();},'quiet'),button('适合',()=>{state.autoFit=true;draw();},'quiet')));
    }
    function refreshTimeline(){
      const r=rig();
      scrub=element('input',{type:'range',min:0,max:r.duration,step:1,value:state.time,'aria-label':'骨架动画时间',oninput:e=>{stop();state.poseMode=false;state.time=num(e.target.value);state.key=null;updateTransport();draw();refreshTop();},onchange:()=>refresh()});
      timeLabel=element('span',{class:'ff-rig-time'},`${Math.round(state.time)} / ${r.duration} ms`);
      const chips=element('div',{class:'ff-rig-keyframes'});
      r.keyframes.slice().sort((a,b)=>a.time-b.time).forEach(k=>{
        const chip=button('',()=>{stop();state.key=k.id;state.time=k.time;state.poseMode=false;refresh();},`ff-rig-key ${k.id===state.key?'is-active':''}`);
        chip.append(element('span',{},k.name),element('small',{},`${k.time} ms`));chips.append(chip);
      });
      if(!r.keyframes.length)chips.append(element('p',{class:'ff-rig-help'},'摆好第一组姿势，点击「记录姿势」。'));
      const controls=row(button(state.playing?'Ⅱ 暂停':'▶ 播放',play,'primary'),button('记录姿势',capture),checkbox('循环',state.loop,v=>state.loop=v),timeLabel);
      timeline.replaceChildren(controls,scrub,chips);
      const selected=r.keyframes.find(k=>k.id===state.key);
      if(selected){
        const name=element('input',{class:'field',value:selected.name,maxlength:80,onchange:e=>change('命名关键帧',r=>{r.keyframes.find(k=>k.id===state.key).name=e.target.value||'姿势';})});
        const time=numberInput(selected.time,value=>{
          value=clamp(Math.round(value),0,r.duration);
          if(r.keyframes.some(k=>k.id!==selected.id&&Math.abs(k.time-value)<1)){notify(api,'该时间已存在关键帧；请移动到其他时间。');refresh();return;}
          state.time=value;change('移动关键帧',r=>{r.keyframes.find(k=>k.id===selected.id).time=value;r.keyframes.sort((a,b)=>a.time-b.time);});
        },{min:0,max:r.duration});
        const easing=selectInput([['linear','匀速衔接'],['smooth','缓入缓出'],['hold','定格后切换']],selected.easing,value=>change('调整关键帧过渡',r=>{r.keyframes.find(k=>k.id===selected.id).easing=value;}));
        const remove=button('删除关键帧',()=>{stop();state.key=null;change('删除关键帧',r=>{r.keyframes=r.keyframes.filter(k=>k.id!==selected.id);});},'quiet');
        timeline.append(element('div',{class:'ff-rig-key-editor'},field('关键帧',name),field('时间 ms',time),field('通往下一帧',easing),remove));
      }
      timeline.append(element('p',{class:'ff-rig-help'},'拖动或修改属性后，点击「记录姿势」写入当前时间；同一时间再次记录会更新该关键帧。'));
    }
    const partUpload=fileInput(true,async files=>{
      const sourceProject=api.getProject();
      try{
        const selected=rig().bones.find(b=>b.id===state.bone)||rig().bones[0],incoming=[];
        for(const file of files){
          const assetId=await api.addAsset(file,file.name),image=await api.loadImage(assetId);
          if(api.getProject()!==sourceProject)throw new Error('项目已切换或撤销，未应用部件绑定。');
          const scale=clamp((selected.length||40)/Math.max(1,image.width),.01,20);
          incoming.push({id:uid('part'),name:file.name.replace(/\.[^.]+$/,''),assetId,boneId:selected.id,pivot:{x:.1,y:.5},offset:{x:0,y:0},scaleX:scale,scaleY:scale,angle:0,z:selected.z,visible:true});
          cache.images[assetId]=image;
        }
        if(state.destroyed)return;state.part=incoming[0]?.id||null;
        change('导入并绑定部件',(_,p)=>p.parts.push(...incoming));notify(api,`已绑定 ${incoming.length} 个部件；请调整枢轴和缩放。`);
      }catch(error){notify(api,`部件导入失败：${error.message||error}`);}
    });host.append(partUpload);
    function refreshInspector(){
      const r=rig(),b=r.bones.find(b=>b.id===state.bone)||r.bones[0],bp={...b,...pose()[b.id]};state.bone=b.id;
      const name=element('input',{class:'field',value:b.name,maxlength:100,onchange:e=>editBone('name',e.target.value||'骨骼')});
      const excluded=descendants(r,b.id);
      const parent=selectInput([['','无 · 根骨骼'],...r.bones.filter(v=>!excluded.has(v.id)).map(v=>[v.id,v.name])],b.parentId||'',v=>editBone('parentId',v||null));
      const body=element('div',{class:'ff-rig-inspector-section'},section('骨骼属性'),field('名称',name),field('父级',parent),
        grid(field('角度 °',numberInput(Math.round(bp.angle*10)/10,v=>setPoseValue('angle',clamp(v,-3600,3600)),{step:1})),field('长度 px',numberInput(Math.round(bp.length*10)/10,v=>setPoseValue('length',clamp(v,0,2000)),{min:0,max:2000,step:1}))),
        grid(field('相对 X',numberInput(Math.round(bp.x*10)/10,v=>setPoseValue('x',clamp(v,-2000,2000)))),field('相对 Y',numberInput(Math.round(bp.y*10)/10,v=>setPoseValue('y',clamp(v,-2000,2000))))),
        element('p',{class:'ff-rig-help'},'子骨骼的 X / Y 从父骨末端计算，并随父骨旋转。骨长变化会移动关节，不会自动拉伸绑定部件。'),
        grid(field('显示层级',numberInput(b.z,v=>editBone('z',clamp(v,-100,100)),{min:-100,max:100})),field('示例颜色',element('input',{type:'color',class:'field',value:b.color,onchange:e=>editBone('color',e.target.value)}))),
        checkbox('显示未绑定骨骼的示例形状',b.visible!==false,v=>editBone('visible',v)),
        button('恢复初始姿势',()=>{stop();state.poseMode=true;change('恢复骨架初始姿势',r=>{r.pose=basePose(r.bones);});},'quiet'));
      const partList=element('div',{class:'ff-rig-part-list'});
      parts().forEach(p=>{
        cache.load(p.assetId);
        const item=button('',()=>{state.part=p.id;state.bone=p.boneId;refresh();},`ff-rig-part-item ${state.part===p.id?'is-active':''}`),asset=api.getProject().assets[p.assetId];
        if(asset)item.append(element('img',{src:asset.dataUrl,alt:'',loading:'lazy'}));
        item.append(element('span',{},p.name),element('small',{class:'muted'},r.bones.find(b=>b.id===p.boneId)?.name||'未绑定'));partList.append(item);
      });
      if(!parts().length)partList.append(element('p',{class:'ff-rig-help'},'导入后按基准骨长等比缩放，骨架不会改变。请校准部件的枢轴与角度；绑定后会替代该骨骼的示例图形。'));
      const partsPanel=element('div',{class:'ff-rig-inspector-section'},section('部件绑定',`${parts().length} 件`),button('＋ 导入部件并绑定',()=>partUpload.click()),partList);
      const p=parts().find(p=>p.id===state.part);
      if(p){
        const nested=(key,axis,v)=>editPart(key,{...(p[key]||{}),[axis]:v});
        partsPanel.append(field('部件名称',element('input',{class:'field',value:p.name,maxlength:100,onchange:e=>editPart('name',e.target.value||'部件')})),
          field('绑定骨骼',selectInput(r.bones.map(b=>[b.id,b.name]),p.boneId,v=>{state.bone=v;editPart('boneId',v);})),
          grid(field('枢轴 X (0–1)',numberInput(num(p.pivot?.x,.5),v=>nested('pivot','x',clamp(v,0,1)),{min:0,max:1,step:.01})),field('枢轴 Y (0–1)',numberInput(num(p.pivot?.y,.5),v=>nested('pivot','y',clamp(v,0,1)),{min:0,max:1,step:.01}))),
          grid(field('偏移 X',numberInput(num(p.offset?.x),v=>nested('offset','x',clamp(v,-4000,4000)))),field('偏移 Y',numberInput(num(p.offset?.y),v=>nested('offset','y',clamp(v,-4000,4000))))),
          grid(field('缩放 X',numberInput(num(p.scaleX,1),v=>editPart('scaleX',clamp(v,-20,20)),{min:-20,max:20,step:.05})),field('缩放 Y',numberInput(num(p.scaleY,1),v=>editPart('scaleY',clamp(v,-20,20)),{min:-20,max:20,step:.05}))),
          grid(field('旋转 °',numberInput(num(p.angle),v=>editPart('angle',clamp(v,-3600,3600)))),field('显示层级',numberInput(num(p.z),v=>editPart('z',clamp(v,-100,100)),{min:-100,max:100}))),
          checkbox('显示部件',p.visible!==false,v=>editPart('visible',v)),button('移除部件绑定',()=>{const id=p.id;state.part=null;change('移除部件绑定',(_,project)=>{project.parts=project.parts.filter(p=>p.id!==id);});},'quiet ff-rig-delete'));
      }
      inspector.replaceChildren(body,partsPanel);
    }
    function bakeSettings(key,value){change('调整骨架导出设置',r=>{r.bake[key]=value;});}
    function refreshBake(){
      const r=rig(),b=r.bake;
      const content=element('div',{class:'ff-rig-bake-settings'},
        field('动画时长 ms',numberInput(r.duration,v=>{
          v=clamp(Math.round(v),100,30000);
          if(r.keyframes.some(k=>k.time>v)){notify(api,'请先把超出新时长的关键帧移回范围内。');refresh();return;}
          state.time=Math.min(state.time,v);change('调整骨架动画时长',r=>{r.duration=v;});
        },{min:100,max:30000,step:10})),
        field('生成帧率',numberInput(r.fps,v=>change('调整骨架生成帧率',r=>{r.fps=clamp(Math.round(v),1,60);}),{min:1,max:60})),
        field('单帧宽',numberInput(b.width,v=>bakeSettings('width',clamp(Math.round(v),64,2048)),{min:64,max:2048,step:16})),
        field('单帧高',numberInput(b.height,v=>bakeSettings('height',clamp(Math.round(v),64,2048)),{min:64,max:2048,step:16})),
        field('角色缩放',numberInput(b.scale,v=>bakeSettings('scale',clamp(v,.1,8)),{min:.1,max:8,step:.1})),
        field('原点 X',numberInput(b.originX,v=>bakeSettings('originX',clamp(v,0,1)),{min:0,max:1,step:.05})),
        field('原点 Y',numberInput(b.originY,v=>bakeSettings('originY',clamp(v,0,1)),{min:0,max:1,step:.05})));
      const bake=button(state.baking?'正在生成…':'生成精灵图 → 动作剪辑',()=>bakeAnimation(true),'primary');
      const png=button('导出精灵图 PNG',()=>bakeAnimation(false));
      bake.disabled=png.disabled=state.baking;
      const details=element('details',{class:'ff-rig-bake-details'},element('summary',{},'画幅与帧率'),content);
      bakePanel.replaceChildren(section('生成中间帧',`${Math.ceil(r.duration*r.fps/1000)} 帧`),element('p',{class:'ff-rig-help'},'将已记录的关键姿势插值，按绑定部件绘成透明精灵图。虚线框是实际导出边界。'),details,row(bake,png));
    }
    async function bakeAnimation(intoClip){
      if(state.baking)return;
      const sourceProject=api.getProject(),r=clone(rig()),ps=clone(parts()),b=r.bake,count=Math.ceil(r.duration*r.fps/1000),columns=Math.min(8,count),rows=Math.ceil(count/columns);
      if(count>240||b.width*columns>8192||b.height*rows>8192||b.width*b.height*columns*rows>32000000){notify(api,'本地导出限制为 240 帧、8192 像素边长和 3200 万总像素；请降低帧率、时长或画幅。');return;}
      state.baking=true;refreshBake();
      try{
        const images=await cache.all(ps.filter(p=>p.visible!==false).map(p=>p.assetId));
        if(api.getProject()!==sourceProject)throw new Error('项目已切换或撤销，请重新生成。');
        const sheet=document.createElement('canvas');sheet.width=b.width*columns;sheet.height=b.height*rows;const ctx=sheet.getContext('2d');
        const frameRects=[];
        for(let i=0;i<count;i++){
          const x=(i%columns)*b.width,y=Math.floor(i/columns)*b.height,time=i*r.duration/count;
          ctx.save();ctx.beginPath();ctx.rect(x,y,b.width,b.height);ctx.clip();ctx.translate(x+b.width*b.originX,y+b.height*b.originY);ctx.scale(b.scale,b.scale);render(ctx,r,ps,images,time);ctx.restore();
          frameRects.push({x,y,w:b.width,h:b.height,time,duration:r.duration/count});
        }
        if(intoClip){
          const assetId=await api.addAsset(sheet.toDataURL('image/png'),'骨架动作精灵图.png');
          if(api.getProject()!==sourceProject)throw new Error('项目已切换或撤销，请重新生成。');
          const frames=frameRects.map((f,i)=>{
            const options={duration:f.duration,origin:{x:b.originX,y:b.originY},label:`骨架 ${i+1}`,phase:'ready'};
            return root.FFCore?root.FFCore.makeFrame(assetId,{x:f.x,y:f.y,w:f.w,h:f.h},options):{id:uid('frame'),assetId,rect:{x:f.x,y:f.y,w:f.w,h:f.h},...options,offset:{x:0,y:0},note:'',annotations:[],revisions:[]};
          });
          const clip=root.FFCore?root.FFCore.makeClip('骨架 · 自定义动作',frames,'baked'):{id:uid('clip'),name:'骨架 · 自定义动作',kind:'baked',frames,events:[],settings:{damage:10,knockback:24,hitstop:40,cancelAt:.72,bufferMs:120},baseline:null};
          api.addClip(clip);notify(api,`已生成 ${count} 帧，进入动作剪辑后可继续调整节奏与特效。`);
        }else{
          const blob=await new Promise((resolve,reject)=>sheet.toBlob(v=>v?resolve(v):reject(new Error('PNG 编码失败。')),'image/png'));
          api.download(blob,'骨架动作精灵图.png','image/png');notify(api,`已导出 ${columns} 列 × ${rows} 行，单帧 ${b.width} × ${b.height}，${count} 帧。`);
        }
      }catch(error){notify(api,`生成失败：${error.message||error}`);}finally{state.baking=false;if(!state.destroyed)refreshBake();}
    }
    function draw(){
      if(state.destroyed)return;
      const {ctx,w,h}=canvasMetrics(canvas),r=rig();ctx.clearRect(0,0,w,h);ctx.fillStyle='#131b20';ctx.fillRect(0,0,w,h);
      const viewport=fitViewport(r,w,h,state.autoFit?null:state.zoom),x=viewport.x,y=viewport.y,z=viewport.zoom;
      if(Math.abs(state.zoom-z)>.0001){state.zoom=z;refreshTop();}lastViewport=viewport;
      ctx.strokeStyle='rgba(151,185,176,.055)';ctx.lineWidth=1;
      const spacing=32*z;for(let gx=x%spacing;gx<w;gx+=spacing){ctx.beginPath();ctx.moveTo(gx,0);ctx.lineTo(gx,h);ctx.stroke();}for(let gy=y%spacing;gy<h;gy+=spacing){ctx.beginPath();ctx.moveTo(0,gy);ctx.lineTo(w,gy);ctx.stroke();}
      ctx.strokeStyle='rgba(167,206,192,.18)';ctx.beginPath();ctx.moveTo(0,y);ctx.lineTo(w,y);ctx.stroke();
      ctx.save();ctx.translate(x,y);ctx.scale(z,z);
      const b=r.bake;ctx.save();ctx.setLineDash([4/z,5/z]);ctx.lineWidth=1/z;ctx.strokeStyle='rgba(238,197,138,.23)';ctx.strokeRect(-b.width*b.originX/b.scale,-b.height*b.originY/b.scale,b.width/b.scale,b.height/b.scale);ctx.restore();
      parts().forEach(p=>cache.load(p.assetId));
      if(state.onion&&r.keyframes.length){
        const sorted=r.keyframes.slice().sort((a,b)=>a.time-b.time),before=sorted.filter(k=>k.time<state.time).pop(),after=sorted.find(k=>k.time>state.time);
        ctx.globalAlpha=.16;[before,after].filter(Boolean).forEach(k=>render(ctx,r,parts(),cache.images,k.time));ctx.globalAlpha=1;
      }
      lastWorld=render(ctx,r,parts(),cache.images,state.time,{pose:pose(),showBones:state.bones,selectedBoneId:state.bone});
      ctx.strokeStyle='#90bcb1';ctx.lineWidth=1/z;ctx.beginPath();ctx.moveTo(-5,0);ctx.lineTo(5,0);ctx.moveTo(0,-5);ctx.lineTo(0,5);ctx.stroke();ctx.restore();
    }
    let drag=null;
    function pointerPos(event){const rect=canvas.getBoundingClientRect();return {x:(event.clientX-rect.left-lastViewport.x)/lastViewport.zoom,y:(event.clientY-rect.top-lastViewport.y)/lastViewport.zoom};}
    canvas.addEventListener('pointerdown',event=>{
      if(event.button!==0||state.baking)return;
      const point=pointerPos(event);let target=null,distance=14/lastViewport.zoom;
      for(const b of rig().bones){const w=lastWorld[b.id];if(!w)continue;const d=Math.hypot(point.x-w.ex,point.y-w.ey);if(d<distance){distance=d;target=b;}}
      if(!target)return;
      stop();const previousPoseMode=state.poseMode;state.bone=target.id;state.part=null;state.draft=clone(pose());state.poseMode=true;
      const w=lastWorld[target.id],parent=target.parentId?lastWorld[target.parentId]:null;
      drag={id:target.id,initial:clone(state.draft),start:point,world:clone(w),parentAngle:parent?parent.angle:0,moved:false,previousPoseMode};
      canvas.setPointerCapture(event.pointerId);event.preventDefault();refreshTop();refreshInspector();draw();
    });
    canvas.addEventListener('pointermove',event=>{
      if(!drag)return;
      const p=pointerPos(event),v=state.draft[drag.id];drag.moved=true;
      if(drag.world.length<.1&&!rig().bones.find(b=>b.id===drag.id).parentId){v.x=drag.initial[drag.id].x+p.x-drag.start.x;v.y=drag.initial[drag.id].y+p.y-drag.start.y;}
      else{v.angle=Math.atan2(p.y-drag.world.y,p.x-drag.world.x)/DEG-drag.parentAngle;if(event.shiftKey)v.length=clamp(Math.hypot(p.x-drag.world.x,p.y-drag.world.y),0,2000);}
      draw();
    });
    function finishDrag(event){
      if(!drag)return;const draft=state.draft,moved=drag.moved;if(!moved)state.poseMode=drag.previousPoseMode;drag=null;state.draft=null;
      if(canvas.hasPointerCapture(event.pointerId))canvas.releasePointerCapture(event.pointerId);
      if(moved)change('拖动骨骼姿势',r=>{r.pose=draft;});else refresh();
    }
    canvas.addEventListener('pointerup',finishDrag);
    canvas.addEventListener('pointercancel',()=>{if(drag)state.poseMode=drag.previousPoseMode;drag=null;state.draft=null;refresh();});
    canvas.addEventListener('keydown',e=>{if(e.code==='Space'){e.preventDefault();play();}if(e.code==='Enter'){e.preventDefault();capture();}});
    function refresh(){
      if(state.destroyed)return;
      const project=api.getProject();
      if(project!==projectIdentity){
        const isDifferentProject=project.id!==projectIdentity.id;projectIdentity=project;stop();state.draft=null;drag=null;state.poseMode=true;cache.clear();
        if(isDifferentProject){state.time=0;state.key=rig().keyframes[0]?.id||null;state.part=null;state.autoFit=true;}
      }
      const r=rig();
      if(!r.bones.some(b=>b.id===state.bone))state.bone=r.bones[0].id;
      if(state.key&&!r.keyframes.some(k=>k.id===state.key))state.key=null;
      if(state.part&&!parts().some(p=>p.id===state.part))state.part=null;
      state.time=clamp(state.time,0,r.duration);refreshBones();refreshTop();refreshTimeline();refreshInspector();refreshBake();draw();
    }
    const observer=typeof ResizeObserver!=='undefined'?new ResizeObserver(draw):null;if(observer)observer.observe(stage);
    refresh();
    return {refresh,destroy(){state.destroyed=true;stop();observer?.disconnect();container.replaceChildren();}};
  }

  function removeEdgeBackground(ctx,width,height,tolerance) {
    const image=ctx.getImageData(0,0,width,height),data=image.data,visited=new Uint8Array(width*height),queue=new Int32Array(width*height);
    const corners=[0,width-1,(height-1)*width,width*height-1].map(i=>[data[i*4],data[i*4+1],data[i*4+2],data[i*4+3]]);
    const matches=i=>data[i*4+3]<8||corners.some(c=>c[3]>8&&Math.max(Math.abs(data[i*4]-c[0]),Math.abs(data[i*4+1]-c[1]),Math.abs(data[i*4+2]-c[2]))<=tolerance);
    let start=0,end=0;
    const add=i=>{if(!visited[i]){visited[i]=1;if(matches(i))queue[end++]=i;}};
    for(let x=0;x<width;x++){add(x);add((height-1)*width+x);}for(let y=0;y<height;y++){add(y*width);add(y*width+width-1);}
    while(start<end){const i=queue[start++],x=i%width,y=Math.floor(i/width);data[i*4+3]=0;if(x>0)add(i-1);if(x<width-1)add(i+1);if(y>0)add(i-width);if(y<height-1)add(i+width);}
    ctx.putImageData(image,0,0);return end;
  }

  function mountReferences(container,api) {
    const fallback=defaultRig(),state={view:'front',rect:null,rectAsset:null,bone:'torso',name:'躯干部件',removeBg:false,tolerance:20,destroyed:false,busy:false};
    const host=element('section',{class:'ff-ref','aria-label':'角色参考与部件裁切'}),header=element('div',{class:'ff-ref-header'}),views=element('div',{class:'ff-ref-views'}),workbench=element('div',{class:'ff-ref-workbench'}),toolbar=element('div',{class:'ff-ref-toolbar'});
    const canvas=element('canvas',{class:'ff-ref-canvas',tabindex:0,'aria-label':'拖动框选参考图中的角色部件'}),canvasWrap=element('div',{class:'ff-ref-canvas-wrap'},canvas),sidebar=element('aside',{class:'ff-ref-sidebar ff-rig-panel'}),partsList=element('div',{class:'ff-ref-parts'}),status=element('div',{class:'ff-ref-selection'});
    const center=element('div',{class:'ff-ref-center'},toolbar,canvasWrap,status);workbench.append(center,sidebar);host.append(header,views,workbench,partsList);container.replaceChildren(host);
    let currentImage=null,currentImageId=null,viewTransform={x:0,y:0,scale:1},drag=null,projectIdentity=api.getProject();
    const cache=createAssetCache(api,()=>{if(!state.destroyed)draw();});
    const rig=()=>api.getProject().rig||fallback;
    const refs=()=>api.getProject().references||{};
    const viewName=()=>VIEW_DEFS.find(v=>v[0]===state.view)[1];
    function change(label,fn){api.commit(label,p=>{prepareRig(p,fallback);if(!p.references)p.references=Object.fromEntries(VIEW_DEFS.map(v=>[v[0],null]));fn(p);});refresh();}
    function resetRect(){state.rect=null;state.rectAsset=refs()[state.view]||null;}
    function row(...children){return element('div',{class:'ff-rig-row'},...children);}
    const upload=fileInput(false,async files=>{
      const view=state.view,sourceProject=api.getProject();
      try{
        const assetId=await api.addAsset(files[0],`${viewName()} · ${files[0].name}`);
        if(api.getProject()!==sourceProject)throw new Error('项目已切换或撤销，未应用方向参考。');
        if(state.destroyed)return;
        resetRect();change('导入角色方向参考',p=>{p.references[view]=assetId;});notify(api,'参考图已导入；可以拖动框选需要的部件。');
      }catch(error){notify(api,`参考导入失败：${error.message||error}`);}
    });host.append(upload);
    async function useClipFrame(){
      const project=api.getProject(),clip=project.clips.find(c=>c.id===project.activeClipId)||project.clips[0],frame=clip?.frames[0],view=state.view;
      if(!frame){notify(api,'请先导入一组动作精灵图。');return;}
      try{
        const image=await api.loadImage(frame.assetId),c=document.createElement('canvas'),r=frame.rect;c.width=r.w;c.height=r.h;
        c.getContext('2d').drawImage(image,r.x,r.y,r.w,r.h,0,0,r.w,r.h);
        const id=await api.addAsset(c.toDataURL('image/png'),`${clip.name} · 首帧参考`);
        if(api.getProject()!==project)throw new Error('项目已切换或撤销，未应用方向参考。');
        if(state.destroyed)return;resetRect();change('采用动作首帧参考',p=>{p.references[view]=id;});
      }catch(error){notify(api,`读取动作失败：${error.message||error}`);}
    }
    function refreshHeader(){
      const count=VIEW_DEFS.filter(v=>refs()[v[0]]).length;
      header.replaceChildren(element('div',{},element('div',{class:'ff-rig-eyebrow'},'CHARACTER CONSISTENCY'),element('h2',{},'同一个角色，完整的参考。'),element('p',{class:'ff-rig-help'},'收集八个方向的参考，框选部件，再绑定到骨骼。每个方向保留真实来源。')),
        element('div',{class:'ff-ref-header-actions'},element('span',{class:'ff-ref-count'},`${count} / 8 方向已提供`),button('导出多视图 AI 任务',exportRequest,'primary')));
    }
    function refreshViews(){
      views.replaceChildren();
      VIEW_DEFS.forEach(([key,name,angle])=>{
        const id=refs()[key],asset=api.getProject().assets[id],tile=button('',()=>{state.view=key;resetRect();refresh();},`ff-ref-view ${key===state.view?'is-active':''}`);
        const thumb=element('span',{class:`ff-ref-thumb ${asset?'':'is-empty'}`});
        if(asset)thumb.append(element('img',{src:asset.dataUrl,alt:`${name}参考`}));else thumb.append(element('span',{class:'ff-ref-direction'},`${angle}°`),element('small',{},'待补充'));
        tile.append(thumb,element('span',{class:'ff-ref-view-label'},name,element('small',{class:asset?'is-present':'muted'},asset?'已导入':`${angle}°`)));views.append(tile);
      });
    }
    function refreshToolbar(){
      const clear=button('移除本方向',()=>{resetRect();change('移除方向参考',p=>{p.references[state.view]=null;});},'quiet');clear.disabled=!refs()[state.view];
      toolbar.replaceChildren(element('span',{class:'ff-ref-current'},`${viewName()} · ${VIEW_DEFS.find(v=>v[0]===state.view)[2]}°`),row(button('导入此方向',()=>upload.click()),button('采用当前动作首帧',useClipFrame,'quiet'),clear));
    }
    function refreshSidebar(){
      const r=rig();if(!r.bones.some(b=>b.id===state.bone))state.bone=r.bones[0].id;
      const crop=button(state.busy?'正在裁切…':'裁出 PNG 并绑定',cropPart,'primary');crop.disabled=state.busy||!state.rect||state.rect.w<2||state.rect.h<2||!currentImage;
      const clear=button('清除框选',()=>{state.rect=null;draw();refreshSidebar();},'quiet');clear.disabled=!state.rect;
      const notes=element('textarea',{class:'field ff-ref-notes',rows:4,placeholder:'例如：金色披巾、左侧短发、剑柄红色；所有方向保持比例与衣纹一致。',maxlength:5000,onchange:e=>change('保存角色一致性说明',p=>{p.rig.referenceNotes=e.target.value;})},r.referenceNotes||'');
      sidebar.replaceChildren(element('h3',{},'框选部件'),element('p',{class:'ff-rig-help'},'在参考图上拖出矩形。裁切会保留原图透明度；纯色背景可尝试移除边缘相连的颜色。'),
        field('部件名称',element('input',{class:'field',value:state.name,maxlength:100,oninput:e=>state.name=e.target.value})),
        field('绑定骨骼',selectInput(r.bones.map(b=>[b.id,b.name]),state.bone,v=>state.bone=v)),
        element('label',{class:'ff-rig-check'},element('input',{type:'checkbox',checked:state.removeBg,onchange:e=>{state.removeBg=e.target.checked;refreshSidebar();}}),'去除边缘背景色'),
        field('颜色容差 0–80',numberInput(state.tolerance,v=>{state.tolerance=clamp(Math.round(v),0,80);},{min:0,max:80})),
        state.removeBg?element('p',{class:'ff-rig-help ff-ref-warning'},'按四角颜色移除相连背景。同色的衣服可能被影响；请在骨骼页检查结果。'):'',
        crop,clear,element('div',{class:'ff-ref-divider'}),element('h3',{},'角色约束'),notes,element('p',{class:'ff-rig-help'},'这段说明会进入多视图任务，连同已有参考、角度和缺失方向一起导出。'),
        element('div',{class:'ff-ref-scope'},element('strong',{},'未提供的方向仍为空缺'),element('p',{},'单张图片不含背面信息。用任务文件交给你选择的图像模型或画师，检查后将各方向结果导回这里。')));
    }
    function refreshParts(){
      const ps=api.getProject().parts||[],items=element('div',{class:'ff-ref-parts-grid'});
      ps.forEach(part=>{
        const asset=api.getProject().assets[part.assetId],tile=element('div',{class:'ff-ref-part'});
        if(asset)tile.append(element('img',{src:asset.dataUrl,alt:part.name}));
        tile.append(element('div',{},element('strong',{},part.name),element('small',{class:'muted'},rig().bones.find(b=>b.id===part.boneId)?.name||'未绑定')));items.append(tile);
      });
      partsList.replaceChildren(element('div',{class:'ff-rig-section-head'},element('h3',{},'角色部件库'),element('span',{class:'muted'},`${ps.length} 件 · 到「骨骼工坊」调整枢轴与遮挡顺序`)),ps.length?items:element('p',{class:'ff-rig-help'},'裁出的部件会在这里出现，并自动绑定到你选中的骨骼。'));
    }
    function draw(){
      if(state.destroyed)return;
      const {ctx,w,h}=canvasMetrics(canvas),id=refs()[state.view],image=cache.images[id];currentImage=image||null;currentImageId=id||null;
      ctx.clearRect(0,0,w,h);ctx.fillStyle='#172026';ctx.fillRect(0,0,w,h);
      const cell=16;ctx.fillStyle='rgba(166,198,190,.04)';for(let y=0;y<h;y+=cell)for(let x=0;x<w;x+=cell)if((x/cell+y/cell)%2===0)ctx.fillRect(x,y,cell,cell);
      if(!image){
        ctx.textAlign='center';ctx.fillStyle='#91a19f';ctx.font='14px system-ui, sans-serif';ctx.fillText(id?'正在载入参考图…':`导入${viewName()}参考，或采用动作首帧`,w/2,h/2);
        ctx.font='12px system-ui, sans-serif';ctx.fillStyle='#657b7a';ctx.fillText('导入后，在画布拖出矩形裁切部件',w/2,h/2+26);if(id)cache.load(id);
      }else{
        const scale=Math.min((w-48)/image.width,(h-48)/image.height),x=(w-image.width*scale)/2,y=(h-image.height*scale)/2;viewTransform={x,y,scale};ctx.drawImage(image,x,y,image.width*scale,image.height*scale);
        if(state.rect&&state.rectAsset===id){
          const r=state.rect,rx=x+r.x*scale,ry=y+r.y*scale,rw=r.w*scale,rh=r.h*scale;
          ctx.fillStyle='rgba(6,12,16,.52)';ctx.beginPath();ctx.rect(0,0,w,h);ctx.rect(rx,ry,rw,rh);ctx.fill('evenodd');
          ctx.strokeStyle='#a5e4c8';ctx.lineWidth=1.5;ctx.setLineDash([6,4]);ctx.strokeRect(rx,ry,rw,rh);ctx.setLineDash([]);
          ctx.fillStyle='#a5e4c8';[[rx,ry],[rx+rw,ry],[rx,ry+rh],[rx+rw,ry+rh]].forEach(([px,py])=>ctx.fillRect(px-3,py-3,6,6));
        }
      }
      status.textContent=state.rect?`框选：${Math.round(state.rect.w)} × ${Math.round(state.rect.h)} px · 左上角 (${Math.round(state.rect.x)}, ${Math.round(state.rect.y)})`:(image?`原图 ${image.width} × ${image.height} px · 拖动框选部件`:'等待参考图');
      const cropButton=sidebar.querySelector('.primary');if(cropButton)cropButton.disabled=state.busy||!state.rect||state.rect.w<2||state.rect.h<2||!currentImage;
    }
    function imagePoint(event){const rect=canvas.getBoundingClientRect();return {x:clamp((event.clientX-rect.left-viewTransform.x)/viewTransform.scale,0,currentImage.width),y:clamp((event.clientY-rect.top-viewTransform.y)/viewTransform.scale,0,currentImage.height)};}
    canvas.addEventListener('pointerdown',event=>{
      if(event.button!==0||!currentImage||state.busy)return;
      drag=imagePoint(event);state.rectAsset=currentImageId;state.rect={x:drag.x,y:drag.y,w:0,h:0};canvas.setPointerCapture(event.pointerId);event.preventDefault();draw();
    });
    canvas.addEventListener('pointermove',event=>{
      if(!drag||!currentImage)return;const p=imagePoint(event);state.rect={x:Math.min(p.x,drag.x),y:Math.min(p.y,drag.y),w:Math.abs(p.x-drag.x),h:Math.abs(p.y-drag.y)};draw();
    });
    function finish(event){if(!drag)return;drag=null;if(canvas.hasPointerCapture(event.pointerId))canvas.releasePointerCapture(event.pointerId);if(state.rect.w<2||state.rect.h<2)state.rect=null;draw();refreshSidebar();}
    canvas.addEventListener('pointerup',finish);canvas.addEventListener('pointercancel',finish);
    async function cropPart(){
      if(state.busy||!currentImage||!state.rect)return;
      const sourceProject=api.getProject(),image=currentImage,r=clone(state.rect),bone=rig().bones.find(b=>b.id===state.bone)||rig().bones[0],name=state.name.trim()||'裁切部件';
      r.x=Math.floor(r.x);r.y=Math.floor(r.y);r.w=Math.min(image.width-r.x,Math.max(1,Math.ceil(r.w)));r.h=Math.min(image.height-r.y,Math.max(1,Math.ceil(r.h)));
      if(r.w*r.h>4000000){notify(api,'单个部件请控制在 400 万像素以内。可以缩小框选范围。');return;}
      state.busy=true;refreshSidebar();
      try{
        const c=document.createElement('canvas');c.width=r.w;c.height=r.h;const ctx=c.getContext('2d');ctx.drawImage(image,r.x,r.y,r.w,r.h,0,0,r.w,r.h);
        if(state.removeBg)removeEdgeBackground(ctx,r.w,r.h,state.tolerance);
        const assetId=await api.addAsset(c.toDataURL('image/png'),`${name}.png`),scale=clamp((bone.length||40)/r.w,.01,20);
        if(api.getProject()!==sourceProject)throw new Error('项目已切换或撤销，未应用部件绑定。');
        if(state.destroyed)return;
        change('裁切并绑定角色部件',p=>{p.parts.push({id:uid('part'),name,assetId,boneId:bone.id,pivot:{x:.1,y:.5},offset:{x:0,y:0},scaleX:scale,scaleY:scale,angle:0,z:bone.z,visible:true});});
        notify(api,`已裁出「${name}」，请到骨骼工坊微调枢轴、比例和角度。`);
      }catch(error){notify(api,`裁切失败：${error.message||error}`);}finally{state.busy=false;if(!state.destroyed)refreshSidebar();}
    }
    function exportRequest(){
      const project=api.getProject(),provided=VIEW_DEFS.filter(([key])=>refs()[key]&&project.assets[refs()[key]]),missing=VIEW_DEFS.filter(([key])=>!refs()[key]);
      if(!provided.length){notify(api,'先导入至少一个方向的参考图，再导出多视图任务。');return;}
      const request={
        format:'forgeframe.turnaround-request',version:1,projectId:project.id,projectName:project.name,createdAt:new Date().toISOString(),
        task:'根据已提供的角色参考绘制缺失的方向；已有参考为约束，不代表所有角度已知。生成后需人工核对，再分别导回动刻。',
        coordinates:'正面 0°，依次为角色右前 45°、右侧 90°、右后 135°、背面 180°、左后 225°、左侧 270°、左前 315°。',
        views:VIEW_DEFS.map(([key,name,angle])=>({key,name,angle,status:refs()[key]?'provided':'missing',assetId:refs()[key]||null})),
        missingViews:missing.map(([key])=>key),referenceImages:provided.map(([key,name])=>({view:key,name,assetId:refs()[key],width:project.assets[refs()[key]].width,height:project.assets[refs()[key]].height,dataUrl:project.assets[refs()[key]].dataUrl})),
        identityNotes:rig().referenceNotes||'',
        constraints:['各视图保持角色身高、头身比、发型、服装、武器、配色与材质一致。','统一正交或弱透视相机、站姿、脚底基线与画布尺寸，完整保留头发和武器。','每个方向输出独立 PNG；尽量使用透明背景，禁止文字、标签、水印。','明确左右不对称特征；不要仅镜像正面冒充背面，不要凭空改变服饰结构。','遮挡导致未知的细节属于设计推断，需要人工确认；不要宣称恢复了真实隐藏面。'],
        returnFormat:{images:'每方向一张 PNG，文件名使用 views.key',review:'检查方向、角色一致性与透明边缘后，手动导入对应方向槽。'},
        parts:(project.parts||[]).map(p=>({name:p.name,boneId:p.boneId,assetId:p.assetId}))
      };
      api.download(JSON.stringify(request,null,2),'角色多视图-AI任务.json','application/json');notify(api,`已导出 ${provided.length} 张参考与 ${missing.length} 个待补方向的任务。`);
    }
    function refresh(){
      if(state.destroyed)return;
      const project=api.getProject();if(project!==projectIdentity){projectIdentity=project;cache.clear();drag=null;state.rect=null;currentImage=null;currentImageId=null;}
      const id=refs()[state.view]||null;if(state.rectAsset!==id)resetRect();if(id)cache.load(id);
      refreshHeader();refreshViews();refreshToolbar();draw();refreshSidebar();refreshParts();
    }
    const observer=typeof ResizeObserver!=='undefined'?new ResizeObserver(draw):null;if(observer)observer.observe(canvasWrap);refresh();
    return {refresh,destroy(){state.destroyed=true;observer?.disconnect();container.replaceChildren();}};
  }

  const exported={defaultRig,validateRig,samplePose,worldBones,render,angleDelta,VIEW_DEFS,mount,mountReferences,removeEdgeBackground,fitViewport};
  root.FFRig=exported;
  if(typeof module!=='undefined'&&module.exports)module.exports=exported;
})(typeof globalThis!=='undefined'?globalThis:window);
