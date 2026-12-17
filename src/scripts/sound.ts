/**
 * Site sound: an optional looping theme plus short menu sounds made in code.
 * Off until the visitor turns it on; the choice and volume are remembered.
 * The audio lives on window, so it keeps playing across page changes.
 */
type Pref = { on: boolean; vol: number };
type SoundState = { pref: Pref; music: HTMLAudioElement | null; ctx: AudioContext | null; hasTrack: boolean };

const KEY = 'aananta:sound';
const TRACK = '/audio/theme.mp3';
const w = window as Window & { __aanantaSound?: SoundState };

function load(): Pref {
  try {
    const p = JSON.parse(localStorage.getItem(KEY) || '');
    return { on: !!p.on, vol: Math.min(1, Math.max(0, Number(p.vol ?? 0.5))) };
  } catch {
    return { on: false, vol: 0.5 };
  }
}

const s: SoundState = (w.__aanantaSound ??= { pref: load(), music: null, ctx: null, hasTrack: false });

function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify(s.pref));
  } catch {}
}

function ctx() {
  if (!s.ctx) {
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return null;
    s.ctx = new AC();
  }
  if (s.ctx.state === 'suspended') s.ctx.resume().catch(() => {});
  return s.ctx;
}

function music() {
  if (!s.music) {
    const a = new Audio();
    a.src = TRACK;
    a.loop = true;
    a.preload = 'none';
    a.volume = 0;
    a.addEventListener('canplay', () => (s.hasTrack = true));
    a.addEventListener('error', () => (s.hasTrack = false));
    // The theme sits under the page: quieter than the menu sounds, and lower again once it loops.
    let lastT = 0;
    a.addEventListener('timeupdate', () => {
      if (a.currentTime + 1 < lastT && plays < 2) {
        plays++;
        if (s.pref.on && !a.paused) fadeTo(level(), 2500);
      }
      lastT = a.currentTime;
    });
    s.music = a;
  }
  return s.music;
}

let plays = 1;
/** Music volume: 45% of the slider on the first play, 25% from the second play on. */
const level = () => s.pref.vol * (plays > 1 ? 0.25 : 0.45);

let fade = 0;
function fadeTo(target: number, ms = 900) {
  const a = music();
  cancelAnimationFrame(fade);
  const from = a.volume;
  const t0 = performance.now();
  const step = (t: number) => {
    const k = Math.min(1, (t - t0) / ms);
    a.volume = from + (target - from) * k;
    if (k < 1) fade = requestAnimationFrame(step);
    else if (target === 0) a.pause();
  };
  fade = requestAnimationFrame(step);
}

function startMusic() {
  const a = music();
  if (a.paused) a.play().catch(() => {});
  fadeTo(level());
}

/** A short tone: kind 'hover' is a soft tick, 'select' a two-step blip, 'back' a low drop. */
export function sfx(kind: 'hover' | 'select' | 'back' = 'hover') {
  if (!s.pref.on || s.pref.vol === 0) return;
  const c = ctx();
  if (!c) return;
  const now = c.currentTime;
  const out = c.createGain();
  out.gain.value = s.pref.vol * (kind === 'hover' ? 0.14 : 0.24);
  out.connect(c.destination);
  const notes: [number, number, number][] =
    kind === 'hover' ? [[1760, 0, 0.05]] : kind === 'select' ? [[880, 0, 0.07], [1320, 0.06, 0.1]] : [[440, 0, 0.12]];
  for (const [f, at, len] of notes) {
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = kind === 'hover' ? 'sine' : 'triangle';
    o.frequency.setValueAtTime(f, now + at);
    if (kind === 'back') o.frequency.exponentialRampToValueAtTime(220, now + at + len);
    g.gain.setValueAtTime(0.0001, now + at);
    g.gain.exponentialRampToValueAtTime(1, now + at + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, now + at + len);
    o.connect(g).connect(out);
    o.start(now + at);
    o.stop(now + at + len + 0.02);
  }
}

export function setOn(on: boolean) {
  s.pref.on = on;
  save();
  if (on) {
    ctx();
    startMusic();
    sfx('select');
  } else if (s.music) fadeTo(0, 400);
  render();
}

export function setVol(v: number) {
  s.pref.vol = Math.min(1, Math.max(0, v));
  save();
  if (s.pref.on && s.music && !s.music.paused) {
    cancelAnimationFrame(fade);
    s.music.volume = level();
  }
  render();
}

function render() {
  document.querySelectorAll<HTMLElement>('[data-sound]').forEach((el) => {
    el.dataset.on = String(s.pref.on && s.pref.vol > 0);
    const btn = el.querySelector<HTMLButtonElement>('[data-sound-toggle]');
    const range = el.querySelector<HTMLInputElement>('[data-sound-vol]');
    if (btn) {
      btn.setAttribute('aria-pressed', String(s.pref.on));
      btn.setAttribute('aria-label', s.pref.on ? 'Sound on. Turn sound off' : 'Sound off. Turn sound on');
    }
    if (range) {
      range.value = String(Math.round(s.pref.vol * 100));
      range.style.setProperty('--fill', `${Math.round(s.pref.vol * 100)}%`);
    }
  });
}

function bind() {
  document.querySelectorAll<HTMLElement>('[data-sound]').forEach((el) => {
    if (el.dataset.bound) return;
    el.dataset.bound = '1';
    el.querySelector('[data-sound-toggle]')?.addEventListener('click', () => setOn(!s.pref.on));
    const range = el.querySelector<HTMLInputElement>('[data-sound-vol]');
    range?.addEventListener('input', () => {
      const v = Number(range.value) / 100;
      if (v > 0 && !s.pref.on) setOn(true);
      setVol(v);
    });
  });
  render();
}

if (!w.__aanantaSound || !(w as { __aanantaSoundBound?: boolean }).__aanantaSoundBound) {
  (w as { __aanantaSoundBound?: boolean }).__aanantaSoundBound = true;

  // Browsers only allow sound after a tap or key, so a saved "on" resumes at the first one.
  const resume = () => {
    if (s.pref.on) startMusic();
    window.removeEventListener('pointerdown', resume);
    window.removeEventListener('keydown', resume);
  };
  window.addEventListener('pointerdown', resume);
  window.addEventListener('keydown', resume);

  // Menu sounds: a tick on hover or focus, a blip on choosing.
  const HOVER = 'a, button, [role="button"], .pin, [data-sfx]';
  let last: Element | null = null;
  let lastAt = 0;
  const tick = (e: Event) => {
    if (!(e.target instanceof Element)) return;
    const el = e.target.closest(HOVER);
    if (!el || el === last) return;
    if (el.closest('[data-sound]')) return;
    const t = performance.now();
    last = el;
    if (t - lastAt < 60) return;
    lastAt = t;
    sfx('hover');
  };
  document.addEventListener('pointerover', (e) => {
    if ((e as PointerEvent).pointerType === 'mouse') tick(e);
  });
  document.addEventListener('focusin', tick);
  document.addEventListener('pointerout', (e) => {
    if (e.target instanceof Element && e.target.closest(HOVER) === last) last = null;
  });
  document.addEventListener('click', (e) => {
    if (!(e.target instanceof Element)) return;
    const el = e.target.closest(HOVER);
    if (!el || el.closest('[data-sound]')) return;
    sfx(el.matches('[data-close], [aria-label*="Close" i]') ? 'back' : 'select');
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') sfx('back');
  });

  document.addEventListener('astro:page-load', bind);
}
bind();
