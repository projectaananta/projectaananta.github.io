/**
 * Rows that scroll sideways ([data-edge-fade]) fade out at an edge while more
 * items sit past it, so a cut-off chip reads as "swipe for more".
 */
function mark(el: HTMLElement) {
  const max = el.scrollWidth - el.clientWidth;
  el.toggleAttribute('data-more-start', max > 1 && el.scrollLeft > 1);
  el.toggleAttribute('data-more-end', max > 1 && el.scrollLeft < max - 1);
}

// Measured whenever a row changes size, including when a hidden page or
// overlay is first shown and the row goes from no size to its real one.
const sizes = new ResizeObserver((entries) =>
  entries.forEach((e) => {
    const row = (e.target as HTMLElement).closest<HTMLElement>('[data-edge-fade]');
    if (row) mark(row);
  }),
);

function all() {
  document.querySelectorAll<HTMLElement>('[data-edge-fade]').forEach((el) => {
    // The row and each item in it: an item grows when its font arrives.
    sizes.observe(el);
    for (const c of el.children) sizes.observe(c);
    mark(el);
  });
}

document.addEventListener(
  'scroll',
  (e) => {
    const t = e.target;
    if (t instanceof HTMLElement && t.hasAttribute('data-edge-fade')) mark(t);
  },
  { capture: true, passive: true },
);
document.addEventListener('astro:page-load', all);
document.addEventListener('interlude:idle', all);
document.fonts?.addEventListener('loadingdone', all);
document.fonts?.ready.then(all);
window.addEventListener('load', all);
all();
