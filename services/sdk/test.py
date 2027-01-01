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

for invalid in (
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
