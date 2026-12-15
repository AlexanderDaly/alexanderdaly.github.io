// Experiment 01: random walks, three ways.
//
//   1. The ensemble. Up to 65,536 unbiased lattice walkers at once. Every site they
//      visit is counted, so the picture is the walk's own density: a cloud whose
//      radius grows like the square root of time. Two insets test the theory live:
//      the distribution of r/sqrt(t) against 2u·exp(-u²), and RMS radius against t
//      on log axes, where diffusion is a straight line of slope one half.
//   2. Drift. The same lattice with east made more likely. The ensemble paints a
//      plume: its centre moves like t, its width like sqrt(t), inside the predicted
//      two-sigma envelope, with the histogram of x checked against the normal curve.
//   3. Vectors. A continuous walker whose every step is a steady drift plus a random
//      vector. The camera follows it, ghosts show where it could have gone, and the
//      insets take the last step apart tip to tail and keep a rose of its headings.
//
// Every run is seeded: the seed and the sliders fix every step.

(() => {
  'use strict';
  const K = window.LabKit;
  if (!K) return;
  const { ink, clamp } = K;
  const TAU = Math.PI * 2;

  // A fast seeded 32-bit source for the inner loops (xorshift128), separate from the
  // float helpers in LabKit so a lattice step costs two bits, not a function call.
  function bits32(text) {
    let x = K.hash('x/' + text) | 1, y = K.hash('y/' + text), z = K.hash('z/' + text), w = K.hash('w/' + text);
    return () => {
      const t = x ^ (x << 11);
      x = y; y = z; z = w;
      w = (w ^ (w >>> 19) ^ (t ^ (t >>> 8))) >>> 0;
      return w;
    };
  }

  const num = (el, d) => { const v = parseFloat(el && el.value); return Number.isFinite(v) ? v : d; };
  const fmt = v => (Math.abs(v) >= 1000 ? Math.round(v).toLocaleString('en-US') : Math.abs(v) >= 100 ? v.toFixed(1) : v.toFixed(2));
  const $ = id => document.getElementById(id);

  function niceStep(raw) {
    const pow = Math.pow(10, Math.floor(Math.log10(raw)));
    const f = raw / pow;
    return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * pow;
  }

  // A small framed panel drawn on the canvas, with a mono caption.
  function inset(c, x, y, w, h, title) {
    c.save();
    c.fillStyle = 'rgba(10,12,9,.82)';
    c.fillRect(x, y, w, h);
    c.strokeStyle = 'rgba(61,70,54,.9)';
    c.lineWidth = 1;
    c.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
    c.restore();
    ink.label(c, title, x + 10, y + 16, { size: 9, color: ink.ink4 });
  }

  // Shared, so the walks share one look.
  const PALETTE = [[210, 247, 104], [156, 211, 190], [241, 242, 233], [226, 214, 150], [183, 223, 94], [125, 196, 205]];
  const rgba = (rgb, a) => 'rgba(' + rgb[0] + ',' + rgb[1] + ',' + rgb[2] + ',' + a + ')';

  // A heat palette that stays in the site's colours: night green, moss, lime, then white hot.
  const HEAT = (() => {
    const stops = [[0, [12, 14, 11]], [0.18, [22, 40, 24]], [0.42, [52, 96, 54]], [0.66, [150, 205, 92]], [0.86, [210, 247, 104]], [1, [250, 255, 226]]];
    const lut = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
      const t = i / 255;
      let k = 0;
      while (k < stops.length - 2 && t > stops[k + 1][0]) k++;
      const [t0, c0] = stops[k], [t1, c1] = stops[k + 1];
      const u = clamp((t - t0) / (t1 - t0), 0, 1);
      const r = Math.round(c0[0] + (c1[0] - c0[0]) * u), g = Math.round(c0[1] + (c1[1] - c0[1]) * u), b = Math.round(c0[2] + (c1[2] - c0[2]) * u);
      lut[i] = (255 << 24) | (b << 16) | (g << 8) | r; // little-endian RGBA
    }
    return lut;
  })();

  // ===========================================================================
  // 1. The ensemble
  // ===========================================================================
  (() => {
    const root = document.querySelector('[data-lab="random-walk"]');
    const canvas = $('random-walk-canvas');
    if (!root || !canvas) return;
    const c = canvas.getContext('2d', { alpha: false });
    const ui = {
      step: $('rw-step'), reset: $('rw-reset'), reroll: $('rw-reroll'),
      walkers: $('rw-walkers'), walkersValue: $('rw-walkers-value'),
      speed: $('rw-speed'), speedValue: $('rw-speed-value'), seed: $('rw-seed'),
      steps: $('rw-steps'), mean: $('rw-mean'), rms: $('rw-rms'), expected: $('rw-expected'),
      sites: $('rw-sites'), home: $('rw-home')
    };
    const COUNTS = [1, 4, 16, 64, 256, 1024, 4096, 16384, 65536];
    const G = 512, HALF = 256;
    const counts = new Uint32Array(G * G);
    const img = new ImageData(G, G);
    const pix = new Uint32Array(img.data.buffer);
    const layer = document.createElement('canvas');
    layer.width = G; layer.height = G;
    const lc = layer.getContext('2d');
    const DX = [0, 1, 0, -1], DY = [-1, 0, 1, 0];
    const NAMED = 6, TAIL = 900;

    let n = 0, xs, ys, home, rand, t = 0, visited = 0, homeCount = 0;
    // Random bits left over from the last call, so Step and playback use one sequence.
    let word = 0, left = 0;
    let tails = [];
    let history = [];
    let viewE = 10;
    let peak = 1;

    const walkerCount = () => COUNTS[clamp(Math.round(num(ui.walkers, 6)), 0, COUNTS.length - 1)];
    const speed = () => clamp(Math.round(num(ui.speed, 8)), 1, 64);

    function reset(initial) {
      n = walkerCount();
      xs = new Int16Array(n); ys = new Int16Array(n); home = new Uint8Array(n);
      rand = bits32((ui.seed && ui.seed.value) || 'daly-2026');
      word = 0; left = 0;
      counts.fill(0);
      counts[HALF * G + HALF] = n;
      visited = 1; homeCount = 0; t = 0; peak = n;
      tails = [];
      for (let i = 0; i < Math.min(NAMED, n); i++) tails.push({ x: new Int16Array(TAIL), y: new Int16Array(TAIL), len: 1, head: 0 });
      history = [];
      viewE = 10;
      // Reduced motion shows a still: make it a few hundred steps in.
      if (lab.reduced) { advance(400); viewE = clamp(Math.ceil(3.3 * Math.sqrt(t) + 6), 10, HALF - 1); }
      if (initial !== true) lab.touched();
      lab.draw();
      lab.refresh();
    }

    function advance(steps) {
      for (let s = 0; s < steps; s++) {
        for (let i = 0; i < n; i++) {
          if (left === 0) { word = rand(); left = 16; }
          const d = word & 3; word >>>= 2; left--;
          const x = xs[i] + DX[d], y = ys[i] + DY[d];
          xs[i] = x; ys[i] = y;
          if (x > -HALF && x < HALF && y > -HALF && y < HALF) {
            const k = (y + HALF) * G + x + HALF;
            if (counts[k]++ === 0) visited++;
            if (counts[k] > peak) peak = counts[k];
          }
          if (x === 0 && y === 0 && !home[i]) { home[i] = 1; homeCount++; }
        }
        t++;
        for (let j = 0; j < tails.length; j++) {
          const tl = tails[j];
          tl.head = (tl.head + 1) % TAIL;
          tl.x[tl.head] = xs[j]; tl.y[tl.head] = ys[j];
          if (tl.len < TAIL) tl.len++;
        }
        const last = history.length ? history[history.length - 1][0] : 0;
        if (t >= last * 1.06 + 1) history.push([t, rmsNow()]);
      }
    }

    function rmsNow() {
      let s2 = 0;
      for (let i = 0; i < n; i++) s2 += xs[i] * xs[i] + ys[i] * ys[i];
      return Math.sqrt(s2 / Math.max(1, n));
    }

    function draw() {
      const W = lab.w, H = lab.h, dpr = lab.dpr;
      c.setTransform(dpr, 0, 0, dpr, 0, 0);
      c.fillStyle = ink.bg;
      c.fillRect(0, 0, W, H);

      // The view grows with the cloud: about 3.3 standard radii, eased so it breathes.
      const target = clamp(Math.ceil(3.3 * Math.sqrt(Math.max(t, 1)) + 6), 10, HALF - 1);
      viewE += (target - viewE) * 0.08;
      if (Math.abs(target - viewE) < 0.05) viewE = target;
      const E = viewE;
      const crop = Math.min(HALF, Math.ceil(E) + 1);
      const S = crop * 2;
      const fit = Math.min(W, H) - 40;
      const cell = fit / (2 * E);
      const cx = W / 2, cy = H / 2;

      // Tone map the visit counts inside the view (log scale, so rare sites still show).
      const lp = 1 / Math.log1p(peak);
      for (let y = 0; y < S; y++) {
        const row = (y + HALF - crop) * G + HALF - crop;
        const o = y * G;
        for (let x = 0; x < S; x++) {
          const v = counts[row + x];
          pix[o + x] = v ? HEAT[24 + ((Math.log1p(v) * lp * 231) | 0)] : 0xff0b0e0c;
        }
      }
      // Where the walkers are right now, in white.
      if (n > 64) {
        for (let i = 0; i < n; i++) {
          const x = xs[i] + crop, y = ys[i] + crop;
          if (x >= 0 && y >= 0 && x < S && y < S) pix[y * G + x] = 0xffd6f2e4;
        }
      }
      lc.putImageData(img, 0, 0, 0, 0, S, S);
      c.imageSmoothingEnabled = false;
      c.drawImage(layer, 0, 0, S, S, cx - crop * cell - cell / 2, cy - crop * cell - cell / 2, S * cell, S * cell);
      c.imageSmoothingEnabled = true;

      // Lattice lines while the cells are big enough to read.
      if (cell >= 7) {
        c.strokeStyle = 'rgba(42,48,38,' + clamp((cell - 7) / 14, 0, 0.7) + ')';
        c.lineWidth = 1;
        c.beginPath();
        for (let k = -Math.ceil(E); k <= Math.ceil(E); k++) {
          const p = Math.round(cx + (k + 0.5) * cell) + 0.5, q = Math.round(cy + (k + 0.5) * cell) + 0.5;
          c.moveTo(p, 0); c.lineTo(p, H); c.moveTo(0, q); c.lineTo(W, q);
        }
        c.stroke();
      }

      // Axes.
      c.strokeStyle = 'rgba(210,247,104,.16)';
      c.beginPath();
      c.moveTo(0, Math.round(cy) + 0.5); c.lineTo(W, Math.round(cy) + 0.5);
      c.moveTo(Math.round(cx) + 0.5, 0); c.lineTo(Math.round(cx) + 0.5, H);
      c.stroke();
      const tick = niceStep(E / 3);
      for (let k = tick; k < E; k += tick) {
        ink.label(c, String(k), cx + k * cell + 4, cy - 5, { size: 9, color: ink.ink4, spacing: 0 });
        ink.label(c, String(-k), cx - k * cell + 4, cy - 5, { size: 9, color: ink.ink4, spacing: 0 });
      }

      // Theory and measurement: sqrt(t) dashed, the measured RMS radius solid.
      if (t > 0) {
        const rms = rmsNow();
        c.strokeStyle = 'rgba(8,10,7,.75)';
        c.lineWidth = 4;
        c.beginPath(); c.arc(cx, cy, Math.sqrt(t) * cell, 0, TAU); c.stroke();
        c.beginPath(); c.arc(cx, cy, rms * cell, 0, TAU); c.stroke();
        c.setLineDash([6, 6]);
        c.strokeStyle = 'rgba(241,242,233,.95)';
        c.lineWidth = 1.5;
        c.beginPath(); c.arc(cx, cy, Math.sqrt(t) * cell, 0, TAU); c.stroke();
        c.setLineDash([]);
        c.strokeStyle = ink.mint;
        c.lineWidth = 2;
        c.beginPath(); c.arc(cx, cy, rms * cell, Math.PI * 0.1, Math.PI * 1.9); c.stroke();
        c.lineWidth = 1;
        const a = -0.72;
        ink.label(c, '√t', cx + Math.cos(a) * Math.sqrt(t) * cell + 6, cy + Math.sin(a) * Math.sqrt(t) * cell - 4, { size: 10, color: ink.ink, raw: true });
      }

      // The named walkers: their last few hundred steps as lines, heads as dots.
      for (let j = 0; j < tails.length; j++) {
        const tl = tails[j], col = PALETTE[j % PALETTE.length];
        const len = tl.len;
        const chunk = 60;
        c.lineJoin = 'round';
        c.strokeStyle = 'rgba(8,10,7,.6)';
        c.lineWidth = 3.5;
        c.beginPath();
        for (let s = Math.floor(len / 2); s < len; s++) {
          const k = (tl.head - (len - 1) + s + TAIL * 2) % TAIL;
          if (s === Math.floor(len / 2)) c.moveTo(cx + tl.x[k] * cell, cy + tl.y[k] * cell); else c.lineTo(cx + tl.x[k] * cell, cy + tl.y[k] * cell);
        }
        c.stroke();
        for (let s0 = 0; s0 < len - 1; s0 += chunk) {
          c.strokeStyle = rgba(col, 0.15 + 0.85 * ((s0 + chunk) / len));
          c.lineWidth = n <= 16 ? 2 : 1.4;
          c.beginPath();
          for (let s = s0; s <= Math.min(len - 1, s0 + chunk); s++) {
            const k = (tl.head - (len - 1) + s + TAIL * 2) % TAIL;
            const px = cx + tl.x[k] * cell, py = cy + tl.y[k] * cell;
            if (s === s0) c.moveTo(px, py); else c.lineTo(px, py);
          }
          c.stroke();
        }
        const hx = cx + xs[j] * cell, hy = cy + ys[j] * cell;
        c.fillStyle = rgba(col, 1);
        c.beginPath(); c.arc(hx, hy, 3, 0, TAU); c.fill();
        c.strokeStyle = rgba(col, 0.35);
        c.beginPath(); c.arc(hx, hy, 7, 0, TAU); c.stroke();
      }
      // Few walkers: show each of the rest as a dot.
      if (n <= 64) {
        c.fillStyle = 'rgba(241,242,233,.85)';
        for (let i = tails.length; i < n; i++) c.fillRect(cx + xs[i] * cell - 1.5, cy + ys[i] * cell - 1.5, 3, 3);
      }
      // Origin.
      c.strokeStyle = ink.lime;
      c.strokeRect(cx - 4.5, cy - 4.5, 9, 9);

      if (W >= 560 && n >= 64 && t > 4) drawInsets(W, H);
    }

    function drawInsets(W, H) {
      const iw = Math.min(230, W * 0.27), ih = 124, pad = 16;
      // Radial distribution: u = r / sqrt(t) against p(u) = 2u·exp(-u²).
      const x0 = pad, y0 = H - ih - pad;
      inset(c, x0, y0, iw, ih, 'r/√t  vs  2u·e^(−u²)');
      const BINS = 28, UMAX = 2.8;
      const hist = new Float32Array(BINS);
      const st = 1 / Math.sqrt(t);
      for (let i = 0; i < n; i++) {
        const u = Math.sqrt(xs[i] * xs[i] + ys[i] * ys[i]) * st;
        const b = (u / UMAX * BINS) | 0;
        if (b < BINS) hist[b]++;
      }
      const du = UMAX / BINS, gx = x0 + 10, gy = y0 + ih - 14, gw = iw - 20, gh = ih - 40;
      const ymax = 1.0;
      c.fillStyle = 'rgba(210,247,104,.55)';
      for (let b = 0; b < BINS; b++) {
        const dens = hist[b] / (n * du);
        const hgt = Math.min(gh, dens / ymax * gh);
        c.fillRect(gx + b * gw / BINS + 0.5, gy - hgt, gw / BINS - 1, hgt);
      }
      c.strokeStyle = ink.ink;
      c.lineWidth = 1.4;
      c.beginPath();
      for (let k = 0; k <= 80; k++) {
        const u = k / 80 * UMAX, p = 2 * u * Math.exp(-u * u);
        const px = gx + u / UMAX * gw, py = gy - p / ymax * gh;
        if (k) c.lineTo(px, py); else c.moveTo(px, py);
      }
      c.stroke();
      c.lineWidth = 1;
      c.strokeStyle = ink.line2;
      c.beginPath(); c.moveTo(gx, gy + 0.5); c.lineTo(gx + gw, gy + 0.5); c.stroke();

      // RMS radius against steps on log axes: the slope is one half.
      const x1 = W - iw - pad;
      inset(c, x1, y0, iw, ih, 'log RMS vs log t · slope ½');
      if (history.length > 1) {
        const tMax = Math.max(16, t), rMax = Math.sqrt(tMax) * 1.25;
        const lx = v => x1 + 12 + Math.log(v) / Math.log(tMax) * (iw - 24);
        const ly = v => y0 + ih - 14 - Math.log(Math.max(v, 1)) / Math.log(rMax) * (ih - 40);
        c.setLineDash([4, 5]);
        c.strokeStyle = 'rgba(241,242,233,.6)';
        c.beginPath(); c.moveTo(lx(1), ly(1)); c.lineTo(lx(tMax), ly(Math.sqrt(tMax))); c.stroke();
        c.setLineDash([]);
        c.strokeStyle = ink.lime;
        c.lineWidth = 1.6;
        c.beginPath();
        history.forEach(([tt, r], i) => { if (i) c.lineTo(lx(tt), ly(r)); else c.moveTo(lx(tt), ly(r)); });
        c.stroke();
        c.lineWidth = 1;
      }
    }

    function readouts() {
      K.text(ui.walkersValue, walkerCount().toLocaleString('en-US'));
      K.text(ui.speedValue, String(speed()));
      let s1 = 0, s2 = 0;
      for (let i = 0; i < n; i++) { const r2 = xs[i] * xs[i] + ys[i] * ys[i]; s1 += Math.sqrt(r2); s2 += r2; }
      const m = Math.max(1, n);
      K.text(ui.steps, t.toLocaleString('en-US'));
      K.text(ui.mean, fmt(s1 / m));
      K.text(ui.rms, fmt(Math.sqrt(s2 / m)));
      K.text(ui.expected, fmt(Math.sqrt(t)));
      K.text(ui.sites, visited.toLocaleString('en-US'));
      K.text(ui.home, (100 * homeCount / m).toFixed(1) + '%');
    }

    const lab = K.create({
      root, prefix: 'rw', canvas,
      frame() { advance(speed()); draw(); },
      draw, readouts
    });
    if (!lab) return;

    if (ui.step) ui.step.addEventListener('click', () => { lab.pause(); advance(1); viewE = clamp(Math.ceil(3.3 * Math.sqrt(Math.max(t, 1)) + 6), 10, HALF - 1); draw(); lab.refresh(); });
    if (ui.reset) ui.reset.addEventListener('click', reset);
    if (ui.reroll) ui.reroll.addEventListener('click', () => { ui.seed.value = K.freshSeed(); reset(); });
    if (ui.walkers) { ui.walkers.addEventListener('input', () => { lab.touched(); lab.refresh(); }); ui.walkers.addEventListener('change', reset); }
    if (ui.speed) ui.speed.addEventListener('input', () => { lab.touched(); lab.refresh(); });
    if (ui.seed) {
      ui.seed.addEventListener('change', reset);
      ui.seed.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); reset(); } });
    }
    reset(true);
  })();

  // ===========================================================================
  // A canvas that remembers: a world-space accumulation layer that survives the
  // camera moving or zooming out, by redrawing itself under the new view.
  // ===========================================================================
  function makeMemory() {
    const cv = document.createElement('canvas');
    const mc = cv.getContext('2d');
    const m = { cv, c: mc, cx: 0, cy: 0, s: 1, w: 0, h: 0, dpr: 1 };
    // Resizing a canvas wipes it, so what is drawn is carried over: the old picture is
    // placed so the camera centre stays in the middle at the same scale.
    m.size = (w, h, dpr) => {
      let keep = null;
      if (m.w && cv.width && cv.height) {
        keep = document.createElement('canvas');
        keep.width = cv.width; keep.height = cv.height;
        keep.getContext('2d').drawImage(cv, 0, 0);
      }
      const ow = m.w, oh = m.h;
      m.w = w; m.h = h; m.dpr = dpr;
      cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
      mc.setTransform(1, 0, 0, 1, 0, 0);
      if (keep) mc.drawImage(keep, (w - ow) / 2 * dpr, (h - oh) / 2 * dpr, ow * dpr, oh * dpr);
      mc.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    m.clear = () => { mc.setTransform(1, 0, 0, 1, 0, 0); mc.clearRect(0, 0, cv.width, cv.height); mc.setTransform(m.dpr, 0, 0, m.dpr, 0, 0); };
    m.X = x => m.w / 2 + (x - m.cx) * m.s;
    m.Y = y => m.h / 2 + (y - m.cy) * m.s;
    // Move the camera to (cx, cy) at scale s, carrying what is already drawn.
    m.view = (cx, cy, s) => {
      if (cx === m.cx && cy === m.cy && s === m.s) return;
      const k = s / m.s;
      const tmp = document.createElement('canvas');
      tmp.width = cv.width; tmp.height = cv.height;
      tmp.getContext('2d').drawImage(cv, 0, 0);
      m.clear();
      // A world point p sat at w/2 + (p - old)·s0; it now sits at w/2 + (p - new)·s.
      const ox = m.w / 2 + (m.cx - cx) * s - (m.w / 2) * k;
      const oy = m.h / 2 + (m.cy - cy) * s - (m.h / 2) * k;
      mc.setTransform(1, 0, 0, 1, 0, 0);
      mc.drawImage(tmp, ox * m.dpr, oy * m.dpr, cv.width * k, cv.height * k);
      mc.setTransform(m.dpr, 0, 0, m.dpr, 0, 0);
      m.cx = cx; m.cy = cy; m.s = s;
    };
    return m;
  }

  // ===========================================================================
  // 2. Drift: a lattice walk that favours east
  // ===========================================================================
  (() => {
    const root = document.querySelector('[data-lab="biased-walk"]');
    const canvas = $('biased-walk-canvas');
    if (!root || !canvas) return;
    const c = canvas.getContext('2d', { alpha: false });
    const ui = {
      step: $('bw-step'), reset: $('bw-reset'), reroll: $('bw-reroll'),
      bias: $('bw-bias'), biasValue: $('bw-bias-value'), speed: $('bw-speed'), speedValue: $('bw-speed-value'),
      walkers: $('bw-walkers'), walkersValue: $('bw-walkers-value'), seed: $('bw-seed'), eq: $('bw-equation'),
      steps: $('bw-steps'), x: $('bw-x'), ex: $('bw-expected-x'), y: $('bw-y'), mx: $('bw-mean-x'), sx: $('bw-spread')
    };
    const COUNTS = [1, 16, 64, 256, 1024, 2048, 4096];
    const mem = makeMemory();
    let n = 1, xs = new Int32Array(1), ys = new Int32Array(1), rand, t = 0, p = 0.55;
    let path = [0, 0];

    const walkerCount = () => COUNTS[clamp(Math.round(num(ui.walkers, 4)), 0, COUNTS.length - 1)];
    const bias = () => clamp(num(ui.bias, 55), 26, 85) / 100;
    const speed = () => clamp(Math.round(num(ui.speed, 6)), 1, 32);
    // Per step: mean and variance of x, and the variance of y.
    const moments = q => { const o = (1 - q) / 3; const mu = q - o; return { mu, vx: q + o - mu * mu, vy: 2 * o }; };

    // A still prepared before the lab has a size would draw into nothing, so it waits
    // for the first real size (a lab in a hidden panel gets one when it is shown).
    let stillPending = false;
    function prepareStill() {
      stillPending = false;
      for (let i = 0; i < 300; i++) { advance(1); if (i % 20 === 0) frameView(); }
    }

    function reset(initial) {
      n = walkerCount();
      p = bias();
      xs = new Int32Array(n); ys = new Int32Array(n);
      rand = bits32((ui.seed && ui.seed.value) || 'right-drift');
      t = 0;
      path = [0, 0];
      mem.cx = 6; mem.cy = 0; mem.s = Math.max(4, Math.min(mem.w, mem.h || 1) / 32);
      mem.clear();
      if (lab.reduced) { if (mem.w) prepareStill(); else stillPending = true; }
      if (initial !== true) lab.touched();
      lab.draw();
      lab.refresh();
    }

    // East with probability p, the other three share the rest. Threshold on 32 bits.
    function advance(steps) {
      const tE = p * 4294967296, tN = tE + (1 - p) / 3 * 4294967296, tS = tN + (1 - p) / 3 * 4294967296;
      for (let s = 0; s < steps; s++) {
        for (let i = 0; i < n; i++) {
          const r = rand();
          if (r < tE) xs[i]++; else if (r < tN) ys[i]--; else if (r < tS) ys[i]++; else xs[i]--;
        }
        t++;
        path.push(xs[0], ys[0]);
        if (path.length > 120000) path = path.filter((v, i) => (i >> 1) % 2 === 0 || i >= path.length - 2);
        if (t % 2 === 0 || n < 512) stamp();
      }
    }

    // Lay the current cloud into memory: the plume is the record of where it has been.
    function stamp() {
      const mc = mem.c;
      mc.globalCompositeOperation = 'lighter';
      mc.fillStyle = n >= 1024 ? 'rgba(120,170,80,.05)' : 'rgba(140,190,90,.12)';
      const sz = Math.max(1, Math.min(3, mem.s * 0.6));
      for (let i = 0; i < n; i++) mc.fillRect(mem.X(xs[i]) - sz / 2, mem.Y(ys[i]) - sz / 2, sz, sz);
      mc.globalCompositeOperation = 'source-over';
    }

    function frameView() {
      const { mu, vx, vy } = moments(p);
      const W = mem.w, H = mem.h;
      // Room for the origin, the cloud's far edge and the plotted strips.
      let minX = -4, maxX = 8, maxY = 6;
      minX = Math.min(minX, mu * t - 3.2 * Math.sqrt(vx * t) - 2, xs[0] - 2);
      maxX = Math.max(maxX, mu * t + 3.2 * Math.sqrt(vx * t) + 2, xs[0] + 2);
      maxY = Math.max(maxY, 3.2 * Math.sqrt(vy * t) + 2, Math.abs(ys[0]) + 2);
      const plotH = H - 90;
      const need = Math.min((W - 60) / (maxX - minX), plotH / (2 * maxY));
      let s = mem.s;
      if (need < s * 0.98 || need > s * 3) s = need * 0.86;
      const cx = (minX + maxX) / 2, cy = 0;
      const half = (W / 2) / s;
      // Pan in steps only when the cloud nears an edge; zoom out when it no longer fits.
      if (s !== mem.s || maxX > mem.cx + half * 0.92 || minX < mem.cx - half * 0.92) mem.view(cx + (W > 700 ? 0 : 0), cy - 30 / s, s);
    }

    function draw() {
      const W = lab.w, H = lab.h, dpr = lab.dpr;
      frameView();
      c.setTransform(dpr, 0, 0, dpr, 0, 0);
      c.fillStyle = ink.bg; c.fillRect(0, 0, W, H);
      const X = mem.X, Y = mem.Y, s = mem.s;

      // Grid in lattice units.
      const g = niceStep(60 / s);
      c.strokeStyle = 'rgba(42,48,38,.55)';
      c.beginPath();
      const x0 = mem.cx - W / 2 / s, x1 = mem.cx + W / 2 / s, y0 = mem.cy - H / 2 / s, y1 = mem.cy + H / 2 / s;
      for (let gx = Math.ceil(x0 / g) * g; gx < x1; gx += g) { c.moveTo(Math.round(X(gx)) + 0.5, 0); c.lineTo(Math.round(X(gx)) + 0.5, H); }
      for (let gy = Math.ceil(y0 / g) * g; gy < y1; gy += g) { c.moveTo(0, Math.round(Y(gy)) + 0.5); c.lineTo(W, Math.round(Y(gy)) + 0.5); }
      c.stroke();
      c.strokeStyle = 'rgba(210,247,104,.18)';
      c.beginPath(); c.moveTo(0, Math.round(Y(0)) + 0.5); c.lineTo(W, Math.round(Y(0)) + 0.5); c.moveTo(Math.round(X(0)) + 0.5, 0); c.lineTo(Math.round(X(0)) + 0.5, H); c.stroke();

      c.drawImage(mem.cv, 0, 0, W, H);

      const { mu, vx, vy } = moments(p);
      // The predicted envelope: centre at mu·t, two standard deviations of y at each x.
      if (mu > 0.01 && t > 0) {
        c.setLineDash([5, 6]);
        c.strokeStyle = 'rgba(241,242,233,.5)';
        for (const sgn of [-1, 1]) {
          c.beginPath();
          for (let k = 0; k <= 80; k++) {
            const tt = t * k / 80, x = mu * tt, y = sgn * 2 * Math.sqrt(vy * tt);
            if (k) c.lineTo(X(x), Y(y)); else c.moveTo(X(x), Y(y));
          }
          c.stroke();
        }
        c.setLineDash([]);
      }
      // Now: the cloud, its predicted two-sigma ellipse, and the expected centre.
      if (t > 0) {
        c.fillStyle = 'rgba(244,255,240,.75)';
        const sz = n > 1024 ? 1.2 : 2;
        for (let i = 1; i < n; i++) c.fillRect(X(xs[i]) - sz / 2, Y(ys[i]) - sz / 2, sz, sz);
        c.strokeStyle = 'rgba(156,211,190,.9)';
        c.lineWidth = 1.4;
        c.beginPath(); c.ellipse(X(mu * t), Y(0), Math.max(1, 2 * Math.sqrt(vx * t) * s), Math.max(1, 2 * Math.sqrt(vy * t) * s), 0, 0, TAU); c.stroke();
        c.lineWidth = 1;
        c.fillStyle = ink.mint;
        c.beginPath(); c.arc(X(mu * t), Y(0), 3, 0, TAU); c.fill();
        ink.label(c, 'E[x] = ' + (mu * t).toFixed(1), X(mu * t) + 8, Y(0) - 2 * Math.sqrt(vy * t) * s - 8, { size: 9, color: ink.mint });
      }

      // The one walker you can follow: its whole lattice path.
      c.strokeStyle = ink.lime;
      c.lineWidth = 1.6;
      c.lineJoin = 'round';
      c.beginPath();
      const stride = Math.max(1, Math.floor(path.length / 2 / 6000)) * 2;
      c.moveTo(X(path[0]), Y(path[1]));
      for (let i = stride; i < path.length; i += stride) c.lineTo(X(path[i]), Y(path[i + 1]));
      c.lineTo(X(xs[0]), Y(ys[0]));
      c.stroke();
      c.lineWidth = 1;
      c.fillStyle = ink.lime;
      c.beginPath(); c.arc(X(xs[0]), Y(ys[0]), 4, 0, TAU); c.fill();
      c.strokeStyle = ink.lime;
      c.strokeRect(X(0) - 4.5, Y(0) - 4.5, 9, 9);

      // Bottom strip: the histogram of x against the normal curve it should approach.
      if (n >= 64 && t > 2) {
        const sh = 64, sy = H - sh - 12;
        c.fillStyle = 'rgba(10,12,9,.82)'; c.fillRect(0, sy - 6, W, sh + 18);
        c.strokeStyle = ink.line2; c.beginPath(); c.moveTo(0, sy - 5.5); c.lineTo(W, sy - 5.5); c.stroke();
        const bw = Math.max(2, Math.round(s * Math.max(1, Math.round(4 / s)))), bins = Math.ceil(W / bw);
        const unit = bw / s;
        const hist = new Float32Array(bins);
        for (let i = 0; i < n; i++) { const b = Math.floor(X(xs[i]) / bw); if (b >= 0 && b < bins) hist[b]++; }
        const sd = Math.sqrt(vx * t), peakD = 1 / (sd * Math.sqrt(TAU));
        const scaleY = (sh - 8) / (peakD * 1.15);
        c.fillStyle = 'rgba(210,247,104,.5)';
        for (let b = 0; b < bins; b++) if (hist[b]) { const d = hist[b] / (n * unit); const hh = Math.min(sh, d * scaleY); c.fillRect(b * bw, sy + sh - hh, bw - 1, hh); }
        c.strokeStyle = ink.ink; c.lineWidth = 1.4;
        c.beginPath();
        for (let px = 0; px <= W; px += 3) {
          const x = mem.cx + (px - W / 2) / s, z = (x - mu * t) / sd;
          const yv = sy + sh - Math.exp(-z * z / 2) * peakD * scaleY;
          if (px) c.lineTo(px, yv); else c.moveTo(px, yv);
        }
        c.stroke(); c.lineWidth = 1;
        ink.label(c, 'x now  vs  N(μt, σ²t)', 16, sy + 8, { size: 9, color: ink.ink4 });
      }
    }

    function readouts() {
      // The slider's value is previewed while it is dragged; the run keeps the bias it
      // started with (p) until the slider is let go and a new run begins.
      const q = bias();
      const { mu, vx } = moments(p);
      K.text(ui.biasValue, q.toFixed(2));
      K.text(ui.speedValue, String(speed()));
      K.text(ui.walkersValue, walkerCount().toLocaleString('en-US'));
      K.text(ui.eq, 'P(E) = ' + q.toFixed(2) + ' · P(N,S,W) = ' + ((1 - q) / 3).toFixed(2) + ' · drift ' + moments(q).mu.toFixed(2) + '/step');
      let sx = 0, sxx = 0;
      for (let i = 0; i < n; i++) { sx += xs[i]; sxx += xs[i] * xs[i]; }
      const m = sx / Math.max(1, n), sd = Math.sqrt(Math.max(0, sxx / Math.max(1, n) - m * m));
      K.text(ui.steps, t.toLocaleString('en-US'));
      K.text(ui.x, String(xs[0]));
      K.text(ui.ex, (mu * t).toFixed(1));
      K.text(ui.y, String(ys[0]));
      K.text(ui.mx, m.toFixed(1));
      K.text(ui.sx, sd.toFixed(1) + ' / ' + Math.sqrt(vx * t).toFixed(1));
    }

    const lab = K.create({
      root, prefix: 'bw', canvas,
      resize(w, h, dpr) {
        const keep = mem.w > 0;
        mem.size(w, h, dpr);
        if (!keep) { mem.s = Math.max(4, Math.min(w, h) / 32); if (stillPending) prepareStill(); }
      },
      frame() { advance(speed()); draw(); },
      draw, readouts
    });
    if (!lab) return;
    if (ui.step) ui.step.addEventListener('click', () => { lab.pause(); advance(1); draw(); lab.refresh(); });
    if (ui.reset) ui.reset.addEventListener('click', reset);
    if (ui.reroll) ui.reroll.addEventListener('click', () => { ui.seed.value = K.freshSeed(); reset(); });
    if (ui.bias) { ui.bias.addEventListener('input', () => { lab.touched(); lab.refresh(); }); ui.bias.addEventListener('change', reset); }
    if (ui.walkers) { ui.walkers.addEventListener('input', () => { lab.touched(); lab.refresh(); }); ui.walkers.addEventListener('change', reset); }
    if (ui.speed) ui.speed.addEventListener('input', () => { lab.touched(); lab.refresh(); });
    if (ui.seed) {
      ui.seed.addEventListener('change', reset);
      ui.seed.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); reset(); } });
    }
    requestAnimationFrame(() => reset(true));
  })();

  // ===========================================================================
  // 3. Vectors: drift plus a random vector, integrated into a continuous path
  // ===========================================================================
  (() => {
    const root = document.querySelector('[data-lab="vector-walk"]');
    const canvas = $('vector-walk-canvas');
    if (!root || !canvas) return;
    const c = canvas.getContext('2d', { alpha: false });
    const ui = {
      step: $('vw-step'), reset: $('vw-reset'), reroll: $('vw-reroll'),
      drift: $('vw-drift'), driftValue: $('vw-drift-value'), noise: $('vw-noise'), noiseValue: $('vw-noise-value'),
      speed: $('vw-speed'), speedValue: $('vw-speed-value'), ghosts: $('vw-ghosts'), ghostsValue: $('vw-ghosts-value'),
      seed: $('vw-seed'), eq: $('vw-equation'),
      steps: $('vw-steps'), x: $('vw-x'), y: $('vw-y'), res: $('vw-resultant'), last: $('vw-last-vector'), heading: $('vw-heading')
    };
    const mem = makeMemory();
    const ROSE = 36;
    let rnd, t = 0, hx = 0, hy = 0, gx = new Float32Array(0), gy = new Float32Array(0), gn = 0, last = { dx: 0, dy: 0, nx: 0, ny: 0 }, rose = new Float32Array(ROSE);
    let camX = 0, camY = 0;
    let driftSum = 0;               // drift actually applied, step by step (it can be changed mid-run)

    const drift = () => clamp(num(ui.drift, 36), 0, 90) / 100;
    const noise = () => clamp(num(ui.noise, 74), 10, 120) / 100;
    const speed = () => clamp(Math.round(num(ui.speed, 4)), 1, 28);
    const ghosts = () => clamp(Math.round(num(ui.ghosts, 160)), 0, 600);
    const SCALE = () => Math.max(6, Math.min(lab.w, lab.h) / 64);

    let stillPending = false;
    function prepareStill() {
      stillPending = false;
      for (let i = 0; i < 160; i++) { advance(1); if (i % 10 === 0) { camX = hx + (lab.w * 0.12) / mem.s; camY = hy; mem.view(camX, camY, mem.s); } }
    }

    function reset(initial) {
      rnd = K.rng((ui.seed && ui.seed.value) || 'vector-drift');
      t = 0; hx = 0; hy = 0; camX = 0; camY = 0; driftSum = 0;
      gn = ghosts();
      gx = new Float32Array(gn); gy = new Float32Array(gn);
      rose = new Float32Array(ROSE);
      last = { dx: 0, dy: 0, nx: 0, ny: 0 };
      mem.cx = 0; mem.cy = 0; mem.s = SCALE();
      mem.clear();
      if (lab.reduced) { if (mem.w) prepareStill(); else stillPending = true; }
      if (initial !== true) lab.touched();
      lab.draw();
      lab.refresh();
    }

    function advance(steps) {
      const d = drift(), sg = noise() / Math.SQRT2;
      const mc = mem.c;
      for (let s = 0; s < steps; s++) {
        const nx = rnd.gauss() * sg, ny = rnd.gauss() * sg;
        const px = hx, py = hy;
        hx += d + nx; hy += ny;
        driftSum += d;
        last = { dx: d, dy: 0, nx, ny };
        const a = Math.atan2(ny, d + nx);
        rose[Math.floor(((a + TAU) % TAU) / TAU * ROSE) % ROSE]++;
        t++;
        // Ghosts: the same rule, other luck.
        mc.globalCompositeOperation = 'lighter';
        mc.fillStyle = 'rgba(156,211,190,.075)';
        for (let i = 0; i < gn; i++) {
          gx[i] += d + rnd.gauss() * sg; gy[i] += rnd.gauss() * sg;
          mc.fillRect(mem.X(gx[i]) - 1, mem.Y(gy[i]) - 1, 2, 2);
        }
        mc.globalCompositeOperation = 'source-over';
        // The walker's own path, shading from mint to lime as time passes.
        const hue = (t % 600) / 600;
        mc.strokeStyle = 'rgba(' + Math.round(156 + 54 * hue) + ',' + Math.round(211 + 36 * hue) + ',' + Math.round(190 - 86 * hue) + ',.95)';
        mc.lineWidth = 1.6;
        mc.lineCap = 'round';
        mc.beginPath(); mc.moveTo(mem.X(px), mem.Y(py)); mc.lineTo(mem.X(hx), mem.Y(hy)); mc.stroke();
        keepInView();
      }
    }

    // The eased camera can fall behind a fast walker. Whenever the walker would leave a
    // margin around the edge, the camera jumps to bring it well inside (to 35% in from
    // that edge), so a fast walker does not make it jump again on the very next step.
    function keepInView() {
      if (!mem.w) return;
      const m = Math.min(mem.w, mem.h) * 0.14;
      const sx = mem.X(hx), sy = mem.Y(hy);
      if (sx >= m && sx <= mem.w - m && sy >= m && sy <= mem.h - m) return;
      const ix = mem.w * 0.35, iy = mem.h * 0.35;
      const tx = sx < m ? ix : sx > mem.w - m ? mem.w - ix : sx;
      const ty = sy < m ? iy : sy > mem.h - m ? mem.h - iy : sy;
      const cx = mem.cx + (sx - tx) / mem.s, cy = mem.cy + (sy - ty) / mem.s;
      mem.view(cx, cy, mem.s);
      camX = cx; camY = cy;
    }

    function draw() {
      const W = lab.w, H = lab.h, dpr = lab.dpr;
      // The camera follows the walker, keeping it a little left of centre so you see where it heads.
      const s = mem.s;
      camX += (hx + (W * 0.12) / s - camX) * 0.12;
      camY += (hy - camY) * 0.12;
      if (Math.abs(camX - mem.cx) * s > 40 || Math.abs(camY - mem.cy) * s > 40) mem.view(camX, camY, s);
      keepInView();
      c.setTransform(dpr, 0, 0, dpr, 0, 0);
      c.fillStyle = ink.bg; c.fillRect(0, 0, W, H);
      const X = mem.X, Y = mem.Y;

      const g = 5;
      c.strokeStyle = 'rgba(42,48,38,.6)';
      c.beginPath();
      const x0 = mem.cx - W / 2 / s, x1 = mem.cx + W / 2 / s, y0 = mem.cy - H / 2 / s, y1 = mem.cy + H / 2 / s;
      for (let k = Math.ceil(x0 / g) * g; k < x1; k += g) { c.moveTo(Math.round(X(k)) + 0.5, 0); c.lineTo(Math.round(X(k)) + 0.5, H); }
      for (let k = Math.ceil(y0 / g) * g; k < y1; k += g) { c.moveTo(0, Math.round(Y(k)) + 0.5); c.lineTo(W, Math.round(Y(k)) + 0.5); }
      c.stroke();
      for (let k = Math.ceil(x0 / 25) * 25; k < x1; k += 25) ink.label(c, String(k), X(k) + 4, H - 10, { size: 9, color: ink.ink4, spacing: 0 });
      c.strokeStyle = 'rgba(210,247,104,.16)';
      c.beginPath(); c.moveTo(0, Math.round(Y(0)) + 0.5); c.lineTo(W, Math.round(Y(0)) + 0.5); c.stroke();

      c.drawImage(mem.cv, 0, 0, W, H);
      c.fillStyle = 'rgba(200,236,222,.8)';
      for (let i = 0; i < gn; i++) c.fillRect(X(gx[i]) - 1, Y(gy[i]) - 1, 2, 2);

      // The drift line: where the walker would be with no noise at all.
      c.setLineDash([3, 6]);
      c.strokeStyle = 'rgba(241,242,233,.4)';
      c.beginPath(); c.moveTo(X(0), Y(0)); c.lineTo(X(driftSum), Y(0)); c.stroke();
      c.setLineDash([]);
      c.fillStyle = 'rgba(241,242,233,.7)';
      c.beginPath(); c.arc(X(driftSum), Y(0), 2.5, 0, TAU); c.fill();

      // The last step, drawn large at the walker: drift, then noise, then the sum.
      const k = s * 1.6;
      const ax = X(hx - last.dx - last.nx), ay = Y(hy - last.dy - last.ny);
      arrow(c, ax, ay, ax + last.dx * k, ay + last.dy * k, ink.lime, 1.6);
      arrow(c, ax + last.dx * k, ay + last.dy * k, ax + (last.dx + last.nx) * k, ay + (last.dy + last.ny) * k, ink.mint, 1.6);
      arrow(c, ax, ay, ax + (last.dx + last.nx) * k, ay + (last.dy + last.ny) * k, ink.ink, 1.2);
      c.fillStyle = ink.lime;
      c.beginPath(); c.arc(X(hx), Y(hy), 4.5, 0, TAU); c.fill();
      c.strokeStyle = 'rgba(210,247,104,.35)';
      c.beginPath(); c.arc(X(hx), Y(hy), 10 + 3 * Math.sin(lab.time * 4), 0, TAU); c.stroke();

      if (W >= 520) drawInsets(W, H);
    }

    function arrow(cx2, x0, y0, x1, y1, col, w) {
      const a = Math.atan2(y1 - y0, x1 - x0), L = Math.hypot(x1 - x0, y1 - y0);
      if (L < 1) return;
      const hd = Math.min(8, L * 0.4);
      cx2.strokeStyle = col; cx2.fillStyle = col; cx2.lineWidth = w;
      cx2.beginPath(); cx2.moveTo(x0, y0); cx2.lineTo(x1 - Math.cos(a) * hd * 0.6, y1 - Math.sin(a) * hd * 0.6); cx2.stroke();
      cx2.beginPath(); cx2.moveTo(x1, y1);
      cx2.lineTo(x1 - Math.cos(a - 0.42) * hd, y1 - Math.sin(a - 0.42) * hd);
      cx2.lineTo(x1 - Math.cos(a + 0.42) * hd, y1 - Math.sin(a + 0.42) * hd);
      cx2.closePath(); cx2.fill();
      cx2.lineWidth = 1;
    }

    function drawInsets(W, H) {
      const iw = 190, ih = 150, pad = 16, y0 = H - ih - pad - 14;
      // Tip to tail.
      inset(c, pad, y0, iw, ih, 'Last step · tip to tail');
      const k = 44 / Math.max(0.35, drift() + noise() * 0.8), ox = pad + 24 + Math.max(0, 70 - drift() * k), oy = y0 + ih / 2 - 4;
      c.strokeStyle = ink.line; c.beginPath(); c.arc(ox, oy, k * noise(), 0, TAU); c.stroke();
      arrow(c, ox, oy, ox + last.dx * k, oy + last.dy * k, ink.lime, 2);
      arrow(c, ox + last.dx * k, oy, ox + (last.dx + last.nx) * k, oy + last.ny * k, ink.mint, 2);
      arrow(c, ox, oy, ox + (last.dx + last.nx) * k, oy + last.ny * k, ink.ink, 1.4);
      ink.label(c, 'drift', pad + 10, y0 + ih - 30, { size: 9, color: ink.lime });
      ink.label(c, '+ noise', pad + 62, y0 + ih - 30, { size: 9, color: ink.mint });
      ink.label(c, '= step', pad + 128, y0 + ih - 30, { size: 9, color: ink.ink });
      ink.label(c, '|step| ' + Math.hypot(last.dx + last.nx, last.ny).toFixed(2), pad + 10, y0 + ih - 12, { size: 9, color: ink.ink4 });

      // The rose: which way the steps have pointed.
      const rx = W - iw - pad;
      inset(c, rx, y0, iw, ih, 'Rose of headings');
      const cx2 = rx + iw / 2, cy2 = y0 + ih / 2 + 8, R = 54;
      let max = 1;
      for (let i = 0; i < ROSE; i++) max = Math.max(max, rose[i]);
      c.strokeStyle = ink.line;
      c.beginPath(); c.arc(cx2, cy2, R, 0, TAU); c.moveTo(cx2 - R, cy2); c.lineTo(cx2 + R, cy2); c.moveTo(cx2, cy2 - R); c.lineTo(cx2, cy2 + R); c.stroke();
      c.fillStyle = 'rgba(210,247,104,.55)';
      for (let i = 0; i < ROSE; i++) {
        const r = Math.sqrt(rose[i] / max) * R;
        const a0 = i / ROSE * TAU, a1 = (i + 1) / ROSE * TAU;
        c.beginPath(); c.moveTo(cx2, cy2); c.arc(cx2, cy2, r, a0, a1); c.closePath(); c.fill();
      }
      // The mean direction and how concentrated the headings are.
      let sx = 0, sy = 0, tot = 0;
      for (let i = 0; i < ROSE; i++) { const a = (i + 0.5) / ROSE * TAU; sx += Math.cos(a) * rose[i]; sy += Math.sin(a) * rose[i]; tot += rose[i]; }
      if (tot) {
        const Rbar = Math.hypot(sx, sy) / tot;
        arrow(c, cx2, cy2, cx2 + sx / tot * R, cy2 + sy / tot * R, ink.ink, 1.6);
        ink.label(c, 'R̄ ' + Rbar.toFixed(2), rx + 10, y0 + ih - 12, { size: 9, color: ink.ink4, raw: true });
      }
      ink.label(c, 'E', cx2 + R + 4, cy2 + 3, { size: 9, color: ink.ink4 });
    }

    function readouts() {
      K.text(ui.driftValue, drift().toFixed(2));
      K.text(ui.noiseValue, noise().toFixed(2));
      K.text(ui.speedValue, String(speed()));
      K.text(ui.ghostsValue, String(ghosts()));
      K.text(ui.eq, 'step = (' + drift().toFixed(2) + ', 0) + N(0, ' + (noise() * noise() / 2).toFixed(2) + '·I)');
      const sx = last.dx + last.nx, sy = last.dy + last.ny;
      K.text(ui.steps, t.toLocaleString('en-US'));
      K.text(ui.x, hx.toFixed(2));
      K.text(ui.y, (-hy).toFixed(2));
      K.text(ui.res, Math.hypot(hx, hy).toFixed(2));
      K.text(ui.last, sx.toFixed(2) + ', ' + (-sy).toFixed(2));
      K.text(ui.heading, Math.round((Math.atan2(-hy, hx) * 180 / Math.PI + 360) % 360) + ' deg');
    }

    const lab = K.create({
      root, prefix: 'vw', canvas,
      resize(w, h, dpr) {
        const first = !mem.w;
        mem.size(w, h, dpr);
        if (first) { mem.s = SCALE(); mem.cx = camX; mem.cy = camY; if (stillPending) prepareStill(); }
      },
      frame() { advance(speed()); draw(); },
      draw, readouts
    });
    if (!lab) return;
    if (ui.step) ui.step.addEventListener('click', () => { lab.pause(); advance(1); draw(); lab.refresh(); });
    if (ui.reset) ui.reset.addEventListener('click', reset);
    if (ui.reroll) ui.reroll.addEventListener('click', () => { ui.seed.value = K.freshSeed(); reset(); });
    for (const el of [ui.drift, ui.noise, ui.speed]) if (el) el.addEventListener('input', () => { lab.touched(); lab.refresh(); });
    if (ui.ghosts) { ui.ghosts.addEventListener('input', () => { lab.touched(); lab.refresh(); }); ui.ghosts.addEventListener('change', reset); }
    if (ui.seed) {
      ui.seed.addEventListener('change', reset);
      ui.seed.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); reset(); } });
    }
    requestAnimationFrame(() => reset(true));
  })();
})();
