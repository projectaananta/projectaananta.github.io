/**
 * The home page pile (`src/components/DropWall.astro`): tiles fall in from above
 * and land with a bounce when the wall comes into view, after the boot intro
 * if it's playing. With a mouse on a wide screen they can be dragged around.
 * "Drop again" lifts them off and drops them back in.
 */
import { gsap } from 'gsap';
import { Draggable } from 'gsap/Draggable';
import { onPage, prefersReducedMotion } from '../../lib/interlude';

gsap.registerPlugin(Draggable);

onPage('home', {
  init(main) {
    const wall = main.querySelector<HTMLElement>('[data-wall]');
    const stage = wall?.querySelector<HTMLElement>('[data-wall-stage]');
    const tiles = wall ? [...wall.querySelectorAll<HTMLElement>('[data-tile]')] : [];
    if (!wall || !stage || !tiles.length) return;

    const again = wall.querySelector<HTMLButtonElement>('[data-wall-again]');
    const reduced = prefersReducedMotion();
    let dropped = false;
    let tween: gsap.core.Timeline | undefined;

    const drop = () => {
      dropped = true;
      tween?.kill();
      gsap.set(tiles, { x: 0, y: 0 });
      if (reduced) {
        tween = gsap.timeline().from(tiles, { opacity: 0, duration: 0.4, stagger: 0.04 });
        return;
      }
      const height = window.innerHeight;
      tween = gsap.timeline().from(tiles, {
        y: () => -(height * 0.9 + gsap.utils.random(0, 200)),
        rotation: () => gsap.utils.random(-28, 28),
        opacity: 0,
        duration: 1.05,
        ease: 'bounce.out',
        stagger: { each: 0.09, from: 'random' },
        clearProps: 'rotation',
      });
    };

    // Wait for the boot intro, then drop when the wall is in view.
    const booting = () => document.documentElement.dataset.boot === 'on';
    gsap.set(tiles, { opacity: 0 });
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting) || dropped) return;
        if (booting()) {
          window.addEventListener('aananta:booted', () => drop(), { once: true });
          observer.disconnect();
          return;
        }
        observer.disconnect();
        drop();
      },
      { threshold: 0.2 },
    );
    observer.observe(stage);

    // Never leave the pile hidden: if the drop hasn't run a while after the
    // intro, show the tiles where they are.
    const fallback = window.setTimeout(() => {
      if (!dropped && !booting()) gsap.to(tiles, { opacity: 1, duration: 0.4 });
    }, 5000);

    const onAgain = () => {
      if (reduced) return drop();
      gsap.to(tiles, {
        y: () => window.innerHeight,
        rotation: () => gsap.utils.random(-30, 30),
        duration: 0.45,
        ease: 'power2.in',
        stagger: 0.03,
        onComplete: () => {
          gsap.set(tiles, { opacity: 0, clearProps: 'rotation' });
          drop();
        },
      });
    };
    again?.addEventListener('click', onAgain);

    // Dragging, only where there is a mouse and room for the pile.
    let drags: Draggable[] = [];
    const fine = window.matchMedia('(min-width: 48rem) and (pointer: fine)');
    const setDrag = () => {
      drags.forEach((d) => d.kill());
      drags = [];
      if (!fine.matches) return;
      let top = 30;
      drags = Draggable.create(tiles, {
        bounds: stage,
        zIndexBoost: false,
        onPress() {
          (this.target as HTMLElement).style.zIndex = String(++top);
          gsap.to(this.target, { scale: 1.04, duration: 0.2 });
        },
        onRelease() {
          gsap.to(this.target, { scale: 1, duration: 0.35, ease: 'back.out(3)' });
        },
      });
    };
    setDrag();
    fine.addEventListener('change', setDrag);

    return () => {
      observer.disconnect();
      window.clearTimeout(fallback);
      tween?.kill();
      drags.forEach((d) => d.kill());
      fine.removeEventListener('change', setDrag);
      again?.removeEventListener('click', onAgain);
    };
  },
});
