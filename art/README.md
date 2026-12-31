# Art sources

Rebuildable sources for everything that is not generated at runtime.

```
art/
  car.blend          Blender source, written by the build script
  preview/           turntable renders used while modelling (git-ignored)
  scripts/
    measure_ref.py   measures the reference shell into body_profile.py
    build_car.py     entry point: builds, previews, unwraps and exports
    body_profile.py  the car's shape, as a table of control cross-sections
    car_details.py   lamps, grilles, vents, aero, panel gaps, interior
    car_wheel.py     one wheel, reused four times
    carlib.py        profile maths, lofting, booleans, Blender plumbing
```

## Rebuilding the car

```bash
/Applications/Blender.app/Contents/MacOS/Blender --background \
    --python art/scripts/build_car.py                      # build + export
/Applications/Blender.app/Contents/MacOS/Blender --background \
    --python art/scripts/build_car.py -- --preview --views=side,front34
```

Useful flags after `--`: `--preview`, `--clay` (matte override), `--ortho`
(flat views orthographic), `--views=a,b`, `--no-export`.
`PREVIEW_TAG` and `PREVIEW_SAMPLES` are read from the environment.

The script writes `art/car.blend` and `public/models/car.glb`, and refuses to
export if any required node is missing.

## Measuring the reference

```bash
/Applications/Blender.app/Contents/MacOS/Blender --background \
    --python art/scripts/measure_ref.py
```

Imports the reference body shell from git-ignored `references/`, clips the
sprue frame and the parts row off it, scales it to the spec box
(4.60 x 1.78 x 1.36 m), then raycasts a grid at it to recover the half-width
at every height of every station. The eight key points per station are fitted
to that profile and written straight into `body_profile.py` — which is why
that table says not to hand-edit it.

The reference mesh is never copied into the model: only the numbers are.

## The design

An original late-1990s Japanese widebody GT coupe: long flat bonnet, boxy
upright glasshouse with a steep rear screen and short notchback deck, slab
sides with a hard shoulder crease, arch flares outboard of the slab at the
axles only, quad round tail lamps and a swan-neck wing.

Proportions are drawn from that archetype — the reference photographs the
owner supplied are of a real production car, so they informed the stance and
nothing else. No badge, grille signature, livery or model name is reproduced,
nothing is a replica, and the photographs are git-ignored and never shipped.

## Pipeline notes

Tripo was unreachable in this environment, so the car is modelled entirely in
Blender by script. Six things cost real time to discover and are worth knowing
before editing:

1. **Cutter normals matter.** `new_object()` recalculates them. An inside-out
   cutter makes a boolean DIFFERENCE silently remove nothing.
2. **One boolean per cutter.** `boolean_each()` exists because the EXACT
   solver mishandles an operand built from several disjoint shells: it applies
   without error and deletes the entire target.
3. **Cutters must clear the surface.** Only the back face sets the pocket
   depth; a cutter face landing near the skin makes the solver degenerate.
4. **Material indices are assigned after the slots exist.** Writing them
   through bmesh first clamps them all to zero.
5. **Nothing goes in front of an emissive lamp lens.** A transmissive pane
   dims it; a bevelled box bezel is a lid. Both were tried and both put the
   headlights out.
6. **Feature detection on a measured profile is a trap.** The sharpest
   narrowing is the roof crown, not the beltline, so sampling at fixed
   fractions of the body height is both simpler and far more reliable.

## Contract the exported car must satisfy

`public/models/car.glb`, real scale in metres, +Z forward, origin on the
ground between the wheels. Axle positions and track come from
`src/config/tuning.ts`.

| Node | Requirement |
| --- | --- |
| `body` | all bodywork; the chassis attitude is applied to this node |
| `wheel_FL` `wheel_FR` `wheel_RL` `wheel_RR` | origin at the exact wheel centre, axle along local X |
| `exhaust_L` `exhaust_R` | empties at the exhaust tips |
| `headlight_L` `headlight_R` | empties at the headlight centres |
| `underglow` | empty under the floorpan |

Materials: `paint`, `glass`, `rubber`, `rim`, `carbon`, `headlight`,
`taillight`, `interior`, `chrome`, `caliper`. `paint` is recoloured by the
garage, so it carries no baked lighting.

The loader (`src/car/CarVisual.ts`) checks the glTF magic number, verifies the
wheel nodes and falls back to the procedural car with a warning if anything is
missing — a 404 for `car.glb` is a normal, supported state.
