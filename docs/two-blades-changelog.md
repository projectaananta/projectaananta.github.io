# Two Blades changelog

For Jai. It covers what changed in the game since `15d8c5b` (your first pass), how your second
pass (`087e14a`, `e2112c7`) was merged with it, and what to watch when you branch next.
Newest first.

## Riflemen

- They fire, recoil, reload and work the lock where they stand. Each clip change used to turn them
  about 120 degrees, so a shot ended with the musket pointing away from Jaspreet.
- The cause: every musket clip has its own forward. `musketman()` now changes clips through `cut()`,
  which makes the facing on screen the real one. He turns back to Jaspreet once he's moving again.

## Pause menu

- Esc, P, Start on a controller, or the new button by the sound button. It also opens when the
  window loses focus. Resume, restart, sound, quit, and a table of the controls.
- `Room` has two new calls: `pause(on)` freezes the fight and its sound, and `quit()` goes back to
  the title. While paused, `frame()` only reads the controller and draws.
- Two new `RoomUI` callbacks: `onPause()` and `onPadMenu(act)`. The menu is in `play.astro`, its
  behaviour in `play.ts`.
- `sfx.pause(on)` suspends the audio context. While it's held, nothing can wake it.
- Mouse lock goes through `grabMouse()`, because browsers refuse it for about a second after Esc.

## Merged with your second pass (live)

Your commits are all in: `jVel` walking, `travel` at full weight only, `locoFrom`, the steady
camera, `adaptResolution`, the single matrix refresh, the bounding spheres and the extra
shader stand-ins. `room.ts` conflicted in six places:

| Where | What was kept |
|---|---|
| `play()`, hips measured before `absorb()` | We both found this one. Same fix, your comment. |
| `play()`, the snap branch | Your `keepAnchor` handling, plus `startHipInertia()` after `keepFacing()`. |
| `endMove()` | Both. The pose is now grabbed before `absorb()` too. |
| `update()`, pinning the root | Your removal of the extra matrix refresh, with the pin moved into `pinTo()`. |
| `dodge()` | A snap cut as in yours, but with `settleHere()` instead of `keepAnchor`. See below. |
| `footLock()` | Your early exit, but the floor check below still runs first. A pose fade (`inertQ`) now counts as gliding. |

**`keepAnchor` has no caller now.** With the new dodge clips, `keepAnchor` peaked at 17 cm of hip
travel in a frame on a forward dodge. `settleHere()` stayed at 9 cm in every direction tested.
The option still works, so use it or delete it.

**Toes stay out of the floor.** New `floorFeet()`, called from `footLock()`. The lock held the ankle
while the pose faded, so Jaspreet's toes pointed down through the floor for a whole talwar strike,
up to 21 cm. It now lifts the ankle by that much and keeps the foot's own angle. In a 60 s fight
the frames with a toe more than 8 cm under went from 412 to 0. The knee and thigh solve moved into
`solveLeg()`.

## Parry footwork and dodge direction (`1539c20`, live)

Changes `j.pak`.

- **Stances.** The talwar and gada clips start right foot forward, but Jaspreet waited in the
  knife idle, left foot forward. That twisted him about 110 degrees into every move, even with
  the guard straight ahead. The talwar now waits in `Idle_Sword` and the gada in `Idle_Heavy`.
  It is set per weapon with `stance` (`'L'`, `'S'`, `'H'`) and applied by `Actor.setStance()`.
- **Block-turns.** For a parry against a guard to the side or behind, he steps round with
  Syndicate's block-turn clips (45, 90, 135 and 180 degrees, both ways) and then parries. He used
  to spin on the spot. See `BLOCK_TURNS`, `stepRound()`, `turning`, and `lead` on each weapon.
  The tegha keeps its directional counters.
- **Guard squared up.** `squareUp()` ends the guard's swing and turns him to Jaspreet before the
  parry pair starts.
- **Dodge direction.** The live hop goes 90 degrees off the stick. It was baked that way. It is
  now within 16 degrees of the stick. There is one clip per stance: `DodgeBack`, `DodgeBackS`,
  `DodgeBackH`.
- **Pose fade applied twice.** On a frame where the clip holds still, the mixer doesn't rewrite
  the bones, so the fade stacked on itself and the feet jumped. `mix()` now saves the mixer's own
  rotations and `unpin()` puts them back. This is the rotation version of your root pin fix.
- **Hip lean fades across cuts.** `startHipInertia()` fades the tilt only. Facing still belongs
  to `keepFacing()`.
- **`hipsYaw()`** measures the turn from the rest pose. The raw bone yaw read about 100 degrees
  off in the parry's first pose, and `keepFacing()` then spun him by that much.

## Dodge clip and foot lock (`164880b`, live)

- `DodgeBack` rebaked with fixed bone lengths. One bone had come out 50 cm too long, which sank
  him into the floor and stretched his legs.
- `footLock()` lets go when the clip itself steps the foot (15 cm against the hips), and a
  released foot eases out fully before it can lock again. It used to fight the step and then
  snap the foot by up to 1.1 m.
- `__room.reset()` added for tests.

## Sound (`9d34673`, `66421ec`, live)

- `a.pak` has S's picks from the game files: swings, a steel clash, body falls, grunts and
  death cries. New calls in `sfx.ts`: `grunt`, `death`, `fall`, `blip`.
- The attack warning is S's alert sound. It plays once per threat, for swords and muskets, and
  replaces the rising musket tone. It is a placeholder.

## Desync warning (`6a88c4d`, `af4724e`, live)

- A red edge pulse at 34% sync or lower, and a short glitch flash on every hit.
- `__room.setHp(n)` added for tests.

## Before you branch next

1. Branch from `main`: this merge is on it. Both of us keep editing `Actor.play()`,
   `endMove()`, `update()` and `footLock()`.
2. Call `mix(dt)`, never `mixer.update(dt)`. Skipping it brings the double fade back.
3. Use `turnBy()` for a per-frame turn on a moving body. It turns about the hips, not the
   group's origin.
4. A new weapon needs `stance` and `lead`. A new clip that ends right foot forward has to match
   `RIGHT_FOOT`, or `absorb()` misreads his facing by about 110 degrees.

## Still open

- Side and back parries with AC's own paired clips. They need the pair alignment data from the
  game files.
- The chakram throw animation, multi-kills, ragdoll.
- British guard voice lines, the HUD rework, and a final warning sound.
