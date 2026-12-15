class_name ForgeFramePlayer
extends Node2D
## Authored sprite timing and rectangular combat windows for Godot 4.3+.
## Times are milliseconds. No AnimationPlayer/AnimatedSprite owns a second clock.
## Target rectangles are global/world axis-aligned rectangles supplied by the host.

signal project_loaded(project_name: String, clip_count: int)
signal clip_changed(clip_id: String)
signal frame_changed(frame_id: String, index: int)
signal timeline_event(event: Dictionary, world_position: Vector2)
signal hit_confirmed(target_id: String, damage: float, point: Vector2, hitbox_event: Dictionary)
signal attack_started(clip_id: String)
signal attack_finished(clip_id: String)
signal attack_interrupted(clip_id: String)
signal load_failed(message: String)

@export var show_hitboxes: bool = true
@export var playback_speed: float = 1.0
@export var facing: int = 1
@export var visual_scale: float = 1.0

const MAX_JSON_BYTES = 268435456
const MAX_ASSETS = 1024
const MAX_CLIPS = 128
const MAX_FRAMES = 32768
const EVENT_TYPES = ["hitbox", "spark", "slash", "sound", "hitstop"]

var project_data: Dictionary = {}
var textures: Dictionary = {}
var current_clip: Dictionary = {}
var current_frame: Dictionary = {}
var frame_index: int = 0
var time_ms: float = 0.0
var total_ms: float = 0.0
var is_playing: bool = false
var pause_remaining_ms: float = 0.0
var last_error: String = ""
var targets: Dictionary = {}

var _frame_starts: Array = []
var _frame_indices: Dictionary = {}
var _fired_events: Dictionary = {}
var _hit_targets: Dictionary = {}
# Signal handlers run synchronously and may stop or restart even the same clip.
# Never let a stale stack frame deliver additional effects or advance a new play.
var _epoch: int = 0
var _scrubbing: bool = false


func _physics_process(delta: float) -> void:
	advance(delta * 1000.0)


func load_json_file(path: String) -> Error:
	var file = FileAccess.open(path, FileAccess.READ)
	if file == null:
		return _fail("无法打开文件：" + path)
	if file.get_length() > MAX_JSON_BYTES:
		return _fail("项目超过 256 MiB，请减少内嵌素材后重试。")
	return load_json_text(file.get_as_text())


func load_json_text(text: String) -> Error:
	if text.length() > MAX_JSON_BYTES:
		return _fail("项目超过 256 MiB。")
	var parser = JSON.new()
	if parser.parse(text) != OK:
		return _fail("JSON 解析失败，第 %d 行：%s" % [parser.get_error_line(), parser.get_error_message()])
	return load_project(parser.data)


func load_project(raw) -> Error:
	# Validation and image decoding finish before replacing the currently loaded project.
	var result = _validate_project(raw)
	if not result.error.is_empty():
		return _fail(result.error)
	var requested = _epoch + 1
	stop()
	if requested != _epoch:
		# A synchronous interruption listener has taken control. No swap.
		last_error = "打断回调已开始另一项操作；未加载新项目。"
		return ERR_BUSY
	project_data = raw.duplicate(true)
	textures = result.textures
	targets.clear()
	last_error = ""
	var desired = str(project_data.get("activeClipId", ""))
	if not select_clip(desired):
		select_clip(str(project_data.clips[0].id))
	project_loaded.emit(str(project_data.get("name", "动作项目")), project_data.clips.size())
	return OK


func _fail(message: String) -> Error:
	last_error = message
	load_failed.emit(message)
	return ERR_INVALID_DATA


func select_clip(clip_id: String) -> bool:
	for clip in project_data.get("clips", []):
		if str(clip.id) == clip_id:
			var requested = _epoch + 1
			stop()
			if requested != _epoch:
				return false
			current_clip = clip
			_scrubbing = true
			_rebuild_timing()
			time_ms = 0.0
			_apply_frame()
			if requested == _epoch:
				clip_changed.emit(clip_id)
			return true
	return false


func _rebuild_timing() -> void:
	_frame_starts.clear()
	_frame_indices.clear()
	total_ms = 0.0
	var index = 0
	for frame in current_clip.get("frames", []):
		_frame_starts.append(total_ms)
		_frame_indices[str(frame.id)] = index
		total_ms += float(frame.duration)
		index += 1


func play(clip_id: String = "") -> bool:
	if not clip_id.is_empty() and clip_id != str(current_clip.get("id", "")):
		var requested = _epoch + 1
		if not select_clip(clip_id) or requested != _epoch:
			return false
	if current_clip.is_empty():
		return false
	time_ms = 0.0
	pause_remaining_ms = 0.0
	_epoch += 1
	var run = _epoch
	_scrubbing = false
	_fired_events.clear()
	_hit_targets.clear()
	is_playing = true
	_apply_frame()
	if run != _epoch:
		return true
	attack_started.emit(str(current_clip.id))
	if run != _epoch:
		return true
	_fire_timeline_events(-1.0, 0.0)
	if run == _epoch:
		_check_hits()
	return true


func stop() -> void:
	_epoch += 1
	_scrubbing = false
	if is_playing:
		var old_id = str(current_clip.get("id", ""))
		is_playing = false
		pause_remaining_ms = 0.0
		attack_interrupted.emit(old_id)
	else:
		pause_remaining_ms = 0.0
	queue_redraw()


func seek(milliseconds: float) -> void:
	# Scrubbing is visual only: never re-damage targets or trigger audio.
	var requested = _epoch + 1
	stop()
	if requested != _epoch:
		return
	_scrubbing = true
	time_ms = clampf(milliseconds, 0.0, total_ms)
	_apply_frame()


func can_cancel() -> bool:
	if not is_playing:
		return true
	var threshold = float(current_clip.get("settings", {}).get("cancelAt", 0.72))
	return time_ms >= total_ms * clampf(threshold, 0.0, 1.0)


func advance(real_milliseconds: float) -> void:
	if not is_playing or real_milliseconds <= 0.0 or not is_finite(real_milliseconds):
		return
	var run = _epoch
	var remaining = real_milliseconds
	var iterations = 0
	while remaining > 0.0 and is_playing and iterations < 25000:
		iterations += 1
		if pause_remaining_ms > 0.0:
			var paused = minf(remaining, pause_remaining_ms)
			pause_remaining_ms -= paused
			remaining -= paused
			continue
		_check_hits()
		if run != _epoch:
			return
		if pause_remaining_ms > 0.0:
			continue
		if not is_playing:
			break
		var speed = playback_speed if is_finite(playback_speed) and playback_speed > 0 else 1.0
		var boundary = _frame_starts[frame_index] + float(current_frame.duration)
		var until_boundary = maxf(0.0, boundary - time_ms)
		var consumed = minf(remaining, until_boundary / speed)
		var before = time_ms
		# Snap to the authored boundary, avoiding floating-point gaps at noninteger speeds.
		time_ms = float(boundary) if until_boundary / speed <= remaining else time_ms + consumed * speed
		remaining -= consumed
		if time_ms >= total_ms:
			time_ms = total_ms
			is_playing = false
			pause_remaining_ms = 0.0
			_apply_frame()
			if run == _epoch:
				attack_finished.emit(str(current_clip.id))
			break
		_apply_frame()
		if run != _epoch:
			return
		_fire_timeline_events(before, time_ms)
		if run != _epoch:
			return
		_check_hits()
		if run != _epoch:
			return
	queue_redraw()


func _apply_frame() -> void:
	if current_clip.is_empty():
		current_frame = {}
		return
	var frames = current_clip.frames
	var next_index = frames.size() - 1
	for index in range(frames.size()):
		if time_ms < _frame_starts[index] + float(frames[index].duration):
			next_index = index
			break
	var changed = current_frame.is_empty() or str(current_frame.get("id", "")) != str(frames[next_index].id)
	frame_index = next_index
	current_frame = frames[frame_index]
	if changed:
		frame_changed.emit(str(current_frame.id), frame_index)
	queue_redraw()


func frame_start(frame_id: String) -> float:
	if not _frame_indices.has(frame_id):
		return -1.0
	return float(_frame_starts[_frame_indices[frame_id]])


func event_interval(event: Dictionary) -> PackedFloat64Array:
	# Vector2 stores float32 in standard Godot builds; timing must keep float64.
	var first = int(_frame_indices.get(str(event.get("frameId", "")), -1))
	if first < 0:
		return PackedFloat64Array([-1.0, -1.0])
	var last = first
	var end_id = event.get("endFrameId", null)
	if end_id != null:
		last = int(_frame_indices.get(str(end_id), first))
	if last < first:
		# Legacy raw JSON can carry a stale end on one-shot cues. A point
		# follows frameId; only hitbox / hit-trigger windows have two ends.
		if event.has("type") and event.type != "hitbox" and _event_trigger(event) == "timeline":
			last = first
		else:
			var swap = first
			first = last
			last = swap
	# endFrameId is the last INCLUDED frame.
	return PackedFloat64Array([float(_frame_starts[first]), float(_frame_starts[last]) + float(current_clip.frames[last].duration)])


func _fire_timeline_events(previous: float, now: float) -> void:
	var run = _epoch
	for event in current_clip.get("events", []):
		if event.type == "hitbox" or _event_trigger(event) != "timeline":
			continue
		var when = event_interval(event)[0]
		if when > previous and when <= now:
			_emit_event_once(event)
			if run != _epoch:
				return


func _event_trigger(event: Dictionary) -> String:
	return str(event.get("trigger", "timeline" if event.type == "hitbox" or event.type == "slash" else "hit"))


func _emit_event_once(event: Dictionary) -> void:
	var id = str(event.id)
	if _fired_events.has(id):
		return
	_fired_events[id] = true
	if event.type == "hitstop":
		pause_remaining_ms = maxf(pause_remaining_ms, maxf(0.0, float(event.get("value", 40))))
	timeline_event.emit(event, point_to_world(event.get("position", {"x": 0.8, "y": 0.5})))


func set_target_rect(target_id: String, world_rect: Rect2) -> void:
	targets[target_id] = world_rect.abs()


func remove_target(target_id: String) -> void:
	targets.erase(target_id)


func active_hitbox_events() -> Array:
	var result: Array = []
	if (not is_playing and not _scrubbing) or current_clip.is_empty() or time_ms >= total_ms:
		return result
	for event in current_clip.get("events", []):
		if event.type != "hitbox":
			continue
		var interval = event_interval(event)
		if time_ms >= interval[0] and time_ms < interval[1]:
			result.append(event)
	return result


func _check_hits() -> void:
	var run = _epoch
	if not is_playing:
		return
	for event in active_hitbox_events():
		var world_box = rect_to_world(event.get("rect", {}))
		for target_id in targets.keys():
			if _hit_targets.has(target_id) or not targets.has(target_id):
				continue
			var target_rect: Rect2 = targets[target_id]
			if not world_box.intersects(target_rect):
				continue
			_hit_targets[target_id] = true
			var settings: Dictionary = current_clip.get("settings", {})
			var overlap = world_box.intersection(target_rect)
			var contact = overlap.get_center()
			pause_remaining_ms = maxf(pause_remaining_ms, maxf(0.0, float(settings.get("hitstop", 40))))
			hit_confirmed.emit(str(target_id), float(settings.get("damage", 10)), contact, event)
			if run != _epoch:
				return
			for effect in current_clip.get("events", []):
				if effect.type == "hitbox" or _event_trigger(effect) != "hit":
					continue
				var interval = event_interval(effect)
				if time_ms >= interval[0] and time_ms < interval[1]:
					_emit_event_once(effect)
					if run != _epoch:
						return


func frame_local_rect() -> Rect2:
	if current_frame.is_empty():
		return Rect2()
	var rect: Dictionary = current_frame.rect
	var origin: Dictionary = current_frame.get("origin", {"x": 0.5, "y": 0.9})
	var offset: Dictionary = current_frame.get("offset", {"x": 0, "y": 0})
	var size = Vector2(float(rect.w), float(rect.h))
	return Rect2(Vector2(float(offset.x), float(offset.y)) - size * Vector2(float(origin.x), float(origin.y)), size)


func point_to_world(normalized: Dictionary) -> Vector2:
	var rect = frame_local_rect()
	var point = rect.position + Vector2(float(normalized.get("x", 0.5)), float(normalized.get("y", 0.5))) * rect.size
	point *= Vector2(float(1 if facing >= 0 else -1) * visual_scale, visual_scale)
	return to_global(point)


func rect_to_world(normalized: Dictionary) -> Rect2:
	var x = float(normalized.get("x", 0.0))
	var y = float(normalized.get("y", 0.0))
	var w = float(normalized.get("w", 0.0))
	var h = float(normalized.get("h", 0.0))
	var points = [point_to_world({"x": x, "y": y}), point_to_world({"x": x+w, "y": y}), point_to_world({"x": x, "y": y+h}), point_to_world({"x": x+w, "y": y+h})]
	var result = Rect2(points[0], Vector2.ZERO)
	for point in points:
		result = result.expand(point)
	return result


func _draw() -> void:
	if current_frame.is_empty():
		return
	var texture = textures.get(str(current_frame.assetId), null)
	if texture == null:
		return
	var source: Dictionary = current_frame.rect
	var source_rect = Rect2(float(source.x), float(source.y), float(source.w), float(source.h))
	var local = frame_local_rect()
	draw_set_transform(Vector2.ZERO, 0.0, Vector2(float(1 if facing >= 0 else -1) * visual_scale, visual_scale))
	draw_texture_rect_region(texture, local, source_rect)
	if show_hitboxes:
		for event in active_hitbox_events():
			var box: Dictionary = event.get("rect", {})
			var rect = Rect2(local.position + Vector2(float(box.get("x",0)), float(box.get("y",0))) * local.size, Vector2(float(box.get("w",0)), float(box.get("h",0))) * local.size)
			draw_rect(rect, Color(0.94, 0.54, 0.40, 0.13), true)
			draw_rect(rect, Color(0.94, 0.65, 0.45, 0.85), false, 1.2 / maxf(visual_scale, 0.1))
	draw_set_transform(Vector2.ZERO, 0.0, Vector2.ONE)


func make_sprite_frames() -> SpriteFrames:
	# Useful for static resource workflows. Per-frame origins still need this player.
	var result = SpriteFrames.new()
	result.remove_animation("default")
	for clip in project_data.get("clips", []):
		var name = str(clip.id)
		result.add_animation(name)
		result.set_animation_loop(name, false)
		# SpriteFrames stores relative durations with a 0.01 lower bound.
		# Scale both clock and weights, so seconds = weight / fps is unchanged.
		# Keep the old 1 FPS convention for clips whose holds are all >=10 ms.
		var fps := 1.0
		var longest_ms := 0.0
		for frame in clip.frames:
			var hold_ms := float(frame.duration)
			fps = maxf(fps, 10.0 / hold_ms)
			longest_ms = maxf(longest_ms, hold_ms)
		if not is_finite(fps) or longest_ms / 1000.0 * fps > 3.4028234e38:
			last_error = "此段时长跨度超出 SpriteFrames 精度。 / Hold range exceeds SpriteFrames precision."
			return null
		result.set_animation_speed(name, fps)
		for frame in clip.frames:
			var atlas = AtlasTexture.new()
			atlas.atlas = textures[str(frame.assetId)]
			atlas.region = Rect2(float(frame.rect.x), float(frame.rect.y), float(frame.rect.w), float(frame.rect.h))
			result.add_frame(name, atlas, float(frame.duration) / 1000.0 * fps)
	return result


func _valid_number(value, low: float, high: float) -> bool:
	return (typeof(value) == TYPE_FLOAT or typeof(value) == TYPE_INT) and is_finite(float(value)) and float(value) >= low and float(value) <= high


func _valid_point(value, low: float, high: float) -> bool:
	return value is Dictionary and _valid_number(value.get("x"), low, high) and _valid_number(value.get("y"), low, high)


func _validate_project(raw) -> Dictionary:
	var invalid = {"error": "项目格式无效。", "textures": {}}
	if not raw is Dictionary or raw.get("format") != "forgeframe.project" or raw.get("version") != 1:
		invalid.error = "请导入动刻项目（兼容 ForgeFrame v1 的 .forgeframe.json）。"
		return invalid
	if not raw.get("assets") is Dictionary or not raw.get("clips") is Array:
		return invalid
	if raw.assets.size() > MAX_ASSETS or raw.clips.is_empty() or raw.clips.size() > MAX_CLIPS:
		invalid.error = "素材或动作数量无效（最多 1024 份素材、128 个动作，至少一个动作）。"
		return invalid
	var loaded_textures: Dictionary = {}
	var total_asset_chars = 0
	for key in raw.assets:
		if not key is String or str(key).is_empty():
			return invalid
		var asset = raw.assets[key]
		if not asset is Dictionary or not asset.get("dataUrl") is String:
			return invalid
		if not _valid_number(asset.get("width"), 1, 16384) or not _valid_number(asset.get("height"), 1, 16384) or float(asset.width) != float(int(asset.width)) or float(asset.height) != float(int(asset.height)):
			invalid.error = "素材尺寸必须是 1–16384 的整数。"
			return invalid
		if float(asset.width) * float(asset.height) > 67108864.0:
			invalid.error = "单张素材超过 6400 万像素，请拆分图集。"
			return invalid
		var url: String = asset.dataUrl
		total_asset_chars += url.length()
		if url.length() > 67108864 or total_asset_chars > 209715200:
			invalid.error = "内嵌素材太大（单张最多 64 MiB、总计 200 MiB 编码文本）。"
			return invalid
		var mime = ""
		for candidate in ["image/png", "image/jpeg", "image/webp"]:
			if url.begins_with("data:" + candidate + ";base64,"):
				mime = candidate
		if mime.is_empty():
			invalid.error = "仅接受内嵌的 PNG、JPEG 或 WebP 图片；不加载外部地址。"
			return invalid
		var bytes = Marshalls.base64_to_raw(url.get_slice(",", 1))
		if bytes.is_empty():
			return invalid
		var image = Image.new()
		var error = ERR_INVALID_DATA
		match mime:
			"image/png": error = image.load_png_from_buffer(bytes)
			"image/jpeg": error = image.load_jpg_from_buffer(bytes)
			"image/webp": error = image.load_webp_from_buffer(bytes)
		if error != OK or image.get_width() != int(asset.width) or image.get_height() != int(asset.height):
			invalid.error = "图片解码失败或真实尺寸与项目记录不一致：" + str(key)
			return invalid
		loaded_textures[str(key)] = ImageTexture.create_from_image(image)
	var clip_ids: Dictionary = {}
	var frame_count = 0
	for clip in raw.clips:
		if not clip is Dictionary or not clip.get("id") is String or not clip.get("frames") is Array:
			return invalid
		if clip.id.is_empty() or clip_ids.has(clip.id) or clip.frames.is_empty() or clip.frames.size() > 4096:
			return invalid
		clip_ids[clip.id] = true
		var ids: Dictionary = {}
		var clip_duration = 0.0
		for frame in clip.frames:
			frame_count += 1
			if frame_count > MAX_FRAMES or not frame is Dictionary or not frame.get("id") is String:
				return invalid
			if frame.id.is_empty() or ids.has(frame.id) or not frame.get("assetId") is String or not loaded_textures.has(str(frame.get("assetId", ""))):
				invalid.error = "帧 ID 重复或引用了不存在的素材。"
				return invalid
			ids[frame.id] = true
			if not _valid_number(frame.get("duration"), 0, 60000) or float(frame.duration) <= 0:
				invalid.error = "每张画面时长必须大于 0 且不超过 60000 毫秒。"
				return invalid
			clip_duration += float(frame.duration)
			if clip_duration > 3600000:
				invalid.error = "单个动作时长超过一小时。"
				return invalid
			var rect = frame.get("rect", {})
			if not rect is Dictionary or not _valid_number(rect.get("x"), 0, 16384) or not _valid_number(rect.get("y"), 0, 16384) or not _valid_number(rect.get("w"), 0, 16384) or not _valid_number(rect.get("h"), 0, 16384) or float(rect.w) <= 0 or float(rect.h) <= 0:
				return invalid
			var image_asset = raw.assets[frame.assetId]
			if float(rect.x) + float(rect.w) > float(image_asset.width) + 0.001 or float(rect.y) + float(rect.h) > float(image_asset.height) + 0.001:
				invalid.error = "切片范围超出图片。"
				return invalid
			if not _valid_point(frame.get("origin", {"x": 0.5, "y": 0.9}), 0.0, 1.0) or not _valid_point(frame.get("offset", {"x": 0, "y": 0}), -100000, 100000):
				return invalid
		var events = clip.get("events", [])
		if not events is Array or events.size() > 16384:
			return invalid
		var event_ids: Dictionary = {}
		for event in events:
			if not event is Dictionary or not event.get("id") is String or event.id.is_empty() or event_ids.has(event.id) or not ids.has(str(event.get("frameId", ""))) or not EVENT_TYPES.has(str(event.get("type", ""))):
				invalid.error = "事件类型、ID 或绑定的帧无效。"
				return invalid
			event_ids[event.id] = true
			if event.get("endFrameId", null) != null and not ids.has(str(event.endFrameId)):
				return invalid
			if not ["hit", "timeline"].has(_event_trigger(event)) or not _valid_number(event.get("value", 40), 0, 5000 if event.type == "hitstop" else 100):
				return invalid
			if not _valid_point(event.get("position", {"x": 0.8, "y": 0.5}), 0, 1):
				return invalid
			if event.type == "hitbox":
				var rect = event.get("rect", {})
				if not rect is Dictionary or not _valid_number(rect.get("x"), 0, 1) or not _valid_number(rect.get("y"), 0, 1) or not _valid_number(rect.get("w"), 0.000001, 1) or not _valid_number(rect.get("h"), 0.000001, 1):
					return invalid
				if float(rect.x) + float(rect.w) > 1.000001 or float(rect.y) + float(rect.h) > 1.000001:
					return invalid
		var settings = clip.get("settings", {})
		if not settings is Dictionary:
			return invalid
		for setting in ["damage", "knockback", "hitstop", "bufferMs"]:
			var low = -10000.0 if setting == "knockback" else 0.0
			var high = 100000.0 if setting == "damage" else 10000.0 if setting == "knockback" else 5000.0
			if settings.has(setting) and not _valid_number(settings[setting], low, high):
				return invalid
		if settings.has("cancelAt") and not _valid_number(settings.cancelAt, 0, 1):
			return invalid
	return {"error": "", "textures": loaded_textures}
