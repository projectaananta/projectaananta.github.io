/**
 * Rows that scroll sideways ([data-edge-fade]) fade out at an edge while more
 * items sit past it, so a cut-off chip reads as "swipe for more".
 */
function mark(el: HTMLElement) {
  const max = el.scrollWidth - el.clientWidth;
  el.toggleAttribute('data-more-start', max > 1 && el.scrollLeft > 1);
  el.toggleAttribute('data-more-end', max > 1 && el.scrollLeft < max - 1);
}

function all() {
  document.querySelectorAll<HTMLElement>('[data-edge-fade]').forEach(mark);
}

document.addEventListener(
  'scroll',
  (e) => {
    const t = e.target;
    if (t instanceof HTMLElement && t.hasAttribute('data-edge-fade')) mark(t);
  },
  { capture: true, passive: true },
);
window.addEventListener('resize', all, { passive: true });
document.addEventListener('astro:page-load', all);
document.addEventListener('interlude:idle', all);
document.fonts?.ready.then(all);
// Rows inside overlays (Drift) only get a size once opened.
document.addEventListener('click', () => requestAnimationFrame(all), { passive: true });
all();
