/**
 * Two Blades: the simulation room. Jaspreet against the Royal Guard in an Animus-style
 * white space, in live 3D. Both rigs and every clip come from the game (baked in Blender
 * on his rig) and ship as encrypted packs, decrypted only in memory.
 *
 * Structure follows the threejs-games examples: one Actor class per character (mixer,
 * loco blend, root motion), a chase camera, an AI loop for the soldiers, one game loop.
 * Both rigs share one skeleton, so every clip plays on either one: soldiers swing with
 * the game's attack, Jaspreet staggers with the soldier's reaction.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';

const K = '79e66c96606d7311904df0b10f299117d36d6f623dbaef3bade7ef0f82b677b3'.match(/../g)!.map((h) => parseInt(h, 16));
const HIPS = 'b_ded10611';
const RHAND = 'b_75f94d30';
const SPEED = 1.15; // fight clips a touch faster than game time

// Jaspreet's moves: clip, the soldier's paired clip, when the blade lands (s, clip time), and how far
// in front the soldier stands (the game stores each half around its own character and spaces them at
// runtime; these gaps put Jaspreet's hand at the soldier's chest on the hit frame).
const MOVES = {
  a1: { clip: 'Attack01_V01', pair: 'S_Attack01_V01', hit: 0.57, gap: 1.6 },
  a2: { clip: 'Attack02_V01', pair: 'S_Attack02_V01', hit: 0.27, gap: 1.4 },
  a3: { clip: 'Attack03_V01', pair: 'S_Attack03_V01', hit: 0.2, gap: 1.4 },
  kill: { clip: 'Kill_V01', pair: 'S_Kill_V01', hit: 0.8, gap: 1.5 },
  counter: { clip: 'CounterKill_V01', pair: 'S_CounterKill_V01', hit: 1.0, gap: 1.25 },
  ender: { clip: 'ComboEnder', pair: '', hit: 0.37, gap: 1.2 },
} as const;
type MoveId = keyof typeof MOVES;
const CHAIN: MoveId[] = ['a1', 'a2', 'a3'];

async function unpack(url: string, onProgress: (f: number) => void): Promise<ArrayBuffer> {
  const res = await fetch(url, { cache: 'force-cache' });
  const total = Number(res.headers.get('content-length')) || 0;
  let buf: Uint8Array;
  if (res.body && total) {
    const reader = res.body.getReader();
    buf = new Uint8Array(total);
    let at = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buf.set(value, at); at += value.length; onProgress(at / total);
    }
    buf = buf.subarray(0, at);
  } else { buf = new Uint8Array(await res.arrayBuffer()); onProgress(1); }
  const k = await crypto.subtle.importKey('raw', new Uint8Array(K), 'AES-GCM', false, ['decrypt']);
  return crypto.subtle.decrypt({ name: 'AES-GCM', iv: buf.slice(0, 12) }, k, buf.slice(12));
}
const parse = (data: ArrayBuffer) => new Promise<any>((res, rej) => new GLTFLoader().parse(data, '', res, rej));

const v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), q1 = new THREE.Quaternion(), q2 = new THREE.Quaternion();
const UP = new THREE.Vector3(0, 1, 0);
/** characters face -Z: yaw that looks along (dx, dz) */
const look = (dx: number, dz: number) => Math.atan2(-dx, -dz);
const angDiff = (a: number, b: number) => Math.atan2(Math.sin(a - b), Math.cos(a - b));


/**
 * The game meshes use up to 8 bone weights per vertex; three.js skins with 4. The glTF carries
 * the second set as JOINTS_1/WEIGHTS_1 (loaded as joints_1/weights_1), and this patch adds them
 * to the standard skinning so coats and shoulders deform as they do in Blender.
 */
function eightWeights(mesh: THREE.SkinnedMesh) {
  const geo = mesh.geometry;
  const w1 = geo.getAttribute('weights_1');
  if (!geo.getAttribute('joints_1') || !w1) return;
  // GLTFLoader rescales the first four weights to sum to 1 on load; give them back their real
  // share so all eight sum to 1 (once per geometry: soldier clones share it)
  if (!geo.userData.eightFixed) {
    geo.userData.eightFixed = true;
    const w0 = geo.getAttribute('skinWeight');
    for (let i = 0; i < w0.count; i++) {
      const rest = w1.getX(i) + w1.getY(i) + w1.getZ(i) + w1.getW(i);
      const k = Math.max(0, 1 - rest);
      w0.setXYZW(i, w0.getX(i) * k, w0.getY(i) * k, w0.getZ(i) * k, w0.getW(i) * k);
    }
    w0.needsUpdate = true;
  }
  // a material can be shared with meshes that carry only four weights: patch a private copy
  const own = (m: THREE.Material) => { const c = m.clone(); c.name = m.name; return c; };
  mesh.material = Array.isArray(mesh.material) ? mesh.material.map(own) : own(mesh.material);
  const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
  for (const m of mats as THREE.Material[]) {
    if (m.userData.eight) continue;
    m.userData.eight = true;
    const prev = m.onBeforeCompile;
    m.onBeforeCompile = (sh, r) => {
      prev?.call(m, sh, r);
      sh.vertexShader = sh.vertexShader
        .replace('#include <skinning_pars_vertex>', '#include <skinning_pars_vertex>\n#ifdef USE_SKINNING\nattribute vec4 joints_1;\nattribute vec4 weights_1;\n#endif')
        .replace('#include <skinbase_vertex>', `#include <skinbase_vertex>
#ifdef USE_SKINNING
  mat4 boneMatX1 = getBoneMatrix( joints_1.x ); mat4 boneMatY1 = getBoneMatrix( joints_1.y );
  mat4 boneMatZ1 = getBoneMatrix( joints_1.z ); mat4 boneMatW1 = getBoneMatrix( joints_1.w );
#endif`)
        .replace('#include <skinnormal_vertex>', THREE.ShaderChunk.skinnormal_vertex.replace('skinMatrix += skinWeight.w * boneMatW;',
          'skinMatrix += skinWeight.w * boneMatW; skinMatrix += weights_1.x * boneMatX1; skinMatrix += weights_1.y * boneMatY1; skinMatrix += weights_1.z * boneMatZ1; skinMatrix += weights_1.w * boneMatW1;'))
        .replace('#include <skinning_vertex>', THREE.ShaderChunk.skinning_vertex.replace('skinned += boneMatW * skinVertex * skinWeight.w;',
          'skinned += boneMatW * skinVertex * skinWeight.w; skinned += boneMatX1 * skinVertex * weights_1.x; skinned += boneMatY1 * skinVertex * weights_1.y; skinned += boneMatZ1 * skinVertex * weights_1.z; skinned += boneMatW1 * skinVertex * weights_1.w;'));
    };
    const key = m.customProgramCacheKey.bind(m);
    m.customProgramCacheKey = () => key() + '|w8';
    m.needsUpdate = true;
  }
}

/** One animated character: group = logical position/facing; inner carries a decaying visual offset. */
class Actor {
  group = new THREE.Group();
  inner = new THREE.Group();
  mixer: THREE.AnimationMixer;
  hips: THREE.Object3D;
  root: THREE.Object3D;
  rootRest = new THREE.Vector3();
  acts = new Map<string, THREE.AnimationAction>();
  loco: THREE.AnimationAction[] = [];
  locoT = [1, 0, 0];
  move: THREE.AnimationAction | null = null;
  moveName = '';
  anchor = new THREE.Vector2();
  rest = new THREE.Vector2();
  refQ = new THREE.Quaternion();
  prev: THREE.Vector2 | null = null;
  offset = new THREE.Vector3();

  constructor(public model: THREE.Object3D, clips: THREE.AnimationClip[], prefix: string) {
    model.traverse((o: any) => {
      if (o.isMesh) {
        o.castShadow = true; o.receiveShadow = true; o.frustumCulled = false;
        if (o.isSkinnedMesh) eightWeights(o);
        // fur, beard and lash cards: cut the alpha instead of blending it, or their white
        // transparent pixels show as a halo against the room
        const m = o.material;
        if (m.transparent) { m.transparent = false; m.alphaTest = 0.45; m.depthWrite = true; m.userData.cut = true; }
        // the bearskin shell uses the uniform atlas, which reads pale grey under the room's light
        if (o.name === 'Soldier_hat') { o.material = m.clone(); o.material.color.setHex(0x2a2828); }
        if (m.name === 'F_fur') { m.normalMap = null; m.roughness = 1; m.color.setHex(0x1e1c1c); m.needsUpdate = true; } // bearskin: no glossy speckle
      }
    });
    this.hips = model.getObjectByName(HIPS)!;
    this.root = this.hips.parent!; this.rootRest = this.root.position.clone();
    this.inner.add(model); this.group.add(this.inner);
    this.mixer = new THREE.AnimationMixer(model);
    for (const c of clips) this.acts.set(c.name, this.mixer.clipAction(c));
    this.loco = ['loco_Idle', 'loco_Walk', 'loco_Run'].map((n) => {
      const a = this.action(prefix + n) ?? this.action(n)!;
      a.setLoop(THREE.LoopRepeat, Infinity); a.play(); return a;
    });
    this.loco.forEach((a, i) => a.setEffectiveWeight(i === 0 ? 1 : 0));
    this.mixer.update(0);
    this.group.updateMatrixWorld(true);
    const h = this.hipsLocal();
    this.rest.set(h.x, h.z); this.anchor.copy(this.rest);
    this.refQ.copy(this.hipsQ());
  }

  action(name: string) { return this.acts.get(name) ?? null; }
  addClips(clips: THREE.AnimationClip[]) { for (const c of clips) if (!this.acts.has(c.name)) this.acts.set(c.name, this.mixer.clipAction(c)); }

  hipsLocal() { this.hips.getWorldPosition(v1); return this.inner.worldToLocal(v1.clone()); }
  hipsQ() {
    this.inner.getWorldQuaternion(q1); this.hips.getWorldQuaternion(q2);
    return q1.invert().multiply(q2).clone();
  }
  worldHips(out = new THREE.Vector3()) { return this.hips.getWorldPosition(out); }
  get yaw() { return this.group.rotation.y; }
  set yaw(y: number) { this.group.rotation.y = y; }
  get busy() { return !!this.move; }
  moveTime() { return this.move ? this.move.time : 0; }
  moveLeft() { return this.move ? this.move.getClip().duration - this.move.time : 0; }

  /** Gait: 0 idle, 1 walk, 2 run (fractional blends). */
  setGait(g: number) {
    const w = [Math.max(0, 1 - g), g <= 1 ? g : 2 - g, Math.max(0, g - 1)];
    this.locoT = w;
  }

  /** Bake the move's ending root position and facing into the group so loco picks up from there. */
  absorb() {
    this.group.updateMatrixWorld(true);
    const dq = this.hipsQ().multiply(this.refQ.clone().invert());
    const f = new THREE.Vector3(0, 0, 1).applyQuaternion(dq);
    const dyaw = Math.atan2(f.x, f.z);
    const oldY = this.yaw, newY = oldY + dyaw;
    const a = new THREE.Vector3(this.anchor.x, 0, this.anchor.y).applyAxisAngle(UP, oldY);
    const r = new THREE.Vector3(this.rest.x, 0, this.rest.y).applyAxisAngle(UP, newY);
    this.group.position.add(a).sub(r);
    this.yaw = newY;
    this.anchor.copy(this.rest);
    this.prev = null;
  }

  /**
   * Start a one-shot clip. snap: cut straight in (paired moves) and keep the body where it
   * was on screen through a short visual blend. Otherwise crossfade from whatever plays.
   */
  play(name: string, { snap = false, speed = SPEED, at = 0 } = {}) {
    const a = this.action(name);
    if (!a) return 0;
    if (this.move) this.absorb();
    const before = this.worldHips(new THREE.Vector3());
    if (this.move && this.move !== a) { this.move.setEffectiveWeight(snap ? 0 : this.move.getEffectiveWeight()); this.fading = this.move; }
    a.reset(); a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true; a.timeScale = speed; a.time = at; a.play();
    this.move = a; this.moveName = name;
    if (snap) {
      this.fading?.stop(); this.fading = null;
      a.setEffectiveWeight(1); this.loco.forEach((l) => l.setEffectiveWeight(0));
      this.root.position.copy(this.rootRest); this.mixer.update(0); this.group.updateMatrixWorld(true);
      const h = this.hipsLocal(); this.anchor.set(h.x, h.z); this.prev = new THREE.Vector2(h.x, h.z);
      const after = this.worldHips(new THREE.Vector3());
      this.offset.add(before.sub(after).setY(0));
    } else {
      a.setEffectiveWeight(0);
    }
    return a.getClip().duration / speed;
  }
  fading: THREE.AnimationAction | null = null;

  endMove() {
    if (!this.move) return;
    this.absorb();
    const before = this.worldHips(new THREE.Vector3());
    this.move.stop(); this.move = null; this.moveName = '';
    this.fading?.stop(); this.fading = null;
    this.locoT = [1, 0, 0];
    this.loco.forEach((l, i) => l.setEffectiveWeight(i === 0 ? 1 : 0));
    this.root.position.copy(this.rootRest); this.mixer.update(0); this.group.updateMatrixWorld(true);
    this.offset.add(before.sub(this.worldHips(new THREE.Vector3())).setY(0));
  }

  /** dead bodies keep their last frame */
  frozen = false;
  freeze() { if (this.move) this.move.paused = true; this.frozen = true; }

  update(dt: number) {
    // a dead body keeps its last pose exactly: no mixer, no root pinning
    if (this.frozen) return;
    const k = 1 - Math.exp(-dt * 14);
    if (this.move) {
      const w = Math.min(1, this.move.getEffectiveWeight() + dt * 9);
      this.move.setEffectiveWeight(w);
      if (this.fading) { const fw = Math.max(0, 1 - w); this.fading.setEffectiveWeight(fw); if (fw <= 0) { this.fading.stop(); this.fading = null; } }
      this.loco.forEach((l) => l.setEffectiveWeight(Math.max(0, l.getEffectiveWeight() * (1 - w))));
    } else {
      this.loco.forEach((l, i) => l.setEffectiveWeight(l.getEffectiveWeight() + (this.locoT[i] - l.getEffectiveWeight()) * k));
    }
    this.root.position.copy(this.rootRest); // the mixer rewrites it when a clip animates it
    this.mixer.update(dt);
    // root motion: hips travel in the clip moves the group; the hips stay pinned at the anchor
    this.group.updateMatrixWorld(true);
    const h = this.hipsLocal();
    if (this.prev) {
      const dx = h.x - this.prev.x, dz = h.z - this.prev.y;
      if (dx * dx + dz * dz < 0.25) this.group.position.add(v2.set(dx, 0, dz).applyAxisAngle(UP, this.yaw));
      this.prev.set(h.x, h.z);
    } else this.prev = new THREE.Vector2(h.x, h.z);
    // pin by moving the skeleton's root bone, not the hips: in the game rig the spine, arms and
    // weapon hang off the root beside the hips, so moving the hips alone tore the body apart
    this.group.updateMatrixWorld(true);
    const rp = this.root.parent!;
    v1.set(this.anchor.x - h.x, 0, this.anchor.y - h.z);
    v2.set(0, 0, 0);
    this.inner.localToWorld(v1); this.inner.localToWorld(v2);
    rp.worldToLocal(v1); rp.worldToLocal(v2);
    this.root.position.add(v1.sub(v2));
    // visual offset decays so snapped pairs slide into place instead of popping
    this.offset.multiplyScalar(Math.exp(-dt * 10));
    this.inner.position.copy(this.offset).applyAxisAngle(UP, -this.yaw);
  }
}

type SState = 'enter' | 'approach' | 'hold' | 'tell' | 'attack' | 'react' | 'dead';
interface Soldier { a: Actor; st: SState; t: number; hp: number; hitDone: boolean; glint: THREE.Sprite; fade: number; slot: number }

export interface RoomUI {
  stage: HTMLElement;
  canvas: HTMLCanvasElement;
  onProgress(f: number, label: string): void;
  onReady(): void;
  onHud(hp: number, max: number, kills: number, wave: number): void;
  onDesync(): void;
  onError(e: unknown): void;
  onPadStart?(): void;
  /** test harness hook */
  renderer?: THREE.WebGLRenderer;
}

export interface Room { start(): void; restart(): void; dispose(): void; key(k: string, down: boolean): void }

export function createRoom(ui: RoomUI): Room {
  const { canvas, stage } = ui;
  const renderer = ui.renderer ?? new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.95;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  // ---------- the room: the Animus loading space ----------
  // Overcast grey sky over a field of white glass slabs with glowing seams, raised blocks
  // rolling out to the horizon, everything sinking into white haze. Bloom makes the seams glow.
  const HAZE = 0xc9ced2;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(HAZE);
  scene.fog = new THREE.FogExp2(HAZE, 0.024);
  const camera = new THREE.PerspectiveCamera(50, 16 / 9, 0.05, 400);
  const rnd = (a: number, b: number) => a + Math.random() * (b - a);

  // sky dome: bright horizon band under heavy grey cloud
  const sky = new THREE.Mesh(new THREE.SphereGeometry(300, 48, 24), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { t: { value: 0 } },
    vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: `varying vec3 vP; uniform float t;
      float h(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453); }
      float n(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x), mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x), f.y); }
      float fbm(vec2 p){ float v=0., a=.5; for(int i=0;i<6;i++){ v+=a*n(p); p*=2.03; a*=.5; } return v; }
      void main(){
        float y = vP.y;
        vec2 uv = vP.xz / max(0.12, y + 0.18) * 1.3 + vec2(t*0.004, t*0.002);
        float c = fbm(uv); float c2 = fbm(uv*2.3 + 7.);
        vec3 haze = vec3(0.80, 0.82, 0.84);
        vec3 cloudLo = vec3(0.17, 0.18, 0.2), cloudHi = vec3(0.52, 0.54, 0.57);
        vec3 col = mix(cloudLo, cloudHi, smoothstep(0.35, 0.75, c*0.7 + c2*0.4));
        col = mix(col, vec3(0.1,0.11,0.12), smoothstep(0.55, 0.9, c) * 0.6);
        float band = smoothstep(0.22, 0.0, y);
        col = mix(col, haze, band);
        gl_FragColor = vec4(col, 1.0);
      }`,
  }));
  scene.add(sky);

  scene.add(new THREE.HemisphereLight(0xf2f4f6, 0x8a9096, 1.35));
  const sun = new THREE.DirectionalLight(0xffffff, 1.9);
  sun.position.set(6, 14, 8); sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -9, right: 9, top: 9, bottom: -9, near: 1, far: 40 });
  sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.02;
  scene.add(sun, sun.target);

  // one slab: frosted white face, bright bevel at the edges
  const TILE = 2.6;
  const slabTex = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 256; const x = c.getContext('2d')!;
    const g = x.createRadialGradient(128, 128, 20, 128, 128, 190); g.addColorStop(0, '#7d8388'); g.addColorStop(1, '#9aa0a5');
    x.fillStyle = g; x.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 3; i++) { x.strokeStyle = `rgba(235,240,243,${0.9 - i * 0.3})`; x.lineWidth = 2; x.strokeRect(1 + i * 2, 1 + i * 2, 254 - i * 4, 254 - i * 4); }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
  })();
  const glowTex = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 256; const x = c.getContext('2d')!;
    x.fillStyle = '#000'; x.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 3; i++) { x.strokeStyle = `rgba(255,255,255,${1 - i * 0.35})`; x.lineWidth = 2; x.strokeRect(1 + i * 2, 1 + i * 2, 254 - i * 4, 254 - i * 4); }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
  })();
  const floorTex = slabTex.clone(); floorTex.wrapS = floorTex.wrapT = THREE.RepeatWrapping; floorTex.repeat.set(400 / TILE, 400 / TILE); floorTex.needsUpdate = true;
  const floorGlow = glowTex.clone(); floorGlow.wrapS = floorGlow.wrapT = THREE.RepeatWrapping; floorGlow.repeat.copy(floorTex.repeat); floorGlow.needsUpdate = true;
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), new THREE.MeshStandardMaterial({
    map: floorTex, emissiveMap: floorGlow, emissive: 0xffffff, emissiveIntensity: 0.75, roughness: 0.45, metalness: 0,
  }));
  floor.rotation.x = -Math.PI / 2; floor.position.set(TILE / 2, 0, TILE / 2); floor.receiveShadow = true; scene.add(floor);

  // raised blocks on the same grid, low near the play space, taller toward the horizon
  const ARENA = 13;
  const blockMat = new THREE.MeshStandardMaterial({ map: slabTex, emissiveMap: glowTex, emissive: 0xffffff, emissiveIntensity: 0.6, roughness: 0.4, transparent: true, opacity: 0.92 });
  const cells: THREE.Matrix4[] = [];
  const dummy = new THREE.Object3D();
  for (let i = -36; i <= 36; i++) for (let j = -36; j <= 36; j++) {
    const x = i * TILE + TILE / 2, z = j * TILE + TILE / 2, r = Math.hypot(x, z);
    if (r < ARENA + 4 || r > 95) continue;
    const p = Math.min(0.55, (r - ARENA - 4) / 30 + 0.12);
    if (Math.random() > p) continue;
    const h = rnd(0.15, 0.6) + Math.pow(Math.random(), 3) * Math.min(14, (r - ARENA) * 0.25);
    dummy.position.set(x, h / 2, z); dummy.scale.set(TILE - 0.04, h, TILE - 0.04); dummy.rotation.set(0, 0, 0); dummy.updateMatrix();
    cells.push(dummy.matrix.clone());
  }
  const blocks = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), blockMat, cells.length);
  cells.forEach((m, i) => blocks.setMatrixAt(i, m));
  blocks.receiveShadow = true; scene.add(blocks);

  // bloom: the seams and the haze glow like the Animus
  let composer: EffectComposer | null = null;
  if (!ui.renderer) {
    composer = new EffectComposer(renderer);
    composer.addPass(new RenderPass(scene, camera));
    composer.addPass(new UnrealBloomPass(new THREE.Vector2(1280, 720), 0.32, 0.4, 0.9));
    composer.addPass(new OutputPass());
  }

  // faint drifting motes
  const moteN = 300, motePos = new Float32Array(moteN * 3);
  for (let i = 0; i < moteN; i++) { motePos[i * 3] = rnd(-25, 25); motePos[i * 3 + 1] = rnd(0, 10); motePos[i * 3 + 2] = rnd(-25, 25); }
  const motesGeo = new THREE.BufferGeometry(); motesGeo.setAttribute('position', new THREE.BufferAttribute(motePos, 3));
  const motes = new THREE.Points(motesGeo, new THREE.PointsMaterial({ color: 0xffffff, size: 0.05, transparent: true, opacity: 0.8, depthWrite: false }));
  scene.add(motes);

  // hit sparks
  const SPK = 240, spkPos = new Float32Array(SPK * 3), spkVel = new Float32Array(SPK * 3), spkLife = new Float32Array(SPK);
  const spkGeo = new THREE.BufferGeometry(); spkGeo.setAttribute('position', new THREE.BufferAttribute(spkPos, 3));
  const sparks = new THREE.Points(spkGeo, new THREE.PointsMaterial({ color: 0xff5a3c, size: 0.06, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  sparks.frustumCulled = false; scene.add(sparks);
  let spkAt = 0;
  const burst = (p: THREE.Vector3, n = 26) => {
    for (let i = 0; i < n; i++) {
      const j = spkAt++ % SPK;
      spkPos.set([p.x, p.y, p.z], j * 3);
      spkVel.set([rnd(-3, 3), rnd(0.5, 4), rnd(-3, 3)], j * 3);
      spkLife[j] = rnd(0.25, 0.5);
    }
  };

  // counter glint: red diamond over the attacker's head
  const glintTex = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d')!;
    const g = x.createRadialGradient(32, 32, 2, 32, 32, 30); g.addColorStop(0, 'rgba(255,80,60,1)'); g.addColorStop(1, 'rgba(255,40,30,0)');
    x.fillStyle = g; x.fillRect(0, 0, 64, 64);
    x.fillStyle = '#fff'; x.beginPath(); x.moveTo(32, 14); x.lineTo(42, 32); x.lineTo(32, 50); x.lineTo(22, 32); x.closePath(); x.fill();
    x.fillStyle = '#e0241b'; x.beginPath(); x.moveTo(32, 19); x.lineTo(39, 32); x.lineTo(32, 45); x.lineTo(25, 32); x.closePath(); x.fill();
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
  })();

  // ---------- state ----------
  let jas: Actor | null = null;
  let jasClips: THREE.AnimationClip[] = [], solClips: THREE.AnimationClip[] = [];
  let solTemplate: THREE.Object3D | null = null, talwar: THREE.Object3D | null = null;
  const soldiers: Soldier[] = [];
  let running = false, dead = false, ready = false;
  const MAXHP = 10;
  let hp = MAXHP, kills = 0, wave = 0;
  let combo = 0, queued = false, jTarget: Soldier | null = null, jMove: MoveId | null = null, jHitDone = false, jMoveT = 0;
  let attackToken: Soldier | null = null, tokenCool = 1.5;
  let hitstop = 0, shake = 0;
  let dodgeT = 0, dodgeCool = 0; const dodgeDir = new THREE.Vector3();
  const pad = { x: 0, y: 0, cx: 0, cy: 0, run: false, prev: [] as boolean[] };
  const keys = new Set<string>();
  let camYaw = 0, camPitch = 0.16, camDist = 3.6;
  const camTarget = new THREE.Vector3(0, 1.2, 0), camPos = new THREE.Vector3(0, 2, 4);

  const resize = () => {
    const w = canvas.clientWidth || 1280, h = canvas.clientHeight || 720;
    renderer.setSize(w, h, false); composer?.setSize(w, h); camera.aspect = w / h; camera.updateProjectionMatrix();
  };
  const ro = new ResizeObserver(resize); ro.observe(canvas); resize();

  // ---------- loading ----------
  (async () => {
    let fj = 0, fs = 0;
    const prog = () => ui.onProgress(fj * 0.68 + fs * 0.27, 'Synchronizing');
    const [jb, sb] = await Promise.all([
      unpack('/play/j.pak', (f) => { fj = f; prog(); }),
      unpack('/play/s.pak', (f) => { fs = f; prog(); }),
    ]);
    ui.onProgress(0.96, 'Building memory');
    const [jg, sg] = await Promise.all([parse(jb), parse(sb)]);
    jasClips = jg.animations; solClips = sg.animations;
    const all = [...jasClips, ...solClips];
    jas = new Actor(jg.scene, all, '');
    scene.add(jas.group);
    talwar = jg.scene.getObjectByName('Jaspreet_talwar') ?? null;
    solTemplate = sg.scene;
    // warm up shaders so the first fight frame doesn't hitch
    renderer.compile(scene, camera);
    ready = true;
    ui.onProgress(1, 'Ready');
    ui.onReady();
    render();
  })().catch((e) => ui.onError(e));

  function spawnSoldier(i: number, n: number) {
    if (!solTemplate) return;
    const model = cloneSkinned(solTemplate);
    const a = new Actor(model, [...solClips, ...jasClips], 'S_');
    if (talwar) {
      const hand = model.getObjectByName(RHAND);
      if (hand) { const b = talwar.clone(); hand.add(b); }
    }
    const th = (i / n) * Math.PI * 2 + rnd(-0.3, 0.3);
    const r = ARENA - 1;
    const jp = jas!.group.position;
    a.group.position.set(jp.x + Math.cos(th) * r, 0, jp.z + Math.sin(th) * r);
    clampArena(a.group.position);
    a.yaw = look(jp.x - a.group.position.x, jp.z - a.group.position.z);
    const glint = new THREE.Sprite(new THREE.SpriteMaterial({ map: glintTex, transparent: true, depthTest: false, depthWrite: false }));
    glint.scale.setScalar(0.45); glint.visible = false; glint.renderOrder = 10;
    scene.add(a.group, glint);
    // fade in from the room's white
    a.model.traverse((o: any) => { if (o.isMesh) { const src = o.material; o.material = src.clone(); o.material.onBeforeCompile = src.onBeforeCompile; o.material.customProgramCacheKey = src.customProgramCacheKey; o.material.transparent = true; o.material.opacity = 0; } });
    soldiers.push({ a, st: 'enter', t: 0, hp: 2 + (Math.random() < 0.5 ? 1 : 0), hitDone: false, glint, fade: 0, slot: i });
  }

  function nextWave() {
    wave++;
    const n = Math.min(2 + wave, 6);
    for (let i = 0; i < n; i++) spawnSoldier(i, n);
    hud();
  }

  function clampArena(p: THREE.Vector3) {
    const d = Math.hypot(p.x, p.z);
    if (d > ARENA - 0.5) { p.x *= (ARENA - 0.5) / d; p.z *= (ARENA - 0.5) / d; }
  }

  const hud = () => ui.onHud(hp, MAXHP, kills, wave);

  // ---------- Jaspreet ----------
  function pickTarget(): Soldier | null {
    if (!jas) return null;
    const jp = jas.group.position;
    const dir = inputDir();
    const face = dir ? look(dir.x, dir.z) : jas.yaw;
    let best: Soldier | null = null, bs = Infinity;
    for (const s of soldiers) {
      if (s.st === 'dead' || s.st === 'enter' || s.hp <= 0) continue;
      const p = s.a.worldHips(v1);
      const d = Math.hypot(p.x - jp.x, p.z - jp.z);
      if (d > 4.2) continue;
      const ang = Math.abs(angDiff(look(p.x - jp.x, p.z - jp.z), face));
      const score = d + ang * 1.4;
      if (score < bs) { bs = score; best = s; }
    }
    return best;
  }

  function faceToward(a: Actor, p: THREE.Vector3) { const g = a.group.position; a.yaw = look(p.x - g.x, p.z - g.z); }

  function strike() {
    if (!jas || dead) return;
    if (jMove) { queued = true; return; }
    const t = pickTarget();
    let id: MoveId;
    if (t) {
      id = t.hp <= 1 ? 'kill' : CHAIN[combo % CHAIN.length];
      faceToward(jas, t.a.worldHips(v2));
      startPaired(id, t);
    } else {
      id = combo % 4 === 3 ? 'ender' : CHAIN[combo % CHAIN.length];
      jas.play(MOVES[id].clip);
      jTarget = null;
    }
    combo++;
    jMove = id; jHitDone = false; jMoveT = 0; queued = false;
  }

  function startPaired(id: MoveId, s: Soldier, at = 0) {
    jas!.play(MOVES[id].clip, { snap: id === 'counter', at });
    // the soldier's clip shares the attacker's origin: put him on Jaspreet's root
    if (s === attackToken) { attackToken = null; tokenCool = 1.2; }
    const y = jas!.yaw, gap = MOVES[id].gap;
    s.a.group.position.copy(jas!.group.position).add(new THREE.Vector3(-Math.sin(y) * gap, 0, -Math.cos(y) * gap));
    s.a.yaw = y + Math.PI;
    s.a.play(MOVES[id].pair, { snap: true, at });
    s.st = 'react'; s.t = 0; s.glint.visible = false;
    jTarget = s;
  }

  function counter() {
    if (!jas || dead) return;
    const s = soldiers.find((x) => x === attackToken && x.hp > 0 && (x.st === 'tell' || (x.st === 'attack' && x.a.moveTime() < 0.5)));
    if (!s || (jMove && jMove !== 'a1' && jMove !== 'a2' && jMove !== 'a3' && jMove !== 'ender')) return;
    if (Math.hypot(s.a.group.position.x - jas.group.position.x, s.a.group.position.z - jas.group.position.z) > 4.5) return;
    faceToward(jas, s.a.worldHips(v2));
    s.hp = 0;
    startPaired('counter', s);
    jMove = 'counter'; jHitDone = false; jMoveT = 0; queued = false; combo = 0;
    hitstop = 0.06;
  }

  function dodge() {
    if (!jas || dead || dodgeT > 0 || dodgeCool > 0) return;
    if (jMove === 'counter' || jMove === 'kill') return;
    if (jTarget && jTarget.st === 'react' && jTarget.hp > 0) { jTarget.a.endMove(); jTarget.st = 'hold'; }
    jTarget = null;
    if (jas.busy) jas.endMove();
    jMove = null; queued = false; combo = 0; hurtT = 0;
    const d = inputDir();
    if (d) dodgeDir.copy(d); else dodgeDir.set(Math.sin(jas.yaw), 0, Math.cos(jas.yaw)); // back-step: facing is -Z
    dodgeT = 0.42; dodgeCool = 0.55;
    jas.yaw = look(dodgeDir.x, dodgeDir.z);
    jas.play('Dodge', { speed: 1.5 });
  }

  function hurtJaspreet(from: Soldier) {
    if (!jas || dead || dodgeT > 0) return;
    hp -= 1; hud(); shake = 0.25; hitstop = 0.05;
    burst(jas.worldHips(new THREE.Vector3()).add(new THREE.Vector3(0, 0.45, 0)), 18);
    jMove = null; queued = false; combo = 0;
    if (jTarget && jTarget.st === 'react' && jTarget.hp > 0) { jTarget.a.endMove(); jTarget.st = 'hold'; }
    jTarget = null;
    faceToward(jas, from.a.worldHips(v2));
    if (hp <= 0) {
      dead = true;
      jas.play('S_Kill_V01', { speed: 1 });
      setTimeout(() => ui.onDesync(), 2600);
      return;
    }
    jas.play(['S_Attack01_V01', 'S_Attack02_V01', 'S_Attack03_V01'][Math.floor(Math.random() * 3)], { speed: 1.3 });
    jMove = null; hurtT = 0.55;
  }
  let hurtT = 0;

  let padMag = 1;
  function inputDir(): THREE.Vector3 | null {
    padMag = 1;
    const f = (keys.has('w') || keys.has('arrowup') || keys.has('up') ? 1 : 0) - (keys.has('s') || keys.has('arrowdown') || keys.has('down') ? 1 : 0);
    const r = (keys.has('d') || keys.has('arrowright') || keys.has('right') ? 1 : 0) - (keys.has('a') || keys.has('arrowleft') || keys.has('left') ? 1 : 0);
    const pf = f || -pad.y, pr = r || pad.x;
    if (Math.hypot(pf, pr) < 0.2) return null;
    const fw = new THREE.Vector3(-Math.sin(camYaw), 0, -Math.cos(camYaw));
    const rt = new THREE.Vector3(Math.cos(camYaw), 0, -Math.sin(camYaw));
    const v = fw.multiplyScalar(pf).add(rt.multiplyScalar(pr));
    padMag = Math.min(1, v.length()); return v.normalize();
  }

  function updateJaspreet(dt: number) {
    if (!jas) return;
    if (hurtT > 0) { hurtT -= dt; if (hurtT <= 0 && !dead) jas.endMove(); }
    if (jMove) {
      jMoveT += dt;
      const m = MOVES[jMove];
      const t = jas.moveTime();
      if (!jHitDone && t >= m.hit) {
        jHitDone = true;
        if (jTarget) {
          const s = jTarget;
          s.hp -= jMove === 'counter' || jMove === 'kill' ? 99 : 1;
          const p = s.a.worldHips(new THREE.Vector3()).add(new THREE.Vector3(0, 0.4, 0));
          burst(p, s.hp <= 0 ? 44 : 26);
          hitstop = s.hp <= 0 ? 0.14 : 0.07; shake = s.hp <= 0 ? 0.3 : 0.15;
          if (s.hp <= 0) { kills++; hud(); }
        }
      }
      // chain: once the blade has landed, a queued press cuts into the next move
      const canChain = jHitDone && t >= m.hit + 0.12 && jMove !== 'counter' && jMove !== 'kill';
      if (queued && canChain) { jMove = null; strike(); return; }
      if (jas.moveLeft() <= 0.02 || (canChain && inputDir() && t > m.hit + 0.35)) {
        jas.endMove(); jMove = null; jTarget = null;
        if (!queued) combo = 0;
      }
      return;
    }
    dodgeCool -= dt;
    if (dodgeT > 0) {
      const k = dodgeT / 0.42; dodgeT -= dt;
      jas.group.position.addScaledVector(dodgeDir, 9.5 * k * dt);
      clampArena(jas.group.position);
      jas.yaw += angDiff(look(dodgeDir.x, dodgeDir.z), jas.yaw) * (1 - Math.exp(-dt * 30));
      if (dodgeT <= 0 && jas.moveName === 'Dodge') jas.endMove();
      return;
    }
    if (dead || hurtT > 0) return;
    const dir = inputDir();
    const run = keys.has('shift') || pad.run;
    if (dir) {
      const want = look(dir.x, dir.z);
      jas.yaw += angDiff(want, jas.yaw) * (1 - Math.exp(-dt * 12));
      const sp = (run ? 5.0 : 1.1) * (run ? 1 : Math.max(0.4, padMag));
      jas.group.position.addScaledVector(dir, sp * dt);
      clampArena(jas.group.position);
      jas.setGait(run ? 2 : 1);
      // game loops: walk 0.81 m/s, run 6.25 m/s at clip speed
      jas.loco[1].timeScale = sp / 0.81; jas.loco[2].timeScale = sp / 6.25;
    } else jas.setGait(0);
  }

  // ---------- soldiers ----------
  function updateSoldiers(dt: number) {
    if (!jas) return;
    const jp = jas.group.position;
    tokenCool -= dt;
    let alive = 0;
    const gone: Soldier[] = [];
    soldiers.forEach((s) => {
      const g = s.a.group.position;
      s.t += dt;
      const dx = jp.x - g.x, dz = jp.z - g.z, d = Math.hypot(dx, dz);
      const faceJ = () => { s.a.yaw += angDiff(look(dx, dz), s.a.yaw) * (1 - Math.exp(-dt * 8)); };
      if (s.st !== 'dead') alive++;
      switch (s.st) {
        case 'enter': {
          s.fade = Math.min(1, s.fade + dt * 1.2);
          s.a.model.traverse((o: any) => { if (o.isMesh) { o.material.opacity = s.fade; if (s.fade >= 1) o.material.transparent = false; } });
          if (s.fade >= 1) s.st = 'approach';
          s.a.setGait(0);
          break;
        }
        case 'approach':
        case 'hold': {
          if (dead) { s.a.setGait(0); faceJ(); break; }
          const mine = attackToken === s;
          const ringR = mine ? 1.6 : 3.4 + (s.slot % 3) * 0.5;
          faceJ();
          // spread around Jaspreet
          let px = 0, pz = 0;
          for (const o of soldiers) if (o !== s && o.st !== 'dead') {
            const ox = g.x - o.a.group.position.x, oz = g.z - o.a.group.position.z, od = Math.hypot(ox, oz);
            if (od < 1.4 && od > 1e-3) { px += (ox / od) * (1.4 - od); pz += (oz / od) * (1.4 - od); }
          }
          const want = d - ringR;
          if (Math.abs(want) > 0.25 && (!jMove || d > 3)) {
            const sp = want > 4 ? 4.2 : 1.5;
            s.a.loco[1].timeScale = 1.5 / 2.07; s.a.loco[2].timeScale = 4.2 / 6.25;
            const m = Math.sign(want) * Math.min(Math.abs(want), sp * dt);
            g.x += (dx / d) * m; g.z += (dz / d) * m;
            s.a.setGait(want > 4 ? 2 : want > 0 ? 1 : 0.6);
          } else s.a.setGait(0);
          g.x += px * dt * 3; g.z += pz * dt * 3;
          clampArena(g);
          s.st = Math.abs(want) <= 0.4 ? 'hold' : 'approach';
          if (!attackToken && tokenCool <= 0 && !jMove && hurtT <= 0 && d < 4.2) { attackToken = s; }
          if (mine && d < 1.95 && s.st === 'hold' && !jMove) { s.st = 'tell'; s.t = 0; s.glint.visible = true; }
          break;
        }
        case 'tell': {
          faceJ(); s.a.setGait(0);
          if (s.t > 0.45) {
            s.a.yaw = look(dx, dz);
            s.a.play('Attack01_V01', { speed: 1.05 });
            s.st = 'attack'; s.t = 0; s.hitDone = false;
          }
          break;
        }
        case 'attack': {
          const t = s.a.moveTime();
          s.glint.visible = t < 0.5;
          if (!s.hitDone && t >= 0.57) {
            s.hitDone = true;
            const p = s.a.worldHips(v1);
            const dd = Math.hypot(jp.x - p.x, jp.z - p.z);
            const ang = Math.abs(angDiff(look(jp.x - p.x, jp.z - p.z), s.a.yaw));
            if (dd < 2.0 && ang < 1.0 && !(jMove === 'counter' || jMove === 'kill')) hurtJaspreet(s);
          }
          if (s.a.moveLeft() <= 0.02) { s.a.endMove(); s.st = 'hold'; if (attackToken === s) { attackToken = null; tokenCool = rnd(0.8, 1.8); } }
          break;
        }
        case 'react': {
          if (s.a.moveLeft() <= 0.02) {
            if (s.hp <= 0) { s.st = 'dead'; s.t = 0; s.a.freeze(); s.glint.visible = false; }
            else { s.a.endMove(); s.st = 'hold'; }
          }
          break;
        }
        case 'dead': {
          if (s.t > 3.5) {
            const f = Math.max(0, 1 - (s.t - 3.5));
            s.a.model.traverse((o: any) => { if (o.isMesh) { o.material.transparent = true; o.material.opacity = f; } });
            if (f <= 0) { scene.remove(s.a.group, s.glint); gone.push(s); }
          }
          break;
        }
      }
      if (s.glint.visible) { s.a.worldHips(s.glint.position); s.glint.position.y += 1.15; s.glint.material.rotation += dt * 3; }
      // keep bodies apart from Jaspreet unless they're locked in a paired move
      if (s.st !== 'react' && s.st !== 'dead' && s.st !== 'attack' && jMove !== 'counter' && jMove !== 'kill') {
        if (d < 1.0 && d > 1e-3) { g.x -= (dx / d) * (1.0 - d); g.z -= (dz / d) * (1.0 - d); }
      }
      s.a.update(dt);
    });
    for (const s of gone) soldiers.splice(soldiers.indexOf(s), 1);
    if (alive === 0 && soldiers.every((s) => s.st === 'dead' && s.t > 1.5) && !dead) nextWave();
    if (attackToken && !soldiers.includes(attackToken)) attackToken = null;
  }

  // ---------- camera ----------
  function updateCamera(dt: number) {
    if (!jas) return;
    const h = jas.worldHips(v1);
    const tgt = v2.set(h.x, h.y + 0.55, h.z);
    camTarget.lerp(tgt, 1 - Math.exp(-dt * 8));
    // pull back a little when soldiers crowd in
    let near = 0; for (const s of soldiers) if (s.st !== 'dead' && s.a.group.position.distanceTo(jas.group.position) < 5) near++;
    const want = 3.4 + Math.min(near, 4) * 0.35 + (jMove === 'counter' || jMove === 'kill' ? -0.4 : 0);
    camDist += (want - camDist) * (1 - Math.exp(-dt * 3));
    const cp = Math.cos(camPitch);
    const ideal = new THREE.Vector3(camTarget.x + Math.sin(camYaw) * cp * camDist, camTarget.y + Math.sin(camPitch) * camDist, camTarget.z + Math.cos(camYaw) * cp * camDist);
    ideal.y = Math.max(0.35, ideal.y);
    camPos.lerp(ideal, 1 - Math.exp(-dt * 12));
    camera.position.copy(camPos);
    if (shake > 0) { camera.position.x += rnd(-1, 1) * shake * 0.08; camera.position.y += rnd(-1, 1) * shake * 0.08; shake = Math.max(0, shake - dt); }
    camera.lookAt(camTarget);
    sun.position.set(h.x + 6, 14, h.z + 8); sun.target.position.set(h.x, 0, h.z);
  }

  // ---------- loop ----------
  const clock = new THREE.Clock();
  let raf = 0, time = 0;
  function frame() {
    raf = requestAnimationFrame(frame);
    let dt = Math.min(clock.getDelta(), 1 / 20);
    time += dt;
    pollPad(dt);
    if (running && ready) {
      if (hitstop > 0) { hitstop -= dt; dt *= 0.06; }
      updateJaspreet(dt);
      jas?.update(dt);
      updateSoldiers(dt);
    } else if (jas) { jas.update(dt); }
    // sparks
    for (let i = 0; i < SPK; i++) {
      if (spkLife[i] > 0) {
        spkLife[i] -= dt; spkVel[i * 3 + 1] -= 9 * dt;
        spkPos[i * 3] += spkVel[i * 3] * dt; spkPos[i * 3 + 1] += spkVel[i * 3 + 1] * dt; spkPos[i * 3 + 2] += spkVel[i * 3 + 2] * dt;
        if (spkLife[i] <= 0) spkPos[i * 3 + 1] = -10;
      }
    }
    spkGeo.attributes.position.needsUpdate = true;
    for (let i = 0; i < moteN; i++) { motePos[i * 3 + 1] += dt * 0.25; if (motePos[i * 3 + 1] > 14) motePos[i * 3 + 1] = 0; }
    motesGeo.attributes.position.needsUpdate = true;
    (sky.material as THREE.ShaderMaterial).uniforms.t.value = time;
    if (!running && jas) camYaw += dt * 0.15;
    updateCamera(Math.max(dt, 1 / 240));
    render();
  }
  // ---------- controller (standard gamepad mapping) ----------
  // left stick move, right stick camera, Square/X strike, Triangle/Y counter,
  // Cross/A or Circle/B dodge, R2/RT or L3 run, Options/Start to enter or resynchronize
  function pollPad(dt: number) {
    const gp = Array.from(navigator.getGamepads?.() ?? []).find((g) => g && g.connected);
    if (!gp) { pad.x = pad.y = 0; pad.run = false; return; }
    const dz = (v: number) => (Math.abs(v) < 0.18 ? 0 : (v - Math.sign(v) * 0.18) / 0.82);
    pad.x = dz(gp.axes[0] ?? 0); pad.y = dz(gp.axes[1] ?? 0);
    const cx = dz(gp.axes[2] ?? 0), cy = dz(gp.axes[3] ?? 0);
    camYaw -= cx * dt * 2.6; camPitch = Math.min(1.0, Math.max(-0.15, camPitch + cy * dt * 1.6));
    const b = gp.buttons.map((x) => x.pressed);
    const hit = (i: number) => b[i] && !pad.prev[i];
    pad.run = !!(b[7] || b[10]);
    if (running) {
      if (hit(2)) strike();
      if (hit(3)) counter();
      if (hit(0) || hit(1)) dodge();
    }
    if (hit(9)) ui.onPadStart?.();
    pad.prev = b;
  }

  function render() { if (composer) composer.render(); else renderer.render(scene, camera); }
  raf = requestAnimationFrame(frame);

  // ---------- input ----------
  const ctrl = new AbortController(); const sig = { signal: ctrl.signal };
  const keyMap: Record<string, string> = {};
  window.addEventListener('keydown', (e) => {
    if (!running) return;
    const k = keyMap[e.key] ?? e.key.toLowerCase();
    if (['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' ', 'j', 'k', 'l', 'shift'].includes(k) || e.key === ' ') e.preventDefault();
    if (e.repeat) return;
    room.key(k, true);
  }, sig);
  window.addEventListener('keyup', (e) => room.key(keyMap[e.key] ?? e.key.toLowerCase(), false), sig);
  window.addEventListener('blur', () => keys.clear(), sig);
  canvas.addEventListener('contextmenu', (e) => e.preventDefault(), sig);
  canvas.addEventListener('dragstart', (e) => e.preventDefault(), sig);
  canvas.addEventListener('mousedown', (e) => {
    if (!running) return;
    if (document.pointerLockElement !== canvas) { canvas.requestPointerLock?.(); return; }
    if (e.button === 0) strike(); else if (e.button === 2) counter();
  }, sig);
  document.addEventListener('mousemove', (e) => {
    if (document.pointerLockElement !== canvas) return;
    camYaw -= e.movementX * 0.0032; camPitch = Math.min(1.0, Math.max(-0.15, camPitch + e.movementY * 0.0026));
  }, sig);
  // touch: drag on the canvas turns the camera
  let tId: number | null = null, tx = 0, ty = 0;
  canvas.addEventListener('pointerdown', (e) => { if (e.pointerType !== 'mouse') { tId = e.pointerId; tx = e.clientX; ty = e.clientY; } }, sig);
  canvas.addEventListener('pointermove', (e) => {
    if (e.pointerId !== tId) return;
    camYaw -= (e.clientX - tx) * 0.006; camPitch = Math.min(1.0, Math.max(-0.15, camPitch + (e.clientY - ty) * 0.004)); tx = e.clientX; ty = e.clientY;
  }, sig);
  canvas.addEventListener('pointerup', (e) => { if (e.pointerId === tId) tId = null; }, sig);

  function reset() {
    for (const s of soldiers) scene.remove(s.a.group, s.glint);
    soldiers.length = 0;
    hp = MAXHP; kills = 0; wave = 0; dead = false; dodgeT = 0; dodgeCool = 0; combo = 0; queued = false; jMove = null; jTarget = null; attackToken = null; tokenCool = 1.5; hurtT = 0;
    if (jas) { if (jas.busy) jas.endMove(); jas.group.position.set(0, 0, 0); jas.yaw = 0; jas.offset.set(0, 0, 0); }
    camYaw = 0; camPitch = 0.16;
    hud();
    nextWave();
  }

  if (ui.renderer) (globalThis as any).__room = { get jas() { return jas; }, soldiers, get st() { return { hp, kills, wave, jMove, combo, dead }; } };
  const room: Room = {
    start() { if (!ready) return; running = true; reset(); canvas.requestPointerLock?.(); },
    restart() { running = true; reset(); canvas.requestPointerLock?.(); },
    key(k, down) {
      if (down) {
        if (k === 'j' || k === 'attack') strike();
        else if (k === 'k' || k === 'counter') counter();
        else if (k === 'l' || k === ' ' || k === 'dodge') dodge();
        keys.add(k);
      } else keys.delete(k);
    },
    dispose() {
      cancelAnimationFrame(raf); ctrl.abort(); ro.disconnect();
      if (document.pointerLockElement === canvas) document.exitPointerLock();
      renderer.dispose();
    },
  };
  return room;
}
