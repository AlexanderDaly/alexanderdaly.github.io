// Field Notes — plates.
//
// Small generative canvases used as living illustrations: card art, post
// headers, diagrams, and share images. Each plate is seeded from the site's
// universe seed (window.FN) so a shared link redraws the same picture.
//
//   <canvas data-plate="walk"></canvas>
//
// One requestAnimationFrame loop drives every visible plate at a modest frame
// rate. With reduced motion, each plate renders a single settled frame.

(() => {
  'use strict';
  const FN = window.FN;
  if (!FN) return;

  const BG = '#0c0e0b';
  const LIME = '210,247,104', INK = '241,242,233', MINT = '156,211,190', DIM = '127,136,118', SAND = '226,214,150';
  const TAU = Math.PI * 2;
  const rgba = (c, a) => 'rgba(' + c + ',' + a + ')';
  const mono = px => '500 ' + px + 'px "JetBrains Mono", ui-monospace, monospace';

  // Smooth value noise, good enough for wind and wobble.
  function noise(x, y) {
    const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
    const h = (a, b) => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); };
    const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
    return (h(xi, yi) * (1 - u) + h(xi + 1, yi) * u) * (1 - v) + (h(xi, yi + 1) * (1 - u) + h(xi + 1, yi + 1) * u) * v;
  }
  const gauss = r => Math.sqrt(-2 * Math.log(r() || 1e-9)) * Math.cos(TAU * r());

  const defs = {};

  // --- GPU force field: a flow of particles that swirls around the cursor ----
  defs.field = {
    fps: 40, still: 90, warm: 30,
    init(p) {
      const n = Math.round(Math.min(2400, Math.max(500, p.w * p.h / 150)));
      const pts = new Float32Array(n * 4);
      for (let i = 0; i < n; i++) { pts[i * 4] = p.rng() * p.w; pts[i * 4 + 1] = p.rng() * p.h; }
      return { n, pts, ox: p.rng() * 100, oy: p.rng() * 100 };
    },
    draw(p, s, dt) {
      const { ctx, w, h, t } = p;
      p.fade(0.16);
      const mx = p.pointer.x, my = p.pointer.y, on = p.pointer.on;
      for (let i = 0; i < s.n; i++) {
        const k = i * 4;
        let x = s.pts[k], y = s.pts[k + 1], vx = s.pts[k + 2], vy = s.pts[k + 3];
        const a = (Math.sin(x * 0.0061 + s.ox + t * 0.31) + Math.cos(y * 0.0073 + s.oy - t * 0.23) + Math.sin((x + y) * 0.0042 + t * 0.17)) * Math.PI;
        let ax = Math.cos(a) * 70, ay = Math.sin(a) * 70;
        if (on) {
          const dx = mx - x, dy = my - y, d2 = dx * dx + dy * dy + 1600, f = 150000 / d2;
          ax += (dx * 0.4 - dy) * f / Math.sqrt(d2) * 6;
          ay += (dy * 0.4 + dx) * f / Math.sqrt(d2) * 6;
        }
        vx = (vx + ax * dt) * 0.955; vy = (vy + ay * dt) * 0.955;
        x += vx * dt; y += vy * dt;
        if (x < -4) x += w + 8; else if (x > w + 4) x -= w + 8;
        if (y < -4) y += h + 8; else if (y > h + 4) y -= h + 8;
        s.pts[k] = x; s.pts[k + 1] = y; s.pts[k + 2] = vx; s.pts[k + 3] = vy;
        const sp = Math.min(1, Math.hypot(vx, vy) / 150);
        ctx.fillStyle = i % 7 === 0 ? rgba(INK, 0.35 + sp * 0.6) : rgba(LIME, 0.22 + sp * 0.7);
        ctx.fillRect(x, y, 1.4, 1.4);
      }
    }
  };

  // --- Random walk: seeded lattice walkers ---------------------------------
  defs.walk = {
    fps: 30, still: 420, warm: 90,
    init(p) {
      const g = Math.max(7, Math.round(Math.min(p.w, p.h) / 34));
      const colors = [LIME, MINT, INK, '183,223,94', SAND, '118,148,134'];
      const walkers = colors.map((c, i) => ({ c, x: 0, y: 0, path: [[0, 0]], w: i === 0 ? 1.6 : 1.1 }));
      return { g, walkers, steps: 0, max: 520, fade: 0 };
    },
    draw(p, s, dt) {
      const { ctx, w, h } = p;
      ctx.fillStyle = BG; ctx.fillRect(0, 0, w, h);
      const cx = Math.round(w / 2), cy = Math.round(h / 2), g = s.g;
      ctx.strokeStyle = rgba(DIM, 0.13); ctx.lineWidth = 1;
      ctx.beginPath();
      for (let x = cx % (g * 3); x < w; x += g * 3) { ctx.moveTo(x + 0.5, 0); ctx.lineTo(x + 0.5, h); }
      for (let y = cy % (g * 3); y < h; y += g * 3) { ctx.moveTo(0, y + 0.5); ctx.lineTo(w, y + 0.5); }
      ctx.stroke();
      if (s.steps < s.max) {
        for (let k = 0; k < 2; k++) {
          for (const wk of s.walkers) {
            const d = Math.floor(p.rng() * 4);
            wk.x += d === 0 ? 1 : d === 1 ? -1 : 0; wk.y += d === 2 ? 1 : d === 3 ? -1 : 0;
            wk.path.push([wk.x, wk.y]);
          }
          s.steps++;
        }
      } else {
        s.fade += dt;
        if (s.fade > 2.6) { Object.assign(s, defs.walk.init(p)); return; }
      }
      const alpha = 1 - FN.clamp((s.fade - 1.4) / 1.2);
      for (const wk of s.walkers) {
        ctx.strokeStyle = rgba(wk.c, 0.78 * alpha); ctx.lineWidth = wk.w; ctx.lineJoin = 'round';
        ctx.beginPath();
        wk.path.forEach((pt, i) => { const x = cx + pt[0] * g, y = cy + pt[1] * g; if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); });
        ctx.stroke();
        const hx = cx + wk.x * g, hy = cy + wk.y * g;
        ctx.fillStyle = rgba(wk.c, alpha); ctx.beginPath(); ctx.arc(hx, hy, 3, 0, TAU); ctx.fill();
        ctx.strokeStyle = rgba(wk.c, 0.3 * alpha); ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(hx, hy, 7, 0, TAU); ctx.stroke();
      }
      ctx.strokeStyle = rgba(INK, 0.5 * alpha); ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(cx - 6, cy); ctx.lineTo(cx + 6, cy); ctx.moveTo(cx, cy - 6); ctx.lineTo(cx, cy + 6); ctx.stroke();
    }
  };

  // --- Ecosystem drift: a nervous bug and a leaf on a noisy breeze -----------
  defs.eco = {
    fps: 40, still: 200, warm: 60,
    init(p) {
      const tracers = Array.from({ length: 70 }, () => ({ x: p.rng() * p.w, y: p.rng() * p.h, life: p.rng() }));
      return {
        tracers, o: p.rng() * 50,
        bug: { x: p.w * 0.3, y: p.h * 0.5, a: 0, trail: [] },
        leaf: { x: p.w * 0.68, y: p.h * 0.4, vx: 0, vy: 0, rot: 0.6, spin: 0 },
        nectar: { x: p.w * 0.6, y: p.h * 0.62, age: 0 }
      };
    },
    draw(p, s, dt) {
      const { ctx, w, h, t } = p;
      p.fade(0.22);
      const wind = (x, y) => {
        const a = noise(x * 0.004 + s.o, y * 0.004 + t * 0.12) * TAU * 1.6 - 1.2;
        const m = 26 + noise(x * 0.002 - t * 0.07, y * 0.002 + s.o) * 58;
        return [Math.cos(a) * m, Math.sin(a) * m * 0.6];
      };
      ctx.lineWidth = 1;
      for (const tr of s.tracers) {
        const [wx, wy] = wind(tr.x, tr.y);
        const nx = tr.x + wx * dt * 1.6, ny = tr.y + wy * dt * 1.6;
        ctx.strokeStyle = rgba(MINT, 0.16 + 0.2 * Math.sin(tr.life * Math.PI));
        ctx.beginPath(); ctx.moveTo(tr.x, tr.y); ctx.lineTo(nx, ny); ctx.stroke();
        tr.x = nx; tr.y = ny; tr.life += dt * 0.35;
        if (tr.life > 1 || nx < -10 || nx > w + 10 || ny < -10 || ny > h + 10) { tr.x = p.rng() * w; tr.y = p.rng() * h; tr.life = 0; }
      }
      // Nectar: a ring the bug keeps coming back to.
      const n = s.nectar; n.age += dt;
      if (n.age > 7) { n.x = w * (0.15 + p.rng() * 0.7); n.y = h * (0.2 + p.rng() * 0.6); n.age = 0; }
      ctx.strokeStyle = rgba(SAND, 0.5); ctx.beginPath(); ctx.arc(n.x, n.y, 5 + Math.sin(t * 3) * 1.5, 0, TAU); ctx.stroke();
      // Bug: wander + jitter + nectar pull (+ flee from the cursor).
      const b = s.bug;
      b.a += (p.rng() - 0.5) * 2.4;
      let bx = Math.cos(b.a) * 95 + (n.x - b.x) * 0.9, by = Math.sin(b.a) * 95 + (n.y - b.y) * 0.9;
      if (p.pointer.on) { const dx = b.x - p.pointer.x, dy = b.y - p.pointer.y, d = Math.hypot(dx, dy) + 1; if (d < 130) { bx += dx / d * 520; by += dy / d * 520; } }
      b.x = FN.clamp(b.x + bx * dt, 8, w - 8); b.y = FN.clamp(b.y + by * dt, 8, h - 8);
      b.trail.push([b.x, b.y]); if (b.trail.length > 46) b.trail.shift();
      ctx.strokeStyle = rgba(INK, 0.28); ctx.beginPath();
      b.trail.forEach((pt, i) => { if (i) ctx.lineTo(pt[0], pt[1]); else ctx.moveTo(pt[0], pt[1]); }); ctx.stroke();
      const flap = Math.sin(t * 46) * 5;
      ctx.strokeStyle = rgba(LIME, 0.9); ctx.lineWidth = 1.3; ctx.beginPath();
      ctx.moveTo(b.x, b.y); ctx.lineTo(b.x - 7, b.y - 5 - flap); ctx.moveTo(b.x, b.y); ctx.lineTo(b.x + 7, b.y - 5 - flap); ctx.stroke();
      ctx.fillStyle = rgba(INK, 1); ctx.beginPath(); ctx.arc(b.x, b.y, 2.3, 0, TAU); ctx.fill();
      // Leaf: inertia makes it lag behind the air.
      const l = s.leaf, [lx, ly] = wind(l.x, l.y);
      l.vx += (lx * 1.5 - l.vx) * dt * 1.4; l.vy += (ly * 1.5 + 16 - l.vy) * dt * 1.4;
      l.x += l.vx * dt; l.y += l.vy * dt;
      l.spin += (lx * 0.02 - l.spin) * dt * 2; l.rot += l.spin * dt * 6 + dt * 0.3;
      if (l.x < -30) l.x = w + 20; if (l.x > w + 30) l.x = -20; if (l.y < -30) l.y = h + 20; if (l.y > h + 30) l.y = -20;
      ctx.save(); ctx.translate(l.x, l.y); ctx.rotate(l.rot);
      ctx.fillStyle = rgba(LIME, 0.16); ctx.strokeStyle = rgba(LIME, 0.95); ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.moveTo(-17, 0); ctx.quadraticCurveTo(0, -11, 17, 0); ctx.quadraticCurveTo(0, 11, -17, 0); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(-17, 0); ctx.lineTo(22, 0); ctx.stroke();
      ctx.restore();
    }
  };

  // --- Uniform distribution: samples rain into a histogram --------------------
  defs.uniform = {
    fps: 30, still: 300, warm: 120,
    init(p) {
      const bins = Math.max(12, Math.min(28, Math.round(p.w / 26)));
      return { bins, counts: new Float32Array(bins), n: 0, drops: [], fade: 0 };
    },
    draw(p, s, dt) {
      const { ctx, w, h } = p;
      ctx.fillStyle = BG; ctx.fillRect(0, 0, w, h);
      const padX = 18, top = h * 0.2, base = h - 26, bw = (w - padX * 2) / s.bins;
      if (s.n < 2600) {
        for (let i = 0; i < 5; i++) s.drops.push({ u: p.rng(), y: top - 14 - p.rng() * 12 });
      } else { s.fade += dt; if (s.fade > 2.4) { Object.assign(s, defs.uniform.init(p)); return; } }
      const alpha = 1 - FN.clamp((s.fade - 1.2) / 1.2);
      let peak = 1; for (let i = 0; i < s.bins; i++) peak = Math.max(peak, s.counts[i]);
      const expected = s.n / s.bins, scale = (base - top) / Math.max(peak, expected * 1.3, 6);
      for (let i = 0; i < s.bins; i++) {
        const bh = s.counts[i] * scale, x = padX + i * bw;
        ctx.fillStyle = rgba(LIME, 0.14 * alpha); ctx.fillRect(x + 1.5, base - bh, bw - 3, bh);
        ctx.fillStyle = rgba(LIME, 0.95 * alpha); ctx.fillRect(x + 1.5, base - bh, bw - 3, 1.5);
      }
      ctx.strokeStyle = rgba(INK, 0.6 * alpha); ctx.setLineDash([4, 5]); ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(padX, base - expected * scale); ctx.lineTo(w - padX, base - expected * scale); ctx.stroke(); ctx.setLineDash([]);
      ctx.strokeStyle = rgba(DIM, 0.6 * alpha); ctx.beginPath(); ctx.moveTo(padX, base + 0.5); ctx.lineTo(w - padX, base + 0.5); ctx.stroke();
      s.drops = s.drops.filter(d => {
        d.y += dt * (h * 1.5);
        const i = Math.min(s.bins - 1, Math.floor(d.u * s.bins));
        const land = base - s.counts[i] * scale;
        if (d.y >= land) { s.counts[i]++; s.n++; return false; }
        ctx.fillStyle = rgba(INK, 0.85 * alpha); ctx.fillRect(padX + d.u * (w - padX * 2), d.y, 1.6, 4);
        return true;
      });
    }
  };

  // --- Blind arithmetic: ciphertext that scrambles while the noise climbs ----
  defs.cipher = {
    fps: 24, still: 90, warm: 0,
    init(p) {
      return { noise: 2, steps: 0, clock: 0, crack: 0, glyphs: null, rows: 0, cols: 0 };
    },
    draw(p, s, dt) {
      const { ctx, w, h } = p;
      ctx.fillStyle = BG; ctx.fillRect(0, 0, w, h);
      const fs = Math.max(10, Math.min(15, Math.round(h / 16)));
      const lh = fs * 1.55, cw = fs * 0.62;
      const cols = Math.max(12, Math.floor((w - 36) / cw)), rows = Math.max(3, Math.floor((h * 0.62 - 30) / lh));
      if (!s.glyphs || s.rows !== rows || s.cols !== cols) {
        s.rows = rows; s.cols = cols; s.glyphs = [];
        for (let i = 0; i < rows * cols; i++) s.glyphs.push((p.rng() * 16) | 0);
      }
      // every so often the server runs one more multiplication
      s.clock += dt;
      if (s.clock > 0.9) {
        s.clock = 0;
        if (s.crack > 0) { s.crack -= 1; if (s.crack <= 0) { s.noise = 2; s.steps = 0; } }
        else { s.steps++; s.noise += 6 + p.rng() * 4; if (s.noise >= 39) s.crack = 3; }
        for (let i = 0; i < s.glyphs.length; i++) if (p.rng() < 0.6) s.glyphs[i] = (p.rng() * 16) | 0;
      }
      for (let i = 0; i < s.glyphs.length; i++) if (p.rng() < 0.01) s.glyphs[i] = (p.rng() * 16) | 0;
      ctx.font = mono(fs);
      ctx.textBaseline = 'alphabetic';
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const fresh = s.clock < 0.3 && p.rng() < 0.4;
          ctx.fillStyle = rgba(fresh ? LIME : DIM, fresh ? 0.9 : 0.55);
          ctx.fillText('0123456789abcdef'[s.glyphs[r * cols + c]], 18 + c * cw, 26 + r * lh + fs);
        }
      }
      // the phase word: message on the left, noise climbing in from the right
      const bits = 48, gap = 2, bx = 18, bw = (w - 36 - gap * (bits - 1)) / bits, by = h - 54, bh = 26;
      const top = Math.min(48, Math.ceil(s.noise));
      const RED = '255,122,92', AMB = '242,193,78';
      for (let k = 0; k < bits; k++) {
        const bit = bits - 1 - k;
        let col, a = 1;
        if (bit >= 40) { col = s.crack > 0 ? RED : LIME; a = s.crack > 0 ? 0.5 + 0.5 * p.rng() : ((bit * 7 + 3) % 3 ? 0.35 : 0.95); }
        else if (bit < top) { col = bit > 32 ? RED : bit > 24 ? AMB : MINT; a = 0.45 + 0.5 * p.rng(); }
        else { col = DIM; a = 0.12; }
        ctx.fillStyle = rgba(col, a);
        ctx.fillRect(bx + k * (bw + gap), by, bw, bh);
      }
      const tx = bx + 8 * (bw + gap) - gap / 2;
      ctx.strokeStyle = 'rgba(255,122,92,0.9)'; ctx.setLineDash([3, 3]); ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(tx, by - 6); ctx.lineTo(tx, by + bh + 6); ctx.stroke(); ctx.setLineDash([]);
      ctx.font = mono(10);
      ctx.fillStyle = rgba(s.crack > 0 ? RED : INK, 0.7);
      ctx.fillText(s.crack > 0 ? 'NOISE REACHED THE MESSAGE' : 'NOISE BUDGET ' + Math.max(0, 39 - top) + ' BITS · DEPTH ' + s.steps, bx, h - 12);
    }
  };

  // --- Cloud chamber: ionisation tracks condensing and fading ----------------
  defs.chamber = {
    fps: 30, still: 160, warm: 50,
    init() { return { tracks: [], next: 0 }; },
    spawn(p, s, at) {
      const { w, h } = p, r = p.rng(), type = r < 0.5 ? 'muon' : r < 0.82 ? 'beta' : 'alpha';
      let x = at ? at[0] : p.rng() * w, y = at ? at[1] : p.rng() * h, a = p.rng() * TAU;
      const pts = [[x, y]];
      const len = type === 'muon' ? Math.max(w, h) * (0.5 + p.rng() * 0.6) : type === 'beta' ? 150 + p.rng() * 240 : 26 + p.rng() * 44;
      const curl = type === 'beta' ? (p.rng() < 0.5 ? -1 : 1) * (0.012 + p.rng() * 0.03) : 0;
      const step = 5;
      if (type === 'muon' && !at) { x -= Math.cos(a) * len / 2; y -= Math.sin(a) * len / 2; pts[0] = [x, y]; }
      for (let i = 0; i < len / step; i++) {
        a += curl * (1 + 3 * i / (len / step)) + (type === 'muon' ? 0 : (p.rng() - 0.5) * (type === 'beta' ? 0.22 : 0.4));
        x += Math.cos(a) * step; y += Math.sin(a) * step; pts.push([x, y]);
      }
      s.tracks.push({ pts, type, age: 0, life: type === 'muon' ? 2.4 : type === 'beta' ? 3.4 : 4.6 });
    },
    draw(p, s, dt) {
      const { ctx, w, h } = p;
      ctx.fillStyle = BG; ctx.fillRect(0, 0, w, h);
      s.next -= dt;
      if (s.next <= 0) { defs.chamber.spawn(p, s); s.next = 0.12 + p.rng() * 0.4; }
      if (p.pointer.click) { for (let i = 0; i < 5; i++) defs.chamber.spawn(p, s, [p.pointer.x, p.pointer.y]); p.pointer.click = false; }
      ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      s.tracks = s.tracks.filter(tr => {
        tr.age += dt;
        const k = tr.age / tr.life; if (k >= 1) return false;
        const grow = Math.min(1, tr.age / 0.22), a = Math.pow(1 - k, 1.6);
        const n = Math.max(2, Math.floor(tr.pts.length * grow));
        const path = () => { ctx.beginPath(); for (let i = 0; i < n; i++) { const q = tr.pts[i]; if (i) ctx.lineTo(q[0], q[1]); else ctx.moveTo(q[0], q[1]); } ctx.stroke(); };
        const wide = tr.type === 'alpha' ? 9 : tr.type === 'beta' ? 4 : 3;
        ctx.strokeStyle = rgba(LIME, 0.13 * a); ctx.lineWidth = wide + k * 6; path();
        ctx.strokeStyle = rgba(INK, (tr.type === 'alpha' ? 0.95 : 0.75) * a); ctx.lineWidth = tr.type === 'alpha' ? 2.4 : 1; path();
        return true;
      });
    }
  };

  // --- NeuroFHE relay: raw signal stays local, only ciphertext travels --------
  // Ciphertext shimmer: white noise that depends only on the seed, the frame and the cell.
  // It has its own arithmetic so it never draws from the stream that drives the packets,
  // and a still frame comes out the same on every load of the same seed.
  const shimmer = (salt, frame, cell) => {
    let n = Math.imul(salt ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(frame + 0x7f4a7c15, 0xc2b2ae35) ^ Math.imul(cell + 0x165667b1, 0x27d4eb2f);
    n = Math.imul(n ^ (n >>> 15), 0x2c1b3c6d);
    n = Math.imul(n ^ (n >>> 12), 0x297a2d39);
    return ((n ^ (n >>> 15)) >>> 0) / 4294967296;
  };

  defs.relay = {
    fps: 30, still: 260, warm: 100,
    init(p) {
      const o = p.rng() * 10;
      return { packets: [], spikes: [], next: 0.2, score: [0.3, 0.5, 0.2], shown: [0.3, 0.5, 0.2], pulse: 0, o, salt: Math.floor(o * 1e8), frame: 0 };
    },
    draw(p, s, dt) {
      const { ctx, w, h, t } = p;
      s.frame++;
      ctx.fillStyle = BG; ctx.fillRect(0, 0, w, h);
      const big = w > 560, x1 = w * 0.36, x2 = w * 0.66, laneA = h * 0.38, laneB = h * 0.7;
      const cell = Math.max(4.5, Math.min(13, Math.min(w, h * 1.75) / 62)), N = 5, size = cell * N;
      // Zones
      ctx.strokeStyle = rgba(DIM, 0.5); ctx.setLineDash([3, 6]); ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(x1 + 0.5, h * 0.1); ctx.lineTo(x1 + 0.5, h * 0.92); ctx.moveTo(x2 + 0.5, h * 0.1); ctx.lineTo(x2 + 0.5, h * 0.92); ctx.stroke();
      ctx.setLineDash([]);
      ctx.strokeStyle = rgba(DIM, 0.22);
      ctx.beginPath(); ctx.moveTo(w * 0.3, laneA); ctx.lineTo(w * 0.84, laneA); ctx.moveTo(w * 0.84, laneB); ctx.lineTo(w * 0.3, laneB); ctx.stroke();
      if (big) {
        ctx.font = mono(w > 900 ? 11 : 10); ctx.textBaseline = 'alphabetic';
        ctx.fillStyle = rgba(INK, 0.75); ctx.fillText('LOCAL · TRUSTED', w * 0.045, h * 0.94);
        ctx.fillStyle = rgba(DIM, 1); ctx.fillText('IN TRANSIT · CIPHERTEXT ONLY', x1 + 14, h * 0.94);
        ctx.fillText('REMOTE · UNTRUSTED', x2 + 14, h * 0.94);
        ctx.fillStyle = rgba(LIME, 0.9);
        ctx.fillText('ENCRYPT', x1 + 8, laneA - size * 0.5 - 12); ctx.fillText('DECRYPT + CHECK', x1 + 8, laneB + size * 0.5 + 20);
      }
      // Spike raster (the raw signal, which never leaves the local zone)
      const rx0 = w * 0.045, rx1 = w * 0.29, ry0 = laneA - size * 0.9, rows = 6, rh = (size * 1.8) / rows;
      for (let r = 0; r < rows; r++) if (p.rng() < 0.3 + 0.25 * Math.sin(t * 2.1 + r + s.o)) s.spikes.push({ r, x: rx0 });
      ctx.strokeStyle = rgba(INK, 0.85); ctx.lineWidth = 1.2; ctx.beginPath();
      s.spikes = s.spikes.filter(sp => { sp.x += dt * w * 0.16; if (sp.x > rx1) return false; const y = ry0 + sp.r * rh; ctx.moveTo(sp.x, y + 1); ctx.lineTo(sp.x, y + rh - 2); return true; });
      ctx.stroke();
      ctx.strokeStyle = rgba(DIM, 0.6); ctx.lineWidth = 1; ctx.strokeRect(rx0 - 6.5, ry0 - 6.5, rx1 - rx0 + 13, rows * rh + 12);
      // Evaluator
      const ex = w * 0.84, ey = (laneA + laneB) / 2, er = Math.max(size * 0.95, (laneB - laneA) * 0.5 + size * 0.2);
      s.pulse = Math.max(0, s.pulse - dt * 1.6);
      ctx.strokeStyle = rgba(LIME, 0.35 + s.pulse * 0.6); ctx.lineWidth = 1.2;
      ctx.strokeRect(ex - er * 0.62, ey - er, er * 1.24, er * 2);
      for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.arc(ex, ey, er * (0.2 + i * 0.13), t * (1 + i * 0.4) + i, t * (1 + i * 0.4) + i + 4.2); ctx.strokeStyle = rgba(MINT, 0.3 + s.pulse * 0.5); ctx.stroke(); }
      if (big) { ctx.fillStyle = rgba(LIME, 0.9); ctx.fillText('EVALUATE', ex - er * 0.62, ey - er - 10); }
      // Packets
      s.next -= dt;
      if (s.next <= 0) { s.next = 1.25; s.packets.push({ x: w * 0.3, lane: 0, cells: Array.from({ length: N * N }, () => p.rng() < 0.38) }); }
      const speed = w * 0.2;
      s.packets = s.packets.filter((pk, slot) => {
        if (pk.lane === 0) { pk.x += speed * dt; if (pk.x >= ex) { pk.lane = 1; pk.wait = 0.55; s.pulse = 1; } }
        else if (pk.lane === 1) { pk.wait -= dt; if (pk.wait <= 0) pk.lane = 2; }
        else { pk.x -= speed * dt; if (pk.x <= w * 0.3) { s.score = [p.rng(), p.rng(), p.rng()]; return false; } }
        if (pk.lane === 1) return true;
        const y = pk.lane === 0 ? laneA : laneB, cipher = pk.x > x1, px = pk.x - size / 2, py = y - size / 2;
        for (let i = 0; i < N * N; i++) {
          const cx = px + (i % N) * cell, cy = py + Math.floor(i / N) * cell;
          if (cipher) { const v = shimmer(s.salt, s.frame, slot * 32 + i); ctx.fillStyle = rgba(v > 0.5 ? MINT : DIM, 0.25 + v * 0.6); ctx.fillRect(cx, cy, cell - 1, cell - 1); }
          else if (pk.lane === 0) { ctx.fillStyle = pk.cells[i] ? rgba(INK, 0.95) : rgba(DIM, 0.22); ctx.fillRect(cx, cy, cell - 1, cell - 1); }
          else { const col = i % N, row = Math.floor(i / N), on = (N - row) / N <= [0.4, 0.8, 0.6, 1, 0.2][col]; ctx.fillStyle = on ? rgba(LIME, 0.95) : rgba(DIM, 0.15); ctx.fillRect(cx, cy, cell - 1, cell - 1); }
        }
        return true;
      });
      // Local decision readout
      const bx = rx0, by = laneB - size * 0.55, bwid = (rx1 - rx0), best = s.score.indexOf(Math.max(...s.score));
      for (let i = 0; i < 3; i++) {
        s.shown[i] += (s.score[i] - s.shown[i]) * Math.min(1, dt * 5);
        const y = by + i * (size * 0.42);
        ctx.fillStyle = rgba(DIM, 0.25); ctx.fillRect(bx, y, bwid, size * 0.22);
        ctx.fillStyle = i === best ? rgba(LIME, 0.95) : rgba(INK, 0.5); ctx.fillRect(bx, y, bwid * (0.15 + 0.85 * s.shown[i]), size * 0.22);
      }
      if (big) { ctx.fillStyle = rgba(INK, 0.75); ctx.fillText('RAW SIGNAL', rx0 - 6, ry0 - 16); }
    }
  };

  // --- Golem pipeline: signed frames in, sanitized frames out, fail closed ----
  defs.pipeline = {
    fps: 30, still: 300, warm: 140,
    init() { return { frames: [], next: 0.1, store: [], flash: [0, 0, 0, 0], id: 0, ok: 0, no: 0 }; },
    draw(p, s, dt) {
      const { ctx, w, h } = p;
      ctx.fillStyle = BG; ctx.fillRect(0, 0, w, h);
      const big = w > 560, fw = Math.max(30, Math.min(104, Math.min(w / 15, h * 0.17))), fh = fw * 0.68, u = fw / 58;
      const lane = h * (big ? 0.46 : 0.4), fs = big ? Math.round(Math.max(10, Math.min(13, 8 + u * 2.6))) : 8;
      const gates = [0.2, 0.36, 0.52, 0.68].map(k => w * k), names = ['SIGNATURE', 'FRESHNESS', 'REPLAY', 'SANITIZER'];
      const reasons = [['unsigned', 'bad signature'], ['expired'], ['replayed'], ['quarantined', 'not allowlisted']];
      ctx.strokeStyle = rgba(DIM, 0.25); ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(0, lane + 0.5); ctx.lineTo(w * 0.84, lane + 0.5); ctx.stroke();
      ctx.font = mono(fs); ctx.textBaseline = 'alphabetic';
      gates.forEach((gx, i) => {
        s.flash[i] = Math.max(0, s.flash[i] - dt * 2.2);
        const gh = fh * 1.5;
        ctx.strokeStyle = s.flash[i] > 0 ? rgba(SAND, 0.4 + s.flash[i] * 0.6) : rgba(LIME, 0.55); ctx.lineWidth = 1.2 * Math.sqrt(u);
        ctx.beginPath(); ctx.moveTo(gx - 5 * u, lane - gh); ctx.lineTo(gx, lane - gh); ctx.lineTo(gx, lane - fh * 0.62); ctx.moveTo(gx, lane + fh * 0.62); ctx.lineTo(gx, lane + gh); ctx.lineTo(gx - 5 * u, lane + gh); ctx.stroke();
        if (big) { ctx.fillStyle = rgba(INK, 0.8); ctx.fillText(names[i], gx - 4 - ctx.measureText(names[i]).width, lane - gh - 9 * u); }
      });
      const sx = w * 0.86;
      if (big) {
        const lx = Math.min(sx, w - 12 - ctx.measureText('SANITIZED STORE').width);
        ctx.fillStyle = rgba(LIME, 0.9); ctx.fillText('SANITIZED STORE', lx, lane - fh * 1.5 - 9 * u);
        ctx.fillText(String(s.ok).padStart(3, '0') + ' STORED', lx, lane + fh * 1.5 + fs + 4);
        ctx.fillStyle = rgba(SAND, 0.9); ctx.fillText(String(s.no).padStart(3, '0') + ' DROPPED', lx, lane + fh * 1.5 + fs * 2.6 + 4);
      }
      s.store.forEach((age, i) => { ctx.fillStyle = rgba(LIME, 0.2 + 0.7 * Math.max(0, 1 - i / 9)); ctx.fillRect(sx, lane - fh * 1.2 + i * 7 * u, Math.min(w - sx - 10, fw * 1.5) * (0.55 + 0.45 * ((age * 7919) % 97) / 97), 3 * u); });
      const speed = w * 0.17;
      s.next -= dt;
      if (s.next <= 0) {
        s.next = Math.max(fw * 1.34 / speed, (0.5 + p.rng() * 0.25) / Math.max(1, Math.min(1.5, w / 900)));
        const r = p.rng(), fail = r < 0.62 ? -1 : Math.floor(p.rng() * 4);
        s.frames.push({ x: -fw, y: lane, vy: 0, rot: 0, fail, dead: 0, clean: false, id: ++s.id, why: fail < 0 ? '' : reasons[fail][Math.floor(p.rng() * reasons[fail].length)] });
      }
      s.frames = s.frames.filter(f => {
        if (f.dead) {
          f.dead += dt; f.vy += 520 * u * dt; f.y += f.vy * dt; f.x += speed * 0.25 * dt; f.rot += dt * 1.6;
          if (f.dead > 1.5) return false;
        } else {
          const before = f.x; f.x += speed * dt;
          gates.forEach((gx, i) => { if (before < gx && f.x >= gx) { if (f.fail === i) { f.dead = 0.001; f.vy = -90 * u; s.flash[i] = 1; s.no++; } else if (i === 3) f.clean = true; } });
          if (f.x >= sx - fw * 0.2) { s.store.unshift(f.id); s.ok++; if (s.store.length > 9) s.store.pop(); return false; }
        }
        const a = f.dead ? Math.max(0, 1 - f.dead / 1.4) : 1;
        ctx.save(); ctx.translate(f.x, f.y); ctx.rotate(f.rot);
        ctx.fillStyle = BG; ctx.fillRect(-fw / 2, -fh / 2, fw, fh);
        ctx.strokeStyle = f.dead ? rgba(SAND, a) : rgba(INK, 0.85); ctx.lineWidth = 1.1 * Math.sqrt(u); ctx.strokeRect(-fw / 2 + 0.5, -fh / 2 + 0.5, fw - 1, fh - 1);
        for (let i = 0; i < 3; i++) {
          const lw = fw * [0.62, 0.44, 0.54][i], ly = -fh / 2 + fh * (0.24 + i * 0.22);
          ctx.fillStyle = f.clean ? rgba(LIME, 0.9) : rgba(f.dead ? SAND : INK, 0.5 * a);
          ctx.fillRect(-fw / 2 + fw * 0.12, ly, lw, (f.clean ? 3.2 : 1.6) * u);
        }
        if (!f.clean) { ctx.fillStyle = rgba(f.dead ? SAND : MINT, 0.9 * a); ctx.fillRect(fw / 2 - fw * 0.24, fh / 2 - fh * 0.3, fw * 0.14, fh * 0.16); }
        ctx.restore();
        if (f.dead && big) { ctx.fillStyle = rgba(SAND, a); ctx.fillText('✕ ' + f.why, f.x + fw * 0.7, f.y + 3); }
        return true;
      });
      if (big) { ctx.fillStyle = rgba(DIM, 1); ctx.fillText('SIGNED FRAMES IN', 12, h - 14); const m = 'UNSANITIZED DATA NEVER REACHES DISK'; ctx.fillText(m, w - 12 - ctx.measureText(m).width, h - 14); }
    }
  };

  // --- Measure constructors: Metropolis-Hastings filling in a double well -----
  defs.measure = {
    fps: 30, still: 400, warm: 150,
    init() { return { x: 1, bins: new Float32Array(56), n: 0, flash: null }; },
    draw(p, s, dt) {
      const { ctx, w, h } = p;
      ctx.fillStyle = BG; ctx.fillRect(0, 0, w, h);
      const X0 = -1.95, X1 = 1.95, A = x => { const u = x * x - 1; return 2 * u * u + 0.25 * x; };
      const px = v => 18 + (v - X0) / (X1 - X0) * (w - 36), top = h * 0.12, mid = h * 0.47, base = h - 22;
      const ya = a => mid - Math.min(a, 7) / 7 * (mid - top);
      for (let k = 0; k < 5; k++) {
        const prop = s.x + 0.7 * gauss(p.rng), dA = A(prop) - A(s.x), ok = dA <= 0 || p.rng() < Math.exp(-dA);
        if (k === 0) s.flash = { from: s.x, to: prop, ok, t: 1 };
        if (ok) s.x = prop;
        if (s.x > X0 && s.x < X1) s.bins[Math.floor((s.x - X0) / (X1 - X0) * s.bins.length)]++;
        s.n++;
      }
      if (s.n > 9000) { s.bins.fill(0); s.n = 0; }
      ctx.strokeStyle = rgba(INK, 0.8); ctx.lineWidth = 1.3; ctx.beginPath();
      for (let i = 0; i <= 120; i++) { const v = X0 + (X1 - X0) * i / 120; if (i) ctx.lineTo(px(v), ya(A(v))); else ctx.moveTo(px(v), ya(A(v))); }
      ctx.stroke();
      let peak = 1; for (const b of s.bins) peak = Math.max(peak, b);
      const bw = (w - 36) / s.bins.length;
      for (let i = 0; i < s.bins.length; i++) { const bh = s.bins[i] / peak * (base - mid - 18); ctx.fillStyle = rgba(LIME, 0.2); ctx.fillRect(18 + i * bw + 0.5, base - bh, bw - 1, bh); ctx.fillStyle = rgba(LIME, 0.95); ctx.fillRect(18 + i * bw + 0.5, base - bh, bw - 1, 1.5); }
      ctx.strokeStyle = rgba(DIM, 0.6); ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(18, base + 0.5); ctx.lineTo(w - 18, base + 0.5); ctx.stroke();
      if (s.flash) {
        const f = s.flash;
        ctx.strokeStyle = f.ok ? rgba(LIME, 0.9) : rgba(DIM, 0.8); ctx.setLineDash(f.ok ? [] : [3, 4]); ctx.lineWidth = 1.2;
        const ax = px(f.from), bx = px(FN.clamp(f.to, X0, X1)), ay = ya(A(f.from)), by2 = ya(A(FN.clamp(f.to, X0, X1)));
        ctx.beginPath(); ctx.moveTo(ax, ay - 6); ctx.quadraticCurveTo((ax + bx) / 2, Math.min(ay, by2) - 34, bx, by2 - 6); ctx.stroke(); ctx.setLineDash([]);
      }
      ctx.fillStyle = rgba(LIME, 1); ctx.beginPath(); ctx.arc(px(s.x), ya(A(s.x)) - 6, 4, 0, TAU); ctx.fill();
    }
  };

  // --- Funnels: a cloud of interceptors around a ship -------------------------
  defs.funnels = {
    fps: 40, still: 200, warm: 80,
    init(p) {
      const drones = Array.from({ length: 16 }, (_, i) => ({ a: p.rng() * TAU, sp: (0.25 + p.rng() * 0.5) * (i % 2 ? 1 : -1), tilt: 0.35 + p.rng() * 0.6, ph: p.rng() * TAU, r: 0.82 + p.rng() * 0.3, cool: 0 }));
      return { drones, threats: [], booms: [], next: 0.4 };
    },
    draw(p, s, dt) {
      const { ctx, w, h, t } = p;
      p.fade(0.3);
      const cx = w * 0.5, cy = h * 0.52, R = Math.min(w, h) * 0.3;
      ctx.strokeStyle = rgba(DIM, 0.45); ctx.setLineDash([2, 7]); ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(cx, cy, R * 1.28, 0, TAU); ctx.stroke(); ctx.setLineDash([]);
      ctx.strokeStyle = rgba(INK, 0.95); ctx.lineWidth = 1.3; ctx.beginPath(); ctx.moveTo(cx - 13, cy); ctx.lineTo(cx, cy - 6); ctx.lineTo(cx + 13, cy); ctx.lineTo(cx, cy + 6); ctx.closePath(); ctx.stroke();
      s.next -= dt;
      if (s.next <= 0) { s.next = 0.35 + p.rng() * 0.6; const a = p.rng() * TAU, d = Math.max(w, h) * 0.75; s.threats.push({ x: cx + Math.cos(a) * d, y: cy + Math.sin(a) * d, hp: 1 }); }
      const pos = s.drones.map(d => {
        d.a += d.sp * dt; d.cool = Math.max(0, d.cool - dt);
        const x = cx + Math.cos(d.a) * R * d.r, y = cy + Math.sin(d.a) * R * d.r * d.tilt + Math.sin(d.a + d.ph) * R * 0.12;
        ctx.fillStyle = rgba(LIME, 0.95); ctx.fillRect(x - 1.6, y - 1.6, 3.2, 3.2);
        return [x, y];
      });
      s.threats = s.threats.filter(th => {
        const dx = cx - th.x, dy = cy - th.y, d = Math.hypot(dx, dy);
        th.x += dx / d * 62 * dt; th.y += dy / d * 62 * dt;
        if (d < R * 1.28) {
          let best = -1, bd = 1e9;
          pos.forEach((q, i) => { const dd = Math.hypot(q[0] - th.x, q[1] - th.y); if (dd < bd && s.drones[i].cool <= 0) { bd = dd; best = i; } });
          if (best >= 0) {
            ctx.strokeStyle = rgba(LIME, 0.85); ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(pos[best][0], pos[best][1]); ctx.lineTo(th.x, th.y); ctx.stroke();
            th.hp -= dt * 2.6; if (th.hp <= 0) { s.drones[best].cool = 0.5; s.booms.push({ x: th.x, y: th.y, age: 0 }); return false; }
          }
        }
        ctx.fillStyle = rgba(SAND, 0.95); ctx.beginPath(); ctx.arc(th.x, th.y, 2.2, 0, TAU); ctx.fill();
        return d > 10;
      });
      s.booms = s.booms.filter(b => { b.age += dt; if (b.age > 0.6) return false; ctx.strokeStyle = rgba(INK, 0.9 * (1 - b.age / 0.6)); ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(b.x, b.y, 3 + b.age * 46, 0, TAU); ctx.stroke(); return true; });
    }
  };

  // --- Elegy: exceptions drift like candles down a stream ----------------------
  defs.elegy = {
    fps: 30, still: 160, warm: 40,
    init(p) {
      const lights = Array.from({ length: 34 }, () => ({ u: p.rng(), lane: p.rng(), sp: 0.02 + p.rng() * 0.035, ph: p.rng() * TAU, r: 1.2 + p.rng() * 2.2 }));
      return { lights, builds: [], next: 0 };
    },
    draw(p, s, dt) {
      const { ctx, w, h, t } = p;
      ctx.fillStyle = BG; ctx.fillRect(0, 0, w, h);
      const yOf = (u, lane) => h * (0.2 + lane * 0.5) + Math.sin(u * 5.2 + lane * 9 + t * 0.25) * h * 0.07 + Math.sin(u * 13 + lane * 4) * h * 0.02;
      ctx.lineWidth = 1;
      for (let k = 0; k < 7; k++) { ctx.strokeStyle = rgba(DIM, 0.16); ctx.beginPath(); for (let i = 0; i <= 60; i++) { const u = i / 60, y = yOf(u, k / 6); if (i) ctx.lineTo(u * w, y); else ctx.moveTo(0, y); } ctx.stroke(); }
      for (const l of s.lights) {
        l.u += l.sp * dt; if (l.u > 1.05) { l.u = -0.05; l.lane = p.rng(); }
        const x = l.u * w, y = yOf(l.u, l.lane), flick = 0.6 + 0.4 * Math.sin(t * 9 + l.ph) * Math.sin(t * 3.1 + l.ph * 2);
        const g = ctx.createRadialGradient(x, y, 0, x, y, l.r * 7);
        g.addColorStop(0, rgba(LIME, 0.5 * flick)); g.addColorStop(1, rgba(LIME, 0));
        ctx.fillStyle = g; ctx.fillRect(x - l.r * 7, y - l.r * 7, l.r * 14, l.r * 14);
        ctx.fillStyle = rgba(INK, 0.75 + 0.25 * flick); ctx.beginPath(); ctx.arc(x, y, l.r * 0.7, 0, TAU); ctx.fill();
      }
      s.next -= dt;
      if (s.next <= 0) { s.next = 0.42; s.builds.push(p.rng() < 0.42); if (s.builds.length > Math.floor((w - 36) / 12)) s.builds.shift(); }
      s.builds.forEach((ok, i) => { const x = 18 + i * 12, y = h - 26; if (ok) { ctx.fillStyle = rgba(LIME, 0.9); ctx.fillRect(x, y, 8, 8); } else { ctx.strokeStyle = rgba(SAND, 0.75); ctx.strokeRect(x + 0.5, y + 0.5, 7, 7); } });
    }
  };

  // --- Glyph: particles that assemble into a piece of text ---------------------
  defs.glyph = {
    fps: 40, still: 200,
    init(p) {
      const text = p.canvas.dataset.text || 'ad.';
      const off = document.createElement('canvas'), W = Math.max(8, Math.round(p.w)), H = Math.max(8, Math.round(p.h));
      off.width = W; off.height = H;
      const o = off.getContext('2d');
      let size = H * 0.86;
      o.font = '800 ' + size + 'px Inter, sans-serif';
      const fit = (W * 0.84) / Math.max(1, o.measureText(text).width);
      if (fit < 1) size *= fit;
      o.font = '800 ' + size + 'px Inter, sans-serif';
      try { o.letterSpacing = (-size * 0.07) + 'px'; } catch (e) { /* older browsers */ }
      o.textAlign = 'center'; o.textBaseline = 'middle'; o.fillStyle = '#fff';
      o.fillText(text, W / 2, H * 0.52);
      const data = o.getImageData(0, 0, W, H).data, homes = [], gap = Math.max(2.5, Math.sqrt(W * H / 30000));
      for (let y = 0; y < H; y += gap) for (let x = 0; x < W; x += gap) if (data[((y | 0) * W + (x | 0)) * 4 + 3] > 128) homes.push([x + (p.rng() - 0.5) * gap, y + (p.rng() - 0.5) * gap]);
      const n = Math.min(homes.length + 700, 7200), pts = [];
      for (let i = 0; i < n; i++) {
        const home = i < homes.length ? homes[i] : null;
        pts.push({ x: p.rng() * p.w, y: p.rng() * p.h, vx: 0, vy: 0, home, k: 0.7 + p.rng() * 0.6 });
      }
      return { pts };
    },
    draw(p, s, dt) {
      const { ctx, w, h, t } = p;
      p.fade(0.26);
      const mx = p.pointer.x, my = p.pointer.y, on = p.pointer.on;
      for (const q of s.pts) {
        const a = (noise(q.x * 0.005, q.y * 0.005 + t * 0.12) - 0.5) * TAU * 2;
        let ax = Math.cos(a) * 26, ay = Math.sin(a) * 26;
        if (q.home) { ax += (q.home[0] - q.x) * 16 * q.k; ay += (q.home[1] - q.y) * 16 * q.k; }
        if (on) { const dx = q.x - mx, dy = q.y - my, d2 = dx * dx + dy * dy; if (d2 < 16000) { const f = (1 - d2 / 16000) * 2600 / (Math.sqrt(d2) + 1); ax += dx * f; ay += dy * f; } }
        q.vx = (q.vx + ax * dt) * 0.9; q.vy = (q.vy + ay * dt) * 0.9;
        q.x += q.vx * dt; q.y += q.vy * dt;
        if (!q.home) { if (q.x < 0) q.x += w; else if (q.x > w) q.x -= w; if (q.y < 0) q.y += h; else if (q.y > h) q.y -= h; }
        ctx.fillStyle = q.home ? rgba(LIME, 0.9) : rgba(MINT, 0.4);
        ctx.fillRect(q.x, q.y, q.home ? 1.7 : 1.2, q.home ? 1.7 : 1.2);
      }
    }
  };

  // ---------------------------------------------------------------------------
  // Engine
  // ---------------------------------------------------------------------------
  const live = new Set();
  let raf = 0, last = 0;

  function mount(canvas) {
    const def = defs[canvas.dataset.plate];
    if (!def || canvas._plate) return null;
    const ctx = canvas.getContext('2d');
    const p = canvas._plate = {
      canvas, ctx, def, w: 0, h: 0, t: 0, s: null, rng: null, acc: 0, visible: false, ready: false,
      fps: +canvas.dataset.fps || def.fps || 30,
      pointer: { x: 0, y: 0, on: false, click: false },
      fade(a) { ctx.fillStyle = 'rgba(12,14,11,' + a + ')'; ctx.fillRect(0, 0, p.w, p.h); }
    };
    const still = () => FN.reduced || canvas.hasAttribute('data-still');

    p.reset = () => {
      p.pointer.click = false;   // a press from before this frame is never replayed into it
      const r = canvas.getBoundingClientRect();
      if (r.width < 4 || r.height < 4) return;
      const dpr = Math.min(window.devicePixelRatio || 1, r.width * r.height > 520000 ? 1.25 : 2);
      canvas.width = Math.round(r.width * dpr); canvas.height = Math.round(r.height * dpr);
      p.w = r.width; p.h = r.height; p.t = 0; p.acc = 0;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = BG; ctx.fillRect(0, 0, p.w, p.h);
      p.rng = FN.rng(canvas.dataset.seed || canvas.dataset.plate);
      p.s = def.init(p) || {};
      p.ready = true;
      // A still plate is drawn once, fully developed. A live one is warmed up the
      // first time it comes into view, so it never opens on an empty frame.
      const warm = still() ? (def.still || 200) : 0;
      if (warm) {
        // A still is drawn as if nobody were touching it, wherever the pointer happens to be resting.
        const held = p.pointer;
        p.pointer = { x: 0, y: 0, on: false, click: false };
        for (let i = 0; i < warm; i++) { p.t += 1 / 30; def.draw(p, p.s, 1 / 30); }
        p.pointer = held;
      }
      p.cold = still() ? 0 : (canvas.dataset.warm != null ? +canvas.dataset.warm : (def.warm || 0));
      if (!still()) kick();
    };

    const host = canvas.closest('a, .plate, [data-plate-host]') || canvas;
    const track = event => {
      const r = canvas.getBoundingClientRect();
      p.pointer.x = event.clientX - r.left; p.pointer.y = event.clientY - r.top; p.pointer.on = true;
    };
    host.addEventListener('pointermove', track, { passive: true });
    // Only a primary press on a live plate counts as a click. A still plate has nothing to
    // answer with, and a press saved up from then would go off later, when motion came back.
    host.addEventListener('pointerdown', event => { track(event); if (!still() && event.button === 0) p.pointer.click = true; }, { passive: true });
    host.addEventListener('pointerleave', () => { p.pointer.on = false; });

    let sizeKey = '';
    const resized = () => {
      const r = canvas.getBoundingClientRect(), key = Math.round(r.width) + 'x' + Math.round(r.height);
      if (key !== sizeKey) { sizeKey = key; p.reset(); }
    };
    if ('ResizeObserver' in window) new ResizeObserver(resized).observe(canvas); else addEventListener('resize', resized);
    if ('IntersectionObserver' in window) {
      new IntersectionObserver(entries => { p.visible = entries[0].isIntersecting; if (p.visible) kick(); }, { rootMargin: '80px' }).observe(canvas);
    } else p.visible = true;
    live.add(p);
    resized();
    return p;
  }

  function kick() { if (!raf && !document.hidden) { last = performance.now(); raf = requestAnimationFrame(loop); } }

  function loop(now) {
    raf = 0;
    const dt = Math.min(0.1, (now - last) / 1000); last = now;
    let any = false;
    for (const p of live) {
      if (!p.canvas.isConnected) { live.delete(p); continue; }
      if (!p.visible || !p.ready || FN.reduced || p.canvas.hasAttribute('data-still')) continue;
      any = true;
      if (p.cold) { const n = p.cold; p.cold = 0; for (let i = 0; i < n; i++) { p.t += 1 / 30; p.def.draw(p, p.s, 1 / 30); } }
      p.acc += dt;
      const step = 1 / p.fps;
      if (p.acc < step) continue;
      const d = Math.min(0.05, p.acc); p.acc = 0; p.t += d;
      p.def.draw(p, p.s, d);
    }
    if (any && !document.hidden) raf = requestAnimationFrame(loop);
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) kick(); });

  FN.plates = { defs, mount, all: live, redraw() { live.forEach(p => p.reset()); } };
  FN.on('seed', () => FN.plates.redraw());
  // Reduced motion switched on or off mid-visit: each plate redraws as a still or wakes up again.
  FN.on('motion', () => { FN.plates.redraw(); kick(); });

  const boot = () => document.querySelectorAll('canvas[data-plate]').forEach(mount);
  boot();
  // Web fonts can land after the first draw. The portrait is cut from its letters, so it starts
  // over. A still plate is drawn only once, so it gets one more pass to set its labels in the
  // real typeface. Live plates pick the font up on their next frame without help.
  if (document.fonts && document.fonts.ready) {
    const labels = document.fonts.load ? document.fonts.load(mono(10)).catch(() => null) : null;
    Promise.all([document.fonts.ready, labels]).then(() => live.forEach(p => {
      if (p.def === defs.glyph || FN.reduced || p.canvas.hasAttribute('data-still')) p.reset();
    }));
  }
})();
