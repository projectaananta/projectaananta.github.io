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
    const hudHp = main.querySelector<HTMLElement>('[data-hud-hp]');
    const hudKills = main.querySelector<HTMLElement>('[data-hud-kills]');
    const hudWave = main.querySelector<HTMLElement>('[data-hud-wave]');
    const desync = main.querySelector<HTMLElement>('[data-play-desync]');
    const again = main.querySelector<HTMLButtonElement>('[data-play-again]');
    const full = main.querySelector<HTMLButtonElement>('[data-play-full]');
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
          if (hudHp) hudHp.style.transform = `scaleX(${Math.max(0, hp) / max})`;
          if (hudKills) hudKills.textContent = String(kills);
          if (hudWave) hudWave.textContent = String(wave);
        },
        onDesync() { if (document.pointerLockElement) document.exitPointerLock(); if (desync) desync.hidden = false; },
        onPadStart() { if (!start.hidden && !go.disabled) go.click(); else if (desync && !desync.hidden) again?.click(); },
        onError(e) { console.warn('Two Blades', e); fail('The room failed to load. Refresh to try again.'); },
      });
    }).catch((e) => { console.warn(e); fail('The room failed to load. Refresh to try again.'); });

    go.addEventListener('click', () => { if (!room) return; start.hidden = true; stage.classList.add('is-live'); room.start(); }, sig);
    again?.addEventListener('click', () => { if (desync) desync.hidden = true; room?.restart(); }, sig);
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
