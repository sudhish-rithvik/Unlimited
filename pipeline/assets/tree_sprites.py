# /// script
# requires-python = ">=3.12"
# dependencies = ["numpy", "pillow", "scipy"]
# ///
"""Compose foliage cards from the CC0 leaf scans into a 2x2 atlas: beech, oak / spruce branch, pine clump."""
import pathlib
import numpy as np
from PIL import Image
from scipy import ndimage as nd
ROOT = pathlib.Path(__file__).resolve().parents[2]; SRC = ROOT / "pipeline/cache/assets/tex"
rng = np.random.default_rng(7)


def leaves(name, limit):
    c = Image.open(SRC / f"{name}/{name}_2K-JPG_Color.jpg").convert("RGB"); a = Image.open(SRC / f"{name}/{name}_2K-JPG_Opacity.jpg").convert("L")
    c.putalpha(a); labels, n = nd.label(np.asarray(a) > 90); found = []
    for sl in nd.find_objects(labels):
        h, w = sl[0].stop - sl[0].start, sl[1].stop - sl[1].start
        if h * w > 9000: found.append(c.crop((sl[1].start, sl[0].start, sl[1].stop, sl[0].stop)))
    found.sort(key=lambda i: -i.size[0] * i.size[1]); print(name, [i.size for i in found]); return found[:limit]


def paste(canvas, leaf, x, y, angle, size, shade):
    k = size / max(leaf.size); im = leaf.resize((max(2, int(leaf.width * k)), max(2, int(leaf.height * k))), Image.LANCZOS).rotate(angle, expand=True, resample=Image.BICUBIC)
    a = np.asarray(im).astype(float); a[..., :3] *= shade; im = Image.fromarray(np.clip(a, 0, 255).astype(np.uint8), "RGBA")
    canvas.alpha_composite(im, (int(np.clip(x - im.width / 2, 0, 1023 - im.width)), int(np.clip(y - im.height / 2, 0, 1023 - im.height))))


def cluster(items, count, size, tone):
    im = Image.new("RGBA", (1024, 1024)); order = np.linspace(0, 1, count)
    for t in order:
        q = rng.random() * 2 * np.pi; r = (455 + 45 * np.sin(q * 5 + 1) * np.cos(q * 3)) * np.sqrt(rng.random()) * (1 - .12 * t)
        paste(im, items[rng.integers(len(items))], 512 + r * np.cos(q), 512 + r * np.sin(q), rng.random() * 360, size * rng.uniform(.75, 1.2), np.array(tone) * (0.42 + .58 * t) * rng.uniform(.88, 1.1))
    return im


beech, oak, needle = leaves("LeafSet024", 9), leaves("LeafSet016", 6), leaves("LeafSet019", 3)
spruce = Image.new("RGBA", (1024, 1024))
for i, x in enumerate(np.linspace(150, 850, 15)):
    span = 420 * (1 - (x / 1024) * .62)
    for s in (-1, 1): paste(spruce, needle[0], x + span * .28, 512 + s * span * .42, -s * 48 + rng.uniform(-8, 8), span * 1.15, np.array([.62, .74, .66]) * rng.uniform(.6, 1))
for x in (260, 520, 760): paste(spruce, needle[0], x, 512, 0, 480, np.array([.75, .85, .75]))
pine = cluster(needle, 90, 300, (.78, .88, .72))
atlas = Image.new("RGBA", (2048, 2048))
for im, pos in ((cluster(beech, 1050, 58, (.62, .70, .42)), (0, 0)), (cluster(oak, 900, 68, (.46, .55, .34)), (1024, 0)), (spruce, (0, 1024)), (pine, (1024, 1024))): atlas.paste(im, pos)
a = np.asarray(atlas).copy(); solid = a[..., 3] > 100
_, (iy, ix) = nd.distance_transform_edt(~solid, return_indices=True); a[..., :3] = a[iy, ix, :3]  # bleed colour into empty texels
print("mean", [round(float(((a[y:y + 1024, x:x + 1024][solid[y:y + 1024, x:x + 1024]][:, :3] / 255.0) ** 2.2).mean()), 3) for y in (0, 1024) for x in (0, 1024)])
out = ROOT / "public/textures"; Image.fromarray(a).resize((1024, 1024), Image.LANCZOS).save(out / "foliage.webp", quality=88, exact=True)
for n, f in (("bark", "bark_brown_02"),): Image.open(SRC / f"{f}/Diffuse.jpg").convert("RGB").resize((512, 512), Image.LANCZOS).save(out / f"{n}_c.jpg", quality=86)
