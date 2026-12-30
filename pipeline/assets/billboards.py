# /// script
# requires-python = ">=3.12"
# dependencies = ["numpy", "pillow", "scipy"]
# ///
"""Bleed colour around the baked tree billboards and save them as WebP."""
import pathlib
import numpy as np
from PIL import Image
from scipy import ndimage as nd
ROOT = pathlib.Path(__file__).resolve().parents[2]
a = np.load(ROOT / "pipeline/cache/assets/billboards.npy")[::-1].copy(); solid = a[..., 3] > .6
_, (iy, ix) = nd.distance_transform_edt(~solid, return_indices=True); a[..., :3] = a[iy, ix, :3]
Image.fromarray((np.clip(a, 0, 1) * 255 + .5).astype(np.uint8)).save(ROOT / "public/textures/billboards.webp", quality=88, exact=True)
