extends Node2D
## Standalone engine-side arena. The player script remains usable without this UI.

const Player = preload("res://addons/forgeframe/forgeframe_player.gd")
const INK = Color("e5efed")
const MUTED = Color("8caaa8")
const MINT = Color("8be0bc")
const AMBER = Color("efb57f")
const GROUND_Y = 510.0

# Stable UI keys only. The editor language never changes project fields.
const COPY = {
	"ready": ["准备就绪 · 先攻击，再拖远木桩比较打空与命中。", "Ready. Attack, then move the dummy farther away and try again."],
	"import_failed": ["导入失败：%s", "Import failed: %s"],
	"title": ["动刻 / ", "MotionNotch / "],
	"untitled": ["动作项目", "Untitled project"],
	"player": ["Godot 4 · 可复用动作播放器", "Godot 4 · Clip player"],
	"intro": ["在真实引擎中验证逐帧时长、命中窗口、顿帧与输入衔接。", "Check timing, active hitboxes, hitstop and chained inputs in Godot."],
	"shortcuts": ["Space：攻击 / 预输入    F：在可取消区间闪避    R：木桩复位    拖动时间线只检查画面，不触发伤害", "Space: attack / buffer    F: dodge in the cancel window    R: reset dummy    Drag the timeline to inspect a pose without applying damage."],
	"open": ["导入项目…", "Open project…"],
	"attack": ["攻击  Space", "Attack  Space"],
	"cancel": ["取消 / 闪避  F", "Dodge  F"],
	"reset": ["木桩复位  R", "Reset  R"],
	"smaller": ["缩小角色", "Smaller"],
	"bigger": ["放大角色", "Larger"],
	"boxes": ["判定框", "Hitboxes"],
	"sound": ["声音", "Sound"],
	"distance": ["木桩距离 %d px", "Dummy: %d px"],
	"speed": ["速度 %.2f×", "Speed: %.2f×"],
	"pause": ["顿帧 %.0f ms", "Hitstop %.0f ms"],
	"can_cancel": ["可取消", "Can cancel"],
	"frame": ["帧 %d / %d · %.0f / %.0f ms · %s", "Frame %d / %d · %.0f / %.0f ms · %s"],
	"area": ["真实判定 / WORLD SPACE", "HIT DETECTION / WORLD SPACE"],
	"box_count": ["命中矩形：%d", "Active hitboxes: %d"],
	"file_title": ["导入动刻项目", "Open a MotionNotch project"],
	"filter": ["动刻 JSON 项目", "MotionNotch JSON project"],
	"loaded": ["已载入 %d 个动作 · 调整木桩距离，验证实际命中。", "Clips loaded: %d. Adjust the distance to test contact."],
	"buffer": ["已记录预输入：%.0f ms · 到可取消区间后接下一击。", "Input buffered for %.0f ms. Chain the next attack in the cancel window."],
	"attacking": ["动作播放中 · 只有判定框与木桩重叠才产生伤害和命中反馈。", "Playing. The hitbox must overlap the dummy for damage and feedback."],
	"dodged": ["已取消动作 · 游戏接入时在这里切换到闪避状态。", "Canceled. In a game, this is where you would switch to a dodge state."],
	"early": ["尚未进入可取消区间 · %.0f%% 后开放取消。", "Too early. Canceling opens at %.0f%%."],
	"restored": ["木桩已复位 · 拖远木桩可以检查打空时是否仍有错误反馈。", "Dummy reset. Move it farther away to check for unwanted feedback on a miss."],
	"scrub": ["逐帧检查 · 画面与判定框可见，音效和伤害保持静默。", "Inspecting a pose: hitboxes visible if enabled, no sound or damage."],
	"hit": ["命中确认 #%d · 伤害 %.0f · 击退 %.0f px · 同一攻击不会重复扣血。", "Hit #%d · Damage %.0f · Knockback %.0f px · No repeat damage from this attack."],
	"miss": ["打空 · 没有伤害、命中顿帧或击退。可把木桩往近处拖。", "Miss. No damage, hitstop or knockback. Move the dummy closer."],
}

var actor: Player
var file_dialog: FileDialog
var clip_choice: OptionButton
var status_label: Label
var pose_label: Label
var distance_label: Label
var distance_slider: HSlider
var progress_slider: HSlider
var speed_label: Label
var hitbox_toggle: CheckButton
var sound_toggle: CheckButton
var title_label: Label

var dummy_distance = 195.0
var dummy_displacement = 0.0
var dummy_hp = 100.0
var dummy_flash = 0.0
var hit_count = 0
var last_damage = 0.0
var buffered_until = 0.0
var elapsed_ms = 0.0
var effects: Array = []
var shake_remaining = 0.0
var presentation_offset = Vector2.ZERO
var updating_progress = false
var audio_player: AudioStreamPlayer
var audio_playback: AudioStreamGeneratorPlayback
var audio_phase = 0.0
var audio_remaining = 0
var audio_frequency = 260.0
var audio_total = 1
var language_choice: OptionButton
var _language := 0
var _captions: Dictionary = {}
var _status_key := "ready"
var _status_args: Array = []
var _last_status := ""
var attack_hit_count = 0


func _ready() -> void:
	RenderingServer.set_default_clear_color(Color("11181d"))
	actor = Player.new()
	actor.name = "ForgeFramePlayer"
	actor.position = Vector2(330, GROUND_Y)
	actor.visual_scale = 1.8
	actor.texture_filter = CanvasItem.TEXTURE_FILTER_NEAREST
	actor.set_physics_process(false)
	add_child(actor)
	actor.hit_confirmed.connect(_on_hit)
	actor.timeline_event.connect(_on_event)
	actor.attack_finished.connect(_on_finished)
	actor.load_failed.connect(func(message): _set_status("import_failed", [message]))
	_build_ui()
	_build_audio()
	_load_project("res://example.forgeframe.json")
	set_physics_process(true)
	queue_redraw()


func _build_ui() -> void:
	var layer = CanvasLayer.new()
	add_child(layer)
	var root = Control.new()
	root.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	root.mouse_filter = Control.MOUSE_FILTER_IGNORE
	layer.add_child(root)
	var head = VBoxContainer.new()
	head.position = Vector2(28, 22)
	head.size = Vector2(1064, 110)
	head.add_theme_constant_override("separation", 10)
	root.add_child(head)
	var heading = HBoxContainer.new()
	head.add_child(heading)
	title_label = _label(_word("title") + "ENGINE LAB", 23, INK)
	title_label.clip_text = true
	title_label.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	heading.add_child(title_label)
	heading.add_child(_caption_label("player", 14, MINT))
	language_choice = OptionButton.new()
	language_choice.add_item("简体中文")
	language_choice.add_item("English")
	language_choice.item_selected.connect(_choose_language)
	heading.add_theme_constant_override("separation", 14)
	heading.add_child(language_choice)
	head.add_child(_caption_label("intro", 14, MUTED))
	var bar = HBoxContainer.new()
	bar.add_theme_constant_override("separation", 10)
	head.add_child(bar)
	_add_button(bar, "open", _open_file)
	clip_choice = OptionButton.new()
	clip_choice.fit_to_longest_item = false
	clip_choice.clip_text = true
	clip_choice.custom_minimum_size = Vector2(228, 36)
	clip_choice.item_selected.connect(_select_clip)
	bar.add_child(clip_choice)
	_add_button(bar, "attack", _request_attack)
	_add_button(bar, "cancel", _request_dodge)
	_add_button(bar, "reset", _reset_dummy)
	hitbox_toggle = CheckButton.new()
	_caption(hitbox_toggle, "boxes")
	hitbox_toggle.button_pressed = true
	hitbox_toggle.toggled.connect(func(value): actor.show_hitboxes = value; actor.queue_redraw(); queue_redraw())
	bar.add_child(hitbox_toggle)
	sound_toggle = CheckButton.new()
	_caption(sound_toggle, "sound")
	sound_toggle.button_pressed = true
	bar.add_child(sound_toggle)

	var bottom = PanelContainer.new()
	bottom.position = Vector2(28, 573)
	bottom.size = Vector2(1064, 161)
	var box_style = StyleBoxFlat.new()
	box_style.bg_color = Color("1c292f")
	box_style.border_color = Color("34494b")
	box_style.set_border_width_all(1)
	box_style.set_corner_radius_all(10)
	box_style.content_margin_left = 18
	box_style.content_margin_right = 18
	box_style.content_margin_top = 13
	box_style.content_margin_bottom = 13
	bottom.add_theme_stylebox_override("panel", box_style)
	root.add_child(bottom)
	var controls = VBoxContainer.new()
	controls.add_theme_constant_override("separation", 10)
	bottom.add_child(controls)
	var distance_row = HBoxContainer.new()
	distance_row.add_theme_constant_override("separation", 14)
	controls.add_child(distance_row)
	distance_label = _label(_word("distance") % dummy_distance, 14, INK)
	distance_label.custom_minimum_size.x = 155
	distance_row.add_child(distance_label)
	distance_slider = HSlider.new()
	distance_slider.min_value = 45
	distance_slider.max_value = 500
	distance_slider.step = 1
	distance_slider.value = dummy_distance
	distance_slider.custom_minimum_size.x = 290
	distance_slider.value_changed.connect(func(value): dummy_distance = value; dummy_displacement = 0.0; distance_label.text = _word("distance") % value; _update_target(); queue_redraw())
	distance_row.add_child(distance_slider)
	speed_label = _label(_word("speed") % 1.0, 14, INK)
	speed_label.custom_minimum_size.x = 105
	distance_row.add_child(speed_label)
	var speed = HSlider.new()
	speed.min_value = 0.25
	speed.max_value = 2.0
	speed.step = 0.05
	speed.value = 1.0
	speed.custom_minimum_size.x = 150
	speed.value_changed.connect(func(value): actor.playback_speed = value; speed_label.text = _word("speed") % value)
	distance_row.add_child(speed)
	_add_button(distance_row, "smaller", func(): actor.visual_scale = maxf(0.25, actor.visual_scale - 0.25); actor.queue_redraw())
	_add_button(distance_row, "bigger", func(): actor.visual_scale = minf(4.0, actor.visual_scale + 0.25); actor.queue_redraw())
	var progress_row = HBoxContainer.new()
	controls.add_child(progress_row)
	pose_label = _label("", 13, MUTED)
	pose_label.custom_minimum_size.x = 325
	progress_row.add_child(pose_label)
	progress_slider = HSlider.new()
	progress_slider.max_value = 100
	progress_slider.step = 1
	progress_slider.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	progress_slider.value_changed.connect(_scrub)
	progress_row.add_child(progress_slider)
	status_label = _label(_word("ready"), 14, MINT)
	status_label.clip_text = true
	controls.add_child(status_label)
	controls.add_child(_caption_label("shortcuts", 12, MUTED))
	file_dialog = FileDialog.new()
	file_dialog.access = FileDialog.ACCESS_FILESYSTEM
	file_dialog.file_mode = FileDialog.FILE_MODE_OPEN_FILE
	_refresh_file_dialog()
	file_dialog.size = Vector2i(840, 540)
	file_dialog.file_selected.connect(_load_project)
	layer.add_child(file_dialog)


func _label(text: String, font_size: int, color: Color) -> Label:
	var result = Label.new()
	result.text = text
	result.add_theme_font_size_override("font_size", font_size)
	result.add_theme_color_override("font_color", color)
	return result


func _add_button(parent: Control, key: String, callback: Callable) -> Button:
	var button = Button.new()
	_caption(button, key)
	button.custom_minimum_size.y = 34
	button.pressed.connect(callback)
	parent.add_child(button)
	return button


func _open_file() -> void:
	actor.stop()
	buffered_until = 0
	file_dialog.popup_centered()


func _load_project(path: String) -> void:
	if actor.load_json_file(path) != OK:
		return
	clip_choice.clear()
	for clip in actor.project_data.clips:
		clip_choice.add_item(str(clip.get("name", clip.id)))
		clip_choice.set_item_metadata(clip_choice.item_count - 1, str(clip.id))
		if str(clip.id) == str(actor.current_clip.id):
			clip_choice.select(clip_choice.item_count - 1)
	_refresh_title()
	progress_slider.max_value = actor.total_ms
	_reset_dummy()
	_update_progress()
	_set_status("loaded", [actor.project_data.clips.size()])


func _select_clip(index: int) -> void:
	actor.select_clip(str(clip_choice.get_item_metadata(index)))
	progress_slider.max_value = actor.total_ms
	buffered_until = 0
	_reset_dummy()
	_update_progress()


func _request_attack() -> void:
	if file_dialog.visible or actor.current_clip.is_empty():
		return
	if not actor.is_playing:
		_start_attack()
	else:
		var buffer_ms = float(actor.current_clip.get("settings", {}).get("bufferMs", 120))
		buffered_until = elapsed_ms + buffer_ms
		_set_status("buffer", [buffer_ms])


func _start_attack() -> void:
	buffered_until = 0
	attack_hit_count = 0
	_update_target()
	actor.play()
	_set_status("attacking")


func _request_dodge() -> void:
	if file_dialog.visible:
		return
	if actor.can_cancel():
		actor.stop()
		buffered_until = 0
		effects.append({"type": "dodge", "position": actor.position + Vector2(0,-80), "age":0.0, "life":0.26})
		_set_status("dodged")
	else:
		_set_status("early", [(float(actor.current_clip.get("settings", {}).get("cancelAt",0.72))*100)])


func _reset_dummy() -> void:
	dummy_hp = 100.0
	dummy_flash = 0.0
	dummy_displacement = 0.0
	hit_count = 0
	last_damage = 0
	buffered_until = 0
	effects.clear()
	actor.seek(0)
	_update_target()
	_update_progress()
	_set_status("restored")
	queue_redraw()


func _scrub(value: float) -> void:
	if updating_progress:
		return
	buffered_until = 0
	actor.seek(value)
	_update_progress()
	_set_status("scrub")
	queue_redraw()


func _unhandled_key_input(event: InputEvent) -> void:
	if file_dialog.visible or not event is InputEventKey or not event.pressed or event.echo:
		return
	match event.keycode:
		KEY_SPACE: _request_attack(); get_viewport().set_input_as_handled()
		KEY_F: _request_dodge(); get_viewport().set_input_as_handled()
		KEY_R: _reset_dummy(); get_viewport().set_input_as_handled()


func _physics_process(delta: float) -> void:
	elapsed_ms += delta * 1000.0
	_update_target()
	var was_paused = actor.pause_remaining_ms > 0
	actor.advance(delta * 1000.0)
	if buffered_until > 0:
		if elapsed_ms > buffered_until:
			buffered_until = 0
		elif actor.can_cancel():
			_start_attack()
	# The actor clock consumes exact hitstop. Presentation timers may keep moving.
	if not was_paused and actor.pause_remaining_ms <= 0:
		dummy_displacement = move_toward(dummy_displacement, 0.0, delta * 28.0)
	dummy_flash = maxf(0.0, dummy_flash - delta)
	shake_remaining = maxf(0.0, shake_remaining - delta)
	presentation_offset = Vector2(sin(elapsed_ms * 0.13) * 3.0, cos(elapsed_ms * 0.17) * 2.0) if shake_remaining > 0 else Vector2.ZERO
	for effect in effects:
		effect.age += delta
	effects = effects.filter(func(effect): return effect.age < effect.life)
	_update_progress()
	_update_audio()
	queue_redraw()


func _update_progress() -> void:
	if progress_slider == null or actor.current_clip.is_empty():
		return
	updating_progress = true
	progress_slider.value = actor.time_ms
	updating_progress = false
	_refresh_pose()


func _refresh_pose() -> void:
	if actor.current_clip.is_empty():
		return
	var suffix = _word("pause") % actor.pause_remaining_ms if actor.pause_remaining_ms > 0 else (_word("can_cancel") if actor.can_cancel() and actor.is_playing else str(actor.current_frame.get("phase", "")))
	pose_label.text = _word("frame") % [actor.frame_index + 1, actor.current_clip.frames.size(), actor.time_ms, actor.total_ms, suffix]


func _dummy_rect() -> Rect2:
	return Rect2(actor.position.x + dummy_distance + dummy_displacement - 26, GROUND_Y - 132, 52, 132)


func _update_target() -> void:
	if actor != null:
		actor.set_target_rect("dummy", _dummy_rect())


func _on_hit(_target_id: String, damage: float, point: Vector2, _hitbox_event: Dictionary) -> void:
	hit_count += 1
	attack_hit_count += 1
	last_damage = damage
	dummy_hp = maxf(0.0, dummy_hp - damage)
	dummy_flash = 0.16
	var strength = float(actor.current_clip.get("settings", {}).get("knockback", 24))
	dummy_displacement += strength * float(actor.facing)
	shake_remaining = 0.09
	effects.append({"type": "number", "position": point, "age":0.0, "life":0.7, "value":damage})
	_set_status("hit", [hit_count, damage, strength])


func _on_event(event: Dictionary, world_position: Vector2) -> void:
	match str(event.type):
		"spark": effects.append({"type":"spark", "position":world_position, "age":0.0, "life":0.20})
		"slash": effects.append({"type":"slash", "position":world_position, "age":0.0, "life":0.16})
		"sound":
			if sound_toggle.button_pressed:
				_tone(140.0 if event.get("trigger", "timeline") == "hit" else 520.0, 0.09)


func _on_finished(_clip_id: String) -> void:
	if attack_hit_count == 0:
		_set_status("miss")


func _word(key: String) -> String:
	return COPY[key][_language]


func _caption(control: Control, key: String) -> void:
	_captions[control] = key
	control.set("text", _word(key))


func _caption_label(key: String, size_px: int, color: Color) -> Label:
	var result = _label("", size_px, color)
	_caption(result, key)
	return result


func _refresh_file_dialog() -> void:
	file_dialog.title = _word("file_title")
	file_dialog.filters = PackedStringArray(["*.json ; " + _word("filter")])


func _refresh_title() -> void:
	title_label.text = _word("title") + str(actor.project_data.get("name", _word("untitled")))
	title_label.tooltip_text = title_label.text


func _choose_language(index: int) -> void:
	# Presentation only. Never seek, reset, reload or synthesize a button press.
	if index < 0 or index > 1 or index == _language:
		return
	_language = index
	for control in _captions:
		control.set("text", _word(_captions[control]))
	_refresh_title()
	_refresh_file_dialog()
	distance_label.text = _word("distance") % dummy_distance
	speed_label.text = _word("speed") % actor.playback_speed
	_refresh_pose()
	_refresh_status()
	queue_redraw()


func _set_status(key: String, values: Array = []) -> void:
	_status_key = key
	_status_args = values
	_refresh_status()


func _refresh_status() -> void:
	var template = _word(_status_key)
	_last_status = template if _status_args.is_empty() else template % _status_args
	if status_label != null:
		status_label.text = _last_status
		status_label.tooltip_text = _last_status


func _draw() -> void:
	draw_rect(Rect2(28,155,1064,394),Color("142027"))
	for x in range(48,1092,32):
		draw_line(Vector2(x,172),Vector2(x,544),Color(0.22,0.36,0.38,0.12),1)
	for y in range(176,548,32):
		draw_line(Vector2(28,y),Vector2(1092,y),Color(0.22,0.36,0.38,0.12),1)
	draw_line(Vector2(46,GROUND_Y),Vector2(1074,GROUND_Y),Color("41625f"),1.0)
	var font = ThemeDB.fallback_font
	draw_string(font,Vector2(48,184),_word("area"),HORIZONTAL_ALIGNMENT_LEFT,-1,12,MUTED)
	if actor == null:
		return
	_draw_forge_ellipse(actor.position + Vector2(0,5), Vector2(46,9), Color(0.0,0.0,0.0,0.25))
	var box = _dummy_rect()
	_draw_forge_ellipse(Vector2(box.get_center().x,GROUND_Y + 5), Vector2(40,9), Color(0,0,0,0.25))
	draw_set_transform(presentation_offset)
	var fill = Color("e9efe6") if dummy_flash > 0 else Color("76918d")
	draw_rect(Rect2(box.position + Vector2(19,22),Vector2(14,110)),Color("536b65"))
	draw_rect(Rect2(box.position + Vector2(-7,48),Vector2(66,18)),fill)
	draw_rect(Rect2(box.position + Vector2(5,25),Vector2(42,59)),fill)
	draw_circle(box.position + Vector2(26,12),18,fill)
	draw_circle(box.position + Vector2(26,55),11,Color("38534e"))
	draw_circle(box.position + Vector2(26,55),5,AMBER)
	if actor.show_hitboxes:
		draw_rect(box,Color(0.55,0.87,0.74,0.10),true)
		draw_rect(box,Color(0.55,0.87,0.74,0.75),false,1)
	draw_set_transform(Vector2.ZERO)
	var health_origin = box.position + Vector2(-18,-28)
	draw_rect(Rect2(health_origin,Vector2(88,5)),Color("364e4d"))
	draw_rect(Rect2(health_origin,Vector2(88 * dummy_hp / 100.0,5)),MINT)
	draw_string(font,health_origin + Vector2(0,-7),"HP %.0f  /  HIT %d" % [dummy_hp,hit_count],HORIZONTAL_ALIGNMENT_LEFT,-1,12,MINT)
	draw_string(font,Vector2(48,538),"PLAYER  ·  %0.2f×" % actor.visual_scale,HORIZONTAL_ALIGNMENT_LEFT,-1,12,MUTED)
	draw_string(font,Vector2(830,538),_word("box_count") % actor.active_hitbox_events().size(),HORIZONTAL_ALIGNMENT_LEFT,-1,12,AMBER)
	for effect in effects:
		var t = float(effect.age) / float(effect.life)
		var center: Vector2 = effect.position
		var alpha = 1.0 - t
		match str(effect.type):
			"spark":
				for i in range(9):
					var angle = float(i) / 9.0 * TAU + 0.2
					var ray = Vector2(cos(angle),sin(angle))
					draw_line(center + ray*(8+25*t), center+ray*(20+52*t), Color(1.0,0.78,0.49,alpha), 3.0*alpha+1.0, true)
			"slash":
				draw_arc(center + Vector2(-35,16),70.0 + 24*t,-1.6,0.4,24,Color(0.68,1.0,0.86,alpha),7.0*alpha+1.0,true)
			"number":
				draw_string(font,center+Vector2(8,-30-48*t),"−%.0f" % float(effect.value),HORIZONTAL_ALIGNMENT_LEFT,-1,23,Color(1.0,0.84,0.64,alpha))
			"dodge":
				for j in range(3):
					draw_line(center+Vector2(-70-j*18,30+j*13),center+Vector2(-20-j*18,30+j*13),Color(0.65,0.91,0.82,alpha),2,true)


func _draw_forge_ellipse(center: Vector2, radii: Vector2, color: Color) -> void:
	var points = PackedVector2Array()
	for i in range(32):
		var angle = float(i) / 32.0 * TAU
		points.append(center + Vector2(cos(angle),sin(angle)) * radii)
	draw_colored_polygon(points,color)


func _build_audio() -> void:
	# The headless dummy audio backend cannot consume a generator queue.
	if DisplayServer.get_name() == "headless":
		return
	var stream = AudioStreamGenerator.new()
	stream.mix_rate = 22050.0
	stream.buffer_length = 0.08
	audio_player = AudioStreamPlayer.new()
	audio_player.stream = stream
	audio_player.volume_db = -17.0
	add_child(audio_player)
	audio_player.play()
	audio_playback = audio_player.get_stream_playback()


func _exit_tree() -> void:
	if audio_player != null:
		audio_player.stop()
		audio_player.stream = null
	audio_playback = null


func _tone(frequency: float, seconds: float) -> void:
	audio_frequency = frequency
	audio_total = maxi(1, int(seconds * 22050.0))
	audio_remaining = audio_total


func _update_audio() -> void:
	if audio_playback == null:
		return
	var count = audio_playback.get_frames_available()
	for i in range(count):
		var sample = 0.0
		if audio_remaining > 0:
			var envelope = float(audio_remaining) / float(audio_total)
			sample = sin(audio_phase) * envelope * envelope
			audio_phase += TAU * (audio_frequency * (0.7 + 0.3*envelope)) / 22050.0
			audio_remaining -= 1
		audio_playback.push_frame(Vector2(sample,sample))
