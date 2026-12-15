(function () {
  'use strict';
  const C = window.FFCore, IO = window.FFIO;
  const $ = id => document.getElementById(id);
  const all = selector => [...document.querySelectorAll(selector)];
  const clamp = (n, a, b) => Math.max(a, Math.min(b, n));
  const phaseNames = {get ready(){return C.t('phase.ready')},get windup(){return C.t('phase.windup')},get strike(){return C.t('phase.strike')},get recover(){return C.t('phase.recover')}};
  const eventNames = {get hitbox(){return C.t('event.hitbox')},get slash(){return C.t('event.trail')},get spark(){return C.t('event.spark')},get sound(){return C.t('view.sound')},get hitstop(){return C.t('event.hitstop')}};
  const imageCache = new Map(), thumbCache = new Map();
  let project, selectedId, selection = new Set(), filter='all', view='clips', tool='select', inspector='frame';
  let undo=[], redo=[], playing=false, playTime=0, previousTick=0, freeze=0, compare=false, compareTime=0;
  let paused=false, pausedClipId=null, probeFloor=-1;
  let targetX=530, targetHealth=100, targetKnock=0, targetFlash=0, hitThisAttack=false, hitCount=0;
  let effects=[], executed=new Set(), selectedEventId=null, pointer=null, draft=null, stageMapping=null;
  let rigUI=null, referenceUI=null, db=null, saveTimer, toastTimer, audioCtx=null, initialized=false;
  let importAssets=[], manualRects=[], importPointer=null, importMapping=null, revisionFrameId=null;
  let baselineRevision=0;

  function el(tag, className, text) { const n=document.createElement(tag); if(className)n.className=className; if(text!==undefined)n.textContent=text; return n; }
  function button(text,fn,className='button small') { const n=el('button',className,text);n.type='button';n.addEventListener('click',()=>run(fn));return n; }
  function labeled(text,input) { const n=el('label','',text);n.append(input);return n; }
  function numeric(value,fn,min=-100000,max=100000,step=1) { const n=el('input','field');n.type='number';n.value=String(Math.round(value*1000)/1000);n.min=String(min);n.max=String(max);n.step=String(step);n.addEventListener('change',()=>{const value=Number(n.value);if(Number.isFinite(value))fn(clamp(value,min,max));});return n; }
  function textField(value,fn) { const n=el('input','field');n.value=value||'';n.maxLength=160;n.addEventListener('change',()=>fn(n.value));return n; }
  function selectField(options,value,fn) { const n=el('select','field');for(const [key,name] of options){const o=el('option','',name);o.value=key;n.append(o);}n.value=String(value);n.addEventListener('change',()=>fn(n.value));return n; }
  function section(title) { const n=el('section','inspector-section');if(title)n.append(el('h3','section-title',title));return n; }
  function hint(text) { return el('p','info-note',text); }
  function notify(message,error=false) { $('toast').textContent=message;$('toast').classList.toggle('error',error);$('toast').hidden=false;$('statusText').textContent=message;clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').hidden=true,4300); }
  async function run(fn) { try { return await fn(); } catch(e) { console.error(e);notify(e.message||String(e),true); } }
  function clip() { return project && (project.clips.find(c=>c.id===project.activeClipId)||project.clips[0]); }
  function frame() { const c=clip();return c && (c.frames.find(f=>f.id===selectedId)||c.frames[0]); }
  function ensureSelection() {
    const c=clip();
    if(!c||!c.frames.length){selectedId=null;selection.clear();playTime=0;compareTime=0;paused=false;pausedClipId=null;return;}
    project.activeClipId=c.id;
    const ids=new Set(c.frames.map(f=>f.id));
    selection=new Set([...selection].filter(id=>ids.has(id)));
    if(!ids.has(selectedId))selectedId=selection.values().next().value||c.frames[0].id;
    selection.add(selectedId);
    if(paused&&pausedClipId!==c.id){paused=false;pausedClipId=null;}
    if(!playing&&!paused){playTime=Math.max(0,C.frameStart(c,selectedId));compareTime=playTime;}
  }
  function stop(preservePosition=false) {
    const c=clip(),wasPlaying=playing;
    playing=false;
    if(preservePosition&&c&&(wasPlaying||paused)&&playTime<C.duration(c)){
      paused=true;pausedClipId=c.id;
      const current=C.frameAt(c,playTime).frame;
      if(current){selectedId=current.id;selection=new Set([selectedId]);}
      if(wasPlaying){renderTimeline();renderInspector();}
    }else{
      paused=false;pausedClipId=null;
      if(!preservePosition){probeFloor=-1;playTime=Math.max(0,c?C.frameStart(c,selectedId):0);compareTime=playTime;freeze=0;effects=[];}
    }
    $('playButton').textContent=paused?C.t('transport.resume'):C.t('transport.play');
    $('playButton').setAttribute('aria-label',paused?C.t('transport.resumeTitle'):C.t('transport.playTitle'));
    if(initialized)renderPlayback();
  }
  function commit(label,mutator) {
    stop();undo.push({label,project:C.clone(project),selectedId});if(undo.length>24)undo.shift();redo=[];
    try { mutator(project); } catch(e){const old=undo.pop();project=old.project;throw e;}
    ensureSelection();baselineRevision++;scheduleSave();renderAll();$('statusText').textContent=String(label);
  }
  function history(dir) { const from=dir==='undo'?undo:redo,to=dir==='undo'?redo:undo;if(!from.length)return;stop();const item=from.pop();to.push({label:item.label,project:C.clone(project),selectedId});project=item.project;selectedId=item.selectedId;selection=new Set();ensureSelection();imageCache.clear();thumbCache.clear();baselineRevision++;playTime=C.frameStart(clip(),selectedId);scheduleSave();renderAll();notify((dir==='undo'?C.t('history.undone'):C.t('history.redone'))+item.label); }
  function scheduleSave() { clearTimeout(saveTimer);C.t.write($('saveState'),'storage.pending');saveTimer=setTimeout(()=>run(async()=>{if(!db){C.t.write($('saveState'),'storage.manual');return;}await new Promise((resolve,reject)=>{const tx=db.transaction('projects','readwrite');tx.objectStore('projects').put(C.clone(project),'current');tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);});C.t.write($('saveState'),'storage.saved');}),600); }
  async function openDatabase() { try {db=await new Promise((resolve,reject)=>{const r=indexedDB.open('forgeframe-local-v1',1);r.onupgradeneeded=()=>r.result.createObjectStore('projects');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});return await new Promise((resolve,reject)=>{const r=db.transaction('projects').objectStore('projects').get('current');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});}catch(e){db=null;return null;} }
  async function loadImage(assetId) {
    if(imageCache.has(assetId))return imageCache.get(assetId);
    const a=project.assets[assetId];
    if(!a)throw new Error(C.t('error.imageMissing'));
    const p=IO.decodeImage(a.dataUrl).then(im=>{
      if(im.naturalWidth!==a.width||im.naturalHeight!==a.height)throw new Error(C.t('error.dimensionMismatch')+a.name);
      return im;
    });
    imageCache.set(assetId,p);
    try{const im=await p;if(imageCache.get(assetId)===p)imageCache.set(assetId,im);return im;}
    catch(e){if(imageCache.get(assetId)===p)imageCache.delete(assetId);throw e;}
  }
  async function addAsset(fileOrDataUrl,name) { const owner=project;let dataUrl;if(typeof fileOrDataUrl==='string')dataUrl=fileOrDataUrl;else{if(fileOrDataUrl.size>40*1024*1024)throw new Error(C.t('error.fileSize'));dataUrl=await IO.fileDataURL(fileOrDataUrl);name=name||fileOrDataUrl.name;}if(!/^data:image\/(png|jpeg|webp);base64,/.test(dataUrl))throw new Error(C.t('error.imageType'));const im=await IO.decodeImage(dataUrl);if(im.naturalWidth>16384||im.naturalHeight>16384||im.naturalWidth*im.naturalHeight>67108864)throw new Error(C.t('error.imageSize'));if(project!==owner)throw new Error(C.t('error.projectChanged'));const id=C.uid('asset');project.assets[id]={id,name:name||C.t('asset.defaultFile'),dataUrl,width:im.naturalWidth,height:im.naturalHeight,mime:dataUrl.slice(5,dataUrl.indexOf(';'))};imageCache.set(id,im);return id; }
  async function frameCanvas(f,scale=1) { const im=await loadImage(f.assetId),c=document.createElement('canvas');c.width=Math.max(1,Math.round(f.rect.w*scale));c.height=Math.max(1,Math.round(f.rect.h*scale));const x=c.getContext('2d');x.drawImage(im,f.rect.x,f.rect.y,f.rect.w,f.rect.h,0,0,c.width,c.height);return c; }
  async function thumbnail(f) { const asset=project.assets[f.assetId],key=f.assetId+':'+JSON.stringify(f.rect);if(thumbCache.has(key))return thumbCache.get(key);const c=await frameCanvas(f,Math.min(1,144/Math.max(f.rect.w,f.rect.h)));const url=c.toDataURL('image/png');if(project.assets[f.assetId]===asset)thumbCache.set(key,url);return url; }
  function setThumb(img,f) { thumbnail(f).then(url=>{if(img.isConnected)img.src=url;}).catch(()=>{}); }

  function paintDemoPose(ctx,index,skill=false) {
    const angles=[-130,-138,-140,-110,-35,30,58,67,58,28,-30,-80],a=angles[index]*Math.PI/180;
    const lunge=[0,-3,-9,-5,16,30,32,29,22,12,4,0][index],cx=105+lunge,ground=229,shoulder={x:cx+1,y:117},hand={x:cx+Math.cos(a)*39,y:118+Math.sin(a)*39};
    const line=(points,width,color)=>{ctx.beginPath();ctx.moveTo(points[0][0],points[0][1]);points.slice(1).forEach(p=>ctx.lineTo(p[0],p[1]));ctx.lineWidth=width;ctx.strokeStyle=color;ctx.lineCap='round';ctx.lineJoin='round';ctx.stroke();};
    ctx.save();ctx.lineJoin='round';ctx.strokeStyle='#102125';ctx.lineWidth=3;
    line([[cx-8,166],[cx-22-lunge*.32,197],[cx-29-lunge*.45,ground]],15,'#162c32');
    line([[cx+8,166],[cx+25+lunge*.26,194],[cx+33+lunge*.32,ground]],16,'#254149');
    line([[cx-33-lunge*.45,ground],[cx-16-lunge*.45,ground]],9,'#10232b');line([[cx+30+lunge*.32,ground],[cx+48+lunge*.32,ground]],10,'#152b31');
    ctx.fillStyle=skill?'#587a89':'#3c897d';ctx.beginPath();ctx.moveTo(cx-17,111);ctx.lineTo(cx+15,113);ctx.lineTo(cx+21,169);ctx.lineTo(cx-20,176);ctx.closePath();ctx.fill();ctx.stroke();
    ctx.fillStyle='#244c4a';ctx.beginPath();ctx.moveTo(cx-8,147);ctx.lineTo(cx-30,196);ctx.lineTo(cx+5,179);ctx.lineTo(cx+13,149);ctx.fill();
    ctx.fillStyle='#ba9b64';ctx.fillRect(cx-18,150,36,7);ctx.fillStyle='#274c4b';ctx.fillRect(cx-13,157,7,32);
    line([[cx-11,120],[cx-32,140],[cx-26,159]],13,'#203e41');line([[cx-26,156],[cx-21,163]],9,'#d7b286');
    ctx.save();ctx.translate(hand.x,hand.y);ctx.rotate(a);ctx.fillStyle='#a88653';ctx.fillRect(-10,-3,23,6);ctx.fillStyle='#c2a46a';ctx.fillRect(8,-11,5,22);ctx.fillStyle='#e8ede0';ctx.beginPath();ctx.moveTo(14,-5);ctx.lineTo(69,-3);ctx.lineTo(80,0);ctx.lineTo(69,5);ctx.lineTo(14,5);ctx.fill();ctx.strokeStyle='#597f7b';ctx.lineWidth=1.5;ctx.stroke();ctx.fillStyle='#b7d6d0';ctx.fillRect(17,1,50,2);ctx.restore();
    line([[shoulder.x,shoulder.y],[cx+Math.cos(a-.6)*23,119+Math.sin(a-.6)*23],[hand.x,hand.y]],14,skill?'#729bab':'#63aa95');line([[hand.x-3*Math.cos(a),hand.y-3*Math.sin(a)],[hand.x+5*Math.cos(a),hand.y+5*Math.sin(a)]],10,'#e6bd92');
    ctx.fillStyle='#dab28d';ctx.beginPath();ctx.ellipse(cx+1,96,14,18,-.1,0,Math.PI*2);ctx.fill();ctx.stroke();
    ctx.fillStyle='#342c2b';ctx.beginPath();ctx.moveTo(cx-14,96);ctx.lineTo(cx-17,83);ctx.lineTo(cx-7,74);ctx.lineTo(cx+11,78);ctx.lineTo(cx+18,89);ctx.lineTo(cx+3,86);ctx.lineTo(cx-1,102);ctx.lineTo(cx-8,95);ctx.fill();
    ctx.fillStyle='#192e31';ctx.fillRect(cx+8,94,4,3);ctx.fillStyle='#b5b98d';ctx.beginPath();ctx.moveTo(cx-15,105);ctx.lineTo(cx+12,108);ctx.lineTo(cx+12,119);ctx.lineTo(cx-16,116);ctx.fill();
    ctx.fillStyle=skill?'#d6b481':'#d5ab70';ctx.beginPath();ctx.moveTo(cx-12,109);ctx.quadraticCurveTo(cx-40,115,cx-56-lunge*.3,98-index*1.5);ctx.lineTo(cx-48-lunge*.3,117-index*.9);ctx.lineTo(cx-12,121);ctx.fill();
    if(index===4||index===5){ctx.strokeStyle=skill?'#e8cf9a88':'#b3ebd266';ctx.lineWidth=skill?11:5;ctx.beginPath();ctx.arc(cx,126,109,-1.3,.48);ctx.stroke();}
    ctx.restore();
  }
  async function demoProject() {
    project=C.newProject();project.name=C.t('demo.project');
    for(const skill of [false,true]){
      const canvas=document.createElement('canvas');canvas.width=1024;canvas.height=768;const ctx=canvas.getContext('2d');
      for(let i=0;i<12;i++){ctx.save();ctx.translate(i%4*256,Math.floor(i/4)*256);ctx.beginPath();ctx.rect(0,0,256,256);ctx.clip();paintDemoPose(ctx,i,skill);ctx.restore();}
      const aid=await addAsset(canvas.toDataURL(),C.t('demo.file')+(skill?C.t('clips.skill'):C.t('demo.slashFile'))+'.png');
      const durations=skill?[130,110,120,40,30,35,60,75,90,80,70,90]:[90,80,100,35,25,40,65,80,85,80,70,90];
      const frames=durations.map((duration,i)=>C.makeFrame(aid,{x:i%4*256,y:Math.floor(i/4)*256,w:256,h:256},{duration,origin:{x:105/256,y:229/256},phase:i<3?'windup':i<6?'strike':'recover',label:i===2?C.t('demo.peak'):i===4?C.t('demo.entry'):'',note:i===4?C.t('demo.note'):''}));
      const c=C.makeClip(skill?C.t('demo.heavy'):C.t('demo.light'),frames,skill?'skill':'normal');
      c.settings={damage:skill?28:12,knockback:skill?38:18,hitstop:skill?60:40,cancelAt:.72,bufferMs:120};
      c.events=[
        {id:C.uid('event'),type:'hitbox',frameId:frames[4].id,endFrameId:frames[5].id,trigger:'timeline',rect:{x:.46,y:.23,w:.51,h:.57},position:{x:.82,y:.52},value:1,name:C.t('demo.window')},
        {id:C.uid('event'),type:'slash',frameId:frames[3].id,endFrameId:null,trigger:'timeline',position:{x:.65,y:.5},rect:{x:0,y:0,w:1,h:1},value:skill?100:65,name:C.t('demo.trail')},
        {id:C.uid('event'),type:'spark',frameId:frames[4].id,endFrameId:frames[5].id,trigger:'hit',position:{x:.86,y:.5},rect:{x:0,y:0,w:1,h:1},value:skill?100:65,name:C.t('event.spark')},
        {id:C.uid('event'),type:'hitstop',frameId:frames[4].id,endFrameId:frames[5].id,trigger:'hit',position:{x:.8,y:.5},rect:{x:0,y:0,w:1,h:1},value:skill?60:40,name:C.t('demo.stop')},
        {id:C.uid('event'),type:'sound',frameId:frames[3].id,endFrameId:null,trigger:'timeline',position:{x:.8,y:.5},rect:{x:0,y:0,w:1,h:1},value:50,name:C.t('demo.swing')}
      ];
      c.baseline=C.clone(c);c.baseline.baseline=null;c.baseline.frames.forEach(f=>f.duration=80);project.clips.push(c);
    }
    project.activeClipId=project.clips[0].id;project.rig=window.FFRig?window.FFRig.defaultRig():null;return project;
  }

  function changeFrame(id,multi=false,probeMs=null) {
    const c=clip();if(!c)return;
    // A silent seek is not a new attack. Keep already-fired IDs and damage
    // within the paused take; close transient presentation and hitstop only.
    if(probeMs!==null) {
      if(!Number.isFinite(probeMs)||probeMs<0||probeMs>=C.duration(c)||C.frameAt(c,probeMs).frame?.id!==id)return;
      if(!playing&&!(paused&&pausedClipId===c.id)){executed.clear();hitThisAttack=false;}
      playing=false;paused=true;pausedClipId=c.id;
      selectedId=id;selection=new Set([id]);playTime=compareTime=probeFloor=probeMs;
      effects=[];freeze=0;targetKnock=0;targetFlash=0;
      C.t.write($('hitReadout'),'interrupt.seeking');
      $('playButton').textContent=C.t('transport.resume');$('playButton').setAttribute('aria-label',C.t('interrupt.resume'));
      renderTimeline();renderInspector();renderPlayback();return;
    }
    stop();if(multi){const a=c.frames.findIndex(f=>f.id===selectedId),b=c.frames.findIndex(f=>f.id===id);selection=new Set(c.frames.slice(Math.min(a,b),Math.max(a,b)+1).map(f=>f.id));}else selection=new Set([id]);selectedId=id;playTime=C.frameStart(c,id);compareTime=playTime;effects=[];freeze=0;renderTimeline();renderInspector();renderPlayback(); }
  function chooseClip(id) {stop();project.activeClipId=id;selectedId=null;selection.clear();ensureSelection();playTime=0;compareTime=0;compare=false;resetCombat();scheduleSave();renderAll();}
  function renderAll() { ensureSelection();$('renameProject').textContent=project.name;$('undoButton').disabled=!undo.length;$('redoButton').disabled=!redo.length;$('assetCount').textContent=Object.keys(project.assets).length;$('clipCount').textContent=project.clips.length;$('clipTitle').textContent=clip()?clip().name:C.t('clips.first');renderClips();renderTimeline();renderInspector();renderPlayback();rigUI?.refresh();referenceUI?.refresh(); }
  function renderClips() {const list=$('clipList');list.replaceChildren();for(const c of project.clips.filter(c=>filter==='all'||c.kind===filter||(filter==='normal'&&c.kind==='baked'))){const b=button('',()=>chooseClip(c.id),'clip-item'+(c.id===project.activeClipId?' active':'')),im=el('img','clip-thumb');im.alt='';setThumb(im,c.frames[Math.min(4,c.frames.length-1)]);const text=el('span','clip-item-text');text.append(el('b','',c.name),el('small','',C.t('timeline.clipLength',c.frames.length,holdText(C.duration(c)))));b.append(im,text,el('i','clip-kind '+c.kind));list.append(b);}if(!list.children.length)list.append(el('p','empty-state',C.t('clips.empty'))); }
  const holdText=n=>n>0&&n<.000001?'<0.000001':String(Math.round(n*1e6)/1e6);
  function renderTimeline() {
    const c=clip(),track=$('frameTrack'),events=$('eventTrack');track.replaceChildren();events.replaceChildren();if(!c){$('timelineMeta').textContent=C.t('timeline.empty');return;}
    const zoom=Number($('timelineZoom').value);$('timelineMeta').textContent=selection.size>1?C.t('timeline.chooseFrames',selection.size):C.t('timeline.frameSummary',c.frames.length,holdText(C.duration(c)));
    c.frames.forEach((f,i)=>{const b=el('button','frame-card'+(selection.has(f.id)?' selected':''));b.type='button';b.dataset.frameId=f.id;const msLabel=holdText(f.duration)+' ms';b.style.width=clamp((45+f.duration*.28)*zoom,Math.max(42,msLabel.length*6.5+10),210)+'px';b.draggable=true;b.title=C.t('timeline.frameTitle',i+1,phaseNames[f.phase],f.duration)+(f.note?C.t('frame.hasNote'):'');b.setAttribute('aria-label',b.title);const im=el('img');im.alt='';setThumb(im,f);b.append(im,el('span','frame-number',String(i+1).padStart(2,'0')),el('span','frame-duration',msLabel),el('span','phase-strip '+f.phase));if(f.note||f.annotations.length)b.append(el('i','frame-note-dot'));b.addEventListener('click',e=>changeFrame(f.id,e.shiftKey));b.addEventListener('dragstart',e=>{e.dataTransfer.setData('application/x-forgeframe',f.id);b.classList.add('dragging');});b.addEventListener('dragend',()=>b.classList.remove('dragging'));b.addEventListener('dragover',e=>{if(e.dataTransfer.types.includes('application/x-forgeframe')){e.preventDefault();b.classList.add('drag-over');}});b.addEventListener('dragleave',()=>b.classList.remove('drag-over'));b.addEventListener('drop',e=>{e.preventDefault();const from=e.dataTransfer.getData('application/x-forgeframe');if(from)commit(C.t.label('history.reorder'),()=>C.reorderFrame(c,from,i));});track.append(b);});
    // Frame identities, rather than stale event end IDs, drive each label.
    let elapsed=0;
    const spans=new Map(c.frames.map((f,i)=>{
      const start=elapsed;elapsed+=f.duration;return [f.id,{index:i+1,start,end:elapsed}];
    }));
    const ms=holdText;
    for(const e of c.events){
      const a=spans.get(e.frameId),kind=C.eventKind(e),point=kind==='timeline';
      const b=point?a:spans.get(e.endFrameId||e.frameId);
      if(!a||!b)continue;
      const where=a.index===b.index?String(a.index):a.index+'–'+b.index;
      const label=where+' · '+(e.name||eventNames[e.type])+(kind==='hit'?C.t('cue.onContact'):'');
      const detail=point?C.t('cue.point')+ms(a.start)+' ms':(kind==='hit'?C.t('cue.hitWindow'):C.t('cue.boxWindow'))+' · ['+ms(a.start)+', '+ms(b.end)+') ms';
      const chip=button(label,()=>{selectedEventId=e.id;inspector='events';changeFrame(e.frameId);setInspector('events');},'event-chip '+e.type);
      chip.title=label+' · '+detail;chip.setAttribute('aria-label',chip.title);
      events.append(chip);
    }
    if(!c.events.length)events.append(el('span','muted',C.t('cue.noEvents')));
  }
  function changeHolds(c,ids,edit,label) {
    if(!c||c!==clip())return;
    let changes;
    try { changes=C.planHolds(c,ids,edit); }
    catch(e){notify(e.message,true);return;}
    if(!changes.size){notify(C.t('timing.unchanged'));return;}
    commit(C.t.label(label),()=>{
      for(const f of c.frames)if(changes.has(f.id))f.duration=changes.get(f.id);
    });
  }
  function holdField(c,f) {
    const input=el('input','field');
    input.type='number';input.min='0';input.max=String(C.LIMITS.duration);input.step='any';
    input.value=String(f.duration);
    input.addEventListener('change',()=>{
      changeHolds(c,[f.id],{durationMs:Number(input.value)},'history.hold');
      input.value=String(f.duration);
    });
    return input;
  }
  function duplicatePose(c,f) {
    if(c.frames.length>=C.LIMITS.framesPerClip){notify(C.t('error.capacity'),true);return;}
    const holds=c.frames.map(x=>x.duration);
    holds.splice(c.frames.indexOf(f)+1,0,f.duration);
    try { C.checkHolds(holds); } catch(e){notify(e.message,true);return;}
    commit(C.t.label('frame.copy'),()=>{
      const n=C.cloneFrame(c,f.id);selectedId=n.id;selection=new Set([n.id]);
    });
  }
  function editFrame(label,fn) { const id=selectedId;commit(label,()=>fn(clip().frames.find(f=>f.id===id))); }
  function setInspector(name){inspector=name;all('[data-inspector]').forEach(b=>b.classList.toggle('active',b.dataset.inspector===name));renderInspector();}
  function renderInspector() {
    const root=$('inspectorContent');root.replaceChildren();const c=clip(),f=frame();if(!f){root.append(el('div','empty-state',C.t('inspector.empty')));return;}
    if(inspector==='events'){renderEvents(root,c,f);return;}if(inspector==='notes'){renderNotes(root,c,f);return;}
    const top=section(),heading=el('div','frame-heading');heading.append(el('b','',C.t('inspector.title')+String(c.frames.indexOf(f)+1).padStart(2,'0')),el('span','',f.rect.w+' × '+f.rect.h));top.append(heading);
    top.append(labeled(C.t('frame.duration'),holdField(c,f)));
    top.append(labeled(C.t('frame.phase'),selectField(Object.entries(phaseNames),f.phase,v=>editFrame(C.t.label('history.phase'),x=>x.phase=v))));
    top.append(labeled(C.t('frame.label'),textField(f.label,v=>editFrame(C.t.label('history.label'),x=>x.label=v))));
    const row=el('div','action-row');row.append(button(C.t('frame.copy'),()=>duplicatePose(c,f)),button(C.t('common.delete'),()=>{if(c.frames.length===1){notify(C.t('error.lastFrame'));return;}commit(C.t.label('history.deleteFrame'),()=>C.removeFrame(c,f.id));},'button small danger'));top.append(row);root.append(top);
    const align=section(C.t('frame.alignment'));const grid=el('div','form-grid');grid.append(labeled(C.t('frame.pivotX'),numeric(Math.round(f.origin.x*1000)/10,v=>editFrame(C.t.label('history.pivot'),x=>x.origin.x=v/100),0,100,.1)),labeled(C.t('frame.pivotY'),numeric(Math.round(f.origin.y*1000)/10,v=>editFrame(C.t.label('history.pivot'),x=>x.origin.y=v/100),0,100,.1)),labeled(C.t('frame.offsetX'),numeric(f.offset.x,v=>editFrame(C.t.label('history.offsetX'),x=>x.offset.x=v),-4096,4096)),labeled(C.t('frame.offsetY'),numeric(f.offset.y,v=>editFrame(C.t.label('history.offsetY'),x=>x.offset.y=v),-4096,4096)));align.append(grid,hint(C.t('frame.alignmentHelp')));
    align.append(button(C.t('frame.copyPivot'),()=>commit(C.t.label('history.allPivots'),()=>c.frames.forEach(x=>x.origin=C.clone(f.origin))),'button small full'));root.append(align);
    const settings=section(C.t('clip.current'));settings.append(labeled(C.t('clip.name'),textField(c.name,v=>commit(C.t.label('history.renameClip'),()=>c.name=v||C.t('clip.untitled')))),labeled(C.t('clip.kind'),selectField([['normal',C.t('clip.basic')],['skill',C.t('clip.skill')],['baked',C.t('clip.baked')]],c.kind,v=>commit(C.t.label('history.clipType'),()=>c.kind=v))));const sg=el('div','form-grid');for(const [key,name,min,max] of [['damage',C.t('combat.damage'),0,9999],['knockback',C.t('combat.knockback'),0,500],['hitstop',C.t('combat.stop'),0,500]])sg.append(labeled(name,numeric(c.settings[key],v=>commit(C.t.label('history.combat'),()=>c.settings[key]=v),min,max)));settings.append(sg,hint(C.t('combat.hint')));settings.append(button(C.t('clip.copy'),()=>commit(C.t.label('clip.copy'),()=>{const n=C.clone(c);n.id=C.uid('clip');n.name+=C.t('clip.suffix');n.baseline=null;const ids=new Map();n.frames.forEach(x=>{const old=x.id;x.id=C.uid('frame');ids.set(old,x.id);x.annotations.forEach(a=>a.id=C.uid('annotation'));});n.events.forEach(e=>{e.id=C.uid('event');e.frameId=ids.get(e.frameId);if(e.endFrameId)e.endFrameId=ids.get(e.endFrameId);});project.clips.push(n);project.activeClipId=n.id;selectedId=n.frames[0].id;selection=new Set([selectedId]);}),'button small full'));
    const timing=el('div','form-grid');timing.append(labeled(C.t('combat.cancel'),numeric(Math.round(c.settings.cancelAt*100),v=>commit(C.t.label('history.cancel'),()=>c.settings.cancelAt=v/100),0,100)),labeled(C.t('combat.buffer'),numeric(c.settings.bufferMs,v=>commit(C.t.label('history.buffer'),()=>c.settings.bufferMs=v),0,1000)));settings.append(timing,hint(C.t('combat.testHint')));
    settings.append(button(C.t('clip.remove'),()=>{if(confirm(C.t('clip.confirmDelete',c.name)))commit(C.t.label('history.deleteClip'),()=>{project.clips=project.clips.filter(x=>x.id!==c.id);project.activeClipId=project.clips[0]?.id||null;});},'button small quiet danger full'));root.append(settings);
  }
  function defaultEvent(type) {return {id:C.uid('event'),type,frameId:selectedId,endFrameId:null,trigger:type==='spark'||type==='hitstop'?'hit':'timeline',position:{x:.8,y:.5},rect:{x:.5,y:.2,w:.45,h:.6},value:type==='hitstop'?40:type==='sound'?50:100,name:eventNames[type]};}
  function renderEvents(root,c,f) {
    const a=section(C.t('event.addTitle'));const grid=el('div','action-row');for(const type of ['hitbox','slash','spark','sound','hitstop'])grid.append(button('+ '+eventNames[type],()=>commit(C.t.label('history.addCue',C.t.label(({hitbox:'event.hitbox',slash:'event.trail',spark:'event.spark',sound:'view.sound',hitstop:'event.hitstop'})[type])),()=>{const e=defaultEvent(type);c.events.push(e);selectedEventId=e.id;})));a.append(grid,hint(C.t('event.info')));root.append(a);
    for(const e of c.events){const box=el('div','event-list-item'+(selectedEventId===e.id?' selected':'')),head=el('div','event-list-head');head.append(el('b','',eventNames[e.type]),button(C.t('common.delete'),()=>commit(C.t.label('history.deleteEvent'),()=>c.events=c.events.filter(x=>x.id!==e.id)),'button quiet small danger'));box.append(head);const change=(label,fn)=>commit(label,()=>fn(e));box.append(labeled(C.t('common.name'),textField(e.name,v=>change(C.t.label('history.renameEvent'),x=>x.name=v))));const grid=el('div','form-grid');grid.append(labeled(C.t('event.start'),selectField(c.frames.map((x,i)=>[x.id,String(i+1)+' · '+phaseNames[x.phase]]),e.frameId,v=>change(C.t.label('history.moveEvent'),x=>{x.frameId=v;if(x.endFrameId&&c.frames.findIndex(f=>f.id===x.endFrameId)<c.frames.findIndex(f=>f.id===v))x.endFrameId=v;}))));
      if(e.type==='hitbox'){
        grid.append(labeled(C.t('event.end'),selectField(c.frames.map((x,i)=>[x.id,String(i+1)]),e.endFrameId||e.frameId,v=>change(C.t.label('history.hitWindow'),x=>{const start=c.frames.findIndex(f=>f.id===x.frameId),end=c.frames.findIndex(f=>f.id===v);x.endFrameId=c.frames[Math.max(start,end)].id;}))));
        for(const [key,name]of[['x',C.t('rect.left')],['y',C.t('rect.top')],['w',C.t('rect.width')],['h',C.t('rect.height')]])grid.append(labeled(name,numeric(Math.round(e.rect[key]*1000)/10,v=>change(C.t.label('history.hitArea'),x=>{x.rect[key]=v/100;if(key==='x')x.rect.x=Math.min(x.rect.x,1-x.rect.w);if(key==='y')x.rect.y=Math.min(x.rect.y,1-x.rect.h);if(key==='w')x.rect.w=Math.min(x.rect.w,1-x.rect.x);if(key==='h')x.rect.h=Math.min(x.rect.h,1-x.rect.y);}),key==='w'||key==='h'?.1:0,100,.1)));
      } else {
        grid.append(labeled(C.t('event.condition'),selectField([['timeline',C.t('event.byTime')],['hit',C.t('event.byHit')]],e.trigger,v=>change(C.t.label('history.trigger'),x=>x.trigger=v))));
        if(e.trigger==='hit')grid.append(labeled(C.t('event.hitEnd'),selectField(c.frames.map((x,i)=>[x.id,String(i+1)]),e.endFrameId||e.frameId,v=>change(C.t.label('history.contactWindow'),x=>{const start=c.frames.findIndex(f=>f.id===x.frameId),end=c.frames.findIndex(f=>f.id===v);x.endFrameId=c.frames[Math.max(start,end)].id;}))));
        grid.append(labeled(e.type==='hitstop'?C.t('event.pause'):e.type==='sound'?C.t('event.volume'):C.t('event.strength'),numeric(e.value,v=>change(C.t.label('history.eventValue'),x=>x.value=v),0,e.type==='hitstop'?500:100)));
        if(e.type!=='hitstop')for(const [key,name]of[['x',C.t('event.x')],['y',C.t('event.y')]])grid.append(labeled(name,numeric(Math.round(e.position[key]*100),v=>change(C.t.label('history.eventPosition'),x=>x.position[key]=v/100),0,100)));
      }
      box.append(grid);root.append(box);
    }
    if(!c.events.length)root.append(el('div','empty-state',C.t('event.empty')));
  }
  function renderNotes(root,c,f) {
    const a=section(C.t('notes.title'));const area=el('textarea','field note-area');area.value=f.note||'';area.placeholder=C.t('notes.placeholder');area.maxLength=12000;area.addEventListener('change',()=>editFrame(C.t.label('history.notes'),x=>x.note=area.value));a.append(area,hint(C.t('notes.hint')));const r=el('div','action-row');r.append(button(C.t('notes.export'),exportAI,'button primary'),button(C.t('notes.revision'),()=>{revisionFrameId=f.id;$('revisionFile').click();}));a.append(r);root.append(a);
    const b=section(C.t('notes.annotations')+f.annotations.length);f.annotations.forEach((ann,i)=>{const row=el('div','note-item');row.append(el('span','',(i+1)+' · '+({rect:C.t('notes.box'),arrow:C.t('notes.arrow'),pen:C.t('notes.pen')}[ann.tool]||ann.tool)),button(C.t('common.delete'),()=>editFrame(C.t.label('history.removeMark'),x=>x.annotations=x.annotations.filter(a=>a.id!==ann.id)),'button quiet small'));b.append(row);});if(!f.annotations.length)b.append(hint(C.t('notes.empty')));root.append(b);
    const rev=section(C.t('notes.revisions')+f.revisions.length);rev.append(hint(C.t('notes.versionHint')));if(f.revisions.length)rev.append(button(C.t('notes.restore'),()=>editFrame(C.t.label('notes.restore'),x=>{const r=x.revisions.pop();x.assetId=r.assetId;x.rect=C.clone(r.rect);thumbCache.clear();}),'button full'));root.append(rev);
    const note=el('div','hint',C.t('notes.offline'));root.append(note);
  }

  function resetCombat() {freeze=0;effects=[];executed=new Set();hitThisAttack=false;targetHealth=100;targetKnock=0;targetFlash=0;hitCount=0;C.t.write($('hitReadout'),'preview.drag');}
  function startPlayback() {
    const c=clip();if(!c||!c.frames.length)return;
    if(playing){stop(true);return;}
    const resume=paused&&pausedClipId===c.id&&playTime<C.duration(c);
    if(!resume){probeFloor=-1;playTime=0;compareTime=0;resetCombat();}
    paused=false;pausedClipId=null;playing=true;previousTick=performance.now();
    $('playButton').textContent=C.t('transport.pause');$('playButton').setAttribute('aria-label',C.t('transport.pauseTitle'));
    renderPlayback();
  }
  function renderPlayback() {const c=clip();$('timeDisplay').textContent=String(probeFloor>=0&&!playing?Math.round(playTime*1000)/1000:Math.round(playTime)).padStart(3,'0')+' / '+Math.round(c?C.duration(c):0)+' ms';$('compareButton').setAttribute('aria-pressed',String(compare));$('compareButton').classList.toggle('primary',compare);$('stageModeLabel').textContent=compare?C.t('compare.pair'):C.t('compare.current');const f=c?C.frameAt(c,playing?playTime:C.frameStart(c,selectedId)):null;$('stageFrameLabel').textContent=f?'FRAME '+String(f.index+1).padStart(2,'0')+' / '+String(c.frames.length).padStart(2,'0'):C.t('preview.missing');$('playButton').disabled=!c;}
  function visualMap(f,c) {const maxH=Math.max(...c.frames.map(x=>x.rect.h)),scale=384/maxH;return {left:320-f.origin.x*f.rect.w*scale+f.offset.x*scale,top:334-f.origin.y*f.rect.h*scale+f.offset.y*scale,w:f.rect.w*scale,h:f.rect.h*scale,scale};}
  function eventPoint(e,f,c) {const m=visualMap(f,c);return{x:m.left+e.position.x*m.w,y:m.top+e.position.y*m.h};}
  function sound(kind,strength=50) {if(!$('soundToggle').checked)return;try{audioCtx=audioCtx||new (window.AudioContext||window.webkitAudioContext)();if(audioCtx.state==='suspended')audioCtx.resume();const o=audioCtx.createOscillator(),g=audioCtx.createGain(),t=audioCtx.currentTime;o.type=kind==='hit'?'triangle':'sine';o.frequency.setValueAtTime(kind==='hit'?150:420,t);o.frequency.exponentialRampToValueAtTime(kind==='hit'?45:95,t+.12);g.gain.setValueAtTime(clamp(strength/100,0,1)*.13,t);g.gain.exponentialRampToValueAtTime(.001,t+.15);o.connect(g);g.connect(audioCtx.destination);o.start(t);o.stop(t+.16);}catch(e){/* sound is optional */}}
  function fireEvent(e,f,c,onHit=false) {const p=eventPoint(e,f,c);if(e.type==='hitstop')freeze=Math.max(freeze,clamp(e.value,0,5000));else if(e.type==='sound')sound(onHit?'hit':'swing',e.value);else effects.push({type:e.type,x:p.x,y:p.y,age:0,life:e.type==='spark'?220:160,power:e.value/100});}
  function checkHit(c,t) {
    if(hitThisAttack||!$('targetToggle').checked)return false;
    const f=C.frameAt(c,t).frame;if(!f)return false;
    const m=visualMap(f,c),body={x:targetX+targetKnock-21,y:175,w:42,h:159};
    // Do not activate a pre-existing multi-frame window on resume.
    for(const e of C.activeHitboxes(c,t,probeFloor)){
      const b={x:m.left+e.rect.x*m.w,y:m.top+e.rect.y*m.h,w:e.rect.w*m.w,h:e.rect.h*m.h};
      if(b.x>=body.x+body.w||b.x+b.w<=body.x||b.y>=body.y+body.h||b.y+b.h<=body.y)continue;
      hitThisAttack=true;hitCount++;targetHealth=Math.max(0,targetHealth-c.settings.damage);
      targetKnock=c.settings.knockback;targetFlash=160;
      const he=c.events.filter(event=>{
        if(C.eventKind(event)!=='hit')return false;
        const begin=C.frameStart(c,event.frameId),endFrame=c.frames.find(frame=>frame.id===(event.endFrameId||event.frameId));
        if(begin<0||!endFrame)return false;
        const end=C.frameStart(c,endFrame.id)+endFrame.duration;
        return t>=begin&&t<end;
      });
      freeze=Math.max(freeze,clamp(c.settings.hitstop,0,5000));
      for(const event of he){
        if(event.type==='hitstop')freeze=Math.max(freeze,clamp(event.value,0,5000));
        else fireEvent(event,f,c,true);
      }
      if(!he.some(event=>event.type==='sound'))sound('hit',50);
      C.t.write($('hitReadout'),'combat.summary',hitCount,c.settings.damage,Math.round(freeze));
      return true;
    }
    return false;
  }
  function ageFeedback(dt) {
    effects=effects.filter(e=>{e.age+=dt;return e.age<e.life;});
    targetFlash=Math.max(0,targetFlash-dt);targetKnock*=Math.exp(-dt/400);
  }
  function advance(dt) {
    const c=clip();if(!c||!playing||!Number.isFinite(dt)||dt<0)return;
    const total=C.duration(c);let remain=dt,guard=0;
    const eventsAt=(from,to)=>{
      for(const e of C.eventsBetween(c,Math.max(from,probeFloor),to)){
        if(executed.has(e.id))continue;
        executed.add(e.id);fireEvent(e,C.frameAt(c,C.eventTime(c,e)).frame,c);
      }
    };
    const enterCurrent=()=>{if(playTime===0)eventsAt(-1,0);checkHit(c,playTime);};
    if(freeze<=0)enterCurrent();
    while(remain>0&&playing&&guard++<8192){
      if(freeze>0){const used=Math.min(remain,freeze);freeze-=used;remain-=used;if(freeze<=0)enterCurrent();continue;}
      const end=C.frameAt(c,playTime).end,step=Math.min(remain,end-playTime);
      if(!(step>0)){stop(true);break;}
      const old=playTime;ageFeedback(step);playTime=Math.min(total,playTime+step);compareTime=playTime;remain-=step;
      eventsAt(old,playTime);
      // Collision belongs to entry into the new pose, even when this RAF used its entire time budget.
      if(playTime<total)checkHit(c,playTime);
      if(playTime>=total){
        if($('loopToggle').checked){
          probeFloor=-1;playTime=0;compareTime=0;freeze=0;executed.clear();hitThisAttack=false;targetHealth=100;targetKnock=0;targetFlash=0;effects=[];
          enterCurrent();
        }else{
          selectedId=c.frames[c.frames.length-1].id;selection=new Set([selectedId]);stop(true);
          renderTimeline();renderInspector();if(probeFloor>=0)C.t.write($('hitReadout'),'interrupt.done');else if(!hitThisAttack)C.t.write($('hitReadout'),'combat.miss');
        }
      }
    }
  }
  function drawAnnotation(ctx,a,map,color='#f2c480',mask=false) {
    if(!a.points?.length)return;const pts=a.points.map(p=>({x:map.left+p.x*map.w,y:map.top+p.y*map.h}));ctx.save();ctx.strokeStyle=color;ctx.fillStyle=color;ctx.lineWidth=mask?Math.max(7,map.w*.028):2.5;ctx.lineCap='round';ctx.lineJoin='round';const p=pts[0],q=pts[pts.length-1];
    if(a.tool==='rect'||a.tool==='hitbox'){const x=Math.min(p.x,q.x),y=Math.min(p.y,q.y),w=Math.abs(q.x-p.x),h=Math.abs(q.y-p.y);if(mask)ctx.fillRect(x,y,w,h);else{ctx.fillStyle='#f4bd6420';ctx.fillRect(x,y,w,h);ctx.strokeRect(x,y,w,h);}}
    else{ctx.beginPath();ctx.moveTo(p.x,p.y);pts.slice(1).forEach(v=>ctx.lineTo(v.x,v.y));ctx.stroke();if(a.tool==='arrow'){const ang=Math.atan2(q.y-p.y,q.x-p.x);ctx.beginPath();ctx.moveTo(q.x,q.y);ctx.lineTo(q.x-Math.cos(ang-.5)*13,q.y-Math.sin(ang-.5)*13);ctx.moveTo(q.x,q.y);ctx.lineTo(q.x-Math.cos(ang+.5)*13,q.y-Math.sin(ang+.5)*13);ctx.stroke();}}ctx.restore();
  }
  function drawSprite(ctx,f,c,alpha=1) {const cached=imageCache.get(f.assetId),m=visualMap(f,c);if(cached instanceof HTMLImageElement){ctx.save();ctx.globalAlpha=alpha;ctx.drawImage(cached,f.rect.x,f.rect.y,f.rect.w,f.rect.h,m.left,m.top,m.w,m.h);ctx.restore();}else if(!cached)loadImage(f.assetId).catch(e=>notify(e.message,true));return m;}
  function drawScene(ctx,c,t,panel,label,isCurrent) {
    ctx.save();ctx.beginPath();ctx.rect(panel.x,panel.y,panel.w,panel.h);ctx.clip();const scale=Math.min(panel.w/900,panel.h/420),ox=panel.x+(panel.w-900*scale)/2,oy=panel.y+(panel.h-420*scale)/2;ctx.translate(ox,oy);ctx.scale(scale,scale);
    const w=900,h=420;ctx.strokeStyle='#78978b11';ctx.lineWidth=1;for(let x=0;x<900;x+=60){ctx.beginPath();ctx.moveTo(x,0);ctx.lineTo(x,h);ctx.stroke();}for(let y=34;y<420;y+=60){ctx.beginPath();ctx.moveTo(0,y);ctx.lineTo(w,y);ctx.stroke();}
    const glow=ctx.createRadialGradient(440,255,10,440,255,320);glow.addColorStop(0,'#456a4930');glow.addColorStop(1,'#17262400');ctx.fillStyle=glow;ctx.fillRect(0,0,w,h);ctx.fillStyle='#11201f55';ctx.fillRect(0,335,w,85);ctx.strokeStyle='#78998655';ctx.beginPath();ctx.moveTo(60,335);ctx.lineTo(840,335);ctx.stroke();
    ctx.fillStyle='#8ba392';ctx.font='10px monospace';ctx.fillText(label,65,52);ctx.fillStyle='#78958455';for(let x=100;x<=800;x+=100){ctx.fillRect(x,335,1,6);ctx.fillText(String(x-300),x-8,356);}
    if(!c){ctx.fillStyle='#c9dfd1';ctx.font='23px sans-serif';ctx.fillText(C.t('preview.first'),315,195);ctx.fillStyle='#91a99d';ctx.font='14px sans-serif';ctx.fillText(C.t('preview.firstHelp'),285,227);ctx.restore();return;}
    const info=C.frameAt(c,t),f=info.frame;ctx.fillStyle='#07151155';ctx.beginPath();ctx.ellipse(330,337,75,9,0,0,Math.PI*2);ctx.fill();
    if($('onionToggle').checked&&!playing&&isCurrent){const index=c.frames.indexOf(f);if(index>0)drawSprite(ctx,c.frames[index-1],c,.18);if(index<c.frames.length-1)drawSprite(ctx,c.frames[index+1],c,.12);}
    const map=drawSprite(ctx,f,c);if($('targetToggle').checked){const tx=targetX+(isCurrent?targetKnock:0);ctx.save();ctx.translate(tx,334);ctx.fillStyle='#0b191c88';ctx.beginPath();ctx.ellipse(0,3,43,7,0,0,Math.PI*2);ctx.fill();ctx.lineCap='round';ctx.lineWidth=13;ctx.strokeStyle='#5e5c4b';ctx.beginPath();ctx.moveTo(0,-145);ctx.lineTo(0,0);ctx.stroke();ctx.lineWidth=10;ctx.beginPath();ctx.moveTo(-34,-105);ctx.lineTo(34,-105);ctx.moveTo(-20,0);ctx.lineTo(20,0);ctx.stroke();ctx.fillStyle=targetFlash>0&&isCurrent?'#e8d3a0':'#9d8d69';ctx.strokeStyle='#4e5345';ctx.lineWidth=3;ctx.beginPath();ctx.roundRect(-18,-132,36,65,9);ctx.fill();ctx.stroke();ctx.beginPath();ctx.arc(0,-151,16,0,Math.PI*2);ctx.fill();ctx.stroke();ctx.strokeStyle='#625d47';ctx.lineWidth=1;ctx.beginPath();ctx.moveTo(-15,-112);ctx.lineTo(15,-112);ctx.moveTo(-15,-91);ctx.lineTo(15,-91);ctx.stroke();ctx.fillStyle='#28382c';ctx.fillRect(-27,-190,54,4);ctx.fillStyle='#cdb784';ctx.fillRect(-27,-190,54*(isCurrent?targetHealth:100)/100,4);ctx.fillStyle='#a1ad98';ctx.font='9px sans-serif';ctx.textAlign='center';ctx.fillText(C.t('preview.dummy'),0,-203);ctx.restore();}
    if($('hitboxToggle').checked){for(const e of C.activeHitboxes(c,t,isCurrent&&playing?probeFloor:-1)){ctx.fillStyle='#e4ba6822';ctx.strokeStyle='#e7c184';ctx.lineWidth=1.6;ctx.setLineDash([6,5]);ctx.fillRect(map.left+e.rect.x*map.w,map.top+e.rect.y*map.h,e.rect.w*map.w,e.rect.h*map.h);ctx.strokeRect(map.left+e.rect.x*map.w,map.top+e.rect.y*map.h,e.rect.w*map.w,e.rect.h*map.h);ctx.setLineDash([]);}ctx.strokeStyle='#8fbea777';ctx.beginPath();ctx.moveTo(312,334);ctx.lineTo(328,334);ctx.moveTo(320,326);ctx.lineTo(320,342);ctx.stroke();}
    if(isCurrent){for(const effect of effects){const a=1-effect.age/effect.life;ctx.save();ctx.globalAlpha=Math.max(0,a);ctx.translate(effect.x,effect.y);if(effect.type==='spark'){ctx.strokeStyle='#f7e7aa';ctx.lineWidth=3*a;for(let i=0;i<10;i++){const ang=i*Math.PI*2/10,r=12+effect.age*.19*(.6+effect.power*.4);ctx.beginPath();ctx.moveTo(Math.cos(ang)*r*.35,Math.sin(ang)*r*.35);ctx.lineTo(Math.cos(ang)*r,Math.sin(ang)*r);ctx.stroke();}}else if(effect.type==='slash'){ctx.strokeStyle='#aee5cd';ctx.lineWidth=(3+effect.power*5)*a;ctx.beginPath();ctx.ellipse(0,0,57+effect.age*.2,101,-.4,-1.55,1.1);ctx.stroke();}ctx.restore();}
      if(!playing){for(const ann of f.annotations)drawAnnotation(ctx,ann,map);if(draft&&(!pointer||pointer.frameId===f.id))drawAnnotation(ctx,draft,map,draft.tool==='hitbox'?'#9de5bd':'#f2c480');}
      stageMapping={...map,ox,oy,screenScale:scale,panel,frameId:f.id};
    }
    if(compare){ctx.fillStyle='#cbd9cd';ctx.font='12px monospace';ctx.fillText(Math.min(Math.round(t),Math.round(C.duration(c)))+' / '+Math.round(C.duration(c))+' ms',65,380);}
    ctx.restore();
  }
  function drawStage() {
    const canvas=$('stageCanvas'),r=canvas.getBoundingClientRect();if(!r.width||!r.height)return;const dpr=Math.min(window.devicePixelRatio||1,2);if(canvas.width!==Math.round(r.width*dpr)||canvas.height!==Math.round(r.height*dpr)){canvas.width=Math.round(r.width*dpr);canvas.height=Math.round(r.height*dpr);}const ctx=canvas.getContext('2d');ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,r.width,r.height);const c=clip(),t=Math.max(0,playTime);if(compare&&c?.baseline){drawScene(ctx,c.baseline,compareTime,{x:0,y:0,w:r.width/2,h:r.height},C.t('compare.a'),false);drawScene(ctx,c,t,{x:r.width/2,y:0,w:r.width/2,h:r.height},C.t('compare.b'),true);ctx.strokeStyle='#819c8855';ctx.beginPath();ctx.moveTo(r.width/2,34);ctx.lineTo(r.width/2,r.height-30);ctx.stroke();}else drawScene(ctx,c,t,{x:0,y:0,w:r.width,h:r.height},C.t('preview.rehearsal'),true);
  }
  function stagePoint(e) { const r=$('stageCanvas').getBoundingClientRect(),m=stageMapping;if(!m)return null;const sx=e.clientX-r.left,sy=e.clientY-r.top;if(sx<m.panel.x||sx>m.panel.x+m.panel.w)return null;return{x:(sx-m.ox)/m.screenScale,y:(sy-m.oy)/m.screenScale}; }
  function normalized(p) {const m=stageMapping;return{x:clamp((p.x-m.left)/m.w,0,1),y:clamp((p.y-m.top)/m.h,0,1)};}
  function wireStage() {
    const canvas=$('stageCanvas');
    const capturedPoint=(e,m)=>{
      const r=canvas.getBoundingClientRect(),x=(e.clientX-r.left-m.ox)/m.screenScale,y=(e.clientY-r.top-m.oy)/m.screenScale;
      return{x:clamp((x-m.left)/m.w,0,1),y:clamp((y-m.top)/m.h,0,1)};
    };
    canvas.addEventListener('pointerdown',e=>{
      if(pointer||e.isPrimary===false||(e.button!==undefined&&e.button!==0))return;
      const p=stagePoint(e),c=clip();if(!p||!c||!frame())return;
      if(tool==='select'){
        if($('targetToggle').checked&&Math.abs(p.x-targetX-targetKnock)<55&&p.y>100&&p.y<350){pointer={kind:'target',pointerId:e.pointerId};canvas.setPointerCapture(e.pointerId);}
        return;
      }
      // The displayed pose is authoritative when the user starts drawing during playback.
      const mapping={...stageMapping},target=c.frames.find(f=>f.id===mapping.frameId);
      if(!target)return;
      const capture={kind:'annotation',pointerId:e.pointerId,projectId:project.id,clipId:c.id,frameId:target.id,mapping};
      const point=capturedPoint(e,mapping);
      stop();selectedId=target.id;selection=new Set([selectedId]);playTime=C.frameStart(c,target.id);compareTime=playTime;
      renderTimeline();renderInspector();renderPlayback();
      if(tool==='origin'){commit(C.t.label('history.setPivot'),()=>{target.origin=point;});return;}
      pointer=capture;draft={id:C.uid('annotation'),tool,points:[point,point],text:''};
      canvas.setPointerCapture(e.pointerId);
    });
    canvas.addEventListener('pointermove',e=>{
      if(!pointer||pointer.pointerId!==e.pointerId)return;
      if(pointer.kind==='target'){
        const p=stagePoint(e);if(!p)return;
        targetX=clamp(p.x,130,790);targetKnock=0;C.t.write($('hitReadout'),'combat.distance',Math.round((targetX-320)/stageMapping.scale));return;
      }
      if(!draft)return;
      const point=capturedPoint(e,pointer.mapping);
      if(draft.tool==='pen'){if(draft.points.length<2000)draft.points.push(point);}else draft.points[1]=point;
    });
    const clearPointer=e=>{
      if(pointer&&e&&pointer.pointerId!==e.pointerId)return false;
      const id=pointer?.pointerId;pointer=null;draft=null;
      if(id!==undefined&&canvas.hasPointerCapture?.(id))canvas.releasePointerCapture(id);
      return true;
    };
    const up=e=>{
      if(!pointer||pointer.pointerId!==e.pointerId)return;
      const capture=pointer,a=draft;clearPointer(e);
      if(capture.kind!=='annotation'||!a||project.id!==capture.projectId)return;
      const c=project.clips.find(x=>x.id===capture.clipId),target=c?.frames.find(x=>x.id===capture.frameId);
      if(!target){notify(C.t('error.deletedFrame'));return;}
      const minX=Math.min(...a.points.map(p=>p.x)),minY=Math.min(...a.points.map(p=>p.y)),maxX=Math.max(...a.points.map(p=>p.x)),maxY=Math.max(...a.points.map(p=>p.y));
      const width=maxX-minX,height=maxY-minY;
      if(a.tool==='rect'||a.tool==='hitbox'){if(width<=.005||height<=.005)return;}else if(width<=.005&&height<=.005)return;
      if(a.tool==='hitbox'){
        if(c.events.length>=C.LIMITS.eventsPerClip)throw new Error(C.t('error.eventLimit'));
        commit(C.t.label('history.drawHitbox'),()=>{const event=defaultEvent('hitbox');event.frameId=capture.frameId;event.rect={x:minX,y:minY,w:width,h:height};c.events.push(event);selectedEventId=event.id;});
        if(clip()?.id===capture.clipId)setInspector('events');
      }else{
        if(target.annotations.length>=C.LIMITS.annotationsPerFrame)throw new Error(C.t('error.annotationMax',C.LIMITS.annotationsPerFrame));
        commit(C.t.label('history.newMark'),()=>target.annotations.push(a));
        if(clip()?.id===capture.clipId&&selectedId===capture.frameId)setInspector('notes');
      }
    };
    canvas.addEventListener('pointerup',e=>run(()=>up(e)));
    canvas.addEventListener('pointercancel',clearPointer);
    canvas.addEventListener('lostpointercapture',clearPointer);
    $('stageShell').addEventListener('dragover',e=>{if(e.dataTransfer.types.includes('Files')){e.preventDefault();$('dropOverlay').hidden=false;}});$('stageShell').addEventListener('dragleave',()=>{$('dropOverlay').hidden=true;});$('stageShell').addEventListener('drop',e=>{if(!e.dataTransfer.files.length)return;e.preventDefault();$('dropOverlay').hidden=true;run(()=>prepareImport([...e.dataTransfer.files]));});
  }
  function tick(now) {
    const dt=previousTick?Math.min(100,Math.max(0,now-previousTick)):0;previousTick=now;
    if(initialized){
      if(view!=='clips'&&playing)stop(true);
      if(view==='clips'){
        const speed=Number($('playSpeed').value),elapsed=dt*(Number.isFinite(speed)&&speed>0?speed:1);
        if(playing){
          advance(elapsed);renderPlayback();
          const fid=C.frameAt(clip(),playTime).frame?.id;
          for(const n of $('frameTrack').children)n.classList.toggle('playing',playing&&n.dataset.frameId===fid);
        }else if(!paused)ageFeedback(elapsed);
        drawStage();
      }
    }
    requestAnimationFrame(tick);
  }

  function showImport() {stop();$('importError').textContent='';$('importDialog').showModal();requestAnimationFrame(drawImport);}
  async function prepareImport(files) {
    const usable=files.filter(f=>/^image\/(png|jpeg|webp)$/.test(f.type)||/\.(png|jpe?g|webp)$/i.test(f.name));if(!usable.length)throw new Error(C.t('error.chooseSprites'));if(usable.length>512)throw new Error(C.t('error.sequenceLimit'));usable.sort((a,b)=>a.name.localeCompare(b.name,undefined,{numeric:true}));importAssets=[];manualRects=[];
    for(const f of usable){const id=await addAsset(f);importAssets.push(id);}if(usable.length>1)$('sliceMode').value='sequence';else $('sliceMode').value='grid';$('importName').value=usable[0].name.replace(/\.[^.]+$/,'');showImport();updateImportMode();notify(C.t('import.fileCount',usable.length));
  }
  function getSlices() {
    const mode=$('sliceMode').value;if(!importAssets.length)return[];
    if(mode==='sequence')return importAssets.map(assetId=>{const a=project.assets[assetId];return{assetId,rect:{x:0,y:0,w:a.width,h:a.height}};});
    const assetId=importAssets[0],a=project.assets[assetId];if(mode==='manual')return manualRects.map(rect=>({assetId,rect}));
    const cols=clamp(Math.floor(Number($('sliceCols').value)||1),1,128),rows=clamp(Math.floor(Number($('sliceRows').value)||1),1,128),margin=Math.max(0,Math.floor(Number($('sliceMargin').value)||0)),gap=Math.max(0,Math.floor(Number($('sliceGap').value)||0));if(cols*rows>2048)throw new Error(C.t('error.sliceLimit'));const w=Math.floor((a.width-margin*2-gap*(cols-1))/cols),h=Math.floor((a.height-margin*2-gap*(rows-1))/rows);if(w<1||h<1)throw new Error(C.t('error.grid'));const result=[];for(let y=0;y<rows;y++)for(let x=0;x<cols;x++)result.push({assetId,rect:{x:margin+x*(w+gap),y:margin+y*(h+gap),w,h}});return result;
  }
  function updateImportMode() {$('gridOptions').hidden=$('sliceMode').value!=='grid';$('manualHint').hidden=$('sliceMode').value!=='manual';drawImport();}
  async function drawImport() {
    const canvas=$('importCanvas'),r=canvas.getBoundingClientRect();if(!r.width)return;const dpr=Math.min(window.devicePixelRatio||1,2);canvas.width=Math.round(r.width*dpr);canvas.height=Math.round(r.height*dpr);const ctx=canvas.getContext('2d');ctx.setTransform(dpr,0,0,dpr,0,0);ctx.fillStyle='#142023';ctx.fillRect(0,0,r.width,r.height);for(let y=0;y<r.height;y+=18)for(let x=0;x<r.width;x+=18)if((x/18+y/18)%2===0){ctx.fillStyle='#1c2a2d';ctx.fillRect(x,y,18,18);}
    if(!importAssets.length){ctx.textAlign='center';ctx.fillStyle='#9fb3a7';ctx.font='13px sans-serif';ctx.fillText(C.t('import.canvas'),r.width/2,r.height/2);$('imageDimensions').textContent=C.t('import.none');importMapping=null;return;}
    const a=project.assets[importAssets[0]],im=await loadImage(a.id),scale=Math.min((r.width-28)/a.width,(r.height-28)/a.height),left=(r.width-a.width*scale)/2,top=(r.height-a.height*scale)/2;importMapping={left,top,scale,w:a.width,h:a.height};ctx.drawImage(im,left,top,a.width*scale,a.height*scale);let slices=[];try{slices=getSlices();$('importError').textContent='';}catch(e){$('importError').textContent=e.message;}
    if($('sliceMode').value!=='sequence')for(let i=0;i<slices.length;i++){const b=slices[i].rect;ctx.strokeStyle='#ade5c2';ctx.lineWidth=1;ctx.strokeRect(left+b.x*scale,top+b.y*scale,b.w*scale,b.h*scale);if(slices.length<150){ctx.fillStyle='#172d22dd';ctx.fillRect(left+b.x*scale+2,top+b.y*scale+2,22,15);ctx.fillStyle='#d9efdf';ctx.font='10px monospace';ctx.fillText(String(i+1),left+b.x*scale+6,top+b.y*scale+13);}}
    if(importPointer){const b=importPointer;ctx.strokeStyle='#f7ce89';ctx.lineWidth=2;ctx.strokeRect(left+Math.min(b.x,b.x2)*scale,top+Math.min(b.y,b.y2)*scale,Math.abs(b.x2-b.x)*scale,Math.abs(b.y2-b.y)*scale);}
    $('imageDimensions').textContent=C.t('import.fileMeta',a.width,a.height,slices.length)+(importAssets.length>1?' · '+importAssets.length+C.t('import.imageCount'):'')+($('sliceMode').value==='grid'?C.t('import.remainder'):'');
  }
  function wireImport() {
    $('chooseImages').addEventListener('click',()=>$('imageFiles').click());$('imageFiles').addEventListener('change',()=>run(async()=>{const files=[...$('imageFiles').files];$('imageFiles').value='';if(files.length){if($('importDialog').open)$('importDialog').close();await prepareImport(files);}}));
    $('useDemoSheet').addEventListener('click',()=>{const f=frame();if(!f){notify(C.t('error.noImage'));return;}importAssets=[f.assetId];manualRects=[];$('sliceMode').value='grid';const a=project.assets[f.assetId];$('sliceCols').value=String(Math.max(1,Math.round(a.width/f.rect.w)));$('sliceRows').value=String(Math.max(1,Math.round(a.height/f.rect.h)));$('sliceMargin').value='0';$('sliceGap').value='0';$('importName').value=clip().name+C.t('import.reslice');updateImportMode();});
    ['sliceMode','sliceCols','sliceRows','sliceMargin','sliceGap'].forEach(id=>$(id).addEventListener('input',updateImportMode));$('clearManual').addEventListener('click',()=>{manualRects=[];drawImport();});
    const getPoint=e=>{const r=$('importCanvas').getBoundingClientRect(),m=importMapping;return{x:Math.round(clamp((e.clientX-r.left-m.left)/m.scale,0,m.w)),y:Math.round(clamp((e.clientY-r.top-m.top)/m.scale,0,m.h))};};
    $('importCanvas').addEventListener('pointerdown',e=>{if($('sliceMode').value!=='manual'||!importMapping)return;const p=getPoint(e);importPointer={x:p.x,y:p.y,x2:p.x,y2:p.y};e.target.setPointerCapture(e.pointerId);});$('importCanvas').addEventListener('pointermove',e=>{if(!importPointer)return;const p=getPoint(e);importPointer.x2=p.x;importPointer.y2=p.y;drawImport();});$('importCanvas').addEventListener('pointerup',()=>{if(!importPointer)return;const p=importPointer,b={x:Math.min(p.x,p.x2),y:Math.min(p.y,p.y2),w:Math.abs(p.x2-p.x),h:Math.abs(p.y2-p.y)};if(b.w>1&&b.h>1)manualRects.push(b);importPointer=null;drawImport();});$('importCanvas').addEventListener('pointercancel',()=>{importPointer=null;drawImport();});
    $('confirmImport').addEventListener('click',()=>run(async()=>{
      const owner=project;let slices=getSlices();if(!slices.length)throw new Error(C.t('error.noSlices'));
      $('confirmImport').disabled=true;
      try {
        if($('skipEmptyFrames').checked){const kept=[];const probe=document.createElement('canvas');for(const item of slices){const im=await loadImage(item.assetId),r=item.rect;probe.width=r.w;probe.height=r.h;const ctx=probe.getContext('2d',{willReadFrequently:true});ctx.drawImage(im,r.x,r.y,r.w,r.h,0,0,r.w,r.h);const pixels=ctx.getImageData(0,0,r.w,r.h).data;let visible=false;for(let k=3;k<pixels.length;k+=4)if(pixels[k]){visible=true;break;}if(visible)kept.push(item);}slices=kept;}
        if(project!==owner)throw new Error(C.t('error.selectAgain'));if(!slices.length)throw new Error(C.t('error.transparent'));
        const duration=Number($('importDuration').value);
        try { C.checkHolds(Array(slices.length).fill(duration)); }
        catch(e){$('importError').textContent=e.message;return;}
        $('importError').textContent='';
        commit(C.t.label('history.importCount',slices.length),()=>{const frames=slices.map(x=>C.makeFrame(x.assetId,x.rect,{duration}));const c=C.makeClip($('importName').value||C.t('clip.new'),frames,$('importKind').value);project.clips.push(c);project.activeClipId=c.id;selectedId=c.frames[0].id;selection=new Set([selectedId]);playTime=0;compareTime=0;compare=false;resetCombat();});$('importDialog').close();notify(C.t('import.count',slices.length));
      } finally {$('confirmImport').disabled=false;}
    }));
  }

  async function saveProject() {const valid=C.runtimeExport(project);IO.download(JSON.stringify(valid,null,2),C.downloadName(project.name,'forgeframe.json'),'application/json');notify(C.t('project.saved'));}
  async function loadProjectFile(file) {if(file.size>160*1024*1024)throw new Error(C.t('error.projectLimit'));const raw=await file.text();let data;try{data=JSON.parse(raw);}catch{throw new Error(C.t('error.json'));}const r=C.validateProject(data);if(!r.ok)throw new Error(C.t('error.projectRejected')+r.errors.slice(0,3).join(C.t('validate.join')));const next=r.project;const decoded=new Map();for(const a of Object.values(next.assets)){const im=await IO.decodeImage(a.dataUrl);if(im.naturalWidth!==a.width||im.naturalHeight!==a.height)throw new Error(C.t('error.assetMismatch')+a.name);decoded.set(a.id,im);}if(next.rig&&window.FFRig?.validateRig){const v=window.FFRig.validateRig(next.rig);if(v&&!v.ok)throw new Error(C.t('error.badRig')+(v.errors||[]).slice(0,3).join(C.t('validate.join')));next.rig=v.rig;}imageCache.clear();decoded.forEach((im,id)=>imageCache.set(id,im));thumbCache.clear();commit(C.t.label('project.open'),()=>{project=next;selectedId=null;selection.clear();playTime=0;compare=false;resetCombat();});notify(C.t('project.opened')+project.name);}
  async function importRevision(file) {const c=clip(),f=c?.frames.find(x=>x.id===revisionFrameId);if(!f)throw new Error(C.t('error.noRevisionFrame'));const assetId=await addAsset(file),a=project.assets[assetId];commit(C.t.label('history.revise'),()=>{f.revisions.push({assetId:f.assetId,rect:C.clone(f.rect),versionId:C.uid('version')});f.assetId=assetId;f.rect={x:0,y:0,w:a.width,h:a.height};thumbCache.clear();});notify(C.t('notes.replaced'));}
  async function exportAI() {
    const c=clip(),f=frame();if(!f)throw new Error(C.t('error.selectFrame'));const request=C.aiRequest(project,c,f.id,{neighborCount:2});const files=[],source=await frameCanvas(f),annotated=await frameCanvas(f),mask=document.createElement('canvas');mask.width=source.width;mask.height=source.height;const m={left:0,top:0,w:source.width,h:source.height},mx=mask.getContext('2d');mx.fillStyle='#000';mx.fillRect(0,0,mask.width,mask.height);if(!f.annotations.length){mx.fillStyle='#fff';mx.fillRect(0,0,mask.width,mask.height);}else f.annotations.forEach(a=>drawAnnotation(mx,a,m,'#fff',true));f.annotations.forEach(a=>drawAnnotation(annotated.getContext('2d'),a,m));
    files.push({name:'current.png',data:await IO.canvasBlob(source)},{name:'annotated.png',data:await IO.canvasBlob(annotated)},{name:'mask.png',data:await IO.canvasBlob(mask)});request.images={current:'current.png',annotated:'annotated.png',mask:'mask.png',maskConvention:'white = editable; black = preserve; advisory, adapt to model'};
    const index=c.frames.indexOf(f);for(const side of ['previous','next']){const near=side==='previous'?c.frames.slice(Math.max(0,index-2),index):c.frames.slice(index+1,index+3);for(let i=0;i<near.length;i++){const name='context/'+side+'_'+(i+1)+'.png';files.push({name,data:await IO.canvasBlob(await frameCanvas(near[i]))});request.neighbors[side][i].image=name;}}
    const instructions=[C.t('kit.title'),'', C.t('kit.id')+f.id,C.t('kit.clip')+c.name,C.t('kit.instructions')+(f.note||C.t('kit.fallback')),'',...request.constraints.map(x=>'• '+x),'',C.t('kit.mask'),C.t('kit.return')+f.rect.w+'×'+f.rect.h+C.t('kit.output'),C.t('kit.context'),C.t('kit.returnHint')];files.push({name:'request.json',data:JSON.stringify(request,null,2)},{name:C.t('kit.readme'),data:instructions.join('\n')});IO.download(await IO.zip(files),C.downloadName(c.name+C.t('file.taskSuffix',index+1),'zip'));notify(C.t('kit.saved'));
  }
  function remapAtlasEvents(c,cellW,cellH,left,top) {
    const indices=new Map(c.frames.map((frame,index)=>[frame.id,index]));
    const usedIds=new Set(c.events.map(event=>event.id)),out=[];
    const splitId=(sourceId,eventIndex,frameIndex)=>{
      const stem=sourceId.slice(0,80)+'_atlas_'+eventIndex+'_'+frameIndex;
      let id=stem,serial=0;
      while(usedIds.has(id))id=stem+'_'+(++serial);
      usedIds.add(id);return id;
    };
    c.events.forEach((event,eventIndex)=>{
      const start=indices.get(event.frameId),ranged=C.eventKind(event)!=='timeline';
      const end=ranged?indices.get(event.endFrameId||event.frameId):start;
      if(start===undefined||end===undefined||end<start)throw new Error(C.t('error.interval')+event.id);
      for(let index=start;index<=end;index++){
        const frame=c.frames[index],dx=left-frame.origin.x*frame.rect.w,dy=top-frame.origin.y*frame.rect.h;
        const mapped=C.clone(event);
        mapped.sourceEventId=event.id;
        mapped.position={x:(dx+event.position.x*frame.rect.w)/cellW,y:(dy+event.position.y*frame.rect.h)/cellH};
        mapped.rect={x:(dx+event.rect.x*frame.rect.w)/cellW,y:(dy+event.rect.y*frame.rect.h)/cellH,w:event.rect.w*frame.rect.w/cellW,h:event.rect.h*frame.rect.h/cellH};
        if(ranged){
          mapped.frameId=frame.id;mapped.endFrameId=null;
          if(end>start)mapped.id=splitId(event.id,eventIndex,index);
        }
        out.push(mapped);
      }
    });
    return out;
  }
  async function exportAtlas() {
    const c=clip();if(!c)throw new Error(C.t('error.importFirst'));const left=Math.ceil(Math.max(...c.frames.map(f=>f.origin.x*f.rect.w))),right=Math.ceil(Math.max(...c.frames.map(f=>(1-f.origin.x)*f.rect.w))),top=Math.ceil(Math.max(...c.frames.map(f=>f.origin.y*f.rect.h))),bottom=Math.ceil(Math.max(...c.frames.map(f=>(1-f.origin.y)*f.rect.h)));const cellW=left+right,cellH=top+bottom,cols=Math.ceil(Math.sqrt(c.frames.length*cellH/cellW)),rows=Math.ceil(c.frames.length/cols),canvas=document.createElement('canvas');canvas.width=cols*cellW;canvas.height=rows*cellH;if(canvas.width>16384||canvas.height>16384||canvas.width*canvas.height>67108864)throw new Error(C.t('error.atlasSize'));const x=canvas.getContext('2d'),frames=[];for(let i=0;i<c.frames.length;i++){const f=c.frames[i],im=await loadImage(f.assetId),dx=i%cols*cellW,dy=Math.floor(i/cols)*cellH;const drawX=left-f.origin.x*f.rect.w,drawY=top-f.origin.y*f.rect.h;x.drawImage(im,f.rect.x,f.rect.y,f.rect.w,f.rect.h,dx+drawX,dy+drawY,f.rect.w,f.rect.h);const nf=C.clone(f);nf.assetId='atlas';nf.rect={x:dx,y:dy,w:cellW,h:cellH};nf.origin={x:left/cellW,y:top/cellH};nf.annotations=nf.annotations.map(a=>({...a,points:a.points.map(p=>({x:(drawX+p.x*f.rect.w)/cellW,y:(drawY+p.y*f.rect.h)/cellH}))}));nf.revisions=[];frames.push(nf);}
    const events=remapAtlasEvents(c,cellW,cellH,left,top);const png=await IO.canvasBlob(canvas);const metadata={format:'forgeframe.atlas',version:1,image:'atlas.png',width:canvas.width,height:canvas.height,cell:{w:cellW,h:cellH,columns:cols,rows},clip:{...C.clone(c),frames,events,baseline:null},notes:'Apply each frame offset relative to the actor. Hitbox and hit-trigger ranges are represented by per-frame events with sourceEventId provenance; event coordinates preserve their source-frame positions.'};IO.download(await IO.zip([{name:'atlas.png',data:png},{name:'atlas.json',data:JSON.stringify(metadata,null,2)},{name:C.t('atlas.readme'),data:C.t('atlas.help')}]),C.downloadName(c.name+C.t('file.atlas'),'zip'));notify(C.t('atlas.saved'));
  }
  function switchView(name) {stop(true);view=name;all('[data-view]').forEach(b=>{b.classList.toggle('active',b.dataset.view===name);b.setAttribute('aria-selected',String(b.dataset.view===name));});$('clipWorkspace').hidden=name!=='clips';$('rigWorkspace').hidden=name!=='rig';$('referencesWorkspace').hidden=name!=='references';if(name==='rig')rigUI?.refresh();if(name==='references')referenceUI?.refresh(); }
  function mountModules() {const api={getProject:()=>project,commit,notify,loadImage,addAsset,addClip:c=>{commit(C.t.label('history.bake'),()=>{project.clips.push(c);project.activeClipId=c.id;selectedId=c.frames[0].id;selection=new Set([selectedId]);playTime=0;compare=false;resetCombat();});switchView('clips');},download:(data,name,mime)=>IO.download(data,name,mime)};if(window.FFRig){rigUI=window.FFRig.mount($('rigWorkspace'),api);referenceUI=window.FFRig.mountReferences($('referencesWorkspace'),api);}else{$('rigWorkspace').textContent=C.t('error.rigMissing');}}
  function wireRecipe() {
    const hint = $('recipeHint'), input = $('recipeInput'), dlg = $('recipeDialog');
    $('openRecipe').addEventListener('click',()=>{
      if (!clip() || clip().frames.length<3) {notify(C.t('error.recipeFirst'),true);return;}
      hint.textContent=C.t('recipe.adjust');dlg.showModal();input.focus();
    });
    all('[data-recipe]').forEach(b=>b.addEventListener('click',()=>{input.value=b.dataset.recipe;input.focus();}));
    const create=()=>{
      try {
        if (project.clips.length>=C.LIMITS.clips) throw new Error(C.t('error.clipLimit'));
        const c=C.recipeClip(clip(),input.value);
        const check=C.validateProject({...project,clips:[...project.clips,c],activeClipId:c.id});
        if (!check.ok) throw new Error(check.errors[0]||C.t('error.capacity'));
        commit(C.t.label('recipe.title'),()=>{project.clips.push(c);project.activeClipId=c.id;selectedId=c.frames[0].id;selection=new Set([selectedId]);playTime=0;compare=false;resetCombat();});
        filter='all';all('[data-filter]').forEach(b=>b.classList.toggle('active',b.dataset.filter==='all'));renderClips();
        dlg.close();notify(C.t('recipe.made',c.name));
      } catch(e) {hint.textContent=e.message||String(e);}
    };
    $('createRecipe').addEventListener('click',create);input.addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();create();}});
  }
  function wirePhaseEditor() {
    const dlg=$('phaseDialog'), list=$('phaseList'), bar=$('phaseBar'), input=$('phaseTarget'), hint=$('phaseHint'), summary=$('phaseSummary');
    let active=null, runs=[];
    const fmt=n=>n>0&&n<.001?'<0.001':String(Math.round(n*1000)/1000);
    const chosen=()=>runs.find(r=>r.firstId===list.value);
    const range=r=>C.t(r.count>1?'frame.range':'frame.number',(r.fromIndex+1)+(r.count>1?'–'+(r.toIndex+1):''));
    function showTarget() {
      const r=chosen();
      if(!r){input.value='';$('applyPhase').disabled=true;return;}
      input.value=Number.isSafeInteger(r.durationMs)?String(r.durationMs):'';
      input.placeholder=fmt(r.durationMs);
      $('applyPhase').disabled=false;
      hint.textContent=C.t('timing.now',phaseNames[r.phase],range(r),fmt(r.durationMs),r.count);
    }
    function refresh(preferred) {
      runs=C.phaseRuns(active);
      const total=C.duration(active);
      list.replaceChildren();bar.replaceChildren();
      for(const r of runs){
        const label=phaseNames[r.phase]+' · '+range(r)+' · '+fmt(r.durationMs)+' ms';
        const option=el('option','',label);option.value=r.firstId;list.append(option);
        const span=el('span','phase-meter '+r.phase);
        span.style.flexGrow=String(r.durationMs/total);span.title=label;bar.append(span);
      }
      list.value=(runs.find(r=>r.firstId===preferred)||runs.find(r=>active.frames.slice(r.fromIndex,r.toIndex+1).some(f=>f.id===selectedId))||runs[0]).firstId;
      summary.textContent=C.t('timing.overview',fmt(total),runs.length);
      showTarget();
    }
    $('openPhaseEditor').addEventListener('click',()=>{
      const c=clip();if(!c||!c.frames.length){notify(C.t('error.openFirst'),true);return;}
      stop();active=c;refresh(null);dlg.showModal();input.focus();
    });
    list.addEventListener('change',showTarget);
    const apply=()=>{
      try {
        if(!dlg.open||!active||clip()!==active)throw new Error(C.t('error.clipChanged'));
        const r=chosen();if(!r)throw new Error(C.t('error.run'));
        const target=input.value.trim()===''?NaN:Number(input.value);
        const changes=C.planPhaseDuration(active,r.firstId,r.lastId,target);
        if(!changes.length){hint.textContent=C.t('timing.unchanged');return;}
        const updates=new Map(changes.map(x=>[x.frameId,x.durationMs]));
        commit(C.t.label('history.phaseResult',C.t.label('phase.'+r.phase),target),()=>active.frames.forEach(f=>{if(updates.has(f.id))f.duration=updates.get(f.id);}));
        refresh(r.firstId);
        hint.textContent=C.t('timing.result',phaseNames[r.phase],target,fmt(C.duration(active)));
      }catch(e){hint.textContent=e.message||String(e);}
    };
    $('applyPhase').addEventListener('click',apply);
    input.addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();apply();}});
  }
  function wireInterrupt() {
    const dialog=$('interruptDialog'), mode=$('interruptMode'), input=$('interruptTime'), range=$('interruptRange');
    const track=$('interruptTrack'), pose=$('interruptPose'), caption=$('interruptCaption'), result=$('interruptResult');
    const first=$('interruptFirst'), threshold=$('interruptThreshold'), jump=$('interruptJump'),seek=$('interruptSeek');
    const prev=$('interruptPrev'), next=$('interruptNext'), pageLabel=$('interruptPage');
    const states={get blocked(){return C.t('interrupt.blocked')},get pending(){return C.t('interrupt.pending')},get ended(){return C.t('interrupt.ended')},get fired(){return C.t('interrupt.fired')},get whiff(){return C.t('interrupt.missed')},get conditional(){return C.t('interrupt.conditional')},get closed(){return C.t('interrupt.closed')},get active(){return C.t('interrupt.active')}};
    const pageSize=24;
    let active=null, firstMs=null, page=0, poseFrame=null;
    const fmt=n=>n>0 && n<.001?'<0.001':String(Math.round(n*1000)/1000);
    function draw(time) {
      try {
        if (!active || active!==clip()) throw new Error(C.t('error.checkAgain'));
        const p=C.inspectInterrupt(active,time,mode.value);
        const current=active.frames[p.frameIndex];
        if (poseFrame!==current) {
          const img=el('img');img.alt=C.t('frame.pose',p.frameIndex+1);
          pose.replaceChildren(img);setThumb(img,current);poseFrame=current;
        }
        jump.disabled=false;seek.disabled=time>=p.total;
        range.value=String(time);
        caption.textContent=C.t('interrupt.summary',p.frameIndex+1,phaseNames[current.phase]||C.t('clip.item'),fmt(p.total),fmt(p.threshold));
        const verdict=p.decision==='finished'?C.t('interrupt.endedClip'):p.decision==='denied'?C.t('interrupt.tooEarly')+fmt(p.threshold-time)+' ms':mode.value==='dodge'?C.t('interrupt.success'):C.t('interrupt.interrupted');
        result.textContent=verdict+C.t('interrupt.boxes')+p.beforeBoxes+' → '+p.afterBoxes;
        result.className='interrupt-result '+p.decision;
        const from=page*pageSize, end=Math.min(from+pageSize,p.rows.length);
        prev.disabled=page===0;next.disabled=end===p.rows.length;
        pageLabel.textContent=end?(from+1)+'–'+end+' / '+p.rows.length+C.t('interrupt.events'):C.t('interrupt.empty');
        track.replaceChildren();
        const percent=n=>(100*(n/p.total))+'%';
        for (const r of p.rows.slice(from,end)) {
          const row=el('div','interrupt-row '+r.kind);
          const name=el('span','',r.name||eventNames[r.type]);
          name.title=name.textContent+' · '+r.id;
          const strip=el('span','interrupt-strip'), mark=el('i'), cursor=el('b');
          mark.style.left=percent(r.start);
          mark.style.width=r.kind==='timeline'?'2px':percent(r.end-r.start);
          cursor.style.left=percent(time);
          strip.append(mark,cursor);
          const span=r.kind==='timeline'?fmt(r.start):'['+fmt(r.start)+', '+fmt(r.end)+')';
          row.append(name,strip,el('span','mono',span+' ms'),el('strong','',states[r.status]));
          track.append(row);
        }
        return current;
      } catch (error) {
        jump.disabled=seek.disabled=true;prev.disabled=next.disabled=true;caption.textContent=pageLabel.textContent='';
        track.replaceChildren();pose.replaceChildren();poseFrame=null;
        result.className='interrupt-result denied';result.textContent=error.message;return null;
      }
    }
    function setTime(t) {input.value=String(t);draw(t);}
    function read() {return draw(input.value.trim()===''?NaN:Number(input.value));}
    $('openInterrupt').addEventListener('click',()=>{
      active=clip();
      if (!active?.frames?.length) {notify(C.t('error.chooseClip'));return;}
      stop(true);
      mode.value='forced';page=0;poseFrame=null;
      try {
        const p=C.inspectInterrupt(active,0,mode.value);
        firstMs=p.rows.reduce((min,r)=>r.kind==='box'?Math.min(min,r.start):min,Infinity);
        first.disabled=!Number.isFinite(firstMs);
        threshold.disabled=p.threshold===p.total;
        threshold.textContent=threshold.disabled?C.t('interrupt.atEnd'):C.t('interrupt.threshold');
        input.max=range.max=String(p.total);
        setTime((playTime>0 || (paused && probeFloor===0)) && playTime<p.total?playTime:first.disabled?0:firstMs);
        dialog.showModal();
      } catch (error) {notify(error.message,true);}
    });
    input.addEventListener('input',read);
    range.addEventListener('input',()=>setTime(Number(range.value)));
    mode.addEventListener('change',read);
    first.addEventListener('click',()=>{if (!first.disabled) setTime(firstMs);});
    threshold.addEventListener('click',()=>{
      if (active!==clip() || threshold.disabled) {read();return;}
      setTime(C.inspectInterrupt(active,0,mode.value).threshold);
    });
    prev.addEventListener('click',()=>{if (!prev.disabled){page--;read();}});
    next.addEventListener('click',()=>{if (!next.disabled){page++;read();}});
    seek.addEventListener('click',()=>{
      const f=read();
      if(!f||seek.disabled)return;
      const time=Number(input.value);
      dialog.close();changeFrame(f.id,false,time);
    });
    jump.addEventListener('click',()=>{const f=read();if(f){dialog.close();changeFrame(f.id);}});
    dialog.addEventListener('close',()=>{if(dialog.open)return;active=null;poseFrame=null;pose.replaceChildren();track.replaceChildren();});
  }
  function toolHint() {
    return C.t(tool==='hitbox'?'tools.drawBox':tool==='origin'?'tools.placePivot':
      tool==='select'?'preview.keys':'tools.annotate');
  }
  // Do not call renderAll/ensureSelection, switchView, stop, commit or tick here.
  // A locale change is not a new frame, a replay, a checkpoint or a project edit.
  function wireLanguage() {
    const ui=window.MNLocale, picker=$('languageSelect');
    picker.value=ui.code;picker.disabled=false;
    picker.addEventListener('change',()=>{
      if(!['en','zh-CN'].includes(picker.value)||picker.value===ui.code){picker.value=ui.code;return;}
      const persisted=ui.select(picker.value);
      ui.apply(document);
      const button=$('playButton');
      button.textContent=C.t(playing?'transport.pause':paused?'transport.resume':'transport.play');
      button.setAttribute('aria-label',C.t(playing?'transport.pauseTitle':paused?
        (probeFloor>=0?'interrupt.resume':'transport.resumeTitle'):'transport.playTitle'));
      $('stageHint').textContent=toolHint();
      ui.repaint($('saveState'));ui.repaint($('hitReadout'));
      if(!clip())$('clipTitle').textContent=C.t('clips.first');
      const keepScroll=[$('timelineScroll'),$('inspectorContent'),$('clipList')].map(n=>[n,n.scrollLeft,n.scrollTop]);
      renderClips();renderTimeline();renderInspector();renderPlayback();
      for(const [n,x,y] of keepScroll){n.scrollLeft=x;n.scrollTop=y;}
      if(playing){
        const at=C.frameAt(clip(),playTime).frame?.id;
        for(const node of $('frameTrack').children)node.classList.toggle('playing',node.dataset.frameId===at);
      }
      rigUI?.refresh();referenceUI?.refresh();
      const panel=document.getElementById('ffDownloadReady');
      if(panel?.querySelector){
        const link=panel.querySelector('a');
        if(link)link.textContent=C.t('io.download')+link.download;
        const title=panel.querySelector('span'), close=panel.querySelector('button');
        if(title)title.textContent=C.t('io.ready');
        if(close)close.setAttribute('aria-label',C.t('io.close'));
      }
      clearTimeout(toastTimer);$('toast').hidden=true;
      $('statusText').textContent=C.t(persisted?'language.applied':'language.session');
    });
  }
  function wireUI() {
    wireLanguage();
    wireRecipe();wirePhaseEditor();wireInterrupt();
    all('[data-view]').forEach(b=>b.addEventListener('click',()=>switchView(b.dataset.view)));all('[data-inspector]').forEach(b=>b.addEventListener('click',()=>setInspector(b.dataset.inspector)));all('[data-filter]').forEach(b=>b.addEventListener('click',()=>{filter=b.dataset.filter;all('[data-filter]').forEach(x=>x.classList.toggle('active',x===b));renderClips();}));all('[data-tool]').forEach(b=>b.addEventListener('click',()=>{tool=b.dataset.tool;all('[data-tool]').forEach(x=>x.classList.toggle('active',x===b));$('stageCanvas').style.cursor=tool==='select'?'default':'crosshair';$('stageHint').textContent=toolHint();}));
    $('undoButton').addEventListener('click',()=>history('undo'));$('redoButton').addEventListener('click',()=>history('redo'));$('playButton').addEventListener('click',startPlayback);$('previousFrame').addEventListener('click',()=>stepFrame(-1));$('nextFrame').addEventListener('click',()=>stepFrame(1));$('resetTarget').addEventListener('click',()=>{targetX=530;resetCombat();});$('targetToggle').addEventListener('change',resetCombat);
    $('fasterButton').addEventListener('click',()=>changeHolds(clip(),selection,{factor:.8},'history.speedUp'));
    $('slowerButton').addEventListener('click',()=>changeHolds(clip(),selection,{factor:1.25},'history.slowDown'));
    $('timelineZoom').addEventListener('input',renderTimeline);
    $('setBaseline').addEventListener('click',()=>{if(clip())commit(C.t.label('history.pin'),()=>{const c=clip();c.baseline=C.clone({...c,baseline:null});});notify(C.t('compare.saved'));});$('compareButton').addEventListener('click',()=>{if(!clip()?.baseline){notify(C.t('compare.missing'));return;}compare=!compare;compareTime=playTime;renderPlayback();});
    $('importButton').addEventListener('click',showImport);$('importSidebar').addEventListener('click',showImport);$('helpButton').addEventListener('click',()=>$('helpDialog').showModal());$('exportButton').addEventListener('click',()=>$('exportDialog').showModal());$('saveProject').addEventListener('click',()=>run(saveProject));$('openProject').addEventListener('click',()=>$('projectFile').click());$('projectFile').addEventListener('change',()=>run(async()=>{const f=$('projectFile').files[0];$('projectFile').value='';if(f)await loadProjectFile(f);}));$('revisionFile').addEventListener('change',()=>run(async()=>{const f=$('revisionFile').files[0];$('revisionFile').value='';if(f)await importRevision(f);}));
    $('renameProject').addEventListener('click',()=>{const name=prompt(C.t('project.name'),project.name);if(name?.trim())commit(C.t.label('history.renameProject'),()=>project.name=name.trim().slice(0,120));});
    $('newEmptyProject').addEventListener('click',()=>{if(confirm(C.t('project.confirmBlank'))){commit(C.t.label('history.createProject'),()=>{project=C.newProject(C.t('project.default'));project.rig=window.FFRig?.defaultRig()||null;selectedId=null;selection.clear();playTime=0;compare=false;resetCombat();});}});
    $('loadDemo').addEventListener('click',()=>run(async()=>{if(!confirm(C.t('project.confirmDemo')))return;stop();const previous=C.clone(project);await demoProject();undo.push({label:C.t.label('project.loadDemo'),project:previous,selectedId});redo=[];selectedId=null;selection.clear();imageCache.clear();thumbCache.clear();ensureSelection();playTime=0;compare=false;resetCombat();scheduleSave();renderAll();}));
    $('exportRuntime').addEventListener('click',()=>run(()=>{IO.download(JSON.stringify(C.runtimeExport(project),null,2),C.downloadName(project.name+'-godot','json'),'application/json');notify(C.t('export.godotDone'));}));$('exportAtlas').addEventListener('click',()=>run(exportAtlas));$('exportAI').addEventListener('click',()=>run(exportAI));$('exportCurrentFrame').addEventListener('click',()=>run(async()=>{const f=frame();if(!f)throw new Error(C.t('error.pickFrame'));IO.download(await IO.canvasBlob(await frameCanvas(f)),C.downloadName(clip().name+C.t('file.poseSuffix',clip().frames.indexOf(f)+1),'png'));notify(C.t('export.pngDone'));}));
    document.addEventListener('keydown',e=>{if(/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)||e.target.isContentEditable)return;if(e.ctrlKey||e.metaKey){if(e.key.toLowerCase()==='s'){e.preventDefault();run(saveProject);}else if(e.key.toLowerCase()==='z'){e.preventDefault();history(e.shiftKey?'redo':'undo');}else if(e.key.toLowerCase()==='y'){e.preventDefault();history('redo');}return;}if(document.querySelector('dialog[open]')||view!=='clips')return;if(e.code==='Space'){e.preventDefault();startPlayback();}else if(e.key==='ArrowLeft'){e.preventDefault();stepFrame(-1);}else if(e.key==='ArrowRight'){e.preventDefault();stepFrame(1);}});
    document.addEventListener('visibilitychange',()=>{if(document.hidden)stop(true);});window.addEventListener('resize',()=>{if($('importDialog').open)drawImport();});wireStage();wireImport();
  }
  function stepFrame(dir) {const c=clip();if(!c)return;const at=playing?C.frameAt(c,playTime).index:c.frames.findIndex(f=>f.id===selectedId);changeFrame(c.frames[clamp(at+dir,0,c.frames.length-1)].id);}
  async function init() {
    window.MNLocale.restore();window.MNLocale.apply(document,true);
    try {const saved=await openDatabase();if(saved){const result=C.validateProject(saved);if(result.ok){project=result.project;if(project.rig&&window.FFRig){const rv=window.FFRig.validateRig(project.rig);if(!rv.ok)throw new Error(C.t('error.cacheRig'));project.rig=rv.rig;}for(const a of Object.values(project.assets)){const im=await IO.decodeImage(a.dataUrl);if(im.naturalWidth!==a.width||im.naturalHeight!==a.height)throw new Error(C.t('error.cacheImage'));imageCache.set(a.id,im);}}}if(!project)await demoProject();}catch(e){console.warn('Autosave could not be restored',e);await demoProject();}
    ensureSelection();wireUI();mountModules();renderAll();C.t.write($('hitReadout'),'preview.target');initialized=true;requestAnimationFrame(tick);C.t.write($('saveState'),db?'storage.ready':'storage.manual');$('statusText').textContent=C.t('app.start');
    // Read-only diagnostic snapshot for local integration tests; no hidden network or model calls.
    window.ForgeFrame=Object.freeze({version:'0.1.1-rc.5',snapshot:()=>C.clone(project),status:()=>({playing,playTime,freeze,hitCount,targetHealth,activeView:view,selectedId,selectedCount:selection.size}),validate:()=>C.validateProject(project)});
  }
  run(init);
})();
