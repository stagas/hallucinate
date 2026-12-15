vec4 marquee(vec2 uv, float aspect, float t) {
  vec2 q = (uv - .5) * vec2(aspect, 1.);
  float arcs = length(q) * 23. + 2. * sin(atan(q.y,q.x) * 4. + t) - t * 2.;
  float rings = smoothstep(.60, .98, sin(arcs));
  vec3 base = mix(vec3(.12,.07,.46),vec3(.7,.01,.16),smoothstep(.0,.9,uv.x + .21 * cos(t)));
  // Center the visible capsule within its transparent padding.
  vec4 pill = texture(title, vec2(.5,.52) + q / (.315 * min(aspect, 1.)));
  return vec4(mix(base * (.36 + .76 * rings), pill.rgb, pill.a), 1.);
}
