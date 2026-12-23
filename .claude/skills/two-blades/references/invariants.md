# Rules the fights keep, and where they came from

Every line here was a bug that shipped, then a fix. The commit is given so `git show
<hash>` brings back the full change. Code locations are function names in
`src/scripts/room/room.ts` unless another file is named.

## Bodies and deaths

- **Dead bodies never float.** Death clips that snap the hips back up near their end stop
  at their last grounded frame: `DEATH_END`, measured per clip (0300e9f, 1af6f39, 5d7af03).
  Any other clip is caught by the backstop in `updateSoldiers`: the pose is saved each frame
  the hips are under 0.45 m and put back if they rise over 0.6 m (ef35786, e19bdf8).
- **Dead bodies never play another clip** (ef35786). Once `st` is `dead` and the actor is
  frozen, nothing may call `play` on it.
- **Deaths are judged by the head**, measured from the standing pose at spawn, so a body
  already lying down isn't collapsed again (340eecf).
- **A body lying on its side is never stood back up** (6495f18).
- **Killed guards always fall** (f304759); a fall that ends off the floor replays (e1415a5).
- **The death clock waits for paired kills** (6e728d9): a guard killed inside a paired move
  dies on that move's timing, not earlier.
- **Falls keep their spot**, no slide or pop: `keepPlace` bakes the visual offset into the
  position before the collapse (3ed625f).

## Paired moves

- **Hits come from blade contact**: the swept grip-to-tip segment crossing the body, not
  the clip time alone (fe18474). The calibration target at the time: 38 of 39 moves land
  within 0.3 m on the hit frame.
- **Spacing is solved, not guessed**: `solvePair` (87e42a9), and re-solved whenever a clip
  changes (bc7ebb9, 58219cc, 6495f18).
- **The guard turns to meet the strike** (fe18474); directional strikes keep him where he
  stands and Jaspreet turns and steps into him.
- **Kills and counters can't be interrupted**; the chakram leaves a guard in a kill alone
  (ff9f51d).
- **A chakram thrown mid-move doesn't turn Jaspreet** (3bf84ce).
- **Feet are locked with two-bone IK while bodies glide** into paired moves (12fa7ad).
- **Moves blend by inertialization** (0.1 s halflife), with root and hips left out, which
  stopped the spin on cuts (f304759, 7c5db0b).
- **Kill variety: no back-to-back repeats** (`pickFresh`, fe18474).
- **The gada's swingless finisher is dropped**: Finisher_02 never passes 7 m/s of weapon
  speed, so only 01 and 03 strike, and the gada breaks guard (f304759).

## Fairness

- **Musket fire is fair** (`clearShot`, 55cf64e): no shot during a kill, counter, parry,
  takedown, stagger or dodge; 1.4 s between shots; never before the full warning. A dodge,
  or a counter press with no blade coming, in the last 0.9 s of the warning clears the
  shot with a tracer.
- **Every attack can be read**: a glint before a sword swing (parry window from glint
  start, f4c89a5), a red threat marker (942d649), a warning icon and rising tone before a
  shot (7c5db0b).
- **Guards' swings are committed**: once swung they don't track you (8331e27). Mashed
  strikes meet a committed riposte (942d649).
- **Up to three attackers**, spaced by crowd size and wave (`pace`, 8331e27).
- **The block holds at blade contact** until the guard's swing ends (755422c).
- **Dodge has i-frames** (8331e27) and cools during combos (8058745).

## Feel

- **Dodge** reads the stick first, never snaps to idle, has no end twist, follows a bell
  speed curve; the back-step keeps facing (0b16ba8). The back hop is the game's own
  `Sword_Dodge_Back_2m` with its root motion, turning away from the push so the hop follows
  the stick (79b1bfe).
- **Weapon swaps** sheathe and draw over 0.26 s (0b16ba8); a pick made mid-move is drawn
  when the move ends (ee92ac5).
- **Combo meter** counts landed blows across guards and breaks on a hit taken, a whiff or a
  1.6 s lull; x5 opens the takedown on T or L2 (3bbedc0).
- **Freeflow**: an input buffer, a dash into the strike, counter any glint, short-range
  forward-cone targeting with a lunge so strikes connect (f304759, 77692ac, a4272ec).
- **Final blow**: slow motion and a camera cut (0a418b2).

## Input and sound

- **Keys are read by physical key** (`e.code`), so caps lock or a non-US layout can't
  break them (87e7a84).
- **Game keys take priority over the site's shortcuts while fighting** (b290093,
  fa28392): `html[data-game="on"]` and `src/scripts/shortcuts.ts`.
- **A sound can never block a move** (87e7a84): the `sfx` proxy catches every throw.
- **Safari audio**: wake the context on a real gesture, decode clips one at a time, trim
  the AAC priming silence (f4c89a5).
- **Packs load by content hash** (`PAKV`, 9b4816c).
- **No WebGL**: the page says so instead of failing silently (8b04f7f).

## Smoothness (fix/review-perf-a11y, 2026-12-22)

- **The glide is a critically damped spring** (`GLIDE_SPRING`): the exponential it replaced
  started at full speed (0.31 m in a strike's first frame).
- **The root is unpinned, never reset to rest** (`pin`, `unpin()`): the reset broke three.js's
  write-on-change and popped the hips 18 cm at the start of every move.
- **The root's height fades through a cut** (`inertY`): the hips dropped 10–14 cm in one frame
  into a crouched move, feet pushed into the floor.
- **Hard cuts keep the facing** (`keepFacing()`, about the hips): snaps at move starts went
  from 68 to about 17 a minute.
- **Facing changes go through `turnTo()`**: being hit, parrying, a guard's swing start, his
  defence and the chakram throw used to turn the body in one frame.
- **The guard's sidestep** rises and falls (peak 6.4 m/s, 1.7 m), and his ring-keeping
  pauses during it: the old push started at 8 m/s and ring-keeping walked him at once
  (up to 17 m/s). The Dodge clip plays in place: it has no root travel.
- **No spawn hitch**: actions made on first use (11 ms per guard → under 1), one guard per
  frame, and shader stand-ins at load (7 compiles mid-fight → 0). Slowest frame 61 ms → 8 ms.

## Smoothness, second pass (2026-12-22)

- **Root motion only at full weight, nothing fading**: rifleman strafe-to-idle shot 0.9 m in six
  frames, and Jaspreet surged as he stopped running.
- **Hips measured before `absorb()`**: measured after, a cut's end threw the body by the
  spot's shift (0.6 m at the end of the dodge hop).
- **The dodge hop is a cut, settled where he stands** (`settleHere()`): the hop runs on its own
  footwork with no glide back, and its turn pivots on the hips (`turnBy()`).
- **Replaying the playing clip is a cut**: riflemen's idle and strafes jumped to frame 0.
- **Jaspreet's walk accelerates and brakes** (`jVel`); stop slide 0.23 m.
- **Camera**: steady height, the hit lean on `camPos` (it never showed), smooth shake.
- **One matrix refresh per actor per frame**, at the end of `update()`, after the pin: it was
  three, and `footLock()`'s was the one hit detection relied on.
- **Blends are frame-rate independent** (`locoFrom`).
- **No per-frame garbage from the room's own code**, and guard meshes carry a bind-pose
  bounding sphere: computing a skinned one cost 47 MB per 10 s of fighting. What churn is left
  is three.js's interpolants.
- **Resolution adapts to the frame rate** (`adaptResolution`).
- **Shader stand-ins cover the trail, the chakram and a fading guard**: four compiles mid-fight → 0.

## Parry footwork and feet (2026-12-23)

- **Weapons wait in the idle their clips start from** (`stance`): the knife idle twisted him 110
  degrees into every talwar and gada move.
- **Side and back parries step round first** (`stepRound()`): they used to spin him on the spot.
- **Clips advance through `mix()`**: on held frames the pose fade was applied twice and the feet
  jumped.
- **Toes stay out of the floor** (`floorFeet()`): the locked ankle let them point down through it.

## Page lifecycle

- **Leaving `/play/` frees everything** (8dacb00): listeners on the shared signal, the
  AudioContext closed, GPU resources disposed, the WebGL context given back.
