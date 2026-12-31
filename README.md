# Unlimited

A browser racing game on the German Autobahn. Nine routes are built from OpenStreetMap, elevation and land-cover data:

| Route | In the game | Real motorway |
| --- | --- | --- |
| A9 München to Nürnberg | 33.3 km | 148.6 km |
| A8 München to Stuttgart | 45.6 km | 203.9 km |
| A3 Frankfurt to Köln | 37.6 km | 168.3 km |
| A13 Berlin to Dresden | 34.4 km | 152.6 km |
| A1 Hamburg to Bremen | 23.6 km | 104.4 km |
| A3 and A9 Frankfurt to München | 86.0 km | 385.3 km |
| A24 Berlin to Hamburg | 58.1 km | 255.5 km |
| A9 Berlin to München | 123.6 km | 552.3 km |
| A7, A3 and A9 Hamburg to München | 168.1 km | 753.6 km |

Drive against the clock, against your own ghost or through the night, weave through traffic for points, or see how far one life or 15 minutes take you. Choose one of six cars. Drive alone, or race up to eight friends over an invite link. The earlier version of the game is still at `/prototype.html`.

## Run

Use Node.js 24 or later.

```sh
git clone https://github.com/sudhish-rithvik/Unlimited.git
cd Unlimited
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
