"""Blender: build the original player cars and export public/models/<name>.glb.

blender -b --factory-startup -P pipeline/assets/cars.py -- [preview folder] [names...]
Groups: body, glass, interior, steering, and empty nodes hub_FL/FR/RL/RR. The game adds wheels and brakes.
Lamps, windows and grilles are cut-outs laid onto the lofted shell, so their edges are smooth at any distance.
"""
import bpy, bmesh, math, pathlib, sys
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from mathutils.geometry import delaunay_2d_cdt
HERE = pathlib.Path(__file__).resolve().parent; sys.path.insert(0, str(HERE))
from car_shapes import SHAPES
from traffic_shapes import pchip
ROOT = HERE.parents[1]

MATERIALS = {  # colour, roughness, metal, emission
    "Paint 1": ((.35, .02, .03), .35, .5), "Trim": ((.012, .012, .013), .62, 0), "Gloss": ((.006, .006, .007), .08, 0), "Mesh": ((.02, .02, .022), .5, .4),
    "Glass": ((.02, .025, .03), .03, 0), "Gap": ((.002, .002, .002), .9, 0), "Chrome": ((.62, .63, .65), .16, 1), "Mirror": ((.7, .72, .75), .03, 1), "Lens": ((.05, .055, .06), .06, .3),
    "Headlight": ((.8, .8, .8), .2, 0, (1, .97, .9)), "Brakelight": ((.30, .004, .004), .2, 0, (1, .02, .01)), "Signallight": ((.5, .16, .01), .25, 0, (1, .35, .02)),
    "Plate": ((.78, .78, .76), .45, 0), "Blue": ((.01, .05, .35), .45, 0), "Cabin": ((.028, .028, .030), .82, 0), "Leather": ((.045, .040, .038), .55, 0), "Accent": ((.32, .30, .27), .6, 0), "Alloy": ((.35, .36, .37), .35, 1),
    "Dashboard": ((0, 0, 0), .3, 0, (1, 1, 1)), "Carpet": ((.014, .014, .015), .95, 0), "Lining": ((.20, .19, .18), .95, 0),
}


def material(name):
    m = bpy.data.materials.get(name)
    if m: return m
    m = bpy.data.materials.new(name); m.use_nodes = True; p = m.node_tree.nodes["Principled BSDF"]; c, rough, metal, *glow = MATERIALS[name]
    p.inputs["Base Color"].default_value = (*c, 1); p.inputs["Roughness"].default_value = rough; p.inputs["Metallic"].default_value = metal
    if glow: p.inputs["Emission Color"].default_value = (*glow[0], 1); p.inputs["Emission Strength"].default_value = 1
    if name == "Glass": p.inputs["Alpha"].default_value = .4; m.surface_render_method = "BLENDED"
    m.use_backface_culling = True
    return m


class Parts:
    """Triangles collected by material and joined into one object."""
    def __init__(s): s.v, s.f, s.m, s.uv = [], [], [], {}

    def add(s, verts, faces, mat, uv=None):
        b = len(s.v); s.v += [tuple(v) for v in verts]
        for f in faces: s.f.append(tuple(b + i for i in f)); s.m.append(mat)
        if uv:
            for i, q in enumerate(uv): s.uv[b + i] = q

    def build(s, name, L, pivot=(0, 0, 0), angle=32, skin=None):
        """Moves the origin to the ground below the middle of the car."""
        me = bpy.data.meshes.new(name); me.from_pydata([(v[1] - pivot[1], v[0] - L / 2 - pivot[0], v[2] - pivot[2]) for v in s.v], [], s.f)
        names = list(dict.fromkeys(s.m))
        for n in names: me.materials.append(material(n))
        me.polygons.foreach_set("material_index", [names.index(m) for m in s.m]); layer = me.uv_layers.new(name="UV0")
        for l in me.loops: layer.data[l.index].uv = s.uv.get(l.vertex_index, (0, 0))
        o = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(o); o.location = (pivot[1], pivot[0], pivot[2])
        bpy.ops.object.select_all(action="DESELECT"); o.select_set(True); bpy.context.view_layer.objects.active = o
        bpy.ops.object.shade_smooth_by_angle(angle=math.radians(angle))
        o.data = bpy.data.meshes.new_from_object(o.evaluated_get(bpy.context.evaluated_depsgraph_get())); o.modifiers.clear(); o.data.name = name
        if skin:
            # Parts on the shell shine like one smooth surface, whatever their edges are.
            normals = [tuple(q.vector) for q in o.data.corner_normals]
            for poly in o.data.polygons:
                if o.data.materials[poly.material_index].name in ("Trim", "Chrome", "Mesh", "Alloy"): continue
                for l in poly.loop_indices:
                    q = o.data.vertices[o.data.loops[l].vertex_index].co; at = Vector((q.y + L / 2, q.x, q.z)); near = skin.tree.find_nearest(at)
                    if near[3] > .0062: continue
                    n = skin.normal(at); n = Vector((n.y, n.x, n.z)); old = Vector(normals[l]); n = n if n.dot(old) > 0 else -n
                    if n.dot(old) > .55: normals[l] = tuple(n)
            o.data.normals_split_custom_set(normals)
        return o


def curves(c, x):
    L, W, n = c["L"], c["W"], c["sharp"]
    close = lambda d, r: (1 - np.clip(1 - d / r, 0, 1) ** n) ** (1 / n)
    a, b = close(x, c["nose"]), close(L - x, c["tail"])
    width = W * (.50 + .50 * a) * (.58 + .42 * b) * (1 - .03 * np.abs(2 * x / L - .95) ** 2.4)
    width = width - c["flare"] * .55
    for w in c["wheels"]: width = width + c["flare"] * np.exp(-((x - w) / .40) ** 4)
    top, belt = pchip(c["top"], x), pchip(c["belt"], x)
    lift = .13 * (1 - close(x, .30)) + .22 * (1 - close(L - x, .45))
    return c["ground"] + lift, np.minimum(belt, top - .012), top, width


STEPS = (3, 3, 2, 3, 3, 3, 3, 3, 3, 3, 3, 2, 3, 3, 3, 3)


def section(c, b, e, t, w):
    """Half cross-section, from the underside to the roof centre, as control points joined by smooth curves."""
    cabin = float(np.clip((t - e) / .36, 0, 1)); cabin = cabin * cabin * (3 - 2 * cabin)
    roof = w * (.86 + (c["roof"] - .86) * cabin); h = e - b; k = c["crease"]; rail = min(.085, (t - e) * .5)
    p = [(0, b), (w * .5, b), (w * .84, b + .004), (w * .945, b + .035), (w * .975, b + .10 * h + .02), (w * .982, b + .26 * h), (w * .985 - k, b + .46 * h), (w * .992 - k * .5, b + .64 * h), (w, b + .76 * h), (w * .992, b + .87 * h), (w * .945, e)]
    side = w * .945; mid = e + (t - rail - e) * .5
    p += [(side + (roof - side) * .47, mid), (roof, t - rail), (roof * .93, t - rail * .36), (roof * .72, t - rail * .10), (roof * .36, t - .004), (0, t)]
    p = np.array(p, float); d = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(p, axis=0).T) + 1e-6)])
    q = np.concatenate([np.linspace(d[i], d[i + 1], n, endpoint=False) for i, n in enumerate(STEPS)] + [[d[-1]]])
    return np.stack([pchip(list(zip(d, p[:, 0])), q), pchip(list(zip(d, p[:, 1])), q)], 1)


def shell(c):
    L = c["L"]; ends = np.array([0, .003, .012, .03, .055, .085, .12, .16, .20])
    x = np.unique(np.round(np.concatenate([ends, np.linspace(.24, L - .24, 128), L - ends]), 4)); rings = []
    for xi, b, e, t, w in zip(x, *curves(c, x)):
        p = section(c, b, e, t, w); rings.append(np.concatenate([p, p[-2:0:-1] * [-1, 1]]))
    n = len(rings[0]); v = [(xi, y, z) for xi, r in zip(x, rings) for y, z in r]
    f = [(i * n + j, i * n + (j + 1) % n, (i + 1) * n + (j + 1) % n, (i + 1) * n + j) for i in range(len(x) - 1) for j in range(n)]
    f += [tuple(range(n))[::-1], tuple((len(x) - 1) * n + j for j in range(n))]
    return v, f


def inside(poly, p):
    p = np.asarray(p, float); a = np.array(poly, float); b = np.roll(a, -1, 0); r = np.zeros(len(p), bool)
    for (x0, y0), (x1, y1) in zip(a, b):
        hit = (y0 > p[:, 1]) != (y1 > p[:, 1]); r ^= hit & (p[:, 0] < (x1 - x0) * (p[:, 1] - y0) / ((y1 - y0) or 1e-12) + x0)
    return r


def dense(poly, step):
    out = []
    for a, b in zip(poly, poly[1:] + poly[:1]):
        n = max(1, math.ceil(math.dist(a, b) / step)); out += [(a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n) for i in range(n)]
    return out


def rounded(poly, r, k=5):
    """Corners rounded with quadratic curves."""
    out = []; n = len(poly)
    for i in range(n):
        p, a, b = np.array(poly[i]), np.array(poly[i - 1]), np.array(poly[(i + 1) % n])
        u, w = a - p, b - p; lu, lw = np.hypot(*u), np.hypot(*w); s, e = p + u / lu * min(r, lu * .45), p + w / lw * min(r, lw * .45)
        out += [tuple((1 - t) ** 2 * s + 2 * t * (1 - t) * p + t * t * e) for t in np.linspace(0, 1, k)]
    return out


def offset(poly, d):
    """Positive d moves the outline inwards."""
    a = np.array(poly, float); area = np.sum(a[:, 0] * np.roll(a[:, 1], -1) - np.roll(a[:, 0], -1) * a[:, 1]); s = 1 if area > 0 else -1
    t = np.roll(a, -1, 0) - np.roll(a, 1, 0); t /= np.maximum(np.hypot(*t.T), 1e-9)[:, None]
    return [tuple(q) for q in a + np.stack([-t[:, 1], t[:, 0]], 1) * d * s]


def clip(p, q, tri):
    """Part of the segment pq inside a triangle with corners in anticlockwise order."""
    d = q - p; t0, t1 = 0.0, 1.0
    for a, b in zip(tri, np.roll(tri, -1, 0)):
        n = np.array([-(b[1] - a[1]), b[0] - a[0]]); u, v = float(n @ (p - a)), float(n @ d)
        if abs(v) < 1e-14:
            if u < 0: return None
        elif v > 0: t0 = max(t0, -u / v)
        else: t1 = min(t1, -u / v)
    return (p + d * t0, p + d * t1) if t1 - t0 > 1e-6 else None


AXES = {"left": [0, 2], "right": [0, 2], "front": [1, 2], "rear": [1, 2], "top": [0, 1]}


class Skin:
    """Lays flat outlines onto the shell."""
    def __init__(s, verts, faces):
        s.v, s.f = list(verts), list(faces); s.tree = BVHTree.FromPolygons([Vector(v) for v in verts], faces); s.gone = set(); s.source = {}; s.base = s
        s.centre = np.array([np.mean([verts[i] for i in f], 0) for f in faces]); s.mat = {}
        s.normals = [Vector() for _ in verts]
        for f in faces:
            a = Vector(verts[f[0]]); q = Vector()
            for i, j in zip(f[1:], f[2:]): q += (Vector(verts[i]) - a).cross(Vector(verts[j]) - a)
            if len(f) < 9:
                for i in f: s.normals[i] += q

    def normal(s, p):
        """Smooth normal of the shell nearest to p, pointing outwards."""
        q, n, i, _ = s.tree.find_nearest(p); f = s.f[i]; total = Vector(); 
        for k in f: total += s.normals[k] / max(1e-5, (Vector(s.v[k]) - q).length)
        if total.length < 1e-9: return n
        total.normalize(); return total if total.dot(n) > 0 or len(f) > 8 else -total

    def ray(s, view, a, b):
        o, d = {"left": ((a, 3, b), (0, -1, 0)), "right": ((a, -3, b), (0, 1, 0)), "front": ((-3, a, b), (1, 0, 0)), "rear": ((9, a, b), (-1, 0, 0)), "top": ((a, b, 4), (0, 0, -1))}[view]
        p, n, i, _ = s.tree.ray_cast(Vector(o), Vector(d))
        if p is None: return None
        n = s.normal(p); return p, (n if n.dot(Vector(d)) < 0 else -n)

    def at(s, view, a, b, lift, centre=None):
        """Point on the shell. Points beside it are pulled towards the middle of the outline."""
        for k in range(24):
            h = s.ray(view, a, b)
            if h and (centre is None or s.facing(view, h[1]) > (.28 if view in ("front", "rear") else .10)): return h[0] + h[1] * lift
            if centre is None: return None
            a += (centre[0] - a) * .06; b += (centre[1] - b) * .06
        raise SystemExit(f"outline misses the body in the {view} view at {a:.2f}, {b:.2f}")

    def cut(s, view, poly, base):
        """Removes the part of the shell inside the outline. Faces on the edge are clipped along it."""
        ax = AXES[view]; poly = np.array(poly, float); flat = np.array(s.v)[:, ax]; within = inside(poly, flat); lo, hi = poly.min(0), poly.max(0); a, b = poly, np.roll(poly, -1, 0); more = []
        for i in range(len(s.f)):
            f = s.f[i]
            if i in s.gone or len(f) > 4: continue
            q = flat[list(f)]
            if np.any(q.max(0) < lo) or np.any(q.min(0) > hi): continue
            h = base.ray(view, *s.centre[i][ax])
            if not h or (h[0] - Vector(s.centre[i])).length > .035: continue
            near = np.nonzero(np.all(np.maximum(a, b) > q.min(0) - 1e-6, 1) & np.all(np.minimum(a, b) < q.max(0) + 1e-6, 1))[0]
            if all(within[k] for k in f) and not len(near): s.gone.add(i); continue
            if not len(near): continue
            kept, touched = [], False
            for t in [(f[0], f[k], f[k + 1]) for k in range(1, len(f) - 1)]:
                P = flat[list(t)]; area = (P[1, 0] - P[0, 0]) * (P[2, 1] - P[0, 1]) - (P[2, 0] - P[0, 0]) * (P[1, 1] - P[0, 1])
                if abs(area) < 1e-8: kept.append(t); continue
                pts, seg = [Vector(z) for z in P], [(0, 1), (1, 2), (2, 0)]
                for k in near:
                    g = clip(a[k], b[k], P if area > 0 else P[::-1])
                    if g: seg.append((len(pts), len(pts) + 1)); pts += [Vector(g[0]), Vector(g[1])]
                if len(seg) == 3:
                    if inside(poly, [P.mean(0)])[0]: touched = True
                    else: kept.append(t)
                    continue
                touched = True; v, _, tri, *_ = delaunay_2d_cdt(pts, seg, [], 0, 1e-7); own = {}
                for g in tri:
                    if inside(poly, [np.mean([v[k] for k in g], 0)])[0]: continue
                    out = []
                    for k in g:
                        if k not in own:
                            x, y = v[k]; w1 = ((x - P[0, 0]) * (P[2, 1] - P[0, 1]) - (P[2, 0] - P[0, 0]) * (y - P[0, 1])) / area; w2 = ((P[1, 0] - P[0, 0]) * (y - P[0, 1]) - (x - P[0, 0]) * (P[1, 1] - P[0, 1])) / area; w = (1 - w1 - w2, w1, w2)
                            corner = next((t[z] for z in range(3) if w[z] > 1 - 1e-5), None)
                            if corner is None:
                                corner = len(s.v); s.v.append(tuple(sum(w[z] * s.v[t[z]][d] for z in range(3)) for d in range(3))); mix = {}
                                for z in range(3):
                                    for c, u in s.source.get(t[z], {t[z]: 1}).items(): mix[c] = mix.get(c, 0) + u * w[z]
                                s.source[corner] = mix
                            own[k] = corner
                        out.append(own[k])
                    a3 = [np.array(v[k]) for k in g]; turn = (a3[1][0] - a3[0][0]) * (a3[2][1] - a3[0][1]) - (a3[2][0] - a3[0][0]) * (a3[1][1] - a3[0][1])
                    if len(set(out)) == 3: kept.append(tuple(out) if turn * area > 0 else tuple(out)[::-1])
            if touched:
                s.gone.add(i)
                for t in kept: s.mat[len(s.f) + len(more)] = s.mat[i]; more.append(t)
        if more: s.f += more; s.centre = np.concatenate([s.centre, [np.mean([s.v[k] for k in t], 0) for t in more]])

    def fit(s, view, poly):
        """Front or rear outline that ends in a straight edge where the body turns to the side."""
        q = [tuple(p) for p in poly]; zs = np.linspace(min(p[1] for p in q), max(p[1] for p in q), 5)
        for sign in (-1, 1):
            y = max(p[0] * sign for p in q)
            if y <= .1: continue
            while y > .1 and not all((h := s.ray(view, sign * y, z)) and s.facing(view, h[1]) > .42 for z in zs): y -= .004
            out = []
            for a, b in zip(q, q[1:] + q[:1]):
                u, w = y - a[0] * sign, y - b[0] * sign
                if u >= 0: out.append(a)
                if u * w < 0: t = u / (u - w); out.append((a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t))
            q = out
        return rounded([p for i, p in enumerate(q) if math.dist(p, q[i - 1]) > .003], .012, 3)

    def facing(s, view, n):
        """How far the surface looks towards the viewer; for front and rear only its direction as seen from above counts."""
        return abs(n.x) / max(1e-6, math.hypot(n.x, n.y)) if view in ("front", "rear") else abs(n.z) if view == "top" else abs(n.y)

    def patch(s, out, view, poly, mat, lift=.003, step=.035, cut=None):
        c = np.mean(poly, 0); edge = dense(list(poly), step); lo, hi = np.min(edge, 0), np.max(edge, 0)
        g = np.stack(np.meshgrid(np.arange(lo[0], hi[0], step), np.arange(lo[1], hi[1], step)), -1).reshape(-1, 2)
        if len(g): g = g[inside(edge, g)]; e = np.array(edge); g = np.array([q for q in g if np.min(np.hypot(*(e - q).T)) > step * .45]).reshape(-1, 2)
        n = len(edge); pts = [Vector(q) for q in edge] + [Vector(q) for q in g]
        v, _, f, *_ = delaunay_2d_cdt(pts, [(i, (i + 1) % n) for i in range(n)], [], 1, 1e-6)
        world = [s.at(view, q[0], q[1], lift, c) for q in v]; out.add(world, s.turn(view, world, f), mat)
        if cut is not None: s.cut(view, offset(edge, cut), s.base)

    def turn(s, view, w, faces):
        d = Vector({"left": (0, 1, 0), "right": (0, -1, 0), "front": (-1, 0, 0), "rear": (1, 0, 0), "top": (0, 0, 1)}[view]); r = []
        for f in faces:
            n = (w[f[1]] - w[f[0]]).cross(w[f[2]] - w[f[0]])
            # The export swaps two axes, which mirrors the car, so the order is reversed here.
            r.append(tuple(f) if n.dot(d) < 0 else tuple(f)[::-1])
        return r

    def band(s, out, view, poly, width, mat, lift=.004, step=.03):
        """Strip along the inside of a closed outline."""
        a = dense(list(poly), step); b = offset(a, width); c = np.mean(a, 0); n = len(a)
        w = [s.at(view, *q, lift, c) for q in a] + [s.at(view, *q, lift, c) for q in b]
        out.add(w, s.turn(view, w, [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)]), mat)

    def line(s, out, view, pts, width=.006, mat="Gap", lift=.0016, step=.03):
        """Ribbon along an open line, such as a panel gap."""
        p = []
        for a, b in zip(pts, pts[1:]):
            n = max(1, math.ceil(math.dist(a, b) / step)); p += [(a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n) for i in range(n)]
        p.append(pts[-1]); w = [q for q in (s.at(view, *q, lift) for q in p) if q]; v = []
        for i, q in enumerate(w):
            t = w[min(i + 1, len(w) - 1)] - w[max(i - 1, 0)]; n = s.tree.find_nearest(q)[1]; u = t.cross(n)
            if u.length < 1e-9: return
            u.normalize(); v += [q + u * width / 2, q - u * width / 2]
        out.add(v, s.turn(view, v, [(2 * i, 2 * i + 1, 2 * i + 3, 2 * i + 2) for i in range(len(w) - 1)]), mat)


def solid(out, build, mat, uv=None):
    """Adds a mesh made with bmesh. `build` works in car coordinates."""
    b = bmesh.new(); build(b); bmesh.ops.recalc_face_normals(b, faces=b.faces); b.verts.index_update()
    out.add([v.co.copy() for v in b.verts], [tuple(v.index for v in f.verts)[::-1] for f in b.faces], mat); b.free()


def block(out, mat, x, y, z, bevel=.01, shape=None, seg=2):
    """Bevelled box. `shape` may move its corners."""
    def make(b):
        bmesh.ops.create_cube(b, size=1)
        for v in b.verts:
            u = v.co + Vector((.5, .5, .5)); p = Vector((x[0] + (x[1] - x[0]) * u.x, y[0] + (y[1] - y[0]) * u.y, z[0] + (z[1] - z[0]) * u.z)); v.co = Vector(shape(p, u)) if shape else p
        if bevel: bmesh.ops.bevel(b, geom=b.edges[:], offset=bevel, segments=seg, affect="EDGES", profile=.6)
    solid(out, make, mat)


def tube(out, mat, points, r, seg=8, closed=False):
    pts = [Vector(p) for p in points]; n = len(pts); v = []; ref = Vector((0, 0, 1))
    for i, p in enumerate(pts):
        a, b = (pts[(i - 1) % n], pts[(i + 1) % n]) if closed else (pts[max(0, i - 1)], pts[min(n - 1, i + 1)])
        t = (b - a).normalized(); u = t.cross(ref if abs(t.z) < .95 else Vector((1, 0, 0))).normalized(); w = t.cross(u)
        v += [p + (u * math.cos(q) + w * math.sin(q)) * r for q in np.linspace(0, 2 * math.pi, seg, endpoint=False)]
    f = [(i * seg + j, i * seg + (j + 1) % seg, ((i + 1) % n) * seg + (j + 1) % seg, ((i + 1) % n) * seg + j) for i in range(n if closed else n - 1) for j in range(seg)]
    if not closed: f += [tuple(range(seg))[::-1], tuple((n - 1) * seg + j for j in range(seg))]
    def make(b):
        q = [b.verts.new(p) for p in v]
        for k in f: b.faces.new([q[i] for i in k])
    solid(out, make, mat)


def pipe(out, x0, x1, y, z, r):
    a = np.linspace(0, 2 * math.pi, 20, endpoint=False); v, f = [], []
    for x, k in ((x0, r), (x1, r), (x1, r * .84), (x0, r * .84)): v += [Vector((x, y + math.cos(q) * k, z + math.sin(q) * k)) for q in a]
    for i in range(3): f += [(i * 20 + j, i * 20 + (j + 1) % 20, (i + 1) * 20 + (j + 1) % 20, (i + 1) * 20 + j) for j in range(20)]
    out.add(v, f, "Chrome"); out.add([Vector((x0 + .03, *(p.yz))) for p in v[60:]], [tuple(range(20))], "Gap")


def arches(c, verts, faces, mats):
    """Cuts the wheel arches out of the painted shell and lines them."""
    me = bpy.data.meshes.new("s"); me.from_pydata([tuple(v) for v in verts], [], faces); o = bpy.data.objects.new("s", me); bpy.context.scene.collection.objects.link(o)
    b = bmesh.new(); b.from_mesh(me); bmesh.ops.remove_doubles(b, verts=b.verts, dist=1e-5); bmesh.ops.recalc_face_normals(b, faces=b.faces); b.to_mesh(me); b.free()
    R, depth = c["r"] + .046, .36; cz = c["r"]
    for x in c["wheels"]:
        for q in (-1, 1):
            a = np.linspace(0, 2 * math.pi, 64, endpoint=False); y0, y1 = q * (c["W"] - depth), q * (c["W"] + .4)
            v = [(x + R * math.cos(t), y, cz + R * math.sin(t)) for y in (y0, y1) for t in a]
            cm = bpy.data.meshes.new("k"); cm.from_pydata(v, [], [(i, (i + 1) % 64, 64 + (i + 1) % 64, 64 + i) for i in range(64)] + [tuple(range(64)), tuple(range(64, 128))])
            b = bmesh.new(); b.from_mesh(cm); bmesh.ops.recalc_face_normals(b, faces=b.faces); b.to_mesh(cm); b.free(); k = bpy.data.objects.new("k", cm); bpy.context.scene.collection.objects.link(k)
            m = o.modifiers.new("a", "BOOLEAN"); m.operation = "DIFFERENCE"; m.solver = "EXACT"; m.object = k; bpy.context.view_layer.update()
            o.data = bpy.data.meshes.new_from_object(o.evaluated_get(bpy.context.evaluated_depsgraph_get())); o.modifiers.clear(); bpy.data.objects.remove(k)
    b = bmesh.new(); b.from_mesh(o.data); bmesh.ops.triangulate(b, faces=[f for f in b.faces if len(f.verts) > 4]); b.to_mesh(o.data); b.free()
    v = [tuple(p.co) for p in o.data.vertices]; f = [tuple(p.vertices) for p in o.data.polygons]; m = []
    for p in o.data.polygons:
        x, y, z = p.center; w = min(c["wheels"], key=lambda a: abs(a - x)); r = math.hypot(x - w, z - cz)
        lined = r < R - .01 or r < R + .004 and abs((p.normal.x * (x - w) + p.normal.z * (z - cz)) / max(r, .01)) > .9 and p.normal.x * (x - w) + p.normal.z * (z - cz) < 0
        m.append("Trim" if lined or z < float(curves(c, np.array([x]))[0][0]) + .034 or z < c["ground"] + .25 and abs(p.normal.z) > .8 else "Paint 1")
    bpy.data.objects.remove(o); return v, f, m


def windows(c, skin, body, glass):
    L = c["L"]; g0, g1, g2, g3 = c["glass"]
    roof = lambda x: next(float(np.max(section(c, b, e, t, w)[sum(STEPS[:12]):, 0])) for b, e, t, w in zip(*curves(c, np.array([x]))))
    def pane(view, poly, frit, r=.05):
        poly = rounded(poly, r); skin.band(body, view, poly, frit, "Gloss", .0025); skin.patch(glass, view, offset(dense(poly, .03), frit * .7), "Glass", .0012, .05); skin.cut(view, offset(dense(poly, .03), frit * .55), skin.base)
    # Windscreen and rear window, seen from above.
    for a, b, near, far in ((g0, g1, .085, .070), (g2, g3, .10, .13)):
        x = np.linspace(a, b, 7); lim = [roof(q) - near - (far - near) * i / 6 for i, q in enumerate(x)]
        pane("top", [(q, y) for q, y in zip(x, lim)] + [(q, -y) for q, y in zip(x[::-1], lim[::-1])], .042)
    # Side windows, divided by pillars.
    xs = np.linspace(*c["side"], 60); _, e, t, _ = curves(c, xs); rail = np.minimum(.066, (t - e) * .5)
    ok = [(x, lo + .018, hi - r - .022) for x, lo, hi, r in zip(xs, e, t, rail) if hi - r - .022 - lo - .018 > .035]
    for view in ("left", "right"):
        cuts = [ok[0][0]] + [p for p in (c.get("pillar"), c.get("pillar2")) if p] + [ok[-1][0]]
        for i, (a, b) in enumerate(zip(cuts, cuts[1:])):
            q = [p for p in ok if a + (.028 if i else 0) - 1e-6 <= p[0] <= b - (.028 if i < len(cuts) - 2 else 0) + 1e-6]; q = q[::3] + ([q[-1]] if (len(q) - 1) % 3 else [])
            pane(view, [(x, lo) for x, lo, _ in q] + [(x, hi) for x, _, hi in q[::-1]], .024, .035)
        for p in cuts[1:-1]:
            h = min(ok, key=lambda k: abs(k[0] - p)); skin.patch(body, view, [(p - .052, h[1] + .002), (p + .052, h[1] + .002), (p + .052, h[2] - .002), (p - .052, h[2] - .002)], "Gloss", .0020, .03)
        skin.line(body, view, [(x, lo - .008) for x, lo, _ in ok], .012, "Chrome" if c["seats"] > 2 and not c.get("scoops") else "Trim", .004)


def details(c, skin, body):
    L, W = c["L"], c["W"]; both = lambda p: (p, [(-y, z) for y, z in p])
    at = lambda x: [float(q[0]) for q in curves(c, np.array([float(x)]))]
    whole = lambda p: list(p) + [(-y, z) for y, z in p[::-1] if y > 0]
    # Front: grille with bars, intakes, lamps.
    def mesh(poly, bars, r=.03, rim="Gloss"):
        poly = skin.fit("front", rounded(poly, r)); skin.patch(body, "front", poly, "Mesh", .0015, .04, .008); skin.band(body, "front", offset(dense(poly, .03), -.010), .020, rim, .005)
        lo, hi = np.min(poly, 0), np.max(poly, 0)
        for z in np.linspace(lo[1], hi[1], bars + 2)[1:-1]:
            y = [q for q in np.linspace(lo[0], hi[0], 90) if inside(offset(dense(poly, .02), .012), [(q, z)])[0]]
            if len(y) > 4: skin.line(body, "front", [(y[0], z), (y[-1], z)], .009, "Gloss", .005, .05)
    mesh(whole(c["grille"]), 7, .05, "Chrome" if c["seats"] > 2 and not c.get("scoops") else "Trim")
    if c["lower"]: mesh(whole(c["lower"]), 3)
    for p in both(c["intake"]): mesh(p, 3)
    for p in both(c["lamp"]):
        q = skin.fit("front", rounded(p, .022)); skin.patch(body, "front", q, "Lens", .001, .03, .006); skin.band(body, "front", offset(dense(q, .02), -.004), .007, "Gap", .002)
        # Daytime strip along the upper edge, and two projectors.
        k = offset(dense(q, .02), .012); lo, hi = np.min(k, 0), np.max(k, 0); s = np.sign(np.mean(k, 0)[0])
        up = [(y, max(z for yy, z in k if abs(yy - y) < .025)) for y in np.linspace(lo[0] + .015, hi[0] - .015, 10)]
        skin.line(body, "front", up, .011, "Headlight", .004, .03)
        for t in (.36, .66):
            y = lo[0] + (hi[0] - lo[0]) * (t if s > 0 else 1 - t); zz = [z for yy, z in k if abs(yy - y) < .03]; z = (min(zz) + max(zz)) / 2 - .006; r = min(.026, (max(zz) - min(zz)) * .34)
            ring = [(y + math.cos(a) * r, z + math.sin(a) * r) for a in np.linspace(0, 2 * math.pi, 18, endpoint=False)]; skin.patch(body, "front", ring, "Headlight", .004, .03); skin.band(body, "front", offset(ring, -.006), .006, "Chrome", .0045)
    # Rear: lamps, plate recess, diffuser, exhausts.
    for p in both(c["tail_lamp"]):
        q = skin.fit("rear", rounded(p, .018)); skin.patch(body, "rear", q, "Gloss", .001, .03, .006); k = offset(dense(q, .02), .009); skin.band(body, "rear", k, .011, "Brakelight", .003)
        lo, hi = np.min(k, 0), np.max(k, 0); z = (lo[1] + hi[1]) / 2
        if hi[1] - lo[1] > .06: skin.line(body, "rear", [(lo[0] + .03, z + .004), (hi[0] - .03, z + .004)], .012, "Brakelight", .003)
    b = at(L - .10)[0]; low = b + .012
    skin.patch(body, "rear", skin.fit("rear", whole([(0, low), (W * .80, low + .01), (W * .70, low + .20), (0, low + .20)])), "Trim", .004, .05, .004)
    for y in (-.42, -.21, 0, .21, .42): block(body, "Trim", (L - .30, L - .05), (y - .006, y + .006), (low - .03, low + .12), .002)
    for y in c["pipes"]:
        for q in (-1, 1): h = skin.at("rear", q * y, low + .12, 0); pipe(body, h.x + .035, h.x - .12, q * y, low + .12, .044 if len(c["pipes"]) > 1 else .055)
    # Plates with letters.
    for view, z, s in (("front", c["grille"][0][1] - .035 if c["lower"] else .30, 1), ("rear", c["ground"] + .50, -1)):
        h = skin.at(view, 0, z, 0); x = h.x - s * .012; o = lambda dx, y, q: Vector((x - s * dx, y, z + q))
        block(body, "Plate", sorted((x, x + s * .008)), (-.26, .26), (z - .055, z + .055), .002); v = [o(.0015, y, q) for y, q in ((-s * .254, -.05), (-s * .214, -.05), (-s * .214, .05), (-s * .254, .05))]; body.add(v, skin.turn(view, v, [(0, 1, 2, 3)]), "Blue")
        t = bpy.data.curves.new("t", "FONT"); t.body = "U " + c["plate"]; t.size = .088; t.align_x = "CENTER"; t.align_y = "CENTER"; t.resolution_u = 2; k = bpy.data.objects.new("t", t); bpy.context.scene.collection.objects.link(k)
        m = bpy.data.meshes.new_from_object(k.evaluated_get(bpy.context.evaluated_depsgraph_get())); w = max(abs(p.co.x) for p in m.vertices); f = min(1, .205 / w)
        v = [o(.0018, s * (p.co.x * f + .018), p.co.y) for p in m.vertices]; body.add(v, skin.turn(view, v, [tuple(p.vertices) for p in m.polygons]), "Gap"); bpy.data.objects.remove(k)
    skin.line(body, "rear", [(-W * .80, .50 + c["ground"] * .3), (-.30, .50 + c["ground"] * .3)]); skin.line(body, "rear", [(.30, .50 + c["ground"] * .3), (W * .80, .50 + c["ground"] * .3)])
    # Panel gaps, handles, sills.
    for view in ("left", "right"):
        for i, x in enumerate(c["doors"]):
            b, e, *_ = at(x); last = i == len(c["doors"]) - 1; near = min(c["wheels"], key=lambda w: abs(w - x)); r = c["r"] + .075; z0 = b + .13; pts = [(x - (.05 if i == 0 else 0), e + .004), (x, e - .16)]
            for z in np.linspace(e - .2, z0, 10):
                d = abs(z - c["r"]); edge = near - math.sqrt(r * r - d * d) if last and d < r and near > x else None; pts.append((min(x, edge) if edge else x, float(z)))
            skin.line(body, view, pts)
        x0, x1 = c["doors"][0], c["doors"][-1]; r = c["r"] + .075; z0 = at((x0 + x1) / 2)[0] + .13; end = c["wheels"][1] - math.sqrt(max(0, r * r - (z0 - c["r"]) ** 2)); skin.line(body, view, [(x0, z0), (min(x1, end), z0)])
        a, b2 = c["wheels"][0] + c["r"] + .07, c["wheels"][1] - c["r"] - .07; xs = np.linspace(a, b2, 14); lo = [at(x)[0] for x in xs]
        skin.patch(body, view, [(x, q + .02) for x, q in zip(xs, lo)] + [(x, q + .095) for x, q in zip(xs[::-1], lo[::-1])], "Trim", .004, .08)
        for x in c["doors"][1:]:
            z = at(x)[1] - .085; s = 1 if view == "left" else -1; h = skin.at(view, x - .16, z, 0); block(body, "Paint 1", (x - .25, x - .07), sorted((h.y - s * .004, h.y + s * .020)), (z - .013, z + .013), .008)
        # Turn signal repeaters.
        x = c["wheels"][0] + c["r"] + .14; z = at(x)[1] - .13; skin.patch(body, view, [(x, z), (x + .10, z + .006), (x + .10, z + .020), (x, z + .022)], "Signallight", .003)
    y0 = lambda x: at(x)[3]
    f0, f1 = c["bonnet"]; xs = np.linspace(f0, f1, 14)
    for q in (-1, 1): skin.line(body, "top", [(x, q * (y0(x) * .80)) for x in xs])
    skin.line(body, "top", [(f0, y) for y in np.linspace(-y0(f0) * .80, y0(f0) * .80, 24)]); skin.line(body, "top", [(f1, y) for y in np.linspace(-y0(f1) * .80, y0(f1) * .80, 24)])
    if c["boot"]:
        b0, b1 = c["boot"]
        for q in (-1, 1): skin.line(body, "top", [(x, q * y0(x) * .74) for x in np.linspace(b0, b1, 8)])
        skin.line(body, "top", [(b0, y) for y in np.linspace(-y0(b0) * .74, y0(b0) * .74, 20)])
    else: skin.line(body, "rear", [(-W * .70, .60), (W * .70, .60)]); [skin.line(body, "rear", [(q * W * .70, .60), (q * W * .70, .95)]) for q in (-1, 1)]
    if c.get("scoops"):
        for q in (-1, 1): skin.patch(body, "top", rounded([(.62, q * .22), (.86, q * .24), (.86, q * .42), (.62, q * .38)], .03), "Trim", .003, .04)
    # Mirrors.
    x = c["glass"][0] + .50; _, e, _, w = at(x)
    for q in (-1, 1):
        y = lambda a, b: sorted((q * a, q * b)); m = w * .945
        block(body, "Paint 1", (x - .06, x + .075), y(m + .06, m + .245), (e + .055, e + .185), .034, lambda p, u: (p.x + (.03 if u.x < .5 and abs(p.y) > m + .15 else 0), p.y, p.z - (.012 if abs(p.y) > m + .15 and u.z > .5 else 0)), 3)
        block(body, "Trim", (x - .015, x + .035), y(m - .05, m + .10), (e + .030, e + .065), .008)
        block(body, "Mirror", (x + .070, x + .079), y(m + .082, m + .222), (e + .075, e + .165), .003)
    if c.get("rails"):
        for q in (-1, 1): tube(body, "Alloy", [(x, q * (at(x)[3] * c["roof"] - .035), at(x)[2] - (.055 if 0 < i < 11 else .085)) for i, x in enumerate(np.linspace(2.35, 4.10, 12))], .013)
    if c.get("splitter"):
        xs = np.linspace(0, .62, 9); v = [Vector((x - .045 * (1 - i / 8), q * (y0(x) + .012), z)) for z in (c["ground"] - .012, c["ground"] + .004) for q in (-1, 1) for i, x in enumerate(xs)]; n = 9; ring = list(range(n)) + list(range(2 * n - 1, n - 1, -1))
        solid(body, lambda b: (lambda p: ([b.faces.new([p[i] for i in ring]), b.faces.new([p[i + 2 * n] for i in ring])], [b.faces.new([p[a], p[k], p[k + 2 * n], p[a + 2 * n]]) for a, k in zip(ring, ring[1:] + ring[:1])]))([b.verts.new(p) for p in v]), "Trim")
    if c.get("wing"):
        tall = c["wing"] == "tall"; x, z, half = (L - .30, 1.17, .84) if tall else (L - .24, 1.19, .74); chord = .27 if tall else .20; prof = [(0, .004), (.12, .026), (.35, .036), (.7, .028), (1, .030), (1, .022), (.6, .008), (.25, -.006), (.05, -.006)]
        v = [Vector((x + a * chord, y, z + k + (a - .3) * .05 + .02 * (1 - (y / half) ** 2))) for y in np.linspace(-half, half, 13) for a, k in prof]; n = len(prof)
        solid(body, lambda b: (lambda p: ([b.faces.new([p[i * n + j], p[i * n + (j + 1) % n], p[(i + 1) * n + (j + 1) % n], p[(i + 1) * n + j]]) for i in range(12) for j in range(n)], b.faces.new(p[:n]), b.faces.new(p[-n:])))([b.verts.new(p) for p in v]), "Gloss" if tall else "Paint 1")
        for q in (-1, 1):
            block(body, "Gloss", (x - .03, x + chord + .03), sorted((q * half, q * (half + .010))), (z - .07, z + .075), .003); y = .42 if tall else .56; h = skin.ray("top", x + .06, q * y)[0].z
            block(body, "Trim", (x + .02, x + .13), (q * y - .007, q * y + .007), (h - .02, z + .03), .003, lambda p, u: (p.x + (.05 if tall and u.z > .5 else 0), p.y, p.z))
    # Wipers and aerial.
    g = c["glass"][0]
    for y in (.50, -.12): skin.line(body, "top", [(g - .005, y), (g + .05, y - .22), (g + .075, y - .48)], .014, "Trim", .012, .06)
    if c["seats"] > 2 and not c.get("rails"): x = c["glass"][2] - .16; z = at(x)[2]; block(body, "Gloss", (x, x + .13), (-.016, .016), (z - .01, z + .045), .010, lambda p, u: (p.x + (.07 if u.z > .5 and u.x < .5 else 0), p.y, p.z))


def liner(c, skin, verts, out):
    """Inside of doors, pillars and roof: the shell's faces moved inwards and turned round."""
    g0, g1, g2, g3 = c["glass"]; use = {}
    for i, f in enumerate(skin.f):
        x, y, z = skin.centre[i]; e = float(curves(c, np.array([x]))[1][0])
        if i in skin.gone or len(f) > 4 or not g0 - .06 < x < (g3 if c["boot"] else g2) - .02 or z < e - .42: continue
        use[i] = f
    ids = sorted({i for f in use.values() for i in f}); where = {k: n for n, k in enumerate(ids)}; v = []; moved = {}
    def corner(i):
        if i not in moved: p = Vector(verts[i]); n = skin.tree.find_nearest(p)[1]; m = Vector((0, p.y, p.z - .7)); moved[i] = p - (n if n.dot(m) > 0 else -n) * .022
        return moved[i]
    # Points on clipped edges move with the corners of their face, so that no cracks open.
    for i in ids: v.append(sum((corner(k) * w for k, w in skin.source.get(i, {i: 1}).items()), Vector()))
    faces = {"Cabin": [], "Lining": []}
    for i, f in use.items():
        q = [where[k] for k in f]; n = (v[q[1]] - v[q[0]]).cross(v[q[2]] - v[q[0]]); m = Vector((0, v[q[0]].y, v[q[0]].z - .7)); x, _, z = skin.centre[i]
        # Roof and pillars are lighter than the doors.
        faces["Lining" if x > g0 + .16 and z > float(curves(c, np.array([x]))[1][0]) + .003 else "Cabin"].append(tuple(q) if n.dot(m) > 0 else tuple(q)[::-1])
    for name, f in faces.items(): out.add(v, f, name)


def seat(out, x, y, floor, race, back=True):
    base = floor + .17; w = .25; lean = .20
    block(out, "Leather", (x - .27, x + .25), (y - w, y + w), (base, base + .15), .05, lambda p, u: (p.x, p.y * 1 if 0 else p.y, p.z + (.035 if u.x < .5 else -.01)), 3)
    for q in (-1, 1): block(out, "Accent" if race else "Leather", (x - .22, x + .24), sorted((y + q * (w - .06), y + q * (w + .015))), (base + .06, base + .215), .03, None, 3)
    if not back: return
    tilt = lambda p, u: (p.x + lean * u.z, y + (p.y - y) * (1 - .22 * u.z), p.z)
    block(out, "Leather", (x + .20, x + .33), (y - w, y + w), (base + .06, base + .66), .05, tilt, 3)
    for q in (-1, 1): block(out, "Accent" if race else "Leather", (x + .13, x + .32), sorted((y + q * (w - .055), y + q * (w + .01))), (base + .12, base + .58), .03, tilt, 3)
    block(out, "Leather", (x + .20 + lean, x + .30 + lean), (y - .13, y + .13), (base + .66, base + .85), .04, None, 3)
    for q in (-1, 1): block(out, "Alloy", (x + .24 + lean, x + .255 + lean), (y + q * .05 - .006, y + q * .05 + .006), (base + .60, base + .70), 0)


def cabin(c, skin, out, wheel):
    """Left-hand drive. Returns the pivot of the steering wheel."""
    g0, g1, g2, g3 = c["glass"]; W = c["W"]; floor = c["ground"] + .07; at = lambda x: [float(q[0]) for q in curves(c, np.array([float(x)]))]
    race = c["seats"] == 2; dash = g0 + .28; e = at(dash)[1]; half = W * .86; dy = .36; sx = g1 + .13
    block(out, "Carpet", (g0 + .05, g2 + .35), (-W * .88, W * .88), (floor - .03, floor), 0)
    block(out, "Carpet", (g0 - .02, g0 + .02), (-W * .85, W * .85), (floor, e - .03), 0)
    # Dashboard: a deep upper pad with a lower panel set back.
    ys = np.linspace(-half, half, 17); lid = lambda x, y: skin.ray("top", x, y * .985)[0].z - .022; v = []
    for y in ys:
        crown = .018 * (1 - (y / half) ** 2); front = min(lid(g0 + .10, y), at(g0 + .1)[2] - .02); v += [Vector(q) for q in ((g0 - .02, y, min(front, lid(g0 - .02, y))), (g0 + .10, y, front), (dash, y, max(e, front * .5 + e * .5) + crown), (dash + .17, y, e + crown), (dash + .215, y, e - .012 + crown), (dash + .222, y, e - .05), (dash + .17, y, e - .19), (g0 - .02, y, e - .19))]
    solid(out, lambda b: (lambda p: ([b.faces.new([p[i * 8 + j], p[i * 8 + (j + 1) % 8], p[(i + 1) * 8 + (j + 1) % 8], p[(i + 1) * 8 + j]]) for i in range(16) for j in range(8)], b.faces.new(p[:8]), b.faces.new(p[-8:])))([b.verts.new(q) for q in v]), "Cabin")
    block(out, "Leather", (g0 + .10, dash + .15), (-half, half), (e - .36, e - .20), .03, None, 2)
    block(out, "Alloy", (dash + .19, dash + .216), (-half + .03, half - .03), (e - .125, e - .112), .003)
    for y in (dy - .17, dy + .17, -.62, -.42, .035, -.115): block(out, "Gloss", (dash + .19, dash + .224), (y - .045, y + .045), (e - .105, e - .062), .006)
    # Instruments in front of the driver.
    px = dash + .20; block(out, "Cabin", (px - .10, px + .030), (dy - .20, dy + .20), (e + .090, e + .110), .009, lambda p, u: (p.x, p.y, p.z - (.02 if u.x < .5 else 0)), 2)
    block(out, "Gloss", (px - .06, px - .016), (dy - .19, dy + .19), (e - .03, e + .094), .006)
    q = [Vector((px + .006, dy + .165, e + .002)), Vector((px + .006, dy - .165, e + .002)), Vector((px - .012, dy - .165, e + .082)), Vector((px - .012, dy + .165, e + .082))]
    out.add(q, [(0, 1, 2, 3)], "Dashboard", [(0, 0), (1, 0), (1, 1), (0, 1)])
    block(out, "Gloss", (dash + .20, dash + .222), (-.16, .10), (e - .03, e + .095), .006)
    # Console, lever, pedals.
    block(out, "Cabin", (dash + .06, g2 - .35 if not race else sx + .35), (-.115, .115), (floor, floor + .24), .03, lambda p, u: (p.x, p.y, p.z + (.10 if u.x < .5 and u.z > .5 else 0)), 2)
    block(out, "Gloss", (dash + .24, sx + .20), (-.09, .09), (floor + .245, floor + .262), .006)
    tube(out, "Alloy", [(sx - .12, 0, floor + .25), (sx - .13, 0, floor + .34)], .010); block(out, "Leather", (sx - .16, sx - .10), (-.022, .022), (floor + .33, floor + .40), .014, None, 3)
    for y, h in ((dy - .10, .15), (dy + .02, .12)): block(out, "Alloy", (g0 + .18, g0 + .195), (y - .03, y + .03), (floor + .05, floor + .05 + h), .004)
    # Door cards.
    for s in (-1, 1): block(out, "Leather", (dash + .15, sx + .55), sorted((s * W * .80, s * W * .87)), (e - .30, e - .22), .02, None, 2); block(out, "Alloy", (dash + .28, dash + .42), sorted((s * W * .80, s * W * .815)), (e - .12, e - .10), .004)
    for y in (dy, -dy): seat(out, sx, y, floor, race)
    if c["seats"] > 2:
        x = sx + .86 if c["seats"] == 5 else sx + .68; deep = min(at(x + .3)[2] - floor - .30, .62)
        for y in (.33, -.33): seat(out, x, y, floor + .02, False, False); block(out, "Leather", (x + .18, x + .30), (y - .30, y + .30), (floor + .25, floor + .22 + deep), .05, lambda p, u: (p.x + .20 * u.z, p.y, p.z), 3)
        z = at(g2 + .30)[1] - .01; block(out, "Carpet", (x + .40, g3 + .05), (-W * .78, W * .78), (z - .05, z - .02), .01)
    if c.get("cage"):
        x = sx + .52; e2 = at(x)[1]; top = at(x)[2] - .055; r = at(x)[3] * c["roof"] - .055
        tube(out, "Accent", [(x, W * .80, floor), (x, W * .80, e2 - .02), (x + .01, r, top - .055), (x + .01, r - .06, top), (x + .01, 0, top + .008), (x + .01, -r + .06, top), (x + .01, -r, top - .055), (x, -W * .80, e2 - .02), (x, -W * .80, floor)], .021)
        for s in (-1, 1): tube(out, "Accent", [(x, s * (r - .05), top - .02), (x + .72, s * .58, floor + .38)], .019)
        tube(out, "Accent", [(x, W * .78, floor + .1), (x, -r, top - .06)], .019); tube(out, "Accent", [(x, -W * .80, e2 - .12), (x, W * .80, e2 - .12)], .019)
    # Rear mirror.
    x = g1 + .02; block(out, "Trim", (x, x + .025), (-.12, .12), (at(x)[2] - .13, at(x)[2] - .07), .010, None, 2)
    # Steering wheel, tilted towards the driver.
    p = Vector((px + .235, dy, e - .010)); n = Vector((.93, 0, .36)); u = Vector((0, 1, 0)); w = n.cross(u); at2 = lambda a, b, d=0: p + u * a + w * b + n * d; R = .178
    tube(wheel, "Leather", [at2(math.cos(a) * R, max(-.150, math.sin(a) * R)) for a in np.linspace(0, 2 * math.pi, 40, endpoint=False)], .0155, 10, True)
    for a in (0, math.pi, -math.pi / 2): tube(wheel, "Alloy", [at2(math.cos(a) * .04, math.sin(a) * .04, -.02), at2(math.cos(a) * .15, math.sin(a) * .14, -.004)], .011, 6)
    tube(wheel, "Cabin", [at2(0, 0, -.055), at2(0, 0, -.004), at2(0, 0, .002)], .058, 20); tube(wheel, "Trim", [at2(0, 0, -.20), at2(0, 0, -.05)], .024, 10); tube(wheel, "Accent", [at2(math.cos(a) * R, math.sin(a) * R) for a in np.linspace(math.pi / 2 - .05, math.pi / 2 + .05, 5)], .0160, 10)
    return p


def make(name):
    bpy.ops.wm.read_factory_settings(use_empty=True); c = SHAPES[name]; L = c["L"]
    v, f = shell(c); base = Skin(v, f); av, af, am = arches(c, v, f, None)
    skin = Skin(av, af); skin.mat = dict(enumerate(am)); skin.base = base
    # Outlines lie on the shell without wheel arches.
    skin.ray, skin.normal, skin.tree = base.ray, base.normal, base.tree
    body, glass, inner, wheel = Parts(), Parts(), Parts(), Parts()
    windows(c, skin, body, glass); details(c, skin, body); liner(c, skin, skin.v, inner)
    af, av = skin.f, skin.v; keep = [i for i in range(len(af)) if i not in skin.gone]; used = sorted({k for i in keep for k in af[i]}); where = {k: n for n, k in enumerate(used)}
    shellp = Parts()
    for m in ("Paint 1", "Trim"): shellp.add([av[k] for k in used], [tuple(where[k] for k in af[i])[::-1] for i in keep if skin.mat[i] == m], m)
    b = len(body.v); body.v = shellp.v + [tuple(q) for q in body.v]; body.f = shellp.f + [tuple(i + len(shellp.v) for i in q) for q in body.f]; body.m = shellp.m + body.m
    pivot = cabin(c, base, inner, wheel)
    objs = [body.build("body", L, skin=base), glass.build("glass", L, skin=base), inner.build("interior", L), wheel.build("steering", L, pivot)]
    for k, x, s in (("FL", 0, 1), ("FR", 0, -1), ("RL", 1, 1), ("RR", 1, -1)):
        e = bpy.data.objects.new("hub_" + k, None); bpy.context.scene.collection.objects.link(e); e.location = (s * (c["W"] - .155), c["wheels"][x] - L / 2, c["r"]); objs.append(e)
    for o in objs[:4]:
        b = bmesh.new(); b.from_mesh(o.data); loose = [q for q in b.verts if not q.link_faces]; bmesh.ops.delete(b, geom=loose, context="VERTS"); b.to_mesh(o.data); b.free()
    out = ROOT / f"public/models/{name}.glb"
    bpy.ops.export_scene.gltf(filepath=str(out), export_format="GLB", export_yup=True, export_apply=True, export_tangents=False)
    print("CAR", name, {o.name: sum(len(p.vertices) - 2 for p in o.data.polygons) for o in objs[:4]}, out.stat().st_size, "pivot", tuple(round(q, 3) for q in pivot))
    return c


def preview(name, c, folder):
    scene = bpy.context.scene; L = c["L"]
    before = set(scene.objects); bpy.ops.import_scene.gltf(filepath=str(ROOT / "public/models/concept.glb")); new = [o for o in scene.objects if o not in before]; src = {o.name.split(".")[0]: o for o in new}
    for k in ("FL", "FR", "RL", "RR"):
        for part in ("wheel_", "caliper_"): o = src[part + k]; o.parent = None; o.location = scene.objects["hub_" + k].location; q = c["r"] / .384; o.scale = (.95, q, q)
    for o in new:
        if not o.name.startswith(("wheel_", "caliper_")): bpy.data.objects.remove(o)
    bpy.ops.mesh.primitive_plane_add(size=300); g = bpy.data.materials.new("g"); g.use_nodes = True; g.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (.12, .12, .12, 1); bpy.context.object.data.materials.append(g)
    wld = bpy.data.worlds.new("w"); scene.world = wld; wld.use_nodes = True; e = wld.node_tree.nodes.new("ShaderNodeTexEnvironment"); e.image = bpy.data.images.load(str(ROOT / "public/textures/sky_day.hdr")); wld.node_tree.links.new(e.outputs[0], wld.node_tree.nodes["Background"].inputs[0]); wld.node_tree.nodes["Background"].inputs[1].default_value = .8
    sun = bpy.data.objects.new("s", bpy.data.lights.new("s", "SUN")); sun.data.energy = 3; sun.rotation_euler = (.7, .4, .5); scene.collection.objects.link(sun)
    cam = bpy.data.objects.new("c", bpy.data.cameras.new("c")); scene.collection.objects.link(cam); scene.camera = cam
    scene.render.engine = "BLENDER_EEVEE"; scene.eevee.taa_render_samples = 24; scene.render.resolution_x = 900; scene.render.resolution_y = 520; scene.view_settings.view_transform = "AgX"
    sx = c["glass"][1] + .13 - L / 2
    for i, (loc, aim, lens) in enumerate([((3.1, -4.9, 1.35), (0, -.15, .60), 42), ((-3.2, 4.9, 1.5), (0, .15, .62), 42), ((7.5, 0, .9), (0, 0, .66), 50), ((.36, sx + .28, c["glass"] and float(pchip(c["top"], np.array([c["glass"][1] + .4]))[0]) - .20), (.30, sx - 1.2, .84), 20)]):
        cam.location = loc; cam.data.lens = lens; cam.data.clip_start = .03; cam.rotation_euler = (Vector(aim) - Vector(loc)).to_track_quat("-Z", "Y").to_euler(); scene.render.filepath = f"{folder}/{name}_{i}.png"; bpy.ops.render.render(write_still=True)


args = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
folder = args.pop(0) if args and "/" in args[0] else None
for name in args or SHAPES:
    c = make(name)
    if folder: preview(name, c, folder)
