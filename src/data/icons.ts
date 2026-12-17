/**
 * Line icons, drawn on a 24 by 24 grid with a 1.6 stroke in currentColor.
 * Each project and record on the site picks one by name.
 */
export const ICONS: Record<string, string> = {
  infinity:
    '<path d="M12 12c-2-2.6-3.6-4-5.6-4a4 4 0 0 0 0 8c2 0 3.6-1.4 5.6-4Zm0 0c2 2.6 3.6 4 5.6 4a4 4 0 0 0 0-8c-2 0-3.6 1.4-5.6 4Z"/>',
  brush:
    '<path d="M20 3.5 10.5 13"/><path d="m13.2 10.3-2.7-2.7"/><path d="M9.6 13.4c-2.2-.4-4 1.2-4.2 3.4-.1 1.4-.8 2.5-2 3.2 3.4 1 7.5-.2 7.9-3.6"/>',
  bolt: '<path d="M13 2.5 4.5 13.5H11l-1 8 8.5-11H12l1-8Z"/>',
  trophy:
    '<path d="M7.5 4h9v5a4.5 4.5 0 0 1-9 0V4Z"/><path d="M7.5 6H4.5v1.5a3 3 0 0 0 3 3M16.5 6h3v1.5a3 3 0 0 1-3 3"/><path d="M12 13.5V17M8.5 20.5h7M9.5 20.5 10 17h4l.5 3.5"/>',
  road: '<path d="M8 3 4 21M16 3l4 18"/><path d="M12 4v2.5M12 10v2.5M12 16v2.5"/>',
  scales:
    '<path d="M12 3.5v17M7.5 20.5h9M5 7h14"/><path d="M5 7 2.5 13a2.5 2.5 0 0 0 5 0L5 7ZM19 7l-2.5 6a2.5 2.5 0 0 0 5 0L19 7Z"/>',
  book: '<path d="M12 6.5C10 5 7 4.5 3.5 5v13c3.5-.5 6.5 0 8.5 1.5 2-1.5 5-2 8.5-1.5V5C17 4.5 14 5 12 6.5Z"/><path d="M12 6.5v13"/>',
  camera:
    '<path d="M3.5 8h3.2L8.5 5.5h7L17.3 8h3.2v11h-17V8Z"/><circle cx="12" cy="13.2" r="3.4"/>',
  cube: '<path d="m12 3 8 4.5v9L12 21l-8-4.5v-9L12 3Z"/><path d="m4 7.5 8 4.5 8-4.5M12 12v9"/>',
  fort: '<path d="M4 20.5V10h3V8h2v2h6V8h2v2h3v10.5H4Z"/><path d="M10 20.5V16a2 2 0 0 1 4 0v4.5M12 3v5M12 3h3v2h-3"/>',
  code: '<path d="m8.5 7-5 5 5 5M15.5 7l5 5-5 5M13.5 5l-3 14"/>',
  record:
    '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="2.5"/><path d="M12 6.5a5.5 5.5 0 0 0-5.5 5.5"/>',
};

export function iconSvg(name: string, size = 20) {
  const body = ICONS[name] ?? ICONS.infinity;
  return `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
}
