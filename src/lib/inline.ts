/** A line of chapter text to HTML: escapes it, then **bold** and [label](https://…). */
const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function inline(text: string) {
  return esc(text)
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+|\/[^)\s]*)\)/g, (_, label, href) => {
      const out = /^https?:/.test(href);
      return `<a href="${href}"${out ? ' target="_blank" rel="noopener"' : ''}>${label}${out ? ' ↗' : ''}</a>`;
    });
}
