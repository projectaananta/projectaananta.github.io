/**
 * After `astro build`: when PUBLIC_MEDIA_URL is set (the Cloudflare R2 bucket's
 * public address, like https://media.projectaananta.com), point every image and
 * video under /work/ at the bucket and drop those files from dist, so GitHub
 * Pages serves only the code. Without the variable, nothing changes and the
 * site uses the local copies in public/work (handy for `npm run dev`).
 */
import fs from 'node:fs';
import path from 'node:path';

const base = (process.env.PUBLIC_MEDIA_URL || '').replace(/\/+$/, '');
const dist = path.resolve('dist');
if (!base) {
  console.log('[media] PUBLIC_MEDIA_URL not set: keeping media in dist/work');
  process.exit(0);
}
if (!/^https:\/\/[a-z0-9.-]+$/i.test(base)) {
  console.error('[media] PUBLIC_MEDIA_URL must be https://host with no path');
  process.exit(1);
}

const walk = (dir) =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? walk(p) : [p];
  });

// Rewrite "/work/…media" in HTML, CSS and JS (src, poster, srcset, url(), JSON).
const MEDIA = /(["'(\s,])\/work\/([^"')\s,]+\.(?:jpe?g|png|webp|avif|gif|mp4|webm|svg))/gi;
let changed = 0;
for (const file of walk(dist)) {
  if (!/\.(html|css|js)$/.test(file)) continue;
  const before = fs.readFileSync(file, 'utf8');
  const after = before.replace(MEDIA, (_, pre, rest) => `${pre}${base}/work/${rest}`);
  if (after !== before) {
    fs.writeFileSync(file, after);
    changed++;
  }
}

// Remove the media files themselves; the case study pages under dist/work stay.
let removed = 0;
for (const file of walk(path.join(dist, 'work'))) {
  if (!file.endsWith('.html')) {
    fs.rmSync(file);
    removed++;
  }
}
console.log(`[media] ${changed} files point at ${base}; ${removed} media files left out of dist`);
