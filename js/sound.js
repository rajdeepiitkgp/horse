/*
 * sound.js: hoofbeats, breath and a snort, synthesised so there is nothing to download.
 * Hoofbeats are triggered by the same footfalls that move the legs.
 */
(function () {
  'use strict';
  const E = window.Equus;
  E.createSound = function () {
    let ctx = null, out = null, noise = null, on = false;
    function start() {
      const A = window.AudioContext || window.webkitAudioContext; if (!A) return false;
      ctx = new A(); out = ctx.createGain(); out.gain.value = 0.0001;
      const comp = ctx.createDynamicsCompressor(); out.connect(comp); comp.connect(ctx.destination);
      noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
      const d = noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      const w = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();       // light wind
      w.buffer = noise; w.loop = true; f.type = 'lowpass'; f.frequency.value = 320; g.gain.value = 0.035; w.connect(f); f.connect(g); g.connect(out); w.start();
      return true;
    }
    const burst = (t, dur, type, freq, q, vol, pan) => {
      const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain(), p = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
      s.buffer = noise; f.type = type; f.frequency.value = freq; f.Q.value = q;
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      s.connect(f); f.connect(g); if (p) { p.pan.value = pan; g.connect(p); p.connect(out); } else g.connect(out);
      s.start(t, Math.random() * 1.5, dur + 0.05); return g;
    };
    return {
      get on() { return on; },
      toggle() {
        if (!ctx && !start()) return false;
        on = !on; ctx.resume();
        out.gain.cancelScheduledValues(ctx.currentTime); out.gain.setTargetAtTime(on ? 0.9 : 0.0001, ctx.currentTime, 0.08);
        return on;
      },
      hoof(leg, speed) {
        if (!on) return;
        const t = ctx.currentTime, k = Math.min(1, 0.22 + speed / 11), pan = leg.side * 0.25, tone = leg.front ? 1.12 : 0.94, o = ctx.createOscillator(), g = ctx.createGain();
        o.type = 'sine'; o.frequency.setValueAtTime(118 * tone, t); o.frequency.exponentialRampToValueAtTime(46 * tone, t + 0.09);
        g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.75 * k, t + 0.005); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.15);
        o.connect(g); g.connect(out); o.start(t); o.stop(t + 0.2);
        burst(t, 0.07, 'lowpass', 620 + 500 * k, 0.8, 0.42 * k, pan);
        burst(t + 0.012, 0.13, 'bandpass', 2300, 0.7, 0.05 * k, pan);
      },
      breath(k) { if (on) { const t = ctx.currentTime; burst(t, 0.22, 'bandpass', 900, 0.9, 0.10 * k, 0); } },
      snort() {
        if (!on) return;
        const t = ctx.currentTime, s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain(), lfo = ctx.createOscillator(), lg = ctx.createGain(), trem = ctx.createGain();
        s.buffer = noise; f.type = 'bandpass'; f.Q.value = 1.1; f.frequency.setValueAtTime(1250, t); f.frequency.exponentialRampToValueAtTime(420, t + 0.75);
        g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.55, t + 0.05); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.85);
        lfo.type = 'triangle'; lfo.frequency.setValueAtTime(34, t); lfo.frequency.linearRampToValueAtTime(19, t + 0.8); trem.gain.value = 0.55; lg.gain.value = 0.45;
        lfo.connect(lg); lg.connect(trem.gain); s.connect(f); f.connect(trem); trem.connect(g); g.connect(out);
        s.start(t, Math.random(), 1); lfo.start(t); lfo.stop(t + 1);
      }
    };
  };
})();
