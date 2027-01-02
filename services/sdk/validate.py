import json
import sys
from pathlib import Path

import lsp
from lsp import Capability, Inputs, MotionGoal, Request, h3_model
from lsp.motion import plan_rebound
from pydantic import ValidationError

EXAMPLES = {
    "harbor": ("change-setting", "inputs.json"),
    "night-mail": ("reframe", "night-mail.json"),
    "harbor-camera": ("reframe", "inputs.json"),
    "move-object": ("move-object", "inputs.json"),
}


def _examples_dir():
    bundled = Path(__file__).resolve().parent / "examples"
    if bundled.is_dir() or getattr(sys, "frozen", False):
        return bundled
    repo = Path(lsp.__file__).resolve().parents[2] / "examples"
    return repo if repo.is_dir() else bundled


def _same_goal(candidate, canonical_template_goal):
    if candidate is None or canonical_template_goal is None:
        return False
    if candidate == canonical_template_goal:
        return True
    try:
        return (
            MotionGoal.model_validate_json(json.dumps(candidate)).model_dump(
                mode="json"
            )
            == canonical_template_goal
        )
    except (ValidationError, TypeError, ValueError):
        return False


def validate(message):
    if not isinstance(message, dict) or message.keys() - {
        "example",
        "inputs",
        "rebound",
        "frames",
    }:
        return {
            "error": "Expected an example, optional inputs, optional rebound and optional frames."
        }
    example = message.get("example")
    if not isinstance(example, str) or example not in EXAMPLES:
        return {"error": "Unknown example."}

    name, filename = EXAMPLES[example]
    directory = _examples_dir() / name
    capability = Capability.load(directory)
    default_frames = capability.model.frames
    if "frames" in message:
        requested_frames = message["frames"]
        if type(requested_frames) is not int:
            return {"error": "frames must be an integer."}
        try:
            model = h3_model(frames=requested_frames, exact=True)
        except (ValueError, TypeError) as exc:
            return {"error": f"frames: {exc}"}
        capability = Capability.model_validate_json(
            capability.model_copy(update={"model": model}).model_dump_json()
        )

    frames = capability.model.frames
    template_bytes = (directory / filename).read_bytes()
    template = json.loads(template_bytes)
    template_inputs = Inputs.model_validate_json(template_bytes).model_dump(mode="json")
    template_goal = template_inputs.get("goal")

    raw = message["inputs"] if "inputs" in message else dict(template)
    if "rebound" in message:
        if example != "move-object":
            return {"error": "Only move-object supports rebound."}
        if not isinstance(raw, dict) or ("inputs" in message and "path" in raw):
            return {
                "error": "Provide object inputs without a path when planning a rebound."
            }
        options = message["rebound"]
        required = {"start", "contact", "contact_frame"}
        allowed = required | {"gravity", "normal", "restitution", "ground_y"}
        if not isinstance(options, dict) or not required <= options.keys() <= allowed:
            return {"error": "Invalid rebound fields."}
        framing = raw.get("framing", "strict")
        if framing not in ("strict", "clip"):
            return {"error": "framing: must be 'strict' or 'clip'."}
        try:
            trajectory = plan_rebound(
                **options, frames=frames, fps=24, framing=framing
            )
        except (ValidationError, TypeError):
            return {
                "error": "Expected numeric rebound parameters and coordinate pairs."
            }
        except ValueError as exc:
            return {"error": f"Rebound: {exc}"}
        raw = {**raw, "path": trajectory}
        if "inputs" not in message or _same_goal(raw.get("goal"), template_goal):
            raw["goal"] = None
    elif (
        example == "move-object"
        and isinstance(raw, dict)
        and _same_goal(raw.get("goal"), template_goal)
        and (raw.get("path") != template_inputs["path"] or frames != default_frames)
    ):
        raw = {**raw, "goal": None}

    inputs = Inputs.model_validate_json(json.dumps(raw))
    Request(
        capability=capability,
        inputs=inputs,
        seed=0,
        max_inference_steps=capability.steps,
    )
    result = {
        "capability": capability.id,
        "version": capability.version,
        "model": capability.model.id,
        "frames": capability.model.frames,
        "steps": capability.steps,
        "digest": capability.digest,
        "inputs": inputs.model_dump(mode="json"),
    }
    if example == "move-object":
        result["motion_frames"] = [0, capability.model.frames]
    return result


if __name__ == "__main__":
    try:
        result = validate(json.load(sys.stdin.buffer))
    except ValidationError as exc:
        # The full exception contains submitted prompts and potentially private fields.
        error = exc.errors(include_input=False, include_context=False)[0]
        field = error["loc"][0] if error["loc"] else None
        label = field if field in Inputs.model_fields else "Inputs"
        result = {"error": f"{label}: {error['msg']}"}
    except (ValueError, TypeError, ArithmeticError, RecursionError):
        result = {"error": "Invalid JSON request."}
    except OSError:
        result = {"error": "Cannot read bundled example."}
    print(json.dumps(result, allow_nan=False))
