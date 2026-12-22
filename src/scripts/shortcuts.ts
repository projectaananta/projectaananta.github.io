/**
 * The site's single-key shortcuts (Q and E for the tabs, F for the gallery's
 * viewer, + − 0 on the World map) can be turned off with the switch in the
 * footer, as WCAG 2.1.4 asks: a stray letter from speech input or a keyboard
 * mistake shouldn't change pages. The choice is kept in localStorage.
 *
 * Escape and the arrow keys aren't covered: they aren't character keys.
 */
const KEY = 'aananta:shortcuts';

/** On unless the visitor turned them off. */
export function shortcutsOn(): boolean {
  try {
    return localStorage.getItem(KEY) !== 'off';
  } catch {
    return true;
  }
}

export function setShortcuts(on: boolean) {
  try {
    if (on) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, 'off');
  } catch {}
}

/** Something on top has the keyboard: the title screen, Focus, Drift, the game, or a modal <dialog>. */
export function overlayOpen(): boolean {
  const d = document.documentElement.dataset;
  return (
    d.boot === 'on' ||
    d.game === 'on' ||
    d.drift === 'on' ||
    d.float === 'on' ||
    !!document.querySelector('dialog[open]')
  );
}

/**
 * Whether a single-key shortcut may run for this key press: no modifier, not
 * typing in a field, nothing on top, shortcuts on. `owner` is the component
 * the key belongs to (the map, the gallery): with focus inside it, the key
 * works even with shortcuts off, since WCAG 2.1.4 allows keys that act only
 * on the focused component.
 */
export function shortcutAllowed(e: KeyboardEvent, owner?: Element | null): boolean {
  if (e.metaKey || e.ctrlKey || e.altKey) return false;
  const t = e.target instanceof Element ? e.target : null;
  if (t?.closest('input, textarea, select, [contenteditable]')) return false;
  if (owner && t && owner.contains(t)) return true;
  return shortcutsOn() && !overlayOpen();
}
