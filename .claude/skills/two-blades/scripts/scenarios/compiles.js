// Shader compiles after the fight starts: 80 s of varied fighting (strikes, parries, dodges, chakram, waves with
// riflemen), listing each new program and what uses it. Should return an empty list: anything new needs a
// stand-in in warmStandIns() (room.ts).
const frames = (n) => new Promise((res) => { let k = 0; const f = () => (++k >= n ? res() : requestAnimationFrame(f)); requestAnimationFrame(f); });
await frames(2);
const known = new Set(r.renderer.info.programs.map((p) => p.cacheKey));
const found = [];
const check = (tag) => {
  const fresh = r.renderer.info.programs.filter((p) => !known.has(p.cacheKey)); if (!fresh.length) return;
  for (const p of fresh) {
    known.add(p.cacheKey); const users = new Set();
    r.scene.traverse((o) => { for (const m of (o.material ? [].concat(o.material) : [])) if (r.renderer.properties.get(m)?.currentProgram === p) users.add(`${o.type} '${o.name}' <${o.parent?.name ?? ''}> ${m.type} transparent:${m.transparent} vc:${m.vertexColors} map:${!!m.map}`); });
    found.push({ tag, prog: p.cacheKey.slice(0, 40), users: [...users].slice(0, 3) });
  }
};
for (let k = 0; k < 4800; k++) {
  if (k % 25 === 0) r.press('j'); if (k % 90 === 45) r.press('k'); if (k % 170 === 100) r.press(' '); if (k % 300 === 200) r.press('f');
  if (k % 300 < 60) r.key('w', true); else r.key('w', false); if (k % 200 === 0) r.heal();
  r.sim(1 / 60);
  if (k % 10 === 0) { await frames(1); check(`t${(k / 60).toFixed(1)} w${r.st.wave}`); }
}
return found;
