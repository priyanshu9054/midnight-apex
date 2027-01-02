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
- Everything from step 4 of the roadmap below
- Screen-space reflections and ambient occlusion (planar mirror and baked
  shading are used instead)
- Compressed textures: the art is drawn in code, so there are few files to
  compress

## Roadmap: a city that feels alive

Written 2 January 2027 from the "street culture" design notes, checked against what
the game already has. In build order: each step is fun without the ones after it.

| # | Step | State |
| --- | --- | --- |
| 1 | **Traffic races** on Bayside, with near misses that pay nitro | Built |
| 2 | **Nitro and the start of a race** as events | Built |
| 3 | **Rivals who remember you**: lines before and after a race, a record against each, reputation | Built |
| – | **Two tracks made into places**: a railway crossing and a jump at Terminal 47, a mountain with open edges at Kiri Pass | Built |
| – | **Rivals with strengths**, who fight on Hard, and one to beat | Built |
| 4 | **Rolling starts**, side by side at 60 km/h and a horn | Next |
| 5 | **Police** in traffic races | |
| 6 | **Money and tuning** in the garage | |
| 7 | **Free roam in the city** | Needs new roads |

### 1. Traffic races (built)

A third event on Bayside, after circuit and sprint: four racers, two laps, and ordinary
cars, taxis, vans and trucks both ways. Circuit and sprint are untouched. `X` makes it a duel.

- Everybody going one way drives at one speed, spaced so that no two are side by side, so there is a way through.
  Only a wreck, and the queue behind it, can narrow it. A crash should feel like a mistake the player could have avoided.
- Passing within 1.25 m at speed is a near miss: nitro, more for somebody oncoming, more again in a chain.
- Whoever is hit slides, stops with the hazard lights on, and is gone once nobody can see.
- Not in it yet: cars crossing at the side streets (they are closed off by barriers now), bins, signs
  and boxes that fly in the city, and traffic on the other tracks.

### 2. Nitro and the start (built)

- Nitro: the street and the music drop away for three tenths of a second under a bass hit, the camera is thrown back and
  caught again, and when it ends the turbo chatters, the exhaust pops and the noise rushes back.
- Duels: the rival rolls up to the line beside you and holds the engine on its limiter. The music leaves the last three
  seconds to the engines on every track. The starter with the flag was there already.

### 3. Rivals who remember (built)

- Each of the thirteen has thirteen lines or so in one voice (`talk.ts`). None names a place, an hour or a car, because any rival can turn up on
  any track, and hands their car over when the player picks it.
- `standing.ts` keeps wins and losses against each, whether you ran into them, and who wants a rematch. It knows nothing of the page, so
  `npm run check:rivals` can test it.
- A rematch is asked for when two cars finish within 0.2 to 0.6 s, depending on how long the race was.
- Reputation is shown and ranked but opens nothing yet. All twelve cars can be driven today, and taking some away would feel like a loss, so
  whatever it opens should be new: an event, a paint, a rival who only races somebody with a name.
- What they say after a race is heard: recordings of thirteen real people, no generated voices. They say what they were recorded saying,
  so those lines are shorter and less about racing than the written ones on the grid. Lines of our own would need recording.
- Not in it: words during a race.

### Two tracks made into places (built)

- Terminal 47 is a lap laid out after the Los Angeles harbor drag strip, with the quarter mile inside it. The train is the only thing that
  ends a race there. It gives the same warning every time, and rivals decide for themselves whether to wait, gamble or jump.
- Kiri Pass climbs, then falls. The valley side has a rail, except in the danger zones, where it has nothing. Four of the nine hairpins are open
  on the outside too: two on the way up, where braking late takes you over, and two on the way down, where running wide does. About every second race loses a rival over the side.
- Every race takes two to eight cars.

### Rivals with strengths (built)

- What somebody is good at is real: more pull, more grip, or nitro from sliding (`roster.ts`). It counts for a tenth on Easy, a fifth on
  Medium and in full on Hard, so Medium stays as fair as it was.
- Nobody shoves in the first bend, in the air, near the railway, or where it would end in the valley.
- Measured over about 120 simulated races on Hard, Marlow wins about four in five against somebody as fast as the best rivals, and nearly
  all against an ordinary driver. Kiri Pass is where he is easiest to beat: a little over half.

### 4. Rolling starts

For duels on Bayside and Kiri Pass. Needs a hold on both cars' speed up to the horn, and a false-start rule.

### 5. Police

One patrol car that joins a traffic race after a crash or a long near-miss chain, drives the same physics as everybody else, and
gives up when it loses sight of you. Comes after traffic because it needs the same way of finding gaps.
An escape event follows if the chase is fun by itself.

### 6. Money and tuning

Stages for engine, tyres, brakes and weight that change the numbers in `specs.ts`, so that they are felt and not only shown.
Rivals have to be matched to the result or the races stop being close. Pink slips belong here, once a car can be lost.

### 7. Free roam in the city

The largest step by far. Bayside is one walled loop of 1.5 km, so this means building streets, not switching something on.
Aoba Island and Harbor Eight have free drive today.

### Where the notes differ from the game

- There are five tracks, not three. Drag racing already lives on Terminal 47 and mountain racing on Kiri Pass, so neither
  needs building on Bayside.
- Cars reach 210 to 225 km/h on Bayside, not 250. Traffic distances are set for that.
- Smaller sounds still to add: a different blow-off for each car, bass from parked cars, gravel against the floor, distant sirens.
- Drift battles score two cars against each other. Kiri Pass is the place, after step 4.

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
