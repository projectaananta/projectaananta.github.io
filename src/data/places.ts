/**
 * What the World map shows. Each entry is a project, award or place, with
 * where it happened when that's known. Entries with no place (`at` missing)
 * show in the list under "No fixed place" and open in the side card.
 *
 * Kinds drive the marker and the filter: studio, work, award, project.
 */
export type Kind = 'studio' | 'work' | 'award' | 'project';

export interface Place {
  id: string;
  title: string;
  kind: Kind;
  year?: number;
  place: string;
  /** [latitude, longitude] */
  at?: [number, number];
  line: string;
  /** A line icon from src/data/icons.ts. */
  icon: string;
  /** A picture for the entry panel. */
  image?: string;
  /** What happened there, a short paragraph or two for the entry panel. */
  summary?: string[];
  href?: string;
}

export const kinds: Record<Kind, { label: string }> = {
  studio: { label: 'Studio' },
  work: { label: 'Client work' },
  award: { label: 'Awards' },
  project: { label: 'Personal projects' },
};

export const places: Place[] = [
  {
    id: 'studio',
    icon: 'infinity',
    title: 'Project Aananta studio',
    kind: 'studio',
    place: 'Edmonton, Alberta',
    at: [53.5461, -113.4938],
    line: 'Home base for the illustration, research and direction work.',
    href: '/about/',
    image: '/work/about/01_satveer_portrait.webp',
    summary: ["Project Aananta is run out of Edmonton. It is where the illustration, UX research and creative direction come together under one name.", "Most of the work on this map started here, from the Living Tawarikh timeline to the Nanak Nivaas rebuild."],
  },
  {
    id: 'rhealize',
    icon: 'scales',
    title: 'Rhealize',
    kind: 'work',
    year: 2022,
    place: 'Edmonton, Alberta',
    at: [53.5461, -113.4938],
    line: 'Strategy Consultant: research with marginalized job seekers, personas and a sign-up flow that asks less.',
    href: '/work/rhealize/',
    image: '/work/rhealize/signup_medfi_bare.webp',
    summary: ["Three cross-functional research projects and 30+ structured interviews and surveys with job seekers, from October 2022 to March 2024.", "The work became personas, an accessibility standard, an MLP sitemap and a sign-up flow built to convert without leaving anyone out."],
  },
  {
    id: 'art-of-storms',
    icon: 'bolt',
    title: 'Art of Storms',
    kind: 'project',
    year: 2025,
    place: 'Edmonton, Alberta',
    at: [53.5461, -113.4938],
    line: 'Illustrations of natural power and movement, with Chris Munoz.',
    href: '/work/art-of-storms/',
    image: '/work/art-of-storms/01_chris_splitscreen.webp',
    summary: ["An illustration collection on natural power and movement, made with Chris Munoz, a collaborator of more than a decade.", "Built across Maya, Blender and traditional illustration."],
  },
  {
    id: 'start-alberta',
    icon: 'trophy',
    title: 'Digital Talent Champion',
    kind: 'award',
    year: 2022,
    place: 'Calgary, Alberta',
    at: [51.0447, -114.0719],
    line: 'Start Alberta, for inclusive design and usability testing with IncluCity Calgary.',
    href: 'https://startalberta.ca/2022-digital-talent-champion/',
    image: '/work/home/01_awards_portrait.webp',
    summary: ["Named Start Alberta's 2022 Digital Talent Champion.", "The recognition was for inclusive design and usability testing with IncluCity Calgary."],
  },
  {
    id: 'caltrans',
    icon: 'road',
    title: 'Cal-Trans',
    kind: 'work',
    year: 2023,
    place: 'San Bernardino, California',
    at: [34.1083, -117.2898],
    line: 'A UX audit of the employee resource portal at the California Department of Transportation.',
    href: '/work/caltrans/',
    image: '/work/caltrans/01_caltrans_header.webp',
    summary: ["Led the UX research and service design for an audit of the employee resource portal at the California Department of Transportation.", "The audit traced where state employees lose their way to critical information, and gave a service-level view of where to act first."],
  },
  {
    id: 'swea',
    icon: 'trophy',
    title: 'SWEA scholarship',
    kind: 'award',
    year: 2018,
    place: 'Toronto, Ontario',
    at: [43.6577, -79.3788],
    line: "A Swedish Women's Educational Association scholarship for study in Sweden, awarded in Toronto.",
    href: 'https://www.printaction.com/ryerson-gcm-holds-2018-awards-night-5356/',
    summary: ["A Swedish Women's Educational Association International scholarship for study in Sweden, awarded at Ryerson Graphic Communications Management in 2018."],
  },
  {
    id: 'pac-3d-printing',
    icon: 'cube',
    title: 'PAC Award of Excellence, 3D Printing',
    kind: 'award',
    year: 2018,
    place: 'Toronto, Ontario',
    at: [43.6577, -79.3788],
    line: 'Top student in GCM 750, 3D Printing, at Ryerson Graphic Communications Management.',
    href: 'https://www.printaction.com/ryerson-gcm-holds-2018-awards-night-5356/',
    summary: ["A PAC Award of Excellence for GCM 750, 3D Printing, awarded at Ryerson Graphic Communications Management in 2018."],
  },
  {
    id: 'panta-rhei',
    icon: 'book',
    title: 'Panta Rhei',
    kind: 'project',
    year: 2019,
    place: 'Linköping, Sweden',
    at: [58.4108, 15.6214],
    line: 'A printed travel magazine, produced and bound at Linköping University.',
    href: '/work/panta-rhei/',
    image: '/work/panta-rhei/hd/01_cover.webp',
    summary: ["A travel magazine for crossing Europe's west coast on a budget, made on exchange at Linköping University (LiU).", "I was on the production team: flat plan, InDesign templates, grid, cover and spine. We printed and bound 10 copies at LTAB in Linköping."],
  },
  {
    id: 'godmen',
    icon: 'book',
    title: 'Godmen: The Fake Sages of India',
    kind: 'project',
    year: 2019,
    place: 'Linköping, Sweden',
    at: [58.4108, 15.6214],
    line: 'An investigative interactive magazine that introduced a Swedish audience to India\'s godmen.',
    href: '/work/godmen/',
    image: '/work/godmen/00_cover.webp',
    summary: ["Assigned to investigate a topic at Linköping University, I chose India's self-styled godmen, a story most people in Sweden had never heard of.", "It earned a high mark for bringing an unfamiliar subject to a new audience, with my professor's support from the start."],
  },
  {
    id: 'lahore',
    icon: 'fort',
    title: 'Lahore, 1835',
    kind: 'project',
    place: 'Lahore, Punjab',
    at: [31.5204, 74.3587],
    year: 2026,
    line: 'A playable recreation of the walled city as it stood in 1835.',
    href: '/work/lahore-1835/',
    image: '/work/lahore/00_bazaar_street.webp',
    summary: ["A recreation of Lahore as it stood in 1835, at the height of Maharaja Ranjit Singh's reign, built as a game level.", "The Wazir Khan district is blocked out first, from a 19th-century model of the city."],
  },
  {
    id: 'blueprint-for-justice',
    icon: 'scales',
    title: 'Blueprint for Justice',
    kind: 'work',
    year: 2022,
    place: 'Los Angeles, California',
    at: [34.0522, -118.2437],
    line: 'A service design pathway for people who have experienced police violence.',
    href: '/work/blueprint-for-justice/',
    image: '/work/blueprint-for-justice/01_main.webp',
    summary: ["A service design pathway for people who have experienced police violence to heal and seek justice.", "Built around dignity, accessibility and meaningful action, it shows how design can open routes to systemic change."],
  },
  {
    id: 'nanak-nivaas',
    icon: 'book',
    title: 'Nanak Nivaas',
    kind: 'work',
    year: 2026,
    place: 'Melbourne, Australia',
    at: [-37.8136, 144.9631],
    line: 'A full rebuild of the Gurmat learning platform, a branding guide, and an LMS on the way.',
    href: '/work/nanak-nivaas/',
    image: '/work/nanak-nivaas/01_banner.webp',
    summary: ["Led the 2026 rebuild of the Nanak Nivaas Gurmat learning platform: a hand-built site on AWS, a homepage cut from 1,795 lines to 721, and donations on Stripe. It launched in September 2026.", "From the finished site came a branding guide, and the team is now exploring the right LMS for when enrolment reopens in 2027."],
  },
  {
    id: 'cybera',
    icon: 'code',
    title: 'Cybera Hackathon',
    kind: 'award',
    year: 2021,
    place: 'Calgary, Alberta',
    at: [51.0447, -114.0719],
    line: 'Winner, rural connectivity.',
    href: '/work/alberta-connectivity/',
    image: '/work/alberta-connectivity/02_map.webp',
    summary: ["Won the Cybera industry hackathon on rural connectivity.", "The challenge was closing the digital divide for rural communities."],
  },
  {
    id: 'rolling-stone',
    icon: 'record',
    title: 'Featured in Rolling Stone',
    kind: 'award',
    year: 2023,
    place: 'Delhi, India',
    at: [28.6139, 77.209],
    line: 'Release the Arrow, my logo for "RTA", in Rolling Stone India\'s Daily Music List.',
    href: '/work/release-the-arrow/',
    image: '/work/release-the-arrow/00_cover.webp',
    summary: ["Release the Arrow is the logo mark I designed for a Punjabi hip-hop artist, built from the Mahabharata's archer and the language of anime.", "The track it launched with, \"RTA\", was picked for Rolling Stone India's Daily Music List on August 29, 2023, with the mark on the release artwork."],
  },
  {
    id: 'uzma',
    icon: 'camera',
    title: 'Uzma',
    kind: 'work',
    year: 2019,
    place: 'Toronto, Ontario',
    at: [43.6577, -79.3788],
    line: 'Early portfolio photography of model Uzma.',
    href: '/work/uzma/',
    image: '/work/uzma/01_uzma_main.webp',
    summary: ["Early portfolio photography with Uzma, who later appeared in Kardinal Offishall's videos.", "A study in form, light and the presence that carries from camera to screen."],
  },
];

/** The map's projection, matching `public/world/land.svg`. */
export const MAP = { W: 2000, H: 788.89, N: 84, S: -58 };

export const toMap = ([lat, lon]: [number, number]) => ({
  x: ((lon + 180) / 360) * 100,
  y: ((MAP.N - lat) / (MAP.N - MAP.S)) * 100,
});
