/**
 * The immersive gallery (ImmersiveGallery.astro): pieces swap with a short
 * zoom and fade, the stage glows in the piece's own colours, the piece tilts
 * toward the pointer with a moving sheen, and the full-size viewer zooms and
 * pans the original file.
 */
import { gsap } from 'gsap';
import { onPage } from '../../lib/interlude';
import { shortcutAllowed } from '../shortcuts';

onPage('project', {
  init(main) {
    const root = main.querySelector<HTMLElement>('[data-immersive]');
    if (!root) return;
    const $ = <T extends Element>(s: string) => root.querySelector<T>(s)!;
    const stage = $<HTMLElement>('[data-stage]');
    const glow = $<HTMLElement>('[data-glow]');
    const tilt = $<HTMLElement>('[data-tilt]');
    const sheen = $<HTMLElement>('[data-sheen]');
    const img = $<HTMLImageElement>('[data-main]');
    const num = $<HTMLElement>('[data-num]');
    const title = $<HTMLElement>('[data-title]');
    const note = $<HTMLElement>('[data-note]');
    const kicker = root.querySelector<HTMLElement>('[data-kicker]');
    const reel = $<HTMLElement>('[data-reel]');
    const viewer = $<HTMLDialogElement>('[data-viewer]');
    const viewport = $<HTMLElement>('[data-viewport]');
    const full = $<HTMLImageElement>('[data-full]');
    const vcap = $<HTMLElement>('[data-vcap]');
    const buttons = [...reel.querySelectorAll<HTMLButtonElement>('[data-go]')];
    const tabs = [...root.querySelectorAll<HTMLButtonElement>('[data-set]')];
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const fine = matchMedia('(pointer: fine)').matches;
    const cleanups: Array<() => void> = [];
    const on = <K extends keyof HTMLElementEventMap>(el: EventTarget, type: K | string, fn: (e: any) => void, opts?: AddEventListenerOptions) => {
      el.addEventListener(type, fn, opts);
      cleanups.push(() => el.removeEventListener(type, fn, opts));
    };

    let current = 0;
    const visible = () => buttons.filter((b) => !b.closest('li')!.hidden);

    function setGlow(src: string) {
      glow.style.backgroundImage = `url("${src.replace(/\/([^/]+)$/, '/thumbs/$1')}")`;
    }
    setGlow(buttons[0].dataset.src!);

    function show(i: number, dir = 1) {
      const b = buttons[i];
      if (!b || i === current) return;
      current = i;
      // A quick second click: stop the first swap's fade so its onComplete
      // never runs (see the check in swap for an image already decoding).
      gsap.killTweensOf(img);
      buttons.forEach((x) => x.removeAttribute('aria-current'));
      b.setAttribute('aria-current', 'true');
      b.scrollIntoView({ block: 'nearest', inline: 'center', behavior: still ? 'auto' : 'smooth' });
      const list = visible();
      num.textContent = `${String(list.indexOf(b) + 1).padStart(2, '0')} / ${String(list.length).padStart(2, '0')}`;
      title.textContent = b.dataset.title!;
      note.textContent = b.dataset.note!;
      if (kicker) kicker.textContent = b.dataset.kicker ?? '';
      setGlow(b.dataset.src!);
      const next = new Image();
      next.decoding = 'async';
      next.src = b.dataset.src!;
      const swap = () => {
        // Decoding takes as long as it takes: if another piece was picked
        // meanwhile, this image is stale and must not replace that one.
        if (current !== i) return;
        img.src = next.src;
        img.alt = b.dataset.alt!;
        if (!still) gsap.fromTo(img, { opacity: 0, scale: 1.06, x: 40 * dir }, { opacity: 1, scale: 1, x: 0, duration: 0.7, ease: 'expo.out' });
      };
      if (still) return void next.decode().then(swap, swap);
      gsap.to(img, {
        opacity: 0,
        scale: 0.96,
        x: -30 * dir,
        duration: 0.25,
        ease: 'power2.in',
        onComplete: () => void next.decode().then(swap, swap),
      });
    }

    function step(d: number) {
      const list = visible();
      const at = list.indexOf(buttons[current]);
      const to = list[(at + d + list.length) % list.length];
      show(buttons.indexOf(to), d);
    }

    buttons.forEach((b, i) => on(b, 'click', () => show(i, i > current ? 1 : -1)));
    on($('[data-prev]'), 'click', () => step(-1));
    on($('[data-next]'), 'click', () => step(1));

    // Series tabs.
    tabs.forEach((t) =>
      on(t, 'click', () => {
        tabs.forEach((x) => x.setAttribute('aria-selected', String(x === t)));
        const set = t.dataset.set;
        reel.querySelectorAll<HTMLLIElement>('li').forEach((li) => (li.hidden = set !== 'all' && li.dataset.setOf !== set));
        const first = visible()[0];
        current = -1;
        show(buttons.indexOf(first));
        if (!still) gsap.from(reel.querySelectorAll('li:not([hidden])'), { opacity: 0, y: 12, duration: 0.4, stagger: 0.03, ease: 'power2.out' });
      }),
    );

    // Tilt and sheen toward the pointer.
    if (fine && !still) {
      const rx = gsap.quickTo(tilt, 'rotationX', { duration: 0.6, ease: 'power3.out' });
      const ry = gsap.quickTo(tilt, 'rotationY', { duration: 0.6, ease: 'power3.out' });
      const gx = gsap.quickTo(glow, 'x', { duration: 1.2, ease: 'power3.out' });
      const gy = gsap.quickTo(glow, 'y', { duration: 1.2, ease: 'power3.out' });
      on(stage, 'pointermove', (e: PointerEvent) => {
        const r = stage.getBoundingClientRect();
        const px = (e.clientX - r.left) / r.width - 0.5;
        const py = (e.clientY - r.top) / r.height - 0.5;
        ry(px * 10);
        rx(-py * 8);
        gx(-px * 40);
        gy(-py * 40);
        const t = tilt.getBoundingClientRect();
        sheen.style.setProperty('--sx', `${((e.clientX - t.left) / t.width) * 100}%`);
        sheen.style.setProperty('--sy', `${((e.clientY - t.top) / t.height) * 100}%`);
      });
      on(stage, 'pointerleave', () => {
        rx(0);
        ry(0);
        gx(0);
        gy(0);
      });
    }

    // Swipe on touch.
    let sx = 0;
    on(stage, 'touchstart', (e: TouchEvent) => (sx = e.touches[0].clientX), { passive: true });
    on(stage, 'touchend', (e: TouchEvent) => {
      const d = e.changedTouches[0].clientX - sx;
      if (Math.abs(d) > 50) step(d < 0 ? 1 : -1);
    });

    // Full-size viewer: zoom with wheel or pinch, drag to pan.
    let scale = 1;
    let fit = 1;
    let tx = 0;
    let ty = 0;
    const apply = () => (full.style.transform = `translate(${tx}px, ${ty}px) scale(${scale})`);
    const clamp = () => {
      const vw = viewport.clientWidth;
      const vh = viewport.clientHeight;
      const w = full.naturalWidth * scale;
      const h = full.naturalHeight * scale;
      tx = w <= vw ? (vw - w) / 2 : Math.min(0, Math.max(vw - w, tx));
      ty = h <= vh ? (vh - h) / 2 : Math.min(0, Math.max(vh - h, ty));
    };
    const zoomAt = (factor: number, cx: number, cy: number) => {
      const next = Math.min(Math.max(scale * factor, fit), Math.max(fit, 2));
      tx = cx - ((cx - tx) * next) / scale;
      ty = cy - ((cy - ty) * next) / scale;
      scale = next;
      clamp();
      apply();
    };
    const reset = () => {
      fit = Math.min(viewport.clientWidth / full.naturalWidth, viewport.clientHeight / full.naturalHeight, 1);
      scale = fit;
      clamp();
      apply();
    };

    function open() {
      const b = buttons[current];
      vcap.textContent = b.dataset.alt!;
      full.alt = b.dataset.alt!;
      full.style.opacity = '0';
      viewer.showModal();
      full.onload = () => {
        reset();
        full.style.opacity = '1';
      };
      full.src = b.dataset.src!;
      if (full.complete && full.naturalWidth) full.onload(new Event('load'));
    }
    on($('[data-open]'), 'click', open);
    on(img, 'click', open);
    on($('[data-close]'), 'click', () => viewer.close());
    on(viewport, 'wheel', (e: WheelEvent) => {
      e.preventDefault();
      const r = viewport.getBoundingClientRect();
      zoomAt(e.deltaY < 0 ? 1.15 : 1 / 1.15, e.clientX - r.left, e.clientY - r.top);
    }, { passive: false });
    on(viewport, 'dblclick', (e: MouseEvent) => {
      const r = viewport.getBoundingClientRect();
      if (scale > fit * 1.05) reset();
      else zoomAt(Math.max(fit, 1) / scale, e.clientX - r.left, e.clientY - r.top);
    });

    const pts = new Map<number, { x: number; y: number }>();
    let pinch = 0;
    on(viewport, 'pointerdown', (e: PointerEvent) => {
      viewport.setPointerCapture(e.pointerId);
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      viewport.classList.add('is-drag');
      if (pts.size === 2) {
        const [a, b] = [...pts.values()];
        pinch = Math.hypot(a.x - b.x, a.y - b.y);
      }
    });
    on(viewport, 'pointermove', (e: PointerEvent) => {
      const prev = pts.get(e.pointerId);
      if (!prev) return;
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pts.size === 2) {
        const [a, b] = [...pts.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        const r = viewport.getBoundingClientRect();
        if (pinch) zoomAt(d / pinch, (a.x + b.x) / 2 - r.left, (a.y + b.y) / 2 - r.top);
        pinch = d;
        return;
      }
      tx += e.clientX - prev.x;
      ty += e.clientY - prev.y;
      clamp();
      apply();
    });
    const up = (e: PointerEvent) => {
      pts.delete(e.pointerId);
      pinch = 0;
      if (!pts.size) viewport.classList.remove('is-drag');
    };
    on(viewport, 'pointerup', up);
    on(viewport, 'pointercancel', up);
    on(window, 'resize', () => viewer.open && reset());

    // Keys: arrows move, F opens (see scripts/shortcuts.ts), Escape closes the viewer before it leaves the page.
    on(
      document,
      'keydown',
      (e: KeyboardEvent) => {
        if ((e.target as HTMLElement).closest('input, textarea, select, [contenteditable]')) return;
        if (viewer.open) {
          if (e.key === 'Escape') {
            e.preventDefault();
            viewer.close();
          }
          return;
        }
        const r = stage.getBoundingClientRect();
        const inView = r.top < innerHeight && r.bottom > 0;
        if (!inView) return;
        if (e.key === 'ArrowRight') {
          e.preventDefault();
          step(1);
        } else if (e.key === 'ArrowLeft') {
          e.preventDefault();
          step(-1);
        } else if ((e.key === 'f' || e.key === 'F') && shortcutAllowed(e, root)) {
          open();
        }
      },
      { capture: true },
    );

    // Warm the next full-size file so the first swap is quick.
    const warm = new Image();
    warm.src = buttons[1]?.dataset.src ?? '';

    return () => {
      if (viewer.open) viewer.close();
      cleanups.forEach((f) => f());
      gsap.killTweensOf([img, tilt, glow]);
    };
  },
});
