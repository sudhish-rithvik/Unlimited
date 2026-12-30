# Unlimited

A browser racing game on the German Autobahn. The first route is the northbound A9 from München to Nürnberg: 33.3 km of road built from OpenStreetMap, elevation and land-cover data, compressed from 148.6 km.

Drive alone, or race up to eight friends over an invite link. The earlier version of the game is still at `/prototype.html`.

## Run

Use Node.js 24 or later.

```sh
npm ci
npm run build
npm start
```

Open http://localhost:3000. Set `PORT` and `HOST` to change the address. `npm run dev` starts Vite with hot reload.

| Key | Action |
| --- | --- |
| W, S or ↑, ↓ | Throttle, brake |
| A, D or ←, → | Steer |
| Space | Handbrake |
| F | Horn |
| Q, E | Shift down, up (manual gears) |
| C, B | Change camera, look back |
| R | Back on the road, 5 seconds added |
| N, 1 to 8 | Choose the driver to watch |
| T | Automatic cameras while watching |
| Drag the mouse | Look around |
| H | Hide the display |
| P or Esc | Pause |
| M | Sound on or off |

Gamepad input is written but has not been tested with a real gamepad.

## Check

| Command | What it does |
| --- | --- |
| `npm run check` | Type check |
| `npm test` | Simulation tests |
| `npm run test:browser` | Plays the built game in Chrome (Google Chrome must be installed) |
| `npm run bench` | Frame rate at 1920x1080 against a running server |

## More

[Plan](DEVELOPMENT_PLAN.md) · [Progress](PROGRESS.md) · [Architecture](ARCHITECTURE.md) · [Map generation](MAP_GENERATION.md) · [Vehicle physics](VEHICLE_PHYSICS.md) · [Multiplayer](MULTIPLAYER.md) · [Performance](PERFORMANCE_REPORT.md) · [Tests](TEST_REPORT.md) · [Asset licences](ASSET_LICENSES.md) · [Changelog](CHANGELOG.md)

Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), Open Database License.
