# Architecture

| Folder | Contents |
| --- | --- |
| `src/shared` | Simulation without any browser code: road, routes, terrain, vehicle, traffic, race rules, weaving points. Runs in Node and in the browser |
| `src/client` | Babylon.js rendering, camera, input, sound, HUD and the game loop (`game.ts`) |
| `src/prototype`, `src/race.ts`, `src/a9.json` | The earlier game and its race rules |
| `server` | Colyseus rooms (`race-room.ts` for the game, `index.ts` for the earlier one), best results in SQLite (`times.ts`) and static files |
| `pipeline` | Python scripts that make the map and the assets. Not needed to play |
| `public` | Generated routes, models and textures |

**Loop.** The simulation runs at 60 Hz with five physics substeps. Rendering interpolates between the last two states.

**Coordinates.** x east, y up, z north, in metres. On the road, `s` is the distance along the axis and `d` the offset to the right. Traffic in the player's direction has d > 0, and lane 0 is the fast lane.

**Large map.** Scenery hangs under one node that moves in steps of 1024 m, so positions near the camera stay small. Road, terrain, roadside and trees are built in pieces around the car and removed behind it.

**Shaders.** Surface code is written once in a small GLSL subset. `shader.ts` translates it to WGSL and adds it to Babylon's PBR material, so WebGPU and WebGL2 share one source.

**Cars.** `CARS` in `vehicle.ts` holds the data of every car, and `public/models/<id>.glb` its body. `heroCar.ts` puts the wheels of `concept.glb` on all of them. A new car also needs seat positions in `camera.ts`.

**Trees.** Near trees are instanced meshes and far trees are pictures. Tree shadows always use two crossed pictures.

## Changing light

`lightAt(seconds)` in `src/shared/weather.ts` turns the race clock into two lights and a mixture. `Stage.drift` shows it: the sky shader blends both panoramas, the haze, exposure and colours are mixed, and light from all around is mixed as spherical harmonics. The one sun moves and the mirrored sky is swapped half-way, when direct light is dimmed to nothing.

## Tunnels

`Stage.tunnel` gives every surface the nearest tunnel as a cubic curve. Surfaces inside it lose daylight away from the portals and get light from the lamps. The code is only compiled on routes that have tunnels.
