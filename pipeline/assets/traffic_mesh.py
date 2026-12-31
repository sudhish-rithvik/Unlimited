"""Blender: loft the traffic vehicles, cut wheel arches and export public/models/traffic.glb.

blender -b --factory-startup -P pipeline/assets/traffic_mesh.py [-- preview.png]
Meshes: <type>_0 (near), <type>_1 (far), wheel_car_0/1, wheel_truck_0/1. Origin on the ground at the middle of
the car, nose towards glTF +Z.
"""
import bpy, bmesh, math, pathlib, sys
import numpy as np
from mathutils import Vector
HERE = pathlib.Path(__file__).resolve().parent; sys.path.insert(0, str(HERE))
from traffic_shapes import CAB, CARS, TRUCK, curves, layout, section
ROOT = HERE.parents[1]
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene


def obj(name, verts, faces):
    m = bpy.data.meshes.new(name); m.from_pydata([tuple(v) for v in verts], [], faces); m.update()
    o = bpy.data.objects.new(name, m); scene.collection.objects.link(o); return o


def loft(name, c, stations, dense):
    """Closed shell in (y, x, z) metres with x from the nose."""
    L = c["L"]; u = np.linspace(0, 1, stations)
    x = L * (0.72 * u + 0.28 * (0.5 - 0.5 * np.cos(np.pi * u))) if stations > 30 else L * (0.5 * u + 0.5 * (0.5 - 0.5 * np.cos(np.pi * u)))
    ends = np.array([0.004, 0.02, 0.06, 0.13]); x = np.unique(np.concatenate([[0], ends, x[(x > .2) & (x < L - .2)], L - ends, [L]]))
    if c["glass"][0]: x = np.unique(np.concatenate([x, [g for g in c["glass"] if g]]))
    B, E, T, W = curves(c, x); rings = []
    for b, e, t, w in zip(B, E, T, W):
        p = section(b, e, t, w, c["sharp"])
        if not dense: p = p[[0, 1, 3, 5, 7, 10, 12, 15]]
        rings.append(np.concatenate([p, p[-2:0:-1] * [-1, 1]]))
    n = len(rings[0]); verts = [(y, xi, z) for xi, r in zip(x, rings) for y, z in r]
    faces = [(i * n + j, i * n + (j + 1) % n, (i + 1) * n + (j + 1) % n, (i + 1) * n + j) for i in range(len(x) - 1) for j in range(n)]
    faces += [tuple(range(n))[::-1], tuple((len(x) - 1) * n + j for j in range(n))]
    o = obj(name, verts, faces); fix(o); return o


def fix(o):
    b = bmesh.new(); b.from_mesh(o.data); bmesh.ops.remove_doubles(b, verts=b.verts, dist=1e-4); bmesh.ops.recalc_face_normals(b, faces=b.faces); b.to_mesh(o.data); b.free()


def cylinder(x, r, y0, y1, seg=28):
    a = np.linspace(0, 2 * np.pi, seg, endpoint=False)
    v = [(y, x + r * np.cos(q), r - .085 + r * np.sin(q)) for y in (y0, y1) for q in a]
    o = obj("cut", v, [(i, (i + 1) % seg, seg + (i + 1) % seg, seg + i) for i in range(seg)] + [tuple(range(seg))[::-1], tuple(range(seg, 2 * seg))]); fix(o); return o


def box(name, y0, y1, x0, x1, z0, z1, bevel=0.0):
    v = [(y, x, z) for y in (y0, y1) for x in (x0, x1) for z in (z0, z1)]
    o = obj(name, v, [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)]); fix(o)
    if bevel:
        m = o.modifiers.new("b", "BEVEL"); m.width = bevel; m.segments = 3; m.harden_normals = False; bake(o)
    return o


def bake(o):
    m = bpy.data.meshes.new_from_object(o.evaluated_get(bpy.context.evaluated_depsgraph_get())); o.modifiers.clear(); o.data = m


def arches(o, c, wheels, r):
    for x in wheels:
        for q in (-1, 1):
            cut = cylinder(x, r + .085, *sorted((q * (c["W"] - .30), q * (c["W"] + .3))))
            m = o.modifiers.new("a", "BOOLEAN"); m.operation = "DIFFERENCE"; m.solver = "EXACT"; m.object = cut; bpy.context.view_layer.update(); bake(o); bpy.data.objects.remove(cut)


def join(name, parts):
    bpy.ops.object.select_all(action="DESELECT")
    for p in parts: p.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    if len(parts) > 1: bpy.ops.object.join()
    o = bpy.context.view_layer.objects.active; o.name = name; return o


def finish(o, name, L, W, angle=38):
    lay = layout(name); H = lay["H"]; m = o.data
    for a in list(m.uv_layers): m.uv_layers.remove(a)
    uv = m.uv_layers.new(name="UV0"); sharp = name in ("truck",)
    for f in m.polygons:
        ny, nx, nz = f.normal; f.use_smooth = True
        cx = f.center[1]
        nose = 1.2 if name not in ("truck", "bus") else .5
        if nz > .80 or (nz > .55 and abs(nx) < .25 and abs(ny) < .7): view = "top"
        elif nx < -.62 and cx < L * .45 or nx < -.5 and cx < nose * .15: view = "front"
        elif nx > .55 and cx > L * .55: view = "rear"
        elif nz > abs(ny) and nx < -.3 and cx < L * .5: view = "front"
        elif nz > abs(ny) and nx > .25 and cx > L * .5: view = "rear"
        elif nz > abs(ny): view = "top"
        else: view = "side"
        x0, y0, k = lay[view]
        # Both sides share one picture. On the lorry's right side the trailer is turned round, so that its lettering reads forwards.
        flip = name == "truck" and view == "side" and ny < 0 and all(m.vertices[v].co[1] > TRUCK["trailer"][0] - .01 and m.vertices[v].co[2] > TRUCK["trailer"][2] - .01 for v in f.vertices)
        for li in f.loop_indices:
            y, x, z = m.vertices[m.loops[li].vertex_index].co
            if flip: x = TRUCK["trailer"][0] + TRUCK["trailer"][1] - x
            if view == "side": p = (x0 + x * k, y0 + (H - z) * k)
            elif view == "front": p = (x0 + (W + y) * k, y0 + (H - z) * k)
            elif view == "rear": p = (x0 + (W - y) * k, y0 + (H - z) * k)
            else: p = (x0 + x * k, y0 + (W + y) * k)
            uv.data[li].uv = (p[0] / 2048, 1 - p[1] / 1024)
    for v in m.vertices: v.co = Vector((v.co[0], v.co[1] - L / 2, v.co[2]))
    bpy.context.view_layer.objects.active = o; bpy.ops.object.select_all(action="DESELECT"); o.select_set(True)
    bpy.ops.object.shade_smooth_by_angle(angle=math.radians(angle)); bake(o)
    tri = o.modifiers.new("t", "TRIANGULATE"); tri.keep_custom_normals = True if hasattr(tri, "keep_custom_normals") else None; bake(o)
    print("MESH", o.name, len(o.data.polygons)); return o


def mirrors(c, dense):
    x = (c["glass"][0] or .3) + (.42 if c["L"] < 5 else .30); _, e, _, _ = curves(c, np.array([x])); z = float(e[0]); out = []
    for q in (-1, 1):
        tall = .30 if c["L"] > 5 else .13
        y = q * c["W"]
        out.append(box("mirror", *sorted((y + q * .02, y + q * .22)), x, x + .10, z + .03, z + .03 + tall, .03 if dense else 0))
        if dense: out.append(box("arm", *sorted((y - q * .10, y + q * .05)), x + .03, x + .07, z + .03, z + .06))
    return out


made = []
for name, c in CARS.items():
    for lod, stations in ((0, 46), (1, 14)):
        o = loft(name, c, stations, lod == 0)
        if lod == 0: arches(o, c, c["wheels"], c["r"])
        parts = [o] + (mirrors(c, lod == 0) if name != "bus" else [])
        made.append(finish(join(f"{name}_{lod}", parts), name, c["L"], c["W"]))
t0, t1, floor, roof = TRUCK["trailer"]
for lod in (0, 1):
    cab = loft("cab", CAB, 26 if lod == 0 else 8, lod == 0)
    if lod == 0: arches(cab, CAB, CAB["wheels"], CAB["r"])
    parts = [cab, box("trailer", -1.275, 1.275, t0, t1, floor, roof, .05 if lod == 0 else 0), box("chassis", -.55, .55, 2.0, 15.9, .72, 1.18, .02 if lod == 0 else 0), box("skirt", -1.2, 1.2, 5.6, 10.4, .42, 1.12, .035 if lod == 0 else 0), box("bumper", -1.2, 1.2, 16.0, 16.3, .52, .74, .03 if lod == 0 else 0)]
    if lod == 0:
        for x in (1.38, 4.35, 11.2, 12.5, 13.8): parts.append(box("axle", -.95, .95, x - .06, x + .06, .44, .56))
        for q in (-1, 1): parts.append(box("mirror", *sorted((q * 1.27, q * 1.52)), .36, .48, 1.95, 2.65, .04))
    made.append(finish(join(f"truck_{lod}", parts), "truck", TRUCK["L"], TRUCK["W"]))


def wheel(name, r, width, seg, dense):
    """Tyre and rim with colour in vertex colours. Axis along x (glTF x)."""
    prof = [(-.47, .62), (-.5, .74), (-.5, .90), (-.47, .955), (-.40, .99), (-.28, 1), (.28, 1), (.40, .99), (.47, .955), (.5, .90), (.5, .74), (.47, .66), (.40, .63), (.30, .60)] if dense else [(-.5, .62), (-.5, .92), (-.42, 1), (.42, 1), (.5, .92), (.5, .66), (.40, .63), (.30, .60)]
    v, f, col = [], [], []
    for a in np.linspace(0, 2 * np.pi, seg, endpoint=False): v += [(w * width, r * h * math.cos(a), r * h * math.sin(a)) for w, h in prof]
    n = len(prof)
    for i in range(seg):
        for j in range(n - 1): f.append((i * n + j, i * n + j + 1, ((i + 1) % seg) * n + j + 1, ((i + 1) % seg) * n + j)); col.append(.018 if j < n - 3 else .45)
    base = len(v); f.append(tuple(i * n for i in range(seg))); col.append(.02)
    f.append(tuple(i * n + n - 1 for i in range(seg))[::-1]); col.append(.03)
    spokes = 5 if r < .45 else 0
    if dense:
        for k in range(spokes * 2 if spokes else 1):
            a0 = 2 * np.pi * (k // 2) / max(1, spokes) + (.13 if k % 2 else -.13)
            b = len(v); lo, hi = (.10, .63) if spokes else (0, 0)
            if spokes:
                for h, w2 in ((lo, .05), (hi, .035)):
                    for q in (-1, 1):
                        ang = a0 * (1 if h > .2 else 1) ; cx, cy = h * r * math.cos(ang), h * r * math.sin(ang); px, py = -math.sin(ang) * w2 * r * q * 1.6, math.cos(ang) * w2 * r * q * 1.6
                        v += [(.40 * width, cx + px, cy + py), (.22 * width, cx + px, cy + py)]
                for q in ((b, b + 2, b + 6, b + 4), (b, b + 4, b + 5, b + 1), (b + 2, b + 3, b + 7, b + 6)): f.append(q); col.append(.55)
        b = len(v); hub = .15 if spokes else .48
        for a in np.linspace(0, 2 * np.pi, 14, endpoint=False): v.append((.42 * width if spokes else .2 * width, hub * r * math.cos(a), hub * r * math.sin(a)))
        f.append(tuple(range(b, b + 14))[::-1]); col.append(.5)
    # The faces above are listed clockwise as seen from outside.
    o = obj(name, v, [q[::-1] for q in f]); b = bmesh.new(); b.from_mesh(o.data)
    b.to_mesh(o.data); b.free(); a = o.data.color_attributes.new("Color", "FLOAT_COLOR", "CORNER")
    for p in o.data.polygons:
        p.use_smooth = p.loop_total == 4 and col[p.index] < .1
        for li in p.loop_indices: a.data[li].color = (col[p.index],) * 3 + (1,)
    made.append(o); print("MESH", name, len(f))


wheel("wheel_car_0", .33, .22, 36, True); wheel("wheel_car_1", .33, .22, 10, False)
wheel("wheel_truck_0", .50, .32, 36, True); wheel("wheel_truck_1", .50, .32, 10, False)
out = ROOT / "public/models/traffic.glb"
bpy.ops.export_scene.gltf(filepath=str(out), export_format="GLB", export_yup=True, export_apply=True, export_materials="NONE", export_vertex_color="ACTIVE", export_all_vertex_colors=True)
print("SIZE", out.stat().st_size)

if "--" in sys.argv:
    target = sys.argv[-1]; types = [*CARS, "truck"]; x = 0
    for name in types:
        c = CARS.get(name, TRUCK); mat = bpy.data.materials.new(name); mat.use_nodes = True; nt = mat.node_tree; p = nt.nodes["Principled BSDF"]
        tex = nt.nodes.new("ShaderNodeTexImage"); tex.image = bpy.data.images.load(str(ROOT / f"pipeline/cache/assets/traffic/{name}_c.webp")); mask = nt.nodes.new("ShaderNodeTexImage"); mask.image = bpy.data.images.load(str(ROOT / f"pipeline/cache/assets/traffic/{name}_m.jpg")); mask.image.colorspace_settings.name = "Non-Color"
        mix = nt.nodes.new("ShaderNodeMixRGB"); mix.blend_type = "MULTIPLY"; mix.inputs[2].default_value = [(.02, .05, .16, 1), (.35, .02, .02, 1), (.3, .31, .33, 1), (.02, .02, .025, 1), (.7, .7, .7, 1), (.5, .35, .02, 1), (.02, .12, .06, 1)][types.index(name)]
        nt.links.new(tex.outputs["Alpha"], mix.inputs[0]); nt.links.new(tex.outputs["Color"], mix.inputs[1]); nt.links.new(mix.outputs[0], p.inputs["Base Color"])
        sep = nt.nodes.new("ShaderNodeSeparateColor"); nt.links.new(mask.outputs["Color"], sep.inputs[0]); nt.links.new(sep.outputs[2], p.inputs["Roughness"])
        x += c["W"] + .8; w = "truck" if name in ("truck", "bus") else "car"; wm = bpy.data.materials.get("w") or bpy.data.materials.new("w"); wm.use_nodes = True
        if not wm.node_tree.nodes.get("Color Attribute"):
            q = wm.node_tree.nodes.new("ShaderNodeVertexColor"); q.name = "Color Attribute"; q.layer_name = "Color"; wm.node_tree.links.new(q.outputs[0], wm.node_tree.nodes["Principled BSDF"].inputs["Base Color"])
        for k, yy in enumerate((0, 22)):
            o = bpy.data.objects[f"{name}_0"]; o2 = o if k == 0 else o.copy()
            if k: scene.collection.objects.link(o2); o2.rotation_euler[2] = math.pi
            else: o.data.materials.clear(); o.data.materials.append(mat)
            o2.location = (x, yy, 0)
            for ax in c["wheels"]:
                for side in (-1, 1):
                    wo = bpy.data.objects.new("w", bpy.data.objects[f"wheel_{w}_0"].data); scene.collection.objects.link(wo)
                    if not wo.data.materials: wo.data.materials.append(wm)
                    r = c["r"]; f = 1 if k == 0 else -1
                    wo.location = (x + f * side * (c["W"] - .13), yy + f * (ax - c["L"] / 2), r); wo.scale = (1, r / (.5 if w == "truck" else .33),) * 1 + (r / (.5 if w == "truck" else .33),); wo.rotation_euler[2] = 0 if side * f > 0 else math.pi
        x += c["W"] + .8
    for o in list(scene.objects):
        if o.name in {m.name for m in made} and (o.name.endswith("_1") or o.name.startswith("wheel")): o.hide_render = True
    bpy.ops.mesh.primitive_plane_add(size=200); g = bpy.data.materials.new("g"); g.use_nodes = True; g.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (.13, .13, .13, 1); bpy.context.object.data.materials.append(g)
    wld = bpy.data.worlds.new("w"); scene.world = wld; wld.use_nodes = True; e = wld.node_tree.nodes.new("ShaderNodeTexEnvironment"); e.image = bpy.data.images.load(str(ROOT / "public/textures/sky_day.hdr")); wld.node_tree.links.new(e.outputs[0], wld.node_tree.nodes["Background"].inputs[0]); wld.node_tree.nodes["Background"].inputs[1].default_value = .7
    sun = bpy.data.objects.new("s", bpy.data.lights.new("s", "SUN")); sun.data.energy = 3; sun.rotation_euler = (.7, .3, 0); scene.collection.objects.link(sun)
    cam = bpy.data.objects.new("c", bpy.data.cameras.new("c")); scene.collection.objects.link(cam); scene.camera = cam
    scene.render.engine = "BLENDER_EEVEE"; scene.eevee.taa_render_samples = 16; scene.render.resolution_x = 1900; scene.render.resolution_y = 620; scene.view_settings.view_transform = "AgX"
    for i, (loc, aim, lens) in enumerate([((2, -14, 3.2), (9.5, 0, .8), 40), ((-1, 9.5, 2.6), (8, 22, .8), 34)]):
        cam.location = loc; cam.data.lens = lens; cam.rotation_euler = (Vector(aim) - Vector(loc)).to_track_quat("-Z", "Y").to_euler(); scene.render.filepath = f"{target}_{i}.png"; bpy.ops.render.render(write_still=True)
