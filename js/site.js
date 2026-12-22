// Field Notes — shared behaviour for every page.
//
// Owns the "universe seed" (one string that drives all generative art on the
// site), the header and status bar, scroll reveals, and the lazy-loaded console.
// Exposes a small API on window.FN for the other scripts.

(() => {
  'use strict';

  const doc = document, root = doc.documentElement;
  const $ = (sel, el = doc) => el.querySelector(sel);
  const $$ = (sel, el = doc) => Array.from(el.querySelectorAll(sel));
  const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));

  // ---------------------------------------------------------------------------
  // Seeded randomness
  // ---------------------------------------------------------------------------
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

  function mulberry(a) {
    return () => {
      a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  const ADJECTIVES = ['quiet', 'strange', 'lucid', 'feral', 'velvet', 'hollow', 'amber', 'lunar', 'static', 'tidal', 'brittle', 'golden', 'patient', 'restless', 'silent', 'wild', 'slow', 'bright', 'distant', 'hidden', 'liquid', 'vivid', 'pale', 'sudden', 'gentle', 'burning', 'frozen', 'drifting', 'electric', 'ancient', 'tender', 'infinite'];
  const NOUNS = ['lattice', 'orbit', 'manifold', 'drift', 'signal', 'basin', 'vector', 'field', 'cascade', 'horizon', 'engine', 'garden', 'tensor', 'harbor', 'mirror', 'comet', 'river', 'kernel', 'prism', 'ember', 'canyon', 'meadow', 'photon', 'tide', 'spiral', 'archive', 'lantern', 'glacier', 'monsoon', 'fractal', 'pendulum', 'atlas'];

  const cleanSeed = value => (String(value || '').toLowerCase().match(/[a-z0-9][a-z0-9-]{0,38}/) || [''])[0];

  function freshSeed() {
    const r = mulberry((Date.now() ^ (Math.random() * 0xffffffff)) >>> 0);
    const pick = list => list[Math.floor(r() * list.length)];
    return pick(ADJECTIVES) + '-' + pick(NOUNS) + '-' + String(Math.floor(r() * 100)).padStart(2, '0');
  }

  const store = {
    get(key) { try { return sessionStorage.getItem(key); } catch (e) { return null; } },
    set(key, value) { try { sessionStorage.setItem(key, value); } catch (e) { /* private mode */ } }
  };

  const params = new URLSearchParams(location.search);
  const fromUrl = cleanSeed(params.get('seed'));
  let seed = fromUrl || cleanSeed(store.get('fn-seed')) || freshSeed();
  store.set('fn-seed', seed);

  const listeners = {};
  const motionQuery = matchMedia('(prefers-reduced-motion: reduce)');
  let reduced = motionQuery.matches;
  const FN = window.FN = {
    get seed() { return seed; },
    shared: !!fromUrl,
    // Live: the preference can be switched while the page is open ('motion' fires when it is).
    // Kept in a variable on purpose. Animation loops read this every frame, and in Chromium
    // reading .matches before the change event is delivered makes the browser drop the event.
    get reduced() { return reduced; },
    hash, clamp,
    rng(salt) { return mulberry(hash(seed + '/' + (salt || ''))); },
    on(name, fn) { (listeners[name] = listeners[name] || []).push(fn); },
    emit(name, detail) { (listeners[name] || []).forEach(fn => { try { fn(detail); } catch (e) { console.error(e); } }); },
    setSeed(next, opts) {
      next = cleanSeed(next);
      if (!next || next === seed) return seed;
      seed = next;
      store.set('fn-seed', seed);
      if (!opts || opts.url !== false) {
        const url = new URL(location.href);
        url.searchParams.set('seed', seed);
        history.replaceState(history.state, '', url);
      }
      FN.emit('seed', seed);
      return seed;
    },
    reroll() { return FN.setSeed(freshSeed()); },
    link() {
      const url = new URL(location.href);
      url.searchParams.set('seed', seed);
      return url.href;
    },
    status(text) { const el = $('#sb-info'); if (el) el.textContent = text; },
    toast(text) {
      let el = $('.toast');
      if (!el) { el = doc.createElement('div'); el.className = 'toast'; el.setAttribute('role', 'status'); doc.body.appendChild(el); }
      el.textContent = text;
      requestAnimationFrame(() => el.classList.add('on'));
      clearTimeout(FN._toast);
      FN._toast = setTimeout(() => el.classList.remove('on'), 1900);
    },
    // Download a canvas as a PNG with a caption strip underneath. The PNG is encoded
    // off the main thread, so this returns a promise: true once the download has been
    // handed to the browser, false if the image could not be made.
    saveImage(source, name, caption) {
      const W = source.width;
      const bar = Math.round(Math.max(40, W * 0.032));
      const pad = bar * 0.45, size = Math.round(bar * 0.3);
      const mono = px => '500 ' + px + 'px "JetBrains Mono", monospace';
      const text = String(caption || '').toUpperCase(), site = 'ALEXANDERDALY.GITHUB.IO';
      const out = doc.createElement('canvas');
      const c = out.getContext('2d');
      c.font = mono(size);
      // One row while the caption and the credit both fit beside the mark. On a narrow image
      // the caption moves underneath instead, on lines of its own (split at its separator when
      // one line cannot hold it), so the two never share pixels and nothing runs off the edge.
      const oneRow = bar * 1.7 + c.measureText(text).width + size * 2 + c.measureText(site).width + pad <= W;
      const below = oneRow || !text ? [] : c.measureText(text).width <= W - pad * 2 ? [text] : text.split(' · ');
      const step = Math.round(size * 1.7);
      out.width = W;
      out.height = source.height + bar + (below.length ? below.length * step + Math.round(size * 0.6) : 0);
      c.fillStyle = '#10120f'; c.fillRect(0, 0, out.width, out.height);
      c.drawImage(source, 0, 0);
      const mid = source.height + bar / 2;
      c.textBaseline = 'middle';
      c.font = '800 ' + Math.round(bar * 0.52) + 'px Inter, sans-serif';
      c.fillStyle = '#d2f768'; c.fillText('ad.', pad, mid);
      const markEnd = pad + c.measureText('ad.').width;
      c.fillStyle = '#a6ad9e';
      // Draws a line at the caption size, or smaller if that is what it takes to fit the room.
      const line = (str, x, y, room, fromRight) => {
        c.font = mono(size);
        const w = c.measureText(str).width;
        if (w > room) c.font = mono(Math.max(1, Math.floor(size * room / w * 100) / 100));
        c.fillText(str, fromRight ? x - c.measureText(str).width : x, y);
      };
      if (oneRow) line(text, bar * 1.7, mid, W, false);
      line(site, W - pad, mid, W - pad - markEnd - size, true);
      below.forEach((part, i) => line(part, pad, source.height + bar + i * step + step / 2, W - pad * 2, false));
      return new Promise(resolve => out.toBlob(blob => {
        if (!blob) { FN.toast('Could not save the image'); resolve(false); return; }
        const a = doc.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = String(name || 'field-notes').replace(/[^a-z0-9-]+/gi, '-') + '.png';
        doc.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 4000);
        FN.toast('Image saved');
        resolve(true);
      }, 'image/png'));
    },
    copy(text, message) {
      const done = () => FN.toast(message || 'Link copied');
      if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(text).then(done, () => FN.toast('Copy failed'));
      const area = doc.createElement('textarea');
      area.value = text; area.style.cssText = 'position:fixed;opacity:0';
      doc.body.appendChild(area); area.select();
      // execCommand reports a refused copy by returning false, not by throwing.
      let copied = false;
      try { copied = doc.execCommand('copy'); } catch (e) { copied = false; }
      if (copied) done(); else FN.toast('Copy failed');
      area.remove();
    }
  };

  // Anything that animates listens for 'motion' and settles or wakes to match.
  const motionChanged = () => { reduced = motionQuery.matches; FN.emit('motion', reduced); };
  if (motionQuery.addEventListener) motionQuery.addEventListener('change', motionChanged);
  else if (motionQuery.addListener) motionQuery.addListener(motionChanged);

  // ---------------------------------------------------------------------------
  // The way home
  // ---------------------------------------------------------------------------
  // There are two ways into this site, the front page and the universe, and home is the one
  // used last. So the logo takes someone who has been flying back to the world they left, and
  // everyone else to the front page. The universe is forgotten again after a day.
  const IN_ORBIT = /^\/universe\.html(#[a-z]{1,16})?$/;
  const page = location.pathname.replace(/index\.html$/, '');
  FN.cameFrom = path => { try { localStorage.setItem('fn-way-in', JSON.stringify([path, Date.now()])); } catch (e) { /* private mode */ } };

  function wayHome() {
    try {
      const [path, at] = JSON.parse(localStorage.getItem('fn-way-in'));
      if (IN_ORBIT.test(path) && Date.now() - at < 864e5) return path;
    } catch (e) { /* nothing kept */ }
    return '/';
  }
  function pointHome() {
    if (page === '/' || page === '/universe.html') return;
    const home = wayHome(), flown = home !== '/', logo = $('.brand'), fly = $('.head-fly');
    $$('.brand,[data-home]').forEach(a => { a.href = home; });
    if (logo) logo.setAttribute('aria-label', 'Alexander Daly, ' + (flown ? 'back to the universe' : 'home'));
    if (fly) { fly.href = flown ? home : '/universe.html'; fly.textContent = flown ? 'Back to orbit' : 'Fly the universe'; }
  }
  const arrive = () => { if (page === '/') FN.cameFrom('/'); pointHome(); };
  arrive();
  addEventListener('pageshow', event => { if (event.persisted) arrive(); });     // Back can bring a page back as it was
  addEventListener('storage', event => { if (event.key === 'fn-way-in') pointHome(); });

  // ---------------------------------------------------------------------------
  // A click while one page fades into the next
  // ---------------------------------------------------------------------------
  // For that half second the browser shows pictures of the page and gives every click to the
  // root element, so a quick visitor's click did nothing. Now the press ends the fade, and the
  // click goes on to what was pressed.
  const under = event => doc.elementFromPoint(event.clientX, event.clientY);
  let pressed = null;
  addEventListener('pointerdown', event => {
    const fade = doc.activeViewTransition;
    pressed = null;
    if (!fade || event.target !== root || event.button) return;
    fade.ready.catch(() => {});                         // ending it early is fine
    fade.skipTransition();
    pressed = under(event);
  }, true);
  addEventListener('click', event => {
    const target = pressed;
    pressed = null;
    if (event.target !== root || !target || target === root || target !== under(event)) return;
    target.dispatchEvent(new MouseEvent('click', event));
  }, true);

  // ---------------------------------------------------------------------------
  // Header: solid once scrolled, tucks away on the way down
  // ---------------------------------------------------------------------------
  const head = $('.site-head');
  const bar = $('.statusbar');
  let lastY = scrollY, ticking = false;

  function onScroll() {
    ticking = false;
    const y = scrollY;
    if (head) {
      head.classList.toggle('is-stuck', y > 24);
      const menuOpen = root.classList.contains('menu-open');
      if (y > lastY + 4 && y > 260 && !menuOpen && !head.contains(doc.activeElement)) head.classList.add('is-away');
      else if (y < lastY - 4 || y < 260) head.classList.remove('is-away');
    }
    lastY = y;
    if (bar) {
      const span = root.scrollHeight - innerHeight;
      bar.style.setProperty('--read', span > 0 ? clamp(y / span).toFixed(4) : 0);
    }
    scrubManifesto();
  }
  addEventListener('scroll', () => { if (!ticking) { ticking = true; requestAnimationFrame(onScroll); } }, { passive: true });
  addEventListener('resize', onScroll);

  // ---------------------------------------------------------------------------
  // Full-screen menu (small screens)
  // ---------------------------------------------------------------------------
  const menuBtn = $('.menu-btn');
  let menu = null;
  function buildMenu() {
    menu = doc.createElement('div');
    menu.className = 'site-menu';
    menu.id = 'site-menu';
    menu.setAttribute('role', 'dialog');
    menu.setAttribute('aria-modal', 'true');
    menu.setAttribute('aria-label', 'Site menu');
    const links = $$('.site-nav a').map((a, i) => `<a href="${a.getAttribute('href')}"><i>0${i + 1}</i>${a.lastChild.textContent.trim()}</a>`).join('');
    menu.innerHTML = `<button class="menu-close" type="button">Close</button><nav aria-label="Menu"><a href="/"><i>00</i>Home</a>${links}<a href="/universe.html"><i>05</i>Universe</a></nav>` +
      `<div class="site-menu-foot"><span>Universe <span data-seed-label>${seed}</span></span><span><a href="https://x.com/0xHondo" target="_blank" rel="noopener noreferrer">X</a> · <a href="https://github.com/AlexanderDaly" target="_blank" rel="noopener noreferrer">GitHub</a></span></div>`;
    doc.body.appendChild(menu);
    $('.menu-close', menu).addEventListener('click', () => toggleMenu(false));
    menu.addEventListener('keydown', event => {
      if (event.key !== 'Tab') return;
      const items = $$('a,button', menu);
      const first = items[0], last = items[items.length - 1];
      if (event.shiftKey && doc.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && doc.activeElement === last) { event.preventDefault(); first.focus(); }
    });
  }
  function toggleMenu(open) {
    if (!menu) buildMenu();
    root.classList.toggle('menu-open', open);
    menuBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
    doc.body.style.overflow = open ? 'hidden' : '';
    // The menu is visibility:hidden until it opens, so focus can only move once the class is on.
    requestAnimationFrame(() => {
      menu.classList.toggle('is-open', open);
      if (open) $('.menu-close', menu).focus(); else menuBtn.focus();
    });
  }
  addEventListener('keydown', event => {
    if (event.key === 'Escape' && root.classList.contains('menu-open')) toggleMenu(false);
  });
  if (menuBtn) menuBtn.addEventListener('click', () => toggleMenu(!root.classList.contains('menu-open')));

  // ---------------------------------------------------------------------------
  // Status bar
  // ---------------------------------------------------------------------------
  const seedLabels = () => $$('[data-seed-label]').forEach(el => { el.textContent = seed; });
  seedLabels();
  FN.on('seed', seedLabels);
  $$('[data-reroll]').forEach(el => el.addEventListener('click', () => {
    FN.reroll();
    FN.toast('New universe: ' + seed);
  }));
  $$('[data-copy-universe]').forEach(el => el.addEventListener('click', () => FN.copy(FN.link(), 'Universe link copied')));
  $$('[data-copy-link]').forEach(el => el.addEventListener('click', () => FN.copy(el.dataset.copyLink || location.href.split('#')[0])));

  const pos = $('#sb-pos');
  if (pos && matchMedia('(hover: hover)').matches) {
    let px = 0, py = 0, queued = false;
    addEventListener('pointermove', event => {
      px = event.clientX; py = event.clientY;
      if (queued) return;
      queued = true;
      requestAnimationFrame(() => {
        queued = false;
        pos.textContent = 'X ' + String(Math.round(px)).padStart(4, '0') + ' · Y ' + String(Math.round(py + scrollY)).padStart(5, '0');
      });
    }, { passive: true });
  }

  // ---------------------------------------------------------------------------
  // Scroll reveals, counters, decrypting labels
  // ---------------------------------------------------------------------------
  const GLYPHS = '01▒░#%&*+=<>/\\[]{}';
  function decrypt(el) {
    const text = el.dataset.text || (el.dataset.text = el.textContent);
    if (FN.reduced) { el.textContent = text; return; }
    const start = performance.now(), span = 500 + text.length * 22;
    (function step(now) {
      const k = clamp((now - start) / span);
      const solved = Math.floor(k * text.length);
      let out = text.slice(0, solved);
      for (let i = solved; i < text.length; i++) out += text[i] === ' ' ? ' ' : GLYPHS[Math.floor(Math.random() * GLYPHS.length)];
      el.textContent = FN.reduced ? text : out;
      if (k < 1 && !FN.reduced) requestAnimationFrame(step);
    })(start);
  }

  function countUp(el) {
    const target = parseFloat(el.dataset.count);
    const suffix = el.dataset.suffix || '';
    const format = v => Math.round(v).toLocaleString('en-US') + suffix;
    if (!isFinite(target)) return;
    if (FN.reduced) { el.textContent = format(target); return; }
    const start = performance.now();
    (function step(now) {
      const k = clamp((now - start) / 1400);
      el.textContent = format(FN.reduced ? target : target * (1 - Math.pow(1 - k, 4)));
      if (k < 1 && !FN.reduced) requestAnimationFrame(step);
    })(start);
  }

  const revealables = $$('.reveal, .reveal-line, [data-decrypt], [data-count]');
  if ('IntersectionObserver' in window) {
    const io = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        const el = entry.target;
        el.classList.add('in');
        if (el.hasAttribute('data-decrypt')) decrypt(el);
        if (el.hasAttribute('data-count')) countUp(el);
        io.unobserve(el);
      }
    }, { threshold: 0.08, rootMargin: '0px 0px -6% 0px' });
    revealables.forEach(el => io.observe(el));
  } else {
    revealables.forEach(el => el.classList.add('in'));
  }

  // Manifesto: words light up as the paragraph scrolls through the viewport.
  const manifesto = $('[data-scrub]');
  let words = [];
  if (manifesto) {
    const wrapWords = node => {
      for (const child of Array.from(node.childNodes)) {
        if (child.nodeType === 3) {
          const frag = doc.createDocumentFragment();
          child.textContent.split(/(\s+)/).forEach(part => {
            if (!part) return;
            if (/^\s+$/.test(part)) { frag.appendChild(doc.createTextNode(' ')); return; }
            const span = doc.createElement('span');
            span.className = 'w';
            span.textContent = part;
            frag.appendChild(span);
          });
          node.replaceChild(frag, child);
        } else if (child.nodeType === 1) wrapWords(child);
      }
    };
    wrapWords(manifesto);
    words = $$('.w', manifesto);
  }
  function scrubManifesto() {
    if (!words.length) return;
    const r = manifesto.getBoundingClientRect();
    const k = clamp((innerHeight * 0.86 - r.top) / (r.height + innerHeight * 0.3));
    const lit = FN.reduced ? words.length : Math.round(k * words.length * 1.08);
    words.forEach((w, i) => w.classList.toggle('on', i < lit));
  }
  FN.on('motion', scrubManifesto);

  // Marquees loop seamlessly by repeating their content once.
  $$('.marquee-track').forEach(track => {
    track.innerHTML += track.innerHTML;
    $$('span', track).slice(track.children.length / 2).forEach(el => el.setAttribute('aria-hidden', 'true'));
  });

  // Table of contents: mark the section being read.
  const tocLinks = $$('.post-toc a[href^="#"]');
  if (tocLinks.length && 'IntersectionObserver' in window) {
    const map = new Map(tocLinks.map(a => [doc.getElementById(a.getAttribute('href').slice(1)), a]));
    const spy = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        tocLinks.forEach(a => a.classList.remove('is-here'));
        const link = map.get(entry.target);
        if (link) link.classList.add('is-here');
      }
    }, { rootMargin: '-20% 0px -70% 0px' });
    map.forEach((_, heading) => heading && spy.observe(heading));
  }

  // Floating preview for journal rows. It rides just above the row being pointed
  // at (below it when there is no room up there), so it never sits on the title
  // it belongs to, and it follows the pointer sideways.
  const peekRows = $$('[data-peek]');
  if (peekRows.length && matchMedia('(hover: hover)').matches) {
    const peek = doc.createElement('div');
    peek.className = 'peek';
    peek.setAttribute('aria-hidden', 'true');
    doc.body.appendChild(peek);
    let tx = 0, ty = 0, x = 0, y = 0, live = false, current = '', row = null, pointerX = 0, leaving = 0;
    const aim = () => {
      if (!row) return;
      const r = row.getBoundingClientRect(), w = peek.offsetWidth, h = peek.offsetHeight, gap = 14;
      tx = Math.min(innerWidth - w / 2 - 16, Math.max(w / 2 + 16, pointerX + w * 0.3));
      ty = r.top - gap - h < 12 ? r.bottom + gap + h / 2 : r.top - gap - h / 2;
    };
    const follow = () => {
      x += (tx - x) * 0.16; y += (ty - y) * 0.16;
      peek.style.left = x + 'px'; peek.style.top = y + 'px';
      if (live) requestAnimationFrame(follow);
    };
    const hide = () => { peek.classList.remove('on'); live = false; row = null; };
    peekRows.forEach(item => {
      item.addEventListener('pointerenter', event => {
        if (event.pointerType !== 'mouse' || FN.reduced) return;
        clearTimeout(leaving);
        const name = item.dataset.peek;
        if (name !== current) {
          current = name;
          peek.innerHTML = `<canvas data-plate="${name}" data-seed="${item.dataset.peekSeed || name}"></canvas>`;
          if (FN.plates) FN.plates.mount($('canvas', peek));
        }
        const fresh = !live;
        row = item; pointerX = event.clientX; aim();
        if (fresh) { x = tx; y = ty; }            // appear in place; glide only from row to row
        peek.classList.add('on');
        if (!live) { live = true; requestAnimationFrame(follow); }
      });
      item.addEventListener('pointermove', event => { if (row === item) { pointerX = event.clientX; aim(); } });
      // A beat of grace, so sliding from one row to the next glides instead of blinking.
      item.addEventListener('pointerleave', () => { clearTimeout(leaving); leaving = setTimeout(() => { if (row === item) hide(); }, 70); });
    });
    addEventListener('scroll', () => { if (live) aim(); }, { passive: true });
    FN.on('motion', reduced => { if (reduced) hide(); });
  }

  // ---------------------------------------------------------------------------
  // Console (loaded the first time it is opened)
  // ---------------------------------------------------------------------------
  let consoleLoading = null;
  FN.openConsole = () => {
    if (FN.console) return FN.console.toggle();
    if (!consoleLoading) {
      consoleLoading = new Promise((resolve, reject) => {
        const script = doc.createElement('script');
        script.src = '/js/console.js';
        script.onload = resolve; script.onerror = reject;
        doc.head.appendChild(script);
      }).then(() => FN.console && FN.console.toggle(true), () => { consoleLoading = null; FN.toast('Console failed to load'); });
    }
    return consoleLoading;
  };
  $$('[data-console]').forEach(el => el.addEventListener('click', FN.openConsole));
  addEventListener('keydown', event => {
    const typing = /^(input|textarea|select)$/i.test(event.target.tagName) || event.target.isContentEditable;
    const inConsole = event.target.closest && event.target.closest('.console');
    if ((event.key === 'k' || event.key === 'K') && (event.metaKey || event.ctrlKey)) { event.preventDefault(); FN.openConsole(); return; }
    if ((event.key === '`' || event.key === '~') && (!typing || inConsole)) { event.preventDefault(); FN.openConsole(); }
  });

  // A note for people who open DevTools.
  try {
    console.log('%cad.%c  Simple rules. Complex possibilities.\n     Universe: ' + seed + '\n     Press ~ on the page for the console. Try "help".',
      'font:800 28px Inter,sans-serif;color:#d2f768;letter-spacing:-3px', 'font:12px monospace;color:#a6ad9e');
  } catch (e) { /* no console */ }

  onScroll();
})();
