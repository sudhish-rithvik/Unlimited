# /// script
# requires-python = ">=3.12"
# dependencies = ["numpy", "scipy", "rasterio"]
# ///
"""Turn the cached source data into a compact, drivable route package.

Usage: uv run pipeline/map/build.py a9
Writes public/routes/<key>.json (road) and public/routes/<key>.bin (terrain and land cover).
Game axes are metres: x east, y up, z north. See MAP_GENERATION.md for the method.
"""
import json, math, pathlib, re, sys, zlib
import numpy as np
import rasterio
from scipy import ndimage as nd

ROOT = pathlib.Path(__file__).resolve().parents[2]
STEP = 10.0


def smooth(a, sigma):
    """Gaussian smoothing that keeps end points and end tangents (odd reflection)."""
    n = min(len(a) - 1, int(4 * sigma) + 1)
    pad = np.concatenate([2 * a[0] - a[n:0:-1], a, 2 * a[-1] - a[-2:-n - 2:-1]])
    return nd.gaussian_filter1d(pad, sigma, axis=0)[n:-n]


def resample(points, extra, step):
    d = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(points, axis=0).T))])
    n = int(d[-1] // step)
    t = np.arange(n + 1) * step
    return np.stack([np.interp(t, d, points[:, i]) for i in range(2)], 1), np.interp(t, d, extra)


def curvature(p):
    d1 = np.gradient(p, STEP, axis=0); d2 = np.gradient(d1, STEP, axis=0)
    return (d1[:, 0] * d2[:, 1] - d1[:, 1] * d2[:, 0]) / np.maximum(1e-9, np.hypot(*d1.T) ** 3)


def runs(values, minimum):
    """Merge runs shorter than `minimum` samples into the longer neighbour."""
    v = list(values)
    while True:
        edges = [0] + [i for i in range(1, len(v)) if v[i] != v[i - 1]] + [len(v)]
        short = [(b - a, a, b) for a, b in zip(edges, edges[1:]) if b - a < minimum]
        if not short or len(edges) == 2:
            return v, edges
        _, a, b = min(short)
        left = a - max([e for e in edges if e < a], default=a)
        right = min([e for e in edges if e > b], default=b) - b
        v[a:b] = [v[a - 1] if left >= right and a else v[b] if b < len(v) else v[a - 1]] * (b - a)


def head_to_tail(nodes, ways):
    """Chains the ways of a route relation; one carriageway is one directed path."""
    starts = {w["nodes"][0]: w for w in ways.values()}
    ends = {w["nodes"][-1] for w in ways.values()}
    first = min((w for w in ways.values() if w["nodes"][0] not in ends), key=lambda w: nodes[w["nodes"][0]]["lat"])
    chain, seen, way = [], set(), first
    while way and way["id"] not in seen:
        chain.append(way); seen.add(way["id"]); way = starts.get(way["nodes"][-1])
    print(f"{len(chain)} of {len(ways)} ways in the main path")
    return [chain[0]["nodes"][0]] + [n for w in chain for n in w["nodes"][1:]], [w["id"] for w in chain for _ in w["nodes"][1:]]


def main(key):
    cfg = json.loads((pathlib.Path(__file__).parent / "routes.json").read_text())[key]
    cache = ROOT / "pipeline/cache" / key
    frame = json.loads((cache / "frame.json").read_text())
    scale, vertical = cfg["scale"], cfg["vertical"]
    read = lambda n: json.loads((cache / n).read_text())["elements"] if (cache / n).exists() else []
    real = lambda lat, lon: ((lon - frame["lon0"]) * frame["kx"], (lat - frame["lat0"]) * 111195)

    elements = read("centerline.json")
    nodes = {e["id"]: e for e in elements if e["type"] == "node"}
    ways = {e["id"]: e for e in elements if e["type"] == "way"}
    if (cache / "path.json").exists():
        found = json.loads((cache / "path.json").read_text()); ids, owner = found["ids"], found["ways"]
    else:
        ids, owner = head_to_tail(nodes, ways)
    raw = np.array([real(nodes[i]["lat"], nodes[i]["lon"]) for i in ids])
    keep = np.concatenate([[True], np.hypot(*np.diff(raw, axis=0).T) > 0.01])
    raw = raw[keep]; owner = np.array(owner)[keep[1:]]
    real_s = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(raw, axis=0).T))])
    print(f"real length {real_s[-1] / 1000:.1f} km")

    # Compress, then relax only where the compressed bend is tighter than the design radius.
    p, rs = resample(raw * scale, real_s, STEP)
    before = np.abs(curvature(p)).max()
    p = smooth(p, 5); p, rs = resample(p, rs, STEP)
    for _ in range(600):
        k = np.abs(curvature(p))
        if k.max() <= 1 / cfg["min_radius"]:
            break
        w = np.clip(nd.maximum_filter1d((k > 0.97 / cfg["min_radius"]).astype(float), 25), 0, 1)
        w = nd.gaussian_filter1d(w, 8)[:, None]
        p = p + w * (smooth(p, 6) - p)
    p, rs = resample(p, rs, STEP)
    p = smooth(p, 3); p, rs = resample(p, rs, STEP)
    k = curvature(p)
    # A missing link makes the search turn round at a later exit and drive back.
    h = np.arctan2(*np.diff(p, axis=0).T); turn = np.abs((np.diff(h) + np.pi) % (2 * np.pi) - np.pi)
    if turn.max() > 0.2:
        raise SystemExit(f"The road turns back on itself at {turn.argmax() * STEP:.0f} m; the path misses a link")
    origin = p[0].copy()
    n = len(p)
    print(f"game length {(n - 1) * STEP / 1000:.2f} km, tightest radius {1 / before:.0f} m -> {1 / np.abs(k).max():.0f} m")

    # Terrain: a surface model includes tree tops, so take a local minimum before smoothing.
    with rasterio.open(cache / "dem.tif") as f:
        dem = f.read(1).astype(float); left, top = f.bounds.left, f.bounds.top; cell = f.transform.a
    ground = nd.gaussian_filter(nd.minimum_filter(dem, 3), 1.3)
    height = lambda a, x, z: nd.map_coordinates(a, [(top - z) / cell - 0.5, (x - left) / cell - 0.5], order=1, mode="nearest")
    line = np.stack([np.interp(rs, real_s, raw[:, i]) for i in range(2)], 1)
    base = math.floor(ground.min() * vertical) - 5
    y = nd.median_filter(height(ground, line[:, 0], line[:, 1]), 31, mode="nearest") * vertical - base
    y = smooth(y, 14)
    for _ in range(400):
        g = np.abs(np.gradient(y, STEP))
        if g.max() <= cfg["max_grade"]:
            break
        w = nd.gaussian_filter1d(nd.maximum_filter1d((g > cfg["max_grade"] * 0.97).astype(float), 31), 10)
        y = y + w * (smooth(y, 10) - y)
    grade = np.gradient(y, STEP)
    print(f"road height {y.min():.1f}..{y.max():.1f} m, max grade {np.abs(grade).max() * 100:.1f} %")

    # Tags by real distance.
    tags = [ways[owner[i]]["tags"] for i in np.clip(np.searchsorted(real_s, rs, "right") - 1, 0, len(owner) - 1)]
    lanes, edges = runs([min(4, max(2, int(t.get("lanes", 3)))) for t in tags], 60)
    # Roofs over the motorway of at least 150 real metres; short gaps in the tags are closed.
    roof = nd.binary_closing(np.pad([t.get("tunnel") == "yes" for t in tags], 12), iterations=8)[12:-12]
    marks = np.flatnonzero(np.diff(np.concatenate([[0], roof.astype(int), [0]])))
    tunnels = [[int(a) * STEP, int(b) * STEP] for a, b in zip(marks[::2], marks[1::2]) if rs[min(b, len(rs) - 1)] - rs[a] >= 150]
    limits, limit_edges = runs([0 if t.get("maxspeed", "none") == "none" else int(t["maxspeed"]) if t["maxspeed"].isdigit() else 0 for t in tags], 40)

    def locate(x, z):
        """Route distance of a real-world point, and its offset in real metres."""
        d = np.hypot(line[:, 0] - x, line[:, 1] - z); i = int(d.argmin())
        return i * STEP, float(d[i])

    exits = []
    for e in read("junctions.json"):
        s, d = locate(*real(e["lat"], e["lon"]))
        if d < 120 and "name" in e["tags"]:
            exits.append({"s": s, "name": e["tags"]["name"].split(";")[0], "ref": e["tags"].get("ref", ""), **({"kind": "rest_area"} if re.match("Rast|Tank|Autohof", e["tags"]["name"]) else {})})
    for e in read("services.json"):
        c = e.get("center", e); s, d = locate(*real(c["lat"], c["lon"]))
        # Places named after a company are left out.
        if "name" in e["tags"] and not re.search("Aral|Shell|Esso|Total|Hoyer|Jet|Star|BP|Agip|Eni|Avia|Orlen|OMV|Euro ?Rast", e["tags"]["name"], re.I):
            exits.append({"s": s, "name": e["tags"]["name"], "kind": e["tags"]["highway"]})
    exits.sort(key=lambda e: e["s"])
    main_ref = [next((r.strip() for r in t.get("ref", "").split(";") if r.strip() in cfg.get("refs", [cfg["ref"]])), "") for t in tags]
    for i in range(n): main_ref[i] = main_ref[i] or (main_ref[i - 1] if i else cfg["ref"])
    main_ref, ref_edges = runs(main_ref, 60)
    towns = [{"s": locate(*real(lat, lon))[0], "name": name} for name, lat, lon in cfg.get("towns", [])]

    bridges = []
    for e in read("overpasses.json"):
        g = np.array([real(q["lat"], q["lon"]) for q in e["geometry"]])
        for a, b in zip(g, g[1:]):
            mid = (a + b) / 2; s, d = locate(*mid); i = int(s / STEP)
            j0, j1 = max(0, i - 30), min(n - 1, i + 30)
            q, r, t = line[j0], line[j1] - line[j0], b - a
            den = r[0] * t[1] - r[1] * t[0]
            if abs(den) < 1e-6: continue
            u = ((a[0] - q[0]) * r[1] - (a[1] - q[1]) * r[0]) / den
            v = ((a[0] - q[0]) * t[1] - (a[1] - q[1]) * t[0]) / den
            if -0.2 <= u <= 1.2 and 0 <= v <= 1:
                kind = e["tags"]["highway"]
                skew = math.asin(max(-1, min(1, abs(den) / (np.hypot(*r) * np.hypot(*t)))))
                bridges.append({"s": round((j0 + v * (j1 - j0)) * STEP), "skew": round(math.degrees(skew)),
                                "width": {"motorway": 28, "trunk": 14, "primary": 12, "secondary": 10.5, "tertiary": 9}.get(kind, 6.5)})
                break
    bridges.sort(key=lambda b: b["s"]); spaced = []
    for b in bridges:
        if any(a - 30 < b["s"] < e + 30 for a, e in tunnels): continue
        if not spaced or b["s"] - spaced[-1]["s"] > 260: spaced.append(b)

    # Land cover classes: 0 grass 1 crop 2 forest 3 built 4 water 5 bare
    with rasterio.open(cache / "cover.tif") as f:
        cover = f.read(1); ctop, cleft, ccell = f.bounds.top, f.bounds.left, f.transform.a
    table = np.zeros(256, np.uint8)
    for code, value in {10: 2, 20: 0, 30: 0, 40: 1, 50: 3, 60: 5, 80: 4, 90: 0, 95: 2}.items(): table[code] = value
    cover = table[cover]
    # The real motorway is itself "built"; give those cells their surroundings instead.
    mask = np.zeros(cover.shape, bool)
    fine = np.stack([np.interp(np.arange(0, real_s[-1], 15), real_s, raw[:, i]) for i in range(2)], 1)
    mask[((ctop - fine[:, 1]) / ccell).astype(int), ((fine[:, 0] - cleft) / ccell).astype(int)] = True
    strip = nd.binary_dilation(mask, iterations=3) & (cover == 3)
    # Window by window, because long routes have hundreds of millions of cells.
    source = cover.copy(); pad = 48
    for a in range(0, cover.shape[0], 1024):
        for b in range(0, cover.shape[1], 1024):
            if not strip[a:a + 1024, b:b + 1024].any(): continue
            a0, b0 = max(0, a - pad), max(0, b - pad); part = strip[a0:a + 1024 + pad, b0:b + 1024 + pad]
            _, (iy, ix) = nd.distance_transform_edt(part, return_indices=True)
            cover[a:a + 1024, b:b + 1024] = source[a0:, b0:][iy, ix][a - a0:a - a0 + 1024, b - b0:b - b0 + 1024]
    del source, strip, mask

    out = ROOT / "public/routes"; out.mkdir(parents=True, exist_ok=True)
    grid = np.clip(np.round((ground * vertical - base) * 100), 0, 65535).astype(np.int32)[::-1]  # south first, centimetres
    cover = cover[::-1]; cover_shape = cover.shape
    # Blocks of 64 height cells (128 of cover): full detail near the road, averages elsewhere.
    B = 64; bh, bw = -(-grid.shape[0] // B), -(-grid.shape[1] // B)
    grid = np.pad(grid, ((0, bh * B - grid.shape[0]), (0, bw * B - grid.shape[1])), mode="edge")
    cover = cover[:bh * B * 2, :bw * B * 2]
    cover = np.pad(cover, ((0, bh * B * 2 - cover.shape[0]), (0, bw * B * 2 - cover.shape[1])), mode="edge")
    blocks = lambda a, n: a.reshape(bh, n, bw, n).swapaxes(1, 2).reshape(bh * bw, n, n)
    tall, land = blocks(grid, B), blocks(cover, B * 2)
    near = np.ones((bh, bw), bool)
    south, reach = top - cell * dem.shape[0], cfg["margin"] / (cell * scale) / B
    near[np.clip(((fine[:, 1] - south) / cell / B).astype(int), 0, bh - 1), np.clip(((fine[:, 0] - left) / cell / B).astype(int), 0, bw - 1)] = False
    near = (nd.distance_transform_edt(near) <= reach + 0.5).ravel()
    mean = np.round(tall.mean((1, 2))).astype(np.uint16)
    common = np.stack([(land == c).sum((1, 2)) for c in range(6)]).argmax(0).astype(np.uint8)
    delta = np.diff(tall[near], axis=2, prepend=0).astype(np.int16).view(np.uint16)
    parts = [near.astype(np.uint8), common, (mean & 255).astype(np.uint8), (mean >> 8).astype(np.uint8), (delta & 255).astype(np.uint8), (delta >> 8).astype(np.uint8), land[near]]
    print(f"{near.sum()} of {near.size} terrain blocks kept")
    pack = zlib.compressobj(9, zlib.DEFLATED, -15); blob = b"".join([pack.compress(p.tobytes()) for p in parts]) + pack.flush()
    (out / f"{key}.bin").write_bytes(blob)
    bottom = top - cell * dem.shape[0]; cbottom = ctop - ccell * cover_shape[0]
    grid_of = lambda l, b, c, shape: {"x": round(l * scale - origin[0], 3), "z": round(b * scale - origin[1], 3), "cell": round(c * scale, 5), "w": shape[1], "h": shape[0]}
    data = {
        "key": key, "name": cfg["name"], "ref": cfg["ref"], "from": cfg["from"], "to": cfg["to"], "step": STEP, "length": (n - 1) * STEP,
        "realKm": round(real_s[-1] / 1000, 1),
        "x": [round(v, 3) for v in p[:, 0] - origin[0]], "z": [round(v, 3) for v in p[:, 1] - origin[1]], "y": [round(v, 3) for v in y],
        "lanes": [[a * STEP, lanes[a]] for a in edges[:-1]], "limits": [[a * STEP, limits[a]] for a in limit_edges[:-1]],
        "exits": exits, "towns": towns, "refs": [[a * STEP, main_ref[a]] for a in ref_edges[:-1]], "overpasses": spaced, **({"tunnels": tunnels} if tunnels else {}),
        "terrain": grid_of(left, bottom, cell, dem.shape), "cover": grid_of(cleft, cbottom, ccell, cover_shape),
        "attribution": "© OpenStreetMap contributors (ODbL) · Copernicus DEM GLO-30 © DLR/Airbus, ESA · ESA WorldCover 2021 (CC BY 4.0)",
    }
    (out / f"{key}.json").write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n")
    print(f"json {(out / f'{key}.json').stat().st_size // 1024} KB, bin {len(blob) // 1024} KB")
    print("tunnels", tunnels); print("lanes", data["lanes"]); print("limits", data["limits"]); print("refs", data["refs"], "towns", towns); print("exits", [(e["s"], e["name"], e.get("ref"), e.get("kind")) for e in exits]); print("overpasses", len(spaced), spaced[:6])
    print("cover share", {i: round(float((cover == i).mean()), 3) for i in range(6)})


main(sys.argv[1])
