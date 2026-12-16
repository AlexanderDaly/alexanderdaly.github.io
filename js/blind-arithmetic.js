// Experiment 06: blind arithmetic.
//
// Two numbers are encrypted under a lattice (LWE) key and handed to a "server"
// that adds and multiplies them without ever being able to read them. The
// scheme is real and runs here in full, with BigInt: a BFV-style encryption of
// bytes, homomorphic addition, homomorphic multiplication by tensoring the two
// ciphertexts and relinearising the result back down with a key-switching key.
// Only the sizes are toys (16 dimensions instead of a thousand or more), so it
// is fast to watch and useless for keeping a secret.
//
// What the lab is about is the noise. Every ciphertext carries a small random
// error next to its message. Additions add errors, multiplications multiply
// them, and once the error grows past half a step of the message the answer
// quietly decrypts to the wrong number. The phase word along the bottom shows
// that race bit by bit.
//
// One step is staged: "Bootstrap". Real bootstrapping evaluates the decryption
// circuit homomorphically, under an encryption of the key, which is far too
// heavy for a page. Here the key holder decrypts and re-encrypts with the
// larger noise a real bootstrap leaves behind, and the lab says so.

(() => {
  'use strict';
  const K = window.LabKit;
  const root = document.querySelector('[data-lab="blind"]');
  if (!K || !root || typeof BigInt !== 'function') return;
  const canvas = document.getElementById('blind-canvas');
  const c = canvas && canvas.getContext('2d', { alpha: false });
  if (!c) return;
  const $ = id => document.getElementById(id);
  const ui = {
    add: $('ba-add'), mul: $('ba-mul'), sq: $('ba-square'), boot: $('ba-boot'), reset: $('ba-reset'),
    x: $('ba-x'), xValue: $('ba-x-value'), y: $('ba-y'), yValue: $('ba-y-value'),
    seed: $('ba-seed'), reroll: $('ba-reroll'),
    reads: $('ba-reads'), truth: $('ba-truth'), budget: $('ba-budget'), depth: $('ba-depth'),
    ops: $('ba-ops'), size: $('ba-size')
  };
  const { ink, clamp } = K;
  const RED = '#ff7a5c';
  const AMBER = '#f2c14e';

  // ---------------------------------------------------------------- the scheme
  // Plaintexts are bytes (t = 256). Ciphertexts are n + 1 numbers mod q = 2^48:
  // c = (b, a) with b = <a, s> + Δ·m + e, Δ = q / t. Decryption rounds the phase
  // b − <a, s> to the nearest multiple of Δ, which works while |e| < Δ / 2.
  const N = 16;
  const LOGQ = 48n, Q = 1n << LOGQ, HALF = Q >> 1n;
  const T = 256n, DELTA = Q / T;
  const LOGT = 8, QBITS = 48;
  const BUDGET_TOP = QBITS - LOGT - 1;          // |e| must stay below 2^39
  const LOGW = 8n, WMASK = (1n << LOGW) - 1n, DIGITS = Number(LOGQ / LOGW);
  const SIGMA = 3.2;                            // fresh error, as in the usual parameter sets
  const BOOT_SIGMA = 1400;                      // a bootstrap leaves a larger error than a fresh one
  const BYTES = Math.ceil((N + 1) * QBITS / 8);

  const mod = v => { v %= Q; return v < 0n ? v + Q : v; };
  const centred = v => { v = mod(v); return v > HALF ? v - Q : v; };
  // round(t · v / q), exactly, for any signed v
  const scaleDown = v => {
    const x = v * T;
    const neg = x < 0n;
    const r = ((neg ? -x : x) + HALF) >> LOGQ;
    return neg ? -r : r;
  };
  const bitLength = v => { if (v < 0n) v = -v; return v === 0n ? 0 : v.toString(2).length; };

  let keyRng, encRng, secret, relin, pairs;

  function uniform() {
    // 48 uniform bits from two 24-bit draws
    return (BigInt(Math.floor(encRng() * 16777216)) << 24n) | BigInt(Math.floor(encRng() * 16777216));
  }
  function encryptPhase(target, sigma) {
    const out = new Array(N + 1);
    let b = target + BigInt(Math.round(encRng.gauss() * sigma));
    for (let i = 0; i < N; i++) { const a = uniform(); out[i + 1] = a; b += a * secret[i]; }
    out[0] = mod(b);
    return out;
  }
  const encrypt = (m, sigma) => encryptPhase(DELTA * BigInt(m), sigma || SIGMA);
  function phaseOf(ct) {
    let p = ct[0];
    for (let i = 0; i < N; i++) p -= ct[i + 1] * secret[i];
    return centred(p);
  }
  const decrypt = ct => Number(((mod(phaseOf(ct)) * T + HALF) / Q) % T);
  const noiseOf = (ct, m) => centred(phaseOf(ct) - DELTA * BigInt(m));

  function keygen(seed) {
    keyRng = K.rng('blind/' + seed + '/key');
    encRng = K.rng('blind/' + seed + '/enc');
    secret = Array.from({ length: N }, () => BigInt(keyRng.int(3) - 1));   // ternary key
    pairs = [];
    for (let i = 0; i < N; i++) for (let j = i; j < N; j++) pairs.push([i, j]);
    // Relinearisation key: encryptions, under s, of w^k · s_i · s_j for every pair and digit.
    relin = pairs.map(([i, j]) => {
      const row = [];
      for (let k = 0; k < DIGITS; k++) row.push(encryptPhase((1n << (LOGW * BigInt(k))) * secret[i] * secret[j], SIGMA));
      return row;
    });
  }

  const hAdd = (x, y) => x.map((v, i) => mod(v + y[i]));
  function hMul(x, y) {
    // Tensor the two ciphertexts: the product of their phases is a quadratic form in s.
    const X = x.map(centred), Y = y.map(centred);
    const out = new Array(N + 1);
    out[0] = scaleDown(X[0] * Y[0]);
    for (let i = 0; i < N; i++) out[i + 1] = scaleDown(X[0] * Y[i + 1] + Y[0] * X[i + 1]);
    // Fold every s_i·s_j term back into an ordinary ciphertext with the relinearisation key.
    for (let p = 0; p < pairs.length; p++) {
      const [i, j] = pairs[p];
      const quad = i === j ? X[i + 1] * Y[j + 1] : X[i + 1] * Y[j + 1] + X[j + 1] * Y[i + 1];
      let coef = mod(scaleDown(quad));
      for (let k = 0; k < DIGITS && coef; k++) {
        const digit = coef & WMASK;
        coef >>= LOGW;
        if (!digit) continue;
        const key = relin[p][k];
        for (let z = 0; z <= N; z++) out[z] += digit * key[z];
      }
    }
    return out.map(mod);
  }

  // ---------------------------------------------------------------- lab state
  const num = (el, d) => { const v = parseInt(el && el.value, 10); return Number.isFinite(v) ? v : d; };
  const fmt = v => v.toLocaleString('en-US');

  const S = {
    X: null, Y: null,
    mx: 0, my: 0,                 // what the key holder knows the registers hold
    expr: '', exprDepth: 0,
    depth: 0, ops: 0,
    history: [],                  // { op, budget }
    bootstraps: 0,
    noiseBits: 0, budget: 0, reads: 0, broken: false,
    lastOp: ''
  };

  // Display values ease toward the real ones so the bars climb instead of jumping.
  const view = { noise: 0, flash: 0, scramble: 0, scrambleY: 0, beam: 0, beamOp: '', crack: 0, boot: 0 };
  // Drawing noise only. The autopilot's choices come from pilotRng, which is seeded
  // from the key seed and never touched by drawing, so a shared link replays the same run.
  let fxRng = K.rng('blind/fx');
  let pilotRng = K.rng('blind/blind-2026/pilot');

  function measure() {
    const e = noiseOf(S.X, S.mx);
    S.noiseBits = bitLength(e);
    S.budget = BUDGET_TOP - S.noiseBits;
    S.reads = decrypt(S.X);
    const wasBroken = S.broken;
    S.broken = S.reads !== S.mx;
    if (S.broken && !wasBroken) view.crack = 1;
  }

  function push(op) {
    S.ops++;
    S.lastOp = op;
    S.history.push({ op, budget: S.budget, broken: S.broken });
    if (S.history.length > 40) S.history.shift();
  }

  function freshX(silent) {
    S.mx = clamp(num(ui.x, 42), 0, 255);
    S.X = encrypt(S.mx);
    S.expr = String(S.mx);
    S.exprDepth = 0;
    S.depth = 0;
    S.broken = false;
    measure();
    S.history = [];
    push('enc');
    view.scramble = 1;
    if (!silent) lab && lab.touched();
  }
  function freshY() {
    S.my = clamp(num(ui.y, 7), 0, 255);
    S.Y = encrypt(S.my);
    view.scrambleY = 1;
  }

  function reset(silent) {
    const seed = (ui.seed && ui.seed.value.trim()) || 'blind-2026';
    keygen(seed);
    pilotRng = K.rng('blind/' + seed + '/pilot');
    pilotClock = 0; pilotPlan = null; wreckFor = 0;
    S.ops = 0; S.bootstraps = 0;
    freshY();
    freshX(true);
    S.ops = 1;
    view.noise = S.noiseBits;
    if (!silent && lab) lab.touched();
    paint();
  }

  const wrap = (e, op, d) => (d > 0 ? '(' + e + ')' : e) + op;
  function operate(kind) {
    if (kind === 'add') {
      S.X = hAdd(S.X, S.Y);
      S.mx = (S.mx + S.my) % 256;
      S.expr = wrap(S.expr, ' + ' + S.my, 0);
      S.exprDepth = 0;
      view.beamOp = '+';
    } else if (kind === 'mul') {
      S.X = hMul(S.X, S.Y);
      S.mx = (S.mx * S.my) % 256;
      S.expr = wrap(S.expr, ' × ' + S.my, S.expr.indexOf(' ') >= 0 ? 1 : 0);
      S.depth++;
      view.beamOp = '×';
    } else if (kind === 'sq') {
      S.X = hMul(S.X, S.X);
      S.mx = (S.mx * S.mx) % 256;
      S.expr = (/^\d+$/.test(S.expr) ? S.expr : '(' + S.expr + ')') + '²';
      S.depth++;
      view.beamOp = '²';
    } else if (kind === 'boot') {
      // Staged: the key holder decrypts and re-encrypts with a bootstrap's worth of
      // noise. A corrupted value stays corrupted, as it would through a real bootstrap.
      const v = decrypt(S.X);
      S.mx = S.broken ? S.mx : v;
      S.X = encrypt(v, BOOT_SIGMA);
      S.bootstraps++;
      S.depth = 0;
      view.boot = 1;
      view.beamOp = '';
    }
    if (S.expr.length > 64) S.expr = '…' + S.expr.slice(-63);
    measure();
    push(kind);
    view.scramble = 1;
    view.beam = kind === 'boot' ? 0 : 1;
    view.flash = 1;
    if (lab && lab.reduced) settle();
    paint();
  }

  function settle() {
    view.noise = S.noiseBits;
    view.scramble = view.scrambleY = view.beam = view.flash = view.crack = view.boot = 0;
  }

  // ---------------------------------------------------------------- autopilot
  // Start plays the story on its own: multiply until the budget runs low, then either
  // bootstrap or push on past the wall, show the wreck for a moment, and start over.
  let pilotClock = 0, pilotPlan = null, wreckFor = 0;
  function pilot(dt) {
    pilotClock -= dt;
    if (pilotClock > 0) return;
    if (S.broken) {
      if (wreckFor <= 0) { wreckFor = 1; pilotClock = 2.4; return; }
      wreckFor = 0;
      ui.x.value = String(2 + pilotRng.int(250));
      ui.y.value = String(2 + pilotRng.int(30));
      S.bootstraps = 0;
      syncOutputs();
      freshY();
      freshX(true);
      pilotPlan = null;
      pilotClock = 1.2;
      paint();
      return;
    }
    if (!pilotPlan) pilotPlan = pilotRng() < 0.55 ? 'rescue' : 'crash';
    if (S.budget < 12 && pilotPlan === 'rescue' && S.bootstraps < 2) { operate('boot'); pilotPlan = pilotRng() < 0.5 ? 'rescue' : 'crash'; pilotClock = 1.6; return; }
    const r = pilotRng();
    operate(r < 0.22 ? 'add' : r < 0.78 ? 'mul' : 'sq');
    pilotClock = 1.25;
  }

  // ---------------------------------------------------------------- drawing
  let W = 0, H = 0, DPR = 1;
  const mono = (px, w) => ink.mono(px, w);
  const serif = px => 'italic 400 ' + px + 'px "Instrument Serif", Georgia, serif';
  const sans = (px, w) => (w || 500) + ' ' + px + 'px Inter, system-ui, sans-serif';

  function hexOf(v, scramble) {
    let s = v.toString(16).padStart(12, '0');
    if (scramble > 0.02) {
      const chars = '0123456789abcdef';
      let out = '';
      for (let i = 0; i < 12; i++) out += fxRng() < scramble ? chars[(fxRng() * 16) | 0] : s[i];
      s = out;
    }
    return s;
  }

  function layout() {
    const narrow = W < 680;
    const pad = narrow ? 16 : 28;
    const top = narrow ? 40 : 46;
    if (narrow) {
      // Stacked for phones: the equation overlay sits along the bottom edge there.
      const bitsH = 98;
      const bitsY = H - bitsH - 58;
      const keyH = 112;
      return { narrow, pad, key: { x: pad, y: top, w: W - pad * 2, h: keyH },
        wall: { x: pad, y: top + keyH + 10, w: W - pad * 2, h: bitsY - top - keyH - 22 },
        bits: { x: pad, y: bitsY, w: W - pad * 2, h: bitsH } };
    }
    const bitsH = 150;
    const bitsY = H - bitsH - 18;
    const split = Math.round(W * 0.4);
    return { narrow, pad, key: { x: pad, y: top, w: split - pad * 1.5, h: bitsY - top - 20 },
      wall: { x: split + pad * 0.5, y: top, w: W - split - pad * 1.5, h: bitsY - top - 20 },
      bits: { x: pad, y: bitsY, w: W - pad * 2, h: bitsH } };
  }

  function panelLabel(x, y, a, b) {
    ink.label(c, a, x, y, { color: ink.ink, size: 10.5, weight: 600 });
    if (b) {
      c.save(); c.font = ink.mono(10.5, 600); if ('letterSpacing' in c) c.letterSpacing = '0.9px';
      const w = c.measureText(a.toUpperCase()).width; c.restore();
      ink.label(c, b, x + w + 12, y, { color: ink.ink4, size: 10.5 });
    }
  }

  function drawKeyHolder(r) {
    const { x, y, w } = r;
    panelLabel(x, y + 10, 'Key holder', 'sees plaintext');
    c.strokeStyle = ink.line; c.lineWidth = 1;
    c.beginPath(); c.moveTo(x, y + 20.5); c.lineTo(x + w, y + 20.5); c.stroke();

    let big = W < 680 ? clamp(r.h * 0.46, 40, 60) : clamp(Math.min(w * 0.36, r.h * 0.34), 44, 132);
    // shrink until the number and its two words fit beside each other
    for (let guard = 0; guard < 30 && big > 34; guard++) {
      c.font = sans(big, 560);
      if ('letterSpacing' in c) c.letterSpacing = (-big * 0.05) + 'px';
      const nw = c.measureText(String(S.reads)).width;
      if ('letterSpacing' in c) c.letterSpacing = '0px';
      c.font = serif(big * 0.42);
      if (nw + 14 + c.measureText('decrypts').width <= w) break;
      big -= 4;
    }
    const bigY = y + 26 + big * 0.92;
    // the decrypted value; on a wreck it jitters and shows red
    const jitter = S.broken && !(lab && lab.reduced) ? (fxRng() - 0.5) * 10 * view.crack : 0;
    c.font = sans(big, 560);
    if ('letterSpacing' in c) c.letterSpacing = (-big * 0.05) + 'px';
    c.fillStyle = S.broken ? RED : ink.lime;
    c.textBaseline = 'alphabetic';
    c.textAlign = 'left';
    c.fillText(String(S.reads), x - 2 + jitter, bigY);
    const bw = c.measureText(String(S.reads)).width;
    if ('letterSpacing' in c) c.letterSpacing = '0px';
    c.font = serif(big * 0.42);
    c.fillStyle = ink.ink3;
    c.fillText(S.broken ? 'reads' : 'decrypts', x + bw + 14, bigY - big * 0.42);
    c.fillText(S.broken ? 'garbage.' : 'correctly.', x + bw + 14, bigY - 2);

    const lstep = W < 680 ? 15 : 18;
    let ly = bigY + (r.h > 300 ? 30 : 20);
    let shown = 'X = ' + S.expr;
    c.save(); c.font = ink.mono(11); if ('letterSpacing' in c) c.letterSpacing = '0.2px';
    if (c.measureText(shown).width > w) {
      let tail = S.expr;
      while (tail.length > 4 && c.measureText('X = …' + tail).width > w) tail = tail.slice(1);
      shown = 'X = …' + tail;
    }
    c.restore();
    ink.label(c, shown, x, ly, { color: ink.ink, size: 11, raw: true, spacing: 0.2 });
    ly += 18;
    ink.label(c, 'should be ' + S.mx + (S.broken ? ' · off by ' + (((S.reads - S.mx) % 256 + 256) % 256) + ' mod 256' : ''), x, ly, { color: S.broken ? RED : ink.ink4, size: 10.5 });
    if (W >= 680) {
      ly += lstep;
      ink.label(c, 'Y = ' + S.my + ' · fresh', x, ly, { color: ink.ink4, size: 10.5 });
    }

    // budget gauge as a ring when there is room
    const room = r.y + r.h - ly - 22;
    if (room > 90 && !layoutCache.narrow) {
      const rad = Math.min(room / 2 - 8, w * 0.22, 80);
      const cx = x + rad + 4, cy = ly + 22 + rad;
      const frac = clamp((BUDGET_TOP - view.noise) / BUDGET_TOP, 0, 1);
      c.lineWidth = 6;
      c.strokeStyle = ink.line;
      c.beginPath(); c.arc(cx, cy, rad, 0, Math.PI * 2); c.stroke();
      c.strokeStyle = frac > 0.3 ? ink.lime : frac > 0 ? AMBER : RED;
      c.beginPath(); c.arc(cx, cy, rad, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * frac); c.stroke();
      c.font = sans(Math.round(rad * 0.62), 560);
      c.fillStyle = ink.ink;
      c.textAlign = 'center';
      c.fillText(String(Math.max(0, Math.round(BUDGET_TOP - view.noise))), cx, cy + rad * 0.16);
      c.textAlign = 'left';
      ink.label(c, 'bits of budget', cx, cy + rad * 0.5, { align: 'center', size: 9.5 });
      // spend history beside it
      drawHistory(cx + rad + 26, cy - rad, x + w - (cx + rad + 26), rad * 2);
    }
  }

  function drawHistory(x, y, w, h) {
    if (w < 80) return;
    ink.label(c, 'Budget after each step', x, y + 8, { size: 9.5, color: ink.ink4 });
    const top = y + 22, bot = y + h;
    const hs = S.history;
    const n = Math.max(8, hs.length);
    const step = w / n;
    c.strokeStyle = ink.line;
    c.lineWidth = 1;
    c.setLineDash([3, 4]);
    c.beginPath(); c.moveTo(x, bot + 0.5); c.lineTo(x + w, bot + 0.5); c.stroke();
    c.setLineDash([]);
    for (let i = 0; i < hs.length; i++) {
      const b = Math.max(0, hs[i].budget);
      const bh = (bot - top) * b / BUDGET_TOP;
      const bx = x + i * step;
      c.fillStyle = hs[i].broken ? RED : hs[i].op === 'boot' ? ink.mint : b < 10 ? AMBER : ink.lime;
      c.globalAlpha = i === hs.length - 1 ? 1 : 0.55;
      c.fillRect(bx + 1, bot - Math.max(2, bh), Math.max(2, step - 3), Math.max(2, bh));
      c.globalAlpha = 1;
      const glyph = { enc: '•', add: '+', mul: '×', sq: '²', boot: '↻' }[hs[i].op] || '';
      if (step > 11) ink.label(c, glyph, bx + step / 2 - 1, bot + 13, { align: 'center', size: 10, raw: true, color: ink.ink3 });
    }
  }

  function drawWall(r) {
    const { x, y, w, h } = r;
    panelLabel(x, y + 10, 'Server', 'holds ciphertext only');
    c.strokeStyle = ink.line; c.lineWidth = 1;
    c.beginPath(); c.moveTo(x, y + 20.5); c.lineTo(x + w, y + 20.5); c.stroke();
    const note = (N + 1) + ' words mod 2^48 · ' + BYTES + ' bytes to carry one';
    c.save(); c.font = ink.mono(9.5); if ('letterSpacing' in c) c.letterSpacing = '0.9px';
    const noteW = c.measureText(note.toUpperCase()).width; c.restore();
    if (w - noteW > 290) ink.label(c, note, x + w, y + 10, { align: 'right', size: 9.5, color: ink.ink4 });

    // X as a wall of hex: b first, then the sixteen a's
    const rowsAvail = h - (layoutCache.narrow ? 40 : 70);
    const cols = layoutCache.narrow ? 3 : (w > 560 ? 3 : 2);
    const rows = Math.ceil((N + 1) / cols);
    const lh = clamp(Math.floor(rowsAvail / (rows + 1.6)), 12, 36);
    const fs = clamp(Math.floor(Math.min(lh * 0.62, (w / cols - 16) / 10.5)), 8, 18);
    const colW = w / cols;
    const t0 = y + (layoutCache.narrow ? 28 : 38);
    for (let i = 0; i <= N; i++) {
      const col = i % cols, row = Math.floor(i / cols);
      const cx = x + col * colW, cy = t0 + row * lh + lh * 0.7;
      const local = clamp(view.scramble * 1.6 - (i / (N + 1)) * 0.6, 0, 1);
      const s = hexOf(S.X[i], local, i);
      ink.label(c, i === 0 ? 'b' : 'a' + (i < 10 ? '0' : '') + i, cx, cy, { size: Math.max(8, fs - 4), color: ink.ink4, raw: true, spacing: 0 });
      c.font = mono(fs, 400);
      if ('letterSpacing' in c) c.letterSpacing = '0.5px';
      const hot = local > 0.05;
      c.fillStyle = hot ? ink.lime2 : i === 0 ? ink.ink : ink.ink3;
      c.globalAlpha = hot ? 1 : 0.9;
      c.fillText(s, cx + Math.max(18, fs * 2.4), cy);
      c.globalAlpha = 1;
    }
    if ('letterSpacing' in c) c.letterSpacing = '0px';

    // Y, compressed to one line, with the beam that carries it into X
    const yy = t0 + rows * lh + lh * 0.9;
    const yline = 'Y  ' + hexOf(S.Y[0], view.scrambleY, 99) + ' ' + hexOf(S.Y[1], view.scrambleY, 98) + ' … ' + hexOf(S.Y[N], view.scrambleY, 97);
    ink.label(c, yline, x, Math.min(yy, y + h - 8), { size: Math.max(9, fs - 3), color: ink.ink4, raw: true, spacing: 0.3 });
    if (view.beam > 0.01 && !(lab && lab.reduced)) {
      const p = 1 - view.beam;
      c.save();
      c.globalAlpha = Math.sin(p * Math.PI);
      c.fillStyle = ink.lime;
      c.font = sans(clamp(fs * 3.2, 28, 64), 600);
      c.textAlign = 'center';
      c.fillText(view.beamOp, x + w * (0.25 + 0.5 * p), Math.min(yy, y + h - 8) - (Math.min(yy, y + h - 8) - t0) * p);
      c.restore();
    }
    if (view.boot > 0.01) {
      c.save();
      c.globalAlpha = view.boot * 0.8;
      c.strokeStyle = ink.mint;
      c.lineWidth = 2;
      const pr = 1 - view.boot;
      c.strokeRect(x - 6 - pr * 12, y + 26 - pr * 12, w + 12 + pr * 24, h - 26 + pr * 24);
      c.restore();
      ink.label(c, 'bootstrapped · modelled, see notes', x + w, y + h + 2, { align: 'right', size: 9.5, color: ink.mint });
    }
  }

  function drawBits(r) {
    const { x, y, w, h } = r;
    panelLabel(x, y + 10, 'Phase word', W < 680 ? 'only the key sees it' : 'b − ⟨a, s⟩, the 48 bits only the key can see');
    const gap = W < 680 ? 1 : 2;
    const cell = (w - gap * (QBITS - 1)) / QBITS;
    const cy = y + 26, ch = clamp(h - 70, 22, 56);
    const shownNoise = view.noise;
    const top = Math.ceil(shownNoise);
    // bits 47..0 left to right
    for (let k = 0; k < QBITS; k++) {
      const bit = QBITS - 1 - k;
      const cx = x + k * (cell + gap);
      let fill = ink.bg, alpha = 1;
      if (bit >= QBITS - LOGT) {
        const mbit = (S.reads >> (bit - (QBITS - LOGT))) & 1;
        fill = S.broken ? RED : mbit ? ink.lime : '#3a4a1c';
        if (S.broken && view.crack > 0.01 && fxRng() < 0.25) alpha = 0.4;
      } else if (bit < shownNoise) {
        const heat = bit / Math.max(1, BUDGET_TOP);
        fill = bit >= BUDGET_TOP - 6 ? RED : bit >= BUDGET_TOP - 14 ? AMBER : ink.mint;
        alpha = (lab && lab.reduced) ? 0.75 : 0.45 + 0.55 * fxRng() * (0.5 + heat);
        if (bit === top - 1) alpha = 1;
      } else {
        fill = '#1d2219';
      }
      c.globalAlpha = alpha;
      c.fillStyle = fill;
      c.fillRect(cx, cy, cell, ch);
      c.globalAlpha = 1;
    }
    // the threshold: noise must stay below bit 39
    const tx = x + (QBITS - 1 - BUDGET_TOP) * (cell + gap) - gap / 2 - 0.5;
    c.strokeStyle = RED;
    c.lineWidth = 1;
    c.setLineDash([3, 3]);
    c.beginPath(); c.moveTo(tx, cy - 8); c.lineTo(tx, cy + ch + 8); c.stroke();
    c.setLineDash([]);

    // brackets under the word
    const by = cy + ch + 18;
    const span = (from, to, label, color, align) => {
      const a = x + (QBITS - 1 - from) * (cell + gap), b = x + (QBITS - 1 - to) * (cell + gap) + cell;
      if (b - a < 4) return;
      c.strokeStyle = color; c.lineWidth = 1;
      c.beginPath(); c.moveTo(a + 0.5, by - 6); c.lineTo(a + 0.5, by - 2); c.lineTo(b - 0.5, by - 2); c.lineTo(b - 0.5, by - 6); c.stroke();
      ink.label(c, label, align === 'right' ? b : align === 'center' ? (a + b) / 2 : a, by + 12, { color, size: 9.5, align: align || 'left' });
    };
    span(QBITS - 1, QBITS - LOGT, W < 680 ? 'message' : 'message · ' + S.reads, S.broken ? RED : ink.lime);
    const budgetBits = Math.max(0, BUDGET_TOP - top);
    if (budgetBits > 0) span(BUDGET_TOP - 1, top, budgetBits + (W < 680 ? ' bits left' : ' bits of budget'), ink.ink3, 'center');
    if (top > 0) span(Math.min(top - 1, QBITS - LOGT - 1), 0, 'noise · ' + top + ' bits', top >= BUDGET_TOP ? RED : top > BUDGET_TOP - 14 ? AMBER : ink.mint, 'right');

    if (S.broken) {
      const a = Math.max(0.65, view.crack);
      c.save();
      c.globalAlpha = a;
      c.fillStyle = RED;
      c.font = mono(W < 680 ? 10 : 11, 600);
      if ('letterSpacing' in c) c.letterSpacing = '1px';
      c.textAlign = 'left';
      c.fillText(W < 680 ? 'NOISE HIT THE MESSAGE · WRONG ANSWER' : 'NOISE REACHED THE MESSAGE · DECRYPTION IS NOW WRONG', x, y + h - 2);
      c.restore();
    } else {
      ink.label(c, W < 680 ? 'noise must stay right of the red line' : 'decryption rounds to the nearest message, which works while the noise stays right of the red line', x, y + h - 2, { size: 9.5, color: ink.ink4 });
    }
  }

  let layoutCache = { narrow: false };
  function paint() {
    if (!W) return;
    c.setTransform(DPR, 0, 0, DPR, 0, 0);
    c.fillStyle = ink.bg;
    c.fillRect(0, 0, W, H);
    // faint lattice behind everything: the "L" in LWE
    c.fillStyle = 'rgba(210,247,104,0.05)';
    const g = 28;
    for (let gx = g / 2; gx < W; gx += g) for (let gy = g / 2; gy < H; gy += g) c.fillRect(gx, gy, 1, 1);
    if (view.crack > 0.01 && !(lab && lab.reduced)) {
      c.fillStyle = 'rgba(255,122,92,' + (0.12 * view.crack) + ')';
      c.fillRect(0, 0, W, H);
    }
    const L = layout();
    layoutCache = L;
    drawKeyHolder(L.key);
    drawWall(L.wall);
    if (!L.narrow) {
      c.strokeStyle = ink.line; c.lineWidth = 1;
      c.beginPath(); c.moveTo(L.wall.x - L.pad * 0.5 + 0.5, L.key.y); c.lineTo(L.wall.x - L.pad * 0.5 + 0.5, L.key.y + L.key.h); c.stroke();
    }
    drawBits(L.bits);
  }

  // Animations run on their own short loop, so a button press animates even while the
  // autopilot is paused. The loop stops as soon as everything has settled.
  let animRaf = 0, animLast = 0;
  function animating() {
    return Math.abs(view.noise - S.noiseBits) > 0.02 || view.scramble > 0.01 || view.scrambleY > 0.01 ||
      view.beam > 0.01 || view.flash > 0.01 || view.crack > 0.01 || view.boot > 0.01;
  }
  function advance(dt) {
    const k = 1 - Math.exp(-dt * 5);
    view.noise += (S.noiseBits - view.noise) * k;
    view.scramble = Math.max(0, view.scramble - dt * 1.8);
    view.scrambleY = Math.max(0, view.scrambleY - dt * 1.8);
    view.beam = Math.max(0, view.beam - dt * 1.7);
    view.flash = Math.max(0, view.flash - dt * 2);
    view.crack = Math.max(0, view.crack - dt * 0.9);
    view.boot = Math.max(0, view.boot - dt * 1.1);
  }
  function animTick(now) {
    animRaf = 0;
    // Hidden mid-animation: finish it now, so the lab is not frozen half way when it returns.
    if (!lab || !lab.visible) { settle(); paint(); return; }
    if (lab.running) return;            // the lab's own loop is drawing
    const dt = animLast ? Math.min(0.05, (now - animLast) / 1000) : 1 / 60;
    animLast = now;
    advance(dt);
    paint();
    if (animating() && !lab.reduced) animRaf = requestAnimationFrame(animTick);
  }
  function kick() {
    if (lab && lab.reduced) { settle(); paint(); lab.refresh(); return; }
    if (!animRaf) { animLast = 0; animRaf = requestAnimationFrame(animTick); }
    if (lab) lab.refresh();
  }

  // ---------------------------------------------------------------- wiring
  function syncOutputs() {
    K.text(ui.xValue, String(clamp(num(ui.x, 42), 0, 255)));
    K.text(ui.yValue, String(clamp(num(ui.y, 7), 0, 255)));
  }

  let lab = null;
  lab = K.create({
    root, prefix: 'ba', canvas,
    startLabel: 'Autopilot', runningLabel: 'Autopilot', idleLabel: 'Waiting for you',
    autoplay: false,
    resize(w, h, dpr) { W = w; H = h; DPR = dpr; },
    frame(dt) {
      pilot(dt);
      if (lab.reduced) settle(); else advance(dt);
      paint();
    },
    draw() { if (lab && lab.reduced) settle(); paint(); },
    readouts() {
      K.text(ui.reads, String(S.reads));
      K.text(ui.truth, String(S.mx));
      K.text(ui.budget, S.budget > 0 ? S.budget + ' bits' : 'spent');
      K.text(ui.depth, String(S.depth));
      K.text(ui.ops, fmt(S.ops));
      K.text(ui.size, BYTES + ' B');
      if (ui.reads) ui.reads.style.color = S.broken ? RED : '';
      if (ui.budget) ui.budget.style.color = S.budget > 0 ? '' : RED;
    }
  });

  root._labCapture = () => { settle(); paint(); return canvas; };

  const act = kind => () => { lab.touched(); if (lab.running) lab.pause(); operate(kind); kick(); };
  ui.add && ui.add.addEventListener('click', act('add'));
  ui.mul && ui.mul.addEventListener('click', act('mul'));
  ui.sq && ui.sq.addEventListener('click', act('sq'));
  ui.boot && ui.boot.addEventListener('click', act('boot'));
  ui.reset && ui.reset.addEventListener('click', () => { lab.touched(); reset(); kick(); });
  ui.x && ui.x.addEventListener('input', () => { syncOutputs(); freshX(); paint(); kick(); });
  ui.y && ui.y.addEventListener('input', () => { syncOutputs(); freshY(); paint(); kick(); });
  ui.seed && ui.seed.addEventListener('change', () => { reset(); kick(); });
  ui.reroll && ui.reroll.addEventListener('click', () => { ui.seed.value = K.freshSeed(); reset(); kick(); });

  syncOutputs();
  reset(true);
  settle();          // the first view shows the real ciphertext, not a scramble in progress
  paint();
  lab.refresh();

  // A small hook for tests and the curious: the scheme itself, nothing hidden.
  window.BlindArithmetic = {
    params: { n: N, q: '2^48', t: 256, sigma: SIGMA },
    encrypt: m => encrypt(m), decrypt, add: hAdd, multiply: hMul,
    noiseBits: (ct, m) => bitLength(noiseOf(ct, m)),
    state: () => ({ value: S.mx, reads: S.reads, budget: S.budget, depth: S.depth, broken: S.broken })
  };
})();
