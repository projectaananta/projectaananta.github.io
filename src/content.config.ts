import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';

/**
 * One Markdown file per case study in `src/content/projects/`. Images live in
 * `public/work/<slug>/`, named as in the Wix download, so that folder can be
 * copied in as it is.
 */
const projects = defineCollection({
  loader: glob({ pattern: '**/*.md', base: './src/content/projects' }),
  schema: z.object({
    title: z.string(),
    /** Position in the index, from 1. */
    order: z.number(),
    discipline: z.string(),
    year: z.number(),
    /** One line for the index and for sharing. */
    summary: z.string(),
    /** Your role, in a few words. */
    role: z.string().optional(),
    collaborators: z.string().optional(),
    /** The page's colours: night (dark) or cream. */
    ground: z.enum(['night', 'cream']).default('night'),
    /** Paths under `public/`, the first is the cover. */
    images: z.array(z.object({ src: z.string(), alt: z.string(), wide: z.boolean().optional(), poster: z.string().optional(), width: z.number().optional(), height: z.number().optional() })),
    /** main: the headline list. earlier: the smaller Earlier work list. */
    tier: z.enum(['main', 'earlier']).default('main'),
    /** Old Wix address, kept for redirects. */
    wixPath: z.string().optional(),
  }),
});

export const collections = { projects };
