/**
 * Two Blades: a small combat sequence on a canvas. Jaspreet (heavy talwar,
 * chakra special) and Ishpreet (fast katar chains, teer volley) against a
 * squad that attacks one at a time with a red glint before each blow, so a
 * counter is always readable. Swap fighters mid-fight; each keeps his or her
 * own health.
 */
import { onPage } from '../../lib/interlude';
import { makeHero3D, type Move } from './play3d';

type Kind = 'j' | 'i';
type Act = 'idle' | 'walk' | 'strike' | 'dodge' | 'hurt' | 'counter' | 'special' | 'down';

interface Body {
  x: number; y: number; vx: number; vy: number; face: 1 | -1;
  hp: number; max: number; act: Act; t: number; step: number;
}
interface Hero extends Body { kind: Kind; meter: number; queued: boolean }
interface Foe extends Body { cool: number; tell: number; leader: boolean; hit: boolean }
interface Shot { x: number; y: number; vx: number; kind: 'chakra' | 'teer'; life: number; hits: Set<Foe> }
interface Spark { x: number; y: number; vx: number; vy: number; life: number; col: string }

const W = 1280, H = 720, FLOOR_T = 380, FLOOR_B = 680;

const STATS: Record<Kind, { name: string; speed: number; reach: number; dmg: number; chain: number; strikeT: number; dodgeT: number; dodgeV: number; robe: string; trim: string; sash: string }> = {
  j: { name: 'Jaspreet', speed: 230, reach: 130, dmg: 2, chain: 3, strikeT: 0.42, dodgeT: 0.32, dodgeV: 520, robe: '#2c4a8a', trim: '#3d6fd6', sash: '#c0392b' },
  i: { name: 'Ishpreet', speed: 320, reach: 80, dmg: 1, chain: 3, strikeT: 0.2, dodgeT: 0.42, dodgeV: 700, robe: '#5a1f2e', trim: '#d9a52b', sash: '#d9a52b' },
};

onPage('play', {
  init(main) {
    const canvas = main.querySelector<HTMLCanvasElement>('[data-play-canvas]');
    const start = main.querySelector<HTMLElement>('[data-play-start]');
    const go = main.querySelector<HTMLButtonElement>('[data-play-go]');
    if (!canvas || !start || !go) return;
    const ctx = canvas.getContext('2d')!;
    const c3 = main.querySelector<HTMLCanvasElement>('[data-play-3d]');
    let j3: ReturnType<typeof makeHero3D> | null = null;
    try { j3 = c3 ? makeHero3D(c3, W, H, 112) : null; } catch (e) { console.warn('Two Blades: no WebGL, 2D fallback', e); if (c3) c3.hidden = true; }
    const j3on = () => !!j3 && j3.ready && hero().kind === 'j';
    const jMove = (h: Hero, m: Move, minT: number) => { if (h.kind === 'j' && j3 && j3.ready) h.t = Math.max(minT, j3.play(m) * 0.8); };
    const ctrl = new AbortController();
    const sig = { signal: ctrl.signal };

    const keys = new Set<string>();
    const pressed = new Set<string>();
    const map: Record<string, string> = {
      KeyW: 'up', ArrowUp: 'up', KeyS: 'down', ArrowDown: 'down', KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right',
      KeyJ: 'attack', KeyK: 'counter', KeyL: 'dodge', ShiftLeft: 'dodge', ShiftRight: 'dodge', KeyI: 'special', KeyQ: 'swap', Tab: 'swap',
    };
    let running = false;
    // Capture phase, so the site's own Q and E page shortcuts don't fire mid-fight.
    window.addEventListener('keydown', (e) => {
      if (!running) return;
      if (e.code === 'KeyE') { e.preventDefault(); e.stopImmediatePropagation(); return; }
      const k = map[e.code];
      if (!k) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (!keys.has(k)) pressed.add(k);
      keys.add(k);
    }, { ...sig, capture: true });
    window.addEventListener('keyup', (e) => { const k = map[e.code]; if (k) keys.delete(k); }, sig);
    main.querySelectorAll<HTMLButtonElement>('[data-play-touch] [data-k]').forEach((b) => {
      const k = b.dataset.k!;
      b.addEventListener('pointerdown', (e) => { e.preventDefault(); b.setPointerCapture(e.pointerId); b.classList.add('is-down'); if (!keys.has(k)) pressed.add(k); keys.add(k); }, sig);
      const up = () => { b.classList.remove('is-down'); keys.delete(k); };
      b.addEventListener('pointerup', up, sig);
      b.addEventListener('pointercancel', up, sig);
    });

    // ----- state
    const mk = (x: number, y: number, max: number): Body => ({ x, y, vx: 0, vy: 0, face: 1, hp: max, max, act: 'idle', t: 0, step: 0 });
    let heroes: Record<Kind, Hero>;
    let cur: Kind;
    let foes: Foe[];
    let shots: Shot[];
    let sparks: Spark[];
    let wave: number, score: number, banner: string, bannerT: number, over: boolean, shake: number, slow: number;

    function reset() {
      heroes = {
        j: { ...mk(420, 540, 12), kind: 'j', meter: 0, queued: false },
        i: { ...mk(420, 540, 9), kind: 'i', meter: 0, queued: false },
      };
      cur = 'j'; foes = []; shots = []; sparks = []; wave = 0; score = 0; over = false; shake = 0; slow = 0;
      nextWave();
    }
    function nextWave() {
      wave++;
      const n = Math.min(3 + wave, 8);
      for (let k = 0; k < n; k++) {
        const left = k % 2 === 0;
        const f: Foe = { ...mk(left ? -60 - k * 40 : W + 60 + k * 40, FLOOR_T + 40 + Math.random() * (FLOOR_B - FLOOR_T - 80), wave > 3 && k === 0 ? 5 : 3), cool: 1 + Math.random() * 2, tell: 0, leader: wave > 3 && k === 0, hit: false };
        foes.push(f);
      }
      banner = `Wave ${wave}`; bannerT = 1.6;
    }
    const hero = () => heroes[cur];
    const burst = (x: number, y: number, col: string, n = 10) => {
      for (let k = 0; k < n; k++) sparks.push({ x, y, vx: (Math.random() - 0.5) * 500, vy: -Math.random() * 380, life: 0.5 + Math.random() * 0.3, col });
    };

    function hurtFoe(f: Foe, dmg: number, dir: number) {
      if (f.act === 'down') return;
      f.hp -= dmg; f.tell = 0; f.vx = dir * 340; f.act = 'hurt'; f.t = 0.3; f.cool = Math.max(f.cool, 1.2);
      burst(f.x, f.y - 70, '#e9fffb', 6);
      if (f.hp <= 0) { f.act = 'down'; f.t = 1.2; score += f.leader ? 300 : 100; burst(f.x, f.y - 60, '#c0392b', 18); }
      const h = hero(); h.meter = Math.min(1, h.meter + 0.12);
    }

    // ----- update
    function update(dt: number) {
      if (slow > 0) { slow -= dt; dt *= 0.35; }
      const h = hero();
      const s = STATS[h.kind];
      if (over) { if (pressed.has('attack') || pressed.has('special')) reset(); pressed.clear(); return; }

      if (pressed.has('swap') && (h.act === 'idle' || h.act === 'walk') && heroes[cur === 'j' ? 'i' : 'j'].hp > 0) {
        const o = heroes[cur === 'j' ? 'i' : 'j'];
        o.x = h.x; o.y = h.y; o.face = h.face; o.act = 'idle';
        cur = o.kind; burst(o.x, o.y - 80, STATS[o.kind].trim, 14);
        banner = STATS[o.kind].name; bannerT = 0.8;
        pressed.clear();
        return;
      }

      h.t -= dt;
      const busy = h.act === 'strike' || h.act === 'dodge' || h.act === 'hurt' || h.act === 'counter' || h.act === 'special';
      if (busy && h.t <= 0) {
        if (h.act === 'strike' && h.queued && h.step < s.chain) { h.step++; h.queued = false; strike(h); }
        else { h.act = 'idle'; h.step = 0; h.queued = false; if (h.kind === 'j' && j3?.ready) j3.play('idle'); }
      }
      if (!busy || h.t <= 0) {
        let mx = 0, my = 0;
        if (keys.has('left')) mx -= 1; if (keys.has('right')) mx += 1;
        if (keys.has('up')) my -= 1; if (keys.has('down')) my += 1;
        if (h.act !== 'hurt') {
          h.vx = mx * s.speed; h.vy = my * s.speed * 0.6;
          if (mx) h.face = mx > 0 ? 1 : -1;
          h.act = mx || my ? 'walk' : 'idle';
        }
        if (pressed.has('attack')) { h.step = 1; strike(h); }
        else if (pressed.has('counter')) counter(h);
        else if (pressed.has('dodge')) { h.act = 'dodge'; h.t = s.dodgeT; h.vx = (mx || h.face) * s.dodgeV; h.vy = my * s.dodgeV * 0.4; }
        else if (pressed.has('special') && h.meter >= 1) special(h);
      } else if (h.act === 'strike' && pressed.has('attack')) h.queued = true;
      if (h.act === 'strike' || h.act === 'counter' || h.act === 'special') { h.vx *= 0.8; h.vy *= 0.8; }
      if (h.act === 'hurt') { h.vx *= 0.9; }
      h.x = Math.max(40, Math.min(W - 40, h.x + h.vx * dt));
      h.y = Math.max(FLOOR_T, Math.min(FLOOR_B, h.y + h.vy * dt));

      // foes: one attacks at a time, after a red glint
      const live = foes.filter((f) => f.act !== 'down');
      const attacking = live.some((f) => f.tell > 0 || f.act === 'strike');
      for (const f of foes) {
        f.t -= dt;
        if (f.act === 'down') continue;
        if (f.act === 'hurt') { f.vx *= 0.85; if (f.t <= 0) f.act = 'idle'; }
        const dx = h.x - f.x, dy = h.y - f.y;
        f.face = dx > 0 ? 1 : -1;
        const ring = 150 + (foes.indexOf(f) % 3) * 40;
        if (f.act === 'idle' || f.act === 'walk') {
          const dist = Math.hypot(dx, dy * 1.6);
          const want = dist > ring ? 1 : dist < ring - 40 ? -0.5 : 0;
          f.vx = (dx / (dist || 1)) * 120 * want + Math.sin(performance.now() / 900 + foes.indexOf(f)) * 30;
          f.vy = (dy / (dist || 1)) * 90 * want;
          f.act = Math.abs(f.vx) + Math.abs(f.vy) > 20 ? 'walk' : 'idle';
          f.cool -= dt;
          if (f.cool <= 0 && !attacking && h.hp > 0) { f.tell = f.leader ? 0.55 : 0.75; f.act = 'idle'; }
        }
        if (f.tell > 0) {
          f.tell -= dt; f.vx = 0; f.vy = 0;
          if (f.tell <= 0) { f.act = 'strike'; f.t = 0.32; f.hit = false; f.vx = f.face * 520; f.vy = (dy / (Math.abs(dy) + 30)) * 120; }
        }
        if (f.act === 'strike') {
          if (!f.hit && Math.abs(dx) < 90 && Math.abs(dy) < 40) {
            f.hit = true;
            if (h.act === 'dodge') { score += 10; }
            else { h.hp -= f.leader ? 2 : 1; h.act = 'hurt'; h.t = 0.35; h.vx = f.face * 300; shake = 0.25; burst(h.x, h.y - 70, '#c0392b', 12); }
          }
          f.vx *= 0.88;
          if (f.t <= 0) { f.act = 'idle'; f.cool = 1.4 + Math.random() * 2.2 - Math.min(wave * 0.1, 0.8); }
        }
        f.x += f.vx * dt; f.y = Math.max(FLOOR_T, Math.min(FLOOR_B, f.y + f.vy * dt));
      }
      foes = foes.filter((f) => !(f.act === 'down' && f.t <= 0));

      // shots
      for (const sh of shots) {
        sh.x += sh.vx * dt; sh.life -= dt;
        for (const f of foes) {
          if (f.act === 'down' || sh.hits.has(f)) continue;
          if (Math.abs(f.x - sh.x) < 40 && Math.abs(f.y - sh.y) < (sh.kind === 'chakra' ? 70 : 50)) { sh.hits.add(f); hurtFoe(f, sh.kind === 'chakra' ? 3 : 2, Math.sign(sh.vx)); }
        }
      }
      shots = shots.filter((sh) => sh.life > 0 && sh.x > -80 && sh.x < W + 80);
      for (const p of sparks) { p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 900 * dt; p.life -= dt; }
      sparks = sparks.filter((p) => p.life > 0);

      if (h.hp <= 0) {
        h.act = 'down';
        const o = heroes[cur === 'j' ? 'i' : 'j'];
        if (o.hp > 0) { o.x = h.x; o.y = h.y; cur = o.kind; banner = `${STATS[o.kind].name} steps in`; bannerT = 1.4; }
        else { over = true; banner = 'Fallen'; bannerT = 99; }
      }
      if (!foes.length && !over) nextWave();
      if (bannerT > 0) bannerT -= dt;
      if (shake > 0) shake -= dt;
      pressed.clear();
    }

    function strike(h: Hero) {
      const s = STATS[h.kind];
      h.act = 'strike'; h.t = s.strikeT; h.vx = h.face * 160;
      jMove(h, h.step >= 3 ? 'ender' : (['a1', 'a2', 'a3'] as Move[])[h.step - 1], s.strikeT);
      for (const f of foes) {
        const dx = (f.x - h.x) * h.face;
        if (dx > -10 && dx < s.reach + (h.kind === 'j' ? 20 : 0) && Math.abs(f.y - h.y) < (h.kind === 'j' ? 60 : 40)) {
          hurtFoe(f, h.step === s.chain ? s.dmg + 1 : s.dmg, h.face);
          if (h.kind === 'i') break; // the katar finds one target, the talwar sweeps
        }
      }
    }
    function counter(h: Hero) {
      const f = foes.find((f) => f.act !== 'down' && f.tell > 0 && Math.hypot(f.x - h.x, (f.y - h.y) * 1.6) < 260);
      h.act = 'counter'; h.t = 0.3;
      if (!f) return;
      jMove(h, 'counter', 0.3);
      h.face = f.x > h.x ? 1 : -1; h.x = f.x - h.face * 70; h.y = f.y;
      f.hp = 0; f.act = 'down'; f.t = 1.2; f.tell = 0; score += 200; slow = 0.35;
      burst(f.x, f.y - 70, '#c0392b', 24);
      h.meter = Math.min(1, h.meter + 0.25);
    }
    function special(h: Hero) {
      h.meter = 0; h.act = 'special'; h.t = 0.45;
      jMove(h, 'kill', 0.45);
      if (h.kind === 'j') shots.push({ x: h.x + h.face * 40, y: h.y, vx: h.face * 900, kind: 'chakra', life: 1.6, hits: new Set() });
      else for (let k = -2; k <= 2; k++) shots.push({ x: h.x + h.face * 30, y: Math.max(FLOOR_T, Math.min(FLOOR_B, h.y + k * 55)), vx: h.face * 1100, kind: 'teer', life: 1.2, hits: new Set() });
      burst(h.x, h.y - 90, STATS[h.kind].trim, 16);
    }

    // ----- draw
    function drawFighter(b: Body, robe: string, trim: string, sash: string, kind: Kind | 'foe', leader = false) {
      const { x, y } = b;
      const fallen = b.act === 'down';
      ctx.save();
      ctx.translate(x, y);
      ctx.fillStyle = 'rgba(0,0,0,0.45)';
      ctx.beginPath(); ctx.ellipse(0, 0, 34, 9, 0, 0, Math.PI * 2); ctx.fill();
      if (fallen) { ctx.rotate(b.face * -1.3); ctx.globalAlpha = Math.max(0, b.t / 1.2); }
      ctx.scale(b.face, 1);
      const bob = b.act === 'walk' ? Math.sin(performance.now() / 90) * 3 : 0;
      const tall = kind === 'j' ? 1.08 : kind === 'i' ? 0.94 : 1;
      ctx.scale(tall, tall);
      // legs
      ctx.strokeStyle = '#141414'; ctx.lineWidth = 9; ctx.lineCap = 'round';
      const sw = b.act === 'walk' ? Math.sin(performance.now() / 90) * 10 : 0;
      ctx.beginPath(); ctx.moveTo(-6, -44); ctx.lineTo(-10 + sw, -2); ctx.moveTo(6, -44); ctx.lineTo(10 - sw, -2); ctx.stroke();
      // robe
      ctx.fillStyle = robe;
      ctx.beginPath(); ctx.moveTo(-18, -110 + bob); ctx.lineTo(18, -110 + bob); ctx.lineTo(kind === 'foe' ? 16 : 26, -36); ctx.lineTo(kind === 'foe' ? -16 : -26, -36); ctx.closePath(); ctx.fill();
      ctx.fillStyle = sash; ctx.fillRect(-19, -70 + bob, 38, 8);
      if (kind !== 'foe') { ctx.strokeStyle = trim; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(-14, -108 + bob); ctx.lineTo(14, -72 + bob); ctx.stroke(); }
      // head
      ctx.fillStyle = '#b07a52'; ctx.beginPath(); ctx.arc(0, -124 + bob, 12, 0, Math.PI * 2); ctx.fill();
      if (kind === 'j') {
        // tall dumala with a chakra at the front, beard
        ctx.fillStyle = '#16244a'; ctx.beginPath(); ctx.moveTo(-14, -128 + bob); ctx.quadraticCurveTo(-10, -186 + bob, 2, -200 + bob); ctx.quadraticCurveTo(14, -170 + bob, 14, -128 + bob); ctx.closePath(); ctx.fill();
        ctx.strokeStyle = '#cfd8dc'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(4, -146 + bob, 8, 0, Math.PI * 2); ctx.stroke();
        ctx.fillStyle = '#111'; ctx.beginPath(); ctx.moveTo(-8, -120 + bob); ctx.quadraticCurveTo(4, -92 + bob, 12, -118 + bob); ctx.fill();
      } else if (kind === 'i') {
        // round dastar with a gold band and a trailing farla
        ctx.fillStyle = '#2a0f18'; ctx.beginPath(); ctx.ellipse(0, -136 + bob, 15, 13, 0, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = trim; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(-13, -132 + bob); ctx.lineTo(13, -138 + bob); ctx.stroke();
        ctx.strokeStyle = '#2a0f18'; ctx.lineWidth = 5; ctx.beginPath(); ctx.moveTo(-12, -140 + bob); ctx.quadraticCurveTo(-34, -132 + bob, -38 - Math.abs(b.vx) / 30, -110 + bob); ctx.stroke();
      } else {
        ctx.fillStyle = leader ? '#c0392b' : '#3a3a3a'; ctx.fillRect(-12, -150 + bob, 24, 16);
        ctx.fillStyle = '#111'; ctx.fillRect(-14, -136 + bob, 28, 4);
      }
      // weapon arm
      const swing = b.act === 'strike' ? 1 - Math.max(0, b.t) / (kind === 'j' ? 0.42 : kind === 'i' ? 0.2 : 0.32) : b.act === 'counter' ? 1 : 0;
      const ang = -1.9 + swing * 2.8 + ((b as Hero).step === 2 && kind !== 'foe' ? 0.6 : 0);
      ctx.save(); ctx.translate(10, -100 + bob); ctx.rotate(ang);
      ctx.strokeStyle = '#b07a52'; ctx.lineWidth = 7; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(30, 0); ctx.stroke();
      if (kind === 'j') { ctx.strokeStyle = '#dfe6e9'; ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(30, 0); ctx.quadraticCurveTo(70, -4, 98, 12); ctx.stroke(); }
      else if (kind === 'i') { ctx.fillStyle = '#dfe6e9'; ctx.beginPath(); ctx.moveTo(30, -5); ctx.lineTo(58, 0); ctx.lineTo(30, 5); ctx.fill(); }
      else { ctx.strokeStyle = '#6b4b2a'; ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(20, 0); ctx.lineTo(84, 0); ctx.stroke(); ctx.strokeStyle = '#cfd8dc'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(84, 0); ctx.lineTo(104, 0); ctx.stroke(); }
      ctx.restore();
      if (kind === 'j') { ctx.fillStyle = '#7a4a22'; ctx.beginPath(); ctx.arc(-16, -78 + bob, 15, 0, Math.PI * 2); ctx.fill(); ctx.strokeStyle = '#c9a050'; ctx.lineWidth = 2; ctx.stroke(); }
      if (kind === 'i') { ctx.strokeStyle = '#8a6a3a'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(-18, -88 + bob, 26, -1.2, 1.2); ctx.stroke(); }
      // the slash arc
      if (b.act === 'strike' && kind !== 'foe') {
        ctx.strokeStyle = kind === 'j' ? 'rgba(120,170,255,0.55)' : 'rgba(255,210,110,0.6)'; ctx.lineWidth = kind === 'j' ? 10 : 5;
        ctx.beginPath(); ctx.arc(10, -90, kind === 'j' ? 100 : 66, -1.4, -1.4 + swing * 2.4); ctx.stroke();
      }
      ctx.restore();
    }

    function drawHud() {
      const pad = 24;
      (['j', 'i'] as Kind[]).forEach((k, n) => {
        const h = heroes[k], s = STATS[k], on = k === cur;
        const x = pad + n * 300, y = pad;
        ctx.globalAlpha = on ? 1 : 0.5;
        ctx.fillStyle = 'rgba(2,10,11,0.75)'; ctx.fillRect(x, y, 280, 66);
        ctx.fillStyle = s.trim; ctx.fillRect(x, y, 4, 66);
        ctx.fillStyle = '#e9fffb'; ctx.font = '600 15px Inter, sans-serif'; ctx.fillText(s.name.toUpperCase(), x + 16, y + 22);
        ctx.fillStyle = '#333'; ctx.fillRect(x + 16, y + 32, 250, 10);
        ctx.fillStyle = h.hp > 0 ? '#2bb3a3' : '#555'; ctx.fillRect(x + 16, y + 32, 250 * Math.max(0, h.hp) / h.max, 10);
        ctx.fillStyle = '#333'; ctx.fillRect(x + 16, y + 48, 250, 5);
        ctx.fillStyle = h.meter >= 1 ? '#c0392b' : '#8a6a3a'; ctx.fillRect(x + 16, y + 48, 250 * h.meter, 5);
        ctx.globalAlpha = 1;
      });
      ctx.fillStyle = '#e9fffb'; ctx.font = '600 15px Inter, sans-serif'; ctx.textAlign = 'right';
      ctx.fillText(`WAVE ${wave}   ${String(score).padStart(5, '0')}`, W - pad, pad + 22); ctx.textAlign = 'left';
      if (bannerT > 0) {
        ctx.globalAlpha = Math.min(1, bannerT);
        ctx.fillStyle = 'rgba(2,10,11,0.7)'; ctx.fillRect(0, 290, W, 90);
        ctx.fillStyle = '#e9fffb'; ctx.font = '800 48px Inter, sans-serif'; ctx.textAlign = 'center';
        ctx.fillText(banner.toUpperCase(), W / 2, 352);
        if (over) { ctx.font = '500 16px Inter, sans-serif'; ctx.fillText('Strike to fight again', W / 2, 372 + 30); }
        ctx.textAlign = 'left'; ctx.globalAlpha = 1;
      }
    }

    function draw() {
      ctx.save();
      if (shake > 0) ctx.translate((Math.random() - 0.5) * 12, (Math.random() - 0.5) * 12);
      const sky = ctx.createLinearGradient(0, 0, 0, FLOOR_T);
      sky.addColorStop(0, '#2a0b12'); sky.addColorStop(1, '#8a3a1c');
      ctx.fillStyle = sky; ctx.fillRect(-20, -20, W + 40, FLOOR_T + 20);
      ctx.fillStyle = '#c0392b'; ctx.beginPath(); ctx.arc(W * 0.72, FLOOR_T - 30, 110, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#12090a';
      ctx.beginPath(); ctx.moveTo(0, FLOOR_T);
      [[0, 300], [120, 300], [120, 250], [220, 250], [260, 200], [300, 250], [420, 250], [420, 290], [620, 290], [660, 230], [700, 290], [1000, 290], [1000, 260], [1120, 260], [1120, 300], [W, 300]].forEach(([a, b2]) => ctx.lineTo(a, b2));
      ctx.lineTo(W, FLOOR_T); ctx.fill();
      const fl = ctx.createLinearGradient(0, FLOOR_T, 0, H);
      fl.addColorStop(0, '#2b1d14'); fl.addColorStop(1, '#0d0907');
      ctx.fillStyle = fl; ctx.fillRect(-20, FLOOR_T, W + 40, H - FLOOR_T + 20);

      const h = hero();
      const bodies: { y: number; d: () => void }[] = [];
      for (const f of foes) bodies.push({ y: f.y, d: () => {
        drawFighter(f, f.leader ? '#3b1414' : '#6b2222', '#000', '#e0c070', 'foe', f.leader);
        if (f.tell > 0) { ctx.fillStyle = '#ff3b2f'; ctx.beginPath(); const r = 8 + Math.sin(performance.now() / 40) * 3; ctx.moveTo(f.x, f.y - 190 - r); ctx.lineTo(f.x + r, f.y - 190); ctx.lineTo(f.x, f.y - 190 + r); ctx.lineTo(f.x - r, f.y - 190); ctx.fill(); }
      } });
      const s = STATS[h.kind];
      bodies.push({ y: h.y, d: () => {
        if (j3on()) { ctx.fillStyle = 'rgba(0,0,0,0.45)'; ctx.beginPath(); ctx.ellipse(h.x, h.y, 40, 10, 0, 0, Math.PI * 2); ctx.fill(); }
        else drawFighter(h, s.robe, s.trim, s.sash, h.kind);
      } });
      bodies.sort((a, b) => a.y - b.y).forEach((b) => b.d());

      for (const sh of shots) {
        if (sh.kind === 'chakra') { ctx.strokeStyle = '#dfe6e9'; ctx.lineWidth = 5; ctx.beginPath(); ctx.arc(sh.x, sh.y - 80, 18, 0, Math.PI * 2); ctx.stroke(); ctx.strokeStyle = 'rgba(120,170,255,0.4)'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(sh.x, sh.y - 80, 26, performance.now() / 60, performance.now() / 60 + 4); ctx.stroke(); }
        else { ctx.strokeStyle = '#e8d6a0'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(sh.x, sh.y - 90); ctx.lineTo(sh.x - Math.sign(sh.vx) * 60, sh.y - 90); ctx.stroke(); }
      }
      for (const p of sparks) { ctx.globalAlpha = Math.max(0, p.life * 1.6); ctx.fillStyle = p.col; ctx.fillRect(p.x, p.y, 4, 4); }
      ctx.globalAlpha = 1;
      ctx.restore();
      drawHud();
    }

    let last = 0, raf = 0;
    const loop = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000 || 0);
      last = now;
      if (running) update(dt);
      draw();
      if (j3) {
        try {
        const h = hero();
        j3.frame(h.x, h.y, h.face, h.act === 'walk', h.act === 'hurt', running ? dt : 0, h.kind === 'j' && h.act !== 'down');
        j3.render();
        } catch (e) { console.warn(e); j3 = null; }
      }
      raf = requestAnimationFrame(loop);
    };
    reset();
    raf = requestAnimationFrame(loop);
    go.addEventListener('click', () => { start.hidden = true; running = true; reset(); canvas.focus(); }, sig);
    // Pause when the tab is hidden, so a returning visitor isn't already beaten.
    document.addEventListener('visibilitychange', () => { if (document.hidden) running = false; else if (start.hidden) running = true; }, sig);

    return () => { cancelAnimationFrame(raf); ctrl.abort(); j3?.dispose(); };
  },
});
