# Multiplayer

Up to eight players race over a private invite link. The server decides everything; browsers send only their controls.

**Playing.** Choose *Race with friends*, send the invite link, and start when everyone is ready. The address in the link must be reachable by every player. A `localhost` link works only on the same computer. Over the internet, host the server behind HTTPS with WebSocket support.

**Server** (`server/race-room.ts`, rules in `src/shared/session.ts`). It runs vehicles, traffic, contacts, damage and finishing at 60 Hz. A browser cannot move its car faster by sending more inputs, because each one uses up server time. Out-of-range input is clamped.

**Browser** (`src/client/online.ts`). The own car reacts at once. Each server message names the last input it used. If the server's result differs, the browser puts the car there, runs the newer inputs again and fades the difference out of view. Traffic and other players are drawn ahead to the same moment.

| Message | Rate | Contents |
| --- | --- | --- |
| `i` | 30 per second | Controls, two ticks at a time |
| `s` | 20 per second | Own car in full, other cars in brief, contacts |
| `t` | 10 per second | Traffic from 350 m behind to 1300 m ahead |
| `lobby` | On change | Players, settings, results |

**After a crash or finish** the player rides with another driver. N changes the driver, and C the view, including the passenger seat.

**Lost connections** are retried for 20 seconds. Meanwhile the car brakes to a stop. If the host leaves, another player becomes host.

**Measured** on 30 December 2026 on one computer with 8 simulated players: 20 updates per second each, 99 % of them within 66 ms, also with 120 ms of added round-trip delay. The server used about 15 % of one processor core and 190 MB. Repeat with `node scripts/bots.mjs http://localhost:3000 8`.

**Limits.** Contact with other vehicles is felt only once the server reports it. There is no public matchmaking, voice or text chat. Nothing was tested over the real internet. The earlier version at `/prototype.html` keeps its own separate lobbies.
