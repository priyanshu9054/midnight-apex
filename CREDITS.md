# Credits

## Third-party code

| What | Licence |
| --- | --- |
| [three.js](https://threejs.org) 0.188 | MIT |
| [Vite](https://vite.dev) 7 | MIT |
| TypeScript 5.9 | Apache-2.0 |
| `@types/three` | MIT |

No other runtime dependencies. The browser smoke test talks to Chrome over the
DevTools Protocol using Node's built-in `WebSocket`, so it needs no packages
either.

## Fonts

Rajdhani, served from Google Fonts, SIL Open Font License 1.1.

## Car models

The cars on the grid and along the kerb are adapted from these models, found
through the [Objaverse](https://objaverse.allenai.org) index of Sketchfab. Each
is licensed under [Creative Commons Attribution 4.0](https://creativecommons.org/licenses/by/4.0/).
**Keep these credits with any copy of the game.** The pause screen shows them too.

| File in `public/models/cars/` | Original | Author | Used as |
| --- | --- | --- | --- |
| `r34.glb` | [GTR-r34](https://sketchfab.com/3d-models/f040d64eefbb41fc9766aef2fd1f0f0a) | ARjun.JS | Player car |
| `supra.glb` | [Toyota Supra](https://sketchfab.com/3d-models/d316c7fee53d42208c391ea5693ae252) | Willy Decarpentrie | Rival |
| `rx7.glb` | [Mazda RX-7](https://sketchfab.com/3d-models/45cb02e634ed477a9a04bb19813443f2) | wallon | Rival |
| `evo.glb` | [Mitsubishi Lancer Evolution IX](https://sketchfab.com/3d-models/ee88ad9414884bdabaf0658943ac339b) | Benit Kibabu | Rival; its cabin is also fitted to the R34 and S15 |
| `s15.glb` | [Nissan Silvia S15](https://sketchfab.com/3d-models/303d09ecd51643dda8512a9d55e4271e) | LePoint_BAT | Rival |
| `r32.glb` | [Nissan Skyline R32 GT-R](https://sketchfab.com/3d-models/8810e677eca543a6b840cf67dd064aa4) | Lexyc16 | Rival |

Changes made by `art/scripts/import_cars.py`: rescaled to real dimensions,
split into body, wheels and calipers, original materials replaced, lamps, driver,
number plate and exhaust markers added, ambient occlusion baked, three levels of
detail made, and compressed with Draco. Paint, liveries, badges and lamp glow are
added by the game.

The licences cover the authors' modelling work. They do not cover the car
makers' names, badges and designs, which are trademarks of their owners. This
project is not connected with any car maker. **Get permission or rename and
rebadge the cars before publishing the game.**

## Music and sound

- `public/music/harbor-heat.m4a` and `public/music/rain-on-the-wangan.m4a` are
  original. `art/scripts/make_music.mjs` holds every note and synthesises every
  sound; no samples are used.
- Engines, tyres, crowd, collisions and signals are synthesised while you play
  (`src/core/MotorAudio.ts`, `src/core/engine-voice.js`).
- Songs you put in `my-music/` are yours to license. They are ignored by git and
  left out of builds.

## Art made for this project

- `public/models/crowd.glb`: spectators and starter, built in Blender by
  `art/scripts/build_crowd.py`
- `public/models/car.glb`: the earlier hand-built coupe
  (`art/scripts/build_car.py`), now only a stand-in if the R34 fails to load
- buildings, signs, billboards, graffiti, road, sky and effects: generated in
  code (`src/world/`, `src/car/`); every business name on them is invented
- `public/draco/`: three.js's own Draco decoder (MIT)

## Reference material

Reference material supplied by the project owner is kept in `/references` and
is **git-ignored**, along with the archive it arrived in. That includes a
third-party 3D-printable body shell, which was imported into Blender purely so
`art/scripts/measure_ref.py` could measure its cross-sections. Only the
resulting numbers are in this repository; the mesh itself is never copied,
exported or redistributed, and no part of it appears in any
shipped model.

The photographs there are third-party images of a real production car, used only
to inform the proportions and mood of an original design. They are never
shipped, redistributed or reproduced.
