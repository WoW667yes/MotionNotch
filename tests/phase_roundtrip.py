"""Packaged web core -> real Godot 4 timing/effect boundary using the bundled original sample."""
from pathlib import Path
import tempfile, subprocess, shutil, os
root=Path(__file__).resolve().parents[1]
with tempfile.TemporaryDirectory(prefix="forgeframe-phase-runtime-") as d:
    tmp=Path(d); game=tmp/"game"; shutil.copytree(root/"godot",game,ignore=shutil.ignore_patterns(".godot"))
    export="""const fs=require('node:fs'),vm=require('node:vm');const page=fs.readFileSync('forgeframe.html','utf8');const s=page.match(/<script>([\\s\\S]*?)<\\/script>/)[1].split('\\n;\\n')[0];const box=vm.createContext({});vm.runInContext(s,box);box.input=fs.readFileSync('godot/example.forgeframe.json','utf8');const result=vm.runInContext("const C=FFCore,p=JSON.parse(input),c=p.clips[0],r=C.phaseRuns(c)[0],plan=C.planPhaseDuration(c,r.firstId,r.lastId,410),byId=new Map(plan.map(x=>[x.frameId,x.durationMs])); c.frames.forEach(f=>{if(byId.has(f.id))f.duration=byId.get(f.id)});p.activeClipId=c.id;JSON.stringify(C.runtimeExport(p))",box);fs.writeFileSync(process.argv[1],result);"""
    subprocess.run(["node","-e",export,str(game/"roundtrip.json")],cwd=root,check=True,timeout=15)
    (game/"verify.gd").write_text('''extends SceneTree
const Player=preload("res://addons/forgeframe/forgeframe_player.gd")
var signals_received:Array=[]
var failures:int=0
func _initialize():
    call_deferred("run")
func ck(v:bool,label:String):
    if not v:
        failures+=1; printerr("FAIL: ",label)
func run():
    var p=Player.new()
    root.add_child(p)
    p.set_physics_process(false)
    var data=JSON.parse_string(FileAccess.get_file_as_string("res://roundtrip.json"))
    if p.load_project(data)!=OK:
        quit(1);return
    p.timeline_event.connect(func(e,_pt): signals_received.append([str(e.id),p.time_ms]))
    ck(p.total_ms==815.0,"total duration")
    p.play(); p.advance(409)
    ck(p.frame_index==2 and signals_received.is_empty() and p.active_hitbox_events().is_empty(),"409ms")
    p.advance(1)
    ck(p.frame_index==3 and p.active_hitbox_events().size()==1,"410ms")
    ck(signals_received==[["sample-slash-blade-trail",410.0],["sample-slash-swing",410.0]],"events at authored phase transition")
    p.advance(84);ck(p.active_hitbox_events().size()==1,"494ms")
    p.advance(1);ck(p.frame_index==5 and p.active_hitbox_events().is_empty(),"495ms")
    p.advance(320);ck(not p.is_playing and p.time_ms==815.0 and signals_received.size()==2,"end, no duplicate events")
    if failures==0:print("PASS: packaged HTML -> phase edit 290 to 410 -> exported JSON -> real Godot: 815ms; hitbox [410,495), 2 original timeline events precisely at 410ms; no duplicate events.")
    quit(1 if failures else 0)
''',encoding="utf-8")
    godot=os.environ.get("GODOT_BIN") or shutil.which("godot") or shutil.which("godot4")
    if not godot: raise SystemExit("UNVERIFIED: Godot binary unavailable")
    env={**os.environ,**{f"XDG_{x}_HOME":str(tmp/x.lower()) for x in ("DATA","CONFIG","CACHE")}}
    check=subprocess.run([godot,"--headless","--path",str(game),"--script","res://verify.gd"],env=env,capture_output=True,text=True,timeout=25)
    print(check.stdout,end="");print(check.stderr,end="")
    if check.returncode!=0 or "PASS: packaged HTML" not in check.stdout or "SCRIPT ERROR" in check.stderr: raise SystemExit(check.returncode or 1)
