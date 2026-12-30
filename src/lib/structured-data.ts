/**
 * Structured data (JSON-LD) for search engines, built from `src/config/site.ts`.
 * Pass it to the layout: `<BaseLayout schema={homeSchema}>`. Check a page with
 * Google's Rich Results Test after changing it.
 *
 * The one `Person` ties the name to the profiles that are his, so a search
 * engine can tell this Satveer Singh from the others.
 */
import type { CollectionEntry } from 'astro:content';
import { site } from '../config/site';

const abs = (path: string) => new URL(path, import.meta.env.SITE).href;
const personId = abs('/about/#person');
const siteId = abs('/#website');

const person = {
  '@type': 'Person',
  '@id': personId,
  name: site.person,
  url: abs('/about/'),
  image: abs('/og/about.jpg'),
  jobTitle: ['UX Researcher', 'Creative Director', 'Artist'],
  worksFor: { '@type': 'Organization', name: site.name, url: abs('/') },
  address: { '@type': 'PostalAddress', addressLocality: 'Edmonton', addressRegion: 'AB', addressCountry: 'CA' },
  alumniOf: [
    { '@type': 'CollegeOrUniversity', name: 'Ryerson University' },
    { '@type': 'CollegeOrUniversity', name: 'Linköping University' },
  ],
  knowsAbout: ['UX research', 'Service design', 'Brand identity', 'Illustration', 'Concept art', 'Sikh history'],
  sameAs: [site.linkedin, site.contact.instagram.href],
};

/** Home: the site's name in search results, and whose it is. */
export const homeSchema = {
  '@context': 'https://schema.org',
  '@graph': [
    {
      '@type': 'WebSite',
      '@id': siteId,
      name: site.name,
      description: site.description,
      url: abs('/'),
      inLanguage: 'en',
      author: { '@id': personId },
    },
    person,
  ],
};

/** About: a profile page about one person. */
export const profileSchema = {
  '@context': 'https://schema.org',
  '@type': 'ProfilePage',
  url: abs('/about/'),
  isPartOf: { '@id': siteId },
  mainEntity: person,
};

/** A summary cut at a sentence end, near the length search results show. */
export function searchDescription(text: string, max = 165) {
  const plain = text.replace(/\*\*/g, '');
  if (plain.length <= max) return plain;
  const end = plain.slice(0, max).lastIndexOf('. ');
  if (end > 100) return plain.slice(0, end + 1);
  return `${plain.slice(0, plain.lastIndexOf(' ', max - 1)).replace(/[,;:]$/, '')}…`;
}

/** A case study, and the trail back to the home page. */
export function projectSchema({ id, data }: CollectionEntry<'projects'>) {
  const url = abs(`/work/${id}/`);
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'CreativeWork',
        name: data.title,
        headline: data.title,
        description: data.summary,
        genre: data.discipline,
        dateCreated: String(data.year),
        image: abs(`/og/${id}.jpg`),
        url,
        inLanguage: 'en',
        isPartOf: { '@id': siteId },
        ...(id === 'nanak-nivaas' && {
          about: {
            '@type': 'EducationalOrganization',
            '@id': 'https://nanaknivaas.com/#organization',
            name: 'Nanak Nivaas',
            url: 'https://nanaknivaas.com/',
          },
        }),
        [data.collaborators ? 'contributor' : 'creator']: { '@type': 'Person', '@id': personId, name: site.person, url: abs('/about/') },
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Home', item: abs('/') },
          { '@type': 'ListItem', position: 2, name: 'Work', item: abs('/work/') },
          { '@type': 'ListItem', position: 3, name: data.title, item: url },
        ],
      },
    ],
  };
}
