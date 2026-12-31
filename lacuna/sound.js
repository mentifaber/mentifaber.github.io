// Lacuna's sound (bible §04): realistic, optional, OFF by default, never autoplayed, one clear switch. Nothing is a
// file: each sound is modelled in Web Audio from what makes it physically (a rubber stamp on paper on a desk, dry paper,
// a steel drawer on runners, a lever detent, a room's mains hum), so there is nothing to license and nothing to load.
// Sound off: the paper does the talking (the visuals never depend on sound). The audio context starts only on the switch.
(() => {
  "use strict";
  const KEY = "lacuna-sound";
  let ctx = null, master = null, hum = null, on = false;
  const sw = document.getElementById("sound");
  const stored = () => { try { return localStorage.getItem(KEY) === "on"; } catch (e) { return false; } };
  const store = (v) => { try { localStorage.setItem(KEY, v ? "on" : "off"); } catch (e) {} };

  function noise(seconds) {
    const n = Math.ceil(ctx.sampleRate * seconds), b = ctx.createBuffer(1, n, ctx.sampleRate), d = b.getChannelData(0);
    let last = 0; for (let i = 0; i < n; i++) { const w = Math.random() * 2 - 1; last = 0.97 * last + 0.03 * w; d[i] = w * 0.6 + last * 2.2; } // white with a little body
    const s = ctx.createBufferSource(); s.buffer = b; return s;
  }
  const env = (g, t, a, peak, d) => { g.gain.cancelScheduledValues(t); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + a + d); };
  function chain(...nodes) { for (let i = 0; i < nodes.length - 1; i++) nodes[i].connect(nodes[i + 1]); return nodes[nodes.length - 1]; }

  const SOUNDS = {
    // a rubber stamp landing on paper on a wooden desk: a low thock that drops in pitch, a soft transient, desk body
    stamp(t) {
      const o = ctx.createOscillator(), og = ctx.createGain(); o.type = "sine"; o.frequency.setValueAtTime(92, t); o.frequency.exponentialRampToValueAtTime(52, t + 0.09);
      env(og, t, 0.003, 0.55, 0.16); chain(o, og, master); o.start(t); o.stop(t + 0.3);
      const n = noise(0.12), lp = ctx.createBiquadFilter(), ng = ctx.createGain(); lp.type = "lowpass"; lp.frequency.value = 850; env(ng, t, 0.001, 0.35, 0.045); chain(n, lp, ng, master); n.start(t);
      const n2 = noise(0.3), bp = ctx.createBiquadFilter(), bg = ctx.createGain(); bp.type = "bandpass"; bp.frequency.value = 190; bp.Q.value = 6; env(bg, t, 0.004, 0.5, 0.18); chain(n2, bp, bg, master); n2.start(t);
    },
    // dry paper: grains of band-limited noise, irregular, a quarter-second or so
    rustle(t) {
      const dur = 0.22 + Math.random() * 0.18, n = noise(dur + 0.05), bp = ctx.createBiquadFilter(), hp = ctx.createBiquadFilter(), g = ctx.createGain();
      bp.type = "bandpass"; bp.frequency.value = 3200 + Math.random() * 1600; bp.Q.value = 0.8; hp.type = "highpass"; hp.frequency.value = 1400;
      g.gain.setValueAtTime(0.0001, t);
      for (let k = 0, x = t; x < t + dur; k++) { const a = 0.05 + Math.random() * 0.16; g.gain.setValueAtTime(0.0001, x); g.gain.exponentialRampToValueAtTime(a, x + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, x + 0.012 + Math.random() * 0.03); x += 0.012 + Math.random() * 0.035; }
      chain(n, bp, hp, g, master); n.start(t);
    },
    // a steel drawer on runners: friction that wavers, then the stop: a low clunk with a short metallic ring
    drawer(t) {
      const d = 0.42, n = noise(d + 0.1), bp = ctx.createBiquadFilter(), g = ctx.createGain(); bp.type = "bandpass"; bp.frequency.setValueAtTime(900, t); bp.frequency.linearRampToValueAtTime(1300, t + d); bp.Q.value = 3;
      g.gain.setValueAtTime(0.0001, t); for (let x = t; x < t + d; x += 0.018) g.gain.linearRampToValueAtTime(0.03 + Math.random() * 0.05, x);
      g.gain.exponentialRampToValueAtTime(0.0001, t + d + 0.02); chain(n, bp, g, master); n.start(t);
      const e = t + d, o = ctx.createOscillator(), og = ctx.createGain(); o.frequency.setValueAtTime(110, e); o.frequency.exponentialRampToValueAtTime(70, e + 0.08); env(og, e, 0.002, 0.4, 0.12); chain(o, og, master); o.start(e); o.stop(e + 0.25);
      for (const [f, a] of [[640, 0.05], [1310, 0.03], [2150, 0.015]]) { const r = ctx.createOscillator(), rg = ctx.createGain(); r.frequency.value = f; env(rg, e, 0.001, a, 0.22); chain(r, rg, master); r.start(e); r.stop(e + 0.3); }
    },
    // a lever passing a detent: a short dry click with a small spring ping
    detent(t) {
      const n = noise(0.02), hp = ctx.createBiquadFilter(), g = ctx.createGain(); hp.type = "highpass"; hp.frequency.value = 2500; env(g, t, 0.0005, 0.25, 0.012); chain(n, hp, g, master); n.start(t);
      const o = ctx.createOscillator(), og = ctx.createGain(); o.frequency.value = 2380; env(og, t, 0.001, 0.03, 0.04); chain(o, og, master); o.start(t); o.stop(t + 0.08);
    },
  };

  function startHum() {
    // the room: mains hum and a little air, very low; fades in, never loud
    hum = ctx.createGain(); hum.gain.setValueAtTime(0.0001, ctx.currentTime); hum.gain.exponentialRampToValueAtTime(0.012, ctx.currentTime + 2.5); hum.connect(master);
    for (const [f, a] of [[60, 1], [120, 0.45], [180, 0.18], [240, 0.08]]) { const o = ctx.createOscillator(), g = ctx.createGain(); o.frequency.value = f; g.gain.value = a; chain(o, g, hum); o.start(); }
    const n = noise(4), lp = ctx.createBiquadFilter(), g = ctx.createGain(); n.loop = true; lp.type = "lowpass"; lp.frequency.value = 420; g.gain.value = 0.25; chain(n, lp, g, hum); n.start();
  }

  function set(v, fromUser) {
    on = v; store(v);
    if (sw) { sw.setAttribute("aria-pressed", String(v)); sw.querySelector(".state").textContent = v ? "on" : "off"; }
    if (v) {
      if (!ctx) { const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return; ctx = new AC(); master = ctx.createGain(); master.gain.value = 0.8; master.connect(ctx.destination); startHum(); }
      ctx.resume(); if (fromUser) SOUNDS.detent(ctx.currentTime + 0.01);
    } else if (ctx) ctx.suspend();
  }
  if (sw) sw.addEventListener("click", () => set(!on, true));
  // remembered "on" is honoured only after the person's next gesture: nothing ever plays on page load
  if (stored() && sw) { sw.querySelector(".state").textContent = "on (resumes on your next tap)"; addEventListener("pointerdown", () => set(true, false), { once: true }); }

  window.LacunaSound = {
    play(name) { if (!on || !ctx || ctx.state !== "running" || !SOUNDS[name]) return false; SOUNDS[name](ctx.currentTime + 0.005); return true; },
    get on() { return on; },
    // renders one sound silently (no speakers) and reports its level and length: used by the tests
    async measure(name) {
      const keep = [ctx, master], off = new OfflineAudioContext(1, 44100 * 1.2, 44100);
      ctx = off; master = off.createGain(); master.gain.value = 0.8; master.connect(off.destination); SOUNDS[name](0.01);
      [ctx, master] = keep;
      const d = (await off.startRendering()).getChannelData(0); let peak = 0, sum = 0, last = 0;
      for (let i = 0; i < d.length; i++) { const a = Math.abs(d[i]); peak = Math.max(peak, a); sum += d[i] * d[i]; if (a > 0.003) last = i; }
      return { peak, rms: Math.sqrt(sum / d.length), seconds: last / 44100 };
    },
  };
})();
