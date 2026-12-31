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
- Phase 13, first part: a route menu with München to Nürnberg, München to Stuttgart, Frankfurt to Köln, Berlin to Dresden and Hamburg to Bremen. Friends load the host's route. Two new kinds of run: weaving for points, and one life (online: last car standing).
- Phase 13, second part: Frankfurt to München, and five more cars to choose, alone and online.
- Parts of later phases that the slice needed: collisions, damage and elimination, menu and HUD, engine and road sound, automatic resolution.

## Not finished in phases 2 to 7

- No drivable exit ramps or interchanges, no tunnels, no buildings, no grass tufts.

## Pending

The rest of phase 13: Berlin to Hamburg, Berlin to München and Hamburg to München, for which map data is being downloaded. Then endurance, private convoy, time trial and night-only races, optimisation and release checks. Light and weather are chosen before a drive; they do not change by themselves during one.

## Known problems

- The evening sky looks pale and has a visible soft edge.
- Reflections have not been checked against the sun direction with a mirror sphere.
- Parts never come off a car, and shadows of dented traffic keep their old outline.
- Seen from a flat angle, the paint mirrors the bright sky too strongly.
- All six cars have the same wheels. The five new cars have simpler cabins than the Isar 710.
- The car can only be changed in the main menu, not in the lobby.
- With one life, being hit by another player also puts you out.
- In an online weaving race nobody finishes early; it ends for all after three minutes.
- A spectator who joins late does not see dents from before.
- Online, contact with other vehicles is felt after a short delay. Races over the real internet were not tested.
- Leaves look flat close up.
- Headlights light surfaces but cast no shadows, and wet roads do not mirror lamps. Rain leaves no drops on the windscreen.
- Best times do not say which weather they were driven in.
- No tunnel echo, because no tunnels are built yet, also not where the real A8 has them, and no birds or wind in trees.
- After hours of work the computer ran every version much slower, and High fell below 60 FPS. The new version is also about 8 % slower than the one before weather was added. See the performance report.
- Uncapped, High shows occasional frames of 30 to 60 ms. None were late in the runs at 60 Hz.

## Benchmarks

See [PERFORMANCE_REPORT.md](PERFORMANCE_REPORT.md).

## Blockers

None.

## Next

Work was paused on 30 December 2026 at the user's request. State at that point:

- Time trial with a ghost, night race, endurance and convoy are written, with simulation tests. Still missing: browser tests for them, a look at their screens, a convoy driven by two browsers, and the documents.
- Maps for Berlin to München (`bm`) and Hamburg to München (`hm`) are built but not in `src/shared/routes.ts`. They must be driven and looked at first.
- Berlin to Hamburg (`a24`) has no map data. Run `uv run --with rasterio pipeline/map/fetch.py a24`, then `uv run pipeline/map/build.py a24`. Fetch one route at a time, because the map service refuses parallel requests.

The user then asked for these effects across the whole game: bevels and subdivision (sharp or rounded where needed), procedural modelling, PBR materials, glass transmission, emissive lighting, soft shadows, particles, depth of field, and finally bloom and colour grading. First check which of them exist already, then add what is missing step by step, and measure the frame rate after each step.
