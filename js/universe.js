// /universe.html — the seed, as a place you can fly through.
//
// Three things happen here. You fly: twelve worlds hang round a black hole, and each one
// is a real page of this site. You fall: go through the hole and the seed rerolls, so you
// come out in another universe. And you hold the line: Interceptor turns the funnels essay
// into a game, where you sweep a reticle over incoming fire and let go.
//
// Drawing lives in universe-gl.js and sound in universe-sound.js. Positions in the universe
// are in units of the hole's radius; everything near the ship (its funnels, the missiles)
// is in ship units, SHIP of them to one universe unit, with the ship at the origin.

(() => {
  'use strict';

  const FN = window.FN, UV = window.UV;
  const stage = document.getElementById('uv');
  if (!stage || !FN || !UV) return;
  const $ = id => document.getElementById(id);
  const canvas = $('uv-gl'), hud = $('uv-hud'), labels = $('uv-labels');
  const body = document.body, SHIP = 40, TAU = Math.PI * 2;
  const clamp = FN.clamp, lerp = (a, b, t) => a + (b - a) * t, smooth = t => t * t * t * (t * (t * 6 - 15) + 10);
  const add = (a, b, s) => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s];
  const len = a => Math.hypot(a[0], a[1], a[2]), norm = a => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const turn = a => { a = (a + Math.PI) % TAU; return (a < 0 ? a + TAU : a) - Math.PI; };
  const fmt = n => Math.round(n).toLocaleString('en-US');
  const store = {
    get(k, d) { try { const v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* private mode */ } }
  };
  const params = new URLSearchParams(location.search);
  const say = text => { $('uv-say').textContent = text; };

  // ---------------------------------------------------------------------------
  // The chart is plain HTML, so it works before, without and instead of WebGL.
  // ---------------------------------------------------------------------------
  const saved = () => { const list = store.get('fn-charted', []); return Array.isArray(list) ? list : []; };
  let charted = saved();
  function chartState() {
    const n = UV.WORLDS.filter(w => charted.includes(w.id)).length;
    $('uv-count').textContent = n + ' / 12 charted';
    document.querySelectorAll('#uv-chart [data-go]').forEach(b => b.closest('li').classList.toggle('is-charted', charted.includes(b.dataset.go)));
    return n;
  }
  function chart(id) {
    if (charted.includes(id)) return;
    charted = [...new Set([...saved(), ...charted, id])];      // another tab may have charted some since
    store.set('fn-charted', charted);
    if (chartState() === 12) FN.toast('All twelve worlds charted');
  }
  chartState();

  const touchy = matchMedia('(hover: none)').matches;
  const R = canvas && UV.renderer(canvas, { start: touchy ? 3 : 2 });
  function noWorld(reason) {
    stage.dataset.mode = 'title'; body.classList.remove('uv-playing'); body.classList.add('uv-flat');
    $('uv-chart').inert = false; $('uv-chart').open = true; $('uv-title').inert = false;
    $('uv-lede').textContent = reason;
    FN.status('Chart only · no WebGL 2');
  }
  if (!R) { noWorld('This browser cannot draw the universe (it needs WebGL 2), but everything in it is a real page. Here is the chart.'); return; }

  const sound = UV.sound();
  const ctx = hud.getContext('2d');
  let W = 0, H = 0;
  let def = UV.make(FN);
  R.setUniverse(def); sound.key(FN.rng('key'));

  // ---------------------------------------------------------------------------
  // State
  // ---------------------------------------------------------------------------
  // mode: title, fly, warp, fall, defend, over
  let mode = 'title', time = 0, clock = 0, dirty = true, ready = false, lost = false;
  let pos = [0, 6, -48], yaw = 0, pitch = 0, roll = 0, speed = 0;
  let parked = null;                 // { world, angle } while holding station at a world
  let near = null, warp = null, fall = null, jumps = 0;
  const keys = new Set();
  const mouse = { x: 0, y: 0, down: false, touch: touchy, inside: false, sx: 0, sy: 0, moved: 0 };
  const steer = { x: 0, y: 0 };
  const fx = { fade: 1, flash: 0, hurt: 0, split: 0, tunnel: 0, expose: 1 };
  const shade = { head: 1, panel: 0, tall: 68 };   // what the picture darkens for: the header, the game-over panel
  let shake = 0, thrusting = false, fovKick = 0;

  const baseTan = () => Math.max(0.56, 0.44 / (W / H));    // tall screens see further up, not less across
  const fov = () => 2 * Math.atan(baseTan() * (1 + fovKick));

  // Something cut a warp or a fall short: put the picture they bend back as it was.
  function straighten() { warp = fall = null; fovKick = 0; fx.split = fx.tunnel = 0; fx.expose = 1; }

  // A page's logo leads back here: to the world the visitor was at, or to open space.
  const wayBack = world => { if (ready) FN.cameFrom('/universe.html' + (world ? '#' + world.id : mode === 'title' ? '' : '#fly')); };

  function setMode(next) {
    if (lost) return;                // the plain page has no modes
    if (mode === 'defend' && next !== mode) hintLeft = Math.min(hintLeft, 0.01);     // how to play is no use after the run
    mode = next; dirty = true;
    stage.dataset.mode = next;
    body.classList.toggle('uv-playing', next === 'defend');
    $('uv-title').inert = next !== 'title'; $('uv-over').inert = next !== 'over';
    $('uv-chart').inert = next === 'title' || next === 'defend' || next === 'over' || next === 'fall';
    if (next !== 'fly') showCard(null);
    wayBack(near);
  }

  // ---------------------------------------------------------------------------
  // Worlds: labels, the arrival card, getting there
  // ---------------------------------------------------------------------------
  const tags = UV.WORLDS.map(w => {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'uv-tag'; b.tabIndex = -1;
    b.innerHTML = '<i></i><span></span><small></small>';
    b.children[1].textContent = w.name;
    b.addEventListener('mousedown', event => event.preventDefault());   // a shortcut for pointers; the chart is the real control
    b.addEventListener('click', () => goTo(w.id));
    labels.appendChild(b);
    return b;
  });

  function showCard(world) {
    if (near === world) return;
    near = world; wayBack(world);
    const card = $('uv-card');
    card.classList.toggle('on', !!world); card.inert = !world;
    if (!world) return;
    $('uv-card-kind').textContent = world.kind; $('uv-card-name').textContent = world.name;
    $('uv-card-text').textContent = world.text; $('uv-land').href = world.href;
    FN.status('Holding near ' + world.name);
    say('Arrived at ' + world.name + '. ' + world.text);
    chart(world.id); sound.arrive();
  }

  // How far a world sits off centre, to leave room for its card: most on a phone held sideways.
  const aside = () => (H < 520 && W > H * 1.5 ? 0.31 : W > 900 ? 0.11 : 0);
  function station(world, angle) {
    const L = norm(world.pos.map(x => -x)), side = norm([L[2], 0, -L[0]]);
    const a = 0.75 + angle, d = world.size * (world.ring ? 4.5 : 3.6) * Math.max(1, 0.8 / (W / H));
    let v = norm([L[0] * Math.cos(a) + side[0] * Math.sin(a), 0.24, L[2] * Math.cos(a) + side[2] * Math.sin(a)]);
    const at = add(world.pos, v, d), look = add(world.pos, at, -1), l = len(look);
    return { at, yaw: Math.atan2(look[0], look[2]) - aside(), pitch: Math.asin(look[1] / l) - (aside() ? 0.02 : 0.10) };
  }

  function goTo(id) {
    const world = def.worlds.find(w => w.id === id);
    if (!world || mode === 'defend' || mode === 'fall' || !ready) return false;
    const to = station(world, 0);
    if (mode === 'title') enter(true);
    if (W < 1700) $('uv-chart').open = false;           // the view matters more than the list
    setMode('warp'); parked = null;
    startWarp(to, () => { parked = { world, angle: 0 }; setMode('fly'); speed = 0; showCard(world); });
    FN.status('Under way to ' + world.name);
    return true;
  }

  // A curve from here to there that never passes through the middle of anything hot.
  function startWarp(to, done) {
    const from = pos.slice();
    let mid = [0, 1, 2].map(k => (from[k] + to.at[k]) / 2);
    const curve = u => [0, 1, 2].map(k => (1 - u) * (1 - u) * from[k] + 2 * u * (1 - u) * mid[k] + u * u * to.at[k]);
    for (let tries = 0; tries < 14; tries++) {
      let clear = true;
      for (let i = 1; i < 30 && clear; i++) {
        const p = curve(i / 30);
        clear = len(p) > Math.min(18, len(from) - 0.5, len(to.at) - 0.5) && def.worlds.every(w => len(add(p, w.pos, -1)) > w.size * 1.4);
      }
      if (clear) break;
      mid = add(mid, [0.25, 1, 0.15], 9);
    }
    const far = len(add(to.at, from, -1));
    warp = { curve, from: { yaw, pitch }, to, t: 0, T: clamp(1.8 + far * 0.022, 2.0, 4.2), done };
    if (FN.reduced) { warp.t = warp.T; fx.fade = 1; } else sound.warp();
  }

  function nextWorld() {
    const last = parked ? parked.world.index : -1;
    const open = def.worlds.filter(w => !charted.includes(w.id) && w.index !== last);
    const list = open.length ? open : def.worlds.filter(w => w.index !== last);
    list.sort((a, b) => len(add(a.pos, pos, -1)) - len(add(b.pos, pos, -1)));
    goTo(list[0].id);
  }

  // ---------------------------------------------------------------------------
  // Coming in, falling out
  // ---------------------------------------------------------------------------
  function outside() {               // where a new arrival appears: a long way out, looking in
    const a = def.phase + 2.2;
    pos = [Math.cos(a) * 46, 9, Math.sin(a) * 46];
    yaw = Math.atan2(-pos[0], -pos[2]) + 0.16; pitch = -0.17; roll = 0; speed = 1.5; parked = null;
  }
  function enter(quiet) {
    if (!ready) return;
    const c = UV.cinema(def, time, 0);
    pos = c.cam.slice(); yaw = Math.atan2(-pos[0], -pos[2]); pitch = -0.1; roll = 0; speed = 1;
    setMode('fly'); steer.x = steer.y = 0;
    if (!quiet) { hint(mouse.touch ? 'Drag to steer. Tap a world to go there.' : 'Point to steer. Hold W to go faster. Click a world to go there.', 9); FN.status('You have the helm'); stage.focus({ preventScroll: true }); }
  }

  function fallIn() {
    if (!ready || mode === 'fall' || mode === 'defend') return false;
    if (mode === 'title') enter(true);
    parked = null;
    const begin = () => {
      const r = Math.max(len(pos), 3), a = Math.atan2(pos[2], pos[0]);
      fall = { t: 0, T: r > 8 ? 8.5 : 4, r, a, lift: Math.asin(clamp(pos[1] / r, -0.9, 0.9)), yaw, pitch, phase: 'in', left: FN.seed };
      setMode('fall'); FN.status('Falling'); say('Falling into the black hole.');
      if (FN.reduced) fall.t = fall.T;
    };
    if (len(pos) > 26 && !FN.reduced) {
      const n = norm([pos[0], 0, pos[2]]), at = [n[0] * 20, 5.2, n[2] * 20];
      setMode('warp');
      startWarp({ at, yaw: Math.atan2(-at[0], -at[2]), pitch: -0.25 }, begin);
    } else begin();
    return true;
  }

  // Everything that changes the seed ends up here: the status bar, the console, the hole.
  function newUniverse() {
    def = UV.make(FN); R.setUniverse(def); sound.key(FN.rng('key'));
    ready = false; dirty = true; jumps++;
    showDare();
    if (fall) return;
    straighten();
    if (mode === 'defend' || mode === 'over') { quitGame(); return; }
    if (mode !== 'title') { outside(); setMode('fly'); banner(FN.seed, 'New universe', 3.2); }
    fx.flash = FN.reduced ? 0 : 0.9;
  }
  FN.on('seed', newUniverse);

  // ---------------------------------------------------------------------------
  // Words on the glass
  // ---------------------------------------------------------------------------
  let hintLeft = 0, bannerLeft = 0;
  function hint(text, seconds) { $('uv-hint').textContent = text; $('uv-hint').classList.add('on'); hintLeft = seconds; }
  function banner(big, small, seconds) { $('uv-banner-big').textContent = big; $('uv-banner-small').textContent = small || ''; $('uv-banner').classList.add('on'); bannerLeft = seconds; }

  // ---------------------------------------------------------------------------
  // Sparks, beams, dust. All in ship units.
  // ---------------------------------------------------------------------------
  const sparks = [], rings = [], beams = [], dots = [];
  const LIME = [0.62, 1.0, 0.14], AMBER = [1.0, 0.42, 0.06], WHITE = [0.9, 0.95, 1.0], RED = [1.0, 0.12, 0.04];
  const beam = (a, b, w0, w1, c, k, fade) => beams.push(a[0], a[1], a[2], w0, b[0], b[1], b[2], w1, c[0] * k, c[1] * k, c[2] * k, fade || 0);
  const glow = (p, size, c, k) => dots.push(p[0], p[1], p[2], size, c[0], c[1], c[2], k);
  function burst(p, c, size, n, drift) {
    if (FN.reduced) n = Math.ceil(n / 3);
    for (let i = 0; i < n && sparks.length < 900; i++) {
      const v = norm([Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5]), s = (0.25 + Math.random()) * 26 * size;
      sparks.push({ p: p.slice(), v: [v[0] * s + (drift ? drift[0] : 0), v[1] * s + (drift ? drift[1] : 0), v[2] * s + (drift ? drift[2] : 0)], t: 0, T: 0.4 + Math.random() * 0.8, c, s: size });
    }
    rings.push({ p: p.slice(), t: 0, T: 0.5 + size * 0.14, size: size * 12, c });
  }
  const dust = Array.from({ length: 220 }, () => [Math.random() * 120 - 60, Math.random() * 120 - 60, Math.random() * 120 - 60]);
  function drawDust(f, rate, dt, eye) {
    const long = Math.min(26, 0.05 + rate * 0.035), k = Math.min(1, 0.12 + rate * 0.006);
    for (const d of dust) {
      for (let j = 0; j < 3; j++) { d[j] -= f[j] * rate * dt; d[j] = ((d[j] + 60) % 120 + 120) % 120 - 60; }
      const r = len(d), q = clamp((60 - r) / 24, 0, 1) * clamp((len(add(d, eye, -1)) - 5) / 8, 0, 1);
      if (q > 0) beam(d, add(d, f, long), 0.022, 0.022, WHITE, k * q);
    }
  }
  function drawSparks(dt) {
    for (let i = sparks.length - 1; i >= 0; i--) {
      const s = sparks[i]; s.t += dt;
      if (s.t > s.T) { sparks[i] = sparks[sparks.length - 1]; sparks.pop(); continue; }
      const k = 1 - s.t / s.T, drag = Math.exp(-dt * 1.6);
      s.p = add(s.p, s.v, dt); s.v = [s.v[0] * drag, s.v[1] * drag, s.v[2] * drag];
      beam(s.p, add(s.p, s.v, -0.07), 0.13 * s.s * k, 0.02, s.c, 3.4 * k);
    }
    for (let i = rings.length - 1; i >= 0; i--) {
      const r = rings[i]; r.t += dt;
      if (r.t > r.T) { rings.splice(i, 1); continue; }
      const u = r.t / r.T, k = (1 - u) * (1 - u), rad = r.size * (1 - (1 - u) * (1 - u));
      glow(r.p, r.size * (1.1 - u * 0.5), r.c, 2.6 * k); glow(r.p, r.size * 0.4, WHITE, 4 * k * k);
      for (let j = 0; j < 28; j++) {
        const a = j / 28 * TAU, b = (j + 1) / 28 * TAU, B = view.basis;
        const at = q => add(add(r.p, B[0], Math.cos(q) * rad), B[1], Math.sin(q) * rad * 0.86);
        beam(at(a), at(b), 0.05 * r.size / 12 + 0.1, 0.05 * r.size / 12 + 0.1, r.c, 1.1 * k);
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Placing craft
  // ---------------------------------------------------------------------------
  // A row of 20 floats: three axes, a position, and the colour of the lit parts.
  function put(list, B, s, p, c, k) {
    list.push(B[0][0] * s, B[0][1] * s, B[0][2] * s, 0, B[1][0] * s, B[1][1] * s, B[1][2] * s, 0, B[2][0] * s, B[2][1] * s, B[2][2] * s, 0, p[0], p[1], p[2], 1, c[0], c[1], c[2], k == null ? 1 : k);
  }
  function facing(dir, spin) { const d = norm(dir); return UV.basis(Math.atan2(d[0], d[2]), Math.asin(clamp(d[1], -1, 1)), spin || 0); }

  const view = { basis: UV.basis(0, 0, 0), eye: [0, 0, 0], tan: 0.6 };
  function toScreen(p) {             // ship units to css pixels; z is the distance ahead
    const d = add(p, view.eye, -1), z = dot(d, view.basis[2]);
    return { x: (dot(d, view.basis[0]) / (z * view.tan * W / H) * 0.5 + 0.5) * W, y: (0.5 - dot(d, view.basis[1]) / (z * view.tan) * 0.5) * H, z };
  }

  let shipBasis = view.basis;
  const funnels = [];
  function funnelHome(i, n) {
    const a = i / n * TAU + clock * 0.55, r = 3.1 + Math.sin(clock * 1.3 + i * 2) * 0.16;
    return add(add(add([0, 0, 0], shipBasis[0], Math.cos(a) * r), shipBasis[1], Math.sin(a) * r * 0.72), shipBasis[2], -0.8 + Math.sin(a * 2 + clock) * 0.4);
  }
  function setFunnels(n) {
    while (funnels.length < n) funnels.push({ state: 'home', t: 0, p: [0, 0, 0], from: [0, 0, 0], to: [0, 0, 0], aim: null, charge: 1 });
    funnels.length = n;
  }
  setFunnels(6);

  // ---------------------------------------------------------------------------
  // Interceptor
  // ---------------------------------------------------------------------------
  // The rules are the essay's: a shell of drones, light-speed beams, a short dwell, a capacitor
  // that has to recharge. Hold to paint targets, let go to fire one funnel at each. A volley
  // pays by its size, so patience scores and panic does not.
  let G = null;
  const HULL = 5, FAR = 430;
  const today = () => 'daily-' + new Date().toISOString().slice(0, 10);

  // A challenge is a score in one universe, the one its link names. Anywhere else the waves are
  // different, so there it is not mentioned, not judged, and not passed on in the address.
  const dare = { seed: FN.shared ? FN.seed : null, score: clamp(Math.floor(+params.get('beat')) || 0, 0, 99999999) };
  const beat = () => (FN.seed === dare.seed ? dare.score : 0);
  function showDare() {
    if (!dare.score) return;
    const target = beat(), url = new URL(location.href);
    if (target) url.searchParams.set('beat', target); else url.searchParams.delete('beat');
    history.replaceState(history.state, '', url);
    $('uv-defend').querySelector('span').textContent = target ? 'Beat ' + fmt(target) : 'Play Interceptor';
    $('uv-defend').classList.toggle('btn--ghost', !target); $('uv-go').classList.toggle('btn--ghost', !!target);
  }

  function startGame() {
    if (!ready) return;
    straighten(); parked = null; keys.clear();
    const a = def.phase + 0.9;
    pos = [Math.cos(a) * 29, 5.5, Math.sin(a) * 29];
    yaw = Math.atan2(-pos[0], -pos[2]) + (W > 700 ? 0.36 : 0.05); pitch = -0.02; roll = 0; speed = 0;
    G = { t: 0, wave: 0, score: 0, shown: 0, hull: HULL, chain: 0, bestVolley: 0, kills: 0, shots: 0, foes: [], queue: [], locks: [], hold: false, lockWait: 0, rest: 1.2, slow: 1, aim: { x: 0, y: 0 }, boss: null, volleys: [], quiet: true, pause: false };
    sparks.length = rings.length = 0;
    setFunnels(6); funnels.forEach(f => { f.state = 'home'; f.charge = 1; });
    setMode('defend'); sound.fight(true, 0);
    if (document.activeElement && document.activeElement !== body) document.activeElement.blur();
    stage.focus({ preventScroll: true });
    mouse.down = false;
    fx.flash = FN.reduced ? 0 : 0.35;
    hint(mouse.touch ? 'Drag across targets to lock them. Lift to fire.' : 'Hold and sweep across targets to lock them. Let go to fire.', 11);
    FN.status('Interceptor · ' + FN.seed);
    say('Interceptor started. Hold and sweep across targets to lock, let go to fire.');
    gameHud(true);
  }
  // Esc, a lost window or a hidden tab stop the clock. Locks are let go of, not fired.
  function pauseGame(on) {
    if (!G || mode !== 'defend' || G.pause === on) return;
    G.pause = on; G.hold = false; G.locks.forEach(e => { e.marks = 0; }); G.locks = [];
    keys.clear(); mouse.down = false;
    sound.fight(!on, clamp(G.wave / 9));
    if (on) { banner('Paused', mouse.touch ? 'Tap to go on' : 'Click or press a key to go on. Esc again quits.', Infinity); say('Paused'); } else bannerLeft = 0.01;
    gameHud(true);
  }
  function quitGame() {
    G = null; bannerLeft = Math.min(bannerLeft, 0.01); sound.fight(false); mouse.down = false;
    funnels.forEach(f => { f.state = 'home'; }); setFunnels(6);
    outside(); setMode('fly'); FN.status('You have the helm');
  }

  function planWave(n) {
    const r = FN.rng('interceptor/' + n), q = [], groups = Math.min(11, 2 + Math.floor(n * 0.65));
    const T = Math.max(3.1, 8.5 - n * 0.36), size = 4 + Math.min(5, Math.floor(n / 2.5)), gap = Math.max(0.8, 2.9 - n * 0.17);
    let at = 0;
    if (n % 5 === 0) {
      q.push({ at: 0, kind: 'boss' });
      for (let g = 0; g < Math.floor(n / 5) * 3 - 2; g++) q.push(...group(r, 6 + g * 2.6, 'missile', 5, T));
      return q;
    }
    for (let g = 0; g < groups; g++) {
      const roll2 = r(), kind = n >= 3 && roll2 < 0.26 ? 'slug' : n >= 4 && roll2 > 0.76 ? 'crate' : 'missile';
      q.push(...group(r, at, kind, kind === 'crate' ? 1 + Math.floor(n / 6) : kind === 'slug' ? Math.max(3, size - 1) : size, kind === 'slug' ? Math.max(2.7, T * 0.5) : kind === 'crate' ? T * 1.25 : T));
      at += gap;
    }
    return q.sort((a, b) => a.at - b.at);
  }
  // Formations are drawn to be swept: most can be taken in one stroke if you see the shape.
  function group(r, at, kind, n, T) {
    const shape = Math.floor(r() * 5), cx = (r() - 0.5) * 210, cy = (r() - 0.5) * 110, rad = 46 + r() * 58, turn0 = r() * TAU, sway = r() * TAU, dir = r() < 0.5 ? -1 : 1;
    const amp = kind === 'slug' ? 0 : 7 + r() * 17, list = [];
    for (let i = 0; i < n; i++) {
      const u = n > 1 ? i / (n - 1) - 0.5 : 0;
      let x, y, d = 0;
      if (shape === 0) { x = cx * 0.4 + Math.cos(turn0 + i / n * TAU) * rad * 1.3; y = cy * 0.4 + Math.sin(turn0 + i / n * TAU) * rad * 0.8; }
      else if (shape === 1) { x = dir * u * 330; y = cy + Math.cos(u * 3.1) * 34; d = i * 0.13; }
      else if (shape === 2) { x = (i % 2 ? 1 : -1) * (190 - i * 9); y = cy * 0.5 + (i >> 1) * 26 - 26; d = (i >> 1) * 0.26; }
      else if (shape === 3) { const a = turn0 + dir * i / n * 5.2; x = Math.cos(a) * (40 + i * 17); y = Math.sin(a) * (26 + i * 9); d = i * 0.17; }
      else { x = cx + (r() - 0.5) * 210; y = cy + (r() - 0.5) * 120; d = i * 0.22 * r() + i * 0.1; }
      list.push({ at: at + d, kind, x, y, T: T * (0.96 + r() * 0.08), amp, ph: shape === 4 ? r() * TAU : sway + i * 0.35, w: 2.2 + r() * 1.2, ex: (r() - 0.5) * 5, ey: (r() - 0.5) * 3 });
    }
    return list;
  }

  const HP = { missile: 1, slug: 1, crate: 3, node: 2, core: 14 }, WORTH = { missile: 100, slug: 160, crate: 180, node: 220, core: 5000 };
  function foe(kind, o) { const e = Object.assign({ kind, hp: HP[kind], marks: 0, inbound: 0, t: 0, u: 0, p: [0, 0, FAR], v: [0, 0, -1], trail: [], dead: false, spin: Math.random() * TAU }, o); G.foes.push(e); return e; }
  function spawn(q) {
    if (q.kind === 'boss') {
      const n = G.wave / 5, core = foe('core', { hp: HP.core + n * 4, boss: true });
      core.nodes = Array.from({ length: 8 }, (_, i) => foe('node', { core, i, hp: 1 + Math.min(3, n) }));
      core.next = 3.4; G.boss = core;
      banner('Siege platform', 'Strip the eight nodes. Then the core opens.', 2.8);
      return;
    }
    const wide = Math.min(1, W / H / 1.25);
    foe(q.kind, { from: [q.x * wide, q.y, FAR], end: [q.ex, q.ey, 1], T: q.T, amp: q.amp * wide, ph: q.ph, w: q.w });
  }

  const local = p => { const B = view.basis; return [B[0][0] * p[0] + B[1][0] * p[1] + B[2][0] * p[2], B[0][1] * p[0] + B[1][1] * p[1] + B[2][1] * p[2], B[0][2] * p[0] + B[1][2] * p[1] + B[2][2] * p[2]]; };

  function moveFoe(e, dt) {
    e.t += dt;
    const before = e.p;
    if (e.kind === 'core') {
      const come = 1 - Math.pow(1 - clamp(e.t / 2.4), 3);
      e.p = [Math.sin(e.t * 0.34) * 62 * Math.min(1, W / H / 1.25), 26 + Math.sin(e.t * 0.23) * 24, lerp(1500, 235, come)];
      e.spin += dt * 0.35;
      const up = e.nodes.filter(n => !n.dead);
      e.open = !up.length;
      e.next -= dt;
      if (e.next < 0 && come >= 1) {
        const from = e.open ? e.p : up[Math.floor(e.t * 7) % up.length].p;
        const a = e.t * 2.1;
        foe('missile', { from: from.slice(), end: [0, 0, 1], T: Math.max(2.6, 5.4 - G.wave * 0.13), amp: 24, ph: a, w: 1.7 });
        e.next = e.open ? 0.75 : Math.max(0.4, 1.7 - G.wave * 0.06);
      }
    } else if (e.kind === 'node') {
      const a = e.i / 8 * TAU + e.core.spin, r = 40;
      e.p = [e.core.p[0] + Math.cos(a) * r, e.core.p[1] + Math.sin(a) * r, e.core.p[2] - 6];
      e.spin = a;
    } else {
      e.u = e.t / e.T;
      const u = Math.pow(e.u, e.kind === 'slug' ? 1 : 1.12), k = Math.sin(Math.min(1, e.u) * Math.PI) * e.amp;
      e.p = [lerp(e.from[0], e.end[0], u) + Math.sin(e.t * e.w + e.ph) * k, lerp(e.from[1], e.end[1], u) + Math.cos(e.t * e.w * 0.8 + e.ph) * k * 0.7, lerp(e.from[2], e.end[2], u)];
      if (e.kind === 'crate' && e.u > 0.52) {
        e.dead = true; unlock(e);
        burst(local(e.p), AMBER, 0.8, 8);
        for (let i = 0; i < 4; i++) { const a = i / 4 * TAU + e.ph; foe('missile', { from: e.p.slice(), end: [Math.cos(a) * 3, Math.sin(a) * 2, 1], T: e.T * 0.46, amp: 26, ph: a, w: 1.6 }); }
        return;
      }
      if (e.u >= 1) { strike(e); return; }
    }
    if (dt > 0) e.v = [(e.p[0] - before[0]) / dt, (e.p[1] - before[1]) / dt, (e.p[2] - before[2]) / dt];
    if (e.kind !== 'core' && e.kind !== 'node') { e.trail.push(e.p); if (e.trail.length > (e.kind === 'slug' ? 7 : 15)) e.trail.shift(); }
  }
  function strike(e) {
    e.dead = true; unlock(e);
    G.hull -= 1; G.chain = 0;
    burst(local([e.p[0], e.p[1], 4]), RED, 1.1, 30);
    fx.hurt = 1; shake = FN.reduced ? 0 : 1; sound.hit();
    if (G.hull <= 0) endGame();
  }
  function unlock(e) { G.locks = G.locks.filter(l => l !== e); e.marks = 0; }

  function fire() {
    const locks = G.locks; G.locks = [];
    if (!locks.length) return;
    const guns = funnels.filter(f => f.state === 'home' && f.charge >= 1), volley = { n: 0, kills: 0, left: 0 };
    locks.forEach((e, i) => {
      e.marks = Math.max(0, e.marks - 1);
      const f = guns[i];
      if (!f || e.dead) return;
      e.inbound++; volley.n++; volley.left++;
      f.state = 'out'; f.t = -i * 0.035; f.aim = e; f.volley = volley; f.from = f.p.slice(); f.charge = 0;
      const d = norm(local(e.p)), side = funnelHome(funnels.indexOf(f), funnels.length);
      f.to = add(add([0, 0, 0], side, 2.5), d, 9);
    });
    G.shots += volley.n; G.bestVolley = Math.max(G.bestVolley, volley.n);
    sound.fire(volley.n);
    if (volley.n >= funnels.length) { G.slow = FN.reduced ? 1 : 0.28; }
  }

  function land(f) {                 // the beam has reached its target
    const e = f.aim, v = f.volley;
    e.inbound = Math.max(0, e.inbound - 1); v.left--;
    if (!e.dead) {
      e.hp--;
      if (e.hp <= 0) {
        e.dead = true; unlock(e); v.kills++; G.kills++; G.chain++;
        const mult = 1 + Math.min(8, Math.floor(G.chain / 10)) * 0.5, points = WORTH[e.kind] * (e.kind === 'core' ? 1 : v.n) * mult;
        G.score += points;
        const at = local(e.p), size = e.kind === 'core' ? 6 : e.kind === 'crate' || e.kind === 'node' ? 1.9 : 1.15;
        burst(at, e.kind === 'slug' ? WHITE : AMBER, size, Math.round(14 * size), local([e.v[0] * 0.25, e.v[1] * 0.25, e.v[2] * 0.25]));
        sound.boom(Math.min(2, size * 0.4)); pops.push({ p: e.p.slice(), text: '+' + fmt(points), t: 0, big: v.n >= 6 });
        if (e.kind === 'core') {
          G.boss = null; fx.flash = FN.reduced ? 0 : 0.8; shake = FN.reduced ? 0 : 0.8; G.slow = FN.reduced ? 1 : 0.2; G.hull = Math.min(HULL, G.hull + 1);
          for (let i = 0; i < 5; i++) burst(add(at, [Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5], 34), AMBER, 2.4, 14);
          G.foes.forEach(o => { if (!o.dead && o.kind === 'missile') { o.dead = true; unlock(o); burst(local(o.p), LIME, 0.8, 6); } });
        }
      } else { burst(add(local(e.p), norm(local(e.p)), -4), LIME, 0.5, 5); sound.boom(0.05); }
    }
    if (!v.left && v.kills >= 6) pops.push({ x: 0.5, y: 0.3, text: v.kills + ' in one volley', t: 0, big: true });
  }
  const pops = [];

  function gameUpdate(real) {
    G.slow = lerp(G.slow, 1, 1 - Math.exp(-real * 3.2));
    const dt = real * G.slow;
    G.t += dt; yaw += dt * 0.0045;
    // aim
    const kx = (keys.has('arrowright') || keys.has('d') ? 1 : 0) - (keys.has('arrowleft') || keys.has('a') ? 1 : 0), ky = (keys.has('arrowup') || keys.has('w') ? 1 : 0) - (keys.has('arrowdown') || keys.has('s') ? 1 : 0);
    if (kx || ky) { G.aim.x = clamp(G.aim.x + kx * real * 1.25 * Math.min(1, H / W * 1.5), -0.98, 0.98); G.aim.y = clamp(G.aim.y + ky * real * 1.5, -0.95, 0.95); }
    steer.x = lerp(steer.x, G.aim.x, 1 - Math.exp(-real * 7)); steer.y = lerp(steer.y, G.aim.y, 1 - Math.exp(-real * 7));

    // waves
    if (G.quiet) {
      G.rest -= dt;
      if (G.rest <= 0) {
        G.wave++; G.quiet = false; G.waveT = 0; G.queue = planWave(G.wave); G.hullAt = G.hull;
        if (G.wave % 5) banner('Wave ' + String(G.wave).padStart(2, '0'), G.wave > 1 && funnels.length > G.had ? 'One more funnel. That makes ' + funnels.length + '.' : '', 1.9);
        G.had = funnels.length; sound.wave(); sound.fight(true, clamp(G.wave / 9)); say('Wave ' + G.wave);
      }
    } else {
      G.waveT += dt;
      while (G.queue.length && G.queue[0].at <= G.waveT) spawn(G.queue.shift());
    }
    G.foes.slice().forEach(e => { if (!e.dead && mode === 'defend') moveFoe(e, dt); });
    if (mode !== 'defend') return;          // that was the last of the hull
    G.foes = G.foes.filter(e => !e.dead);
    if (!G.quiet && !G.queue.length && !G.foes.length) {
      G.quiet = true; G.rest = 1.7;
      const clean = G.hull >= G.hullAt, bonus = clean ? 500 * G.wave : 0;
      if (bonus) { G.score += bonus; pops.push({ x: 0.5, y: 0.36, text: 'Untouched  +' + fmt(bonus), t: 0, big: true }); }
      if (G.wave % 3 === 0 && funnels.length < 9) setFunnels(funnels.length + 1);
    }

    // paint
    const holding = mouse.down || keys.has(' ');
    if (G.hold && !holding) fire();
    G.hold = holding; G.lockWait -= real;
    if (holding && G.lockWait <= 0) {
      const room = funnels.filter(f => f.state === 'home' && f.charge >= 1).length - G.locks.length;
      if (room > 0) {
        const ax = (G.aim.x * 0.5 + 0.5) * W, ay = (0.5 - G.aim.y * 0.5) * H;
        let best = null, bd = mouse.touch ? 62 : 48;
        for (const e of G.foes) {
          if (e.marks + e.inbound >= e.hp || (e.kind === 'core' && !e.open)) continue;
          const s = toScreen(local(e.p));
          if (s.z < 6) continue;
          const d = Math.hypot(s.x - ax, s.y - ay) - Math.min(60, (e.kind === 'core' ? 14 : 2) / s.z * H / view.tan / 2) + (e.marks ? 12 : 0);
          if (d < bd) { bd = d; best = e; }
        }
        if (best) { best.marks++; G.locks.push(best); G.lockWait = 0.055; sound.lock(G.locks.length - 1); }
      }
    }
    G.shown = lerp(G.shown, G.score, 1 - Math.exp(-real * 9));
    gameHud();
  }

  function moveFunnels(dt) {
    const n = funnels.length;
    funnels.forEach((f, i) => {
      const home = funnelHome(i, n);
      f.t += dt;
      if (f.state === 'home') { f.charge = Math.min(1, f.charge + dt * 2.2); f.p = f.p[0] || f.p[1] ? add(f.p, add(home, f.p, -1), 1 - Math.exp(-dt * 14)) : home; f.dir = shipBasis[2]; }
      else if (f.state === 'out') {
        const u = clamp(f.t / 0.17);
        f.p = add(f.from, add(f.to, f.from, -1), 1 - Math.pow(1 - u, 3)); f.dir = add(local(f.aim.p), f.p, -1);
        if (u >= 1) { f.state = 'beam'; f.t = 0; f.hit = local(f.aim.p); land(f); }
      } else if (f.state === 'beam') {
        if (!f.aim.dead) f.hit = local(f.aim.p);
        f.dir = add(f.hit, f.p, -1);
        const k = Math.pow(1 - clamp(f.t / 0.26), 1.5), d = norm(f.dir), nose = add(f.p, d, 0.9);
        beam(nose, f.hit, 0.10 * k + 0.02, 0.75 * k + 0.05, LIME, 5 * k); beam(nose, f.hit, 0.035, 0.22 * k, WHITE, 9 * k);
        glow(nose, 1.5 * k, LIME, 5 * k); glow(f.hit, 9 * k, LIME, 2.5 * k);
        if (f.t > 0.26) { f.state = 'back'; f.t = 0; f.from = f.p.slice(); }
      } else {
        const u = smooth(clamp(f.t / 0.42));
        f.p = add(f.from, add(home, f.from, -1), u); f.dir = add(home, f.p, -1);
        if (f.t > 0.42) { f.state = 'home'; f.t = 0; }
      }
    });
  }

  function endGame() {
    const score = Math.round(G.score / 10) * 10, best = store.get('fn-interceptor-best', 0), record = score > best, target = beat();
    if (record) store.set('fn-interceptor-best', score);
    G.final = score; G.queue = []; G.locks = []; mouse.down = false;
    G.foes.forEach(e => burst(local(e.p), RED, 0.7, 5)); G.foes = [];
    sound.fight(false); sound.over();
    setMode('over');
    $('uv-over-score').textContent = fmt(score);
    $('uv-over-line').textContent = !score ? 'Hold to lock on. Let go to fire. Go again.' : target && score > target ? 'You beat ' + fmt(target) + '. Send it back.' : target ? fmt(target - score + 10) + ' short of the score you were sent.' : record ? 'Your best yet.' : 'Your best is ' + fmt(best) + '.';
    $('uv-over-wave').textContent = String(G.wave); $('uv-over-volley').textContent = String(G.bestVolley); $('uv-over-kills').textContent = String(G.kills);
    const url = new URL('/universe.html', location.origin === 'null' ? 'https://alexanderdaly.github.io' : location.origin);
    url.searchParams.set('seed', FN.seed); url.searchParams.set('beat', score); url.hash = 'defend';
    G.link = url.href;
    const daily = FN.seed.startsWith('daily-');
    const text = 'I held the line to wave ' + G.wave + ' in ' + (daily ? 'today’s universe' : FN.seed) + ': ' + fmt(score) + ' points. Same universe, same waves. Beat it. @0xHondo';
    $('uv-post').href = 'https://x.com/intent/post?text=' + encodeURIComponent(text) + '&url=' + encodeURIComponent(G.link);
    FN.status('Shell down · ' + fmt(score));
    say('Hull lost on wave ' + G.wave + '. Score ' + fmt(score) + '.');
    setTimeout(() => { if (mode === 'over') $('uv-again').focus({ preventScroll: true }); }, 700);
  }

  let hudLast = '';
  function gameHud(force) {
    const ready2 = funnels.filter(f => f.state === 'home' && f.charge >= 1).length;
    const key = [Math.round(G.shown), G.hull, ready2, funnels.length, G.locks.length, G.chain, G.wave].join();
    if (key === hudLast && !force) return;
    hudLast = key;
    $('uv-score').textContent = fmt(G.shown);
    $('uv-wave').textContent = String(Math.max(1, G.wave)).padStart(2, '0');
    $('uv-chain').textContent = G.chain >= 10 ? '×' + (1 + Math.min(8, Math.floor(G.chain / 10)) * 0.5).toFixed(1) : '×1.0';
    $('uv-hull').innerHTML = Array.from({ length: HULL }, (_, i) => '<i class="' + (i < G.hull ? 'on' : '') + '"></i>').join('');
    $('uv-hull').setAttribute('aria-label', 'Hull ' + G.hull + ' of ' + HULL);
    $('uv-guns').innerHTML = funnels.map((f, i) => '<i class="' + (i < G.locks.length ? 'lock' : i < ready2 ? 'on' : '') + '"></i>').join('');
    $('uv-target').textContent = beat() ? 'Beat ' + fmt(beat()) : '';
  }

  // ---------------------------------------------------------------------------
  // Flight
  // ---------------------------------------------------------------------------
  function flyUpdate(dt) {
    let sx = 0, sy = 0;
    if (mouse.touch) { if (mouse.down) { sx = clamp((mouse.x - mouse.sx) / 90, -1, 1); sy = clamp((mouse.sy - mouse.y) / 90, -1, 1); } }
    else if (mouse.inside) { sx = clamp((mouse.x / W - 0.5) * 2.2, -1, 1); sy = clamp((0.5 - mouse.y / H) * 2.2, -1, 1); }
    const dead = v => Math.sign(v) * Math.max(0, Math.abs(v) - 0.1) / 0.9;
    sx = dead(sx); sy = dead(sy);
    sx += (keys.has('arrowright') || keys.has('d') ? 1 : 0) - (keys.has('arrowleft') || keys.has('a') ? 1 : 0);
    sy += (keys.has('arrowup') ? 1 : 0) - (keys.has('arrowdown') ? 1 : 0);
    const go = keys.has('w') || keys.has('shift') || keys.has(' ') || mouse.boost, stop = keys.has('s');
    if (parked) {
      // Holding station: the pointer is free, so the card can be read and clicked.
      if (go || keys.has('a') || keys.has('d') || [...keys].some(k => k.startsWith('arrow'))) release();
      else {
        if (!FN.reduced) parked.angle += dt * 0.028;
        const s = station(parked.world, parked.angle);
        pos = s.at; yaw = s.yaw; pitch = s.pitch; roll *= Math.exp(-dt * 2); speed = 0; steer.x *= Math.exp(-dt * 3); steer.y *= Math.exp(-dt * 3);
        thrusting = false;
        return;
      }
    }
    steer.x = lerp(steer.x, clamp(sx, -1, 1), 1 - Math.exp(-dt * 4.5)); steer.y = lerp(steer.y, clamp(sy, -1, 1), 1 - Math.exp(-dt * 4.5));
    yaw = turn(yaw + steer.x * Math.abs(steer.x) * dt * 1.25); pitch = clamp(pitch + steer.y * Math.abs(steer.y) * dt * 1.0, -1.35, 1.35);
    roll = lerp(roll, -steer.x * 0.5, 1 - Math.exp(-dt * 3));
    speed = lerp(speed, stop ? 0 : go ? 15 : 1.7, 1 - Math.exp(-dt * (go ? 1.1 : 1.8)));
    thrusting = go;
    fovKick = lerp(fovKick, go ? 0.16 : 0, 1 - Math.exp(-dt * 2.2));
    const f = UV.basis(yaw, pitch, 0)[2];
    pos = add(pos, f, speed * dt);
    const r = len(pos);
    if (r < 13) pos = add(pos, norm(pos), -dt * 34 / (r * r + 4));          // it does pull
    if (r > 132) pos = pos.map(x => x * 132 / r);
    if (r < 3.4) { fallIn(); return; }
    let close = null;
    for (const w of def.worlds) {
      const d = add(pos, w.pos, -1), l = len(d);
      if (l < w.size * 1.45) pos = add(w.pos, norm(d), w.size * 1.45);
      if (l < w.size * 4.4) close = w;
    }
    showCard(close);
  }
  function release() { parked = null; speed = 1.7; dirty = true; mouse.sx = mouse.x; mouse.sy = mouse.y; FN.status('You have the helm'); }

  function warpUpdate(dt) {
    warp.t += dt;
    const u = clamp(warp.t / warp.T), e = smooth(u), rush = Math.sin(u * Math.PI);
    const was = pos;
    pos = warp.curve(e);
    speed = dt > 0 ? len(add(pos, was, -1)) / dt : 0;
    const k = smooth(clamp(u * 1.55)), dy = turn(warp.to.yaw - warp.from.yaw);
    yaw = turn(warp.from.yaw + dy * k); pitch = lerp(warp.from.pitch, warp.to.pitch, k); roll = -Math.sin(k * Math.PI) * clamp(dy, -1, 1) * 0.5;
    fovKick = rush * 0.55; fx.split = rush * 0.022; thrusting = u < 0.8;
    steer.x *= Math.exp(-dt * 4); steer.y *= Math.exp(-dt * 4);
    if (u >= 1) { const done = warp.done; pos = warp.to.at; yaw = warp.to.yaw; pitch = warp.to.pitch; warp = null; fovKick = 0; fx.split = 0; roll = 0; done(); }
  }

  function fallUpdate(dt) {
    fall.t += dt;
    if (fall.phase === 'in') {
      const u = clamp(fall.t / fall.T), r = 1.35 + (fall.r - 1.35) * Math.pow(1 - u, 1.55);
      fall.a += dt * 2.2 / Math.pow(Math.max(r, 1.6), 1.25);
      const lift = fall.lift * (1 - u * 0.75);
      pos = [Math.cos(fall.a) * Math.cos(lift) * r, Math.sin(lift) * r, Math.sin(fall.a) * Math.cos(lift) * r];
      const k = smooth(clamp(u * 3)), ty = Math.atan2(-pos[0], -pos[2]), tp = Math.asin(clamp(-pos[1] / r, -1, 1));
      yaw = turn(fall.yaw + turn(ty - fall.yaw) * k); pitch = lerp(fall.pitch, tp, k); roll = Math.sin(u * 2.4) * 0.5;
      fovKick = u * u * 0.9; fx.split = u * u * 0.035; fx.expose = 1 - 0.62 * smooth(u); shake = Math.max(shake, FN.reduced ? 0 : u * u * 0.35); speed = 2 + u * 16; thrusting = false;
      fx.tunnel = smooth(clamp((u - 0.8) / 0.2)) * 1.2; fx.fade = clamp((u - 0.93) / 0.07);
      if (u >= 1) {
        fall.phase = 'dark'; fall.t = 0; fx.fade = 1; fx.tunnel = 0; fovKick = 0; fx.split = 0; fx.expose = 1;
        FN.reroll(); outside();
        banner(FN.seed, 'You fell out of ' + fall.left, 4.6);
      }
    } else if (fall.t > (FN.reduced ? 0.2 : 1.1) && ready) {
      fall = null; fx.flash = FN.reduced ? 0 : 1.4; fx.fade = 0;
      setMode('fly'); FN.status('Somewhere new'); say('You are now in ' + FN.seed + '.');
      hint('That was the only door. Fall in again any time.', 6);
    }
  }

  // ---------------------------------------------------------------------------
  // Drawing
  // ---------------------------------------------------------------------------
  function draw(dt, bare) {
    beams.length = dots.length = 0;
    const meshes = { ship: [], funnel: [], missile: [], slug: [], crate: [], node: [], core: [] };
    let cam, f = fov();
    if (mode === 'title') {
      const c = UV.cinema(def, time, W > 1500 ? -0.27 : W > 900 ? -0.34 : 0);     // clear of the words, which take more of a small screen
      if (W <= 900) c.basis = UV.basis(Math.atan2(-c.cam[0], -c.cam[2]), Math.atan2(-c.cam[1], 21) - 0.24, -0.13);
      view.basis = c.basis; view.eye = [0, 0, 0]; cam = c.cam;
      f = 2 * Math.atan(baseTan() * 0.92);
    } else {
      const jolt = shake * shake;
      view.basis = UV.basis(yaw + (Math.random() - 0.5) * jolt * 0.05, pitch + (Math.random() - 0.5) * jolt * 0.05, roll * 0.55);
      const B = view.basis, playing = mode === 'defend' || mode === 'over', back = playing ? 15 : 13 + clamp(speed / 15) * 2.5;
      view.eye = add(add(add([0, 0, 0], B[2], -back), B[1], playing ? 4.9 : 3.9), B[0], -steer.x * 1.2);
      if (fall && fall.phase === 'in') view.eye = add(view.eye, B[2], -clamp(fall.t / fall.T) * 5);
      cam = add(pos, view.eye, 1 / SHIP);
      const lean = playing ? 0.42 : 0.30, tz = baseTan() * W / H;
      const sYaw = playing ? Math.atan(steer.x * tz) * 0.8 : steer.x * lean, sPitch = playing ? Math.atan(steer.y * baseTan()) * 0.75 + 0.06 : steer.y * lean;
      shipBasis = UV.basis(yaw + sYaw, clamp(pitch + sPitch, -1.5, 1.5), roll - steer.x * 0.55);
      if (mode !== 'over') {
        put(meshes.ship, shipBasis, 1, [0, 0, 0], LIME, 1);
        const push = clamp(speed / 15) + (thrusting ? 0.5 : 0.14) + (playing ? 0.3 : 0), flick = 0.9 + Math.random() * 0.2;
        for (const s of [-1, 1]) {
          const n = add(add([0, 0, 0], shipBasis[0], 0.46 * s), shipBasis[2], -2.0);
          beam(n, add(n, shipBasis[2], -(0.8 + push * 3.4) * flick), 0.14, 0.02, LIME, 1.5 + push * 1.3); beam(n, add(n, shipBasis[2], -(0.6 + push * 2) * flick), 0.06, 0.02, WHITE, 2.4);
          glow(n, 0.5 + push * 0.4, LIME, 0.7);
        }
        moveFunnels(dt);
        funnels.forEach(q => { put(meshes.funnel, facing(q.dir || shipBasis[2], clock), 1.05, q.p, q.charge < 1 ? AMBER : LIME, 0.35 + q.charge * 0.65); const t = add(q.p, norm(q.dir || shipBasis[2]), -0.62); if (q.state !== 'home') beam(t, add(t, norm(q.dir), -1.6), 0.09, 0.01, LIME, 3); });
      }
      if (G) for (const e of G.foes) {
        const p = local(e.p), v = local(e.v), far = clamp(e.p[2] / 160, 1, 2.6);
        if (e.kind === 'core') { put(meshes.core, facing(norm(local([0, 0, -1])), e.spin), 3.1, p, e.open ? RED : AMBER, e.open ? 2.2 + Math.sin(clock * 9) * 0.8 : 0.8); glow(p, e.open ? 46 : 20, e.open ? RED : AMBER, 0.55); }
        else if (e.kind === 'node') { put(meshes.node, facing(norm(local([0, 0, -1])), e.spin), 3.0, p, AMBER, e.hp > 1 ? 1.2 : 3); glow(p, 9, AMBER, 0.8); }
        else {
          const c = e.kind === 'slug' ? WHITE : AMBER;
          put(meshes[e.kind], facing(v, e.spin + e.t * (e.kind === 'crate' ? 0.9 : 3)), (e.kind === 'crate' ? 3.2 : 1.35) * far, p, c, 1);
          const tail = add(p, norm(v), (e.kind === 'crate' ? -5 : -1.8) * far); glow(tail, (e.kind === 'crate' ? 11 : 6) * far * 0.8, c, 1.5);
          for (let i = 1; i < e.trail.length; i++) { const k = i / e.trail.length; beam(local(e.trail[i - 1]), local(e.trail[i]), 0.55 * k * far * 0.6, 0.55 * k * far * 0.6, c, 0.9 * k * k); }
        }
      }
      const rate = mode === 'warp' ? Math.min(560, speed * 9) : mode === 'fall' ? speed * 7 : playing ? 15 : speed * 7;
      drawDust(view.basis[2], FN.reduced ? Math.min(rate, 20) : rate, dt, view.eye);
      drawSparks(dt);
    }
    view.tan = Math.tan(f / 2);
    const L = norm(add(norm(pos.map(x => -x)), view.basis[1], 0.55));
    R.render({ cam, basis: view.basis, fov: f, time, eye: view.eye, light: add(L, view.basis[2], -0.45), meshes, beams, dots, fx, shade: bare ? null : [shade.tall / H, shade.head, shade.panel, 0] });
  }

  const css = getComputedStyle(document.documentElement);
  const lime = css.getPropertyValue('--lime').trim() || '#d2f768';
  let panels = [], panelsAt = -1;
  function drawHud(dt) {
    ctx.clearRect(0, 0, W, H);
    // World labels: nearest first. One without room for its name keeps only its dot, and none sits under a panel.
    const show = mode === 'fly' || mode === 'warp', placed = [];
    if (show) {
      if (Math.abs(clock - panelsAt) > 0.2) {
        panelsAt = clock;
        panels = [$('uv-chart'), $('uv-card')].filter(el => el.id === 'uv-chart' || near).map(el => el.getBoundingClientRect());
      }
      const covered = (x, y, w) => panels.some(r => x + w > r.left - 6 && x < r.right + 6 && y > r.top - 12 && y < r.bottom + 12);
      const spot = (at, size) => { const p = add(at, pos, -1).map(x => x * SHIP), d = len(p) / SHIP; return { s: toScreen(p), d, r: size / d / view.tan * H / 2 }; };
      const list = def.worlds.map((w, i) => ({ w, i, ...spot(w.pos, w.size) })).sort((a, b) => a.d - b.d), solid = list.concat(spot([0, 0, 0], 2.6));
      const hidden = o => solid.some(q => q.d < o.d && q.s.z > 0 && Math.hypot(q.s.x - o.s.x, q.s.y - o.s.y) < q.r);
      for (const o of list) {
        const tag = tags[o.i], x = o.s.x, y = o.s.y - Math.min(H * 0.3, o.r) - 12;
        const on = o.s.z > 0 && x > 10 && x < W - 10 && o.s.y > 70 && o.s.y < H - 50 && o.w !== near && !(warp && u01() > 0.05 && u01() < 0.95) && !hidden(o) && !covered(x, y, 8);
        tag.classList.toggle('on', on);
        if (!on) continue;
        const room = Math.min(o.w.name.length * 7.05, W >= 900 ? 210 : 150) + 61;    // the name, its dot and its distance
        const wide = x + room < W && !covered(x, y, room) && !placed.some(q => x < q.x + q.room && q.x < x + room && Math.abs(q.y - y) < 26);
        if (wide) placed.push({ x, y, room });
        tag.classList.toggle('mini', !wide);
        tag.style.transform = 'translate(' + x.toFixed(1) + 'px,' + y.toFixed(1) + 'px)';
        const text = o.d.toFixed(0) + ' r'; if (tag.children[2].textContent !== text) tag.children[2].textContent = text;
      }
    } else tags.forEach(t => t.classList.remove('on'));

    if (mode !== 'defend' || !G) return;
    const ax = (G.aim.x * 0.5 + 0.5) * W, ay = (0.5 - G.aim.y * 0.5) * H, n = funnels.length;
    ctx.lineCap = 'round';
    // what is about to arrive
    for (const e of G.foes) {
      const p = toScreen(local(e.p)); if (p.z < 2) continue;
      if (e.T && e.T - e.t < 1.7) {
        const k = clamp((e.T - e.t) / 1.7); ctx.strokeStyle = 'rgba(255,170,90,' + (0.9 - k * 0.6) + ')'; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.arc(p.x, p.y, 14 + k * 46, 0, TAU); ctx.stroke();
      }
      if (e.marks) {
        const r = Math.max(13, (e.kind === 'crate' || e.kind === 'node' ? 4 : e.kind === 'core' ? 17 : 2) / p.z * H / view.tan / 2 + 7), a = clock * 2.2;
        ctx.strokeStyle = lime; ctx.lineWidth = 2;
        for (let i = 0; i < 4; i++) { ctx.beginPath(); ctx.arc(p.x, p.y, r, a + i * TAU / 4, a + i * TAU / 4 + 0.75); ctx.stroke(); }
        ctx.globalAlpha = 0.28; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(p.x, p.y); ctx.stroke(); ctx.globalAlpha = 1;
        if (e.marks > 1) { ctx.fillStyle = lime; ctx.font = '500 11px "JetBrains Mono",monospace'; ctx.fillText('×' + e.marks, p.x + r + 4, p.y + 4); }
      }
    }
    if (G.boss && !G.boss.dead) {
      const all = 8 * (1 + Math.min(3, G.wave / 5)) + HP.core + G.wave / 5 * 4, left = G.boss.hp + G.boss.nodes.reduce((sum, e) => sum + (e.dead ? 0 : e.hp), 0), w = Math.min(320, W * 0.6);
      ctx.fillStyle = 'rgba(241,242,233,.18)'; ctx.fillRect(W / 2 - w / 2, 76, w, 3);
      ctx.fillStyle = '#ffb25e'; ctx.fillRect(W / 2 - w / 2, 76, w * left / all, 3);
    }
    // the reticle: one arc for each funnel
    const rad = mouse.touch ? 50 : 40, free = funnels.filter(q => q.state === 'home' && q.charge >= 1).length;
    for (let i = 0; i < n; i++) {
      const a = -Math.PI / 2 + i / n * TAU + 0.05, b = a + TAU / n - 0.1;
      ctx.strokeStyle = i < G.locks.length ? lime : i < free ? 'rgba(241,242,233,.75)' : 'rgba(241,242,233,.2)'; ctx.lineWidth = i < G.locks.length ? 4 : 1.6;
      ctx.beginPath(); ctx.arc(ax, ay, rad + (G.hold ? 0 : 4), a, b); ctx.stroke();
    }
    ctx.fillStyle = G.hold ? lime : '#f1f2e9'; ctx.beginPath(); ctx.arc(ax, ay, 2, 0, TAU); ctx.fill();
    ctx.textAlign = 'center';
    for (let i = pops.length - 1; i >= 0; i--) {
      const q = pops[i]; q.t += dt;
      if (q.t > 1.1) { pops.splice(i, 1); continue; }
      const s = q.p ? toScreen(local(q.p)) : { x: q.x * W, y: q.y * H }; ctx.globalAlpha = 1 - Math.pow(q.t / 1.1, 3);
      ctx.fillStyle = q.big ? lime : '#f1f2e9'; ctx.font = (q.p ? '600 13px' : '600 20px') + ' "JetBrains Mono",monospace'; ctx.fillText(q.text, s.x, s.y - 20 - q.t * 26);
    }
    ctx.globalAlpha = 1; ctx.textAlign = 'left';
  }
  const u01 = () => (warp ? warp.t / warp.T : 0);

  // ---------------------------------------------------------------------------
  // The loop
  // ---------------------------------------------------------------------------
  function resize() {
    const r = stage.getBoundingClientRect(); W = Math.max(2, Math.round(r.width)); H = Math.max(2, Math.round(r.height));
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5, Math.sqrt(3.7e6 / (W * H))), hd = Math.min(window.devicePixelRatio || 1, 2);
    R.resize(Math.round(W * dpr), Math.round(H * dpr));
    hud.width = Math.round(W * hd); hud.height = Math.round(H * hd); ctx.setTransform(hd, 0, 0, hd, 0, 0);
    shade.tall = document.querySelector('.site-head').offsetHeight;
    dirty = true;
  }

  function step(dt) {
    const typing = document.querySelector('.console.is-open');
    clock += dt;
    // With reduced motion the scenery holds still; things only move because someone moved them.
    if (!FN.reduced || mode === 'defend' || (mode === 'fly' && !parked)) time += dt;
    if (hintLeft > 0 && !(hintLeft = Math.max(0, hintLeft - dt))) $('uv-hint').classList.remove('on');
    if (bannerLeft > 0 && !(bannerLeft = Math.max(0, bannerLeft - dt))) $('uv-banner').classList.remove('on');
    fx.flash *= Math.exp(-dt * 2.6); if (fx.flash < 0.004) fx.flash = 0;
    fx.hurt *= Math.exp(-dt * 2.4); if (fx.hurt < 0.004) fx.hurt = 0;
    shake *= Math.exp(-dt * 3.4);
    if (!fall && fx.fade > 0) fx.fade = Math.max(0, fx.fade - dt * (mode === 'title' ? 0.8 : 1.4));
    const ease = FN.reduced ? 1 : 1 - Math.exp(-dt * 5);
    shade.head = lerp(shade.head, mode === 'defend' ? 0 : 1, ease); shade.panel = lerp(shade.panel, mode === 'over' ? 1 : 0, ease);
    if (mode === 'warp' && warp) warpUpdate(dt);
    else if (mode === 'fall' && fall) fallUpdate(dt);
    else if (mode === 'fly') flyUpdate(dt);
    else if (mode === 'defend' && G) { if (typing || G.pause) dt = 0; else gameUpdate(dt); }
    sound.flight(mode === 'title' ? 0 : clamp(speed / 18), mode === 'fall' && fall && fall.phase === 'in' ? clamp(fall.t / fall.T) : 0);
    return dt;
  }

  let last = 0, raf = 0, warm = 0;
  function frame(now) {
    raf = requestAnimationFrame(frame);
    const gap = last ? now - last : 16.7; last = now;
    if (!R.prepare()) {
      if (R.failed) { giveUp('The universe did not start on this graphics driver, but everything in it is a real page. Here is the chart.'); return; }
      ready = false;
      if (fall) fall.t += Math.min(0.05, gap / 1000);
      return;
    }
    if (warm < 3) {
      // Two frames behind the loading line, still faded to black and one of them in flight, so the
      // graphics driver does its compiling now. Then nothing starts until the card is through them.
      if (warm < 2) { const was = mode; if (warm) mode = 'fly'; draw(0); mode = was; warm++; }
      else if (R.settled()) warm = 3;
      return;
    }
    if (!ready) { ready = true; dirty = true; wayBack(near); stage.classList.add('is-ready'); if (pending) { const p = pending; pending = null; p(); } }
    const still = FN.reduced && (mode === 'title' || (mode === 'fly' && parked)) && !dirty && !fx.fade && !fx.flash && !hintLeft && !bannerLeft;
    if (still) return;
    if (!FN.reduced || mode !== 'title') R.pace(gap);
    dirty = false;
    const dt = step(Math.min(0.05, gap / 1000));
    draw(dt); drawHud(dt);
  }
  function wake() { if (!raf && !document.hidden && !lost && !body.classList.contains('uv-flat')) { last = 0; raf = requestAnimationFrame(frame); } }
  function rest() { cancelAnimationFrame(raf); raf = 0; }
  // The picture is gone for good: leave the plain page, silent and with its links working.
  function giveUp(reason) { lost = true; ready = false; rest(); sound.set(false); noWorld(reason); }
  document.addEventListener('visibilitychange', () => { sound.hush(document.hidden); if (document.hidden) { pauseGame(true); keys.clear(); mouse.down = false; rest(); } else wake(); });
  canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); giveUp('The graphics driver let go of the universe. Reload to go back in, or use the chart.'); });
  FN.on('motion', () => { dirty = true; });

  // ---------------------------------------------------------------------------
  // Hands
  // ---------------------------------------------------------------------------
  const place = event => {
    const r = stage.getBoundingClientRect();
    mouse.x = event.clientX - r.left; mouse.y = event.clientY - r.top; mouse.touch = event.pointerType !== 'mouse';
    if (G) { const lift = mouse.touch ? 54 : 0; G.aim.x = clamp((mouse.x / W - 0.5) * 2, -1, 1); G.aim.y = clamp((0.5 - (mouse.y - lift) / H) * 2, -1, 1); }
  };
  hud.addEventListener('pointerdown', event => {
    if (event.button || (mouse.down && event.pointerId !== mouse.id)) return;
    pauseGame(false);
    mouse.id = event.pointerId; place(event); mouse.down = true; mouse.sx = mouse.x; mouse.sy = mouse.y; mouse.moved = 0; mouse.inside = true;
    try { hud.setPointerCapture(event.pointerId); } catch (e) { /* synthetic events */ }
    stage.focus({ preventScroll: true });
  });
  hud.addEventListener('pointermove', event => { if (mouse.down && event.pointerId !== mouse.id) return; place(event); mouse.inside = true; mouse.moved = Math.max(mouse.moved, Math.hypot(mouse.x - mouse.sx, mouse.y - mouse.sy)); if (parked && mouse.down && mouse.moved > 24) release(); });
  const up = event => {
    if (event.pointerId !== mouse.id || !mouse.down) return;
    mouse.down = false;
    if (event.type === 'pointerup' && mode === 'fly' && mouse.moved < 8) {
      let hit = null;                // a tap on a world goes there; a tap on nothing takes the helm back
      for (const w of def.worlds) { const p = add(w.pos, pos, -1).map(x => x * SHIP), s = toScreen(p); if (s.z > 0 && Math.hypot(s.x - mouse.x, s.y - mouse.y) < Math.max(26, w.size * SHIP / s.z / view.tan * H / 2) && (!hit || s.z < hit.z)) hit = { z: s.z, w }; }
      if (hit && hit.w !== (parked && parked.world)) goTo(hit.w.id); else if (parked) release();
    }
  };
  hud.addEventListener('pointerup', up); hud.addEventListener('pointercancel', up);
  hud.addEventListener('pointerleave', () => { if (!mouse.down) mouse.inside = false; });
  hud.addEventListener('contextmenu', event => event.preventDefault());

  addEventListener('keydown', event => {
    const t = event.target;
    if (lost || event.metaKey || event.ctrlKey || event.altKey || (t.closest && t.closest('input,textarea,.console,.site-menu'))) return;
    const key = event.key.toLowerCase(), control = t.closest && t.closest('a,button,summary');
    if (control && (key === ' ' || key === 'enter')) return;
    if (G && G.pause && key !== 'escape' && key !== 'm') pauseGame(false);
    if (key === 'escape') { if (mode === 'defend' && !G.pause) pauseGame(true); else if (mode === 'defend' || mode === 'over') quitGame(); else if (mode === 'fly' || mode === 'warp') { straighten(); parked = null; setMode('title'); $('uv-go').focus({ preventScroll: true }); } return; }
    if (mode === 'title' || mode === 'over') return;
    if (/^(arrow(up|down|left|right)| |w|a|s|d|shift)$/.test(key)) { keys.add(key); if (key !== 'shift') event.preventDefault(); dirty = true; return; }
    if (event.repeat) return;
    if (key === 'm') toggleSound();
    else if (mode === 'defend') return;
    else if (key === 'n') nextWorld();
    else if (key === 'f') fallIn();
    else if (key === 'i') startGame();
    else if (key === 'p') photo();
    else if (key === 'enter' && near) $('uv-land').click();
  });
  addEventListener('keyup', event => { keys.delete(event.key.toLowerCase()); });
  addEventListener('blur', () => { keys.clear(); mouse.boost = false; pauseGame(true); });

  // Sound starts only when someone asks for it, and the choice is remembered.
  function setSound(value) {
    const on = sound.set(value);
    document.querySelectorAll('[data-uv-sound]').forEach(b => { b.setAttribute('aria-pressed', String(on)); b.querySelector('b').textContent = on ? 'on' : 'off'; });
    store.set('fn-sound', on);
  }
  const toggleSound = () => setSound(!sound.on);
  if (!sound.available) document.querySelectorAll('[data-uv-sound]').forEach(b => { b.hidden = true; });
  document.querySelectorAll('[data-uv-sound]').forEach(b => b.addEventListener('click', toggleSound));

  function photo() {
    if (!ready) return;
    // Drawn and copied in one go, so the frame is still there to copy. At full quality, just once.
    const was = R.scale; R.scale = 1; draw(0, true); R.scale = was;
    FN.saveImage(canvas, 'universe-' + FN.seed, 'Universe ' + FN.seed + (near ? ' · ' + near.name : ''));
  }

  let pending = null;
  const whenReady = run => { if (ready) run(); else pending = run; };
  const click = (id, run) => $(id).addEventListener('click', run);
  // A remembered "on" can only take effect inside a click, so the ways in are where it is honoured.
  const first = run => () => { if (store.get('fn-sound', false) && !sound.on) setSound(true); whenReady(run); };
  click('uv-go', first(() => enter()));
  click('uv-defend', first(startGame));
  click('uv-again', first(startGame));
  click('uv-leave', quitGame);
  click('uv-quit', quitGame);
  click('uv-range', first(startGame));
  click('uv-fall', first(fallIn));
  click('uv-next', nextWorld);
  click('uv-photo', photo);
  click('uv-copy', () => FN.copy(G ? G.link : FN.link(), 'Challenge link copied'));
  click('uv-daily', first(() => { if (FN.seed !== today()) { FN.setSeed(today()); whenReady(startGame); } else startGame(); }));
  document.querySelectorAll('#uv-chart [data-go]').forEach(b => b.addEventListener('click', first(() => { goTo(b.dataset.go); })));
  const boost = $('uv-boost');
  boost.addEventListener('pointerdown', e => { mouse.boost = true; boost.setPointerCapture(e.pointerId); });
  ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(n => boost.addEventListener(n, () => { mouse.boost = false; }));
  boost.addEventListener('contextmenu', e => e.preventDefault());

  if (W < 900 && innerWidth < 900) $('uv-chart').open = false;
  showDare();
  const hash = location.hash.slice(1);
  if (beat() || hash === 'defend') $('uv-defend').focus({ preventScroll: true });
  else if (hash === 'fly') pending = () => enter();
  else if (UV.WORLDS.some(w => w.id === hash)) pending = () => goTo(hash);
  // A link in the chart leaves from the world it belongs to, wherever the ship is.
  document.querySelectorAll('#uv-chart a').forEach(a => a.addEventListener('click', () => wayBack(def.worlds.find(w => w.href === a.getAttribute('href')))));

  // For the console, and for anyone poking about.
  FN.universe = {
    go: goTo, worlds: UV.WORLDS.map(w => w.id), fall: fallIn, defend: () => whenReady(startGame), photo,
    get mode() { return mode; }, screen: e => toScreen(local(e.p)), get quality() { return R.scale; }, set quality(v) { R.scale = v; }, get game() { return G; },
    // Runs the simulation forward without waiting for the screen (tests, stills).
    advance(seconds, each) { if (!ready) return false; for (let t = 0; t < seconds; t += 1 / 60) { step(1 / 60); if (each) each(); if (seconds - t < 1.3) { draw(1 / 60); drawHud(1 / 60); } else if (mode === 'defend') moveFunnels(1 / 60); } draw(0); drawHud(0); return true; },
    pause: rest, resume: wake
  };

  setMode('title');
  resize();
  if ('ResizeObserver' in window) new ResizeObserver(resize).observe(stage); else addEventListener('resize', resize);
  wake();
})();
