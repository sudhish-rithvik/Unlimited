"""Build the playable A9 centerline from an OSM relation/390375/full.json extract."""

import bisect
import json
import math
import pathlib
import sys

elements = json.loads(pathlib.Path(sys.argv[1]).read_text())["elements"]
nodes = {el["id"]: el for el in elements if el["type"] == "node"}
ways = {el["id"]: el for el in elements if el["type"] == "way"}
relation = next(el for el in elements if el["type"] == "relation" and el["id"] == 390375)
motorway = [
    ways[member["ref"]]["nodes"]
    for member in relation["members"]
    if member["type"] == "way" and ways[member["ref"]]["tags"].get("highway") == "motorway"
]
assert all(a[-1] == b[0] for a, b in zip(motorway, motorway[1:])), "Disconnected A9 geometry"
ids = motorway[0] + [node for way in motorway[1:] for node in way[1:]]
origin = nodes[ids[0]]
assert origin["lat"] < nodes[ids[-1]]["lat"], "Expected northbound geometry"

points = []
distances = [0.0]
for key in ids:
    node = nodes[key]
    x = (node["lon"] - origin["lon"]) * 111_195 * math.cos(math.radians(48.8))
    z = (node["lat"] - origin["lat"]) * 111_195
    if points:
        step = math.dist(points[-1], (x, z))
        if step < 0.01:
            continue
        distances.append(distances[-1] + step)
    points.append((x, z))

game_length = 34_000
scale = game_length / distances[-1]
samples = []
for s in range(0, game_length + 1, 10):
    real_s = s / scale
    index = min(len(points) - 2, bisect.bisect_right(distances, real_s) - 1)
    fraction = (real_s - distances[index]) / (distances[index + 1] - distances[index])
    samples.append([round((a + (b - a) * fraction) * scale, 2) for a, b in zip(points[index], points[index + 1])])

# Smooth short-radius bends after horizontal compression so three game lanes fit.
weights = [1, 4, 9, 15, 18, 15, 9, 4, 1]

def coordinate(index, axis):
    if index < 0:
        return samples[0][axis] + index * (samples[1][axis] - samples[0][axis])
    if index >= len(samples):
        return samples[-1][axis] + (index - len(samples) + 1) * (samples[-1][axis] - samples[-2][axis])
    return samples[index][axis]

samples = [
    [round(sum(weight * coordinate(i + offset - 4, axis) for offset, weight in enumerate(weights)) / sum(weights), 2)
     for axis in range(2)]
    for i in range(len(samples))
]

out = pathlib.Path(__file__).resolve().parents[1] / "src" / "a9.json"
out.write_text(json.dumps(samples, separators=(",", ":")) + "\n")
print(f"{len(samples)} samples from {distances[-1] / 1000:.1f} km of northbound motorway")
