extends SceneTree

const HOME_START := Vector2(818.0, 492.0)
const HOME_SAVES := Vector2(818.0, 576.0)
const HOME_LEVELS := Vector2(818.0, 654.0)
const PAGE_BACK := Vector2(86.0, 51.0)
const GEAR := Vector2(913.0, 45.0)
const SETTINGS_SAVE := Vector2(480.0, 481.0)
const SETTINGS_RESTART := Vector2(480.0, 555.0)
const SETTINGS_END := Vector2(480.0, 629.0)
const SLOT0_SAVE := Vector2(658.0, 361.0)
const SLOTS_BACK := Vector2(256.0, 217.0)
const SLOT0_LOAD := Vector2(701.0, 269.0)
const SLOT0_DELETE := Vector2(701.0, 320.0)
const VICTORY_RESTART := Vector2(480.0, 581.0)
const VICTORY_HOME := Vector2(480.0, 650.0)
const EXPECTED_TITLES := ["迷宫4", "迷宫2", "迷宫1", "迷宫3", "原图迷宫"]

var failures: Array[String] = []
var checks: int = 0
var game: Node


func _initialize() -> void:
	_run.call_deferred()


func _check(condition: bool, label: String) -> void:
	checks += 1
	if condition:
		print("  PASS  ", label)
	else:
		failures.append(label)
		print("  FAIL  ", label)


func _settle() -> void:
	await process_frame
	await process_frame
	await create_timer(0.04).timeout


func _click(ui: Node, position: Vector2) -> void:
	var event := InputEventMouseButton.new()
	event.button_index = MOUSE_BUTTON_LEFT
	event.position = position
	event.pressed = true
	ui._gui_input(event)
	event.pressed = false
	ui._gui_input(event)


func _hold(action: StringName, hold_scaled: float, settle_scaled: float = 0.14) -> void:
	Input.action_press(action)
	await create_timer(hold_scaled).timeout
	Input.action_release(action)
	await create_timer(settle_scaled).timeout


func _teleport_to(position: Vector2) -> void:
	game._player_px = position
	await create_timer(0.10).timeout


func _run() -> void:
	print("=== Dark Maze 5-level / 3-star integration test ===")
	Engine.time_scale = 6.0
	var packed: PackedScene = load("res://main.tscn")
	game = packed.instantiate()
	root.add_child(game)
	await _settle()
	var ui: Node = game.get_node("Interface")

	# Boot and level data
	_check(game._state == game.State.HOME and str(ui.screen) == "home", "starts on the home page")
	_check(not game._player_visual.visible, "player is hidden on home page")
	_check(game._levels.size() == 5, "loads exactly five levels")
	_check(ui.level_titles == EXPECTED_TITLES, "level order is 迷宫4, 迷宫2, 迷宫1, 迷宫3, 原图迷宫")
	_check(ui.level_textures.size() == 5, "all five level thumbnails are loaded")
	_check(str(ProjectSettings.get_setting("application/config/name")) == "黑径 · WASD 迷宫", "project and title are renamed to 黑径")
	_check(ui._font_display != null and ui._font_display.get_font_name() == "STXingkai", "title uses the brush-style STXingkai display font")
	_check(ui._font_subtitle != null and ui._font_subtitle.get_font_name() == "STLiti", "blue 黑径迷宫 subtitle uses the elegant STLiti font")
	var home_image: Image = load("res://assets/home_maze.png").get_image()
	var icon_color_samples := 0
	for yy in range(12, 190, 4):
		for xx in range(1280, 1466, 4):
			var c := home_image.get_pixel(xx, yy)
			if c.g - c.r > 0.09 or c.b - c.r > 0.09:
				icon_color_samples += 1
	_check(icon_color_samples == 0, "homepage reference settings-like icon has been removed")
	_check(ui._home_art_texture != null and ui._home_art_texture.get_size() == Vector2(1485.0, 1460.0), "home uses the unchanged reference maze artwork")
	var walker_before: float = ui._walker_x
	await create_timer(0.6).timeout
	_check(ui._walker_x > walker_before + 5.0, "homepage stickman leisurely walks inside the maze corridor")

	for i in range(5):
		game._apply_level(i, false)
		await _settle()
		var level: Dictionary = game._levels[i]
		var start: Vector2 = game._current_start_px()
		var goal: Vector2 = game._star_positions[2]
		var level_ok: bool = str(level["title"]) == EXPECTED_TITLES[i]
		_check(level_ok, "level %d is %s" % [i + 1, EXPECTED_TITLES[i]])
		_check(game._can_stand_px(start), "level %d start is walkable" % (i + 1))
		_check(game._can_stand_px(goal), "level %d goal star is walkable" % (i + 1))
		_check(game._can_stand_px(game._star_positions[0]) and game._can_stand_px(game._star_positions[1]), "level %d path stars are walkable" % (i + 1))
		_check(start.distance_to(game._star_positions[0]) > game._collect_radius * 1.2, "level %d first star is not collected at spawn" % (i + 1))
		_check(game._star_positions[0].distance_to(game._star_positions[1]) > 120.0, "level %d two path stars are spaced apart" % (i + 1))
		_check(game._collected == [false, false, false], "level %d starts with zero stars" % (i + 1))
		_check(float(level.get("path_pixels", 0.0)) > 1500.0, "level %d stores a validated route length" % (i + 1))
		_check(FileAccess.file_exists(str(level["image"])), "level %d image exists" % (i + 1))

	game._apply_level(0, false)
	await _settle()

	# Home saves / levels screens
	_click(ui, HOME_SAVES)
	await _settle()
	_check(str(ui.screen) == "saves", "home 存档 button opens saves page")
	var walker_on_saves: float = ui._walker_x
	await create_timer(0.5).timeout
	_check(is_equal_approx(ui._walker_x, walker_on_saves), "walker animation pauses outside the homepage")
	_click(ui, PAGE_BACK)
	await _settle()
	_click(ui, HOME_LEVELS)
	await _settle()
	_check(str(ui.screen) == "levels", "home 关卡 button opens five-level page")
	var card_ids: Array = []
	for target in ui._click_targets:
		card_ids.append(str(target.get("id", "")))
	_check(card_ids.has("level_card_0") and card_ids.has("level_card_4"), "levels page exposes all five cards")
	_click(ui, Vector2(628.0, 689.0))
	await _settle()
	_check(game._selected_level == 4, "fifth level card selects 原图迷宫")
	_click(ui, Vector2(184.0, 323.0))
	await _settle()
	_check(game._selected_level == 0, "first level card selects 迷宫4")
	_click(ui, PAGE_BACK)
	await _settle()
	_check(str(ui.screen) == "home", "back returns from levels to home")

	# Start level 1
	_click(ui, HOME_START)
	await _settle()
	_check(game._state == game.State.PLAYING and str(ui.screen) == "playing", "开始游戏 enters full-screen gameplay")
	_check(game._player_visual.visible and game._selected_level == 0, "level 1 begins with the stickman")
	await create_timer(1.0).timeout
	_check(game._reveal_radius < 150.0, "visibility circle closes to gameplay size")

	# WASD controls and collision
	var start_pos: Vector2 = game._player_px
	await _hold(&"move_right", 0.42)
	var wall_stop: Vector2 = game._player_px
	_check(wall_stop.x > start_pos.x and wall_stop.x < 438.0, "D moves right until the first wall stops the stickman")
	await _hold(&"move_right", 0.22)
	_check(game._player_px.distance_to(wall_stop) < 0.5, "the wall fully blocks further D movement")
	var before_a: Vector2 = game._player_px
	await _hold(&"move_left", 0.14)
	var after_a: Vector2 = game._player_px
	_check(after_a.x < before_a.x - 8.0, "A moves left")
	await _hold(&"move_down", 0.24)
	var after_s: Vector2 = game._player_px
	_check(after_s.y > after_a.y + 12.0, "S moves down")
	await _hold(&"move_up", 0.24)
	var after_w: Vector2 = game._player_px
	_check(after_w.y < after_s.y - 12.0, "W moves up")
	await _hold(&"move_right", 0.18)
	_check(game._player_px.x > after_w.x + 8.0, "D moves right")

	# Settings, pause, volume, save, restart
	_click(ui, GEAR)
	await _settle()
	_check(str(ui.screen) == "settings", "white settings icon opens settings page")
	var frozen_elapsed: float = game._elapsed
	await create_timer(0.5).timeout
	_check(is_equal_approx(game._elapsed, frozen_elapsed), "settings page pauses timer and movement")
	var press := InputEventMouseButton.new()
	press.button_index = MOUSE_BUTTON_LEFT
	press.pressed = true
	press.position = Vector2(438.0, 376.0)
	ui._gui_input(press)
	var drag := InputEventMouseMotion.new()
	drag.position = Vector2(610.0, 376.0)
	ui._gui_input(drag)
	press.pressed = false
	press.position = drag.position
	ui._gui_input(press)
	_check(absf(game._volume - 0.8) < 0.03, "volume slider adjusts master volume")

	_click(ui, SETTINGS_SAVE)
	await _settle()
	_check(str(ui.screen) == "save_slots", "settings 存档 opens the three-slot chooser")
	_click(ui, SLOT0_SAVE)
	await _settle()
	_check(game._save_slots[0] is Dictionary, "slot 1 stores a version-2 snapshot")
	var saved_position := Vector2(game._save_slots[0]["position"][0], game._save_slots[0]["position"][1])
	_check(int(game._save_slots[0]["version"]) == 2, "snapshot uses the new save format")
	_click(ui, SLOTS_BACK)
	await _settle()
	_check(str(ui.screen) == "settings", "save chooser back returns to settings")
	_click(ui, SETTINGS_RESTART)
	await _settle()
	_check(game._state == game.State.PLAYING and str(ui.screen) == "playing", "重新开始 resumes gameplay")
	_check(game._player_px.distance_to(game._current_start_px()) < 0.5 and game._steps == 0 and game._elapsed < 1.0, "restart resets position, steps and timer")
	_check(game._collected == [false, false, false] and game._stars_earned == 0, "restart clears collected stars")

	# Three-star finish
	await _teleport_to(game._star_positions[0])
	_check(bool(game._collected[0]) and not bool(game._collected[1]) and game._stars_earned == 1, "touching the first star collects it and updates the counter")
	await _teleport_to(game._star_positions[1])
	_check(bool(game._collected[1]) and game._collected_count() == 2 and game._stars_earned == 2, "touching the second star collects it and updates the counter")
	await _teleport_to(game._star_positions[2])
	_check(game._state == game.State.VICTORY, "touching the gold goal star finishes the level")
	_check(game._collected == [true, true, true] and game._stars_earned == 3, "finishing after both stars awards three stars")
	await create_timer(1.2).timeout
	await _settle()
	_check(str(ui.screen) == "victory", "three-star victory settlement appears")
	_check(ui.stars_earned == 3 and ui.stars_collected == [true, true, true], "victory page shows three earned stars")
	_check(game._restart_armed, "replay is armed after keys are released")

	# Replay and validate lower star settlement
	_click(ui, VICTORY_RESTART)
	await _settle()
	_check(game._state == game.State.PLAYING and game._collected == [false, false, false], "再来一次 restarts with a clean three-star board")
	await _teleport_to(game._star_positions[1])
	await _teleport_to(game._star_positions[2])
	_check(game._state == game.State.VICTORY and game._stars_earned == 2 and game._collected == [false, true, true], "missing one path star settles at two stars")
	await create_timer(1.2).timeout
	await _settle()
	_check(ui.stars_earned == 2 and ui.stars_collected == [false, true, true], "victory page reflects the two collected stars")
	_click(ui, VICTORY_HOME)
	await _settle()
	_check(game._state == game.State.HOME and str(ui.screen) == "home", "返回首页 returns to home")

	# Load saved game from home
	_click(ui, HOME_SAVES)
	await _settle()
	_click(ui, SLOT0_LOAD)
	await _settle()
	_check(game._state == game.State.PLAYING and str(ui.screen) == "playing", "saved slot loads into full-screen gameplay")
	_check(game._selected_level == 0 and game._player_px.distance_to(saved_position) < 1.0, "load restores level and stickman position")
	_check(game._collected == [false, false, false], "load restores collected-star state")

	# End from settings and launch level 2 from its card
	_click(ui, GEAR)
	await _settle()
	_click(ui, SETTINGS_END)
	await _settle()
	_check(game._state == game.State.HOME and str(ui.screen) == "home", "结束游戏 returns to home")
	_click(ui, HOME_LEVELS)
	await _settle()
	_click(ui, Vector2(480.0, 323.0))
	await _settle()
	_check(game._selected_level == 1, "second level card selects 迷宫2")
	_click(ui, Vector2(480.0, 454.0))
	await _settle()
	_check(game._state == game.State.PLAYING and game._selected_level == 1, "开始本关 launches 迷宫2")
	_check(game._player_px.distance_to(game._current_start_px()) < 0.5, "迷宫2 places stickman at its own start")

	# End, delete test save, cleanup
	_click(ui, GEAR)
	await _settle()
	_click(ui, SETTINGS_END)
	await _settle()
	_click(ui, HOME_SAVES)
	await _settle()
	_click(ui, SLOT0_DELETE)
	await _settle()
	_check(game._save_slots[0] == null, "delete removes the saved slot")
	_click(ui, PAGE_BACK)
	await _settle()

	Engine.time_scale = 1.0
	for path in ["user://saves.json", "user://settings.cfg"]:
		if FileAccess.file_exists(path):
			DirAccess.remove_absolute(ProjectSettings.globalize_path(path))

	print("=== RESULT: %d checks, %d failures ===" % [checks, failures.size()])
	if failures.size() > 0:
		for failure in failures:
			print("FAILED: ", failure)
		quit(1)
	else:
		print("ALL TESTS PASSED")
		quit(0)
