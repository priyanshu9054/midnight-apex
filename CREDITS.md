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

**None are shipped.** Every mesh and texture in the game is generated
procedurally at runtime:

- car bodywork — lofted superelliptical sections (`src/car/geometry/loft.ts`)
- wheels — lathed tyre, built rim, disc and caliper (`src/car/geometry/wheel.ts`)
- metallic flake, asphalt noise and glow sprites — canvas / `DataTexture`
  (`src/car/geometry/textures.ts`)
- night sky — canvas equirectangular gradient (`src/world/Environment.ts`)

If CC0 assets are added later they will be listed here with their source.

## Reference material

Photographs supplied by the project owner for design reference are kept in
`/references` and are **git-ignored**. They are third-party images used only to
inform the proportions and mood of an original design, and are never shipped,
redistributed or reproduced. All in-game cars, names, liveries and logos are
original work.
