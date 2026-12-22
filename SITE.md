# Project Aananta site

Built on Interlude by Codrops (MIT, see LICENSE). Astro + GSAP, static, for GitHub Pages.

## Pages
- `/` home: Project Aananta hero with a cursor image trail, disciplines marquee, work index with a floating cover on hover.
- `/work/` index grid, `/work/<project>/` case studies (ink transition between them), `/about/`, 404.

## Your images
Images live in `public/work/<page>/`, with the same folder and file names as the Wix download.
On your Mac, from this folder:

    mkdir -p public/work && cp -R ~/Downloads/Project_Aananta/wix_assets/* public/work/

Until a file is there, the page shows a hatched placeholder with the file's name.

After adding a case study, or changing a cover (its first image), run `npm run covers`: it makes the
small copies the work list and Drift show (`public/thumbs/`, `public/covers/`). Pass `-- --force` to
remake ones that already exist.

## Your fonts
Stand-ins: Unbounded for Horizon Bold, Inter for Sahar. With licensed .woff2 files, put them in
`src/fonts/` and point the two `fonts` entries in `astro.config.mjs` at them.

## Text
Case studies are `src/content/projects/*.md`. Site name, tagline and contact are in `src/config/site.ts`.

## Run it
    npm ci
    npm run dev      # http://localhost:4321
    npm run build    # builds to dist/
