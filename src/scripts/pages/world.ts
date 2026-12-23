/**
 * The World map: drag to move, scroll or the buttons to zoom, markers open a
 * card listing what happened there, the legend filters by kind and flies to
 * an entry. The cursor's latitude and longitude show along the bottom.
 */
import { gsap } from 'gsap';
import { onPage, prefersReducedMotion } from '../../lib/interlude';
import { MAP } from '../../data/places';
import { shortcutAllowed } from '../shortcuts';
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
    const cardMenu = q<HTMLElement>('[data-card-menu]');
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

    /** Where the layer's top-left may sit at scale s. */
    function bounds(s = view.s) {
      const { w, h } = size();
      const lw = base * s;
      const lh = lw * ratio;
      const cx = (w - lw) / 2, cy = (h - lh) / 2;
      return {
        x0: lw < w ? cx : w - lw, x1: lw < w ? cx : 0,
        y0: lh < h ? cy : h - lh, y1: lh < h ? cy : 0,
      };
    }

    function clamp() {
      const b = bounds();
      view.x = Math.min(b.x1, Math.max(b.x0, view.x));
      view.y = Math.min(b.y1, Math.max(b.y0, view.y));
    }

    // Past the edge the map stretches a little and springs back, like a game map.
    const RUB = 140;
    const rubber = (v: number, lo: number, hi: number) =>
      v < lo ? lo - RUB * (1 - 1 / ((lo - v) / RUB * 0.55 + 1))
      : v > hi ? hi + RUB * (1 - 1 / ((v - hi) / RUB * 0.55 + 1))
      : v;

    let free = false;

    // While moving, the layer is only translated and scaled, which the GPU
    // does cheaply. Once the scale holds still it is redrawn at its real size
    // so the map and labels stay sharp.
    let drawnS = 0;
    let commitTimer = 0;
    function commit() {
      drawnS = view.s;
      layer!.style.width = `${base * view.s}px`;
      layer!.style.setProperty('--k', '1');
      layer!.style.transform = `translate(${view.x}px, ${view.y}px)`;
      spreadPins();
    }

    /** Markers closer than a marker's width (LA and San Bernardino) are pushed
     *  apart on screen, so each one can be read and tapped at any zoom. */
    function spreadPins() {
      const gap = 40;
      const cap = 20;
      const shown = pins.filter((p) => !p.hidden);
      const pts = shown.map((p) => ({
        p,
        x: (parseFloat(p.style.left) / 100) * base * view.s,
        y: (parseFloat(p.style.top) / 100) * base * ratio * view.s,
        dx: 0,
        dy: 0,
      }));
      // One pass from the true positions, so pins never chain away from their
      // city, and a hard cap on how far any pin moves.
      for (let i = 0; i < pts.length; i++) {
        for (let j = i + 1; j < pts.length; j++) {
          const a = pts[i], b = pts[j];
          let vx = b.x - a.x;
          let vy = b.y - a.y;
          let d = Math.hypot(vx, vy);
          if (d >= gap) continue;
          if (d < 0.5) { vx = 1; vy = 0; d = 1; }
          const push = (gap - d) / 2;
          a.dx -= (vx / d) * push; a.dy -= (vy / d) * push;
          b.dx += (vx / d) * push; b.dy += (vy / d) * push;
        }
      }
      for (const q of pts) {
        const m = Math.hypot(q.dx, q.dy);
        if (m > cap) { q.dx *= cap / m; q.dy *= cap / m; }
      }
      for (const q of pts) {
        q.p.style.setProperty('--dx', `${q.dx.toFixed(1)}px`);
        q.p.style.setProperty('--dy', `${q.dy.toFixed(1)}px`);
      }
      placeNames(pts.map((t) => ({ p: t.p, x: t.x + t.dx, y: t.y + t.dy })));
    }

    /** Each city name goes on the first side of its marker where it clears every
     *  other marker, every name already placed and the edge of the map. On a
     *  small screen a name with no clear side waits until you zoom in. */
    function placeNames(pts: Array<{ p: HTMLElement; x: number; y: number }>) {
      const { w } = size();
      const R = 18;
      type Box = [number, number, number, number];
      const hit = (a: Box, b: Box) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
      const marks = pts.map((t): Box => [t.x - R, t.y - R, t.x + R, t.y + R]);
      const cost: Record<string, number> = { right: 0, left: 0.1, below: 0.6, above: 1 };
      const names = pts.map((t, i) => {
        const el = t.p.querySelector<HTMLElement>('.pin__name');
        const nw = el?.offsetWidth || 60, nh = el?.offsetHeight || 18;
        const sides: Record<string, Box> = {
          right: [t.x + 26, t.y - nh / 2, t.x + 26 + nw, t.y + nh / 2],
          left: [t.x - 26 - nw, t.y - nh / 2, t.x - 26, t.y + nh / 2],
          below: [t.x - nw / 2, t.y + 22, t.x + nw / 2, t.y + 22 + nh],
          above: [t.x - nw / 2, t.y - 28 - nh, t.x + nw / 2, t.y - 28],
        };
        const onScreen = t.x + view.x > 0 && t.x + view.x < w;
        const open = Object.keys(sides).filter((k) => {
          const b = sides[k];
          return (!onScreen || (b[0] + view.x > 6 && b[2] + view.x < w - 6)) && !marks.some((m, j) => j !== i && hit(b, m));
        });
        return { el, sides, open };
      });
      // Nine or so names with four sides each: try every combination, dropping
      // any that already costs more than the best one found.
      let best: Array<string | null> = names.map(() => null);
      let bestCost = Infinity;
      const pick: Array<string | null> = [];
      const taken: Box[] = [];
      const walk = (i: number, sum: number) => {
        if (sum >= bestCost) return;
        if (i === names.length) { bestCost = sum; best = [...pick]; return; }
        const n = names[i];
        for (const k of n.open) {
          if (taken.some((m) => hit(n.sides[k], m))) continue;
          taken.push(n.sides[k]); pick[i] = k;
          walk(i + 1, sum + cost[k]);
          taken.pop();
        }
        pick[i] = null;
        walk(i + 1, sum + 10);
      };
      walk(0, 0);
      names.forEach((n, i) => {
        if (!n.el) return;
        n.el.dataset.side = best[i] ?? 'below';
        n.el.classList.toggle('is-tucked', !best[i]);
      });
    }

    function apply() {
      if (!free) clamp();
      if (!drawnS || Math.abs(view.s - drawnS) < 1e-4) {
        if (!drawnS) commit();
        layer!.style.transform = `translate(${view.x}px, ${view.y}px)`;
      } else {
        const k = view.s / drawnS;
        layer!.style.setProperty('--k', String(1 / k));
        layer!.style.transform = `translate(${view.x}px, ${view.y}px) scale(${k})`;
        window.clearTimeout(commitTimer);
        commitTimer = window.setTimeout(commit, 140);
      }
      if (zoomLevel) zoomLevel.style.setProperty('--z', `${((view.s - MIN) / (MAX - MIN)) * 100}%`);
      placeCard();
    }

    // Phones get the whole world across a little over two screen widths, so
    // every marker fits on screen at the lowest zoom.
    const narrow = () => size().w < 640;
    // Phones: bring the panel under the map to the top of the page.
    const worldEl = main.querySelector<HTMLElement>('[data-world]');
    const toPanel = () => {
      if (!worldEl) return;
      const y = worldEl.getBoundingClientRect().top + window.scrollY;
      if (Math.abs(window.scrollY - y) > 4) window.scrollTo({ top: y, behavior: reduced ? 'auto' : 'smooth' });
    };
    // On a desktop with a mouse the map stays at one scale: no zoom.
    const fine = window.matchMedia('(hover: hover) and (pointer: fine)');
    const noZoom = () => fine.matches && !narrow();
    // You can always zoom out until the whole world fits the width, so every marker can be framed at once.
    const minS = () => Math.min(MIN, (size().w / base) * 0.9);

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
      if (!narrow()) {
        // The opening view on a computer: the whole world top to bottom, the
        // Pacific cropped, North America on the left and Australia on the right.
        const PAD_L = 150, PAD_R = 34;
        const left = (minX / 100) * base, right = (maxX / 100) * base;
        if (right - left + PAD_L + PAD_R <= w) {
          const want = (((-5 + 180) / 360) * base) - w / 2;
          const from = Math.min(left - PAD_L, Math.max(right + PAD_R - w, want));
          return flyTo({ s: 1, cx: ((from + w / 2) / base) * 100, cy: 50 }, duration);
        }
        // A narrower window: the same view, scaled until every name has room.
        const s1 = (w - PAD_L - PAD_R) / (right - left);
        return flyTo({ s: s1, cx: (((left * s1 - PAD_L + w / 2) / s1) / base) * 100, cy: 50 }, duration);
      }
      const spanX = Math.max(8, maxX - minX + 14) / 100 * base;
      const spanY = Math.max(8, maxY - minY + 18) / 100 * base * ratio;
      const s = Math.min(w / spanX, h / spanY, 3.2);
      flyTo({ s, cx: (minX + maxX) / 2, cy: (minY + maxY) / 2 }, duration);
    }

    // Smooth zoom: each wheel notch or button press moves a target scale, and
    // the view eases toward it while the point under the cursor stays put.
    const zp = { s: 1 };
    let zoomGoal = 1;
    let anchor = { sx: 0, sy: 0, fx: 0, fy: 0 };
    function zoomSmooth(factor: number, sx: number, sy: number, duration = 0.4) {
      gsap.killTweensOf(view);
      if (!gsap.isTweening(zp)) zoomGoal = view.s;
      zoomGoal = Math.min(MAX, Math.max(minS(), zoomGoal * factor));
      anchor = { sx, sy, fx: (sx - view.x) / (base * view.s), fy: (sy - view.y) / (base * ratio * view.s) };
      clearNear();
      if (reduced) return zoomAt(zoomGoal / view.s, sx, sy);
      zp.s = view.s;
      gsap.killTweensOf(zp);
      gsap.to(zp, {
        s: zoomGoal,
        duration,
        ease: 'power3.out',
        onUpdate: () => {
          view.s = zp.s;
          view.x = anchor.sx - anchor.fx * base * zp.s;
          view.y = anchor.sy - anchor.fy * base * ratio * zp.s;
          apply();
        },
        onComplete: () => settleSoon(120),
      });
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
        // On a phone the card is the panel under the map, laid out by CSS.
        card!.style.left = '';
        card!.style.top = '';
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
      card!.dataset.mode = 'entry';
      cardMenu.hidden = true;
      cardPlace!.textContent = p.place;
      cardTitle.textContent = p.title;
      cardKind.textContent = [kindLabel[p.kind], p.year].filter(Boolean).join(' · ');
      cardMedia.dataset.kind = p.kind;
      cardIcon.innerHTML = iconSvg(p.icon, 44);
      if (p.image) {
        cardMedia.style.setProperty('--img', `url("${p.image}")`);
        cardImg.src = p.image;
        cardImg.alt = p.title;
        cardImg.hidden = false;
      } else {
        cardImg.removeAttribute('src');
        cardImg.hidden = true;
        cardMedia.style.removeProperty('--img');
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
        cardLink.textContent = external ? 'Read more ↗' : p.href === '/about/' ? 'About Me →' : 'Case study →';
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

    // A place with more than one entry opens on a list of them first.
    const menuButtons = () => [...cardMenu.querySelectorAll<HTMLButtonElement>('button')];
    function showMenu(focusAt = -1) {
      card!.dataset.mode = 'menu';
      cardTitle.textContent = cardEntries[0].place;
      cardPlace!.textContent = `${cardEntries.length} entries here`;
      const chip = document.createElement('li');
      chip.className = 'card__menu-chip';
      chip.setAttribute('aria-hidden', 'true');
      chip.textContent = 'Pick an entry';
      cardMenu.replaceChildren(
        chip,
        ...cardEntries.map((p, i) => {
          const li = document.createElement('li');
          const b = document.createElement('button');
          b.type = 'button';
          b.dataset.kind = p.kind;
          b.innerHTML = `<span class="card__menu-dot" aria-hidden="true"></span><span class="card__menu-name"></span><span class="card__menu-go" aria-hidden="true">▶</span>`;
          b.querySelector('.card__menu-name')!.textContent = p.title;
          b.setAttribute('aria-label', [p.title, kindLabel[p.kind], p.year].filter(Boolean).join(', '));
          b.addEventListener('pointerenter', () => peekAt(i));
          b.addEventListener('focus', () => peekAt(i));
          b.addEventListener('click', () => {
            showEntry(i);
            // Focus the card itself, not a button: a keyboard Enter would otherwise
            // land on Back and send the visitor straight back to this list.
            card!.focus({ preventScroll: true });
          });
          li.append(b);
          return li;
        }),
      );
      cardMenu.hidden = false;
      cardPager.hidden = true;
      cardLink.hidden = true;
      markLegend();
      requestAnimationFrame(placeCard);
      peekAt(Math.max(0, focusAt));
      if (focusAt >= 0) menuButtons()[focusAt]?.focus({ preventScroll: true });
    }
    // The preview beside the list follows the row under the pointer or focus.
    const peek = q<HTMLElement>('[data-card-peek]');
    const peekImg = q<HTMLImageElement>('[data-peek-img]');
    function peekAt(i: number) {
      const p = cardEntries[i];
      if (!p) return;
      menuButtons().forEach((b, j) => b.classList.toggle('is-current', j === i));
      peek.dataset.kind = p.kind;
      q('[data-peek-kind]').textContent = [kindLabel[p.kind], p.year].filter(Boolean).join(' · ');
      q('[data-peek-title]').textContent = p.title;
      q('[data-peek-line]').textContent = p.line;
      const media = peekImg.parentElement as HTMLElement;
      if (p.image) {
        media.style.setProperty('--img', `url("${p.image}")`);
        peekImg.src = p.image;
        peekImg.hidden = false;
      } else {
        media.style.removeProperty('--img');
        peekImg.removeAttribute('src');
        peekImg.hidden = true;
      }
      media.hidden = !p.image;
    }
    function fillCard(entries: Place[], placeName: string, pickedId?: string) {
      cardPlace!.textContent = placeName;
      cardEntries = entries;
      if (entries.length > 1 && !pickedId) return showMenu();
      const at = Math.max(0, entries.findIndex((p) => p.id === pickedId));
      showEntry(at);
    }
    // Back steps out one level: entry to list, list to map.
    function back() {
      if (!card!.hidden && card!.dataset.mode === 'entry' && cardEntries.length > 1) {
        showMenu(cardIndex);
        return;
      }
      const pin = openKey ? pins.find((p) => p.dataset.pin === openKey) : null;
      closeCard();
      clearNear();
      if (pin) {
        pin.classList.add('is-near');
        pin.focus({ preventScroll: true });
      }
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
        toPanel();
        // Centre the marker in the map above the panel.
        const { w, h } = size();
        // Zoom in enough that any marker can sit in the middle, like a game map's focus.
        const s = Math.min(MAX, Math.max(view.s, 2.2));
        const px = (parseFloat(pin.style.left) / 100) * base * s;
        const py = (parseFloat(pin.style.top) / 100) * base * ratio * s;
        const bb = bounds(s);
        gsap.killTweensOf(view);
        gsap.killTweensOf(zp);
        const goal = {
          s,
          x: Math.min(bb.x1, Math.max(bb.x0, w / 2 - px)),
          y: Math.min(bb.y1, Math.max(bb.y0, h / 2 - py)),
        };
        if (reduced) { Object.assign(view, goal); apply(); }
        else gsap.to(view, { ...goal, duration: 0.6, ease: 'power3.out', onUpdate: apply });
      } else if (fly && noZoom()) {
        const q = pinScreen(pin);
        const { w, h } = size();
        if (q.x < 40 || q.y < 40 || q.x > w - 40 || q.y > h - 40) centreOn(pin, view.s, 0.6);
      } else if (fly) flyTo({ s: Math.max(view.s, narrow() ? 2 : 3), cx: parseFloat(pin.style.left), cy: parseFloat(pin.style.top) });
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
      if (!card!.hidden) pins.forEach((p) => p.classList.remove('is-near'));
      card!.hidden = true;
      card!.dataset.mode = '';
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
      if (drawnS) spreadPins();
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
      if (narrow()) toPanel();
      if (b.dataset.spot) openSpot(b.dataset.spot, b.dataset.entry, true);
      else openUnplaced(b.dataset.entry!);
    }));

    filters.forEach((f) => on(f, 'click', () => {
      f.setAttribute('aria-pressed', f.getAttribute('aria-pressed') === 'true' ? 'false' : 'true');
      applyFilters();
    }));

    on(card, 'click', (e: Event) => e.stopPropagation());
    on(card, 'pointerdown', (e: Event) => e.stopPropagation());
    on(main.querySelector('[data-card-close]') as HTMLElement, 'click', back);
    on(cardMenu, 'keydown', (e: KeyboardEvent) => {
      const list = menuButtons();
      const i = list.indexOf(document.activeElement as HTMLButtonElement);
      if (e.key === 'ArrowDown') list[(i + 1) % list.length]?.focus();
      else if (e.key === 'ArrowUp') list[(i - 1 + list.length) % list.length]?.focus();
      else return;
      e.preventDefault();
    });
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
        if (b.dataset.zoom === 'in') zoomSmooth(1.6, w / 2, h / 2, 0.5);
        else if (b.dataset.zoom === 'out') zoomSmooth(1 / 1.6, w / 2, h / 2, 0.5);
        else { clearNear(); home(); }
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

    // Snap: once the map comes to rest zoomed in, it glides the nearest
    // marker to the centre and marks it, so you always land on something.
    let settleTimer = 0;
    function clearNear() {
      window.clearTimeout(settleTimer);
      pins.forEach((p) => p.classList.remove('is-near'));
    }
    function focusPoint() {
      const { w, h } = size();
      const open = h;
      return { x: w / 2, y: open / 2 };
    }
    function pinScreen(p: HTMLElement) {
      return toScreen(parseFloat(p.style.left), parseFloat(p.style.top));
    }
    function centreOn(pin: HTMLElement, s = view.s, duration = 0.6) {
      const c = focusPoint();
      const px = (parseFloat(pin.style.left) / 100) * base * s;
      const py = (parseFloat(pin.style.top) / 100) * base * ratio * s;
      const b = bounds(s);
      const goal = {
        s,
        x: Math.min(b.x1, Math.max(b.x0, c.x - px)),
        y: Math.min(b.y1, Math.max(b.y0, c.y - py)),
      };
      gsap.killTweensOf(view);
      gsap.killTweensOf(zp);
      if (reduced) { Object.assign(view, goal); apply(); }
      else gsap.to(view, { ...goal, duration, ease: 'power3.out', onUpdate: apply });
    }
    function settle() {
      spreadPins();
      if (dragging || touches.size || !card!.hidden) return;
      if (view.s < 1.7) return clearNear();
      const c = focusPoint();
      const { w, h } = size();
      let best: HTMLButtonElement | null = null;
      let bestD = Math.min(w, h) * 0.28;
      for (const p of pins) {
        if (p.hidden) continue;
        const q2 = pinScreen(p);
        const d = Math.hypot(q2.x - c.x, q2.y - c.y);
        if (d < bestD) { bestD = d; best = p; }
      }
      pins.forEach((p) => p.classList.toggle('is-near', p === best));
      if (best && bestD > 6) centreOn(best, view.s, 0.55);
    }
    function settleSoon(ms = 260) {
      window.clearTimeout(settleTimer);
      settleTimer = window.setTimeout(settle, ms);
    }
    offs.push(() => window.clearTimeout(settleTimer));

    // Drag to move, with momentum when you let go.
    let dragging = false;
    let moved = false;
    let start = { x: 0, y: 0, vx: 0, vy: 0 };
    let samples: Array<{ x: number; y: number; t: number }> = [];
    let lastTap = { t: 0, x: 0, y: 0 };
    // Two fingers pinch to zoom.
    const touches = new Map<number, { x: number; y: number }>();
    let pinch = 0;
    const spread = () => {
      const [a, b] = [...touches.values()];
      return { d: Math.hypot(a.x - b.x, a.y - b.y), mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 };
    };
    on(map, 'pointerdown', (e: PointerEvent) => {
      if (e.button > 0) return;
      touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (touches.size === 2) pinch = spread().d;
      dragging = true;
      moved = touches.size > 1;
      gsap.killTweensOf(view);
      gsap.killTweensOf(zp);
      clearNear();
      start = { x: e.clientX, y: e.clientY, vx: view.x, vy: view.y };
      samples = [{ x: e.clientX, y: e.clientY, t: performance.now() }];
      map.setPointerCapture(e.pointerId);
      map.classList.add('is-dragging');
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
      if (Math.abs(dx) + Math.abs(dy) > 5) moved = true;
      if (!moved) return;
      const t = performance.now();
      samples.push({ x: e.clientX, y: e.clientY, t });
      while (samples.length > 2 && t - samples[0].t > 90) samples.shift();
      const b = bounds();
      free = true;
      view.x = rubber(start.vx + dx, b.x0, b.x1);
      view.y = rubber(start.vy + dy, b.y0, b.y1);
      apply();
      free = false;
    });
    function release() {
      // Glide on with the speed of the last few moments, then ease to rest
      // inside the edges.
      const a = samples[0], z = samples[samples.length - 1];
      const dt = Math.max(16, (z?.t ?? 0) - (a?.t ?? 0));
      const idle = performance.now() - (z?.t ?? 0) > 80;
      const vx = idle || !a ? 0 : (z.x - a.x) / dt;
      const vy = idle || !a ? 0 : (z.y - a.y) / dt;
      const b = bounds();
      const tx = Math.min(b.x1, Math.max(b.x0, view.x + vx * 320));
      const ty = Math.min(b.y1, Math.max(b.y0, view.y + vy * 320));
      const speed = Math.hypot(vx, vy);
      if (reduced) { view.x = tx; view.y = ty; apply(); return settleSoon(); }
      gsap.to(view, {
        x: tx,
        y: ty,
        duration: Math.min(1.1, 0.45 + speed * 0.35),
        ease: 'power3.out',
        onUpdate: () => { free = true; apply(); free = false; },
        onComplete: () => { apply(); settleSoon(80); },
      });
    }
    const end = (e: PointerEvent) => {
      touches.delete(e.pointerId);
      if (touches.size < 2) pinch = 0;
      if (touches.size === 1) {
        // One finger left after a pinch: carry on dragging from where it is.
        const [t] = [...touches.values()];
        start = { x: t.x, y: t.y, vx: view.x, vy: view.y };
        samples = [{ x: t.x, y: t.y, t: performance.now() }];
        return;
      }
      dragging = false;
      map.classList.remove('is-dragging');
      if (map.hasPointerCapture(e.pointerId)) map.releasePointerCapture(e.pointerId);
    };
    on(map, 'pointerup', (e: PointerEvent) => {
      // Only a press that started on the map counts; presses on the card or controls are theirs.
      if (!dragging) return;
      const wasMoved = moved;
      end(e);
      if (dragging) return;
      if (wasMoved) release();
      // A click on open ground closes the card; a click on a marker opens it.
      const pin = (document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null)?.closest<HTMLButtonElement>('.pin');
      if (!wasMoved && pin && pin.dataset.pin) openSpot(pin.dataset.pin);
      else if (!wasMoved && !pin) {
        // A quick second tap on open ground zooms in there.
        const now = performance.now();
        const box = map.getBoundingClientRect();
        if (!noZoom() && now - lastTap.t < 320 && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 30) {
          zoomSmooth(2, e.clientX - box.left, e.clientY - box.top, 0.5);
          lastTap.t = 0;
        } else {
          lastTap = { t: now, x: e.clientX, y: e.clientY };
          if (card!.hidden) settleSoon(340);
          closeCard();
        }
      }
      window.setTimeout(() => (moved = false), 0);
    });
    on(map, 'pointercancel', (e: PointerEvent) => {
      end(e);
      if (!dragging) release();
    });

    on(map, 'wheel', (e: WheelEvent) => {
      if (noZoom()) return;
      e.preventDefault();
      const box = map.getBoundingClientRect();
      // Trackpad pinch arrives as a wheel with ctrl held and small steps.
      const k = e.ctrlKey ? 0.012 : e.deltaMode === 1 ? 0.06 : 0.0022;
      const d = Math.max(-120, Math.min(120, e.deltaY));
      zoomSmooth(Math.exp(-d * k), e.clientX - box.left, e.clientY - box.top, 0.42);
    }, { passive: false });

    // Rest on a marker for a second, by mouse or by arrow keys, to preview it.
    let dwellTimer = 0;
    function dwell(pin: HTMLElement) {
      window.clearTimeout(dwellTimer);
      dwellTimer = window.setTimeout(() => {
        if (card!.hidden && pin.dataset.pin && !pin.hidden) openSpot(pin.dataset.pin);
      }, 1000);
    }
    const stopDwell = () => window.clearTimeout(dwellTimer);
    offs.push(stopDwell);
    pins.forEach((pin) => {
      on(pin, 'pointerenter', (e: PointerEvent) => { if (e.pointerType === 'mouse' && !dragging) dwell(pin); });
      on(pin, 'pointerleave', stopDwell);
    });
    on(map, 'pointerdown', stopDwell);

    // Arrow keys jump marker to marker, the way a game map moves its cursor.
    // Shift and an arrow pans; plus and minus zoom; 0 shows everything.
    function jump(dx: number, dy: number) {
      const cur = pins.find((p) => p.classList.contains('is-open') || p.classList.contains('is-near'));
      const o = cur ? pinScreen(cur) : focusPoint();
      let best: HTMLButtonElement | null = null;
      let bestScore = Infinity;
      for (const p of pins) {
        if (p.hidden || p === cur) continue;
        const q2 = pinScreen(p);
        const vx = q2.x - o.x, vy = q2.y - o.y;
        const dist = Math.hypot(vx, vy) || 1;
        const along = (vx * dx + vy * dy) / dist;
        if (along < 0.35) continue;
        const score = dist * (2.2 - along);
        if (score < bestScore) { bestScore = score; best = p; }
      }
      if (!best && dx) {
        // Nothing straight ahead: take anything further that way, then wrap
        // round the world, so Left from the far west lands in the far east.
        const shown = pins.filter((p) => !p.hidden && p !== cur);
        const ahead = shown.filter((p) => (pinScreen(p).x - o.x) * dx > 4);
        if (ahead.length) {
          best = ahead.reduce((a, b) => {
            const da = pinScreen(a), db = pinScreen(b);
            return Math.abs(da.x - o.x) + Math.abs(da.y - o.y) * 0.5 <= Math.abs(db.x - o.x) + Math.abs(db.y - o.y) * 0.5 ? a : b;
          });
        } else if (shown.length) {
          const left = (p: HTMLElement) => parseFloat(p.style.left);
          best = shown.reduce((a, b) => ((left(a) - left(b)) * dx <= 0 ? a : b));
        }
      }
      if (!best) return;
      const wasOpen = !card!.hidden;
      pins.forEach((p) => p.classList.toggle('is-near', p === best));
      best.focus({ preventScroll: true });
      if (wasOpen && best.dataset.pin) openSpot(best.dataset.pin);
      else dwell(best);
      if (noZoom()) {
        const q = pinScreen(best);
        const { w, h } = size();
        if (q.x < 60 || q.y < 60 || q.x > w - 60 || q.y > h - 60) centreOn(best, view.s, 0.6);
      } else centreOn(best, Math.max(view.s, 2.2), 0.7);
    }
    // Keys work anywhere on this page, not only once the map has focus.
    on(window, 'keydown', (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented) return;
      if (document.documentElement.dataset.boot === 'on') return;
      const t = e.target as HTMLElement | null;
      // With an entry showing, Enter opens its case study, like confirming a pick in a game menu.
      // Only from the map, a pin, the card itself or the page: any other link or
      // control (the header's tabs, the skip link, the card's own buttons) keeps
      // its own Enter.
      const ownEnter = t?.closest('a, button, input, select, textarea, summary') && !t.closest('[data-pin]');
      if (e.key === 'Enter' && !card!.hidden && card!.dataset.mode !== 'menu' && !cardLink.hidden && !ownEnter) {
        e.preventDefault();
        cardLink.click();
        return;
      }
      if (t?.closest('input, textarea, select, [contenteditable]')) return;
      const sideKey = e.key === 'ArrowLeft' || e.key === 'ArrowRight';
      // The legend list and the card's text keep their own Up and Down; Left
      // and Right travel the map from anywhere, the card included.
      if (t?.closest('.legend') && e.key !== 'Escape' && !sideKey) return;
      if (t?.closest('[data-card-scroll], [data-card-body]') && !sideKey && e.key !== 'Escape') return;
      const { w, h } = size();
      const step = 90;
      const dir: Record<string, [number, number]> = {
        ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1],
      };
      if (noZoom() && (e.key === '+' || e.key === '=' || e.key === '-' || e.key === '_')) return;
      // + − 0 are character keys: with shortcuts off (footer) they work only
      // while the map or the card has focus (see scripts/shortcuts.ts).
      if (['+', '=', '-', '_', '0'].includes(e.key) && !shortcutAllowed(e, map) && !shortcutAllowed(e, card)) return;
      const inMenu = !card!.hidden && card!.dataset.mode === 'menu';
      const rows = inMenu ? menuButtons() : [];
      const cur = Math.max(0, rows.findIndex((r) => r.classList.contains('is-current')));
      if (inMenu && e.key === 'Enter') {
        // Enter opens the lit row straight away, so one press always confirms a pick.
        rows[cur]?.click();
      } else if (inMenu && !e.shiftKey && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
        // Up and Down move through a place's list; Left and Right still travel the map.
        const n = e.key === 'ArrowDown' ? 1 : -1;
        rows[(cur + n + rows.length) % rows.length]?.focus();
      } else if (e.key === '+' || e.key === '=') zoomSmooth(1.6, w / 2, h / 2, 0.5);
      else if (e.key === '-' || e.key === '_') zoomSmooth(1 / 1.6, w / 2, h / 2, 0.5);
      else if (e.key === '0' || e.key === 'Home') { clearNear(); home(); }
      else if (dir[e.key] && e.shiftKey) {
        const [dx, dy] = dir[e.key];
        gsap.killTweensOf(view);
        gsap.to(view, { x: view.x - dx * step, y: view.y - dy * step, duration: 0.35, ease: 'power2.out', onUpdate: apply });
      } else if (dir[e.key]) jump(...dir[e.key]);
      else if (e.key === 'Escape') back();
      else return;
      e.preventDefault();
    });

    // Coming back to this tab after following a link out (or from the
    // back/forward cache), focus can sit on a hidden menu row or on the card's
    // link. Hand it back to the page so the arrow keys work straight away.
    function regainKeys() {
      const a = document.activeElement as HTMLElement | null;
      if (a && a !== document.body && (a.closest('[data-card]') || !a.offsetParent || a.closest('.legend'))) {
        a.blur();
      }
      const lit = pins.find((p) => !p.hidden && (p.classList.contains('is-open') || p.classList.contains('is-near')));
      if (lit && card!.hidden) lit.focus({ preventScroll: true });
    }
    on(window, 'pageshow', regainKeys);
    on(window, 'focus', () => window.setTimeout(regainKeys, 0));
    on(document as unknown as HTMLElement, 'visibilitychange', () => {
      if (document.visibilityState === 'visible') window.setTimeout(regainKeys, 0);
    });

    let touched = false;
    const touch = () => { touched = true; };
    on(map, 'pointerdown', touch);
    on(map, 'wheel', touch, { passive: true });
    on(window, 'keydown', touch);
    const ro = new ResizeObserver(() => {
      const before = base;
      measure();
      if (before && base !== before) {
        const k = base / before;
        view.x *= k;
        view.y *= k;
      }
      drawnS = 0;
      if (!touched) home(0);
      else apply();
    });
    ro.observe(map);
    offs.push(() => ro.disconnect(), () => window.clearTimeout(commitTimer));

    // Open on the framed view straight away, every name readable, nothing to wait for.
    measure();
    home(0);
    document.fonts?.ready.then(() => { if (drawnS) spreadPins(); });

    return () => {
      gsap.killTweensOf(view);
      offs.forEach((fn) => fn());
    };
  },
});
