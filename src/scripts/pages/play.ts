/**
 * Two Blades: the simulation room page. The 3D room itself lives in ../room/room.ts and is
 * loaded only on this page, so three.js stays out of every other page's bundle.
 */
import { onPage } from '../../lib/interlude';

onPage('play', {
  init(main) {
    const stage = main.querySelector<HTMLElement>('[data-play]');
    const canvas = main.querySelector<HTMLCanvasElement>('[data-play-canvas]');
    const start = main.querySelector<HTMLElement>('[data-play-start]');
    const go = main.querySelector<HTMLButtonElement>('[data-play-go]');
    const bar = main.querySelector<HTMLElement>('[data-play-bar]');
    const label = main.querySelector<HTMLElement>('[data-play-label]');
    const cells = main.querySelector<HTMLElement>('[data-hud-cells]');
    const foe = main.querySelector<HTMLElement>('[data-hud-foe]');
    const foeCells = main.querySelector<HTMLElement>('[data-hud-foe-cells]');
    const wheel = main.querySelector<HTMLElement>('[data-play-wheel]');
    const mute = main.querySelector<HTMLButtonElement>('[data-play-mute]');
    let lastHp = -1;
    const setCells = (el: HTMLElement, n: number, max: number, flash: boolean) => {
      if (el.children.length !== max) el.innerHTML = '<i></i>'.repeat(max);
      [...el.children].forEach((c, i) => {
        const out = i >= n;
        if (flash && out && !c.classList.contains('is-out')) { c.classList.remove('is-hit'); void (c as HTMLElement).offsetWidth; c.classList.add('is-hit'); }
        c.classList.toggle('is-out', out);
      });
    };
    const hudKills = main.querySelector<HTMLElement>('[data-hud-kills]');
    const hudWave = main.querySelector<HTMLElement>('[data-hud-wave]');
    const desync = main.querySelector<HTMLElement>('[data-play-desync]');
    const again = main.querySelector<HTMLButtonElement>('[data-play-again]');
    const full = main.querySelector<HTMLButtonElement>('[data-play-full]');
    const menu = main.querySelector<HTMLElement>('[data-play-menu]');
    const pauseBtn = main.querySelector<HTMLButtonElement>('[data-play-pause]');
    if (!stage || !canvas || !start || !go) return;
    let room: import('../room/room').Room | null = null;
    let disposed = false;
    const ctrl = new AbortController(); const sig = { signal: ctrl.signal };

    const fail = (msg: string) => { if (label) label.textContent = msg; go.hidden = true; };
    const probe = document.createElement('canvas');
    if (!(probe.getContext('webgl2') || probe.getContext('webgl'))) { fail('This browser has WebGL turned off, so the room cannot load. Try Chrome, Safari or Firefox with hardware acceleration on.'); return; }

    go.disabled = true;
    import('../room/room').then(({ createRoom }) => {
      if (disposed) return;
      room = createRoom({
        stage, canvas,
        onProgress(f, text) { if (bar) bar.style.transform = `scaleX(${f})`; if (label) label.textContent = `${text} ${Math.round(f * 100)}%`; },
        onReady() { go.disabled = false; if (label) label.textContent = 'Synchronized'; },
        onHud(hp, max, kills, wave) {
          if (cells) setCells(cells, Math.max(0, hp), max, hp < lastHp);
          // desync warning, as in the game: red edges and a glitch on a hit, a steady red pulse once sync runs low
          const stage = main.querySelector<HTMLElement>('[data-play]');
          if (stage) {
            stage.classList.toggle('is-low', hp > 0 && hp / max <= 0.34);
            if (hp < lastHp && lastHp >= 0) { stage.classList.remove('is-hurt'); void stage.offsetWidth; stage.classList.add('is-hurt'); }
          }
          lastHp = hp;
          if (hudKills) hudKills.textContent = String(kills);
          if (hudWave) hudWave.textContent = String(wave);
        },
        onTarget(hp, max, warn) {
          if (!foe || !foeCells) return;
          foe.hidden = hp < 0;
          if (hp >= 0) setCells(foeCells, hp, max, false);
          foeCells.classList.toggle('is-warn', !!warn);
          foeCells.classList.toggle('is-low', hp === 1 && !warn);
        },
        onCombo(n, ready) {
          const el = main.querySelector<HTMLElement>('[data-hud-combo]'), nb = main.querySelector<HTMLElement>('[data-hud-combo-n]');
          if (!el || !nb) return;
          el.hidden = n < 2; nb.textContent = String(n); el.classList.toggle('is-ready', ready);
        },
        onWeapon(labels, index, open) {
          if (!wheel) return;
          if (!wheel.firstElementChild) {
            wheel.innerHTML = `<img class="play__wheel-img" src="/play/icons/wheel.webp" alt=""><svg viewBox="0 0 640 640" class="play__wheel-sel"><path d="M264.4 238.3 L151.4 74.5 A297 297 0 0 1 488.6 74.5 L375.6 238.3 A98 98 0 0 0 264.4 238.3 Z"/></svg><b class="play__wheel-name"></b>`;
          }
          const sel = wheel.querySelector<SVGElement>('.play__wheel-sel');
          if (sel) sel.style.transform = `rotate(${index * (360 / labels.length)}deg)`;
          const nm = wheel.querySelector<HTMLElement>('.play__wheel-name');
          if (nm) nm.textContent = labels[index] ?? '';
          wheel.hidden = !open;
        },
        onDesync() { if (document.pointerLockElement) document.exitPointerLock(); if (desync) desync.hidden = false; },
        onPadStart() { if (!start.hidden) { if (!go.disabled) go.click(); } else if (desync && !desync.hidden) again?.click(); else openMenu(); },
        onPause() { openMenu(); },
        onPadMenu(act) {
          if (act === 'back') closeMenu(); else if (act === 'ok') (menu?.contains(document.activeElement) ? (document.activeElement as HTMLElement) : null)?.click(); else step(act === 'up' ? -1 : 1);
        },
        onArms(cur, alt, label) {
          const a = main.querySelector<HTMLImageElement>('[data-hud-arm]'), b = main.querySelector<HTMLImageElement>('[data-hud-alt]'), n = main.querySelector<HTMLElement>('[data-hud-arm-name]');
          if (a) a.src = `/play/icons/w_${cur}.webp`; if (b) b.src = `/play/icons/w_${alt}.webp`; if (n) n.textContent = label;
        },
        radar: main.querySelector<HTMLCanvasElement>('[data-hud-radar]'),
        onPrompts(padOn, counter, chak) {
          const el = main.querySelector<HTMLElement>('[data-hud-prompts]');
          if (!el) return;
          const k = (key: string, pad: string) => (padOn ? `<kbd class="is-pad">${pad}</kbd>` : `<kbd>${key}</kbd>`);
          const rows: [string, string, string, string][] = [
            ['Strike', 'J', '□', ''],
            ['Parry', 'K', '△', counter ? 'is-hot' : ''],
            ['Dodge', 'Space', '✕', ''],
            ['Chakram', 'F', '○', chak ? '' : 'is-off'],
            ['Takedown x5', 'T', 'L2', ''],
            ['Weapon', 'Q E', 'L1 R1', ''],
            ['Swap', 'R', 'D-pad', ''],
            ['Run', 'Shift', 'R2', ''],
          ];
          const sw = main.querySelector<HTMLElement>('[data-hud-swap]'); if (sw) { sw.textContent = padOn ? 'D-pad' : 'R'; sw.classList.toggle('is-pad', false); }
          el.innerHTML = rows.map(([label, key, pad, cls]) => `<li class="${cls}">${label} ${k(key, pad)}</li>`).join('');
        },
        onError(e) { console.warn('Two Blades', e); fail('The room failed to load. Refresh to try again.'); },
      });
    }).catch((e) => { console.warn(e); fail('The room failed to load. Refresh to try again.'); });

    // the pause menu. Escape or P opens and closes it, Start on a controller; losing the window opens it too
    const items = () => [...(menu?.querySelectorAll<HTMLButtonElement>('button') ?? [])];
    const step = (d: number) => { const l = items(), i = l.indexOf(document.activeElement as HTMLButtonElement); l[(i + d + l.length) % l.length]?.focus(); };
    const setMute = (m: boolean) => {
      mute?.setAttribute('aria-pressed', String(m)); mute?.setAttribute('aria-label', m ? 'Sound off' : 'Sound on');
      const t = menu?.querySelector<HTMLElement>('[data-menu-sound]'); if (t) t.textContent = m ? 'Off' : 'On';
      room?.setMuted(m);
    };
    const openMenu = () => {
      if (!menu || !menu.hidden || !start.hidden || (desync && !desync.hidden) || !room?.pause(true)) return;
      menu.hidden = false; stage.classList.add('is-paused'); items()[0]?.focus({ preventScroll: true });
    };
    const hideMenu = () => { if (menu) menu.hidden = true; stage.classList.remove('is-paused'); (document.activeElement as HTMLElement | null)?.blur?.(); };
    const closeMenu = () => { if (!menu || menu.hidden) return; hideMenu(); room?.pause(false); };
    pauseBtn?.addEventListener('click', openMenu, sig);
    menu?.addEventListener('click', (e) => {
      const act = (e.target as Element).closest<HTMLElement>('[data-menu]')?.dataset.menu;
      if (act === 'resume') closeMenu();
      else if (act === 'restart') { hideMenu(); room?.restart(); }
      else if (act === 'sound') setMute(mute?.getAttribute('aria-pressed') !== 'true');
      else if (act === 'quit') { hideMenu(); room?.quit(); stage.classList.remove('is-live', 'is-low', 'is-hurt'); lastHp = -1; start.hidden = false; go.focus({ preventScroll: true }); }
    }, sig);
    window.addEventListener('keydown', (e) => {
      if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
      const open = !!menu && !menu.hidden;
      if (e.key === 'Escape' || e.code === 'KeyP') { if (open) { e.preventDefault(); closeMenu(); } else openMenu(); return; }
      if (!open) return;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); step(e.key === 'ArrowUp' ? -1 : 1); }
      else if (e.key === 'Tab') { e.preventDefault(); step(e.shiftKey ? -1 : 1); } // keep the keyboard in the menu
    }, sig);

    go.addEventListener('click', () => { if (!room) return; start.hidden = true; stage.classList.add('is-live'); room.start(); }, sig);
    again?.addEventListener('click', () => { if (desync) desync.hidden = true; room?.restart(); }, sig);
    mute?.addEventListener('click', () => {
      setMute(mute.getAttribute('aria-pressed') !== 'true');
    }, sig);
    full?.addEventListener('click', () => { if (document.fullscreenElement) document.exitFullscreen(); else stage.requestFullscreen?.(); }, sig);

    // touch controls feed the same keys as the keyboard
    main.querySelectorAll<HTMLButtonElement>('[data-play-touch] [data-k]').forEach((b) => {
      const k = b.dataset.k!;
      const down = (e: Event) => { e.preventDefault(); b.classList.add('is-down'); room?.key(k, true); };
      const up = () => { b.classList.remove('is-down'); room?.key(k, false); };
      b.addEventListener('pointerdown', down, sig); b.addEventListener('pointerup', up, sig);
      b.addEventListener('pointercancel', up, sig); b.addEventListener('pointerleave', up, sig);
    });

    return () => { disposed = true; ctrl.abort(); room?.dispose(); };
  },
});
