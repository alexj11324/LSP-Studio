"""Smoke-test the packaged helper without the build environment."""

import json
import subprocess
import sys


def run(message):
    data = message if isinstance(message, bytes) else json.dumps(message).encode()
    output = subprocess.check_output([sys.argv[1]], input=data, env={"PATH": ""}, timeout=15)
    assert len(output.splitlines()) == 1
    return json.loads(output)


harbor = run({"example": "harbor"})
assert harbor["capability"] == "change-setting" and harbor["steps"] == 30
assert harbor["model"] == "MiniMaxAI/MiniMax-H3" and harbor["version"] == "0.3.0"
assert len(bytes.fromhex(harbor["digest"])) == 32
assert harbor["inputs"]["regions"] and harbor["inputs"]["path"] == []
assert run({"example": "harbor", "inputs": harbor["inputs"]}) == harbor

for example, points in (("night-mail", 4), ("harbor-camera", 2)):
    camera = run({"example": example})
    assert camera["capability"] == "reframe" and camera["steps"] == 0
    assert len(camera["inputs"]["path"]) == points
    edited = {**camera["inputs"], "prompt": "追随纸鹤"}
    assert run({"example": example, "inputs": edited})["inputs"] == edited

motion = run({"example": "move-object"})
assert motion["capability"] == "move-object" and motion["motion_frames"] == [0, 124]
rebound = {
    "start": [0.82, 0.67],
    "contact": [0.12, 0.13],
    "contact_frame": 72,
    "normal": [1, 0],
    "gravity": 0.12,
    "restitution": 0.65,
}
request = {"example": "move-object", "rebound": rebound}
planned = run(request)
path = planned["inputs"]["path"]
assert len(path) == 124 and path[72] == [72 / 123, 0.12, 0.13]
assert path[71][1] > path[72][1] < path[73][1]
assert abs(path[-1][2] - 0.4009375) < 1e-9
assert run({"example": "move-object", "inputs": planned["inputs"]}) == planned
floor = run({**request, "rebound": {**rebound, "contact": [0.65, 0.65], "ground_y": 0.85}})
assert max(y for _, _, y in floor["inputs"]["path"]) <= 0.85

for invalid in (
    {**request, "example": "harbor-camera"},
    {**request, "inputs": motion["inputs"]},
    {**request, "rebound": {**rebound, "fps": 30}},
    {**request, "rebound": {**rebound, "normal": [0, 0]}},
    {**request, "rebound": {**rebound, "contact_frame": 123}},
    {**request, "rebound": {**rebound, "contact": [0, "private-value"]}},
    {"example": "move-object", "inputs": {**motion["inputs"], "path": []}},
    b"{",
    {"example": "../private-value"},
    {"example": "harbor", "inputs": None},
    {"example": "harbor", "inputs": {**harbor["inputs"], "prompt": "private-value"}},
    {"example": "harbor", "inputs": {**harbor["inputs"], "private-value": 1}},
    {"example": "night-mail", "inputs": {**edited, "path": []}},
    {"example": "night-mail", "inputs": {**edited, "target_region": [1, 1, 0, 0]}},
):
    result = run(invalid)
    assert set(result) == {"error"} and result["error"] and "private-value" not in result["error"]
