/* The 404 page: a lost random walker on a lattice.
   Left alone it wanders with equal odds in four directions. A pointer (or the
   arrow keys) tilts those odds, so you can lead it back to the ring marked
   home. Each visit starts from a spot chosen by the universe seed. */
(() => {
  'use strict';

  const canvas = document.getElementById('lost-canvas');
  if (!canvas) return;
  const FN = window.FN || {};
  const ctx = canvas.getContext('2d');
  const el = id => document.getElementById(id);
  const out = { steps: el('lost-steps'), dist: el('lost-dist'), best: el('lost-best'), msg: el('lost-msg') };
  const LIME = '210,247,104', INK = '241,242,233', DIM = '127,136,118';
  const STEP_MS = 46, BIAS = 0.45, TRAIL = 1100;
  const STILL_NOTE = 'Motion is reduced. Tap, click or press an arrow key to take a step.';
  const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];

  let w = 1, h = 1, cell = 14, cols = 1, rows = 1, dots = null;
  let home = { x: 0, y: 0 }, walker = { x: 0, y: 0 };
  let trail = [], steps = 0, round = 0, won = 0, burst = 0;
  let pointer = null, keys = new Set(), rand = Math.random;
  // True while the reduced-motion picture is being drawn: those steps are not the visitor's.
  let preview = false;
  let raf = 0, last = 0, bank = 0, visible = true;

  const store = {
    get() { try { return parseInt(sessionStorage.getItem('fn-lost-best'), 10) || 0; } catch (e) { return 0; } },
    set(value) { try { sessionStorage.setItem('fn-lost-best', String(value)); } catch (e) { /* private mode */ } }
  };
  let best = store.get();

  function resize() {
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    w = Math.max(1, rect.width); h = Math.max(1, rect.height);
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    cell = Math.max(10, Math.min(18, Math.round(Math.min(w, h) / 46)));
    cols = Math.floor(w / cell); rows = Math.floor(h / cell);
    // The dotted lattice is drawn once and reused every frame.
    dots = document.createElement('canvas');
    dots.width = canvas.width; dots.height = canvas.height;
    const d = dots.getContext('2d');
    d.setTransform(dpr, 0, 0, dpr, 0, 0);
    d.fillStyle = 'rgba(' + DIM + ',.32)';
    for (let y = 1; y < rows; y++) for (let x = 1; x < cols; x++) d.fillRect(x * cell - 0.5, y * cell - 0.5, 1, 1);
    place(false);
  }

  // Home sits in open space away from the text; the walker starts far from it.
  function place(fresh) {
    const narrow = w < 700;
    home = { x: Math.round(cols * (narrow ? 0.5 : 0.7)), y: Math.round(rows * (narrow ? 0.26 : 0.4)) };
    if (!fresh && trail.length) {
      walker.x = Math.max(1, Math.min(cols - 1, walker.x));
      walker.y = Math.max(1, Math.min(rows - 1, walker.y));
      trail = trail.filter(p => p[0] < cols && p[1] < rows);
      report();   // home may have moved, so the distance has too
      return;
    }
    rand = FN.rng ? FN.rng('lost/' + round) : Math.random;
    const need = Math.min(cols, rows) * 0.62;
    let x = 1, y = 1;
    for (let i = 0; i < 60; i++) {
      x = 2 + Math.floor(rand() * (cols - 3));
      y = 2 + Math.floor(rand() * (rows - 3));
      if (Math.abs(x - home.x) + Math.abs(y - home.y) >= need) break;
    }
    walker = { x, y };
    trail = [[x, y]];
    steps = 0; won = 0; burst = 0;
    report();
    if (out.msg) out.msg.textContent = FN.reduced ? STILL_NOTE : 'Walker is lost';
  }

  const distance = () => Math.abs(walker.x - home.x) + Math.abs(walker.y - home.y);

  function report() {
    if (out.steps) out.steps.textContent = steps.toLocaleString('en-US');
    if (out.dist) out.dist.textContent = distance();
    if (out.best) out.best.textContent = best ? best.toLocaleString('en-US') + ' steps' : 'none yet';
  }

  // Unit vector the walker is being nudged along, or null when left alone.
  function nudge() {
    let kx = 0, ky = 0;
    if (keys.has('ArrowLeft') || keys.has('a')) kx -= 1;
    if (keys.has('ArrowRight') || keys.has('d')) kx += 1;
    if (keys.has('ArrowUp') || keys.has('w')) ky -= 1;
    if (keys.has('ArrowDown') || keys.has('s')) ky += 1;
    if (kx || ky) { const m = Math.hypot(kx, ky); return [kx / m, ky / m]; }
    if (!pointer) return null;
    const dx = pointer.x - walker.x * cell, dy = pointer.y - walker.y * cell, m = Math.hypot(dx, dy);
    return m < cell ? null : [dx / m, dy / m];
  }

  function step() {
    if (won) return;
    const push = nudge();
    const weights = DIRS.map(dir => push ? Math.max(0.04, 1 + BIAS * 2 * (dir[0] * push[0] + dir[1] * push[1])) : 1);
    let pick = rand() * weights.reduce((a, b) => a + b, 0), index = 0;
    while (index < 3 && (pick -= weights[index]) > 0) index++;
    const nx = walker.x + DIRS[index][0], ny = walker.y + DIRS[index][1];
    if (nx < 1 || ny < 1 || nx > cols - 1 || ny > rows - 1) return;
    // The preview never walks home: finding it is the visitor's job, and so is the score.
    if (preview && Math.abs(nx - home.x) + Math.abs(ny - home.y) <= 1) return;
    walker.x = nx; walker.y = ny;
    trail.push([nx, ny]);
    if (trail.length > TRAIL) trail.shift();
    steps++;
    if (distance() <= 1) {
      won = performance.now(); burst = FN.reduced ? 0 : 1;   // no spreading ring when motion is reduced
      if (!best || steps < best) { best = steps; store.set(best); }
      if (out.msg) out.msg.textContent = 'Home in ' + steps.toLocaleString('en-US') + ' steps. Losing it again…';
      if (FN.status) FN.status('404 / walker found its way home in ' + steps + ' steps');
    }
    report();
  }

  function draw(now) {
    ctx.clearRect(0, 0, w, h);
    if (dots) ctx.drawImage(dots, 0, 0, w, h);

    // Home ring. It breathes while the page is in motion and holds still otherwise.
    const hx = home.x * cell, hy = home.y * cell, pulse = FN.reduced ? 0.5 : 0.5 + 0.5 * Math.sin(now / 520);
    ctx.lineWidth = 1.2;
    for (let i = 0; i < 3; i++) {
      ctx.strokeStyle = 'rgba(' + LIME + ',' + (0.75 - i * 0.24) + ')';
      ctx.beginPath(); ctx.arc(hx, hy, cell * (1.1 + i * 1.15 + pulse * 0.5), 0, Math.PI * 2); ctx.stroke();
    }
    ctx.fillStyle = 'rgba(' + LIME + ',1)';
    ctx.fillRect(hx - 2, hy - 2, 4, 4);
    ctx.font = '500 10px "JetBrains Mono", ui-monospace, monospace';
    ctx.fillText('HOME  0,0', hx + cell * 4, hy + 3);

    if (burst > 0) {
      ctx.strokeStyle = 'rgba(' + LIME + ',' + burst + ')';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(hx, hy, cell * (2 + (1 - burst) * 26), 0, Math.PI * 2); ctx.stroke();
      burst = Math.max(0, burst - 0.018);
    }
    // With reduced motion a win is marked by a ring that simply stays where it is.
    if (won && FN.reduced) {
      ctx.strokeStyle = 'rgba(' + LIME + ',.95)';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(hx, hy, cell * 4.8, 0, Math.PI * 2); ctx.stroke();
    }

    // Trail: older steps fade out.
    ctx.lineWidth = 1.4; ctx.lineJoin = 'round';
    const n = trail.length, chunk = 24;
    for (let i = 0; i < n - 1; i += chunk) {
      ctx.strokeStyle = 'rgba(' + LIME + ',' + (0.06 + 0.7 * Math.pow((i + chunk) / n, 2.2)) + ')';
      ctx.beginPath();
      ctx.moveTo(trail[i][0] * cell, trail[i][1] * cell);
      for (let j = i + 1; j <= Math.min(n - 1, i + chunk); j++) ctx.lineTo(trail[j][0] * cell, trail[j][1] * cell);
      ctx.stroke();
    }

    // The nudge, drawn as a faint tether to the pointer.
    const wx = walker.x * cell, wy = walker.y * cell;
    if (pointer && !won && !keys.size) {
      ctx.setLineDash([2, 6]);
      ctx.strokeStyle = 'rgba(' + INK + ',.3)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(wx, wy); ctx.lineTo(pointer.x, pointer.y); ctx.stroke();
      ctx.setLineDash([]);
    }

    // Walker.
    ctx.shadowColor = 'rgba(' + LIME + ',.9)'; ctx.shadowBlur = 16;
    ctx.fillStyle = 'rgba(' + INK + ',1)';
    ctx.fillRect(wx - 3.5, wy - 3.5, 7, 7);
    ctx.shadowBlur = 0;
    ctx.fillStyle = 'rgba(' + INK + ',.75)';
    ctx.fillText((walker.x - home.x) + ',' + (home.y - walker.y), wx + 10, wy - 9);
  }

  function frame(now) {
    raf = 0;
    if (!visible) return;
    const dt = Math.min(120, now - last);
    last = now;
    if (!FN.reduced) {
      bank += dt;
      while (bank >= STEP_MS) { bank -= STEP_MS; step(); }
    }
    if (won && now - won > 2600) { round++; place(true); }
    draw(now);
    if (!FN.reduced || won || burst > 0) kick();
  }
  function kick() { if (!raf) raf = requestAnimationFrame(frame); }

  canvas.addEventListener('pointermove', event => {
    const rect = canvas.getBoundingClientRect();
    pointer = { x: event.clientX - rect.left, y: event.clientY - rect.top };
  });
  canvas.addEventListener('pointerdown', event => {
    const rect = canvas.getBoundingClientRect();
    pointer = { x: event.clientX - rect.left, y: event.clientY - rect.top };
  });
  canvas.addEventListener('pointerleave', () => { pointer = null; });
  canvas.addEventListener('pointercancel', () => { pointer = null; });
  // With reduced motion nothing steps on its own, so a tap or a click asks for one step,
  // nudged toward where it landed. (A click, not a press: a drag that scrolls the page
  // never becomes one.)
  canvas.addEventListener('click', event => {
    if (!FN.reduced) return;
    const rect = canvas.getBoundingClientRect();
    pointer = { x: event.clientX - rect.left, y: event.clientY - rect.top };
    step(); kick();
  });

  const MOVE = /^(ArrowLeft|ArrowRight|ArrowUp|ArrowDown|w|a|s|d)$/;
  // The steering keys belong to the walker only while it is on screen and focus is not
  // on a link, button or field somewhere else. Otherwise the arrows keep scrolling the page.
  const CONTROL = 'a[href], button, input, textarea, select, summary, [contenteditable], [tabindex]:not([tabindex="-1"])';
  const busyElsewhere = target => !!(target && target !== canvas && target.closest && target.closest(CONTROL));
  addEventListener('keydown', event => {
    if (!visible || busyElsewhere(event.target) || event.metaKey || event.ctrlKey || event.altKey || !MOVE.test(event.key)) return;
    if (event.key.startsWith('Arrow')) event.preventDefault();
    keys.add(event.key);
    // With reduced motion the walker only moves when asked to. Each keydown is one step, and
    // a held key repeats at the keyboard's own rate, the way a held arrow scrolls a page: a
    // step is still a weighted coin toss, so one step per press would make the walk home a
    // hundred presses long.
    if (FN.reduced) { step(); kick(); }
  });
  addEventListener('keyup', event => keys.delete(event.key));
  addEventListener('blur', () => keys.clear());

  if ('IntersectionObserver' in window) {
    new IntersectionObserver(entries => {
      visible = entries[0].isIntersecting;
      if (visible) { last = performance.now(); kick(); }
    }).observe(canvas);
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { last = performance.now(); bank = 0; kick(); } });
  if (FN.on) FN.on('seed', () => { round = 0; place(true); kick(); });
  // Reduced motion switched on or off mid-visit: the walker rests or sets off again.
  if (FN.on) FN.on('motion', reduced => {
    if (reduced) burst = 0;   // a ring that is already spreading stops with everything else
    if (out.msg && !won) out.msg.textContent = reduced ? STILL_NOTE : 'Walker is lost';
    last = performance.now(); bank = 0;
    kick();
  });
  addEventListener('resize', () => { resize(); kick(); });

  resize();
  if (FN.reduced) {
    // A still picture of a walk already in progress, so the page is not empty.
    preview = true;
    for (let i = 0; i < 260; i++) step();
    preview = false;
    steps = 0; report();
    if (out.msg) out.msg.textContent = STILL_NOTE;
  }
  last = performance.now();
  kick();
})();
