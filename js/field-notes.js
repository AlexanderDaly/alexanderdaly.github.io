(() => {
  'use strict';
  // The landing hero (particle field and its 2D fallback) lives in hero-field.js.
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
