"""Download the source data for a route into pipeline/cache (not committed).

Usage: uv run --with rasterio pipeline/map/fetch.py a9
Sources: OpenStreetMap via Overpass (ODbL), Copernicus GLO-30 DEM, ESA WorldCover 2021 (CC BY 4.0).
"""
import concurrent.futures as cf, heapq, json, math, os, pathlib, subprocess, sys, time, urllib.parse, urllib.request

ROOT = pathlib.Path(__file__).resolve().parents[2]
ROUTES = json.loads((pathlib.Path(__file__).parent / "routes.json").read_text())
AGENT = "autobahn-map-pipeline/1.0"
ENDPOINTS = ["https://overpass-api.de/api/interpreter", "https://overpass.kumi.systems/api/interpreter"]


def overpass(query, out, attempts=8):
    if out.exists():
        return
    for i in range(attempts):
        try:
            req = urllib.request.Request(ENDPOINTS[i % 2], urllib.parse.urlencode({"data": query}).encode(), {"User-Agent": AGENT})
            data = urllib.request.urlopen(req, timeout=200).read()
            json.loads(data)
            out.write_bytes(data)
            return
        except Exception as error:
            print(f"{out.name}: attempt {i + 1} failed: {error}", file=sys.stderr)
            time.sleep(15 * (i + 1))
    raise SystemExit(f"Could not fetch {out.name}")


def find_path(route, cache):
    """Shortest way along the named motorways from the first to the last point of `via`, in driving direction."""
    out = cache / "path.json"
    lats, lons = zip(*route["via"]); pad, side = 0.25, 0.7
    # Roads between north and south swing far to the side: the A7 runs well west of both Hamburg and München.
    box = f"({min(lats) - pad},{min(lons) - side},{max(lats) + pad},{max(lons) + side})"
    refs = "|".join(route["refs"])
    # Interchanges are chains of link roads, and some of their carriageways are motorways without a number.
    links = "node(w.k)->.n;(way(bn.n)[highway=motorway_link];way(bn.n)[highway=motorway][!ref];)->.l;(.k;.l;)->.k;" * (6 if len(route["refs"]) > 1 else 0)
    overpass(f"[out:json][timeout:180];way[highway=motorway][ref~'(^|;) ?({refs})(;|$)']{box}->.k;{links}(.k;node(w.k););out body;", cache / "network.json")
    elements = json.loads((cache / "network.json").read_text())["elements"]
    nodes = {e["id"]: e for e in elements if e["type"] == "node"}
    ways = {e["id"]: e for e in elements if e["type"] == "way"}
    # Wide interchanges have longer chains, so links that end nowhere are followed further in a second, small request.
    link = [w["nodes"] for w in ways.values() if w["tags"]["highway"] == "motorway_link"]
    starts, ends = {w["nodes"][0] for w in ways.values()}, {w["nodes"][-1] for w in ways.values()}
    inner = {n for w in ways.values() for n in w["nodes"][1:-1]}
    loose = sorted({w[-1] for w in link if w[-1] not in starts | inner} | {w[0] for w in link if w[0] not in ends | inner})
    if loose and len(route["refs"]) > 1:
        more = "(.k;way(bn.n)[highway=motorway_link];)->.k;node(w.k)->.n;" * 6
        overpass(f"[out:json][timeout:180];node(id:{','.join(map(str, loose))})->.n;way(bn.n)[highway=motorway_link]->.k;node(w.k)->.n;{more}(.k;node(w.k););out body;", cache / "links.json")
        for e in json.loads((cache / "links.json").read_text())["elements"]: (nodes if e["type"] == "node" else ways).setdefault(e["id"], e)
    kx = math.cos(math.radians(route["lat_ts"]))
    gap = lambda a, b: 111195 * math.hypot(a[0] - b[0], (a[1] - b[1]) * kx)
    at = {i: (n["lat"], n["lon"]) for i, n in nodes.items()}
    edges = {}
    for w in ways.values():
        # Links count more, so the search leaves the motorway only where it has to.
        weight = 1 if w["tags"].get("ref") else 3
        for a, b in zip(w["nodes"], w["nodes"][1:]): edges.setdefault(a, []).append((b, gap(at[a], at[b]) * weight, w["id"]))
    goal = route["via"][-1]
    # City points may lie a little off the road; everything up to 2.5 km past the nearest place counts.
    reach = [min(gap(p, v) for p in at.values()) + 2500 for v in (route["via"][0], goal)]
    best = {i: 4 * d for i, p in at.items() if (d := gap(p, route["via"][0])) < reach[0]}
    heap = [(c, i) for i, c in best.items()]; heapq.heapify(heap); back = {}
    while heap:
        c, i = heapq.heappop(heap)
        if c > best[i]: continue
        for j, d, w in edges.get(i, []):
            if c + d < best.get(j, math.inf): best[j] = c + d; back[j] = (i, w); heapq.heappush(heap, (c + d, j))
    finish = min((i for i in best if gap(at[i], goal) < reach[1]), key=lambda i: best[i] + 4 * gap(at[i], goal), default=None)
    if finish is None:
        raise SystemExit(f"No continuous path; the search came within {min(gap(at[i], goal) for i in best) / 1000:.1f} km")
    ids, used = [finish], []
    while ids[-1] in back: i, w = back[ids[-1]]; ids.append(i); used.append(w)
    ids.reverse(); used.reverse()
    out.write_text(json.dumps({"ids": ids, "ways": used}))
    keep = set(used)
    (cache / "centerline.json").write_text(json.dumps({"elements": [ways[w] for w in sorted(keep)] + [nodes[i] for i in ids]}))
    print(f"path of {best[finish] / 1000:.0f} km over {len(keep)} ways")
    return keep


def main(key):
    route = ROUTES[key]
    cache = ROOT / "pipeline" / "cache" / key
    cache.mkdir(parents=True, exist_ok=True)
    rel = "relation(%d);way(r)->.m;" % route["relation"] if "relation" in route else "way(id:%s)->.m;" % ",".join(map(str, sorted(find_path(route, cache))))
    head = "[out:json][timeout:90];" + rel
    if "relation" in route: overpass(f"{head}(.m;node(w.m););out body;", cache / "centerline.json")
    jobs = {
        "junctions.json": f"{head}node(w.m)[highway=motorway_junction];out body;",
        "overpasses.json": f"{head}way(around.m:25)[highway][highway!~'^(motorway|motorway_link)$'][bridge];out tags geom;",
        "services.json": f"{head}nwr(around.m:250)[highway~'^(services|rest_area)$'];out tags center;",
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

    way_ids = [e["id"] for e in json.loads((cache / "centerline.json").read_text())["elements"] if e["type"] == "way"]

    def portions(query, out):
        """Asks for a part of the road at a time; the public server gives up on long ones."""
        if out.exists(): return
        found = {}
        for i in range(0, len(way_ids), 200):
            part = out.with_suffix(f".{i}.part")
            overpass(query.replace(rel, "way(id:%s)->.m;" % ",".join(map(str, way_ids[i:i + 200]))), part)
            found.update({(e["type"], e["id"]): e for e in json.loads(part.read_text())["elements"]})
        out.write_text(json.dumps({"elements": list(found.values())}))
        for part in cache.glob(out.stem + ".*.part"): part.unlink()

    def warp(sources, name, cell, how):
        out = cache / name
        if out.exists():
            return
        step = cell / route["scale"]
        subprocess.run(["gdalwarp", "-q", "-multi", "-wo", "NUM_THREADS=4", "-t_srs", srs, "-te", *map(str, bounds), "-tr", str(step), str(step),
                        "-r", how, "-co", "COMPRESS=DEFLATE", *sources, str(cache / ("tmp-" + name))], check=True, env=env)
        (cache / ("tmp-" + name)).rename(out)

    with cf.ThreadPoolExecutor(6) as pool:
        # The public map server allows only a few requests at once, so its queries take turns.
        work = [pool.submit(lambda: [portions(q, cache / n) for n, q in jobs.items()])]
        work += [pool.submit(warp, dem, "dem.tif", route["height_cell"], "average"), pool.submit(warp, cover, "cover.tif", route["cover_cell"], "mode")]
        for w in work:
            w.result()
    for f in sorted(cache.iterdir()):
        print(f"{f.stat().st_size:>10} {f.name}")


main(sys.argv[1])
