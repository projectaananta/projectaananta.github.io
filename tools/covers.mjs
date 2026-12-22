/**
 * Makes the small copies of each case study's cover (its first image) that
 * the lists show, so they never download the full-size file:
 *
 *   public/thumbs/  360px wide, the work list's row thumbnails (phones)
 *   public/covers/  720px wide, the tiles of the Drift ring
 *
 * Names follow the cover's path: /work/aggudo/01_banner.webp becomes
 * work__aggudo__01_banner.webp (see thumbOf and coverOf in src/lib/projects.ts).
 * Files that already exist are kept; pass --force to make them again.
 *
 * Usage: npm run covers [-- --force]
 */
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

// Width in CSS pixels of each set, and the folder in public/ it goes to.
const SETS = [
  { dir: 'thumbs', width: 360 },
  { dir: 'covers', width: 720 },
];
// WebP quality (0–100): 78 keeps line art and gradients clean at a third of the size.
const QUALITY = 78;
// Pixel density SVG covers are drawn at before resizing, so they stay sharp.
const SVG_DENSITY = 300;

const force = process.argv.includes('--force');
const contentDir = path.resolve('src/content/projects');
const publicDir = path.resolve('public');

// The first `src:` under `images:` in a case study's front matter. The schema
// in src/content.config.ts puts the cover first; a plain read is enough here.
const coverOf = (md) => {
  const front = md.split(/^---$/m)[1] ?? '';
  const images = front.split(/^images:\s*$/m)[1];
  return images?.match(/src:\s*['"]?([^'",}\s]+)/)?.[1];
};
const nameOf = (src) =>
  `${src
    .replace(/^\//, '')
    .replace(/\//g, '__')
    .replace(/\.[^.]+$/, '')}.webp`;

let made = 0;
for (const file of fs.readdirSync(contentDir).filter((f) => f.endsWith('.md'))) {
  const src = coverOf(fs.readFileSync(path.join(contentDir, file), 'utf8'));
  if (!src || /\.(mp4|webm|mov)$/i.test(src)) {
    console.warn(`[covers] ${file}: no still cover found, skipped`);
    continue;
  }
  const input = path.join(publicDir, src);
  if (!fs.existsSync(input)) {
    console.warn(`[covers] ${file}: ${src} is missing, skipped`);
    continue;
  }
  for (const { dir, width } of SETS) {
    const out = path.join(publicDir, dir, nameOf(src));
    if (!force && fs.existsSync(out)) continue;
    fs.mkdirSync(path.dirname(out), { recursive: true });
    const opts = src.endsWith('.svg') ? { density: SVG_DENSITY } : {};
    // withoutEnlargement: a cover narrower than the set is kept at its own size.
    await sharp(input, opts)
      .resize({ width, withoutEnlargement: true })
      .webp({ quality: QUALITY })
      .toFile(out);
    console.log(`[covers] ${path.relative(publicDir, out)}`);
    made++;
  }
}
console.log(`[covers] ${made} made`);
