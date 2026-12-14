"""Offline single-file JS export -> real Godot 4 playback on a disposable original sample."""
from pathlib import Path
import tempfile,subprocess,shutil,os
root=Path(__file__).resolve().parents[1]
with tempfile.TemporaryDirectory(prefix="forgeframe-roundtrip-") as d:
    tmp=Path(d); game=tmp/"game";shutil.copytree(root/"godot",game,ignore=shutil.ignore_patterns(".godot"))
    export="""const fs=require('node:fs'),vm=require('node:vm');const s=fs.readFileSync('forgeframe.html','utf8').match(/<script>([\\s\\S]*?)<\\/script>/)[1].split('\\n;\\n')[0];const box=vm.createContext({});vm.runInContext(s,box);box.input=fs.readFileSync('godot/example.forgeframe.json','utf8');const result=vm.runInContext("const C=FFCore,p=JSON.parse(input),c=C.recipeClip(p.clips[0],'快斩 480毫秒 刀光');p.clips.push(c);p.activeClipId=c.id;JSON.stringify(C.runtimeExport(p))",box);fs.writeFileSync(process.argv[1],result);"""
    subprocess.run(["node","-e",export,str(game/"roundtrip.json")],cwd=root,check=True,timeout=15)
    (game/"verify.gd").write_text('''extends SceneTree
const Player = preload("res://addons/forgeframe/forgeframe_player.gd")
var fx: Array = []
var hits: Array = []
func _initialize():
    call_deferred("run")
func run():
    var p=Player.new()
    root.add_child(p)
    p.set_physics_process(false)
    var data=JSON.parse_string(FileAccess.get_file_as_string("res://roundtrip.json"))
    if p.load_project(data)!=OK or p.total_ms!=480.0:
        printerr("Failed to open the new active clip"); quit(1); return
    p.timeline_event.connect(func(event,_point): fx.append(event.type))
    p.hit_confirmed.connect(func(_target,damage,_point,_e): hits.append(damage))
    p.set_target_rect("dummy",Rect2(-500,-500,1000,1000))
    p.play(); p.advance(2000)
    if p.is_playing or p.time_ms!=480 or fx!=["slash"] or not hits.is_empty():
        printerr("Wrong recipe playback: ",p.time_ms," / ",fx," / ",hits);quit(1);return
    print("PASS: packaged HTML -> runtime JSON -> Godot: 480ms, 1 slash, 0 hits, original 2 clips retained (total ",data.clips.size(),").")
    quit(0 if data.clips.size()==3 else 1)
''',encoding='utf-8')
    godot=os.environ.get("GODOT_BIN") or shutil.which("godot") or shutil.which("godot4")
    if not godot: raise SystemExit("UNVERIFIED: install Godot 4 to execute this contract")
    env={**os.environ,**{f"XDG_{x}_HOME":str(tmp/x.lower()) for x in ("DATA","CONFIG","CACHE")}}
    check=subprocess.run([godot,"--headless","--path",str(game),"--script","res://verify.gd"],env=env,capture_output=True,text=True,timeout=25)
    print(check.stdout,end="");print(check.stderr,end="")
    if check.returncode!=0 or 'PASS: packaged HTML' not in check.stdout or 'SCRIPT ERROR' in check.stderr: raise SystemExit(check.returncode or 1)
