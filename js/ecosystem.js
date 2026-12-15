// Experiment 03: a meadow at dusk that learns to flash in time.
//
// Every firefly has its own little clock. When the clock runs out it flashes and
// starts again. Seeing a neighbour flash nudges its own clock a little forward
// (pulse coupling, after Mirollo and Strogatz, 1990). Nobody leads and nobody
// counts, yet after a few dozen flashes the whole meadow blinks as one. Click to
// startle them: the nervous ones scatter, their clocks are knocked out of step,
// and you can watch the synchrony grow back on the raster in the corner.
//
// The weather is layered noise: a slow breeze plus gusts whose chaos you set.
// The grass, the drifting leaves and the pollen all read the same wind, and the
// fireflies fight it with a wandering random walk of their own.

(() => {
  'use strict';
  const K = window.LabKit;
  const root = document.querySelector('[data-lab="ecosystem"]');
  if (!K || !root) return;
  const canvas = document.getElementById('ecosystem-canvas');
  const c = canvas.getContext('2d', { alpha: false });
  const $ = id => document.getElementById(id);
  const ui = {
    disturb: $('eco-disturb'), reset: $('eco-reset'), reroll: $('eco-reroll'), seed: $('eco-seed'),
    swarm: $('eco-swarm'), swarmValue: $('eco-swarm-value'),
    coupling: $('eco-coupling'), couplingValue: $('eco-coupling-value'),
    nerves: $('eco-bug-nerves'), nervesValue: $('eco-bug-nerves-value'),
    chaos: $('eco-breeze-chaos'), chaosValue: $('eco-breeze-chaos-value'),
    state: $('eco-bug-state'), sync: $('eco-sync'), wind: $('eco-wind'), rate: $('eco-rate'), startles: $('eco-startles'), period: $('eco-period')
  };
  const num = (el, d) => { const v = parseFloat(el && el.value); return Number.isFinite(v) ? v : d; };
  const TAU = Math.PI * 2;
  const { ink, clamp } = K;

  // ---------------------------------------------------------------------------
  // Seeded gradient noise
  // ---------------------------------------------------------------------------
  let perm = new Uint8Array(512);
  function seedNoise(r) {
    const p = new Uint8Array(256);
    for (let i = 0; i < 256; i++) p[i] = i;
    for (let i = 255; i > 0; i--) { const j = r.int(i + 1); const t = p[i]; p[i] = p[j]; p[j] = t; }
    for (let i = 0; i < 512; i++) perm[i] = p[i & 255];
  }
  const fade = t => t * t * t * (t * (t * 6 - 15) + 10);
  function grad(h, x, y) { const a = (h & 7) * (TAU / 8); return Math.cos(a) * x + Math.sin(a) * y; }
  function noise(x, y) {
    const xi = Math.floor(x), yi = Math.floor(y);
    const xf = x - xi, yf = y - yi;
    const X = xi & 255, Y = yi & 255;
    const aa = perm[perm[X] + Y], ab = perm[perm[X] + Y + 1], ba = perm[perm[X + 1] + Y], bb = perm[perm[X + 1] + Y + 1];
    const u = fade(xf), v = fade(yf);
    const x1 = grad(aa, xf, yf) + (grad(ba, xf - 1, yf) - grad(aa, xf, yf)) * u;
    const x2 = grad(ab, xf, yf - 1) + (grad(bb, xf - 1, yf - 1) - grad(ab, xf, yf - 1)) * u;
    return (x1 + (x2 - x1) * v) * 1.4;
  }

  // ---------------------------------------------------------------------------
  // World: height is 1, width is the aspect ratio. y grows downward.
  // ---------------------------------------------------------------------------
  let A = 1.6;
  let flies = [], leaves = [], motes = [], blades = [], stars = [], ridge = [];
  let flashes = [];               // [time, index] for the raster
  let syncHistory = [];
  let shocks = [];
  let startles = 0, flashCount = 0, t = 0, acc = 0, windNow = 0, rate = 0, order = 0;
  let rnd = K.rng('mote-field');
  const backdrop = document.createElement('canvas');
  const glow = document.createElement('canvas');

  (function makeGlow() {
    glow.width = glow.height = 128;
    const g = glow.getContext('2d');
    const rg = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    rg.addColorStop(0, 'rgba(250,255,210,1)');
    rg.addColorStop(0.08, 'rgba(232,255,150,.95)');
    rg.addColorStop(0.25, 'rgba(210,247,104,.42)');
    rg.addColorStop(0.55, 'rgba(160,210,80,.12)');
    rg.addColorStop(1, 'rgba(120,170,60,0)');
    g.fillStyle = rg;
    g.fillRect(0, 0, 128, 128);
  })();

  const swarm = () => clamp(Math.round(num(ui.swarm, 120)), 8, 320);
  const coupling = () => clamp(num(ui.coupling, 45), 0, 100) / 100;
  const nerves = () => clamp(num(ui.nerves, 72), 10, 95) / 100;
  const chaos = () => clamp(num(ui.chaos, 58), 5, 95) / 100;

  function wind(x, y, time) {
    const ch = chaos();
    // A steady breeze from the west that swells and fades, plus turbulence.
    const swell = 0.55 + 0.45 * noise(time * 0.07, 3.1);
    let wx = 0.05 + 0.09 * swell;
    let wy = 0;
    const s = 1.6 + ch * 2.2;
    wx += noise(x * s * 0.6 - time * 0.25, y * s * 0.6 + 10) * 0.12 * ch;
    wy += noise(x * s * 0.6 + 40 - time * 0.25, y * s * 0.6) * 0.08 * ch;
    // Gusts: a travelling band of stronger air.
    const gust = Math.max(0, noise(x * 0.9 - time * 0.55, 7.7) - 0.15) * (0.25 + ch * 0.55);
    wx += gust;
    return [wx, wy];
  }

  function reset(initial) {
    rnd = K.rng((ui.seed && ui.seed.value) || 'mote-field');
    seedNoise(rnd);
    const n = swarm();
    flies = [];
    for (let i = 0; i < n; i++) {
      flies.push({
        x: rnd.range(0.05, A - 0.05), y: rnd.range(0.25, 0.82),
        vx: 0, vy: 0, head: rnd() * TAU,
        phase: rnd(),
        // Natural periods spread about one second.
        freq: 1 / rnd.range(0.94, 1.08),
        glow: 0, fear: 0, size: rnd.range(0.7, 1.25)
      });
    }
    leaves = [];
    for (let i = 0; i < 7; i++) leaves.push({ x: rnd.range(0, A), y: rnd.range(0.1, 0.6), vx: 0, vy: 0, a: rnd() * TAU, w: 0, s: rnd.range(0.018, 0.03), tone: rnd() });
    motes = [];
    for (let i = 0; i < 220; i++) { const x = rnd() * A, y = rnd(); motes.push({ x, y, px: x, py: y, life: rnd() }); }
    buildGrass();
    stars = [];
    for (let i = 0; i < 90; i++) stars.push([rnd(), rnd() * 0.5, rnd()]);
    ridge = [];
    for (let i = 0; i <= 64; i++) ridge.push(0.46 + noise(i * 0.11, 50) * 0.08 + noise(i * 0.4, 60) * 0.02);
    flashes = []; syncHistory = []; shocks = [];
    startles = 0; flashCount = 0; t = 0; acc = 0; rate = 0;
    paintBackdrop();
    // With reduced motion the lab shows one still frame, so make it a frame worth seeing.
    if (lab.reduced) for (let i = 0; i < 1800; i++) step();
    measure();
    if (initial !== true) lab.touched();
    lab.draw();
    lab.refresh();
  }

  // The grass is scenery: it has its own random stream and is laid out again for the
  // meadow's width whenever the frame changes shape, without touching the fireflies.
  let grassFor = 0;
  function buildGrass() {
    const g = K.rng(((ui.seed && ui.seed.value) || 'mote-field') + '/grass');
    grassFor = A;
    blades = [];
    const nb = Math.round(260 * Math.max(1, A / 1.6));
    for (let i = 0; i < nb; i++) blades.push({ x: g() * (A + 0.1) - 0.05, h: g.range(0.06, 0.2) * (g() < 0.15 ? 1.5 : 1), lean: g.range(-0.25, 0.25), depth: g(), stiff: g.range(0.6, 1.3), flower: g() < 0.05 });
    blades.sort((a, b) => a.depth - b.depth);
  }

  function paintBackdrop() {
    const W = lab.w, H = lab.h, dpr = lab.dpr;
    if (!W) return;
    backdrop.width = Math.round(W * dpr); backdrop.height = Math.round(H * dpr);
    const b = backdrop.getContext('2d');
    b.setTransform(dpr, 0, 0, dpr, 0, 0);
    const sky = b.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, '#070908');
    sky.addColorStop(0.45, '#0e130d');
    sky.addColorStop(0.62, '#151d12');
    sky.addColorStop(1, '#090b08');
    b.fillStyle = sky; b.fillRect(0, 0, W, H);
    for (const [x, y, k] of stars) {
      b.fillStyle = 'rgba(241,242,233,' + (0.08 + k * 0.3) + ')';
      b.fillRect(x * W, y * H, k > 0.85 ? 1.6 : 1, k > 0.85 ? 1.6 : 1);
    }
    // The last light, low on the horizon.
    const dusk = b.createRadialGradient(W * 0.68, H * 0.58, 0, W * 0.68, H * 0.58, W * 0.55);
    dusk.addColorStop(0, 'rgba(183,223,94,.07)');
    dusk.addColorStop(1, 'rgba(183,223,94,0)');
    b.fillStyle = dusk; b.fillRect(0, 0, W, H);
    // A treeline.
    b.fillStyle = '#080a07';
    b.beginPath(); b.moveTo(0, H);
    ridge.forEach((v, i) => b.lineTo(i / 64 * W, v * H));
    b.lineTo(W, H); b.closePath(); b.fill();
    b.fillStyle = '#060705';
    b.beginPath(); b.moveTo(0, H);
    for (let i = 0; i <= 64; i++) b.lineTo(i / 64 * W, (ridge[i] + 0.06 + noise(i * 0.7, 80) * 0.025) * H);
    b.lineTo(W, H); b.closePath(); b.fill();
  }

  // ---------------------------------------------------------------------------
  // Simulation, at a fixed 120 steps a second so a seed always plays the same way
  // ---------------------------------------------------------------------------
  const DT = 1 / 120;
  const SEE = 0.32;               // how far a firefly can see a flash, in heights

  function step() {
    t += DT;
    const k = coupling(), nv = nerves();
    const n = flies.length;
    // Clocks first: every flash nudges the neighbours who saw it.
    const fired = [];
    for (let i = 0; i < n; i++) {
      const f = flies[i];
      f.phase += f.freq * DT * (f.fear > 0.5 ? 1.6 : 1);
      if (f.phase >= 1) { f.phase -= 1; fired.push(i); }
    }
    // A flash can tip a neighbour into flashing too, which is seen in turn: an avalanche.
    const lit = new Set(fired);
    for (let q = 0; q < fired.length; q++) {
      const i = fired[q], f = flies[i];
      f.glow = 1;
      flashCount++;
      flashes.push([t, i]);
      if (k <= 0) continue;
      for (let j = 0; j < n; j++) {
        if (lit.has(j)) continue;
        const g = flies[j];
        const dx = g.x - f.x, dy = g.y - f.y;
        const d2 = dx * dx + dy * dy;
        if (d2 > SEE * SEE) continue;
        // Pulse coupling: an advance that grows with the clock's own phase, so clocks
        // close to firing are pulled over the edge and the group snaps together.
        const near = 1 - Math.sqrt(d2) / SEE;
        g.phase += k * 0.04 * (0.35 + 0.65 * near) * (0.25 + g.phase);
        if (g.phase >= 1) { g.phase = 0; lit.add(j); fired.push(j); }
      }
    }
    // Then flight: a wandering heading, the wind, soft walls, and fear.
    for (let i = 0; i < n; i++) {
      const f = flies[i];
      f.head += (rnd() - 0.5) * (2.4 + nv * 5) * DT * 6;
      const [wx, wy] = wind(f.x, f.y, t);
      const thrust = 0.11 + nv * 0.05;
      let ax = Math.cos(f.head) * thrust + wx * 0.3;
      let ay = Math.sin(f.head) * thrust * 0.7 + wy * 0.3;
      // Stay over the meadow.
      if (f.y < 0.22) ay += (0.22 - f.y) * 4;
      if (f.y > 0.86) ay -= (f.y - 0.86) * 6;
      if (f.x < 0.1) ax += (0.1 - f.x) * 8;
      if (f.x > A - 0.1) ax -= (f.x - (A - 0.1)) * 8;
      // A firefly that finds itself pushed against the edge turns back into the meadow.
      if (f.x > A - 0.06 && Math.cos(f.head) > 0) f.head = Math.PI - f.head;
      if (f.x < 0.06 && Math.cos(f.head) < 0) f.head = Math.PI - f.head;
      // Shocks: the nervous ones flee, harder the closer they were.
      for (const s of shocks) {
        const dx = f.x - s.x, dy = f.y - s.y, d = Math.hypot(dx, dy) + 1e-3;
        const front = Math.abs(d - s.r);
        if (front < 0.03 && !s.hit.has(i) && d < 0.25 + nv * 0.35) {
          s.hit.add(i);
          const push = (0.9 + nv * 1.8) * (1 - d / (0.25 + nv * 0.35) * 0.6);
          f.vx += dx / d * push; f.vy += dy / d * push;
          f.fear = 1;
          // Startled clocks are knocked out of step.
          f.phase = rnd();
          startles++;
        }
      }
      f.vx = (f.vx + ax * DT * 6) * Math.pow(0.2, DT);
      f.vy = (f.vy + ay * DT * 6) * Math.pow(0.2, DT);
      f.x += f.vx * DT; f.y += f.vy * DT;
      f.glow *= Math.pow(0.0009, DT);
      f.fear *= Math.pow(0.25, DT);
    }
    for (const s of shocks) s.r += DT * 0.9;
    shocks = shocks.filter(s => s.r < 1.2);

    // Leaves: inertia, drag toward the air speed, torque from gusts, a little gravity.
    for (const L of leaves) {
      const [wx, wy] = wind(L.x, L.y, t);
      L.vx += (wx * 1.25 - L.vx) * DT * 1.4;
      L.vy += (wy * 1.2 - L.vy) * DT * 1.4 + DT * 0.012 * Math.cos(L.a * 2);
      L.w += ((wx - L.vx) * 18 + Math.sin(L.a * 3 + t) * 0.6 - L.w * 0.8) * DT;
      L.a += L.w * DT;
      L.x += L.vx * DT; L.y += L.vy * DT;
      if (L.x > A + 0.08) { L.x = -0.08; L.y = rnd.range(0.1, 0.55); }
      if (L.x < -0.1) L.x = A + 0.05;
      if (L.y > 0.9) L.vy -= DT * 0.3;
      if (L.y < 0.04) L.vy += DT * 0.3;
    }
    // Pollen: weightless, it shows the wind itself.
    for (const m of motes) {
      const [wx, wy] = wind(m.x, m.y, t);
      m.px = m.x; m.py = m.y;
      m.x += wx * DT * 1.6; m.y += wy * DT * 1.6;
      m.life -= DT * 0.12;
      if (m.life <= 0 || m.x > A + 0.02) { m.x = rnd() * A * 0.3 - 0.02; m.y = rnd(); m.px = m.x; m.py = m.y; m.life = 1; }
    }
  }

  function measure() {
    // Kuramoto order parameter: 1 when every clock reads the same, near 0 when scattered.
    let sx = 0, sy = 0;
    for (const f of flies) { sx += Math.cos(f.phase * TAU); sy += Math.sin(f.phase * TAU); }
    order = Math.hypot(sx, sy) / Math.max(1, flies.length);
    const cut = t - 6;
    while (flashes.length && flashes[0][0] < cut) flashes.shift();
    rate = flashes.length / Math.min(6, Math.max(t, 0.5));
    syncHistory.push([t, order]);
    while (syncHistory.length && syncHistory[0][0] < t - 30) syncHistory.shift();
    windNow = Math.hypot(...wind(A * 0.5, 0.6, t));
  }

  // ---------------------------------------------------------------------------
  // Drawing
  // ---------------------------------------------------------------------------
  function draw() {
    const W = lab.w, H = lab.h, dpr = lab.dpr;
    if (!backdrop.width) paintBackdrop();
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.drawImage(backdrop, 0, 0, W, H);
    const S = H; // pixels per world unit
    const meadowLight = clamp(rate / Math.max(1, flies.length) * order, 0, 1);

    // Pollen streaks.
    c.strokeStyle = 'rgba(214,232,190,.13)';
    c.lineWidth = 1;
    c.beginPath();
    for (const m of motes) {
      const dx = (m.x - m.px) * S * 3.5, dy = (m.y - m.py) * S * 3.5;
      c.moveTo(m.x * S, m.y * S); c.lineTo(m.x * S - dx, m.y * S - dy);
    }
    c.stroke();

    // Grass, back half: it sways with the wind at its own base.
    drawGrass(0, 0.55, S, W, H);

    // Leaves.
    for (const L of leaves) {
      const x = L.x * S, y = L.y * S, s = L.s * S;
      c.save();
      c.translate(x, y); c.rotate(L.a);
      c.scale(1, 0.35 + 0.65 * Math.abs(Math.cos(L.a * 1.7 + L.tone * 5)));
      c.fillStyle = L.tone > 0.5 ? 'rgba(120,150,70,.85)' : 'rgba(150,140,80,.8)';
      c.beginPath();
      c.moveTo(-s, 0); c.quadraticCurveTo(0, -s * 0.55, s, 0); c.quadraticCurveTo(0, s * 0.55, -s, 0);
      c.fill();
      c.strokeStyle = 'rgba(20,28,14,.6)';
      c.beginPath(); c.moveTo(-s, 0); c.lineTo(s * 1.15, 0); c.stroke();
      c.restore();
    }

    // Fireflies: a dim body always, the flash as additive light.
    c.globalCompositeOperation = 'lighter';
    for (const f of flies) {
      const x = f.x * S, y = f.y * S;
      const g = f.glow;
      if (g > 0.02) {
        const r = (10 + 34 * g) * f.size;
        c.globalAlpha = Math.min(1, g * 1.15);
        c.drawImage(glow, x - r, y - r, r * 2, r * 2);
      }
      c.globalAlpha = 0.5 + 0.5 * g;
      c.fillStyle = f.fear > 0.4 ? '#9cd3be' : '#d2f768';
      c.fillRect(x - 1, y - 1, 2, 2);
    }
    c.globalAlpha = 1;
    // When the meadow flashes as one, the grass catches it.
    if (meadowLight > 0.02) {
      const lg = c.createLinearGradient(0, H * 0.5, 0, H);
      lg.addColorStop(0, 'rgba(210,247,104,0)');
      lg.addColorStop(1, 'rgba(210,247,104,' + (meadowLight * 0.06) + ')');
      c.fillStyle = lg; c.fillRect(0, H * 0.5, W, H * 0.5);
    }
    c.globalCompositeOperation = 'source-over';

    drawGrass(0.55, 1.01, S, W, H);

    // Shock rings.
    for (const s of shocks) {
      c.strokeStyle = 'rgba(156,211,190,' + Math.max(0, 0.6 - s.r * 0.6) + ')';
      c.lineWidth = 1.5;
      c.beginPath(); c.arc(s.x * S, s.y * S, s.r * S, 0, TAU); c.stroke();
    }
    c.lineWidth = 1;

    if (W >= 560) drawRaster(W, H);
  }

  function drawGrass(d0, d1, S, W, H) {
    for (const b of blades) {
      if (b.depth < d0 || b.depth >= d1) continue;
      const base = H * (0.9 + b.depth * 0.12);
      const x = b.x * S;
      const [wx] = wind(b.x, 0.9, t);
      const bend = (b.lean + wx * 3.2 / b.stiff) * b.h * S;
      const hgt = b.h * S * (0.8 + b.depth * 0.4);
      const shade = 0.25 + b.depth * 0.5;
      c.strokeStyle = 'rgba(' + Math.round(40 + 60 * shade) + ',' + Math.round(60 + 90 * shade) + ',' + Math.round(34 + 30 * shade) + ',' + (0.55 + b.depth * 0.45) + ')';
      c.lineWidth = 1 + b.depth * 1.4;
      c.beginPath();
      c.moveTo(x, base);
      c.quadraticCurveTo(x + bend * 0.25, base - hgt * 0.6, x + bend, base - hgt + Math.abs(bend) * 0.25);
      c.stroke();
      if (b.flower) {
        c.fillStyle = 'rgba(226,214,150,.75)';
        c.beginPath(); c.arc(x + bend, base - hgt + Math.abs(bend) * 0.25, 2.2, 0, TAU); c.fill();
      }
    }
    c.lineWidth = 1;
  }

  // The raster: each row a firefly (ordered by its clock), each dot a flash.
  // Synchrony shows up as vertical stripes.
  function drawRaster(W, H) {
    const iw = Math.min(280, W * 0.32), ih = 128, x0 = W - iw - 16, y0 = 16 + 24;
    c.fillStyle = 'rgba(8,10,7,.78)';
    c.fillRect(x0, y0, iw, ih);
    c.strokeStyle = 'rgba(61,70,54,.9)';
    c.strokeRect(x0 + 0.5, y0 + 0.5, iw - 1, ih - 1);
    ink.label(c, 'Flash raster · last 6 s', x0 + 10, y0 + 16, { size: 9, color: ink.ink4 });
    ink.label(c, 'r ' + order.toFixed(2), x0 + iw - 10, y0 + 16, { size: 9, color: ink.lime, align: 'right', raw: true });
    const gx = x0 + 10, gy = y0 + 26, gw = iw - 20, gh = ih - 58;
    const n = Math.max(1, flies.length);
    c.fillStyle = ink.lime;
    for (const [ft, i] of flashes) {
      const px = gx + (1 - (t - ft) / 6) * gw;
      c.fillRect(px, gy + (i / n) * gh, 1.5, Math.max(1, gh / n));
    }
    // The order parameter over the last 30 seconds.
    const sy0 = y0 + ih - 10, sh = 22;
    c.strokeStyle = ink.line2;
    c.beginPath(); c.moveTo(gx, sy0 + 0.5); c.lineTo(gx + gw, sy0 + 0.5); c.stroke();
    c.strokeStyle = ink.mint;
    c.lineWidth = 1.4;
    c.beginPath();
    syncHistory.forEach(([ht, r], k) => {
      const px = gx + (1 - (t - ht) / 30) * gw, py = sy0 - r * sh;
      if (k) c.lineTo(px, py); else c.moveTo(px, py);
    });
    c.stroke();
    c.lineWidth = 1;
  }

  function disturb(x, y) {
    shocks.push({ x, y, r: 0, hit: new Set() });
    for (const L of leaves) {
      const dx = L.x - x, dy = L.y - y, d = Math.hypot(dx, dy) + 0.05;
      L.vx += dx / d * 0.25 / d * 0.1; L.vy += dy / d * 0.25 / d * 0.1; L.w += (Math.random() - 0.5) * 6;
    }
  }

  function readouts() {
    K.text(ui.swarmValue, String(swarm()));
    K.text(ui.couplingValue, String(Math.round(coupling() * 100)));
    K.text(ui.nervesValue, String(Math.round(nerves() * 100)));
    K.text(ui.chaosValue, String(Math.round(chaos() * 100)));
    const scared = flies.some(f => f.fear > 0.4);
    K.text(ui.state, scared ? 'Scattered' : order > 0.9 ? 'In unison' : order > 0.55 ? 'Locking in' : 'Out of step');
    K.text(ui.sync, Math.round(order * 100) + '%');
    K.text(ui.wind, windNow.toFixed(2));
    K.text(ui.rate, rate.toFixed(1) + '/s');
    K.text(ui.startles, String(startles));
    // The meadow's period: the mean of the flies' natural ones.
    let mf = 0;
    for (const f of flies) mf += 1 / f.freq;
    K.text(ui.period, (mf / Math.max(1, flies.length)).toFixed(2) + ' s');
  }

  const lab = K.create({
    root, prefix: 'eco', canvas,
    resize(w, h) {
      const oldA = A;
      A = w / h;
      paintBackdrop();
      if (!flies.length) reset(true);
      else if (A !== oldA) {
        // The meadow keeps its height and changes width: everything keeps its place
        // across it, so a narrower frame (a phone turned) does not hide the swarm.
        const k = A / oldA;
        for (const f of flies) f.x *= k;
        for (const l of leaves) l.x *= k;
        for (const m of motes) { m.x *= k; m.px *= k; }
        for (const s of shocks) s.x *= k;
        if (Math.abs(A - grassFor) > 0.01) buildGrass();
        if (!lab.running) draw();
      }
    },
    frame(dt) {
      acc += dt;
      let k = 0;
      while (acc >= DT && k < 12) { step(); acc -= DT; k++; }
      if (k === 12) acc = 0;
      measure();
      draw();
    },
    draw() { if (flies.length) draw(); },
    readouts
  });
  if (!lab) return;

  // A startle from the canvas or the button: a stopped meadow starts, and under reduced
  // motion it shows one still a second after the shock instead.
  function startle(x, y) {
    disturb(x, y);
    lab.touched();
    if (!lab.running && !lab.reduced) lab.play();
    else if (!lab.running) { for (let i = 0; i < 120; i++) step(); measure(); draw(); lab.refresh(); }
  }
  canvas.classList.add('is-touchable');
  canvas.addEventListener('pointerdown', e => {
    const r = canvas.getBoundingClientRect();
    startle((e.clientX - r.left) / r.height, (e.clientY - r.top) / r.height);
  });
  if (ui.disturb) ui.disturb.addEventListener('click', () => startle(A * (0.3 + rnd() * 0.4), 0.45 + rnd() * 0.2));
  if (ui.reset) ui.reset.addEventListener('click', () => reset());
  if (ui.reroll) ui.reroll.addEventListener('click', () => { ui.seed.value = K.freshSeed(); reset(); });
  if (ui.swarm) { ui.swarm.addEventListener('input', () => { lab.touched(); lab.refresh(); }); ui.swarm.addEventListener('change', () => reset()); }
  for (const el of [ui.coupling, ui.nerves, ui.chaos]) if (el) el.addEventListener('input', () => { lab.touched(); lab.refresh(); });
  if (ui.seed) {
    ui.seed.addEventListener('change', () => reset());
    ui.seed.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); reset(); } });
  }
})();
