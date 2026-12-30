# /// script
# requires-python = ">=3.12"
# dependencies = ["numpy", "pillow", "scipy"]
# ///
"""Pack the CC0 source textures for the game: uv run pipeline/assets/textures.py

Each surface becomes <name>_c.jpg (colour) and <name>_n.jpg (normal XY, roughness in blue).
Skies become an LDR panorama with extended range plus a small HDR for image-based lighting.
"""
import json, pathlib
from concurrent.futures import ThreadPoolExecutor
import numpy as np
from PIL import Image

ROOT = pathlib.Path(__file__).resolve().parents[2]
SRC, OUT = ROOT / "pipeline/cache/assets", ROOT / "public/textures"
OUT.mkdir(parents=True, exist_ok=True)


def acg(name): return {k: SRC / f"tex/{name}/{name}_2K-JPG_{v}.jpg" for k, v in {"c": "Color", "n": "NormalGL", "r": "Roughness"}.items()}
def ph(name): return {"c": SRC / f"tex/{name}/Diffuse.jpg", "n": SRC / f"tex/{name}/nor_gl.jpg", "r": SRC / f"tex/{name}/Rough.jpg"}


SURFACES = {"asphalt": (acg("Asphalt031"), 2048), "grass": (acg("Grass004"), 1024), "meadow": (ph("leafy_grass"), 1024),
            "soil": (ph("farm_soil"), 1024), "forest": (ph("forrest_ground_01"), 1024), "concrete": (ph("concrete_wall_008"), 1024)}


def surface(item):
    name, (files, size) = item
    load = lambda k, mode: Image.open(files[k]).convert(mode).resize((size, size), Image.LANCZOS)
    load("c", "RGB").save(OUT / f"{name}_c.jpg", quality=88)
    n = np.asarray(load("n", "RGB")).copy(); n[..., 2] = np.asarray(load("r", "L"))
    Image.fromarray(n).save(OUT / f"{name}_n.jpg", quality=90, subsampling=0)
    mean = (np.asarray(load("c", "RGB")) / 255.0) ** 2.2
    return name, [round(float(v), 4) for v in mean.mean((0, 1))]


def read_hdr(path):
    data = path.read_bytes(); head = data.index(b"\n\n") + 2; end = data.index(b"\n", head)
    _, h, _, w = data[head:end].split(); h, w = int(h), int(w)
    buf = np.frombuffer(data, np.uint8, offset=end + 1); out = np.zeros((h, w, 4), np.uint8); p = 0
    raw = buf.tobytes()
    for y in range(h):
        p += 4
        for c in range(4):
            x = 0; row = bytearray()
            while x < w:
                n = raw[p]
                if n > 128: row += bytes([raw[p + 1]]) * (n - 128); x += n - 128; p += 2
                else: row += raw[p + 1:p + 1 + n]; x += n; p += n + 1
            out[y, :, c] = np.frombuffer(bytes(row), np.uint8)
    return np.where(out[..., 3:] > 0, out[..., :3] * np.exp2(out[..., 3:].astype(np.float32) - 136), 0).astype(np.float32)


def write_hdr(path, a):
    h, w, _ = a.shape; m = a.max(-1); e = np.where(m > 1e-9, np.ceil(np.log2(np.maximum(m, 1e-9)) + 1e-6), -128)
    rgbe = np.concatenate([np.clip(a / np.exp2(e)[..., None] * 256, 0, 255), np.where(m > 1e-9, e + 128, 0)[..., None]], -1).astype(np.uint8)
    body = bytearray(f"#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y {h} +X {w}\n".encode())
    for y in range(h):
        body += bytes([2, 2, w >> 8, w & 255])
        for c in range(4):
            row = rgbe[y, :, c].tobytes()
            for i in range(0, w, 128): part = row[i:i + 128]; body += bytes([len(part)]) + part
    path.write_bytes(bytes(body))


SKIES = {"day": "kloofendal_48d_partly_cloudy_puresky", "evening": "qwantani_late_afternoon_puresky", "sunset": "belfast_sunset_puresky",
         "overcast": "kloofendal_overcast_puresky", "night": "qwantani_night_puresky"}


def sky(item):
    name, source = item
    a = read_hdr(SRC / f"hdri/{source}_4k.hdr"); h, w, _ = a.shape
    lum = a @ np.array([0.2126, 0.7152, 0.0722], np.float32)
    y, x = np.unravel_index(int(lum[: h // 2].argmax()), (h // 2, w))
    top = lum[: h // 2]; ref = float(np.median(top)); peak = ref * 9
    horizon = a[int(h * 0.485):int(h * 0.498)].mean((0, 1)) / ref; zenith = a[: h // 6].mean((0, 1)) / ref
    # The panorama keeps nine times the median brightness; the sun itself is a light in the game.
    ldr = np.clip(a / peak, 0, 1) ** (1 / 2.2)
    Image.fromarray((ldr * 255 + 0.5).astype(np.uint8)).save(OUT / f"sky_{name}.jpg", quality=90, subsampling=0)
    small = np.minimum(a, ref * 60)[: h, : w].reshape(h // 16, 16, w // 16, 16, 3).mean((1, 3)) / ref
    # Below the horizon the panorama is a mirror image; use ground bounce light there instead.
    k = small.shape[0] // 2; up = small[:k].mean((0, 1)); small[k:] = up * np.array([0.20, 0.21, 0.13])
    write_hdr(OUT / f"sky_{name}.hdr", small.astype(np.float32))
    return name, {"u": round((x + 0.5) / w, 4), "elevation": round(90 - (y + 0.5) / h * 180, 2), "sun": round(float(lum.max() / ref), 1),
                  "horizon": [round(float(v), 3) for v in horizon], "zenith": [round(float(v), 3) for v in zenith]}


with ThreadPoolExecutor(5) as pool:
    colours, skies = pool.map(surface, SURFACES.items()), pool.map(sky, SKIES.items())
    print(json.dumps(dict(colours))); print(json.dumps(dict(skies), indent=1))
