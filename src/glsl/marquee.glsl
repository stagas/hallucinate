vec4 partyMarquee(vec2 uv, vec2 q, vec2 lettering) {
    float text = texture(title, lettering).r;
    float arcs = length(q) * 23. + 2. * sin(atan(q.y,q.x) * 4. + time) - time * 2.;
    float rings = smoothstep(.60, .98, sin(arcs));
    vec3 base = mix(vec3(.12,.07,.46),vec3(.7,.01,.16),smoothstep(.0,.9,uv.x + .21 * cos(time)));
    return vec4(mix(base * (.36 + .76 * rings), vec3(.99,.97,1.), text), 1.);
}
