/**
 * Jaspreet in live 3D for Two Blades. The model and his kukri moves (baked in Blender from the
 * game's own clips on his rig) ship as an encrypted pack, decrypted only in memory and parsed
 * straight into this scene: no model file sits on the site to save.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

const K = '79e66c96606d7311904df0b10f299117d36d6f623dbaef3bade7ef0f82b677b3'.match(/../g)!.map((h) => parseInt(h, 16));
export type Move = 'a1' | 'a2' | 'a3' | 'ender' | 'counter' | 'kill' | 'idle';
const CLIP: Record<Exclude<Move, 'idle'>, string> = {
  a1: 'Attack01_V01', a2: 'Attack02_V01', a3: 'Attack03_V01', ender: 'ComboEnder', counter: 'CounterKill_V01', kill: 'Kill_V01',
};

export interface Hero3D {
  ready: boolean;
  play(m: Move): number;            // returns the move's length in seconds at play speed
  frame(x: number, y: number, face: 1 | -1, walk: boolean, hurt: boolean, dt: number, show: boolean): void;
  render(): void;
  dispose(): void;
}

export const SPEED = 1.5;

export function makeHero3D(canvas: HTMLCanvasElement, W: number, H: number, PX: number): Hero3D {
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, preserveDrawingBuffer: false });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  renderer.setSize(W, H, false);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  canvas.addEventListener('dragstart', (e) => e.preventDefault());

  const scene = new THREE.Scene();
  // pixel-space ortho camera: x right, y down to match the 2D game, looking slightly down
  const cam = new THREE.OrthographicCamera(0, W, 0, -H, -2000, 2000);
  cam.position.set(0, 0, 1000);
  scene.add(new THREE.HemisphereLight(0xffe2c4, 0x20141a, 1.2));
  const key = new THREE.DirectionalLight(0xffd2a8, 2.6); key.position.set(-300, 500, 600); scene.add(key);
  const rim = new THREE.DirectionalLight(0x9fc4ff, 1.8); rim.position.set(400, 300, -600); scene.add(rim);

  const holder = new THREE.Group(); scene.add(holder);
  let mixer: THREE.AnimationMixer | null = null;
  const acts: Record<string, THREE.AnimationAction> = {};
  let hips: THREE.Object3D | null = null; let hipRest = new THREE.Vector3();
  let cur: THREE.AnimationAction | null = null;
  const hero: Hero3D = { ready: false, play, frame, render, dispose };

  (async () => {
    const buf = new Uint8Array(await (await fetch('/play/j.pak', { cache: 'force-cache' })).arrayBuffer());
    const k = await crypto.subtle.importKey('raw', new Uint8Array(K), 'AES-GCM', false, ['decrypt']);
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: buf.slice(0, 12) }, k, buf.slice(12));
    const gltf = await new Promise<any>((res, rej) => new GLTFLoader().parse(plain, '', res, rej));
    const model = gltf.scene as THREE.Object3D;
    model.traverse((o: any) => {
      if (o.isMesh) o.frustumCulled = false;
      if (o.isBone && o.name === 'b_ded10611') { hips = o; hipRest = o.position.clone(); }
    });
    const inner = new THREE.Group(); inner.add(model); inner.scale.setScalar(PX);
    holder.add(inner);
    mixer = new THREE.AnimationMixer(model);
    for (const [m, n] of Object.entries(CLIP)) {
      const c = (gltf.animations as THREE.AnimationClip[]).find((a) => a.name.startsWith(n));
      if (c) { const a = mixer.clipAction(c); a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true; a.timeScale = SPEED; acts[m] = a; }
    }
    play('idle');
    hero.ready = true;
  })().catch((e) => console.warn('Two Blades 3D', e));

  function play(m: Move): number {
    const name = m === 'idle' ? 'a1' : m;
    const a = acts[name];
    if (!a) return 0.5;
    if (cur && cur !== a) cur.fadeOut(0.08);
    a.reset(); a.fadeIn(cur ? 0.08 : 0).play();
    if (m === 'idle') { a.time = 0; a.paused = true; } else a.paused = false;
    cur = a;
    return a.getClip().duration / SPEED;
  }

  function frame(x: number, y: number, face: 1 | -1, walk: boolean, hurt: boolean, dt: number, show: boolean) {
    holder.visible = show;
    if (!mixer) return;
    mixer.update(dt);
    if (hips) { hips.position.x = hipRest.x; hips.position.z = hipRest.z; }
    const bob = walk ? Math.sin(performance.now() / 90) * 3 : 0;
    holder.position.set(x, -y + bob, y * 0.1);
    // face the screen side he moves to, turned a third toward the viewer
    holder.rotation.set(0.32, face > 0 ? -2.18 : 2.18, 0);
    holder.traverse((o: any) => { if (o.isMesh && o.material && 'emissive' in o.material) o.material.emissive.setScalar(hurt ? 0.35 : 0); });
  }
  function render() { renderer.render(scene, cam); }
  function dispose() { renderer.dispose(); mixer?.stopAllAction(); }
  return hero;
}
