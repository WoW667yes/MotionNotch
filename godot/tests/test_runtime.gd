extends SceneTree
## Runs actual Godot code, not a second implementation of the runtime.
## godot --headless --path godot --script res://tests/test_runtime.gd

const Player = preload("res://addons/forgeframe/forgeframe_player.gd")
var checks = 0
var failures: Array = []
var player: Player
var emitted: Array = []
var hits: Array = []
var finished: Array = []
var base: Dictionary


func _initialize() -> void:
	call_deferred("_run")


func _check(condition: bool, message: String) -> void:
	checks += 1
	if not condition:
		failures.append(message)
		printerr("FAIL: " + message)


func _fresh(data = null) -> void:
	var payload = base.duplicate(true) if data == null else data
	_check(player.load_project(payload) == OK, "valid fixture loads")
	player.position = Vector2.ZERO
	player.visual_scale = 1.0
	player.facing = 1
	player.playback_speed = 1.0
	emitted.clear()
	hits.clear()
	finished.clear()


func _run() -> void:
	player = Player.new()
	root.add_child(player)
	player.set_physics_process(false)
	player.timeline_event.connect(func(event, _point): emitted.append(str(event.id)))
	player.hit_confirmed.connect(func(target, damage, point, _event): hits.append({"id":target,"damage":damage,"point":point}))
	player.attack_finished.connect(func(clip_id): finished.append(clip_id))
	base = JSON.parse_string(FileAccess.get_file_as_string("res://example.forgeframe.json"))
	_fresh()
	_check(is_equal_approx(player.total_ms,695.0),"nonuniform authored durations sum to 695 ms")
	player.play()
	player.advance(119)
	_check(player.frame_index == 0,"first frame lasts its full authored duration")
	player.advance(1)
	_check(player.frame_index == 1 and player.time_ms == 120,"exact boundary selects following frame")
	player.advance(100)
	_check(player.frame_index == 2 and player.time_ms == 220,"second nonuniform duration respected")
	player.advance(2000)
	_check(not player.is_playing and player.time_ms == 695,"one-shot clamps exactly to end")
	_check(emitted.size() == 2 and emitted.has("sample-slash-blade-trail") and emitted.has("sample-slash-swing"),"whiff fires timeline effects, never hit effects")
	_check(hits.is_empty() and player.pause_remaining_ms == 0,"whiff does not damage or freeze")
	_check(finished.size() == 1,"finish signal fires exactly once")
	player.advance(2000)
	_check(finished.size() == 1 and emitted.size() == 2,"post-finish updates do not repeat signals")

	_fresh()
	player.visual_scale = 1.8
	player.set_target_rect("dummy",Rect2(169,-132,52,132))
	player.play()
	player.advance(290)
	_check(player.frame_index == 3 and hits.size() == 1,"actual overlap confirms contact on strike entry")
	_check(hits[0].damage == 14 if not hits.is_empty() else false,"damage comes from exported clip settings")
	_check(is_equal_approx(player.pause_remaining_ms,45),"hitstop takes maximum of setting and event, not their sum")
	_check(emitted.size() == 5,"hit-bound spark, sound and hitstop run exactly once")
	player.advance(20)
	_check(player.time_ms == 290 and player.pause_remaining_ms == 25,"hitstop consumes wall time without advancing pose")
	player.advance(25)
	_check(player.time_ms == 290 and player.pause_remaining_ms == 0,"hitstop expires precisely")
	player.advance(10)
	_check(player.time_ms == 300 and hits.size() == 1,"resume does not repeat damage")
	player.advance(5000)
	_check(hits.size() == 1 and emitted.size() == 5,"one target receives one hit per attack")
	player.play()
	player.advance(290)
	_check(hits.size() == 2,"new attack resets target hit registry")

	_fresh()
	player.seek(374.999)
	_check(player.active_hitbox_events().size() == 1,"endFrameId includes the last frame in full")
	player.seek(375.0)
	_check(player.active_hitbox_events().is_empty(),"range end is exclusive in time")
	_check(emitted.is_empty() and hits.is_empty(),"scrubbing produces no gameplay side effects")
	var reversed = base.duplicate(true)
	reversed.clips[0].events[0].frameId = "sample-slash-f4"
	reversed.clips[0].events[0].endFrameId = "sample-slash-f3"
	_fresh(reversed)
	player.seek(290)
	_check(player.active_hitbox_events().size() == 1,"reordered backwards endpoints are normalized")
	_check(player.event_interval(player.current_clip.events[0]) == PackedFloat64Array([290,375]),"normalized range preserves inclusive final frame")

	_fresh()
	player.position = Vector2(30,20)
	player.visual_scale = 2
	player.facing = -1
	_check(player.point_to_world({"x":0.5,"y":0.9}).distance_to(Vector2(30,20)) < 0.001,"origin maps to actor anchor before frame offset")
	player.seek(290)
	_check(player.point_to_world({"x":0.5,"y":0.9}).distance_to(Vector2(-2,20)) < 0.001,"offset uses source pixels, scales and mirrors with sprite")
	var world_box = player.rect_to_world({"x":0.55,"y":0.28,"w":0.45,"h":0.5})
	_check(world_box.size.distance_to(Vector2(172.8,192)) < 0.001,"normalized hitboxes use source dimensions, not sheet dimensions")

	var micro = base.duplicate(true)
	micro.clips = [micro.clips[0]]
	micro.clips[0].frames = micro.clips[0].frames.slice(0,3)
	micro.clips[0].events = []
	for i in range(3):
		micro.clips[0].frames[i].duration = 0.000001 * (i+1)
		micro.clips[0].events.append({"id":"event%d" % i,"type":"slash","trigger":"timeline","frameId":micro.clips[0].frames[i].id,"position":{"x":0.5,"y":0.5},"value":40})
	_fresh(micro)
	player.playback_speed = 1.35
	player.play()
	player.advance(1000)
	_check(emitted == ["event0","event1","event2"],"tiny frames crossed in one update still fire all events in order")
	_check(not player.is_playing,"tiny durations do not trap the clock")

	var defaults = base.duplicate(true)
	for event in defaults.clips[0].events:
		event.erase("trigger")
	_fresh(defaults)
	player.play()
	player.advance(2000)
	_check(emitted == ["sample-slash-blade-trail"],"omitted trigger defaults match editor: slash timeline, feedback hit")

	_fresh()
	var old_name = str(player.project_data.name)
	var bad = base.duplicate(true)
	bad.assets["sample-sheet"].width -= 1
	_check(player.load_project(bad) != OK,"actual decoded asset dimensions are checked")
	_check(str(player.project_data.name) == old_name and player.total_ms == 695,"failed import leaves loaded project intact")
	bad = base.duplicate(true)
	bad.clips[0].frames[0].duration = NAN
	_check(player.load_project(bad) != OK,"nonfinite durations rejected")
	bad = base.duplicate(true)
	bad.clips[0].events[0].rect.w = 0.8
	_check(player.load_project(bad) != OK,"normalized rectangles cannot exceed image slice")
	bad = base.duplicate(true)
	bad.assets["sample-sheet"].dataUrl = "https://example.com/untrusted.png"
	_check(player.load_project(bad) != OK,"external image URLs are not loaded")
	bad = base.duplicate(true)
	bad.clips[0].events[0].frameId = "deleted-frame"
	_check(player.load_project(bad) != OK,"dangling frame event rejected")
	bad = base.duplicate(true)
	bad.assets["123"] = bad.assets["sample-sheet"]
	bad.clips[0].frames[0].assetId = 123
	_check(player.load_project(bad) != OK,"numeric asset IDs rejected without invalid dictionary access")
	_check(player.load_json_text("not JSON") != OK,"invalid JSON rejected with error")
	var resources = player.make_sprite_frames()
	_check(resources.get_frame_count("sample-slash") == 8,"SpriteFrames conversion keeps frame count")
	_check(is_equal_approx(resources.get_frame_duration("sample-slash",0),0.120),"SpriteFrames conversion preserves variable duration")
	_check(is_equal_approx(resources.get_animation_speed("sample-slash"),1.0),"SpriteFrames duration values are seconds at speed 1")
	resources = null
	# Stop cancels live windows; a deliberate seek may still inspect authored boxes.
	_fresh()
	player.play()
	player.advance(290)
	player.stop()
	_check(player.active_hitbox_events().is_empty(),"stopped strike has no lingering hitbox")
	player.seek(290)
	_check(player.active_hitbox_events().size()==1 and hits.is_empty(),"explicit seek preserves visual-only boxes")
	player.stop()
	_check(player.active_hitbox_events().is_empty(),"stop closes a scrub preview too")

	# Signals are synchronous. A listener may interrupt on the first event in a batch.
	_fresh()
	player.timeline_event.connect(func(_event,_where): player.stop(), CONNECT_ONE_SHOT)
	player.play()
	player.advance(690)
	_check(emitted==["sample-slash-blade-trail"],"stop in first timeline event suppresses same-tick sibling")
	_check(not player.is_playing and player.time_ms==290 and finished.is_empty(),"interruption is not a finish")

	_fresh()
	player.set_target_rect("left",Rect2(-2000,-2000,4000,4000))
	player.set_target_rect("right",Rect2(-2000,-2000,4000,4000))
	player.hit_confirmed.connect(func(_id,_damage,_point,_event): player.stop(), CONNECT_ONE_SHOT)
	player.play()
	player.advance(300)
	_check(hits.size()==1,"hit listener stops attack before second target")
	_check(emitted==["sample-slash-blade-trail","sample-slash-swing"],"no post-interruption hit FX")
	_check(player.pause_remaining_ms==0,"no stale hitstop restored by interrupted event")

	# An interrupting listener may synchronously start another attack.
	_fresh()
	player.timeline_event.connect(func(_event,_where): player.play(), CONNECT_ONE_SHOT)
	player.play()
	player.advance(340)
	_check(player.is_playing and player.time_ms==0 and player.frame_index==0,"restart consumes none of interrupted tick")
	_check(emitted==["sample-slash-blade-trail"],"restart does not inherit old sibling")
	player.advance(290)
	_check(emitted==["sample-slash-blade-trail","sample-slash-blade-trail","sample-slash-swing"],"fresh attack fires its own siblings once")
	_fresh()
	player.play()
	player.advance(220)
	player.frame_changed.connect(func(_id,_index): player.stop(), CONNECT_ONE_SHOT)
	player.advance(130)
	_check(emitted.is_empty() and not player.is_playing,"frame callback stops before first strike event")
	# A new launch in the interruption listener wins over a stale outer request.
	_fresh()
	player.play()
	player.attack_interrupted.connect(func(_id): player.play(),CONNECT_ONE_SHOT)
	var switched = player.select_clip("sample-heavy")
	_check(not switched and player.is_playing and player.current_clip.id=="sample-slash","reentrant play supersedes pending selection")
	_fresh()
	player.play()
	player.attack_interrupted.connect(func(_id): player.play(),CONNECT_ONE_SHOT)
	var replacement=base.duplicate(true)
	replacement.name="second project"
	var loaded=player.load_project(replacement)
	_check(loaded==ERR_BUSY and player.project_data.name==base.name and player.is_playing,"reentrant play keeps existing project during interrupted load")
	_fresh()
	player.clip_changed.connect(func(_id): player.stop(),CONNECT_ONE_SHOT)
	var raced = player.play("sample-heavy")
	_check(not raced and not player.is_playing,"explicit stop on clip switch prevents stale play")
	_fresh()
	player.play()
	player.attack_interrupted.connect(func(_id): player.play("sample-heavy"),CONNECT_ONE_SHOT)
	player.seek(300)
	_check(player.is_playing and player.current_clip.id=="sample-heavy" and player.time_ms==0,"new clip supersedes interrupted seek")
	# Repeated silent seek is a pose query, not playback, even with a live target.
	_fresh()
	player.set_target_rect("dummy",Rect2(-2000,-2000,4000,4000))
	player.play()
	for cursor in [0.0,289.999,290.0,310.125,375.0,290.0,290.0,695.0,0.0]:
		player.seek(cursor)
		player.advance(1000)
		_check(not player.is_playing and player.time_ms==cursor and emitted.is_empty() and hits.is_empty() and player.pause_remaining_ms==0,"silent scrub %.3f ms with target" % cursor)
	_check(player.play() and player.time_ms==0.0,"a new attack still starts at zero")
	player.advance(290)
	_check(hits.size()==1 and emitted.size()==5 and player.pause_remaining_ms==45.0,"new attack enters window exactly once")
	player.free()
	print("ForgeFrame Godot runtime: %d checks, %d failures" % [checks,failures.size()])
	quit(0 if failures.is_empty() else 1)
