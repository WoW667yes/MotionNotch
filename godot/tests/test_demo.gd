extends SceneTree
## Exercise the actual arena callbacks with rendering disabled.

var failures: Array = []
var checks = 0


func _initialize() -> void:
	call_deferred("_run")


func _check(condition: bool, message: String) -> void:
	checks += 1
	if not condition:
		failures.append(message)
		printerr("FAIL: " + message)


func _run() -> void:
	var scene = load("res://demo.tscn").instantiate()
	root.add_child(scene)
	scene.set_physics_process(false)
	_check(scene.clip_choice.item_count == 2,"demo opens with useful original sample")
	scene._request_attack()
	scene.actor.advance(290)
	_check(scene.hit_count == 1 and scene.dummy_hp == 86,"UI attack damages nearby dummy")
	_check(scene.dummy_displacement == 24,"confirmed hit applies exported knockback")
	_check(scene.effects.size() >= 3,"contact creates actual feedback nodes/data")
	scene._reset_dummy()
	scene.distance_slider.value = 500
	scene._request_attack()
	scene.actor.advance(3000)
	_check(scene.hit_count == 0 and scene.dummy_hp == 100,"distance control turns real contact into a whiff")
	_check(scene.dummy_displacement == 0,"whiff does not knock target back")
	scene._request_attack()
	scene.actor.advance(20)
	scene._request_dodge()
	_check(scene.actor.is_playing,"cancel gate rejects early dodge")
	scene.actor.advance(550)
	scene._request_dodge()
	_check(not scene.actor.is_playing,"cancel gate accepts late dodge")
	scene._request_attack()
	scene.actor.advance(500)
	scene._request_attack()
	scene._physics_process(0.03)
	_check(scene.actor.time_ms == 0 and scene.buffered_until == 0,"buffered press starts next attack inside cancel window")
	scene._reset_dummy()
	scene._scrub(290)
	_check(scene.actor.frame_index == 3 and not scene.actor.is_playing and scene.hit_count == 0,"scrubber inspects attack frame without running combat")
	scene.clip_choice.select(1)
	scene._select_clip(1)
	_check(str(scene.actor.current_clip.id) == "sample-heavy","clip selector switches active action")
	scene.free()
	print("ForgeFrame Godot demo: %d checks, %d failures" % [checks, failures.size()])
	quit(0 if failures.is_empty() else 1)
