// Experiment 05: a cloud chamber you can steer.
//
// A cloud chamber is a box of vapour on the edge of condensing. A charged
// particle crossing it strips electrons off the molecules in its way, droplets
// form on those ions, and for a few seconds the particle's path hangs in the air
// as a line of mist. This lab models the shapes that physics gives each kind of
// track, so they can be told apart the way they are in a real chamber:
//
//   alpha     heavy, doubly charged, slow: a short, thick, dead straight stub
//   muon      from cosmic rays, fast and minimum ionising: a long faint line
//             that barely bends, sometimes kicking out a little delta ray
//   electron  light: easily bent by the field and knocked about by collisions,
//             it loses energy as it goes, so its curl tightens into a spiral
//   positron  the same, curling the other way
//   pair      an invisible gamma ray turns into an electron and a positron:
//             a V whose arms curl in opposite directions
//
// The magnetic field bends every charged track with radius r = p / (qB). Flip
// its sign and every curl flips. Click to drop an alpha source in the chamber.
// A visual model for intuition, not detector data or a measurement.

(() => {
  'use strict';
  const K = window.LabKit;
  const root = document.querySelector('[data-lab="chamber"]');
  if (!K || !root) return;
  const canvas = document.getElementById('chamber-canvas');
  const c = canvas.getContext('2d', { alpha: false });
  const $ = id => document.getElementById(id);
  const ui = {
    shower: $('cc-shower'), clear: $('cc-clear'),
    field: $('cc-field'), fieldValue: $('cc-field-value'), rate: $('cc-rate'), rateValue: $('cc-rate-value'),
    labels: $('cc-labels'),
    alpha: $('cc-n-alpha'), muon: $('cc-n-muon'), electron: $('cc-n-electron'), pair: $('cc-n-pair'), drops: $('cc-drops'), sources: $('cc-n-sources')
  };
  const { ink, clamp } = K;
  const num = (el, d) => { const v = parseFloat(el && el.value); return Number.isFinite(v) ? v : d; };
  const TAU = Math.PI * 2;
  const rnd = K.rng('chamber/' + Date.now());

  // Droplets live in flat typed arrays: tens of thousands at a time.
  const CAP = 60000;
  const dx = new Float32Array(CAP), dy = new Float32Array(CAP), dsc = new Float32Array(CAP), born = new Float32Array(CAP), life = new Float32Array(CAP), size = new Float32Array(CAP), bright = new Float32Array(CAP);
  let head = 0, live = 0;
  let t = 0;
  let sources = [];
  let cursor = null;              // keyboard crosshair
  // Droplets, labels, sources and the crosshair are kept in scene coordinates: the
  // frame's size when the chamber first appeared. Each resize fits that scene to the
  // new frame from scratch (one scale about the centre), so sizes never compound.
  let sceneW = 0, sceneH = 0, vk = 1, vox = 0, voy = 0;
  const toScreen = (x, y) => [vox + vk * x, voy + vk * y];
  const toScene = (x, y) => [(x - vox) / vk, (y - voy) / vk];
  const onScreen = p => { const [x, y] = toScreen(p.x, p.y); return [clamp(x, 8, lab.w - 8), clamp(y, 8, lab.h - 8)]; };
  let tags = [];                  // labels for fresh tracks
  const counts = { alpha: 0, muon: 0, electron: 0, positron: 0, pair: 0 };
  const due = { muon: 0, electron: 0, alpha: 0, pair: 0 };
  let haze = [];
  // One soft droplet, drawn once and stamped thousands of times.
  const dot = document.createElement('canvas');
  dot.width = dot.height = 16;
  (() => {
    const g = dot.getContext('2d');
    const rg = g.createRadialGradient(8, 8, 0, 8, 8, 8);
    rg.addColorStop(0, 'rgba(240,246,234,1)');
    rg.addColorStop(0.35, 'rgba(232,240,226,.7)');
    rg.addColorStop(1, 'rgba(232,240,226,0)');
    g.fillStyle = rg; g.fillRect(0, 0, 16, 16);
  })();

  const field = () => clamp(num(ui.field, 45), -100, 100) / 100;
  const rate = () => clamp(num(ui.rate, 50), 0, 100) / 50;

  function drop(x, y, delay, lifeS, s, b) {
    const i = head;
    head = (head + 1) % CAP;
    // The droplet's drift and sink are in pixels of the frame it formed in (dsc), and
    // are fitted along with its position when the frame changes.
    dx[i] = (x - vox) / vk; dy[i] = (y - voy) / vk; dsc[i] = 1 / vk; born[i] = t + delay; life[i] = lifeS; size[i] = s; bright[i] = b;
  }

  // ---------------------------------------------------------------------------
  // Tracks. Lengths are in chamber heights (H), so the picture scales.
  // ---------------------------------------------------------------------------
  // Walk a charged particle through the field, losing momentum and scattering,
  // and lay droplets along its path. Returns the end point.
  function trace(x, y, ang, p, q, kind, opts) {
    opts = opts || {};
    const H = lab.h, W = lab.w;
    const B = field() * 10;
    const ds = 0.004;               // in H
    let steps = 0, s = 0;
    const delay = opts.delay || 0;
    const ion = { alpha: 0.6, muon: 0.09, electron: 0.12, positron: 0.12 }[kind];
    while (steps++ < 2400) {
      // Curvature from the field, and a random kick from collisions, larger when slow.
      // Alphas are thousands of times heavier: the same field barely bends them.
      // The canvas y axis points down, so with B into the screen the Lorentz force
      // q v × B turns a positive charge clockwise on paper: the angle decreases.
      if (q) ang -= (q * B / (kind === 'alpha' ? p * 40 : p)) * ds;
      const scatter = kind === 'alpha' ? 0.004 : kind === 'muon' ? 0.01 : 0.55;
      ang += rnd.gauss() * scatter * Math.sqrt(ds) / Math.max(p, 0.08);
      x += Math.cos(ang) * ds * H; y += Math.sin(ang) * ds * H;
      s += ds;
      if (x < -20 || x > W + 20 || y < -20 || y > H + 20) break;
      // Energy loss: slow particles lose it fastest (the Bragg rise at the end).
      let loss;
      if (kind === 'alpha') loss = 0.06 + 0.5 / (p + 0.6);
      else if (kind === 'muon') loss = 0.0008;
      else loss = 0.014 + 0.022 / Math.max(p, 0.05);
      p -= loss * ds * 60;
      if (p <= 0.05) break;
      // Droplets: more where ionisation is dense, which is where the particle is slow.
      const dens = ion * (kind === 'muon' ? 1 : 1 + 0.9 / (p + 0.3)) * (H / 700) * 7;
      let k = Math.floor(dens) + (rnd() < dens % 1 ? 1 : 0);
      while (k-- > 0) {
        const spread = kind === 'alpha' ? 1.3 + 1.1 / (p + 0.5) : kind === 'muon' ? 0.7 : 1.1;
        drop(x + rnd.gauss() * spread, y + rnd.gauss() * spread, delay + 0.05 + rnd() * 0.25 + s * 0.02, kind === 'alpha' ? rnd.range(2.6, 4.2) : rnd.range(2.2, 3.8), kind === 'alpha' ? rnd.range(1.4, 2.4) : kind === 'muon' ? rnd.range(1, 1.5) : rnd.range(0.9, 1.4), kind === 'muon' ? 0.62 : kind === 'alpha' ? 0.8 : 0.7);
      }
      // Fast tracks knock out the occasional electron of their own: a delta ray.
      if (kind === 'muon' && rnd() < 0.001) {
        const side = rnd.sign();
        trace(x, y, ang + side * rnd.range(0.6, 1.3), rnd.range(0.25, 0.7), -1, 'electron', { delay, quiet: true });
        if (!opts.quiet) tag(x, y, 'δ ray', delay);
      }
    }
    return [x, y];
  }

  function tag(x, y, text, delay) { const [sx, sy] = toScene(x, y); tags.push({ x: sx, y: sy, text, at: t + (delay || 0) }); }

  function muon(x, y, ang, delay) {
    const H = lab.h, W = lab.w;
    if (x == null) { x = rnd() * W; y = -10; ang = Math.PI / 2 + rnd.gauss() * 0.35; }
    const q = rnd() < 0.56 ? 1 : -1;   // cosmic muons are a little more often positive
    trace(x, y, ang, rnd.range(5, 30), q, 'muon', { delay });
    counts.muon++;
    tag(x + Math.cos(ang) * H * 0.15, y + Math.sin(ang) * H * 0.15, q > 0 ? 'μ+' : 'μ−', delay);
  }

  function electron(x, y, ang, positron, delay) {
    const H = lab.h, W = lab.w;
    if (x == null) { x = rnd.range(0.05, 0.95) * W; y = rnd.range(0.08, 0.92) * H; ang = rnd() * TAU; }
    trace(x, y, ang, rnd.range(0.5, 2.2), positron ? 1 : -1, positron ? 'positron' : 'electron', { delay });
    if (positron) counts.positron++; else counts.electron++;
    tag(x, y, positron ? 'e+' : 'e−', delay);
  }

  function alpha(x, y, ang, delay) {
    const H = lab.h, W = lab.w;
    if (x == null) { x = rnd.range(0.05, 0.95) * W; y = rnd.range(0.1, 0.9) * H; ang = rnd() * TAU; }
    trace(x, y, ang, rnd.range(1.6, 2.5), 2, 'alpha', { delay });
    counts.alpha++;
    tag(x + Math.cos(ang) * H * 0.05, y + Math.sin(ang) * H * 0.05, 'α', delay);
  }

  function pair(delay) {
    const H = lab.h, W = lab.w;
    // The gamma ray leaves no trail; it converts somewhere inside the chamber.
    const x = rnd.range(0.2, 0.8) * W, y = rnd.range(0.2, 0.8) * H, ang = rnd() * TAU;
    const open = rnd.range(0.08, 0.3);
    trace(x, y, ang - open, rnd.range(1.2, 3), -1, 'electron', { delay });
    trace(x, y, ang + open, rnd.range(1.2, 3), 1, 'positron', { delay });
    counts.pair++;
    tag(x, y, 'γ → e+ e−', delay);
  }

  // A cosmic ray air shower: a burst of near-parallel muons and electrons from above.
  function shower(cx) {
    const W = lab.w;
    const base = Math.PI / 2 + rnd.gauss() * 0.25;
    const x0 = cx != null ? cx : rnd.range(0.2, 0.8) * W;
    const n = 5 + rnd.int(6);
    for (let i = 0; i < n; i++) {
      const off = rnd.gauss() * W * 0.18;
      const sx = x0 + off - Math.cos(base) * 600, sy = -10;
      muon(sx + Math.cos(base) * 600 * 0.0, sy, base + rnd.gauss() * 0.04, rnd() * 0.12);
    }
    for (let i = 0; i < 4; i++) electron(x0 + rnd.gauss() * W * 0.15, rnd.range(0.05, 0.4) * lab.h, base + rnd.gauss() * 0.5, rnd() < 0.3, rnd() * 0.15);
    tag(x0, 30, 'air shower', 0);
  }

  // ---------------------------------------------------------------------------
  // Frame
  // ---------------------------------------------------------------------------
  function step(dt) {
    t += dt;
    const r = rate();
    due.muon += dt * 1.3 * r;
    due.electron += dt * 2 * r;
    due.alpha += dt * 0.35 * r;
    due.pair += dt * 0.07 * r;
    while (due.muon >= 1) { due.muon -= 1 + rnd() * 0.5; muon(); }
    while (due.electron >= 1) { due.electron -= 1 + rnd() * 0.5; electron(null, null, null, rnd() < 0.12); }
    while (due.alpha >= 1) { due.alpha -= 1 + rnd() * 0.5; alpha(); }
    while (due.pair >= 1) { due.pair -= 1 + rnd(); pair(0); }
    for (const s of sources) {
      s.due += dt * 3.2;
      const [x, y] = onScreen(s);
      while (s.due >= 1) { s.due -= 1 + rnd() * 0.6; alpha(x, y, rnd() * TAU, 0); }
      s.beta += dt * 0.5;
      if (s.beta >= 1) { s.beta -= 1 + rnd(); electron(x, y, rnd() * TAU, false, 0); }
    }
    tags = tags.filter(g => t - g.at < 3);
  }

  function draw() {
    const W = lab.w, H = lab.h, dpr = lab.dpr;
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    // The chamber: dark floor, lit from the left by a lamp across the vapour.
    c.fillStyle = '#080a08';
    c.fillRect(0, 0, W, H);
    const lamp = c.createLinearGradient(0, 0, W, 0);
    lamp.addColorStop(0, 'rgba(156,211,190,.07)');
    lamp.addColorStop(0.5, 'rgba(156,211,190,.025)');
    lamp.addColorStop(1, 'rgba(156,211,190,0)');
    c.fillStyle = lamp; c.fillRect(0, 0, W, H);
    // Vapour: slow drifting banks of haze.
    for (const h of haze) {
      const x = ((h.x + t * h.v) % 1.4 - 0.2) * W, y = h.y * H;
      const g = c.createRadialGradient(x, y, 0, x, y, h.r * H);
      g.addColorStop(0, 'rgba(200,220,200,' + h.a + ')');
      g.addColorStop(1, 'rgba(200,220,200,0)');
      c.fillStyle = g;
      c.fillRect(x - h.r * H, y - h.r * H, h.r * H * 2, h.r * H * 2);
    }

    // Droplets: they bloom, then sink and spread and evaporate.
    c.globalCompositeOperation = 'lighter';
    live = 0;
    for (let i = 0; i < CAP; i++) {
      const age = t - born[i];
      if (age < 0 || age > life[i] || life[i] === 0) continue;
      live++;
      const u = age / life[i];
      const sink = (age * age * 3 + age * 4) * dsc[i];
      const X = vox + vk * (dx[i] + Math.sin(i * 1.7 + age * 1.3) * age * 1.6 * dsc[i]), Y = voy + vk * (dy[i] + sink);
      const a = bright[i] * Math.min(1, age / 0.12) * (1 - u) * (1 - u) * (0.75 + 0.25 * (1 - X / W));
      const sp = 1 + age * 0.9;
      const s = size[i] * sp;
      const r = s * 1.35;
      c.globalAlpha = a > 1 ? 1 : a;
      c.drawImage(dot, X - r, Y - r, r * 2, r * 2);
    }
    c.globalAlpha = 1;
    c.globalCompositeOperation = 'source-over';

    // Sources.
    for (const src of sources) {
      const [sx, sy] = onScreen(src), s = { x: sx, y: sy };
      c.fillStyle = '#1a2016';
      c.beginPath(); c.arc(s.x, s.y, 6, 0, TAU); c.fill();
      c.strokeStyle = ink.lime;
      c.beginPath(); c.arc(s.x, s.y, 6, 0, TAU); c.stroke();
      c.strokeStyle = 'rgba(210,247,104,' + (0.3 + 0.2 * Math.sin(t * 3)) + ')';
      c.beginPath(); c.arc(s.x, s.y, 11 + Math.sin(t * 3) * 2, 0, TAU); c.stroke();
    }

    // The keyboard crosshair, while the chamber has focus.
    if (cursor && document.activeElement === canvas) {
      const [kx, ky] = onScreen(cursor), cur = { x: kx, y: ky };
      c.strokeStyle = ink.lime;
      c.beginPath();
      c.moveTo(cur.x - 12, cur.y); c.lineTo(cur.x - 4, cur.y); c.moveTo(cur.x + 4, cur.y); c.lineTo(cur.x + 12, cur.y);
      c.moveTo(cur.x, cur.y - 12); c.lineTo(cur.x, cur.y - 4); c.moveTo(cur.x, cur.y + 4); c.lineTo(cur.x, cur.y + 12);
      c.stroke();
    }

    // Labels for fresh tracks.
    if (ui.labels && ui.labels.checked) {
      for (const g of tags) {
        const age = t - g.at;
        if (age < 0.15) continue;
        const a = Math.min(1, (age - 0.15) * 4) * Math.min(1, (3 - age) * 1.5);
        const [gx, gy] = toScreen(g.x, g.y);
        const x = clamp(gx + 10, 8, W - 90), y = clamp(gy - 8, 34, H - 10);
        ink.label(c, g.text, x, y, { size: 10, color: 'rgba(210,247,104,' + a.toFixed(2) + ')', raw: true, spacing: 0.4 });
      }
    }

    // The field direction, drawn in the corner like a physicist would.
    const B = field();
    const fx = W - 40, fy = W < 650 ? 62 : H - 40;
    c.strokeStyle = 'rgba(166,173,158,.7)';
    c.beginPath(); c.arc(fx, fy, 12, 0, TAU); c.stroke();
    if (Math.abs(B) < 0.02) {
      ink.label(c, 'B = 0', fx, fy + 4, { size: 9, color: ink.ink3, align: 'center' });
    } else if (B > 0) {
      c.beginPath(); c.moveTo(fx - 6, fy - 6); c.lineTo(fx + 6, fy + 6); c.moveTo(fx + 6, fy - 6); c.lineTo(fx - 6, fy + 6); c.stroke();
    } else {
      c.fillStyle = 'rgba(166,173,158,.9)'; c.beginPath(); c.arc(fx, fy, 3, 0, TAU); c.fill();
    }
    ink.label(c, 'B ' + (B > 0 ? 'into' : B < 0 ? 'out of' : 'off') + (B ? ' screen' : ''), fx + 14, fy + 28, { size: 9, color: ink.ink4, align: 'right' });
  }

  function seedHaze() {
    haze = [];
    for (let i = 0; i < 7; i++) haze.push({ x: rnd() * 1.4, y: rnd(), r: rnd.range(0.25, 0.5), a: rnd.range(0.012, 0.03), v: rnd.range(0.004, 0.012) });
  }

  function readouts() {
    const B = field();
    K.text(ui.fieldValue, (B >= 0 ? '+' : '−') + Math.abs(B).toFixed(2));
    K.text(ui.rateValue, String(Math.round(num(ui.rate, 50))));
    K.text(ui.alpha, String(counts.alpha));
    K.text(ui.muon, String(counts.muon));
    K.text(ui.electron, String(counts.electron + counts.positron));
    K.text(ui.pair, String(counts.pair));
    K.text(ui.drops, live.toLocaleString('en-US'));
    K.text(ui.sources, String(sources.length));
  }

  // With reduced motion the chamber is one still frame: fill it with a few
  // seconds' worth of tracks first, so the still is worth looking at.
  function still() {
    for (let i = 0; i < 90; i++) step(1 / 30);
    shower(lab.w * 0.62);
    for (let i = 0; i < 12; i++) step(1 / 30);
    draw();
    lab.refresh();
  }

  const lab = K.create({
    root, prefix: 'cc', canvas,
    resize(w, h) {
      // When the chamber changes size, the scene is scaled about the centre by one factor
      // (so tracks keep their true curvature) and fitted to the new frame. A stopped
      // chamber keeps its whole picture, however many times the frame changes.
      if (!sceneW) { sceneW = w; sceneH = h; }
      vk = Math.min(w / sceneW, h / sceneH);
      vox = (w - sceneW * vk) / 2; voy = (h - sceneH * vk) / 2;
      if (!haze.length) { seedHaze(); if (lab.reduced) still(); }
    },
    frame(dt) { step(dt); draw(); },
    draw, readouts
  });
  if (!lab) return;

  // Place a source at (x, y), or take away the one already there (three at most).
  function toggleSource(x, y) {
    const hit = sources.findIndex(s => { const [sx, sy] = onScreen(s); return Math.hypot(sx - x, sy - y) < 14; });
    if (hit >= 0) sources.splice(hit, 1);
    else {
      if (sources.length >= 3) sources.shift();
      const [sx, sy] = toScene(x, y);
      sources.push({ x: sx, y: sy, due: 0.6, beta: 0 });
    }
    lab.touched();
    if (!lab.running && !lab.reduced) lab.play();
    else if (!lab.running) { for (let i = 0; i < 30; i++) step(1 / 30); draw(); }
    lab.refresh();
  }

  canvas.classList.add('is-touchable');
  canvas.addEventListener('pointerdown', e => {
    const r = canvas.getBoundingClientRect();
    toggleSource(e.clientX - r.left, e.clientY - r.top);
  });

  // From the keyboard: focus the chamber, move the crosshair with the arrow keys (Shift
  // for bigger steps), Enter or Space to place or remove a source under it.
  canvas.addEventListener('focus', () => {
    if (!cursor) { const [x, y] = toScene(lab.w / 2, lab.h / 2); cursor = { x, y }; }
    if (!lab.running) draw();
  });
  canvas.addEventListener('blur', () => { if (!lab.running) draw(); });
  canvas.addEventListener('keydown', e => {
    if (!cursor) { const [x, y] = toScene(lab.w / 2, lab.h / 2); cursor = { x, y }; }
    const d = e.shiftKey ? 60 : 15;
    const move = { ArrowLeft: [-d, 0], ArrowRight: [d, 0], ArrowUp: [0, -d], ArrowDown: [0, d] }[e.key];
    if (move) {
      e.preventDefault();
      const [x, y] = onScreen(cursor);
      [cursor.x, cursor.y] = toScene(clamp(x + move[0], 8, lab.w - 8), clamp(y + move[1], 8, lab.h - 8));
      if (!lab.running) draw();
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      toggleSource(...onScreen(cursor));
      if (!lab.running) draw();
    }
  });
  if (ui.shower) ui.shower.addEventListener('click', () => { shower(); lab.touched(); if (!lab.running && !lab.reduced) lab.play(); else if (!lab.running) { for (let i = 0; i < 10; i++) step(1 / 30); draw(); lab.refresh(); } });
  if (ui.clear) ui.clear.addEventListener('click', () => { sources = []; lab.touched(); lab.draw(); lab.refresh(); });
  for (const el of [ui.field, ui.rate]) if (el) el.addEventListener('input', () => { lab.touched(); lab.refresh(); if (!lab.running) lab.draw(); });
  if (ui.labels) ui.labels.addEventListener('change', () => { lab.touched(); lab.draw(); });

  root._labCapture = () => canvas;
})();
