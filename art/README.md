# Art sources

Rebuildable sources for everything that is not generated at runtime.

```
art/
  car.blend          Blender source, written by the build script
  preview/           turntable renders used while modelling (git-ignored)
  scripts/
    measure_ref.py   measures the reference shell into body_profile.py
    build_car.py     entry point: builds, previews, unwraps and exports
    body_profile.py  axle and wheel dimensions, legacy measurement table
    coachwork.py     body and glass profiles, fascia, lighting, aero and vinyl
    car_details.py   interior and effect markers
    car_wheel.py     one wheel, reused four times
    build_garage.py  the underground garage of Harbor Eight, with its light and concrete
    build_clutter.py the 42 things people leave about, one mesh each
    import_cars.py, car_parts.py, car_fit.py  the race cars
    eclipse_kit.py   the Eclipse's bumpers, lamps, wing, wheels and cage
    import_people.py, peoplelib.py, people_skins.py  spectators, starter and drivers
    import_trees.py  the island's trees
    carlib.py        profile maths, lofting, booleans, Blender plumbing
```

## The race cars

`scripts/import_cars.sh` turns the licensed source models into the cars in
`public/models/cars/`. The sources are not in the repository: download them from
the links in [CREDITS.md](../CREDITS.md) into `art/sources/`, each named after
the first eight characters of its model id, such as `f040d64e.glb`. `import_cars.py`
holds the measurements and part rules for each car, and `car_parts.py` builds the parts
we add ourselves: wings, the supercharger, wheels, the RX-7's wide body and the S2000's open top.
`car_fit.py` then gives every car a steering wheel that turns, dials, pedals, belts, brakes, suspension
and exhaust, each laid on by casting rays at that car's own panels.

`scripts/make_music.mjs` composes and renders the soundtrack.

## People

From the [Rocketbox library](https://github.com/microsoft/Microsoft-Rocketbox), put the folders of the sixteen
adults named at the top of `import_people.py` and the library's `Animations` folder into `art/sources/people/`. Then:

```bash
/Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup \
    --python art/scripts/import_people.py               # bodies, motion, driving poses
python3 -I art/scripts/people_skins.py                  # their pictures (needs Pillow)
```

Add `-- --seats` to the first to work out only the driving poses. Do that after changing any car's cabin,
or hands will miss the wheel.

## Trees

Download the four packs listed in [CREDITS.md](../CREDITS.md) into `art/sources/` as `a5e4e64f.glb`, `b5d2833c.glb`,
`e1e9c07b.glb` and `sugi/source/sugi.glb`, then run `import_trees.py` in Blender in the same way.

## Things lying about

`build_clutter.py` needs no sources. After `--`, `--sheet picture.png` draws everything on one sheet and
`--only carton,drum` builds just those.

## The underground garage

Harbor Eight starts in a hall of twelve equal bays. `build_garage.py` models one bay with
bevelled concrete, pipes, ducts, sprinklers and lamps, lights it with Cycles, bakes that
light into textures and vertex colours, and makes the concrete. The game repeats the bay.

```bash
/Applications/Blender.app/Contents/MacOS/Blender --background \
    --python art/scripts/build_garage.py                # the bay and its light, full quality
/Applications/Blender.app/Contents/MacOS/Blender --background \
    --python art/scripts/build_garage.py -- --textures  # the concrete
```

The first writes `public/models/garage.glb` and the two light pictures in
`public/textures/`, the second the two concrete pictures. `--quick` gives a rough bake
to check shapes. What stops a car is not in this model: that
comes from `src/world/arena/stage.ts`.

The rest of this page is about the earlier hand-built coupe, `car.glb`, which the
game now uses only if the R34 fails to load.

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

## Coupe geometry

The player car uses a 4.60 m nominal length, 1.78 m shell width, 1.36 m roof
height and 2.66 m wheelbase from the supplied design sheet. Mirrors, tyres
and exhaust outlets extend beyond the shell. The wheels use independent
game-driven pivots. The body carries the metallic blue vinyl as a separate
material so the garage can recolour the silver paint.

The V2 kit-card body STL supplied in the project ZIP provided the roofline,
windscreen rake and front and rear curvature. The measured samples live in
`coachwork.py`. They exclude the print rails and adjacent parts. The nose
uses half of the measured setback to accommodate the custom bumper and
projector housings. The ZIP is optional when rebuilding.

Edit the station table and canopy rings in `coachwork.py` for silhouette
changes. The front and rear openings are cut before projecting the side
graphics. The plate, badges, interior layout and twin outlets are adaptations
for Midnight Apex. Use `--blockout --preview --clay` to review the shell
and wheels without overwriting the game model.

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
