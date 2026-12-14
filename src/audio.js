/* Procedural river, insects and birds */
export function makeAudio() {
  let ctx, master, waterGain, on = true, nextBird = 2, nextDrip = 1;
  function noise(seconds) {
    const b = ctx.createBuffer(1, ctx.sampleRate * seconds, ctx.sampleRate);
    const d = b.getChannelData(0);
    let l = 0;
    for (let i = 0; i < d.length; i++) { l = (l + 0.04 * (Math.random() * 2 - 1)) / 1.02; d[i] = l * 3; }
    const s = ctx.createBufferSource(); s.buffer = b; s.loop = true; s.start();
    return s;
  }
  function start() {
    if (ctx) { if (on) ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    master = ctx.createGain(); master.gain.value = 0; master.connect(ctx.destination);
    master.gain.linearRampToValueAtTime(on ? 0.7 : 0, ctx.currentTime + 2);
    const lp = ctx.createBiquadFilter(); lp.type = 'bandpass'; lp.frequency.value = 520; lp.Q.value = 0.5;
    waterGain = ctx.createGain(); waterGain.gain.value = 0.3;
    noise(6).connect(lp); lp.connect(waterGain); waterGain.connect(master);
  }
  function chirp(f0, f1, dur, vol, delay, pan) {
    const t = ctx.currentTime + delay;
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + dur * 0.25); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g);
    if (ctx.createStereoPanner) { const p = ctx.createStereoPanner(); p.pan.value = pan; g.connect(p); p.connect(master); } else g.connect(master);
    o.start(t); o.stop(t + dur + 0.05);
  }
  let hiss, nextBug = 4;
  function trill() {
    if (!hiss) {
      hiss = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      const d = hiss.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    const t = ctx.currentTime, src = ctx.createBufferSource(), bp = ctx.createBiquadFilter(), g = ctx.createGain();
    src.buffer = hiss; src.loop = true;
    bp.type = 'bandpass'; bp.frequency.value = 3200 + Math.random() * 2200; bp.Q.value = 9;
    const rate = 11 + Math.random() * 14, n = Math.floor(rate * (0.5 + Math.random() * 1.6)), peak = 0.025 + Math.random() * 0.035;
    g.gain.setValueAtTime(0, t);
    for (let i = 0; i < n; i++) {
      const at = t + i / rate * (0.93 + Math.random() * 0.14), v = peak * Math.sin(Math.PI * (i + 0.5) / n);
      g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(v, at + 0.012); g.gain.linearRampToValueAtTime(0, at + 0.035);
    }
    src.connect(bp); bp.connect(g);
    if (ctx.createStereoPanner) { const p = ctx.createStereoPanner(); p.pan.value = Math.random() * 1.6 - 0.8; g.connect(p); p.connect(master); } else g.connect(master);
    src.start(t); src.stop(t + n / rate + 0.3);
  }
  return {
    start,
    toggle() {
      on = !on;
      if (!ctx) { if (on) start(); else return false; }
      if (on) ctx.resume();
      master.gain.setTargetAtTime(on ? 0.7 : 0, ctx.currentTime, 0.1);
      return on;
    },
    update(time) {
      if (!ctx || !on || ctx.state !== 'running') return;
      waterGain.gain.setTargetAtTime(0.25 + 0.08 * Math.sin(time * 0.7) + 0.05 * Math.sin(time * 1.9), ctx.currentTime, 0.3);
      if (time > nextBug) { trill(); nextBug = time + 3 + Math.random() * 9; }
      if (time > nextDrip) { const f = 700 + Math.random() * 900; chirp(f, f * 1.8, 0.07, 0.03, 0, Math.random() - 0.5); nextDrip = time + 0.5 + Math.random() * 2.5; }
      if (time > nextBird) {
        const base = 1100 + Math.random() * 2200, n = 1 + Math.floor(Math.random() * 5), pan = Math.random() * 2 - 1;
        const up = Math.random() < 0.5 ? 1.45 : 0.7, gap = 0.14 + Math.random() * 0.2;
        for (let i = 0; i < n; i++) chirp(base, base * up, 0.11 + Math.random() * 0.1, 0.035, i * gap, pan);
        nextBird = time + 1.5 + Math.random() * 6;
      }
    }
  };
}
