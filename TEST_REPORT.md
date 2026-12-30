# Tests

Last full run: 30 December 2026, MacBook Air M5, Node 26, Chrome. All passed.

| Suite | Result | Covers |
| --- | --- | --- |
| `npm run check` | No errors | Types of browser, server and test code |
| `npm test` | 24 of 24 | Road shape, vehicle performance, braking, guardrails, collisions, damage, traffic spacing, repeatable traffic, straight launch, prediction against server, input limits, contact between players, a race of eight |
| `npm run test:browser` | 10 of 10 | Garage, settings, choice of keys, best times. Menu and keyboard driving, pause and cameras, finishing, crash with visible damage and repair, WebGL2, the earlier version, and two browsers racing: lobby, prediction, reconnection, leaving, riding along, results, and a spectator |

The browser tests also fail on page errors, shader errors, missing files and any request to another site.

Screenshots were looked at for all cameras, four skies, traffic, and damage from the front, side, rear and cockpit.

Not tested: real gamepads, other browsers, other computers, phones, sound by ear, races over the internet, and the full 33 km in one drive.
