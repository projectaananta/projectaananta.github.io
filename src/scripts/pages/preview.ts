/**
 * The work index's floating cover: over a project's row, its cover follows
 * the cursor, a little behind it. Only on screens with a pointer that hovers.
 */
import { gsap } from 'gsap';
import { onPage, prefersReducedMotion } from '../../lib/interlude';

// Settings
const FOLLOW = { duration: 0.6, ease: 'power3.out' }; // how closely it follows
const SHOW = { duration: 0.4, ease: 'power2.out' };
const OFFSET = 24; // px from the cursor, down and right

onPage(() => true, {
  init(main) {
    const list = main.querySelector<HTMLElement>('[data-preview-list]');
    const preview = list?.querySelector<HTMLElement>('.pindex__preview');
    if (!list || !preview || !matchMedia('(hover: hover)').matches) return;

    const reduced = prefersReducedMotion();
    const toX = gsap.quickTo(preview, 'x', reduced ? { duration: 0 } : FOLLOW);
    const toY = gsap.quickTo(preview, 'y', reduced ? { duration: 0 } : FOLLOW);

    const move = (event: PointerEvent) => {
      toX(event.clientX + OFFSET);
      toY(event.clientY + OFFSET);
    };

    const enter = (event: Event) => {
      const link = event.currentTarget as HTMLElement;
      const src = link.dataset.preview;
      if (src) {
        preview.style.backgroundImage = `url("${src}")`;
        delete preview.dataset.placeholder;
      } else {
        preview.style.backgroundImage = '';
        preview.dataset.placeholder = link.dataset.previewLabel ?? '';
      }
      gsap.to(preview, { opacity: 1, scale: 1, rotation: gsap.utils.random(-4, 4), ...SHOW });
    };

    const leave = () => gsap.to(preview, { opacity: 0, scale: 0.9, ...SHOW });

    const links = [...list.querySelectorAll<HTMLElement>('[data-preview]')];
    list.addEventListener('pointermove', move);
    list.addEventListener('pointerleave', leave);
    links.forEach((link) => link.addEventListener('pointerenter', enter));
    gsap.set(preview, { scale: 0.9 });

    return () => {
      list.removeEventListener('pointermove', move);
      list.removeEventListener('pointerleave', leave);
      links.forEach((link) => link.removeEventListener('pointerenter', enter));
    };
  },
});
