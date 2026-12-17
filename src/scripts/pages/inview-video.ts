// Plays looping gallery clips only while they are on screen, and never
// for visitors who ask for reduced motion (they see the poster frame).
const reduce = window.matchMedia('(prefers-reduced-motion: reduce)');

function wire() {
  const videos = document.querySelectorAll<HTMLVideoElement>('video[data-inview-video]');
  if (!videos.length || reduce.matches) return;
  const io = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        const v = e.target as HTMLVideoElement;
        if (e.isIntersecting) {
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
