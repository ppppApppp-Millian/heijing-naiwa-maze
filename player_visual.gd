extends Node2D

var ring_radius: float = 92.0
var ring_alpha: float = 1.0
var moving: bool = false
var celebrating: bool = false
var move_direction: Vector2 = Vector2.ZERO
var accent: Color = Color(0.98, 0.83, 0.48, 1.0)
var ring_color: Color = Color(0.98, 0.82, 0.46, 1.0)

var _clock: float = 0.0
var _walk_phase: float = 0.0
var _stride_amount: float = 0.0
var _bump_strength: float = 0.0
var _arrival_pulse: float = 0.0


func _ready() -> void:
	z_index = 3


func reset_visual() -> void:
	_clock = 0.0
	_walk_phase = 0.0
	_stride_amount = 0.0
	_bump_strength = 0.0
	_arrival_pulse = 0.0
	moving = false
	celebrating = false
	move_direction = Vector2.ZERO
	queue_redraw()


func bump() -> void:
	_bump_strength = 1.0


func pulse() -> void:
	_arrival_pulse = 1.0


func _process(delta: float) -> void:
	_clock += delta
	_bump_strength = move_toward(_bump_strength, 0.0, delta * 6.5)
	_arrival_pulse = move_toward(_arrival_pulse, 0.0, delta * 4.2)
	var target_stride := 1.0 if moving and not celebrating else 0.0
	_stride_amount = lerp(_stride_amount, target_stride, 1.0 - exp(-delta * 15.0))
	if _stride_amount > 0.02:
		_walk_phase += delta * 12.5
	queue_redraw()


func _draw() -> void:
	var active_ring := clampf(ring_alpha, 0.0, 1.0)
	if active_ring > 0.005:
		_draw_visibility_ring(active_ring)

	var bob := 0.0
	if celebrating:
		bob = -absf(sin(_clock * 6.8)) * 5.0
	elif moving:
		bob = -absf(sin(_walk_phase)) * 1.6
	else:
		bob = sin(_clock * 2.4) * 0.65

	var stride := sin(_walk_phase) * 4.8 * _stride_amount
	var arm_swing := sin(_walk_phase) * 3.4 * _stride_amount
	var shift := Vector2(0.0, bob)

	# Gold halo behind the stick figure keeps it readable on both pale paths and dark walls.
	draw_circle(shift + Vector2(0.0, 3.0), 25.0, Color(1.0, 0.72, 0.28, 0.055))
	draw_circle(shift + Vector2(0.0, 3.0), 18.0, Color(1.0, 0.78, 0.35, 0.07))

	var head_center := shift + Vector2(0.0, -12.0)
	var neck := shift + Vector2(0.0, -5.3)
	var hip := shift + Vector2(0.0, 7.5)

	var left_arm_end: Vector2
	var right_arm_end: Vector2
	var shoulder := shift + Vector2(0.0, -2.2)
	if celebrating:
		left_arm_end = shoulder + Vector2(-11.5, -8.5)
		right_arm_end = shoulder + Vector2(11.5, -8.5)
	else:
		left_arm_end = shoulder + Vector2(-10.0, 6.4 - arm_swing)
		right_arm_end = shoulder + Vector2(10.0, 6.4 + arm_swing)

	var left_foot := hip + Vector2(-8.8 + stride, 14.5 - absf(stride) * 0.20)
	var right_foot := hip + Vector2(8.8 - stride, 14.5 - absf(stride) * 0.20)
	if celebrating:
		left_foot = hip + Vector2(-9.5, 11.5)
		right_foot = hip + Vector2(9.5, 11.5)

	var shadow := Color(0.015, 0.025, 0.04, 0.96)
	var ink := Color(0.055, 0.075, 0.105, 1.0)
	var body_color := accent

	# Dark under-strokes create a crisp cutout without blurring the line art.
	_draw_limb(shoulder, left_arm_end, 6.0, shadow)
	_draw_limb(shoulder, right_arm_end, 6.0, shadow)
	_draw_limb(hip, left_foot, 6.0, shadow)
	_draw_limb(hip, right_foot, 6.0, shadow)
	_draw_limb(neck, hip, 6.0, shadow)

	draw_circle(head_center, 8.7, shadow)
	draw_circle(head_center, 6.9, ink)
	draw_arc(head_center, 6.9, 0.0, TAU, 40, accent, 2.8, true)

	_draw_limb(shoulder, left_arm_end, 2.8, body_color)
	_draw_limb(shoulder, right_arm_end, 2.8, body_color)
	_draw_limb(hip, left_foot, 2.8, body_color)
	_draw_limb(hip, right_foot, 2.8, body_color)
	_draw_limb(neck, hip, 2.8, body_color)

	# A tiny warm tip on the head echoes the hand-drawn reference.
	draw_circle(head_center + Vector2(-2.1, -1.6), 0.9, Color(0.08, 0.09, 0.11, 0.8))
	draw_circle(head_center + Vector2(2.1, -1.6), 0.9, Color(0.08, 0.09, 0.11, 0.8))


func _draw_visibility_ring(alpha: float) -> void:
	var pulse := 1.0 + sin(_clock * 2.1) * 0.012 + _arrival_pulse * 0.045 + _bump_strength * 0.028
	var r := ring_radius * pulse

	draw_circle(Vector2.ZERO, r, Color(0.98, 0.82, 0.46, 0.022 * alpha))
	draw_arc(Vector2.ZERO, r, 0.0, TAU, 128, Color(0.98, 0.72, 0.30, 0.12 * alpha), 11.0, true)
	draw_arc(Vector2.ZERO, r, 0.0, TAU, 128, Color(0.98, 0.82, 0.46, 0.30 * alpha), 5.0, true)
	draw_arc(Vector2.ZERO, r, 0.0, TAU, 128, Color(1.0, 0.92, 0.70, 0.94 * alpha), 2.2, true)
	draw_arc(Vector2.ZERO, r - 5.0, 0.0, TAU, 128, Color(0.55, 0.91, 0.90, 0.20 * alpha), 1.15, true)

	# Four restrained reticle ticks make the moving boundary feel intentional.
	for i in range(4):
		var angle := float(i) * TAU / 4.0
		var direction := Vector2(cos(angle), sin(angle))
		var inner := direction * (r + 4.0)
		var outer := direction * (r + 10.0)
		draw_line(inner, outer, Color(1.0, 0.91, 0.68, 0.56 * alpha), 1.6, true)


func _draw_limb(from: Vector2, to: Vector2, width: float, color: Color) -> void:
	draw_line(from, to, color, width, true)
	var radius := width * 0.5
	draw_circle(from, radius, color)
	draw_circle(to, radius, color)
