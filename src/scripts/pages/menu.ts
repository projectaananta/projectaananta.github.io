/**
 * The home menu: the up and down arrows move between its items while it's on
 * screen, as on a game menu. Nothing moves or resizes on hover.
 */
import { onPage } from '../../lib/interlude';

onPage('home', {
  init(main) {
    const items = [...main.querySelectorAll<HTMLAnchorElement>('[data-menu-item]')];
    if (!items.length) return;

    const onKey = (event: KeyboardEvent) => {
      if (document.documentElement.dataset.boot === 'on') return;
      if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
      if (window.scrollY > window.innerHeight * 0.4) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest('input, textarea, select, [contenteditable]')) return;
      event.preventDefault();
      const now = items.indexOf(document.activeElement as HTMLAnchorElement);
      const step = event.key === 'ArrowDown' ? 1 : -1;
      const next = now === -1 ? (step === 1 ? 0 : items.length - 1) : (now + step + items.length) % items.length;
      items[next].focus({ preventScroll: true });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  },
});
