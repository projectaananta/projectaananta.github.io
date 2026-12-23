---
title: Living Tawarikh
order: 1.5
discipline: Web & Data Design
year: 2026
summary: Sikh history is scattered across thousands of articles that never point to each other. Living Tawarikh puts 253 events and 71 people on one timeline, links each to its sources, and reads five Sikh outlets every morning so it keeps growing.
role: Creator, research, design, code
ground: night
images:
  - { src: /work/living-tawarikh/v2_cover.webp, alt: 'Living Tawarikh open on the Sikh Empire: seven sequences along the top, a list of memories, a double helix and the opening card', wide: true }
chapters:
  - id: problem
    label: Problem
    title: The history exists. Finding your way through it is the hard part.
    layout: split
    text:
      - 'Baaz, SikhRI, Ramblings of a Sikh, Liv Forum and the Sikh Disinformation Lab have published close to 2,800 pieces between them. Each one covers its own corner, and none of them can show you what came before, what followed, or who else wrote about it.'
      - 'Tawarikh is the Panjabi and Persian word for history, the title old chronicles carried. I wanted one that stays open: **a single line from Guru Nanak Sahib in 1469 to this week, with the community''s own writing attached to it.**'
    points:
      - { k: Scope, v: '253 memories in 7 sequences, 71 people in the Codex' }
      - { k: Evidence, v: '496 source links and 394 related articles' }
      - { k: Upkeep, v: 'Updates itself daily, with no server to pay for' }
    links:
      - { label: Open Living Tawarikh, href: 'https://projectaananta.github.io/living-tawarikh/', note: 'Works best on a phone with your thumb' }
    figures:
      - src: /work/living-tawarikh/v2_cover.webp
        alt: 'Living Tawarikh open on the Sikh Empire'
        note: 'The Sikh Empire, third of seven sequences.'
  - id: research
    label: Research
    title: Every entry has to show its work
    layout: split
    text:
      - 'Nothing goes on the timeline without a source behind it. Each memory has a date, a place, a short account in plain language, a picture and links to where it comes from: the outlets themselves, news reports, scholarship and reference works.'
      - 'Then I tied people to events. 169 memories name at least one figure, so a reader can go from Harimandar Sahib being gilded to Maharaja Ranjit Singh, then to everything else he appears in.'
    list:
      - '**A picture for all 253.** Paintings, photographs and archive images, credited where they sit. The 1872 Namdhari executions at Malerkotla use Vasily Vereshchagin''s painting of the scene.'
      - '**Opponents belong in the record.** The Codex marks each figure as Guru, Sikh, Contemporary or Opponent, so Ahmad Shah Abdali and Hugh Gough are there too.'
      - '**Readers choose the voices.** The Sources panel switches any outlet off, and the timeline redraws around the ones left on.'
    figures:
      - src: /work/living-tawarikh/v2_memory.webp
        alt: 'A single memory open on the timeline, with its picture, account, people and related writing'
        note: 'One memory: picture, account, the people in it, then related writing and sources.'
  - id: design
    label: Design
    title: Borrowed from game menus, on purpose
    layout: split
    text:
      - 'Most timelines are a scrollbar with dates on it. Assassin''s Creed solved a harder version of this years ago: the Animus lets you move through centuries by sequence and memory, and you always know where you are. I took that structure and built it around a double helix.'
      - 'I built three layouts on the real data and compared them side by side. A fullscreen helix looked striking and explained nothing. A vertical corridor was easy to scroll and hard to scan. **The third, a list beside the helix beside the story, won** because you can see the whole sequence and read one memory at the same time.'
    points:
      - { k: Helix, v: 'Seven coils, one per sequence. Pick one and it unwinds while the last one winds shut. Every diamond is a memory.' }
      - { k: Search, v: 'Forgives spelling. "ranjeet lahor" still finds Ranjit Singh taking Lahore.' }
      - { k: Next, v: 'The next memory is always named at the foot of the screen, so there is always somewhere to go.' }
    figures:
      - src: /work/living-tawarikh/v2_codex.webp
        alt: 'The Codex drawer showing portraits of figures, colour coded by group'
        note: 'The Codex. Gold for Gurus, blue for Sikhs, teal for contemporary figures, coral for opponents.'
  - id: phone
    label: Phone
    title: On a phone it plays like a deck of cards
    layout: split
    text:
      - 'Shrinking the desktop layout made a bad phone site, so the phone got its own. Each memory is a full card. Swipe sideways to move through time and scroll down to read, with the next card always showing at the edge.'
      - 'The controls sit at the bottom where a thumb reaches, as they do in a mobile game. The helix becomes a thin strip that turns as you swipe and shows how far through the sequence you are. Lists and the Codex rise from the bottom and close with a pull.'
    points:
      - { k: Motion, v: 'The swipe is the browser''s own scrolling, so nothing sits between your thumb and the card' }
      - { k: Weight, v: 'Only the cards around your thumb are built. The rest wait their turn.' }
    figures:
      - src: /work/living-tawarikh/v2_phone.webp
        alt: 'Three phone screens: a sequence opening card, a memory card and the list of memories'
        note: 'A sequence opens, a memory, and the list that rises from the bottom.'
  - id: pipeline
    label: Pipeline
    title: The part that never stops working
    layout: split
    text:
      - 'Every morning at 7:17 in Edmonton a scheduled job wakes up on GitHub and reads all five outlets. Baaz and Ramblings of a Sikh answer through their public archive API. SikhRI, Liv Forum and the Disinformation Lab are read through their sitemaps, one page at a time with pauses, so their servers never feel it.'
      - 'Anything new goes into the archive, then gets scored against all 253 memories. Rare words count for more than common ones, and a match in the title or on a person''s name counts most. **Only strong matches attach.** My first version matched loosely and pulled in articles that had nothing to do with the event, so the bar went up.'
    figures:
      - src: /work/living-tawarikh/pipeline.svg
        alt: 'Diagram: five outlets feed a daily job, which writes two open data files, which the site reads'
        note: 'From five outlets to one timeline. Counts as of December 22, 2026.'
  - id: api
    label: Open data
    title: The timeline is also a feed
    layout: text
    text:
      - 'The job writes two plain JSON files, and the site is just one reader of them. They sit at fixed public addresses, refresh with each update and need no key, so a school, an app or another researcher can build on the same record.'
      - 'There is no database, no server and no paid AI call anywhere in the loop. The whole thing costs nothing to run.'
    links:
      - { label: timeline-data.json, href: 'https://projectaananta.github.io/living-tawarikh/timeline-data.json', note: 'Every memory, figure, sequence, source and related article' }
      - { label: posts.json, href: 'https://projectaananta.github.io/living-tawarikh/data/posts.json', note: 'Every piece from the five outlets, with title, date, author and link' }
      - { label: The code, href: 'https://github.com/projectaananta/living-tawarikh', note: 'Fetcher, matcher and daily schedule on GitHub' }
  - id: now
    label: Now
    title: What it does today
    layout: split
    text:
      - 'New writing shows up in Latest within a day of being published, beside fact checks of the most common false stories about Sikhs. All 253 memories have their own link and preview picture, so one moment in history can be shared by itself.'
    list:
      - '**Built with** HTML, CSS, JavaScript, Python and GitHub Actions.'
      - '**Hosted on** GitHub Pages.'
      - '**Runs on** the work of the writers and researchers it links to. Every article opens on their own site.'
    figures:
      - src: /work/living-tawarikh/v2_latest.webp
        alt: 'The Latest page listing new articles and fact checks with their outlets and dates'
        note: 'Latest: every new piece, searchable and filtered by outlet.'
---
