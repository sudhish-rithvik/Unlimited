"""Original traffic vehicle shapes, shared by the texture painter and the Blender mesh builder.

x runs from the nose (0) to the tail (L), z is up, and y is half-width. Curves are control points.
"""
import numpy as np


def pchip(points, x):
    p = np.array(points, float); xs, ys = p[:, 0], p[:, 1]
    h = np.diff(xs); d = np.diff(ys) / h; m = np.zeros(len(xs))
    for i in range(1, len(xs) - 1):
        if d[i - 1] * d[i] > 0:
            a, b = 2 * h[i] + h[i - 1], h[i] + 2 * h[i - 1]; m[i] = (a + b) / (a / d[i - 1] + b / d[i])
    m[0], m[-1] = d[0], d[-1]
    x = np.clip(x, xs[0], xs[-1]); i = np.clip(np.searchsorted(xs, x, "right") - 1, 0, len(h) - 1)
    t = (x - xs[i]) / h[i]; t2, t3 = t * t, t * t * t
    return (2 * t3 - 3 * t2 + 1) * ys[i] + (t3 - 2 * t2 + t) * h[i] * m[i] + (3 * t2 - 2 * t3) * ys[i + 1] + (t3 - t2) * h[i] * m[i + 1]


# top: centreline silhouette. belt: window sill. glass: x of windscreen base/top, rear glass top/base. doors: seam x. wheels: axle x.
CARS = {
    "hatch": dict(L=4.12, W=0.89, r=0.315, wheels=[0.80, 3.40], ground=0.17, nose=0.62, tail=0.30, sharp=2.7,
                  top=[(0, .66), (.12, .74), (.5, .84), (1.02, .965), (1.86, 1.40), (2.35, 1.475), (3.1, 1.455), (3.72, 1.37), (4.0, 1.02), (4.12, .82)],
                  belt=[(0, .62), (.5, .78), (1.1, .91), (2.4, .955), (3.6, 1.02), (4.12, .98)],
                  glass=(1.06, 1.80, 3.70, 4.00), side=(1.38, 3.62), doors=(1.42, 2.42, 3.28)),
    "sedan": dict(L=4.76, W=0.92, r=0.33, wheels=[0.87, 3.72], ground=0.15, nose=0.66, tail=0.42, sharp=2.7,
                  top=[(0, .62), (.12, .70), (.6, .82), (1.28, .945), (2.10, 1.36), (2.6, 1.435), (3.2, 1.40), (4.02, 1.09), (4.45, 1.045), (4.68, 1.0), (4.76, .86)],
                  belt=[(0, .58), (.6, .77), (1.3, .885), (2.6, .92), (3.8, .965), (4.76, .95)],
                  glass=(1.32, 2.08, 3.22, 4.00), side=(1.66, 3.82), doors=(1.60, 2.62, 3.46)),
    "estate": dict(L=4.78, W=0.92, r=0.33, wheels=[0.87, 3.72], ground=0.15, nose=0.66, tail=0.34, sharp=2.7,
                   top=[(0, .62), (.12, .70), (.6, .82), (1.28, .945), (2.10, 1.37), (2.6, 1.45), (3.5, 1.455), (4.22, 1.40), (4.62, 1.06), (4.78, .86)],
                   belt=[(0, .58), (.6, .77), (1.3, .885), (2.6, .92), (3.8, .955), (4.78, .97)],
                   glass=(1.32, 2.08, 4.20, 4.60), side=(1.66, 4.30), doors=(1.60, 2.62, 3.46)),
    "suv": dict(L=4.66, W=0.95, r=0.37, wheels=[0.88, 3.60], ground=0.22, nose=0.56, tail=0.30, sharp=3.0,
                top=[(0, .78), (.1, .90), (.5, 1.02), (1.22, 1.11), (1.96, 1.55), (2.5, 1.655), (3.4, 1.64), (4.12, 1.55), (4.52, 1.16), (4.66, .95)],
                belt=[(0, .74), (.5, .95), (1.2, 1.045), (2.5, 1.09), (3.8, 1.14), (4.66, 1.10)],
                glass=(1.26, 1.92, 4.10, 4.50), side=(1.56, 4.14), doors=(1.50, 2.52, 3.36)),
    "van": dict(L=5.90, W=1.0, r=0.35, wheels=[1.02, 4.68], ground=0.21, nose=0.62, tail=0.16, sharp=3.6,
                top=[(0, .86), (.1, .98), (.62, 1.22), (.92, 1.38), (1.62, 2.18), (2.05, 2.50), (3, 2.56), (5.6, 2.54), (5.84, 2.46), (5.90, 2.30)],
                belt=[(0, .80), (.6, 1.08), (1.0, 1.25), (2.2, 1.30), (5.9, 1.30)],
                glass=(.96, 1.66, 0, 0), side=(1.24, 2.34), doors=(1.18, 2.40, 3.66)),
    "bus": dict(L=12.4, W=1.27, r=0.48, wheels=[2.55, 9.1], ground=0.30, nose=0.40, tail=0.25, sharp=5.0,
                top=[(0, 2.4), (.06, 2.9), (.25, 3.18), (.7, 3.30), (6, 3.34), (12.0, 3.30), (12.3, 3.16), (12.4, 2.8)],
                belt=[(0, 1.22), (12.4, 1.30)],
                glass=(0, 0, 0, 0), side=(.35, 12.05), doors=(.42, 1.55, 6.2)),
}

# Articulated lorry: a cab and a curtain-sided semi-trailer painted on one sheet.
CAB = dict(L=2.42, W=1.25, r=0.50, wheels=[1.38], ground=0.34, nose=0.34, tail=0.10, sharp=4.6,
           top=[(0, 2.2), (.08, 2.78), (.34, 3.02), (.75, 3.34), (1.4, 3.74), (2.3, 3.82), (2.42, 3.76)], belt=[(0, 1.55), (2.42, 1.62)],
           glass=(0, 0, 0, 0), side=(.42, 1.75), doors=(.40, 1.72))
TRUCK = dict(L=16.4, W=1.275, r=0.50, wheels=[1.38, 4.35, 11.2, 12.5, 13.8], ground=0.34, top=[(0, 4.0), (16.4, 4.0)],
             trailer=(2.95, 16.4, 1.20, 3.98))


def curves(c, x):
    """Bottom, belt, top and half-width at stations x, closed smoothly at nose and tail."""
    L, W, n = c["L"], c["W"], c["sharp"]
    close = lambda d, r: (1 - np.clip(1 - d / r, 0, 1) ** n) ** (1 / n)
    a, b = close(x, c["nose"]), close(L - x, c["tail"])
    width = W * (0.30 + 0.70 * a) * (0.42 + 0.58 * b)
    width *= 1 - 0.035 * np.abs(2 * x / L - 0.95) ** 2.4
    top, belt = pchip(c["top"], x), pchip(c["belt"], x)
    belt = np.minimum(belt, top - 0.012)
    lift = 0.16 * (1 - close(x, 0.35)) + 0.20 * (1 - close(L - x, 0.4))
    return c["ground"] + lift, belt, top, width


def section(bottom, belt, top, w, sharp):
    """Half cross-section from the underside centre to the roof centre."""
    cabin = np.clip((top - belt) / 0.42, 0, 1); cabin = cabin * cabin * (3 - 2 * cabin)
    box = sharp > 3.3
    roof = w * (0.86 + ((0.93 if box else 0.735) - 0.86) * cabin); h = belt - bottom
    rail = min(0.075, (top - belt) * 0.5)
    p = [(0, bottom), (w * .80, bottom), (w * .93, bottom + .035), (w * .975, bottom + .13 * h + .03), (w * .992, bottom + .36 * h), (w, bottom + .62 * h),
         (w * .988, bottom + .86 * h), (w * .955, belt)]
    p += [(w * .955 + (roof - w * .955) * t, belt + (top - rail - belt) * t - .0) for t in (.33, .66, 1)]
    p += [(roof * .95, top - rail * .42), (roof * .80, top - rail * .14), (roof * .5, top - .012), (roof * .22, top - .002), (0, top)]
    return np.array(p)


def layout(name):
    """Pixel rectangles of the four projected views in a 2048 x 1024 sheet: (x0, y0, pixels per metre)."""
    c = TRUCK if name == "truck" else CARS[name]; L, W2 = c["L"], c["W"] * 2; H = max(p[1] for p in c["top"]) + 0.04
    s1 = min(2040 / L, 496 / H); s2 = min(516 / H, 340)
    ends = int(W2 * s2) + 8
    s3 = min((2048 - 2 * ends - 12) / L, 516 / W2)
    return dict(H=H, side=(4, 4, s1), front=(4, 504, s2), rear=(ends + 4, 504, s2), top=(2 * ends + 8, 504, s3))
