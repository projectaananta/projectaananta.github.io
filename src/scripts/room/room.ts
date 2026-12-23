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
import { PAKV } from './pakver';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { createSfx } from './sfx';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';

const K = '79e66c96606d7311904df0b10f299117d36d6f623dbaef3bade7ef0f82b677b3'.match(/../g)!.map((h) => parseInt(h, 16));
const HIPS = 'b_ded10611';
const RHAND = 'b_75f94d30';
/** Syndicate's block-turns (FightNav_Soldier_Block_StrafeTurn), in place, + is to his left. from/to cut out the turn itself.
 * One set per stance (see Stance): TurnL_ as shipped, TurnS_ and TurnH_ mirrored in the legs for the right-foot-forward weapons. */
const BLOCK_TURNS = [
  { side: 'L45', deg: 45, from: 0.33, to: 0.62, speed: 1.6 }, { side: 'L90', deg: 90, from: 0.2, to: 0.6, speed: 1.7 },
  { side: 'L135', deg: 135, from: 0.12, to: 0.58, speed: 1.7 }, { side: 'L180', deg: 180, from: 0.3, to: 0.7, speed: 1.35 },
  { side: 'R45', deg: -45, from: 0.33, to: 0.62, speed: 1.6 }, { side: 'R90', deg: -90, from: 0.2, to: 0.6, speed: 1.7 },
  { side: 'R135', deg: -135, from: 0.12, to: 0.58, speed: 1.7 }, { side: 'R180', deg: -180, from: 0.3, to: 0.7, speed: 1.35 },
];
/** which foot leads. The knife, katar and spear clips start left foot forward (L, loco_Idle); Unity's sword (S) and mace (H) clips
 * start right foot forward, so those weapons wait in the game's own sword and heavy idles. Waiting in the knife idle
 * made him twist about 110 degrees into every talwar strike and parry, even with the guard straight ahead. */
type Stance = 'L' | 'S' | 'H';
const STANCE_IDLE: Record<Stance, string> = { L: 'loco_Idle', S: 'Idle_Sword', H: 'Idle_Heavy' };
/** clips that end right foot forward */
const RIGHT_FOOT = /^(U_Sword|U_Heavy|TurnS|TurnH|DodgeBackS|DodgeBackH)/;
const SPEED = 1.3; // fight clips a touch faster than game time
// The glide that brings a body onto its spot is a critically damped spring, not a plain exponential: the
// exponential starts at full speed (a strike's lunge covered 0.31 m in its first frame, 19 m/s), the spring
// starts from rest, speeds up and settles. Its rate is the actor's `ease` times this, which gives the same
// settling time (95% of the way by 3 / ease, so bodies still meet by the contact frame) at about 40% less peak speed.
const GLIDE_SPRING = 1.58;

// Paired moves. Each half of a paired clip is stored around its own character; pl is where the
// soldier's origin sits in Jaspreet's frame at the strike (game axes: x right, y forward, yaw in
// degrees), measured from the clips so Jaspreet's hand meets the soldier's chest on the hit frame.
// Directional strikes keep the soldier where he stands: Jaspreet turns and steps into him.
interface Pl { x: number; y: number; yaw: number }
interface Mv { clip: string; pair: string; hit: number; pl: Pl; late?: boolean; beats?: number[]; from?: number; to?: number }
const mv = (clip: string, hit: number, x: number, y: number, yaw: number, pair = 'S_' + clip): Mv => ({ clip, pair, hit, pl: { x, y, yaw } });
/** a strike with no paired guard clip in the game: he stands his ground and the hit reaction starts on contact */
const mvLate = (clip: string, hit: number, y: number, pair: string, x = 0, yaw = 180): Mv => ({ ...mv(clip, hit, x, y, yaw, pair), late: true });
const seg = (clip: string, from: number, to: number, hit: number, x: number, y: number, yaw: number, pair: string): Mv => ({ ...mvLate(clip, hit, y, pair, x, yaw), from, to });
interface Weapon {
  id: string; label: string; mesh: string;
  front: Mv[]; left: Mv[]; right: Mv[]; backLeft: Mv[]; backRight: Mv[];
  a2: Mv[]; a3: Mv[]; kill: Mv[]; counter: Mv[]; ender: Mv; step: string;
  /** Unity's parries leave the guard standing: the counter staggers him and the next strike kills */
  parry?: boolean;
  /** a weapon whose strikes are one long combo clip: each press plays the next blow in order */
  chain?: Mv[];
  stance?: Stance;
  /** degrees his hips lead past the guard as the parry opens: the step round ends there, so the parry picks up without a twist */
  lead?: number;
  /** counter kills that start from where the attacker stands: to his left, right or behind */
  counterDir?: { left?: Mv; right?: Mv; backLeft?: Mv; backRight?: Mv };
}
const WEAPONS: Weapon[] = [
  {
    parry: true,
    id: 'talwar', stance: 'S', lead: 28, label: 'Talwar', mesh: 'Jaspreet_talwar',
    front: [mv('U_Sword_Combo_01', 0.69, 0, 1.45, 180), mv('U_Sword_Combo_02', 0.65, 0, 1.4, 180), mv('U_Sword_Combo_03', 0.65, 0, 1.153, 180)],
    left: [mv('U_Sword_Combo_02', 0.65, 0, 1.4, 180)], right: [mv('U_Sword_Combo_03', 0.65, 0, 1.153, 180)], backLeft: [mv('U_Sword_Combo_04', 0.63, 0, 1.25, 180)], backRight: [mv('U_Sword_Combo_04', 0.63, 0, 1.25, 180)],
    a2: [mv('U_Sword_Combo_02', 0.65, 0, 1.4, 180), mv('U_Sword_Combo_04', 0.63, 0, 1.25, 180)],
    a3: [mv('U_Sword_Combo_03', 0.65, 0, 1.153, 180)],
    kill: [mv('U_Sword_Kill_Front_02', 0.8, 0, 2.0, 180), mv('U_Sword_Kill_Front_03', 0.97, 0, 1.95, 180), mv('U_Sword_Kill_Front_01', 0.63, 0, 1.85, 180)],
    counter: [mv('U_Sword_Parry_Front_UR', 0.33, 0, 1.55, 180)],
    ender: mv('U_Sword_Combo_05', 1.13, 0, 0.75, 180),
    step: 'Knife_Attack01_InitApp_V01',
  },
  {
    id: 'tegha', label: 'Tegha', mesh: 'Jaspreet_tegha',
    front: [mv('Attack01_V01', 0.65, 0, 1.353, 180), mv('Knife_Attack01_V02', 0.3, 0.026, 1.191, 180), mv('Knife_Attack01_V03', 0.67, -0.07, 1.582, 180), mv('Knife_Attack01_V04', 0.37, -0.007, 1.684, 180)],
    left: [mv('Knife_Attack01_Left_V01', 0.6, -1.563, 0.412, -105)],
    right: [mv('Knife_Attack01_Right_V01', 0.6, 1.552, 0.341, 105)],
    backLeft: [mv('Knife_Attack01_BackLeft_V01', 0.6, -0.904, -1.351, -35)],
    backRight: [mv('Knife_Attack01_BackRight_V01', 0.6, 0.779, -1.267, 35)],
    a2: [mv('Attack02_V01', 0.28, 0, 0.814, 180)],
    a3: [mv('Attack03_V01', 0.35, 0, 1.147, 180)],
    kill: [mv('Kill_V01', 0.87, -0.414, 1.137, -160), mv('Knife_Kill_V02', 0.87, -0.114, 1.626, -176), mv('Knife_Kill_V05', 0.56, 0, 1.5, 180)],
    counter: [mv('CounterKill_V01', 0.92, -0.676, 0.93, -139)],
    counterDir: {
      left: mv('Knife_CounterKill_Left_V01', 1.3, -1.434, 0.639, -99),
      right: mv('Knife_CounterKill_Right_V01', 0.5, 0.777, 0.346, 114),
      backLeft: mv('Knife_CounterKill_BackLeft_V01', 2.02, -0.632, -0.655, -44),
    },
    ender: mv('ComboEnder', 0.37, 0, 1.2, 180, ''),
    step: 'Knife_Attack01_InitApp_V01',
  },
  {
    id: 'katar', label: 'Katar', mesh: 'Jaspreet_katar',
    front: [mv('Knuckle_Attack01_V01', 0.65, 0.003, 1.807, 180)],
    left: [mv('Knuckle_Attack01_Left_V01', 0.33, -1.756, 0.406, -105.7)],
    right: [mv('Knuckle_Attack01_Right_V01', 0.63, 1.744, 0.344, 105)],
    backLeft: [mv('Knuckle_Attack01_BackLeft_V01', 0.63, -0.878, -1.43, -35)],
    backRight: [mv('Knuckle_Attack01_BackRight_V01', 0.63, 0.877, -1.458, 35)],
    a2: [mv('Knuckle_Attack02_V01', 0.28, 0, 1.1, 180)],
    a3: [mv('Knuckle_Attack03_V01', 0.33, 0, 1.4, 180)],
    kill: [mv('Knuckle_Kill_V01', 0.56, 0, 1.3, 180), mv('Knuckle_CounterKill_V01', 3.3, -0.101, 1.446, -166)],
    counter: [mv('Knuckle_CounterKill_V01', 3.3, -0.101, 1.446, -166)],
    ender: mv('Knuckle_ComboEnder', 0.37, 0, 1.2, 180, ''),
    step: 'Knuckle_Attack01_InitApp_V01',
  },
  {
    parry: true,
    id: 'nagni', lead: 118, label: 'Nagni barsha', mesh: 'Jaspreet_nagni',
    front: [mv('U_Long_Combo_01', 0.37, 0, 2.05, 180), mv('U_Long_Combo_02', 0.84, 0, 1.85, 180)],
    left: [mv('U_Long_Combo_02', 0.84, 0, 1.85, 180)], right: [mv('U_Long_Combo_03', 1.26, 0, 1.8, 180)], backLeft: [mv('U_Long_Combo_05', 0.33, 0, 2.35, 180)], backRight: [mv('U_Long_Combo_05', 0.33, 0, 2.35, 180)],
    a2: [mv('U_Long_Combo_03', 1.26, 0, 1.8, 180)],
    a3: [mv('U_Long_Combo_05', 0.33, 0, 2.35, 180)],
    kill: [mv('U_Long_Kill_Front_01', 0.92, -0.326, 1.536, -168), mv('U_Long_Kill_Front_03', 0.82, 0, 2.0, 180)],
    counter: [mv('U_Long_PerfectParry_VsSword_Front_UR', 0.37, 0.45, 0.721, 123)],
    ender: mv('U_Long_Combo_01', 0.37, 0, 2.05, 180),
    step: 'Knife_Attack01_InitApp_V01',
  },
  {
    parry: true,
    id: 'gada', stance: 'H', lead: 65, label: 'Gada', mesh: 'Jaspreet_gada',
    front: [mvLate('U_Heavy_Combo_Finisher_01', 0.9, 1.446, 'S_U_Heavy_Combo_01', 0.101, 176)],
    // Unity's heavy set: Finisher_02 has no swing in it (measured weapon speed never passes 7 m/s), so only 01 and 03 strike
    left: [mvLate('U_Heavy_Combo_Finisher_03', 0.65, 1.333, 'S_U_Heavy_Combo_03', 0.709, 132)], right: [mvLate('U_Heavy_Combo_Finisher_01', 0.9, 1.446, 'S_U_Heavy_Combo_01', 0.101, 176)], backLeft: [mvLate('U_Heavy_Combo_Finisher_03', 0.65, 1.333, 'S_U_Heavy_Combo_03', 0.709, 132)], backRight: [mvLate('U_Heavy_Combo_Finisher_03', 0.65, 1.333, 'S_U_Heavy_Combo_03', 0.709, 132)],
    a2: [mvLate('U_Heavy_Combo_Finisher_01', 0.9, 1.446, 'S_U_Heavy_Combo_02', 0.101, 176)],
    a3: [mvLate('U_Heavy_Combo_Finisher_03', 0.65, 1.333, 'S_U_Heavy_Combo_03', 0.709, 132)],
    kill: [mv('U_Heavy_Kill_Front_01', 0.62, 0.219, 1.555, 152)],
    counter: [mv('U_HeavyVsSword_Perfect_Parry_Front_UR', 0.65, 0.568, 1.068, 152)],
    ender: mvLate('U_Heavy_Combo_Finisher_01', 0.9, 1.446, 'S_U_Heavy_Combo_01', 0.101, 176),
    // Unity gives the player no single mace swings, only long finishers: Finisher_01's three blows play in order,
    // each press carrying on from where the last ended, and Finisher_03's spin closes the combo
    chain: [
      seg('U_Heavy_Combo_Finisher_01', 0, 0.64, 0.33, -0.383, 1.336, -164, 'S_U_Heavy_Combo_01'),
      seg('U_Heavy_Combo_Finisher_01', 0.64, 1.28, 0.96, 0.114, 1.626, 176, 'S_U_Heavy_Combo_02'),
      seg('U_Heavy_Combo_Finisher_01', 1.28, 2.6, 1.68, -0.139, 1.985, -176, 'S_U_Heavy_Combo_01'),
      seg('U_Heavy_Combo_Finisher_03', 0, 1.75, 1.02, 0.426, 2.005, 168, 'S_U_Heavy_Combo_03'),
    ],
    step: 'Knife_Attack01_InitApp_V01',
  },
];
// extra contacts inside long kills and counters (measured blade-to-body minima): each gets a small hit,
// and in a counter the first one is the steel-on-steel clash
const BEATS: Record<string, number[]> = {"U_Sword_Kill_Front_02": [0.82], "U_Sword_Kill_Front_03": [1.0], "U_Sword_Kill_Front_01": [0.65, 1.0, 1.26, 1.52], "U_Sword_Parry_Front_UR": [0.37], "Kill_V01": [1.24, 1.58], "Knife_Kill_V02": [1.91], "Knife_Kill_V05": [0.67], "CounterKill_V01": [0.63, 1.15, 1.43], "Knuckle_Kill_V01": [1.41], "Knuckle_CounterKill_V01": [4.03, 4.46], "U_Long_Kill_Front_01": [1.62], "U_Long_Kill_Front_03": [0.82, 1.84], "U_Long_PerfectParry_VsSword_Front_UR": [0.56], "U_Heavy_Kill_Front_01": [1.0, 1.67, 2.58, 2.86], "U_Heavy_Kill_Front_02": [2.82], "U_HeavyVsSword_Perfect_Parry_Front_UR": []};
for (const w of WEAPONS) for (const m of [...w.kill, ...w.counter]) {
  const b = (BEATS[m.clip] ?? []).filter((t) => Math.abs(t - m.hit) > 0.1);
  m.beats = b;
}
/** guards' own sword attacks (Unity sword set), hit = clip time of the blow */
/** death clips whose hips snap back up near the end: hold the body at this clip time */
// measured by fight/br/deathsnap.mjs: the clip time where each guard death snaps his hips back up, less a frame or two
const DEATH_END: Record<string, number> = { S_Knife_Kill_V02: 3.4, S_U_Sword_Kill_Front_02: 3.28, S_U_Sword_Kill_Front_03: 3.28, S_Kill_V01: 3.17, S_Knife_Kill_V05: 2.42, S_CounterKill_V01: 3.12, S_Knuckle_Kill_V01: 2.1, S_Knuckle_CounterKill_V01: 4.25, S_U_Long_Kill_Front_01: 3.28, S_U_Heavy_Kill_Front_01: 2.4 };
// a mix of cuts, a heavy overhead and a pommel punch, so the fights don't settle into one rhythm
const GUARD_ATK = [{ clip: 'U_Sword_Combo_01', hit: 0.69 }, { clip: 'U_Sword_Combo_02', hit: 0.65 }, { clip: 'U_Sword_Combo_04', hit: 0.63 },
  { clip: 'U_Sword_Combo_03', hit: 0.65 }, { clip: 'U_Sword_Combo_05', hit: 1.13, dmg: 2 }, { clip: 'Knuckle_Attack01_V01', hit: 0.65 }, { clip: 'Attack01_V01', hit: 0.65 }];
type MoveId = 'a1' | 'a2' | 'a3' | 'kill' | 'counter' | 'ender';
const CHAIN: MoveId[] = ['a1', 'a2', 'a3'];
const pick = <T,>(a: T[]) => a[Math.floor(Math.random() * a.length)];
/** weighted pick that avoids the last clips played, so kills and strikes don't repeat back to back */
const recentClips: string[] = [];
function pickFresh(a: Mv[]): Mv {
  if (a.length <= 1) return a[0];
  const w = a.map((m) => (m.clip === recentClips[0] ? 0.05 : m.clip === recentClips[1] ? 0.35 : 1));
  let r = Math.random() * w.reduce((x, y) => x + y, 0);
  for (let i = 0; i < a.length; i++) { r -= w[i]; if (r <= 0) return a[i]; }
  return a[a.length - 1];
}
function noteClip(c: string) { recentClips.unshift(c); recentClips.length = Math.min(recentClips.length, 3); }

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
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: buf.slice(0, 12) }, k, buf.slice(12));
  const head = new Uint8Array(plain, 0, 2);
  if (head[0] !== 0x1f || head[1] !== 0x8b) return plain;
  // packed with gzip before encryption: unpack in memory
  return new Response(new Blob([plain]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
}
/**
 * The Royal Guard's own sword: a slim, slightly curved 1820s infantry sabre with a brass stirrup hilt,
 * built in the talwar's grip frame so it sits in the guards' hands exactly where the talwar did.
 * Reads the talwar's own axes: longest = blade line, the end with the widest cross-section = hilt,
 * the blade's wider side = edge direction.
 */
function sabreFrom(tal: THREE.Object3D, kind: 'sabre' | 'rifle' = 'sabre'): THREE.Object3D | null {
  const mesh = ((tal as any).isMesh ? tal : tal.getObjectByProperty('isMesh', true)) as THREE.Mesh | undefined;
  if (!mesh) return null;
  const pa = mesh.geometry.attributes.position as THREE.BufferAttribute;
  const pts: THREE.Vector3[] = []; for (let i = 0; i < pa.count; i++) pts.push(new THREE.Vector3().fromBufferAttribute(pa, i));
  const box = new THREE.Box3().setFromPoints(pts), size = box.getSize(new THREE.Vector3());
  const ax = size.x >= size.y && size.x >= size.z ? 0 : size.y >= size.z ? 1 : 2;
  const X = new THREE.Vector3().setComponent(ax, 1);
  const lo = box.min.getComponent(ax), hi = box.max.getComponent(ax), L = hi - lo;
  const others = [0, 1, 2].filter((k) => k !== ax);
  // cross-section spread near each end: the hilt (guard) end is the wider one
  const spread = (a: number, b: number) => { const q = pts.filter((v) => { const u = (v.getComponent(ax) - lo) / L; return u >= a && u <= b; }); if (!q.length) return 0; const bb = new THREE.Box3().setFromPoints(q).getSize(new THREE.Vector3()); return bb.getComponent(others[0]) + bb.getComponent(others[1]); };
  // hilt end: the end nearest the hand (the grip sits at the hand bone's origin). A talwar flares toward
  // its tip, so the wider-end test alone put the guards' sabres in their fists blade-down.
  tal.updateMatrix(); mesh.updateMatrix();
  const toHand = (mesh === tal ? tal.matrix.clone() : tal.matrix.clone().multiply(mesh.matrix)).invert();
  const hp = new THREE.Vector3().applyMatrix4(toHand).getComponent(ax);
  const hiltAtLo = Math.abs(hp - lo) !== Math.abs(hp - hi) ? Math.abs(hp - lo) < Math.abs(hp - hi) : spread(0, 0.22) > spread(0.78, 1);
  if (hiltAtLo) {} else X.negate();
  // guard position: the widest slice within the hilt end
  let gU = 0.15, best = -1;
  for (let u = 0.02; u < 0.3; u += 0.02) { const uu = hiltAtLo ? u : 1 - u - 0.02; const w = spread(uu, uu + 0.02); if (w > best) { best = w; gU = hiltAtLo ? u : 1 - u; } }
  const guardPos = new THREE.Vector3(); { const bc = box.getCenter(new THREE.Vector3()); guardPos.copy(bc).setComponent(ax, lo + L * gU); }
  // the fist closes on the blade line where the wrist projects onto it: put the grip there, the guard just ahead
  // the talwar's widest slice is its disc pommel, not its guard: seat the sabre's grip over the talwar's
  // grip instead (butt end + 0.13 m toward the blade), so the fist closes on leather, not on the blade
  if (kind === 'sabre') guardPos.setComponent(ax, (hiltAtLo ? lo : hi) + 0.13 * X.getComponent(ax));
  // blade width direction: the larger spread of the mid blade
  const mid = pts.filter((v) => { const u = (v.getComponent(ax) - lo) / L; return u > 0.45 && u < 0.7; });
  const mb = new THREE.Box3().setFromPoints(mid.length ? mid : pts).getSize(new THREE.Vector3());
  const wAx = mb.getComponent(others[0]) >= mb.getComponent(others[1]) ? others[0] : others[1];
  const Y = new THREE.Vector3().setComponent(wAx, 1), Z = X.clone().cross(Y).normalize();
  const steel = new THREE.MeshStandardMaterial({ color: 0xd6d9dd, metalness: 0.75, roughness: 0.36, envMapIntensity: 1.0 });
  const brass = new THREE.MeshStandardMaterial({ color: 0xa98444, metalness: 0.85, roughness: 0.42, envMapIntensity: 0.45 });
  const leather = new THREE.MeshStandardMaterial({ color: 0x1a1412, metalness: 0, roughness: 0.75 });
  const g = new THREE.Group();
  if (kind === 'rifle') {
    // Brown Bess: 1.0 m barrel over a walnut stock, held at the wrist of the stock like a pistol grip
    const iron = new THREE.MeshStandardMaterial({ color: 0x4a4b4e, metalness: 0.8, roughness: 0.42, envMapIntensity: 0.6 });
    const walnut = new THREE.MeshStandardMaterial({ color: 0x4a2c18, metalness: 0, roughness: 0.62 });
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.014, 1.0, 10), iron); barrel.rotation.z = -Math.PI / 2; barrel.position.set(0.5, 0.03, 0); g.add(barrel);
    const fore = new THREE.Mesh(new THREE.BoxGeometry(0.78, 0.035, 0.034), walnut); fore.position.set(0.36, 0.008, 0); g.add(fore);
    const butt = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.11, 0.042), walnut); butt.position.set(-0.2, -0.035, 0); butt.rotation.z = 0.18; g.add(butt);
    const lock = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.03, 0.045), brass); lock.position.set(0.02, 0.02, 0); g.add(lock);
    const muz = new THREE.Object3D(); muz.name = 'Muzzle'; muz.position.set(1.0, 0.03, 0); g.add(muz);
    g.traverse((o: any) => { if (o.isMesh) o.castShadow = true; });
    const M2 = new THREE.Matrix4().makeBasis(X, Y, Z).setPosition(guardPos);
    const h2 = new THREE.Group(); h2.add(g); g.applyMatrix4(M2);
    h2.position.copy(tal.position); h2.quaternion.copy(tal.quaternion); h2.scale.copy(tal.scale); h2.name = 'Guard_rifle';
    return h2;
  }
  const g2 = makeSabre();
  // into the talwar's frame: grip end at the talwar's guard, blade along its blade line
  const M = new THREE.Matrix4().makeBasis(X, Y, Z).setPosition(guardPos);
  const holder = new THREE.Group(); holder.add(g2); g2.applyMatrix4(M);
  holder.position.copy(tal.position); holder.quaternion.copy(tal.quaternion); holder.scale.copy(tal.scale);
  holder.name = 'Guard_sabre';
  return holder;
}
/** The Royal Guard's sabre in its own frame: blade along +x from the guard at 0, edge toward -y, grip centre at x -0.075. */
function makeSabre(): THREE.Group {
  const steel = new THREE.MeshStandardMaterial({ color: 0xe9edf1, metalness: 0.35, roughness: 0.26, emissive: 0x2a2d31 });
  const brass = new THREE.MeshStandardMaterial({ color: 0xc19a52, metalness: 0.45, roughness: 0.4, emissive: 0x1c1408 });
  const leather = new THREE.MeshStandardMaterial({ color: 0x2a1f1a, metalness: 0, roughness: 0.75 });
  const g = new THREE.Group();
  // blade: 0.80 m, 32 mm at the root tapering to a point, 35 mm of curve toward the back
  const bl = 0.8, sh = new THREE.Shape(), N = 24;
  const curve = (u: number) => 0.035 * Math.sin(u * Math.PI * 0.5) * u;
  const wid = (u: number) => 0.032 * (1 - 0.35 * u) * (u > 0.88 ? (1 - u) / 0.12 : 1);
  sh.moveTo(0, -0.016);
  for (let i = 0; i <= N; i++) { const u = i / N; sh.lineTo(u * bl, curve(u) - wid(u) / 2); }
  for (let i = N; i >= 0; i--) { const u = i / N; sh.lineTo(u * bl, curve(u) + wid(u) / 2); }
  const bg = new THREE.ExtrudeGeometry(sh, { depth: 0.005, bevelEnabled: true, bevelThickness: 0.0015, bevelSize: 0.0012, bevelSegments: 1 });
  bg.translate(0, 0, -0.0025);
  g.add(new THREE.Mesh(bg, steel));
  // grip and pommel
  const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.016, 0.13, 10), leather); grip.rotation.z = Math.PI / 2; grip.position.x = -0.075; g.add(grip);
  const pom = new THREE.Mesh(new THREE.SphereGeometry(0.019, 10, 8), brass); pom.position.x = -0.145; g.add(pom);
  // stirrup guard: crossbar plus a knuckle bow from the guard to the pommel
  const cross = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.09, 0.018), brass); cross.position.set(-0.008, -0.01, 0); g.add(cross);
  const bow = new THREE.Mesh(new THREE.TorusGeometry(0.072, 0.005, 6, 18, Math.PI), brass); bow.position.set(-0.075, -0.045, 0); bow.rotation.z = Math.PI; g.add(bow);
  g.traverse((o: any) => { if (o.isMesh) { o.castShadow = true; o.frustumCulled = false; } });
  return g;
}
/**
 * Sabre for a guard's own right hand, in the hand bone's frame (game rig: fingers run +x, the knuckle line
 * runs along z with the thumb at +z, the palm faces +y). The grip centre sits on the game's weapon bone
 * (the grip point the game hangs swords on) and the blade leaves the fist past the thumb, edge toward the fingers.
 */
function guardSabre(hand: THREE.Object3D): THREE.Object3D {
  const s = makeSabre();
  const wb = hand.getObjectByName('b_3fb256e5');
  const F = wb ? wb.position.clone() : new THREE.Vector3(0.072, 0.021, 0.015);
  const X = new THREE.Vector3(0, 0, 1), Y = new THREE.Vector3(1, 0, 0), Z = X.clone().cross(Y);
  const M = new THREE.Matrix4().makeBasis(X, Y, Z).setPosition(F.clone().addScaledVector(X, 0.075));
  const holder = new THREE.Group(); holder.add(s); s.applyMatrix4(M); holder.name = 'Guard_sabre';
  return holder;
}
const parse = (data: ArrayBuffer) => new Promise<any>((res, rej) => new GLTFLoader().parse(data, '', res, rej));

const v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), q1 = new THREE.Quaternion(), q2 = new THREE.Quaternion();
// hipsYaw's own scratch: it runs inside play() and endMove(), whose callers may be holding v1 or q2
const vYaw = new THREE.Vector3(), qYaw = new THREE.Quaternion();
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
  /** the correction update() added to the root bone to pin the hips (root's parent space): taken back off before the
   * mixer runs. Resetting the root to its rest pose instead broke three.js's change check: the mixer only writes a
   * bone when its value differs from the one it wrote last frame, so on any frame a clip's root held still (the first
   * 0.033 s of every clip, held poses) the root stayed at rest and the body popped 18 cm up for that frame. Every
   * clip in both packs animates the root, so the mixer's last value is always the right base. */
  pin = new THREE.Vector3();
  /** take the pin off the root, leaving the mixer's own value */
  unpin() {
    this.root.position.sub(this.pin); this.pin.set(0, 0, 0);
    // same trap for the rotations: the pose fade and the foot lock write on top of the mixer's values, and on a frame where
    // the clip holds still (every clip's first 0.033 s) the mixer didn't rewrite them, so the fade was applied twice and
    // the feet leapt 40 cm up and back in one frame at the start of a move
    if (this.rawOK) { for (let i = 0; i < this.bones.length; i++) this.bones[i].quaternion.copy(this.raw[i]); this.hips.quaternion.copy(this.rawHip); }
  }
  raw: THREE.Quaternion[] = [];
  rawHip = new THREE.Quaternion();
  rawOK = false;
  /** advance the clips and remember the mixer's own rotations, before anything is layered on them */
  mix(dt: number) {
    this.mixer.update(dt);
    if (this.raw.length !== this.bones.length) this.raw = this.bones.map(() => new THREE.Quaternion());
    for (let i = 0; i < this.bones.length; i++) this.raw[i].copy(this.bones[i].quaternion);
    this.rawHip.copy(this.hips.quaternion); this.rawOK = true;
  }
  acts = new Map<string, THREE.AnimationAction>();
  loco: THREE.AnimationAction[] = [];
  locoT = [1, 0, 0];
  move: THREE.AnimationAction | null = null;
  moveName = '';
  anchor = new THREE.Vector2();
  rest = new THREE.Vector2();
  refQ = new THREE.Quaternion();
  refQInv = new THREE.Quaternion();
  prev: THREE.Vector2 | null = null;
  offset = new THREE.Vector3();
  yawOff = 0;
  /** the glide's speed (see GLIDE_SPRING), world units and radians per second */
  offVel = new THREE.Vector3();
  yawVel = 0;
  /** stop any glide where it is: the body stands exactly on its spot */
  stopGlide() { this.offset.set(0, 0, 0); this.offVel.set(0, 0, 0); this.yawOff = 0; this.yawVel = 0; }
  /** how fast the visual offset closes; paired moves set it so bodies meet by the contact frame */
  ease = 7;
  /** move the logical character but keep the body where it is on screen; it glides over after */
  shiftTo(x: number, z: number, yaw: number) {
    const g = this.group.position;
    this.offset.x += g.x - x; this.offset.z += g.z - z;
    this.yawOff += angDiff(this.yaw + this.yawOff, yaw) - this.yawOff;
    g.x = x; g.z = z; this.yaw = yaw;
    this.syncInner();
  }
  /** keep the visual offset in world terms whenever the group's yaw or offset changes */
  syncInner() {
    this.inner.position.copy(this.offset).applyAxisAngle(UP, -this.yaw);
    this.inner.rotation.y = this.yawOff;
    this.group.updateMatrixWorld(true);
  }

  constructor(public model: THREE.Object3D, clips: THREE.AnimationClip[], prefix: string) {
    model.traverse((o: any) => {
      if (o.isMesh) {
        o.castShadow = true; o.receiveShadow = true; o.frustumCulled = false;
        if (o.isSkinnedMesh) eightWeights(o);
        // fur, beard and lash cards: cut the alpha instead of blending it, or their white
        // transparent pixels show as a halo against the room
        const m = o.material;
        if (m.transparent) { m.transparent = false; m.alphaTest = m.name === 'F_fur' ? 0.22 : 0.45; m.depthWrite = true; m.userData.cut = true; }
        // the bearskin shell uses the uniform atlas, which reads pale grey under the room's light
        if (o.name === 'Soldier_hat') { o.material = m.clone(); o.material.color.setHex(0x2a2828); }
        // beard and moustache baked with a flat tan placeholder map: drop it and shade them as dark, soft hair
        if (o.name === 'Jaspreet_beard' || o.name === 'Jaspreet_mous') {
          const h = m.clone(); h.map = null; h.color.setHex(0x0d0a08); h.roughness = 1; h.metalness = 0;
          h.envMapIntensity = 0.05; h.needsUpdate = true; o.material = h;
        }
        // eye cover baked with a blue-violet atlas: render it as a clear wet film over the iris
        if (m.name === 'J_68400282847') {
          const c = m.clone(); c.map = null; c.color.setHex(0xffffff); c.transparent = true; c.opacity = 0.0; c.visible = false;
          c.depthWrite = false; c.roughness = 0.04; c.metalness = 0; c.alphaTest = 0; c.needsUpdate = true; o.material = c;
        }
        if (m.name === 'F_fur') { m.map = null; m.normalMap = null; m.alphaTest = 0; m.roughness = 0.95; m.color.setHex(0x161414); m.needsUpdate = true; } // the hair atlas decodes pale in the browser: the cards read as a solid black bearskin // bearskin: no glossy speckle
      }
    });
    this.hips = model.getObjectByName(HIPS)!;
    this.root = this.hips.parent!;
    // the root and hips carry the body's facing: blending them across a cut turns the body twice (the glide turns it too) and spins him
    model.traverse((o: any) => { if (o.isBone && o !== this.hips && o !== this.root && !o.getObjectById(this.hips.id)) this.bones.push(o); });
    this.inner.add(model); this.group.add(this.inner);
    this.mixer = new THREE.AnimationMixer(model);
    // actions are made on first use (see action()): making all 146 up front cost 11 ms per guard, the bulk of a wave's spawn hitch
    for (const c of clips) this.clips.set(c.name, c);
    this.loco = ['loco_Idle', 'loco_Walk', 'loco_Run'].map((n) => {
      const a = this.action(prefix + n) ?? this.action(n)!;
      a.setLoop(THREE.LoopRepeat, Infinity); a.play(); return a;
    });
    this.loco.forEach((a, i) => a.setEffectiveWeight(i === 0 ? 1 : 0));
    this.mix(0);
    this.group.updateMatrixWorld(true);
    const h = this.hipsLocal();
    this.rest.set(h.x, h.z); this.anchor.copy(this.rest);
    this.refQ.copy(this.hipsQ()); this.refQInv.copy(this.refQ).invert();
  }

  // inertialization (Bollo, GDC 2016): a hard cut keeps the old pose as a per-bone offset that decays
  // with a 0.1 s halflife, so snapped moves never pop
  bones: THREE.Object3D[] = [];
  inertQ: THREE.Quaternion[] | null = null;
  inertT = 0;
  grabPose() { this.cutY = this.root.position.y; return this.bones.map((b) => b.quaternion.clone()); }
  /** the hips' tilt (not their facing: keepFacing and the glide own that) also fades from the old pose. Without it a cut
   * into a clip whose hips lean differently swung both legs at once and threw the feet up to a metre in one frame. */
  preHW = new THREE.Quaternion();
  hipInertQ: THREE.Quaternion | null = null;
  startHipInertia() {
    this.group.updateMatrixWorld(true);
    const d = this.preHW.clone().multiply(this.hips.getWorldQuaternion(new THREE.Quaternion()).invert()).normalize();
    if (d.w < 0) d.set(-d.x, -d.y, -d.z, -d.w);
    const tw = new THREE.Quaternion(0, d.y, 0, d.w); if (tw.lengthSq() < 1e-9) { this.hipInertQ = null; return; }
    this.hipInertQ = d.multiply(tw.normalize().invert()).normalize();
    this.applyHipInertia(Math.exp((-0.6931 * this.inertT) / 0.1));
  }
  applyHipInertia(k: number) {
    if (!this.hipInertQ) return;
    this.group.updateMatrixWorld(true);
    const hw = this.hips.getWorldQuaternion(new THREE.Quaternion()), pw = this.hips.parent!.getWorldQuaternion(new THREE.Quaternion());
    this.hips.quaternion.copy(pw.invert().multiply(q1.identity().slerp(this.hipInertQ, k).multiply(hw))).normalize();
    this.hips.updateMatrixWorld(true);
  }
  /** the root's height also fades from the old pose (its rotation doesn't: that carries the facing). Without it the
   * hips dropped up to 14 cm in one frame on a cut into a crouched move, and the legs, still fading from the old
   * pose, pushed the feet into the floor. cutY: root height when the pose was grabbed; inertY: old minus new. */
  cutY = 0;
  inertY = 0;
  inertYNow = 0;
  startInertia(pre: THREE.Quaternion[]) {
    this.inertQ = this.bones.map((b, i) => { const d = pre[i].clone().multiply(b.quaternion.clone().invert()).normalize(); return d.w < 0 ? d.set(-d.x, -d.y, -d.z, -d.w) : d; });
    this.inertT = 0;
    this.inertY = this.cutY - this.root.position.y;
    this.applyInertia(0);
    // now as well, so the hips measured right after a cut stand where they were (update() keeps it in the pin)
    this.root.position.y += this.inertYNow; this.pin.y += this.inertYNow;
  }
  applyInertia(dt: number) {
    if (!this.inertQ) { this.inertYNow = 0; return; }
    this.inertT += dt;
    const k = Math.exp((-0.6931 * this.inertT) / 0.1);
    if (k < 0.01) { this.inertQ = null; this.hipInertQ = null; this.inertYNow = 0; return; }
    this.inertYNow = this.inertY * k;
    for (let i = 0; i < this.bones.length; i++) this.bones[i].quaternion.premultiply(q1.identity().slerp(this.inertQ[i], k)).normalize();
    if (dt > 0) this.applyHipInertia(k);
  }

  /** the hips' orientation when he stands facing dead ahead, left foot and right foot forward: what a clip's end is measured against */
  refL: THREE.Quaternion | null = null;
  refR: THREE.Quaternion | null = null;
  stance: Stance = 'L';
  /** wait in another idle from now on, stepping into it from the live pose */
  setStance(st: Stance) {
    const a = this.action(STANCE_IDLE[st]);
    if (st === this.stance || !a || this.frozen) return;
    if (this.move) this.endMove(true);
    this.refL ??= this.refQ.clone();
    const before = this.worldHips(new THREE.Vector3()), pre = this.grabPose(); this.hips.getWorldQuaternion(this.preHW);
    this.loco[0].stop(); this.stance = st;
    a.reset(); a.setLoop(THREE.LoopRepeat, Infinity); a.play(); this.loco[0] = a;
    this.locoT = [1, 0, 0]; this.loco.forEach((l, i) => l.setEffectiveWeight(i === 0 ? 1 : 0));
    this.unpin(); this.mix(0); this.group.updateMatrixWorld(true);
    const h = this.hipsLocal(); this.rest.set(h.x, h.z); this.anchor.copy(this.rest); this.prev = null;
    this.refQ.copy(this.hipsQ()); this.refQInv.copy(this.refQ).invert();
    if (st !== 'L') this.refR = this.refQ.clone();
    this.startInertia(pre); this.pinNow();
    this.offset.add(before.sub(this.worldHips(new THREE.Vector3())).setY(0));
    this.syncInner();
    this.startHipInertia();
  }

  /** every clip this actor can play, by name (a later clip with the same name wins, as before) */
  clips = new Map<string, THREE.AnimationClip>();
  action(name: string) {
    let a = this.acts.get(name);
    if (!a) { const c = this.clips.get(name); if (!c) return null; a = this.mixer.clipAction(c); this.acts.set(name, a); }
    return a;
  }
  addClips(clips: THREE.AnimationClip[]) { for (const c of clips) if (!this.clips.has(c.name)) this.clips.set(c.name, c); }

  /** hips in the inner frame; the same vector every call (read it before calling again) */
  hipsLocal() { this.hips.getWorldPosition(this.hl); return this.inner.worldToLocal(this.hl); }
  hl = new THREE.Vector3();
  hipsQ() {
    this.inner.getWorldQuaternion(q1); this.hips.getWorldQuaternion(q2);
    return q1.invert().multiply(q2).clone();
  }
  worldHips(out = new THREE.Vector3()) { return this.hips.getWorldPosition(out); }
  /** which way the hips face, as their twist about the world's up axis, or null when he's down (twist means little then) */
  hipsYaw() {
    this.group.updateMatrixWorld(true);
    if (this.hips.getWorldPosition(vYaw).y < 0.5) return null;
    // facing = the hips' turn away from their rest pose, not the raw bone rotation: the hips bone is tilted in the rig, so
    // its raw yaw read 100 degrees off in the parry's opening pose, and keepFacing then spun him that far to "keep" it
    const hq = this.hipsQ().multiply(this.refQInv);
    this.inner.getWorldQuaternion(qYaw).multiply(hq);
    return 2 * Math.atan2(qYaw.y, qYaw.w);
  }
  /** after a cut, turn the body back to the facing it had (`before`, from hipsYaw) and let the glide turn it out:
   * the root and hips stay out of the pose fade (their rotation carries the facing), so a cut turned the body to the
   * new clip's facing in one frame, up to 90 degrees. Same idea as the position offset the cut keeps. */
  keepFacing(before: number | null, pivotAtAnchor = false) {
    const after = this.hipsYaw();
    if (before === null || after === null) return;
    // the turn is about the group's origin, and the hips can stand half a metre from it: put back the
    // sideways shift the turn gives them, so he turns where he stands (it glides out with the turn).
    // After a keepAnchor cut the hips are about to be pinned to the anchor, so that's the point to turn about
    const pivot = () => (pivotAtAnchor ? this.inner.localToWorld(new THREE.Vector3(this.anchor.x, 0, this.anchor.y)) : this.worldHips(new THREE.Vector3()));
    const at = pivot();
    this.yawOff += angDiff(before, after);
    this.syncInner();
    this.offset.add(at.sub(pivot()).setY(0));
    this.syncInner();
  }
  get yaw() { return this.group.rotation.y; }
  set yaw(y: number) { this.group.rotation.y = y; }
  get busy() { return !!this.move; }
  moveTime() { return this.move ? this.move.time : 0; }
  moveEnd = 0;
  moveLeft() { return this.move ? (this.moveEnd > 0 ? this.moveEnd : this.move.getClip().duration) - this.move.time : 0; }

  /** Gait: 0 idle, 1 walk, 2 run (fractional blends). */
  setGait(g: number) {
    const w = [Math.max(0, 1 - g), g <= 1 ? g : 2 - g, Math.max(0, g - 1)];
    this.locoT = w;
  }

  /** Bake the move's ending root position and facing into the group so loco picks up from there. */
  absorb(keepYaw = false) {
    this.group.updateMatrixWorld(true);
    // measured against the stance the clip ends in: a right-foot-forward clip read against the left-foot idle left him 110 degrees off
    const ref = (RIGHT_FOOT.test(this.moveName) ? this.refR : this.refL) ?? this.refQ;
    const dq = this.hipsQ().multiply(ref.clone().invert());
    const f = new THREE.Vector3(0, 0, 1).applyQuaternion(dq);
    // a looping run pose twists the pelvis 50+ degrees mid-stride: baking that into the facing flips him in one frame
    const dyaw = keepYaw ? 0 : Math.atan2(f.x, f.z);
    const oldY = this.yaw, newY = oldY + dyaw;
    const a = new THREE.Vector3(this.anchor.x, 0, this.anchor.y).applyAxisAngle(UP, oldY);
    const r = new THREE.Vector3(this.rest.x, 0, this.rest.y).applyAxisAngle(UP, newY);
    this.group.position.add(a).sub(r);
    this.yaw = newY;
    this.syncInner();
    this.anchor.copy(this.rest);
    this.prev = null;
  }

  /**
   * Start a one-shot clip. snap: cut straight in (paired moves) and keep the body where it
   * was on screen through a short visual blend. Otherwise crossfade from whatever plays.
   */
  /** keepAnchor (with snap): a cut that leaves the hips pinned where they stand instead of where the new clip's first
   * frame has them, so nothing glides; for a move that carries him on its own footwork (the dodge hop) */
  play(name: string, { snap = false, speed = SPEED, at = 0, to = 0, keepAnchor = false } = {}) {
    if (this.frozen) return 0; // a dead body keeps its pose
    const a = this.action(name);
    if (!a) return 0;
    // the clip that's already playing, again (a rifleman's idle, a strafe): restarting it jumped to its first
    // frame with no blend, so it's a cut, which fades the pose and keeps position and facing
    if (a === this.move) snap = true;
    this.moveEnd = to;
    const facing = this.hipsYaw(); this.hips.getWorldQuaternion(this.preHW); // both before absorb() turns the group
    // where the hips stand on screen, taken before absorb() moves the logical spot: measured after it, the
    // spot's shift went into the glide too, and a cut's end (the dodge hop's) threw the body 0.6 m in a frame
    const before = this.worldHips(new THREE.Vector3());
    // the musket clips all stand side-on to the barrel: read as a turn, that side-on hip was baked into his facing at
    // every clip change, and each shot and reload whipped him round about 120 degrees
    if (this.move) this.absorb(this.moveName === 'Dodge' || (this.moveName.startsWith('S_M_') && name.startsWith('S_M_')));
    if (this.move && this.move !== a) { this.move.setEffectiveWeight(snap ? 0 : this.move.getEffectiveWeight()); this.fading = this.move; }
    this.locoFrom = this.loco.map((l) => l.getEffectiveWeight());
    a.reset(); a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true; a.timeScale = speed; a.time = at; a.play();
    this.move = a; this.moveName = name;
    if (snap) {
      const pre = this.grabPose();
      this.fading?.stop(); this.fading = null;
      a.setEffectiveWeight(1); this.loco.forEach((l) => l.setEffectiveWeight(0));
      this.unpin(); this.mix(0); this.startInertia(pre); this.group.updateMatrixWorld(true);
      const h = this.hipsLocal(); if (!keepAnchor) this.anchor.set(h.x, h.z); this.prev = new THREE.Vector2(h.x, h.z);
      // the body stays where it was on screen through the cut. With keepAnchor the next update's pin puts the hips
      // back where they stood, so there's nothing to make up (adding it as well threw him the other way)
      if (!keepAnchor) { const after = this.worldHips(new THREE.Vector3()); this.offset.add(before.sub(after).setY(0)); }
      this.syncInner();
      this.keepFacing(facing, keepAnchor);
      this.startHipInertia();
    } else {
      // a crossfade keeps facing as it was: the fading clip still shows the turn absorb() just baked in, so
      // a correction here would have to follow the fade, and a spring made him swing away and back
      a.setEffectiveWeight(0);
    }
    return a.getClip().duration / speed;
  }
  fading: THREE.AnimationAction | null = null;
  /** locomotion weights when the current move began */
  locoFrom: number[] = [];

  endMove(keepYaw = false) {
    this.ease = 7;
    if (!this.move) return;
    const facing = this.hipsYaw(); this.hips.getWorldQuaternion(this.preHW); // both before absorb() turns the group
    const before = this.worldHips(new THREE.Vector3()), pre = this.grabPose();
    this.absorb(keepYaw);
    this.move.stop(); this.move = null; this.moveName = ''; this.moveEnd = 0;
    this.fading?.stop(); this.fading = null;
    this.locoT = [1, 0, 0];
    this.loco.forEach((l, i) => l.setEffectiveWeight(i === 0 ? 1 : 0));
    this.unpin(); this.mix(0); this.startInertia(pre); this.pinNow();
    this.offset.add(before.sub(this.worldHips(new THREE.Vector3())).setY(0));
    this.syncInner();
    this.keepFacing(facing);
    this.startHipInertia();
  }

  /** hold the hips over the anchor by moving the skeleton's root (h: where they are now, in the inner frame) */
  pinTo(h: THREE.Vector3) {
    const rp = this.root.parent!;
    v1.set(this.anchor.x - h.x, 0, this.anchor.y - h.z);
    v2.set(0, 0, 0);
    this.inner.localToWorld(v1); this.inner.localToWorld(v2);
    rp.worldToLocal(v1); rp.worldToLocal(v2);
    this.pin.copy(v1.sub(v2)); this.pin.y += this.inertYNow; this.root.position.add(this.pin);
  }
  /** pin at once after a cut: the idles sway, so measured unpinned he hopped up to 17 cm back to the anchor on the next frame */
  pinNow() {
    this.root.position.y -= this.inertYNow; this.pin.y -= this.inertYNow; this.group.updateMatrixWorld(true);
    this.pinTo(this.hipsLocal()); this.group.updateMatrixWorld(true);
  }
  /** make where he is on screen his real place, with no glide left over (moves that go nowhere in particular: hops, turns) */
  settleHere() {
    this.group.position.add(this.offset); this.offset.set(0, 0, 0); this.offVel.set(0, 0, 0); this.syncInner();
  }
  /** turn about his hips instead of the group's origin, which can be half a metre away */
  turnBy(d: number) {
    const at = this.worldHips(new THREE.Vector3()); this.yaw += d; this.syncInner();
    this.group.position.add(at.sub(this.worldHips(new THREE.Vector3())).setY(0)); this.group.updateMatrixWorld(true);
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
      // locomotion gives way as the move comes in. It was multiplied by (1 - w) every frame, which compounds,
      // so it faded faster at 144 Hz than at 60: now it's its weight when the move began, times (1 - w)
      this.loco.forEach((l, i) => l.setEffectiveWeight((this.locoFrom[i] ?? 0) * (1 - w)));
    } else {
      this.loco.forEach((l, i) => l.setEffectiveWeight(l.getEffectiveWeight() + (this.locoT[i] - l.getEffectiveWeight()) * k));
    }
    this.unpin(); // back to the mixer's value; the mixer rewrites it when the clip's root moves (see pin)
    this.mix(dt);
    this.applyInertia(dt);
    // root motion: hips travel in the clip moves the group; the hips stay pinned at the anchor
    this.group.updateMatrixWorld(true);
    const h = this.hipsLocal();
    // only from a move playing at full weight with nothing fading. The walk and run loops play in place (the code
    // drives his speed), and while weights change the blended hips slide between two clips' spots, which read as
    // travel: a rifleman crossfading from a strafe into his idle shot 0.9 m in six frames, and Jaspreet surged
    // forward as he stopped running. The hips stay pinned meanwhile, so nothing pops when travel resumes
    const travel = !!this.move && this.move.getEffectiveWeight() >= 1 && !this.fading;
    if (this.prev) {
      const dx = h.x - this.prev.x, dz = h.z - this.prev.y;
      if (travel && dx * dx + dz * dz < 0.25) this.group.position.add(v2.set(dx, 0, dz).applyAxisAngle(UP, this.yaw));
      this.prev.set(h.x, h.z);
    } else this.prev = new THREE.Vector2(h.x, h.z);
    // pin by moving the skeleton's root bone, not the hips: in the game rig the spine, arms and
    // weapon hang off the root beside the hips, so moving the hips alone tore the body apart.
    // No matrix refresh for the root motion just applied: this maps the inner frame to the root's parent,
    // both under the group, so the group's move cancels out. The one refresh is at the end, after the pin
    this.pinTo(h);
    // visual offset closes on a critically damped spring so snapped pairs slide into place instead of popping,
    // and start from rest instead of lurching. Exact solution per step, so it's stable at any rate or frame time:
    // x' = (x + (v + w x) dt) e^(-w dt), v' = (v - w (v + w x) dt) e^(-w dt)
    const w = this.ease * GLIDE_SPRING, e = Math.exp(-w * dt), o = this.offset, ov = this.offVel;
    const tx = ov.x + w * o.x, tz = ov.z + w * o.z, ty = this.yawVel + w * this.yawOff;
    o.x = (o.x + tx * dt) * e; ov.x = (ov.x - w * tx * dt) * e;
    o.z = (o.z + tz * dt) * e; ov.z = (ov.z - w * tz * dt) * e;
    this.yawOff = (this.yawOff + ty * dt) * e; this.yawVel = (this.yawVel - w * ty * dt) * e;
    this.inner.position.copy(this.offset).applyAxisAngle(UP, -this.yaw);
    this.inner.rotation.y = this.yawOff;
    // one refresh of every bone and weapon, after the root motion, the pin and the glide: the blade checks read
    // matrices directly (localToWorld), and footLock() runs right after on this pose. It used to be three a frame
    this.group.updateMatrixWorld(true);
  }
}

type SState = 'enter' | 'approach' | 'hold' | 'held' | 'tell' | 'attack' | 'react' | 'dead';
interface Soldier { warnIcon?: THREE.Sprite; a: Actor; st: SState; t: number; hp: number; hitDone: boolean; glint: THREE.Sprite; fade: number; slot: number; feintT: number; lunge: number; orbit: number; orbitT: number; wait: number; atk: { clip: string; hit: number; dmg?: number }; stun: number; swingSnd?: boolean; heat: number; defT: number; dodgeT: number; dodgeX: number; dodgeZ: number; role: 'sabre' | 'rifle'; rState?: 'move' | 'aim' | 'reload'; rT: number; rifle?: THREE.Object3D; sabre?: THREE.Object3D; muzzle?: THREE.Object3D; flash?: THREE.Sprite; aimGun?: THREE.Object3D }

export interface RoomUI {
  stage: HTMLElement;
  canvas: HTMLCanvasElement;
  onProgress(f: number, label: string): void;
  onReady(): void;
  onHud(hp: number, max: number, kills: number, wave: number): void;
  onDesync(): void;
  onError(e: unknown): void;
  onPadStart?(): void;
  /** the fight should pause: the mouse was let go (Escape), or the window lost focus */
  onPause?(): void;
  /** the controller while paused: up and down move, ok presses, back closes */
  onPadMenu?(act: 'up' | 'down' | 'ok' | 'back'): void;
  /** weapon wheel: labels, selected index, whether the wheel is showing */
  onWeapon?(labels: string[], index: number, open: boolean): void;
  /** the guard being fought: hp left of max, or -1 when none */
  onTarget?(hp: number, max: number, warn?: boolean): void;
  onCombo?(n: number, ready: boolean): void;
  /** control prompts: whether a controller is in use, whether a guard's attack can be parried now, whether the chakram is ready */
  onPrompts?(pad: boolean, counter: boolean, chakram: boolean): void;
  /** equipped weapon id, the one R swaps back to, and the equipped weapon's name */
  onArms?(cur: string, alt: string, label: string): void;
  /** radar canvas: guards drawn around Jaspreet, up = where the camera looks */
  radar?: HTMLCanvasElement | null;
  /** test harness hook */
  renderer?: THREE.WebGLRenderer;
}

export interface Room { start(): void; restart(): void;
  /** freeze the fight and its sound, or carry on. False when there's no fight to pause (not started, or he's down) */
  pause(on: boolean): boolean;
  /** end the match and go back to the idle room behind the title */
  quit(): void;
  dispose(): void; key(k: string, down: boolean): void; setMuted(m: boolean): void }

export function createRoom(ui: RoomUI): Room {
  const { canvas, stage } = ui;
  const sfxRaw = createSfx();
  // every listener the room adds goes through this signal, so dispose() removes them all
  // (one left on window keeps the whole room, renderer and audio included, in memory)
  const ctrl = new AbortController(); const sig = { signal: ctrl.signal };
  // a sound that fails (blocked or suspended audio) must never stop a move
  // unlock audio on the first real gesture anywhere (WebKit ignores a resume from a gamepad poll)
  const unlockOnce = () => { sfxRaw.unlock(); };
  for (const ev of ['pointerdown', 'keydown', 'touchend']) window.addEventListener(ev, unlockOnce, { passive: true, signal: ctrl.signal });
  const sfx = new Proxy(sfxRaw, { get: (t, k) => { const f = (t as any)[k]; return typeof f === 'function' ? (...a: unknown[]) => { try { return f.apply(t, a); } catch (e) { console.warn('sfx', e); } } : f; } }) as typeof sfxRaw;
  const renderer = ui.renderer ?? new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1)); // then adaptResolution() follows the frame rate
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.95;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  // ---------- the room: the Animus loading space ----------
  // Overcast grey sky over a field of dark glass slabs with thin glowing seams, raised blocks
  // rolling out to the horizon, everything sinking into grey haze. Bloom makes the seams glow.
  const HAZE = 0x868c91;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(HAZE);
  scene.fog = new THREE.FogExp2(HAZE, 0.028);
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
        vec3 haze = vec3(0.525, 0.55, 0.57);
        vec3 cloudLo = vec3(0.12, 0.13, 0.14), cloudHi = vec3(0.40, 0.42, 0.44);
        vec3 col = mix(cloudLo, cloudHi, smoothstep(0.35, 0.75, c*0.7 + c2*0.4));
        col = mix(col, vec3(0.1,0.11,0.12), smoothstep(0.55, 0.9, c) * 0.6);
        float band = smoothstep(0.22, 0.0, y);
        col = mix(col, haze, band);
        gl_FragColor = vec4(col, 1.0);
      }`,
  }));
  scene.add(sky);

  scene.add(new THREE.HemisphereLight(0xe4e9ed, 0x3a3f44, 1.15));
  const sun = new THREE.DirectionalLight(0xfdfcf8, 2.3);
  sun.position.set(6, 14, 8); sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -9, right: 9, top: 9, bottom: -9, near: 1, far: 40 });
  sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.02;
  scene.add(sun, sun.target);

  // one slab: frosted white face, bright bevel at the edges
  const TILE = 2.6;
  const slabTex = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 256; const x = c.getContext('2d')!;
    const g = x.createRadialGradient(128, 128, 20, 128, 128, 190); g.addColorStop(0, '#2c3035'); g.addColorStop(1, '#3c4146');
    x.fillStyle = g; x.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 2; i++) { x.strokeStyle = `rgba(205,218,226,${0.85 - i * 0.45})`; x.lineWidth = 1.5; x.strokeRect(1 + i * 2, 1 + i * 2, 254 - i * 4, 254 - i * 4); }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
  })();
  const glowTex = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 256; const x = c.getContext('2d')!;
    x.fillStyle = '#000'; x.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 2; i++) { x.strokeStyle = `rgba(255,255,255,${1 - i * 0.55})`; x.lineWidth = 1.5; x.strokeRect(1 + i * 2, 1 + i * 2, 254 - i * 4, 254 - i * 4); }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
  })();
  const floorTex = slabTex.clone(); floorTex.wrapS = floorTex.wrapT = THREE.RepeatWrapping; floorTex.repeat.set(400 / TILE, 400 / TILE); floorTex.needsUpdate = true;
  const floorGlow = glowTex.clone(); floorGlow.wrapS = floorGlow.wrapT = THREE.RepeatWrapping; floorGlow.repeat.copy(floorTex.repeat); floorGlow.needsUpdate = true;
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), new THREE.MeshStandardMaterial({
    map: floorTex, emissiveMap: floorGlow, emissive: 0xdff0ff, emissiveIntensity: 0.9, roughness: 0.22, metalness: 0.1,
  }));
  floor.rotation.x = -Math.PI / 2; floor.position.set(TILE / 2, 0, TILE / 2); floor.receiveShadow = true; scene.add(floor);

  // raised blocks on the same grid, low near the play space, taller toward the horizon
  const ARENA = 13;
  const blockMat = new THREE.MeshStandardMaterial({ map: slabTex, emissiveMap: glowTex, emissive: 0xffffff, emissiveIntensity: 0.7, roughness: 0.25, metalness: 0.1, transparent: true, opacity: 0.94 });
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
  for (let i = 0; i < SPK; i++) spkPos[i * 3 + 1] = -10;
  const spkLand = new Uint8Array(SPK);
  const spkGeo = new THREE.BufferGeometry(); spkGeo.setAttribute('position', new THREE.BufferAttribute(spkPos, 3));
  // blood: dark red droplets that arc and fall, not glowing sparks
  const sparks = new THREE.Points(spkGeo, new THREE.PointsMaterial({ color: 0x6e0b0b, size: 0.045, transparent: true, opacity: 0.95, depthWrite: false }));
  sparks.frustumCulled = false; scene.add(sparks);
  let spkAt = 0;
  // spray leaves along dir (away from the blow), with a pool on the floor for kills
  const pools: { m: THREE.Mesh; t: number }[] = [];
  const poolMat = new THREE.MeshBasicMaterial({ color: 0x3a0606, transparent: true, opacity: 0.85, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
  // irregular blood splat texture for floor decals
  const splatTex = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d')!;
    x.fillStyle = 'rgba(70,4,4,0.95)';
    x.beginPath(); x.arc(64, 64, 26, 0, Math.PI * 2); x.fill();
    for (let i = 0; i < 22; i++) { const a = Math.random() * Math.PI * 2, r = 20 + Math.random() * 38, s2 = 2 + Math.random() * 9; x.beginPath(); x.arc(64 + Math.cos(a) * r, 64 + Math.sin(a) * r, s2, 0, Math.PI * 2); x.fill(); }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
  })();
  const splatMat = new THREE.MeshBasicMaterial({ map: splatTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, opacity: 0.9 });
  const splats: THREE.Mesh[] = [];
  const splatGeo = new THREE.PlaneGeometry(1, 1);
  /** blood decals thrown along the blow onto the slabs */
  const splat = (p: THREE.Vector3, dir: THREE.Vector3 | undefined, n: number, size: number) => {
    for (let i = 0; i < n; i++) {
      const m = new THREE.Mesh(splatGeo, splatMat); m.rotation.x = -Math.PI / 2; m.rotation.z = Math.random() * 6.28;
      const d = rnd(0.2, 1.4) * (i / Math.max(1, n - 1) + 0.2);
      m.position.set(p.x + (dir ? dir.x * d : rnd(-0.4, 0.4)) + rnd(-0.15, 0.15), 0.011 + i * 0.0005, p.z + (dir ? dir.z * d : rnd(-0.4, 0.4)) + rnd(-0.15, 0.15));
      m.scale.setScalar(size * rnd(0.5, 1.2)); m.renderOrder = 1; scene.add(m); splats.push(m);
      if (splats.length > 80) scene.remove(splats.shift()!);
    }
  };
  // dust kicked up when a body hits the slabs
  const DN = 160, dPos = new Float32Array(DN * 3), dVel = new Float32Array(DN * 3), dLife = new Float32Array(DN);
  for (let i = 0; i < DN; i++) dPos[i * 3 + 1] = -10;
  const dGeo = new THREE.BufferGeometry(); dGeo.setAttribute('position', new THREE.BufferAttribute(dPos, 3));
  const dustPts = new THREE.Points(dGeo, new THREE.PointsMaterial({ color: 0x9aa2a8, size: 0.09, transparent: true, opacity: 0.55, depthWrite: false }));
  dustPts.frustumCulled = false; scene.add(dustPts);
  let dAt = 0;
  const dust = (p: THREE.Vector3, n = 26) => { for (let i = 0; i < n; i++) { const j = dAt++ % DN; const a = Math.random() * 6.28, sp = rnd(0.4, 1.4); dPos.set([p.x + Math.cos(a) * 0.3, 0.05, p.z + Math.sin(a) * 0.3], j * 3); dVel.set([Math.cos(a) * sp, rnd(0.2, 0.7), Math.sin(a) * sp], j * 3); dLife[j] = rnd(0.5, 0.9); } };
  const stepDust = (dt: number) => { for (let i = 0; i < DN; i++) if (dLife[i] > 0) { dLife[i] -= dt; for (let k = 0; k < 3; k++) { dPos[i * 3 + k] += dVel[i * 3 + k] * dt; dVel[i * 3 + k] *= 1 - dt * 2.5; } if (dLife[i] <= 0) dPos[i * 3 + 1] = -10; } dGeo.attributes.position.needsUpdate = true; };
  // weapon trail: a fading ribbon between the grip and the tip while the blade moves fast
  const TRN = 14, trPos = new Float32Array(TRN * 2 * 3), trCol = new Float32Array(TRN * 2 * 3);
  const trGeo = new THREE.BufferGeometry(); trGeo.setAttribute('position', new THREE.BufferAttribute(trPos, 3)); trGeo.setAttribute('color', new THREE.BufferAttribute(trCol, 3));
  { const idx: number[] = []; for (let i = 0; i < TRN - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); } trGeo.setIndex(idx); }
  const trail = new THREE.Mesh(trGeo, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
  trail.frustumCulled = false; scene.add(trail);
  const trHist: [THREE.Vector3, THREE.Vector3][] = []; let trHeat = 0;
  const burst = (p: THREE.Vector3, n = 26, dir?: THREE.Vector3, pool = false) => {
    if (n >= 20) splat(p, dir, pool ? 5 : 2, pool ? 0.55 : 0.32);
    for (let i = 0; i < n; i++) {
      const j = spkAt++ % SPK;
      spkPos.set([p.x, p.y, p.z], j * 3);
      const bx = dir ? dir.x * rnd(1.5, 3.5) : 0, bz = dir ? dir.z * rnd(1.5, 3.5) : 0;
      spkVel.set([bx + rnd(-1.4, 1.4), rnd(0.3, 2.6), bz + rnd(-1.4, 1.4)], j * 3);
      spkLife[j] = rnd(0.35, 0.7); spkLand[j] = 0;
    }
    if (pool) {
      const m = new THREE.Mesh(new THREE.CircleGeometry(rnd(0.28, 0.42), 20), poolMat.clone());
      m.rotation.x = -Math.PI / 2; m.position.set(p.x + (dir ? dir.x * 0.4 : 0), 0.012, p.z + (dir ? dir.z * 0.4 : 0)); m.scale.setScalar(0.2); m.renderOrder = 1;
      scene.add(m); pools.push({ m, t: 0 });
      if (pools.length > 14) { const o = pools.shift()!; scene.remove(o.m); o.m.geometry.dispose(); }
    }
  };

  // steel sparks: bright, fast, additive, only on blade-on-blade clashes
  const STN = 80, stPos = new Float32Array(STN * 3), stVel = new Float32Array(STN * 3), stLife = new Float32Array(STN);
  for (let i = 0; i < STN; i++) stPos[i * 3 + 1] = -10;
  const stGeo = new THREE.BufferGeometry(); stGeo.setAttribute('position', new THREE.BufferAttribute(stPos, 3));
  const stPts = new THREE.Points(stGeo, new THREE.PointsMaterial({ color: 0xffd27a, size: 0.05, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  stPts.frustumCulled = false; scene.add(stPts);
  let stAt = 0;
  const steel = (p: THREE.Vector3) => { for (let i = 0; i < 40; i++) { const j = stAt++ % STN; stPos.set([p.x, p.y, p.z], j * 3); stVel.set([rnd(-4, 4), rnd(-1, 4), rnd(-4, 4)], j * 3); stLife[j] = rnd(0.1, 0.22); } };
  const stepSteel = (dt: number) => {
    for (let i = 0; i < STN; i++) if (stLife[i] > 0) { stLife[i] -= dt; stVel[i * 3 + 1] -= 6 * dt; for (let k = 0; k < 3; k++) stPos[i * 3 + k] += stVel[i * 3 + k] * dt; if (stLife[i] <= 0) stPos[i * 3 + 1] = -10; }
    stGeo.attributes.position.needsUpdate = true;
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

  // gunshot warning icon: a white musket on a red diamond, AC style
  const gunTex = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d')!;
    x.translate(64, 64);
    x.fillStyle = 'rgba(0,0,0,0.55)'; x.beginPath(); x.moveTo(0, -58); x.lineTo(58, 0); x.lineTo(0, 58); x.lineTo(-58, 0); x.closePath(); x.fill();
    x.fillStyle = '#d7261c'; x.beginPath(); x.moveTo(0, -50); x.lineTo(50, 0); x.lineTo(0, 50); x.lineTo(-50, 0); x.closePath(); x.fill();
    x.strokeStyle = '#fff'; x.lineWidth = 4; x.stroke();
    x.rotate(-0.5); x.fillStyle = '#fff';
    x.fillRect(-34, -4, 58, 6); // barrel
    x.beginPath(); x.moveTo(-36, -4); x.lineTo(-22, -4); x.lineTo(-18, 14); x.lineTo(-36, 10); x.closePath(); x.fill(); // stock
    x.fillRect(22, -7, 4, 4); // sight
    x.fillRect(-12, 2, 3, 7); // trigger guard
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
  })();

  // ---------- state ----------
  let jas: Actor | null = null;
  let jasClips: THREE.AnimationClip[] = [], solClips: THREE.AnimationClip[] = [];
  let solTemplate: THREE.Object3D | null = null, talwar: THREE.Object3D | null = null, talwarSrc: THREE.Object3D | null = null;
  const soldiers: Soldier[] = [];
  let running = false, dead = false, ready = false, paused = false;
  const MAXHP = 10;
  let hp = MAXHP, kills = 0, wave = 0;
  // Arkham combo meter: landed blows across every guard; a hit taken, a whiff or a 1.6 s lull drops it
  let meter = 0, meterT = 0, lastMeter = -1;
  let combo = 0, queued = false, jTarget: Soldier | null = null, jMove: MoveId | null = null, jMv: Mv | null = null, jHitDone = false, jMoveT = 0;
  let wi = 0, prevW = 1, closing: { id: MoveId; m: Mv; s: Soldier; t: number } | null = null;
  // fight director: up to two attackers at once (Syndicate's director spaces attacks by crowd size)
  let attackToken: Soldier | null = null, tokenCool = 1.5;
  let second: Soldier | null = null, third: Soldier | null = null;
  const isAtk = (s: Soldier) => s === attackToken || s === second || s === third;
  function pace() {
    const n = soldiers.filter((x) => x.st !== 'dead' && x.hp > 0 && x.role !== 'rifle').length;
    const t = n <= 1 ? { lo: 0.7, hi: 1.2, dbl: 0, tpl: 0, d0: 0, d1: 0 }
      : n === 2 ? { lo: 0.5, hi: 1.0, dbl: 0.65, tpl: 0, d0: 0.2, d1: 0.35 }
      : n === 3 ? { lo: 0.35, hi: 0.75, dbl: 0.8, tpl: 0.45, d0: 0.18, d1: 0.32 }
      : { lo: 0.22, hi: 0.55, dbl: 0.9, tpl: 0.7, d0: 0.14, d1: 0.28 };
    const k = Math.max(0.6, 1 - (wave - 1) * 0.06);
    return { gap: rnd(t.lo, t.hi) * k, dbl: t.dbl, tpl: t.tpl, delay: rnd(t.d0, t.d1) };
  }
  function dropAtk(s: Soldier) {
    if (s === attackToken) { attackToken = second; second = third; third = null; }
    else if (s === second) { second = third; third = null; }
    else if (s === third) third = null;
    s.wait = 0;
    if (!attackToken && !second && !third) tokenCool = pace().gap;
  }
  let swung = false;
  let beatI = 0;
  let prevTip: THREE.Vector3 | null = null;
  /** closest distance between segments p1-q1 and p2-q2 */
  function segDist(p1: THREE.Vector3, q1: THREE.Vector3, p2: THREE.Vector3, q2: THREE.Vector3) {
    const d1 = q1.clone().sub(p1), d2 = q2.clone().sub(p2), r = p1.clone().sub(p2);
    const a = d1.dot(d1), e = d2.dot(d2), f = d2.dot(r);
    let sN = 0, tN = 0;
    if (a <= 1e-9 && e <= 1e-9) return r.length();
    if (a <= 1e-9) { tN = Math.min(1, Math.max(0, f / e)); }
    else {
      const c = d1.dot(r);
      if (e <= 1e-9) { sN = Math.min(1, Math.max(0, -c / a)); }
      else {
        const b = d1.dot(d2), den = a * e - b * b;
        sN = den > 1e-9 ? Math.min(1, Math.max(0, (b * f - c * e) / den)) : 0;
        tN = (b * sN + f) / e;
        if (tN < 0) { tN = 0; sN = Math.min(1, Math.max(0, -c / a)); } else if (tN > 1) { tN = 1; sN = Math.min(1, Math.max(0, (b - c) / a)); }
      }
    }
    return p1.clone().addScaledVector(d1, sN).sub(p2.clone().addScaledVector(d2, tN)).length();
  }
  /** blade tip of each weapon, in the weapon's own space: the point that has to reach the body */
  const tips = new Map<string, THREE.Vector3>();
  let hitstop = 0, shake = 0, slowmo = 0, streakT = 0, killCam = 0, pdT = 0, dodgeAt = -9;
  /** the attacker's swing is inside the perfect-parry window (Unity: his bar flashes yellow) */
  // counter window: from shortly after the glint appears until the blow lands (AC: counter on the prompt)
  const inWindow = (x: Soldier) => x.st === 'tell' || (x.st === 'attack' && x.a.moveTime() < x.atk.hit + 0.04);
  let dodgeT = 0, dodgeCool = 0, dodgeTurn = true, hopYaw: number | null = null; const dodgeDir = new THREE.Vector3();
  const pad = { x: 0, y: 0, cx: 0, cy: 0, run: false, prev: [] as boolean[] };
  const keys = new Set<string>();
  let camYaw = 0, camPitch = 0.16, camDist = 3.6;
  const camTarget = new THREE.Vector3(0, 1.2, 0), camPos = new THREE.Vector3(0, 2, 4);

  const resize = () => {
    const w = canvas.clientWidth || 1280, h = canvas.clientHeight || 720;
    renderer.setSize(w, h, false); composer?.setSize(w, h); camera.aspect = w / h; camera.updateProjectionMatrix();
  };
  const ro = new ResizeObserver(resize); ro.observe(canvas); resize();

  let wheelT = 0, stepAcc = 0, lastTh = -2;
  const weaponMeshes = new Map<string, THREE.Object3D>();
  const handLocal = new Map<string, { parent: THREE.Object3D; p: THREE.Vector3; q: THREE.Quaternion; s: THREE.Vector3 }>();
  const tweens: { o: THREE.Object3D; name: string; t: number; out: boolean }[] = [];
  // ---------- loading ----------
  (async () => {
    let fj = 0, fs = 0;
    const prog = () => ui.onProgress(fj * 0.68 + fs * 0.27, 'Synchronizing');
    const [jb, sb] = await Promise.all([
      unpack(`/play/j.pak?v=${PAKV.j}`, (f) => { fj = f; prog(); }),
      unpack(`/play/s.pak?v=${PAKV.s}`, (f) => { fs = f; prog(); }),
      PAKV.a ? unpack(`/play/a.pak?v=${PAKV.a}`, () => {}).then((d) => sfx.load(d)).catch(() => {}) : Promise.resolve(),
      PAKV.c ? unpack(`/play/c.pak?v=${PAKV.c}`, () => {}).then((d) => parse(d)).then((g) => { chakramSrc = g.scene; }).catch(() => {}) : Promise.resolve(),
    ]);
    ui.onProgress(0.96, 'Building memory');
    const [jg, sg] = await Promise.all([parse(jb), parse(sb)]);
    jasClips = jg.animations; solClips = sg.animations;
    const all = [...jasClips, ...solClips];
    // the guards carry the talwar in the hand: its bind-pose offset from Jaspreet's hand
    jg.scene.updateMatrixWorld(true);
    { const t = jg.scene.getObjectByName('Jaspreet_talwar'), h = jg.scene.getObjectByName(RHAND);
      if (t && h) { const c = t.clone(); const rel = h.matrixWorld.clone().invert().multiply(t.matrixWorld); rel.decompose(c.position, c.quaternion, c.scale); c.visible = true; talwarSrc = c; talwar = sabreFrom(c) ?? c; } }
    // the katar is held by its crossbar inside the fist with the blade out past the knuckles, so it
    // rides the hand bone itself: blade along the fingers, crossbar across the palm
    { const k = jg.scene.getObjectByName('Jaspreet_katar'), h = jg.scene.getObjectByName(RHAND);
      if (k && h) {
        const hp = h.getWorldPosition(new THREE.Vector3());
        // fingertips: the deepest bone of each finger chain off the hand
        const tips: THREE.Vector3[] = [];
        for (const c of h.children) { if (!(c as any).isBone) continue; let d: THREE.Object3D = c, n = 0; c.traverse(() => n++); if (n < 3) continue; while (d.children.some((x: any) => x.isBone)) d = d.children.find((x: any) => x.isBone)!; tips.push(d.getWorldPosition(new THREE.Vector3())); }
        if (tips.length >= 3 && h.parent) {
          // the blade runs on along the forearm, out past the knuckles
          const f = hp.clone().sub(h.parent.getWorldPosition(new THREE.Vector3())).normalize();
          const proj = (p: THREE.Vector3) => { const d = p.clone().sub(hp); return d.sub(f.clone().multiplyScalar(d.dot(f))); };
          // across the palm: the two fingertips furthest apart sideways (thumb included is fine: it sits on the index side)
          let A = tips[0], Bp = tips[1], best = -1;
          for (const p of tips) for (const q of tips) { const dd = proj(p).distanceTo(proj(q)); if (dd > best) { best = dd; A = p; Bp = q; } }
          const across = proj(A).sub(proj(Bp)).normalize();
          const c2 = across.clone().sub(f.clone().multiplyScalar(across.dot(f))).normalize();
          // S's own katar mesh: read its own axes from the geometry. Longest = blade line (the blade is the
          // longer side of the origin), next = across the crossbars, last = thickness. The crossbars sit on
          // the origin, so the origin goes in the fist with the blade along the fingers.
          const km = (k as any).isMesh ? (k as THREE.Mesh) : (k.getObjectByProperty('isMesh', true) as THREE.Mesh);
          const pa = km.geometry.attributes.position as THREE.BufferAttribute;
          const pts: THREE.Vector3[] = []; for (let i = 0; i < pa.count; i++) pts.push(new THREE.Vector3().fromBufferAttribute(pa, i));
          const ext = (v: THREE.Vector3) => { let lo = 0, hi = 0; for (const p of pts) { const d = p.dot(v); if (d < lo) lo = d; if (d > hi) hi = d; } return [lo, hi]; };
          const axes = [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1)].map((v) => { const [lo, hi] = ext(v); return { v, span: hi - lo, lo, hi }; }).sort((x, y) => y.span - x.span);
          const kLong = axes[0].v.clone(); if (-axes[0].lo > axes[0].hi) kLong.negate();
          let kAcross = axes[1].v.clone(); const kThick = axes[2].v.clone();
          if (kThick.clone().cross(kLong).dot(kAcross) < 0) kAcross.negate(); // keep the local basis right-handed
          const thick = c2.clone().cross(f).normalize();
          const Bsrc = new THREE.Matrix4().makeBasis(kThick, kLong, kAcross);
          const Bdst = new THREE.Matrix4().makeBasis(thick, f, thick.clone().cross(f).normalize());
          const P = hp.clone().add(f.clone().multiplyScalar(0.075));
          const Mw = new THREE.Matrix4().makeTranslation(P.x, P.y, P.z).multiply(Bdst).multiply(Bsrc.transpose());
          const rel = h.matrixWorld.clone().invert().multiply(Mw);
          if (km !== k) { km.removeFromParent(); }
          const kk = km;
          h.add(kk); rel.decompose(kk.position, kk.quaternion, kk.scale); kk.updateMatrixWorld(true); kk.name = 'Jaspreet_katar';
          if (kk !== k) k.removeFromParent();
        }
      } }
    // every other weapon rides the hand bone too, at its bind-pose grip: a fixed socket, so a clip's
    // own weapon track can't pull it out of his fist
    { const h = jg.scene.getObjectByName(RHAND);
      if (h) for (const nm of ['Jaspreet_talwar', 'Jaspreet_tegha', 'Jaspreet_nagni', 'Jaspreet_gada']) {
        const o = jg.scene.getObjectByName(nm); if (!o || o.parent === h) continue;
        o.updateMatrixWorld(true);
        const rel = h.matrixWorld.clone().invert().multiply(o.matrixWorld);
        h.add(o); rel.decompose(o.position, o.quaternion, o.scale); o.updateMatrixWorld(true);
      } }
    jas = new Actor(jg.scene, all, '');
    scene.add(jas.group);
    // steel and brass catch the light: a studio reflection map on the weapons only
    const envTex = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
    const SHINE: Record<string, [number, number]> = { Jaspreet_gada: [0.9, 0.48], Jaspreet_talwar: [0.9, 0.36], Jaspreet_tegha: [0.85, 0.36], Jaspreet_nagni: [0.85, 0.36], Jaspreet_katar: [0.9, 0.34] };
    for (const w of WEAPONS) {
      const o = jas.model.getObjectByName(w.mesh); if (!o) continue;
      weaponMeshes.set(w.mesh, o);
      if (o.parent) handLocal.set(w.mesh, { parent: o.parent, p: o.position.clone(), q: o.quaternion.clone(), s: o.scale.clone() });
      { let far = 0; const tp = new THREE.Vector3(); o.updateMatrixWorld(true); const inv = o.matrixWorld.clone().invert();
        o.traverse((m: any) => { if (!m.isMesh) return; const pa = m.geometry.attributes.position; const mm = inv.clone().multiply(m.matrixWorld);
          for (let i = 0; i < pa.count; i += 2) { const p = new THREE.Vector3().fromBufferAttribute(pa, i).applyMatrix4(mm); const d = p.length(); if (d > far) { far = d; tp.copy(p); } } });
        tips.set(w.mesh, tp); }
      const [metal, rough] = SHINE[w.mesh] ?? [0.8, 0.3];
      o.traverse((m: any) => { if (m.isMesh) { m.material = m.material.clone(); Object.assign(m.material, { metalness: metal, roughness: rough, envMap: envTex, envMapIntensity: w.mesh === 'Jaspreet_gada' ? 0.28 : 0.45, emissiveMap: null }); if (m.material.color) m.material.color.multiplyScalar(w.mesh === 'Jaspreet_gada' ? 0.6 : 0.85); if (m.material.emissive) m.material.emissive.setHex(0x000000); m.material.needsUpdate = true; } });
    }
    // the fighters get the same reflection map, softer, so they read against the dark room;
    // the floor and blocks never get it, so the room stays as dark as it is
    const wset = new Set(WEAPONS.map((w) => w.mesh));
    const bodyEnv = (root: THREE.Object3D) => root.traverse((m: any) => {
      if (!m.isMesh) return; let p: THREE.Object3D | null = m; while (p) { if (wset.has(p.name)) return; p = p.parent; }
      for (const mat of Array.isArray(m.material) ? m.material : [m.material]) { if (!mat.envMap) { mat.envMap = envTex; mat.envMapIntensity = 0.55; mat.needsUpdate = true; } }
    });
    bodyEnv(jas.model); bodyEnv(sg.scene);
    setWeapon(0, false);
    solTemplate = sg.scene;
    // the renderer sorts transparent objects by their bounding sphere, and a skinned mesh computes its sphere by
    // skinning every vertex on the CPU (47 MB of garbage and a stall on each guard's first, faded-in frame).
    // Guards are never frustum-culled, so the sphere only orders them: the bind pose's is enough, and clones copy it
    sg.scene.traverse((o: any) => {
      if (!o.isSkinnedMesh || o.boundingSphere) return;
      if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere();
      o.boundingSphere = o.geometry.boundingSphere.clone();
    });
    // warm up shaders so the first fight frame doesn't hitch. Guards, their sabre and musket, the aiming musket,
    // sprites, blood and tracers only appear once the fight is on, so their shaders used to compile mid-fight (the
    // first wave arrived with a stall). A stand-in of each sits under the floor for this compile and the first render
    // (characters are never frustum-culled, so they draw, shadow pass included), then leaves the scene; the compiled
    // programs stay cached for the real ones, which use the same materials.
    const warm = warmStandIns(sg.scene);
    scene.add(warm);
    renderer.compile(scene, camera);
    ready = true;
    ui.onProgress(1, 'Ready');
    ui.onReady();
    render();
    scene.remove(warm);
  })().catch((e) => ui.onError(e));

  // ---------- weapons ----------
  /** mid-move the wheel still opens on the pick, and he draws it as soon as the move ends */
  let pendingW: number | null = null;
  function pickWeapon(i: number) {
    const n = (i + WEAPONS.length) % WEAPONS.length;
    if (jMove || closing) { pendingW = n; ui.onWeapon?.(WEAPONS.map((w) => w.label), n, true); sfx.wheel(); wheelT = 1.4; return; }
    pendingW = null; setWeapon(n);
  }
  function setWeapon(i: number, show = true) {
    const n = (i + WEAPONS.length) % WEAPONS.length;
    if (n !== wi) prevW = wi;
    wi = n;
    jas?.setStance(WEAPONS[wi].stance ?? 'L');
    ui.onArms?.(WEAPONS[wi].id, WEAPONS[prevW].id, WEAPONS[wi].label);
    swapTween(WEAPONS[prevW].mesh, WEAPONS[wi].mesh);
    ui.onWeapon?.(WEAPONS.map((w) => w.label), wi, show);
    if (show) { sfx.wheel(); wheelT = 1.4; }
  }

  // weapon swap as the games do it: the old weapon goes back to its sheath at his left hip and the new one
  // comes out of it into his fist, over about a quarter second, instead of popping in the hand
  const SWAP = 0.2;
  function sheathPose(p: THREE.Vector3, q: THREE.Quaternion) {
    jas!.worldHips(p);
    // left hip, a hand's width back; models face -Z so the body's left is +X in its own frame
    p.add(new THREE.Vector3(0.24, -0.08, 0.12).applyAxisAngle(UP, jas!.yaw));
    q.setFromEuler(new THREE.Euler(0.35, jas!.yaw, Math.PI * 0.85, 'YXZ'));
  }
  function swapTween(from: string, to: string) {
    if (!jas || !handLocal.size) { for (const [name, o] of weaponMeshes) o.visible = name === to; return; }
    for (const tw of tweens.splice(0)) settle(tw.o, tw.name, !tw.out);
    for (const [name, o] of weaponMeshes) if (name !== from && name !== to) o.visible = false;
    const mk = (name: string, out: boolean) => { const o = weaponMeshes.get(name); if (!o || !handLocal.has(name)) return; o.visible = true; scene.attach(o); tweens.push({ o, name, t: 0, out }); };
    if (from !== to) mk(from, true);
    mk(to, false);
    stepSwap(0);
  }
  function settle(o: THREE.Object3D, name: string, show: boolean) {
    const h = handLocal.get(name); if (!h) return;
    h.parent.add(o); o.position.copy(h.p); o.quaternion.copy(h.q); o.scale.copy(h.s); o.visible = show;
  }
  const swP = new THREE.Vector3(), swQ = new THREE.Quaternion(), hdP = new THREE.Vector3(), hdQ = new THREE.Quaternion(), hdS = new THREE.Vector3(), swM = new THREE.Matrix4();
  function stepSwap(dt: number) {
    if (!tweens.length || !jas) return;
    sheathPose(swP, swQ);
    for (let i = tweens.length - 1; i >= 0; i--) {
      const tw = tweens[i], h = handLocal.get(tw.name)!; tw.t += dt;
      const u = Math.min(1, tw.t / SWAP), e = u * u * (3 - 2 * u);
      h.parent.updateWorldMatrix(true, false);
      swM.compose(h.p, h.q, h.s).premultiply(h.parent.matrixWorld).decompose(hdP, hdQ, hdS);
      const k = tw.out ? e : 1 - e; // 0 = in the hand, 1 = in the sheath
      tw.o.position.lerpVectors(hdP, swP, k);
      // keep the grip's own angle: turning the blade across the body read as a weapon spinning in the air
      tw.o.quaternion.copy(hdQ);
      // it slides into the scabbard: gone by the time it reaches the hip, so it never clips through the coat
      tw.o.scale.copy(hdS).multiplyScalar(Math.max(0.001, 1 - Math.max(0, k - 0.25) / 0.55));
      if (u >= 1) { settle(tw.o, tw.name, !tw.out); tweens.splice(i, 1); }
    }
  }

  function spawnSoldier(i: number, n: number) {
    if (!solTemplate) return;
    const model = cloneSkinned(solTemplate);
    const a = new Actor(model, [...solClips, ...jasClips], 'S_');
    // from wave 2 one guard (two from wave 4) hangs back with a musket
    const riflemen = soldiers.filter((x) => x.role === 'rifle' && x.st !== 'dead').length;
    const role: 'sabre' | 'rifle' = wave >= 2 && riflemen < Math.min(2, Math.floor(wave / 2)) && i === n - 1 - riflemen ? 'rifle' : 'sabre';
    let sab: THREE.Object3D | undefined, rifle: THREE.Object3D | undefined, muzzle: THREE.Object3D | undefined, flash: THREE.Sprite | undefined, aimGun: THREE.Object3D | undefined;
    const hand = model.getObjectByName(RHAND);
    if (hand) { sab = guardSabre(hand); hand.add(sab); }
    // the Royal Guard's own musket rides the game's right weapon bone (baked into the soldier pack)
    const gun = model.getObjectByName('Guard_musket');
    if (gun) { gun.visible = false; gun.traverse((o: any) => { if (o.isMesh) { o.castShadow = true; o.frustumCulled = false; } }); }
    if (role === 'rifle' && gun) {
      gun.visible = true; rifle = gun; if (sab) sab.visible = false;
      muzzle = model.getObjectByName('Guard_muzzle') ?? undefined;
      flash = new THREE.Sprite(new THREE.SpriteMaterial({ map: glintTex, color: 0xff2a1a, transparent: true, depthTest: true, depthWrite: false, blending: THREE.AdditiveBlending }));
      flash.scale.setScalar(0.6); flash.visible = false; flash.renderOrder = 11; scene.add(flash);
    } else if (role === 'rifle' && talwarSrc && hand) {
      rifle = sabreFrom(talwarSrc, 'rifle') ?? undefined;
      if (rifle) { hand.add(rifle); muzzle = rifle.getObjectByName('Muzzle') ?? undefined; if (sab) sab.visible = false; }
      flash = new THREE.Sprite(new THREE.SpriteMaterial({ map: glintTex, color: 0xff2a1a, transparent: true, depthTest: true, depthWrite: false, blending: THREE.AdditiveBlending }));
      flash.scale.setScalar(0.6); flash.visible = false; flash.renderOrder = 11; scene.add(flash);
      // while aiming, a second musket rides his hand and points straight down the line at Jaspreet
      aimGun = aimMusket(); aimGun.visible = false; scene.add(aimGun); muzzle = aimGun.getObjectByName('Muzzle') ?? muzzle;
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
    let warnIcon: THREE.Sprite | undefined;
    if (role === 'rifle') { warnIcon = new THREE.Sprite(new THREE.SpriteMaterial({ map: gunTex, transparent: true, depthTest: false, depthWrite: false })); warnIcon.scale.setScalar(0.42); warnIcon.visible = false; warnIcon.renderOrder = 11; scene.add(warnIcon); }
    soldiers.push({ warnIcon, a, st: 'enter', t: 0, hp: 2 + (Math.random() < 0.5 ? 1 : 0), hitDone: false, glint, fade: 0, slot: i, feintT: rnd(1.5, 4), lunge: 0, orbit: Math.random() < 0.5 ? 1 : -1, orbitT: rnd(2.5, 5), wait: 0, atk: GUARD_ATK[0], stun: 0, heat: 0, defT: 0, dodgeT: 0, dodgeX: 0, dodgeZ: 0, role, rState: role === 'rifle' ? 'move' : undefined, rT: rnd(0.8, 1.8), rifle, sabre: sab, muzzle, flash, aimGun });
    headOf(a); feetOf(a); // read head and feet from the standing pose, before any fall can fool them
  }

  // a wave's guards arrive one per frame (updateSoldiers): building them all in one frame took 35 to 80 ms,
  // a visible hitch, and each fades in from white over 0.8 s anyway
  const spawnQueue: [number, number][] = [];
  function nextWave() {
    wave++;
    const n = Math.min(2 + wave, 6);
    for (let i = 0; i < n; i++) spawnQueue.push([i, n]);
    hud();
  }

  function clampArena(p: THREE.Vector3) {
    const d = Math.hypot(p.x, p.z);
    if (d > ARENA - 0.5) { p.x *= (ARENA - 0.5) / d; p.z *= (ARENA - 0.5) / d; }
  }

  // threat markers: a red wedge on the floor around Jaspreet points at each guard winding up and each musket on aim
  const threatGeo = new THREE.RingGeometry(0.95, 1.22, 24, 1, -0.32, 0.64); threatGeo.rotateX(-Math.PI / 2);
  const threatPool: THREE.Mesh[] = [];
  const threatMesh = (i: number) => {
    if (!threatPool[i]) {
      const m = new THREE.Mesh(threatGeo, new THREE.MeshBasicMaterial({ color: 0xff2a1a, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
      m.renderOrder = 9; m.position.y = 0.02; scene.add(m); threatPool[i] = m;
    }
    return threatPool[i];
  };
  function threats() {
    let n = 0;
    if (jas && !dead) {
      const jp = jas.group.position;
      for (const s of soldiers) {
        if (s.st === 'dead' || s.hp <= 0) continue;
        const rifle = s.role === 'rifle' && s.rState === 'aim';
        const blade = s.st === 'tell' || (s.st === 'attack' && !s.hitDone);
        if (!rifle && !blade) continue;
        const g = s.a.group.position, m = threatMesh(n++);
        m.visible = true; m.position.x = jp.x; m.position.z = jp.z;
        m.rotation.y = Math.atan2(g.x - jp.x, g.z - jp.z) - Math.PI / 2;
        const urgent = rifle ? s.rT < 0.35 : s.st === 'attack';
        (m.material as THREE.MeshBasicMaterial).opacity = urgent ? 0.95 : 0.45 + 0.3 * Math.abs(Math.sin(time * 9));
        m.scale.setScalar(rifle ? 1.25 : 1);
      }
    }
    for (let i = n; i < threatPool.length; i++) threatPool[i].visible = false;
  }
  const hud = () => ui.onHud(hp, MAXHP, kills, wave);
  let lastPrompt = -1;
  const rctx = ui.radar?.getContext('2d') ?? null;
  /** radar: 12 m around Jaspreet, the top edge is where the camera looks; red = swordsman, amber = musket, brighter when attacking */
  function drawRadar() {
    if (!rctx || !ui.radar || !jas) return;
    const c = ui.radar, w = c.width, h = c.height, R = w / 2 - 6, cx = w / 2, cy = h / 2, RANGE = 12;
    rctx.clearRect(0, 0, w, h);
    rctx.save(); rctx.beginPath(); rctx.arc(cx, cy, R, 0, Math.PI * 2); rctx.fillStyle = 'rgba(8,14,16,0.62)'; rctx.fill();
    rctx.strokeStyle = 'rgba(220,232,234,0.55)'; rctx.lineWidth = 2; rctx.stroke(); rctx.clip();
    rctx.strokeStyle = 'rgba(220,232,234,0.16)'; rctx.lineWidth = 1;
    for (const f of [1 / 3, 2 / 3]) { rctx.beginPath(); rctx.arc(cx, cy, R * f, 0, Math.PI * 2); rctx.stroke(); }
    rctx.beginPath(); rctx.moveTo(cx - R, cy); rctx.lineTo(cx + R, cy); rctx.moveTo(cx, cy - R); rctx.lineTo(cx, cy + R); rctx.stroke();
    const fx = -Math.sin(camYaw), fz = -Math.cos(camYaw), rx = Math.cos(camYaw), rz = -Math.sin(camYaw);
    const jp = jas.group.position;
    for (const x of soldiers) {
      if (x.st === 'dead' || x.hp <= 0) continue;
      const dx = x.a.group.position.x - jp.x, dz = x.a.group.position.z - jp.z;
      let sx = (dx * rx + dz * rz) / RANGE, sy = -(dx * fx + dz * fz) / RANGE;
      const L = Math.hypot(sx, sy); if (L > 0.95) { sx *= 0.95 / L; sy *= 0.95 / L; }
      const hot = (x.hp > 0 && inWindow(x)) || (x.role === 'rifle' && x.rState === 'aim');
      rctx.fillStyle = x.role === 'rifle' ? (hot ? '#ffb84a' : '#c98a2e') : (hot ? '#ff4a3d' : '#b8322a');
      rctx.beginPath(); rctx.arc(cx + sx * R, cy + sy * R, hot ? 6 : 4.5, 0, Math.PI * 2); rctx.fill();
      if (hot) { rctx.strokeStyle = rctx.fillStyle; rctx.lineWidth = 1.5; rctx.beginPath(); rctx.arc(cx + sx * R, cy + sy * R, 10, 0, Math.PI * 2); rctx.stroke(); }
    }
    // Jaspreet: an arrow pointing where he faces, in camera terms
    const jy = jas.yaw, jx = -Math.sin(jy), jz = -Math.cos(jy);
    const ax = jx * rx + jz * rz, ay = -(jx * fx + jz * fz), ang = Math.atan2(ax, -ay);
    rctx.translate(cx, cy); rctx.rotate(ang); rctx.fillStyle = '#eef4f2';
    rctx.beginPath(); rctx.moveTo(0, -9); rctx.lineTo(6, 6); rctx.lineTo(0, 3); rctx.lineTo(-6, 6); rctx.closePath(); rctx.fill();
    rctx.restore();
  }

  // ---------- Jaspreet ----------
  function pickTarget(): Soldier | null {
    if (!jas) return null;
    const jp = jas.group.position;
    const dir = inputDir();
    const face = dir ? look(dir.x, dir.z) : jas.yaw;
    let best: Soldier | null = null, bs = Infinity;
    for (const s of soldiers) {
      if (s.st === 'dead' || s.st === 'enter' || s.hp <= 0 || s.st === 'attack' || (s as any).ripo) continue;
      const p = s.a.worldHips(v1);
      const d = Math.hypot(p.x - jp.x, p.z - jp.z);
      const ang = Math.abs(angDiff(look(p.x - jp.x, p.z - jp.z), face));
      // freeflow (Arkham): the stick points at a guard and Jaspreet flies to him, up to 7 m.
      // No stick: the nearest guard he's facing within 4.5 m, or anyone right beside him
      if (dir) { if (d > 7 || ang > 0.85) continue; }
      else if (!((d < 4.5 && ang < 1.05) || d < 1.8)) continue;
      // the stick's direction outweighs distance, so a far guard straight ahead beats a near one off to the side
      const score = dir ? d * 0.35 + ang * 4 : d + ang * 1.4;
      if (score < bs) { bs = score; best = s; }
    }
    return best;
  }

  /** face a new way at once for the game (aim, hit direction), while the body on screen turns over on the glide
   * spring: setting yaw alone turned him up to 97 degrees in one frame (being hit, parrying, a guard's swing) */
  function turnTo(a: Actor, yaw: number) { const g = a.group.position; a.shiftTo(g.x, g.z, yaw); }
  function faceToward(a: Actor, p: THREE.Vector3) { const g = a.group.position; turnTo(a, look(p.x - g.x, p.z - g.z)); }

  const W = () => WEAPONS[wi];
  /** where Jaspreet's origin has to be for this paired move against soldier s */
  function pairSpot(m: Mv, s: Soldier) {
    const sy = s.a.yaw, jy = sy - (m.pl.yaw * Math.PI) / 180;
    const lx = m.pl.x, lz = -m.pl.y; // game (x, y forward) -> three local (x, -z forward)
    const c = Math.cos(jy), sn = Math.sin(jy);
    const ox = lx * c + lz * sn, oz = -lx * sn + lz * c;
    return { x: s.a.group.position.x - ox, z: s.a.group.position.z - oz, yaw: jy };
  }
  /** opener against s: the strike whose direction matches where he stands */
  function opener(s: Soldier): Mv {
    const jp = jas!.group.position, sp = s.a.group.position;
    const b = angDiff(look(sp.x - jp.x, sp.z - jp.z), jas!.yaw); // + = to Jaspreet's left
    const w = W(), ab = Math.abs(b);
    if (ab < 0.9) return pick(w.front);
    if (ab < 2.2) return pick(b > 0 ? w.left : w.right);
    return pick(b > 0 ? w.backLeft : w.backRight);
  }

  function strike() {
    if (!jas || dead) return;
    if (hurtT > 0) { if (staggered) return; hurtT = 0; jas.endMove(); }
    if (jMove || closing) {
      if (jMove && !jHitDone && jas.moveTime() < (jMv?.hit ?? 0) - 0.1) mash = true;
      queued = true; bufKind = 'strike'; bufT = 0.35;
      return;
    }
    const inRhythm = rhythmic; rhythmic = false; mash = false;
    const t = pickTarget();
    if (t) {
      // Brotherhood kill streak: right after a kill, the next guard you go for dies in one move
      // a blow that will finish him plays a real kill, never a standing stagger: the gada hits for 2, a strike out of a dodge for 3
      const dmg = pdT > 0 ? 3 : 1;
      let id: MoveId = t.hp <= dmg || streakT > 0 ? 'kill' : CHAIN[combo % CHAIN.length];
      const ch = W().chain, ci = ch ? combo % ch.length : 0;
      // a chained weapon finishes on its closer when the closer comes up, otherwise on its kill
      const chainM = ch && (id !== 'kill' || ci === ch.length - 1) ? ch[ci] : null;
      if (chainM && id !== 'kill') id = (['a1', 'a2', 'a3', 'a3'] as MoveId[])[ci] ?? 'a3';
      // a guard on his feet reads a plain strike and turns it aside; the more you hammer him, the surer he is
      // streak strikes too: only a guard already weakened (hp 1) or stunned can't turn the blow
      // Unity heavy weapons break a guard's block: the gada can't be parried or slipped, it lands slow and hard
      const heavy = WEAPONS[wi].id === 'gada';
      if (!inRhythm && !heavy && (id !== 'kill' || (t.hp > 1 && t.stun <= 0))) { if (guardDefends(t)) { defend(t); combo++; return; } } else t.heat += 1;
      if (id === 'kill') streakT = 0;
      const m = chainM ?? (id === 'a1' ? opener(t) : pickFresh(W()[id as 'a2' | 'a3' | 'kill']));
      engage(id, m, t);
    } else {
      const id: MoveId = combo % 4 === 3 ? 'ender' : 'a1';
      const ch = W().chain;
      const m = ch ? ch[combo % ch.length] : id === 'ender' ? W().ender : pick(W().front);
      if (jas.move) jas.endMove();
      if (!jas.play(m.clip, { at: m.from ?? 0, to: m.to ?? 0 })) { console.warn('room: missing clip', m.clip); return; }
      jTarget = null; meter = 0; // a swing at air breaks the chain
      jMove = id; jMv = m; jHitDone = false; jMoveT = 0; queued = false; bufKind = null; bufT = 0; swung = false; prevTip = null; lastTipW = null; beatI = 0;
    }
    combo++;
  }

  /** Arkham's special takedown: at x5 the next guard dies in one paired kill, with a slow-mo beat; it spends five */
  function tickMeter(dt: number) {
    if (meter > 0 && !jMove && !closing) { meterT += dt; if (meterT > 1.6) meter = 0; }
    if (meter !== lastMeter) { lastMeter = meter; ui.onCombo?.(meter, meter >= 5); }
  }
  function takedown() {
    if (!jas || dead || meter < 5 || jMove || closing || dodgeT > 0) return;
    if (!pickTarget()) return;
    meter -= 5; meterT = 0; streakT = 0.5; rhythmic = true; slowmo = Math.max(slowmo, 0.5); sfx.wheel();
    dlog('TAKEDOWN');
    strike();
  }

  /** can this guard block or slip a plain strike right now? Never while stunned, mid-swing, or hit from behind */
  function guardDefends(s: Soldier) {
    if (s.stun > 0 || s.hp <= 0) return false;
    // still in his guard from the last parry or mid-sidestep: a mashed follow-up meets steel again
    if (s.defT > 0 || s.dodgeT > 0) { s.heat += 1; return Math.random() < 0.9; }
    const reacting = s.st === 'react' && s.a.moveTime() > 0.4; // he has his feet back under him
    if (s.st !== 'hold' && s.st !== 'approach' && s.st !== 'tell' && !reacting) return false;
    const g = s.a.group.position, jp = jas!.group.position;
    if (Math.abs(angDiff(look(jp.x - g.x, jp.z - g.z), s.a.yaw)) > 1.9) return false; // flanked: he can't see it
    const chance = Math.min(0.9, (0.4 + 0.18 * s.heat + 0.05 * wave) * (reacting ? 0.6 : 1));
    s.heat += 1;
    return Math.random() < chance;
  }
  let blockBy: Soldier | null = null;
  // Arkham input buffer: a press during a move is held 0.35 s; presses before contact count as mashing
  let bufKind: 'strike' | 'counter' | null = null, bufT = 0, mash = false, rhythmic = false;
  /** the guard parries (or sidesteps) and Jaspreet's blade meets steel or air; a parry earns him a riposte */
  function defend(s: Soldier) {
    const g = s.a.group.position, jp = jas!.group.position;
    if (isAtk(s)) dropAtk(s);
    turnTo(s.a, look(jp.x - g.x, jp.z - g.z)); faceToward(jas!, s.a.worldHips(v2));
    s.glint.visible = false; s.st = 'hold'; s.t = 0;
    const dodge = Math.random() < 0.3 && s.heat < 3;
    if (dodge) {
      const side = Math.random() < 0.5 ? 1 : -1, ax = (jp.x - g.x), az = (jp.z - g.z), L = Math.hypot(ax, az) || 1;
      s.dodgeX = (-az / L) * side - (ax / L) * 0.6; s.dodgeZ = (ax / L) * side - (az / L) * 0.6; s.dodgeT = 0.42;
      s.a.play('Dodge', { snap: true }); s.defT = 0.55; blockBy = null; sfx.dodge();
    } else {
      s.a.play('U_Sword_Parry_Front_UR', { snap: true, speed: 1.25 }); s.defT = 0.7; blockBy = s;
    }
    if (jas!.move) jas!.endMove();
    const m = W().chain ? W().chain![0] : pick(W().front);
    if (!jas!.play(m.clip, { at: m.from ?? 0, to: m.to ?? 0 })) return;
    jTarget = null; jMove = 'a1'; jMv = m; jHitDone = false; jMoveT = 0; queued = false; swung = false; prevTip = null; lastTipW = null; beatI = 0;
    dlog(dodge ? 'guard DODGE' : 'guard BLOCK', s.heat);
  }

  /** the guard turns to meet Jaspreet, so the pair's spot lies on the line between them */
  function turnToMeet(m: Mv, s: Soldier) {
    // only head-on moves: side and back strikes start with the guard where the clip expects him
    if (Math.abs(m.pl.x) > 0.15 || Math.abs(Math.abs(m.pl.yaw) - 180) > 15) return;
    const jp0 = jas!.group.position, sp0 = s.a.group.position, sp = pairSpot(m, s);
    const turn = angDiff(look(jp0.x - sp0.x, jp0.z - sp0.z), look(sp.x - sp0.x, sp.z - sp0.z));
    if (Math.abs(turn) > 0.05) s.a.shiftTo(sp0.x, sp0.z, s.a.yaw + turn);
  }
  /** close in if he's out of reach (Jaspreet runs or steps in), then play the pair */
  function engage(id: MoveId, m: Mv, s: Soldier) {
    turnToMeet(m, s);
    if (isAtk(s)) dropAtk(s);
    s.st = 'held'; s.t = 0; s.glint.visible = false; s.a.setGait(0);
    const spot = pairSpot(m, s);
    const d = Math.hypot(spot.x - jas!.group.position.x, spot.z - jas!.group.position.z);
    // within a lunge (3.4 m) the strike starts at once and his body glides onto the spot during the wind-up;
    // beyond that he dashes in first, Arkham's freeflow leap
    if (d > 3.4 && id !== 'counter') { if (jas!.move) jas!.endMove(); closing = { id, m, s, t: 0 }; queued = false; bufKind = null; bufT = 0; return; }
    startPaired(id, m, s);
  }

  function startPaired(id: MoveId, m: Mv, s: Soldier) {
    const leaped = !!closing;
    // settle whatever each body was doing first, so nothing moves them after they're placed
    if (jas!.move) jas!.endMove();
    if (s.a.move) s.a.endMove();
    // the guard turns to meet him, so Jaspreet never orbits around to the guard's front
    turnToMeet(m, s);
    noteClip(m.clip);
    // meet in the middle: the soldier gives a little ground, Jaspreet steps the rest
    const spot = pairSpot(m, s);
    const jp = jas!.group.position;
    const dx = spot.x - jp.x, dz = spot.z - jp.z;
    s.a.shiftTo(s.a.group.position.x - dx * 0.3, s.a.group.position.z - dz * 0.3, s.a.yaw);
    const spot2 = pairSpot(m, s);
    jas!.shiftTo(spot2.x, spot2.z, spot2.yaw);
    // out of a dash, skip the first slice of the wind-up so the run flows straight into the cut
    const f0 = m.from ?? 0;
    const skip = leaped && !m.late ? Math.min(0.14, (m.hit - f0) * 0.32) : 0;
    jas!.play(m.clip, { snap: true, at: f0 + skip, to: m.to ?? 0 });
    if (m.late) { if (s.a.move) s.a.endMove(); s.a.setGait(0); }
    else if (!s.a.play(m.pair, skip > 0 ? { snap: true, at: skip } : { snap: true })) console.warn('room: missing guard clip', m.pair);
    s.st = 'react'; s.t = 0;
    jTarget = s; jMove = id; jMv = m; jHitDone = false; jMoveT = 0; queued = false; bufKind = null; bufT = 0;
    closing = null; swung = false; prevTip = null; lastTipW = null; beatI = 0;
    // the glide must land the bodies by the contact frame: a long lunge gets a faster close
    const gap = Math.hypot(jas!.offset.x, jas!.offset.z);
    const er = Math.min(id === 'counter' ? 40 : 20, Math.max(8, (4 + gap * 1.5) / Math.max(0.08, (m.hit - f0 - skip) / SPEED)));
    jas!.ease = er; s.a.ease = er;
  }

  /** a plain block: the sword parry plays up to the moment the blades meet, holds there, then eases back to guard.
   * The old block ran the first half second of a counter kill and snapped to idle, which read as a little dance. */
  let blockHold = 0;
  function block(hold: number) {
    if (!jas) return;
    if (jas.play('U_Sword_Parry_Front_UR', { snap: false, at: 0.04, speed: 1.4 })) { hurtT = hold + 0.24; staggered = false; blockHold = 0.24; }
  }
  function counter() {
    if (!jas || dead) return;
    if (hurtT > 0) { if (staggered) return; hurtT = 0; jas.endMove(); }
    // the most imminent swing: one in its parry window first, then the one closest to landing
    const live = soldiers.filter((x) => x.hp > 0 && (x.st === 'tell' || (x.st === 'attack' && !x.hitDone)));
    const eta = (x: Soldier) => x.atk.hit - x.a.moveTime();
    live.sort((a, b) => (inWindow(b) ? 1 : 0) - (inWindow(a) ? 1 : 0) || eta(a) - eta(b));
    const s = live[0];
    if (jMove === 'kill' || jMove === 'counter') { queued = true; bufKind = 'counter'; bufT = 0.35; return; }
    if (!s || Math.hypot(s.a.group.position.x - jas.group.position.x, s.a.group.position.z - jas.group.position.z) > 3.6) {
      // nobody swinging: hold the press briefly in case a guard commits, and raise the guard so the button answers
      // a musket on aim: the counter button dodges the shot, as in Syndicate
      if (soldiers.some((x) => x.role === 'rifle' && x.rState === 'aim' && x.hp > 0 && x.st !== 'dead')) { dodge(); return; }
      if (jMove || closing) { queued = true; bufKind = 'counter'; bufT = 0.35; return; }
      if (dodgeT <= 0) { block(0.45); dlog('guard up (no attack)'); }
      return;
    }
    if (jMove) { jas.endMove(); if (jTarget && jTarget !== s && jTarget.hp > 0) { jTarget.a.endMove(); jTarget.st = 'hold'; } jMove = null; jMv = null; jTarget = null; }
    if (closing) { if (closing.s !== s && closing.s.st === 'held') closing.s.st = 'hold'; closing = null; }
    queued = false; bufKind = null; bufT = 0; mash = false;
    // the glint is the promise: any press while it shows is a perfect counter
    if (!inWindow(s) && !s.glint.visible) {
      // early parry: a plain block. His swing is stopped and his guard drops a step, nothing more
      s.a.endMove(); // stop him whether he is still winding up or already swinging
      s.st = 'hold'; s.glint.visible = false; s.hp = Math.max(1, s.hp - 1);
      dropAtk(s); tokenCool = Math.max(tokenCool, 0.6); hitstop = 0.05; shake = 0.1; sfx.parry();
      faceToward(jas, s.a.worldHips(v2));
      // the block itself has to read: his weapon's parry plays for its first beat, then he settles
      block(0.5);
      dlog('block (early)', s.a.moveTime());
      return;
    }
    // perfect parry: he's thrown off balance, the counter lands, and a takedown chain opens.
    // The clash sound and sparks fire when the blades meet in the clip, not on the key press.
    s.hp = W().parry ? 1 : 0; s.stun = W().parry ? 3 : 0;
    combo = 0; streakT = 3.2; shake = 0.08;
    sfx.swing(); dlog('PERFECT parry', s.a.moveTime());
    // an attacker beside or behind him gets the counter kill made for that side, so Jaspreet doesn't spin round first
    let cm = pickFresh(W().counter);
    const cd = W().counterDir;
    if (cd) {
      const jp = jas.group.position, sp = s.a.group.position, b = angDiff(look(sp.x - jp.x, sp.z - jp.z), jas.yaw), ab = Math.abs(b);
      const side = ab < 0.9 ? null : ab < 2.2 ? (b > 0 ? cd.left : cd.right) : (b > 0 ? cd.backLeft : cd.backRight);
      if (side) { cm = side; dlog('directional counter ' + side.clip); s.a.endMove(); engage('counter', cm, s); return; }
    }
    if (stepRound(cm, s)) return;
    squareUp(s);
    engage('counter', cm, s);
  }

  /** stop his swing and stand him square to Jaspreet: cut mid-swing, his body's twist was read as his facing, and the spear and mace
   * parries (placed off his facing) swung Jaspreet round to the wrong side of him */
  function squareUp(s: Soldier) {
    s.a.endMove(true);
    const jp = jas!.group.position, sp = s.a.group.position; turnTo(s.a, look(jp.x - sp.x, jp.z - sp.z));
  }

  /** the parry only faces forward. For a guard further round than 35 degrees he first steps round to him with the game's
   * own block-turn (planted feet, guard up), and the parry follows from there. It used to spin him on the spot. */
  let turning: { m: Mv; s: Soldier; to: number; warp: number } | null = null;
  function stepRound(m: Mv, s: Soldier) {
    if (!jas) return false;
    if (jas.move) jas.endMove();
    const jp = jas.group.position, sp = s.a.group.position, b = angDiff(look(sp.x - jp.x, sp.z - jp.z), jas.yaw);
    // in front of him: straight into the parry (the spear's opens with his back foot leading, so it always steps round)
    if (Math.abs(b) < 0.61 && (W().lead ?? 0) < 90) return false;
    const lead = ((W().lead ?? 0) * Math.PI) / 180, need = angDiff(b + lead, 0);
    if (Math.abs(need) < 0.4) return false; // his hips are already where the parry opens
    let best = BLOCK_TURNS[0], bd = 9;
    for (const t of BLOCK_TURNS) { const e = Math.abs(angDiff(need, (t.deg * Math.PI) / 180)); if (e < bd) { bd = e; best = t; } }
    if (!jas.play('Turn' + (W().stance ?? 'L') + '_' + best.side, { snap: true, at: best.from, to: best.to, speed: best.speed })) return false;
    jas.settleHere();
    const real = (best.to - best.from) / best.speed;
    // the clip turns in 45 degree steps: the few degrees left over are spread across the step
    turning = { m, s, to: best.to, warp: angDiff(need, (best.deg * Math.PI) / 180) / real };
    if (isAtk(s)) dropAtk(s);
    s.st = 'held'; s.t = 0; s.glint.visible = false;
    // his cut keeps coming, slowed so it is still on its way down when the blades meet
    if (s.a.move) s.a.move.timeScale = Math.min(s.a.move.timeScale, Math.max(0, s.atk.hit - 0.12 - s.a.moveTime()) / real);
    jTarget = s; jMove = 'counter'; jMv = m; jHitDone = false; jMoveT = 0;
    dlog('block turn ' + best.side + ' for ' + Math.round(b * 57.3) + ' deg');
    return true;
  }

  function dodge() {
    if (!jas || dead || dodgeT > 0 || dodgeCool > 0) return;
    if (jMove === 'counter' || jMove === 'kill') return;
    if (closing) { if (closing.s.st === 'held') closing.s.st = 'hold'; closing = null; }
    sfx.dodge();
    if (jTarget && jTarget.st === 'react' && jTarget.hp > 0) { jTarget.a.endMove(); jTarget.st = 'hold'; }
    jTarget = null;
    // read the stick before anything ends: ending a strike or parry first turns him, and a neutral dodge went 118 degrees off
    const d = inputDir();
    // no snap to idle first: the dodge crossfades from the live pose (a snap left the legs up to 96 cm off for 0.3 s)
    jMove = null; queued = false; combo = 0; hurtT = 0; staggered = false;
    if (d) dodgeDir.copy(d);
    else {
      // no direction held: step back away from the nearest threat, never a 180 turn toward open floor
      let best: Soldier | null = null, bd = 1e9;
      for (const s of soldiers) { if (s.hp <= 0) continue; const dd = s.a.group.position.distanceToSquared(jas.group.position); if (dd < bd) { bd = dd; best = s; } }
      if (best) dodgeDir.subVectors(jas.group.position, best.a.group.position).setY(0).normalize();
      else dodgeDir.set(Math.sin(jas.yaw), 0, Math.cos(jas.yaw));
    }
    // a back-step, held or neutral, keeps his eyes on the guard: only side and forward dashes turn him
    dodgeTurn = !!d && Math.abs(angDiff(look(dodgeDir.x, dodgeDir.z), jas.yaw)) < 1.75;
    dodgeT = 0.42; dodgeCool = 0.55; dodgeAt = time;
    // Syndicate's own sword dodge: a 1.8 m hop back on its own footwork. He turns his chest away from the push,
    // so the hop carries him where the stick points while he keeps his eyes forward
    hopYaw = null;
    if (jas.action('DodgeBack')) {
      const away = look(-dodgeDir.x, -dodgeDir.z);
      hopYaw = away; dodgeTurn = false; jas.settleHere();
      const st = W().stance ?? 'L';
      // a cut, not a crossfade: root motion only counts at full weight, and a crossfade's first 0.11 s took half a
      // metre off the hop. settleHere: where he stands on screen becomes his real spot, so nothing glides under the hop
      jas.play(st === 'L' ? 'DodgeBack' : 'DodgeBack' + st, { snap: true, speed: 1.25, at: 0.04 }); jas.settleHere();
      return;
    }
    jas.play('Dodge', { speed: 1.5 });
  }

  const RIFLE_AIM = { clip: 'U_Sword_Combo_01', hit: 0.69 };
  /** a Brown Bess built along +Z (so lookAt aims it), held at the wrist of the stock */
  function aimMusket() {
    const g = new THREE.Group();
    const iron = new THREE.MeshStandardMaterial({ color: 0x4a4b4e, metalness: 0.8, roughness: 0.42, envMapIntensity: 0.6 });
    const walnut = new THREE.MeshStandardMaterial({ color: 0x4a2c18, metalness: 0, roughness: 0.62 });
    const brass = new THREE.MeshStandardMaterial({ color: 0xa98444, metalness: 0.85, roughness: 0.42 });
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.014, 1.0, 10), iron); barrel.rotation.x = Math.PI / 2; barrel.position.set(0, 0.03, 0.55); g.add(barrel);
    const fore = new THREE.Mesh(new THREE.BoxGeometry(0.034, 0.035, 0.78), walnut); fore.position.set(0, 0.008, 0.42); g.add(fore);
    const butt = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.11, 0.34), walnut); butt.position.set(0, -0.03, -0.14); butt.rotation.x = -0.18; g.add(butt);
    const lock = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.03, 0.09), brass); lock.position.set(0, 0.02, 0.06); g.add(lock);
    const m = new THREE.Object3D(); m.name = 'Muzzle'; m.position.set(0, 0.03, 1.05); g.add(m);
    g.traverse((o: any) => { if (o.isMesh) o.castShadow = true; });
    return g;
  }
  /** fair fire, as in Syndicate: no shot while he is locked in a kill, counter, parry, takedown or stagger,
   * none within 1.4 s of another musket, and never before the full warning has shown */
  let lastShotAt = -9;
  function clearShot(s: Soldier) {
    if (jMove || closing || hurtT > 0 || killCam > 0 || dodgeT > 0) return false;
    if (time - lastShotAt < 1.4) return false;
    if (time - ((s as any).aimAt ?? -9) < 1.15) return false;
    return true;
  }
  /** a dodge (or a counter press with no blade coming) any time in the last 0.9 s of the warning clears the shot */
  function shotDodged(s: Soldier) {
    const aimAt = (s as any).aimAt ?? -9;
    return dodgeAt >= aimAt - 0.05 && time - dodgeAt < 0.9;
  }
  const tracerMat = new THREE.LineBasicMaterial({ color: 0xffe2a8, transparent: true, opacity: 0.9, depthWrite: false });
  const tracers: { l: THREE.Line; t: number }[] = [];
  /** stand-ins for everything the fight draws later, for the shader warm-up at the end of loading */
  function warmStandIns(guardSrc: THREE.Object3D) {
    const warm = new THREE.Group(); warm.position.set(0, -20, 0);
    const wa = new Actor(cloneSkinned(guardSrc), solClips, 'S_');
    const hand = wa.model.getObjectByName(RHAND); if (hand) hand.add(guardSabre(hand));
    const gun = wa.model.getObjectByName('Guard_musket'); if (gun) gun.visible = true;
    warm.add(wa.group, aimMusket(), new THREE.Sprite(new THREE.SpriteMaterial({ map: glintTex, transparent: true, depthWrite: false })));
    warm.add(new THREE.Mesh(splatGeo, splatMat), new THREE.Mesh(new THREE.CircleGeometry(0.3, 20), poolMat));
    warm.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, 0, 1)]), tracerMat));
    // a guard fading in or out: transparent materials are a different shader (three.js keys opaque ones apart),
    // and the first rifleman's musket compiled mid-fight in that variant
    const wf = new Actor(cloneSkinned(guardSrc), solClips, 'S_');
    const gun2 = wf.model.getObjectByName('Guard_musket'); if (gun2) gun2.visible = true;
    const fh = wf.model.getObjectByName(RHAND); if (fh) fh.add(guardSabre(fh));
    wf.model.traverse((o: any) => { if (o.isMesh) { const src = o.material; o.material = src.clone(); o.material.onBeforeCompile = src.onBeforeCompile; o.material.customProgramCacheKey = src.customProgramCacheKey; o.material.transparent = true; o.material.opacity = 0.5; } });
    warm.add(wf.group);
    // the weapon trail (hidden until the first fast swing) and the chakram (made on the first throw)
    warm.add(new THREE.Mesh(trGeo, trail.material));
    if (chakramSrc) warm.add(chakramSrc.clone(true));
    // the threat markers are pooled: make the first one now (it starts invisible, and it's never culled, so it
    // draws in the warm-up render wherever the camera looks)
    threatMesh(0).frustumCulled = false;
    // never culled, so the first render draws them through the bloom pass: renderer.compile alone builds the
    // screen's colour-space variant, and the fight draws into the pass's linear target, a different shader
    warm.traverse((o) => { o.frustumCulled = false; });
    return warm;
  }
  function fireShot(s: Soldier, ang: number) {
    lastShotAt = time; sfx.shot(); shake = Math.max(shake, 0.12);
    const mp = s.muzzle ? s.muzzle.getWorldPosition(new THREE.Vector3()) : s.a.worldHips(new THREE.Vector3()).add(new THREE.Vector3(0, 0.5, 0));
    if (s.muzzle) steel(mp.clone());
    const ch = jas!.worldHips(new THREE.Vector3()).add(new THREE.Vector3(0, 0.4, 0));
    const dodged = shotDodged(s);
    let end = ch.clone();
    if (dodged || ang >= 0.35 || dead) {
      // the ball cracks past him: draw it going wide, through where he stood
      const dir = ch.clone().sub(mp).normalize(), side = new THREE.Vector3(-dir.z, 0, dir.x).multiplyScalar(Math.random() < 0.5 ? 0.55 : -0.55);
      end = ch.clone().add(side).addScaledVector(dir, 14);
      if (dodged) { dlog('shot DODGED'); pdT = 1.4; slowmo = Math.max(slowmo, 0.35); sfx.dodge(); } else dlog('shot missed');
    } else { hurtJaspreet(s, 2); dlog('SHOT hit Jaspreet'); }
    const g = new THREE.BufferGeometry().setFromPoints([mp, end]);
    const l = new THREE.Line(g, tracerMat.clone()); l.renderOrder = 12; scene.add(l); tracers.push({ l, t: 0.16 });
  }
  function stepTracers(dt: number) {
    for (let i = tracers.length - 1; i >= 0; i--) { const tr = tracers[i]; tr.t -= dt; (tr.l.material as THREE.LineBasicMaterial).opacity = Math.max(0, tr.t / 0.16) * 0.9; if (tr.t <= 0) { scene.remove(tr.l); tr.l.geometry.dispose(); tracers.splice(i, 1); } }
  }
  /** a musketman keeps his distance, aims with a red flash at the muzzle, and fires: dodge the shot */
  function rifleman(s: Soldier, dt: number, d: number, dx: number, dz: number) {
    const g = s.a.group.position;
    // caught up close he drops the musket and draws
    // a loaded musket at range keeps shooting, even as the last man standing; only a rush inside 2.6 m makes him draw
    if (d < 2.6 && s.rState !== 'aim') {
      s.role = 'sabre'; s.rState = undefined; if (s.rifle) s.rifle.visible = false; if (s.aimGun) s.aimGun.visible = false; if (s.sabre) s.sabre.visible = true; if (s.flash) s.flash.visible = false;
      if (s.a.move) s.a.endMove(); dlog('rifleman draws sabre'); return;
    }
    if (!s.aimGun && s.a.action('S_M_AimIdle')) { if (s.rState === 'move') s.a.yaw += angDiff(look(dx, dz), s.a.yaw) * (1 - Math.exp(-dt * 6)); musketman(s, dt, d, dx, dz); return; }
    s.a.yaw += angDiff(look(dx, dz), s.a.yaw) * (1 - Math.exp(-dt * (s.rState === 'aim' ? 10 : 6)));
    if (s.rState !== 'aim') {
      const want = d - 8.5;
      if (Math.abs(want) > 0.6) { const sp = want > 0 ? 2.8 : -2.2; const m = Math.sign(want) * Math.min(Math.abs(want), Math.abs(sp) * dt); g.x += (dx / d) * m; g.z += (dz / d) * m; s.a.setGait(1); s.a.loco[1].timeScale = 2.8 / 2.07; }
      else s.a.setGait(0);
      clampArena(g);
    } else s.a.setGait(0);
    s.st = 'hold'; s.rT -= dt;
    if (s.rState === 'move' && s.rT <= 0 && d > 4 && d < 13 && !dead) {
      // aim: the arm comes up over 1.2 s (the sword thrust played slowly up to its reach)
      s.rState = 'aim'; (s as any).aimAt = time; s.rT = 1.2; s.a.play(RIFLE_AIM.clip, { snap: true, at: RIFLE_AIM.hit - 0.4, speed: 0.4 / 1.2 }); sfx.cock(); sfx.warn(1.2);
      if (s.flash) s.flash.visible = true; if (s.rifle) s.rifle.visible = false; if (s.aimGun) s.aimGun.visible = true; dlog('rifle AIM ' + s.slot, -1, d.toFixed(1) + 'm');
    } else if (s.rState === 'aim') {
      if (s.a.move && s.a.moveTime() >= RIFLE_AIM.hit) s.a.move.timeScale = 0;
      const hand = s.a.model.getObjectByName(RHAND);
      if (s.aimGun && hand && jas) { hand.getWorldPosition(s.aimGun.position); s.aimGun.lookAt(jas.worldHips(v2).add(v1.set(0, 0.45, 0))); }
      if (s.flash && s.muzzle) { s.muzzle.getWorldPosition(s.flash.position); const k = s.rT < 0.35 ? 1 : 0.35 + 0.3 * Math.abs(Math.sin(s.rT * 14)); s.flash.material.opacity = k; s.flash.scale.setScalar(s.rT < 0.35 ? 0.9 : 0.55); }
      if (s.rT <= 0) {
        if (!clearShot(s)) { s.rT = 0.45; return; } // he waits for a clean shot
        if (s.flash) s.flash.visible = false;
        if (s.a.move) s.a.move.timeScale = 1;
        fireShot(s, Math.abs(angDiff(look(dx, dz), s.a.yaw)));
        s.rState = 'reload'; s.rT = rnd(3.6, 4.6);
        if (s.aimGun) s.aimGun.visible = false; if (s.rifle) s.rifle.visible = true;
      }
    } else if (s.rState === 'reload') {
      if (s.a.move && s.a.moveLeft() <= 0.02) s.a.endMove();
      if (s.rT <= 0) { s.rState = 'move'; s.rT = rnd(0.3, 1.2); }
    }
  }
  /** the game's own musket set: shoulder-arms hold, strafe in and out, raise to aim, fire, reload */
  function musketman(s: Soldier, dt: number, d: number, dx: number, dz: number) {
    const a = s.a, nm = a.moveName, done = !a.move || a.moveLeft() <= 0.03;
    s.st = 'hold'; s.rT -= dt; a.setGait(0);
    // each musket clip has its own idea of forward (the shot's is behind the aim's). So the facing he has on screen becomes
    // his real one at every cut: he fires, reloads and works the lock where he stood, and turns back to Jaspreet once he's moving
    const cut = (clip: string) => { a.play(clip, { snap: true }); const o = a.yawOff; a.yawOff = 0; a.yawVel = 0; a.turnBy(o); };
    clampArena(a.group.position);
    if (s.rState === 'move') {
      // hold the 7 to 10 m band: the strafe clips barely travel, so he is driven there
      const want = d < 7 ? d - 7 : d > 10 ? d - 10 : 0, go = want > 0.3 ? 'S_M_StrafeFd' : want < -0.3 ? 'S_M_StrafeBk' : 'S_M_IdleHi';
      if (want) { const g = a.group.position, mv = Math.sign(want) * Math.min(Math.abs(want), (want > 0 ? 2.4 : 2.0) * dt); g.x += (dx / d) * mv; g.z += (dz / d) * mv; clampArena(g); }
      if (done || (nm === 'S_M_IdleHi' && go !== nm) || (nm.startsWith('S_M_Strafe') && go === 'S_M_IdleHi' && a.moveTime() > 0.45)) cut(go);
      if (s.rT <= 0 && d > 3 && d < 16 && !dead) {
        s.rState = 'aim'; (s as any).aimAt = time; s.rT = 1.25; cut('S_M_HiToAim'); sfx.cock(); sfx.warn(1.25);
        if (s.flash) s.flash.visible = true; dlog('rifle AIM ' + s.slot, -1, d.toFixed(1) + 'm');
      }
    } else if (s.rState === 'aim') {
      if (nm === 'S_M_HiToAim' && done) cut('S_M_AimIdle');
      // turn the body until the barrel, not his hips, points at Jaspreet's chest
      if (s.rifle && s.muzzle && jas) {
        const rp = s.rifle.getWorldPosition(v1), mp = s.muzzle.getWorldPosition(v2), ch = jas.worldHips(new THREE.Vector3());
        const err = angDiff(look(ch.x - rp.x, ch.z - rp.z), look(mp.x - rp.x, mp.z - rp.z));
        a.yaw += err * (1 - Math.exp(-dt * 12)); (s as any).aimErr = err;
      } else a.yaw += angDiff(look(dx, dz), a.yaw) * (1 - Math.exp(-dt * 10));
      if (s.flash && s.muzzle) { s.muzzle.getWorldPosition(s.flash.position); const k = s.rT < 0.35 ? 1 : 0.35 + 0.3 * Math.abs(Math.sin(s.rT * 14)); s.flash.material.opacity = k; s.flash.scale.setScalar(s.rT < 0.35 ? 0.9 : 0.55); }
      if (s.rT <= 0) {
        if (!clearShot(s)) { s.rT = 0.45; return; } // he waits for a clean shot
        if (s.flash) s.flash.visible = false;
        cut('S_M_Shot');
        fireShot(s, Math.abs((s as any).aimErr ?? angDiff(look(dx, dz), a.yaw)));
        s.rState = 'reload'; s.rT = rnd(3.6, 4.6);
      }
    } else if (s.rState === 'reload') {
      if (nm === 'S_M_Shot' && done) cut('S_M_Reload');
      else if (nm === 'S_M_Reload' && done) { cut('S_M_Chamber'); sfx.cock(); }
      else if (done) cut('S_M_IdleHi');
      if (s.rT <= 0 && !nm.startsWith('S_M_Reload') && nm !== 'S_M_Chamber') { s.rState = 'move'; s.rT = rnd(0.3, 1.2); }
    }
  }
  /** S's own chakram: thrown from the hand at the nearest musket (or guard) in front, it spins out and back.
   * A rifleman it reaches goes down; a sabre guard reels and can't defend for a moment. 4 s to come back. */
  let chakramSrc: THREE.Object3D | null = null, chakCool = 0;
  let chak: { o: THREE.Object3D; s: Soldier | null; t: number; from: THREE.Vector3; hit: boolean; far: THREE.Vector3 | null } | null = null;
  /** the head bone: the highest bone within a head's height of the hips in the bind pose (cached per actor) */
  function headOf(a: Actor): THREE.Object3D {
    const c = (a as any)._head; if (c) return c;
    a.group.updateMatrixWorld(true);
    const hy = a.worldHips(new THREE.Vector3()).y, w = new THREE.Vector3();
    let best: THREE.Object3D = a.hips, by = -1;
    a.model.traverse((o: any) => { if (!o.isBone) return; o.getWorldPosition(w); const up = w.y - hy; if (up > 0.35 && up < 0.8 && w.y > by) { by = w.y; best = o; } });
    (a as any)._head = best; return best;
  }
  function headPos(a: Actor, out = new THREE.Vector3()) { return headOf(a).getWorldPosition(out); }
  function handPos(out = new THREE.Vector3()) { const h = jas!.model.getObjectByName(RHAND); return h ? h.getWorldPosition(out) : jas!.worldHips(out).add(v1.set(0, 0.45, 0)); }
  function throwChakram() {
    if (!jas || dead || chak || chakCool > 0 || !chakramSrc || hurtT > 0) return;
    const jp = jas.group.position, dir = inputDir(), face = dir ? look(dir.x, dir.z) : jas.yaw;
    let best: Soldier | null = null, bs = Infinity;
    for (const s of soldiers) {
      // never the guard he's locked in a paired move with: knocking him away mid-kill leaves the blade cutting air
      if (s.st === 'dead' || s.st === 'enter' || s.hp <= 0 || s === jTarget || (closing && closing.s === s)) continue;
      const g = s.a.group.position, d = Math.hypot(g.x - jp.x, g.z - jp.z);
      const ang = Math.abs(angDiff(look(g.x - jp.x, g.z - jp.z), face));
      const gun = s.role === 'rifle';
      if (d > 16 || ang > (gun ? 1.7 : 1.2)) continue;
      const sc = d * 0.2 + ang * 1.5 - (gun ? 9 : 0) - (s.rState === 'aim' ? 4 : 0); // muskets first, the one aiming before all
      if (sc < bs) { bs = sc; best = s; }
    }
    const o = chakramSrc.clone(true); o.traverse((m: any) => { if (m.isMesh) { m.castShadow = true; m.frustumCulled = false; } });
    const from = handPos();
    o.position.copy(from); scene.add(o);
    // nobody in front: it still flies out along his facing and comes back, like the batarang
    const far = best ? null : from.clone().add(v1.set(-Math.sin(face) * 12, 0, -Math.cos(face) * 12));
    chak = { o, s: best, t: 0, from, hit: false, far }; chakCool = 4;
    // mid-move he throws without turning: spinning him round would swing his blade off the man he's cutting
    if (!jMove && !closing) turnTo(jas, best ? look(best.a.group.position.x - jp.x, best.a.group.position.z - jp.z) : face);
    if (!jMove && !closing) jas.play('Knife_Attack01_V02', { speed: 2.2 });
    sfx.swing(); dlog('CHAKRAM at ' + (best ? best.slot + (best.role === 'rifle' ? ' (rifle)' : '') : 'air'));
  }
  function updateChakram(dt: number) {
    if (chakCool > 0) chakCool -= dt;
    if (!chak || !jas) return;
    const c = chak, s = c.s; c.t += dt;
    const tgt = s ? headPos(s.a) : c.far!;
    const home = handPos();
    c.o.rotation.set(0, look(tgt.x - home.x, tgt.z - home.z), 0); c.o.rotateX(c.t * 38); // spin flat through the air
    if (!c.hit) {
      const to = tgt.clone().sub(c.o.position), L = to.length(), step = 19 * dt;
      if (L <= step || (s && s.st === 'dead') || c.t > 1.2) {
        c.hit = true; c.o.position.copy(tgt);
        // a guard locked in a kill with Jaspreet is left alone: knocking him away leaves the blade cutting air
        if (s && s.st !== 'dead' && s.hp > 0 && !(s === jTarget && jMove) && !(closing && closing.s === s)) {
          if (isAtk(s)) dropAtk(s);
          if (s.flash) s.flash.visible = false; s.glint.visible = false;
          const away = tgt.clone().sub(home).setY(0).normalize();
          if (s.role === 'rifle') {
            // headshot: the head snaps back, a heavy spray out the back of the skull, a mist and a pool
            s.hp = 0; s.st = 'react'; fallDown(s); kills++; hud();
            sfx.hit(true); setTimeout(() => sfx.death(), 100); burst(tgt, 70, away, true); burst(tgt.clone().addScaledVector(away, 0.15), 40); hitstop = 0.12; shake = 0.22; dlog('chakram HEADSHOT rifleman ' + s.slot);
          } else {
            // a swordsman takes it in the face: he reels back bleeding, open for the kill
            s.stun = 1.6; s.st = 'react'; s.a.play('S_U_Heavy_Combo_01', { snap: true }); sfx.hit(false);
            burst(tgt, 34, away, false); hitstop = 0.06; dlog('chakram FACE guard ' + s.slot);
          }
          const left = soldiers.filter((o) => o.hp > 0 && o.st !== 'dead').length;
          if (left === 0) finalBlow(s);
        }
      } else c.o.position.addScaledVector(to, step / L);
    } else {
      const to = home.clone().sub(c.o.position), L = to.length(), step = 22 * dt;
      if (L <= step || c.t > 3) { scene.remove(c.o); chak = null; sfx.wheel(); }
      else c.o.position.addScaledVector(to, step / L);
    }
  }
  function hurtJaspreet(from: Soldier, dmg = 1) {
    if (!jas || dead || dodgeT > 0) return;
    // kills and counters are committed: nothing interrupts them, as in the game
    if (jMove === 'kill' || jMove === 'counter') return;
    if (closing) { if (closing.s.st === 'held') closing.s.st = 'hold'; closing = null; }
    hp -= dmg; hud(); shake = 0.25; hitstop = 0.05; sfx.hurt(); dlog('Jaspreet hit by guard ' + from.slot);
    meter = 0;
    burst(jas.worldHips(new THREE.Vector3()).add(new THREE.Vector3(0, 0.45, 0)), 18);
    jMove = null; queued = false; combo = 0;
    if (jTarget && jTarget.st === 'react' && jTarget.hp > 0) { jTarget.a.endMove(); jTarget.st = 'hold'; }
    jTarget = null;
    faceToward(jas, from.a.worldHips(v2));
    if (hp <= 0) {
      dead = true;
      jas.play('S_Kill_V01', { speed: 1 });
      sfx.desync();
      setTimeout(() => ui.onDesync(), 2600);
      return;
    }
    jas.play(['S_Attack01_V01', 'S_Attack02_V01', 'S_Attack03_V01'][Math.floor(Math.random() * 3)], { speed: 1.3 });
    jMove = null; hurtT = 0.55; staggered = true;
  }
  let hurtT = 0, staggered = false;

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

  let lastTipW: THREE.Vector3 | null = null;
  function updateJaspreet(dt: number) {
    if (!jas) return;
    if (bufT > 0) { bufT -= dt; if (bufT <= 0) { queued = false; bufKind = null; } }
    // a strike or parry out of a dodge ends the dodge: otherwise its i-frames would stay on for good
    if ((jMove || closing) && dodgeT > 0) dodgeT = 0;
    if ((jMove || closing || hurtT > 0) && hopYaw !== null) hopYaw = null;
    dodgeCool -= dt; // cools during combos too, or a dodge taken once stays locked out while he keeps striking
    if (hurtT > 0) {
      hurtT -= dt;
      if (blockHold > 0 && jas.moveName === 'U_Sword_Parry_Front_UR' && jas.move && jas.moveTime() >= 0.36) jas.move.timeScale = 0;
      if (hurtT <= 0 && !dead) { blockHold = 0; jas.endMove(true); }
    }
    if (closing) {
      // run or step into reach, turning onto the strike's line, then strike
      const c = closing; c.t += dt;
      if (c.s.hp <= 0 && c.id !== 'counter' || c.s.st === 'dead' || c.t > 0.85) { closing = null; c.s.st = c.s.hp > 0 ? 'hold' : c.s.st; jas.setGait(0); return; }
      const spot = pairSpot(c.m, c.s), g = jas.group.position;
      const dx = spot.x - g.x, dz = spot.z - g.z, d = Math.hypot(dx, dz);
      if (d <= 2.7) { startPaired(c.id, c.m, c.s); return; }
      const sp = Math.min(d / dt, 12.5); // a dash, not a jog: freeflow covers ground in a blink
      g.x += (dx / d) * sp * dt; g.z += (dz / d) * sp * dt;
      const want = d > 1.2 ? look(dx, dz) : spot.yaw;
      jas.yaw += angDiff(want, jas.yaw) * (1 - Math.exp(-dt * 16));
      jas.setGait(sp > 3 ? 2 : 1);
      jas.loco[1].timeScale = sp / 0.81; jas.loco[2].timeScale = sp / 6.25;
      return;
    }
    if (!jMove && !closing && streakT > 0) streakT -= dt;
    if (turning) {
      const u = turning;
      if (u.s.st !== 'held') { turning = null; jas.endMove(); jMove = null; jMv = null; jTarget = null; return; }
      jas.turnBy(u.warp * dt);
      if (jas.moveTime() >= u.to - 0.005) { turning = null; jas.endMove(); squareUp(u.s); engage('counter', u.m, u.s); }
      return;
    }
    if (jMove) {
      jMoveT += dt;
      const m = jMv!;
      const t = jas.moveTime();
      { const wm = weaponMeshes.get(W().mesh), tl = tips.get(W().mesh);
        if (wm && tl && dt > 0) { wm.updateMatrixWorld(true); const tp = wm.localToWorld(tl.clone()); const sp = lastTipW ? tp.distanceTo(lastTipW) / dt : 0; lastTipW = tp;
          // the whoosh rides the blade: it plays when the tip passes 6.5 m/s, once per swing
          if (!swung && sp > 6.5 && sp < 40 && jMoveT > 0.1 && t < m.hit + 0.1) { swung = true; sfx.swing(); dlog('whoosh', t, (sp).toFixed(1) + 'm/s'); } }
        if (!swung && t >= m.hit - 0.04) { swung = true; sfx.swing(); dlog('whoosh (late)', t); } }
      // clash and in-between blows
      const bts = m.beats ?? [];
      const clashT = jMove === 'counter' ? (bts.find((b) => b < m.hit) ?? Math.min(0.45, m.hit * 0.5)) : -1;
      if (beatI === 0 && clashT >= 0 && t >= clashT) {
        beatI = 1; sfx.parry(); hitstop = 0.09; shake = 0.2;
        const wm = weaponMeshes.get(W().mesh); if (wm) { const tl = tips.get(W().mesh); steel(wm.localToWorld((tl ?? new THREE.Vector3()).clone().multiplyScalar(0.6))); }
        dlog('CLASH', t);
      }
      while (jTarget && beatI < bts.length && t >= bts[beatI]) {
        const bt = bts[beatI++]; if (jMove === 'counter' && bt === clashT) continue;
        const p = jTarget.a.worldHips(new THREE.Vector3()).add(new THREE.Vector3(0, 0.45, 0));
        burst(p, 14, p.clone().sub(jas.group.position).setY(0).normalize()); sfx.hit(false); hitstop = 0.04; shake = 0.1; dlog('beat', bt);
      }
      // contact: the blade tip reaches his body (hips to head), or the authored hit time has clearly passed
      // contact: the blade (grip to tip, swept since last frame) crosses his body line (hips to
      // chest), or the authored hit time has just passed
      let contact = t >= m.hit + (m.late ? 0.3 : 0.04); let src = jTarget ? 'timer' : 'air';
      if (!contact && jTarget && t >= Math.max(0.06, m.hit - 0.14)) {
        const wm = weaponMeshes.get(W().mesh), tl = tips.get(W().mesh);
        if (wm && tl) {
          wm.updateMatrixWorld(true);
          const tip = wm.localToWorld(tl.clone()), grip = wm.getWorldPosition(new THREE.Vector3());
          const hb = jTarget.a.worldHips(new THREE.Vector3()), top = hb.clone().add(new THREE.Vector3(0, 0.75, 0));
          let d = segDist(grip, tip, hb, top);
          if (prevTip) d = Math.min(d, segDist(prevTip, tip, hb, top));
          prevTip = tip;
          dbgTip = d;
          if (d < 0.28) { contact = true; src = 'blade'; }
        } else if (t >= m.hit) contact = true;
      } else if (!jTarget && t >= m.hit) contact = true;
      if (calib && jTarget) {
        const wm = weaponMeshes.get(W().mesh), tl = tips.get(W().mesh);
        if (wm && tl) { wm.updateMatrixWorld(true);
          const tip = wm.localToWorld(tl.clone()), grip = wm.getWorldPosition(new THREE.Vector3());
          const hb = jTarget.a.worldHips(new THREE.Vector3()), top = hb.clone().add(new THREE.Vector3(0, 0.75, 0));
          const dd = segDist(grip, tip, hb, top);
          calib.tr.push([+t.toFixed(3), +dd.toFixed(3), +jas.offset.length().toFixed(3)]);
          if (dd < calib.min) { calib.min = dd; calib.at = t; const jh = jas.worldHips(new THREE.Vector3()); calib.gap = Math.hypot(jh.x - hb.x, jh.z - hb.z); }
          if (Math.abs(t - m.hit) < Math.abs(calib.atHitT - m.hit)) { calib.atHitT = t; calib.atHit = dd; } }
      }
      if (!jHitDone && contact && !jTarget && blockBy) {
        jHitDone = true;
        const s = blockBy; blockBy = null;
        if (s.hp > 0 && s.st !== 'dead') {
          sfx.parry(); hitstop = 0.07; shake = 0.14;
          const wm = weaponMeshes.get(W().mesh); if (wm) { const tl = tips.get(W().mesh); steel(wm.localToWorld((tl ?? new THREE.Vector3()).clone().multiplyScalar(0.7))); }
          // knocked back off the block: a short stagger, then his answer comes
          jas.endMove(); jMove = null; jMv = null; queued = false; bufKind = null; combo = 0; hurtT = 0.3; staggered = true;
          if (!attackToken) attackToken = s; else if (!second && attackToken !== s) second = s;
          // his answer is committed: a short windup straight into the cut. Mashing J now swings at air; parry or dodge it
          { s.st = 'tell'; s.t = 0.15; s.glint.visible = true; sfx.blip(); s.a.endMove(); (s as any).ripo = true; }
          dlog('BLOCKED, riposte');
        }
        return;
      }
      if (!jHitDone && contact) {
        jHitDone = true;
        if (jTarget) {
          const s = jTarget;
          meter++; meterT = 0;
          s.hp -= jMove === 'kill' || (jMove === 'counter' && !W().parry) ? 99 : jMove === 'counter' ? 0 : pdT > 0 ? 3 : 1;
          // a gada blow leaves him reeling: no block, no sidestep, no swing until he recovers
          if (WEAPONS[wi].id === 'gada' && s.hp > 0 && jMove !== 'kill') { s.stun = Math.max(s.stun, 1.0); s.heat = 0; }
          if (pdT > 0 && jMove !== 'counter') pdT = 0;
          const p = s.a.worldHips(new THREE.Vector3()).add(new THREE.Vector3(0, 0.4, 0));
          const away = p.clone().sub(jas.group.position).setY(0).normalize();
          burst(p, s.hp <= 0 ? 60 : 30, away, s.hp <= 0);
          hitstop = s.hp <= 0 ? 0.12 : 0.05; shake = s.hp <= 0 ? 0.28 : 0.15;
          // the camera leans into the blow, then eases back (it was put on camera.position, which updateCamera overwrites)
          camPos.addScaledVector(away, s.hp <= 0 ? 0.16 : 0.08);
          if (s.hp <= 0) {
            kills++; hud(); streakT = 2.2;
            const left = soldiers.filter((o) => o !== s && o.hp > 0 && o.st !== 'dead').length;
            if (left === 0) finalBlow(s);
          }
          if (m.late && s.hp > 0) s.a.play(m.pair, { snap: true, speed: 1.2 });
          else if (m.late) fallDown(s);
          sfx.hit(s.hp <= 0); if (s.hp <= 0) setTimeout(() => sfx.death(), 120); else if (Math.random() < 0.6) sfx.grunt(0.55); dlog(s.hp <= 0 ? 'KILL hit' : 'hit', t, 'tip ' + dbgTip.toFixed(2) + 'm ' + src + ' ' + m.clip + ' hit ' + m.hit);
        }
      }
      // chain: once the blade has landed, a queued press cuts into the next move
      // cancel points: a buffered press cuts in right after contact (heavier weapons and kills hold a little longer)
      const tail = jMove === 'kill' ? 0.36 : jMove === 'counter' ? 0.32 : WEAPONS[wi].id === 'gada' ? 0.16 : 0.05;
      const canChain = jHitDone && t >= m.hit + tail;
      if (queued && bufT > 0 && canChain) {
        const k = bufKind; rhythmic = !mash; mash = false; queued = false; bufKind = null; bufT = 0;
        jas.endMove(); jMove = null; jMv = null; jTarget = null;
        if (k === 'counter') counter(); else strike();
        return;
      }
      if (jas.moveLeft() <= 0.02 || (canChain && inputDir() && jMove !== 'counter' && jMove !== 'kill' && t > m.hit + tail + 0.16)) {
        jas.endMove(); jMove = null; jMv = null; jTarget = null;
        if (!queued) combo = 0;
      }
      return;
    }
    if (hopYaw !== null) {
      // the hop: the clip moves him; turn onto the hop line in its first beat, then let him recover or cancel
      if (dodgeT > 0) dodgeT -= dt;
      jas.turnBy(angDiff(hopYaw, jas.yaw) * (1 - Math.exp(-dt * 18)));
      clampArena(jas.group.position);
      if (!jas.moveName.startsWith('DodgeBack') || jas.moveTime() >= 1.05) { hopYaw = null; dodgeT = 0; if (jas.moveName.startsWith('DodgeBack')) jas.endMove(true); }
      else if (dodgeT <= 0 && jas.moveTime() > 0.7 && inputDir() && !dead) { hopYaw = null; jas.endMove(true); }
      else return;
    }
    if (dodgeT > 0) {
      const u = 1 - dodgeT / 0.42; dodgeT -= dt;
      // speed rises and falls with the stride (peak 7.5 m/s, about 2 m): the old 0 to 9.5 m/s jump in one frame skated the feet
      jas.group.position.addScaledVector(dodgeDir, 7.5 * Math.sin(Math.PI * Math.min(1, u)) * dt);
      clampArena(jas.group.position);
      // turn into the dash over a few frames instead of one, and keep it smooth
      if (dodgeTurn) jas.yaw += angDiff(look(dodgeDir.x, dodgeDir.z), jas.yaw) * (1 - Math.exp(-dt * 12));
      if (dodgeT <= 0 && jas.moveName === 'Dodge') jas.endMove(true);
      return;
    }
    if (dead || hurtT > 0) return;
    // walking and running speed up (about 0.2 s to full speed) and slow down instead of jumping from 0 to
    // 1.1 or 5 m/s in a frame while the walk/run blend took 0.15 s to follow, which slid his feet. The gait and
    // the loops' speed follow the speed he actually has. Any other move in between starts him from rest
    if (time - locoAt > 0.05) jVel.set(0, 0, 0);
    locoAt = time;
    const dir = inputDir();
    const run = keys.has('shift') || pad.run;
    const sp = dir ? (run ? 5.0 : 1.1) * (run ? 1 : Math.max(0.4, padMag)) : 0;
    if (dir) jas.yaw += angDiff(look(dir.x, dir.z), jas.yaw) * (1 - Math.exp(-dt * 12));
    v3.set(0, 0, 0); if (dir) v3.copy(dir).multiplyScalar(sp);
    // brake quicker than he speeds up (a runner stops in under a metre)
    jVel.lerp(v3, 1 - Math.exp(-dt * (v3.lengthSq() < jVel.lengthSq() ? 18 : 11)));
    const speed = jVel.length();
    if (speed < 0.02) { jVel.set(0, 0, 0); jas.setGait(0); return; }
    jas.group.position.addScaledVector(jVel, dt);
    clampArena(jas.group.position);
    // gait 0 idle, 1 walk (1.1 m/s), 2 run (5 m/s); game loops: walk 0.81 m/s, run 6.25 m/s at clip speed
    jas.setGait(speed <= 1.1 ? speed / 1.1 : 1 + Math.min(1, (speed - 1.1) / 3.9));
    jas.loco[1].timeScale = Math.max(0.5, speed) / 0.81; jas.loco[2].timeScale = Math.max(2.5, speed) / 6.25;
  }
  /** Jaspreet's walking velocity, and when the walk last ran (see the end of updateJaspreet) */
  const jVel = new THREE.Vector3(), v3 = new THREE.Vector3();
  let locoAt = -9;

  // ---------- soldiers ----------
  /** the one collapse every death ends in: the game's knife-kill fall from its last stagger, so no body stays standing */
  function fallDown(s: Soldier) {
    if ((s as any).fell) return;
    (s as any).fell = true;
    if (jTarget === s && jMove) { /* Jaspreet's move plays on; only the guard drops */ }
    s.a.play('S_Knife_Kill_V02', { snap: true, at: 1.8 });
    keepPlace(s.a);
  }
  /** a collapse starts where the body stands: bake the snap's visual offset into his spot, so he never slides or pops away */
  function keepPlace(a: Actor) { const o = a.offset; a.group.position.x += o.x; a.group.position.z += o.z; o.set(0, 0, 0); a.offVel.set(0, 0, 0); a.syncInner(); }
  // leg chains (both rigs share the game's bone names): thigh, calf, ankle, toe
  const LEGS = [['b_176183f0', 'b_060df401', 'b_58988870', 'b_058b96dd'], ['b_757f1291', 'b_863d09fc', 'b_9b14362c', 'b_e556c9be']];
  /** the two feet (toe bones) */
  function feetOf(a: Actor): THREE.Object3D[] {
    const c = (a as any)._feet; if (c) return c;
    const f = LEGS.map((l) => a.model.getObjectByName(l[3])).filter(Boolean) as THREE.Object3D[];
    (a as any)._feet = f; (a as any)._fy = f.map(() => 1); (a as any)._fx = f.map(() => new THREE.Vector3()); return f;
  }
  /**
   * Foot locking: while a body glides into a paired move, a planted foot stays where it was planted instead of
   * skating with the glide. Two-bone IK bends the knee to keep the ankle on its spot; the foot lets go when the
   * animation lifts it, and eases back over a few frames.
   */
  const _ik = { t: new THREE.Vector3(), k: new THREE.Vector3(), an: new THREE.Vector3(), g: new THREE.Vector3(), q: new THREE.Quaternion(), pq: new THREE.Quaternion(), wq: new THREE.Quaternion(), ax: new THREE.Vector3(), u: new THREE.Vector3(), v: new THREE.Vector3() };
  function rotWorld(bone: THREE.Object3D, dq: THREE.Quaternion) {
    bone.getWorldQuaternion(_ik.wq); bone.parent!.getWorldQuaternion(_ik.pq);
    bone.quaternion.copy(_ik.pq.invert().multiply(dq).multiply(_ik.wq)); bone.updateMatrixWorld(true);
  }
  /** two-bone IK: bend the knee and swing the thigh so the ankle lands on goal (_ik.t and _ik.k are the thigh and knee, _ik.an the ankle) */
  function solveLeg(T: THREE.Object3D, K: THREE.Object3D, A: THREE.Object3D, goal: THREE.Vector3, la: number, lb: number) {
    const d = _ik.t.distanceTo(goal);
    if (d < 0.05) return;
    // 1) bend the knee so hip-to-ankle spans d
    _ik.u.copy(_ik.t).sub(_ik.k).normalize(); _ik.v.copy(_ik.an).sub(_ik.k).normalize();
    const cur = Math.acos(Math.min(1, Math.max(-1, _ik.u.dot(_ik.v))));
    const want = Math.acos(Math.min(1, Math.max(-1, (la * la + lb * lb - d * d) / (2 * la * lb))));
    _ik.ax.crossVectors(_ik.u, _ik.v); if (_ik.ax.lengthSq() < 1e-8) return; _ik.ax.normalize();
    rotWorld(K, _ik.q.setFromAxisAngle(_ik.ax, want - cur));
    // 2) swing the thigh so the ankle lands on the goal
    A.getWorldPosition(_ik.an);
    _ik.u.copy(_ik.an).sub(_ik.t).normalize(); _ik.v.copy(goal).sub(_ik.t).normalize();
    rotWorld(T, _ik.q.setFromUnitVectors(_ik.u, _ik.v));
  }
  /** keep a standing body's toes out of the floor: the lock holds the ankle, so while the pose fades the toes could point
   * down through it for a whole strike (21 cm). Lifts the ankle by what the toe is under and keeps the foot's own angle. */
  const footQ = new THREE.Quaternion();
  function floorFeet(a: Actor, legs: any[]) {
    if (a.hips.matrixWorld.elements[13] < 0.5) return; // lying down
    for (const L of legs) {
      const [T, K, A, toe] = L.b as THREE.Object3D[];
      const under = -0.01 - toe.matrixWorld.elements[13]; if (under <= 0) continue;
      A.getWorldQuaternion(footQ);
      T.getWorldPosition(_ik.t); K.getWorldPosition(_ik.k); A.getWorldPosition(_ik.an);
      const goal = _ik.g.copy(_ik.an); goal.y += Math.min(0.3, under);
      solveLeg(T, K, A, goal, _ik.t.distanceTo(_ik.k), _ik.k.distanceTo(_ik.an));
      A.parent!.getWorldQuaternion(_ik.pq); A.quaternion.copy(_ik.pq.invert().multiply(footQ)); A.updateMatrixWorld(true);
    }
  }
  function footLock(a: Actor, dt: number) {
    const x = a as any;
    if (!x._legs) { x._legs = LEGS.map((l) => ({ b: l.map((n) => a.model.getObjectByName(n)), lock: null as THREE.Vector3 | null, rel: new THREE.Vector3(), w: 0, hold: new THREE.Vector3() })); if (x._legs.some((L: any) => L.b.some((o: any) => !o))) x._legs = []; }
    if (a.frozen || !x._legs.length) return;
    // a cut fading from the old pose counts too: the legs blend across, and a planted foot should stay put while they do
    const gliding = a.offset.lengthSq() > 0.0004 || Math.abs(a.yawOff) > 0.02 || !!a.inertQ;
    // nothing gliding, no foot held or letting go: only the floor to check. Matrices are fresh: update() just ran
    if (!gliding && !x._legs.some((L: any) => L.lock || L.w > 0)) { floorFeet(a, x._legs); return; }
    for (const L of x._legs) {
      const [T, K, A] = L.b as THREE.Object3D[];
      A.getWorldPosition(_ik.an); a.hips.getWorldPosition(_ik.k); const rel = _ik.u.copy(_ik.an).sub(_ik.k); rel.y = 0;
      if (gliding && !L.lock && L.w <= 0 && _ik.an.y < 0.14) { L.lock = _ik.an.clone(); L.rel = rel.clone(); L.w = 1; }
      // (a released foot eases all the way out before it can lock again: relocking at once jumped it to the clip's spot)
      // let go when the clip itself steps the foot (it moves 15 cm against the hips): holding it fought the step and then snapped it a metre in one frame
      if (L.lock && (!gliding || _ik.an.y > 0.17 || rel.distanceTo(L.rel) > 0.15)) { L.hold.copy(L.lock); L.lock = null; }
      if (!L.lock) { L.w = Math.max(0, L.w - dt * 8); if (L.w <= 0) continue; }
      const goal = _ik.g.copy(_ik.an).lerp(L.lock ?? L.hold, L.w);
      T.getWorldPosition(_ik.t); K.getWorldPosition(_ik.k);
      const la = _ik.t.distanceTo(_ik.k), lb = _ik.k.distanceTo(_ik.an), reach = (la + lb) * 0.995;
      // out of reach: let the lock go, but keep easing from the furthest reachable spot (dropping the IK in one frame snapped the foot up to a metre)
      if (_ik.t.distanceTo(goal) > reach) { if (L.lock) { L.hold.copy(L.lock); L.lock = null; } goal.sub(_ik.t).setLength(reach).add(_ik.t); }
      solveLeg(T, K, A, goal, la, lb);
    }
    floorFeet(a, x._legs);
  }
  /** a footstep plays when a foot comes down onto the floor, on Jaspreet and on the guards near him (quieter) */
  const stepW = new THREE.Vector3();
  function footsteps(dt: number) {
    if (!jas || dt <= 0) return;
    const w = stepW;
    const one = (a: Actor, vol: number) => {
      const f = feetOf(a), fy: number[] = (a as any)._fy, fx: THREE.Vector3[] = (a as any)._fx;
      f.forEach((b, i) => { b.getWorldPosition(w); const sp = w.distanceTo(fx[i]) / dt; fx[i].copy(w);
        if (fy[i] > 0.1 && w.y <= 0.07 && sp < 9) { const run = a.locoT[2] > 0.5 || a.move !== null; sfx.step(run, vol); }
        fy[i] = w.y; });
    };
    one(jas, 1);
    for (const s of soldiers) if (s.st !== 'dead' && s.st !== 'enter' && s.a.group.position.distanceTo(jas.group.position) < 7) one(s.a, 0.5);
  }
  /** the weapon trail follows the blade while it moves fast, then fades */
  function stepTrail(dt: number) {
    const wm = jas ? weaponMeshes.get(W().mesh) : null, tl = jas ? tips.get(W().mesh) : null;
    if (wm && tl && jas && jas.move && dt > 0) {
      wm.updateMatrixWorld(true);
      const tip = wm.localToWorld(tl.clone()), grip = wm.localToWorld(tl.clone().multiplyScalar(0.35));
      const prev = trHist[0]; const sp = prev ? tip.distanceTo(prev[1]) / dt : 0;
      trHeat = sp > 5 && sp < 40 ? Math.min(1, trHeat + dt * 10) : Math.max(0, trHeat - dt * 4);
      trHist.unshift([grip, tip]); if (trHist.length > TRN) trHist.pop();
    } else { trHeat = Math.max(0, trHeat - dt * 4); if (trHist.length) trHist.pop(); }
    for (let i = 0; i < TRN; i++) {
      const h = trHist[Math.min(i, trHist.length - 1)];
      const f = trHist.length ? (1 - i / TRN) * trHeat : 0;
      if (h) { trPos.set([h[0].x, h[0].y, h[0].z], i * 6); trPos.set([h[1].x, h[1].y, h[1].z], i * 6 + 3); } else { trPos.fill(0, i * 6, i * 6 + 6); }
      trCol.set([f * 0.55, f * 0.6, f * 0.65, f, f, f], i * 6);
    }
    trGeo.attributes.position.needsUpdate = true; trGeo.attributes.color.needsUpdate = true; trGeo.computeBoundingSphere();
    trail.visible = trHeat > 0.01;
  }
  function updateSoldiers(dt: number) {
    if (spawnQueue.length) { const [i, n] = spawnQueue.shift()!; spawnSoldier(i, n); }
    if (!jas) return;
    const jp = jas.group.position;
    tokenCool -= dt;
    let alive = 0;
    const gone: Soldier[] = [];
    soldiers.forEach((s) => {
      if (s.warnIcon) {
        const aiming = s.role === 'rifle' && s.rState === 'aim' && s.hp > 0 && s.st !== 'dead';
        s.warnIcon.visible = aiming;
        if (aiming) {
          s.a.worldHips(s.warnIcon.position).y += 1.25;
          const k = Math.max(0, Math.min(1, s.rT / 1.25)); // 1 at the start of the aim, 0 at the shot
          const pulse = 0.5 + 0.5 * Math.abs(Math.sin(time * (6 + 22 * (1 - k))));
          s.warnIcon.material.opacity = 0.65 + 0.35 * pulse; s.warnIcon.scale.setScalar(0.36 + 0.14 * (1 - k) + 0.04 * pulse);
        }
      }
      if ((s as any).ripo && s.st !== 'tell' && s.st !== 'attack') (s as any).ripo = false;
      const g = s.a.group.position;
      s.t += dt;
      const dx = jp.x - g.x, dz = jp.z - g.z, d = Math.hypot(dx, dz);
      const faceJ = () => { s.a.yaw += angDiff(look(dx, dz), s.a.yaw) * (1 - Math.exp(-dt * 8)); };
      if (s.st !== 'dead') alive++;
      if (s.hp <= 0 && s.st !== 'dead') {
        const paired = (jTarget === s && !!jMove) || (!!closing && closing.s === s);
        // the clock only runs once his killer's paired move is over: long kills land their blow at 3 s and more
        (s as any).deadT = paired ? 0 : ((s as any).deadT ?? 0) + dt;
        const outside = s.st !== 'react' && s.st !== 'enter' && !paired;
        // one death path: any guard at 0 hp who isn't on his way down within 1.6 s collapses now, whatever holds him
        const late = (s as any).deadT > 1.6 && !(s as any).fell && headPos(s.a, v1).y > 1.2;
        if (outside || late) { s.st = 'react'; s.t = 0; s.glint.visible = false; if (isAtk(s)) dropAtk(s); fallDown(s); dlog('fall ' + (late ? '(forced) ' : '') + s.slot); }
      }
      s.heat = Math.max(0, s.heat - dt * 0.5);
      if (s.defT > 0) { s.defT -= dt; if (s.defT <= 0 && s.a.move && (s.a.moveName === 'Dodge' || s.a.moveName === 'U_Sword_Parry_Front_UR')) s.a.endMove(); }
      // his sidestep (the Dodge clip plays in place): 1.7 m to one side and away, its speed rising and falling with
      // the step (peak 6.4 m/s), as Jaspreet's dash does. It used to start at 8 m/s in its first frame and fall off,
      // while his ring-keeping walked him at the same time (paused during the step now): up to 17 m/s, feet skating
      if (s.dodgeT > 0) {
        const u = 1 - s.dodgeT / 0.42; s.dodgeT -= dt;
        const L = Math.hypot(s.dodgeX, s.dodgeZ) || 1, sp = ((1.7 * Math.PI) / (2 * 0.42)) * Math.sin(Math.PI * Math.min(1, u));
        g.x += (s.dodgeX / L) * sp * dt; g.z += (s.dodgeZ / L) * sp * dt; clampArena(g);
      }
      switch (s.st) {
        case 'enter': {
          s.fade = Math.min(1, s.fade + dt * 1.2);
          s.a.model.traverse((o: any) => { if (o.isMesh) { o.material.opacity = s.fade; if (s.fade >= 1) { o.material.transparent = false; o.material.needsUpdate = true; } } });
          if (s.fade >= 1) s.st = 'approach';
          s.a.setGait(0);
          break;
        }
        case 'approach':
        case 'hold': {
          if (dead) { s.a.setGait(0); faceJ(); if (s.flash) s.flash.visible = false; if (s.aimGun) s.aimGun.visible = false; if (s.rifle && s.role === 'rifle') s.rifle.visible = true; break; }
          if (s.role === 'rifle') { rifleman(s, dt, d, dx, dz); break; }
          const mine = isAtk(s);
          // two nearest waiting guards stand on the inner ring, the rest further out
          const waiting = soldiers.filter((o) => (o.st === 'hold' || o.st === 'approach') && !isAtk(o)).sort((a, b) => a.a.group.position.distanceTo(jp) - b.a.group.position.distanceTo(jp));
          const inner = waiting.indexOf(s) < 2;
          const ringR = s === attackToken ? 1.45 : s === second ? 1.65 : s === third ? 1.85 : inner ? 2.3 : 3.2 + (s.slot % 2) * 0.35;
          faceJ();
          // spread around Jaspreet
          let px = 0, pz = 0;
          for (const o of soldiers) if (o !== s && o.st !== 'dead') {
            const ox = g.x - o.a.group.position.x, oz = g.z - o.a.group.position.z, od = Math.hypot(ox, oz);
            if (od < 1.4 && od > 1e-3) { px += (ox / od) * (1.4 - od); pz += (oz / od) * (1.4 - od); }
          }
          const want = d - ringR;
          // keep his ring, but not mid-sidestep: walking at the same time doubled the step's speed
          if (s.dodgeT <= 0 && Math.abs(want) > 0.25 && ((!jMove && !closing) || d > 3 || (mine && jMove !== 'kill' && jMove !== 'counter'))) {
            const sp = want > 3.2 ? 5.6 : 2.8;
            s.a.loco[1].timeScale = 2.8 / 2.07; s.a.loco[2].timeScale = 5.6 / 6.25;
            const m = Math.sign(want) * Math.min(Math.abs(want), sp * dt);
            g.x += (dx / d) * m; g.z += (dz / d) * m;
            s.a.setGait(want > 3.2 ? 2 : want > 0 ? 1 : 0.6);
          } else s.a.setGait(0);
          // circle, flip direction now and then or when a neighbour is close
          s.orbitT -= dt;
          if (s.orbitT <= 0) { s.orbit *= -1; s.orbitT = rnd(2.5, 5); }
          if (!mine && s.st === 'hold' && d > 2.4 && s.lunge <= 0 && s.dodgeT <= 0) { g.x += (-dz / d) * s.orbit * 0.55 * dt; g.z += (dx / d) * s.orbit * 0.55 * dt; s.a.setGait(0.45); }
          // feint: an inner guard jerks in and back, no glint, so only the glint means a real swing
          if (!mine && inner && s.st === 'hold' && !dead) {
            s.feintT -= dt;
            if (s.feintT <= 0 && s.lunge <= 0 && !second) { s.lunge = 0.44; s.feintT = rnd(2.2, 4.5); }
          }
          if (s.lunge > 0) { s.lunge -= dt; const v = (s.lunge > 0.22 ? 2.5 : -2.5) * dt; g.x += (dx / d) * v; g.z += (dz / d) * v; s.a.setGait(1); }
          g.x += px * dt * 3; g.z += pz * dt * 3;
          clampArena(g);
          s.st = Math.abs(want) <= 0.4 ? 'hold' : 'approach';
          // pick attackers even mid-combo: he has to watch for the glint and cut his combo into a parry
          const busyBig = jMove === 'kill' || jMove === 'counter' || dead;
          if (s.stun > 0) s.stun -= dt;
          if (!attackToken && tokenCool <= 0 && !busyBig && hurtT <= 0 && d < 4.5 && jTarget !== s && !(closing && closing.s === s) && s.stun <= 0) {
            attackToken = s;
            const pc = pace();
            if (Math.random() < pc.dbl) {
              const a0 = look(g.x - jp.x, g.z - jp.z);
              const cand = soldiers.find((o) => o !== s && o.role !== 'rifle' && (o.st === 'hold' || o.st === 'approach') && o.hp > 0 && o.stun <= 0 && o !== jTarget && o.a.group.position.distanceTo(jp) < 4.5
                && Math.abs(angDiff(look(o.a.group.position.x - jp.x, o.a.group.position.z - jp.z), a0)) > 0.96);
              if (cand) {
                second = cand; cand.wait = 99;
                if (Math.random() < pc.tpl) {
                  const a1 = look(cand.a.group.position.x - jp.x, cand.a.group.position.z - jp.z);
                  const c3 = soldiers.find((o) => !isAtk(o) && o.role !== 'rifle' && (o.st === 'hold' || o.st === 'approach') && o.hp > 0 && o.stun <= 0 && o !== jTarget && o.a.group.position.distanceTo(jp) < 4.5
                    && Math.abs(angDiff(look(o.a.group.position.x - jp.x, o.a.group.position.z - jp.z), a0)) > 0.9 && Math.abs(angDiff(look(o.a.group.position.x - jp.x, o.a.group.position.z - jp.z), a1)) > 0.9);
                  if (c3) { third = c3; c3.wait = 99; }
                }
              }
            }
          }
          if ((s === second || s === third) && s.wait > 50 && (!attackToken || attackToken.hp <= 0 || attackToken.st === 'react')) s.wait = rnd(0.3, 0.6); // the first never swung: don't leave him waiting
          if ((s === second || s === third) && s.wait > 0 && s.wait < 50) s.wait -= dt;
          if (mine && d < 2.25 && s.st === 'hold' && !busyBig && !((s === second || s === third) && s.wait > 0) && jTarget !== s && !(closing && closing.s === s)) {
            s.st = 'tell'; s.t = 0; s.glint.visible = true; sfx.blip();
            // the next attacker steps in as this one swings, from another angle
            if (s === attackToken && second && second.wait > 50) { second.wait = rnd(0.6, 0.8); if (third && third.wait > 50) third.wait = second.wait + 0.6; }
          }
          break;
        }
        case 'held': {
          // waiting for Jaspreet's strike to reach him
          s.a.setGait(0);
          if (!closing || closing.s !== s) { if (!(jTarget === s && jMove)) s.st = 'hold'; }
          break;
        }
        case 'tell': {
          // the glint comes with a slow windup, so a parry always meets a real swing
          if (!s.a.move) { turnTo(s.a, look(dx, dz)); s.atk = pick(GUARD_ATK); s.a.play(s.atk.clip, { snap: true, speed: 0.45 }); s.hitDone = false; }
          s.a.setGait(0);
          if (s.t > 0.3 && s.a.move) { s.a.move.timeScale = 1.05; s.st = 'attack'; s.t = 0; s.swingSnd = false; }
          break;
        }
        case 'attack': {
          const t = s.a.moveTime();
          s.glint.visible = t < s.atk.hit - 0.05;
          if (t < s.atk.hit - 0.12) s.a.yaw += angDiff(look(dx, dz), s.a.yaw) * (1 - Math.exp(-dt * 6));
          // his blade is audible as it comes down, so the parry has a cue by ear too
          if (!s.swingSnd && t >= s.atk.hit - 0.16) { s.swingSnd = true; sfx.swing(); }
          if (!s.hitDone && t >= s.atk.hit) {
            s.hitDone = true;
            const p = s.a.worldHips(v1);
            const dd = Math.hypot(jp.x - p.x, jp.z - p.z);
            const ang = Math.abs(angDiff(look(jp.x - p.x, jp.z - p.z), s.a.yaw));
            if (dd < 2.2 && dodgeT > 0 && time - dodgeAt < 0.35) { pdT = 1.4; slowmo = 0.45; sfx.dodge(); }
            else if (dd < 2.0 && ang < 1.0 && !(jMove === 'counter' || jMove === 'kill')) hurtJaspreet(s, s.atk.dmg ?? 1);
          }
          if (s.a.moveLeft() <= 0.02) { s.a.endMove(); s.st = 'hold'; (s as any).ripo = false; if (isAtk(s)) dropAtk(s); }
          break;
        }
        case 'react': {
          // a late reaction hasn't started yet: he stands his ground until the blow lands
          if (!s.a.move && jTarget === s && jMove) { faceJ(); s.a.setGait(0); break; }
          if (s.a.moveLeft() <= 0.02) {
            // a blow that killed him through a plain hit reaction leaves him on his feet: finish the fall
            // with the game's knife-kill collapse so no body ever stays standing
            // judged by the head: in some kill clips the hips track stops early and reads standing while he lies flat
            const hy = headPos(s.a, v1).y - 0.6;
            if (s.hp <= 0 && !(s as any).fell && hy > 0.6) fallDown(s);
            // the fall itself ended off the floor (cut short or started from a crouch): play it again from its stagger
            else if (s.hp <= 0 && hy > 0.7 && !(s as any).fell2) { (s as any).fell2 = true; s.a.play('S_Knife_Kill_V02', { snap: true, at: 1.4 }); keepPlace(s.a); dlog('fall again ' + s.slot + ' hips ' + hy.toFixed(2)); }
            else if (s.hp <= 0) { s.st = 'dead'; s.t = 0; s.a.freeze(); s.glint.visible = false; if (s.flash) s.flash.visible = false; if (s.aimGun) s.aimGun.visible = false; }
            else { s.a.endMove(); s.st = 'hold'; }
          }
          break;
        }
        case 'dead': {
          if (s.t > 3.5) {
            const f = Math.max(0, 1 - (s.t - 3.5));
            s.a.model.traverse((o: any) => { if (o.isMesh) { if (!o.material.transparent) { o.material.transparent = true; o.material.needsUpdate = true; } o.material.opacity = f; } });
            if (f <= 0) { scene.remove(s.a.group, s.glint); gone.push(s); }
          }
          break;
        }
      }
      if (s.glint.visible) { s.a.worldHips(s.glint.position); s.glint.position.y += 1.15; s.glint.material.rotation += dt * 3; }
      // keep bodies apart from Jaspreet unless they're locked in a paired move
      if ((s.st !== 'react' || (!jMove && s.hp > 0)) && s.st !== 'dead' && s.st !== 'attack' && s.st !== 'held' && jMove !== 'counter' && jMove !== 'kill') {
        if (d < 1.0 && d > 1e-3) { const k = Math.min(1, dt * 10); g.x -= (dx / d) * (1.0 - d) * k; g.z -= (dz / d) * (1.0 - d) * k; }
      }
      s.a.update(dt);
      footLock(s.a, dt);
      // some game death clips snap the hips back to standing height near their end while the body still lies flat,
      // which leaves him floating: those clips stop at their last grounded frame
      if (s.hp <= 0 && s.st !== 'dead' && s.a.move && DEATH_END[s.a.moveName] !== undefined && s.a.moveTime() >= DEATH_END[s.a.moveName]) {
        s.a.freeze(); s.st = 'dead'; s.t = 0; s.glint.visible = false; if (s.flash) s.flash.visible = false; if (s.aimGun) s.aimGun.visible = false;
        dlog('death clip held at its last grounded frame ' + s.slot + ' ' + s.a.moveName);
      }
      // backstop for any clip not in that table: while a dying guard lies on the floor, remember his pose each frame;
      // if the clip then lifts his hips off the floor, put that pose back and hold it
      if (s.hp <= 0 && s.st !== 'dead' && !s.a.frozen) {
        const x = s as any, hy = s.a.worldHips(v1).y;
        if (hy < 0.45) {
          if (!x._grounded) { dust(s.a.worldHips(new THREE.Vector3()), 30); shake = Math.max(shake, 0.06); sfx.fall(); }
          if (!x._bones) { x._bones = []; s.a.model.traverse((o: any) => { if (o.isBone) x._bones.push(o); }); x._pose = x._bones.map((b: THREE.Object3D) => [b.position.clone(), b.quaternion.clone()]); }
          x._bones.forEach((b: THREE.Object3D, i: number) => { x._pose[i][0].copy(b.position); x._pose[i][1].copy(b.quaternion); });
          x._grounded = true;
        } else if (x._grounded && hy > 0.6) {
          x._bones.forEach((b: THREE.Object3D, i: number) => { b.position.copy(x._pose[i][0]); b.quaternion.copy(x._pose[i][1]); });
          s.a.freeze(); s.st = 'dead'; s.t = 0; s.glint.visible = false; if (s.flash) s.flash.visible = false; if (s.aimGun) s.aimGun.visible = false;
          dlog('death clip lifted him off the floor: held his last grounded pose ' + s.slot + ' ' + s.a.moveName);
        }
      }
    });
    for (const s of gone) soldiers.splice(soldiers.indexOf(s), 1);
    if (alive === 0 && !spawnQueue.length && soldiers.every((s) => s.st === 'dead' && s.t > 1.5) && !dead) nextWave();
    if (attackToken && (!soldiers.includes(attackToken) || attackToken.hp <= 0)) dropAtk(attackToken);
    if (second && (!soldiers.includes(second) || second.hp <= 0)) dropAtk(second);
    if (third && (!soldiers.includes(third) || third.hp <= 0)) dropAtk(third);
  }

  // ---------- camera ----------
  let camOverride: { p: THREE.Vector3; t: THREE.Vector3 } | null = null;
  let killVictim: Soldier | null = null, camCut = false;
  /** the last guard of a wave: a hard cut to the side of the blow, slow motion for two seconds */
  function finalBlow(s: Soldier) { slowmo = 1.4; killCam = 2.0; killVictim = s; camCut = true; dlog('FINAL BLOW ' + s.slot); }
  const camKv = new THREE.Vector3(), camIdeal = new THREE.Vector3();
  function updateCamera(dt: number) {
    if (!jas) return;
    if (camOverride) { camera.position.copy(camOverride.p); camera.lookAt(camOverride.t); return; }
    const h = jas.worldHips(v1);
    // follow the hips across the floor at a steady height: following their height bobbed the camera with every
    // stride, crouch and hop (1.47 m is the standing hips plus 0.55). Once he's down, it follows him down
    const tgt = v2.set(h.x, dead ? h.y + 0.55 : 1.47, h.z);
    // final blow: frame both bodies from the side of their line
    const kv = killCam > 0 && killVictim ? killVictim.a.worldHips(camKv) : null;
    if (kv) tgt.set((h.x + kv.x) / 2, Math.max(h.y, kv.y) + 0.35, (h.z + kv.z) / 2);
    if (kv && camCut) { const ln = look(kv.x - h.x, kv.z - h.z); const a = ln + Math.PI / 2, b = ln - Math.PI / 2; camYaw = Math.abs(angDiff(a, camYaw)) < Math.abs(angDiff(b, camYaw)) ? a : b; camPitch = 0.12; camTarget.copy(tgt); }
    camTarget.lerp(tgt, 1 - Math.exp(-dt * 8));
    // pull back a little when soldiers crowd in
    let near = 0; for (const s of soldiers) if (s.st !== 'dead' && s.a.group.position.distanceTo(jas.group.position) < 5) near++;
    const want = killCam > 0 ? 2.2 : 3.4 + Math.min(near, 4) * 0.35 + (jMove === 'counter' || jMove === 'kill' ? -0.4 : 0);
    if (killCam > 0 && !kv) camYaw += dt * 0.9;
    camDist += (want - camDist) * (1 - Math.exp(-dt * 3));
    const cp = Math.cos(camPitch);
    const ideal = camIdeal.set(camTarget.x + Math.sin(camYaw) * cp * camDist, camTarget.y + Math.sin(camPitch) * camDist, camTarget.z + Math.cos(camYaw) * cp * camDist);
    ideal.y = Math.max(0.35, ideal.y);
    if (camCut && kv) { camPos.copy(ideal); camDist = want; camCut = false; } else camPos.lerp(ideal, 1 - Math.exp(-dt * 12));
    camera.position.copy(camPos);
    // shake: two sines a little out of step (about 6 and 8 Hz), the same at any frame rate; fresh random
    // offsets every frame read as buzz on a 120 or 144 Hz screen
    if (shake > 0) { camera.position.x += Math.sin(time * 37 + 1.3) * shake * 0.08; camera.position.y += Math.sin(time * 51) * shake * 0.08; shake = Math.max(0, shake - dt); }
    camera.lookAt(camTarget);
    sun.position.set(h.x + 6, 14, h.z + 8); sun.target.position.set(h.x, 0, h.z);
  }

  // ---------- loop ----------
  const clock = new THREE.Clock();
  let raf = 0, time = 0;
  // resolution follows the frame rate: a HiDPI laptop renders 4 times the pixels at 2x, bloom and soft shadows
  // included, and nothing used to give way when it couldn't keep up. Once a second: frames averaging over 21 ms
  // (under 48 fps) drop the pixel ratio a quarter step, down to 1; four seconds in a row under 17.5 ms raise it
  // back toward the screen's own (2 at most). After a change it waits two seconds before judging again.
  const DPR_MAX = Math.min(2, window.devicePixelRatio || 1);
  let dpr = DPR_MAX, perfT = 0, perfN = 0, perfSum = 0, perfWait = 0, perfGood = 0;
  function adaptResolution(real: number) {
    if (real > 1) return; // back from a hidden tab (no frames while hidden), not the frame rate
    perfSum += real; perfN++; perfT += real;
    if (perfT < 1) return;
    const avg = perfSum / perfN; perfSum = 0; perfN = 0; perfT = 0;
    if (perfWait > 0) { perfWait--; return; }
    perfGood = avg < 0.0175 ? perfGood + 1 : 0;
    let next = dpr;
    if (avg > 0.021 && dpr > 1) next = Math.max(1, dpr - 0.25);
    else if (perfGood >= 4 && dpr < DPR_MAX) next = Math.min(DPR_MAX, dpr + 0.25);
    if (next === dpr) return;
    dpr = next; perfWait = 2; perfGood = 0;
    renderer.setPixelRatio(dpr); composer?.setPixelRatio(dpr); resize();
    dlog('resolution ' + dpr + 'x', -1, (1 / avg).toFixed(0) + ' fps');
  }

  function frame() {
    raf = requestAnimationFrame(frame);
    const real = clock.getDelta();
    if (paused) { pollPad(0); render(); return; } // the picture holds; only the controller is read, for the menu
    adaptResolution(real);
    let dt = Math.min(real, 1 / 20) * tbScale;
    const rawDt = dt;
    time += dt;
    pollPad(dt);
    if (running && ready) {
      if (hitstop > 0) { hitstop -= dt; dt *= 0.06; }
      else if (slowmo > 0) { slowmo -= dt; dt *= 0.32; }
      if (killCam > 0) killCam -= dt;
      updateJaspreet(dt);
      if (pendingW !== null && !jMove && !closing) { setWeapon(pendingW); pendingW = null; }
      stepSwap(dt);
      tickMeter(dt);
      if (wheelT > 0) { wheelT -= dt; if (wheelT <= 0) ui.onWeapon?.(WEAPONS.map((w) => w.label), wi, false); }
      const tg = closing ? closing.s : jTarget ?? attackToken;
      const th = tg && tg.st !== 'dead' ? Math.max(0, tg.hp) : -1;
      const warn = !!tg && isAtk(tg) && inWindow(tg);
      const tk = th * 2 + (warn ? 1 : 0);
      if (tk !== lastTh) { lastTh = tk; ui.onTarget?.(th, 3, warn); }
      { let padOn = false; const pads = navigator.getGamepads?.() ?? []; for (let i = 0; i < pads.length; i++) if (pads[i]?.connected) padOn = true;
        const cnt = soldiers.some((x) => x.hp > 0 && x.st !== 'dead' && inWindow(x)) || soldiers.some((x) => x.role === 'rifle' && x.rState === 'aim' && x.hp > 0);
        const pk = (padOn ? 4 : 0) + (cnt ? 2 : 0) + (chakCool <= 0 ? 1 : 0);
        if (pk !== lastPrompt) { lastPrompt = pk; ui.onPrompts?.(padOn, cnt, chakCool <= 0); } }
      drawRadar();
      if (pdT > 0) pdT -= dt;
      jas?.update(dt); if (jas) footLock(jas, dt);
      updateSoldiers(dt);
      updateChakram(dt); stepTracers(dt);
      footsteps(dt);
      threats();
    } else if (jas) { jas.update(dt); }
    // sparks
    for (let i = 0; i < SPK; i++) {
      if (spkLife[i] > 0) {
        spkLife[i] -= dt; spkVel[i * 3 + 1] -= 9 * dt;
        spkPos[i * 3] += spkVel[i * 3] * dt; spkPos[i * 3 + 1] += spkVel[i * 3 + 1] * dt; spkPos[i * 3 + 2] += spkVel[i * 3 + 2] * dt;
        if (spkPos[i * 3 + 1] < 0.015) { spkPos[i * 3 + 1] = 0.015; spkVel[i * 3] = spkVel[i * 3 + 2] = 0; spkVel[i * 3 + 1] = 0; if (!spkLand[i]) { spkLand[i] = 1; spkLife[i] = 2.5; } }
        if (spkLife[i] <= 0) spkPos[i * 3 + 1] = -10;
      }
    }
    spkGeo.attributes.position.needsUpdate = true;
    stepSteel(dt); stepDust(dt); stepTrail(dt);
    for (const o of pools) { o.t += dt; o.m.scale.setScalar(Math.min(1, 0.2 + o.t * 1.4)); }
    for (let i = 0; i < moteN; i++) { motePos[i * 3 + 1] += dt * 0.25; if (motePos[i * 3 + 1] > 14) motePos[i * 3 + 1] = 0; }
    motesGeo.attributes.position.needsUpdate = true;
    (sky.material as THREE.ShaderMaterial).uniforms.t.value = time;
    if (!running && jas) camYaw += dt * 0.15;
    updateCamera(killCam > 0 ? dt * 2 : rawDt);
    render();
  }
  // ---------- controller (standard gamepad mapping) ----------
  // left stick move, right stick camera, Square/X strike, Triangle/Y counter,
  // Cross/A or Circle/B dodge, R2/RT or L3 run, Options/Start to enter or resynchronize
  let padSy = 0;
  function pollPad(dt: number) {
    const gp = Array.from(navigator.getGamepads?.() ?? []).find((g) => g && g.connected);
    if (!gp) { pad.x = pad.y = 0; pad.run = false; return; }
    const dz = (v: number) => (Math.abs(v) < 0.18 ? 0 : (v - Math.sign(v) * 0.18) / 0.82);
    pad.x = dz(gp.axes[0] ?? 0); pad.y = dz(gp.axes[1] ?? 0);
    const cx = dz(gp.axes[2] ?? 0), cy = dz(gp.axes[3] ?? 0);
    camYaw -= cx * dt * 2.6; camPitch = Math.min(1.0, Math.max(-0.15, camPitch + cy * dt * 1.6));
    const b = gp.buttons.map((x) => x.pressed);
    const hit = (i: number) => b[i] && !pad.prev[i];
    if (paused) {
      const sy = Math.abs(pad.y) > 0.6 ? Math.sign(pad.y) : 0;
      if (hit(12) || (sy < 0 && padSy !== sy)) ui.onPadMenu?.('up');
      if (hit(13) || (sy > 0 && padSy !== sy)) ui.onPadMenu?.('down');
      padSy = sy;
      if (hit(0)) ui.onPadMenu?.('ok');
      if (hit(1) || hit(9)) ui.onPadMenu?.('back');
      pad.prev = b; return;
    }
    pad.run = !!(b[7] || b[10]);
    if (running) {
      if (hit(2)) strike();
      if (hit(3)) counter();
      if (hit(0)) dodge();
      if (hit(1)) throwChakram();
      if (hit(6) || hit(11)) takedown();
      if (hit(4) || hit(5)) pickWeapon((pendingW ?? wi) + (hit(4) ? -1 : 1));
      if (hit(12) || hit(13) || hit(14) || hit(15)) pickWeapon(prevW);
    }
    if (hit(9)) ui.onPadStart?.();
    pad.prev = b;
  }

  function render() { if (composer) composer.render(); else renderer.render(scene, camera); }
  raf = requestAnimationFrame(frame);

  // ---------- input ----------
  const keyMap: Record<string, string> = {};
  // read letters and digits by physical key so caps lock or a non-US layout can't break them
  const keyOf = (e: KeyboardEvent) => keyMap[e.key] ?? (/^Key[A-Z]$/.test(e.code) ? e.code.slice(3).toLowerCase() : /^Digit\d$/.test(e.code) ? e.code.slice(5) : e.key.toLowerCase());
  window.addEventListener('keydown', (e) => {
    if (!running || paused) return;
    const k = keyOf(e);
    if (['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' ', 'j', 'k', 'l', 'u', 'f', 'r', 't', 'shift'].includes(k) || e.key === ' ') e.preventDefault();
    if (e.repeat) return;
    room.key(k, true);
  }, sig);
  window.addEventListener('keyup', (e) => room.key(keyOf(e), false), sig);
  window.addEventListener('blur', () => { keys.clear(); if (running && !paused && !dead) ui.onPause?.(); }, sig);
  // Escape lets go of the mouse and the page never sees the key, so letting go is what pauses
  document.addEventListener('pointerlockchange', () => { if (!document.pointerLockElement && running && !paused && !dead) ui.onPause?.(); }, sig);
  /** take the mouse for the camera. Browsers refuse for about a second after Escape: a click on the room takes it then */
  const grabMouse = () => { try { (canvas.requestPointerLock?.() as unknown as Promise<void> | undefined)?.catch?.(() => {}); } catch { /* not allowed here */ } };
  canvas.addEventListener('contextmenu', (e) => e.preventDefault(), sig);
  canvas.addEventListener('dragstart', (e) => e.preventDefault(), sig);
  canvas.addEventListener('mousedown', (e) => {
    if (!running || paused) return;
    if (document.pointerLockElement !== canvas) { grabMouse(); return; }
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
    soldiers.length = 0; spawnQueue.length = 0;
    for (const m of splats) scene.remove(m); splats.length = 0;
    hp = MAXHP; kills = 0; wave = 0; dead = false; meter = 0; meterT = 0; slowmo = 0; streakT = 0; killCam = 0; dodgeT = 0; dodgeCool = 0; hopYaw = null; combo = 0; queued = false; jMove = null; jMv = null; closing = null; jTarget = null; attackToken = null; second = null; third = null; blockBy = null; turning = null; tokenCool = 1.5; hurtT = 0; staggered = false;
    if (jas) { if (jas.busy) jas.endMove(); jas.group.position.set(0, 0, 0); jas.yaw = 0; jas.stopGlide(); }
    camYaw = 0; camPitch = 0.16;
    hud();
    nextWave();
  }

  let tbScale = 1;
  let calib: { min: number; at: number; gap: number; atHit: number; atHitT: number; tr: number[][] } | null = null;
  /** test hook: measure pl {x, y, yaw} and hit time for a paired (clip, pair) by sampling both clips once from the origin */
  function solvePair(clip: string, pair: string, opts: { clock?: number; minGap?: number; headOnly?: boolean; yawTol?: number; early?: number; after?: number; before?: number; still?: boolean; at?: number } = {}) {
    const s = soldiers[0];
    if (!jas || !s) return null;
    const wm = weaponMeshes.get(W().mesh), tl = tips.get(W().mesh);
    if (!wm || !tl) return null;
    const acJ = jas.action(clip), acS = opts.still ? true : s.a.action(pair);
    if (!acJ || !acS) return { error: 'missing clip', clip: !!acJ, pair: !!acS };
    for (const o of soldiers) if (o !== s) o.a.group.position.set(30, 0, 30);
    if (jas.move) jas.endMove();
    if (s.a.move) s.a.endMove();
    const reset = (a: Actor) => { a.group.position.set(0, 0, 0); a.yaw = 0; a.stopGlide(); a.ease = 1000; a.syncInner(); };
    const A0 = opts.at ?? 0;
    const dur = -A0 + (opts.still ? acJ.getClip().duration : Math.min(acJ.getClip().duration, (acS as THREE.AnimationAction).getClip().duration));
    const dt = 1 / 60, N = Math.max(2, Math.floor(dur / dt));
    const J: number[][] = [], S: number[][] = [];
    reset(jas); reset(s.a);
    jas.play(clip, { snap: true, speed: 1, at: A0 }); if (!opts.still) s.a.play(pair, { snap: true, speed: 1 });
    const h = new THREE.Vector3(), g = new THREE.Vector3(), tp = new THREE.Vector3();
    for (let i = 0; i < N; i++) {
      if (i > 0) { jas.update(dt); s.a.update(dt); }
      jas.group.updateMatrixWorld(true); s.a.group.updateMatrixWorld(true); wm.updateMatrixWorld(true);
      jas.worldHips(h); wm.getWorldPosition(g); tp.copy(tl); wm.localToWorld(tp);
      if (opts.headOnly) g.lerp(tp, 0.65);
      J.push([A0 + i * dt, h.x, h.z, g.x, g.y, g.z, tp.x, tp.y, tp.z]);
      s.a.worldHips(h); S.push([h.x, h.y, h.z]);
    }
    const seg = (gx: number, gy: number, gz: number, tx: number, ty: number, tz: number, bx: number, by: number, bz: number, L: number) => {
      const d1x = tx - gx, d1y = ty - gy, d1z = tz - gz, rx = gx - bx, ry = gy - by, rz = gz - bz;
      const a = d1x * d1x + d1y * d1y + d1z * d1z, e = L * L, f = L * ry;
      let sN = 0, tN = 0;
      if (a <= 1e-9) tN = Math.min(1, Math.max(0, f / e));
      else { const c = d1x * rx + d1y * ry + d1z * rz, b = d1y * L, den = a * e - b * b;
        sN = den > 1e-9 ? Math.min(1, Math.max(0, (b * f - c * e) / den)) : 0; tN = (b * sN + f) / e;
        if (tN < 0) { tN = 0; sN = Math.min(1, Math.max(0, -c / a)); } else if (tN > 1) { tN = 1; sN = Math.min(1, Math.max(0, (b - c) / a)); } }
      return Math.hypot(rx + d1x * sN, ry + d1y * sN - L * tN, rz + d1z * sN);
    };
    const minGap = opts.minGap ?? 0.58, yawTol = opts.yawTol ?? 25;
    const i0 = Math.min(N - 1, Math.ceil(0.12 / dt)), i1 = Math.max(i0 + 1, Math.floor(Math.min(dur - 0.15, dur * 0.92, (opts.before ?? 99) - A0) / dt));
    const bMin = opts.clock !== undefined ? opts.clock - 32 : -180, bMax = opts.clock !== undefined ? opts.clock + 32 : 175, bStep = opts.clock !== undefined ? 4 : 8;
    let best: any = null, bestScore = Infinity;
    for (let bd = bMin; bd <= bMax; bd += bStep) {
      const br = (bd * Math.PI) / 180, sb = Math.sin(br), cb = Math.cos(br);
      for (let r = 0.85; r <= 2.45; r += 0.06) {
        const px = r * sb, py = r * cb, sx = px, sz = -py;
        const base = (look(-sx, -sz) * 180) / Math.PI;
        for (let dy = -yawTol; dy <= yawTol; dy += 5) {
          const sy = ((base + dy) * Math.PI) / 180, cs = Math.cos(sy), sn = Math.sin(sy);
          let minHip = Infinity, minBlade = Infinity, hi = i0, first = -1;
          const ia = Math.max(i0, Math.ceil(((opts.after ?? 0) - A0) / dt));
          for (let i = 0; i <= i1; i++) {
            const j = J[i], q = S[i];
            const wx = sx + q[0] * cs + q[2] * sn, wz = sz - q[0] * sn + q[2] * cs;
            if (q[1] > 0.55) { const hd = Math.hypot(j[1] - wx, j[2] - wz); if (hd < minHip) minHip = hd; if (minHip < minGap) break; }
            if (i >= ia) { const b = seg(j[3], j[4], j[5], j[6], j[7], j[8], wx, q[1], wz, 0.75); if (b < minBlade) { minBlade = b; hi = i; } if (first < 0 && b < 0.2) first = i; }
          }
          if (minHip < minGap) continue;
          // early: prefer the first clean contact (a strike that lands early beats one that lands after
          // seconds of swinging at air)
          if (opts.early && first >= 0) { hi = first; minBlade = Math.min(minBlade, 0.2); }
          const score = (opts.early ? (first >= 0 ? J[first][0] * opts.early : 9) : minBlade) + Math.abs(dy) * 0.0008;
          if (score < bestScore) {
            bestScore = score;
            // with Jaspreet at yaw 0, pairSpot gives the guard yaw = pl.yaw
            best = { clip, pair, hit: +J[hi][0].toFixed(2), pl: { x: +px.toFixed(3), y: +py.toFixed(3), yaw: +(base + dy).toFixed(1) }, worldYaw: +(base + dy).toFixed(1), minBlade: +minBlade.toFixed(3), minHipGap: +minHip.toFixed(3) };
          }
        }
      }
    }
    if (jas.move) jas.endMove(); if (s.a.move) s.a.endMove();
    return best;
  }
  /** test hook: play one paired move from the current weapon on guard 0, with an optional spacing override */
  function testMove(kind: string, idx: number, y?: number) {
    const s = soldiers[0]; if (!jas || !s) return null;
    const list = kind.split('.').reduce((o: any, k) => o?.[k], W() as any); const base: Mv = Array.isArray(list) ? list[idx] : list; if (!base) return null;
    const m: Mv = { ...base, pl: { ...base.pl, y: y ?? base.pl.y } };
    for (const o of soldiers) if (o !== s) o.a.group.position.set(20, 0, 20);
    s.hp = 99; s.st = 'hold'; s.fade = 1; s.a.model.traverse((o: any) => { if (o.isMesh) { o.material.opacity = 1; o.material.transparent = false; o.material.needsUpdate = true; } });
    if (jas.move) jas.endMove(); if (s.a.move) s.a.endMove();
    jas.group.position.set(0, 0, 0); jas.yaw = 0; jas.stopGlide(); jas.syncInner();
    s.a.stopGlide();
    const sp = { x: 0, z: -m.pl.y }; s.a.group.position.set(sp.x, 0, sp.z); s.a.yaw = Math.PI; s.a.syncInner();
    calib = { min: 9, at: 0, gap: 0, atHit: 9, atHitT: -9, tr: [] };
    startPaired(kind === 'kill' ? 'kill' : kind === 'counter' ? 'counter' : 'a2', m, s);
    return { clip: m.clip, y: m.pl.y, hit: m.hit };
  }
  // ?debug: live numbers on screen, so what feels off can be read as a number
  let dbgOn = /[?&]debug/.test(location.search);
  let dbgTip = -1; const dbgLog: string[] = []; let dbgEl: HTMLPreElement | null = null;
  const TBTEST = /[?&]tbtest/.test(location.search);
  const fullLog: string[] = []; let simT = 0;
  function dlog(ev: string, t = -1, extra = '') {
    if (TBTEST) { fullLog.push(`${simT.toFixed(2)} ${ev}${t >= 0 ? ' @' + t.toFixed(2) : ''} ${extra}`); if (fullLog.length > 20000) fullLog.shift(); }
    if (!dbgOn) return;
    dbgLog.unshift(`${time.toFixed(2)}s ${ev}${t >= 0 ? ' @clip ' + t.toFixed(2) : ''} ${extra}`); dbgLog.length = Math.min(dbgLog.length, 10);
  }
  function startDebug() {
    if (dbgEl) return;
    dbgEl = document.createElement('pre');
    dbgEl.style.cssText = 'position:fixed;left:8px;bottom:8px;z-index:9999;margin:0;padding:8px 10px;background:rgba(0,0,0,.72);color:#9ff;font:11px/1.35 ui-monospace,monospace;pointer-events:none;white-space:pre;max-width:46vw';
    document.body.appendChild(dbgEl);
    const tick = () => {
      if (!dbgEl) return;
      const lines: string[] = [];
      if (jas) {
        const g = jas.group.position;
        lines.push(`resolution ${dpr}x of ${DPR_MAX}x`);
        lines.push(`move ${jMove ?? '-'}  clip ${jas.moveName || 'loco'}  t ${jas.moveTime().toFixed(2)}/${jas.move ? jas.move.getClip().duration.toFixed(2) : '-'}`);
        lines.push(`hit at ${jMv ? jMv.hit.toFixed(2) : '-'}  tip->body ${dbgTip.toFixed(2)}m  glide ${jas.offset.length().toFixed(2)}m  pos ${g.x.toFixed(1)},${g.z.toFixed(1)}`);
        lines.push(`hp ${hp}  combo ${combo}  queued ${queued}  hurt ${hurtT.toFixed(2)}${staggered ? ' stagger' : ''}  streak ${streakT.toFixed(1)}  hitstop ${hitstop.toFixed(2)}`);
        if (jTarget) { const a = jas.worldHips(new THREE.Vector3()), b = jTarget.a.worldHips(new THREE.Vector3()); lines.push(`pair gap ${Math.hypot(a.x - b.x, a.z - b.z).toFixed(2)}m  guard ${jTarget.st} ${jTarget.a.moveName} hp ${jTarget.hp}`); }
        for (const x of soldiers) if (x.st !== 'dead') lines.push(`  guard ${x.slot}: ${x.st.padEnd(8)} hp ${x.hp}  ${x === attackToken ? 'ATTACKER 1' : x === second ? 'ATTACKER 2' + (x.wait > 0 ? ' (wait)' : '') : x === third ? 'ATTACKER 3' : x.role === 'rifle' ? 'RIFLE ' + (x.rState ?? '') : x.lunge > 0 ? 'feint' : ''} ${x.a.group.position.distanceTo(jas.group.position).toFixed(1)}m`);
      }
      lines.push('--'); lines.push(...dbgLog);
      dbgEl.textContent = lines.join('\n');
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }
  if (dbgOn) startDebug();
  window.addEventListener('keydown', (e) => {
    if (e.code !== 'Backquote') return;
    dbgOn = !dbgOn;
    if (dbgOn) startDebug(); else { dbgEl?.remove(); dbgEl = null; }
  }, { signal: ctrl.signal });
  if (ui.renderer || /[?&]tbtest/.test(location.search)) (globalThis as any).__room = { get jas() { return jas; }, soldiers, get st() { return { hp, kills, wave, jMove, combo, meter, dead, wi, closing: !!closing }; }, setWeapon, scene, camera, renderer, set speed(v: number) { tbScale = v; }, get log() { return fullLog; }, sim(sec: number, real = false) { const h0 = 1 / 60; for (let t = 0; t < sec; t += h0) { let h = h0; simT += h; time += h;
      if (real) { if (hitstop > 0) { hitstop -= h; h *= 0.06; } else if (slowmo > 0) { slowmo -= h; h *= 0.32; } } else { hitstop = 0; slowmo = 0; }
      if (pendingW !== null && !jMove && !closing) { setWeapon(pendingW); pendingW = null; }
      if (pdT > 0) pdT -= h; updateJaspreet(h); jas?.update(h); if (jas) footLock(jas, h); updateSoldiers(h); updateChakram(h); stepTracers(h); stepSwap(h); tickMeter(h); } threats(); }, takedown,
    press(k: string) { room.key(k, true); room.key(k, false); }, key(k: string, d: boolean) { room.key(k, d); }, feetChain(a: Actor) { const w = new THREE.Vector3(); return feetOf(a).map((f) => { const out: string[] = []; let b: any = f; for (let i = 0; i < 6 && b; i++) { b.getWorldPosition(w); out.push(b.name + ' ' + w.toArray().map((v: number) => v.toFixed(2)).join(',')); b = b.parent; } return out; }); }, headY(a: Actor) { return headPos(a).y; }, camStep(dt: number) { updateCamera(dt); }, heal() { hp = MAXHP; dead = false; }, setHp(n: number) { hp = n; hud(); }, reset() { reset(); }, get chak() { return chak; }, get turning() { return turning; }, testMove, solvePair, get calib() { return calib; }, get W() { return W(); }, cam(p?: number[], t?: number[]) { camOverride = p && t ? { p: new THREE.Vector3(...p), t: new THREE.Vector3(...t) } : null; } };
  const room: Room = {
    start() { if (!ready) return; running = true; document.documentElement.dataset.game = 'on'; sfx.unlock(); reset(); grabMouse(); },
    setMuted(m) { sfx.setMuted(m); },
    restart() { paused = false; sfxRaw.pause(false); running = true; reset(); grabMouse(); },
    pause(on) {
      if (!running || (on && dead)) return false;
      if (on === paused) return true;
      paused = on; keys.clear(); pad.x = pad.y = 0; pad.run = false; padSy = 0;
      sfxRaw.pause(on);
      if (on) { if (document.pointerLockElement === canvas) document.exitPointerLock(); }
      else { clock.getDelta(); grabMouse(); } // drop the time spent paused
      return true;
    },
    quit() {
      paused = false; running = false; keys.clear(); sfxRaw.pause(false); delete document.documentElement.dataset.game;
      reset();
      if (document.pointerLockElement === canvas) document.exitPointerLock();
    },
    key(k, down) {
      if (down) {
        if (paused) return;
        if (k === 'j' || k === 'attack') strike();
        else if (k === 'k' || k === 'counter') counter();
        else if (k === 't' || k === 'takedown') takedown();
        else if (k === 'l' || k === ' ' || k === 'dodge') dodge();
        else if (k === 'u' || k === 'f' || k === 'chakram') throwChakram();
        else if (k === 'q' || k === 'e' || k === 'weapon' || k === 'weaponprev') pickWeapon((pendingW ?? wi) + (k === 'e' || k === 'weaponprev' ? -1 : 1));
        else if (k === 'r' || k === 'swap') pickWeapon(prevW);
        else if (/^[1-9]$/.test(k) && +k <= WEAPONS.length) pickWeapon(+k - 1);
        keys.add(k);
      } else keys.delete(k);
    },
    dispose() {
      dbgEl?.remove(); dbgEl = null;
      cancelAnimationFrame(raf); ctrl.abort(); delete document.documentElement.dataset.game; ro.disconnect();
      if (document.pointerLockElement === canvas) document.exitPointerLock();
      sfxRaw.dispose();
      // free the GPU copies of every mesh's geometry, materials and textures; the parsed
      // .pak data the loader keeps is untouched, so a later visit only uploads it again
      scene.traverse((o) => {
        const m = o as THREE.Mesh;
        m.geometry?.dispose();
        for (const mat of ([] as THREE.Material[]).concat(m.material ?? [])) {
          for (const v of Object.values(mat)) if (v instanceof THREE.Texture) v.dispose();
          mat.dispose();
        }
      });
      composer?.dispose();
      renderer.dispose();
      // a renderer passed in (tests) belongs to the caller; ours also gives back its WebGL
      // context now instead of when the browser runs out (it allows about 16)
      if (!ui.renderer) renderer.forceContextLoss();
    },
  };
  return room;
}
