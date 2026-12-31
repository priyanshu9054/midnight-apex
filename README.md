# Midnight Apex

A night-city street racing game in the browser. Tuned coupes, wet asphalt, neon,
underglow, nitro and drifting — built with Vite, TypeScript and three.js.

All cars, names and logos are original. No real brands, no film references.

> **Status: Milestone 1 (driving model + test track).**
> The city, events, AI, audio and effects are not built yet. See
> [PLAN.md](PLAN.md) for the full plan and what is blocked.

## Run it

```bash
npm install
npm run dev          # http://127.0.0.1:5173
```

Other scripts:

```bash
npm run build        # typecheck + production build
npm run sim          # headless check of acceleration, braking and cornering
node tools/smoke.mjs # drives the game in real Chrome, screenshots to shots/
```

Add `?quality=low|medium|high` to the URL to pick a preset (default `high`).

## Controls

| Action | Keyboard | Gamepad |
| --- | --- | --- |
| Steer | `A` / `D` or arrows | Left stick |
| Throttle | `W` / up | Right trigger |
| Brake / reverse | `S` / down | Left trigger |
| Handbrake | `Space` | A / X |
| Nitro | `Shift` | B |
| Camera (chase / hood) | `C` | Y |
| Reset car | `R` | Back |
| Pause | `Esc` | Start |
| Tuning panel | `` ` `` | — |

## How it is put together

```
src/
  config/tuning.ts     every handling number, in one place
  core/
    Game.ts            fixed 120 Hz physics loop with render interpolation
    Renderer.ts        WebGLRenderer, ACES, bloom, quality presets
    Input.ts           keyboard + gamepad, raw axes only
  car/
    CarPhysics.ts      arcade bicycle model: separate front/rear grip, drift
    CarVisual.ts       loads car.glb if present, else builds the car in code
    ProceduralCar.ts   lofted widebody coupe, lights, underglow, exhaust
    geometry/          loft, wheel and procedural texture helpers
  camera/ChaseCamera.ts  lagged chase rig + hood camera
  world/
    TestTrack.ts       the Milestone 1 proving ground
    SegmentField.ts    barrier collision on a uniform grid
    Environment.ts     night sky, fog and image-based lighting
  ui/
    HUD.ts             speedometer, gear, nitro, drift score, debug readout
    TuningPanel.ts     live handling editor on the ` key
tools/
  sim-accel.ts         headless physics measurements
  cdp.mjs / smoke.mjs  dependency-free Chrome driver and smoke test
art/                   Blender sources and scripts (see art/README.md)
public/models/         car.glb goes here when the asset pipeline runs
```

### Driving model

Physics runs at a fixed 120 Hz and the renderer interpolates between the last
two states, so the car behaves identically at 30, 60 or 144 FPS.

The lateral model is a bicycle model with independent front and rear axles.
Each axle has its own peak grip, peak slip angle and post-peak falloff, so the
car can understeer or oversteer on its own terms. The handbrake drops rear grip
instantly and it returns gradually, which is what makes a drift hold instead of
snapping straight. Below walking pace the model blends into a kinematic steer,
because slip angles are meaningless when you are barely moving.

Every number lives in `src/config/tuning.ts` and can be edited live on the
`` ` `` key.

### Rendering

ACES tone mapping with restrained bloom (high threshold, so only real light
sources glow and the road stays readable). The only real lights in the scene
are the two headlights and a weak underglow point light; every street lamp is
emissive geometry plus a fake light pool on the tarmac, and all of them are
merged into single meshes.

## Assets

The game runs with no downloaded assets: all geometry and textures are
generated in code. If `public/models/car.glb` exists it is loaded instead, and
it must expose nodes named `body`, `wheel_FL`, `wheel_FR`, `wheel_RL` and
`wheel_RR`. See [CREDITS.md](CREDITS.md).
