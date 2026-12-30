"""Blender: turn the Car Concept source into the game's player car.

blender -b --factory-startup -P pipeline/assets/hero.py
Third-party logos are removed, the front wheels are straightened and parts are joined into the groups
the game animates: body, glass, interior, steering, wheel_*, caliper_*.
"""
import bpy, math, pathlib, shutil
from mathutils import Matrix, Vector

ROOT = pathlib.Path(__file__).resolve().parents[2]
SRC = ROOT / "pipeline/cache/assets/carjpg"
WORK = ROOT / "pipeline/cache/assets/car-work"
shutil.copytree(SRC, WORK, dirs_exist_ok=True)


def flat(path, size, pixels):
    image = bpy.data.images.new(path.stem, *size)
    image.pixels.foreach_set(pixels)
    image.file_format = "PNG" if path.suffix == ".png" else "JPEG"
    image.filepath_raw = str(path); image.save(); bpy.data.images.remove(image)


bpy.ops.wm.read_factory_settings(use_empty=True)
flat(WORK / "Khronos_C.jpg", (8, 8), [0, 0, 0, 1] * 64)
flat(WORK / "Tireside_C.png", (8, 8), [0.05, 0.05, 0.05, 1] * 64)
bpy.ops.import_scene.gltf(filepath=str(WORK / "CarConcept.gltf"))
scene = bpy.context.scene
for image in bpy.data.images:
    path = WORK / pathlib.Path(bpy.path.abspath(image.filepath) or image.name).name
    if not path.exists(): path = WORK / image.name.rsplit(".0", 1)[0]
    if path.exists():
        image.filepath = str(path); image.reload()
    print("IMAGE", image.name, tuple(image.size), path.exists())
objects = {o.name: o for o in scene.objects}

for side in "LR":
    front, rear = objects["WheelFront" + side], objects["WheelRear" + side]
    place = front.matrix_world.translation.copy()
    front.matrix_world = Matrix.Translation(place) @ rear.matrix_world.to_quaternion().to_matrix().to_4x4() @ Matrix.Diagonal(rear.matrix_world.to_scale()).to_4x4()
bpy.context.view_layer.update()


def reduce(name, ratio):
    o = objects[name]; m = o.modifiers.new("d", "DECIMATE"); m.ratio = ratio


for name in objects:
    if name.endswith("Rim"): reduce(name, 0.4)
    if name.endswith("BrakePad"): reduce(name, 0.35)
reduce("BodyWindshieldWipers", 0.12); reduce("InteriorSeatsFrame1", 0.6)

wheel_of = lambda o: next((w for w in ("WheelFrontL", "WheelFrontR", "WheelRearL", "WheelRearR") if o.parent and o.parent.name == w), None)
short = {"WheelFrontL": "FL", "WheelFrontR": "FR", "WheelRearL": "RL", "WheelRearR": "RR"}
groups = {}
for o in [o for o in scene.objects if o.type == "MESH"]:
    mats = {m.name for m in o.data.materials}
    w = wheel_of(o)
    if w: group = ("caliper_" if "BrakePad" in o.name else "wheel_") + short[w]
    elif o.name == "License Plate": group = "plate"
    elif "Glass" in mats: group = "glass"
    elif o.name.startswith("InteriorSteeringWheel") or o.name == "InteriorSteeringEmblem" or o.name == "InteriorSteeringCylinder": group = "steering"
    elif o.name.startswith("Interior"): group = "interior"
    else: group = "body"
    groups.setdefault(group, []).append(o)

pivots = {"wheel_" + v: objects[k].matrix_world.translation.copy() for k, v in short.items()}
pivots.update({"caliper_" + v: objects[k].matrix_world.translation.copy() for k, v in short.items()})
column = objects["InteriorSteeringCylinder"].matrix_world
pivots["steering"] = Vector((0, -0.94, 0.655)); print("COLUMN", column)
depsgraph = bpy.context.evaluated_depsgraph_get()
joined = []
for group, members in groups.items():
    parts = []
    for o in members:
        mesh = bpy.data.meshes.new_from_object(o.evaluated_get(depsgraph), preserve_all_data_layers=True, depsgraph=depsgraph)
        mesh.transform(o.matrix_world)
        if o.matrix_world.determinant() < 0: mesh.flip_normals()
        for i, layer in enumerate(mesh.uv_layers): layer.name = f"UV{i}"
        while len(mesh.uv_layers) < 2: mesh.uv_layers.new(name=f"UV{len(mesh.uv_layers)}")
        part = bpy.data.objects.new(o.name + "_p", mesh); scene.collection.objects.link(part); parts.append(part)
    bpy.ops.object.select_all(action="DESELECT")
    for part in parts: part.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    if len(parts) > 1: bpy.ops.object.join()
    o = bpy.context.view_layer.objects.active; o.name = o.data.name = group
    pivot = pivots.get(group, Vector())
    o.data.transform(Matrix.Translation(-pivot)); o.location = pivot
    joined.append(o)
for o in list(scene.objects):
    if o not in joined: bpy.data.objects.remove(o, do_unlink=True)
for o in joined:
    print("GROUP", o.name, len(o.data.polygons), len(o.data.materials), tuple(round(v, 3) for v in o.location))
bpy.ops.export_scene.gltf(filepath=str(ROOT / "public/models/concept.glb"), export_format="GLB", export_image_format="AUTO", export_apply=True, export_yup=True, export_tangents=False)
print("DONE")
