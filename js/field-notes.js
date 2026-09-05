(() => {
  'use strict';
  const canvas = document.getElementById('field-canvas');
  const preference = matchMedia('(prefers-reduced-motion: reduce)');
  if (canvas) {
    const ctx = canvas.getContext('2d');
    const button = document.getElementById('motion-toggle');
    let paused = preference.matches, visible = true, frame = 0, angle = .4, width = 0, height = 0;
    let pointer = 0, rotation = 0;
    const points = [];
    let x = .1, y = 0, z = 0;
    for (let i = 0; i < 16000; i++) {
      const dt = .005;
      const dx = 10 * (y - x), dy = x * (28 - z) - y, dz = x * y - 8 / 3 * z;
      x += dx * dt; y += dy * dt; z += dz * dt;
      if (i > 500) points.push([x, y, z - 25]);
    }
    function draw() {
      ctx.clearRect(0, 0, width, height);
      const scale = Math.min(width / 66, height / 68);
      const a = angle + rotation, ca = Math.cos(a), sa = Math.sin(a);
      ctx.lineWidth = .5;
      ctx.strokeStyle = '#35402d';
      for (let i = 0; i < 6; i++) {
        ctx.beginPath(); ctx.ellipse(width * .51, height * .49, scale * (8 + i * 5), scale * (8 + i * 5), 0, 0, Math.PI * 2); ctx.stroke();
      }
      ctx.strokeStyle = '#414934'; ctx.setLineDash([2, 7]);
      ctx.beginPath(); ctx.moveTo(0, height * .49); ctx.lineTo(width, height * .49); ctx.moveTo(width * .51, 35); ctx.lineTo(width * .51, height - 65); ctx.stroke(); ctx.setLineDash([]);
      for (let i = 0; i < points.length; i++) {
        const p = points[i], px = p[0] * ca + p[1] * sa, depth = -p[0] * sa + p[1] * ca;
        const perspective = 95 / (95 + depth);
        const sx = width * .51 + px * scale * perspective;
        const sy = height * .49 - (p[2] + depth * .17) * scale * perspective;
        ctx.fillStyle = i % 5 === 0 ? 'rgba(236,255,182,.75)' : `rgba(183,223,94,${.22 + (depth + 32) / 125})`;
        ctx.fillRect(sx, sy, i % 5 === 0 ? 1.45 : .85, i % 5 === 0 ? 1.45 : .85);
      }
    }
    function resize() {
      const r = canvas.getBoundingClientRect(), dpr = Math.min(devicePixelRatio || 1, 2);
      width = r.width; height = r.height; canvas.width = width * dpr; canvas.height = height * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0); draw();
    }
    function tick() {
      frame = 0;
      if (paused || !visible || document.hidden) return;
      angle += .0018; rotation += (pointer - rotation) * .025; draw();
      frame = requestAnimationFrame(tick);
    }
    function sync() {
      cancelAnimationFrame(frame); frame = 0;
      button.textContent = paused ? 'Play motion' : 'Pause motion';
      button.setAttribute('aria-pressed', String(paused));
      if (!paused && visible && !document.hidden) frame = requestAnimationFrame(tick);
    }
    canvas.addEventListener('pointermove', event => { if (!paused) pointer = (event.offsetX / width - .5) * .65; });
    canvas.addEventListener('pointerleave', () => { pointer = 0; });
    button.addEventListener('click', () => { paused = !paused; sync(); });
    preference.addEventListener('change', event => { paused = event.matches; sync(); });
    document.addEventListener('visibilitychange', sync);
    new ResizeObserver(resize).observe(canvas);
    new IntersectionObserver(entries => { visible = entries[0].isIntersecting; sync(); }).observe(canvas);
    resize(); sync();
  }
  document.querySelectorAll('canvas[data-art]').forEach(art => {
    const ctx = art.getContext('2d');
    function render() {
      const r = art.getBoundingClientRect(), dpr = Math.min(devicePixelRatio || 1, 2);
      const w = r.width, h = r.height;
      art.width = w * dpr; art.height = h * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      let seed = 384;
      const random = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
      if (art.dataset.art === 'flow') {
        for (let line = 0; line < 100; line++) {
          ctx.beginPath(); ctx.strokeStyle = `rgba(${line % 3 === 0 ? '224,250,175' : '146,183,105'},${.12 + random() * .5})`; ctx.lineWidth = .7;
          for (let step = 0; step <= 130; step++) {
            const x = step / 130 * w, center = line / 100 * h;
            const y = center + Math.sin(x / w * 7 + line * .033) * 55 * Math.sin(x / w * Math.PI);
            if (!step) ctx.moveTo(x,y); else ctx.lineTo(x,y);
          }
          ctx.stroke();
        }
        for(let i=0;i<500;i++){ctx.fillStyle='rgba(218,250,164,.55)';ctx.fillRect(random()*w,random()*h,1.3,1.3);}
      } else {
        ctx.strokeStyle = '#354339'; ctx.lineWidth = .5;
        for(let x=0;x<w;x+=25){ctx.beginPath();ctx.moveTo(x,0);ctx.lineTo(x,h);ctx.stroke();}
        for(let y=0;y<h;y+=25){ctx.beginPath();ctx.moveTo(0,y);ctx.lineTo(w,y);ctx.stroke();}
        for(let path=0;path<7;path++){
          let x=w*.5,y=h*.5;ctx.beginPath();ctx.moveTo(x,y);ctx.lineWidth=1.2;ctx.strokeStyle=['#cfee7d','#aec9aa','#769486','#dde6c5'][path%4];
          for(let i=0;i<160;i++){const direction=Math.floor(random()*4);x+=direction===0?7:direction===1?-7:0;y+=direction===2?7:direction===3?-7:0;ctx.lineTo(x,y);}ctx.stroke();
          ctx.fillStyle='#d2f768';ctx.beginPath();ctx.arc(x,y,3,0,Math.PI*2);ctx.fill();
        }
      }
    }
    new ResizeObserver(render).observe(art); render();
  });
})();
