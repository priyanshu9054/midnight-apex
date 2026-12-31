# Art sources

This directory holds the rebuildable sources for any non-procedural asset:

- `art/*.blend` — Blender source files
- `art/scripts/*.py` — the Blender scripts that build, clean and export them

Nothing here is loaded by the game at runtime. Exports go to `public/models/`.

## Status

Empty. The asset pipeline described in the project brief (Tripo for the hero
car and props, Blender for the city and all cleanup) has **not** been run —
no Tripo integration is available in this environment. See PLAN.md.

Until it runs, the game builds its car in code: see
`src/car/ProceduralCar.ts`.

## Contract the exported car must satisfy

`public/models/car.glb`, real scale in metres, +Z forward, origin on the
ground between the wheels.

| Node | Requirement |
| --- | --- |
| `body` | all bodywork; the chassis attitude is applied to this node |
| `wheel_FL` `wheel_FR` `wheel_RL` `wheel_RR` | origin at the exact wheel centre, axle along local X |
| `exhaust_L` `exhaust_R` | empties at the exhaust tips |
| `headlight_L` `headlight_R` | empties at the headlight centres |
| `underglow` | empty under the floorpan |

Materials must be named `paint`, `glass`, `rubber`, `rim`, `carbon`,
`headlight`, `taillight`, `interior`. `paint` is recoloured by the garage, so
it must not have lighting baked into its base colour.

The loader (`src/car/CarVisual.ts`) verifies the wheel nodes and falls back to
the procedural car with a console warning if any are missing.
