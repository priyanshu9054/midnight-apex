# Midnight Apex — plan

Priority order, as briefed: **driving feel > stable FPS > night city look >
amount of content.**

## Blocked: the Tripo / Blender asset pipeline

The addendum requires confirming the Blender and Tripo tools before any asset
work, and stopping if either fails. Checked:

| Tool | Result |
| --- | --- |
| Blender | **Available but not as a tool.** Blender 5.3.1 is installed at `/Applications/Blender.app`. There is no Blender MCP server connected, but it can be driven headlessly: `/Applications/Blender.app/Contents/MacOS/Blender --background --python art/scripts/<script>.py`. That is enough for everything Blender is asked to do here. |
| Tripo | **Not available.** No Tripo MCP server, CLI or API credential is reachable from this environment. Credit balance could not be read, so no generation estimate can be given. |

Tripo is therefore a hard blocker for the hero car, the rival and traffic cars
and the complex props. Nothing has been silently substituted: the game ships a
procedural car that is clearly labelled as such in the HUD (`procedural car`)
and in `art/README.md`.

To unblock, one of:

1. Connect a Tripo MCP server, or
2. Provide a `TRIPO_API_KEY` in the environment (never committed) so the
   pipeline can call the REST API directly, or
3. Decide to ship the procedural car and have Blender do the retopology,
   bevelling, material split and lightmap baking on top of it.

Reference photographs supplied with the brief are saved in `/references`
(git-ignored). They are a real production car with real brand marks, so they
are treated strictly as proportion and mood reference for an **original**
design, never as something to reproduce.

## Milestones

### Milestone 1 — driving model and proving ground ✅ done, awaiting feedback

- [x] Vite + TypeScript + three.js 0.188, no physics engine
- [x] Fixed 120 Hz physics with render interpolation
- [x] Arcade bicycle model: speed-sensitive steering, separate front/rear grip,
      handbrake drift, gradual grip recovery, light counter-steer assist
- [x] Barrier collision that slides, scrubs speed and never sticks or escapes
- [x] Chase camera with lag, corner look-ahead, speed FOV and nitro shake
- [x] Hood camera
- [x] HUD: speedometer, rev arc, gear, nitro, drift score, timer, debug readout
- [x] Live tuning panel on `` ` ``
- [x] Grey test track: long straight, sweeper, decreasing radius, chicane, hairpin
- [x] Procedural widebody coupe (fallback, pending Tripo)
- [x] Keyboard and gamepad
- [ ] **Hero car from Tripo + Blender — blocked**
- [ ] **Showcase scene at final asset quality — blocked on the hero car**

### Milestone 2 — the city
One 150 m street section to final quality first, stop for approval, then the
rest of the district to that standard: neon boulevard, downtown corners,
tunnel, elevated highway, waterfront. Wet asphalt with real reflections,
lightmapped static neon, windows with fake interior depth.

### Milestone 3 — gameplay
Circuit, Sprint and Drift Trial. AI on a racing line with braking points and
small mistakes. Countdown, checkpoints, wrong-way warning, results. Leaderboard
behind an interface with a localStorage implementation. Garage and menus.

### Milestone 4 — effects, audio, performance
Tyre smoke, skid marks, sparks, speed lines. Web Audio engine tied to RPM,
screech, nitro, collisions, original synth beat. Low/Medium/High/Ultra presets,
instancing, chunk culling, under 200 draw calls on Medium.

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
