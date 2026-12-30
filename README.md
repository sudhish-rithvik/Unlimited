# Unlimited

Unlimited is a browser-based survival racer on the German Autobahn. The first route follows the northbound A9 from München to Nürnberg. The playable road is 34 km, based on about 148.6 km of motorway centerline. The route uses the design's approximate 1:5 scale with procedural lanes, elevations and scenery.

## Play

Open [localhost:3000](http://localhost:3000) while the game server is running. Choose a car and select **Solo practice**, or create a private lobby and share its invite link. The host can start a race with up to eight drivers. Use the same address that all players can reach when creating an invite. A localhost link works on the machine running the server. For players on other networks, host the game behind an HTTPS endpoint that supports WebSocket upgrades.

| Key | Action |
| --- | --- |
| W or ↑ | Accelerate |
| S or ↓ | Brake |
| A / D or ← / → | Steer |
| C | Switch camera |
| Drag in passenger view | Look around |

The first surviving driver to reach Nürnberg wins. If all drivers crash, the furthest distance wins. Eliminated drivers can switch between surviving drivers and ride along from the passenger seat.

## Run the project

Use Node.js 24 or later. The production server serves the Vite build and the Colyseus game rooms from the same port.

```sh
npm ci
npm run build
npm start
```

The server uses port 3000 by default. Set `PORT` and `HOST` to configure the bind address. Use `HOST=127.0.0.1` for testing on a single machine. During development, `npm run dev` provides Vite hot reload and uses the race server on port 3000 by default. Set `VITE_RACE_SERVER` to use a different game server address. Run `npm run check` to type-check the browser and server together.

## Map data

The A9 geometry comes from [OpenStreetMap relation 390375](https://www.openstreetmap.org/relation/390375). © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), available under the Open Database License. Download the relation's full JSON and run `python3 scripts/import-a9.py path/to/extract.json` to regenerate the playable coordinates. Python is only needed to regenerate the map.

The browser renders the road and cars procedurally in Babylon.js. Lightweight vehicle handling and damage run in the shared simulation, with Colyseus authoritative for multiplayer. This build uses a fixed sunset environment and one race mode. Weather, dynamic time, voice chat, public matchmaking and persistent accounts are outside this build.
