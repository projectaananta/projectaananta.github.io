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
    /** Set aside: kept in the repo, left off the site. */
    hidden: z.boolean().optional(),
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
    /** Optional: 'immersive' swaps the Records grid for the full-screen gallery. */
    gallery: z.enum(['immersive']).optional(),
    images: z.array(z.object({ src: z.string(), alt: z.string(), title: z.string().optional(), kicker: z.string().optional(), caption: z.string().optional(), wide: z.boolean().optional(), poster: z.string().optional(), width: z.number().optional(), height: z.number().optional() })),
    /** main: the headline list. academic: school projects. earlier: the smaller Earlier work list. */
    tier: z.enum(['main', 'academic', 'earlier']).default('main'),
    /**
     * Optional: the case study as full-screen chapters with a progress rail.
     * Text takes **bold** and [links](https://…). A figure's marks are numbered
     * pins at x/y per cent of the image, explained in the list under it.
     */
    chapters: z
      .array(
        z.object({
          id: z.string(),
          label: z.string(),
          title: z.string(),
          layout: z.enum(['split', 'gallery', 'text']).default('split'),
          text: z.array(z.string()).default([]),
          points: z.array(z.object({ k: z.string(), v: z.string() })).optional(),
          list: z.array(z.string()).optional(),
          figures: z
            .array(
              z.object({
                src: z.string(),
                alt: z.string(),
                note: z.string().optional(),
                marks: z.array(z.object({ x: z.number(), y: z.number(), text: z.string() })).optional(),
              }),
            )
            .default([]),
          links: z.array(z.object({ label: z.string(), href: z.string(), note: z.string().optional() })).optional(),
          small: z.string().optional(),
          /** Optional: a custom drawn visual in place of figures (see RhealizeViz). */
          viz: z.string().optional(),
        }),
      )
      .optional(),
    /** Old Wix address, kept for redirects. */
    wixPath: z.string().optional(),
  }),
});

export const collections = { projects };
