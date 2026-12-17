/** Case study pages: Escape goes back to the archive. */
import { onPage } from '../../lib/interlude';

onPage('project', {
  init(main) {
    const back = main.querySelector<HTMLAnchorElement>('.entry__back');
    if (!back) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      const t = e.target as HTMLElement;
      if (t.closest('input, textarea, select, [contenteditable]')) return;
      back.click();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  },
});
