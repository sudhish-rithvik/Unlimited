# Development plan

This plan turns the prototype into a realistic multiplayer Autobahn game. Each phase ends with a check, a commit and a push.

## Audit of the prototype (30 December 2026)

The prototype was run in Chrome with WebGPU and its source was read in full.

| Finding | Cause |
| --- | --- |
| Cars look like boxes | `world.ts` builds them from four-sided profiles with flat shading and box lamps. No car models exist. |
| Surfaces look low-resolution | Every surface is a single-colour `StandardMaterial`. The only texture is 128 px of noise on the asphalt. There are no normal maps, no image-based lighting, no shadows and no tone mapping. |
| Scenery looks artificial | The land is one flat 1.7 km box. Trees are stacked seven-sided cones, placed at random without land-use data. |
| The road does not feel like an Autobahn | The A9 centreline is real, but it was smoothed over only 80 m after compression, so bends are erratic. Height is two sine waves. Lane count is always three. There are no ramps, bridges or bends with banking. |
| Driving has no weight | A car is a distance and a sideways offset. It is glued to the road and follows bends by itself. There are no tyres, gears, suspension or yaw. |
| Traffic is not intelligent | Positions are a formula of time. Traffic cannot brake, change lanes or react. |
| Damage is thin | Four numbers are changed by closing speed. Direction, mass and impulse are not used. |
| Multiplayer is a sound start | Colyseus rooms, private lobbies, a server simulation and passenger view work. Snapshots are uncompressed JSON sent in full, and there is no reconnection. |
| `npm start` depended on `tsx` | `tsx` had been removed from the dependencies. The server now runs directly in Node.js. |

**Kept:** Babylon.js 9, Vite, TypeScript, Colyseus, private lobbies, the shared client and server simulation, and the OpenStreetMap A9 relation.
**Replaced:** rendering, world generation, vehicle dynamics, traffic, damage and the interface.

## Decisions

- **Engine:** stay on Babylon.js. It has WebGPU, WebGL 2, physically based materials, cascaded shadows and glTF, so a migration would gain nothing.
- **Physics:** a purpose-built vehicle model in plain TypeScript, shared by browser and server. It needs per-tyre slip, a drivetrain and exact replay for prediction, which general rigid-body engines do not offer.
- **Map:** the browser generates road and terrain meshes from a compact route package. No map service is contacted during play.
- **Scale:** horizontal distances are about 1:4.4, giving 33 km for the A9. Vehicles, lanes and roadside equipment stay at 1:1. Bends are relaxed to a radius of at least 620 m.

## Phases and acceptance criteria

| Phase | Work | Accepted when |
| --- | --- | --- |
| 1 | Audit, checkpoint, plan | This document exists and the prototype still runs |
| 2 | Rendering pipeline | PBR materials, image-based light, shadows and tone mapping work in WebGPU and WebGL 2 |
| 3 | Drivable car | A detailed car with an interior drives with tyre, gearbox and suspension behaviour, and tests pass |
| 4 | Road pipeline | Real geometry becomes a smooth road, with tests for connection, radius and grade |
| 5 | A9 corridor | All of München–Nürnberg can be driven without gaps |
| 6 | Terrain and roadside | Real elevation and land cover, forests, rails, signs, bridges and buildings |
| 7 | Traffic | Vehicles follow lanes, keep distance, overtake, merge and react |
| 8 | Damage | Impulse-based component damage affects driving, and severe impacts eliminate |
| 9 | Multiplayer | Two or more real browsers finish a race with matching traffic |
| 10 | Spectator and passenger | Eliminated players ride in a survivor's car |
| 11 | Interface | All menus, HUD, vehicle and route selection |
| 12 | Weather, light, audio | Synchronised weather affects grip, and engine sound follows load and speed |
| 13 | More routes | The other German routes load on demand |
| 14 | Optimisation | Frame time, memory, network and loading are measured on the M5 MacBook Air |
| 15 | Quality assurance | Every final acceptance criterion is checked with evidence |

**First milestone:** a vertical slice across phases 2 to 7, with one realistic car, a curved multi-lane A9 section, real terrain, physically based light and working traffic. It must be checked in rendered screenshots and by driving before the rest is expanded.
