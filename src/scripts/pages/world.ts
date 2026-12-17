/**
 * The World map: drag to move, scroll or the buttons to zoom, markers open a
 * card listing what happened there, the legend filters by kind and flies to
 * an entry. The cursor's latitude and longitude show along the bottom.
 */
import { gsap } from 'gsap';
import { onPage, prefersReducedMotion } from '../../lib/interlude';
import { MAP } from '../../data/places';
import type { Place } from '../../data/places';
import { iconSvg } from '../../data/icons';

const MIN = 1;
const MAX = 6;
const kindLabel: Record<string, string> = {
  studio: 'Studio',
  work: 'Client work',
  award: 'Award',
  project: 'Personal project',
};

onPage('world', {
  init(main) {
    const map = main.querySelector<HTMLElement>('[data-map]');
    const layer = main.querySelector<HTMLElement>('[data-layer]');
    const card = main.querySelector<HTMLElement>('[data-card]');
    const cardPlace = main.querySelector<HTMLElement>('[data-card-place]');
    const q = <T extends HTMLElement>(sel: string) => main.querySelector<T>(sel)!;
    const cardMedia = q<HTMLElement>('[data-card-media]');
    const cardImg = q<HTMLImageElement>('[data-card-img]');
    const cardIcon = q<HTMLElement>('[data-card-icon]');
    const cardTitle = q<HTMLElement>('[data-card-title]');
    const cardKind = q<HTMLElement>('[data-card-kind]');
    const cardBody = q<HTMLElement>('[data-card-body]');
    const cardScroll = q<HTMLElement>('[data-card-scroll]');
    const cardUp = q<HTMLButtonElement>('[data-card-up]');
    const cardDown = q<HTMLButtonElement>('[data-card-down]');
    const cardPager = q<HTMLElement>('[data-card-pager]');
    const cardCount = q<HTMLElement>('[data-card-count]');
    const cardLink = q<HTMLAnchorElement>('[data-card-link]');
    const cardList = cardBody;
    const coords = main.querySelector<HTMLElement>('[data-coords]');
    const zoomLevel = main.querySelector<HTMLElement>('[data-zoom-level]');
    const data = main.querySelector<HTMLScriptElement>('[data-places]');
    if (!map || !layer || !card || !cardPlace || !cardList || !data) return;

    const places: Place[] = JSON.parse(data.textContent ?? '[]');
    const byId = new Map(places.map((p) => [p.id, p]));
    const pins = [...main.querySelectorAll<HTMLButtonElement>('[data-pin]')];
    const reduced = prefersReducedMotion();
    const ratio = MAP.H / MAP.W;

    // View state: scale over the base size, and the layer's top-left offset.
    const view = { s: 1, x: 0, y: 0 };
    let base = 0;
    let openKey: string | null = null;

    const size = () => ({ w: map.clientWidth, h: map.clientHeight });

    function clamp() {
      const { w, h } = size();
      const lw = base * view.s;
      const lh = lw * ratio;
      view.x = lw < w ? (w - lw) / 2 : Math.min(0, Math.max(w - lw, view.x));
      view.y = lh < h ? (h - lh) / 2 : Math.min(0, Math.max(h - lh, view.y));
    }

    function apply() {
      clamp();
      // Size the layer itself rather than scaling it, so the map and the
      // marker labels are drawn sharp at every zoom level.
      layer!.style.width = `${base * view.s}px`;
      layer!.style.transform = `translate(${view.x}px, ${view.y}px)`;
      if (zoomLevel) zoomLevel.style.setProperty('--z', `${((view.s - MIN) / (MAX - MIN)) * 100}%`);
      placeCard();
    }

    // Phones get the whole world across a little over two screen widths, so
    // every marker fits on screen at the lowest zoom.
    const narrow = () => size().w < 640;
    // On a phone you can zoom out until the whole world fits the screen width.
    const minS = () => (narrow() ? Math.min(MIN, size().w / base) : MIN);

    function measure() {
      const { w, h } = size();
      base = narrow() ? Math.max(w, Math.min(h / ratio, w * 2.2)) : Math.max(w, h / ratio);
    }

    /** Screen position of a point given in map percent. */
    const toScreen = (px: number, py: number) => ({
      x: view.x + (px / 100) * base * view.s,
      y: view.y + (py / 100) * base * ratio * view.s,
    });

    function flyTo(target: { s: number; cx: number; cy: number }, duration = 1.1) {
      // cx, cy: map percent to put at the centre.
      const { w, h } = size();
      const s = Math.min(MAX, Math.max(minS(), target.s));
      const goal = {
        s,
        x: w / 2 - (target.cx / 100) * base * s,
        y: h / 2 - (target.cy / 100) * base * ratio * s,
      };
      gsap.killTweensOf(view);
      if (reduced || duration === 0) {
        Object.assign(view, goal);
        apply();
      } else {
        gsap.to(view, { ...goal, duration, ease: 'power3.inOut', onUpdate: apply });
      }
    }

    function home(duration = 1.2) {
      // Frame every marker that's showing.
      const shown = pins.filter((p) => !p.hidden);
      const xs = shown.map((p) => parseFloat(p.style.left));
      const ys = shown.map((p) => parseFloat(p.style.top));
      if (!xs.length) return flyTo({ s: 1, cx: 50, cy: 50 }, duration);
      const minX = Math.min(...xs), maxX = Math.max(...xs);
      const minY = Math.min(...ys), maxY = Math.max(...ys);
      const { w, h } = size();
      const spanX = Math.max(8, maxX - minX + 14) / 100 * base;
      const spanY = Math.max(8, maxY - minY + 18) / 100 * base * ratio;
      const s = Math.min(w / spanX, h / spanY, 3.2);
      flyTo({ s, cx: (minX + maxX) / 2, cy: (minY + maxY) / 2 }, duration);
    }

    function zoomAt(factor: number, sx: number, sy: number) {
      gsap.killTweensOf(view);
      const s = Math.min(MAX, Math.max(minS(), view.s * factor));
      const k = s / view.s;
      view.x = sx - (sx - view.x) * k;
      view.y = sy - (sy - view.y) * k;
      view.s = s;
      apply();
    }

    // The card: next to a marker, or docked bottom-right for entries with no place.
    function placeCard() {
      if (card!.hidden) return;
      const { w, h } = size();
      const cw = card!.offsetWidth;
      const ch = card!.offsetHeight;
      let left: number;
      let top: number;
      const pin = openKey ? pins.find((p) => p.dataset.pin === openKey) : null;
      if (narrow()) {
        left = 0;
        top = h - ch;
      } else if (pin) {
        const at = toScreen(parseFloat(pin.style.left), parseFloat(pin.style.top));
        left = at.x + 22;
        top = at.y - ch / 2;
        if (left + cw > w - 12) left = at.x - cw - 22;
      } else {
        left = w - cw - 16;
        top = h - ch - 70;
      }
      if (narrow()) {
        card!.style.left = '0px';
        card!.style.top = `${Math.max(0, top)}px`;
        return;
      }
      card!.style.left = `${Math.max(12, Math.min(w - cw - 12, left))}px`;
      card!.style.top = `${Math.max(12, Math.min(h - ch - 12, top))}px`;
    }

    let cardEntries: Place[] = [];
    let cardIndex = 0;

    function syncScroll() {
      const more = cardBody.scrollHeight > cardBody.clientHeight + 2;
      cardScroll.hidden = !more;
      cardUp.disabled = cardBody.scrollTop <= 1;
      cardDown.disabled = cardBody.scrollTop + cardBody.clientHeight >= cardBody.scrollHeight - 1;
    }

    function showEntry(i: number) {
      const p = cardEntries[i];
      if (!p) return;
      cardIndex = i;
      cardTitle.textContent = p.title;
      cardKind.textContent = [kindLabel[p.kind], p.year].filter(Boolean).join(' · ');
      cardMedia.dataset.kind = p.kind;
      cardIcon.innerHTML = iconSvg(p.icon, 44);
      if (p.image) {
        cardImg.src = p.image;
        cardImg.alt = p.title;
        cardImg.hidden = false;
      } else {
        cardImg.removeAttribute('src');
        cardImg.hidden = true;
      }
      const paras = p.summary?.length ? p.summary : [p.line];
      cardBody.replaceChildren(
        ...paras.map((t) => {
          const el = document.createElement('p');
          el.textContent = t;
          return el;
        }),
      );
      cardBody.scrollTop = 0;
      if (p.href) {
        const external = /^https?:/.test(p.href);
        cardLink.href = p.href;
        cardLink.textContent = external ? 'Read more ↗' : 'Case study →';
        if (external) {
          cardLink.target = '_blank';
          cardLink.rel = 'noopener';
        } else {
          cardLink.removeAttribute('target');
          cardLink.removeAttribute('rel');
        }
        cardLink.hidden = false;
      } else {
        cardLink.hidden = true;
      }
      cardPager.hidden = cardEntries.length < 2;
      cardCount.textContent = `${i + 1} / ${cardEntries.length}`;
      markLegend(p.id);
      requestAnimationFrame(() => {
        syncScroll();
        placeCard();
      });
    }

    function fillCard(entries: Place[], placeName: string, pickedId?: string) {
      cardPlace!.textContent = placeName;
      cardEntries = entries;
      const at = Math.max(0, entries.findIndex((p) => p.id === pickedId));
      showEntry(at);
    }

    function pickEntries(key: string) {
      const shownKinds = activeKinds();
      return places.filter((p) => p.at && p.at.join(',') === key && shownKinds.has(p.kind));
    }

    function openSpot(key: string, pickedId?: string, fly = false) {
      const pin = pins.find((p) => p.dataset.pin === key);
      const entries = pickEntries(key);
      if (!pin || !entries.length) return;
      openKey = key;
      pins.forEach((p) => p.classList.toggle('is-open', p === pin));
      fillCard(entries, entries[0].place, pickedId);
      card!.hidden = false;
      placeCard();
      if (narrow()) {
        // Centre the marker in the strip of map the sheet leaves open.
        const { w, h } = size();
        const s = Math.max(view.s, fly ? 2.4 : view.s);
        const open = Math.max(80, h - card!.offsetHeight);
        const px = (parseFloat(pin.style.left) / 100) * base * s;
        const py = (parseFloat(pin.style.top) / 100) * base * ratio * s;
        gsap.killTweensOf(view);
        const goal = { s, x: w / 2 - px, y: open / 2 - py };
        if (reduced) { Object.assign(view, goal); apply(); }
        else gsap.to(view, { ...goal, duration: 0.6, ease: 'power3.out', onUpdate: apply });
      } else if (fly) flyTo({ s: Math.max(view.s, 3), cx: parseFloat(pin.style.left), cy: parseFloat(pin.style.top) });
    }

    function openUnplaced(id: string) {
      const p = byId.get(id);
      if (!p) return;
      openKey = null;
      pins.forEach((pin) => pin.classList.remove('is-open'));
      fillCard([p], p.place, id);
      card!.hidden = false;
      markLegend(id);
      placeCard();
    }

    function closeCard() {
      card!.hidden = true;
      openKey = null;
      pins.forEach((p) => p.classList.remove('is-open'));
      markLegend();
    }

    const entryButtons = [...main.querySelectorAll<HTMLButtonElement>('[data-entry]')];
    function markLegend(id?: string) {
      entryButtons.forEach((b) => b.classList.toggle('is-picked', b.dataset.entry === id));
    }

    // Filters.
    const filters = [...main.querySelectorAll<HTMLButtonElement>('[data-filter]')];
    const activeKinds = () =>
      new Set(filters.filter((f) => f.getAttribute('aria-pressed') === 'true').map((f) => f.dataset.filter!));

    function applyFilters() {
      const on = activeKinds();
      pins.forEach((pin) => {
        const kinds = (pin.dataset.kinds ?? '').split(' ');
        const visible = kinds.filter((k) => on.has(k));
        pin.hidden = visible.length === 0;
        if (visible.length) pin.dataset.kind = visible[0];
      });
      main.querySelectorAll<HTMLElement>('[data-entry-kind]').forEach((li) => {
        li.hidden = !on.has(li.dataset.entryKind!);
      });
      if (openKey) {
        if (pickEntries(openKey).length) openSpot(openKey);
        else closeCard();
      }
    }

    // Wiring.
    const offs: Array<() => void> = [];
    const on = <K extends keyof HTMLElementEventMap>(
      el: HTMLElement | Window,
      type: K | string,
      fn: (e: any) => void,
      opts?: AddEventListenerOptions,
    ) => {
      el.addEventListener(type, fn, opts);
      offs.push(() => el.removeEventListener(type, fn, opts));
    };

    pins.forEach((pin) => on(pin, 'click', (e: MouseEvent) => {
      e.stopPropagation();
      if (moved) return;
      openSpot(pin.dataset.pin!);
    }));

    entryButtons.forEach((b) => on(b, 'click', () => {
      // On a phone the list sits under the map: bring the map back into view first.
      if (narrow()) map.scrollIntoView({ block: 'start', behavior: reduced ? 'auto' : 'smooth' });
      if (b.dataset.spot) openSpot(b.dataset.spot, b.dataset.entry, true);
      else openUnplaced(b.dataset.entry!);
    }));

    filters.forEach((f) => on(f, 'click', () => {
      f.setAttribute('aria-pressed', f.getAttribute('aria-pressed') === 'true' ? 'false' : 'true');
      applyFilters();
    }));

    on(card, 'click', (e: Event) => e.stopPropagation());
    on(card, 'pointerdown', (e: Event) => e.stopPropagation());
    on(main.querySelector('[data-card-close]') as HTMLElement, 'click', closeCard);
    on(cardBody, 'scroll', syncScroll);
    on(cardUp, 'click', () => cardBody.scrollBy({ top: -80, behavior: 'smooth' }));
    on(cardDown, 'click', () => cardBody.scrollBy({ top: 80, behavior: 'smooth' }));
    on(q('[data-card-prev]'), 'click', () =>
      showEntry((cardIndex - 1 + cardEntries.length) % cardEntries.length),
    );
    on(q('[data-card-next]'), 'click', () => showEntry((cardIndex + 1) % cardEntries.length));
    on(cardImg, 'load', placeCard);

    main.querySelectorAll<HTMLButtonElement>('[data-zoom]').forEach((b) => {
      on(b, 'pointerdown', (e: Event) => e.stopPropagation());
      on(b, 'click', (e: Event) => {
        e.stopPropagation();
        const { w, h } = size();
        if (b.dataset.zoom === 'in') zoomAt(1.5, w / 2, h / 2);
        else if (b.dataset.zoom === 'out') zoomAt(1 / 1.5, w / 2, h / 2);
        else home();
      });
    });

    // Region jumps: frame a box of the world, or every marker for All.
    const regionData: Array<{ id: string; box?: [number, number, number, number] }> = JSON.parse(
      (main.querySelector<HTMLElement>('[data-regions]')?.dataset.regions) ?? '[]',
    );
    const regionButtons = [...main.querySelectorAll<HTMLButtonElement>('[data-region]')];
    const markRegion = (id: string | null) =>
      regionButtons.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.region === id)));
    regionButtons.forEach((b) => {
      on(b, 'pointerdown', (e: Event) => e.stopPropagation());
      on(b, 'click', (e: Event) => {
        e.stopPropagation();
        const r = regionData.find((x) => x.id === b.dataset.region);
        markRegion(b.dataset.region!);
        closeCard();
        if (!r?.box) return home();
        const [n, west, south, east] = r.box;
        const x0 = ((west + 180) / 360) * 100, x1 = ((east + 180) / 360) * 100;
        const y0 = ((MAP.N - n) / (MAP.N - MAP.S)) * 100, y1 = ((MAP.N - south) / (MAP.N - MAP.S)) * 100;
        const { w, h } = size();
        const s = Math.min(w / (((x1 - x0) / 100) * base), h / (((y1 - y0) / 100) * base * ratio));
        flyTo({ s, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2 });
      });
    });
    on(map, 'wheel', () => markRegion(null), { passive: true });

    // Drag to move.
    let dragging = false;
    let moved = false;
    let start = { x: 0, y: 0, vx: 0, vy: 0 };
    // Two fingers pinch to zoom.
    const touches = new Map<number, { x: number; y: number }>();
    let pinch = 0;
    const spread = () => {
      const [a, b] = [...touches.values()];
      return { d: Math.hypot(a.x - b.x, a.y - b.y), mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 };
    };
    on(map, 'pointerdown', (e: PointerEvent) => {
      touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (touches.size === 2) {
        pinch = spread().d;
        moved = true;
      }
      if ((e.target as HTMLElement).closest('.pin')) {
        moved = false;
      }
      dragging = true;
      moved = false;
      gsap.killTweensOf(view);
      start = { x: e.clientX, y: e.clientY, vx: view.x, vy: view.y };
      map.setPointerCapture(e.pointerId);
    });
    on(map, 'pointermove', (e: PointerEvent) => {
      const box = map.getBoundingClientRect();
      if (coords) {
        const mx = ((e.clientX - box.left - view.x) / (base * view.s)) * 360 - 180;
        const my = MAP.N - ((e.clientY - box.top - view.y) / (base * ratio * view.s)) * (MAP.N - MAP.S);
        const lat = Math.max(MAP.S, Math.min(MAP.N, my));
        const lon = Math.max(-180, Math.min(180, mx));
        coords.textContent = `${Math.abs(lat).toFixed(2)}° ${lat >= 0 ? 'N' : 'S'} ${Math.abs(lon).toFixed(2)}° ${lon >= 0 ? 'E' : 'W'}`;
      }
      if (touches.has(e.pointerId)) touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (touches.size === 2 && pinch) {
        const now = spread();
        zoomAt(now.d / pinch, now.mx - box.left, now.my - box.top);
        pinch = now.d;
        return;
      }
      if (!dragging || touches.size > 1) return;
      const dx = e.clientX - start.x;
      const dy = e.clientY - start.y;
      if (Math.abs(dx) + Math.abs(dy) > 4) moved = true;
      view.x = start.vx + dx;
      view.y = start.vy + dy;
      apply();
    });
    const end = (e: PointerEvent) => {
      touches.delete(e.pointerId);
      if (touches.size < 2) pinch = 0;
      if (touches.size === 1) {
        // One finger left after a pinch: carry on dragging from where it is.
        const [t] = [...touches.values()];
        start = { x: t.x, y: t.y, vx: view.x, vy: view.y };
        return;
      }
      dragging = false;
      if (map.hasPointerCapture(e.pointerId)) map.releasePointerCapture(e.pointerId);
    };
    on(map, 'pointerup', (e: PointerEvent) => {
      // Only a press that started on the map counts; presses on the card or controls are theirs.
      if (!dragging) return;
      const wasMoved = moved;
      end(e);
      // A click on open ground closes the card; a click on a marker opens it.
      const pin = (document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null)?.closest<HTMLButtonElement>('.pin');
      if (!wasMoved && pin && pin.dataset.pin) openSpot(pin.dataset.pin);
      else if (!wasMoved && !pin) closeCard();
      window.setTimeout(() => (moved = false), 0);
    });
    on(map, 'pointercancel', end);

    on(map, 'wheel', (e: WheelEvent) => {
      e.preventDefault();
      const box = map.getBoundingClientRect();
      zoomAt(Math.exp(-e.deltaY * 0.0015), e.clientX - box.left, e.clientY - box.top);
    }, { passive: false });

    on(map, 'keydown', (e: KeyboardEvent) => {
      const { w, h } = size();
      const step = 60;
      if (e.key === '+' || e.key === '=') zoomAt(1.4, w / 2, h / 2);
      else if (e.key === '-' || e.key === '_') zoomAt(1 / 1.4, w / 2, h / 2);
      else if (e.key === 'ArrowLeft') { view.x += step; apply(); }
      else if (e.key === 'ArrowRight') { view.x -= step; apply(); }
      else if (e.key === 'ArrowUp') { view.y += step; apply(); }
      else if (e.key === 'ArrowDown') { view.y -= step; apply(); }
      else if (e.key === 'Escape') closeCard();
      else return;
      e.preventDefault();
    });

    const ro = new ResizeObserver(() => {
      const before = base;
      measure();
      if (before && base !== before) {
        const k = base / before;
        view.x *= k;
        view.y *= k;
      }
      apply();
    });
    ro.observe(map);
    offs.push(() => ro.disconnect());

    // Start on the whole world, then glide in to the markers.
    measure();
    flyTo({ s: 1, cx: 50, cy: 50 }, 0);
    const timer = window.setTimeout(() => home(reduced ? 0 : 1.6), reduced ? 0 : 350);
    offs.push(() => window.clearTimeout(timer));

    return () => {
      gsap.killTweensOf(view);
      offs.forEach((fn) => fn());
    };
  },
});
