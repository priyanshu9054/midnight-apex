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

The cars on the grid and along the kerb are adapted from these Sketchfab models,
most of them found through the [Objaverse](https://objaverse.allenai.org) index. Each
is licensed under [Creative Commons Attribution 4.0](https://creativecommons.org/licenses/by/4.0/).
**Keep these credits with any copy of the game.** The pause screen shows them too.

| File in `public/models/cars/` | Original | Author | Used as |
| --- | --- | --- | --- |
| `r34.glb` | [GTR-r34](https://sketchfab.com/3d-models/f040d64eefbb41fc9766aef2fd1f0f0a) | ARjun.JS | Player car |
| `supra.glb` | [Toyota Supra](https://sketchfab.com/3d-models/d316c7fee53d42208c391ea5693ae252) | Willy Decarpentrie | Rival; rear wing replaced |
| `rx7.glb` | [Mazda RX-7](https://sketchfab.com/3d-models/45cb02e634ed477a9a04bb19813443f2) | wallon | Rival; wings widened over wider wheels, splitter, skirts, diffuser and rear wing added |
| `evo.glb` | [Mitsubishi Lancer Evolution IX](https://sketchfab.com/3d-models/ee88ad9414884bdabaf0658943ac339b) | Benit Kibabu | Rival; its cabin is also fitted to the R34 and S15 |
| `s15.glb` | [Nissan Silvia S15](https://sketchfab.com/3d-models/303d09ecd51643dda8512a9d55e4271e) | LePoint_BAT | Rival; rear wing added |
| `r32.glb` | [Nissan Skyline R32 GT-R](https://sketchfab.com/3d-models/8810e677eca543a6b840cf67dd064aa4) | Lexyc16 | Rival |
| `charger.glb` | [Dodge Charger RT_Low Poly](https://sketchfab.com/3d-models/2f2d42abdc424940aef478e62933b7a4) | BedoyaCamilo | Visitor; exposed engine, grille mesh and lettering removed, new supercharger, wheels and slatted grille added, cabin from the Evolution |
| `mustang.glb` | ['67 Mustang (High poly)](https://sketchfab.com/3d-models/4223fcc87baa4ac58be2910a5367d7d0) | Nick Broad | Visitor; centre fog lamps removed, wheels replaced |
| `lykan.glb` | [lykan hypersports car](https://sketchfab.com/3d-models/231de71589a04c3387eb99d8284b1609) | shindedhirendra780 | Visitor; grille mesh simplified, cabin from the Evolution |
| `daytona.glb` | [1969 Dodge Charger Daytona Barn Find](https://sketchfab.com/3d-models/05b3cdd5c4ef4446a88345f622a4e1db) | Emmanual Robinson, Jr. | Visitor; bonnet closed, engine and rust removed, pop-up headlamps, tail lamps and a slatted grille added |
| `s2000.glb` | [TOON Japan : Honda S2000](https://sketchfab.com/3d-models/f1a1ee2e7b7648e6bea693434333370c) | LePoint_BAT | Visitor; number plates and hard top removed, rear cover, hoops and rear wing added |
| `eclipse.glb` | [Generic Coupe "Azura"](https://sketchfab.com/3d-models/2e1a3699de7e4f688d328dc005ef1aac) | mk2design | Visitor, called Eclipse in the game; roof, glass, doors and wings kept; bumpers, skirts, roof scoop, lamps, rear wing, wheels, roll cage and badge are our own (`art/scripts/eclipse_kit.py`), front seats and cabin from the Evolution |

Changes made by `art/scripts/import_cars.py` (the added parts are our own, built in
`art/scripts/car_parts.py`): rescaled to real dimensions,
split into body, wheels and calipers, original materials replaced, lamps, steering wheel, dials,
seats with belts, brakes, suspension, exhaust, number plate and markers added
(`art/scripts/car_fit.py`), ambient occlusion baked, three levels of
detail made, and compressed with Draco. Paint, liveries, badges and lamp glow are
added by the game.

The licences cover the authors' modelling work. They do not cover the car
makers' names, badges and designs, which are trademarks of their owners. This
project is not connected with any car maker. **Get permission or rename and
rebadge the cars before publishing the game.**

## People

Spectators, starter and drivers are adapted from sixteen adults of the
[Microsoft Rocketbox Avatar Library](https://github.com/microsoft/Microsoft-Rocketbox),
with its motion recordings. MIT License, Copyright (c) 2020 Microsoft:

> Permission is hereby granted, free of charge, to any person obtaining a copy
> of this software and associated documentation files (the "Software"), to deal
> in the Software without restriction, including without limitation the rights
> to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
> copies of the Software, and to permit persons to whom the Software is
> furnished to do so, subject to the following conditions:
>
> The above copyright notice and this permission notice shall be included in all
> copies or substantial portions of the Software.
>
> THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
> IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
> FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
> AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
> LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
> OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
> SOFTWARE.

Changes made by `art/scripts/import_people.py` and `people_skins.py`: three levels of detail,
fewer joints, motion cut into loops, pictures joined into one sheet each, driving poses added.
Files: `public/models/people.*`, `public/textures/people/`.

## Trees

The trees on Aoba Island are adapted from these Sketchfab models, each under
[Creative Commons Attribution 4.0](https://creativecommons.org/licenses/by/4.0/):

| Original | Author | Used as |
| --- | --- | --- |
| [Oak trees pack](https://sketchfab.com/3d-models/a5e4e64f9f1d4089bdcc6170a9333393) | LOLIPOP | Konara oaks |
| [Maple trees pack](https://sketchfab.com/3d-models/b5d2833c258f4054a01ee2b4ef85adf0) | LOLIPOP | Zelkovas |
| [Pine trees pack](https://sketchfab.com/3d-models/e1e9c07b8e2e445c943fec660beefba2) | LOLIPOP | Pines |
| [Sugi (Japanese cedar) (B&B Sengoku)](https://sketchfab.com/3d-models/91b5bbde09f244d5a90495eb541f523f) | LoneFennec | Cedars |

Changes made by `art/scripts/import_trees.py`: a few trees picked from each pack, rescaled, recoloured,
split into a full and a light version, and shaded inside the crown.
Files: `public/models/trees.glb`, `public/textures/trees/`.

## Music and sound

- The six tracks in `public/music/` (Harbor Heat, Sodium Lights, Redline Romance,
  Rain on the Wangan, Pier Eight, Night Ferry) are original.
  `art/scripts/make_music.mjs` holds every note and synthesises every sound; no
  samples are used.
- Engines, tyres, crowd, collisions and signals are synthesised while you play
  (`src/core/MotorAudio.ts`, `src/core/engine-voice.js`).
- Songs you put in `my-music/` are yours to license. They are ignored by git and
  left out of builds.

## Voices

What the rivals say after a race is spoken by real people. Each line in `public/voices/` was cut from these recordings by
`art/scripts/make_voices.py`, which also lists the original files. **Keep these credits with any copy of the game.** The pause
screen shows them too. Nobody here has anything to do with the game or approves of it.

| Rival | Voice | From | Licence |
| --- | --- | --- | --- |
| Kai | Trenton Butt (Kaizo) | [Bark Bites](https://overdosemp3.itch.io/bark-bites) by OD.mp3 and Mathcat | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| Yuki | overdosemp3 (Rikk) | Bark Bites | CC BY 4.0 |
| Marlow | PowerPinch (Commander Claw) | Bark Bites | CC BY 4.0 |
| Reina | Mathcat (Fia the Frozen) | Bark Bites | CC BY 4.0 |
| Idris | JustRenVO (Dr. Chodani) | Bark Bites | CC BY 4.0 |
| Nico | Ian Lampert | [Super Dialogue Audio Pack](https://dillonbecker.itch.io/sdap) by Dillon Becker | CC BY 4.0 |
| Alex | Alex Brodie | Super Dialogue Audio Pack | CC BY 4.0 |
| Leon | Sean Lenhart | Super Dialogue Audio Pack | CC BY 4.0 |
| Mika | Karen Cenon | Super Dialogue Audio Pack | CC BY 4.0 |
| Sol | Meghan Christian | Super Dialogue Audio Pack | CC BY 4.0 |
| Dax | VoiceBosch | [Banter Man](https://voicebosch.itch.io/banter-man-announcer-audio-pack) | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/), and so are the files in `public/voices/dax/` |
| Tess | Marti Topmade | [Dark Femme: Aggressive](https://topmademarti.itch.io/dark-femme-aggressive) and [Flirty Female, free version](https://topmademarti.itch.io/flirty-female-voice-acting-pack-free-version) | Free to use in a project, with credit. Not to be sold or passed on as they are |
| Jun | Dan Bosley (@daniconshow) | [Generic Male Voice Pack](https://daniconshow.itch.io/generic-male-voice-pack) | Free to use in a game, with credit. Not to be sold or passed on |

Changes: silence cut off, some lines joined from several recordings, all brought to the same loudness, and compressed.
Whoever wants the recordings of Tess or Jun for something else should get them from their makers.

## Art made for this project

- `public/models/clutter.glb`: boxes, tools, tyres, motorcycles, cameras, fans and other things
  lying about, built in Blender by `art/scripts/build_clutter.py`
- `public/models/garage.glb` and `public/textures/`: the underground garage, its
  concrete and its baked light, built in Blender by `art/scripts/build_garage.py`
- `public/models/car.glb`: the earlier hand-built coupe
  (`art/scripts/build_car.py`), now only a stand-in if the R34 fails to load
- buildings, houses, signs, billboards, graffiti, road, sky and effects: generated in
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

Photographs on Wikimedia Commons of Japanese zelkova and cedar trees, the post town
of Narai, power poles and road mirrors were looked at to get shapes and proportions
right. None of them is copied, traced or included.
