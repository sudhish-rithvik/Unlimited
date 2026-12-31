# Map generation

```sh
uv run pipeline/map/fetch.py a9
uv run pipeline/map/build.py a9
```

1. `routes.json` names the route and its settings. A route is either one OpenStreetMap relation, or the numbers of its motorways (`refs`) with a start and an end point (`via`).
2. `fetch.py` downloads the road from OpenStreetMap, elevation from Copernicus GLO-30 and land cover from ESA WorldCover into `pipeline/cache` (not committed). For a route with `refs` it searches the shortest way along those motorways and their interchanges. Public map servers are often busy, so a route can take many minutes.
3. `build.py` scales the route down, keeps bends drivable at high speed, and writes `public/routes/a9.json` (axis, height, banking, lanes, limits, exits, bridges) and `a9.bin` (terrain and land cover, in full detail near the road and coarse elsewhere).
4. Add the route to `src/shared/routes.ts`. `npm test` then checks that it is drivable.

| Route | Length | Real length | Tightest radius | Files |
| --- | --- | --- | --- | --- |
| a9 | 33.34 km | 148.6 km | 652 m | 2.8 MB |
| a8 | 45.62 km | 203.9 km | 651 m | 3.8 MB |
| a3 | 37.58 km | 168.3 km | 655 m | 3.2 MB |
| a13 | 34.37 km | 152.6 km | 657 m | 2.6 MB |
| a1 | 23.62 km | 104.4 km | 638 m | 2.0 MB |
| fm | 85.97 km | 385.3 km | 627 m | 6.5 MB |
| a24 | 58.12 km | 255.5 km | 640 m | 4.1 MB |
| bm | 123.64 km | 552.3 km | 643 m | 8.9 MB |

The scripts in `pipeline/assets` build models and textures with Blender. They read source files from `pipeline/cache/assets`, which must be downloaded by hand from the pages in [ASSET_LICENSES.md](ASSET_LICENSES.md); there is no download script yet. The five own cars need no source files: `blender -b --factory-startup -P pipeline/assets/cars.py` builds them from the shapes in `car_shapes.py`.

Long slip roads: the first request follows links for six steps. Links that still end nowhere are followed further in a second, small request (`links.json`). Without it Hamburg to München missed the interchange at Biebelried and turned round 70 km later, so `build.py` now stops when a road turns back on itself.

Tunnels: stretches tagged `tunnel=yes` with at least 150 m of real road become `tunnels` in the route file; bridges inside them are dropped. In the game they are roofed boxes on the ground, as most of the real ones are.

Exit roads and buildings are not in the route files. `Road` places an exit road of 510 m at every exit where no bridge or tunnel is in the way, the same on server and browser. `src/client/houses.ts` puts buildings on land-cover cells marked as built up.
