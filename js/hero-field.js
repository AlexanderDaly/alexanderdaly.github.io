// Hero particle field.
//
// Tens of thousands of GPU particles start life on a Lorenz attractor, peel off
// in a left-to-right wave and assemble into the headline. The cursor parts them
// like water, a click sends a shockwave through the field, and scrolling away
// dissolves the headline back into the attractor.
//
// WebGL2 throughout: particle state lives in float textures that are integrated
// in a fragment shader (GPGPU ping-pong), drawn as additive points into an HDR
// trail buffer, bloomed at quarter resolution and tone-mapped onto the page
// background. Browsers without WebGL2 float render targets, and visitors who
// prefer reduced motion, get the original 2D attractor instead.

(() => {
  'use strict';

  const landing = document.querySelector('.landing');
  const glCanvas = document.getElementById('hero-gl');
  const flatCanvas = document.getElementById('field-canvas');
  const button = document.getElementById('motion-toggle');
  const readout = document.getElementById('hero-readout');
  const hint = document.getElementById('hero-hint');
  const title = document.getElementById('landing-title');
  const fieldArt = landing && landing.querySelector('.field-art');
  const reduceQuery = matchMedia('(prefers-reduced-motion: reduce)');
  if (!landing) return;

  // ---------------------------------------------------------------------------
  // Fallback: the original 2D canvas attractor.
  // ---------------------------------------------------------------------------
  function startFlatAttractor() {
    if (!flatCanvas) return;
    landing.classList.remove('gl-live');
    const ctx = flatCanvas.getContext('2d');
    let paused = reduceQuery.matches, visible = true, frame = 0, angle = .4, width = 0, height = 0;
    let pointer = 0, rotation = 0;
    const points = [];
    let x = .1, y = 0, z = 0;
    for (let i = 0; i < 16000; i++) {
      const dt = .005;
      const dx = 10 * (y - x), dy = x * (28 - z) - y, dz = x * y - 8 / 3 * z;
      x += dx * dt; y += dy * dt; z += dz * dt;
      if (i > 500) points.push([x, y, z - 25]);
    }
    function draw() {
      ctx.clearRect(0, 0, width, height);
      const scale = Math.min(width / 66, height / 68);
      const a = angle + rotation, ca = Math.cos(a), sa = Math.sin(a);
      ctx.lineWidth = .5;
      ctx.strokeStyle = '#35402d';
      for (let i = 0; i < 6; i++) {
        ctx.beginPath(); ctx.ellipse(width * .51, height * .49, scale * (8 + i * 5), scale * (8 + i * 5), 0, 0, Math.PI * 2); ctx.stroke();
      }
      ctx.strokeStyle = '#414934'; ctx.setLineDash([2, 7]);
      ctx.beginPath(); ctx.moveTo(0, height * .49); ctx.lineTo(width, height * .49); ctx.moveTo(width * .51, 35); ctx.lineTo(width * .51, height - 65); ctx.stroke(); ctx.setLineDash([]);
      for (let i = 0; i < points.length; i++) {
        const p = points[i], px = p[0] * ca + p[1] * sa, depth = -p[0] * sa + p[1] * ca;
        const perspective = 95 / (95 + depth);
        const sx = width * .51 + px * scale * perspective;
        const sy = height * .49 - (p[2] + depth * .17) * scale * perspective;
        ctx.fillStyle = i % 5 === 0 ? 'rgba(236,255,182,.75)' : `rgba(183,223,94,${.22 + (depth + 32) / 125})`;
        ctx.fillRect(sx, sy, i % 5 === 0 ? 1.45 : .85, i % 5 === 0 ? 1.45 : .85);
      }
    }
    function resize() {
      const r = flatCanvas.getBoundingClientRect(), dpr = Math.min(devicePixelRatio || 1, 2);
      width = r.width; height = r.height; flatCanvas.width = width * dpr; flatCanvas.height = height * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0); draw();
    }
    function tick() {
      frame = 0;
      if (paused || !visible || document.hidden) return;
      angle += .0018; rotation += (pointer - rotation) * .025; draw();
      frame = requestAnimationFrame(tick);
    }
    function sync() {
      cancelAnimationFrame(frame); frame = 0;
      if (button) {
        button.textContent = paused ? 'Play motion' : 'Pause motion';
        button.setAttribute('aria-pressed', String(paused));
      }
      if (!paused && visible && !document.hidden) frame = requestAnimationFrame(tick);
    }
    flatCanvas.addEventListener('pointermove', event => { if (!paused) pointer = (event.offsetX / width - .5) * .65; });
    flatCanvas.addEventListener('pointerleave', () => { pointer = 0; });
    if (button) button.onclick = () => { paused = !paused; sync(); };
    reduceQuery.addEventListener('change', event => { paused = event.matches; sync(); });
    document.addEventListener('visibilitychange', sync);
    new ResizeObserver(resize).observe(flatCanvas);
    new IntersectionObserver(entries => { visible = entries[0].isIntersecting; sync(); }).observe(flatCanvas);
    resize(); sync();
  }

  if (!glCanvas || !title || !fieldArt || reduceQuery.matches) {
    if (glCanvas) glCanvas.remove();
    startFlatAttractor();
    return;
  }

  const gl = glCanvas.getContext('webgl2', {
    alpha: false, antialias: false, depth: false, stencil: false,
    premultipliedAlpha: false, preserveDrawingBuffer: false, powerPreference: 'high-performance'
  });
  if (!gl || !gl.getExtension('EXT_color_buffer_float')) {
    glCanvas.remove();
    startFlatAttractor();
    return;
  }

  // ---------------------------------------------------------------------------
  // Shaders
  // ---------------------------------------------------------------------------
  const FULLSCREEN_VS = `#version 300 es
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

  // Shared Lorenz projection. Matches the original 2D figure exactly.
  const PROJECT_GLSL = `
uniform vec3 uAttr;   // centre x, centre y (css px), scale
uniform vec2 uRot;    // cos, sin of the view angle
vec3 project(vec3 L) {
  float px = L.x * uRot.x + L.y * uRot.y;
  float depth = -L.x * uRot.y + L.y * uRot.x;
  float persp = 95.0 / (95.0 + depth);
  return vec3(uAttr.x + px * uAttr.z * persp,
              uAttr.y - ((L.z - 25.0) + depth * 0.17) * uAttr.z * persp,
              depth);
}`;

  // Particle binding: 0 = free (attractor), 1 = locked into the headline.
  const BIND_GLSL = `
uniform float uIntro;    // seconds since the headline targets became ready
uniform float uRelease;  // 0..1 scroll dissolve
float bindOf(vec4 home, float releaseAt) {
  float isText = step(0.5, home.z);
  float arrive = smoothstep(home.w, home.w + 0.75, uIntro);
  float leave = smoothstep(releaseAt, releaseAt + 0.22, uRelease);
  return isText * arrive * (1.0 - leave);
}`;

  const UPDATE_FS = `#version 300 es
precision highp float;
precision highp sampler2D;
uniform sampler2D uA;      // pos.xy, vel.xy (css px, px/s)
uniform sampler2D uB;      // lorenz xyz, release threshold
uniform sampler2D uHome;   // home.xy, group, arrival delay
uniform float uDt;
uniform float uTime;
uniform float uLz;
uniform vec4 uMouse;       // x, y, strength, radius
uniform vec2 uMouseVel;
uniform vec4 uShock[4];    // x, y, age, strength
${PROJECT_GLSL}
${BIND_GLSL}
layout(location = 0) out vec4 oA;
layout(location = 1) out vec4 oB;

vec2 flow(vec2 q, float t) {
  // Sum of shears: each term only depends on the other axis, so the field is
  // divergence free and particles swirl instead of bunching up.
  return vec2(sin(q.y * 1.7 + t) + 0.5 * sin(q.y * 3.3 - t * 1.3 + 1.7),
              cos(q.x * 1.9 - t * 0.8) + 0.5 * cos(q.x * 2.9 + t * 1.1 + 0.4));
}

void main() {
  ivec2 ij = ivec2(gl_FragCoord.xy);
  vec4 A = texelFetch(uA, ij, 0);
  vec4 B = texelFetch(uB, ij, 0);
  vec4 H = texelFetch(uHome, ij, 0);
  vec2 p = A.xy;
  vec2 v = A.zw;
  vec3 L = B.xyz;
  vec2 before = project(L).xy;

  for (int s = 0; s < 2; s++) {
    vec3 dL = vec3(10.0 * (L.y - L.x), L.x * (28.0 - L.z) - L.y, L.x * L.y - 2.6666667 * L.z);
    L += dL * (uLz * 0.5);
  }

  // Free particles ride the attractor: the spring also matches the target's
  // velocity, so they track the flow without lagging into a blur.
  vec2 after = project(L).xy;
  vec2 riding = (after - before) / max(uDt, 0.0001);
  float bind = bindOf(H, B.w);
  vec2 target = mix(after, H.xy, bind);
  float k = mix(34.0, 120.0, bind);
  float c = mix(8.0, 9.5, bind);
  vec2 acc = (target - p) * k + (riding * (1.0 - bind) - v) * c;

  acc += flow(p * 0.0065, uTime * 0.35) * mix(22.0, 26.0, bind);

  vec2 d = p - uMouse.xy;
  float dl = length(d) + 0.001;
  float fall = exp(-(dl * dl) / (uMouse.w * uMouse.w)) * uMouse.z;
  acc += (d / dl) * 7600.0 * fall;
  acc += vec2(-d.y, d.x) / dl * 4600.0 * fall;
  acc += uMouseVel * 5.5 * fall;

  for (int i = 0; i < 4; i++) {
    vec4 S = uShock[i];
    if (S.w <= 0.0) continue;
    vec2 e = p - S.xy;
    float el = length(e) + 0.001;
    float ring = S.z * 950.0;
    float bd = (el - ring) / 64.0;
    float band = exp(-bd * bd);
    acc += (e / el) * band * S.w * 36000.0 * exp(-S.z * 1.7);
  }

  v += acc * uDt;
  float sp = length(v);
  if (sp > 4200.0) v *= 4200.0 / sp;
  p += v * uDt;
  oA = vec4(p, v);
  oB = vec4(L, B.w);
}`;

  const POINTS_VS = `#version 300 es
precision highp float;
precision highp sampler2D;
uniform sampler2D uA;
uniform sampler2D uB;
uniform sampler2D uHome;
uniform int uTexW;
uniform vec2 uView;
uniform float uPx;
uniform vec3 uFree;
uniform vec3 uInk;
uniform vec3 uLime;
uniform vec3 uHot;
uniform float uFreeGain; // dims the attractor where it sits behind the copy
${PROJECT_GLSL}
${BIND_GLSL}
out vec3 vCol;
void main() {
  ivec2 ij = ivec2(gl_VertexID % uTexW, gl_VertexID / uTexW);
  vec4 A = texelFetch(uA, ij, 0);
  vec4 B = texelFetch(uB, ij, 0);
  vec4 H = texelFetch(uHome, ij, 0);
  gl_Position = vec4(A.x / uView.x * 2.0 - 1.0, 1.0 - A.y / uView.y * 2.0, 0.0, 1.0);
  float depth = project(B.xyz).z;
  float bind = bindOf(H, B.w);
  float heat = smoothstep(160.0, 1700.0, length(A.zw));
  vec3 free = uFree * (0.4 + clamp((depth + 32.0) / 70.0, 0.0, 0.95)) * uFreeGain;
  vec3 ink = H.z > 1.5 ? uLime : uInk;
  vec3 col = mix(free, ink * 0.62, bind);
  vCol = mix(col, uHot, heat * 0.85) * (0.82 + heat * 0.9);
  gl_PointSize = uPx * mix(0.8, 1.18, bind) * (1.0 + heat * 0.55);
}`;

  const POINTS_FS = `#version 300 es
precision highp float;
in vec3 vCol;
out vec4 o;
void main() {
  vec2 c = gl_PointCoord * 2.0 - 1.0;
  float r = dot(c, c);
  if (r > 1.0) discard;
  float a = 1.0 - r;
  o = vec4(vCol * a * a, 1.0);
}`;

  const FADE_FS = `#version 300 es
precision highp float;
out vec4 o;
void main() { o = vec4(0.0); }`;

  const DOWN_FS = `#version 300 es
precision highp float;
uniform sampler2D uSrc;
uniform vec2 uInv;      // 1 / destination size
uniform vec2 uSrcInv;   // 1 / source size
out vec4 o;
void main() {
  vec2 uv = gl_FragCoord.xy * uInv;
  vec2 t = uSrcInv;
  vec3 c = texture(uSrc, uv + vec2(-t.x, -t.y)).rgb + texture(uSrc, uv + vec2(t.x, -t.y)).rgb
         + texture(uSrc, uv + vec2(-t.x, t.y)).rgb + texture(uSrc, uv + vec2(t.x, t.y)).rgb;
  o = vec4(c * 0.25, 1.0);
}`;

  const BLUR_FS = `#version 300 es
precision highp float;
uniform sampler2D uSrc;
uniform vec2 uInv;
uniform vec2 uDir;      // texel step in uv
out vec4 o;
void main() {
  vec2 uv = gl_FragCoord.xy * uInv;
  vec3 c = texture(uSrc, uv).rgb * 0.2270270;
  c += (texture(uSrc, uv + uDir * 1.3846153).rgb + texture(uSrc, uv - uDir * 1.3846153).rgb) * 0.3162162;
  c += (texture(uSrc, uv + uDir * 3.2307692).rgb + texture(uSrc, uv - uDir * 3.2307692).rgb) * 0.0702702;
  o = vec4(c, 1.0);
}`;

  const COMPOSITE_FS = `#version 300 es
precision highp float;
uniform sampler2D uTrail;
uniform sampler2D uBloom;
uniform vec2 uRes;       // device px
uniform float uDpr;
uniform vec3 uBg;
uniform vec3 uLime;
uniform vec3 uRing;
uniform vec3 uAttr;
uniform vec4 uBox;       // field-art box: x0, y0, x1, y1 (css px)
uniform vec4 uMouse;
uniform vec4 uShock[4];
uniform float uTime;
uniform float uFade;     // css px of soft fade at the bottom edge
out vec4 o;
float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
float line(float d, float w) { return 1.0 - smoothstep(0.0, w, abs(d)); }
void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  vec2 q = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y) / uDpr;
  vec3 col = uBg;

  // Instrument framing around the attractor: concentric rings and a dashed cross.
  float inBox = step(uBox.x, q.x) * step(q.x, uBox.z) * step(uBox.y, q.y) * step(q.y, uBox.w);
  float dc = length(q - uAttr.xy);
  float rings = 0.0;
  for (int i = 0; i < 6; i++) rings += line(dc - uAttr.z * (8.0 + float(i) * 5.0), 0.75);
  float dashX = step(fract(q.x / 9.0), 0.24);
  float dashY = step(fract(q.y / 9.0), 0.24);
  float cross = line(q.y - uAttr.y, 0.6) * dashX + line(q.x - uAttr.x, 0.6) * dashY
              * step(uBox.y + 35.0, q.y) * step(q.y, uBox.w - 65.0);
  col = mix(col, uRing, clamp(rings * 0.55 + cross * 0.5, 0.0, 1.0) * inBox);

  // A faint lamp that follows the cursor.
  vec2 m = q - uMouse.xy;
  col += uLime * 0.05 * exp(-dot(m, m) / (150.0 * 150.0)) * min(uMouse.z, 1.0);

  // Shockwave rings.
  for (int i = 0; i < 4; i++) {
    vec4 S = uShock[i];
    if (S.w <= 0.0) continue;
    float ring = S.z * 950.0;
    float rd = (length(q - S.xy) - ring) / 4.0;
    float w = exp(-rd * rd) * exp(-S.z * 2.4);
    col += uLime * w * 0.35 * S.w;
  }

  vec3 glow = texture(uTrail, uv).rgb + texture(uBloom, uv).rgb * vec3(0.64, 0.78, 0.48);
  glow = vec3(1.0) - exp(-glow * 1.15);
  float fade = smoothstep(0.0, uFade, uRes.y / uDpr - q.y);
  col += glow * fade;

  col += (hash(gl_FragCoord.xy + fract(uTime) * 61.0) - 0.5) * (2.0 / 255.0);
  o = vec4(col, 1.0);
}`;

  // ---------------------------------------------------------------------------
  // GL helpers
  // ---------------------------------------------------------------------------
  function compile(type, source) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      throw new Error(gl.getShaderInfoLog(shader) || 'shader compile failed');
    }
    return shader;
  }

  function program(vs, fs, samplers) {
    const p = gl.createProgram();
    gl.attachShader(p, compile(gl.VERTEX_SHADER, vs));
    gl.attachShader(p, compile(gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
      throw new Error(gl.getProgramInfoLog(p) || 'program link failed');
    }
    const u = {};
    const count = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < count; i++) {
      const info = gl.getActiveUniform(p, i);
      u[info.name.replace(/\[0\]$/, '')] = gl.getUniformLocation(p, info.name);
    }
    gl.useProgram(p);
    (samplers || []).forEach((name, unit) => { if (u[name]) gl.uniform1i(u[name], unit); });
    // Uniforms the compiler optimised away resolve to null, which WebGL ignores.
    return { p, u: new Proxy(u, { get: (target, key) => (key in target ? target[key] : null) }) };
  }

  function texture(w, h, internal, format, type, filter, data) {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, internal, w, h, 0, format, type, data || null);
    return t;
  }

  function framebuffer(textures) {
    const f = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    textures.forEach((t, i) => gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, t, 0));
    gl.drawBuffers(textures.map((_, i) => gl.COLOR_ATTACHMENT0 + i));
    const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
    if (status !== gl.FRAMEBUFFER_COMPLETE) throw new Error('framebuffer incomplete: ' + status);
    return f;
  }

  const stateTexture = data => texture(TEX_W, TEX_H, gl.RGBA32F, gl.RGBA, gl.FLOAT, gl.NEAREST, data);
  const glowTexture = (w, h) => texture(w, h, gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT, gl.LINEAR, null);

  // ---------------------------------------------------------------------------
  // Sizing and particle budget
  // ---------------------------------------------------------------------------
  const coarse = matchMedia('(pointer: coarse)').matches;
  const small = Math.min(innerWidth, innerHeight) < 700 || coarse;
  const weak = (navigator.hardwareConcurrency || 8) <= 4;
  const TEX_W = 256;
  const TEX_H = small ? 96 : weak ? 160 : 256;
  const COUNT = TEX_W * TEX_H;

  const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255);
  const COLORS = {
    bg: hex('#10120f'), ring: hex('#2c3526'), lime: hex('#d2f768'),
    ink: hex('#f1f2e9'), free: hex('#b7df5e'), hot: hex('#f6ffd8')
  };

  let cssW = 1, cssH = 1, dpr = 1, devW = 1, devH = 1, quality = 1;
  let attr = [0, 0, 1], box = [0, 0, 0, 0], freeGain = 1;

  // ---------------------------------------------------------------------------
  // GPU resources
  // ---------------------------------------------------------------------------
  let progUpdate, progPoints, progFade, progDown, progBlur, progComposite;
  let stateA = [], stateB = [], stateFbo = [], homeTex = null, cur = 0;
  let trailTex = null, trailFbo = null, bloomTex = [], bloomFbo = [], bloomW = 1, bloomH = 1;

  function buildPrograms() {
    progUpdate = program(FULLSCREEN_VS, UPDATE_FS, ['uA', 'uB', 'uHome']);
    progPoints = program(POINTS_VS, POINTS_FS, ['uA', 'uB', 'uHome']);
    progFade = program(FULLSCREEN_VS, FADE_FS);
    progDown = program(FULLSCREEN_VS, DOWN_FS, ['uSrc']);
    progBlur = program(FULLSCREEN_VS, BLUR_FS, ['uSrc']);
    progComposite = program(FULLSCREEN_VS, COMPOSITE_FS, ['uTrail', 'uBloom']);
  }

  // ---------------------------------------------------------------------------
  // Initial particle state: scattered along a Lorenz trajectory.
  // ---------------------------------------------------------------------------
  let seed = 20261214;
  const random = () => {
    seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  function projectCpu(L, angle) {
    const ca = Math.cos(angle), sa = Math.sin(angle);
    const px = L[0] * ca + L[1] * sa, depth = -L[0] * sa + L[1] * ca;
    const persp = 95 / (95 + depth);
    return [attr[0] + px * attr[2] * persp, attr[1] - ((L[2] - 25) + depth * 0.17) * attr[2] * persp];
  }

  function buildState() {
    const trajectory = [];
    let x = 0.1, y = 0, z = 0;
    const steps = 24000;
    for (let i = 0; i < steps; i++) {
      const dx = 10 * (y - x), dy = x * (28 - z) - y, dz = x * y - 8 / 3 * z;
      x += dx * 0.005; y += dy * 0.005; z += dz * 0.005;
      if (i > 600) trajectory.push([x, y, z]);
    }
    const a = new Float32Array(COUNT * 4);
    const b = new Float32Array(COUNT * 4);
    for (let i = 0; i < COUNT; i++) {
      const t = trajectory[Math.floor(random() * trajectory.length)];
      const L = [t[0] + (random() - 0.5) * 0.6, t[1] + (random() - 0.5) * 0.6, t[2] + (random() - 0.5) * 0.6];
      const p = projectCpu(L, angle);
      a.set([p[0], p[1], 0, 0], i * 4);
      b.set([L[0], L[1], L[2], random() * 0.72], i * 4);
    }
    for (let k = 0; k < 2; k++) {
      stateA[k] = stateTexture(a);
      stateB[k] = stateTexture(b);
      stateFbo[k] = framebuffer([stateA[k], stateB[k]]);
    }
    homeTex = stateTexture(new Float32Array(COUNT * 4));
  }

  // ---------------------------------------------------------------------------
  // Headline targets: render each glyph exactly where the DOM placed it, then
  // hand every lit pixel to a particle.
  // ---------------------------------------------------------------------------
  let introReady = false, intro = -1;

  function sampleHeadline() {
    const canvasRect = glCanvas.getBoundingClientRect();
    const lines = title.querySelectorAll('.line');
    const off = document.createElement('canvas');
    off.width = Math.max(1, Math.ceil(cssW));
    off.height = Math.max(1, Math.ceil(cssH));
    const c2 = off.getContext('2d', { willReadFrequently: true });
    c2.textBaseline = 'alphabetic';
    const range = document.createRange();
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;

    lines.forEach(line => {
      const lime = !!line.querySelector('em');
      const styleEl = line.querySelector('em') || line;
      const s = getComputedStyle(styleEl);
      c2.font = `${s.fontStyle} ${s.fontWeight} ${s.fontSize} ${s.fontFamily}`;
      c2.fillStyle = lime ? '#00ff00' : '#ff0000';
      const metrics = c2.measureText('Hxgp');
      const ascent = metrics.fontBoundingBoxAscent || parseFloat(s.fontSize) * 0.93;
      const walker = document.createTreeWalker(line, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const text = node.textContent;
        for (let i = 0; i < text.length; i++) {
          if (!text[i].trim()) continue;
          range.setStart(node, i);
          range.setEnd(node, i + 1);
          const r = range.getBoundingClientRect();
          if (!r.width) continue;
          const x = r.left - canvasRect.left, y = r.top - canvasRect.top;
          c2.fillText(text[i], x, y + ascent);
          x0 = Math.min(x0, x); y0 = Math.min(y0, y);
          x1 = Math.max(x1, r.right - canvasRect.left); y1 = Math.max(y1, r.bottom - canvasRect.top);
        }
      }
    });
    if (!Number.isFinite(x0)) return false;

    const bx = Math.max(0, Math.floor(x0 - 24)), by = Math.max(0, Math.floor(y0 - 8));
    const bw = Math.min(off.width - bx, Math.ceil(x1 - x0 + 48)), bh = Math.min(off.height - by, Math.ceil(y1 - y0 + 16));
    if (bw <= 0 || bh <= 0) return false;
    const pixels = c2.getImageData(bx, by, bw, bh).data;
    const candidates = [];
    for (let j = 0; j < bh; j++) {
      for (let i = 0; i < bw; i++) {
        const o = (j * bw + i) * 4;
        if (pixels[o] > 140) candidates.push(bx + i, by + j, 1);
        else if (pixels[o + 1] > 140) candidates.push(bx + i, by + j, 2);
      }
    }
    const n = candidates.length / 3;
    if (!n) return false;

    const textCount = Math.min(Math.round(COUNT * 0.56), Math.round(n * 1.25));
    const order = new Uint32Array(n);
    for (let i = 0; i < n; i++) order[i] = i;
    for (let i = n - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      const t = order[i]; order[i] = order[j]; order[j] = t;
    }
    const home = new Float32Array(COUNT * 4);
    const span = Math.max(1, x1 - x0);
    for (let i = 0; i < COUNT; i++) {
      if (i < textCount) {
        const c = order[i % n] * 3;
        const hx = candidates[c] + random() - 0.5, hy = candidates[c + 1] + random() - 0.5;
        const delay = 0.15 + 1.2 * (hx - x0) / span + random() * 0.35;
        home.set([hx, hy, candidates[c + 2], delay], i * 4);
      } else {
        home.set([0, 0, 0, 0], i * 4);
      }
    }
    gl.bindTexture(gl.TEXTURE_2D, homeTex);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, TEX_W, TEX_H, gl.RGBA, gl.FLOAT, home);
    return true;
  }

  // ---------------------------------------------------------------------------
  // Layout
  // ---------------------------------------------------------------------------
  function measureLayout() {
    const page = document.documentElement;
    const landingRect = landing.getBoundingClientRect();
    cssW = Math.max(1, page.clientWidth);
    cssH = Math.max(1, Math.ceil(landingRect.bottom + scrollY));
    glCanvas.style.height = cssH + 'px';
    const canvasRect = glCanvas.getBoundingClientRect();
    const art = fieldArt.getBoundingClientRect();
    const left = art.left - canvasRect.left, top = art.top - canvasRect.top;
    box = [left, top, left + art.width, top + art.height];
    attr = [left + art.width * 0.51, top + art.height * 0.49, Math.min(art.width / 66, art.height / 68)];
    // On tablets the figure sits behind the copy (see field-notes.css), so it glows less there.
    freeGain = cssW <= 1000 && cssW > 650 ? 0.55 : 1;
  }

  function allocateGlow() {
    dpr = Math.min(devicePixelRatio || 1, 1.5) * quality;
    devW = Math.max(1, Math.round(cssW * dpr));
    devH = Math.max(1, Math.round(cssH * dpr));
    glCanvas.width = devW;
    glCanvas.height = devH;
    [trailTex, ...bloomTex].forEach(t => t && gl.deleteTexture(t));
    [trailFbo, ...bloomFbo].forEach(f => f && gl.deleteFramebuffer(f));
    trailTex = glowTexture(devW, devH);
    trailFbo = framebuffer([trailTex]);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    bloomW = Math.max(1, devW >> 2);
    bloomH = Math.max(1, devH >> 2);
    bloomTex = [glowTexture(bloomW, bloomH), glowTexture(bloomW, bloomH)];
    bloomFbo = bloomTex.map(t => framebuffer([t]));
  }

  let layoutTimer = 0, lastLayoutKey = '';
  function relayout(force) {
    measureLayout();
    const key = [cssW, cssH, Math.round(box[0]), Math.round(box[1]), Math.round(box[2]), Math.round(box[3])].join(':');
    if (!force && key === lastLayoutKey) return;
    lastLayoutKey = key;
    allocateGlow();
    if (sampleHeadline() && !introReady) {
      introReady = true;
      intro = 0;
      landing.classList.add('gl-live');
    }
    if (!running) renderFrame(0);
  }

  // ---------------------------------------------------------------------------
  // Interaction
  // ---------------------------------------------------------------------------
  const mouse = { x: -9999, y: -9999, on: 0, target: 0, vx: 0, vy: 0, lastT: 0 };
  const shocks = [];
  let angle = 0.4, pointerTilt = 0, tilt = 0;

  function toCanvas(event) {
    const r = glCanvas.getBoundingClientRect();
    return [event.clientX - r.left, event.clientY - r.top, r];
  }

  function inField(x, y) { return x >= 0 && y >= 0 && x <= cssW && y <= cssH; }

  document.addEventListener('pointermove', event => {
    const [x, y] = toCanvas(event);
    const now = performance.now();
    if (!inField(x, y)) { mouse.target = 0; return; }
    if (mouse.lastT && mouse.target) {
      const dt = Math.max(1, now - mouse.lastT) / 1000;
      mouse.vx += ((x - mouse.x) / dt - mouse.vx) * 0.35;
      mouse.vy += ((y - mouse.y) / dt - mouse.vy) * 0.35;
    }
    mouse.x = x; mouse.y = y; mouse.lastT = now;
    mouse.target = event.pointerType === 'touch' ? 0.85 : 1;
    pointerTilt = (x / cssW - 0.5) * 0.65;
  }, { passive: true });

  const release = () => { mouse.target = 0; mouse.lastT = 0; };
  document.addEventListener('pointerleave', release);
  document.addEventListener('pointercancel', release);
  document.addEventListener('pointerup', event => { if (event.pointerType === 'touch') release(); });
  window.addEventListener('blur', release);

  // A mouse fires the shockwave on press; touch waits for a real tap (click)
  // so that starting a scroll gesture never sets one off.
  function shockwave(event) {
    if (event.target.closest('a, button, input, label, select, textarea')) return;
    const [x, y] = toCanvas(event);
    if (!inField(x, y)) return;
    if (shocks.length >= 4) shocks.shift();
    shocks.push({ x, y, age: 0, strength: small ? 0.7 : 1 });
    if (!running && !paused) start();
  }
  document.addEventListener('pointerdown', event => {
    if (event.pointerType === 'mouse' && event.button === 0) shockwave(event);
  });
  document.addEventListener('click', event => {
    if (event.pointerType !== 'mouse' && !(event.pointerType === undefined && matchMedia('(hover: hover)').matches)) shockwave(event);
  });

  // ---------------------------------------------------------------------------
  // Frame
  // ---------------------------------------------------------------------------
  let running = false, paused = false, inView = true, raf = 0, last = 0, time = 0;
  let fpsFrames = 0, fpsTime = 0, fpsShown = 0, slowSeconds = 0;
  const shockData = new Float32Array(16);
  const BLOOM_SPREAD = [0.9, 1.4, 2.0];

  function scrollRelease() {
    const h = landing.offsetHeight || 1;
    return Math.min(1, Math.max(0, scrollY / (h * 0.62)));
  }

  function setShared(u, rel) {
    gl.uniform3f(u.uAttr, attr[0], attr[1], attr[2] * (1 + rel * 0.35));
    gl.uniform2f(u.uRot, Math.cos(angle + tilt), Math.sin(angle + tilt));
    gl.uniform1f(u.uIntro, introReady ? intro : -10);
    gl.uniform1f(u.uRelease, rel);
  }

  function renderFrame(dt) {
    const rel = scrollRelease();
    shockData.fill(0);
    shocks.forEach((s, i) => shockData.set([s.x, s.y, s.age, s.strength], i * 4));

    gl.disable(gl.BLEND);

    if (dt > 0) {
      const u = progUpdate.u;
      gl.useProgram(progUpdate.p);
      gl.bindFramebuffer(gl.FRAMEBUFFER, stateFbo[1 - cur]);
      gl.viewport(0, 0, TEX_W, TEX_H);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, stateA[cur]);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, stateB[cur]);
      gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, homeTex);
      setShared(u, rel);
      gl.uniform1f(u.uDt, dt);
      gl.uniform1f(u.uTime, time);
      gl.uniform1f(u.uLz, Math.min(0.012, dt * 0.27));
      gl.uniform4f(u.uMouse, mouse.x, mouse.y, mouse.on, small ? 70 : 105);
      gl.uniform2f(u.uMouseVel, mouse.vx, mouse.vy);
      gl.uniform4fv(u.uShock, shockData);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      cur = 1 - cur;
    }

    // Fade the trail buffer (or clear it for a still frame), then splat the
    // particles additively on top.
    gl.bindFramebuffer(gl.FRAMEBUFFER, trailFbo);
    gl.viewport(0, 0, devW, devH);
    if (dt > 0) {
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ZERO, gl.CONSTANT_ALPHA);
      gl.blendColor(0, 0, 0, Math.pow(0.66, dt * 60));
      gl.useProgram(progFade.p);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    } else {
      gl.clearColor(0, 0, 0, 1);
      gl.clear(gl.COLOR_BUFFER_BIT);
    }
    const p = progPoints.u;
    gl.useProgram(progPoints.p);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, stateA[cur]);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, stateB[cur]);
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, homeTex);
    setShared(p, rel);
    gl.uniform1i(p.uTexW, TEX_W);
    gl.uniform2f(p.uView, cssW, cssH);
    gl.uniform1f(p.uPx, (small ? 2.1 : 2.3) * dpr);
    gl.uniform3fv(p.uFree, COLORS.free);
    gl.uniform3fv(p.uInk, COLORS.ink);
    gl.uniform3fv(p.uLime, COLORS.lime);
    gl.uniform3fv(p.uHot, COLORS.hot);
    gl.uniform1f(p.uFreeGain, freeGain);
    gl.enable(gl.BLEND);
    gl.drawArrays(gl.POINTS, 0, COUNT);
    gl.disable(gl.BLEND);

    // Bloom: quarter-res downsample, separable blur.
    gl.useProgram(progDown.p);
    gl.bindFramebuffer(gl.FRAMEBUFFER, bloomFbo[0]);
    gl.viewport(0, 0, bloomW, bloomH);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, trailTex);
    gl.uniform2f(progDown.u.uInv, 1 / bloomW, 1 / bloomH);
    gl.uniform2f(progDown.u.uSrcInv, 1 / devW, 1 / devH);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    gl.useProgram(progBlur.p);
    gl.uniform2f(progBlur.u.uInv, 1 / bloomW, 1 / bloomH);
    for (const spread of BLOOM_SPREAD) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, bloomFbo[1]);
      gl.bindTexture(gl.TEXTURE_2D, bloomTex[0]);
      gl.uniform2f(progBlur.u.uDir, spread / bloomW, 0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.bindFramebuffer(gl.FRAMEBUFFER, bloomFbo[0]);
      gl.bindTexture(gl.TEXTURE_2D, bloomTex[1]);
      gl.uniform2f(progBlur.u.uDir, 0, spread / bloomH);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    const c = progComposite.u;
    gl.useProgram(progComposite.p);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, devW, devH);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, trailTex);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, bloomTex[0]);
    gl.uniform2f(c.uRes, devW, devH);
    gl.uniform1f(c.uDpr, dpr);
    gl.uniform3fv(c.uBg, COLORS.bg);
    gl.uniform3fv(c.uLime, COLORS.lime);
    gl.uniform3fv(c.uRing, COLORS.ring);
    gl.uniform3f(c.uAttr, attr[0], attr[1], attr[2]);
    gl.uniform4f(c.uBox, box[0], box[1], box[2], box[3]);
    gl.uniform4f(c.uMouse, mouse.x, mouse.y, mouse.on, 0);
    gl.uniform4fv(c.uShock, shockData);
    gl.uniform1f(c.uTime, time);
    gl.uniform1f(c.uFade, 150);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  function tick(now) {
    raf = 0;
    if (!running) return;
    const dt = Math.min(1 / 30, Math.max(0, (now - last) / 1000));
    last = now;
    time += dt;
    if (introReady) intro += dt;
    angle += dt * 0.108;
    tilt += (pointerTilt * mouse.on - tilt) * Math.min(1, dt * 1.5);
    mouse.on += (mouse.target - mouse.on) * Math.min(1, dt * 6);
    const decay = Math.pow(0.02, dt);
    mouse.vx *= decay; mouse.vy *= decay;
    for (let i = shocks.length - 1; i >= 0; i--) {
      shocks[i].age += dt;
      if (shocks[i].age > 2.2) shocks.splice(i, 1);
    }

    renderFrame(dt);

    fpsFrames++;
    fpsTime += dt;
    if (fpsTime >= 0.5) {
      const fps = Math.round(fpsFrames / fpsTime);
      if (fps !== fpsShown && readout) {
        readout.textContent = `${COUNT.toLocaleString('en-US')} particles · ${fps} fps`;
      }
      fpsShown = fps;
      slowSeconds = fps < 40 ? slowSeconds + fpsTime : 0;
      fpsFrames = 0;
      fpsTime = 0;
      if (slowSeconds > 2.5 && quality > 0.6) {
        quality *= 0.8;
        slowSeconds = 0;
        allocateGlow();
      }
    }
    raf = requestAnimationFrame(tick);
  }

  function start() {
    if (running || paused || !inView || document.hidden) return;
    running = true;
    last = performance.now();
    raf = requestAnimationFrame(tick);
  }

  function stop() {
    running = false;
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
  }

  function syncButton() {
    if (!button) return;
    button.textContent = paused ? 'Play motion' : 'Pause motion';
    button.setAttribute('aria-pressed', String(paused));
  }

  // ---------------------------------------------------------------------------
  // Boot
  // ---------------------------------------------------------------------------
  let lost = false;
  function fallBack(reason) {
    if (lost) return;
    lost = true;
    stop();
    if (reason) console.warn('[hero-field] falling back to 2D:', reason);
    glCanvas.remove();
    if (hint) hint.hidden = true;
    startFlatAttractor();
  }

  try {
    buildPrograms();
    measureLayout();
    buildState();
    allocateGlow();
  } catch (error) {
    fallBack(error && error.message);
    return;
  }

  glCanvas.addEventListener('webglcontextlost', event => { event.preventDefault(); fallBack('context lost'); });

  if (button) {
    button.addEventListener('click', () => {
      paused = !paused;
      syncButton();
      if (paused) stop(); else start();
    });
  }
  reduceQuery.addEventListener('change', event => {
    paused = event.matches;
    syncButton();
    if (paused) stop(); else start();
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden) stop(); else start(); });
  new IntersectionObserver(entries => {
    inView = entries.some(entry => entry.isIntersecting);
    if (inView) start(); else stop();
  }, { rootMargin: '80px' }).observe(glCanvas);

  const scheduleLayout = () => {
    clearTimeout(layoutTimer);
    layoutTimer = setTimeout(() => relayout(false), 120);
  };
  new ResizeObserver(scheduleLayout).observe(landing);
  window.addEventListener('resize', scheduleLayout);

  if (hint) {
    hint.textContent = coarse ? 'Tap anywhere up here to send a shockwave.' : 'Go on, touch the headline. Click for a shockwave.';
    hint.hidden = false;
  }
  if (readout) readout.textContent = `${COUNT.toLocaleString('en-US')} particles · assembling`;
  syncButton();

  // Wait (briefly) for web fonts so the particles land on the real glyphs.
  const fontsReady = document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve();
  Promise.race([fontsReady, new Promise(resolve => setTimeout(resolve, 1200))]).then(() => relayout(true));
  if (document.fonts && document.fonts.addEventListener) {
    document.fonts.addEventListener('loadingdone', () => relayout(true));
  }

  start();
})();
