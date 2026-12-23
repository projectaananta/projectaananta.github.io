// @ts-check
import { defineConfig, fontProviders } from 'astro/config';
import sitemap from '@astrojs/sitemap';

// Built on Interlude by Codrops (MIT): https://github.com/codrops/interlude
export default defineConfig({
  // S's own domain, set as the custom domain in the repo's Pages settings. github.io addresses redirect here.
  site: 'https://www.projectaananta.com/',
  prefetch: {
    prefetchAll: true,
    defaultStrategy: 'hover',
  },
  integrations: [sitemap()],
  // Fonts. Satveer's type is Horizon Bold (display) and Sahar (text). Until
  // licensed web files are in `src/fonts/`, free stand-ins hold their places:
  // Archivo Expanded for Horizon, Inter for Sahar. To switch, replace each `src` with
  // the licensed file, e.g. './src/fonts/horizon-bold.woff2', and the `name`.
  fonts: [
    {
      provider: fontProviders.local(),
      name: 'Archivo',
      cssVariable: '--font-display',
      fallbacks: ['sans-serif'],
      options: {
        variants: [
          {
            src: ['@fontsource-variable/archivo/files/archivo-latin-standard-normal.woff2'],
            weight: '100 900',
            stretch: '62% 125%',
            style: 'normal',
          },
        ],
      },
    },
    {
      provider: fontProviders.local(),
      name: 'Inter',
      cssVariable: '--font-sans',
      options: {
        variants: [
          {
            src: ['@fontsource-variable/inter/files/inter-latin-wght-normal.woff2'],
            weight: '100 900',
            style: 'normal',
          },
        ],
      },
    },
  ],
  build: { inlineStylesheets: 'always' },
  devToolbar: { enabled: false },
  vite: {
    build: { chunkSizeWarningLimit: 1000 },
    optimizeDeps: { include: ['three/webgpu', 'three/tsl'] },
  },
});
