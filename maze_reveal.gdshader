shader_type canvas_item;

uniform vec2 image_size = vec2(1200.0, 1228.0);
uniform vec2 reveal_center = vec2(560.5, 65.5);
uniform vec2 exit_center = vec2(617.5, 1178.0);
uniform float reveal_radius = 1600.0;
uniform float reveal_softness = 24.0;
uniform float global_dim : hint_range(0.0, 1.0) = 1.0;
uniform float outside_brightness : hint_range(0.0, 1.0) = 0.0;
uniform vec4 paper_tint : source_color = vec4(0.80, 0.91, 0.93, 1.0);
uniform vec4 darkness : source_color = vec4(0.006, 0.010, 0.018, 1.0);
uniform vec4 exit_glow : source_color = vec4(1.0, 0.78, 0.24, 1.0);

void fragment() {
	vec4 source = texture(TEXTURE, UV);
	vec2 p = UV * image_size;
	float dist = distance(p, reveal_center);
	float reveal = 1.0 - smoothstep(reveal_radius - reveal_softness, reveal_radius, dist);

	vec3 cool_paper = source.rgb * paper_tint.rgb;
	vec3 warm_ink = source.rgb * vec3(1.08, 1.02, 0.92) + vec3(0.035, 0.012, 0.0);
	float warmth = clamp((source.r - source.b) * 3.2, 0.0, 1.0);
	vec3 visible_color = mix(cool_paper, warm_ink, warmth) * global_dim;

	float exit_dist = distance(p, exit_center);
	float exit_halo = exp(-(exit_dist * exit_dist) / 3100.0);
	visible_color += exit_glow.rgb * exit_halo * 0.24;

	float ring_width = max(reveal_softness * 0.58, 1.0);
	float ring_t = (dist - reveal_radius) / ring_width;
	float ring_glow = exp(-(ring_t * ring_t)) * 0.10;
	float ring_visible = 1.0 - smoothstep(500.0, 1000.0, reveal_radius);
	visible_color += vec3(0.98, 0.77, 0.38) * ring_glow * ring_visible;

	float amount = mix(outside_brightness, 1.0, reveal);
	vec3 color = mix(darkness.rgb, visible_color, amount);
	COLOR = vec4(color, 1.0);
}
