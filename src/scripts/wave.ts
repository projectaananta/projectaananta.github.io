/**
 * The moving background, built from S's weapons animation: a rolling plane of
 * dots seen in perspective, with a large, slow triangular mesh drawn over it
 * in thin lines. The mesh never goes past 30% opacity, so it sits behind the
 * content and never competes.
 *
 * `createWave(canvas, options)` starts it and returns a stop function. It
 * draws only while someone can see it: it pauses while the tab is hidden,
 * while its canvas is (the World page sets display: none) and while a match
 * runs on the Play page (`html[data-game]`), and draws one still frame with
 * reduced motion.
 */

export interface WaveOptions {
  /** Height of the crests, in plane units. */
  amp?: number;
  /** Where the horizon sits, 0 (top) to 1 (bottom). */
  horizon?: number;
  /** 0 to 1: scales every opacity. */
  strength?: number;
}

// The dot plane.
const COLS = 110;
const ROWS = 50;
const DOT_MAX = 0.45;
// The triangular mesh, in screen space.
const MESH_COLS = 7;
const MESH_ROWS = 5;
const MESH_MAX = 0.3;

export function createWave(canvas: HTMLCanvasElement, options: WaveOptions = {}) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return () => {};
  const amp = options.amp ?? 1;
  const horizon = options.horizon ?? 0.45;
  const strength = Math.min(1, options.strength ?? 1);
  const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  let w = 0;
  let h = 0;
  let raf = 0;
  let running = false;
  // The canvas has no size: hidden by CSS, nothing to draw.
  let boxHidden = false;
  const start = performance.now();
  // The ink follows the theme: pale on dark, deep teal in light mode. Read
  // when the theme changes, not every frame (getComputedStyle forces a style pass).
  let ink = '226, 252, 247';
  const readInk = () => {
    ink = getComputedStyle(document.documentElement).getPropertyValue('--wave').trim() || '226, 252, 247';
  };

  // Mesh nodes: a loose grid, each node drifting on its own slow orbit.
  const nodes = Array.from({ length: (MESH_ROWS + 1) * (MESH_COLS + 1) }, () => ({
    jx: Math.random() - 0.5,
    jy: Math.random() - 0.5,
    phase: Math.random() * Math.PI * 2,
    speed: 0.05 + Math.random() * 0.07,
  }));
  const flip = Array.from({ length: MESH_ROWS * MESH_COLS }, () => Math.random() > 0.5);

  function resize(box: { width: number; height: number }) {
    const dpr = Math.min(window.devicePixelRatio || 1, 1.25);
    // Hidden: keep the last size, or the canvas shrinks to a pixel and gets
    // stretched over the screen when shown again.
    boxHidden = box.width < 2 || box.height < 2;
    if (boxHidden) return;
    w = box.width;
    h = box.height;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    ctx!.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  const height = (x: number, z: number, t: number) =>
    (Math.sin(x * 0.1 + t * 0.35) * 1.0 + Math.sin(z * 0.14 - t * 0.28) * 0.8 + Math.sin((x + z) * 0.05 + t * 0.18) * 1.6) * amp;

  function frame(now: number) {
    const t = (now - start) / 1000;
    ctx!.clearRect(0, 0, w, h);

    // 1. The dot plane, rolling toward you.
    const hy = h * horizon;
    const fov = h * 0.95;
    const camY = 5;
    const zNear = 2.2;
    const zFar = 30;
    const spread = 56;
    for (let r = 0; r < ROWS; r++) {
      const z = zNear + (r / (ROWS - 1)) * (zFar - zNear);
      const depth = 1 - r / (ROWS - 1);
      const a = (0.08 + depth * (DOT_MAX - 0.08)) * strength;
      ctx!.fillStyle = `rgba(${ink}, ${a})`;
      const size = 0.7 + depth * 1.8;
      for (let c = 0; c < COLS; c++) {
        const x = (c / (COLS - 1) - 0.5) * spread;
        const y = height(x, z + t * 1.6, t);
        const sx = w / 2 + (x / z) * fov;
        const sy = hy + ((camY - y) / z) * fov;
        if (sx < -2 || sx > w + 2 || sy < -2 || sy > h + 2) continue;
        ctx!.fillRect(sx - size / 2, sy - size / 2, size, size);
      }
    }

    // 2. The triangular mesh: big, thin, slow.
    const cw = w / (MESH_COLS - 1);
    const ch = h / (MESH_ROWS - 1);
    const at = (r: number, c: number) => {
      const n = nodes[r * (MESH_COLS + 1) + c];
      const wob = t * n.speed + n.phase;
      return [
        (c - 0.5) * cw + n.jx * cw * 0.8 + Math.cos(wob) * cw * 0.12,
        (r - 0.5) * ch + n.jy * ch * 0.8 + Math.sin(wob) * ch * 0.12,
      ] as const;
    };
    ctx!.lineWidth = 0.8;
    ctx!.strokeStyle = `rgba(${ink}, ${0.14 * strength})`;
    ctx!.beginPath();
    for (let r = 0; r <= MESH_ROWS; r++) {
      for (let c = 0; c <= MESH_COLS; c++) {
        const p = at(r, c);
        if (c < MESH_COLS) {
          const q = at(r, c + 1);
          ctx!.moveTo(p[0], p[1]);
          ctx!.lineTo(q[0], q[1]);
        }
        if (r < MESH_ROWS) {
          const d = at(r + 1, c);
          ctx!.moveTo(p[0], p[1]);
          ctx!.lineTo(d[0], d[1]);
        }
        if (r < MESH_ROWS && c < MESH_COLS) {
          const f = flip[r * MESH_COLS + c];
          const from = f ? p : at(r, c + 1);
          const to = f ? at(r + 1, c + 1) : at(r + 1, c);
          ctx!.moveTo(from[0], from[1]);
          ctx!.lineTo(to[0], to[1]);
        }
      }
    }
    ctx!.stroke();

    // Nodes, with a soft glow at the brightest.
    for (let r = 0; r <= MESH_ROWS; r++) {
      for (let c = 0; c <= MESH_COLS; c++) {
        const [x, y] = at(r, c);
        const pulse = 0.5 + 0.5 * Math.sin(t * 0.6 + nodes[r * (MESH_COLS + 1) + c].phase);
        ctx!.fillStyle = `rgba(${ink}, ${MESH_MAX * strength * (0.4 + 0.6 * pulse)})`;
        ctx!.beginPath();
        ctx!.arc(x, y, 1.6, 0, Math.PI * 2);
        ctx!.fill();
      }
    }

    if (running) raf = requestAnimationFrame(frame);
  }

  // Start or stop the loop to match what can be seen. With reduced motion it
  // never loops: each change (size, theme) draws one still frame instead.
  const sync = () => {
    const visible = !document.hidden && !boxHidden && document.documentElement.dataset.game !== 'on';
    if (still) {
      if (visible) frame(performance.now());
      return;
    }
    if (visible && !running) {
      running = true;
      raf = requestAnimationFrame(frame);
    } else if (!visible && running) {
      running = false;
      cancelAnimationFrame(raf);
    }
  };

  // Size changes, including display: none and back, without measuring per frame.
  const sizes = new ResizeObserver(([entry]) => {
    resize(entry.contentRect);
    sync();
  });
  // Theme and match state live on <html>.
  const attrs = new MutationObserver(() => {
    readInk();
    sync();
  });
  readInk();
  resize(canvas.getBoundingClientRect());
  sizes.observe(canvas);
  attrs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'data-game'] });
  document.addEventListener('visibilitychange', sync);
  sync();

  return () => {
    running = false;
    cancelAnimationFrame(raf);
    sizes.disconnect();
    attrs.disconnect();
    document.removeEventListener('visibilitychange', sync);
  };
}
