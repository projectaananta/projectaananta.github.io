/** The work archive: hover or focus an entry to show it in the panel. */
import { onPage } from '../../lib/interlude';

const FILTER_KEY = 'aananta-work-filter';
const RETURN_KEY = 'aananta-work-return';

// The spot on the list is kept only while the visit goes Work, case study, Work.
document.addEventListener('astro:after-swap', () => {
  const path = location.pathname.replace(/\/+$/, '');
  if (path !== '/work' && !path.startsWith('/work/')) {
    try {
      sessionStorage.removeItem(RETURN_KEY);
    } catch {}
  }
});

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
    const apply = (g: string) => {
      if (!chips.some((c) => c.dataset.dbFilter === g)) g = 'featured';
      chips.forEach((d) => d.setAttribute('aria-pressed', String(d.dataset.dbFilter === g)));
      items.forEach((a) => {
        const li = a.closest('li')!;
        const tier = li.closest<HTMLElement>('.db__earlier')?.dataset.tier;
        li.hidden =
          g === 'all'
            ? false
            : g === 'featured'
              ? !!tier || !li.hasAttribute('data-featured')
              : g === 'earlier' || g === 'academic'
                ? tier !== g
                : !!tier || li.dataset.group !== g;
      });
      main.querySelectorAll<HTMLElement>('.db__earlier').forEach((box) => {
        box.hidden = !box.querySelector('li:not([hidden])');
      });
      const firstShown = items.find((a) => !a.closest('li')!.hidden);
      if (firstShown) pick(firstShown);
      try {
        sessionStorage.setItem(FILTER_KEY, g);
      } catch {}
    };
    chips.forEach((c) => c.addEventListener('click', () => apply(c.dataset.dbFilter!), { signal: ctrl.signal }));

    let saved: string | null = null;
    try {
      saved = sessionStorage.getItem(FILTER_KEY);
    } catch {}
    apply(saved ?? 'featured');

    // Back from a case study: return to the same spot on the list.
    let y: string | null = null;
    try {
      y = sessionStorage.getItem(RETURN_KEY);
      sessionStorage.removeItem(RETURN_KEY);
    } catch {}
    if (y !== null) {
      const top = Number(y);
      window.scrollTo(0, top);
      // Again once the page is shown, after the router and smooth scroll settle.
      document.addEventListener(
        'interlude:idle',
        () => requestAnimationFrame(() => window.scrollTo(0, top)),
        { once: true, signal: ctrl.signal },
      );
    }
    items.forEach((a) =>
      a.addEventListener(
        'click',
        () => {
          try {
            sessionStorage.setItem(RETURN_KEY, String(window.scrollY));
          } catch {}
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
