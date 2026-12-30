# Progress

Last updated 30 December 2026.

## Completed

- Phase 1: audit, checkpoint and plan.
- Vertical slice of phases 2 to 7 on the A9: rendering, one drivable car, road pipeline, terrain and roadside, traffic.
- Phase 8: dents, scratches, cracked windscreen, broken lamps and engine smoke on the player's car, and dents on traffic.
- Phase 9: private races for up to eight players, decided by the server, with prediction, reconnection and results.
- Part of phase 10: riding with another driver after a crash or finish, including the passenger seat.
- Parts of later phases that the slice needed: collisions, damage and elimination, menu and HUD, engine and road sound, automatic resolution.

## Not finished in phases 2 to 7

- One player car of the six planned.
- No drivable exit ramps or interchanges, no tunnels, no buildings, no grass tufts.

## Pending

Rest of phase 10 to phase 15: joining a race only to watch, more game modes, rain and changing time of day, more routes, optimisation and release checks.

## Known problems

- The evening sky looks pale and has a visible soft edge.
- Reflections have not been checked against the sun direction with a mirror sphere.
- Parts never come off a car, and shadows of dented traffic keep their old outline.
- Online, contact with other vehicles is felt after a short delay. Races over the real internet were not tested.
- Leaves look flat close up.
- The night sky is prepared but not offered, because road and sign lighting for it is missing.
- Uncapped, High shows occasional frames of 30 to 60 ms. None were late in the runs at 60 Hz.

## Benchmarks

See [PERFORMANCE_REPORT.md](PERFORMANCE_REPORT.md).

## Blockers

None.

## Next

Finish phase 10: free look and driver list for passengers, and joining a race only to watch.
