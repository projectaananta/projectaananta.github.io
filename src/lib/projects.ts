import { getCollection } from 'astro:content';

/** Every case study, in index order. */
export async function getProjects() {
  return (await getCollection('projects')).filter((p) => !p.data.hidden).sort((a, b) => a.data.order - b.data.order);
}

export const projectPath = (id: string) => `/work/${id}/`;

/** `01`, `02`… */
export const projectNumber = (order: number) => String(order).padStart(2, '0');

// The small copies of a cover that tools/covers.mjs makes (`npm run covers`),
// named after the cover's path: /work/a/b.webp → work__a__b.webp.
const smallName = (src: string) => `${src.replace(/^\//, '').replace(/\//g, '__').replace(/\.[^.]+$/, '')}.webp`;

/** 360px copy of a cover, for the work list's row thumbnails. */
export const thumbOf = (src: string) => `/thumbs/${smallName(src)}`;

/** 720px copy of a cover, for the Drift ring's tiles. */
export const coverOf = (src: string) => `/covers/${smallName(src)}`;
