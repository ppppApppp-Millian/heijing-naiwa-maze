extends Control

signal action_requested(action, data)
signal volume_changed(value)

const SCREEN_HOME := &"home"
const SCREEN_SAVES := &"saves"
const SCREEN_LEVELS := &"levels"
const SCREEN_PLAYING := &"playing"
const SCREEN_SETTINGS := &"settings"
const SCREEN_SAVE_SLOTS := &"save_slots"
const SCREEN_VICTORY := &"victory"

const VIEW_SIZE := Vector2(960.0, 960.0)

const BG_PANEL := Color(0.030, 0.057, 0.091, 0.96)
const BG_CARD := Color(0.042, 0.075, 0.114, 0.96)
const BG_DEEP := Color(0.018, 0.034, 0.056, 0.98)
const BORDER := Color(0.29, 0.48, 0.57, 0.32)
const BORDER_SOFT := Color(0.29, 0.48, 0.57, 0.18)
const TEXT_MAIN := Color(0.94, 0.96, 0.98, 1.0)
const TEXT_SOFT := Color(0.69, 0.78, 0.84, 1.0)
const TEXT_MUTED := Color(0.43, 0.54, 0.62, 1.0)
const GOLD := Color(0.98, 0.81, 0.44, 1.0)
const GOLD_SOFT := Color(1.0, 0.92, 0.72, 1.0)
const CYAN := Color(0.46, 0.86, 0.91, 1.0)
const GREEN := Color(0.34, 0.91, 0.67, 1.0)
const DANGER := Color(0.96, 0.42, 0.45, 1.0)
const CREAM_BG := Color(1.0, 0.941176, 0.8, 1.0)
const CREAM_PAPER := Color(0.996, 0.957, 0.839, 1.0)
const CREAM_DEEP := Color(0.965, 0.902, 0.745, 1.0)
const BROWN := Color(0.2, 0.141176, 0.0, 1.0)
const BROWN_SOFT := Color(0.42, 0.33, 0.18, 1.0)
const REF_BLUE := Color(0.141176, 0.47451, 0.74902, 1.0)
const REF_BLUE_DEEP := Color(0.075, 0.31, 0.55, 1.0)
const REF_TEAL := Color(0.592157, 0.87451, 0.870588, 1.0)
const REF_TEAL_DARK := Color(0.243137, 0.670588, 0.729412, 1.0)
const HOME_ART_RECT := Rect2(42.0, 138.0, 632.0, 621.5)
const HOME_PANEL_RECT := Rect2(28.0, 126.0, 660.0, 648.0)

var screen: StringName = SCREEN_HOME
var selected_level: int = 0
var run_level: int = 0
var elapsed: float = 0.0
var steps: int = 0
var level_titles: Array = []
var level_taglines: Array = []
var level_details: Array = []
var level_textures: Array[Texture2D] = []
var stars_collected: Array = [false, false, false]
var stars_earned: int = 0
var volume: float = 0.8
var save_slots: Array = [null, null, null]
var hint_alpha: float = 1.0
var can_restart: bool = false
var toast_text: String = ""
var toast_until_ms: int = 0

var _home_art_texture: Texture2D
var _walker_x: float = 188.0
var _walker_dir: float = 1.0
var _walker_pause: float = 0.0
var _walker_phase: float = 0.0
var _walker_stride: float = 0.0
var _font_regular: SystemFont
var _font_bold: SystemFont
var _font_display: SystemFont
var _font_subtitle: SystemFont
var _click_targets: Array[Dictionary] = []
var _slider_track: Rect2 = Rect2()
var _slider_hit: Rect2 = Rect2()
var _dragging_slider: bool = false
var _hover_key: String = ""
var _clock: float = 0.0


func _ready() -> void:
	mouse_filter = Control.MOUSE_FILTER_STOP
	size = Vector2(960.0, 960.0)

	_font_regular = SystemFont.new()
	_font_regular.font_names = PackedStringArray([
		"Microsoft YaHei UI",
		"Microsoft YaHei",
		"Noto Sans CJK SC",
		"Source Han Sans SC",
		"PingFang SC",
		"Segoe UI",
	])
	_font_regular.font_weight = 500

	_font_bold = SystemFont.new()
	_font_bold.font_names = _font_regular.font_names
	_font_bold.font_weight = 700

	_font_display = SystemFont.new()
	_font_display.font_names = PackedStringArray([
		"STXingkai",
		"华文行楷",
		"STLiti",
		"华文隶书",
		"FZShuTi",
		"方正舒体",
		"KaiTi",
		"楷体",
		"Noto Serif SC",
		"SimSun",
	])
	_font_display.font_weight = 400

	_font_subtitle = SystemFont.new()
	_font_subtitle.font_names = PackedStringArray([
		"STLiti",
		"华文隶书",
		"STXinwei",
		"华文新魏",
		"STKaiti",
		"华文楷体",
		"FZShuTi",
		"方正舒体",
		"Noto Serif SC",
		"SimSun",
	])
	_font_subtitle.font_weight = 400

	_home_art_texture = load("res://assets/home_maze.png")



func _process(delta: float) -> void:
	_clock += delta
	if screen == SCREEN_HOME:
		if _walker_pause > 0.0:
			_walker_pause = maxf(0.0, _walker_pause - delta)
			_walker_stride = move_toward(_walker_stride, 0.0, delta * 4.8)
		else:
			_walker_x += _walker_dir * 34.0 * delta
			_walker_phase += delta * 7.1
			_walker_stride = move_toward(_walker_stride, 1.0, delta * 4.8)
			if _walker_x >= 610.0:
				_walker_x = 610.0
				_walker_dir = -1.0
				_walker_pause = 1.15
			elif _walker_x <= 160.0:
				_walker_x = 160.0
				_walker_dir = 1.0
				_walker_pause = 1.15
	queue_redraw()


func show_toast(message: String, duration: float = 2.2) -> void:
	toast_text = message
	toast_until_ms = Time.get_ticks_msec() + int(duration * 1000.0)


func _gui_input(event: InputEvent) -> void:
	if event is InputEventMouseMotion:
		if _dragging_slider:
			_set_volume_from_x(event.position.x)
			accept_event()
		else:
			_update_hover(event.position)
	elif event is InputEventMouseButton:
		if event.button_index == MOUSE_BUTTON_LEFT:
			if event.pressed:
				var hit := _find_hit(event.position)
				if not hit.is_empty():
					if hit.get("slider", false):
						_dragging_slider = true
						_set_volume_from_x(event.position.x)
					else:
						_hover_key = ""
						Input.set_default_cursor_shape(Input.CURSOR_ARROW)
						action_requested.emit(hit["action"], hit["data"])
					accept_event()
			elif _dragging_slider:
				_dragging_slider = false
				_update_hover(event.position)
				accept_event()


func _notification(what: int) -> void:
	if what == NOTIFICATION_MOUSE_EXIT and not _dragging_slider:
		_hover_key = ""
		Input.set_default_cursor_shape(Input.CURSOR_ARROW)


func _update_hover(position: Vector2) -> void:
	var hit := _find_hit(position)
	var new_key := ""
	if not hit.is_empty():
		new_key = _target_key(hit)
	if new_key != _hover_key:
		_hover_key = new_key
		Input.set_default_cursor_shape(Input.CURSOR_POINTING_HAND if not _hover_key.is_empty() else Input.CURSOR_ARROW)
		queue_redraw()


func _find_hit(position: Vector2) -> Dictionary:
	for i in range(_click_targets.size() - 1, -1, -1):
		var target: Dictionary = _click_targets[i]
		if not target.get("enabled", true):
			continue
		var rect: Rect2 = target.get("rect", Rect2())
		if rect.has_point(position):
			return target
	return {}


func _target_key(target: Dictionary) -> String:
	var explicit_id := str(target.get("id", ""))
	if not explicit_id.is_empty():
		return explicit_id
	return "%s:%s" % [str(target.get("action", "")), str(target.get("data", ""))]


func _register(rect: Rect2, action: StringName, data = null, enabled: bool = true, slider: bool = false, explicit_id: String = "") -> void:
	_click_targets.append({
		"rect": rect,
		"action": action,
		"data": data,
		"enabled": enabled,
		"slider": slider,
		"id": explicit_id,
	})


func _set_volume_from_x(x: float) -> void:
	if _slider_track.size.x <= 0.0:
		return
	var value := clampf((x - _slider_track.position.x) / _slider_track.size.x, 0.0, 1.0)
	volume = snappedf(value, 0.01)
	volume_changed.emit(volume)
	queue_redraw()


func _draw() -> void:
	_click_targets.clear()
	_slider_track = Rect2()
	_slider_hit = Rect2()

	match screen:
		SCREEN_HOME:
			_draw_home()
		SCREEN_SAVES:
			_draw_saves_screen()
		SCREEN_LEVELS:
			_draw_levels_screen()
		SCREEN_PLAYING:
			_draw_playing_hud(true, true)
		SCREEN_SETTINGS:
			_draw_playing_hud(false, false)
			_draw_settings_modal()
		SCREEN_SAVE_SLOTS:
			_draw_playing_hud(false, false)
			_draw_save_slots_modal()
		SCREEN_VICTORY:
			_draw_playing_hud(false, false)
			_draw_victory_modal()

	if Time.get_ticks_msec() < toast_until_ms:
		_draw_toast()


func _draw_toast() -> void:
	if toast_text.is_empty():
		return
	var width := clampf(_font_bold.get_string_size(toast_text, HORIZONTAL_ALIGNMENT_LEFT, -1, 14).x + 72.0, 240.0, 560.0)
	var rect := Rect2((VIEW_SIZE.x - width) * 0.5, 858.0, width, 48.0)
	_panel(Rect2(rect.position + Vector2(0.0, 4.0), rect.size), Color(0.0, 0.0, 0.0, 0.18), Color.TRANSPARENT, 24, 0)
	if _uses_cream_theme():
		_panel(rect, REF_BLUE, REF_BLUE_DEEP, 24, 1)
		draw_circle(rect.position + Vector2(26.0, 24.0), 4.0, REF_TEAL)
		_text(rect.position + Vector2(42.0, 30.0), toast_text, 14, CREAM_PAPER, true)
	else:
		_panel(rect, Color(0.035, 0.095, 0.090, 0.97), Color(GREEN.r, GREEN.g, GREEN.b, 0.55), 24, 1)
		draw_circle(rect.position + Vector2(26.0, 24.0), 4.0, GREEN)
		_text(rect.position + Vector2(42.0, 30.0), toast_text, 14, TEXT_MAIN, true)


func _draw_home() -> void:
	_draw_paper_background(false)

	var titles: Array = level_titles
	if titles.is_empty():
		return

	# Brand header.
	_panel(Rect2(46.0, 34.0, 50.0, 50.0), REF_BLUE, REF_BLUE_DEEP, 15, 1)
	_draw_maze_mark(Vector2(57.0, 45.0), 28.0, CREAM_PAPER, Color(CREAM_PAPER.r, CREAM_PAPER.g, CREAM_PAPER.b, 0.42))
	_display_text(Vector2(110.0, 69.0), "黑径", 44, BROWN)
	_subtitle_text(Vector2(114.0, 92.0), "黑 径 迷 宫", 18, REF_BLUE_DEEP)
	draw_line(Vector2(215.0, 80.0), Vector2(215.0, 94.0), Color(REF_BLUE_DEEP.r, REF_BLUE_DEEP.g, REF_BLUE_DEEP.b, 0.32), 1.0, true)
	_text(Vector2(226.0, 91.0), "W A S D", 10, REF_BLUE_DEEP, true)

	# Current level badge.
	_panel(Rect2(688.0, 34.0, 244.0, 54.0), Color(CREAM_PAPER.r, CREAM_PAPER.g, CREAM_PAPER.b, 0.90), Color(BROWN.r, BROWN.g, BROWN.b, 0.32), 17, 1)
	draw_circle(Vector2(711.0, 61.0), 5.0, REF_TEAL_DARK)
	draw_circle(Vector2(711.0, 61.0), 9.0, Color(REF_TEAL_DARK.r, REF_TEAL_DARK.g, REF_TEAL_DARK.b, 0.18))
	_text(Vector2(730.0, 55.0), "当前关卡", 9, BROWN_SOFT, true)
	_text(Vector2(730.0, 75.0), "第 %d 关 · %s" % [selected_level + 1, str(titles[selected_level])], 14, BROWN, true)

	# Framed reference maze: the artwork itself is drawn unchanged.
	_panel(Rect2(HOME_PANEL_RECT.position + Vector2(0.0, 8.0), HOME_PANEL_RECT.size), Color(BROWN.r, BROWN.g, BROWN.b, 0.16), Color.TRANSPARENT, 27, 0)
	_panel(HOME_PANEL_RECT, CREAM_PAPER, Color(BROWN.r, BROWN.g, BROWN.b, 0.44), 25, 2)
	_draw_home_art(HOME_ART_RECT)
	_draw_home_walker(HOME_ART_RECT)

	# Rules strip under the illustration.
	var rule_rect := Rect2(28.0, 794.0, 660.0, 134.0)
	_panel(rule_rect, Color(CREAM_PAPER.r, CREAM_PAPER.g, CREAM_PAPER.b, 0.97), Color(BROWN.r, BROWN.g, BROWN.b, 0.30), 22, 1)
	_panel(Rect2(50.0, 816.0, 42.0, 23.0), Color(REF_BLUE.r, REF_BLUE.g, REF_BLUE.b, 0.12), Color(REF_BLUE.r, REF_BLUE.g, REF_BLUE.b, 0.32), 8, 1)
	_text_centered(Rect2(50.0, 816.0, 42.0, 23.0), 832.0, "规则", 10, REF_BLUE_DEEP, true)
	_text(Vector2(104.0, 833.0), "沿必经之路收集两颗星星，再碰到终点金星。", 13, BROWN, true)
	_text(Vector2(54.0, 862.0), "每关共 3 颗星，通关时会按实际收集数量进行 1～3 星结算。", 11, BROWN_SOFT, false)
	_text(Vector2(54.0, 888.0), "金色圆环就是可见范围，圆环之外保持全黑。", 11, BROWN_SOFT, false)

	draw_line(Vector2(502.0, 816.0), Vector2(502.0, 906.0), Color(BROWN.r, BROWN.g, BROWN.b, 0.18), 1.0, true)
	for i in range(3):
		_draw_star_shape(Vector2(548.0 + float(i) * 34.0, 846.0), 13.0, Color(0.95, 0.66, 0.17, 1.0), BROWN, 1.8, false)
	_text_centered(Rect2(514.0, 870.0, 142.0, 24.0), 889.0, "每关 3 星目标", 11, BROWN, true)

	# Right hero column.
	_panel(Rect2(704.0, 138.0, 198.0, 28.0), Color(REF_BLUE.r, REF_BLUE.g, REF_BLUE.b, 0.10), Color(REF_BLUE.r, REF_BLUE.g, REF_BLUE.b, 0.28), 14, 1)
	_text_centered(Rect2(704.0, 138.0, 198.0, 28.0), 157.0, "五重迷宫 · 寻星之旅", 11, REF_BLUE_DEEP, true)
	_display_text(Vector2(696.0, 258.0), "黑 径", 86, BROWN)
	_subtitle_text(Vector2(706.0, 296.0), "黑 径 迷 宫", 27, REF_BLUE_DEEP)
	_text(Vector2(708.0, 314.0), "D A R K   M A Z E   ·   W A S D", 8, Color(REF_TEAL_DARK.r, REF_TEAL_DARK.g, REF_TEAL_DARK.b, 0.88), true)
	_text(Vector2(708.0, 336.0), "圆环之外是完全的黑暗，", 14, BROWN_SOFT, false)
	_text(Vector2(708.0, 358.0), "收集星星，找到出口。", 14, BROWN_SOFT, false)

	_panel(Rect2(704.0, 374.0, 228.0, 68.0), Color(REF_TEAL.r, REF_TEAL.g, REF_TEAL.b, 0.36), Color(REF_TEAL_DARK.r, REF_TEAL_DARK.g, REF_TEAL_DARK.b, 0.42), 16, 1)
	for i in range(3):
		_draw_star_shape(Vector2(730.0 + float(i) * 23.0, 398.0), 8.5, Color(0.95, 0.66, 0.17, 1.0), BROWN, 1.3, false)
	_text(Vector2(798.0, 401.0), "每关 3 颗星", 13, BROWN, true)
	_text(Vector2(798.0, 421.0), "沿途 2 颗 + 终点 1 颗", 9, BROWN_SOFT, false)

	_button(Rect2(704.0, 456.0, 228.0, 72.0), "开始游戏", &"start_game", null, "primary", true, "play", "home_start")
	_button(Rect2(704.0, 544.0, 228.0, 64.0), "存档", &"open_saves", null, "secondary", true, "save", "home_saves")
	_button(Rect2(704.0, 622.0, 228.0, 64.0), "关卡", &"open_levels", null, "secondary", true, "levels", "home_levels")

	# Static WASD reminder card.
	_panel(Rect2(704.0, 706.0, 228.0, 94.0), Color(CREAM_DEEP.r, CREAM_DEEP.g, CREAM_DEEP.b, 0.78), Color(BROWN.r, BROWN.g, BROWN.b, 0.24), 17, 1)
	_text(Vector2(722.0, 732.0), "游戏内只使用", 10, BROWN_SOFT, true)
	for i in range(4):
		var key_rect := Rect2(720.0 + float(i) * 46.0, 744.0, 36.0, 28.0)
		_panel(key_rect, CREAM_PAPER, Color(BROWN.r, BROWN.g, BROWN.b, 0.34), 8, 1)
		_text_centered(key_rect, 763.0, ["W", "A", "S", "D"][i], 13, BROWN, true)
	_text(Vector2(722.0, 790.0), "圆环随行 · 圈外全黑", 9, BROWN_SOFT, false)

	_text_centered(Rect2(0.0, 934.0, 960.0, 22.0), 949.0, "REFERENCE MAZE  ·  传播组作业  ·  5 LEVELS / 15 STARS", 9, Color(BROWN.r, BROWN.g, BROWN.b, 0.62), true)


func _draw_saves_screen() -> void:
	_draw_page_backdrop()
	_compact_button(Rect2(42.0, 42.0, 112.0, 44.0), "返回", &"back_home", null, "back", "saves_back")
	_display_text_centered(Rect2(0.0, 80.0, 960.0, 68.0), 140.0, "存档", 54, BROWN)
	_text_centered(Rect2(0.0, 150.0, 960.0, 28.0), 171.0, "选择一份记录，继续未完成的寻星之旅", 14, BROWN_SOFT, false)

	for i in range(3):
		_draw_home_save_card(i, 218.0 + float(i) * 158.0)

	_text_centered(Rect2(0.0, 886.0, 960.0, 24.0), 903.0, "最多保留 3 份本地存档 · 每关有 3 颗星等待收集", 11, Color(BROWN.r, BROWN.g, BROWN.b, 0.68), false)


func _draw_home_save_card(index: int, y: float) -> void:
	var card := Rect2(158.0, y, 644.0, 140.0)
	var slot = save_slots[index]
	var occupied: bool = slot is Dictionary
	_panel(Rect2(card.position + Vector2(0.0, 7.0), card.size), Color(BROWN.r, BROWN.g, BROWN.b, 0.14), Color.TRANSPARENT, 22, 0)
	_panel(card, CREAM_PAPER if occupied else Color(0.992, 0.95, 0.84, 0.84), Color(BROWN.r, BROWN.g, BROWN.b, 0.34) if occupied else Color(BROWN.r, BROWN.g, BROWN.b, 0.20), 20, 1)

	_panel(Rect2(card.position.x + 22.0, y + 38.0, 64.0, 64.0), Color(REF_TEAL.r, REF_TEAL.g, REF_TEAL.b, 0.38), Color(REF_BLUE.r, REF_BLUE.g, REF_BLUE.b, 0.34), 17, 1)
	_text_centered(Rect2(card.position.x + 22.0, y + 38.0, 64.0, 64.0), y + 80.0, "%02d" % (index + 1), 24, BROWN, true)

	if occupied:
		var titles: Array = level_titles
		var level: int = clampi(int(slot.get("level", 0)), 0, maxi(0, titles.size() - 1))
		var slot_elapsed: float = float(slot.get("elapsed", 0.0))
		var slot_steps: int = int(slot.get("steps", 0))
		var collected: Array = slot.get("collected", [])
		var star_total := 0
		for value in collected:
			if bool(value):
				star_total += 1
		var saved_label: String = str(slot.get("saved_label", "未知时间"))
		_text(Vector2(card.position.x + 108.0, y + 47.0), "第 %d 关 · %s" % [level + 1, str(titles[level])], 19, BROWN, true)
		_text(Vector2(card.position.x + 108.0, y + 76.0), "用时 %s   ·   步数 %d   ·   星星 %d / 3" % [_format_time(slot_elapsed), slot_steps, star_total], 13, BROWN_SOFT, false)
		_text(Vector2(card.position.x + 108.0, y + 102.0), "保存于 %s" % saved_label, 10, Color(BROWN.r, BROWN.g, BROWN.b, 0.64), false)
		_button(Rect2(card.end.x - 176.0, y + 28.0, 150.0, 46.0), "继续探索", &"load_slot", index, "primary", true, "play", "load_slot_%d" % index)
		_button(Rect2(card.end.x - 176.0, y + 84.0, 150.0, 36.0), "删除", &"delete_slot", index, "danger", true, "trash", "delete_slot_%d" % index)
	else:
		_text(Vector2(card.position.x + 108.0, y + 58.0), "空存档位", 19, Color(BROWN.r, BROWN.g, BROWN.b, 0.58), true)
		_text(Vector2(card.position.x + 108.0, y + 88.0), "进入迷宫后，点击右上角设置即可保存当前进度", 12, Color(BROWN.r, BROWN.g, BROWN.b, 0.68), false)


func _draw_levels_screen() -> void:
	_draw_page_backdrop()
	_compact_button(Rect2(34.0, 30.0, 104.0, 42.0), "返回", &"back_home", null, "back", "levels_back")
	_display_text_centered(Rect2(0.0, 48.0, 960.0, 64.0), 98.0, "关卡", 54, BROWN)
	_text_centered(Rect2(0.0, 102.0, 960.0, 26.0), 126.0, "五座迷宫依次展开 · 每关沿必经之路藏有两颗星星，终点还有一颗金星", 13, BROWN_SOFT, false)

	var count := level_titles.size()
	if count == 0:
		return
	var titles: Array = level_titles
	var taglines: Array = level_taglines
	var details: Array = level_details
	for i in range(count):
		var row_index := floori(float(i) / 3.0)
		var col_index := i % 3
		var count_in_row := mini(3, count - row_index * 3)
		var card_width := 278.0
		var gap := 18.0
		var row_width := float(count_in_row) * card_width + float(count_in_row - 1) * gap
		var start_x := (960.0 - row_width) * 0.5
		var rect := Rect2(start_x + float(col_index) * (card_width + gap), 148.0 + float(row_index) * 366.0, card_width, 350.0)
		_draw_level_card(i, rect, str(titles[i]), str(taglines[i]), str(details[i]))

	_text_centered(Rect2(0.0, 886.0, 960.0, 24.0), 905.0, "所有关卡仅用 W A S D 移动 · 通关时按收集到的星星进行结算", 11, Color(BROWN.r, BROWN.g, BROWN.b, 0.68), false)


func _draw_level_card(index: int, rect: Rect2, title: String, tagline: String, detail: String) -> void:
	var is_selected := index == selected_level
	var card_key := "level_card_%d" % index
	var is_hovered := _hover_key == card_key
	_register(rect, &"select_level", index, true, false, card_key)

	_panel(Rect2(rect.position + Vector2(0.0, 8.0), rect.size), Color(BROWN.r, BROWN.g, BROWN.b, 0.15), Color.TRANSPARENT, 22, 0)
	var card_fill := Color(0.996, 0.96, 0.85, 0.99) if is_selected or is_hovered else Color(0.982, 0.936, 0.82, 0.96)
	var card_border := REF_BLUE if is_selected else (REF_TEAL_DARK if is_hovered else Color(BROWN.r, BROWN.g, BROWN.b, 0.34))
	_panel(rect, card_fill, card_border, 22, 3 if is_selected else 1)

	_text(Vector2(rect.position.x + 18.0, rect.position.y + 27.0), "LEVEL %02d" % (index + 1), 10, REF_BLUE_DEEP if is_selected else Color(BROWN.r, BROWN.g, BROWN.b, 0.60), true)
	_text_right(Vector2(rect.end.x - 18.0, rect.position.y + 27.0), "第 %d 关" % (index + 1), 11, BROWN_SOFT, true)

	var thumb_rect := Rect2(rect.position.x + 16.0, rect.position.y + 40.0, rect.size.x - 32.0, 118.0)
	_panel(thumb_rect, Color(1.0, 0.945, 0.82, 1.0), Color(REF_BLUE.r, REF_BLUE.g, REF_BLUE.b, 0.34) if is_selected else Color(BROWN.r, BROWN.g, BROWN.b, 0.22), 14, 1)
	if index >= 0 and index < level_textures.size():
		_draw_texture_contained(level_textures[index], thumb_rect.grow(-5.0), Color(1.0, 1.0, 1.0, 1.0))
	else:
		_draw_maze_mark(thumb_rect.position + Vector2(84.0, 34.0), 50.0, REF_BLUE, Color(REF_BLUE.r, REF_BLUE.g, REF_BLUE.b, 0.34))
	if is_selected:
		_panel(Rect2(thumb_rect.position + Vector2(10.0, 10.0), Vector2(66.0, 24.0)), Color(REF_TEAL.r, REF_TEAL.g, REF_TEAL.b, 0.94), Color(REF_BLUE.r, REF_BLUE.g, REF_BLUE.b, 0.55), 12, 1)
		draw_circle(thumb_rect.position + Vector2(24.0, 22.0), 3.0, REF_BLUE_DEEP)
		_text(Vector2(thumb_rect.position.x + 34.0, thumb_rect.position.y + 26.0), "已选择", 9, BROWN, true)

	_text_centered(Rect2(rect.position.x, rect.position.y + 168.0, rect.size.x, 30.0), rect.position.y + 194.0, title, 22, BROWN, true)
	_text_centered(Rect2(rect.position.x, rect.position.y + 199.0, rect.size.x, 22.0), rect.position.y + 215.0, tagline, 12, BROWN_SOFT, false)
	_text_centered(Rect2(rect.position.x, rect.position.y + 218.0, rect.size.x, 20.0), rect.position.y + 234.0, detail, 9, Color(BROWN.r, BROWN.g, BROWN.b, 0.66), false)

	for star_index in range(3):
		var star_center := Vector2(rect.position.x + rect.size.x * 0.5 + float(star_index - 1) * 24.0, rect.position.y + 256.0)
		_draw_star_shape(star_center, 8.0, Color(0.95, 0.66, 0.17, 1.0), BROWN, 1.2, false)

	_button(Rect2(rect.position.x + 18.0, rect.position.y + 282.0, rect.size.x - 36.0, 48.0), "开始本关", &"start_level", index, "primary" if is_selected else "secondary", true, "play", "start_level_%d" % index)


func _draw_playing_hud(show_hint: bool, allow_settings: bool) -> void:
	var status_rect := Rect2(22.0, 20.0, 430.0, 48.0)
	_panel(Rect2(status_rect.position + Vector2(0.0, 4.0), status_rect.size), Color(0.0, 0.0, 0.0, 0.22), Color.TRANSPARENT, 18, 0)
	_panel(status_rect, Color(0.014, 0.027, 0.045, 0.84), Color(1.0, 1.0, 1.0, 0.18), 18, 1)
	_draw_icon("clock", Vector2(44.0, 44.0), 15.0, Color(0.88, 0.94, 0.97, 0.86))
	_text(Vector2(60.0, 50.0), _format_time(elapsed), 17, TEXT_MAIN, true)
	draw_line(Vector2(160.0, 34.0), Vector2(160.0, 54.0), Color(1.0, 1.0, 1.0, 0.16), 1.0, true)
	_text(Vector2(174.0, 49.0), "步数 %03d" % steps, 13, TEXT_SOFT, true)
	draw_line(Vector2(266.0, 34.0), Vector2(266.0, 54.0), Color(1.0, 1.0, 1.0, 0.16), 1.0, true)

	for i in range(3):
		var got_star := i < stars_collected.size() and bool(stars_collected[i])
		var center := Vector2(292.0 + float(i) * 25.0, 44.0)
		if got_star:
			_draw_star_shape(center, 8.8, GOLD, Color(0.36, 0.22, 0.05, 1.0), 1.3, true)
		else:
			_draw_star_shape(center, 8.0, Color(0.10, 0.15, 0.20, 0.95), Color(0.34, 0.48, 0.56, 0.72), 1.3, false)
	_text(Vector2(368.0, 49.0), "%d / 3" % stars_earned, 12, GOLD if stars_earned > 0 else TEXT_SOFT, true)

	if allow_settings:
		_icon_button(Rect2(884.0, 16.0, 58.0, 58.0), "gear", &"open_settings", null, "playing_settings", Color(1.0, 1.0, 1.0, 0.98), 30.0)

	if show_hint and hint_alpha > 0.01:
		var hint_rect := Rect2(360.0, 892.0, 240.0, 46.0)
		_panel(hint_rect, Color(0.014, 0.027, 0.045, 0.74 * hint_alpha), Color(1.0, 1.0, 1.0, 0.14 * hint_alpha), 23, 1)
		_text_centered(hint_rect, 921.0, "W   A   S   D   移动", 13, Color(TEXT_MAIN.r, TEXT_MAIN.g, TEXT_MAIN.b, hint_alpha), true)


func _draw_settings_modal() -> void:
	draw_rect(Rect2(0.0, 0.0, 960.0, 960.0), Color(0.005, 0.011, 0.020, 0.66))
	var card := Rect2(200.0, 162.0, 560.0, 642.0)
	_panel(Rect2(card.position + Vector2(0.0, 12.0), card.size), Color(0.0, 0.0, 0.0, 0.34), Color.TRANSPARENT, 28, 0)
	_panel(card, Color(0.026, 0.050, 0.080, 0.985), Color(GOLD.r, GOLD.g, GOLD.b, 0.32), 26, 1)

	_text_centered(Rect2(card.position.x, 184.0, card.size.x, 48.0), 224.0, "设置", 36, GOLD_SOFT, true)
	_text_centered(Rect2(card.position.x, 234.0, card.size.x, 24.0), 252.0, "游戏已暂停 · 关闭后继续计时", 13, CYAN, false)
	_icon_button(Rect2(686.0, 184.0, 44.0, 44.0), "close", &"close_settings", null, "settings_close", TEXT_SOFT, 20.0)

	var volume_panel := Rect2(244.0, 286.0, 472.0, 144.0)
	_panel(volume_panel, BG_DEEP, BORDER_SOFT, 18, 1)
	_text(Vector2(266.0, 318.0), "声音", 15, TEXT_MAIN, true)
	_text_right(Vector2(694.0, 318.0), "%d%%" % int(round(volume * 100.0)), 16, GOLD, true)
	_draw_volume_slider(Vector2(304.0, 371.0), 382.0, volume)
	_text(Vector2(266.0, 410.0), "拖动滑块调节游戏主音量", 11, TEXT_MUTED, false)

	_button(Rect2(296.0, 452.0, 368.0, 58.0), "存档", &"open_save_slots", null, "primary", true, "save", "settings_save")
	_button(Rect2(296.0, 526.0, 368.0, 58.0), "重新开始", &"restart_run", null, "secondary", true, "restart", "settings_restart")
	_button(Rect2(296.0, 600.0, 368.0, 58.0), "结束游戏", &"end_game", null, "danger", true, "exit", "settings_end")
	_text_centered(Rect2(card.position.x, 702.0, card.size.x, 24.0), 720.0, "WASD 移动 · 设置打开时迷宫保持静止", 11, TEXT_MUTED, false)


func _draw_volume_slider(origin: Vector2, width: float, value: float) -> void:
	var track := Rect2(origin.x, origin.y, width, 10.0)
	_slider_track = track
	_slider_hit = track.grow_individual(12.0, 22.0, 12.0, 22.0)
	_register(_slider_hit, &"volume_slider", null, true, true, "volume_slider")

	draw_circle(origin + Vector2(-18.0, 5.0), 3.5, TEXT_SOFT)
	draw_arc(origin + Vector2(-18.0, 5.0), 8.0, -0.72, 0.72, 16, TEXT_SOFT, 2.0, true)
	draw_arc(origin + Vector2(-18.0, 5.0), 13.0, -0.62, 0.62, 16, Color(TEXT_SOFT.r, TEXT_SOFT.g, TEXT_SOFT.b, 0.55), 1.8, true)

	_panel(track, Color(0.14, 0.22, 0.29, 0.92), Color.TRANSPARENT, 5, 0)
	var filled_width := maxf(5.0, track.size.x * clampf(value, 0.0, 1.0))
	_panel(Rect2(track.position, Vector2(filled_width, track.size.y)), GOLD, Color.TRANSPARENT, 5, 0)
	for i in range(5):
		var tick_x := track.position.x + track.size.x * float(i) / 4.0
		draw_line(Vector2(tick_x, track.end.y + 12.0), Vector2(tick_x, track.end.y + 16.0), Color(TEXT_MUTED.r, TEXT_MUTED.g, TEXT_MUTED.b, 0.54), 1.0, true)

	var knob_center := Vector2(track.position.x + track.size.x * clampf(value, 0.0, 1.0), track.position.y + track.size.y * 0.5)
	var is_active := _hover_key == "volume_slider" or _dragging_slider
	draw_circle(knob_center, 14.0 if is_active else 12.0, Color(GOLD.r, GOLD.g, GOLD.b, 0.16))
	draw_circle(knob_center, 8.0 if is_active else 7.0, Color(1.0, 0.93, 0.75, 1.0))
	draw_circle(knob_center, 3.0 if is_active else 2.6, Color(0.22, 0.19, 0.12, 1.0))


func _draw_save_slots_modal() -> void:
	draw_rect(Rect2(0.0, 0.0, 960.0, 960.0), Color(0.005, 0.011, 0.020, 0.66))
	var card := Rect2(176.0, 168.0, 608.0, 632.0)
	_panel(Rect2(card.position + Vector2(0.0, 12.0), card.size), Color(0.0, 0.0, 0.0, 0.34), Color.TRANSPARENT, 28, 0)
	_panel(card, Color(0.026, 0.050, 0.080, 0.985), Color(GOLD.r, GOLD.g, GOLD.b, 0.32), 26, 1)

	_compact_button(Rect2(204.0, 196.0, 104.0, 42.0), "返回", &"back_to_settings", null, "back", "slots_back")
	_text_centered(Rect2(card.position.x, 190.0, card.size.x, 48.0), 228.0, "存档", 34, GOLD_SOFT, true)
	_text_centered(Rect2(card.position.x, 236.0, card.size.x, 24.0), 255.0, "选择存档位保存当前进度，已有记录会被覆盖", 12, TEXT_SOFT, false)

	for i in range(3):
		_draw_game_save_row(i, 294.0 + float(i) * 150.0)


func _draw_game_save_row(index: int, y: float) -> void:
	var row := Rect2(208.0, y, 544.0, 134.0)
	var slot = save_slots[index]
	var occupied: bool = slot is Dictionary
	_panel(row, BG_DEEP if occupied else Color(0.030, 0.052, 0.082, 0.90), BORDER if occupied else BORDER_SOFT, 18, 1)

	_panel(Rect2(row.position.x + 20.0, y + 35.0, 64.0, 64.0), Color(GOLD.r, GOLD.g, GOLD.b, 0.10), Color(GOLD.r, GOLD.g, GOLD.b, 0.28), 17, 1)
	_text_centered(Rect2(row.position.x + 20.0, y + 35.0, 64.0, 64.0), y + 77.0, "%02d" % (index + 1), 24, GOLD_SOFT, true)

	if occupied:
		var titles: Array = level_titles
		var level: int = clampi(int(slot.get("level", 0)), 0, maxi(0, titles.size() - 1))
		var slot_elapsed: float = float(slot.get("elapsed", 0.0))
		var slot_steps: int = int(slot.get("steps", 0))
		var collected: Array = slot.get("collected", [])
		var star_total := 0
		for value in collected:
			if bool(value):
				star_total += 1
		_text(Vector2(row.position.x + 104.0, y + 43.0), "第 %d 关 · %s" % [level + 1, str(titles[level])], 18, TEXT_MAIN, true)
		_text(Vector2(row.position.x + 104.0, y + 71.0), "用时 %s  ·  %d 步" % [_format_time(slot_elapsed), slot_steps], 12, TEXT_SOFT, false)
		_text(Vector2(row.position.x + 104.0, y + 96.0), "已收集 %d / 3 颗星  ·  %s" % [star_total, str(slot.get("saved_label", ""))], 10, TEXT_MUTED, false)
	else:
		_text(Vector2(row.position.x + 104.0, y + 55.0), "空存档位", 18, TEXT_MUTED, true)
		_text(Vector2(row.position.x + 104.0, y + 82.0), "这里还没有保存过进度", 12, TEXT_MUTED, false)

	var label := "覆盖此栏" if occupied else "保存到此栏"
	_button(Rect2(row.end.x - 166.0, y + 44.0, 144.0, 46.0), label, &"save_slot", index, "primary" if not occupied else "secondary", true, "save", "save_slot_%d" % index)


func _draw_victory_modal() -> void:
	draw_rect(Rect2(0.0, 0.0, 960.0, 960.0), Color(0.005, 0.014, 0.022, 0.60))
	var card := Rect2(206.0, 192.0, 548.0, 592.0)
	_panel(Rect2(card.position + Vector2(0.0, 12.0), card.size), Color(0.0, 0.0, 0.0, 0.34), Color.TRANSPARENT, 28, 0)
	_panel(card, Color(0.025, 0.054, 0.075, 0.985), Color(GOLD.r, GOLD.g, GOLD.b, 0.48), 26, 1)

	_text_centered(Rect2(card.position.x, 216.0, card.size.x, 28.0), 236.0, "LEVEL %02d CLEAR  ·  %s" % [run_level + 1, str(level_titles[run_level]) if run_level < level_titles.size() else ""], 10, TEXT_MUTED, true)

	for i in range(3):
		var center := Vector2(480.0 + float(i - 1) * 70.0, 288.0)
		var got := i < stars_collected.size() and bool(stars_collected[i])
		if got:
			draw_circle(center, 39.0, Color(GOLD.r, GOLD.g, GOLD.b, 0.075))
			_draw_star_shape(center, 24.0 if i != 1 else 27.0, GOLD, Color(0.37, 0.21, 0.03, 1.0), 2.4, true)
		else:
			_draw_star_shape(center, 23.0 if i != 1 else 26.0, Color(0.09, 0.14, 0.19, 0.95), Color(0.31, 0.44, 0.52, 0.74), 2.0, false)

	_display_text_centered(Rect2(card.position.x, 324.0, card.size.x, 60.0), 373.0, "逃出迷宫", 56, GOLD_SOFT)
	var result_text := "一星通关 · 已抵达终点，但沿途星星未集齐"
	if stars_earned >= 3:
		result_text = "三星通关 · 沿途两颗星与终点金星全部收集"
	elif stars_earned == 2:
		result_text = "二星通关 · 有一颗星星从身边溜走了"
	_text_centered(Rect2(card.position.x, 380.0, card.size.x, 26.0), 401.0, result_text, 14, TEXT_SOFT, false)

	var stats_rect := Rect2(254.0, 422.0, 452.0, 102.0)
	_panel(stats_rect, Color(0.016, 0.032, 0.052, 0.88), BORDER_SOFT, 17, 1)
	draw_line(Vector2(404.67, 442.0), Vector2(404.67, 505.0), BORDER_SOFT, 1.0, true)
	draw_line(Vector2(555.33, 442.0), Vector2(555.33, 505.0), BORDER_SOFT, 1.0, true)
	_text_centered(Rect2(254.0, 437.0, 150.67, 20.0), 451.0, "用时", 10, TEXT_MUTED, true)
	_text_centered(Rect2(254.0, 461.0, 150.67, 40.0), 495.0, _format_time(elapsed), 24, TEXT_MAIN, true)
	_text_centered(Rect2(404.67, 437.0, 150.66, 20.0), 451.0, "行走步数", 10, TEXT_MUTED, true)
	_text_centered(Rect2(404.67, 461.0, 150.66, 40.0), 495.0, "%d" % steps, 24, TEXT_MAIN, true)
	_text_centered(Rect2(555.33, 437.0, 150.67, 20.0), 451.0, "星星结算", 10, TEXT_MUTED, true)
	_text_centered(Rect2(555.33, 461.0, 150.67, 40.0), 495.0, "%d / 3" % stars_earned, 24, GOLD if stars_earned == 3 else TEXT_MAIN, true)

	_button(Rect2(300.0, 552.0, 360.0, 58.0), "再来一次", &"victory_restart", null, "green", true, "restart", "victory_restart")
	_button(Rect2(300.0, 624.0, 360.0, 52.0), "返回首页", &"victory_home", null, "secondary", true, "home", "victory_home")
	var hint := "也可按 W / A / S / D 再次挑战" if can_restart else "松开按键后可再次挑战"
	_text_centered(Rect2(card.position.x, 700.0, card.size.x, 22.0), 717.0, hint, 11, TEXT_MUTED, false)


func _draw_page_backdrop() -> void:
	_draw_paper_background(true)
	draw_rect(Rect2(0.0, 0.0, 960.0, 960.0), Color(CREAM_BG.r, CREAM_BG.g, CREAM_BG.b, 0.62))


func _compact_button(rect: Rect2, label: String, action: StringName, data = null, icon: String = "", explicit_id: String = "") -> void:
	var key := explicit_id
	var hovered := not key.is_empty() and _hover_key == key
	_register(rect, action, data, true, false, key)
	if _uses_cream_theme():
		_panel(rect, Color(REF_TEAL.r, REF_TEAL.g, REF_TEAL.b, 0.58) if hovered else CREAM_PAPER, REF_BLUE if hovered else Color(BROWN.r, BROWN.g, BROWN.b, 0.38), 14, 1)
		if not icon.is_empty():
			_draw_icon(icon, rect.position + Vector2(25.0, rect.size.y * 0.5), 15.0, BROWN)
		_text(Vector2(rect.position.x + (42.0 if not icon.is_empty() else 0.0), rect.position.y + rect.size.y * 0.5 + 5.0), label, 13, BROWN, true)
		if icon.is_empty():
			_text_centered(rect, rect.position.y + rect.size.y * 0.5 + 5.0, label, 13, BROWN, true)
		return
	_panel(rect, Color(0.08, 0.14, 0.20, 0.92) if hovered else Color(0.045, 0.085, 0.13, 0.86), Color(CYAN.r, CYAN.g, CYAN.b, 0.56) if hovered else BORDER, 14, 1)
	if not icon.is_empty():
		_draw_icon(icon, rect.position + Vector2(25.0, rect.size.y * 0.5), 15.0, TEXT_MAIN)
	_text(Vector2(rect.position.x + (42.0 if not icon.is_empty() else 0.0), rect.position.y + rect.size.y * 0.5 + 5.0), label, 13, TEXT_MAIN, true)
	if icon.is_empty():
		_text_centered(rect, rect.position.y + rect.size.y * 0.5 + 5.0, label, 13, TEXT_MAIN, true)


func _icon_button(rect: Rect2, icon: String, action: StringName, data = null, explicit_id: String = "", icon_color: Color = Color.WHITE, icon_size: float = 24.0) -> void:
	var hovered := _hover_key == explicit_id
	_register(rect, action, data, true, false, explicit_id)
	_panel(Rect2(rect.position + Vector2(0.0, 4.0), rect.size), Color(0.0, 0.0, 0.0, 0.24), Color.TRANSPARENT, 16, 0)
	if hovered:
		_panel(rect, Color(0.08, 0.15, 0.21, 0.92), Color(icon_color.r, icon_color.g, icon_color.b, 0.52), 16, 1)
	else:
		_panel(rect, Color(0.015, 0.030, 0.047, 0.58), Color(icon_color.r, icon_color.g, icon_color.b, 0.24), 16, 1)
	_draw_icon(icon, rect.position + rect.size * 0.5, icon_size, icon_color)


func _button(rect: Rect2, label: String, action: StringName, data = null, kind: String = "secondary", enabled: bool = true, icon: String = "", explicit_id: String = "") -> void:
	var key := explicit_id
	var hovered := enabled and _hover_key == key
	var cream_theme := _uses_cream_theme()
	var fill := Color(0.07, 0.13, 0.19, 0.96)
	var border := Color(0.34, 0.54, 0.64, 0.48)
	var text_color := TEXT_MAIN
	var shadow_color := Color(0.0, 0.0, 0.0, 0.28)
	var radius := 17

	if cream_theme:
		fill = CREAM_PAPER if not hovered else Color(REF_TEAL.r, REF_TEAL.g, REF_TEAL.b, 0.58)
		border = Color(BROWN.r, BROWN.g, BROWN.b, 0.42) if not hovered else REF_BLUE
		text_color = BROWN
		shadow_color = Color(BROWN.r, BROWN.g, BROWN.b, 0.16)
		if kind == "primary":
			fill = REF_BLUE if not hovered else Color(0.18, 0.55, 0.83, 1.0)
			border = REF_BLUE_DEEP
			text_color = CREAM_PAPER
		elif kind == "green":
			fill = REF_TEAL if not hovered else Color(0.68, 0.93, 0.92, 1.0)
			border = REF_TEAL_DARK
			text_color = BROWN
		elif kind == "danger":
			fill = Color(0.88, 0.47, 0.40, 0.94) if not hovered else Color(0.96, 0.55, 0.47, 1.0)
			border = Color(0.46, 0.18, 0.12, 0.58)
			text_color = CREAM_PAPER
	else:
		if kind == "primary":
			fill = Color(0.95, 0.77, 0.38, 0.98) if not hovered else Color(1.0, 0.86, 0.52, 1.0)
			border = Color(1.0, 0.94, 0.76, 0.92)
			text_color = Color(0.055, 0.073, 0.095, 1.0)
		elif kind == "green":
			fill = Color(0.25, 0.80, 0.58, 0.98) if not hovered else Color(0.34, 0.90, 0.67, 1.0)
			border = Color(0.80, 1.0, 0.90, 0.86)
			text_color = Color(0.025, 0.10, 0.075, 1.0)
		elif kind == "danger":
			fill = Color(0.165, 0.060, 0.073, 0.92) if not hovered else Color(0.29, 0.085, 0.105, 0.98)
			border = Color(0.82, 0.30, 0.34, 0.42) if not hovered else Color(0.96, 0.42, 0.45, 0.90)
			text_color = Color(1.0, 0.82, 0.83, 1.0)
		elif hovered:
			fill = Color(0.10, 0.18, 0.25, 1.0)
			border = Color(CYAN.r, CYAN.g, CYAN.b, 0.72)

	if not enabled:
		fill = Color(0.065, 0.09, 0.12, 0.72)
		border = Color(0.34, 0.44, 0.50, 0.20)
		text_color = Color(0.46, 0.54, 0.60, 0.70)

	_register(rect, action, data, enabled, false, key)
	if enabled:
		_panel(Rect2(rect.position + Vector2(0.0, 5.0), rect.size), shadow_color, Color.TRANSPARENT, radius, 0)
	_panel(rect, fill, border, radius, 2 if hovered else 1)

	var center_y := rect.position.y + rect.size.y * 0.5
	var text_x := rect.position.x
	var text_width := rect.size.x
	if not icon.is_empty():
		_draw_icon(icon, Vector2(rect.position.x + 30.0, center_y), 18.0, text_color)
		text_x += 16.0
		text_width -= 32.0
	_text_centered(Rect2(text_x, rect.position.y, text_width, rect.size.y), center_y + 6.0, label, 17 if rect.size.y >= 56.0 else 14, text_color, true)


func _draw_maze_mark(origin: Vector2, size_px: float, color: Color = GOLD_SOFT, faint_color: Color = Color(GOLD.r, GOLD.g, GOLD.b, 0.34)) -> void:
	var c := color
	var faint := faint_color
	var step := size_px / 3.0
	for i in range(4):
		draw_line(origin + Vector2(0.0, i * step), origin + Vector2(size_px, i * step), faint, 1.2, true)
		draw_line(origin + Vector2(i * step, 0.0), origin + Vector2(i * step, size_px), faint, 1.2, true)
	draw_line(origin, origin + Vector2(step, 0.0), c, 2.3, true)
	draw_line(origin + Vector2(step, 0.0), origin + Vector2(step, step * 2.0), c, 2.3, true)
	draw_line(origin + Vector2(step, step * 2.0), origin + Vector2(step * 2.0, step * 2.0), c, 2.3, true)
	draw_line(origin + Vector2(step * 2.0, step * 2.0), origin + Vector2(step * 2.0, step), c, 2.3, true)
	draw_line(origin + Vector2(step * 2.0, step), origin + Vector2(size_px, step), c, 2.3, true)


func _draw_icon(icon: String, center: Vector2, size_px: float, color: Color) -> void:
	var s := size_px
	match icon:
		"play":
			var points := PackedVector2Array([
				center + Vector2(-s * 0.36, -s * 0.50),
				center + Vector2(s * 0.52, 0.0),
				center + Vector2(-s * 0.36, s * 0.50),
			])
			draw_colored_polygon(points, color)
		"save":
			var r := Rect2(center - Vector2(s * 0.46, s * 0.46), Vector2(s * 0.92, s * 0.92))
			draw_rect(r, color, false, maxf(1.7, s * 0.10))
			draw_rect(Rect2(center + Vector2(-s * 0.25, -s * 0.44), Vector2(s * 0.50, s * 0.30)), color, false, maxf(1.5, s * 0.08))
			draw_rect(Rect2(center + Vector2(-s * 0.25, s * 0.10), Vector2(s * 0.50, s * 0.34)), color, false, maxf(1.5, s * 0.08))
			draw_line(center + Vector2(s * 0.16, -s * 0.38), center + Vector2(s * 0.16, -s * 0.22), color, maxf(1.5, s * 0.08), true)
		"levels":
			var cell := s * 0.34
			var gap := s * 0.18
			draw_rect(Rect2(center + Vector2(-s * 0.48, -s * 0.46), Vector2(cell, cell)), color, false, maxf(1.5, s * 0.09))
			draw_rect(Rect2(center + Vector2(s * 0.12, -s * 0.36), Vector2(cell, cell)), color, false, maxf(1.5, s * 0.09))
			draw_rect(Rect2(center + Vector2(-s * 0.18, s * 0.12), Vector2(cell, cell)), color, false, maxf(1.5, s * 0.09))
			draw_line(center + Vector2(-s * 0.14, -s * 0.26), center + Vector2(s * 0.12, -s * 0.26), color, maxf(1.4, s * 0.08), true)
			draw_line(center + Vector2(-s * 0.30, -s * 0.12), center + Vector2(-s * 0.10, s * 0.12), color, maxf(1.4, s * 0.08), true)
			draw_line(center + Vector2(s * 0.28, -s * 0.02), center + Vector2(s * 0.28, s * 0.24), color, maxf(1.4, s * 0.08), true)
			draw_line(center + Vector2(s * 0.02, s * 0.28), center + Vector2(s * 0.28, s * 0.28), color, maxf(1.4, s * 0.08), true)
		"back":
			draw_line(center + Vector2(s * 0.18, -s * 0.46), center + Vector2(-s * 0.28, 0.0), color, maxf(1.8, s * 0.11), true)
			draw_line(center + Vector2(-s * 0.28, 0.0), center + Vector2(s * 0.18, s * 0.46), color, maxf(1.8, s * 0.11), true)
			draw_line(center + Vector2(-s * 0.20, 0.0), center + Vector2(s * 0.50, 0.0), color, maxf(1.8, s * 0.11), true)
		"gear":
			draw_arc(center, s * 0.33, 0.0, TAU, 36, color, maxf(2.2, s * 0.10), true)
			draw_circle(center, s * 0.105, color)
			for i in range(8):
				var angle := float(i) * TAU / 8.0
				var direction := Vector2(cos(angle), sin(angle))
				draw_line(center + direction * s * 0.40, center + direction * s * 0.58, color, maxf(3.0, s * 0.17), true)
		"restart":
			draw_arc(center, s * 0.42, -2.55, 2.65, 24, color, maxf(1.8, s * 0.11), true)
			var p1 := center + Vector2(s * 0.37, -s * 0.02)
			draw_line(p1, center + Vector2(s * 0.47, -s * 0.43), color, maxf(1.8, s * 0.11), true)
			draw_line(p1, center + Vector2(s * 0.08, -s * 0.30), color, maxf(1.8, s * 0.11), true)
		"exit":
			draw_line(center + Vector2(-s * 0.44, -s * 0.42), center + Vector2(-s * 0.44, s * 0.42), color, maxf(1.7, s * 0.10), true)
			draw_line(center + Vector2(-s * 0.40, -s * 0.42), center + Vector2(-s * 0.06, -s * 0.42), color, maxf(1.7, s * 0.10), true)
			draw_line(center + Vector2(-s * 0.40, s * 0.42), center + Vector2(-s * 0.06, s * 0.42), color, maxf(1.7, s * 0.10), true)
			draw_line(center + Vector2(-s * 0.50, 0.0), center + Vector2(s * 0.44, 0.0), color, maxf(1.8, s * 0.11), true)
			draw_line(center + Vector2(s * 0.44, 0.0), center + Vector2(s * 0.18, -s * 0.24), color, maxf(1.8, s * 0.11), true)
			draw_line(center + Vector2(s * 0.44, 0.0), center + Vector2(s * 0.18, s * 0.24), color, maxf(1.8, s * 0.11), true)
		"home":
			draw_line(center + Vector2(-s * 0.46, 0.0), center + Vector2(0.0, -s * 0.45), color, maxf(1.8, s * 0.11), true)
			draw_line(center + Vector2(0.0, -s * 0.45), center + Vector2(s * 0.46, 0.0), color, maxf(1.8, s * 0.11), true)
			draw_line(center + Vector2(-s * 0.34, -s * 0.02), center + Vector2(-s * 0.34, s * 0.42), color, maxf(1.8, s * 0.10), true)
			draw_line(center + Vector2(s * 0.34, -s * 0.02), center + Vector2(s * 0.34, s * 0.42), color, maxf(1.8, s * 0.10), true)
			draw_line(center + Vector2(-s * 0.34, s * 0.42), center + Vector2(s * 0.34, s * 0.42), color, maxf(1.8, s * 0.10), true)
		"close":
			draw_line(center + Vector2(-s * 0.38, -s * 0.38), center + Vector2(s * 0.38, s * 0.38), color, maxf(1.8, s * 0.11), true)
			draw_line(center + Vector2(s * 0.38, -s * 0.38), center + Vector2(-s * 0.38, s * 0.38), color, maxf(1.8, s * 0.11), true)
		"trash":
			draw_line(center + Vector2(-s * 0.40, -s * 0.30), center + Vector2(s * 0.40, -s * 0.30), color, maxf(1.6, s * 0.10), true)
			draw_line(center + Vector2(-s * 0.14, -s * 0.42), center + Vector2(s * 0.14, -s * 0.42), color, maxf(1.6, s * 0.10), true)
			draw_line(center + Vector2(-s * 0.28, -s * 0.20), center + Vector2(-s * 0.22, s * 0.40), color, maxf(1.6, s * 0.10), true)
			draw_line(center + Vector2(s * 0.28, -s * 0.20), center + Vector2(s * 0.22, s * 0.40), color, maxf(1.6, s * 0.10), true)
			draw_line(center + Vector2(-s * 0.22, s * 0.40), center + Vector2(s * 0.22, s * 0.40), color, maxf(1.6, s * 0.10), true)
			draw_line(center, center + Vector2(0.0, s * 0.24), color, maxf(1.5, s * 0.08), true)
		"clock":
			draw_arc(center, s * 0.44, 0.0, TAU, 32, color, maxf(1.6, s * 0.10), true)
			draw_line(center, center + Vector2(0.0, -s * 0.28), color, maxf(1.5, s * 0.09), true)
			draw_line(center, center + Vector2(s * 0.22, s * 0.10), color, maxf(1.5, s * 0.09), true)
		_:
			draw_circle(center, s * 0.22, color)


func _uses_cream_theme() -> bool:
	return screen == SCREEN_HOME or screen == SCREEN_SAVES or screen == SCREEN_LEVELS


func _draw_paper_background(show_ghost: bool) -> void:
	draw_rect(Rect2(0.0, 0.0, 960.0, 960.0), CREAM_BG)
	draw_circle(Vector2(914.0, 96.0), 236.0, Color(REF_TEAL.r, REF_TEAL.g, REF_TEAL.b, 0.18))
	draw_circle(Vector2(26.0, 884.0), 250.0, Color(REF_BLUE.r, REF_BLUE.g, REF_BLUE.b, 0.055))
	var dot_color := Color(BROWN.r, BROWN.g, BROWN.b, 0.035)
	for x in range(26, 944, 28):
		for y in range(26, 944, 28):
			draw_circle(Vector2(float(x), float(y)), 0.85, dot_color)
	if show_ghost and _home_art_texture != null:
		draw_texture_rect(_home_art_texture, Rect2(52.0, 42.0, 860.0, 846.0), false, Color(1.0, 1.0, 1.0, 0.16))
	draw_rect(Rect2(14.0, 14.0, 932.0, 932.0), Color(BROWN.r, BROWN.g, BROWN.b, 0.62), false, 2.0)
	draw_rect(Rect2(21.0, 21.0, 918.0, 918.0), Color(BROWN.r, BROWN.g, BROWN.b, 0.16), false, 1.0)


func _draw_home_art(rect: Rect2) -> void:
	if _home_art_texture == null:
		return
	draw_texture_rect(_home_art_texture, rect, false, Color(1.0, 1.0, 1.0, 1.0))


func _draw_home_walker(art_rect: Rect2) -> void:
	var sx := art_rect.size.x / 1485.0
	var sy := art_rect.size.y / 1460.0
	var ground := Vector2(
		art_rect.position.x + _walker_x * sx,
		art_rect.position.y + (1380.0 + sin(_clock * 1.9) * 2.4) * sy
	)
	_draw_soft_ellipse(ground + Vector2(0.0, 2.0), 8.5, 2.6, Color(BROWN.r, BROWN.g, BROWN.b, 0.15))

	var bob := sin(_clock * 2.2) * 0.55
	if _walker_stride > 0.02:
		bob -= absf(sin(_walker_phase)) * 1.25 * _walker_stride
	var stride := sin(_walker_phase) * 3.1 * _walker_stride * _walker_dir
	var arm_swing := sin(_walker_phase) * 2.3 * _walker_stride * _walker_dir

	var hip := ground + Vector2(0.0, -2.0 + bob)
	var shoulder := hip + Vector2(0.0, -8.0)
	var head := shoulder + Vector2(0.0, -5.0)
	var ink := BROWN
	var left_arm := shoulder + Vector2(-6.2, 4.0 - arm_swing)
	var right_arm := shoulder + Vector2(6.2, 4.0 + arm_swing)
	var left_foot := hip + Vector2(-3.5 + stride, 8.8)
	var right_foot := hip + Vector2(3.5 - stride, 8.8)

	draw_line(shoulder, left_arm, ink, 2.0, true)
	draw_line(shoulder, right_arm, ink, 2.0, true)
	draw_line(hip, left_foot, ink, 2.0, true)
	draw_line(hip, right_foot, ink, 2.0, true)
	draw_line(shoulder, hip, ink, 2.15, true)
	draw_circle(left_arm, 1.0, ink)
	draw_circle(right_arm, 1.0, ink)
	draw_circle(left_foot, 1.05, ink)
	draw_circle(right_foot, 1.05, ink)

	draw_circle(head, 4.9, CREAM_PAPER)
	draw_arc(head, 4.9, 0.0, TAU, 28, ink, 2.0, true)
	# A small blue scarf and cap tie the walker to the reference palette.
	draw_line(shoulder + Vector2(-2.0, 0.2), shoulder + Vector2(4.6 * _walker_dir, 2.0), REF_BLUE, 2.1, true)
	draw_arc(head + Vector2(0.0, -0.8), 3.6, PI * 1.05, PI * 1.95, 12, REF_BLUE, 1.7, true)


func _draw_soft_ellipse(center: Vector2, radius_x: float, radius_y: float, color: Color) -> void:
	var points := PackedVector2Array()
	for i in range(20):
		var angle := float(i) * TAU / 20.0
		points.append(center + Vector2(cos(angle) * radius_x, sin(angle) * radius_y))
	draw_colored_polygon(points, color)


func _draw_texture_contained(texture: Texture2D, frame: Rect2, color: Color) -> void:
	if texture == null:
		return
	var texture_size := texture.get_size()
	if texture_size.x <= 0.0 or texture_size.y <= 0.0:
		return
	var fit := minf(frame.size.x / texture_size.x, frame.size.y / texture_size.y)
	var draw_size := texture_size * fit
	var draw_position := frame.position + (frame.size - draw_size) * 0.5
	draw_texture_rect(texture, Rect2(draw_position, draw_size), false, color)


func _draw_star_shape(center: Vector2, outer_radius: float, fill: Color, outline: Color, outline_width: float = 1.5, glow: bool = false) -> void:
	if glow:
		draw_circle(center, outer_radius * 1.48, Color(fill.r, fill.g, fill.b, 0.09))
	var outline_radius := outer_radius + outline_width
	draw_colored_polygon(_star_points(center, outline_radius, outline_radius * 0.46), outline)
	draw_colored_polygon(_star_points(center, outer_radius, outer_radius * 0.46), fill)
	if glow:
		draw_circle(center, outer_radius * 0.14, Color(1.0, 0.98, 0.86, 0.70))


func _star_points(center: Vector2, outer_radius: float, inner_radius: float) -> PackedVector2Array:
	var points := PackedVector2Array()
	for i in range(10):
		var angle := -PI * 0.5 + float(i) * PI / 5.0
		var radius := outer_radius if i % 2 == 0 else inner_radius
		points.append(center + Vector2(cos(angle), sin(angle)) * radius)
	return points


func _display_text(pos: Vector2, value: String, font_size: int, color: Color) -> void:
	draw_string(_font_display, pos, value, HORIZONTAL_ALIGNMENT_LEFT, -1.0, font_size, color)


func _display_text_centered(rect: Rect2, baseline_y: float, value: String, font_size: int, color: Color) -> void:
	draw_string(_font_display, Vector2(rect.position.x, baseline_y), value, HORIZONTAL_ALIGNMENT_CENTER, rect.size.x, font_size, color)


func _subtitle_text(pos: Vector2, value: String, font_size: int, color: Color) -> void:
	draw_string(_font_subtitle, pos, value, HORIZONTAL_ALIGNMENT_LEFT, -1.0, font_size, color)


func _format_time(seconds: float) -> String:
	var total_tenths := int(floor(maxf(seconds, 0.0) * 10.0))
	var minutes := int(total_tenths / 600)
	var secs := int((total_tenths / 10) % 60)
	var tenths := total_tenths % 10
	return "%02d:%02d.%d" % [minutes, secs, tenths]


func _panel(rect: Rect2, fill: Color, border: Color, radius: int, border_width: int) -> void:
	var box := StyleBoxFlat.new()
	box.bg_color = fill
	box.border_color = border
	box.set_border_width_all(border_width)
	box.set_corner_radius_all(radius)
	box.anti_aliasing = true
	draw_style_box(box, rect)


func _text(pos: Vector2, value: String, font_size: int, color: Color, bold: bool = false) -> void:
	var font: Font = _font_bold if bold else _font_regular
	draw_string(font, pos, value, HORIZONTAL_ALIGNMENT_LEFT, -1.0, font_size, color)


func _text_centered(rect: Rect2, baseline_y: float, value: String, font_size: int, color: Color, bold: bool = false) -> void:
	var font: Font = _font_bold if bold else _font_regular
	draw_string(font, Vector2(rect.position.x, baseline_y), value, HORIZONTAL_ALIGNMENT_CENTER, rect.size.x, font_size, color)


func _text_right(pos: Vector2, value: String, font_size: int, color: Color, bold: bool = false) -> void:
	var font: Font = _font_bold if bold else _font_regular
	var text_size := font.get_string_size(value, HORIZONTAL_ALIGNMENT_LEFT, -1.0, font_size)
	draw_string(font, Vector2(pos.x - text_size.x, pos.y), value, HORIZONTAL_ALIGNMENT_LEFT, -1.0, font_size, color)
