"""Blender: grow the forest trees, export near meshes and bake far billboards.

blender -b --factory-startup -P pipeline/assets/trees.py
Writes public/models/trees.glb (<species>_leaf, <species>_wood) and public/textures/billboards.webp
(4 columns x 2 rows, two side views per species). Tree data below sets the metres each billboard covers.
"""
import bpy, json, math, pathlib
import numpy as np
from mathutils import Vector
ROOT = pathlib.Path(__file__).resolve().parents[2]
rng = np.random.default_rng(11)
bpy.ops.wm.read_factory_settings(use_empty=True); scene = bpy.context.scene
CELL = {"beech": (0, .5), "oak": (.5, .5), "spruce": (0, 0), "pine": (.5, 0)}


class Tree:
    def __init__(s): s.wv, s.wf, s.wu, s.lv, s.lf, s.lu, s.ln, s.lc = [], [], [], [], [], [], [], []

    def limb(s, pts, radii, sides):
        pts = np.array(pts, float); b = len(s.wv); length = 0
        for i, (p, r) in enumerate(zip(pts, radii)):
            d = pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]; d /= np.linalg.norm(d); a = np.cross(d, [0, 1, .1]); a /= np.linalg.norm(a); c = np.cross(d, a)
            if i: length += np.linalg.norm(p - pts[i - 1])
            for k in range(sides + 1):
                q = 2 * np.pi * k / sides; s.wv.append(p + r * (math.cos(q) * a + math.sin(q) * c)); s.wu.append((k / sides * max(1, round(radii[0] * 6)), length / 2))
        n = sides + 1
        for i in range(len(pts) - 1):
            for k in range(sides): s.wf.append((b + i * n + k, b + i * n + k + 1, b + (i + 1) * n + k + 1, b + (i + 1) * n + k))

    def card(s, corners, cell, centre, shade):
        b = len(s.lv); u, v = CELL[cell]; m = .012
        for c, (a, d) in zip(corners, ((0, 0), (1, 0), (1, 1), (0, 1))):
            s.lv.append(c); s.lu.append((u + m + (.5 - 2 * m) * a, v + m + (.5 - 2 * m) * d))
            n = np.array(c) - centre; n[2] = n[2] * .8 + .35 * np.linalg.norm(n); s.ln.append(n / max(1e-6, np.linalg.norm(n))); s.lc.append(shade)
        s.lf.append((b, b + 1, b + 2, b + 3))


def direction(az, up): return np.array([math.cos(az) * math.cos(up), math.sin(az) * math.cos(up), math.sin(up)])


def broadleaf(cell, height, crown, cards, base):
    """Trunk, two orders of limbs, and leaf clusters filling the crown shell."""
    t = Tree(); bend = rng.normal(0, .25, 2); top = height * .78
    path = [np.array([bend[0] * (z / top) ** 2, bend[1] * (z / top) ** 2, z]) for z in np.linspace(0, top, 7)]
    r0 = height * .0125; t.limb(path, [r0 * 1.35, r0, r0 * .9, r0 * .75, r0 * .55, r0 * .35, r0 * .12], 8)
    middle = np.array([bend[0] * .6, bend[1] * .6, base + (height - base) * .52]); radii = np.array([crown, crown, (height - base) * .52]); tips = []
    lobes = [(middle + radii * direction(rng.random() * 6.28, rng.uniform(-.75, 1.3)) * rng.uniform(.38, .66), rng.uniform(.42, .62)) for _ in range(15)]
    for c, _ in lobes:
        z = np.clip(c[2] - rng.uniform(1.5, 3.5), base * .8, top * .9); start = np.array([np.interp(z, [p[2] for p in path], [p[i] for p in path]) for i in range(2)] + [z])
        mid = (start + c) / 2 + np.array([0, 0, -.35]); t.limb([start, mid, c], [r0 * .38, r0 * .24, r0 * .07], 5)
        for _ in range(3): e = c + rng.normal(0, .8, 3); t.limb([mid, (mid + e) / 2 + [0, 0, .2], e], [r0 * .15, r0 * .1, r0 * .03], 3)
    for i in range(cards):
        c, q = lobes[i % len(lobes)]; v = rng.normal(0, 1, 3); v /= np.linalg.norm(v); depth = rng.random() ** .45
        p = c + v * radii * q * depth
        far = np.linalg.norm((p - middle) / radii)
        if far > .98: p = middle + (p - middle) * (.98 / far) * rng.uniform(.86, 1)
        if p[2] < base * .75: p[2] = base * .75 + rng.random()
        size = rng.uniform(.55, 1.05) * height * .056; n = v + rng.normal(0, .5, 3); n /= np.linalg.norm(n); a = np.cross(n, rng.normal(0, 1, 3)); a /= np.linalg.norm(a); d = np.cross(n, a)
        low = (p[2] - base) / (height - base); out = np.linalg.norm((p - middle) / radii)
        t.card([p - a * size - d * size, p + a * size - d * size, p + a * size + d * size, p - a * size + d * size], cell, middle - [0, 0, height * .1], np.clip(.42 + .34 * low + .30 * min(1, out), .3, 1.05) * rng.uniform(.68, 1.12))
    return t


def spruce(height, spread, start):
    t = Tree(); r0 = height * .0135; t.limb([(0, 0, z) for z in (0, height * .3, height * .7, height)], [r0 * 1.2, r0 * .85, r0 * .4, .01], 7)
    z, az = start, 0.0
    while z < height - .35:
        k = (height - z) / (height - start); reach = spread * (k ** .82) * rng.uniform(.85, 1.1) + .25; count = 5 if k > .25 else 4
        for _ in range(count):
            az += 2 * np.pi / count + rng.uniform(-.25, .25); droop = -.34 * k + .32 * (1 - k); d = direction(az, droop); side = np.array([-math.sin(az), math.cos(az), 0]); w = reach * .46 + .12
            base = np.array([0, 0, z + rng.uniform(-.2, .2)]); mid, tip = base + d * reach * .55 + [0, 0, .06 * reach], base + d * reach - [0, 0, .05 * reach]
            for tilt in (.35, -.5):
                q = side * math.cos(tilt) + np.array([0, 0, 1]) * math.sin(tilt)
                t.card([tip - q * w, base - q * w, base + q * w, tip + q * w], "spruce", np.array([0, 0, z - reach * .4]), np.clip(.50 + .45 * (1 - k), .4, 1) * rng.uniform(.66, 1.12))
        az += .6; z += (.26 + .34 * k) * height / 22
    return t


def pine(height):
    t = Tree(); r0 = height * .013; x = rng.normal(0, .5, 2); path = [(x[0] * q * q, x[1] * q * q, q * height * .94) for q in np.linspace(0, 1, 6)]; t.limb(path, [r0 * 1.2, r0, r0 * .85, r0 * .65, r0 * .4, .02], 7)
    for i in range(36):
        z = height * rng.uniform(.4, .97); az = i * 2.4; k = (z / height - .38) / .62; reach = height * .165 * math.sin(math.pi * np.clip(.25 + k * .72, 0, 1)) + .4; q = z / height / .94
        o = np.array([x[0] * q * q, x[1] * q * q, z]); e = o + direction(az, .28) * reach; t.limb([o, (o + e) / 2 - [0, 0, .1], e], [r0 * .28, r0 * .18, r0 * .05], 4)
        for _ in range(7):
            p = e + rng.normal(0, 1, 3) * [reach * .33, reach * .33, .38]; s = rng.uniform(.7, 1.15) * height * .058; n = np.array([rng.normal(0, .6), rng.normal(0, .6), 1]); n /= np.linalg.norm(n); a = np.cross(n, rng.normal(0, 1, 3)); a /= np.linalg.norm(a); d = np.cross(n, a)
            t.card([p - a * s - d * s, p + a * s - d * s, p + a * s + d * s, p - a * s + d * s], "pine", np.array([0, 0, height * .68]), rng.uniform(.6, 1.0))
    return t


SPECIES = {"beech": (broadleaf("beech", 21, 6.6, 760, 2.6), 21), "oak": (broadleaf("oak", 17, 7.0, 720, 2.4), 17), "spruce": (spruce(24, 4.3, 1.5), 24), "pine": (pine(20), 20)}
foliage = bpy.data.images.load(str(ROOT / "public/textures/foliage.webp")); bark = bpy.data.images.load(str(ROOT / "public/textures/bark_c.jpg"))


def unlit(name, image, alpha):
    m = bpy.data.materials.new(name); m.use_nodes = True; nt = m.node_tree; nt.nodes.clear(); out = nt.nodes.new("ShaderNodeOutputMaterial"); tex = nt.nodes.new("ShaderNodeTexImage"); tex.image = image
    col = nt.nodes.new("ShaderNodeVertexColor"); col.layer_name = "Color"; mix = nt.nodes.new("ShaderNodeMixRGB"); mix.blend_type = "MULTIPLY"; mix.inputs[0].default_value = 1; em = nt.nodes.new("ShaderNodeEmission")
    nt.links.new(tex.outputs[0], mix.inputs[1]); nt.links.new(col.outputs[0], mix.inputs[2]); nt.links.new(mix.outputs[0], em.inputs[0])
    if alpha:
        cut = nt.nodes.new("ShaderNodeMath"); cut.operation = "GREATER_THAN"; cut.inputs[1].default_value = .45; tr = nt.nodes.new("ShaderNodeBsdfTransparent"); sh = nt.nodes.new("ShaderNodeMixShader")
        nt.links.new(tex.outputs[1], cut.inputs[0]); nt.links.new(cut.outputs[0], sh.inputs[0]); nt.links.new(tr.outputs[0], sh.inputs[1]); nt.links.new(em.outputs[0], sh.inputs[2]); nt.links.new(sh.outputs[0], out.inputs[0])
    else: nt.links.new(em.outputs[0], out.inputs[0])
    return m


mats = {"leaf": unlit("leaf", foliage, True), "wood": unlit("wood", bark, False)}
trees = {}
for name, (t, height) in SPECIES.items():
    for part, v, f, u in (("leaf", t.lv, t.lf, t.lu), ("wood", t.wv, t.wf, t.wu)):
        m = bpy.data.meshes.new(f"{name}_{part}"); m.from_pydata([tuple(map(float, p)) for p in v], [], f); m.update(); uv = m.uv_layers.new(name="UV0"); c = m.color_attributes.new("Color", "FLOAT_COLOR", "POINT")
        for l in m.loops: uv.data[l.index].uv = u[l.vertex_index]
        for i in range(len(v)): s = t.lc[i] if part == "leaf" else .55; c.data[i].color = (s, s, s, 1)
        for p in m.polygons: p.use_smooth = True
        if part == "leaf": m.normals_split_custom_set_from_vertices([tuple(map(float, n)) for n in t.ln])
        o = bpy.data.objects.new(f"{name}_{part}", m); scene.collection.objects.link(o); trees[f"{name}_{part}"] = o; print("TREE", o.name, len(f) * 2)
bpy.ops.export_scene.gltf(filepath=str(ROOT / "public/models/trees.glb"), export_format="GLB", export_materials="NONE", export_vertex_color="ACTIVE", export_all_vertex_colors=True, export_yup=True)

scene.render.engine = "BLENDER_EEVEE"; scene.eevee.taa_render_samples = 32; scene.render.film_transparent = True; scene.view_settings.view_transform = "Standard"; scene.render.resolution_x = scene.render.resolution_y = 512
scene.render.image_settings.file_format = "PNG"; scene.render.image_settings.color_mode = "RGBA"
cam = bpy.data.objects.new("c", bpy.data.cameras.new("c")); cam.data.type = "ORTHO"; cam.data.clip_end = 200; scene.collection.objects.link(cam); scene.camera = cam
for o in trees.values(): o.data.materials.append(mats[o.name.split("_")[1]])
sheet = np.zeros((1024, 2048, 4), np.float32); info = {}
for i, (name, (_, height)) in enumerate(SPECIES.items()):
    size = height * 1.04; info[name] = round(size, 2)
    for o in trees.values(): o.hide_render = not o.name.startswith(name)
    for j in range(2):
        a = j * math.pi / 2; cam.data.ortho_scale = size; cam.location = (60 * math.sin(a), -60 * math.cos(a), size / 2 - .15); cam.rotation_euler = (math.pi / 2, 0, a)
        path = ROOT / f"pipeline/cache/assets/bb_{name}_{j}.png"; scene.render.filepath = str(path); bpy.ops.render.render(write_still=True)
        im = bpy.data.images.load(str(path)); px = np.array(im.pixels[:], np.float32).reshape(512, 512, 4); sheet[(1 - j) * 512:(2 - j) * 512, i * 512:(i + 1) * 512] = px
np.save(ROOT / "pipeline/cache/assets/billboards.npy", sheet); print("BILLBOARD", json.dumps(info))
