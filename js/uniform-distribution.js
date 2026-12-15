// Experiment 04: from flat to bell.
//
// Draw numbers from U(0, 1) and watch them fall, one at a time, into a
// histogram. With one draw per sample the bars settle flat, inside the band a
// binomial count is expected to stay in, and the empirical CDF hugs a straight
// line within the Dvoretzky–Kiefer–Wolfowitz band. Turn up "averaged draws"
// and each sample becomes the mean of k uniforms: the very same flat randomness
// folds into a bell (the Bates distribution), which is the central limit
// theorem happening in front of you.

(() => {
  'use strict';
  const K = window.LabKit;
  const root = document.querySelector('[data-lab="uniform"]');
  if (!K || !root) return;
  const canvas = document.getElementById('uniform-canvas');
  const c = canvas && canvas.getContext('2d', { alpha: false });
  if (!c) return;
  const $ = id => document.getElementById(id);
  const ui = {
    draw: $('ud-draw'), reset: $('ud-reset'), reroll: $('ud-reroll'), seed: $('ud-seed'),
    rate: $('ud-rate'), rateValue: $('ud-rate-value'), bins: $('ud-bins'), binsValue: $('ud-bins-value'),
    left: $('ud-left'), leftValue: $('ud-left-value'), right: $('ud-right'), rightValue: $('ud-right-value'),
    k: $('ud-k'), kValue: $('ud-k-value'), eq: $('ud-equation'),
    samples: $('ud-samples'), mean: $('ud-mean'), variance: $('ud-variance'), observed: $('ud-observed'),
    expected: $('ud-expected'), error: $('ud-error'), ks: $('ud-ks'), varLabel: $('ud-variance-label')
  };
  const { ink, clamp } = K;
  const num = (el, d) => { const v = parseFloat(el && el.value); return Number.isFinite(v) ? v : d; };

  const FINE = 400;               // samples are also kept in 400 fine cells for the CDF
  // Every sample is kept (8 bytes each), so a run has a ceiling: a million samples at
  // most, and a run nobody has touched stops on its own after 60,000.
  const MAX_SAMPLES = 1000000, UNATTENDED = 60000;
  let attended = false;
  let rnd = K.rng('uniform-2026');
  // Animation draws its own randomness, so the samples never depend on the frame rate.
  let fx = K.rng('uniform-2026/fx');
  let n = 0, sum = 0, sumSq = 0;
  let fine = new Uint32Array(FINE);
  let falling = [];               // samples in the air: {x, y, v, born}
  let sparks = [];                // where samples left the source line
  let pending = 0;                // partial samples carried between frames
  // Bars are counted from the exact values (400 cells do not split evenly into every
  // bin count), so the samples themselves are kept, and the bars rebuilt when bins change.
  // Doubles, so a sample lands in the same bar when the bars are rebuilt.
  let values = new Float64Array(4096);
  let bars = new Float64Array(24), barsFor = 24, landed = 0;
  function land(x) {
    const b = Math.min(barsFor - 1, Math.floor(x * barsFor));
    bars[b]++; landed++;
  }
  function rebar() {
    barsFor = binCount();
    bars = new Float64Array(barsFor);
    landed = 0;
    falling = [];
    for (let i = 0; i < n; i++) land(values[i]);
  }

  const kDraws = () => clamp(Math.round(num(ui.k, 1)), 1, 12);
  const binCount = () => clamp(Math.round(num(ui.bins, 24)), 6, 60);
  const rate = () => clamp(num(ui.rate, 30), 1, 400);
  function interval() {
    let a = clamp(num(ui.left, 25), 0, 95) / 100, b = clamp(num(ui.right, 75), 5, 100) / 100;
    if (b <= a) b = Math.min(1, a + 0.05);
    return [a, b];
  }
  // Keep the b slider where the graph puts it, so its thumb and a shared link agree.
  function syncInterval() {
    const b = interval()[1];
    if (ui.right && Math.abs(num(ui.right, 75) / 100 - b) > 1e-9) ui.right.value = String(Math.round(b * 100));
  }

  // Bates distribution: the mean of k independent U(0,1).
  const FACT = [1];
  for (let i = 1; i <= 13; i++) FACT[i] = FACT[i - 1] * i;
  const choose = (k, j) => FACT[k] / (FACT[j] * FACT[k - j]);
  function pdf(x, k) {
    if (x < 0 || x > 1) return 0;
    if (k === 1) return 1;
    const s = x * k;
    let acc = 0;
    for (let j = 0; j <= Math.floor(s); j++) acc += (j % 2 ? -1 : 1) * choose(k, j) * Math.pow(s - j, k - 1);
    return Math.max(0, acc / FACT[k - 1] * k);
  }
  function cdf(x, k) {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    if (k === 1) return x;
    // The alternating sum loses precision in the upper tail; the distribution is
    // symmetric about 1/2, so the upper half is taken from the lower one.
    if (x > 0.5) return 1 - cdf(1 - x, k);
    const s = x * k;
    let acc = 0;
    for (let j = 0; j <= Math.floor(s); j++) acc += (j % 2 ? -1 : 1) * choose(k, j) * Math.pow(s - j, k);
    return clamp(acc / FACT[k], 0, 1);
  }

  // Probability that a sample lands in bin i of `bins`, never below zero.
  const binP = (i, bins, k) => Math.max(0, cdf((i + 1) / bins, k) - cdf(i / bins, k));

  let kActive = 1;
  function reset(initial) {
    kActive = kDraws();
    attended = initial !== true;
    rnd = K.rng((ui.seed && ui.seed.value) || 'uniform-2026');
    fx = K.rng(((ui.seed && ui.seed.value) || 'uniform-2026') + '/fx');
    n = 0; sum = 0; sumSq = 0; pending = 0;
    fine = new Uint32Array(FINE);
    values = new Float64Array(4096);
    bars = new Float64Array(binCount()); barsFor = binCount(); landed = 0;
    falling = []; sparks = [];
    if (lab.reduced) sample(3000, false);
    if (initial !== true) lab.touched();
    lab.draw();
    lab.refresh();
  }

  function sample(count, animate) {
    const k = kActive;
    count = Math.min(count, MAX_SAMPLES - n);
    for (let i = 0; i < count; i++) {
      let x = 0;
      const parts = [];
      for (let j = 0; j < k; j++) { const u = rnd(); x += u; if (animate && k > 1 && j < 4) parts.push(u); }
      x /= k;
      if (n >= values.length) { const grown = new Float64Array(Math.min(MAX_SAMPLES, values.length * 2)); grown.set(values); values = grown; }
      values[n] = x;
      n++; sum += x; sumSq += x * x;
      const cell = Math.min(FINE - 1, Math.floor(x * FINE));
      fine[cell]++;
      // Only so many can be in the air at once; the rest land straight away.
      if (animate && falling.length < 260) {
        falling.push({ x, cell, y: 0, v: 0.2 + fx() * 0.3, parts });
        if (sparks.length < 300) sparks.push({ x, life: 1, parts });
      } else {
        land(x);
      }
    }
  }

  function advance(dt) {
    for (const f of falling) { f.v += dt * 3.2; f.y += f.v * dt; }
    const still = [];
    for (const f of falling) { if (f.y >= 1) land(f.x); else still.push(f); }
    falling = still;
    for (const s of sparks) s.life -= dt * 2.2;
    sparks = sparks.filter(s => s.life > 0);
  }

  // ---------------------------------------------------------------------------
  // Drawing
  // ---------------------------------------------------------------------------
  function draw() {
    const W = lab.w, H = lab.h, dpr = lab.dpr;
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    const bg = c.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, '#0e110d'); bg.addColorStop(1, '#0a0c09');
    c.fillStyle = bg; c.fillRect(0, 0, W, H);

    const k = kActive, bins = binCount();
    const [a, b] = interval();
    const padL = 46, padR = 22;
    const gx = padL, gw = W - padL - padR;
    const X = x => gx + x * gw;
    const srcY = 62;
    const cdfH = Math.max(90, Math.min(170, H * 0.24));
    const histTop = srcY + 56, histBot = H - cdfH - 46;
    const histH = histBot - histTop;
    if (barsFor !== bins) rebar();

    // Interval shading through every panel.
    c.fillStyle = 'rgba(210,247,104,.05)';
    c.fillRect(X(a), srcY - 14, X(b) - X(a), H - srcY - 10);
    c.strokeStyle = 'rgba(210,247,104,.35)';
    c.setLineDash([2, 4]);
    c.beginPath(); c.moveTo(X(a) + 0.5, srcY - 14); c.lineTo(X(a) + 0.5, H - 16); c.moveTo(X(b) + 0.5, srcY - 14); c.lineTo(X(b) + 0.5, H - 16); c.stroke();
    c.setLineDash([]);
    ink.label(c, 'a ' + a.toFixed(2), X(a) + 5, H - 18, { size: 9, color: ink.lime, spacing: 0, raw: true });
    ink.label(c, 'b ' + b.toFixed(2), X(b) + 5, H - 18, { size: 9, color: ink.lime, spacing: 0, raw: true });

    // The source: a line of [0, 1] where samples appear. With k > 1 the k draws
    // flash briefly, then the sample drops from their mean.
    ink.label(c, k === 1 ? 'Source · U(0, 1)' : 'Source · mean of ' + k + ' draws', gx, srcY - 22, { size: 9, color: ink.ink4 });
    c.strokeStyle = ink.line2;
    c.beginPath(); c.moveTo(gx, srcY + 0.5); c.lineTo(gx + gw, srcY + 0.5); c.stroke();
    for (let i = 0; i <= 10; i++) {
      c.fillStyle = ink.line2;
      c.fillRect(X(i / 10), srcY - (i % 5 ? 3 : 6), 1, i % 5 ? 3 : 6);
    }
    for (const s of sparks) {
      c.fillStyle = 'rgba(241,242,233,' + (s.life * 0.9) + ')';
      c.fillRect(X(s.x) - 0.5, srcY - 8, 1.5, 16);
      if (s.parts.length) {
        c.strokeStyle = 'rgba(156,211,190,' + (s.life * 0.45) + ')';
        c.beginPath();
        for (const u of s.parts) { c.moveTo(X(u), srcY - 4); c.lineTo(X(s.x), srcY + 2); }
        c.stroke();
        c.fillStyle = 'rgba(156,211,190,' + (s.life * 0.8) + ')';
        for (const u of s.parts) c.fillRect(X(u) - 1, srcY - 6, 2, 4);
      }
    }

    // Histogram of what has landed, as density.
    const binW = gw / bins;
    const counts = bars;
    let peakPdf = 0;
    for (let i = 0; i <= 200; i++) peakPdf = Math.max(peakPdf, pdf(i / 200, k));
    const yMax = peakPdf * 1.45;
    const Y = d => histBot - d / yMax * histH;
    // A few samples can make a bar far taller than the theory; bars and band are
    // clipped to the histogram, and a bar that runs off the top gets a caret.
    c.save();
    c.beginPath(); c.rect(gx - 1, histTop - 6, gw + 2, histBot - histTop + 6); c.clip();

    // The band a fair bar should sit in: expected ± 2 binomial standard deviations.
    if (landed > 0) {
      c.fillStyle = 'rgba(156,211,190,.10)';
      c.beginPath();
      const top = [], bot = [];
      for (let i = 0; i < bins; i++) {
        const p = binP(i, bins, k);
        const sd = Math.sqrt(landed * p * (1 - p));
        const hi = (landed * p + 2 * sd) / (landed / bins), lo = Math.max(0, landed * p - 2 * sd) / (landed / bins);
        top.push([X(i / bins), Y(hi)], [X((i + 1) / bins), Y(hi)]);
        bot.push([X(i / bins), Y(lo)], [X((i + 1) / bins), Y(lo)]);
      }
      top.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
      for (let i = bot.length - 1; i >= 0; i--) c.lineTo(bot[i][0], bot[i][1]);
      c.closePath(); c.fill();
    }
    let worst = 0;
    const over = [];
    for (let i = 0; i < bins; i++) {
      const d = landed ? counts[i] / (landed / bins) : 0;
      const p = binP(i, bins, k);
      const sd = Math.sqrt(Math.max(landed, 1) * p * (1 - p));
      const off = landed ? Math.abs(counts[i] - landed * p) / Math.max(sd, 1e-9) : 0;
      worst = Math.max(worst, off);
      const x0 = X(i / bins) + 1, y0 = Y(d);
      const mid = (i + 0.5) / bins;
      const inI = mid >= a && mid <= b;
      const g = c.createLinearGradient(0, y0, 0, histBot);
      if (off > 2) { g.addColorStop(0, 'rgba(156,211,190,.95)'); g.addColorStop(1, 'rgba(156,211,190,.25)'); }
      else if (inI) { g.addColorStop(0, 'rgba(210,247,104,.95)'); g.addColorStop(1, 'rgba(210,247,104,.25)'); }
      else { g.addColorStop(0, 'rgba(166,173,158,.6)'); g.addColorStop(1, 'rgba(166,173,158,.12)'); }
      c.fillStyle = g;
      c.fillRect(x0, y0, Math.max(1, binW - 2), histBot - y0);
      if (y0 < histTop - 6) over.push(X(mid));
    }
    c.restore();
    c.fillStyle = ink.mint;
    for (const x of over) { c.beginPath(); c.moveTo(x - 4, histTop - 2); c.lineTo(x + 4, histTop - 2); c.lineTo(x, histTop - 8); c.closePath(); c.fill(); }
    // The theoretical density, and for k > 1 the normal curve the CLT promises.
    c.strokeStyle = ink.ink; c.lineWidth = 1.6;
    c.beginPath();
    for (let i = 0; i <= 240; i++) { const x = i / 240, y = Y(pdf(x, k)); if (i) c.lineTo(X(x), y); else c.moveTo(X(x), y); }
    c.stroke(); c.lineWidth = 1;
    if (k > 1) {
      const sd = Math.sqrt(1 / (12 * k));
      c.setLineDash([4, 5]); c.strokeStyle = 'rgba(156,211,190,.8)';
      c.beginPath();
      for (let i = 0; i <= 240; i++) { const x = i / 240, z = (x - 0.5) / sd; const y = Y(Math.exp(-z * z / 2) / (sd * Math.sqrt(2 * Math.PI))); if (i) c.lineTo(X(x), y); else c.moveTo(X(x), y); }
      c.stroke(); c.setLineDash([]);
    }
    c.strokeStyle = ink.line2;
    c.beginPath(); c.moveTo(gx, histBot + 0.5); c.lineTo(gx + gw, histBot + 0.5); c.stroke();
    ink.label(c, 'density', 8, histTop + 8, { size: 9, color: ink.ink4 });
    for (const v of [0, 0.5, 1]) ink.label(c, String(v), X(v), histBot + 14, { size: 9, color: ink.ink4, align: v === 0 ? 'left' : v === 1 ? 'right' : 'center', spacing: 0 });
    const legX = gx + gw - 8;
    if (W >= 560) ink.label(c, k === 1 ? 'flat line: 1' : 'solid: Bates(' + k + ') · dashed: normal', legX, histTop + 8, { size: 9, color: ink.ink3, align: 'right' });

    // Falling samples, drawn over the bars they will join.
    c.fillStyle = ink.lime;
    for (const f of falling) {
      const x = X(f.x), y = srcY + f.y * (histBot - srcY);
      c.globalAlpha = 0.35;
      c.fillRect(x - 0.5, y - 10 * f.v, 1.5, 10 * f.v);
      c.globalAlpha = 1;
      c.fillRect(x - 1.5, y - 1.5, 3, 3);
    }

    // Empirical CDF against the theory, with the DKW band and the KS distance.
    const cy0 = H - cdfH - 26, cy1 = H - 32;
    const CY = p => cy1 - p * (cy1 - cy0);
    c.fillStyle = 'rgba(8,10,7,.55)';
    c.fillRect(gx, cy0 - 4, gw, cy1 - cy0 + 8);
    ink.label(c, 'cdf', 8, cy0 + 8, { size: 9, color: ink.ink4 });
    if (n > 0) {
      const eps = Math.sqrt(Math.log(2 / 0.05) / (2 * n));
      c.fillStyle = 'rgba(156,211,190,.10)';
      c.beginPath();
      for (let i = 0; i <= 200; i++) { const x = i / 200; const y = CY(Math.min(1, cdf(x, k) + eps)); if (i) c.lineTo(X(x), y); else c.moveTo(X(x), y); }
      for (let i = 200; i >= 0; i--) { const x = i / 200; c.lineTo(X(x), CY(Math.max(0, cdf(x, k) - eps))); }
      c.closePath(); c.fill();
    }
    c.strokeStyle = 'rgba(241,242,233,.7)';
    c.beginPath();
    for (let i = 0; i <= 200; i++) { const x = i / 200; if (i) c.lineTo(X(x), CY(cdf(x, k))); else c.moveTo(X(x), CY(cdf(x, k))); }
    c.stroke();
    let run = 0, ks = 0, ksAt = 0, ksE = 0, ksT = 0;
    c.strokeStyle = ink.lime; c.lineWidth = 1.6;
    c.beginPath(); c.moveTo(X(0), CY(0));
    for (let i = 0; i < FINE; i++) {
      run += fine[i];
      const x = (i + 1) / FINE, e = n ? run / n : 0, th = cdf(x, k);
      c.lineTo(X(x), CY(e));
      if (Math.abs(e - th) > ks) { ks = Math.abs(e - th); ksAt = x; ksE = e; ksT = th; }
    }
    c.stroke(); c.lineWidth = 1;
    if (n > 0) {
      c.strokeStyle = ink.mint; c.lineWidth = 2;
      c.beginPath(); c.moveTo(X(ksAt), CY(ksE)); c.lineTo(X(ksAt), CY(ksT)); c.stroke(); c.lineWidth = 1;
      ink.label(c, 'D = ' + ks.toFixed(3), X(ksAt) + (ksAt > 0.8 ? -8 : 8), (CY(ksE) + CY(ksT)) / 2 + 3, { size: 9, color: ink.mint, align: ksAt > 0.8 ? 'right' : 'left', raw: true });
    }
    stats.ks = ks; stats.worst = worst;
  }
  const stats = { ks: 0, worst: 0 };

  function readouts() {
    const k = kActive;
    const [a, b] = interval();
    K.text(ui.rateValue, String(Math.round(rate())));
    K.text(ui.binsValue, String(binCount()));
    K.text(ui.leftValue, a.toFixed(2));
    K.text(ui.rightValue, b.toFixed(2));
    K.text(ui.kValue, String(k));
    K.text(ui.eq, k === 1 ? 'X ~ U(0, 1) · P(a ≤ X ≤ b) = b − a' : 'X = (U₁ + … + U' + subscript(k) + ') / ' + k + ' · Var X = 1/' + (12 * k));
    const m = n ? sum / n : 0;
    K.text(ui.samples, n.toLocaleString('en-US'));
    K.text(ui.mean, m.toFixed(3));
    K.text(ui.variance, (n ? sumSq / n - m * m : 0).toFixed(4));
    K.text(ui.varLabel, 'variance · theory ' + (1 / (12 * k)).toFixed(4));
    // The interval ends are whole hundredths, so they fall exactly on the 400 fine cells.
    let ins = 0;
    for (let i = Math.round(a * FINE); i < Math.round(b * FINE); i++) ins += fine[i];
    K.text(ui.observed, (n ? ins / n : 0).toFixed(3));
    K.text(ui.expected, (cdf(b, k) - cdf(a, k)).toFixed(3));
    K.text(ui.error, landed ? stats.worst.toFixed(1) + 'σ' : '—');
    K.text(ui.ks, n ? stats.ks.toFixed(3) : '—');
  }
  const subscript = k => String(k).replace(/\d/g, d => '₀₁₂₃₄₅₆₇₈₉'[d]);

  const lab = K.create({
    root, prefix: 'ud', canvas,
    frame(dt) {
      // Samples per frame at 60 frames a second, whatever the real frame rate.
      pending += rate() * dt * 60;
      const whole = Math.floor(pending);
      pending -= whole;
      // The history has a ceiling, and an unattended run stops much sooner: at the limit
      // no new samples are drawn, and the lab pauses once the last ones have landed.
      const limit = attended ? MAX_SAMPLES : UNATTENDED;
      if (n < limit) sample(Math.min(whole, limit - n), true);
      advance(dt);
      draw();
      if (n >= limit && !falling.length) lab.pause();
    },
    draw, readouts
  });
  if (!lab) return;

  // Anything the visitor does marks the run as attended, so it may run to the ceiling.
  const visit = () => { attended = true; lab.touched(); };
  if (lab.ui.toggle) lab.ui.toggle.addEventListener('click', () => { attended = true; });
  if (ui.draw) ui.draw.addEventListener('click', () => { visit(); sample(1000, !lab.reduced); if (!lab.running) rebar(); draw(); lab.refresh(); });
  if (ui.reset) ui.reset.addEventListener('click', reset);
  if (ui.reroll) ui.reroll.addEventListener('click', () => { ui.seed.value = K.freshSeed(); reset(); });
  // The samples and the theory always share one k: a new k starts a new run at once,
  // even mid-drag.
  if (ui.k) {
    const kChanged = () => { if (kDraws() !== kActive) reset(); else { visit(); draw(); lab.refresh(); } };
    ui.k.addEventListener('input', kChanged); ui.k.addEventListener('change', kChanged);
  }
  for (const el of [ui.rate, ui.bins, ui.left, ui.right]) if (el) el.addEventListener('input', () => {
    visit();
    if (el === ui.left || el === ui.right) syncInterval();
    draw(); lab.refresh();
  });
  if (ui.seed) {
    ui.seed.addEventListener('change', reset);
    ui.seed.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); reset(); } });
  }
  syncInterval();
  reset(true);
})();
