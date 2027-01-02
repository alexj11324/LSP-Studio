"""Smoke-test the packaged helper or direct validate.py invocation."""

import json
import subprocess
import sys

COMMAND = sys.argv[1:]
assert COMMAND, "Usage: test.py <validator-binary | python validate.py>"


def run(message):
    data = message if isinstance(message, bytes) else json.dumps(message).encode()
    output = subprocess.check_output(COMMAND, input=data, env={"PATH": ""}, timeout=15)
    assert len(output.splitlines()) == 1
    return json.loads(output)


harbor = run({"example": "harbor"})
assert harbor["capability"] == "change-setting" and harbor["steps"] == 30
assert harbor["model"] == "MiniMaxAI/MiniMax-H3" and harbor["version"] == "0.3.0"
assert harbor["frames"] == 124
assert len(bytes.fromhex(harbor["digest"])) == 32
assert harbor["inputs"]["regions"] and harbor["inputs"]["path"] == []
assert run({"example": "harbor", "inputs": harbor["inputs"]}) == harbor

for example, points in (("night-mail", 4), ("harbor-camera", 2)):
    camera = run({"example": example})
    assert camera["capability"] == "reframe" and camera["steps"] == 0
    assert camera["frames"] == 124
    assert len(camera["inputs"]["path"]) == points
    edited = {**camera["inputs"], "prompt": "追随纸鹤"}
    assert run({"example": example, "inputs": edited})["inputs"] == edited
    reframed_low = run(
        {"example": example, "inputs": {**edited, "resolution": "384x256"}, "frames": 192}
    )
    assert reframed_low["frames"] == 192
    assert reframed_low["inputs"]["resolution"] == "384x256"

motion = run({"example": "move-object"})
assert motion["capability"] == "move-object"
assert motion["frames"] == 124 and motion["motion_frames"] == [0, 124]
assert run({"example": "move-object", "inputs": motion["inputs"]}) == motion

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
assert planned["inputs"]["goal"] is None
assert len(path) == 124 and path[72] == [72 / 123, 0.12, 0.13]
assert path[71][1] > path[72][1] < path[73][1]
assert abs(path[-1][2] - 0.4009375) < 1e-9
assert run({"example": "move-object", "inputs": planned["inputs"]}) == planned

# Custom rebound and custom path clear the template's scene-specific goal automatically.
floor = run(
    {**request, "rebound": {**rebound, "contact": [0.65, 0.65], "ground_y": 0.85}}
)
assert floor["inputs"]["goal"] is None
assert max(y for _, _, y in floor["inputs"]["path"]) <= 0.85

custom_path = [[0.0, 0.2, 0.5], [0.5, 0.55, 0.4], [1.0, 0.85, 0.5]]
custom = run({"example": "move-object", "inputs": {**motion["inputs"], "path": custom_path}})
assert custom["inputs"]["goal"] is None
assert custom["inputs"]["path"] == custom_path

# Explicit caller-supplied goal is preserved and validated.
explicit_goal = {
    "min_span_x": 0.5,
    "direction": "right",
    "targets": [{"frame": 123, "xy": [0.85, 0.5], "tolerance_px": 12.0}],
}
with_goal = run(
    {
        "example": "move-object",
        "inputs": {**motion["inputs"], "path": custom_path, "goal": explicit_goal},
    }
)
assert with_goal["inputs"]["goal"]["direction"] == "right"

# Clip framing + transforms (angles, scales, camera_offsets) work on move-object.
clipped = run(
    {
        "example": "move-object",
        "inputs": {
            **custom["inputs"],
            "framing": "clip",
            "path": [[0.0, 0.2, 0.5], [0.5, 1.25, 0.5], [1.0, 0.8, 0.5]],
            "angles": [15.0],
            "scales": [1.1],
            "camera_offsets": [[0.0, 0.0]] * 124,
        },
    }
)
assert clipped["inputs"]["framing"] == "clip"
assert clipped["inputs"]["angles"] == [15.0]
assert clipped["inputs"]["scales"] == [1.1]

# Variable native H3 durations (17*n + 5 in 124..345).
for total_frames, contact_frame in ((192, 150), (243, 200), (345, 343)):
    long_rebound = run(
        {
            "example": "move-object",
            "frames": total_frames,
            "rebound": {
                **rebound,
                "contact": [0.18, 0.25],
                "contact_frame": contact_frame,
                "gravity": 0.0,
            },
        }
    )
    assert long_rebound["frames"] == total_frames
    assert long_rebound["motion_frames"] == [0, total_frames]
    assert len(long_rebound["inputs"]["path"]) == total_frames
    assert long_rebound["inputs"]["path"][contact_frame] == [
        contact_frame / (total_frames - 1),
        0.18,
        0.25,
    ]

for invalid in (
    {**request, "example": "harbor-camera"},
    {**request, "inputs": motion["inputs"]},
    {**request, "rebound": {**rebound, "fps": 30}},
    {**request, "rebound": {**rebound, "normal": [0, 0]}},
    {**request, "rebound": {**rebound, "normal": 123}},
    {**request, "rebound": {**rebound, "start": None}},
    {**request, "rebound": {**rebound, "contact_frame": 123}},
    {**request, "rebound": {**rebound, "contact_frame": 191}, "frames": 192},
    {**request, "rebound": {**rebound, "contact": [0, "private-value"]}},
    {"example": "move-object", "frames": 123},
    {"example": "move-object", "frames": 130},
    {"example": "move-object", "frames": 346},
    {"example": "move-object", "frames": True},
    {"example": "move-object", "frames": None},
    {"example": "move-object", "frames": "private-value"},
    {"example": "move-object", "inputs": {**motion["inputs"], "path": []}},
    {
        "example": "move-object",
        "inputs": {
            **motion["inputs"],
            "path": custom_path,
            "goal": {"direction": "left", "min_span_x": 0.5},
        },
    },
    b"{",
    {"example": "../private-value"},
    {"example": "harbor", "inputs": None},
    {"example": "harbor", "inputs": {**harbor["inputs"], "resolution": "384x256"}},
    {"example": "harbor", "inputs": {**harbor["inputs"], "prompt": "private-value"}},
    {"example": "harbor", "inputs": {**harbor["inputs"], "private-value": 1}},
    {"example": "night-mail", "inputs": {**edited, "path": []}},
    {"example": "night-mail", "inputs": {**edited, "target_region": [1, 1, 0, 0]}},
):
    result = run(invalid)
    assert (
        set(result) == {"error"}
        and result["error"]
        and "private-value" not in result["error"]
    ), f"Unexpected result for {invalid!r}: {result!r}"
