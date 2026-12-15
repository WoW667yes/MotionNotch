extends SceneTree
## Exercise the real OptionButton while a single hit is frozen in progress.
var failures: Array = []
var checks := 0


func _initialize() -> void:
	call_deferred("_run")


func _check(ok: bool, message: String) -> void:
	checks += 1
	if not ok:
		failures.append(message)
		printerr("FAIL: " + message)


func _snapshot(scene) -> Array:
	var p = scene.actor
	return [p.project_data, p.current_clip, p.current_frame, p.frame_index, p.time_ms,
			p.total_ms, p.is_playing, p.pause_remaining_ms, p.active_hitbox_events(),
			p.visual_scale, p.playback_speed, scene.effects, scene.dummy_distance,
			scene.dummy_displacement, scene.hit_count, scene.dummy_hp, scene.buffered_until,
			scene.attack_hit_count, scene.last_damage, scene.audio_remaining,
			scene.distance_slider.value, scene.progress_slider.value, scene.clip_choice.selected,
			scene.hitbox_toggle.button_pressed, scene.sound_toggle.button_pressed].duplicate(true)


func _switch(scene, index: int) -> void:
	var stable = _snapshot(scene)
	scene.language_choice.select(index)
	scene.language_choice.item_selected.emit(index)
	_check(_snapshot(scene) == stable, "language must not touch data or the running scene")
	for control in scene._captions:
		_check(control.text == scene.COPY[scene._captions[control]][index], "control " + scene._captions[control])


func _run() -> void:
	var scene = load("res://demo.tscn").instantiate()
	root.add_child(scene)
	scene.set_physics_process(false)
	_check(scene.language_choice.selected == 0 and scene.status_label.text.begins_with("已载入 2"), "default zh-CN")
	var title = scene.actor.project_data.name
	var action = scene.clip_choice.get_item_text(0)
	_switch(scene, 1)
	_check(scene.title_label.text == "MotionNotch / " + title, "preserve authored title")
	_check(scene.clip_choice.get_item_text(0) == action, "preserve clip name")
	_check(scene.status_label.text.begins_with("Clips loaded: 2"), "format live count")
	_check(scene.file_dialog.title == "Open a MotionNotch project", "import dialog")
	_check(scene.distance_label.text == "Dummy: 195 px", "distance in English")
	_check(scene.sound_toggle.text == "Sound" and scene.hitbox_toggle.text == "Hitboxes", "feedback toggles")
	scene._request_attack()
	scene.actor.advance(290)
	scene._update_progress()
	_check(scene.hit_count == 1 and scene.dummy_hp == 86 and scene.actor.pause_remaining_ms == 45, "actual contact")
	_check(scene.status_label.text.begins_with("Hit #1") and "Hitstop 45 ms" in scene.pose_label.text, "contact in English")
	_switch(scene, 0)
	_check(scene.status_label.text.begins_with("命中确认 #1") and "顿帧 45 ms" in scene.pose_label.text, "contact in Chinese")
	scene._request_attack()
	_check(scene.buffered_until > 0, "pending input")
	_switch(scene, 1)
	_check(scene.status_label.text.begins_with("Input buffered"), "buffer in English")
	scene.actor.advance(45)
	_check(scene.hit_count == 1 and scene.actor.time_ms == 290 and scene.actor.pause_remaining_ms == 0, "exact stop, no second hit")
	scene._reset_dummy()
	scene.distance_slider.value = 500
	scene._request_attack()
	scene.actor.advance(2000)
	_check(scene.status_label.text.begins_with("Miss.") and scene.hit_count == 0, "miss in English")
	_switch(scene, 0)
	_check(scene.status_label.text.begins_with("打空") and scene.distance_label.text == "木桩距离 500 px", "miss in Chinese")
	scene._scrub(290)
	_switch(scene, 1)
	_check(scene.status_label.text.begins_with("Inspecting") and not scene.actor.is_playing, "silent scrub")
	scene._load_project("res://missing-test-project.json")
	_check(scene.status_label.text.begins_with("Import failed:"), "localized file error prefix")
	_switch(scene, 0)
	_check(scene.status_label.text.begins_with("导入失败："), "original engine diagnostic preserved")
	scene.free()
	print("MotionNotch demo languages: %d checks, %d failures" % [checks, failures.size()])
	quit(0 if failures.is_empty() else 1)
