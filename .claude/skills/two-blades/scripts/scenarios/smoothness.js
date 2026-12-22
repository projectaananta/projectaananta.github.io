// Smoothness check: 60 s of scripted fighting (strikes, parries, dodges, chakram, walking). Counts, per frame, the
// visible hips of every upright fighter moving over 0.12 m (7 m/s) or turning over 25 degrees (1,500 deg/s):
// "jump", "snapAtStart" (the frame a clip started), "snapMid" (inside a clip: often the clip's own data), and
// jumps mid guard sidestep. Also the blade-to-body distance on hits (tipP50/P90/Max: blows must still land) and
// the slowest update frames (spawn hitches). Fights are random: compare totals over two or three runs.
// Reference on the branch that fixed snaps, lurches, the guard sidestep and spawn hitches (2026-12-22):
//   before: jump 29, snapAtStart 68, snapMid 81, guardDodgeJump 4, tipMax 0.74, maxStepMs 61
//   after:  jump 16-29, snapAtStart 14-21, snapMid 43-74, guardDodgeJump 0, tipMax 0.27-0.28, maxStepMs 4-8
const V = r.jas.group.position.constructor, Q = r.jas.group.quaternion.constructor;
const v = new V(), q = new Q(), f = new V();
const read = (a) => { a.hips.getWorldPosition(v); a.hips.getWorldQuaternion(q); f.set(0, 0, 1).applyQuaternion(q);
  return { x: v.x, z: v.z, yaw: Math.atan2(f.x, f.z), upright: v.y > 0.7 && Math.abs(f.y) < 0.5, clip: a.moveName || 'loco', t: a.moveTime() }; };
const prev = new Map(); const c = { jump: 0, snapAtStart: 0, snapMid: 0, guardDodgeJump: 0 }; let maxStep = 0, slow = [];
const actors = () => [['J', r.jas], ...r.soldiers.filter((s) => s.st !== 'dead' && s.hp > 0).map((s) => ['G', s.a])];
r.sim(2.5);
for (let k = 0; k < 3600; k++) {
  if (k % 25 === 0) r.press('j'); if (k % 90 === 45) r.press('k'); if (k % 170 === 100) r.press(' '); if (k % 400 === 200) r.press('f');
  if (k % 300 < 60) r.key('w', true); else r.key('w', false);
  const t0 = performance.now(); r.sim(1 / 60); const ms = performance.now() - t0; if (ms > maxStep) maxStep = ms; if (ms > 8) slow.push(+ms.toFixed(1));
  for (const [id, a] of actors()) {
    const n = read(a), p = prev.get(a);
    if (p && n.upright && p.upright) {
      const d = Math.hypot(n.x - p.x, n.z - p.z); let dy = Math.abs(n.yaw - p.yaw); if (dy > Math.PI) dy = 2 * Math.PI - dy; const deg = dy * 180 / Math.PI;
      const started = n.clip !== p.clip || n.t < p.t;
      if (d > 0.12) { c.jump++; if (id === 'G' && n.clip === 'Dodge') c.guardDodgeJump++; }
      else if (deg > 25) { if (started) c.snapAtStart++; else c.snapMid++; }
    }
    prev.set(a, n);
  }
}
const tips = r.log.filter((l) => / hit @/.test(l)).map((l) => +(l.match(/tip ([\d.]+)m/) || [0, NaN])[1]).filter((x) => !isNaN(x)).sort((a, b) => a - b);
const qt = (p) => tips.length ? tips[Math.floor(p * (tips.length - 1))] : null;
return { pops: c, hits: tips.length, tipP50: qt(0.5), tipP90: qt(0.9), tipMax: qt(1), kills: r.st.kills, wave: r.st.wave, lateWhoosh: r.log.filter((l) => /late/.test(l)).length, maxStepMs: +maxStep.toFixed(1), slowSteps: slow };
