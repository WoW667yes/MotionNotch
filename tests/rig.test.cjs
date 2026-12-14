'use strict';
const assert=require('node:assert/strict');
const test=require('node:test');
const Rig=require('../src/rig.js');
const close=(actual,expected,epsilon=1e-8)=>assert.ok(Math.abs(actual-expected)<epsilon,`${actual} should equal ${expected}`);
function smallRig(){return {version:1,bones:[{id:'root',name:'Root',parentId:null,x:10,y:20,length:50,angle:90,width:10,color:'#ffffff',shape:'limb',z:0}],pose:{root:{x:10,y:20,length:50,angle:90}},duration:1000,fps:12,bake:{width:320,height:320,originX:.5,originY:.9,scale:1},keyframes:[]};}

test('bundled swordsman is valid, serializable and moves between authored poses',()=>{
  const rig=Rig.defaultRig(),result=Rig.validateRig(JSON.parse(JSON.stringify(rig)));
  assert.equal(result.ok,true,result.errors.join(' '));assert.equal(result.rig.bones.length,15);
  const first=Rig.worldBones(rig,Rig.samplePose(rig,0)),hit=Rig.worldBones(rig,Rig.samplePose(rig,380));
  assert.ok(Math.hypot(hit.sword.ex-first.sword.ex,hit.sword.ey-first.sword.ey)>50);
  for(const bone of Object.values(hit)){assert.ok(Number.isFinite(bone.x));assert.ok(Number.isFinite(bone.ey));}
  assert.deepEqual(Rig.samplePose(rig,0),Rig.samplePose(rig,rig.duration));
});

test('child offsets are relative to parent endpoint in parent local coordinates',()=>{
  const rig=smallRig();rig.bones.push({id:'child',name:'Child',parentId:'root',x:10,y:5,length:30,angle:-90});
  const w=Rig.worldBones(rig,{});
  close(w.root.ex,10);close(w.root.ey,70);
  close(w.child.x,5);close(w.child.y,80);close(w.child.ex,35);close(w.child.ey,80);close(w.child.angle,0);
  const reverse={...rig,bones:[rig.bones[1],rig.bones[0]]};
  assert.deepEqual(Rig.worldBones(reverse,{}).child,w.child);
});

test('interpolation crosses 180 degrees by the short arc and never mutates authored poses',()=>{
  const rig=smallRig();rig.keyframes=[{id:'a',time:0,easing:'linear',pose:{root:{angle:170,x:0,y:20,length:50}}},{id:'b',time:1000,easing:'linear',pose:{root:{angle:-170,x:100,y:40,length:70}}}];
  const frozen=JSON.stringify(rig),mid=Rig.samplePose(rig,500);
  close(mid.root.angle,180);close(mid.root.x,50);close(mid.root.y,30);close(mid.root.length,60);
  assert.equal(JSON.stringify(rig),frozen);
  close(Rig.angleDelta(-170,170),-20);close(Rig.angleDelta(170,-170),20);
});

test('hold changes on exact next key and smoothstep reduces early movement',()=>{
  const rig=smallRig();rig.keyframes=[{id:'a',time:0,easing:'hold',pose:{root:{angle:0,x:0}}},{id:'b',time:1000,easing:'linear',pose:{root:{angle:90,x:100}}}];
  close(Rig.samplePose(rig,999).root.angle,0);close(Rig.samplePose(rig,1000).root.angle,90);
  close(Rig.samplePose(rig,-100).root.y,20);close(Rig.samplePose(rig,2000).root.length,50);
  rig.keyframes[0].easing='smooth';close(Rig.samplePose(rig,250).root.x,15.625);
  rig.keyframes=[];rig.pose={root:{angle:45}};close(Rig.samplePose(rig,500).root.length,50);
});

test('invalid hierarchy, stale bone references and numeric corruption are rejected',()=>{
  let rig=smallRig();rig.bones[0].parentId='root';assert.equal(Rig.validateRig(rig).ok,false);
  rig=smallRig();rig.bones[0].parentId='missing';assert.equal(Rig.validateRig(rig).ok,false);
  rig=smallRig();rig.pose.unknown={angle:20};assert.equal(Rig.validateRig(rig).ok,false);
  rig=smallRig();rig.keyframes=[{id:'bad',time:1200,pose:{}}];assert.equal(Rig.validateRig(rig).ok,false);
  rig=smallRig();rig.bones[0].length=NaN;assert.equal(Rig.validateRig(rig).ok,false);
  rig=smallRig();rig.bones[0].id='__proto__';assert.equal(Rig.validateRig(rig).ok,false);
});

test('a bound part follows bone rotation, local offset and its image pivot',()=>{
  const calls=[],ctx={save(){},restore(){},translate(...v){calls.push(['translate',...v]);},rotate(v){calls.push(['rotate',v]);},scale(...v){calls.push(['scale',...v]);},drawImage(...v){calls.push(['drawImage',...v]);}};
  const rig=smallRig(),image={width:100,height:40};
  Rig.render(ctx,rig,[{id:'part',assetId:'texture',boneId:'root',pivot:{x:.2,y:.5},offset:{x:3,y:4},scaleX:2,scaleY:.5,angle:30,z:0}],{texture:image},0);
  assert.deepEqual(calls[0],['translate',10,20]);close(calls[1][1],Math.PI/2);
  assert.deepEqual(calls[2],['translate',3,4]);close(calls[3][1],Math.PI/6);
  assert.deepEqual(calls[4],['scale',2,.5]);assert.deepEqual(calls[5],['drawImage',image,-20,-20]);
});

test('edge background removal preserves enclosed matching color and original color channels',()=>{
  const width=5,height=5,data=new Uint8ClampedArray(width*height*4);
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){const i=(y*width+x)*4,ring=x>=1&&x<=3&&y>=1&&y<=3&&(x!==2||y!==2);data[i]=data[i+1]=data[i+2]=ring?0:255;data[i+3]=255;}
  let output;const ctx={getImageData(){return {data};},putImageData(image){output=image.data;}};
  const removed=Rig.removeEdgeBackground(ctx,width,height,0);
  assert.equal(removed,16);assert.equal(output[3],0);assert.equal(output[(2*width+2)*4+3],255);assert.equal(output[(1*width+1)*4+3],255);assert.equal(output[0],255);
});

test('initial viewport contains the complete bake bounds and the default sword through the attack',()=>{
  const rig=Rig.defaultRig();
  for(const [width,height] of [[350,420],[600,420],[900,500]]){
    const v=Rig.fitViewport(rig,width,height),b=rig.bake;
    assert.ok(v.x-b.width*b.originX*v.zoom/b.scale>=19);
    assert.ok(v.x+b.width*(1-b.originX)*v.zoom/b.scale<=width-19);
    assert.ok(v.y-b.height*b.originY*v.zoom/b.scale>=57);
    assert.ok(v.y+b.height*(1-b.originY)*v.zoom/b.scale<=height-33);
    for(let time=0;time<=1000;time+=20){const sword=Rig.worldBones(rig,Rig.samplePose(rig,time)).sword;assert.ok(v.x+sword.ex*v.zoom>0&&v.x+sword.ex*v.zoom<width);assert.ok(v.y+sword.ey*v.zoom>0&&v.y+sword.ey*v.zoom<height);}
  }
});
