// Sound for the universe page. Everything is synthesised when it is played: no files.
//
// The seed picks a key and a mode, and every sound the game makes is a note in it, so
// locking six targets is a run and firing at them is a chord.

(() => {
  'use strict';
  const UV = window.UV = window.UV || {};
  const MODES = [[0, 3, 5, 7, 10], [0, 2, 3, 7, 10], [0, 2, 5, 7, 9], [0, 3, 5, 7, 8], [0, 2, 4, 7, 9]];
  const CHORDS = [[0, 2, 4, 7], [1, 3, 5, 8], [-2, 1, 3, 6], [-1, 2, 4, 6]];
  // The mix is kept out of the bottom two octaves where it can be: most people will hear this
  // through a laptop or a phone, which cannot play them.
  const TEMPO = 104, SIXTEENTH = 60 / TEMPO / 4;

  UV.sound = () => {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    let ac = null, on = false, out, wet, padFilter, padGain, engineGain, engineFilter, noiseBuf;
    let pads = [], root = 45, mode = MODES[0], chord = 0, step = 0, nextStep = 0, timer = 0, heat = 0, fighting = false, bend = 0, told = 0;

    const note = (degree, octave) => {
      const n = mode.length, d = ((degree % n) + n) % n;
      return 440 * Math.pow(2, (root + mode[d] + 12 * (Math.floor(degree / n) + (octave || 0)) - 69) / 12);
    };

    function build() {
      ac = new Ctx();
      const limiter = ac.createDynamicsCompressor();
      limiter.threshold.value = -14; limiter.ratio.value = 8; limiter.connect(ac.destination);
      out = ac.createGain(); out.gain.value = 0; out.connect(limiter);
      const length = ac.sampleRate * 3.2, ir = ac.createBuffer(2, length, ac.sampleRate);
      for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); for (let i = 0; i < length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / length, 2.6); }
      const verb = ac.createConvolver(); verb.buffer = ir;
      wet = ac.createGain(); wet.gain.value = 0.34; wet.connect(verb); verb.connect(out);
      noiseBuf = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate);
      const nd = noiseBuf.getChannelData(0); for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;

      padFilter = ac.createBiquadFilter(); padFilter.type = 'lowpass'; padFilter.frequency.value = 760; padFilter.Q.value = 0.8;
      padGain = ac.createGain(); padGain.gain.value = 0.055; padFilter.connect(padGain); padGain.connect(out); padGain.connect(wet);
      const lfo = ac.createOscillator(), depth = ac.createGain(); lfo.frequency.value = 0.06; depth.gain.value = 260; lfo.connect(depth); depth.connect(padFilter.frequency); lfo.start();
      pads = [0, 1, 2, 3].map(i => [-5, 6].map(cents => {
        const o = ac.createOscillator(); o.type = 'sawtooth'; o.detune.value = cents + i; o.frequency.value = note(CHORDS[0][i], i ? 0 : -1); o.connect(padFilter); o.start(); return o;
      }));
      const hum = ac.createBufferSource(); hum.buffer = noiseBuf; hum.loop = true;
      engineFilter = ac.createBiquadFilter(); engineFilter.type = 'lowpass'; engineFilter.frequency.value = 90;
      engineGain = ac.createGain(); engineGain.gain.value = 0; hum.connect(engineFilter); engineFilter.connect(engineGain); engineGain.connect(out); hum.start();
    }

    function voice(freq, at, length, type, gain, cut, send) {
      const o = ac.createOscillator(), g = ac.createGain(), f = ac.createBiquadFilter();
      o.type = type; o.frequency.setValueAtTime(freq, at); o.detune.value = bend;
      f.type = 'lowpass'; f.frequency.setValueAtTime(cut, at); f.frequency.exponentialRampToValueAtTime(Math.max(120, cut * 0.2), at + length);
      g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(gain, at + 0.006); g.gain.exponentialRampToValueAtTime(0.0001, at + length);
      o.connect(f); f.connect(g); g.connect(out); if (send) g.connect(wet);
      o.start(at); o.stop(at + length + 0.02);
      return o;
    }
    function hiss(at, length, gain, from, to, type, q) {
      const s = ac.createBufferSource(), g = ac.createGain(), f = ac.createBiquadFilter();
      s.buffer = noiseBuf; s.loop = true; f.type = type || 'lowpass'; f.Q.value = q || 0.7;
      f.frequency.setValueAtTime(from, at); f.frequency.exponentialRampToValueAtTime(to, at + length);
      g.gain.setValueAtTime(gain, at); g.gain.exponentialRampToValueAtTime(0.0001, at + length);
      s.connect(f); f.connect(g); g.connect(out); g.connect(wet); s.start(at, Math.random()); s.stop(at + length + 0.02);
    }
    function thump(at, gain, from) {
      const o = ac.createOscillator(), g = ac.createGain();
      o.frequency.setValueAtTime(from || 130, at); o.frequency.exponentialRampToValueAtTime(38, at + 0.16);
      g.gain.setValueAtTime(gain, at); g.gain.exponentialRampToValueAtTime(0.0001, at + 0.34);
      o.connect(g); g.connect(out); o.start(at); o.stop(at + 0.36);
    }

    const ARP = [0, 4, 2, 7, 4, 9, 7, 2];
    function schedule() {
      if (!ac || ac.state !== 'running') return;
      if (nextStep < ac.currentTime) nextStep = ac.currentTime + 0.02;
      while (nextStep < ac.currentTime + 0.14) {
        const bar = step % 16;
        if (step % 64 === 0) {
          chord = (chord + 1) % CHORDS.length;
          pads.forEach((pair, i) => pair.forEach(o => o.frequency.setTargetAtTime(note(CHORDS[chord][i], i ? 0 : -1), nextStep, 0.9)));
        }
        if (fighting) {
          if (bar % 4 === 0) thump(nextStep, 0.17 + heat * 0.08);
          if (bar % 4 === 2 && heat > 0.15) hiss(nextStep, 0.05, 0.05 + heat * 0.04, 9000, 6000, 'highpass');
          if (bar === 4 || bar === 12) hiss(nextStep, 0.16, heat > 0.3 ? 0.11 : 0.05, 2600, 900, 'bandpass', 0.8);
          if (bar % 2 === 0 || heat > 0.5) voice(note(CHORDS[chord][0] + ARP[(step >> (heat > 0.5 ? 0 : 1)) % 8], 1), nextStep, 0.2, 'square', 0.040 + heat * 0.016, 1700 + heat * 2600, true);
          if (bar % 8 === 0 || bar === 6 || bar === 11) voice(note(CHORDS[chord][0], -1), nextStep, 0.26, 'sawtooth', 0.085, 900 + heat * 700);
        } else if (bar === 0 && step % 32 === 0 || bar === 10 && step % 64 > 32) {
          voice(note(CHORDS[chord][step % 3] + 5, 1), nextStep, 2.6, 'triangle', 0.045, 2400, true);
        }
        step++; nextStep += SIXTEENTH;
      }
    }

    const live = () => on && ac && ac.state === 'running';
    const api = {
      available: !!Ctx,
      get on() { return on; },
      set(value) {
        if (!Ctx) return false;
        on = !!value;
        if (on && !ac) build();
        if (ac) {
          if (on) ac.resume();
          out.gain.cancelScheduledValues(ac.currentTime); out.gain.setTargetAtTime(on ? 0.9 : 0, ac.currentTime, on ? 0.5 : 0.08);
          clearInterval(timer);
          if (on) timer = setInterval(schedule, 40);
        }
        return on;
      },
      hush(hidden) { if (!ac) return; if (hidden) ac.suspend(); else if (on) ac.resume(); },
      key(rng) { root = 40 + Math.floor(rng() * 9); mode = MODES[Math.floor(rng() * MODES.length)]; chord = 0; step = 0; },
      // speed 0..1; depth 0..1 is how far down the well we are. Time runs slow there, so it all goes flat.
      flight(speed, depth) {
        if (!live() || ac.currentTime - told < 0.1) return;     // ten times a second is plenty for a glide
        const t = told = ac.currentTime;
        engineGain.gain.setTargetAtTime(0.05 + speed * 0.22, t, 0.2); engineFilter.frequency.setTargetAtTime(70 + speed * 900, t, 0.25);
        bend = -1900 * depth * depth;
        pads.forEach((pair, i) => pair.forEach((o, k) => o.detune.setTargetAtTime((k ? 6 : -5) + i + bend, t, 0.15)));
      },
      fight(value, intensity) { fighting = value; heat = Math.min(1, intensity || 0); if (live()) padGain.gain.setTargetAtTime(value ? 0.035 : 0.055, ac.currentTime, 0.5); },
      lock(i) { if (live()) voice(note(CHORDS[chord][0] + i, 2), ac.currentTime, 0.16, 'square', 0.075, 5200, true); },
      fire(n) {
        if (!live()) return;
        const t = ac.currentTime;
        for (let i = 0; i < Math.min(n, 6); i++) { const o = voice(note(CHORDS[chord][i % 4] + (i > 3 ? 5 : 0), 1), t + i * 0.035, 0.5, 'sawtooth', 0.11, 4800, true); o.frequency.exponentialRampToValueAtTime(note(CHORDS[chord][i % 4], 0), t + i * 0.035 + 0.45); }
        hiss(t, 0.22, 0.10, 7000, 900, 'bandpass', 1.4);
      },
      boom(size) { if (!live()) return; const t = ac.currentTime; hiss(t, 0.35 + size * 0.6, 0.16 + size * 0.15, 3200 + size * 900, 110); thump(t, 0.10 + size * 0.2, 170); },
      hit() { if (!live()) return; const t = ac.currentTime; hiss(t, 0.9, 0.5, 2600, 70); thump(t, 0.5, 120); voice(note(1, 0) * 1.03, t, 0.7, 'sawtooth', 0.12, 1500, true); },
      warp() { if (!live()) return; const t = ac.currentTime; hiss(t, 2.6, 0.12, 180, 5200, 'bandpass', 2.4); voice(note(0, 0), t, 2.2, 'triangle', 0.08, 1800, true).frequency.exponentialRampToValueAtTime(note(0, 2), t + 2.1); },
      arrive() { if (!live()) return; const t = ac.currentTime; [0, 2, 4, 7].forEach((d, i) => voice(note(d, 1), t + i * 0.09, 1.8, 'triangle', 0.06, 3000, true)); },
      wave() { if (!live()) return; const t = ac.currentTime; [0, 4, 7].forEach((d, i) => voice(note(d, 1), t + i * SIXTEENTH * 2, 0.6, 'sawtooth', 0.07, 2600, true)); },
      over() { if (!live()) return; const t = ac.currentTime; [7, 4, 2, 0].forEach((d, i) => voice(note(d, 0), t + i * 0.24, 1.6, 'triangle', 0.10, 1600, true)); }
    };
    return api;
  };
})();
