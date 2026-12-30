# Progress

Last updated 30 December 2026.

## Completed

- Phase 1: audit, checkpoint and plan.
- Vertical slice of phases 2 to 7 on the A9: rendering, one drivable car, road pipeline, terrain and roadside, traffic.
- Phase 8: dents, scratches, cracked windscreen, broken lamps and engine smoke on the player's car, and dents on traffic.
- Phase 9: private races for up to eight players, decided by the server, with prediction, reconnection and results.
- Phase 10: riding with another driver after a crash or finish, joining only to watch, free look, roadside, helicopter and automatic cameras.
- Phase 11: garage with the car's figures, settings with free choice of keys, best times, joining by code, and race position, connection quality and a navigation map on the display.
- Phase 12: night, rain and fog, chosen in the settings or by the host for everyone. Low beams, wet road, spray, longer braking and slower traffic. New sounds: horn, rain, turbo, gear changes and buttons.
- Parts of later phases that the slice needed: collisions, damage and elimination, menu and HUD, engine and road sound, automatic resolution.

## Not finished in phases 2 to 7

- One player car of the six planned.
- No drivable exit ramps or interchanges, no tunnels, no buildings, no grass tufts.

## Pending

Phases 13 to 15: more routes, more cars and game modes, optimisation and release checks. Light and weather are chosen before a drive; they do not change by themselves during one.

## Known problems

- The evening sky looks pale and has a visible soft edge.
- Reflections have not been checked against the sun direction with a mirror sphere.
- Parts never come off a car, and shadows of dented traffic keep their old outline.
- Seen from a flat angle, the paint mirrors the bright sky too strongly.
- There is one car to choose, and one route with two lengths.
- A spectator who joins late does not see dents from before.
- Online, contact with other vehicles is felt after a short delay. Races over the real internet were not tested.
- Leaves look flat close up.
- Headlights light surfaces but cast no shadows, and wet roads do not mirror lamps. Rain leaves no drops on the windscreen.
- Best times do not say which weather they were driven in.
- No tunnel echo, because the route has no tunnel yet, and no birds or wind in trees.
- After hours of work the computer ran every version much slower, and High fell below 60 FPS. The new version is also about 8 % slower than the one before weather was added. See the performance report.
- Uncapped, High shows occasional frames of 30 to 60 ms. None were late in the runs at 60 Hz.

## Benchmarks

See [PERFORMANCE_REPORT.md](PERFORMANCE_REPORT.md).

## Blockers

None.

## Next

Phase 13: more routes, then the other cars and game modes.
