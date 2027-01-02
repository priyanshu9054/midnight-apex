# Midnight Apex

A night street race in the browser: pick one of twelve cars and race up to seven
rivals on wet asphalt, under neon, with nitro and drifting. Built with Vite,
TypeScript and three.js.

The game opens on a start screen: type your name the first time, pick a track from its
picture, then choose a car in the garage. The name shows in the running order and the
results; `C` on the start screen changes it, and it is only kept in your browser.
`H` brings you back to the tracks, `V` to the garage, and `G` during a race jumps straight to the
next track.

The start screen also sets how good your rivals are: Easy, Medium or Hard, with `L` or a
click. On Easy they brake early, use less throttle, make more mistakes and wait for you when they get
away. On Hard every rival is at full pace, their strengths count in full, and they fight: they lean on you, hit you from behind
and close the door. What a shove does to you does not cost you the bonus for a clean race. The road and your own car are the same at every
level, and the game remembers your choice.

Next to it you set how many cars line up, from two to eight, with `G` or a click. It is eight unless you change it, and it goes for every track.

Each rival is better than the rest at one thing, and the list on the grid says what:

| Known for | Who |
| --- | --- |
| Straights: pulls harder | Kai, Idris, Dax |
| Corners: more grip, later on the brakes | Reina, Jun, Yuki |
| Drifts: goes sideways, and earns nitro by it | Nico, Tess |
| Finishes: gets faster towards the end | Mika |
| Blocks: always where you want to go | Alex |
| Fights: shoves first | Leon, Sol |
| To beat: nearly everything at once | Marlow, in the black Charger |

Marlow is in every race on Hard, starts near the front and wins most of them. Finishing ahead of him pays extra.

The thirteen rivals talk to you and remember you. One of them has a word on the grid and one after the finish, and what
they say follows how your last race went: who beat whom, whether it was close, and whether you ran into them. The results
show your record against each. After the finish they say it out loud, in the voices of thirteen real people, and not one of
them is a good loser or a good winner. `F` silences them along with everything else. When there was nothing in it they ask for a rematch: press `X` for a duel with them. They keep
asking for three races, turn up again if you come back another day, and beating them pays extra.

Every race you finish earns reputation: more for a better place, better rivals, driving clean, near misses and drifts, and for getting
ahead of somebody who beat you last time. It never goes down. Six ranks run from Unknown to Legend, and the start screen shows
yours. Nothing is locked behind it. All of this is kept in your browser only.

In the garage you choose the car, one of 15 paints, and plain paint or one of seven
sets of graphics. Nine cars also have a signature look of their own, and the Charger,
the Daytona and the Lykan wear one colour. Each car keeps its look between visits. The cars really drive
differently, and the bars show measured figures. If you take a rival's car, that
rival drives a Skyline R34 instead.

Six of the cars are tuned Japanese street cars. The others are visitors: a 1970 Charger R/T,
a 1969 Charger Daytona, a 1967 Mustang fastback, a Lykan HyperSport, an S2000 and an Eclipse. Thirteen
rivals share them out, and seven turn up for each race, so the grid is different every time.

- **Bayside**, the night city: a 1.48 km lap with a three-lap circuit, a one-way
  sprint, and a **traffic race**: two laps against three rivals with taxis, vans and trucks going both ways.
  Japan keeps left, so the cars on your right are coming towards you. Pass one within about a metre
  without touching it for a near miss, which refills the nitro: more when it is oncoming, and more again
  when you chain them. They are spaced so that there is a gap to aim for. Easy has fewer cars about, Hard has more.
- **Aoba Island**, open country by day: one 5.7 km stage over hills, coast, a village
  and an earth road, with corner callouts, plus free drive with no rivals or clock.
  `T` changes the weather: clear evening, heavy rain, northern lights, morning.
- **Harbor Eight**, a container port by night: a 3.02 km lap that starts in an underground
  garage, runs 550 m flat out, turns back through a dockyard, climbs over its own straight
  on a 1.2 km bridge and sweeps down again. A warehouse in the dockyard is a narrow way
  through: 74 m shorter, 8.5 m wide. Two-lap races, or free drive.

- **Terminal 47**, Los Angeles at golden hour: a 3.4 km lap around the container port with a railway across it. Lights, bells
  and barriers give a few seconds' warning, then a freight train comes through. Wait for it, beat it, or take the ramp beside
  the road and fly over it. Being hit by it ends your race. The quarter mile is still there with `B`: one opponent over a measured 402.336 m. The time slip records 60 ft, 330 ft, the eighth mile, 1,000 ft and finish speed. Try manual shifts with `M`, `E` and `Q`.
- **Kiri Pass**, Japan by moonlight: 3.8 km over a mountain, the first half up to a gate at the top and the second half down the other side.
  In the danger zones there is no rail on the valley side, and that includes the outside of four of the nine hairpins. Red lamps, a painted edge and a warning show where. Go over the edge and your race
  is over, and now and then a rival does.

Run `npm run sim:race -- port` and `npm run sim:race -- pass` to test the two courses, and add `drag` for the quarter mile or `drivers=4` for a smaller grid.

The MAP button on screen, or `Tab`, opens a map of the whole track while you drive: where you
are and which way you face, every rival by name, the next bend, the shortcut, the way round and a scale.

The world answers to what you do. Hits dent and scrape the bodywork and can put out a lamp or break
the glass, puddles splash, brake discs glow, and the crowd gets going when you rev, slide or come past fast.
Starting again repairs the car.

> **Before you publish it:** the cars are real models with real names and badges.
> See [CREDITS.md](CREDITS.md) for the credits you must keep and what the
> licences do not cover.

## Run it

```bash
npm install
npm run dev          # http://127.0.0.1:5173
```

Other scripts:

```bash
npm run build        # typecheck + production build
npm run sim          # headless check of acceleration, braking, cornering and drifting
npm run sim:race     # headless eight-car race with nobody at the wheel (add -- and any of: island, arena, a car such as supra, a number for other rivals, traffic, duel,
                     # easy, medium or hard, and learner, regular or expert to put such a player in your car)
npm run check:rivals # what the rivals say, what they remember, and what a race is worth
npm run check:arena  # measures Harbor Eight: lengths, widths, bends, gaps, walls, bridge clearance
node art/scripts/make_music.mjs  # re-render the soundtrack (macOS)
node tools/smoke.mjs # drives the game in real Chrome, screenshots to shots/
```

URL options: `?quality=low|medium|high` (default `high`) and
`?scene=street|island|arena|port|pass|track`, which skips the start screen and the garage and uses
your last car. `?level=easy|medium|hard` sets the rivals for one visit. The test track is the
controlled environment used to measure handling; the other five are the game.

## Controls

| Action | Keyboard | Gamepad |
| --- | --- | --- |
| Steer | `A` / `D` or arrows | Left stick |
| Throttle | `W` / up | Right trigger |
| Brake / reverse | `S` / down | Left trigger |
| Handbrake, and start a drift | `Space` while steering | A / X |
| Nitro | `Shift` | B |
| Start / skip the grid walk | `W` or `Enter` | — |
| Camera (chase / hood / bumper / cockpit) | `C` | Y |
| Automatic / manual gearbox | `M` | — |
| Shift down / up | `Q` / `E` | — |
| Reset car, or restart before the start and after the finish | `R` | Back |
| Map of the whole track | `Tab` | D-pad up |
| Switch event: circuit / sprint / traffic on Bayside, race / free drive on Aoba Island and Harbor Eight | `B` | — |
| Change your name on the start screen | `C`, or click it | — |
| Choose a track on the start screen | `←` `→` or `A` `D`, then `Enter`, or the mouse | Left stick or D-pad, then A |
| How good the rivals are, on the start screen | `L`, or the mouse | X / Y |
| How many drivers, on the start screen | `G`, or the mouse | Shoulder buttons |
| Garage: car, paint, graphics | `←` `→`, `↑` `↓`, `X`, or the mouse | Left stick or D-pad, X / Y |
| Garage: turn the car, drive, back to the tracks | drag, `Enter`, `Esc` | Right stick, A, B |
| Back to the start screen, or to the garage | `H`, `V` | — |
| Next track, during a race | `G` | — |
| Toggle a duel on the three multi-event tracks before or after a race, against whoever asked for a rematch if somebody did | `X` | — |
| Change the weather: four kinds on the island; clear night, heavy rain and northern lights in the city and the docks | `T`, or the button over the map | — |
| Pause | `Esc` | Start |
| All sound on / off | `F` | — |
| Music on / off, next song | `J`, `N`, or the buttons beside the song's name | — |
| Car sound volume | `-` `=` | — |
| Tuning panel | `` ` `` | — |

Car noise is there when it means something: your own car while it moves under power,
and other cars when they are close. The rest of the time you hear the music, which
plays from the first menu on. Browsers keep a page silent until the first key press
or click.

Hold the revs in the middle of the dial as the lights change for a perfect
launch. Drifting and slipstreaming refill the nitro.

### Drifting

1. At 40 km/h or more, turn in and tap the handbrake. The back steps out.
2. Stay on the throttle and balance the angle with the wheel: into the bend opens it,
   against the bend closes it. Lift off, and the tyres grip again.
3. The arc on screen leans the way the nose does. Its green stretch, 22° to 42°, scores
   full points and nitro. A shallow slide runs wide and a deep one cuts in, so the angle
   also picks your line.

Nothing holds the angle for you. Keep turning in and the car goes past 60° and spins,
which loses the points, as does a hard hit. Straighten up and they are yours. Two drifts
within about a second count as one chain.

The game has six tracks of its own, from Latin club to drift phonk, eurobeat and drum and
bass. Put your own songs in [my-music/](my-music/README.md) and they play first.

## How it is put together

```
src/
  config/tuning.ts     handling and camera numbers, editable live on the ` key
  config/tracks.ts     the tracks: names, facts, pictures, the view from the garage
  core/
    Game.ts            fixed 120 Hz physics loop with render interpolation
    Race.ts, roster.ts countdown, laps, positions and the AI drivers
    Traffic.ts         the ordinary cars, near misses, and how rivals find a gap
    Railway.ts         the train at Terminal 47: when it comes, the barriers, and what it hits
    grid.ts            how many cars line up
    talk.ts            what each rival says, and when
    Spoken.ts          plays what they say out loud after a race
    standing.ts        your record against each of them, rematches, reputation and ranks
    level.ts           Easy, Medium and Hard: what each changes about the rivals
    driver.ts          the player's name
    Renderer.ts        quality presets and film grade
    Pace.ts            when to lower the resolution to keep the frames even, and when not to
    PostFx.ts          one HDR frame, glow, finishing pass
    DepthFx.ts         shade in corners and light hanging in damp air, worked out from depth
    passes.ts          what is drawn ahead of the main picture, and how the lamps are counted there
    MotorAudio.ts      when and how cars, crowd and collisions sound (engine-voice.js)
    Music.ts           the soundtrack and your own songs
    Input.ts           keyboard and gamepad
  car/
    specs.ts           mass, torque curve, gears and drivetrain of each car
    CarPhysics.ts      four tyres, slip, weight transfer, turbo, gearbox, nitro
    CarModel.ts        loads the cars; paint, lamps, glass, needles, levels of detail
    Damage.ts          dents, scrapes, dead lamps and broken glass
    CarEffects.ts      underglow, contact shadow, lamp glare, exhaust flame
    garage.ts          the cars you can pick, paints, graphics, and your saved choices
    signatures.ts      the graphics drawn for one car only, from the side and from above
    ProceduralCar.ts   the code-built car, used if no model loads
  camera/ChaseCamera.ts  chase, hood, bumper, cockpit, grid walk, finish orbit
  world/
    Street.ts          puts the district together
    circuit.ts, height.ts  the lap and its hills
    buildings.ts, shopGlass.ts, cityTextures.ts  blocks, shop interiors, signs
    facades.ts          balconies, fins and lit rooms on the building fronts
    dressing.ts, RaceGrid.ts, Crowd.ts, parked.ts  street furniture and people
    TrafficFleet.ts    the ordinary cars as you see them, the van and the truck among them
    dockyard.ts, expressway.ts  the port, viaduct and tunnel
    Particles.ts       smoke, spray, sparks and the marks tyres leave when they brake hard or slide
    People.ts          the ready-made people: bodies, recorded motion and how they are posed
    clutter.ts, graffiti.ts, drips.ts  what people leave about, paint on walls, leaks
    streetlife.ts      where all that goes in the city
    weather.ts, roofs.ts  rain and northern lights over the city and the docks, and what keeps the rain out
    surfaces.ts, puddles.ts  weathered concrete, paving with depth, standing water
    Environment.ts     sky, fog, baked and live reflections
    GarageRoom.ts      the workshop behind the garage screen
    TestTrack.ts       the handling proving ground
    island/            Aoba Island
      terrain.ts       the route, hills, farmland and woods as plain numbers
      stage.ts         guard rails, grip of each surface, what stops a car
      ground.ts        land, road and sea
      flora.ts         grass, and where each tree stands and how much of it is drawn
      growth.ts, foliage.ts  loads the ready-made trees, and their leaves and bark
      lived.ts         the paddock behind the grid, and things along the village street
      village.ts       houses, shops, pavement and the light the shops throw on it
      roadside.ts      power lines, rails, flags, arrow boards, mirrors, signs, people
      build.ts, dice.ts  shared tools: flat faces, tubes, surfaces worked out point by point
      air.ts, Rain.ts  sun, sky, haze and the four kinds of day
    arena/             Harbor Eight
      arena_layout.json  waypoints, heights, widths, zones, shortcut and spawn
      layout.ts        the curves through them, and the walls
      stage.ts         what stops a car, on the ground and on the bridge
      road.ts, kit.ts  road, barriers, bridge deck, wet asphalt, and the baked lamp light
      garage.ts, hall.ts  the underground garage, and its baked light on cars and road
      lived.ts         pit gear, paint, leaks and wiring in the garage and the docks
      landmarks.ts     gantries, divider, warehouse, bridge, arrow boards, crowds
      props.ts, loose.ts  lamps, fences, containers, cranes, and cones that fly
      harbor.ts, lights.ts, signs.ts  quay, sea and skyline, glows, signs
  ui/                  start screen (TrackMenu.ts), garage (GarageMenu.ts), HUD, map (Chart.ts), tuning panel
tools/                 physics and race simulations, track checks, Chrome smoke test, car viewer
docs/arena-map.svg     plan of Harbor Eight with heights, zones and turn radii (tools/arena-map.ts)
public/textures/       the garage's baked light and its concrete (art/scripts/build_garage.py)
art/                   Blender sources and scripts (see art/README.md)
public/voices/         what the rivals say after a race (art/scripts/make_voices.py, see CREDITS.md)
my-music/              your own songs, never committed or built
```

### Driving model

Physics runs at a fixed 120 Hz and the renderer interpolates between the last
two states, so the car behaves identically at 30, 60 or 144 FPS.

Each tyre has its own load, slip angle and wheel speed. Weight moves with
braking, cornering and power, torque reaches the axles according to the car's
drivetrain, and a tyre asked to do two things at once does each less well.
While the tyres grip, an assist keeps the nose within a few degrees of the car's path and
leaves some of the brakes' share of grip for turning. Starting a drift switches that off
and hands the angle to the driver. Rivals drive the same physics as you and balance their
own drifts. What each is good at comes on top, as a share of pull, grip or nitro in `roster.ts`.

### Rendering

The scene is drawn once into a multisampled HDR frame, then glow, speed blur and
grading are added in a single pass. The road mirrors the street through a
low-resolution planar reflection, which unlike a screen-space one also shows what is
outside the picture. Car paint reflects a baked view of each part of
the city plus a small live view of what is passing. Each car has a shadow painted under
it. On `high`, the depth of the picture also gives ambient occlusion at half size and
light scattered in damp air at a quarter. Paving has real depth from parallax.

The mirror and the live view are drawn before the main picture and count the same lamps.
Keep it that way: three.js compiles the number of lamps into every shader, and looks
each material up again whenever that number changes between two pictures.

Presets: `low` drops the mirror, glow and shadows; `medium` and `high` differ in
resolution, mirror size, particle count and the effects taken from depth. When frames run late the game lowers
its resolution, and takes it back if that does not help. Only the picture inside changes
size, never the canvas, because resizing that stalls the browser.

## Assets

The race cars and trees are adapted from CC BY 4.0 models and the people from
Microsoft's Rocketbox library (MIT); everything else is made by
the scripts and code in this repository. Authors, links and terms are in
[CREDITS.md](CREDITS.md), and the model contract is in
[art/README.md](art/README.md).
