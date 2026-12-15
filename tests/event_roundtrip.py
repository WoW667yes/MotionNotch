"""Authored event track: packaged HTML open/edit/save/reopen, real Godot 4 replay."""
from pathlib import Path
import os, shutil, subprocess, tempfile, hashlib, sys
root=Path(__file__).resolve().parents[1]
engine=os.environ.get('GODOT_BIN') or shutil.which('godot') or shutil.which('godot4')
if not engine:
    raise SystemExit('UNVERIFIED: Godot binary missing')
verify='''extends SceneTree
const Player=preload("res://addons/forgeframe/forgeframe_player.gd")
var fx:Array=[]
var hits:Array=[]
var checks:int=0
var failures:int=0
func _initialize():
    call_deferred("run")
func ck(valid:bool, label:String):
    checks+=1
    if not valid:
        failures+=1
        printerr("FAIL ",label,": ",fx)
func run():
    var p=Player.new()
    root.add_child(p)
    p.set_physics_process(false)
    if p.load_json_file("res://handoff.json")!=OK:
        printerr(p.last_error)
        quit(1)
        return
    p.timeline_event.connect(func(e,_point): fx.append([str(e.name),p.time_ms]))
    p.hit_confirmed.connect(func(target,_v,_pt,_e): hits.append([str(target),p.time_ms]))
    var cues=[["blade-trail",430.0],["swing",430.0]]
    ck(p.total_ms==695 and p.frame_start("sample-slash-f3")==430.0,"duration and stable anchor")
    p.play()
    p.advance(290)
    ck(p.active_hitbox_events().size()==1 and fx.is_empty(),"ranged entry is not a cue")
    p.advance(139.875)
    ck(fx.is_empty(),"before anchor")
    p.advance(.125)
    ck(fx==cues and p.current_frame.id=="sample-slash-f3","two cues on the original pose")
    p.advance(34.875)
    ck(p.active_hitbox_events().size()==1,"inclusive last frame")
    p.advance(.125)
    ck(p.active_hitbox_events().is_empty(),"exclusive end at 465 ms")
    p.advance(1000)
    ck(fx==cues and hits.is_empty() and not p.is_playing,"no duplication after finish")
    print("whiff ",fx)
    fx.clear()
    p.play()
    p.advance(400)
    p.set_target_rect("dummy",Rect2(-2000,-2000,4000,4000))
    p.advance(45)
    ck(hits==[["dummy",400.0]] and p.time_ms==400 and p.pause_remaining_ms==0,"single real contact in middle frame, exactly 45ms stop")
    var impact=[["contact",400.0],["impact",400.0],["hitstop",400.0]]
    ck(fx==impact,"hit-only effects use actual contact")
    p.advance(30)
    ck(fx==impact+cues,"point cues follow late contact, not the interval start")
    p.advance(2000)
    ck(hits.size()==1 and fx==impact+cues,"one target once, no repeats")
    print("late contact ",hits," events ",fx)
    # Some older raw files retained a reversed unused end on a point cue.
    # The web loader still rejects malformed input; test only Godot's existing tolerance.
    var raw=JSON.parse_string(FileAccess.get_file_as_string("res://handoff.json"))
    for e in raw.clips[0].events:
        if e.trigger=="timeline" and e.type!="hitbox":
            e.frameId="sample-slash-f3"
            e.endFrameId="sample-slash-f4"
    ck(p.load_project(raw)==OK,"legacy Godot load")
    fx.clear()
    p.play()
    p.advance(1000)
    ck(fx==cues,"legacy cue anchor beats unused earlier end")
    print("legacy raw ",fx)
    p.free()
    print("ForgeFrame event-track: %d checks, %d failures" % [checks,failures])
    quit(1 if failures else 0)
'''
with tempfile.TemporaryDirectory(prefix="forgeframe-anchor-") as d:
    temp=Path(d);game=temp/'game'
    shutil.copytree(root/'godot',game,ignore=shutil.ignore_patterns('.godot'))
    target=game/'handoff.json'
    if len(sys.argv) == 1:
        subprocess.run(['node','tests/event_handoff.cjs',str(target)],cwd=root,check=True,timeout=25)
    elif len(sys.argv) == 3 and sys.argv[1] == '--check-export':
        # Only replay a byte-identical copy of the known, versioned demo.
        content = Path(sys.argv[2]).read_bytes()
        if content != (root/'examples/reordered.forgeframe.json').read_bytes():
            raise SystemExit("Unexpected export; the project was not replayed")
        target.write_bytes(content)
    else:
        raise SystemExit("Usage: python3 tests/event_roundtrip.py [--check-export demo.json]")
    print('export SHA256',hashlib.sha256(target.read_bytes()).hexdigest())
    (game/'verify.gd').write_text(verify,encoding='utf-8')
    env={**os.environ,**{f'XDG_{name}_HOME':str(temp/name.lower()) for name in ['DATA','CACHE','CONFIG']}}
    run=subprocess.run([engine,'--headless','--path',str(game),'--script','res://verify.gd'],env=env,capture_output=True,text=True,timeout=30)
    log=run.stdout+run.stderr
    print(log,end='')
    if run.returncode or '13 checks, 0 failures' not in log or 'ERROR:' in log:
        raise SystemExit(run.returncode or 1)
