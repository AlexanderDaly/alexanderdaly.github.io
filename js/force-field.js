// Experiment 02: the GPU force field.
//
// Up to a million particles, simulated entirely on the graphics card with WebGL2.
// Each particle's position and velocity live in one texel of a floating point
// texture; a fragment shader integrates the forces for all of them at once and
// writes the next state into a second texture, and the two swap every frame.
// A vertex shader then reads the same texture to place one glowing point per
// particle, coloured by speed, into a fading trail buffer that is tone mapped
// onto the screen.
//
// Forces: your pointer (up to four fingers) pulls, pushes or swirls; a curl
// noise wind stirs everything without ever compressing it; gravity drops the
// cloud onto the floor; and "memory" is a spring back to a seeded home figure,
// so the field always finds its way back to the shape it started as.
//
// The markup is the shared lab layout. The same file runs the full screen page
// at /projects/vector-physics-sandbox/.

(() => {
  'use strict';
  const K = window.LabKit;
  const root = document.querySelector('[data-lab="force-field"]');
  if (!K || !root) return;
  const canvas = root.querySelector('canvas');
  const $ = id => document.getElementById(id);
  const ui = {
    burst: $('ff-burst'), reset: $('ff-reset'), reroll: $('ff-reroll'), seed: $('ff-seed'),
    strength: $('ff-strength'), strengthValue: $('ff-strength-value'),
    count: $('ff-count'), countValue: $('ff-count-value'),
    memory: $('ff-memory'), memoryValue: $('ff-memory-value'),
    wind: $('ff-wind'), windValue: $('ff-wind-value'),
    trails: $('ff-trails'), trailsValue: $('ff-trails-value'),
    gravity: $('ff-gravity'),
    nParticles: $('ff-particles'), fps: $('ff-fps'), toolOut: $('ff-tool-now'), backend: $('ff-backend'),
    fallback: root.querySelector('.ff-fallback'),
    rings: Array.from(root.querySelectorAll('.ff-ring'))
  };
  const SIDES = [256, 512, 1024];
  const SHAPES = ['galaxy', 'ring', 'lattice', 'mark'];
  const TOOLS = ['pull', 'push', 'swirl'];
  const num = (el, d) => { const v = parseFloat(el && el.value); return Number.isFinite(v) ? v : d; };
  const radio = (name, d) => { const el = root.querySelector('input[name="' + name + '"]:checked'); return el ? el.value : d; };

  const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, premultipliedAlpha: false, preserveDrawingBuffer: false, powerPreference: 'high-performance' });
  const floatOK = gl && gl.getExtension('EXT_color_buffer_float');
  if (!gl || !floatOK) {
    if (ui.fallback) ui.fallback.hidden = false;
    K.text(ui.backend, gl ? 'No float targets' : 'No WebGL2');
    root.querySelectorAll('.lab-side button, .lab-side input').forEach(el => { el.disabled = true; });
    return;
  }
  gl.getExtension('OES_texture_float_linear');

  // ---------------------------------------------------------------------------
  // Shaders
  // ---------------------------------------------------------------------------
  const QUAD_VS = `#version 300 es
  in vec2 aPos; out vec2 vUv;
  void main(){ vUv = aPos * 0.5 + 0.5; gl_Position = vec4(aPos, 0.0, 1.0); }`;

  const SIM_FS = `#version 300 es
  precision highp float;
  uniform sampler2D uState, uHome;
  uniform vec2 uHalf;            // world half extents: (aspect, 1)
  uniform vec4 uPtr[4];          // xy position, z active, w strength scale
  uniform int uTool;
  uniform float uStrength, uMemory, uWind, uGravity, uTime, uDt, uBurst;
  uniform vec2 uBurstAt;
  out vec4 o;

  vec3 perm(vec3 x){ return mod(((x * 34.0) + 1.0) * x, 289.0); }
  float snoise(vec2 v){
    const vec4 C = vec4(0.211324865405187, 0.366025403784439, -0.577350269189626, 0.024390243902439);
    vec2 i = floor(v + dot(v, C.yy));
    vec2 x0 = v - i + dot(i, C.xx);
    vec2 i1 = (x0.x > x0.y) ? vec2(1.0, 0.0) : vec2(0.0, 1.0);
    vec4 x12 = x0.xyxy + C.xxzz; x12.xy -= i1;
    i = mod(i, 289.0);
    vec3 p = perm(perm(i.y + vec3(0.0, i1.y, 1.0)) + i.x + vec3(0.0, i1.x, 1.0));
    vec3 m = max(0.5 - vec3(dot(x0, x0), dot(x12.xy, x12.xy), dot(x12.zw, x12.zw)), 0.0);
    m = m * m; m = m * m;
    vec3 x = 2.0 * fract(p * C.www) - 1.0;
    vec3 h = abs(x) - 0.5;
    vec3 a0 = x - floor(x + 0.5);
    m *= 1.79284291400159 - 0.85373472095314 * (a0 * a0 + h * h);
    vec3 g; g.x = a0.x * x0.x + h.x * x0.y; g.yz = a0.yz * x12.xz + h.yz * x12.yw;
    return 130.0 * dot(m, g);
  }
  // The curl of a noise potential: a swirling flow that never piles particles up.
  vec2 curl(vec2 p){
    float e = 0.01;
    float a = snoise(p + vec2(0.0, e)), b = snoise(p - vec2(0.0, e));
    float c = snoise(p + vec2(e, 0.0)), d = snoise(p - vec2(e, 0.0));
    return vec2(a - b, -(c - d)) / (2.0 * e);
  }

  void main(){
    ivec2 ij = ivec2(gl_FragCoord.xy);
    vec4 s = texelFetch(uState, ij, 0);
    vec4 h = texelFetch(uHome, ij, 0);
    // Some figures turn: the home point itself rotates, at the rate kept in h.w.
    float ang = uTime * h.w;
    h.xy = mat2(cos(ang), sin(ang), -sin(ang), cos(ang)) * h.xy;
    vec2 p = s.xy, v = s.zw;
    float mass = 0.65 + 0.7 * h.z;
    vec2 f = vec2(0.0);

    for (int i = 0; i < 4; i++) {
      vec4 q = uPtr[i];
      if (q.z < 0.5) continue;
      vec2 d = q.xy - p;
      float r2 = dot(d, d);
      float k = uStrength * q.w;
      if (uTool == 0) {
        // Pull: a softened inverse square well, so nothing is flung to infinity.
        f += d * k * 0.9 / pow(r2 + 0.018, 1.5) * 0.06;
      } else if (uTool == 1) {
        // Push: a short range blast that dies off smoothly.
        f -= d * k * 7.0 * exp(-r2 * 9.0) / (sqrt(r2) + 0.03);
      } else {
        // Swirl: a vortex with a gentle pull to its eye.
        vec2 t = vec2(-d.y, d.x);
        f += (t * 1.4 + d * 0.35) * k * 0.08 / (r2 + 0.03);
      }
    }

    f += (h.xy - p) * uMemory * 9.0 - v * sqrt(uMemory * 9.0) * 1.2;
    f += curl(p * 1.35 + vec2(uTime * 0.035, -uTime * 0.02) + h.z * 0.15) * uWind * 0.12;
    f.y -= uGravity * 2.2;

    v += f / mass * uDt;
    if (uBurst > 0.0) {
      vec2 d = p - uBurstAt;
      float L = length(d) + 1e-4;
      v += d / L * uBurst * (0.45 + 0.9 * h.z) / (0.25 + L);
    }
    v *= exp(-0.5 * uDt);
    float sp = length(v);
    if (sp > 6.0) v *= 6.0 / sp;
    p += v * uDt;

    // Walls: the frame is a box. With gravity on there is a floor to land on.
    vec2 lim = uHalf * 1.02;
    if (p.x < -lim.x) { p.x = -lim.x; v.x = abs(v.x) * 0.55; }
    if (p.x >  lim.x) { p.x =  lim.x; v.x = -abs(v.x) * 0.55; }
    if (p.y < -lim.y) { p.y = -lim.y; v.y = abs(v.y) * 0.45; v.x *= 0.92; }
    if (p.y >  lim.y) { p.y =  lim.y; v.y = -abs(v.y) * 0.55; }
    o = vec4(p, v);
  }`;

  const POINT_VS = `#version 300 es
  precision highp float;
  uniform sampler2D uState, uHome;
  uniform int uSide;
  uniform vec2 uHalf;
  uniform float uSize, uGain;
  out vec3 vCol;
  void main(){
    ivec2 ij = ivec2(gl_VertexID % uSide, gl_VertexID / uSide);
    vec4 s = texelFetch(uState, ij, 0);
    float tag = texelFetch(uHome, ij, 0).z;
    gl_Position = vec4(s.x / uHalf.x, s.y / uHalf.y, 0.0, 1.0);
    gl_PointSize = uSize;
    float sp = clamp(length(s.zw) * 0.55, 0.0, 1.0);
    // Slow: deep moss. Moving: lime. Fast: mint, then white.
    vec3 moss = vec3(0.16, 0.30, 0.12), lime = vec3(0.82, 0.97, 0.41), mint = vec3(0.61, 0.83, 0.75), hot = vec3(1.0, 1.0, 0.92);
    vec3 c = mix(moss, lime, smoothstep(0.0, 0.25, sp));
    c = mix(c, mint, smoothstep(0.3, 0.65, sp) * (0.4 + 0.6 * tag));
    c = mix(c, hot, smoothstep(0.65, 1.0, sp));
    vCol = c * uGain * (0.55 + 0.9 * sp);
  }`;

  const POINT_FS = `#version 300 es
  precision mediump float;
  in vec3 vCol; out vec4 o;
  void main(){
    vec2 d = gl_PointCoord - 0.5;
    float a = 1.0 - smoothstep(0.0, 0.5, length(d));
    o = vec4(vCol * a * a, 1.0);
  }`;

  const FADE_FS = `#version 300 es
  precision mediump float;
  uniform float uKeep; out vec4 o;
  void main(){ o = vec4(0.0, 0.0, 0.0, uKeep); }`;

  const SHOW_FS = `#version 300 es
  precision highp float;
  uniform sampler2D uTrail; uniform vec2 uRes; uniform float uTime;
  in vec2 vUv; out vec4 o;
  float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
  void main(){
    vec3 c = texture(uTrail, vUv).rgb;
    // A cheap halo: the same buffer sampled a little wider, added faintly.
    vec2 px = 2.5 / uRes;
    vec3 g = texture(uTrail, vUv + vec2(px.x, 0.0)).rgb + texture(uTrail, vUv - vec2(px.x, 0.0)).rgb
           + texture(uTrail, vUv + vec2(0.0, px.y)).rgb + texture(uTrail, vUv - vec2(0.0, px.y)).rgb;
    c += g * 0.08;
    c = vec3(1.0) - exp(-c * 1.15);
    vec3 bg = vec3(0.047, 0.055, 0.043);
    vec2 q = vUv - 0.5;
    float vig = 1.0 - smoothstep(0.25, 0.95, length(q * vec2(1.1, 1.0)));
    c = bg * (0.65 + 0.35 * vig) + c * (0.85 + 0.15 * vig);
    c += (hash(vUv * uRes + uTime) - 0.5) / 255.0 * 2.0;
    o = vec4(c, 1.0);
  }`;

  function compile(type, src) {
    const sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh));
    return sh;
  }
  function program(vs, fs) {
    const pr = gl.createProgram();
    gl.attachShader(pr, compile(gl.VERTEX_SHADER, vs));
    gl.attachShader(pr, compile(gl.FRAGMENT_SHADER, fs));
    gl.bindAttribLocation(pr, 0, 'aPos');
    gl.linkProgram(pr);
    if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(pr));
    const u = {};
    const n = gl.getProgramParameter(pr, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i++) { const info = gl.getActiveUniform(pr, i); const name = info.name.replace(/\[0\]$/, ''); u[name] = gl.getUniformLocation(pr, info.name); }
    return { pr, u };
  }

  let P;
  try {
    P = { sim: program(QUAD_VS, SIM_FS), point: program(POINT_VS, POINT_FS), fade: program(QUAD_VS, FADE_FS), show: program(QUAD_VS, SHOW_FS) };
  } catch (e) {
    console.error('[force-field]', e);
    if (ui.fallback) ui.fallback.hidden = false;
    return;
  }

  const quad = gl.createVertexArray();
  gl.bindVertexArray(quad);
  const qb = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, qb);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  const empty = gl.createVertexArray();

  function texture(w, h, internal, format, type, data, linear) {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, internal, w, h, 0, format, type, data || null);
    const f = linear ? gl.LINEAR : gl.NEAREST;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, f);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, f);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  }
  function target(tex) {
    const fb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return ok ? fb : null;
  }

  // Phones start at 65,536 particles unless a shared link says otherwise.
  if (ui.count && !new URLSearchParams(location.search).has('ff-count') && matchMedia('(max-width: 700px)').matches) ui.count.value = 0;

  // ---------------------------------------------------------------------------
  // State
  // ---------------------------------------------------------------------------
  let side = 0, count = 0;
  let state = [], fbs = [], home = null, cur = 0;
  let trail = null, trailFb = null, tw = 0, th = 0;
  let halfX = 1.6;
  let burst = 0, burstAt = [0, 0];
  const pointers = new Map();
  let lastTouch = -1e9;
  let fpsAvg = 60, simTime = 0;

  function sideWanted() {
    const i = K.clamp(Math.round(num(ui.count, 1)), 0, SIDES.length - 1);
    return SIDES[Math.min(i, SIDES.length - 1)];
  }

  // Home figures, in world units: y spans -1..1, x spans -aspect..aspect.
  function makeHome(n, shape, seedText, hx) {
    const r = K.rng(seedText + '/' + shape);
    const out = new Float32Array(n * 4);
    const vel = new Float32Array(n * 2);
    let marks = null;
    if (shape === 'mark') {
      const cv = document.createElement('canvas');
      cv.width = 640; cv.height = 320;
      const c = cv.getContext('2d');
      c.fillStyle = '#fff';
      c.font = '800 300px Inter, ui-sans-serif, system-ui, sans-serif';
      c.textAlign = 'center'; c.textBaseline = 'middle';
      if ('letterSpacing' in c) c.letterSpacing = '-30px';
      c.fillText('ad.', 320, 172);
      const d = c.getImageData(0, 0, 640, 320).data;
      marks = [];
      for (let y = 0; y < 320; y += 1) for (let x = 0; x < 640; x += 1) if (d[(y * 640 + x) * 4 + 3] > 128) marks.push(x, y);
    }
    const arms = 2 + r.int(3), twist = r.range(2.6, 4.2), tilt = r.range(0, Math.PI * 2);
    const sideN = Math.ceil(Math.sqrt(n));
    for (let i = 0; i < n; i++) {
      let x = 0, y = 0, vx = 0, vy = 0, spin = 0;
      const tag = r();
      if (shape === 'galaxy') {
        if (r() < 0.2) {
          const rr = Math.abs(r.gauss()) * 0.16;
          const a = r() * Math.PI * 2;
          x = Math.cos(a) * rr; y = Math.sin(a) * rr;
        } else {
          const t = Math.pow(r(), 0.75);
          const rr = 0.08 + t * 0.86;
          const a = tilt + (r.int(arms) / arms) * Math.PI * 2 + Math.log(rr * 6 + 1) * twist + r.gauss() * (0.07 + 0.1 * t);
          x = Math.cos(a) * rr * 1.15; y = Math.sin(a) * rr * 0.9;
          x += r.gauss() * 0.02; y += r.gauss() * 0.02;
        }
        const rr = Math.hypot(x, y) + 0.05;
        const w = 0.9 / Math.sqrt(rr + 0.15);
        vx = -y / rr * w * 0.35; vy = x / rr * w * 0.35;
        spin = 0.07;
      } else if (shape === 'ring') {
        const a = r() * Math.PI * 2;
        const band = r() < 0.5 ? 0.62 : 0.4;
        const rr = band + r.gauss() * 0.028;
        x = Math.cos(a) * rr * 1.2; y = Math.sin(a) * rr * 1.2;
        spin = band > 0.5 ? 0.12 : -0.2;
        vx = -Math.sin(a) * spin * rr; vy = Math.cos(a) * spin * rr;
      } else if (shape === 'lattice') {
        const gx = i % sideN, gy = Math.floor(i / sideN);
        x = (gx / (sideN - 1) - 0.5) * 1.8 * Math.min(hx, 1.7);
        y = (gy / (sideN - 1) - 0.5) * 1.6;
      } else {
        const k = r.int(marks.length / 2) * 2;
        x = ((marks[k] + r()) / 640 - 0.5) * 2.4;
        y = -((marks[k + 1] + r()) / 320 - 0.5) * 1.2;
      }
      out[i * 4] = x; out[i * 4 + 1] = y; out[i * 4 + 2] = tag; out[i * 4 + 3] = spin;
      vel[i * 2] = vx; vel[i * 2 + 1] = vy;
    }
    // A narrow (portrait) frame is less than the figures' width: shrink the figure,
    // whole, to fit inside the walls. The lattice already spans the frame it is given.
    const reach = { galaxy: 1.12, ring: 0.8, mark: 1.22 }[shape];
    const fit = reach ? Math.min(1, hx * 0.9 / reach) : 1;
    if (fit < 1) {
      for (let i = 0; i < n; i++) {
        out[i * 4] *= fit; out[i * 4 + 1] *= fit;
        vel[i * 2] *= fit; vel[i * 2 + 1] *= fit;
      }
    }
    return { home: out, vel };
  }

  // When the frame changes shape (a phone turned, full screen), the figure is fitted
  // to it again: only the home positions change, the particles stay where they are.
  let homeFor = 0, builtSeed = 'field-2026';
  function refitHome() {
    if (!home || !side) return;
    homeFor = halfX;
    const made = makeHome(count, radio('ff-shape', 'galaxy'), builtSeed, halfX);
    gl.bindTexture(gl.TEXTURE_2D, home);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, side, side, gl.RGBA, gl.FLOAT, made.home);
  }

  function build() {
    const s = sideWanted();
    const shape = radio('ff-shape', 'galaxy');
    const seed = (ui.seed && ui.seed.value) || 'field-2026';
    builtSeed = seed;
    const n = s * s;
    const made = makeHome(n, shape, seed, halfX);
    homeFor = halfX;
    const init = new Float32Array(n * 4);
    const r = K.rng(seed + '/scatter');
    for (let i = 0; i < n; i++) {
      // Born as a haze, then pulled into the figure: the first seconds are a reveal.
      const a = r() * Math.PI * 2, rr = Math.sqrt(r()) * 1.25;
      init[i * 4] = made.home[i * 4] * 0.25 + Math.cos(a) * rr * halfX * 0.8;
      init[i * 4 + 1] = made.home[i * 4 + 1] * 0.25 + Math.sin(a) * rr * 0.8;
      init[i * 4 + 2] = made.vel[i * 2];
      init[i * 4 + 3] = made.vel[i * 2 + 1];
    }
    for (const t of state) gl.deleteTexture(t);
    for (const f of fbs) gl.deleteFramebuffer(f);
    if (home) gl.deleteTexture(home);
    state = [texture(s, s, gl.RGBA32F, gl.RGBA, gl.FLOAT, init), texture(s, s, gl.RGBA32F, gl.RGBA, gl.FLOAT, null)];
    fbs = state.map(target);
    home = texture(s, s, gl.RGBA32F, gl.RGBA, gl.FLOAT, made.home);
    side = s; count = n; cur = 0;
    // A reset starts the same experiment again: the clock drives the wind and the turning figures.
    simTime = 0; burst = 0;
    if (!fbs[0] || !fbs[1]) { if (ui.fallback) ui.fallback.hidden = false; }
    // Reduced motion shows one still frame: let the figure form before it is drawn.
    if (lab.reduced) { lastTouch = performance.now(); for (let i = 0; i < 420; i++) simulate(1 / 60); }
    // The wordmark is drawn with Inter: once the font has arrived, draw the figure again.
    if (shape === 'mark' && document.fonts && !document.fonts.check('800 100px Inter')) {
      document.fonts.load('800 100px Inter').then(() => { if (radio('ff-shape') === 'mark') { build(); lab.draw(); } }, () => {});
    }
    clearTrail();
    lab.refresh();
  }

  function sizeTrail() {
    const w = canvas.width, h = canvas.height;
    if (w === tw && h === th && trail) return;
    if (trail) gl.deleteTexture(trail);
    if (trailFb) gl.deleteFramebuffer(trailFb);
    trail = texture(w, h, gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT, null, true);
    trailFb = target(trail);
    tw = w; th = h;
    clearTrail();
  }
  function clearTrail() {
    trailFilled = false;
    if (!trailFb) return;
    gl.bindFramebuffer(gl.FRAMEBUFFER, trailFb);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  // ---------------------------------------------------------------------------
  // Frame
  // ---------------------------------------------------------------------------
  const ptrData = new Float32Array(16);

  function autopilot(t) {
    // While nobody is touching it, a wandering hand keeps the field alive.
    const idle = (performance.now() - lastTouch) / 1000;
    if (pointers.size || idle < 5) return null;
    const fadeIn = K.clamp((idle - 5) / 2, 0, 1);
    return [Math.sin(t * 0.23) * halfX * 0.62 + Math.sin(t * 0.61) * 0.18, Math.sin(t * 0.31 + 1.3) * 0.55, fadeIn * 0.7];
  }

  function simulate(dt) {
    const tool = TOOLS.indexOf(radio('ff-tool', 'pull'));
    ptrData.fill(0);
    let k = 0;
    for (const p of pointers.values()) { if (k >= 4) break; ptrData.set([p.x, p.y, 1, 1], k * 4); k++; }
    const auto = autopilot(simTime);
    if (auto) ptrData.set([auto[0], auto[1], 1, auto[2]], 0);
    placeRings(auto);

    gl.bindFramebuffer(gl.FRAMEBUFFER, fbs[1 - cur]);
    gl.viewport(0, 0, side, side);
    gl.disable(gl.BLEND);
    gl.useProgram(P.sim.pr);
    const u = P.sim.u;
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, state[cur]); gl.uniform1i(u.uState, 0);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, home); gl.uniform1i(u.uHome, 1);
    gl.uniform2f(u.uHalf, halfX, 1);
    gl.uniform4fv(u.uPtr, ptrData);
    gl.uniform1i(u.uTool, tool < 0 ? 0 : tool);
    gl.uniform1f(u.uStrength, num(ui.strength, 55) / 55);
    gl.uniform1f(u.uMemory, Math.pow(num(ui.memory, 40) / 100, 1.3) * 2.2);
    gl.uniform1f(u.uWind, num(ui.wind, 25) / 100);
    gl.uniform1f(u.uGravity, ui.gravity && ui.gravity.checked ? 1 : 0);
    gl.uniform1f(u.uTime, simTime);
    gl.uniform1f(u.uDt, dt);
    gl.uniform1f(u.uBurst, burst);
    gl.uniform2f(u.uBurstAt, burstAt[0], burstAt[1]);
    gl.bindVertexArray(quad);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    cur = 1 - cur;
    burst = 0;
    simTime += dt;
  }

  let trailFilled = false;
  function render() {
    if (!side) return;
    sizeTrail();
    const W = canvas.width, H = canvas.height;
    const keep = 0.35 + 0.6 * Math.pow(num(ui.trails, 60) / 100, 0.6);
    // While playing: fade what is there and add this frame on top. While paused, the
    // trail is only shown again, except the first time, when one exposure at the
    // brightness the trail would have built up stands in for it.
    const still = !lab.running;
    if (!still || !trailFilled) deposit(W, H, keep, still);
    trailFilled = true;
    composite(W, H);
  }

  function deposit(W, H, keep, still) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, trailFb);
    gl.viewport(0, 0, W, H);
    if (still) { gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT); }
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ZERO, gl.SRC_ALPHA);
    gl.useProgram(P.fade.pr);
    gl.uniform1f(P.fade.u.uKeep, keep);
    gl.bindVertexArray(quad);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    gl.blendFunc(gl.ONE, gl.ONE);
    gl.useProgram(P.point.pr);
    const u = P.point.u;
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, state[cur]); gl.uniform1i(u.uState, 0);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, home); gl.uniform1i(u.uHome, 1);
    gl.uniform1i(u.uSide, side);
    gl.uniform2f(u.uHalf, halfX, 1);
    // Normalise brightness so the picture reads the same at 65k or a million points:
    // the steady state of the trail is gain / (1 - keep) per covered pixel.
    const size = Math.max(1.5, 2.6 * lab.dpr * Math.pow(65536 / count, 0.2));
    const cover = count * size * size * 0.35 / (W * H);
    gl.uniform1f(u.uSize, size);
    gl.uniform1f(u.uGain, 0.42 * (still ? 0.85 : 1 - keep) / Math.max(0.05, cover));
    gl.bindVertexArray(empty);
    gl.drawArrays(gl.POINTS, 0, count);
    gl.disable(gl.BLEND);
  }

  function composite(W, H) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, W, H);
    gl.useProgram(P.show.pr);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, trail); gl.uniform1i(P.show.u.uTrail, 0);
    gl.uniform2f(P.show.u.uRes, W, H);
    gl.uniform1f(P.show.u.uTime, simTime);
    gl.bindVertexArray(quad);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  function placeRings(auto) {
    const list = Array.from(pointers.values());
    if (auto) list.unshift({ x: auto[0], y: auto[1], ghost: true });
    ui.rings.forEach((el, i) => {
      const p = list[i];
      if (!p) { el.classList.remove('on'); return; }
      el.classList.add('on');
      el.classList.toggle('ghost', !!p.ghost);
      el.style.transform = 'translate(' + ((p.x / halfX + 1) / 2 * lab.w) + 'px,' + ((1 - p.y) / 2 * lab.h) + 'px)';
    });
  }

  // ---------------------------------------------------------------------------
  // Input
  // ---------------------------------------------------------------------------
  function world(e) {
    const r = canvas.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width * 2 - 1) * halfX, y: -((e.clientY - r.top) / r.height * 2 - 1) };
  }
  canvas.classList.add('is-touchable');
  canvas.addEventListener('pointerdown', e => {
    if (pointers.size >= 4) return;
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, world(e));
    lastTouch = performance.now();
    if (!lab.running && !lab.reduced) lab.play();
    e.preventDefault();
  });
  canvas.addEventListener('pointermove', e => {
    if (!pointers.has(e.pointerId)) return;
    pointers.set(e.pointerId, world(e));
    lastTouch = performance.now();
  });
  const lift = e => { pointers.delete(e.pointerId); lastTouch = performance.now(); placeRings(null); };
  canvas.addEventListener('pointerup', lift);
  canvas.addEventListener('pointercancel', lift);
  canvas.addEventListener('dblclick', e => { const w = world(e); kick(w.x, w.y, 2.2); });

  // ---------------------------------------------------------------------------
  // Lab wiring
  // ---------------------------------------------------------------------------
  const lab = K.create({
    root, prefix: 'ff', canvas,
    maxDpr: 1.5,
    resize(w, h) {
      halfX = w / h;
      if (!side) build();
      else if (Math.abs(halfX - homeFor) > 0.05) refitHome();
    },
    frame(dt) {
      const sub = dt > 0.03 ? 2 : 1;
      for (let i = 0; i < sub; i++) simulate(Math.min(dt, 1 / 30) / sub * 1.0);
      render();
      fpsAvg += (1 / Math.max(dt, 1e-3) - fpsAvg) * 0.05;
    },
    draw() { if (side) render(); },
    readouts() {
      K.text(ui.strengthValue, String(Math.round(num(ui.strength, 55))));
      K.text(ui.memoryValue, String(Math.round(num(ui.memory, 40))));
      K.text(ui.windValue, String(Math.round(num(ui.wind, 25))));
      K.text(ui.trailsValue, String(Math.round(num(ui.trails, 60))));
      const s = sideWanted();
      K.text(ui.countValue, (s * s).toLocaleString('en-US'));
      K.text(ui.nParticles, count.toLocaleString('en-US'));
      K.text(ui.fps, lab && lab.running ? String(Math.round(fpsAvg)) : '–');
      K.text(ui.toolOut, radio('ff-tool', 'pull'));
      K.text(ui.backend, 'WebGL2 · ' + side + '²');
    }
  });
  if (!lab) return;

  // Save image: draw a fresh frame and copy it in the same task, before the buffer is cleared.
  root._labCapture = () => { render(); return canvas; };

  // A burst from the button or a double click. A stopped field starts; under reduced
  // motion it shows one still, a second and a half after the blast, instead.
  function kick(x, y, strength) {
    burst = strength; burstAt = [x, y];
    lastTouch = performance.now();
    lab.touched();
    if (!lab.running && !lab.reduced) lab.play();
    else if (!lab.running && side) { for (let i = 0; i < 90; i++) simulate(1 / 60); clearTrail(); lab.draw(); }
    lab.refresh();
  }
  if (ui.burst) ui.burst.addEventListener('click', () => kick(0, 0, 2.6));
  if (ui.reset) ui.reset.addEventListener('click', () => { lab.touched(); build(); lab.draw(); });
  // Every rebuild the visitor asks for counts as their action (startup builds do not).
  const rebuild = () => { lab.touched(); build(); lab.draw(); };
  if (ui.reroll) ui.reroll.addEventListener('click', () => { ui.seed.value = K.freshSeed(); rebuild(); });
  if (ui.seed) {
    ui.seed.addEventListener('change', rebuild);
    ui.seed.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); rebuild(); } });
  }
  if (ui.count) { ui.count.addEventListener('input', () => { lab.touched(); lab.refresh(); }); ui.count.addEventListener('change', rebuild); }
  root.querySelectorAll('input[name="ff-shape"]').forEach(el => el.addEventListener('change', rebuild));
  root.querySelectorAll('input[type="range"], input[name="ff-tool"], #ff-gravity').forEach(el => el.addEventListener('input', () => { lab.touched(); lab.refresh(); }));

  // The context can be lost (a driver reset, a background tab on mobile). Rebuild on restore.
  canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); lab.pause(); });
  canvas.addEventListener('webglcontextrestored', () => location.reload());

  window.FN && (window.FN.forceField = { build, get count() { return count; } });
})();
