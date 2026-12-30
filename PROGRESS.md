# Progress

Last updated 30 December 2026.

## Completed

- Phase 1: audit, checkpoint and plan.
- Vertical slice of phases 2 to 7 on the A9: rendering, one drivable car, road pipeline, terrain and roadside, traffic.
- Parts of later phases that the slice needed: collisions, damage and elimination, menu and HUD, engine and road sound, automatic resolution.

## Not finished in phases 2 to 7

- One player car of the six planned.
- No drivable exit ramps or interchanges, no tunnels, no buildings, no grass tufts.
- Damage affects handling and the HUD but does not change the car body.

## Pending

Phases 8 to 15: damage visuals, authoritative multiplayer on the new simulation, passenger and spectator modes, more game modes, rain and changing time of day, more routes, optimisation and release checks.

## Known problems

- The evening sky looks pale and has a visible soft edge.
- Reflections have not been checked against the sun direction with a mirror sphere.
- Leaves look flat close up.
- The night sky is prepared but not offered, because road and sign lighting for it is missing.
- Uncapped, High shows occasional frames of 30 to 60 ms. None were late in the runs at 60 Hz.

## Benchmarks

See [PERFORMANCE_REPORT.md](PERFORMANCE_REPORT.md).

## Blockers

None.

## Next

Phase 8: visible damage. Then phase 9: multiplayer on the shared simulation.
