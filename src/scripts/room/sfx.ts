// Synthesized sound for the simulation room: no audio files, everything is built in Web Audio.
// Steel rings as a stack of inharmonic partials, swings are swept noise, the room hums underneath.

export interface Sfx {
  unlock(): void;
  swing(): void;
  hit(kill: boolean): void;
  parry(): void;
  dodge(): void;
  hurt(): void;
  step(run: boolean): void;
  wheel(): void;
  desync(): void;
  muted: boolean;
  setMuted(m: boolean): void;
}

export function createSfx(): Sfx {
  let ctx: AudioContext | null = null;
  let out: GainNode | null = null;
  let noise: AudioBuffer | null = null;
  let muted = false;

  function init() {
    if (ctx) return;
    const AC = window.AudioContext || (window as any).webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16; comp.ratio.value = 5;
    out = ctx.createGain(); out.gain.value = muted ? 0 : 0.8;
    out.connect(comp); comp.connect(ctx.destination);
    // short room reverb from decaying noise
    const len = Math.floor(ctx.sampleRate * 1.6);
    const ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2); }
    verb = ctx.createConvolver(); verb.buffer = ir;
    const vg = ctx.createGain(); vg.gain.value = 0.28; verb.connect(vg); vg.connect(out);
    noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const nd = noise.getChannelData(0); for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
    hum();
  }
  let verb: ConvolverNode | null = null;

  function dest(wet = 0.4) {
    const g = ctx!.createGain();
    g.connect(out!);
    if (wet > 0 && verb) { const s = ctx!.createGain(); s.gain.value = wet; g.connect(s); s.connect(verb); }
    return g;
  }

  function noiseHit(t: number, dur: number, f0: number, f1: number, q: number, gain: number, type: BiquadFilterType = 'bandpass', wet = 0.3) {
    const src = ctx!.createBufferSource(); src.buffer = noise; src.loop = true;
    const f = ctx!.createBiquadFilter(); f.type = type; f.Q.value = q;
    f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(Math.max(40, f1), t + dur);
    const g = ctx!.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + dur * 0.25); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f); f.connect(g); g.connect(dest(wet));
    src.start(t, Math.random() * 0.5); src.stop(t + dur + 0.05);
  }

  function ring(t: number, base: number, dur: number, gain: number) {
    // struck steel: inharmonic partials with their own decays
    const parts = [1, 2.76, 5.4, 8.93, 13.34];
    parts.forEach((r, i) => {
      const o = ctx!.createOscillator(); o.type = 'sine'; o.frequency.value = base * r * (1 + (Math.random() - 0.5) * 0.01);
      const g = ctx!.createGain(); const a = gain / (i + 1.2);
      g.gain.setValueAtTime(a, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur / (1 + i * 0.6));
      o.connect(g); g.connect(dest(0.5)); o.start(t); o.stop(t + dur);
    });
  }

  function thud(t: number, f: number, dur: number, gain: number) {
    const o = ctx!.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(f, t); o.frequency.exponentialRampToValueAtTime(f * 0.4, t + dur);
    const g = ctx!.createGain(); g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(dest(0.15)); o.start(t); o.stop(t + dur);
  }

  function hum() {
    // the Animus room tone: two detuned low drones and a breath of filtered air
    const t = ctx!.currentTime;
    const g = ctx!.createGain(); g.gain.value = 0.045; g.connect(out!);
    for (const f of [55, 55.4, 110.3]) { const o = ctx!.createOscillator(); o.type = 'sine'; o.frequency.value = f; o.connect(g); o.start(t); }
    const src = ctx!.createBufferSource(); src.buffer = noise; src.loop = true;
    const lp = ctx!.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 420;
    const ng = ctx!.createGain(); ng.gain.value = 0.05;
    src.connect(lp); lp.connect(ng); ng.connect(out!); src.start(t);
  }

  const now = () => (ctx ? ctx.currentTime + 0.005 : 0);
  const ok = () => { init(); return !!ctx && ctx.state !== 'closed'; };

  return {
    get muted() { return muted; },
    setMuted(m: boolean) { muted = m; if (out && ctx) out.gain.setTargetAtTime(m ? 0 : 0.8, ctx.currentTime, 0.05); },
    unlock() { init(); ctx?.resume(); },
    swing() {
      if (!ok()) return; const t = now();
      noiseHit(t, 0.28, 900, 3800, 1.4, 0.35, 'bandpass', 0.2);
    },
    hit(kill: boolean) {
      if (!ok()) return; const t = now();
      ring(t, kill ? 520 : 610 + Math.random() * 80, kill ? 1.2 : 0.8, kill ? 0.22 : 0.18);
      noiseHit(t, 0.12, 5200, 1800, 0.9, 0.5, 'highpass', 0.3);
      thud(t, kill ? 140 : 170, kill ? 0.35 : 0.2, kill ? 0.55 : 0.35);
      if (kill) noiseHit(t + 0.05, 0.6, 600, 120, 0.7, 0.18, 'lowpass', 0.5);
    },
    parry() {
      if (!ok()) return; const t = now();
      ring(t, 880, 1.4, 0.24); ring(t + 0.012, 1320, 0.9, 0.1);
      noiseHit(t, 0.08, 7000, 3000, 0.8, 0.45, 'highpass', 0.4);
    },
    dodge() {
      if (!ok()) return; const t = now();
      noiseHit(t, 0.32, 400, 1400, 0.9, 0.3, 'bandpass', 0.15);
    },
    hurt() {
      if (!ok()) return; const t = now();
      thud(t, 120, 0.3, 0.6); noiseHit(t, 0.25, 1200, 300, 0.7, 0.3, 'lowpass', 0.3);
      // the sync glitch
      const o = ctx!.createOscillator(); o.type = 'square'; o.frequency.setValueAtTime(1600, t); o.frequency.exponentialRampToValueAtTime(200, t + 0.18);
      const g = ctx!.createGain(); g.gain.setValueAtTime(0.05, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
      o.connect(g); g.connect(dest(0.3)); o.start(t); o.stop(t + 0.22);
    },
    step(run: boolean) {
      if (!ok()) return; const t = now();
      noiseHit(t, run ? 0.09 : 0.07, run ? 900 : 700, 250, 1.1, run ? 0.16 : 0.09, 'bandpass', 0.15);
    },
    wheel() {
      if (!ok()) return; const t = now();
      const o = ctx!.createOscillator(); o.type = 'triangle'; o.frequency.setValueAtTime(660, t); o.frequency.exponentialRampToValueAtTime(990, t + 0.06);
      const g = ctx!.createGain(); g.gain.setValueAtTime(0.08, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
      o.connect(g); g.connect(dest(0.2)); o.start(t); o.stop(t + 0.14);
    },
    desync() {
      if (!ok()) return; const t = now();
      for (let i = 0; i < 6; i++) { const o = ctx!.createOscillator(); o.type = 'sawtooth'; o.frequency.setValueAtTime(300 + i * 70, t + i * 0.05); o.frequency.exponentialRampToValueAtTime(40, t + 1.2);
        const g = ctx!.createGain(); g.gain.setValueAtTime(0.04, t + i * 0.05); g.gain.exponentialRampToValueAtTime(0.0001, t + 1.3); o.connect(g); g.connect(dest(0.6)); o.start(t + i * 0.05); o.stop(t + 1.4); }
    },
  };
}
