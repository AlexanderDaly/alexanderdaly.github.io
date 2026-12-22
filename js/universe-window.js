// The window on the home page: the visitor's own universe, drawn live behind a headline.
//
// It costs nothing until it is nearly on screen (the renderer is fetched then), stops when
// it leaves, and shows a still picture where WebGL 2 is missing. With reduced motion it
// draws one frame and holds it. The first frame makes the graphics driver compile the
// shader, which can hold the whole page up for a moment, so it waits for a pause in the
// scrolling; the still picture stands in until then.

(() => {
  'use strict';
  const FN = window.FN, root = document.querySelector('.uv-window');
  if (!FN || !root || !('IntersectionObserver' in window)) return;
  const canvas = root.querySelector('canvas');
  let R = null, def = null, raf = 0, last = 0, t = 0, seen = false, loading = false, drawn = false, begun = false, moved = 0;

  function begin() {
    R = window.UV && window.UV.renderer(canvas, { skyOnly: true, start: 4, cube: 512, max: 0.76 });
    if (!R) { canvas.remove(); return; }
    grow(); size();
    if ('ResizeObserver' in window) new ResizeObserver(size).observe(root); else addEventListener('resize', size);
    canvas.addEventListener('webglcontextlost', () => { sleep(); R = null; root.classList.remove('is-live'); });
    wake();
  }
  function grow() { def = window.UV.make(FN); R.setUniverse(def); drawn = false; wake(); }
  function size() {
    if (!R) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 1.25, Math.sqrt(2.4e6 / (root.clientWidth * root.clientHeight)));
    R.resize(Math.max(2, Math.round(root.clientWidth * dpr)), Math.max(2, Math.round(root.clientHeight * dpr)));
    drawn = false; wake();
  }
  function tick(now) {
    raf = 0;
    const gap = last ? now - last : 16; last = now;
    if (R.failed) return;
    if ((begun || performance.now() - moved > 160) && R.prepare()) {
      if (!FN.reduced) { t += Math.min(0.05, gap / 1000); R.pace(gap); }
      const wide = root.clientWidth > 820, view = window.UV.cinema(def, t, wide ? -0.2 : 0);
      // Kept above the middle, clear of the words.
      const c = view.cam; view.basis = window.UV.basis(Math.atan2(-c[0], -c[2]) - (wide ? 0.2 : 0), Math.atan2(-c[1], 21) - 0.13, -0.13);
      if (!wide) view.fov = 1.35;
      R.render({ ...view, time: t, shade: [0, 0, 0, 1] });
      root.classList.add('is-live'); drawn = begun = true;
      if (FN.reduced) return;
    }
    raf = requestAnimationFrame(tick);
  }
  function wake() { if (R && !raf && seen && !document.hidden && !(FN.reduced && drawn)) { last = 0; raf = requestAnimationFrame(tick); } }
  function sleep() { cancelAnimationFrame(raf); raf = 0; }

  new IntersectionObserver(entries => {
    seen = entries[entries.length - 1].isIntersecting;
    if (!seen) { sleep(); return; }
    if (R) { wake(); return; }
    if (loading) return;
    loading = true;
    const script = document.createElement('script');
    script.src = '/js/universe-gl.js'; script.onload = begin;
    document.head.appendChild(script);
  }, { rootMargin: '200px 0px' }).observe(root);
  document.addEventListener('visibilitychange', () => { if (document.hidden) sleep(); else wake(); });
  addEventListener('scroll', () => { moved = performance.now(); }, { passive: true });
  FN.on('seed', () => { if (R) grow(); });
  FN.on('motion', () => { drawn = false; wake(); });
})();
