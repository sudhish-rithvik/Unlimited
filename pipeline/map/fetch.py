"""Download the source data for a route into pipeline/cache (not committed).

Usage: uv run --with rasterio pipeline/map/fetch.py a9
Sources: OpenStreetMap via Overpass (ODbL), Copernicus GLO-30 DEM, ESA WorldCover 2021 (CC BY 4.0).
"""
import concurrent.futures as cf, json, math, os, pathlib, subprocess, sys, time, urllib.parse, urllib.request

ROOT = pathlib.Path(__file__).resolve().parents[2]
ROUTES = json.loads((pathlib.Path(__file__).parent / "routes.json").read_text())
AGENT = "autobahn-map-pipeline/1.0"
ENDPOINTS = ["https://overpass-api.de/api/interpreter", "https://overpass.kumi.systems/api/interpreter"]


def overpass(query, out, attempts=4):
    if out.exists():
        return
    for i in range(attempts):
        try:
            req = urllib.request.Request(ENDPOINTS[i % 2], urllib.parse.urlencode({"data": query}).encode(), {"User-Agent": AGENT})
            data = urllib.request.urlopen(req, timeout=100).read()
            json.loads(data)
            out.write_bytes(data)
            return
        except Exception as error:
            print(f"{out.name}: attempt {i + 1} failed: {error}", file=sys.stderr)
            time.sleep(3 * (i + 1))
    raise SystemExit(f"Could not fetch {out.name}")


def main(key):
    route = ROUTES[key]
    cache = ROOT / "pipeline" / "cache" / key
    cache.mkdir(parents=True, exist_ok=True)
    rel = "relation(%d);way(r)->.m;" % route["relation"]
    head = "[out:json][timeout:90];" + rel
    overpass(f"{head}(.m;node(w.m););out body;", cache / "centerline.json")
    jobs = {
        "junctions.json": f"{head}node(w.m)[highway=motorway_junction];out body;",
        "links.json": f"{head}node(w.m)->.n;way(bn.n)[highway~'^motorway(_link)?$'];out tags geom;",
        "overpasses.json": f"{head}way(around.m:25)[highway][highway!~'^(motorway|motorway_link)$'][bridge];out tags geom;",
        "services.json": f"{head}nwr(around.m:250)[highway~'^(services|rest_area)$'];out tags center;",
        "limits.json": f"{head}node(w.m)[highway~'^(milestone|emergency_access_point)$'];out body;",
    }
    nodes = [e for e in json.loads((cache / "centerline.json").read_text())["elements"] if e["type"] == "node"]
    lat = [n["lat"] for n in nodes]; lon = [n["lon"] for n in nodes]
    lat0, lon0 = min(lat), min(lon)
    margin = route["margin"] / route["scale"]
    kx = 111195 * math.cos(math.radians(route["lat_ts"]))
    bounds = [0 - margin, 0 - margin, (max(lon) - lon0) * kx + margin, (max(lat) - lat0) * 111195 + margin]
    srs = f"+proj=eqc +lat_ts={route['lat_ts']} +lat_0={lat0} +lon_0={lon0} +R={111195 * 180 / math.pi} +units=m"
    (cache / "frame.json").write_text(json.dumps({"lat0": lat0, "lon0": lon0, "kx": kx, "bounds": bounds}))
    tiles_lat = range(math.floor(lat0 - margin / 111195), math.floor(max(lat) + margin / 111195) + 1)
    tiles_lon = range(math.floor(lon0 - margin / kx), math.floor(max(lon) + margin / kx) + 1)
    dem = [f"/vsicurl/https://copernicus-dem-30m.s3.amazonaws.com/Copernicus_DSM_COG_10_N{a:02d}_00_E{o:03d}_00_DEM/Copernicus_DSM_COG_10_N{a:02d}_00_E{o:03d}_00_DEM.tif" for a in tiles_lat for o in tiles_lon]
    cover = sorted({f"/vsicurl/https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map/ESA_WorldCover_10m_2021_v200_N{a // 3 * 3:02d}E{o // 3 * 3:03d}_Map.tif" for a in tiles_lat for o in tiles_lon})
    env = {**os.environ, "GDAL_DISABLE_READDIR_ON_OPEN": "EMPTY_DIR", "GDAL_HTTP_MULTIRANGE": "YES", "VSI_CACHE": "TRUE"}

    def warp(sources, name, cell, how):
        out = cache / name
        if out.exists():
            return
        step = cell / route["scale"]
        subprocess.run(["gdalwarp", "-q", "-multi", "-wo", "NUM_THREADS=4", "-t_srs", srs, "-te", *map(str, bounds), "-tr", str(step), str(step),
                        "-r", how, "-co", "COMPRESS=DEFLATE", *sources, str(cache / ("tmp-" + name))], check=True, env=env)
        (cache / ("tmp-" + name)).rename(out)

    with cf.ThreadPoolExecutor(6) as pool:
        work = [pool.submit(overpass, q, cache / n) for n, q in jobs.items()]
        work += [pool.submit(warp, dem, "dem.tif", route["height_cell"], "average"), pool.submit(warp, cover, "cover.tif", route["cover_cell"], "mode")]
        for w in work:
            w.result()
    for f in sorted(cache.iterdir()):
        print(f"{f.stat().st_size:>10} {f.name}")


main(sys.argv[1])
