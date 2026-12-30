# /// script
# requires-python = ">=3.12"
# dependencies = ["numpy", "pillow"]
# ///
"""Paint the traffic texture sheets: colour with paint mask in alpha, and head light / tail light / roughness."""
import pathlib, sys
import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont
sys.path.insert(0, str(pathlib.Path(__file__).parent))
from traffic_shapes import CAB, CARS, TRUCK, curves, layout

OUT = pathlib.Path(__file__).resolve().parents[2] / "pipeline/cache/assets/traffic"; OUT.mkdir(parents=True, exist_ok=True)
GLASS, BLACK, TRIM, CHROME = (14, 18, 21), (13, 13, 14), (30, 31, 33), (150, 152, 155)
Q = 2


class Sheet:
    def __init__(s, base):
        size = (2048 * Q, 1024 * Q)
        s.c = Image.new("RGB", size, base); s.p = Image.new("L", size, 255); s.h = Image.new("L", size, 0); s.t = Image.new("L", size, 0); s.r = Image.new("L", size, 72)
        s.d = {k: ImageDraw.Draw(getattr(s, k)) for k in "cphtr"}

    def view(s, name, rect, height, width=0):
        x0, y0, k = rect; s.f = lambda a, b: ((x0 + a * k) * Q, (y0 + (height - b) * k) * Q); s.k = k * Q

    def poly(s, pts, colour, paint=0, rough=150, head=0, tail=0):
        if max(colour) < 48: paint = 255  # Dark parts keep the mask solid so that edges do not show a light fringe.
        q = [s.f(*p) for p in pts]
        s.d["c"].polygon(q, fill=colour); s.d["p"].polygon(q, fill=paint); s.d["r"].polygon(q, fill=rough); s.d["h"].polygon(q, fill=head); s.d["t"].polygon(q, fill=tail)

    def line(s, pts, w=.009, shade=70):
        q = [s.f(*p) for p in pts]; n = max(1, round(w * s.k))
        s.d["c"].line(q, fill=(shade // 3,) * 3, width=n, joint="curve"); s.d["p"].line(q, fill=255, width=n, joint="curve"); s.d["r"].line(q, fill=200, width=n)

    def round(s, a, b, radius, colour, **k):
        (x0, z0), (x1, z1) = a, b; r = min(radius, abs(x1 - x0) / 2, abs(z1 - z0) / 2); pts = []
        for cx, cz, t in ((x1 - r, z1 - r, 0), (x0 + r, z1 - r, 90), (x0 + r, z0 + r, 180), (x1 - r, z0 + r, 270)):
            pts += [(cx + r * np.cos(np.radians(t + q)), cz + r * np.sin(np.radians(t + q))) for q in range(0, 91, 15)]
        s.poly(pts, colour, **k)

    def save(s, name):
        down = lambda im: im.resize((2048, 1024), Image.LANCZOS)
        c = down(s.c); c.putalpha(down(s.p)); c.save(OUT / f"{name}_c.webp", quality=90, exact=True)
        glow = lambda im: down(im.filter(ImageFilter.GaussianBlur(2)))
        Image.merge("RGB", (glow(s.h), glow(s.t), down(s.r))).save(OUT / f"{name}_m.jpg", quality=92, subsampling=0)


def inset(points, d):
    p = np.array(points, float); c = p.mean(0); v = p - c
    return [tuple(c + q * (1 - d / max(.05, np.hypot(*q)))) for q in v]


for name, c in CARS.items():
    L, W, r = c["L"], c["W"], c["r"]; lay = layout(name); H = lay["H"]; s = Sheet((255, 255, 255))
    at = lambda x: [float(v) for v in curves(c, np.array([x]))[0:0]] or [float(np.ravel(v)[0]) for v in curves(c, np.array([float(x)]))]
    # Side view.
    s.view("side", lay["side"], H)
    xs = np.linspace(0.02, L - 0.02, 160); B, E, T, _ = curves(c, xs)
    sill = [(x, b + .12) for x, b in zip(xs, B)]
    s.poly(sill + [(L, 0), (0, 0)], TRIM, rough=190)
    for x in c["wheels"]:
        a = np.linspace(0, 2 * np.pi, 48); s.poly([(x + (r + .115) * np.cos(q), r - .085 + (r + .115) * np.sin(q)) for q in a], BLACK, rough=230)
    x0, x1 = c["side"]
    if name == "bus":
        s.poly([(x0, 1.28), (x1, 1.32), (x1, 2.78), (x0, 2.78)], GLASS, rough=14)
        for x in np.arange(1.7, 12, 1.42): s.line([(x, 1.3), (x, 2.78)], .05, 24)
        s.line([(0, 1.0), (L, 1.0)], .02); s.poly([(.0, .95), (L, .95), (L, .80), (0, .80)], (120, 124, 128), rough=90)
    else:
        rail = np.minimum(.075, (T - E) * .5)
        inside = [(x, e + .035, t - rail_ - .03) for x, e, t, rail_ in zip(xs, E, T, rail) if x0 < x < x1 and t - rail_ - .03 > e + .06]
        if name == "van": inside = [q for q in inside if q[0] < 2.3]
        low = [(x, a) for x, a, _ in inside]; up = [(x, b) for x, _, b in inside][::-1]
        s.poly(low + up, GLASS, rough=14)
        s.line(low + up + low[:1], .022, 40)
        pillars = c["doors"][1:3] if name != "van" else ()
        for i, x in enumerate(pillars):
            b, e, t, _ = at(x + .04); s.poly([(x - .02, e + .03), (x + .07, e + .03), (x + .05, t - .1), (x - .02, t - .1)], BLACK, rough=60)
    for i, x in enumerate(c["doors"]):
        b, e, t, _ = at(x); lean = .08 if i == 0 else .0
        top_z = e if (i == 0 and name != "bus") or name == "van" and i == 1 else min(t - .1, 2.9)
        if any(abs(x - w) < r + .1 for w in c["wheels"]):
            w = min(c["wheels"], key=lambda w: abs(x - w)); s.line([(x + .10, top_z), (x + .05, e - .05), (w - r - .12, r * 1.5)], .010)
        else: s.line([(x + lean, top_z), (x, e - .1), (x + .02, b + .14)], .010)
        if i and name != "bus": s.round((x - .24, e - .13), (x - .06, e - .10), .012, TRIM, paint=130, rough=90)
    b, e, t, _ = at(c["doors"][0]); s.line([(c["doors"][0], b + .13), (min(c["doors"][-1], L - .8), b + .13)], .012)
    if name != "bus":
        s.line([(x, e - .16) for x, e in zip(xs, E) if .6 < x < L - .5], .006, 120)
        m = c["doors"][0] + .14; e = at(m)[1]
        z = at(.25)[1]; s.poly([(.03, z - .10), (.10, z - .015), (.50, z + .055), (.46, z - .02), (.2, z - .11)], (215, 220, 226), rough=20, head=200)
        z = at(L - .15)[1]; s.poly([(L, z - .20), (L, z - .03), (L - .30, z - .03), (L - .24, z - .17)], (120, 6, 8), rough=25, tail=230)
    if name == "van": s.line([(3.66, .4), (3.66, 2.35)], .01); s.line([(2.4, 1.25), (5.5, 1.25)], .02)

    # Front and rear views, in metres from the left edge of the car's width.
    ht = lambda x: at(x)
    s.view("front", lay["front"], H); C = W
    b, e, t, w = ht(.3); z = at(.25)[1]
    s.poly([(0, 0), (2 * W, 0), (2 * W, c["ground"] + .10), (0, c["ground"] + .10)], TRIM, rough=200)
    if name == "bus":
        s.round((.08, 1.05), (2 * W - .08, 2.86), .12, GLASS, rough=12); s.round((.5, 2.90), (2 * W - .5, 3.14), .03, BLACK, rough=40)
        for q in (.12, 2 * W - .52): s.round((q, .62), (q + .40, .80), .06, (220, 224, 230), rough=20, head=230)
        s.round((C - .26, .42), (C + .26, .53), .01, (235, 235, 230))
    else:
        gl, gt = c["glass"][:2]; z0, z1 = at(gl)[2] + .02, at(gt)[2] - .02
        s.poly([(C - W * .83, z0), (C + W * .83, z0), (C + W * .66, z1), (C - W * .66, z1)], GLASS, rough=12)
        s.round((C - W * .55, z - .29), (C + W * .55, z - .12), .05, BLACK, rough=120)
        for k in range(4): s.line([(C - W * .53, z - .15 - k * .035), (C + W * .53, z - .15 - k * .035)], .006, 150)
        s.round((C - W * .78, c["ground"] + .08), (C + W * .78, c["ground"] + .21), .05, BLACK, rough=170)
        for q in (-1, 1): s.poly([(C + q * W * .97, z - .05), (C + q * W * .97, z + .03), (C + q * W * .55, z - .035), (C + q * W * .57, z - .12), (C + q * W * .85, z - .12)], (222, 227, 233), rough=20, head=235)
        s.round((C - .26, c["ground"] + .22), (C + .26, c["ground"] + .33), .008, (236, 236, 232), rough=110)
        s.line([(C - W * .8, z + .02), (C - W * .5, z - .05), (C + W * .5, z - .05), (C + W * .8, z + .02)], .009)
    s.view("rear", lay["rear"], H)
    z = at(L - .15)[1]
    s.poly([(0, 0), (2 * W, 0), (2 * W, c["ground"] + .19), (0, c["ground"] + .19)], TRIM, rough=190)
    if name == "bus":
        s.round((.2, 1.75), (2 * W - .2, 2.85), .1, GLASS, rough=14); s.line([(.25, .8), (2 * W - .25, .8), (2 * W - .25, 1.55), (.25, 1.55), (.25, .8)], .014)
        for q in (.07, 2 * W - .25): s.round((q, .85), (q + .18, 1.5), .04, (130, 6, 8), rough=25, tail=240)
        s.round((C - .26, .6), (C + .26, .71), .008, (236, 236, 232))
    elif name == "van":
        for q in (-1, 1): s.round((C + q * W * .10, 1.45), (C + q * W * .74, 2.2), .06, GLASS, rough=14) if q > 0 else s.round((C - W * .74, 1.45), (C - W * .10, 2.2), .06, GLASS, rough=14)
        s.line([(C, .42), (C, 2.48)], .016)
        for q in (.03, 2 * W - .17): s.round((q, .75), (q + .14, 1.4), .03, (130, 6, 8), rough=25, tail=240)
        s.round((C - .60, .62), (C - .08, .73), .008, (236, 236, 232))
    else:
        gt, gb = c["glass"][2:]; z1, z0 = at(gt)[2] - .03, at(gb)[2] + .02
        s.poly([(C - W * .72, z0), (C + W * .72, z0), (C + W * .60, z1), (C - W * .60, z1)], GLASS, rough=12)
        hatch = name != "sedan"
        lid = c["ground"] + .36
        s.line([(C - W * .74, z0 + .02), (C - W * .62, z - .22), (C - W * .60, lid), (C + W * .60, lid), (C + W * .62, z - .22), (C + W * .74, z0 + .02)], .011)
        for q in (-1, 1):
            s.poly([(C + q * W * .99, z - .19), (C + q * W * .99, z - .02), (C + q * W * .50, z - .055), (C + q * W * .52, z - .15), (C + q * W * .72, z - .19)], (112, 5, 8), rough=22, tail=150)
            s.poly([(C + q * W * .95, z - .085), (C + q * W * .95, z - .05), (C + q * W * .52, z - .075), (C + q * W * .52, z - .10)], (170, 10, 12), rough=22, tail=255)
            s.poly([(C + q * W * .95, z - .15), (C + q * W * .95, z - .115), (C + q * W * .76, z - .13), (C + q * W * .77, z - .16)], (200, 110, 30), rough=22, head=60, tail=60)
        zp = z - .27 if hatch else z - .24
        s.round((C - .30, zp - .075), (C + .30, zp + .075), .03, BLACK, rough=120)
        s.round((C - .26, zp - .055), (C + .26, zp + .055), .006, (238, 238, 234), rough=110); s.poly([(C - .26, zp - .055), (C - .225, zp - .055), (C - .225, zp + .055), (C - .26, zp + .055)], (20, 50, 150), rough=110)
        for k, ch in enumerate((3, 1, 0, 2, 1, 3, 2)): s.poly([(C - .19 + k * .058, zp - .032), (C - .19 + k * .058 + .03, zp - .032), (C - .19 + k * .058 + .034, zp + .034), (C - .186 + k * .058, zp + .034)], (24, 24, 26), rough=110)
        for q in (-1, 1): s.round((C + q * W * .66 - .055, c["ground"] + .07), (C + q * W * .66 + .055, c["ground"] + .12), .02, CHROME, rough=50)

    # Top view: x along the sheet, y across.
    x0t, y0t, k = lay["top"]; s.f = lambda a, b: ((x0t + a * k) * Q, (y0t + (W + b) * k) * Q); s.k = k * Q
    if name not in ("bus",):
        g = c["glass"]
        s.poly([(g[0], -W * .84), (g[0], W * .84), (g[1], W * .665), (g[1], -W * .665)], GLASS, rough=12)
        if g[2]: s.poly([(g[2], -W * .62), (g[2], W * .62), (g[3], W * .76), (g[3], -W * .76)], GLASS, rough=12)
        for q in (-1, 1): s.line([(.22, q * W * .55), (.6, q * W * .80), (g[0] - .05, q * W * .87)], .010)
        if name in ("sedan", "estate"): s.poly([(g[1] + .12, -W * .5), (g[1] + .12, W * .5), (g[1] + .85, W * .5), (g[1] + .85, -W * .5)], BLACK, rough=16)
        if name in ("estate", "suv"):
            for q in (-1, 1): s.poly([(g[1] + .1, q * W * .66), (g[2] - .05, q * W * .66), (g[2] - .05, q * W * .69), (g[1] + .1, q * W * .69)], CHROME, rough=80)
    else:
        for q in (2.2, 8.4): s.poly([(q, -.8), (q, .8), (q + 2, .8), (q + 2, -.8)], (200, 202, 204), rough=170)
    s.save(name); print(name, {k: v if isinstance(v, float) else tuple(round(q, 1) for q in v) for k, v in lay.items()})


# Lorry
lay = layout("truck"); H = lay["H"]; W = TRUCK["W"]; s = Sheet((228, 229, 231)); s.d["p"].rectangle((0, 0, 4096, 2048), fill=0)
t0, t1, floor, roof = TRUCK["trailer"]
s.view("side", lay["side"], H)
s.poly([(0, 0), (16.4, 0), (16.4, 1.2), (2.5, 1.2), (2.5, .72), (0, .72)], TRIM, rough=190)
s.poly([(t0, floor), (t1, floor), (t1, roof), (t0, roof)], (255, 255, 255), paint=255, rough=120)
for x in np.arange(t0 + .55, t1, .62): s.line([(x, floor + .10), (x, roof - .12)], .012, 190)
s.poly([(t0, floor), (t1, floor), (t1, floor + .10), (t0, floor + .10)], (150, 152, 154), rough=90); s.poly([(t0, roof - .09), (t1, roof - .09), (t1, roof), (t0, roof)], (190, 192, 194), rough=90)
font = ImageFont.load_default(size=int(1.15 * s.k)); x, z = s.f(6.4, 3.35)
s.d["c"].text((x, z), "ISARWEG", font=font, fill=(245, 245, 245)); s.d["p"].text((x, z), "ISARWEG", font=font, fill=0)
s.poly([(5.6, .42), (10.5, .42), (10.5, 1.12), (5.6, 1.12)], (120, 123, 126), rough=130)
s.poly([(.48, 1.72), (1.62, 1.72), (1.62, 2.62), (.86, 2.62), (.48, 2.1)], GLASS, rough=14); s.line([(.42, .8), (.42, 2.0), (.84, 2.7), (1.72, 2.7), (1.72, .8)], .014)
s.poly([(.03, .82), (.03, 1.02), (.32, 1.02), (.28, .82)], (220, 224, 230), rough=20, head=230)
for x in (4.0, 6.4, 8.8, 10.4, 14.8): s.poly([(x, 1.215), (x + .16, 1.215), (x + .16, 1.29), (x, 1.29)], (230, 120, 20), rough=30, tail=30, head=40)
s.view("front", lay["front"], H)
s.poly([(0, 0), (2.55, 0), (2.55, .62), (0, .62)], TRIM, rough=180)
s.round((.10, 1.78), (2.45, 2.72), .10, GLASS, rough=12); s.round((.36, .82), (2.19, 1.66), .06, BLACK, rough=110)
for k in range(6): s.line([(.40, .92 + k * .13), (2.15, .92 + k * .13)], .018, 140)
for q in (.08, 2.09): s.round((q, .66), (q + .38, .92), .06, (222, 226, 232), rough=20, head=235)
s.round((1.02, .52), (1.54, .63), .008, (236, 236, 232))
s.view("rear", lay["rear"], H)
s.poly([(0, 0), (2.55, 0), (2.55, 1.2), (0, 1.2)], TRIM, rough=190); s.poly([(0, 1.2), (2.55, 1.2), (2.55, 4.0), (0, 4.0)], (232, 233, 234), rough=100)
s.line([(1.275, 1.25), (1.275, 3.92)], .022); s.line([(.05, 1.25), (2.5, 1.25), (2.5, 3.92), (.05, 3.92), (.05, 1.25)], .02)
for q in (.45, .95, 1.60, 2.10): s.line([(q, 1.25), (q, 3.92)], .034, 330)
for q in (.10, 1.93): s.round((q, .86), (q + .52, 1.02), .02, (150, 8, 10), rough=25, tail=245)
s.round((1.02, .86), (1.54, .97), .008, (236, 236, 232)); s.poly([(.05, 1.06), (2.5, 1.06), (2.5, 1.14), (.05, 1.14)], (190, 20, 20), rough=60, tail=25)
s.save("truck")
