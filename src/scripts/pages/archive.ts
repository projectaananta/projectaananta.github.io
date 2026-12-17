/** The work archive: hover or focus an entry to show it in the panel. */
import { onPage } from '../../lib/interlude';

onPage('work', {
  init(main) {
    const items = [...main.querySelectorAll<HTMLAnchorElement>('[data-db-item]')];
    const img = main.querySelector<HTMLImageElement>('[data-db-img]');
    const title = main.querySelector<HTMLElement>('[data-db-title]');
    const meta = main.querySelector<HTMLElement>('[data-db-meta]');
    const summary = main.querySelector<HTMLElement>('[data-db-summary]');
    const role = main.querySelector<HTMLElement>('[data-db-role]');
    const open = main.querySelector<HTMLAnchorElement>('[data-db-open]');
    if (!img || !title || !meta || !summary || !role || !open) return;

    // Warm the covers so switching is instant.
    items.forEach((a) => {
      const pre = new Image();
      pre.decoding = 'async';
      pre.src = a.dataset.image!;
    });

    const pick = (a: HTMLAnchorElement) => {
      items.forEach((b) => b.classList.toggle('is-picked', b === a));
      img.src = a.dataset.image!;
      img.alt = a.dataset.alt!;
      title.textContent = a.dataset.title!;
      meta.textContent = a.dataset.meta!;
      summary.textContent = a.dataset.summary!;
      role.hidden = !a.dataset.role;
      role.querySelector('em')!.textContent = a.dataset.role!;
      open.href = a.href;
    };

    const ctrl = new AbortController();

    // Filters: show one group, keep the panel on a visible entry.
    const chips = [...main.querySelectorAll<HTMLButtonElement>('[data-db-filter]')];
    chips.forEach((c) =>
      c.addEventListener(
        'click',
        () => {
          const g = c.dataset.dbFilter!;
          chips.forEach((d) => d.setAttribute('aria-pressed', String(d === c)));
          items.forEach((a) => {
            const li = a.closest('li')!;
            const tier = li.closest<HTMLElement>('.db__earlier')?.dataset.tier;
            li.hidden =
              g === 'all' ? false : g === 'earlier' || g === 'academic' ? tier !== g : !!tier || li.dataset.group !== g;
          });
          main.querySelectorAll<HTMLElement>('.db__earlier').forEach((box) => {
            box.hidden = !box.querySelector('li:not([hidden])');
          });
          const firstShown = items.find((a) => !a.closest('li')!.hidden);
          if (firstShown) pick(firstShown);
        },
        { signal: ctrl.signal },
      ),
    );
    items.forEach((a) => {
      a.addEventListener('pointerenter', () => pick(a), { signal: ctrl.signal });
      a.addEventListener('focus', () => pick(a), { signal: ctrl.signal });
    });
    return () => ctrl.abort();
  },
});
