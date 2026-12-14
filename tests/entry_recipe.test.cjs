'use strict';
// Black-box event wiring from the delivered page, using a minimal DOM adapter (not a browser).
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
test('single-file entry: click an example, create, reject invalid text, undo; project and pixels stay in place',()=>{
 const html=fs.readFileSync(path.join(__dirname,'../forgeframe.html'),'utf8');
 const js=html.match(/<script>\s*([\s\S]*?)<\/script>/i)[1];
 const coreEnd=js.indexOf('})(typeof globalThis')+js.split('})(typeof globalThis')[1].indexOf(';')+'})(typeof globalThis'.length+1;
 const elements=new Map(), get=id=>{
   assert.ok(html.includes('id="'+id+'"'), 'control present in shipped HTML: '+id);
   if(!elements.has(id))elements.set(id,element()); return elements.get(id);
 };
 function element(){return{dataset:{},handlers:{},focus(){},showModal(){this.open=true},close(){this.open=false},classList:{toggle(){}},
 addEventListener(t,fn){this.handlers[t]=fn},click(){this.handlers.click()}};}
 const preset=element();preset.dataset.recipe='重击 900毫秒 火花';
 const env=vm.createContext({console,$:get,all:q=>q==='[data-recipe]'?[preset]:[],fixtureJSON:fs.readFileSync(path.join(__dirname,'../godot/example.forgeframe.json'),'utf8'),note:''});
 vm.runInContext(js.slice(0,coreEnd),env);
 const extract=k=>{const m=js.match(new RegExp('^  function '+k+'\\(','m'));assert.ok(m);let e=js.indexOf('\n  function ',m.index+5);const ae=js.indexOf('\n  async function ',m.index+5);if(ae!==-1&&(e===-1||ae<e))e=ae;return js.slice(m.index,e)};
 vm.runInContext("const C=FFCore;let project=JSON.parse(fixtureJSON),selectedId,selection=new Set(),playTime=0,compare=false,filter='all',undo=[],redo=[],baselineRevision=0; function clip(){return project.clips.find(c=>c.id===project.activeClipId)}const quiet=()=>{};let stop=quiet,resetCombat=quiet,ensureSelection=quiet,scheduleSave=quiet,renderAll=quiet,renderClips=quiet;const thumbCache=new Map(),imageCache=new Map();function notify(s){note=s}"+['commit','history','wireRecipe'].map(extract).join('\n')+';wireRecipe();',env);
 const before=JSON.stringify(JSON.parse(env.fixtureJSON));get('openRecipe').click();assert.equal(get('recipeDialog').open,true);preset.click();
 assert.equal(get('recipeInput').value,'重击 900毫秒 火花');get('createRecipe').click();
 assert.equal(get('recipeDialog').open,false,get('recipeHint').textContent);assert.match(get('statusText').textContent,/起稿/);
 assert.equal(vm.runInContext('C.duration(clip())',env),900);assert.equal(vm.runInContext('clip().events[0].type',env),'spark');
 get('openRecipe').click();get('recipeInput').value='随机整段完全重画';get('createRecipe').click();
 assert.equal(get('recipeDialog').open,true);assert.match(get('recipeHint').textContent,/格式/);assert.equal(vm.runInContext('project.clips.length',env),3);
 vm.runInContext("history('undo')",env);assert.equal(vm.runInContext('JSON.stringify(project)',env),before);
});
