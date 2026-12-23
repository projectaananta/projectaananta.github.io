// Synthesized sound for the simulation room: no audio files, everything is built in Web Audio.
// Blows are low thuds with cloth noise, blade clashes are a scrape with a short ring, the room is quiet.

export interface Sfx {
  unlock(): void;
  swing(): void;
  hit(kill: boolean): void;
  parry(): void;
  dodge(): void;
  hurt(): void;
  step(run: boolean, vol?: number): void;
  wheel(): void;
  desync(): void;
  /** a man's effort or pain (the game's own grunts) */
  grunt(gain?: number): void;
  /** a guard's death cry */
  death(): void;
  /** a body landing on the slabs */
  fall(): void;
  /** the attack warning blip */
  blip(): void;
  /** a musket shot: flat crack and a long low boom */
  shot(): void;
  /** the musket's hammer cocks: the cue that a shot is coming */
  cock(): void;
  /** the gunshot warning: a rising tone with quickening ticks over the aim, so the shot is heard coming */
  warn(dur: number): void;
  muted: boolean;
  setMuted(m: boolean): void;
  /** the game's own recordings (an unpacked a.pak): steel clashes, blade hits, footsteps */
  load(data: ArrayBuffer): Promise<void>;
  /** closes the AudioContext when the room goes away (browsers cap how many can be open) */
  /** hold every sound where it is (the pause menu) and let it carry on */
  pause(on: boolean): void;
  dispose(): void;
}

export function createSfx(): Sfx {
  let ctx: AudioContext | null = null;
  let out: GainNode | null = null;
  let noise: AudioBuffer | null = null;
  let muted = false;
  const samples: Record<string, { buf: AudioBuffer; trim: number }[]> = {};
  // AAC carries encoder priming silence at the start: skip to the first real sound
  const findTrim = (b: AudioBuffer) => { const d = b.getChannelData(0); const n = Math.min(d.length, Math.floor(b.sampleRate * 0.08)); for (let i = 0; i < n; i++) if (Math.abs(d[i]) > 0.004) return Math.max(0, (i - 32) / b.sampleRate); return 0; };
  /** play one of the game's recordings in this category, if any loaded; true when it played */
  function sample(cat: string, gain: number, rate = 1, wet = 0.12) {
    const list = samples[cat]; if (!list || !list.length || !ctx || ctx.state !== 'running') return false;
    const pickd = list[Math.floor(Math.random() * list.length)];
    const src = ctx.createBufferSource(); src.buffer = pickd.buf;
    src.playbackRate.value = rate * (0.96 + Math.random() * 0.08);
    const g = ctx.createGain(); g.gain.value = gain; src.connect(g); g.connect(dest(wet)); src.start(now(), pickd.trim);
    return true;
  }

  function init() {
    if (ctx) return;
    const AC = window.AudioContext || (window as any).webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16; comp.ratio.value = 5;
    out = ctx.createGain(); out.gain.value = muted ? 0 : 0.65;
    out.connect(comp); comp.connect(ctx.destination);
    // short room reverb from decaying noise
    const len = Math.floor(ctx.sampleRate * 1.6);
    const ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2); }
    verb = ctx.createConvolver(); verb.buffer = ir;
    const vg = ctx.createGain(); vg.gain.value = 0.16; verb.connect(vg); vg.connect(out);
    noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const nd = noise.getChannelData(0); for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
  }
  let verb: ConvolverNode | null = null;
  let lastBlip = -9;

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
    const g = ctx!.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + Math.min(0.012, dur * 0.12)); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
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
  // Safari keeps the context suspended (or 'interrupted' after a tab switch): wake it and skip this one
  let held = false; // paused: nothing may wake the context
  const ok = () => { init(); if (!ctx || held || ctx.state === 'closed') return false; if (ctx.state !== 'running') { ctx.resume().catch(() => {}); return false; } return true; };

  return {
    get muted() { return muted; },
    setMuted(m: boolean) { muted = m; if (out && ctx) out.gain.setTargetAtTime(m ? 0 : 0.65, ctx.currentTime, 0.05); },
    unlock() { init(); if (!held) ctx?.resume().catch(() => {}); },
    pause(on: boolean) { held = on; if (!ctx || ctx.state === 'closed') return; (on ? ctx.suspend() : ctx.resume()).catch(() => {}); },
    // ok() then sees 'closed' and every sound becomes a no-op
    dispose() { if (ctx && ctx.state !== 'closed') ctx.close().catch(() => {}); },
    async load(data: ArrayBuffer) {
      init(); if (!ctx) return;
      const n = new DataView(data).getUint32(0, true);
      const head = JSON.parse(new TextDecoder().decode(new Uint8Array(data, 4, n))) as { c: string; o: number; n: number }[];
      const base = 4 + n;
      // one at a time: WebKit's decoder drops some when many AAC clips decode at once
      for (const h of head) {
        try { const b = await ctx.decodeAudioData(data.slice(base + h.o, base + h.o + h.n)); (samples[h.c] ??= []).push({ buf: b, trim: findTrim(b) }); }
        catch (e) { console.warn('sfx decode failed', h.c, e); }
      }
    },
    swing() {
      if (!ok()) return; const t = now();
      if (sample('swing', 0.75, 1, 0.08)) return;
      // a blade cutting air: a low, fast whoosh, not a hiss
      noiseHit(t, 0.22, 260, 1100, 0.8, 0.22, 'bandpass', 0.12);
    },
    hit(kill: boolean) {
      if (!ok()) return; const t = now();
      if (sample('hit', kill ? 1.0 : 0.8, kill ? 0.88 : 1)) { if (kill) thud(t, 80, 0.3, 0.45); return; }
      // steel into a body: a dull blow and a short cloth tear, no bell
      thud(t, kill ? 95 : 115, kill ? 0.32 : 0.18, kill ? 0.7 : 0.5);
      noiseHit(t, kill ? 0.16 : 0.1, 1600, 380, 0.7, kill ? 0.5 : 0.38, 'lowpass', 0.08);
      if (kill) { thud(t + 0.38, 70, 0.25, 0.45); noiseHit(t + 0.38, 0.2, 500, 120, 0.6, 0.25, 'lowpass', 0.1); }
    },
    parry() {
      if (!ok()) return; const t = now();
      if (sample('clash', 0.9, 1, 0.25)) return;
      // blade on blade: a hard scrape and a short ring that dies quickly
      noiseHit(t, 0.07, 4200, 2400, 1.2, 0.5, 'bandpass', 0.2);
      ring(t, 1180 + Math.random() * 120, 0.45, 0.07);
      thud(t, 160, 0.1, 0.25);
    },
    dodge() {
      if (!ok()) return; const t = now();
      if (sample('swing', 0.45, 0.8, 0.06)) return;
      noiseHit(t, 0.26, 200, 700, 0.7, 0.18, 'bandpass', 0.08);
    },
    hurt() {
      if (!ok()) return; const t = now();
      // Jaspreet cut: the game's own flesh hit, pitched down, under a body blow
      sample('grunt', 0.8, 0.95, 0.06);
      if (sample('hit', 0.95, 0.82, 0.1)) { thud(t, 95, 0.22, 0.4); return; }
      thud(t, 105, 0.24, 0.6); noiseHit(t, 0.16, 1400, 300, 0.7, 0.32, 'lowpass', 0.1);
    },
    step(run: boolean, vol = 1) {
      if (!ok()) return; const t = now();
      if (sample('step', (run ? 0.45 : 0.28) * vol, 1, 0.04)) return;
      noiseHit(t, 0.06, run ? 520 : 420, 160, 0.9, (run ? 0.07 : 0.04) * vol, 'lowpass', 0.05);
    },
    wheel() {
      if (!ok()) return; const t = now();
      const o = ctx!.createOscillator(); o.type = 'sine'; o.frequency.setValueAtTime(520, t); o.frequency.exponentialRampToValueAtTime(700, t + 0.05);
      const g = ctx!.createGain(); g.gain.setValueAtTime(0.04, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.09);
      o.connect(g); g.connect(dest(0.2)); o.start(t); o.stop(t + 0.14);
    },
    shot() {
      if (!ok()) return; const t = now();
      if (sample('shot', 1.0, 1, 0.3)) { thud(t, 58, 0.4, 0.6); return; }
      noiseHit(t, 0.05, 5200, 1800, 0.7, 0.9, 'highpass', 0.3);
      thud(t, 58, 0.55, 0.85); noiseHit(t, 0.6, 900, 90, 0.5, 0.45, 'lowpass', 0.6);
    },
    warn(_dur: number) {
      // the gunshot warning: the same alert, sounded once as the musket comes up
      this.blip();
    },
    grunt(gain = 0.7) { if (!ok()) return; sample('grunt', gain, 1, 0.08); },
    death() { if (!ok()) return; sample('death', 0.85, 1, 0.12); },
    fall() { if (!ok()) return; const t = now(); if (!sample('fall', 0.9, 1, 0.08)) thud(t, 70, 0.25, 0.45); },
    blip() {
      if (!ok() || !ctx) return; const t = now();
      // the alert is a 2.8 s stinger: once per threat wave, never stacked
      if (t - lastBlip < 1.6) return; lastBlip = t;
      if (sample('blip', 0.7, 1, 0.05)) return;
      // fallback until the game's blip is in: one short bright ping
      const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.setValueAtTime(1760, t);
      const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.09, t + 0.005); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.14);
      o.connect(g); g.connect(dest(0.1)); o.start(t); o.stop(t + 0.16);
    },
    cock() {
      if (!ok()) return; const t = now();
      noiseHit(t, 0.03, 3200, 2600, 3, 0.25, 'bandpass', 0.05); noiseHit(t + 0.09, 0.025, 2600, 2200, 3, 0.3, 'bandpass', 0.05);
    },
    desync() {
      if (!ok()) return; const t = now();
      for (let i = 0; i < 6; i++) { const o = ctx!.createOscillator(); o.type = 'sawtooth'; o.frequency.setValueAtTime(300 + i * 70, t + i * 0.05); o.frequency.exponentialRampToValueAtTime(40, t + 1.2);
        const g = ctx!.createGain(); g.gain.setValueAtTime(0.04, t + i * 0.05); g.gain.exponentialRampToValueAtTime(0.0001, t + 1.3); o.connect(g); g.connect(dest(0.6)); o.start(t + i * 0.05); o.stop(t + 1.4); }
    },
  };
}
