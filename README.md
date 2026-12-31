# Unlimited

Unlimited is a browser racing game on the German Autobahn. The playable build and its development documentation are on the [`vertical-slice` branch](https://github.com/sudhish-rithvik/Unlimited/tree/vertical-slice).

## Play from source

Install Node.js 24 or later, then run:

~~~sh
git clone --branch vertical-slice https://github.com/sudhish-rithvik/Unlimited.git
cd Unlimited
npm ci
npm run build
npm start
~~~

Open http://localhost:3000. From the main menu, pick a route and car, choose a solo mode, or host a private multiplayer race.

## What’s in the playable build

- German motorway routes derived from OpenStreetMap, elevation, and land-cover data.
- Solo modes including time trials with a ghost, traffic weaving, and endurance.
- Day, night, rain, and fog settings, vehicle damage, and spectator cameras.
- Babylon.js rendering, a TypeScript simulation shared by client and server, and Colyseus race rooms.

See the [game README](https://github.com/sudhish-rithvik/Unlimited/blob/vertical-slice/README.md) for controls and route details, the [architecture notes](https://github.com/sudhish-rithvik/Unlimited/blob/vertical-slice/ARCHITECTURE.md) for code structure, and the [asset licences](https://github.com/sudhish-rithvik/Unlimited/blob/vertical-slice/ASSET_LICENSES.md) for data and asset credits.
