/**
 * Keeps keyboard and screen-reader focus inside a full-screen overlay (the
 * boot title screen, Focus, Drift), the way a native modal <dialog> does:
 * every other child of <body> is made `inert` until the overlay closes, so Tab
 * can't reach links hidden behind it.
 *
 * `holdFocus(overlay)` returns the function that gives the page back. Only
 * what this call made inert is released, so it never undoes the transition
 * controller's own lock, or the hold of the overlay this one was opened from.
 */
export function holdFocus(overlay: HTMLElement): () => void {
  const made: Element[] = [];
  // Opened from another overlay (Focus or Drift from the title screen): that
  // one made this overlay inert, so lift it while this one is open.
  const lifted: Element[] = [];
  for (let el: Element | null = overlay; el && el !== document.body; el = el.parentElement) {
    if (el.hasAttribute('inert')) {
      el.removeAttribute('inert');
      lifted.push(el);
    }
  }
  for (const el of document.body.children) {
    if (el === overlay || el.contains(overlay) || el.hasAttribute('inert')) continue;
    // Scripts and templates hold nothing to focus; leave them as they are.
    if (el instanceof HTMLScriptElement || el instanceof HTMLTemplateElement) continue;
    el.setAttribute('inert', '');
    made.push(el);
  }
  return () => {
    for (const el of made) el.removeAttribute('inert');
    for (const el of lifted) el.setAttribute('inert', '');
    made.length = 0;
    lifted.length = 0;
  };
}
