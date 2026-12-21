---
title: Living Tawarikh
order: 1.5
discipline: Web & Data Design
year: 2026
summary: A self-updating chronicle of Sikh history, from Guru Nanak in 1469 to this week, built from SikhRI, Baaz, Ramblings of a Sikh and Liv Forum.
role: Creator, research, design, code
ground: night
images:
  - { src: /work/living-tawarikh/00_cover.webp, alt: 'The Living Tawarikh timeline: an era rail on the left, the Birth of Guru Nanak Sahib entry with a Guler painting in the centre, and theme filters on the right', wide: true }
  - { src: /work/living-tawarikh/01_masthead.webp, alt: 'The Living Tawarikh masthead with tabs for Timeline, Codex, Index, Dossier and Latest above the memory stream', wide: true }
---

**[Open Living Tawarikh](https://projectaananta.github.io/living-tawarikh/)**

Sikh history is spread across hundreds of articles, digests and podcasts that rarely point to each other. Living Tawarikh pulls them into one chronicle you can search, and it keeps itself current.

## At a glance

- **Status:** live, updates daily
- **Scope:** 210 curated events across 7 eras, 51 figures, and every piece from SikhRI, Baaz, Ramblings of a Sikh and Liv Forum
- **Tools:** HTML, CSS, JavaScript, Python, GitHub Actions

## How it works

1. **A curated spine.** Every event carries a date, an era, a theme, a photo and links back to its sources.
2. **A codex of figures.** Gurus, martyrs, scholars and activists, each with a bio and the events they appear in.
3. **A daily pull.** A scheduled job reads each outlet's own archive or sitemap and adds new writing to the Latest feed. No API keys and no AI calls, so it costs nothing to run.
4. **Built light.** One static page and one data file, quick on a phone, with swipe between entries and hover previews on desktop.
