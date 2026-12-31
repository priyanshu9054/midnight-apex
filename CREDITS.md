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

## Art assets

The only shipped asset is `public/models/car.glb`, modelled from scratch in
Blender by `art/scripts/build_car.py` — original work, no scanned, purchased
or downloaded geometry. `public/draco/` holds three.js's own Draco decoder
(MIT, from the `three` package) so the compressed model can be read.

Everything else is generated procedurally at runtime:

- car bodywork — lofted superelliptical sections (`src/car/geometry/loft.ts`)
- wheels — lathed tyre, built rim, disc and caliper (`src/car/geometry/wheel.ts`)
- metallic flake, asphalt noise and glow sprites — canvas / `DataTexture`
  (`src/car/geometry/textures.ts`)
- night sky — canvas equirectangular gradient (`src/world/Environment.ts`)
- building facades, shopfronts and neon signs — canvas atlases
  (`src/world/cityTextures.ts`); every business name on them is invented
- wet asphalt, kerbs, palms, parked cars — `src/world/Street.ts`

If CC0 assets are added later they will be listed here with their source.

## Reference material

Reference material supplied by the project owner is kept in `/references` and
is **git-ignored**, along with the archive it arrived in. That includes a
third-party 3D-printable body shell, which was imported into Blender purely so
`art/scripts/measure_ref.py` could measure its cross-sections. Only the
resulting numbers are in this repository; the mesh itself is never copied,
exported or redistributed, and no part of it appears in `car.glb`.

The photographs there are third-party images of a real production car, used only
to inform the proportions and mood of an original design. They are never
shipped, redistributed or reproduced.

The hero car follows the late-1990s Japanese GT coupe archetype. It is not a
replica: no badge, model name, grille signature or livery from any real
vehicle is reproduced. All cars, business names, signs and logos in the game
are original work.
