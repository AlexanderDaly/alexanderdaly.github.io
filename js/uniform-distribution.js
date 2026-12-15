// Uniform distribution sampler and visualization.
//
// Draws seeded samples from U(0, 1), then renders both a histogram and an
// empirical CDF against their theoretical targets.

(function () {
    'use strict';

    const canvas = document.getElementById('uniform-canvas');
    if (!canvas) return;

    const frame = canvas.parentElement;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) return;
    // The equation caption laid over the frame. On phones it sits along the foot.
    const caption = frame.querySelector('.lab-eq');
    const projectPanel = canvas.closest('[data-project-panel]');
    let projectActive = !projectPanel || !projectPanel.hidden;

    const ui = {
        toggle: document.getElementById('ud-toggle'),
        draw: document.getElementById('ud-draw'),
        reset: document.getElementById('ud-reset'),
        reroll: document.getElementById('ud-reroll'),
        rate: document.getElementById('ud-rate'),
        rateValue: document.getElementById('ud-rate-value'),
        bins: document.getElementById('ud-bins'),
        binsValue: document.getElementById('ud-bins-value'),
        left: document.getElementById('ud-left'),
        leftValue: document.getElementById('ud-left-value'),
        right: document.getElementById('ud-right'),
        rightValue: document.getElementById('ud-right-value'),
        seed: document.getElementById('ud-seed'),
        status: document.getElementById('ud-status'),
        live: document.querySelector('.uniform-live'),
        stats: document.querySelector('[data-lab="uniform"] .lab-stats'),
        samples: document.getElementById('ud-samples'),
        mean: document.getElementById('ud-mean'),
        variance: document.getElementById('ud-variance'),
        observed: document.getElementById('ud-observed'),
        expected: document.getElementById('ud-expected'),
        error: document.getElementById('ud-error')
    };

    let W = 0, H = 0, dpr = 1;
    // How much of the frame's foot the caption covers (0 when it sits at the top).
    let captionFoot = 0;
    // The first samples follow the seed the field holds when the page opens: its own
    // default, or the one a shared link put there (js/lab-share.js fills it in first).
    let rng = makeRng(ui.seed && ui.seed.value);
    let samples = [];
    let counts = [];
    let total = 0;
    let sum = 0;
    let sumSq = 0;
    // Autoplay: run whenever the lab is on screen, unless the visitor prefers reduced motion.
    const motionQuery = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
    let running = !(motionQuery && motionQuery.matches);
    // True while reduced motion, not the visitor, is what stopped the lab.
    let calmed = false;
    // The last answer from the IntersectionObserver, kept apart from tab and panel state.
    let onScreen = true;
    // Autoplay settles after this many samples; pressing Start keeps going.
    const AUTOPLAY_LIMIT = 60000;
    let userStarted = false;
    let visible = projectActive && !document.hidden;
    let rafId = 0;

    function clamp(v, lo, hi) {
        return v < lo ? lo : v > hi ? hi : v;
    }

    function num(el, fallback) {
        const value = parseInt(el && el.value, 10);
        return Number.isFinite(value) ? value : fallback;
    }

    function hashSeed(text) {
        let h = 2166136261;
        const input = String(text || 'uniform-distribution');
        for (let i = 0; i < input.length; i++) {
            h ^= input.charCodeAt(i);
            h = Math.imul(h, 16777619);
        }
        return h >>> 0 || 1;
    }

    function makeRng(seedText) {
        let a = hashSeed(seedText);
        return function () {
            a += 0x6D2B79F5;
            let t = a;
            t = Math.imul(t ^ (t >>> 15), t | 1);
            t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
            return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        };
    }

    function fmt(value, digits) {
        if (!Number.isFinite(value)) return '0.000';
        return value.toFixed(digits == null ? 3 : digits);
    }

    function currentBins() {
        return clamp(num(ui.bins, 20), 6, 40);
    }

    function interval() {
        let left = clamp(num(ui.left, 25), 0, 95) / 100;
        let right = clamp(num(ui.right, 75), 5, 100) / 100;
        if (right <= left) {
            if (ui.right === document.activeElement) left = Math.max(0, right - 0.01);
            else right = Math.min(1, left + 0.01);
        }
        return { left, right };
    }

    function syncIntervalInputs() {
        const range = interval();
        if (ui.left) ui.left.value = Math.round(range.left * 100);
        if (ui.right) ui.right.value = Math.round(range.right * 100);
        return range;
    }

    function resetCounts() {
        counts = new Array(currentBins()).fill(0);
        for (const value of samples) {
            const bin = Math.min(counts.length - 1, Math.floor(value * counts.length));
            counts[bin]++;
        }
    }

    function reset() {
        calmed = false;     // a fresh run is the visitor's doing, so nothing restarts it for them
        rng = makeRng(ui.seed && ui.seed.value);
        samples = [];
        total = 0;
        sum = 0;
        sumSq = 0;
        resetCounts();
        updateReadouts();
        render();
        if (running && visible) startLoop();
    }

    function addSamples(n) {
        const bins = currentBins();
        if (counts.length !== bins) resetCounts();

        for (let i = 0; i < n; i++) {
            const value = rng();
            samples.push(value);
            total++;
            sum += value;
            sumSq += value * value;
            counts[Math.min(bins - 1, Math.floor(value * bins))]++;
        }

    }

    // Counts samples inside the selected interval incrementally, so a long
    // run costs only the new samples each frame instead of a full rescan.
    const insideCache = { source: null, left: NaN, right: NaN, seen: 0, inside: 0 };

    function observedProbability(range) {
        if (!total) return 0;
        if (insideCache.source !== samples || insideCache.left !== range.left || insideCache.right !== range.right) {
            insideCache.source = samples;
            insideCache.left = range.left;
            insideCache.right = range.right;
            insideCache.seen = 0;
            insideCache.inside = 0;
        }
        for (let i = insideCache.seen; i < samples.length; i++) {
            const value = samples[i];
            if (value >= range.left && value <= range.right) insideCache.inside++;
        }
        insideCache.seen = samples.length;
        return insideCache.inside / samples.length;
    }

    function maxBinError() {
        if (!total || !counts.length) return 0;
        const expected = 1 / counts.length;
        let max = 0;
        for (const count of counts) max = Math.max(max, Math.abs(count / total - expected));
        return max;
    }

    function resize() {
        dpr = Math.min(window.devicePixelRatio || 1, 2);
        const r = frame.getBoundingClientRect();
        W = Math.max(1, Math.round(r.width));
        H = Math.max(1, Math.round(r.height));
        canvas.width = Math.round(W * dpr);
        canvas.height = Math.round(H * dpr);
        canvas.style.width = W + 'px';
        canvas.style.height = H + 'px';
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        captionFoot = 0;
        if (caption) {
            const c = caption.getBoundingClientRect();
            if (c.height && c.top > r.top + r.height / 2) captionFoot = Math.max(0, Math.round(r.bottom - c.top) + 2);
        }
        render();
    }

    function drawBackground() {
        ctx.globalCompositeOperation = 'source-over';
        const bg = ctx.createLinearGradient(0, 0, 0, H);
        bg.addColorStop(0, '#0f130e');
        bg.addColorStop(0.54, '#0c0f0b');
        bg.addColorStop(1, '#090b08');
        ctx.fillStyle = bg;
        ctx.fillRect(0, 0, W, H);

        const glow = ctx.createRadialGradient(W * 0.48, H * 0.45, 0, W * 0.48, H * 0.45, Math.max(W, H) * 0.62);
        glow.addColorStop(0, 'rgba(226,214,150,0.075)');
        glow.addColorStop(0.48, 'rgba(156,211,190,0.035)');
        glow.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = glow;
        ctx.fillRect(0, 0, W, H);
    }

    function drawPanelBox(x, y, width, height, label) {
        ctx.globalCompositeOperation = 'source-over';
        ctx.strokeStyle = 'rgba(236,255,182,0.23)';
        ctx.lineWidth = 1;
        ctx.strokeRect(x + 0.5, y + 0.5, width - 1, height - 1);
        ctx.fillStyle = 'rgba(226,214,150,0.72)';
        ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
        ctx.fillText(label, x + 10, y + 17);
    }

    function drawHistogram(plot, range) {
        const { x, y, width, height } = plot;
        const bins = counts.length || currentBins();
        const expectedCount = total / bins;
        const maxCount = Math.max(1, expectedCount * 1.6, ...counts);
        const intervalX = x + range.left * width;
        const intervalW = Math.max(1, (range.right - range.left) * width);

        ctx.fillStyle = 'rgba(236,255,182,0.08)';
        ctx.fillRect(intervalX, y, intervalW, height);

        ctx.strokeStyle = 'rgba(241,242,233,0.12)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        for (let i = 0; i <= 4; i++) {
            const py = y + height * i / 4;
            ctx.moveTo(x, py + 0.5);
            ctx.lineTo(x + width, py + 0.5);
        }
        ctx.stroke();

        const barW = width / bins;
        for (let i = 0; i < bins; i++) {
            const h = counts[i] / maxCount * height;
            const bx = x + i * barW + 1;
            const by = y + height - h;
            const inBand = (i + 0.5) / bins >= range.left && (i + 0.5) / bins <= range.right;
            const grad = ctx.createLinearGradient(0, by, 0, y + height);
            if (inBand) {
                grad.addColorStop(0, 'rgba(226,214,150,0.92)');
                grad.addColorStop(1, 'rgba(236,255,182,0.25)');
            } else {
                grad.addColorStop(0, 'rgba(156,211,190,0.78)');
                grad.addColorStop(1, 'rgba(156,211,190,0.16)');
            }
            ctx.fillStyle = grad;
            ctx.fillRect(bx, by, Math.max(1, barW - 2), h);
        }

        if (total) {
            const expectedY = y + height - (expectedCount / maxCount) * height;
            ctx.strokeStyle = 'rgba(210,247,104,0.72)';
            ctx.setLineDash([7, 7]);
            ctx.beginPath();
            ctx.moveTo(x, expectedY);
            ctx.lineTo(x + width, expectedY);
            ctx.stroke();
            ctx.setLineDash([]);
        }
    }

    function drawCdf(plot, range) {
        const { x, y, width, height } = plot;
        const intervalX = x + range.left * width;
        const intervalW = Math.max(1, (range.right - range.left) * width);
        ctx.fillStyle = 'rgba(236,255,182,0.08)';
        ctx.fillRect(intervalX, y, intervalW, height);

        ctx.strokeStyle = 'rgba(241,242,233,0.12)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        for (let i = 0; i <= 4; i++) {
            const py = y + height * i / 4;
            const px = x + width * i / 4;
            ctx.moveTo(x, py + 0.5);
            ctx.lineTo(x + width, py + 0.5);
            ctx.moveTo(px + 0.5, y);
            ctx.lineTo(px + 0.5, y + height);
        }
        ctx.stroke();

        ctx.strokeStyle = 'rgba(210,247,104,0.72)';
        ctx.lineWidth = 1.2;
        ctx.setLineDash([8, 8]);
        ctx.beginPath();
        ctx.moveTo(x, y + height);
        ctx.lineTo(x + width, y);
        ctx.stroke();
        ctx.setLineDash([]);

        if (!samples.length) return;
        const stride = Math.max(1, Math.floor(samples.length / 2400));
        const subset = [];
        for (let i = 0; i < samples.length; i += stride) subset.push(samples[i]);
        subset.sort((a, b) => a - b);

        ctx.strokeStyle = 'rgba(156,211,190,0.88)';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(x, y + height);
        for (let i = 0; i < subset.length; i++) {
            const px = x + subset[i] * width;
            const py = y + height - (i + 1) / subset.length * height;
            ctx.lineTo(px, py);
        }
        ctx.lineTo(x + width, y);
        ctx.stroke();
    }

    function drawLabels(hist, cdf) {
        ctx.fillStyle = 'rgba(241,242,233,0.48)';
        ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
        ctx.fillText('0', hist.x, hist.y + hist.height + 15);
        ctx.fillText('1', hist.x + hist.width - 6, hist.y + hist.height + 15);
        ctx.fillText('0', cdf.x, cdf.y + cdf.height + 15);
        ctx.fillText('1', cdf.x + cdf.width - 6, cdf.y + cdf.height + 15);
    }

    function drawVignette() {
        ctx.globalCompositeOperation = 'source-over';
        const g = ctx.createRadialGradient(W * 0.5, H * 0.5, Math.min(W, H) * 0.28, W * 0.5, H * 0.5, Math.max(W, H) * 0.72);
        g.addColorStop(0, 'rgba(9,11,8,0)');
        g.addColorStop(1, 'rgba(9,11,8,0.68)');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, W, H);
    }

    function render() {
        if (!W || !H) return;
        const pad = W < 620 ? 24 : 34;
        const gap = W < 620 ? 32 : 38;
        const top = pad + 12;       // room for the upper plot's title
        const foot = 22 + captionFoot;   // room for the 0 and 1 under the lower plot, clear of the caption
        // Split whatever height the frame offers, so neither plot nor its axis
        // labels can run off the bottom of a short frame on a narrow screen.
        const room = Math.max(120, H - top - gap - foot);
        const histH = Math.round(room * 0.58);
        const cdfH = room - histH;
        const hist = { x: pad, y: top, width: W - pad * 2, height: histH };
        const cdf = { x: pad, y: hist.y + hist.height + gap, width: W - pad * 2, height: cdfH };
        const range = syncIntervalInputs();

        drawBackground();
        drawPanelBox(hist.x, hist.y, hist.width, hist.height, 'Histogram: empirical density');
        drawHistogram(hist, range);
        drawPanelBox(cdf.x, cdf.y, cdf.width, cdf.height, 'CDF: empirical vs theoretical');
        drawCdf(cdf, range);
        drawLabels(hist, cdf);
        drawVignette();
    }

    // Writes text only where it differs. A readout that has not changed is left alone, so
    // a live region is never handed the same words twice.
    function setText(el, text) {
        if (el && el.textContent !== text) el.textContent = text;
    }

    function updateReadouts() {
        // The readouts are a live region only while the lab is idle, when every change
        // is one the visitor made. While it plays they change on every frame. The state is
        // set before anything is written, so the totals the sampler settles on by itself
        // are read out once, as the result of the run.
        const announce = running ? 'off' : 'polite';
        if (ui.stats && ui.stats.getAttribute('aria-live') !== announce) ui.stats.setAttribute('aria-live', announce);

        const bins = currentBins();
        const rate = clamp(num(ui.rate, 80), 5, 240);
        const range = syncIntervalInputs();
        const observed = observedProbability(range);
        const mean = total ? sum / total : 0;
        const variance = total ? (sumSq / total) - mean * mean : 0;

        setText(ui.rateValue, String(rate));
        setText(ui.binsValue, String(bins));
        setText(ui.leftValue, fmt(range.left, 2));
        setText(ui.rightValue, fmt(range.right, 2));
        setText(ui.samples, String(total));
        setText(ui.mean, fmt(mean, 3));
        setText(ui.variance, fmt(variance, 3));
        setText(ui.observed, fmt(observed, 3));
        setText(ui.expected, fmt(range.right - range.left, 3));
        setText(ui.error, fmt(maxBinError(), 3));
        setText(ui.status, running ? 'Sampling' : (!userStarted && total >= AUTOPLAY_LIMIT ? 'Settled' : 'Idle'));
        setText(ui.toggle, running ? 'Pause' : 'Start');
        if (ui.live) ui.live.classList.toggle('is-running', running && visible);
    }

    function tick() {
        if (!(running && visible)) {
            rafId = 0;
            updateReadouts();
            return;
        }
        let batch = clamp(num(ui.rate, 80), 5, 240);
        // Autoplay stops on the limit exactly. A run the visitor started keeps the full rate.
        if (!userStarted) batch = Math.min(batch, AUTOPLAY_LIMIT - total);
        if (batch > 0) addSamples(batch);
        if (!userStarted && total >= AUTOPLAY_LIMIT) running = false;
        render();
        updateReadouts();
        rafId = running ? requestAnimationFrame(tick) : 0;
    }

    function startLoop() {
        if (rafId) return;
        rafId = requestAnimationFrame(tick);
    }

    function stopLoop() {
        if (!rafId) return;
        cancelAnimationFrame(rafId);
        rafId = 0;
    }

    if (ui.toggle) {
        ui.toggle.addEventListener('click', () => {
            userStarted = true;
            running = !running;
            calmed = false;
            updateReadouts();
            if (running && visible) startLoop();
            else stopLoop();
        });
    }

    if (ui.draw) {
        ui.draw.addEventListener('click', () => {
            calmed = false;
            addSamples(100);
            render();
            updateReadouts();
        });
    }

    if (ui.reset) ui.reset.addEventListener('click', reset);

    if (ui.reroll) {
        ui.reroll.addEventListener('click', () => {
            if (ui.seed) ui.seed.value = Date.now().toString(36).slice(-8);
            reset();
        });
    }

    // Using any control while reduced motion holds the sampler still counts as
    // touching it: sampling then waits for Start instead of resuming on its own.
    if (ui.rate) ui.rate.addEventListener('input', () => { calmed = false; updateReadouts(); });
    if (ui.bins) {
        ui.bins.addEventListener('input', () => {
            calmed = false;
            resetCounts();
            render();
            updateReadouts();
        });
    }

    for (const control of [ui.left, ui.right]) {
        if (!control) continue;
        control.addEventListener('input', () => {
            calmed = false;
            syncIntervalInputs();
            render();
            updateReadouts();
        });
    }

    if (ui.seed) {
        ui.seed.addEventListener('change', reset);
        ui.seed.addEventListener('keydown', (event) => {
            if (event.key === 'Enter') {
                event.preventDefault();
                reset();
            }
        });
    }

    // A lab can be out of sight for three unrelated reasons: the browser tab is in
    // the background, the lab is scrolled away, or its panel is not the open one.
    // Each is tracked on its own, so one of them coming back never overrides another.
    function syncVisibility() {
        visible = projectActive && onScreen && !document.hidden;
        if (visible && running) startLoop();
        else stopLoop();
        updateReadouts();
    }

    document.addEventListener('visibilitychange', syncVisibility);

    if ('IntersectionObserver' in window) {
        const observer = new IntersectionObserver((entries) => {
            onScreen = entries[entries.length - 1].isIntersecting;
            syncVisibility();
        }, { threshold: 0, rootMargin: '100px' });
        observer.observe(frame);
    }

    if (projectPanel) {
        projectPanel.addEventListener('project-panel-change', (event) => {
            projectActive = !!event.detail.active;
            if (projectActive) resize();
            syncVisibility();
        });
    }

    // Reduced motion can be switched on while a lab is already playing. Stop it
    // then, and pick it back up only if the preference is lifted again and the
    // visitor has not touched the controls in between.
    if (motionQuery) {
        const onMotionChange = () => {
            if (motionQuery.matches) {
                if (running) {
                    running = false;
                    calmed = true;
                }
            } else if (calmed) {
                calmed = false;
                running = true;
            }
            syncVisibility();
        };
        if (motionQuery.addEventListener) motionQuery.addEventListener('change', onMotionChange);
        else if (motionQuery.addListener) motionQuery.addListener(onMotionChange);
    }

    if ('ResizeObserver' in window) {
        const ro = new ResizeObserver(resize);
        ro.observe(frame);
    } else {
        window.addEventListener('resize', resize);
    }

    resetCounts();
    resize();
    updateReadouts();
    if (running && visible) startLoop();
})();
