/**
 * Case studies: the progress rail fills as you read and lights the chapter
 * you're in. Figures with a full-size view open in a lightbox.
 */
import { onPage } from '../../lib/interlude';

onPage('project', {
  init(main) {
    const offs: Array<() => void> = [];
    const rail = main.querySelector<HTMLElement>('[data-rail]');
    if (rail) {
      const links = [...rail.querySelectorAll<HTMLAnchorElement>('[data-rail-link]')];
      const fill = rail.querySelector<HTMLElement>('[data-rail-fill]');
      const nowNum = rail.querySelector<HTMLElement>('[data-rail-now-num]');
      const nowLabel = rail.querySelector<HTMLElement>('[data-rail-now-label]');
      const targets = links.map((a) => document.getElementById(a.dataset.railLink!));
      const phone = window.matchMedia('(max-width: 63.99rem)');
      let frame = 0;
      let current = -1;

      const update = () => {
        frame = 0;
        const vh = window.innerHeight;
        const max = document.documentElement.scrollHeight - vh;
        const p = max > 0 ? Math.min(1, Math.max(0, window.scrollY / max)) : 1;
        if (fill) fill.style.transform = phone.matches ? `scaleX(${p})` : `scaleY(${p})`;
        let at = 0;
        targets.forEach((t, i) => {
          if (t && t.getBoundingClientRect().top <= vh * 0.45) at = i;
        });
        if (p >= 0.999) at = targets.length - 1;
        if (at === current) return;
        current = at;
        links.forEach((a, i) => {
          a.setAttribute('aria-current', String(i === at));
          a.classList.toggle('is-read', i < at);
        });
        if (nowNum) nowNum.textContent = String(at + 1).padStart(2, '0');
        if (nowLabel) nowLabel.textContent = links[at]?.querySelector('.rail__label')?.textContent ?? '';
      };
      const queue = () => {
        if (!frame) frame = requestAnimationFrame(update);
      };
      window.addEventListener('scroll', queue, { passive: true });
      window.addEventListener('resize', queue);
      offs.push(() => {
        window.removeEventListener('scroll', queue);
        window.removeEventListener('resize', queue);
        cancelAnimationFrame(frame);
      });
      update();
    }

    // Lightbox: open a figure at full size; Escape or a click closes it.
    const box = main.querySelector<HTMLDialogElement>('[data-lightbox]');
    const boxImg = box?.querySelector<HTMLImageElement>('img');
    const boxCap = box?.querySelector<HTMLElement>('[data-lightbox-cap]');
    if (box && boxImg) {
      const open = (e: Event) => {
        const b = (e.target as HTMLElement).closest<HTMLElement>('[data-zoom-src]');
        if (!b) return;
        e.preventDefault();
        boxImg.src = b.dataset.zoomSrc!;
        boxImg.alt = b.dataset.zoomAlt ?? '';
        if (boxCap) boxCap.textContent = b.dataset.zoomAlt ?? '';
        box.showModal();
      };
      const close = () => box.open && box.close();
      const onKey = (e: KeyboardEvent) => {
        if (e.key === 'Escape' && box.open) {
          e.preventDefault();
          close();
        }
      };
      main.addEventListener('click', open);
      box.addEventListener('click', close);
      document.addEventListener('keydown', onKey, true);
      offs.push(() => {
        main.removeEventListener('click', open);
        box.removeEventListener('click', close);
        document.removeEventListener('keydown', onKey, true);
        close();
      });
    }

    return () => offs.forEach((fn) => fn());
  },
});
