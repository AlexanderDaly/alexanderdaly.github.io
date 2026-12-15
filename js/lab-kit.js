// The laboratory's shared runtime.
//
// Every experiment on the experiments page is the same instrument underneath: a
// canvas that has to be sized for the screen, a loop that should only run while
// someone can see it, a Start/Pause button, a status light, readouts that a
// screen reader hears only when the visitor changed something, a full screen
// button and respect for reduced motion. LabKit owns all of that, so each lab
// file is only its simulation and its drawing.
//
//   const lab = LabKit.create({
//     root: document.querySelector('[data-lab="uniform"]'),
//     prefix: 'ud',               // ids: ud-toggle, ud-status, ud-step ...
//     resize(w, h, dpr) {},       // the canvas backing store is already sized
//     frame(dt, t) {},            // advance and draw one frame while running
//     draw() {},                  // draw the current state without advancing
//     readouts() {},              // write the stats (use lab.text(el, value))
//   });

(() => {
  'use strict';

  const motionQuery = window.matchMedia ? matchMedia('(prefers-reduced-motion: reduce)') : null;
  const reducedNow = () => (window.FN ? window.FN.reduced : !!(motionQuery && motionQuery.matches));

  function hash(str) {
    let h = 1779033703 ^ str.length;
    for (let i = 0; i < str.length; i++) {
      h = Math.imul(h ^ str.charCodeAt(i), 3432918353);
      h = (h << 13) | (h >>> 19);
    }
    h = Math.imul(h ^ (h >>> 16), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return (h ^ (h >>> 16)) >>> 0;
  }

  // A small, fast seeded generator (sfc32), with the helpers the labs keep needing.
  function rng(text) {
    let a = hash('a/' + text), b = hash('b/' + text), c = hash('c/' + text), d = hash('d/' + text) | 1;
    const next = () => {
      a >>>= 0; b >>>= 0; c >>>= 0; d >>>= 0;
      let t = (a + b) | 0;
      a = b ^ (b >>> 9);
      b = (c + (c << 3)) | 0;
      c = (c << 21) | (c >>> 11);
      d = (d + 1) | 0;
      t = (t + d) | 0;
      c = (c + t) | 0;
      return (t >>> 0) / 4294967296;
    };
    for (let i = 0; i < 12; i++) next();
    let spare = null;
    next.int = n => Math.floor(next() * n);
    next.range = (lo, hi) => lo + (hi - lo) * next();
    next.pick = list => list[Math.floor(next() * list.length)];
    next.sign = () => (next() < 0.5 ? -1 : 1);
    next.gauss = () => {
      if (spare !== null) { const s = spare; spare = null; return s; }
      let u = 0, v = 0, s = 0;
      do { u = next() * 2 - 1; v = next() * 2 - 1; s = u * u + v * v; } while (s >= 1 || s === 0);
      const m = Math.sqrt(-2 * Math.log(s) / s);
      spare = v * m;
      return u * m;
    };
    return next;
  }

  // A seed word for the "New seed" buttons, in the same spirit as the universe seed.
  const WORDS_A = ['amber', 'lunar', 'feral', 'quiet', 'tidal', 'hollow', 'static', 'velvet', 'bright', 'drifting', 'electric', 'patient', 'restless', 'frozen', 'liquid', 'sudden'];
  const WORDS_B = ['lattice', 'orbit', 'drift', 'signal', 'basin', 'vector', 'field', 'cascade', 'meadow', 'ember', 'prism', 'tide', 'spiral', 'comet', 'river', 'kernel'];
  function freshSeed() {
    const r = rng(String(Date.now()) + Math.random());
    return r.pick(WORDS_A) + '-' + r.pick(WORDS_B) + '-' + String(r.int(100)).padStart(2, '0');
  }

  const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
  const lerp = (a, b, t) => a + (b - a) * t;
  const smooth = t => t * t * (3 - 2 * t);

  // Writes text only where it differs, so a live region never hears the same words twice.
  function text(el, value) {
    if (el && el.textContent !== value) el.textContent = value;
  }

  const fullscreenEl = () => document.fullscreenElement || document.webkitFullscreenElement || null;
  const canFullscreen = () => !!(document.fullscreenEnabled || document.webkitFullscreenEnabled);

  function create(opts) {
    const root = opts.root;
    if (!root) return null;
    const id = name => document.getElementById(opts.prefix + '-' + name);
    const canvas = opts.canvas || root.querySelector('canvas');
    const frameEl = canvas ? canvas.parentElement : root;
    const panel = root.closest('[data-project-panel]');
    const ui = {
      toggle: id('toggle'),
      status: id('status'),
      live: root.querySelector('.lab-live'),
      stats: root.querySelector('.lab-stats'),
      full: root.querySelector('[data-lab-full]')
    };

    const lab = {
      root, canvas, frame: frameEl, ui,
      w: 0, h: 0, dpr: 1,
      running: !reducedNow() && opts.autoplay !== false,
      visible: false,
      time: 0,
      text, clamp, lerp, smooth, rng, hash, freshSeed,
      get reduced() { return reducedNow(); }
    };

    let panelActive = !panel || !panel.hidden;
    let onScreen = false;
    let calmed = false;
    let raf = 0;
    let last = 0;

    function resize() {
      if (!canvas) return;
      const rect = frameEl.getBoundingClientRect();
      // A lab in a hidden panel has no size yet; wait until it is shown.
      if (rect.width < 2 || rect.height < 2) return;
      const w = Math.round(rect.width);
      const h = Math.round(rect.height);
      const cap = opts.maxDpr || 2;
      const dpr = Math.min(cap, window.devicePixelRatio || 1);
      if (w === lab.w && h === lab.h && dpr === lab.dpr && canvas.width) return;
      lab.w = w; lab.h = h; lab.dpr = dpr;
      if (!opts.ownsCanvasSize) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }
      if (opts.resize) opts.resize(w, h, dpr);
      lab.draw();
    }

    lab.draw = () => { if (lab.w && opts.draw) opts.draw(); };

    lab.refresh = () => {
      // The readouts are a live region only while the lab is idle, when every change is
      // one the visitor made; while it plays they change on every frame. The state is set
      // before anything is written, so a Step that stops a playing lab is read out too.
      const announce = lab.running ? 'off' : 'polite';
      if (ui.stats && ui.stats.getAttribute('aria-live') !== announce) ui.stats.setAttribute('aria-live', announce);
      if (opts.readouts) opts.readouts();
      text(ui.status, lab.running ? (opts.runningLabel || 'Running') : (calmed ? 'Still · reduced motion' : (opts.idleLabel || 'Paused')));
      text(ui.toggle, lab.running ? 'Pause' : (opts.startLabel || 'Start'));
      if (ui.toggle) ui.toggle.setAttribute('aria-pressed', lab.running ? 'true' : 'false');
      if (ui.live) ui.live.classList.toggle('is-running', lab.running && lab.visible);
    };

    let readoutClock = 0;
    function tick(now) {
      raf = 0;
      if (!(lab.running && lab.visible)) { lab.refresh(); return; }
      const dt = last ? Math.min(0.05, (now - last) / 1000) : 1 / 60;
      last = now;
      lab.time += dt;
      opts.frame(dt, lab.time);
      // Readouts at about 15 a second: steadier to read and cheaper than every frame.
      readoutClock += dt;
      if (readoutClock > 0.066) { readoutClock = 0; lab.refresh(); }
      raf = requestAnimationFrame(tick);
    }

    function start() { if (!raf) { last = 0; raf = requestAnimationFrame(tick); } }
    function stop() { if (raf) { cancelAnimationFrame(raf); raf = 0; } }

    function sync() {
      lab.visible = panelActive && onScreen && !document.hidden;
      if (lab.visible && lab.running) start(); else stop();
      lab.refresh();
    }

    lab.play = () => { lab.running = true; calmed = false; sync(); };
    lab.pause = () => { lab.running = false; calmed = false; stop(); lab.refresh(); };
    lab.toggle = () => (lab.running ? lab.pause() : lab.play());
    // A visitor touching a control while reduced motion holds the lab still means the
    // lab should now wait for Start, not spring back if the preference is lifted.
    // Changes the lab makes to itself while starting up do not count as the visitor's.
    let settled = false;
    setTimeout(() => { settled = true; }, 400);
    lab.touched = () => { if (settled) calmed = false; };
    lab.resize = resize;

    if (ui.toggle) ui.toggle.addEventListener('click', lab.toggle);

    // Full screen takes the whole instrument: the frame and its controls.
    if (ui.full) {
      if (!canFullscreen()) ui.full.hidden = true;
      ui.full.addEventListener('click', () => {
        if (fullscreenEl() === root) {
          (document.exitFullscreen || document.webkitExitFullscreen).call(document);
        } else {
          const req = root.requestFullscreen || root.webkitRequestFullscreen;
          if (req) {
            const p = req.call(root);
            if (p && p.catch) p.catch(() => { if (window.FN) window.FN.toast('Full screen is not available here'); });
          }
        }
      });
      const onFull = () => {
        const on = fullscreenEl() === root;
        text(ui.full, on ? 'Exit full screen' : 'Full screen');
        root.classList.toggle('is-full', on);
        requestAnimationFrame(resize);
      };
      document.addEventListener('fullscreenchange', onFull);
      document.addEventListener('webkitfullscreenchange', onFull);
    }

    document.addEventListener('visibilitychange', sync);
    if ('IntersectionObserver' in window) {
      new IntersectionObserver(entries => {
        onScreen = entries[entries.length - 1].isIntersecting;
        if (onScreen) resize();
        sync();
      }, { rootMargin: '120px' }).observe(frameEl);
    } else {
      onScreen = true;
    }
    if (panel) {
      panel.addEventListener('project-panel-change', e => {
        panelActive = !!e.detail.active;
        if (panelActive) requestAnimationFrame(resize);
        sync();
      });
    }
    if ('ResizeObserver' in window) new ResizeObserver(() => resize()).observe(frameEl);
    else window.addEventListener('resize', resize);

    // Reduced motion switched on mid-run stops the lab; lifted again, the lab resumes
    // only if reduced motion (not the visitor) was what stopped it.
    const onMotion = reduced => {
      if (reduced && lab.running) { lab.running = false; calmed = true; sync(); }
      else if (!reduced && calmed) { calmed = false; lab.running = true; sync(); }
    };
    if (window.FN) window.FN.on('motion', onMotion);
    else if (motionQuery && motionQuery.addEventListener) motionQuery.addEventListener('change', () => onMotion(motionQuery.matches));
    if (reducedNow() && opts.autoplay !== false) calmed = true;

    requestAnimationFrame(() => { resize(); sync(); });
    return lab;
  }

  // Shared drawing helpers for 2D canvases, in the site's type and colours.
  const ink = {
    bg: '#0c0e0b', lime: '#d2f768', lime2: '#e4ff9d', mint: '#9cd3be', ink: '#f1f2e9',
    ink3: '#a6ad9e', ink4: '#7f8876', line: '#2a3026', line2: '#3d4636',
    mono: (px, weight) => (weight || 400) + ' ' + px + 'px "JetBrains Mono", ui-monospace, monospace',
    // Uppercase, letter-spaced mono labels like the HTML overlay.
    label(c, str, x, y, opt) {
      opt = opt || {};
      c.save();
      c.font = ink.mono(opt.size || 10, opt.weight);
      c.fillStyle = opt.color || ink.ink3;
      c.textAlign = opt.align || 'left';
      c.textBaseline = opt.baseline || 'alphabetic';
      if ('letterSpacing' in c) c.letterSpacing = (opt.spacing == null ? 0.9 : opt.spacing) + 'px';
      c.fillText(opt.raw ? str : String(str).toUpperCase(), x, y);
      c.restore();
    }
  };

  window.LabKit = { create, rng, hash, freshSeed, clamp, lerp, smooth, text, ink };
})();
