# Changelog

## Wipers and see-through windows, 31 December 2026

- Wipers sweep the windscreen in rain. Drops come back behind the blade, and the blades return to rest when the glass is dry.
- Windows of vehicles within 85 m can be seen through from Medium up, with seats, a driver and sometimes a passenger inside. On Low and farther away they stay painted.
- Traffic wheels were modelled inside out and drawn half transparent, which left ghostly tyres and broken spokes. Both are fixed.
- Traffic headlights no longer light a patch inside the front wheel arch.

## Towns, tunnels, exits and changing light, 31 December 2026

- Houses, blocks of flats, halls and churches stand where the land-cover data marks towns. Windows light up at night.
- The motorway's roofed sections at Hösbach, Würzburg, Bayreuth and Hamburg are tunnels with lamps and echo.
- Exit roads leave the motorway beside it, can be driven, and join again.
- Light can change during a drive: from day through evening and sunset into night and back, in ten minutes. Online everyone sees the same.
- The scene was drawn twice in every frame because of a glass setting in one car file. That is gone, and shadow maps only draw what reaches into them.
- New route: Hamburg to München, 168 km through Hannover, Kassel and Fulda. All nine planned routes are in.

## Light, glass and rounder shapes, new runs and two routes, 31 December 2026

- Colour grading and bloom are set for each kind of light, and evenings are warmer.
- Depth of field in the menu, garage, result screen and roadside camera. The road stays sharp while you drive.
- Windows are tinted glass that darkens at flat angles. In rain, drops cling to them.
- Paint has lacquer and fine metal flakes. Brake lights and tail lights are brighter, and the cabin is faintly lit at night.
- Hits throw pieces of glass and paint, and wheels beside the road throw earth.
- Posts, barriers, bridges, lorry parts and tyres have rounded edges.
- New runs: time trial against your own ghost, night race, endurance over 15 minutes, and a private convoy.
- New routes: Berlin to Hamburg, 58 km, and Berlin to München, 124 km.

## Six cars and Frankfurt to München, 30 December 2026

- Choose between six cars in the garage: supercar, luxury coupé, track car, all-wheel-drive coupé, sedan and estate. Each has its own body, cabin, weight, engine, gears, grip and brakes.
- Online every player drives their own choice, and the lobby shows it.
- The five new cars have left-hand drive, with working instruments behind the steering wheel.
- Best results name the car.
- New route: Frankfurt to München, 86 km through the Spessart, past Würzburg and Nürnberg.

## Routes and new runs, 30 December 2026

- Choose between five routes: München to Nürnberg, München to Stuttgart, Frankfurt to Köln, Berlin to Dresden and Hamburg to Bremen. Online everyone gets the host's route.
- Weave: three minutes of close passes for points. Quick passes multiply, and a hard contact ends the chain.
- One life: drive as far as you can without a hard contact. Online the last car standing wins.
- Best results are kept for each route and kind of run.

## Weather, night and sound, 30 December 2026

- Drive at night, in rain or in fog. Light and weather change at once, without loading the page again. Online the host chooses for everyone.
- At night your low beams light the road, and other vehicles have theirs on.
- Rain makes the road shine, throws up spray, lengthens braking and slows the traffic.
- New sounds: horn (F), rain, turbo, gear changes and buttons.

## Menus and display, 30 December 2026

- New screens: garage, settings and best times. Every key can be changed, and settings also open from the pause sheet.
- Join a lobby by code, not only by link.
- The display shows race position, connection quality and the road ahead. H hides it.
- Anti-lock brakes, traction control and stability control can be switched off.
- The car is now called Isar 710. Its old name resembled a real model.

## Watching, 30 December 2026

- Join a race only to watch, also while it is running.
- Choose the driver, look around freely, and use roadside, helicopter or automatic cameras.
- The sound and the car display now belong to the car that is shown.
- The lettering on lorries reads forwards on both sides.

## Online races, 30 December 2026

- Race up to eight friends over an invite link. The server runs the physics, and your own car still reacts at once.
- After a crash or finish, ride along with another driver.
- With steering help, the car no longer pulls to one side when it launches.
- Paint changes without reloading the page.

## Visible damage, 30 December 2026

- Panels bend and scratch where they are hit, the windscreen cracks, lamps break, and a damaged engine smokes.
- Traffic vehicles show where they were hit.
- A new run starts with a repaired car.

## Vertical slice, 30 December 2026

- New single-player game on the A9 with real bends, hills, land cover, bridges, signs and guardrails.
- WebGPU rendering with a WebGL2 fallback, four skies and four graphics presets.
- New car physics, lane-based traffic, damage and elimination.
- Sprint, full route and free drive, seven cameras, synthesised sound.
- The earlier game moved to `/prototype.html`.
