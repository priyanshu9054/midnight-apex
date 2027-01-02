Two standalone point-to-point duels. Terminal 47 uses a measured quarter mile and Kiri Pass uses a descending mountain road. Existing circuits retain their grid, event choices and weather. Test both with the existing race simulator, then drive in Chrome and capture images for the menu.

Both courses are playable from the five-track menu. Desktop and phone menu captures reviewed. Chrome verified a full Terminal 47 run (11.019 s), four splits, finish screen and retry, plus the opening and driving on Kiri Pass. All five tracks passed sim:race, including extra random fields on both new roads. TypeScript and production build passed with the Vite chunk-size warning. The local server is on 127.0.0.1:5194. The menu images in public/tracks are real game renders.

Kiri Pass scenery update. The course and driving physics are unchanged. A layered mountain sky, animated fog, mixed forest, nine spectator pullouts and a summit parking area now surround the course. The scene uses 69 parked cars and 366 spectators in total. Medium and high quality have a slope-following wet-road mirror. Low uses the cheaper specular and light effects.

Chrome captured the grid, approach, turn and valley in artifacts/kiri. An automated drive through the first hairpin ran near 60 fps in the test session. The full simulation finished without a reset or impact. Typecheck and production build passed, with Vite's existing large chunk warning.

## Bayside, Harbor Eight and Terminal 47

Bayside now starts between two pit areas under a cross-town freeway. The port tunnel climbs onto an 8.6 m deck above the same traffic, with separate oncoming lanes along the climb. Press B twice from the default circuit to get Traffic mode and race among civilian cars as well. Harbor Eight keeps its garage and shortcut, with illuminated columns and a busy flyover on the straight.

Terminal 47 keeps its full circuit and measured quarter mile. The opening sequence shows an earlier freight clearing the crossing. The circuit train still runs on the race clock. Press B once at the grid to line up for the drag event.

Chrome completed an automated Bayside Traffic lap and a Terminal 47 quarter mile. Race simulations passed for Bayside Circuit and Traffic, Harbor Eight, Terminal 47 Circuit and Drag. The arena geometry and rival checks passed. The three track cards use new in-game captures.

## Bayside underground

Bayside keeps the meetup under the freeway. The 3.73 km lap descends into the river tunnel, crosses downtown, runs through B2 and B1, and climbs the freight flyover before returning to the docks. Tab opens the route. Press B twice from Circuit for Traffic. Press P or use the pause menu to cycle graphics quality. High remains the default and Ultra uses a higher resolution floor and a larger road reflection.

The build passed with Vite's chunk size warning. Both eight-driver simulations finished without resets. An automated Chrome run completed a Traffic lap and a Sprint. Run `npm run check:bayside` to check road and kerb grades, including the basement ramps. In-game views are in `shots/bayside-*.jpg`.
