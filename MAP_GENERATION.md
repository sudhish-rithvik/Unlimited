# Map generation

```sh
uv run pipeline/map/fetch.py a9
uv run pipeline/map/build.py a9
```

1. `routes.json` names the route and its settings.
2. `fetch.py` downloads the road from OpenStreetMap, elevation from Copernicus GLO-30 and land cover from ESA WorldCover into `pipeline/cache` (not committed).
3. `build.py` scales the route down, keeps bends drivable at high speed, and writes `public/routes/a9.json` (axis, height, banking, lanes, limits, exits, bridges) and `a9.bin` (terrain and land cover).

The A9 result is 33.34 km long for 148.6 km of motorway. Its tightest radius is 644 m.

The scripts in `pipeline/assets` build models and textures with Blender. They read source files from `pipeline/cache/assets`, which must be downloaded by hand from the pages in [ASSET_LICENSES.md](ASSET_LICENSES.md); there is no download script yet.
