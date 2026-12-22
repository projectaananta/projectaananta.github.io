# The `?tbtest` hook: `window.__room`

Loading `/play/?tbtest` (or creating the room with `ui.renderer` set, as an outside test
harness does) exposes `globalThis.__room` and turns on the full event log. It's defined
near the end of `createRoom` in `src/scripts/room/room.ts`; read it there if something
below seems off, since the code is the source of truth.

The room must be loaded (the start button enabled) before these work. `scripts/tb-run.mjs`
waits for that and clicks start.

## Stepping time

| Member | What it does |
|---|---|
| `sim(sec, real = false)` | Steps the whole fight `sec` seconds at 1/60 s per step, as fast as the CPU allows. Runs Jaspreet, the guards, chakram, tracers, swaps, the meter and `threats()`. With `real = false` (default) hitstop and slow motion are skipped, so clip timings read cleanly; pass `true` to include them. Doesn't render. |
| `speed = n` | Scales real time in the live loop (`tbScale`). `0.25` plays the room at quarter speed for watching. |
| `camStep(dt)` | Steps the camera alone. |

## Input

| Member | What it does |
|---|---|
| `press(k)` | Taps a game key (down then up). Keys as in `room.key`: `j` strike, `k` counter, `t` takedown, `' '` or `l` dodge, `u` or `f` chakram, `q`/`e` weapon, `r` swap, `1`–`5` a weapon. |
| `key(k, down)` | Holds or releases a key: movement is `w a s d` or arrows, `shift` runs. Hold, `sim()`, then release. |
| `setWeapon(i)` | Equips weapon `i` (index into `WEAPONS`: 0 talwar, 1 tegha, 2 katar, 3 nagni barsha, 4 gada). |
| `takedown()` | Calls the x5 takedown directly. |
| `heal()` | Full health, not dead. |

## Reading state

| Member | What it gives |
|---|---|
| `st` | `{ hp, kills, wave, jMove, combo, meter, dead, wi, closing }`: Jaspreet's side. `jMove` is the move kind playing (`a1`…`ender`, `kill`, `counter`) or null. |
| `soldiers` | The guards: each has `slot`, `st` (`enter`, `approach`, `hold`, `held`, `tell`, `attack`, `react`, `dead`), `hp`, `role` (`sabre`/`rifle`), `a` (its `Actor`). |
| `jas` | Jaspreet's `Actor`: `moveName`, `moveTime()`, `group.position`, `offset`, `yaw`. |
| `log` | The event log, one string per event, newest last: `"<sim time> <event> @<clip time> <extra>"`. Events include `whoosh`, `hit … tip 0.12m blade <clip> hit 0.65`, `KILL hit`, `fall (forced)`, `Jaspreet hit by guard N`, `shot DODGED`, `FINAL BLOW`, `death clip held at its last grounded frame N <clip>`, `death clip lifted him off the floor…`. Capped at 20,000 lines. |
| `headY(actor)` | World height of an actor's head (deaths are judged by the head). |
| `feetChain(actor)` | World positions up each leg chain: for checking foot locking. |
| `chak` | Chakram state. |
| `W` | The equipped weapon's entry from `WEAPONS`. |
| `scene`, `camera`, `renderer` | three.js objects, for inspection only. |

## Calibrating paired moves

| Member | What it does |
|---|---|
| `testMove(kind, idx, y?)` | Plays one paired move of the equipped weapon on guard 0, from a clean start: `kind` is a key of the weapon (`front`, `a2`, `kill`, `counter`…), `idx` the entry, `y` an optional spacing override. Then `sim()` through it and read `calib`. |
| `calib` | After `testMove`: `{ min, at, gap, atHit, atHitT, tr }`: closest tip-to-body distance and when, the hip gap, the distance at the hit time. |
| `solvePair(clip, pair, opts)` | Searches guard spots around Jaspreet (bearing, distance 0.85–2.45 m, yaw ±`yawTol`) for the one where the blade passes closest to the guard's body without the hips ever closing under `minGap` (0.58 m). Returns `{ clip, pair, hit, pl: { x, y, yaw }, minBlade, minHipGap, … }`, ready to paste into `mv(clip, hit, pl.x, pl.y, pl.yaw, pair)`. Options: `clock` (search ±32° around a bearing), `minGap`, `yawTol`, `headOnly` (judge by the blade's outer part), `early` (prefer the first clean contact over the closest), `after`/`before` (clip-time window), `at` (start time in the clip), `still` (guard doesn't play a clip). |
| `cam(p?, t?)` | Pins the camera at position `p` looking at `t` (arrays); call with no arguments to release. |

## Example scenarios

Strikes on the nearest guard, then read the hits:

```js
r.sim(3);                                  // guards walk in
for (let i = 0; i < 6; i++) { r.press('j'); r.sim(0.6); }
return r.log.filter((l) => / hit |KILL/.test(l));
```

Check one kill lines up:

```js
r.setWeapon(4); r.sim(3);
r.testMove('kill', 0); r.sim(4);
return r.calib;
```

Re-solve a move's spacing after a clip changed. Give `clock` (the bearing the guard
should stand at, from the current entry's `pl`), or the search can settle on an early
graze from the side: unconstrained, this move comes back as a 0.13 s touch at bearing 44°;
with `clock` it comes back as the table's own `0.87, -0.114, 1.626, -176`. A full search
takes about 0.2 s.

```js
r.setWeapon(1); r.sim(3);
const pl = { x: -0.114, y: 1.626 };                 // the current entry
const clock = (Math.atan2(pl.x, pl.y) * 180) / Math.PI;
return r.solvePair('Knife_Kill_V02', 'S_Knife_Kill_V02', { clock, after: 0.6, before: 1.1 });
```

Make sure no dead guard floats after a fight:

```js
r.sim(3);
for (let i = 0; i < 20; i++) { r.press('j'); r.sim(0.5); }
r.sim(4);
return { held: r.log.filter((l) => /held|lifted/.test(l)), guards: r.soldiers.map((s) => [s.slot, s.st, r.headY(s.a).toFixed(2)]) };
```
