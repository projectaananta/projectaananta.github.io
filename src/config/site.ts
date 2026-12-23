/**
 * The site's details, in one place.
 */
export const site = {
  name: 'Project Aananta',
  person: 'Satveer Singh',
  tagline: 'Systems that scale. Stories that matter.',
  /** The home page's title in search results and browser tabs. Under 60 characters. */
  searchTitle: 'Project Aananta · Satveer Singh, UX Researcher & Artist',
  description:
    'Satveer Singh is an Edmonton UX researcher, artist and creative director. Case studies in UX, service design, illustration, 3D and Sikh storytelling.',
  author: { name: 'Satveer Singh', href: 'https://www.instagram.com/projectaananta/', x: '' },
  /** Shown when a page without its own image is shared (1200×630 or larger), from `public/`. */
  image: {
    src: '/og/home.jpg',
    alt: 'Project Aananta, portfolio of Satveer Singh.',
  },
  /**
   * Share images for the other pages, by path. Each case study uses
   * `/og/<slug>.jpg` (see `src/pages/work/[slug].astro`). All 1200×630 JPEGs.
   */
  pageImages: {
    '/work/': {
      src: '/og/work.jpg',
      alt: 'The Project Aananta work archive: a grid of case study covers.',
    },
    '/about/': { src: '/og/about.jpg', alt: 'Portrait of Satveer Singh.' },
    '/world/': {
      src: '/og/world.jpg',
      alt: 'World map with the places where the work happened marked in red.',
    },
    '/play/': { src: '/og/play.jpg', alt: 'Two Blades: an Akali warrior with talwar and dhaal.' },
  } as Record<string, { src: string; alt: string }>,
  nav: [
    { label: 'World', href: '/world/' },
    { label: 'Work', href: '/work/' },
    { label: 'About', href: '/about/' },
  ],
  /** Credits shown in the footer. Fill music in once the track and its credit line are in. */
  credits: {
    music: {
      label:
        'Nyoko, Flowing Into The Darkness (YouTube Free license). Music powered by BreakingCopyright',
    } as null | { label: string; href?: string },
    sounds: 'Menu sounds made in code for this site',
  },
  linkedin: 'https://www.linkedin.com/in/satveerxsingh/',
  contact: {
    email: 'projectaananta@gmail.com',
    instagram: { label: '@projectaananta', href: 'https://www.instagram.com/projectaananta/' },
    booking: { label: 'Book a call', href: 'https://calendly.com/satveer-singh' },
  },
};
