import { getCollection } from 'astro:content';

/** Every case study, in index order. */
export async function getProjects() {
  return (await getCollection('projects')).filter((p) => !p.data.hidden).sort((a, b) => a.data.order - b.data.order);
}

export const projectPath = (id: string) => `/work/${id}/`;

/** `01`, `02`… */
export const projectNumber = (order: number) => String(order).padStart(2, '0');
