# Progress

Last updated 30 December 2026.

## Completed

- Phase 1: audit, checkpoint and plan.
- Vertical slice of phases 2 to 7 on the A9: rendering, one drivable car, road pipeline, terrain and roadside, traffic.
- Phase 8: dents, scratches, cracked windscreen, broken lamps and engine smoke on the player's car, and dents on traffic.
- Phase 9: private races for up to eight players, decided by the server, with prediction, reconnection and results.
- Phase 10: riding with another driver after a crash or finish, joining only to watch, free look, roadside, helicopter and automatic cameras.
- Phase 11: garage with the car's figures, settings with free choice of keys, best times, joining by code, and race position, connection quality and a navigation map on the display.
- Parts of later phases that the slice needed: collisions, damage and elimination, menu and HUD, engine and road sound, automatic resolution.

## Not finished in phases 2 to 7

- One player car of the six planned.
- No drivable exit ramps or interchanges, no tunnels, no buildings, no grass tufts.

## Pending

Phases 12 to 15: more game modes, rain and changing time of day, more routes, optimisation and release checks.

## Known problems

- The evening sky looks pale and has a visible soft edge.
- Reflections have not been checked against the sun direction with a mirror sphere.
- Parts never come off a car, and shadows of dented traffic keep their old outline.
- Seen from a flat angle, the paint mirrors the bright sky too strongly.
- Interface sounds are missing. There is one car to choose, and one route with two lengths.
- A spectator who joins late does not see dents from before.
- Online, contact with other vehicles is felt after a short delay. Races over the real internet were not tested.
- Leaves look flat close up.
- The night sky is prepared but not offered, because road and sign lighting for it is missing.
- Uncapped, High shows occasional frames of 30 to 60 ms. None were late in the runs at 60 Hz.

## Benchmarks

See [PERFORMANCE_REPORT.md](PERFORMANCE_REPORT.md).

## Blockers

None.

## Next

Phase 12: rain, fog, night and more sound.
