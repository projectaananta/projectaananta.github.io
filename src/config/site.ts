/**
 * The site's details, in one place.
 */
export const site = {
  name: 'Project Aananta',
  person: 'Satveer Singh',
  tagline: 'Systems that scale. Stories that matter.',
  description:
    'Portfolio of Satveer Singh: hand illustration, digital art, service design and Sikh storytelling, under Project Aananta.',
  author: { name: 'Satveer Singh', href: 'https://www.instagram.com/projectaananta/', x: '' },
  /** Shown when a page without its own image is shared (1200×630 or larger), from `public/`. */
  image: {
    src: '/work/home/04_social_share.jpg',
    alt: 'Project Aananta, portfolio of Satveer Singh.',
  },
  nav: [
    { label: 'World', href: '/world/' },
    { label: 'Work', href: '/work/' },
    { label: 'About', href: '/about/' },
  ],
  /** Credits shown in the footer. Fill music in once the track and its credit line are in. */
  credits: {
    music: { label: 'Nyoko, Flowing Into The Darkness (YouTube Free license). Music powered by BreakingCopyright' } as null | { label: string; href?: string },
    sounds: 'Menu sounds made in code for this site',
  },
  contact: {
    email: 'projectaananta@gmail.com',
    instagram: { label: '@projectaananta', href: 'https://www.instagram.com/projectaananta/' },
    booking: { label: 'Book a call', href: 'https://calendly.com/satveer-singh' },
  },
};
