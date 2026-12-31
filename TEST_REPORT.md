# Tests

Last full run: 31 December 2026, MacBook Air M5, Node 26, Chrome. All passed.

| Suite | Result | Covers |
| --- | --- | --- |
| `npm run check` | No errors | Types of browser, server and test code |
| `npm test` | 47 of 47 | The changing light, exit roads, every route drivable without gaps, jumps or steep grades, weaving points, last car standing, best results, road shape, performance of all six cars, a race of all six, braking, guardrails, collisions, damage, traffic spacing, repeatable traffic, straight launch, braking in rain, prediction against server, input limits, contact between players, a race of eight |
| `npm run test:browser` | 22 of 22 | Wipers in rain, see-through windows, light that changes during a drive, the scene drawn once per frame, the new runs alone and online, the host's route for guests. Two different cars online. Garage with choice of car, settings, choice of keys, light and weather, best times. Menu and keyboard driving, pause and cameras, finishing, crash with visible damage and repair, WebGL2, the earlier version, and two browsers racing: lobby, night and rain set by the host, prediction, reconnection, leaving, riding along, results, and a spectator |

The browser tests also fail on page errors, shader errors, missing files and any request to another site.

Screenshots were looked at for all cameras, five skies, rain and fog by day and night, traffic, and damage from the front, side, rear and cockpit. The five new cars were looked at from behind and from the driver's seat, by day and in the evening, but not with damage, at night or in rain.

Time trial, night race, endurance and convoy have browser tests, the convoy with two browsers. The effects were looked at by day, evening, night and in rain, and on WebGL2 by day and evening.

Not tested: real gamepads, other browsers, other computers, phones, sound by ear, races over the internet, and any full route in one drive.
