extends SceneTree
const Player = preload("res://addons/forgeframe/forgeframe_player.gd")
var checks := 0
var failures := 0
var fired: Array = []

func _initialize():
	call_deferred("run")

func ck(ok: bool, what: String):
	checks += 1
	if not ok:
		failures += 1
		printerr("FAIL: ", what)

func verify_clocks(p, label: String):
	var r = p.make_sprite_frames()
	ck(r != null, "resources: " + label)
	if not r:
		return
	for c in p.project_data.clips:
		var name = str(c.id)
		var fps = r.get_animation_speed(name)
		ck(r.get_frame_count(name) == c.frames.size(), "frame count")
		var shortest := 60000.0
		var max_error := 0.0
		for i in c.frames.size():
			var expected = float(c.frames[i].duration)
			var actual = 1000.0 * r.get_frame_duration(name, i) / fps
			shortest = minf(shortest, expected)
			max_error = maxf(max_error, absf(expected - actual))
			# SpriteFrames stores each duration as float32; compare time, not a raw ratio.
			ck(absf(expected - actual) <= maxf(1e-10, expected * 1e-6), "%s: %s frame %d expected %s ms, got %s" % [label, name, i+1, expected, actual])
		if shortest >= 10.0:
			ck(fps == 1.0, "preserve old timebase for conventional clips")
		print(label, " ", name, " shortest_ms=", shortest, " fps=", fps, " max_error_ms=", max_error)

func run():
	var p = Player.new()
	root.add_child(p)
	p.set_physics_process(false)
	p.timeline_event.connect(func(e, _point): fired.append([str(e.name), p.time_ms]))
	var source = JSON.parse_string(FileAccess.get_file_as_string("res://example.forgeframe.json"))
	for n in [0.000025, 0.25, 4.167, 9.999, 10.0, 7500.0, 60000.0]:
		var fixture = source.duplicate(true)
		fixture.clips[0].frames[0].duration = n
		if p.load_project(fixture) != OK:
			ck(false, p.last_error)
			continue
		verify_clocks(p, "fixture-" + str(n))
	if not OS.get_cmdline_user_args().has("--resource-only"):
		for lang in ["zh-CN", "en"]:
			for kind in ["hold", "reuse"]:
				var name = lang + "-" + kind
				if p.load_json_file("res://" + name + ".json") != OK:
					ck(false, p.last_error)
					continue
				verify_clocks(p, name)
				fired.clear()
				p.play()
				if kind == "hold":
					ck(p.total_ms == 6407.75 and p.frame_start("sample-slash-f3") == 6002.75, "retimed anchors")
					p.advance(6002.625)
					ck(p.current_frame.id == "sample-slash-f2" and fired.is_empty() and p.active_hitbox_events().is_empty(), "just before attack")
					p.advance(.125)
					ck(fired == [["blade-trail",6002.75],["swing",6002.75]] and p.active_hitbox_events().size() == 1, "sound and trail at the exact attack time")
					p.advance(84.875)
					ck(p.active_hitbox_events().size() == 1, "just before exclusive end")
					p.advance(.125)
					ck(p.active_hitbox_events().is_empty() and fired.size() == 2, "exclusive end")
					p.advance(2000.0)
					ck(not p.is_playing and fired.size() == 2, "no duplicate cues")
				else:
					ck(p.current_clip.events.is_empty(), "no reattachment on load")
					p.advance(1000)
					ck(not p.is_playing and fired.is_empty(), "no cues after ordinal reuse")
				print(name, " cues=", fired)
	p.free()
	print("MotionNotch holds: %d checks, %d failures" % [checks, failures])
	quit(1 if failures else 0)
