'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {boot,replay}=require('./bilingual_dom.cjs');
const sample=fs.readFileSync(path.join(__dirname,'../godot/example.forgeframe.json'),'utf8');
const label=(x,id)=>x.$(id).textContent.trim();
const locate=(n,tag)=>n.all().filter(x=>x.tagName===tag);
const includes=(n,tag,text)=>locate(n,tag).find(x=>x.textContent.includes(text));
const noHan=string=>assert.doesNotMatch(string,/[\u4e00-\u9fff]/u);
test('shipping shell: default zh-CN, language preference, storage refusal and deliberate fallback',async()=>{
  const x=await boot();assert.equal(x.doc.documentElement.lang,'zh-CN');
  assert.equal(label(x,'saveProject'),'保存项目');assert.equal(x.wrote.length,0);
  await x.language('en');assert.equal(label(x,'saveProject'),'Save project');assert.equal(x.$('recipeInput').value,'Quick slash 480ms Trail');
  assert.equal(label(x,'saveState'),'Save a local copy');
  assert.deepEqual(x.wrote,[['motionnotch.ui.language.v1','en']]);
  const cold=await boot({preference:x.wrote[0][1]});
  assert.equal(cold.doc.documentElement.lang,'en');assert.equal(cold.ctx.ForgeFrame.snapshot().name,'Wanderer · Timing practice');
  assert.equal((await boot({preference:'fr'})).doc.documentElement.lang,'zh-CN');
  const d=await boot({preference:'en',deny:true});assert.equal(d.doc.documentElement.lang,'zh-CN');
  await d.language('en');assert.match(label(d,'statusText'),/this session/);assert.equal(d.wrote.length,0);
  await d.language('zh-CN');assert.match(label(d,'statusText'),/本次有效/);
});
test('English first launch: all marked child nodes and attributes resolve; no Chinese leaks into the default English demo UI',async()=>{
  const x=await boot({preference:'en'}),ui=x.ctx.MNLocale;
  const items=x.doc.querySelectorAll('[data-i18n]');
  assert.ok(items.length>=160);let bindings=0;
  for(const node of items){
    for(const binding of node.dataset.i18n.split(' ')){
      const [slot,key]=binding.split(':');if(slot.startsWith('boot'))continue;
      const value=/^\d+$/.test(slot)?node.childNodes[+slot]?.nodeValue?.trim():slot==='value'?node.defaultValue:node.getAttribute(slot);
      assert.equal(value,ui.t(key),binding);bindings++;
    }
  }
  assert.equal(bindings,172);assert.equal(items.flatMap(el=>el.dataset.i18n.split(" ")).length,183);
  for(const n of x.doc.all()){
    if(n.id==='languageSelect'||n.parentNode?.id==='languageSelect')continue;
    for(const y of n.childNodes)if(y.nodeType===3)noHan(y.nodeValue);
    for(const a of ['title','aria-label','placeholder','value','alt','content'])noHan(n[a]||'');
  }
  assert.equal(x.action('recipe','Dodge 360ms None').textContent,'Dodge');
  noHan((await x.frame(100)).join('|'));
  console.log(items.length+' nodes; '+bindings+' static bindings verified (excludes dynamic startup fields).');
});
test('switching while playing, hitstop, pause, selection and silent seek does not fire cues, rewind, write, duplicate or resume',async()=>{
  const x=await boot(),{$,language,ctx}=x;
  await x.load(sample);await $('playButton').click();
  for(const t of [150,200,250,300,350,400])await x.frame(t);
  const before=ctx.ForgeFrame.status();assert.ok(before.playing);
  assert.equal(before.playTime,290);assert.equal(before.hitCount,1);assert.equal(before.freeze,35);
  assert.equal(label(x,'hitReadout'),'命中 1 次 · 伤害 14 · 停顿 45 ms');
  await language('en');assert.equal(label(x,'hitReadout'),'Hits: 1 · Damage: 14 · Pause: 45 ms');assert.equal(label(x,'playButton'),'Pause');assert.equal($('playButton')['aria-label'],'Pause clip');
  await $('playButton').click();assert.equal(label(x,'playButton'),'Resume');
  await language('zh-CN');assert.equal(label(x,'playButton'),'继续');
  await $('openInterrupt').click();$('interruptTime').value='305';await $('interruptTime').send('input');
  assert.match(label(x,'interruptResult'),/攻击框 1 → 0/);await $('interruptSeek').click();
  await language('en');assert.equal(label(x,'playButton'),'Resume');
  assert.equal($('playButton')['aria-label'],'Resume from this marker');
  assert.match(label(x,'hitReadout'),/skips/);
  await $('openInterrupt').click();$('interruptTime').value='305';await $('interruptTime').send('input');
  assert.match(label(x,'interruptResult'),/Interrupted · Hitboxes 1 → 0/);
  $('interruptMode').value='dodge';await $('interruptMode').send('change');
  assert.match(label(x,'interruptResult'),/Too early/);await $('interruptThreshold').click();
  assert.match(label(x,'interruptResult'),/Dodged/);
  await $('interruptDialog').close();
  const frames=$('frameTrack').children;await frames[0].click();await $('frameTrack').children[3].send('click',{shiftKey:true});
  assert.equal(ctx.ForgeFrame.status().selectedCount,4);
  await language('zh-CN');assert.match(label(x,'timelineMeta'),/已选 4 帧/);
  await language('en');assert.equal(label(x,'timelineMeta'),'Frames selected: 4');
  assert.deepEqual(x.errors,[]);
});
test('editing, event inspector, phase retiming, notes, undo and redo remain in sync across languages',async()=>{
  const x=await boot({preference:'en'}),{$,action,project,language}=x;
  await x.load(sample);const before=project();
  const duration=locate($('inspectorContent'),'INPUT')[0];duration.value='173';await duration.send('change');
  assert.equal(JSON.parse(project()).clips[0].frames[0].duration,173);
  await language('zh-CN');await $('undoButton').click();assert.equal(project(),before);assert.match(label(x,'toast'),/已撤销：修改画面时长/);
  await language('en');await action('inspector','events').click();
  assert.match(label(x,'inspectorContent'),/Last frame · inclusive/);
  await includes($('inspectorContent'),'BUTTON','+ Spark').click();
  assert.equal(JSON.parse(project()).clips[0].events.at(-1).type,'spark');
  await language('zh-CN');assert.match(label(x,'inspectorContent'),/结束画面（含）/);
  await $('undoButton').click();assert.equal(project(),before);
  await language('en');await action('inspector','notes').click();
  const note=$('inspectorContent').querySelector('textarea');assert.match(note.placeholder,/Extend/);
  note.value='打开项目 • Spark {0}';await note.send('change');
  await language('zh-CN');assert.equal($('inspectorContent').querySelector('textarea').value,note.value);
  await $('undoButton').click();await language('en');await $('openPhaseEditor').click();
  assert.match(label(x,'phaseSummary'),/695 ms/);
  $('phaseTarget').value='0';await $('applyPhase').click();assert.match(label(x,'phaseHint'),/whole number/);assert.equal(project(),before);
  $('phaseTarget').value='410';await $('applyPhase').click();assert.match(label(x,'phaseHint'),/815 ms/);
  await $('phaseDialog').close();await language('zh-CN');await $('undoButton').click();
  assert.match(label(x,'toast'),/已撤销：整段节奏/);assert.equal(project(),before);assert.deepEqual(x.errors,[]);
});
test('English and Chinese recipe input both work under either interface; disallow partial parses and preserve typed text',async()=>{
  const x=await boot(),{$,action,language}=x;
  $('recipeInput').value='未提交 · {0}';await language('en');assert.equal($('recipeInput').value,'未提交 · {0}');
  for(const lang of ['en','zh-CN']){
    await language(lang);
    for(const [zh,en,total,fx] of [['快斩 480毫秒 刀光','Quick slash 480ms Trail',480,'slash'],['重击 900毫秒 火花','Heavy strike 900ms Spark',900,'spark'],['闪避 360毫秒 无特效','Dodge 360ms None',360,null]]){
      const C=x.ctx.FFCore,clip=x.ctx.ForgeFrame.snapshot().clips[0];
      const a=C.recipeClip(clip,zh), b=C.recipeClip(clip,en);
      assert.equal(C.duration(a),total);assert.equal(C.duration(b),total);
      assert.deepEqual(a.frames.map(f=>[f.duration,f.phase]),b.frames.map(f=>[f.duration,f.phase]));
      assert.equal(a.events[0]?.type||null,fx);assert.equal(b.events[0]?.type||null,fx);
      assert.equal(a.name,b.name);
      await $('openRecipe').click();await action('recipe',lang==='en'?en:zh).click();await $('createRecipe').click();
      assert.equal(x.ctx.ForgeFrame.snapshot().clips.at(-1).name,b.name);
      await $('undoButton').click();
    }
  }
  await language('en');await $('openRecipe').click();$('recipeInput').value='Quick slash 480ms Trail + Spark';await $('createRecipe').click();
  assert.match(label(x,'recipeHint'),/Example:/);assert.ok($('recipeDialog').open);
});
test('rejected JSON, image and event errors are localized, do not alter active content, and leave user text unparsed',async()=>{
  const x=await boot({preference:'en'}),{$,ctx,project,load,language}=x;
  const pre=project();await load('{');assert.equal(project(),pre);assert.match(label(x,'toast'),/Cannot read JSON/);
  const bad=JSON.parse(sample);bad.clips[0].events[0].frameId='absent';
  await load(JSON.stringify(bad));assert.equal(project(),pre);assert.match(label(x,'toast'),/missing event start frame/);
  const invalid={size:12,name:'test.txt',type:'text/plain'};
  $('imageFiles').files=[invalid];await $('imageFiles').send('change');
  assert.match(label(x,'toast'),/Select PNG/);assert.equal(project(),pre);assert.equal(x.errors.length,3);
  assert.throws(()=>ctx.FFCore.inspectInterrupt(bad.clips[0],0,'invalid'),/interruption mode/);
  await language('zh-CN');await load(JSON.stringify(bad));assert.match(label(x,'toast'),/事件绑定的画面不存在/);
  assert.equal(project(),pre);assert.equal(x.errors.length,4);
  const own=JSON.parse(sample);own.name='保存项目';own.clips[0].name='删除这个动作';own.clips[0].events[0].name='<u>播放</u> {0}';
  await load(JSON.stringify(own));await language('en');
  assert.equal(label(x,'renameProject'),own.name);assert.equal(label(x,'clipTitle'),own.clips[0].name);
  assert.match(label(x,'eventTrack'),/<u>播放<\/u> \{0\}/);
  assert.equal($('eventTrack').querySelector('u'),null);assert.equal(x.errors.length,4);
});
test('real PNG file intake and grid errors, new clip, retained download, atlas and edit kit',async()=>{
  const x=await boot({preference:'en'}),{$,downloads,language}=x;
  const png=Object.values(JSON.parse(sample).assets)[0].dataUrl;
  const asset=Object.assign(new Blob([Buffer.from(png.split(',')[1],'base64')],{type:'image/png'}),{name:'脚步.png'});
  await $('importButton').click();$('imageFiles').files=[asset];await $('imageFiles').send('change');
  assert.equal($('importName').value,'脚步');assert.ok($('importDialog').open);
  $('sliceCols').value=128;$('sliceRows').value=128;await $('sliceCols').send('input');
  assert.match(label(x,'importError'),/2,048/);
  $('sliceCols').value=8;$('sliceRows').value=1;await $('sliceCols').send('input');
  assert.match(label(x,'imageDimensions'),/Frames: 8/);
  $('skipEmptyFrames').checked=false;await $('confirmImport').click();
  assert.equal(x.ctx.ForgeFrame.snapshot().clips.at(-1).frames.length,8);
  await $('exportButton').click();await $('exportCurrentFrame').click();assert.match(downloads.at(-1).name,/-frame-1.png$/);
  await $('exportAtlas').click();const zipText=await downloads.at(-1).blob.text();
  assert.match(zipText,/README.txt/);assert.match(zipText,/atlas.json/);
  await $('exportAI').click();assert.match(await downloads.at(-1).blob.text(),/READ-ME.txt/);
  await $('exportDialog').close();const last=downloads.at(-1).name;
  assert.ok(label(x,'ffDownloadReady').includes('Download '+last));await language('zh-CN');
  assert.ok(label(x,'ffDownloadReady').includes('下载 '+last));assert.equal(downloads.length,3);
  assert.deepEqual(x.errors,[]);
});
test('rig and part workspace text, view choices, localized validation, and redraw without changing project',async()=>{
  const x=await boot(),{$,ctx,language,action,project}=x;const before=project();
  await action('view','rig').click();await language('en');assert.match(label(x,'rigWorkspace'),/Record pose/);
  assert.equal($('rigWorkspace').querySelector('section')['aria-label'],'Bone and part editor');
  assert.match($('rigWorkspace').querySelector('canvas')['aria-label'],/Drag a bone tip/);
  assert.match(ctx.FFRig.validateRig({}).errors[0],/missing bones/);
  await action('view','references').click();
  assert.match(label(x,'referencesWorkspace'),/Front right/);assert.match(label(x,'referencesWorkspace'),/Export view brief/);
  const part=()=>locate($('referencesWorkspace'),'INPUT').find(n=>n.maxlength==100||n.maxLength==100);
  assert.equal(part().value,'Torso part');
  await language('zh-CN');assert.match(label(x,'referencesWorkspace'),/右前/);
  assert.equal(part().value,'躯干部件');
  // A typed draft that looks exactly like a default must stay authored.
  await part().send('input');await language('en');assert.equal(part().value,'躯干部件');
  assert.equal(project(),before);assert.deepEqual(x.errors,[]);
});
test('every dynamic bilingual message has both translations, the same argument indices and no markup interpolation',()=>{
  const data=fs.readFileSync(path.join(__dirname,'../src/i18n.js'),'utf8');
  const table=JSON.parse(data.match(/const catalog = Object.freeze\((\{[\s\S]*?\n  \})\);/)[1]);
  assert.ok(Object.keys(table).length>=700);
  for (const [k,[zh,en]] of Object.entries(table)){
    assert.ok(zh.trim().length&&en.trim().length,k);
    if(k!=='language.choice')noHan(en);
    assert.deepEqual(zh.match(/\{\d+\}/g)?.sort(),en.match(/\{\d+\}/g)?.sort(),k);
  }
  console.log('verified',Object.keys(table).length,'semantic keys');
});
test('both languages: real shipped HTML input → 4 to 6 → bilingual history → save → reopen → byte-identical Godot JSON',async()=>{
  assert.equal(await replay('zh-CN'),await replay('en'));
});
test('first switch does not silently relabel an existing demo; explicit Load demo follows the preferred language',async()=>{
  const x=await boot(),{$,ctx,language,project}=x;
  assert.equal($('languageSelect').disabled,false);
  const first=project();
  await language('en');assert.equal(project(),first);
  assert.equal(ctx.ForgeFrame.snapshot().name,'游侠 · 动作练习');
  await $('loadDemo').click();assert.equal(ctx.ForgeFrame.snapshot().name,'Wanderer · Timing practice');
  await $('openInterrupt').click();await $('interruptFirst').click();
  assert.equal($('interruptTime').value,'305');assert.match(label(x,'interruptCaption'),/604\.8 ms/);
  assert.match(label(x,'interruptResult'),/Hitboxes 1 → 0/);
  await $('interruptDialog').close();await language('zh-CN');await $('undoButton').click();
  assert.equal(project(),first);assert.deepEqual(x.errors,[]);
});
test('legacy v1 missing optional names have matching defaults in both languages; no locale field is serialized',async()=>{
  const input=JSON.parse(sample);delete input.name;delete input.clips[0].name;
  delete Object.values(input.assets)[0].name;
  const saved=[];
  for(const preference of ['en','zh-CN']){
    const x=await boot({preference});await x.load(JSON.stringify(input));
    assert.deepEqual(x.errors,[]);
    await x.$('saveProject').click();
    const content=await x.downloads.at(-1).blob.text();saved.push(content);
    const p=JSON.parse(content);
    assert.equal(p.format,'forgeframe.project');assert.equal(p.version,1);
    assert.equal(p.clips[0].id,input.clips[0].id);assert.equal(p.name,'我的动作项目');
    assert.ok(!('language' in p)&&!('locale' in p));
  }
  assert.equal(saved[0],saved[1]);
});
