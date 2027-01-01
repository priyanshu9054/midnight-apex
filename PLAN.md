# Midnight Apex — plan

Priority order, as briefed: **driving feel > stable FPS > night city look >
amount of content.**

> **Update, 31 December 2026.** Milestones 2 to 4 are built apart from the items
> listed under "Not built yet". The new brief asked for licensed, more detailed
> cars, so the "Blender only" and "original design" decisions below no longer
> apply to the race cars. They are kept as a record. See
> [README.md](README.md) for how the game works now.

## Not built yet

- Drift trial event, saved leaderboards
- Civilian traffic
- Screen-space reflections and ambient occlusion (planar mirror and baked
  shading are used instead)
- Compressed textures: the art is drawn in code, so there are few files to
  compress

## Asset pipeline: Blender only

The addendum requires confirming the Blender and Tripo tools before any asset
work, and stopping if either fails. Checked on 2026-12-31:

| Tool | Result |
| --- | --- |
| Blender | **Available but not as a tool.** Blender 5.3.1 is installed at `/Applications/Blender.app`. There is no Blender MCP server connected, but it can be driven headlessly: `/Applications/Blender.app/Contents/MacOS/Blender --background --python art/scripts/<script>.py`. That is enough for everything Blender is asked to do here. |
| Tripo | **Not available.** No Tripo MCP server, CLI or API credential is reachable from this environment. Credit balance could not be read, so no generation estimate can be given. |

Tripo is therefore a hard blocker for the hero car, the rival and traffic cars
and the complex props. Nothing has been silently substituted: the game ships a
procedural car that is clearly labelled as such in the HUD (`procedural car`)
and in `art/README.md`.

**Decision (2026-12-31): option 3 — Blender only.** The hero car is modelled
from scratch by script in Blender rather than generated from images. If Tripo
becomes available later it can replace the modelling step; nothing downstream
would change, because the GLB contract in `art/README.md` stays the same.

What that decision cost, honestly: no high-poly-to-low-poly normal/AO bake was
done. The detail on the car is real geometry rather than baked maps, which is
why LOD0 is 151k triangles instead of the 80–120k the budget asks for. LOD1
and LOD2 have not been generated yet.

Reference photographs supplied with the brief are saved in `/references`
(git-ignored). They are a real production car with real brand marks, so they
are treated strictly as proportion and mood reference for an **original**
design, never as something to reproduce.

## Milestones

### Milestone 1 — driving model and proving ground ✅ done, awaiting feedback

- [x] Vite + TypeScript + three.js 0.188, no physics engine
- [x] Fixed 120 Hz physics with render interpolation
- [x] Arcade bicycle model: speed-sensitive steering, separate front/rear grip,
      handbrake drift the driver balances by wheel and throttle, quick clean recovery
- [x] Barrier collision that slides, scrubs speed and never sticks or escapes
- [x] Chase camera with lag, corner look-ahead, speed FOV and nitro shake
- [x] Hood camera
- [x] HUD: speedometer, rev arc, gear, nitro, drift score, timer, debug readout
- [x] Live tuning panel on `` ` ``
- [x] Grey test track: long straight, sweeper, decreasing radius, chicane, hairpin
- [x] Procedural widebody coupe (fallback, pending Tripo)
- [x] Keyboard and gamepad
- [x] Hero car modelled in Blender and exported to `public/models/car.glb`
- [x] Loaded and verified in-game (scale, forward direction, wheel pivots)

### Milestone 2 — the city (in progress)

Built so far — one Los Angeles-style district, closed into a 1.51 km block:

- [x] 560 m neon boulevard: lit shopfronts, projecting neon signs, palms,
      kerbside street meet with underglow
- [x] industrial back strip under a freeway overpass
- [x] kerbs, pavements, parked cars, distant skyline
- [x] windows with recessed frames, varied tints and occasional silhouettes
- [x] wet asphalt with puddle decals and neon spill
- [x] ~100 draw calls at 60 FPS, 1920x1080

Still to do: real screen-space reflections on the wet road, lightmapped static
neon, a tunnel and a waterfront section, and breaking up the continuous
shopfront band so individual units read.

### Milestone 3 — gameplay
Circuit, Sprint and Drift Trial. AI on a racing line with braking points and
small mistakes. Countdown, checkpoints, wrong-way warning, results. Leaderboard
behind an interface with a localStorage implementation. Garage and menus.

### Milestone 4 — effects, audio, performance
Tyre smoke, skid marks, sparks, speed lines. Web Audio engine tied to RPM,
screech, nitro, collisions, original synth beat. Low/Medium/High/Ultra presets,
instancing, chunk culling, under 200 draw calls on Medium.

### Milestone 5 — Aoba Island (first stage done)
A second track beside the city, aimed at open-world rally games: 5.7 km closed
stage, 25 bends, 780 m of it on earth, four kinds of day, free drive.
Not there yet: more roads and side routes (the land is about 4 km across and
only this loop is driven), a viaduct, traffic, and car sound that changes with
the surface.

## Decisions worth knowing

- **No physics engine**, as briefed. The lateral model is a bicycle model, which
  is why the car can understeer and oversteer on its own terms rather than
  having a drift state bolted on.
- **`@types/three` was added** as a dev dependency. three.js 0.188 ships no type
  definitions and the brief asks for TypeScript, so this is not optional; it
  contains no runtime code. No other dependency has been added.
- **Slip angles use total speed, not the longitudinal component.** During a spin
  `vLong` passes through zero while the car is still moving fast, and the small
  denominator made the explicit integrator diverge.
- **Draw-call counting disables `renderer.info.autoReset`**, because each
  composer pass otherwise resets the counters and the readout only reports the
  last pass.
- **The city has no real lights at all.** Street lamps, windows, signs and
  shop interiors are emissive geometry plus additive pools on the tarmac. The
  only real lights in the scene are the two headlights, one weak underglow
  point light, and a hemisphere plus two directionals standing in for sky and
  city bounce.
- **Everything static is merged or instanced per material**, which is why a
  whole district of buildings, signs, palms and parked cars costs about 100
  draw calls rather than thousands.
- **The test track is kept** as the controlled environment for measuring
  handling (`?scene=track`); `tools/smoke.mjs` asserts against it.
