/* Case-study demos for the Work pages.
   Two small, honest re-creations of the ideas behind the projects. Both run
   entirely in the browser: nothing typed or generated here is sent anywhere. */
(() => {
  'use strict';

  const FN = window.FN || {};
  const reduced = () => !!FN.reduced;
  const wait = ms => new Promise(resolve => setTimeout(resolve, reduced() ? 0 : ms));
  const hex = (n, width) => n.toString(16).toUpperCase().padStart(width, '0');
  const subtle = window.crypto && window.crypto.subtle;
  const encoder = new TextEncoder();

  function fit(canvas) {
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.max(1, Math.round(rect.width * dpr));
    const h = Math.max(1, Math.round(rect.height * dpr));
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { ctx, w: rect.width, h: rect.height };
  }

  function whenVisible(el, fn) {
    if (!('IntersectionObserver' in window)) { fn(); return; }
    const io = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) { io.disconnect(); fn(); }
    }, { threshold: 0.25 });
    io.observe(el);
  }

  /* ------------------------------------------------------------------
     NeuroFHE: three seats, one sum.
     A toy additively-masked scheme over 16-bit integers. The evaluator
     really does compute a weighted sum on values it cannot read, and the
     device really does recover the right answer. It is not FHE.
     ------------------------------------------------------------------ */
  function relayDemo(root) {
    const MOD = 65536, N = 8;
    const WEIGHTS = [2, -1, 3, 1, -2, 2, -3, 1];
    const rawCanvas = root.querySelector('[data-wave="raw"]');
    const guessCanvas = root.querySelector('[data-wave="guess"]');
    const cells = name => root.querySelector(`[data-cells="${name}"]`);
    const out = name => root.querySelector(`[data-out="${name}"]`);
    const button = root.querySelector('[data-act="run"]');
    let token = 0, count = 0, last = null, started = false;

    function put(el, values, format) {
      el.textContent = '';
      values.forEach(value => {
        const span = document.createElement('span');
        span.textContent = format(value);
        el.appendChild(span);
      });
    }

    function makeWindow(rand) {
      const n = 256, samples = new Float32Array(n);
      const f1 = 2 + rand() * 4, f2 = 9 + rand() * 14;
      const p1 = rand() * 6.283, p2 = rand() * 6.283;
      const burstAt = 0.15 + rand() * 0.7, burstWidth = 0.04 + rand() * 0.08;
      let drift = 0;
      for (let i = 0; i < n; i++) {
        const t = i / n;
        drift = (drift + (rand() - 0.5) * 0.08) * 0.96;
        const burst = Math.exp(-Math.pow((t - burstAt) / burstWidth, 2));
        samples[i] = 0.42 * Math.sin(t * 6.283 * f1 + p1)
          + (0.14 + 0.52 * burst) * Math.sin(t * 6.283 * f2 + p2)
          + drift + (rand() - 0.5) * 0.12;
      }
      return samples;
    }

    // Mean absolute amplitude in N equal slices, scaled to 0..255.
    function featuresOf(samples) {
      const size = samples.length / N, list = [];
      for (let k = 0; k < N; k++) {
        let sum = 0;
        for (let i = 0; i < size; i++) sum += Math.abs(samples[k * size + i]);
        list.push(Math.min(255, Math.round(sum / size * 300)));
      }
      return list;
    }

    function masks() {
      const list = new Uint16Array(N);
      if (window.crypto && window.crypto.getRandomValues) window.crypto.getRandomValues(list);
      else for (let i = 0; i < N; i++) list[i] = Math.floor(Math.random() * MOD);
      return Array.from(list);
    }

    function drawRaw(samples, features, k) {
      const { ctx, w, h } = fit(rawCanvas);
      ctx.clearRect(0, 0, w, h);
      // Feature slices as a faint stepped backdrop.
      ctx.fillStyle = 'rgba(210,247,104,.10)';
      features.forEach((value, i) => {
        if (i / N > k) return;
        const bar = value / 255 * h * 0.92;
        ctx.fillRect(i / N * w + 1, h - bar, w / N - 2, bar);
      });
      ctx.strokeStyle = 'rgba(255,255,255,.07)';
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(0, h / 2); ctx.lineTo(w, h / 2); ctx.stroke();
      const n = Math.max(2, Math.floor(samples.length * k));
      ctx.beginPath();
      for (let i = 0; i < n; i++) {
        const x = i / (samples.length - 1) * w, y = h / 2 - samples[i] * h * 0.4;
        if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y);
      }
      ctx.strokeStyle = '#d2f768';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }

    function drawGuess(cipher) {
      const { ctx, w, h } = fit(guessCanvas);
      ctx.clearRect(0, 0, w, h);
      if (!cipher) return;
      ctx.fillStyle = 'rgba(166,173,158,.16)';
      cipher.forEach((value, i) => {
        const bar = value / MOD * h * 0.92;
        ctx.fillRect(i / N * w + 1, h - bar, w / N - 2, bar);
      });
      // Static between the bars: all the evaluator can honestly draw.
      ctx.fillStyle = 'rgba(166,173,158,.5)';
      let s = cipher.reduce((a, b) => (a * 31 + b) >>> 0, 7);
      for (let i = 0; i < 420; i++) {
        s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
        const x = (s >>> 8) % Math.max(1, Math.floor(w));
        s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
        const y = (s >>> 8) % Math.max(1, Math.floor(h));
        ctx.fillRect(x, y, 1, 1);
      }
    }

    // A resize redraws the stage the run has reached, not the finished picture.
    function redraw() {
      if (!last) return;
      drawRaw(last.samples, last.features, last.k);
      drawGuess(last.sent ? last.cipher : null);
    }

    async function run() {
      started = true;
      const mine = ++token;
      const stale = () => mine !== token;
      const rand = FN.rng ? FN.rng('relay-demo/' + (count++)) : Math.random;
      const samples = makeWindow(rand);
      const features = featuresOf(samples);
      const keys = masks();
      const cipher = features.map((x, i) => (x + keys[i]) % MOD);
      // Evaluator: weighted sum on ciphertext only.
      const encrypted = ((cipher.reduce((sum, c, i) => sum + WEIGHTS[i] * c, 0) % MOD) + MOD) % MOD;
      // Device: remove the weighted masks, read the result as a signed 16-bit value.
      const maskSum = ((keys.reduce((sum, k, i) => sum + WEIGHTS[i] * k, 0) % MOD) + MOD) % MOD;
      let score = (encrypted - maskSum + MOD) % MOD;
      if (score >= MOD / 2) score -= MOD;
      const plain = features.reduce((sum, x, i) => sum + WEIGHTS[i] * x, 0);
      // What the two canvases show so far: how much of the trace is drawn (k, 0 to 1) and
      // whether the evaluator has been handed the masked values yet.
      const shown = last = { samples, features, cipher, k: 0, sent: false };

      put(cells('weights'), WEIGHTS, w => (w > 0 ? '+' : '−') + Math.abs(w));
      put(cells('features'), features.map(() => '··'), v => v);
      put(cells('cipher'), cipher.map(() => '····'), v => v);
      put(cells('back'), ['····'], v => v);
      out('score').textContent = '…';
      out('check').textContent = '';
      out('note').textContent = 'Reading a signal window on the device…';
      drawGuess(null);

      if (reduced()) { shown.k = 1; drawRaw(samples, features, 1); }
      else {
        const start = performance.now();
        await new Promise(resolve => {
          (function frame(now) {
            if (stale()) return resolve();
            const k = shown.k = Math.min(1, (now - start) / 620);
            drawRaw(samples, features, k);
            if (k < 1) requestAnimationFrame(frame); else resolve();
          })(start);
        });
      }
      if (stale()) return;

      const featureCells = cells('features').children, cipherCells = cells('cipher').children;
      for (let i = 0; i < N; i++) {
        featureCells[i].textContent = features[i];
        await wait(45);
        if (stale()) return;
      }
      out('note').textContent = 'Masking each feature before it leaves…';
      for (let i = 0; i < N; i++) {
        cipherCells[i].textContent = hex(cipher[i], 4);
        await wait(55);
        if (stale()) return;
      }
      out('note').textContent = 'Evaluator is summing numbers it cannot read…';
      shown.sent = true;
      drawGuess(cipher);
      await wait(520);
      if (stale()) return;
      cells('back').children[0].textContent = hex(encrypted, 4);
      await wait(380);
      if (stale()) return;
      out('score').textContent = score.toLocaleString('en-US');
      out('check').textContent = score === plain ? '✓ matches the plaintext sum' : '✕ mismatch';
      out('note').textContent = 'Done. Eight masked values out, one masked answer back.';
    }

    button.addEventListener('click', run);
    window.addEventListener('resize', redraw);
    // The first run starts itself when the demo scrolls into view, unless the visitor got there first.
    whenVisible(root, () => { if (!started) run(); });
  }

  /* ------------------------------------------------------------------
     Golem Harness: try to get a frame past the gate.
     The order of checks and the reason codes follow the Go proxy
     (auth.VerifyFrame, then the sanitizer, then the storage boundary).
     The redaction patterns are ported from sanitize.go.
     ------------------------------------------------------------------ */
  function gauntlet(root) {
    const part = name => root.querySelector(`[data-g="${name}"]`);
    const gates = Array.from(root.querySelectorAll('[data-gate]'));
    const gateIndex = name => gates.findIndex(gate => gate.dataset.gate === name);
    const DEVICE = 'synthetic-device-001';
    const ALLOWED = ['com.example.safe'];
    const SENSITIVE = ['com.synthetic.bank', 'com.synthetic.medical'];
    const MAX_BYTES = 64 * 1024, MAX_AGE_S = 120, MAX_FUTURE_S = 30;
    // The sanitizer's patterns, respelled where the two regex engines read the same text
    // differently, so the demo answers as the Go server would:
    //   - Go's \s is the ASCII set [\t\n\f\r ]. JavaScript's also takes no-break and other
    //     Unicode spaces, so the class is written out. A number split by no-break spaces is
    //     hashed, as the server would hash it, and not reported as redacted.
    //   - Go's (?i) lets two non-ASCII letters stand in for ASCII ones: the long s (U+017F)
    //     for s and the Kelvin sign (U+212A) for k. JavaScript's /i does not, so both are
    //     named wherever a letter class or an s or a k appears.
    const RULES = [
      { name: 'email', re: /\b[A-Z0-9._%+\-\u017F\u212A]+@[A-Z0-9.\-\u017F\u212A]+\.[A-Z\u017F\u212A]{2,}\b/i },
      { name: 'phone', re: /(?:\+?1[\t\n\f\r .\-]?)?(?:\(?\d{3}\)?[\t\n\f\r .\-]?)\d{3}[\t\n\f\r .\-]?\d{4}\b/i },
      { name: 'ssn', re: /\b\d{3}-\d{2}-\d{4}\b/ },
      { name: 'payment_card', re: /\b(?:\d[ -]*?){13,19}\b/ },
      { name: 'street_address', re: /\b\d{1,6}[\t\n\f\r ]+[A-Z0-9\u017F\u212A][A-Z0-9 .'\-\u017F\u212A]{1,80}[\t\n\f\r ]+(?:[s\u017F]treet|[s\u017F]t|avenue|ave|road|rd|boulevard|blvd|lane|ln|drive|dr|court|ct|way)\b/i },
      { name: 'bearer_or_api_token', re: /\b(?:bearer[\t\n\f\r ]+|api[_-]?[k\u212A]ey[\t\n\f\r ]*[:=][\t\n\f\r ]*|to[k\u212A]en[\t\n\f\r ]*[:=][\t\n\f\r ]*|[s\u017F][k\u212A][_-])[A-Z0-9._\-\u017F\u212A]{16,}\b/i },
      { name: 'long_numeric_identifier', re: /\b\d{9,}\b/ }
    ];
    const state = { app: 'com.example.safe', mode: 'honest', sent: 0, stored: 0, rejected: 0, sequence: 0, lastSequence: 0, seen: new Set(), busy: false };
    let keys = null, realSignatures = false;

    root.querySelectorAll('[role="radiogroup"]').forEach(group => {
      const name = group.dataset.g;
      const buttons = Array.from(group.querySelectorAll('[role="radio"]'));
      const select = button => {
        buttons.forEach(other => {
          const on = other === button;
          other.setAttribute('aria-checked', String(on));
          other.tabIndex = on ? 0 : -1;
        });
        state[name] = button.dataset.v;
      };
      buttons.forEach((button, i) => {
        button.tabIndex = button.getAttribute('aria-checked') === 'true' ? 0 : -1;
        button.addEventListener('click', () => select(button));
        button.addEventListener('keydown', event => {
          const step = (event.key === 'ArrowRight' || event.key === 'ArrowDown') ? 1
            : (event.key === 'ArrowLeft' || event.key === 'ArrowUp') ? -1 : 0;
          if (!step) return;
          event.preventDefault();
          const next = buttons[(i + step + buttons.length) % buttons.length];
          select(next);
          next.focus();
        });
      });
    });

    const cryptoReady = (async () => {
      try {
        keys = await subtle.generateKey({ name: 'Ed25519' }, false, ['sign', 'verify']);
        realSignatures = true;
      } catch (error) {
        realSignatures = false;
      }
      part('crypto').textContent = realSignatures
        ? 'Signatures: real Ed25519, made in your browser'
        : 'Signatures: simulated (no Ed25519 in this browser)';
    })();

    // Canonical payload: the frame without its signature envelope, keys in a fixed order.
    const canonical = frame => JSON.stringify([
      frame.protocol_version, frame.frame_id, frame.sequence_number, frame.device_id,
      frame.event_time_unix_millis, frame.foreground_package, frame.raw_text_pre_storage, frame.padding || ''
    ]);

    async function sign(frame) {
      const payload = encoder.encode(canonical(frame));
      if (realSignatures) return new Uint8Array(await subtle.sign({ name: 'Ed25519' }, keys.privateKey, payload));
      return payload.slice();
    }

    async function verify(frame, signature) {
      const payload = encoder.encode(canonical(frame));
      if (realSignatures) return subtle.verify({ name: 'Ed25519' }, keys.publicKey, signature, payload);
      return signature.length === payload.length && signature.every((byte, i) => byte === payload[i]);
    }

    async function sha256(text) {
      if (!subtle || !subtle.digest) return null;
      try {
        const digest = new Uint8Array(await subtle.digest('SHA-256', encoder.encode(text)));
        return Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('');
      } catch (error) {
        return null;
      }
    }

    const reject = (gate, reason, grpc, decision) => ({ ok: false, gate, reasons: [reason], grpc, decision: decision || 'reject' });

    async function ingest(frame, signature) {
      if (encoder.encode(canonical(frame)).length > MAX_BYTES) return reject('size', 'oversized_payload', 'ResourceExhausted');
      if (!frame.protocol_version || !frame.frame_id || !frame.device_id) return reject('shape', 'malformed_frame', 'InvalidArgument');
      if (!signature) return reject('signed', 'missing_signature', 'Unauthenticated');
      if (frame.device_id !== DEVICE) return reject('device', 'unauthorized_device', 'PermissionDenied');
      if (!(await verify(frame, signature))) return reject('signature', 'invalid_signature', 'Unauthenticated');
      const age = (Date.now() - frame.event_time_unix_millis) / 1000;
      if (age > MAX_AGE_S) return reject('clock', 'expired_frame', 'DeadlineExceeded');
      if (-age > MAX_FUTURE_S) return reject('clock', 'future_frame_timestamp', 'DeadlineExceeded');
      if (state.seen.has(frame.frame_id) || frame.sequence_number <= state.lastSequence) return reject('replay', 'replayed_frame', 'AlreadyExists');
      state.seen.add(frame.frame_id);
      state.lastSequence = frame.sequence_number;

      const pkg = frame.foreground_package.trim().toLowerCase();
      if (SENSITIVE.some(name => pkg === name || pkg.startsWith(name + '.'))) return reject('policy', 'sensitive_package_kill_switch', null, 'quarantine');
      if (!ALLOWED.includes(pkg)) return reject('policy', 'package_not_allowlisted', null, 'drop');

      const text = frame.raw_text_pre_storage;
      const rules = RULES.filter(rule => rule.re.test(text)).map(rule => rule.name);
      let value;
      if (!text) value = { status: 'none' };
      else if (rules.length) value = { status: 'redacted' };
      else {
        const digest = await sha256(text);
        // No digest means this browser would not hash here (WebCrypto needs a secure
        // context). Say so, and keep the text out, instead of claiming a hash.
        value = digest
          ? { status: 'hashed', sha256: digest.slice(0, 12) + '…' + digest.slice(-4) }
          : { status: 'withheld', note: 'SHA-256 is not available in this browser, so nothing was hashed' };
      }
      return { ok: true, reasons: [rules.length ? 'regex_sensitive_value_redacted' : 'accepted'], rules, value };
    }

    function line(parent, label, value, className) {
      const row = document.createElement('div');
      if (label) {
        const key = document.createElement('span');
        key.className = 'c-dim';
        key.textContent = label.padEnd(15, ' ');
        row.appendChild(key);
      }
      const body = document.createElement('span');
      if (className) body.className = className;
      body.textContent = value;
      row.appendChild(body);
      parent.appendChild(row);
    }

    function receipt(result, note) {
      const box = part('receipt');
      box.textContent = '';
      if (note) line(box, '', note, 'c-dim');
      if (result.ok) {
        line(box, '', '✓ STORED as sanitized frame #' + state.stored, 'c-ok');
        line(box, 'reason_codes', JSON.stringify(result.reasons));
        if (result.rules.length) line(box, 'rules', JSON.stringify(result.rules));
        line(box, 'reached disk', JSON.stringify({ text: result.value }), 'c-ok');
        return;
      }
      const index = gateIndex(result.gate);
      const gateName = gates[index].textContent.toUpperCase();
      const verb = result.decision === 'quarantine' ? 'QUARANTINED' : result.decision === 'drop' ? 'DROPPED' : 'REJECTED';
      line(box, '', `✕ ${verb} at gate ${String(index + 1).padStart(2, '0')} · ${gateName}`, 'c-bad');
      line(box, 'reason_codes', JSON.stringify(result.reasons));
      if (result.grpc) line(box, 'grpc status', result.grpc);
      else line(box, 'response', 'accepted=false · "frame rejected before storage"');
      line(box, 'reached disk', 'nothing', 'c-bad');
    }

    async function animate(result) {
      gates.forEach(gate => gate.classList.remove('pass', 'fail', 'now'));
      const stop = result.ok ? gates.length : gateIndex(result.gate);
      for (let i = 0; i < gates.length; i++) {
        if (i === stop) { gates[i].classList.add('fail'); break; }
        gates[i].classList.add('now');
        await wait(70);
        gates[i].classList.remove('now');
        gates[i].classList.add('pass');
      }
    }

    function count(result) {
      state.sent++;
      if (result.ok) state.stored++; else state.rejected++;
      part('n-sent').textContent = state.sent;
      part('n-stored').textContent = state.stored;
      part('n-rejected').textContent = state.rejected;
    }

    async function send() {
      if (state.busy) return;
      state.busy = true;
      // Read the form now: this is what the visitor sent, whatever they change while the
      // signing keys are still being made. The timestamp is taken after that wait, so the
      // wait itself never ages the frame.
      const mode = state.mode, app = state.app, text = part('text').value;
      await cryptoReady;
      const sequence = ++state.sequence;
      const frame = {
        protocol_version: 'golem.v1',
        frame_id: 'frame-' + String(sequence).padStart(4, '0'),
        sequence_number: sequence,
        device_id: mode === 'stranger' ? 'unknown-device-777' : DEVICE,
        event_time_unix_millis: Date.now() - (mode === 'late' ? 180000 : 0),
        foreground_package: app,
        raw_text_pre_storage: text,
        padding: mode === 'huge' ? 'x'.repeat(70000) : ''
      };
      let signature = mode === 'unsigned' ? null : await sign(frame);
      if (mode === 'tampered') frame.raw_text_pre_storage += ' (edited on the way)';

      let result = await ingest(frame, signature);
      count(result);
      await animate(result);
      receipt(result);

      if (mode === 'twice') {
        await wait(650);
        const first = result;
        result = await ingest(frame, signature);
        count(result);
        await animate(result);
        receipt(result, first.ok ? 'First copy was stored. The identical second copy:' : 'Second copy of the same frame:');
      }
      state.busy = false;
    }

    part('send').addEventListener('click', send);
    part('text').addEventListener('keydown', event => { if (event.key === 'Enter') send(); });
  }

  const boot = () => {
    document.querySelectorAll('[data-demo="relay"]').forEach(relayDemo);
    document.querySelectorAll('[data-demo="gauntlet"]').forEach(gauntlet);
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
