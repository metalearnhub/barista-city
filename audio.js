// Barista City — sound engine. Every sound is synthesized live with the Web Audio API.
'use strict';

const SFX = (() => {
  let ctx = null, master, comp, bus = {}, noiseBuf = null, muted = false;
  const vols = { music: 0.55, amb: 0.6, sfx: 0.85 };
  let musicOn = false, ambOn = false, musicTimer = null, ambTimers = [], ambNodes = [];

  function init() {
    if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return true; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    try { ctx = new AC(); } catch (e) { return false; }
    comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14; comp.ratio.value = 4;
    master = ctx.createGain(); master.gain.value = muted ? 0 : 0.9;
    master.connect(comp); comp.connect(ctx.destination);
    for (const k of ['music', 'amb', 'sfx']) {
      bus[k] = ctx.createGain(); bus[k].gain.value = vols[k]; bus[k].connect(master);
    }
    const len = ctx.sampleRate * 2;
    noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    return true;
  }
  const now = () => ctx.currentTime;
  const ok = () => ctx && ctx.state !== 'closed';

  function noise(loop = true) {
    const s = ctx.createBufferSource(); s.buffer = noiseBuf; s.loop = loop;
    s.playbackRate.value = 0.9 + Math.random() * 0.2; return s;
  }
  function filt(type, f, q = 1) { const b = ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; return b; }
  function gain(v = 0) { const g = ctx.createGain(); g.gain.value = v; return g; }
  function osc(type, f) { const o = ctx.createOscillator(); o.type = type; o.frequency.value = f; return o; }

  // A decaying sine partial.
  function tone(f, t, dur, vol, out, type = 'sine', attack = 0.003) {
    const o = osc(type, f), g = gain(0);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(out); o.start(t); o.stop(t + dur + 0.05);
    return o;
  }
  // A short filtered noise burst.
  function burst(t, dur, vol, type, f, q, out, f2) {
    const s = noise(false), b = filt(type, f, q), g = gain(0);
    if (f2) b.frequency.exponentialRampToValueAtTime(f2, t + dur);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(b); b.connect(g); g.connect(out);
    s.start(t, Math.random() * 1.5); s.stop(t + dur + 0.05);
  }
  function clink(t, base, vol, out) {
    const r = [1, 1.63, 2.47, 3.6];
    r.forEach((m, i) => tone(base * m * (0.98 + Math.random() * 0.04), t, 0.35 - i * 0.06, vol / (i + 1.4), out));
  }

  const SHOTS = {
    cup(t, o) { clink(t, 2100, 0.22, o); tone(170, t, 0.09, 0.25, o); },
    glass(t, o) { clink(t, 3300, 0.16, o); },
    tamp(t, o) { const x = osc('sine', 95), g = gain(0); x.frequency.exponentialRampToValueAtTime(48, t + 0.18);
      g.gain.setValueAtTime(0.7, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.22); x.connect(g); g.connect(o); x.start(t); x.stop(t + 0.3);
      burst(t, 0.08, 0.25, 'lowpass', 600, 1, o); },
    click(t, o) { tone(2400, t, 0.03, 0.25, o, 'square'); tone(1200, t + 0.01, 0.04, 0.2, o); },
    lock(t, o) { burst(t, 0.06, 0.4, 'bandpass', 2600, 2, o); tone(880, t, 0.16, 0.18, o, 'triangle'); tone(1460, t + 0.02, 0.12, 0.12, o);
      burst(t + 0.12, 0.05, 0.3, 'bandpass', 3200, 3, o); },
    knock(t, o) { tone(70, t, 0.25, 0.8, o); burst(t, 0.15, 0.5, 'lowpass', 500, 1, o); tone(72, t + 0.16, 0.18, 0.4, o); },
    bell(t, o) { const f = 1680; [[1, .45, 2.4], [2.32, .25, 1.6], [4.25, .14, 1.0], [6.63, .07, .6]]
      .forEach(([m, v, d]) => { tone(f * m, t, d, v, o); tone(f * m * 1.004, t, d, v * 0.5, o); });
      burst(t, 0.02, 0.4, 'highpass', 5000, 1, o); },
    door(t, o) { tone(1318, t, 1.4, 0.18, o, 'triangle'); tone(1046, t + 0.22, 1.6, 0.18, o, 'triangle'); },
    coin(t, o) { clink(t, 2700, 0.18, o); clink(t + 0.09, 3500, 0.16, o); clink(t + 0.2, 3100, 0.12, o); },
    pump(t, o) { burst(t, 0.16, 0.35, 'lowpass', 1400, 1, o, 500); tone(1900, t, 0.03, 0.12, o, 'square'); },
    shake(t, o) { for (let i = 0; i < 4; i++) burst(t + i * 0.09, 0.06, 0.25, 'highpass', 4200, 1, o); },
    whip(t, o) { burst(t, 0.7, 0.35, 'bandpass', 4500, 1.2, o, 1500); },
    ice(t, o) { for (let i = 0; i < 6; i++) clink(t + i * 0.05 + Math.random() * 0.03, 2600 + Math.random() * 2500, 0.08, o); },
    scoop(t, o) { burst(t, 0.25, 0.3, 'lowpass', 700, 1, o, 300); tone(220, t + 0.05, 0.15, 0.2, o); },
    swoosh(t, o) { burst(t, 0.3, 0.25, 'bandpass', 900, 1.5, o, 3000); },
    sparkle(t, o) { [2093, 2637, 3136].forEach((f, i) => tone(f, t + i * 0.06, 0.4, 0.1, o)); },
    levelup(t, o) { [523, 659, 784, 1046, 1318].forEach((f, i) => { tone(f, t + i * 0.09, 0.6, 0.2, o, 'triangle'); tone(f * 2, t + i * 0.09, 0.3, 0.05, o); }); },
    leveldown(t, o) { [523, 466, 392, 330].forEach((f, i) => tone(f, t + i * 0.14, 0.4, 0.16, o, 'triangle')); },
    fail(t, o) { tone(330, t, 0.25, 0.18, o, 'triangle'); tone(247, t + 0.18, 0.4, 0.18, o, 'triangle'); },
    walkout(t, o) { burst(t, 0.4, 0.2, 'lowpass', 400, 1, o); tone(196, t, 0.5, 0.12, o, 'triangle'); },
    star(t, o) { tone(1568, t, 0.3, 0.14, o); tone(2349, t + 0.05, 0.3, 0.08, o); },
    tap(t, o) { tone(900, t, 0.05, 0.08, o); },
    dump(t, o) { burst(t, 0.5, 0.35, 'lowpass', 900, 1, o, 200); clink(t + 0.3, 1800, 0.1, o); }
  };

  function play(name) {
    if (!ok() || muted) return;
    const f = SHOTS[name]; if (f) f(now() + 0.005, bus.sfx);
  }

  // ---- Continuous machine sounds ----
  function loop(name) {
    if (!ok()) return { stop() {}, set() {} };
    const t = now(), out = gain(0), nodes = [], timers = [];
    out.connect(bus.sfx);
    const add = n => { nodes.push(n); return n; };
    const fadeIn = (v, d = 0.08) => { out.gain.setValueAtTime(0, t); out.gain.linearRampToValueAtTime(v, t + d); };
    const h = { set() {} };

    if (name === 'grind') {
      const m = add(osc('sawtooth', 50)), m2 = add(osc('square', 100)), lp = filt('lowpass', 900, 2), mg = gain(0.35), m2g = gain(0.06);
      m.frequency.exponentialRampToValueAtTime(118, t + 0.35); m2.frequency.exponentialRampToValueAtTime(236, t + 0.35);
      m.connect(lp); m2.connect(m2g); m2g.connect(lp); lp.connect(mg); mg.connect(out);
      const n = add(noise()), bp = filt('bandpass', 3200, 0.8), ng = gain(0.5);
      const lfo = add(osc('square', 27)), lg = gain(0.25); lfo.connect(lg); lg.connect(ng.gain);
      n.connect(bp); bp.connect(ng); ng.connect(out);
      fadeIn(0.55, 0.15);
      timers.push(setInterval(() => { const tt = now(); for (let i = 0; i < 3; i++) burst(tt + Math.random() * 0.04, 0.012, 0.35, 'highpass', 2500, 1, out); }, 45));
      h.stop = () => { const tt = now(); m.frequency.cancelScheduledValues(tt); m.frequency.setValueAtTime(m.frequency.value, tt);
        m.frequency.exponentialRampToValueAtTime(30, tt + 0.5); end(0.5); };
    } else if (name === 'brew') {
      const p = add(osc('sawtooth', 50)), lp = filt('lowpass', 260, 4), pg = gain(0.5);
      p.connect(lp); lp.connect(pg); pg.connect(out);
      const n = add(noise()), bp = filt('bandpass', 1100, 0.9), ng = gain(0.0);
      n.connect(bp); bp.connect(ng); ng.connect(out);
      fadeIn(0.5, 0.2);
      let flow = 0;
      timers.push(setInterval(() => { if (flow > 0.05) { const tt = now(); tone(600 + Math.random() * 500, tt, 0.07, 0.06 * flow, out); tone(900 + Math.random() * 600, tt + 0.03, 0.05, 0.04 * flow, out); } }, 70));
      h.set = v => { flow = v; ng.gain.setTargetAtTime(0.35 * v, now(), 0.1); bp.frequency.setTargetAtTime(900 + v * 500, now(), 0.2); };
      h.stop = () => end(0.25);
    } else if (name === 'steam') {
      const n = add(noise()), hp = filt('highpass', 2600, 0.7), hg = gain(0.4);
      const n2 = add(noise()), bp = filt('bandpass', 850, 1.5), bg = gain(0.25);
      const am = add(osc('square', 11)), amg = gain(0), sc = add(osc('sine', 400)), scg = gain(0);
      n.connect(hp); hp.connect(hg); hg.connect(out); am.connect(amg); amg.connect(hg.gain);
      n2.connect(bp); bp.connect(bg); bg.connect(out); sc.connect(scg); scg.connect(out);
      burst(t, 0.25, 0.5, 'highpass', 1500, 1, bus.sfx);
      fadeIn(0.5, 0.06);
      h.set = ({ mode, temp }) => { const tt = now(); const s = mode === 'stretch';
        amg.gain.setTargetAtTime(s ? 0.3 : 0, tt, 0.05); hp.frequency.setTargetAtTime(s ? 3600 : 2400, tt, 0.1);
        bg.gain.setTargetAtTime(s ? 0.12 : 0.32, tt, 0.1); bp.frequency.setTargetAtTime(600 + temp * 6, tt, 0.2);
        sc.frequency.setTargetAtTime(250 + temp * 9, tt, 0.2); scg.gain.setTargetAtTime(temp > 58 ? Math.min(0.05, (temp - 58) * 0.004) : 0, tt, 0.2); };
      h.stop = () => { burst(now(), 0.15, 0.3, 'highpass', 3000, 1, bus.sfx); end(0.12); };
    } else if (name === 'water' || name === 'milk' || name === 'pour') {
      const n = add(noise()), f1 = filt(name === 'milk' ? 'bandpass' : 'lowpass', name === 'milk' ? 420 : name === 'pour' ? 800 : 1600, name === 'milk' ? 3 : 1);
      const g1 = gain(0.6), lfo = add(osc('sine', name === 'milk' ? 6 : 3.3)), lg = gain(name === 'milk' ? 0.4 : 0.15);
      lfo.connect(lg); lg.connect(g1.gain); n.connect(f1); f1.connect(g1); g1.connect(out);
      fadeIn(name === 'pour' ? 0.35 : 0.45, 0.08);
      h.stop = () => end(0.15);
    }
    nodes.forEach(n => n.start && n.start(t));
    function end(d) {
      timers.forEach(clearInterval);
      const tt = now(); out.gain.cancelScheduledValues(tt); out.gain.setValueAtTime(out.gain.value, tt); out.gain.linearRampToValueAtTime(0, tt + d);
      nodes.forEach(n => { try { n.stop(tt + d + 0.05); } catch (e) {} });
      setTimeout(() => out.disconnect(), (d + 0.2) * 1000);
    }
    return h;
  }

  // ---- Café ambience: murmur of voices, cups and spoons ----
  function ambience(on) {
    ambOn = on; if (!ok()) return;
    ambTimers.forEach(clearInterval); ambTimers = [];
    ambNodes.forEach(n => { try { n.stop(); } catch (e) {} }); ambNodes = [];
    if (!on) return;
    const t = now();
    const room = noise(), lp = filt('lowpass', 420, 0.6), rg = gain(0.22);
    room.connect(lp); lp.connect(rg); rg.connect(bus.amb); room.start(t); ambNodes.push(room);
    for (let v = 0; v < 4; v++) {
      const s = noise(), bp = filt('bandpass', 350 + v * 260, 4), bp2 = filt('bandpass', 900 + v * 400, 5), g = gain(0);
      s.connect(bp); bp.connect(g); s.connect(bp2); bp2.connect(g); g.connect(bus.amb); s.start(t); ambNodes.push(s);
      ambTimers.push(setInterval(() => { const tt = now(); const talk = Math.random() < 0.55;
        g.gain.setTargetAtTime(talk ? 0.05 + Math.random() * 0.12 : 0.004, tt, 0.04 + Math.random() * 0.06);
        bp.frequency.setTargetAtTime(300 + v * 240 + Math.random() * 220, tt, 0.05); }, 110 + v * 37));
    }
    ambTimers.push(setInterval(() => {
      const tt = now() + Math.random() * 2, r = Math.random();
      if (r < 0.35) { for (let i = 0; i < 4 + Math.random() * 4; i++) clink(tt + i * 0.13, 3800 + Math.random() * 800, 0.025, bus.amb); }
      else if (r < 0.7) { clink(tt, 1900 + Math.random() * 500, 0.06, bus.amb); tone(160, tt, 0.07, 0.07, bus.amb); }
      else if (r < 0.85) burst(tt, 0.5, 0.05, 'highpass', 2500, 1, bus.amb);
    }, 2600));
  }

  // ---- Generative lo-fi café jazz ----
  const PROG = [
    [53, [0, 4, 7, 11]], [50, [0, 3, 7, 10]], [55, [0, 3, 7, 10]], [48, [0, 4, 7, 10]],
    [58, [0, 4, 7, 11]], [57, [0, 3, 7, 10]], [55, [0, 3, 7, 10]], [48, [0, 4, 7, 10, 14]]
  ];
  const mtof = m => 440 * Math.pow(2, (m - 69) / 12);
  let mOut = null, nextT = 0, step = 0;
  function keys(m, t, dur, vol) {
    const f = mtof(m);
    const o1 = osc('sine', f), o2 = osc('sine', f * 2.001), o3 = osc('triangle', f * 0.999), g = gain(0), g2 = gain(0.18);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.012);
    g.gain.exponentialRampToValueAtTime(vol * 0.35, t + 0.5); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o1.connect(g); o3.connect(g); o2.connect(g2); g2.connect(g); g.connect(mOut);
    [o1, o2, o3].forEach(o => { o.start(t); o.stop(t + dur + 0.05); });
  }
  function music(on) {
    musicOn = on; if (!ok()) return;
    clearInterval(musicTimer); musicTimer = null;
    if (!on) { if (mOut) { mOut.gain.setTargetAtTime(0, now(), 0.3); const o = mOut; setTimeout(() => o.disconnect(), 1500); mOut = null; } return; }
    mOut = gain(0); const warm = filt('lowpass', 3200, 0.5);
    mOut.connect(warm); warm.connect(bus.music); mOut.gain.setTargetAtTime(0.6, now(), 0.8);
    nextT = now() + 0.1; step = 0;
    const spb = 60 / 76, e8 = spb / 2;
    musicTimer = setInterval(() => {
      while (nextT < now() + 0.4) {
        const bar = Math.floor(step / 8) % PROG.length, s = step % 8, [root, iv] = PROG[bar];
        const swing = s % 2 ? e8 * 0.32 : 0, t = nextT + swing;
        if (s === 0) iv.forEach((x, i) => keys(root + 12 + x, t + i * 0.012, spb * 3.6, 0.05));
        if (s === 5 && Math.random() < 0.5) iv.slice(1).forEach(x => keys(root + 12 + x, t, spb * 1.5, 0.035));
        if (s % 2 === 0) { const bn = [0, 7, iv[1] + 12, 5][s / 2] ?? 0; tone(mtof(root - 12 + bn), t, spb * 0.9, 0.22, mOut, 'triangle', 0.01); }
        if (Math.random() < (s % 2 ? 0.22 : 0.38)) { const sc = [0, 2, 4, 7, 9, 12, 14]; const n = root + 24 + sc[Math.floor(Math.random() * sc.length)];
          tone(mtof(n), t, 0.9, 0.035, mOut); tone(mtof(n) * 3, t, 0.3, 0.006, mOut); }
        burst(t, 0.03, s % 2 ? 0.03 : 0.05, 'highpass', 7000, 1, mOut);
        if (s === 2 || s === 6) burst(t, 0.22, 0.07, 'bandpass', 2400, 0.6, mOut, 1600);
        if (s === 0 || s === 4) tone(60, t, 0.18, 0.12, mOut);
        nextT += e8; step++;
      }
    }, 90);
  }

  function pause() { if (ctx && ctx.state === 'running') ctx.suspend(); }
  function resume() { if (ctx && ctx.state === 'suspended') ctx.resume(); }
  function setVol(k, v) { vols[k] = v; if (bus[k]) bus[k].gain.setTargetAtTime(v, now(), 0.05); }
  function mute(m) { muted = m; if (master) master.gain.setTargetAtTime(m ? 0 : 0.9, now(), 0.05); }
  function resumeLoops() { if (ambOn) ambience(true); if (musicOn) music(true); }

  return { init, pause, resume, play, loop, ambience, music, setVol, mute, resumeLoops, get ready() { return !!ctx; }, get muted() { return muted; }, vols };
})();
