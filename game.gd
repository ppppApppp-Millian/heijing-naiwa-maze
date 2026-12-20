extends Node2D

const LEVEL_DATA_PATH := "res://assets/levels/levels.json"
const STAR_TEXTURE_PATH := "res://assets/star_gold.png"
const REVEAL_SHADER_PATH := "res://maze_reveal.gdshader"
const PLAYER_SCRIPT := preload("res://player_visual.gd")
const UI_SCRIPT := preload("res://ui_layer.gd")

const VIEW_SIZE := Vector2(960.0, 960.0)
const VIEW_RADIUS_DISPLAY := 104.0
const MENU_REVEAL_RADIUS := 3000.0
const WALL_THRESHOLD := 0.82
const SAVE_VERSION := 2
const MAX_SUBSTEPS := 0.75
const STEP_DISTANCE := 36.0
const STAR_COUNT := 3

const SAVE_PATH := "user://saves.json"
const SETTINGS_PATH := "user://settings.cfg"

const ACTION_NAMES := [&"move_up", &"move_left", &"move_down", &"move_right"]

enum State {
	HOME,
	PLAYING,
	VICTORY,
}

var _state: int = State.HOME
var _levels: Array = []
var _level_textures: Array[Texture2D] = []
var _selected_level: int = 0

var _maze_rect: Rect2 = Rect2()
var _view_scale: float = 1.0
var _maze_view: TextureRect
var _maze_material: ShaderMaterial
var _player_visual: Node2D
var _ui: Control

var _base_maze_image: Image
var _composed_maze_image: Image
var _collision_image: Image
var _maze_texture: ImageTexture
var _star_image: Image
var _star_icon_normal: Image
var _star_icon_goal: Image

var _region_type: String = "rect"
var _region_rect: Rect2 = Rect2()
var _region_center: Vector2 = Vector2.ZERO
var _region_radius: float = 0.0
var _collision_radius: float = 5.5
var _move_speed: float = 170.0
var _star_size: float = 44.0
var _collect_radius: float = 30.0
var _star_positions: Array[Vector2] = [Vector2.ZERO, Vector2.ZERO, Vector2.ZERO]

var _player_px: Vector2 = Vector2.ZERO
var _moving: bool = false
var _facing: Vector2i = Vector2i(0, 1)
var _distance_px: float = 0.0
var _steps: int = 0
var _elapsed: float = 0.0
var _collected: Array[bool] = [false, false, false]
var _stars_earned: int = 0
var _step_travel: float = 0.0
var _hint_time: float = 0.0
var _hint_alpha: float = 1.0

var _play_radius_original: float = 133.0
var _reveal_radius: float = MENU_REVEAL_RADIUS
var _reveal_softness: float = 56.0
var _global_dim: float = 0.25
var _outside_brightness: float = 0.0

var _victory_clock: float = 0.0
var _restart_armed: bool = false
var _victory_overlay_shown: bool = false

var _bump_elapsed: float = 1.0
var _bump_direction: Vector2 = Vector2.ZERO

var _save_slots: Array = [null, null, null]
var _volume: float = 0.8
var _step_player: AudioStreamPlayer
var _bump_player: AudioStreamPlayer
var _star_player: AudioStreamPlayer
var _start_player: AudioStreamPlayer
var _win_player: AudioStreamPlayer


func _ready() -> void:
	process_mode = Node.PROCESS_MODE_ALWAYS
	_load_settings()
	_load_saves()
	_load_level_data()
	_setup_maze()
	_setup_player()
	_setup_audio()
	_setup_ui()
	_apply_level(_selected_level, false)
	_enter_home(false)
	_apply_volume(_volume)
	queue_redraw()


func _process(delta: float) -> void:
	if _state == State.PLAYING:
		if _ui.screen == &"playing":
			_process_playing(delta)
		elif _ui.screen == &"settings" or _ui.screen == &"save_slots":
			_bump_elapsed += delta
	elif _state == State.VICTORY:
		_process_victory(delta)

	_update_visuals(delta)


func _process_playing(delta: float) -> void:
	_elapsed += delta
	_hint_time += delta
	_hint_alpha = 1.0 - smoothstep(4.5, 6.2, _hint_time)
	_bump_elapsed += delta

	var input_vector := Vector2(
		float(Input.is_action_pressed(&"move_right")) - float(Input.is_action_pressed(&"move_left")),
		float(Input.is_action_pressed(&"move_down")) - float(Input.is_action_pressed(&"move_up"))
	)

	var moved := false
	if input_vector.length_squared() > 0.0001:
		input_vector = input_vector.normalized()
		var total_distance := _move_speed * delta
		var substeps := maxi(1, int(ceil(total_distance / MAX_SUBSTEPS)))
		var sub_step := input_vector * (total_distance / float(substeps))
		var moved_distance := 0.0
		var any_progress := false

		for _i in range(substeps):
			var before := _player_px
			var candidate := _player_px + sub_step
			if _can_stand_px(candidate):
				_player_px = candidate
				any_progress = true
			else:
				var axis_moved := false
				if absf(sub_step.x) > 0.0001:
					var candidate_x := _player_px + Vector2(sub_step.x, 0.0)
					if _can_stand_px(candidate_x):
						_player_px = candidate_x
						axis_moved = true
						any_progress = true
				if absf(sub_step.y) > 0.0001:
					var candidate_y := _player_px + Vector2(0.0, sub_step.y)
					if _can_stand_px(candidate_y):
						_player_px = candidate_y
						axis_moved = true
						any_progress = true
				if not axis_moved:
					break
			moved_distance += _player_px.distance_to(before)

		moved = any_progress
		if any_progress:
			_distance_px += moved_distance
			_steps = int(floor(_distance_px / STEP_DISTANCE))
			_step_travel += moved_distance
			if _step_travel >= 44.0:
				_step_travel = fmod(_step_travel, 44.0)
				_play_sound(_step_player)
			if absf(input_vector.x) >= absf(input_vector.y):
				_facing = Vector2i(1 if input_vector.x > 0.0 else -1, 0)
			else:
				_facing = Vector2i(0, 1 if input_vector.y > 0.0 else -1)
		elif _bump_elapsed >= 0.19:
			_bump_elapsed = 0.0
			_bump_direction = input_vector
			_player_visual.bump()
			_play_sound(_bump_player)

	_moving = moved
	_check_star_collection()


func _process_victory(delta: float) -> void:
	_victory_clock += delta
	if _victory_clock > 0.46 and not _victory_overlay_shown:
		_victory_overlay_shown = true
		_ui.screen = &"victory"

	var held_direction := _any_move_pressed()
	if _victory_clock > 0.90 and not held_direction:
		_restart_armed = true
	if _restart_armed and held_direction:
		_begin_run()


func _begin_run() -> void:
	_state = State.PLAYING
	_ui.screen = &"playing"
	_player_visual.visible = true
	_player_px = _current_start_px()
	_collected = [false, false, false]
	_stars_earned = 0
	_distance_px = 0.0
	_steps = 0
	_elapsed = 0.0
	_step_travel = 0.0
	_moving = false
	_facing = Vector2i(0, 1)
	_hint_time = 0.0
	_hint_alpha = 1.0
	_victory_clock = 0.0
	_restart_armed = false
	_victory_overlay_shown = false
	_bump_elapsed = 1.0
	_bump_direction = Vector2.ZERO
	_recompose_maze_image()
	_player_visual.reset_visual()
	_ui.run_level = _selected_level
	_ui.can_restart = false
	_ui.show_toast("")
	_play_sound(_start_player)


func _enter_home(animate: bool = true) -> void:
	_state = State.HOME
	_ui.screen = &"home"
	_player_visual.visible = false
	_moving = false
	_collected = [false, false, false]
	_stars_earned = 0
	_restart_armed = false
	_victory_overlay_shown = false
	_ui.can_restart = false
	_recompose_maze_image()
	_ui.save_slots = _save_slots.duplicate(true)
	if not animate:
		_reveal_radius = MENU_REVEAL_RADIUS
		_reveal_softness = 56.0
		_global_dim = 0.25
		_outside_brightness = 0.0


func _check_star_collection() -> void:
	for i in range(STAR_COUNT):
		if _collected[i]:
			continue
		var radius := _collect_radius * (1.12 if i == 2 else 1.0)
		if _player_px.distance_to(_star_positions[i]) > radius:
			continue
		_collected[i] = true
		_stars_earned = _collected_count()
		if i == 2:
			_trigger_victory()
			return
		_recompose_maze_image()
		_player_visual.pulse()
		_play_sound(_star_player)
		_ui.show_toast("收集到星星 · %d / 3" % _collected_count(), 1.15)


func _trigger_victory() -> void:
	_state = State.VICTORY
	_moving = false
	_stars_earned = _collected_count()
	_victory_clock = 0.0
	_restart_armed = false
	_victory_overlay_shown = false
	_recompose_maze_image()
	_player_visual.moving = false
	_player_visual.pulse()
	_play_sound(_win_player)


func _collected_count() -> int:
	var count := 0
	for value in _collected:
		if value:
			count += 1
	return count


func _current_start_px() -> Vector2:
	var start_data: Array = _levels[_selected_level].get("start", [0, 0])
	return Vector2(float(start_data[0]), float(start_data[1]))


func _any_move_pressed() -> bool:
	for action_name in ACTION_NAMES:
		if Input.is_action_pressed(action_name):
			return true
	return false


func _can_stand_px(point: Vector2) -> bool:
	if _is_blocked_point(point):
		return false
	var radius := _collision_radius
	for i in range(12):
		var angle := float(i) * TAU / 12.0
		var offset := Vector2(cos(angle), sin(angle)) * radius
		if _is_blocked_point(point + offset):
			return false
	return true


func _is_blocked_point(point: Vector2) -> bool:
	if not _point_in_region(point):
		return true
	var px := int(round(point.x))
	var py := int(round(point.y))
	if _collision_image == null:
		return true
	if px < 0 or py < 0 or px >= _collision_image.get_width() or py >= _collision_image.get_height():
		return true
	return _collision_image.get_pixel(px, py).get_luminance() < WALL_THRESHOLD


func _point_in_region(point: Vector2) -> bool:
	if _region_type == "circle":
		return point.distance_squared_to(_region_center) <= _region_radius * _region_radius
	return _region_rect.has_point(point)


func _apply_level(index: int, persist: bool = true) -> void:
	_selected_level = clampi(index, 0, maxi(0, _levels.size() - 1))
	if _levels.is_empty():
		return
	var level: Dictionary = _levels[_selected_level]

	var source_texture: Texture2D = load(str(level["image"]))
	_base_maze_image = source_texture.get_image()
	_base_maze_image.convert(Image.FORMAT_RGBA8)
	_collision_image = _base_maze_image

	var image_width := float(level.get("image_width", _base_maze_image.get_width()))
	var image_height := float(level.get("image_height", _base_maze_image.get_height()))
	var fit_scale := minf(VIEW_SIZE.x / image_width, VIEW_SIZE.y / image_height)
	var display_size := Vector2(image_width, image_height) * fit_scale
	_maze_rect = Rect2((VIEW_SIZE - display_size) * 0.5, display_size)
	_view_scale = fit_scale
	_play_radius_original = VIEW_RADIUS_DISPLAY / _view_scale

	_collision_radius = float(level.get("collision_radius", 5.5))
	_move_speed = float(level.get("speed", 170.0))
	_star_size = float(level.get("star_size", 44.0))
	_collect_radius = maxf(_star_size * 0.64, 27.0)
	_star_positions = _parse_star_positions(level)

	var region: Dictionary = level.get("region", {})
	_region_type = str(region.get("type", "rect"))
	if _region_type == "circle":
		_region_center = Vector2(float(region.get("cx", 0.0)), float(region.get("cy", 0.0)))
		_region_radius = float(region.get("radius", 0.0))
	else:
		_region_rect = Rect2(float(region.get("x", 0.0)), float(region.get("y", 0.0)), float(region.get("w", image_width)), float(region.get("h", image_height)))

	_build_star_icons()
	_player_px = _current_start_px()
	_collected = [false, false, false]
	_stars_earned = 0
	_recompose_maze_image()

	if _maze_view != null:
		_maze_view.position = _maze_rect.position
		_maze_view.size = _maze_rect.size
		_maze_material.set_shader_parameter("image_size", Vector2(image_width, image_height))
		_maze_material.set_shader_parameter("reveal_center", _player_px)
		_maze_material.set_shader_parameter("exit_center", _star_positions[2])
	if _ui != null:
		_ui.selected_level = _selected_level
		_ui.run_level = _selected_level
	if persist:
		_save_settings()


func _parse_star_positions(level: Dictionary) -> Array[Vector2]:
	var result: Array[Vector2] = [Vector2.ZERO, Vector2.ZERO, Vector2.ZERO]
	var stars: Array = level.get("stars", [])
	for i in range(mini(2, stars.size())):
		var point: Array = stars[i]
		result[i] = Vector2(float(point[0]), float(point[1]))
	var goal: Array = level.get("goal", [0, 0])
	result[2] = Vector2(float(goal[0]), float(goal[1]))
	return result


func _build_star_icons() -> void:
	if _star_image == null:
		return
	var normal_size := maxi(16, int(round(_star_size)))
	var goal_size := maxi(20, int(round(_star_size * 1.28)))
	_star_icon_normal = _star_image.duplicate()
	_star_icon_normal.resize(normal_size, normal_size, Image.INTERPOLATE_LANCZOS)
	_star_icon_goal = _star_image.duplicate()
	_star_icon_goal.resize(goal_size, goal_size, Image.INTERPOLATE_LANCZOS)


func _recompose_maze_image() -> void:
	if _base_maze_image == null:
		return
	_composed_maze_image = _base_maze_image.duplicate()
	for i in range(STAR_COUNT):
		if _collected[i]:
			continue
		var icon: Image = _star_icon_goal if i == 2 else _star_icon_normal
		if icon == null:
			continue
		var icon_size := icon.get_width()
		var top_left := Vector2i(
			int(round(_star_positions[i].x - float(icon_size) * 0.5)),
			int(round(_star_positions[i].y - float(icon_size) * 0.5))
		)
		_composed_maze_image.blend_rect(icon, Rect2i(0, 0, icon_size, icon_size), top_left)
	_maze_texture = ImageTexture.create_from_image(_composed_maze_image)
	if _maze_view != null:
		_maze_view.texture = _maze_texture


func _update_visuals(delta: float) -> void:
	var radius_target := MENU_REVEAL_RADIUS
	var dim_target := 0.25
	var softness_target := 56.0
	var radius_speed := 4.2
	var dim_speed := 4.0

	if _state == State.PLAYING:
		radius_target = _play_radius_original
		dim_target = 1.0
		softness_target = 24.0
		radius_speed = 8.8
		dim_speed = 7.0
	elif _state == State.VICTORY:
		radius_target = MENU_REVEAL_RADIUS
		dim_target = 0.42
		softness_target = 34.0
		radius_speed = 4.6
		dim_speed = 4.0

	_reveal_radius = lerpf(_reveal_radius, radius_target, 1.0 - exp(-delta * radius_speed))
	_global_dim = lerpf(_global_dim, dim_target, 1.0 - exp(-delta * dim_speed))
	_reveal_softness = lerpf(_reveal_softness, softness_target, 1.0 - exp(-delta * 6.0))
	_hint_alpha = 1.0 - smoothstep(4.5, 6.2, _hint_time)

	var world_position := _maze_px_to_world(_player_px)
	if _bump_elapsed < 0.19:
		_bump_elapsed += delta
		var bump_t := clampf(_bump_elapsed / 0.19, 0.0, 1.0)
		world_position += _bump_direction * sin(bump_t * PI) * 4.2

	_player_visual.position = world_position
	_player_visual.moving = _moving and _state == State.PLAYING and _ui.screen == &"playing"
	_player_visual.move_direction = Vector2(_facing) if _player_visual.moving else Vector2.ZERO

	var ring_alpha := 0.0
	if _state == State.PLAYING:
		ring_alpha = 1.0
	elif _state == State.VICTORY:
		var finish_t := clampf(_victory_clock / 0.70, 0.0, 1.0)
		ring_alpha = 1.0 - smoothstep(0.22, 0.86, finish_t)
		if _victory_clock < 0.22:
			ring_alpha = 1.0
	_player_visual.ring_alpha = ring_alpha
	_player_visual.celebrating = _state == State.VICTORY and _victory_clock >= 0.34

	_maze_material.set_shader_parameter("reveal_center", _player_px)
	_maze_material.set_shader_parameter("reveal_radius", _reveal_radius)
	_maze_material.set_shader_parameter("reveal_softness", _reveal_softness)
	_maze_material.set_shader_parameter("global_dim", _global_dim)
	_maze_material.set_shader_parameter("outside_brightness", _outside_brightness)

	_ui.run_level = _selected_level
	_ui.elapsed = _elapsed
	_ui.steps = _steps
	_ui.stars_collected = _collected.duplicate()
	_ui.stars_earned = _stars_earned
	_ui.hint_alpha = _hint_alpha
	_ui.can_restart = _restart_armed
	_ui.volume = _volume


func _on_ui_action(action: StringName, data = null) -> void:
	match action:
		&"start_game":
			_begin_run()
		&"open_saves":
			_enter_saves_screen()
		&"open_levels":
			_ui.screen = &"levels"
			_ui.selected_level = _selected_level
		&"back_home":
			_enter_home(true)
		&"select_level":
			_apply_level(int(data), true)
			_ui.screen = &"levels"
			_ui.selected_level = _selected_level
			_ui.show_toast("已选择第 %d 关 · %s" % [_selected_level + 1, _ui.level_titles[_selected_level]], 1.4)
		&"start_level":
			_apply_level(int(data), true)
			_begin_run()
		&"load_slot":
			_load_slot(int(data))
		&"delete_slot":
			_delete_slot(int(data))
		&"open_settings":
			if _state == State.PLAYING and _ui.screen == &"playing":
				_ui.screen = &"settings"
		&"close_settings":
			if _state == State.PLAYING and _ui.screen == &"settings":
				_ui.screen = &"playing"
		&"open_save_slots":
			_ui.save_slots = _save_slots.duplicate(true)
			_ui.screen = &"save_slots"
		&"back_to_settings":
			_ui.screen = &"settings"
		&"save_slot":
			_save_slot(int(data))
		&"restart_run", &"victory_restart":
			_begin_run()
		&"end_game", &"victory_home":
			_enter_home(true)


func _enter_saves_screen() -> void:
	_ui.save_slots = _save_slots.duplicate(true)
	_ui.screen = &"saves"


func _make_save_snapshot() -> Dictionary:
	return {
		"version": SAVE_VERSION,
		"level": _selected_level,
		"position": [_player_px.x, _player_px.y],
		"elapsed": _elapsed,
		"distance": _distance_px,
		"steps": _steps,
		"collected": [_collected[0], _collected[1], false],
		"saved_label": Time.get_datetime_string_from_system(false, true),
		"saved_at": Time.get_unix_time_from_system(),
	}


func _save_slot(index: int) -> void:
	if index < 0 or index >= _save_slots.size() or _state != State.PLAYING:
		return
	_save_slots[index] = _make_save_snapshot()
	if _write_saves():
		_ui.save_slots = _save_slots.duplicate(true)
		_ui.show_toast("已保存到存档 %02d" % (index + 1))
	else:
		_ui.show_toast("保存失败，请检查磁盘权限")


func _delete_slot(index: int) -> void:
	if index < 0 or index >= _save_slots.size():
		return
	_save_slots[index] = null
	_write_saves()
	_ui.save_slots = _save_slots.duplicate(true)
	_ui.show_toast("已删除存档 %02d" % (index + 1))


func _load_slot(index: int) -> void:
	if index < 0 or index >= _save_slots.size():
		return
	var slot = _save_slots[index]
	if not (slot is Dictionary) or int(slot.get("version", 0)) < SAVE_VERSION:
		return

	var level := clampi(int(slot.get("level", 0)), 0, maxi(0, _levels.size() - 1))
	_apply_level(level, true)

	var position_data: Array = slot.get("position", [_current_start_px().x, _current_start_px().y])
	var restored_position := Vector2(float(position_data[0]), float(position_data[1]))
	if not _can_stand_px(restored_position):
		restored_position = _current_start_px()

	var collected_data: Array = slot.get("collected", [false, false, false])
	_collected = [
		bool(collected_data[0]) if collected_data.size() > 0 else false,
		bool(collected_data[1]) if collected_data.size() > 1 else false,
		false,
	]
	_stars_earned = _collected_count()

	_state = State.PLAYING
	_ui.screen = &"playing"
	_player_visual.visible = true
	_player_px = restored_position
	_moving = false
	_facing = Vector2i(0, 1)
	_elapsed = maxf(0.0, float(slot.get("elapsed", 0.0)))
	_distance_px = maxf(0.0, float(slot.get("distance", float(slot.get("steps", 0)) * STEP_DISTANCE)))
	_steps = int(floor(_distance_px / STEP_DISTANCE))
	_step_travel = 0.0
	_hint_time = 10.0
	_hint_alpha = 0.0
	_reveal_radius = _play_radius_original
	_reveal_softness = 24.0
	_global_dim = 1.0
	_outside_brightness = 0.0
	_restart_armed = false
	_victory_overlay_shown = false
	_bump_elapsed = 1.0
	_bump_direction = Vector2.ZERO
	_recompose_maze_image()
	_player_visual.reset_visual()
	_ui.run_level = _selected_level
	_ui.show_toast("已读取存档 %02d" % (index + 1))


func _load_saves() -> void:
	_save_slots = [null, null, null]
	if not FileAccess.file_exists(SAVE_PATH):
		return
	var file := FileAccess.open(SAVE_PATH, FileAccess.READ)
	if file == null:
		return
	var parsed = JSON.parse_string(file.get_as_text())
	if parsed is Dictionary:
		var slots = parsed.get("slots", [])
		if slots is Array:
			for i in range(mini(3, slots.size())):
				if slots[i] is Dictionary and int(slots[i].get("version", 0)) >= SAVE_VERSION:
					_save_slots[i] = slots[i]


func _write_saves() -> bool:
	var file := FileAccess.open(SAVE_PATH, FileAccess.WRITE)
	if file == null:
		return false
	file.store_string(JSON.stringify({"slots": _save_slots}, "\t"))
	file.close()
	return true


func _load_settings() -> void:
	_volume = 0.8
	_selected_level = 0
	var config := ConfigFile.new()
	if config.load(SETTINGS_PATH) == OK:
		_volume = clampf(float(config.get_value("audio", "volume", 0.8)), 0.0, 1.0)
		_selected_level = clampi(int(config.get_value("game", "selected_level", 0)), 0, 4)


func _save_settings() -> void:
	var config := ConfigFile.new()
	config.set_value("audio", "volume", _volume)
	config.set_value("game", "selected_level", _selected_level)
	config.save(SETTINGS_PATH)


func _apply_volume(value: float) -> void:
	_volume = clampf(value, 0.0, 1.0)
	if _ui != null:
		_ui.volume = _volume
	if AudioServer.get_bus_index("Master") >= 0:
		AudioServer.set_bus_mute(0, _volume <= 0.001)
		AudioServer.set_bus_volume_db(0, -80.0 if _volume <= 0.001 else linear_to_db(_volume))
	_save_settings()


func _load_level_data() -> void:
	var parsed = JSON.parse_string(FileAccess.get_file_as_string(LEVEL_DATA_PATH))
	var level_array: Array = parsed.get("levels", []) if parsed is Dictionary else []
	_levels = level_array
	_level_textures.clear()
	for level in _levels:
		_level_textures.append(load(str(level["image"])))

	_star_image = load(STAR_TEXTURE_PATH).get_image()
	_star_image.convert(Image.FORMAT_RGBA8)


func _setup_maze() -> void:
	_maze_view = TextureRect.new()
	_maze_view.name = "MazeCanvas"
	_maze_view.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
	_maze_view.stretch_mode = TextureRect.STRETCH_SCALE
	_maze_view.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_maze_view.texture_filter = CanvasItem.TEXTURE_FILTER_LINEAR

	_maze_material = ShaderMaterial.new()
	_maze_material.shader = load(REVEAL_SHADER_PATH)
	_maze_material.set_shader_parameter("image_size", Vector2(1200.0, 1228.0))
	_maze_material.set_shader_parameter("reveal_center", Vector2(560.5, 65.5))
	_maze_material.set_shader_parameter("exit_center", Vector2(617.5, 1148.5))
	_maze_material.set_shader_parameter("reveal_radius", MENU_REVEAL_RADIUS)
	_maze_material.set_shader_parameter("reveal_softness", 56.0)
	_maze_material.set_shader_parameter("global_dim", 0.25)
	_maze_material.set_shader_parameter("outside_brightness", 0.0)
	_maze_material.set_shader_parameter("paper_tint", Color(0.80, 0.91, 0.93, 1.0))
	_maze_material.set_shader_parameter("darkness", Color(0.006, 0.010, 0.018, 1.0))
	_maze_material.set_shader_parameter("exit_glow", Color(1.0, 0.78, 0.24, 1.0))
	_maze_view.material = _maze_material
	_maze_view.z_index = 1
	add_child(_maze_view)


func _setup_player() -> void:
	_player_visual = PLAYER_SCRIPT.new()
	_player_visual.name = "Stickman"
	_player_visual.visible = false
	_player_visual.z_index = 3
	add_child(_player_visual)


func _setup_audio() -> void:
	_step_player = AudioStreamPlayer.new()
	_step_player.name = "StepAudio"
	_step_player.stream = _make_tone(420.0, 0.038, 0.085, -2300.0)
	add_child(_step_player)

	_bump_player = AudioStreamPlayer.new()
	_bump_player.name = "BumpAudio"
	_bump_player.stream = _make_tone(118.0, 0.085, 0.13, -240.0)
	add_child(_bump_player)

	_star_player = AudioStreamPlayer.new()
	_star_player.name = "StarAudio"
	_star_player.stream = _make_sequence([783.99, 1046.5], 0.065, 0.10)
	add_child(_star_player)

	_start_player = AudioStreamPlayer.new()
	_start_player.name = "StartAudio"
	_start_player.stream = _make_sequence([392.0, 523.25, 659.25], 0.075, 0.10)
	add_child(_start_player)

	_win_player = AudioStreamPlayer.new()
	_win_player.name = "WinAudio"
	_win_player.stream = _make_sequence([523.25, 659.25, 783.99, 1046.5, 1318.5], 0.105, 0.11)
	add_child(_win_player)


func _make_tone(freq: float, duration: float, volume: float, slide_hz_per_sec: float = 0.0) -> AudioStreamWAV:
	var rate := 22050
	var sample_count := maxi(1, int(rate * duration))
	var bytes := PackedByteArray()
	bytes.resize(sample_count * 2)
	for i in range(sample_count):
		var t := float(i) / float(rate)
		var progress := float(i) / float(sample_count)
		var attack := minf(1.0, t / 0.006)
		var decay := pow(1.0 - progress, 2.0)
		var freq_now := maxf(40.0, freq + slide_hz_per_sec * t)
		var sample_value := sin(TAU * freq_now * t) * volume * attack * decay
		bytes.encode_s16(i * 2, int(clampf(sample_value, -1.0, 1.0) * 32767.0))
	var stream := AudioStreamWAV.new()
	stream.format = AudioStreamWAV.FORMAT_16_BITS
	stream.mix_rate = rate
	stream.stereo = false
	stream.data = bytes
	return stream


func _make_sequence(freqs: Array, note_duration: float, volume: float) -> AudioStreamWAV:
	var rate := 22050
	var note_count := freqs.size()
	var note_samples := maxi(1, int(rate * note_duration))
	var total_samples := note_samples * note_count + int(rate * 0.10)
	var bytes := PackedByteArray()
	bytes.resize(total_samples * 2)
	for i in range(total_samples):
		var sample_value := 0.0
		for n in range(note_count):
			var local_index := i - n * note_samples
			if local_index < 0 or local_index >= note_samples + int(rate * 0.08):
				continue
			var t := float(local_index) / float(rate)
			var attack := minf(1.0, t / 0.006)
			var decay := exp(-t * 7.0)
			var freq := float(freqs[n])
			sample_value += (sin(TAU * freq * t) * 0.72 + sin(TAU * freq * 2.0 * t) * 0.16) * volume * attack * decay
		bytes.encode_s16(i * 2, int(clampf(sample_value, -1.0, 1.0) * 32767.0))
	var stream := AudioStreamWAV.new()
	stream.format = AudioStreamWAV.FORMAT_16_BITS
	stream.mix_rate = rate
	stream.stereo = false
	stream.data = bytes
	return stream


func _play_sound(player: AudioStreamPlayer) -> void:
	if player != null and player.stream != null:
		player.stop()
		player.pitch_scale = randf_range(0.96, 1.04)
		player.play()


func _setup_ui() -> void:
	_ui = UI_SCRIPT.new()
	_ui.name = "Interface"
	_ui.position = Vector2.ZERO
	_ui.size = VIEW_SIZE
	_ui.z_index = 10
	add_child(_ui)

	var titles: Array = []
	var taglines: Array = []
	var details: Array = []
	for level in _levels:
		titles.append(str(level.get("title", "迷宫")))
		taglines.append(str(level.get("tagline", "")))
		details.append(str(level.get("detail", "")))
	_ui.level_titles = titles
	_ui.level_taglines = taglines
	_ui.level_details = details
	_ui.level_textures = _level_textures.duplicate()
	_ui.selected_level = _selected_level
	_ui.run_level = _selected_level
	_ui.volume = _volume
	_ui.save_slots = _save_slots.duplicate(true)
	_ui.action_requested.connect(_on_ui_action)
	_ui.volume_changed.connect(_apply_volume)


func _maze_px_to_world(pixel_position: Vector2) -> Vector2:
	return _maze_rect.position + pixel_position * _view_scale


func _draw() -> void:
	var bands := 24
	var top_color := Color(0.018, 0.032, 0.056, 1.0)
	var bottom_color := Color(0.006, 0.012, 0.022, 1.0)
	for i in range(bands):
		var t := float(i) / float(bands - 1)
		draw_rect(Rect2(0.0, VIEW_SIZE.y * float(i) / float(bands), VIEW_SIZE.x, VIEW_SIZE.y / float(bands) + 1.0), top_color.lerp(bottom_color, t))
	draw_circle(Vector2(480.0, 480.0), 420.0, Color(0.10, 0.30, 0.36, 0.04))
	draw_circle(Vector2(480.0, 480.0), 280.0, Color(0.15, 0.38, 0.42, 0.035))


func debug_snapshot() -> Dictionary:
	return {
		"state": _state,
		"screen": str(_ui.screen if _ui != null else &"none"),
		"level": _selected_level,
		"title": str(_levels[_selected_level].get("title", "")) if not _levels.is_empty() else "",
		"player_px": [_player_px.x, _player_px.y],
		"moving": _moving,
		"steps": _steps,
		"elapsed": _elapsed,
		"distance_px": _distance_px,
		"reveal_radius": _reveal_radius,
		"collected": _collected.duplicate(),
		"stars_earned": _stars_earned,
		"victory_clock": _victory_clock,
		"can_restart": _restart_armed,
		"volume": _volume,
		"save_count": _save_slots.size(),
	}
