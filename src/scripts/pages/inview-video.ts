// Looping clips (`video[data-inview-video]`): they play only while on screen,
// and each gets a Pause / Play button, since moving pictures that run longer
// than five seconds must be pausable (WCAG 2.2.2). For visitors who ask for
// reduced motion nothing starts on its own: they see the poster frame, and the
// button plays the clip if they want it. A clip someone paused stays paused.
const reduce = window.matchMedia('(prefers-reduced-motion: reduce)');

function addToggle(v: HTMLVideoElement) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'video-toggle';
  const label = v.getAttribute('aria-label');
  const sync = () => {
    const playing = !v.paused;
    b.textContent = playing ? 'Pause' : 'Play';
    b.setAttribute('aria-label', `${playing ? 'Pause' : 'Play'}${label ? `: ${label}` : ''}`);
  };
  b.addEventListener('click', () => {
    if (v.paused) {
      delete v.dataset.userPaused;
      if (v.preload === 'none') v.preload = 'auto';
      v.play().catch(() => {});
    } else {
      v.dataset.userPaused = 'true';
      v.pause();
    }
  });
  v.addEventListener('play', sync);
  v.addEventListener('pause', sync);
  sync();
  // The button sits over the clip's bottom corner, so its box must be the reference.
  const host = v.parentElement!;
  if (getComputedStyle(host).position === 'static') host.style.position = 'relative';
  v.after(b);
}

function wire() {
  const videos = document.querySelectorAll<HTMLVideoElement>('video[data-inview-video]');
  if (!videos.length) return;
  videos.forEach(addToggle);
  if (reduce.matches) return;
  const io = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        const v = e.target as HTMLVideoElement;
        if (e.isIntersecting && !v.dataset.userPaused) {
          if (v.preload === 'none') v.preload = 'auto';
          v.play().catch(() => {});
        } else {
          v.pause();
        }
      }
    },
    { rootMargin: '200px 0px', threshold: 0.15 },
  );
  videos.forEach((v) => io.observe(v));
  document.addEventListener('astro:before-swap', () => io.disconnect(), { once: true });
}

document.addEventListener('astro:page-load', wire);
