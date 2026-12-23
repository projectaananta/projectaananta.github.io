---
name: two-blades
description: How the Two Blades combat game on /play/ is built (three.js room in src/scripts/room/room.ts, its sound in sfx.ts, the encrypted .pak packs, the HUD in play.ts and play.astro), the rules its fights must keep, and how to test a change by driving the fight headlessly. Use this whenever a task touches the game in any way, even a small one, like "Jaspreet's dodge feels slow", "the guard floats after the mace kill", "add a weapon", "the parry window is too tight", "the musket shot is unfair", "make the camera better", "the game lags", tuning hits, kills, counters, guards' AI, the combo meter, the HUD or controller input, or when /play/ breaks.
---

# Two Blades

Two Blades is the fight on `/play/`: Jaspreet against waves of the Royal Guard in an
Animus-style white room, in live 3D. It is one long closure (`createRoom` in
`src/scripts/room/room.ts`, about 2,450 lines) that the play page loads on demand.

Most of what makes the fights look right is measured, not designed: clip times where a
blade meets a body, spots where a guard must stand so a paired kill lines up, frames where
a death clip stops being grounded. Read "Rules" before changing anything that moves a body
or times a hit, because nearly every rule there is the fix for a bug that already shipped
once.

## Where things are

| File | What it holds |
|---|---|
| `src/scripts/room/room.ts` | Everything in the room. Module top: `WEAPONS` (each weapon's moves), `BEATS`, `DEATH_END`, `GUARD_ATK`, `unpack()`, the `Actor` class. Inside `createRoom`, sections marked `// ---------- name ----------`: room, state, loading, weapons, Jaspreet, soldiers, camera, loop, controller, input, then the test hooks and the `Room` object. |
| `src/scripts/room/sfx.ts` | Web Audio: the game's recordings from `a.pak` plus a few synthesized cues (`warn`, `cock`). Everything goes through `ok()`, which wakes a suspended context and skips that one sound. |
| `src/scripts/room/pakver.ts` | `PAKV`: a content hash per pack, used as `?v=` so a changed pack is never served stale from cache. |
| `src/scripts/pages/play.ts` | The page script: WebGL probe, `import('../room/room')`, every HUD callback (`onHud`, `onTarget`, `onCombo`, `onWeapon`, `onPrompts`, `onArms`), touch buttons, mute, fullscreen, and `room.dispose()` on leaving. |
| `src/pages/play.astro` | The markup and styles of the stage, HUD, wheel, start and desync screens. |
| `public/play/{j,s,a,c}.pak` | Encrypted packs (AES-GCM, optionally gzipped): `j` Jaspreet's rig, weapons and clips; `s` the guard; `a` audio; `c` the chakram. |

The packs are built outside this repo (clips baked in Blender, measured with the tools in a
separate `fight/` folder, for example `fight/br/deathsnap.mjs`). If a task needs a clip that
isn't in a pack, say so: it can't be done from here. When a pack changes, its hash in
`pakver.ts` must change in the same commit.

## How a fight works

**Actors.** `Actor` wraps a skinned model: an `AnimationMixer`, a three-way locomotion blend
(`loco`), root motion read from the root bone (not the hips) and a one-shot `move`. Actions
are made on first use (`action()`), not all 146 up front. The group is the character's
logical spot; `inner` carries a visual `offset` and `yawOff` that close on a critically
damped spring (`GLIDE_SPRING` × `ease`, with `offVel`/`yawVel`): the glide starts from rest
and settles by 3 / `ease`. `shiftTo()` moves or turns the logical character while the body
stays where it is on screen and glides over; `turnTo()` and `faceToward()` use it, so a
facing change is never a one-frame snap. That glide is how two bodies meet for a paired
move without popping. Both rigs share one skeleton, so any clip plays on either one.

**Root motion.** Travel is taken only from a move at full weight with nothing fading
(`travel` in `update()`): the walk and run loops play in place, and while blend weights
change the hips slide between two clips' spots, which used to read as travel. A cut
(`snap`) pins the hips where the new clip's first frame has them and glides the body over;
`settleHere()` after a cut makes that spot his real one, so nothing glides under a move that
carries him on its own footwork (the dodge hop, the block-turns); a `keepAnchor` cut does the
same from the old anchor and has no caller at the moment. Replaying the clip already playing is always a cut. `play()` and
`endMove()` measure the hips before `absorb()` moves the logical spot. `update()` ends with
the one full matrix refresh per frame; code that reads bones or weapons with
`localToWorld()` relies on it.

**Stances.** Each weapon waits in the idle its clips start from (`stance`: `L` knife, left foot
forward; `S` sword and `H` heavy, right foot forward), and `absorb()` measures facing against
the stance a clip ends in (`RIGHT_FOOT`). A side or back parry steps round first with a
block-turn clip (`stepRound()`, `BLOCK_TURNS`, the weapon's `lead`), then plays the parry.

**The mixer.** Always advance clips with `mix(dt)`: it saves the mixer's own rotations, and
`unpin()` restores them before the next frame, so the pose fade and foot lock never stack.

**The root bone.** Each update the hips are pinned to the anchor by adding a correction to
the root (`pin`), and `unpin()` takes exactly that off before the mixer runs. Never reset
the root to a rest pose instead: three.js's mixer only writes a bone when its value changed
since the last frame it wrote, so a reset leaves the root at rest on any frame the clip
holds still (that was an 18 cm hip pop at the start of every move).

**Moves.** A weapon (`WEAPONS`) lists `Mv` entries per kind: `front`, `left`, `right`,
`backLeft`, `backRight`, `a2`, `a3`, `kill`, `counter`, `ender`, plus optional `chain`
(the gada's long finishers played blow by blow with `seg`) and `counterDir`.
`mv(clip, hit, x, y, yaw, pair)` says:
- `clip`: Jaspreet's clip. `pair`: the guard's half (`'S_' + clip` by default).
- `hit`: clip time (seconds, at speed 1) of the contact frame.
- `pl`: where the guard's origin sits in Jaspreet's frame at the strike (game axes: x
  right, y forward, yaw in degrees), measured so the hand meets the chest on `hit`.
- `mvLate`: no paired guard clip exists; he holds his ground and reacts on contact.

`strike()` picks the target (`pickTarget`, a forward cone), decides the kind (a kill if the
blow will finish him or a kill streak is on), lets a fresh guard turn a plain strike aside
(`guardDefends`), then `engage()` → `startPaired()`. Hits are judged by the swept blade:
grip-to-tip segment against the body (`segDist`), not by the clip time alone. `BEATS` adds
extra small contacts inside long kills and counters.

**The fight director.** Up to three guards hold an attack token (`attackToken`, `second`,
`third`); `pace()` spaces attacks by crowd size and wave. A guard's swing goes `tell`
(glint) → `attack`; `inWindow()` is the parry window, from the glint until just after his
`atk.hit`. Riflemen (`rifleman`, `musketman`) aim with a warning and fire only when
`clearShot()` allows.

**Jaspreet's walk** has a velocity (`jVel`) that speeds up over about 0.2 s and brakes
faster; the gait and the loops' speed follow it. **The camera** follows the hips across
the floor at a steady 1.47 m (it follows him down once he's dead); the hit lean goes on
`camPos`, and shake is smooth sines. **Resolution** follows the frame rate
(`adaptResolution`: a quarter step down below 48 fps, back up after four good seconds);
`?debug` shows it.

**The loop.** `frame()` clamps `dt` to 1/20 s and scales it by `tbScale` (tests), then
applies `hitstop` (×0.06) or `slowmo` (×0.32), then updates Jaspreet, swaps, the meter,
HUD callbacks (only when their value changes), soldiers, chakram, tracers, footsteps,
threats, effects and the camera. The camera runs on real time (`rawDt`), except during the
kill cam.

**Pausing.** `room.pause(true)` stops `frame()` before anything advances (time, fight, meter)
and suspends the audio; only the controller is read, for the menu. New per-frame work belongs
after that check. Avoid `setTimeout` for fight events: it keeps running through a pause.

**Talking to the page.** Only through `RoomUI` callbacks; the room never queries the HUD.
While a match runs, `room.start()` sets `html[data-game="on"]`. The site's letter shortcuts
(`src/scripts/shortcuts.ts`) and the background wave (`src/scripts/wave.ts`) read it to
stand down, so keep setting and clearing it in `start()` and `dispose()`.

## Rules

Each rule below fixed a real bug. Where it lives is given by function name, since line
numbers drift. `references/invariants.md` has the longer list with the commits behind them.

1. **A dead guard never plays another clip, and never floats.** Some game death clips snap
   the hips back to standing height while the body lies flat. Two guards catch this:
   `DEATH_END` (measured per clip: stop there) and the backstop in `updateSoldiers` (while
   dying, remember the pose each frame the hips are below 0.45 m; if they rise above 0.6 m,
   put the pose back and freeze). A new kill or counter clip needs a `DEATH_END` entry if
   its pair snaps up. Check the `?tbtest` log for "held at its last grounded frame".
2. **Kills and counters can't be interrupted**, by input, a hit or the chakram. They're
   the payoff; cutting one leaves two bodies mid-pair.
3. **Falls keep their spot.** A collapse starts where the body is on screen (`keepPlace`
   bakes the offset first), so it never slides or pops.
4. **Paired spacing is measured, not guessed.** When a strike looks like it misses or
   passes through a body, re-solve its `pl` and `hit` with `solvePair`, constrained as in
   "Solving spacing" below, don't hand-tune. The early target: the blade tip within about 0.3 m of the body on the
   hit frame, and the hips never closer than about 0.58 m during the move.
5. **Fair musket fire** (`clearShot`, `shotDodged`): no shot while Jaspreet is locked in a
   kill, counter, parry, takedown, stagger or dodge; at least 1.4 s between shots; never
   before the full warning (1.15 s) has shown. A dodge, or a counter press with no blade
   coming, in the last 0.9 s of the warning clears the shot.
6. **Feet don't skate, cuts don't pop.** While a body glides (`offset` or `yawOff` not
   zero), `footLock` pins a planted foot with two-bone IK. A hard cut between moves decays
   the old pose over 0.1 s (inertialization, `Actor.bones`). The root and hips' rotation
   stays out of that blend (it carries the facing; blending it spins him), but the root's
   height fades with the pose (`inertY`), and on a hard cut (snap start, `endMove`)
   `keepFacing()` keeps the hips' facing and lets the glide turn it out, about the hips, not
   the group origin. Cross-fades don't use `keepFacing()`: the fading clip still shows the
   turn `absorb()` baked in.
7. **No back-to-back repeats.** Kills go through `pickFresh` (`recentClips` keeps the last
   three).
8. **A sound can never stop a move.** `sfx` is wrapped in a proxy that catches every
   throw. Keep new sound calls inside that wrapper; Safari needs the context woken on a
   real gesture (`unlockOnce`) and decodes one clip at a time.
9. **Everything the room adds, `dispose()` removes.** Listeners take the shared `ctrl`
   signal (`sig`); `dispose()` closes the AudioContext, frees geometries, materials and
   textures, and gives back the WebGL context. Visiting `/play/` repeatedly through the
   client router must not grow memory or WebGL contexts.
10. **three.js stays on `/play/`.** Only `play.ts` imports the room, and only with a
    dynamic `import()`. Never import `room.ts` from shared code.
11. **Set facing with `turnTo()`/`faceToward()`, positions with `shiftTo()`.** Writing
    `a.yaw` directly turns the body in one frame (it was 97° when Jaspreet was hit). The
    exceptions are per-frame smooth turns (`yaw += angDiff(...) * (1 - exp(-dt * k))`).
12. **No work in a single frame that can wait.** A wave's guards spawn one per frame
    (`spawnQueue`); guard meshes carry a bind-pose bounding sphere (computing a skinned
    one skins every vertex on the CPU); everything drawn later in the fight has a stand-in
    in `warmStandIns()` (a fading guard too: transparent is a different shader) so its
    shader compiles at load. `scripts/scenarios/compiles.js` lists any shader compiled
    after the fight starts (it should list none). A new effect or material that first
    appears mid-fight needs a stand-in there (and must not be frustum-culled, so the first
    render draws it through the bloom pass's linear target).

## Making changes

- **Feel and timing** (dodge speed, windows, slow motion, hitstop, meter): the numbers sit
  where they are used, each with a comment saying why. Change the number and its comment
  together, keeping to plain, measured words ("1.4 s spacing"), as the existing comments
  do.
- **A new move on an existing weapon:** add an `mv(...)` with a first guess, solve its
  spacing with `solvePair`, put the result in the table, add `BEATS` for extra contacts and
  `DEATH_END` if its pair is a death that snaps up. Then run it in the test scenario.
- **Solving spacing, carefully.** Unconstrained, `solvePair` happily returns a grazing
  contact early in the swing from some odd angle (for `Knife_Kill_V02` it offers a 0.13 s
  touch from the side, while the real blow lands at 0.87 s from the front). So always pass
  `clock`: the bearing in degrees where the guard should stand, `atan2(pl.x, pl.y)` of the
  current entry or 0 for straight ahead, and `after`/`before` around the contact you can
  see in the clip when you know it. Compare the result with the entry it replaces. With
  `clock` set, re-solving an existing move should give back its current numbers; if it
  doesn't, the clip changed or the search is off, and you should find out which before
  pasting anything.
- **A new weapon:** a `WEAPONS` entry, its mesh in `j.pak` (so it's a pack change), an
  icon at `public/play/icons/w_<id>.webp`, a `SHINE` entry for its material, and a place on
  the wheel (the wheel divides 360° by the weapon count).
- **Guards' AI:** the director (`pace`, `dropAtk`, the token) decides who attacks; the
  per-guard state machine is in `updateSoldiers`. Keep it fair: the player has to be able
  to read every attack (glint, warning icon, rising tone).
- **HUD:** add a `RoomUI` callback, call it from the loop only when its value changes (the
  loop runs 60 times a second), and draw it in `play.ts` and `play.astro`.

## Testing

Start the dev server if it isn't running: `npx astro dev --background` (port 4321).

**Drive it headlessly.** `scripts/tb-run.mjs` opens `/play/?tbtest` in headless Chrome,
starts a match and runs a scenario against `window.__room`, then prints the game state and
the event log ("hit @0.65 tip 0.12m", "KILL hit", "death clip held…", "Jaspreet hit by
guard 0"). It needs `playwright-core` in the folder you run it from:

```bash
cd <scratch dir> && npm i playwright-core   # once
node <skill dir>/scripts/tb-run.mjs                       # default scenario: strikes, a parry, a dodge
node <skill dir>/scripts/tb-run.mjs --weapon 4            # same with the gada (index into WEAPONS)
node <skill dir>/scripts/tb-run.mjs --scenario my.js      # your own steps
```

A scenario is the body of an async function that gets `r` (`window.__room`) and returns
what to print. `references/tbtest-api.md` lists what `__room` offers: `sim(seconds)` steps
the fight without waiting for real time, `press(key)` taps a game key, `testMove(kind,
i)` plays one paired move on guard 0, and `solvePair(clip, pair, opts)` searches for the
spacing and hit time of a paired move.

Read the log for what the change was about, and check the console errors the script
prints (it should print none).

**Smoothness.** `scripts/scenarios/smoothness.js` counts pops (hips moving over 7 m/s or
turning over 1,500°/s in one frame), blade distances on hits and the slowest frames over
60 s of fighting; its header has the reference numbers. Run it two or three times before
and after any change to movement, blending or spawning (`--scenario <skill
dir>/scripts/scenarios/smoothness.js`).

**Look at it.** The headless run proves timing and state, not how it looks. For anything
visual (a body's pose, a camera move, an effect), say what to look at and ask the user to
check `http://localhost:4321/play/` (add `?debug` or press the backquote key for the live
overlay: current clip and time, hit time, tip-to-body distance, glide, the director's
attackers).

**Before calling it done:** `npm run build` (runs `astro check`) passes with no new errors
or warnings; the default scenario still runs clean; if the change touched `dispose()` or
listeners, go to `/play/` and away twice with the client router and check the console.

## Commit messages

The history uses short lines that state the behaviour, not the code: "counters close
faster; a fall that ends off the floor replays", "Fair musket fire (no shot during
kill/counter/parry/stagger, 1.4 s spacing, full warning)". Follow that.
