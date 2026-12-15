'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {open,clone,frameInput,edit,range,current,hold,reuse}=require('./hold_handoff.cjs');
for(const locale of ['en','zh-CN']){
  test(locale+': whole selection and mixed holds round trip through the editor',async()=>{await hold(locale)});
  test(locale+': reusing the ordinal is not reusing the cue identity',async()=>{await reuse(locale)});
  for(const [old,button,want] of [[4.167,'fasterButton',3.3336],[6000,'slowerButton',7500]]){
    test(locale+': '+button+' must not reverse the requested change ('+old+' → '+want+' ms)',async()=>{
      const p=clone();p.clips[0].frames[0].duration=old;
      const x=await open(locale,p);await x.$(button).click();
      assert.equal(current(x).frames[0].duration,want);
      assert.equal(frameInput(x).value,String(want));
      assert.equal(x.$('frameTrack').children[0].querySelector('.frame-duration').textContent,want+' ms');
      await x.$(button==='slowerButton'?'fasterButton':'slowerButton').click();
      assert.equal(current(x).frames[0].duration,old);
    });
  }
  test(locale+': invalid or identical hold leaves the original input, redo and project intact',async()=>{
    const x=await open(locale);
    await edit(x,0,121);await x.$('undoButton').click();
    for(const n of ['','0','-2','60000.001','1e999','120']){
      const before=x.state(),input=frameInput(x);input.value=n;await input.send('change');
      assert.equal(x.state(),before,'invalid or no-op: '+n);
      assert.equal(frameInput(x).value,'120');
      if(n!=='120')assert.match(x.$('toast').textContent,locale==='en'?/60,000/:/60000/);
    }
    await x.$('redoButton').click();assert.equal(current(x).frames[0].duration,121);
    assert.deepEqual(x.errors,[]);
  });
  test(locale+': max duration and positive fractions are legal, zero-length clock changes are not',async()=>{
    const x=await open(locale);
    for(const n of [.25,4.167,7500,60000,.00001234]){
      await edit(x,0,n);assert.equal(current(x).frames[0].duration,n);
      assert.equal(Number(frameInput(x).value),n);
    }
    assert.notEqual(x.$('frameTrack').children[0].querySelector('.frame-duration').textContent,'0 ms');
    await edit(x,0,60000);await edit(x,1,1e-18);
    assert.equal(current(x).frames[1].duration,100);
    assert.equal(x.ctx.ForgeFrame.validate().ok,true);
  });
  test(locale+': a selection crossing 60s or a one-hour clip is rejected atomically',async()=>{
    const p=clone();p.clips[0].frames[1].duration=50000;
    const x=await open(locale,p);await range(x,0,1);
    const before=x.state();await x.$('slowerButton').click();assert.equal(x.state(),before);
    assert.match(x.$('toast').textContent,locale==='en'?/60,000/:/60000/);
    const c=p.clips[0];
    c.frames=Array.from({length:61},(_,i)=>({...c.frames[0],id:'f'+i,duration:i===0?5000:i===1?55000:60000}));
    c.events=[];await x.load(JSON.stringify(p));const full=x.state();
    await x.$('slowerButton').click();assert.equal(x.state(),full);
    assert.match(x.$('toast').textContent,locale==='en'?/hour/:/小时/);
    frameInput(x).value='5001';await frameInput(x).send('change');assert.equal(x.state(),full);
    assert.match(x.$('toast').textContent,locale==='en'?/hour/:/小时/);
    await x.$('inspectorContent').querySelector('.action-row').querySelector('button').click();
    assert.equal(x.state(),full);assert.match(x.$('toast').textContent,locale==='en'?/hour/:/小时/);
    assert.deepEqual(x.errors,[]);
  });
  test(locale+': importer rejects an oversized clip and preserves a valid fractional initial hold',async()=>{
    const x=await open(locale),{$}=x;
    await $('importButton').click();await $('useDemoSheet').click();$('skipEmptyFrames').checked=false;
    $('sliceCols').value='64';$('sliceRows').value='1';$('importDuration').value='60000';
    const before=x.state();await $('confirmImport').click();assert.equal(x.state(),before);
    assert.match($('importError').textContent,locale==='en'?/hour/:/小时/);
    $('sliceCols').value='8';$('importDuration').value='0.25';
    await $('confirmImport').click();
    const c=JSON.parse(x.project()).clips.at(-1);
    assert.deepEqual(c.frames.map(f=>f.duration),Array(8).fill(.25));assert.deepEqual(x.errors,[]);
  });
}
