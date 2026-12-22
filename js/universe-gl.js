// The universe renderer.
//
// The seed that grows every drawing on this site also describes a place: a black
// hole, the disc of matter falling into it, and twelve worlds, one for each thing
// worth visiting here. This file knows how to describe that place (UV.make) and how
// to draw it (UV.renderer). It has no input, no game and no page in it, so the home
// page can use it as a window and /universe.html can use it as a world.
//
// How a frame is made:
//   1. Sky. One fragment shader. Every pixel fires a photon. Near the hole its path is
//      integrated step by step through the Schwarzschild bending term, so the disc's far
//      side lifts over the top and stars and planets smear into rings with no special
//      cases. Planets are analytic spheres, hit by the bent ray like everything else.
//   2. Craft. Real triangles, multisampled, drawn on top in the ship's own small units.
//   3. Light. Beams, sparks and dust, added in high dynamic range.
//   4. Bloom, tone curve, a little grain.

(() => {
  'use strict';

  const UV = window.UV = window.UV || {};
  const TAU = Math.PI * 2;

  // ---------------------------------------------------------------------------
  // What a universe is
  // ---------------------------------------------------------------------------
  // The twelve worlds are the same everywhere (they are the site). The seed decides
  // where they hang, how big they are, and the colour of the light they hang in.
  UV.WORLDS = [
    { id: 'neurofhe', type: 0, name: 'NeuroFHE Relay', kind: 'Case study', href: '/work/neurofhe-ener.html', text: 'A world that computes in ciphertext. Its surface changes all day and never says why.', a: [0.02, 0.09, 0.075], b: [0.30, 0.90, 0.66], atm: [0.20, 0.75, 0.58] },
    { id: 'golem', type: 1, name: 'Golem Harness', kind: 'Case study', href: '/work/golem-harness.html', text: 'Fired clay over something bright. Nothing gets in without a signature.', a: [0.17, 0.12, 0.08], b: [0.95, 0.72, 0.22], atm: [0.55, 0.40, 0.20] },
    { id: 'vectors', type: 2, name: 'GPU Force Field', kind: 'Experiment', href: '/projects.html#vectors', text: 'A gas giant that remembers its shape. Put a hand in and stir.', a: [0.10, 0.17, 0.04], b: [0.72, 0.95, 0.28], atm: [0.50, 0.85, 0.22], ring: 1 },
    { id: 'walk', type: 3, name: 'Random Walk Lab', kind: 'Experiment', href: '/projects.html#random-walk', text: 'Terraces cut by sixty-five thousand walkers with no plan.', a: [0.10, 0.13, 0.13], b: [0.62, 0.92, 0.72], atm: [0.32, 0.55, 0.48] },
    { id: 'eco', type: 4, name: 'Firefly Meadow', kind: 'Experiment', href: '/projects.html#ecosystem', text: 'Always dusk. Watch the dark side long enough and it starts to agree with itself.', a: [0.018, 0.045, 0.03], b: [0.90, 1.0, 0.40], atm: [0.12, 0.34, 0.22] },
    { id: 'uniform', type: 5, name: 'Flat to Bell', kind: 'Experiment', href: '/projects.html#uniform', text: 'Every latitude is an average. That is why the equator won.', a: [0.10, 0.10, 0.09], b: [0.93, 0.90, 0.72], atm: [0.60, 0.58, 0.42], ring: 1 },
    { id: 'chamber', type: 6, name: 'Cloud Chamber', kind: 'Experiment', href: '/projects.html#chamber', text: 'Permanent fog, scratched by things too small to see.', a: [0.07, 0.10, 0.13], b: [0.70, 0.82, 0.90], atm: [0.42, 0.62, 0.80] },
    { id: 'blind', type: 7, name: 'Blind Arithmetic', kind: 'Experiment', href: '/projects.html#blind', text: 'Black glass over a lattice. You can add here. You cannot look.', a: [0.012, 0.014, 0.022], b: [0.42, 0.52, 1.0], atm: [0.28, 0.32, 0.85] },
    { id: 'note', type: 8, name: 'From idea to reference design', kind: 'Research note', href: '/posts/neurofhe-ener-progress.html', text: 'The small ice moon where the NeuroFHE notes are kept.', a: [0.26, 0.33, 0.36], b: [0.80, 0.94, 0.96], atm: [0.40, 0.65, 0.72] },
    { id: 'measure', type: 9, name: 'Transition rules as measure constructors', kind: 'Essay', href: '/posts/transition-rules-measure-constructors.html', text: 'Someone has already surveyed this one. The contour lines go all the way round.', a: [0.62, 0.60, 0.49], b: [0.05, 0.065, 0.045], atm: [0.70, 0.66, 0.48] },
    { id: 'funnels', type: 10, name: 'Gundam’s funnels as defensive drones', kind: 'Essay', href: '/posts/gundam-funnels-defensive-drones.html', text: 'An armoured world that takes point defence seriously. The Interceptor range is nearby.', a: [0.15, 0.16, 0.16], b: [1.0, 0.52, 0.12], atm: [0.70, 0.38, 0.14] },
    { id: 'elegy', type: 11, name: 'Elegy for a broken build', kind: 'Verse', href: '/posts/elegy-for-a-broken-build.html', text: 'Still burning. The build has been red here for as long as anyone remembers.', a: [0.05, 0.024, 0.02], b: [1.0, 0.24, 0.05], atm: [0.95, 0.26, 0.08] }
  ];

  // hot and cool colour the disc; nebA and nebB colour the sky. Linear light.
  const PALETTES = [
    { name: 'lime', hot: [1.0, 1.0, 0.66], cool: [0.42, 0.80, 0.10], nebA: [0.16, 0.34, 0.08], nebB: [0.02, 0.17, 0.19] },
    { name: 'amber', hot: [1.0, 0.86, 0.60], cool: [1.0, 0.30, 0.05], nebA: [0.42, 0.13, 0.05], nebB: [0.05, 0.09, 0.26] },
    { name: 'ice', hot: [0.82, 0.95, 1.0], cool: [0.12, 0.45, 0.95], nebA: [0.05, 0.20, 0.38], nebB: [0.20, 0.07, 0.30] },
    { name: 'rose', hot: [1.0, 0.83, 0.78], cool: [0.98, 0.16, 0.30], nebA: [0.38, 0.06, 0.18], nebB: [0.05, 0.17, 0.24] },
    { name: 'violet', hot: [0.95, 0.86, 1.0], cool: [0.46, 0.18, 0.98], nebA: [0.21, 0.07, 0.42], nebB: [0.03, 0.22, 0.24] },
    { name: 'copper', hot: [1.0, 0.93, 0.74], cool: [0.90, 0.46, 0.10], nebA: [0.08, 0.27, 0.24], nebB: [0.32, 0.13, 0.05] }
  ];

  UV.make = FN => {
    const r = FN.rng('universe');
    const pal = PALETTES[Math.floor(r() * PALETTES.length)];
    const spin = r() * TAU;
    const order = UV.WORLDS.map((w, i) => [r(), i]).sort((a, b) => a[0] - b[0]).map(p => p[1]);
    const worlds = new Array(12);
    order.forEach((w, slot) => {
      const angle = spin + slot * 2.399963 + (r() - 0.5) * 0.35;
      const dist = 36 + slot * 5.6 + r() * 4;
      const world = UV.WORLDS[w];
      const lift = (r() - 0.5) * 0.62;
      const size = world.ring ? 3 + r() * 1.3 : world.id === 'note' ? 1.3 : 1.9 + r() * 1.9;
      const tilt = 0.25 + r() * 0.5, ta = r() * TAU;
      worlds[w] = {
        index: w, ...world, size,
        pos: [Math.cos(angle) * Math.cos(lift) * dist, Math.sin(lift) * dist, Math.sin(angle) * Math.cos(lift) * dist],
        ringDir: [Math.sin(tilt) * Math.cos(ta), Math.cos(tilt), Math.sin(tilt) * Math.sin(ta)]
      };
    });
    const bandA = r() * TAU, bandT = 0.5 + r() * 0.8;
    return {
      seed: FN.seed, pal, worlds,
      jet: r() < 0.4 ? 0.6 + r() * 0.7 : 0,
      discOut: 9 + r() * 3.5,
      band: [Math.sin(bandT) * Math.cos(bandA), Math.cos(bandT), Math.sin(bandT) * Math.sin(bandA)],
      offset: [r() * 64, r() * 64, r() * 64],
      nebula: 0.8 + r() * 0.6,
      phase: r() * TAU
    };
  };

  // The slow orbit used behind titles: low over the disc, the hole off to one side.
  UV.cinema = (def, t, aside) => {
    const a = def.phase + t * 0.022;
    const dist = 21 + Math.sin(t * 0.05) * 2.5;
    const cam = [Math.cos(a) * dist, 2.6 + Math.sin(t * 0.037 + 1) * 1.1, Math.sin(a) * dist];
    const yaw = Math.atan2(-cam[0], -cam[2]) + (aside || 0);
    const pitch = Math.atan2(-cam[1], dist) + 0.02;
    return { cam, basis: UV.basis(yaw, pitch, -0.13), fov: 0.92 };
  };

  // Rows of the camera frame: right, up, forward.
  UV.basis = (yaw, pitch, roll) => {
    const sy = Math.sin(yaw), cy = Math.cos(yaw), sp = Math.sin(pitch), cp = Math.cos(pitch);
    const f = [sy * cp, sp, cy * cp], r0 = [cy, 0, -sy];
    const u0 = [f[1] * r0[2] - f[2] * r0[1], f[2] * r0[0] - f[0] * r0[2], f[0] * r0[1] - f[1] * r0[0]];
    const c = Math.cos(roll || 0), s = Math.sin(roll || 0);
    return [
      [r0[0] * c + u0[0] * s, r0[1] * c + u0[1] * s, r0[2] * c + u0[2] * s],
      [u0[0] * c - r0[0] * s, u0[1] * c - r0[1] * s, u0[2] * c - r0[2] * s],
      f
    ];
  };

  // ---------------------------------------------------------------------------
  // Shaders
  // ---------------------------------------------------------------------------
  const HEAD = '#version 300 es\nprecision highp float;\nprecision highp int;\nprecision highp sampler3D;\n';
  const QUAD = HEAD + `
out vec2 uv;
void main(){ vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2)); uv = p; gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }`;

  const NOISE = `
uniform sampler3D uNoise;
float hash1(vec3 p){ p = fract(p * vec3(.1031, .1030, .0973)); p += dot(p, p.yzx + 33.33); return fract((p.x + p.y) * p.z); }
vec3 hash3(vec3 p){ p = fract(p * vec3(.1031, .1030, .0973)); p += dot(p, p.yxz + 33.33); return fract((p.xxy + p.yxx) * p.zyx); }
float vn(vec3 p){ vec3 i = floor(p), f = p - i; f = f * f * (3.0 - 2.0 * f); return textureLod(uNoise, (i + f + .5) / 64.0, 0.0).r; }
float fbm(vec3 p){
  float s = 0.0, a = .5;
  for (int i = 0; i < 5; i++) { s += a * vn(p); p = p.yzx * 2.03 + vec3(1.7, 9.2, 3.4); a *= .5; }
  return s;
}`;

  // The sky is baked once per universe into a cube, so gas costs one lookup per photon.
  const BAKE = HEAD + NOISE + `
in vec2 uv; out vec4 o;
uniform int uFace; uniform vec3 uNebA, uNebB, uBand, uOffset; uniform float uNebula;
void main(){
  vec2 q = uv * 2.0 - 1.0;
  vec3 d = uFace == 0 ? vec3(1, -q.y, -q.x) : uFace == 1 ? vec3(-1, -q.y, q.x) : uFace == 2 ? vec3(q.x, 1, q.y)
         : uFace == 3 ? vec3(q.x, -1, -q.y) : uFace == 4 ? vec3(q.x, -q.y, 1) : vec3(-q.x, -q.y, -1);
  d = normalize(d);
  vec3 p = d * 2.1 + uOffset;
  vec3 w = vec3(fbm(p), fbm(p + 17.3), fbm(p + 41.7)) - .5;
  float gas = fbm(p * 1.3 + w * 3.4);
  float fine = fbm(p * 4.0 + w * 5.0);
  float side = dot(d, uBand) + w.y * .35;
  float band = exp(-side * side * 7.0);
  float g = smoothstep(.36, .82, gas) * (.35 + band * 1.25);
  float hue = smoothstep(.36, .64, fbm(p * .8 + w * 2.0 + 90.0));
  vec3 c = mix(uNebB, uNebA, hue) * g * (.55 + fine * 1.5) * uNebula;
  c += mix(uNebA, vec3(1.0, .92, .8), .55) * pow(max(gas * fine * 2.4 - .34, 0.0), 2.0) * band * 1.1;
  c *= 1.0 - .82 * smoothstep(.47, .66, fbm(p * 2.2 - w * 4.0 + 60.0)) * band;
  c += uNebB * .025;
  for (int k = 0; k < 2; k++) {
    vec3 s = d * (k == 0 ? 150.0 : 88.0), id = floor(s);
    vec3 h = hash3(id + float(k) * 57.0);
    vec3 star = normalize(id + .25 + h * .5);
    float keep = step(.90 - band * .22, hash1(id + 7.0));
    float off = length(d - star) * 1024.0;
    c += keep * exp(-off * off * .55) * (.05 + pow(h.y, 4.0) * .6) * mix(vec3(1.0, .82, .62), vec3(.72, .86, 1.0), h.z);
  }
  o = vec4(c, 1.0);
}`;

  const SKY = HEAD + NOISE + `
in vec2 uv; out vec4 o;
uniform samplerCube uCube;
uniform vec3 uCam, uRight, uUp, uFwd, uHot, uCool;
uniform vec2 uTan;
uniform float uTime, uPx, uDiscOut, uJet, uGain;
uniform int uSteps;
uniform vec4 uP[12];      // position, radius
uniform vec4 uR[12];      // ring axis, ring on
uniform vec3 uA[12], uB[12], uAtm[12];

const float REGION = 26.0;

// Beside the hole one pixel covers a strip of sky, spread times longer than usual. Read at a
// single point it would sparkle, so the gas is averaged along the strip and the stars thin out.
vec3 sky(vec3 d, vec3 along, float spread){
  vec3 c = vec3(0.0);
  float strip = min(uPx * (spread - 1.0), 1.6), lod = max(log2(strip * .16 * float(textureSize(uCube, 0).x)), 0.0);
  if (strip < uPx * .05) c = textureLod(uCube, d, 0.0).rgb;
  else for (int k = 0; k < 4; k++) c += textureLod(uCube, d + along * strip * (float(k) * .25 - .375), lod).rgb * .25;
  vec3 s = d * 34.0, id = floor(s), h = hash3(id);
  if (spread < 12.0 && hash1(id + 3.0) > .84) {
    vec3 to = d - normalize(id + .3 + h * .4); float a = dot(to, along);
    float off = length(vec2(a / spread, length(to - along * a))) / max(uPx, .0007);
    float m = (pow(h.y, 5.0) * 5.0 + .35) * clamp(.0017 / uPx, .12, 1.0);           // a coarse pixel spreads the same light
    m *= (12.0 - spread) / (11.0 * spread);
    c += exp(-off * off * .8) * m * mix(vec3(1.0, .74, .48), vec3(.62, .80, 1.0), h.z);
    c += m * .010 / (1.0 + off * off * .05) * step(.72, h.y);
  }
  return c * uGain;
}

// Rings of gas about two pixels thick at any distance: the two nearest sizes, blended.
float rings(float r, float a, float across){
  float l = clamp(-log2(across * 1.9), 1.0, 8.0), lo = floor(l), k = l - lo, f = exp2(lo);
  vec2 q = vec2(cos(a), sin(a)) * 1.5 + vec2(0.0, lo * 7.0);
  vec3 lean = vec3(.11, .07, 1.0) * r * f;        // on a slant through the noise, which would repeat within the disc if crossed square on
  float n = mix(vn(vec3(q, 0.0) + lean), vn(vec3(q, 0.0) + vec3(0.0, 7.0, 0.0) + lean * 2.0), k) - .5;
  return n / sqrt(k * k + (1.0 - k) * (1.0 - k)) * (1.0 - smoothstep(.5, 1.2, across * f));
}

// Matter in the disc: gas on circular orbits, sheared by its own speed. Two copies of the
// texture take turns, because one that kept winding up would end as a blur.
// wide is how much disc one pixel covers here, seen square on. Shear winds the gas into stripes
// far thinner than that near the hole, so what is finer than a pixel gives way to rings that are not.
vec4 disc(vec3 p, vec3 rd, float wide){
  float r = length(p.xz);
  vec2 along = normalize(rd.xz + 1e-5);
  float c1 = min(abs(dot(along, p.xz)) / r, 1.0), s1 = sqrt(1.0 - c1 * c1), slant = 1.0 / max(abs(rd.y), .02);
  float across = wide * length(vec2(c1 * slant, s1)), around = wide * length(vec2(c1, s1 * slant));
  float w = min(across, 40.0) * .5;
  if (r + w < 2.4 || r - w > uDiscOut) return vec4(0.0);
  float edge = smoothstep(2.4, 3.1, r) * (1.0 - smoothstep(uDiscOut * .55, uDiscOut, r));
  if (w > .15) {                                  // a pixel wider than the edge sees the share of it that is disc
    float share = clamp((min(r + w, uDiscOut * .78) - max(r - w, 2.75)) / (2.0 * w), 0.0, 1.0);
    edge = mix(edge, share, smoothstep(.15, .6, w)); r = clamp(r, 2.75, uDiscOut);
  }
  if (edge <= 0.0) return vec4(0.0);
  float ang = atan(p.z, p.x), om = 2.1 / pow(r, 1.5), cyc = 24.0, d = .5;
  for (int k = 0; k < 2; k++) {
    float ph = fract(uTime / cyc + float(k) * .5), turned = om * ph * cyc * 1.35, wound = turned + om * 54.0;
    float a = ang - wound, blur = 3.2 * (1.5 * wound * across + around) / r + 2.3 * across, f = 0.0;
    vec3 q = vec3(cos(a) * 3.2, sin(a) * 3.2, r * 2.3 + float(k) * 19.0), keep = 1.0 - smoothstep(.35, 1.3, blur * vec3(1.0, 2.3, 4.6));
    if (keep.x > 0.0) f += (vn(q) - .5) * .5 * keep.x;
    if (keep.y > 0.0) f += (vn(q * vec3(2.1, 2.1, 3.1) + 5.0) - .5) * .3 * keep.y;
    if (keep.z > 0.0) f += (vn(q * vec3(4.3, 4.3, 5.2) + 11.0) - .5) * .2 * keep.z;
    if (keep.z < 1.0) f += rings(r + float(k) * 3.7, ang - turned, across) * (1.0 - .5 * keep.x - .3 * keep.y - .2 * keep.z) * .8;
    d += f * (1.0 - abs(ph * 2.0 - 1.0));
  }
  float dens = edge * smoothstep(.24, .74, d);
  float v = sqrt(.5 / max(r - 1.0, .4));
  vec3 dir = vec3(-p.z, 0.0, p.x) / length(p.xz);
  float g = sqrt(max(1.0 - 1.5 / r, .05)) / (1.0 + v * dot(dir, rd));   // redshift and beaming
  float heat = pow(3.0 / r, 1.4) * g;
  vec3 c = mix(uCool * .7, uHot, clamp(heat * 1.05 - .12, 0.0, 1.0));
  c = mix(c, vec3(1.0), clamp(heat - 1.05, 0.0, .6));
  return vec4(c * dens * pow(g, 3.0) * (2.7 * pow(3.0 / r, 1.5) + .16), clamp(dens * 1.05, 0.0, .93));
}

// How many points of a world to average in a pixel that covers this much of its radius.
int points(float wide){ return wide < .007 ? 1 : int(clamp(3.0 + wide * 140.0, 4.0, 16.0)); }

struct Hit { float t; int i; float cov; };
void worlds(vec3 ro, vec3 rd, float far, float way, vec3 along, float spread, out Hit hit, out vec3 glow, out vec4 rf, out vec4 rb){
  hit = Hit(1e5, -1, 0.0); glow = vec3(0.0); rf = vec4(0.0); rb = vec4(0.0);
  for (int i = 0; i < 12; i++) {
    vec3 P = uP[i].xyz, oc = P - ro; float R = uP[i].w;
    float tc = dot(oc, rd);
    if (tc < 0.0 || tc > far + R) continue;
    float d = length(oc - rd * tc);
    if (d > R * 3.0) continue;
    float lean = dot(oc - rd * tc, along) / max(d, 1e-4);
    float px = max((way + tc) * uPx * sqrt(1.0 + (spread * spread - 1.0) * lean * lean), 1e-4), cov = smoothstep(R + px, R - px, d) * min(R / px, 1.0);
    float th = tc - sqrt(max(R * R - d * d, 0.0));
    if (cov > 0.0 && th < hit.t && th > 0.0) { hit.t = th; hit.i = i; hit.cov = cov; }
  }
  // Haze and rings second, once it is known which world stands in front of them.
  for (int i = 0; i < 12; i++) {
    vec3 P = uP[i].xyz, oc = P - ro; float R = uP[i].w;
    float tc = dot(oc, rd);
    if (tc < 0.0 || tc > far + R) continue;
    float d = length(oc - rd * tc);
    if (d > R * 3.0) continue;
    float th = tc - sqrt(max(R * R - d * d, 0.0)), veil = i != hit.i && tc > hit.t ? 1.0 - hit.cov : 1.0;
    veil *= min(R / ((way + tc) * uPx * spread), 1.0);           // a pixel that covers more than the world sees less of it
    vec3 L = -normalize(P);
    if (d > R * .98) {
      vec3 n = normalize(ro + rd * tc - P);
      float lit = smoothstep(-.45, .75, dot(n, L));
      float x = max(d - R, 0.0) / R;
      glow += uAtm[i] * (exp(-x * 24.0) * .85 + exp(-x * 5.0) * .10) * lit * veil;
    }
    if (uR[i].w > .5) {
      vec3 N = uR[i].xyz; float dn = dot(rd, N);
      float tr = dot(oc, N) / (abs(dn) < 1e-4 ? 1e-4 : dn);
      vec3 q = rd * tr - oc; float rr = length(q) / R;
      if (tr > 0.0 && rr > 1.38 && rr < 2.45) {
        float a = .25 + .75 * vn(vec3(rr * 26.0, float(i) * 9.0, 2.5));
        a *= .45 + .55 * vn(vec3(rr * 90.0, 3.5, float(i)));
        a *= smoothstep(1.38, 1.46, rr) * (1.0 - smoothstep(2.25, 2.45, rr)) * (1.0 - .9 * smoothstep(.02, .0, abs(rr - 1.95)));
        // The light is a disc, not a point, so the shadow softens with distance.
        float s = dot(q, L), soft = R * .05 - min(s, 0.0) * .09 + tr * uPx / max(abs(dn), .1);
        float shade = mix(1.0, .07, smoothstep(0.0, R * .4, -s) * (1.0 - smoothstep(R - soft, R + soft, length(q - L * s))));
        vec4 ring = vec4(mix(uB[i], vec3(.9), .35) * a * shade * .5, a * .85) * veil;
        if (d > R || tr < th) rf = ring; else rb = ring;
      }
    }
  }
}

vec3 surface(int i, vec3 pos, vec3 rd){
  vec3 P = uP[i].xyz, n = normalize(pos - P), L = -normalize(P);
  float spin = uTime * .02 + float(i) * 1.7, cs = cos(spin), sn = sin(spin);
  vec3 m = vec3(n.x * cs - n.z * sn, n.y, n.x * sn + n.z * cs);
  vec3 A = uA[i], B = uB[i], alb = A, em = vec3(0.0), off = vec3(float(i) * 7.3);
  float rough = 0.0, spec = 0.0;
  if (i == 0) {                                   // ciphertext, in blocks
    vec3 q = m * 15.0, id = floor(q), f = abs(fract(q) - .5);
    float tick = floor(uTime * (.6 + hash1(id) * 1.7) + hash1(id + 5.0) * 9.0);
    float v = hash1(id + tick * 1.31);
    float gap = smoothstep(.49, .44, max(f.x, max(f.y, f.z)));
    alb = A * (1.2 + v); em = B * pow(v, 6.0) * gap * 1.5 + B * .025;
  } else if (i == 1) {                            // clay with light in the cracks
    float r1 = abs(fbm(m * 3.2 + off) - .5), r2 = abs(fbm(m * 7.0 + off + 20.0) - .5);
    float crack = smoothstep(.028, .0, r1) + .55 * smoothstep(.02, .0, r2);
    alb = A * (1.0 + 2.6 * fbm(m * 9.0 + off)); em = B * crack * 1.7; rough = 1.0;
  } else if (i == 2) {                            // a gas giant with a memory
    float w = fbm(m * 2.4 + off + vec3(uTime * .012, 0, 0)) - .5;
    float w2 = fbm(vec3(m.x, m.y * 3.0, m.z) * 3.0 + w * 4.0) - .5;
    float band = sin(m.y * 17.0 + w * 9.0 + w2 * 6.0) * .5 + .5;
    alb = mix(A, B, band * band * .8) * (.6 + w2 * 1.6 + .4);
  } else if (i == 3) {                            // terraces
    float h = fbm(m * 3.0 + off) * 11.0, f = fract(h);
    alb = mix(A, A * 3.4, floor(h) / 9.0); em = B * smoothstep(.07, .0, f) * .42; rough = .5;
  } else if (i == 4) {                            // fireflies, slowly agreeing
    alb = A * (.8 + 3.0 * fbm(m * 6.0 + off));
    vec3 q = m * 21.0, id = floor(q); vec3 h = hash3(id);
    vec3 star = normalize(id + .25 + h * .5);
    float agree = .5 - .5 * cos(uTime * .13);
    float ph = fract(uTime * .42 + mix(h.x, .5, smoothstep(.15, .85, agree)));
    float dd = length(m - star) * 21.0;
    em = B * step(.45, h.z) * exp(-dd * dd * 34.0) * pow(1.0 - ph, 5.0) * 7.0;
  } else if (i == 5) {                            // a bell curve, wrapped round
    float bell = exp(-m.y * m.y * 6.5);
    float bars = floor((m.y * .5 + .5) * 34.0);
    float jit = hash1(vec3(bars, 4.0, 9.0));
    alb = mix(A, B, bell * (.72 + .28 * jit)) * (.8 + .4 * fbm(vec3(m.x, m.y * 7.0, m.z) * 3.0));
  } else if (i == 6) {                            // fog and tracks
    float w = fbm(m * 2.2 + off + uTime * .01), c = smoothstep(.32, .72, fbm(m * 3.4 + w * 2.6));
    alb = mix(A, B * .8, c);
    for (int k = 0; k < 5; k++) {
      float slot = uTime * .23 + float(k) * .2, life = fract(slot);
      vec3 ax = normalize(hash3(vec3(floor(slot), float(k), 2.0)) - .5);
      vec3 at = normalize(hash3(vec3(floor(slot), float(k), 8.0)) - .5);
      em += vec3(.9, 1.0, 1.0) * smoothstep(.007, .0, abs(dot(m, ax))) * smoothstep(.55, .95, dot(m, at)) * (1.0 - life) * 2.4;
    }
  } else if (i == 7) {                            // black glass over a lattice
    vec3 q = abs(fract(m * 11.0) - .5); float dots = smoothstep(.20, .06, length(q));
    float fr = pow(1.0 - max(dot(n, -rd), 0.0), 3.0);
    alb = A; spec = 1.2;
    em = B * dots * (.20 + .5 * vn(m * 5.0 + uTime * .2)) + (.5 + .5 * cos(6.28 * (fr + vec3(0.0, .33, .67)))) * fr * .32;
  } else if (i == 8) {                            // ice
    float c = fbm(m * 5.0 + off); alb = mix(A, B, smoothstep(.3, .7, c)); 
    alb *= 1.0 - .5 * smoothstep(.03, .0, abs(fbm(m * 4.0 + 50.0) - .5)); rough = .8; spec = .35;
  } else if (i == 9) {                            // surveyed
    float h = fbm(m * 2.6 + off) * 15.0, f = abs(fract(h) - .5);
    float major = step(abs(mod(floor(h + .5), 4.0)), .5);
    alb = mix(A * (.72 + h * .03), B, smoothstep(.39 - major * .07, .47, f) * .9);
  } else if (i == 10) {                           // plated
    vec3 q = m * 6.5, id = floor(q), f = abs(fract(q) - .5);
    float seam = smoothstep(.46, .495, max(f.x, max(f.y, f.z)));
    alb = A * (.6 + hash1(id) * 1.1) * (1.0 - seam * .75); spec = .5;
    vec3 q2 = m * 19.0; float on = step(.93, hash1(floor(q2) + 3.0));
    em = B * on * smoothstep(.36, .1, length(fract(q2) - .5)) * 1.6;
  } else {                                        // the broken build
    float h = fbm(m * 3.0 + off), r1 = abs(fbm(m * 5.0 + h * 2.0 + uTime * .012) - .5);
    float melt = smoothstep(.09, .0, r1) * smoothstep(.62, .38, h) + smoothstep(.40, .26, h);
    alb = A * (.6 + 2.0 * h); em = mix(B, vec3(1.0, .75, .3), melt * .5) * melt * 1.7; rough = 1.0;
  }
  if (rough > 0.0) {
    float e = .012, k = 4.0, b0 = fbm(m * k + off);
    vec3 g = vec3(fbm((m + vec3(e, 0, 0)) * k + off), fbm((m + vec3(0, e, 0)) * k + off), fbm((m + vec3(0, 0, e)) * k + off)) - b0;
    g = vec3(g.x * cs + g.z * sn, g.y, -g.x * sn + g.z * cs);
    n = normalize(n - g * rough * 9.0);
  }
  float nl = max(dot(n, L), 0.0), rim = pow(1.0 - max(dot(normalize(pos - P), -rd), 0.0), 3.5);
  vec3 light = mix(uHot, vec3(1.0), .55) * 1.25;
  vec3 c = alb * (light * pow(nl, .85) + .035 + uCool * .02) + em;
  c += light * spec * pow(max(dot(reflect(rd, n), L), 0.0), 42.0);
  c += uAtm[i] * rim * (smoothstep(-.35, .6, dot(normalize(pos - P), L)) * .95 + .02);
  return c;
}

void main(){
  vec2 q = uv * 2.0 - 1.0;
  vec3 rd = normalize(uFwd + uRight * q.x * uTan.x + uUp * q.y * uTan.y), p = uCam, v = rd;
  float b = dot(p, rd), c = dot(p, p) - REGION * REGION, disk = b * b - c;
  bool inside = c < 0.0, enters = inside || (b < 0.0 && disk > 0.0);
  float entry = inside ? 0.0 : enters ? -b - sqrt(disk) : 1e5;

  Hit h1; vec3 g1; vec4 f1, b1;
  if (inside) { h1 = Hit(1e5, -1, 0.0); g1 = vec3(0.0); f1 = b1 = vec4(0.0); }
  else worlds(p, rd, entry, 0.0, uRight, 1.0, h1, g1, f1, b1);

  vec3 col = vec3(0.0), acc = vec3(0.0), front = vec3(0.0), halo = vec3(0.0);
  vec3 along = vec3(0.0), across = vec3(0.0); float T = 1.0, clear = 1.0, hair = 0.0, spread = 1.0, way = 0.0;
  Hit h2 = Hit(1e5, -1, 0.0); vec3 g2 = vec3(0.0); vec4 f2 = vec4(0.0), b2 = vec4(0.0);
  bool eaten = h1.cov >= .999;
  if (!eaten) {
    if (enters) {
      p += rd * entry; way = entry;
      vec3 hv = cross(p, v); float hh = dot(hv, hv), h = sqrt(hh), swept = 0.0, jitter = .75 + .5 * hash1(vec3(gl_FragCoord.xy, 1.0));
      eaten = true;
      for (int i = 0; i < 128; i++) {
        if (i >= uSteps) { eaten = dot(p, p) < 9.0; break; }
        float r2 = dot(p, p), r = sqrt(r2);
        if (r < 1.02) break;
        if (r > REGION && dot(p, v) > 0.0) { eaten = false; break; }
        float dt = clamp(.105 * (r - .72), .035, 1.7) * (i == 0 ? jitter : 1.0);
        vec3 pm = p + v * dt * .5; float m2 = dot(pm, pm), m = sqrt(m2);       // bend halfway through the step
        v -= pm * (1.5 * hh / (m2 * m2 * m) * (1.0 - smoothstep(13.0, REGION, m)) * dt);
        vec3 pn = pm + v * dt * .5;
        way += dt; swept += h / m2 * dt;
        if (swept < 3.5) { front = acc; clear = T; }
        if (p.y * pn.y < 0.0) {
          // Light that has been round the hole packs the whole disc into a hair: e times finer for each extra radian.
          vec4 d = disc(mix(p, pn, p.y / (p.y - pn.y)), normalize(v), way * uPx * exp(clamp(swept - 2.3, 0.0, 6.0)));
          acc += T * d.rgb; T *= 1.0 - d.a;
          if (T < .02) { eaten = true; break; }
        }
        float rr = length(p.xz);
        acc += T * uCool * dt * .055 * exp(-abs(p.y) * 3.4) * smoothstep(2.0, 4.0, rr) * exp(-rr * .28);
        if (uJet > 0.0) {
          float ay = abs(p.y), wide = .16 + ay * .07;
          acc += T * mix(uCool, vec3(.8, .9, 1.0), .5) * uJet * dt * .22 * exp(-rr * rr / (wide * wide)) * exp(-ay * .13) * smoothstep(.8, 2.5, ay)
               * (.45 + 1.1 * vn(vec3(p.x * 2.0, ay * 1.3 - uTime * 2.4, p.z * 2.0)));
        }
        p = pn;
      }
      v = normalize(v);
      // Light aimed almost exactly at the photon orbit circles many times and arrives as a ring
      // thinner than a pixel. Left to the loop it breaks into dots, so draw it where it must be.
      float u0 = 1.0 / length(uCam), hc = inversesqrt(4.0 / 27.0 + u0 * u0 * u0);
      float ahead = -dot(rd, uCam) * u0, off = (h - hc) * u0 / (max(abs(ahead), .15) * uPx);
      // The same h also fits a ray leaving the hole behind. The ring is ahead, until one is inside the photon orbit.
      if ((ahead > 0.0) == (u0 < 2.0 / 3.0)) hair = exp(-off * off * .7);
      // How fast the bending changes from this pixel to the next, from the ray's closest approach were there no hole.
      float miss = inversesqrt(max(1.0 / hh - u0 * u0 * u0, 1e-6));
      spread = 1.0 + 2.0 * max(ahead, 0.0) / (u0 * miss * max(miss - 2.598, .001)); across = hv / h; along = cross(across, v);
      float g = .72 / (1.0 - .5 * hv.y / h);                                              // the same beaming as the disc
      halo = mix(uCool * .7, uHot, clamp(g * 1.05 - .12, 0.0, 1.0)) * g * g * g * 1.5;
    }
    if (enters && !eaten) worlds(p, v, 1e5, way, along, spread, h2, g2, f2, b2);
  }

  // Far off, or squeezed beside the hole, a world's pattern is finer than a pixel, so several points of
  // it are averaged. One loop does the world in view (1) and the one seen past the hole (2), because
  // each call of surface() would be compiled anew, and it is most of this shader.
  vec3 s1 = vec3(0.0), s2 = vec3(0.0);
  int n1 = h1.i < 0 ? 0 : points(h1.t * uPx / uP[h1.i].w), n2 = h2.i < 0 ? 0 : points((way + h2.t) * uPx * spread / uP[h2.i].w);
  for (int k = 0; k < n1 + n2; k++) {
    bool near = k < n1; int i = near ? h1.i : h2.i, j = near ? k : k - n1, n = near ? n1 : n2;
    vec2 q = n == 1 ? vec2(0.0) : vec2((float(j) + .5) / float(n), fract(float(j) * .618 + .25)) - .5;
    vec3 ro = near ? uCam : p, r = near ? rd + (uRight * q.x + uUp * q.y) * uPx : v + (along * q.x * spread + across * q.y) * uPx * (1.0 + way / h2.t);
    r = normalize(r);
    vec3 oc = uP[i].xyz - ro; float tc = dot(oc, r);
    vec3 s = surface(i, ro + r * (tc - sqrt(max(uP[i].w * uP[i].w - dot(oc, oc) + tc * tc, 0.0))), r) / float(n);
    if (near) s1 += s; else s2 += s;
  }

  if (h1.cov < .999) {
    if (!eaten) {
      col = sky(v, along, spread) * (1.0 - b2.a) + b2.rgb;
      col = (mix(col, s2, h2.cov) + g2) * (1.0 - f2.a) + f2.rgb;
    }
    col = mix(acc + col * T, front + halo * clear, hair);
    col = col * (1.0 - b1.a) + b1.rgb;
  }
  col = mix(col, s1, h1.cov);
  col = (col + g1) * (1.0 - f1.a) + f1.rgb;
  o = vec4(min(col, vec3(40.0)), 1.0);
}`;

  const COPY = HEAD + 'in vec2 uv; out vec4 o; uniform sampler2D uTex; void main(){ o = vec4(textureLod(uTex, uv, 0.0).rgb, 1.0); }';

  // Everything in the foreground is placed relative to the ship, in ship units.
  const VIEW = `
uniform vec3 uEye, uRight, uUp, uFwd; uniform vec2 uTan;
vec4 place(vec3 w){ vec3 d = w - uEye; float z = dot(d, uFwd); return vec4(dot(d, uRight) / uTan.x, dot(d, uUp) / uTan.y, z * 1.0002 - .4, z); }`;
  const MESH_V = HEAD + VIEW + `
layout(location=0) in vec3 aPos; layout(location=1) in vec3 aNor; layout(location=2) in vec2 aMat;
layout(location=3) in vec4 m0; layout(location=4) in vec4 m1; layout(location=5) in vec4 m2; layout(location=6) in vec4 m3; layout(location=7) in vec4 aTint;
out vec3 vN, vW; out vec2 vMat; out vec4 vTint;
void main(){ mat3 R = mat3(m0.xyz, m1.xyz, m2.xyz); vec3 w = R * aPos + m3.xyz; vN = R * aNor; vW = w; vMat = aMat; vTint = aTint; gl_Position = place(w); }`;
  const MESH_F = HEAD + `
in vec3 vN, vW; in vec2 vMat; in vec4 vTint; out vec4 o;
uniform vec3 uEye, uLight, uHot, uCool;
void main(){
  vec3 n = normalize(vN), v = normalize(uEye - vW);
  float nl = max(dot(n, uLight), 0.0), wrap = max(dot(n, uLight) * .5 + .5, 0.0), fr = pow(1.0 - max(dot(n, v), 0.0), 3.0);
  vec3 alb = vec3(.46, .48, .44) * vMat.y;
  vec3 c = alb * (mix(uHot, vec3(1.0), .5) * nl * 1.05 + vec3(.10, .12, .13) * wrap + max(n.y, 0.0) * .07);
  c += mix(uHot, vec3(1.0), .5) * pow(max(dot(reflect(-v, n), uLight), 0.0), 26.0) * .6 * vMat.y;
  c += uCool * fr * .34;
  c += vTint.rgb * vMat.x * vTint.a;
  o = vec4(c, 1.0);
}`;
  const BEAM_V = HEAD + VIEW + `
layout(location=0) in vec4 a0; layout(location=1) in vec4 a1; layout(location=2) in vec4 aCol;
out vec2 q; out vec4 vCol;
void main(){
  vec2 c = vec2(float(gl_VertexID & 1), float((gl_VertexID >> 1) & 1));
  vec3 p = mix(a0.xyz, a1.xyz, c.x), ax = a1.xyz - a0.xyz, s = cross(ax, p - uEye);
  float w = mix(a0.w, a1.w, c.x), z = dot(p - uEye, uFwd);
  float lo = max(z, .1) * uTan.y * .0016, thin = min(1.0, w / lo);
  p += s / max(length(s), 1e-5) * (c.y * 2.0 - 1.0) * max(w, lo);
  q = vec2(c.x, c.y * 2.0 - 1.0); vCol = vec4(aCol.rgb * thin, aCol.a); gl_Position = place(p);
}`;
  const BEAM_F = HEAD + 'in vec2 q; in vec4 vCol; out vec4 o; void main(){ float e = 1.0 - q.y * q.y; o = vec4(vCol.rgb * e * e * mix(1.0, q.x, vCol.a), 0.0); }';
  const DOT_V = HEAD + VIEW + `
layout(location=0) in vec4 aP; layout(location=1) in vec4 aCol; uniform float uH; out vec3 vCol;
void main(){ gl_Position = place(aP.xyz); float s = aP.w * uH / max(gl_Position.w, .5) / uTan.y; vCol = aCol.rgb * aCol.a * min(1.0, s * .7); gl_PointSize = clamp(s, 1.5, 260.0); if (gl_Position.w < .5) gl_Position = vec4(2.0, 2.0, 2.0, 1.0); }`;
  const DOT_F = HEAD + 'in vec3 vCol; out vec4 o; void main(){ vec2 d = gl_PointCoord * 2.0 - 1.0; float r = dot(d, d); if (r > 1.0) discard; float e = 1.0 - r; o = vec4(vCol * e * e * e, 0.0); }';

  const DOWN = HEAD + `in vec2 uv; out vec4 o; uniform sampler2D uTex; uniform vec2 uPix; uniform float uCut;
void main(){ vec3 c = textureLod(uTex, uv + uPix * vec2(-1, -1), 0.0).rgb + textureLod(uTex, uv + uPix * vec2(1, -1), 0.0).rgb + textureLod(uTex, uv + uPix * vec2(-1, 1), 0.0).rgb + textureLod(uTex, uv + uPix, 0.0).rgb; c *= .25;
 if (uCut > 0.0) { float l = max(c.r, max(c.g, c.b)); c *= max(l - uCut, 0.0) / max(l, 1e-4); c = min(c, vec3(12.0)); } o = vec4(c, 1.0); }`;
  const UP = HEAD + `in vec2 uv; out vec4 o; uniform sampler2D uTex; uniform vec2 uPix;
void main(){ vec3 c = textureLod(uTex, uv, 0.0).rgb * 4.0; for (int i = 0; i < 4; i++) { vec2 d = i < 2 ? vec2(i * 2 - 1, 0) : vec2(0, i * 2 - 5); vec2 e = vec2((i & 1) * 2 - 1, (i & 2) - 1); c += textureLod(uTex, uv + uPix * d, 0.0).rgb * 2.0 + textureLod(uTex, uv + uPix * e, 0.0).rgb; } o = vec4(c / 16.0, 1.0); }`;
  const FINAL = HEAD + `in vec2 uv; out vec4 o; uniform sampler2D uTex, uBloom; uniform vec4 uFx, uShade; uniform vec3 uFx2; uniform float uTime; uniform vec3 uHot;
// uFx: fade to black, white flash, damage, lens split. uFx2: bloom, tunnel, exposure
// uShade: height of the page header, how dark behind it, behind a panel in the middle, and towards the foot
float h(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
void main(){
  vec2 d = uv - .5; float r2 = dot(d, d); vec2 s = d * r2 * uFx.w;
  vec3 c = vec3(textureLod(uTex, uv + s, 0.0).r, textureLod(uTex, uv, 0.0).g, textureLod(uTex, uv - s, 0.0).b);
  c += textureLod(uBloom, uv, 0.0).rgb * uFx2.x;
  c *= uFx2.z * (1.0 - r2 * .75);
  c = mix(c, c * vec3(1.6, .42, .22) + vec3(.35, .05, .0) * r2 * 2.0, uFx.z);
  c += mix(uHot, vec3(1.0), .6) * uFx.y;
  c = c * (2.51 * c + .03) / (c * (2.43 * c + .59) + .14);
  c = pow(clamp(c, 0.0, 1.0), vec3(1.0 / 2.2));
  c *= 1.0 - smoothstep(1.0 - uFx2.y, 1.25 - uFx2.y, sqrt(r2) * 1.6) * step(.001, uFx2.y);
  // The page could lay gradients over the picture instead, but a browser stalls the first time it draws each one.
  float head = uShade.y * .72 * clamp((uv.y - 1.0) / max(uShade.x, .001) + 1.0, 0.0, 1.0), panel = uShade.z * mix(.72, .3, min(sqrt(r2) * 1.41, 1.0));
  float foot = uShade.w * (uv.y < .55 ? mix(.88, .15, uv.y / .55) : mix(.15, .3, (uv.y - .55) / .45));
  c = mix(c, vec3(.022, .025, .017), 1.0 - (1.0 - head) * (1.0 - panel) * (1.0 - foot));
  c *= 1.0 - uFx.x;
  c += (h(gl_FragCoord.xy + fract(uTime) * 91.0) - .5) * .022;
  o = vec4(c, 1.0);
}`;

  // ---------------------------------------------------------------------------
  // Craft. Each hull is a few lofts: a run of cross-sections joined up and capped.
  // ---------------------------------------------------------------------------
  function builder() {
    const v = [];
    const tri = (a, b, c, em, sh) => {
      const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], wx = c[0] - a[0], wy = c[1] - a[1], wz = c[2] - a[2];
      let n = [uy * wz - uz * wy, uz * wx - ux * wz, ux * wy - uy * wx];
      const l = Math.hypot(n[0], n[1], n[2]);
      if (l < 1e-9) return;
      n = n.map(x => x / l);
      for (const p of [a, b, c]) v.push(p[0], p[1], p[2], n[0], n[1], n[2], em || 0, sh == null ? 1 : sh);
    };
    // sections: lists of points, same length, wound the same way round.
    const loft = (sections, em, sh, caps) => {
      const all = sections.flat(), mid = [0, 1, 2].map(k => all.reduce((s, p) => s + p[k], 0) / all.length);
      const out = (a, b, c, e, s) => {     // wind each face so its normal looks away from the middle
        const n = [(b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1]), (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]), (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])];
        const side = n[0] * (a[0] - mid[0]) + n[1] * (a[1] - mid[1]) + n[2] * (a[2] - mid[2]);
        if (side >= 0) tri(a, b, c, e, s); else tri(a, c, b, e, s);
      };
      for (let i = 0; i + 1 < sections.length; i++) {
        const A = sections[i], B = sections[i + 1], n = A.length;
        for (let j = 0; j < n; j++) { const k = (j + 1) % n; out(A[j], B[j], B[k], em, sh); out(A[j], B[k], A[k], em, sh); }
      }
      const cap = (S, e, s) => { for (let j = 1; j + 1 < S.length; j++) out(S[0], S[j], S[j + 1], e, s); };
      caps = caps || {};
      cap(sections[0], caps.back || em, caps.back ? 0.2 : sh);
      cap(sections[sections.length - 1], caps.front || em, sh);
    };
    const ngon = (n, rx, ry, z, x, y, turn) => Array.from({ length: n }, (_, i) => { const a = i / n * TAU + (turn || 0); return [(x || 0) + Math.cos(a) * rx, (y || 0) + Math.sin(a) * ry, z]; });
    return { v, tri, loft, ngon };
  }

  function shipMesh() {
    const { v, loft, ngon } = builder();
    loft([ngon(6, .34, .26, -1.7), ngon(6, .5, .34, -1.0), ngon(6, .44, .30, .3), ngon(6, .2, .13, 1.9), ngon(6, .03, .03, 2.9)], 0, .95);
    loft([ngon(6, .20, .10, -.5, 0, .30), ngon(6, .22, .17, .1, 0, .28), ngon(6, .08, .05, 1.0, 0, .20)], .5, .16);         // canopy
    for (const s of [-1, 1]) {
      const wing = (z0, z1, x, y, t) => [[x * s, y + t, z0], [x * s, y - t, z0], [x * s, y - t, z1], [x * s, y + t, z1]];
      loft([wing(-1.5, .7, .36, 0, .09), wing(-1.75, -.35, 1.5, -.16, .05), wing(-2.05, -1.25, 2.75, -.38, .02)], 0, .8);
      loft([wing(-1.62, -1.5, .5, .0, .095), wing(-2.13, -2.02, 2.75, -.38, .03)], 1.2, .3);                                  // trailing edge light
      loft([[[.32 * s, .2, -1.0], [.42 * s, .2, -1.0], [.42 * s, .2, -1.7], [.32 * s, .2, -1.7]], [[.66 * s, .98, -1.75], [.69 * s, .98, -1.75], [.69 * s, .98, -2.05], [.66 * s, .98, -2.05]]], 0, .7);
      loft([ngon(8, .20, .20, -2.0, .46 * s, 0), ngon(8, .25, .25, -1.2, .46 * s, 0), ngon(8, .16, .16, -.2, .5 * s, 0)], 0, .55, { back: 7 });
      loft([ngon(4, .05, .05, -.9, 2.05 * s, -.26), ngon(4, .05, .05, .9, 2.05 * s, -.26)], 0, .5, { front: 2 });            // wing gun
    }
    return v;
  }
  function funnelMesh() {
    const { v, loft, ngon } = builder();
    loft([ngon(4, .11, .11, -.62), ngon(4, .2, .15, -.2), ngon(4, .13, .09, .35), ngon(4, .035, .035, .85)], 0, 1, { back: 6, front: 4 });
    for (const s of [-1, 1]) loft([[[.12 * s, .03, .2], [.12 * s, -.03, .2], [.12 * s, -.03, -.5], [.12 * s, .03, -.5]], [[.52 * s, .01, -.35], [.52 * s, -.01, -.35], [.52 * s, -.01, -.8], [.52 * s, .01, -.8]]], .22, .8);
    return v;
  }
  function missileMesh() {
    const { v, loft, ngon } = builder();
    loft([ngon(6, .3, .3, -1.3), ngon(6, .34, .34, .8), ngon(6, .04, .04, 1.9)], .28, .6, { back: 8 });
    for (let i = 0; i < 4; i++) {
      const c = Math.cos(i * TAU / 4), s = Math.sin(i * TAU / 4), at = (r, z, t) => [c * r - s * t, s * r + c * t, z];
      loft([[at(.3, -.5, .03), at(.3, -.5, -.03), at(.3, -1.3, -.03), at(.3, -1.3, .03)], [at(.95, -1.2, .02), at(.95, -1.2, -.02), at(.95, -1.6, -.02), at(.95, -1.6, .02)]], .2, .6);
    }
    return v;
  }
  function slugMesh() {
    const { v, loft, ngon } = builder();
    loft([ngon(5, .1, .1, -2.4), ngon(5, .26, .26, .6), ngon(5, .02, .02, 2.4)], 1.4, 1);
    return v;
  }
  function crateMesh() {
    const { v, loft, ngon } = builder();
    loft([ngon(8, .8, .8, -1.6), ngon(8, 1.15, 1.15, -1.0), ngon(8, 1.15, 1.15, .9), ngon(8, .5, .5, 1.7)], .04, .5, { back: 7 });
    for (let i = 0; i < 4; i++) { const a = i * TAU / 4 + TAU / 8, x = Math.cos(a) * 1.15, y = Math.sin(a) * 1.15; loft([ngon(5, .34, .34, -1.2, x, y), ngon(5, .34, .34, 1.0, x, y), ngon(5, .05, .05, 1.6, x, y)], .55, .6); }
    return v;
  }
  function nodeMesh() {
    const { v, loft, ngon } = builder();
    loft([ngon(6, .5, .5, -1.4), ngon(6, 1.5, 1.5, -.5), ngon(6, 1.5, 1.5, .5), ngon(6, .6, .6, 1.3)], 0, .6, { front: 5 });
    loft([ngon(6, 1.62, 1.62, -.12), ngon(6, 1.62, 1.62, .12)], 1.7, .4);
    return v;
  }
  function coreMesh() {
    const { v, loft, ngon } = builder();
    loft([ngon(8, 1, 1, -9), ngon(8, 4.6, 4.6, -5), ngon(8, 5.4, 5.4, 0), ngon(8, 3.2, 3.2, 4), ngon(8, 1.8, 1.8, 5)], 0, .5, { front: 5 });
    for (let i = 0; i < 8; i++) {
      const a = i * TAU / 8, c = Math.cos(a), s = Math.sin(a), at = (r, z, t) => [c * r - s * t, s * r + c * t, z];
      loft([[at(4.6, 1.5, .5), at(4.6, 1.5, -.5), at(4.6, -3, -.5), at(4.6, -3, .5)], [at(13, .5, .22), at(13, .5, -.22), at(13, -1.2, -.22), at(13, -1.2, .22)]], .03, .55);
      loft([[at(5.2, 1.7, .12), at(5.2, 1.7, -.12), at(5.2, 1.5, -.12), at(5.2, 1.5, .12)], [at(12.6, .72, .1), at(12.6, .72, -.1), at(12.6, .5, -.1), at(12.6, .5, .1)]], 1.5, .4);
    }
    return v;
  }

  // ---------------------------------------------------------------------------
  // Renderer
  // ---------------------------------------------------------------------------
  UV.renderer = (canvas, opts) => {
    opts = opts || {};
    const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: 'high-performance' });
    if (!gl || !gl.getExtension('EXT_color_buffer_float') && !gl.getExtension('EXT_color_buffer_half_float')) return null;
    const parallel = gl.getExtension('KHR_parallel_shader_compile');

    const programs = {};
    const add = (name, vs, fs) => {
      const p = gl.createProgram(), shaders = [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]].map(([type, src]) => {
        const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(p, s); return s;
      });
      gl.linkProgram(p);
      programs[name] = { p, shaders, u: null };
    };
    add('bake', QUAD, BAKE); add('sky', QUAD, SKY); add('copy', QUAD, COPY);
    add('down', QUAD, DOWN); add('up', QUAD, UP); add('final', QUAD, FINAL);
    if (!opts.skyOnly) { add('mesh', MESH_V, MESH_F); add('beam', BEAM_V, BEAM_F); add('dot', DOT_V, DOT_F); }

    let linked = false, failed = '';
    function ready() {
      if (linked) return true;
      if (failed) return false;
      const list = Object.values(programs);
      if (parallel && list.some(o => !gl.getProgramParameter(o.p, parallel.COMPLETION_STATUS_KHR))) return false;
      for (const name in programs) {
        const o = programs[name];
        if (!gl.getProgramParameter(o.p, gl.LINK_STATUS)) {
          failed = name + ': ' + (o.shaders.map(s => gl.getShaderInfoLog(s)).join('\n') || gl.getProgramInfoLog(o.p) || 'link failed');
          if (!gl.isContextLost()) console.error('universe shader', failed);
          return false;
        }
        o.u = {};
        const n = gl.getProgramParameter(o.p, gl.ACTIVE_UNIFORMS);
        for (let i = 0; i < n; i++) { const name2 = gl.getActiveUniform(o.p, i).name.replace(/\[0\]$/, ''); o.u[name2] = gl.getUniformLocation(o.p, name2); }
      }
      return (linked = true);
    }
    const use = name => { gl.useProgram(programs[name].p); return programs[name].u; };
    const bind = (unit, target, tex, loc) => { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(target, tex); gl.uniform1i(loc, unit); };

    const emptyVao = gl.createVertexArray();
    const quad = () => { gl.bindVertexArray(emptyVao); gl.drawArrays(gl.TRIANGLES, 0, 3); };

    // 64^3 of white noise; the shader smooths it. The same for every seed: seeds move around in it.
    const noise = gl.createTexture();
    {
      const data = new Float32Array(64 * 64 * 64); let a = 0x9e3779b9;
      for (let i = 0; i < data.length; i++) { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; data[i] = ((t ^ (t >>> 14)) >>> 0) / 4294967296; }
      gl.bindTexture(gl.TEXTURE_3D, noise);
      gl.texImage3D(gl.TEXTURE_3D, 0, gl.R16F, 64, 64, 64, 0, gl.RED, gl.FLOAT, data);
      gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      for (const w of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R]) gl.texParameteri(gl.TEXTURE_3D, w, gl.REPEAT);
    }

    const CUBE = opts.cube || 1024;
    const cube = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_CUBE_MAP, cube);
    gl.texStorage2D(gl.TEXTURE_CUBE_MAP, Math.log2(CUBE) + 1, gl.RGBA16F, CUBE, CUBE);
    gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    const cubeFbo = gl.createFramebuffer();

    const target = (w, h) => {
      const tex = gl.createTexture(), fbo = gl.createFramebuffer();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      return { tex, fbo, w, h };
    };
    const drop = t => { if (t) { gl.deleteTexture(t.tex); gl.deleteFramebuffer(t.fbo); } };

    let W = 0, H = 0, skyT = null, main = null, ms = null, bloom = [];
    const LEVELS = [0.3, 0.4, 0.5, 0.62, 0.76, 0.9, 1];
    let level = LEVELS.length - 1 - (opts.start == null ? 3 : opts.start);
    const ceiling = opts.max || 1;
    const samples = opts.skyOnly ? 0 : Math.min(4, (gl.getInternalformatParameter(gl.RENDERBUFFER, gl.RGBA16F, gl.SAMPLES) || [])[0] || 0);

    function sizeSky() {
      const w = Math.max(16, Math.round(W * LEVELS[level])), h = Math.max(16, Math.round(H * LEVELS[level]));
      if (skyT && skyT.w === w && skyT.h === h) return;
      drop(skyT); skyT = target(w, h);
    }
    function resize(w, h) {
      if (w === W && h === H) return;
      W = canvas.width = w; H = canvas.height = h;
      drop(main); main = target(w, h);
      if (ms) { gl.deleteFramebuffer(ms.fbo); gl.deleteRenderbuffer(ms.color); gl.deleteRenderbuffer(ms.depth); ms = null; }
      if (!opts.skyOnly) {
        ms = { fbo: gl.createFramebuffer(), color: gl.createRenderbuffer(), depth: gl.createRenderbuffer() };
        gl.bindFramebuffer(gl.FRAMEBUFFER, ms.fbo);
        gl.bindRenderbuffer(gl.RENDERBUFFER, ms.color); gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, gl.RGBA16F, w, h);
        gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, ms.color);
        gl.bindRenderbuffer(gl.RENDERBUFFER, ms.depth); gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, gl.DEPTH_COMPONENT24, w, h);
        gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, ms.depth);
      }
      bloom.forEach(drop); bloom = [];
      for (let i = 0, bw = w >> 1, bh = h >> 1; i < 6 && bw > 4 && bh > 4; i++, bw >>= 1, bh >>= 1) bloom.push(target(bw, bh));
      sizeSky();
    }

    // Quality follows the frame time: a step down when frames are late, a step up when there
    // is room. A step up that failed is tried again later, and each time later still.
    // When two steps down in a row buy nothing, the screen is what is slow (a phone saving
    // power shows 30 frames a second), so the quality goes back and that pace is accepted.
    // At the bottom there is no second step to take, so the last one is looked at twice.
    // Near the cap of 60 a step may have helped without showing it, and no screen is that slow.
    let ema = 0, held = 0, frames = 0, late = 23, before = 0, from = 0, fruitless = 0, rose = false, blocked = 0, wait = 900;
    function move(next) { level = next; held = 0; ema = 0; sizeSky(); }
    function pace(gap) {
      if (!(gap > 0) || gap > 400) return;
      const g = Math.min(gap, 60);          // one hitch is not a slow machine
      ema = ema ? ema + (g - ema) * 0.08 : g; held++; frames++;
      if (held < 45) return;
      if (ema > late && (level > 0 || before)) {
        if (before && ema > before * 0.92 && ema < 55) fruitless++; else fruitless = 0;
        if (fruitless >= 2) { late = ema * 1.3; before = fruitless = 0; move(from); return; }
        if (!level) { held = 0; if (!fruitless) before = 0; return; }
        if (!before) from = level;
        before = ema;
        if (rose) { blocked = frames + wait; wait = Math.min(wait * 2, 20000); rose = false; }
        move(Math.max(0, level - (ema > 45 ? 2 : 1)));
      } else {
        before = fruitless = 0;
        if (held > 150) rose = false;
        if (ema < 17.6 && held > 150 && frames > blocked && level < LEVELS.length - 1 && LEVELS[level + 1] <= ceiling) { rose = true; move(level + 1); }
      }
    }

    // Meshes
    const meshes = {};
    const INST = 20;
    if (!opts.skyOnly) {
      const make = (name, data) => {
        const vao = gl.createVertexArray(), vb = gl.createBuffer(), ib = gl.createBuffer();
        gl.bindVertexArray(vao);
        gl.bindBuffer(gl.ARRAY_BUFFER, vb); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW);
        gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 32, 0);
        gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 32, 12);
        gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 2, gl.FLOAT, false, 32, 24);
        gl.bindBuffer(gl.ARRAY_BUFFER, ib);
        for (let i = 0; i < 5; i++) { gl.enableVertexAttribArray(3 + i); gl.vertexAttribPointer(3 + i, 4, gl.FLOAT, false, INST * 4, i * 16); gl.vertexAttribDivisor(3 + i, 1); }
        meshes[name] = { vao, ib, count: data.length / 8 };
      };
      make('ship', shipMesh()); make('funnel', funnelMesh()); make('missile', missileMesh()); make('slug', slugMesh());
      make('crate', crateMesh()); make('node', nodeMesh()); make('core', coreMesh());
    }
    const lights = (stride, divisor) => {
      const vao = gl.createVertexArray(), buf = gl.createBuffer();
      gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      for (let i = 0; i < stride / 4; i++) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 4, gl.FLOAT, false, stride * 4, i * 16); gl.vertexAttribDivisor(i, divisor); }
      return { vao, buf };
    };
    const beamBuf = opts.skyOnly ? null : lights(12, 1), dotBuf = opts.skyOnly ? null : lights(8, 0);

    let def = null, baked = 0;
    const flat = { P: new Float32Array(48), R: new Float32Array(48), A: new Float32Array(36), B: new Float32Array(36), T: new Float32Array(36) };
    function setUniverse(next) {
      def = next; baked = 0;
      next.worlds.forEach((w, i) => {
        flat.P.set([...w.pos, w.size], i * 4); flat.R.set([...w.ringDir, w.ring ? 1 : 0], i * 4);
        flat.A.set(w.a, i * 3); flat.B.set(w.b, i * 3); flat.T.set(w.atm, i * 3);
      });
    }
    // One face of the sky a call, so that a new universe never costs one long frame.
    function bake() {
      if (!def || baked >= 6) return baked >= 6;
      const u = use('bake');
      bind(0, gl.TEXTURE_3D, noise, u.uNoise);
      gl.uniform3fv(u.uNebA, def.pal.nebA); gl.uniform3fv(u.uNebB, def.pal.nebB); gl.uniform3fv(u.uBand, def.band); gl.uniform3fv(u.uOffset, def.offset);
      gl.uniform1f(u.uNebula, def.nebula); gl.uniform1i(u.uFace, baked);
      gl.bindFramebuffer(gl.FRAMEBUFFER, cubeFbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_CUBE_MAP_POSITIVE_X + baked, cube, 0);
      gl.viewport(0, 0, CUBE, CUBE); gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST);
      quad();
      if (++baked < 6) return false;
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_CUBE_MAP, cube); gl.generateMipmap(gl.TEXTURE_CUBE_MAP);
      return true;
    }
    // True once a frame can be drawn. Safe to call every frame while it is not.
    function prepare() { return ready() && !!def && bake(); }

    // A driver finishes compiling a shader inside the first draw that uses it, and does not say so.
    // A fence behind that draw does: true once the graphics card is through everything it was given.
    let fence = null;
    function settled() {
      if (!fence) { fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0); gl.flush(); return !fence; }
      if (gl.clientWaitSync(fence, 0, 0) === gl.TIMEOUT_EXPIRED) return false;
      gl.deleteSync(fence); fence = null;
      return true;
    }

    function view(u, s, tx, ty) {
      gl.uniform3fv(u.uEye, s.eye); gl.uniform3fv(u.uRight, s.basis[0]); gl.uniform3fv(u.uUp, s.basis[1]); gl.uniform3fv(u.uFwd, s.basis[2]); gl.uniform2f(u.uTan, tx, ty);
    }

    // s: cam, basis, fov, time, plus (when there is a foreground) eye, light, meshes, beams, dots.
    function render(s) {
      if (!W || !prepare()) return false;
      const ty = Math.tan(s.fov / 2), tx = ty * W / H, fx = s.fx || {};
      gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST);

      let u = use('sky');
      gl.bindFramebuffer(gl.FRAMEBUFFER, skyT.fbo); gl.viewport(0, 0, skyT.w, skyT.h);
      bind(0, gl.TEXTURE_3D, noise, u.uNoise); bind(1, gl.TEXTURE_CUBE_MAP, cube, u.uCube);
      gl.uniform3fv(u.uCam, s.cam); gl.uniform3fv(u.uRight, s.basis[0]); gl.uniform3fv(u.uUp, s.basis[1]); gl.uniform3fv(u.uFwd, s.basis[2]);
      gl.uniform2f(u.uTan, tx, ty); gl.uniform1f(u.uPx, 2 * ty / skyT.h); gl.uniform1f(u.uTime, s.time);
      gl.uniform3fv(u.uHot, def.pal.hot); gl.uniform3fv(u.uCool, def.pal.cool);
      gl.uniform1f(u.uDiscOut, def.discOut); gl.uniform1f(u.uJet, def.jet); gl.uniform1f(u.uGain, s.gain || 1);
      gl.uniform1i(u.uSteps, level < 2 ? 76 : level < 4 ? 96 : 118);
      gl.uniform4fv(u.uP, flat.P); gl.uniform4fv(u.uR, flat.R); gl.uniform3fv(u.uA, flat.A); gl.uniform3fv(u.uB, flat.B); gl.uniform3fv(u.uAtm, flat.T);
      quad();

      gl.bindFramebuffer(gl.FRAMEBUFFER, ms ? ms.fbo : main.fbo); gl.viewport(0, 0, W, H);
      u = use('copy'); bind(0, gl.TEXTURE_2D, skyT.tex, u.uTex); quad();

      if (ms) {
        gl.clear(gl.DEPTH_BUFFER_BIT);
        if (s.meshes) {
          gl.enable(gl.DEPTH_TEST); gl.depthMask(true);
          u = use('mesh'); view(u, s, tx, ty);
          gl.uniform3fv(u.uLight, s.light); gl.uniform3fv(u.uHot, def.pal.hot); gl.uniform3fv(u.uCool, def.pal.cool);
          for (const name in s.meshes) {
            const list = s.meshes[name], m = meshes[name];
            if (!list || !list.length || !m) continue;
            gl.bindVertexArray(m.vao); gl.bindBuffer(gl.ARRAY_BUFFER, m.ib);
            gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(list), gl.DYNAMIC_DRAW);
            gl.drawArraysInstanced(gl.TRIANGLES, 0, m.count, list.length / INST);
          }
          gl.depthMask(false);
        }
        gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
        if (s.beams && s.beams.length) {
          u = use('beam'); view(u, s, tx, ty);
          gl.bindVertexArray(beamBuf.vao); gl.bindBuffer(gl.ARRAY_BUFFER, beamBuf.buf);
          gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(s.beams), gl.DYNAMIC_DRAW);
          gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, s.beams.length / 12);
        }
        if (s.dots && s.dots.length) {
          u = use('dot'); view(u, s, tx, ty); gl.uniform1f(u.uH, H);
          gl.bindVertexArray(dotBuf.vao); gl.bindBuffer(gl.ARRAY_BUFFER, dotBuf.buf);
          gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(s.dots), gl.DYNAMIC_DRAW);
          gl.drawArrays(gl.POINTS, 0, s.dots.length / 8);
        }
        gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST); gl.depthMask(true);
        gl.bindFramebuffer(gl.READ_FRAMEBUFFER, ms.fbo); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, main.fbo);
        gl.blitFramebuffer(0, 0, W, H, 0, 0, W, H, gl.COLOR_BUFFER_BIT, gl.NEAREST);
      }

      u = use('down');
      let src = main;
      bloom.forEach((b, i) => {
        gl.bindFramebuffer(gl.FRAMEBUFFER, b.fbo); gl.viewport(0, 0, b.w, b.h);
        bind(0, gl.TEXTURE_2D, src.tex, u.uTex); gl.uniform2f(u.uPix, .5 / src.w * 1.5, .5 / src.h * 1.5); gl.uniform1f(u.uCut, i ? 0 : .75);
        quad(); src = b;
      });
      u = use('up'); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
      for (let i = bloom.length - 1; i > 0; i--) {
        const from = bloom[i], to = bloom[i - 1];
        gl.bindFramebuffer(gl.FRAMEBUFFER, to.fbo); gl.viewport(0, 0, to.w, to.h);
        bind(0, gl.TEXTURE_2D, from.tex, u.uTex); gl.uniform2f(u.uPix, 1 / from.w, 1 / from.h); quad();
      }
      gl.disable(gl.BLEND);

      u = use('final');
      gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, W, H);
      bind(0, gl.TEXTURE_2D, main.tex, u.uTex); bind(1, gl.TEXTURE_2D, bloom[0].tex, u.uBloom);
      gl.uniform4f(u.uFx, fx.fade || 0, fx.flash || 0, fx.hurt || 0, .006 + (fx.split || 0)); gl.uniform3f(u.uFx2, .16, fx.tunnel || 0, fx.expose || 1);
      gl.uniform4fv(u.uShade, s.shade || [0, 0, 0, 0]);
      gl.uniform1f(u.uTime, s.time); gl.uniform3fv(u.uHot, def.pal.hot);
      quad();
      return true;
    }

    return {
      gl, resize, render, prepare, settled, setUniverse, pace,
      get failed() { return failed; },
      get scale() { return LEVELS[level]; },
      set scale(v) { level = LEVELS.reduce((best, x, i) => (Math.abs(x - v) < Math.abs(LEVELS[best] - v) ? i : best), 0); if (W) sizeSky(); }
    };
  };
})();
