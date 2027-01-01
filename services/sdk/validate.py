import json
import sys
from pathlib import Path

from lsp import Capability, Inputs, Request
from lsp.motion import plan_rebound
from pydantic import ValidationError

EXAMPLES = {
    "harbor": ("change-setting", "inputs.json"),
    "night-mail": ("reframe", "night-mail.json"),
    "harbor-camera": ("reframe", "inputs.json"),
    "move-object": ("move-object", "inputs.json"),
}


def validate(message):
    if not isinstance(message, dict) or message.keys() - {"example", "inputs", "rebound"}:
        return {"error": "Expected an example, optional inputs and optional rebound."}
    example = message.get("example")
    if not isinstance(example, str) or example not in EXAMPLES:
        return {"error": "Unknown example."}

    name, filename = EXAMPLES[example]
    directory = Path(__file__).parent / "examples" / name
    capability = Capability.load(directory)
    raw = message["inputs"] if "inputs" in message else json.loads((directory / filename).read_bytes())
    if "rebound" in message:
        if example != "move-object":
            return {"error": "Only move-object supports rebound."}
        if not isinstance(raw, dict) or ("inputs" in message and "path" in raw):
            return {"error": "Provide object inputs without a path when planning a rebound."}
        options = message["rebound"]
        required = {"start", "contact", "contact_frame"}
        allowed = required | {"gravity", "normal", "restitution", "ground_y"}
        if not isinstance(options, dict) or not required <= options.keys() <= allowed:
            return {"error": "Invalid rebound fields."}
        try:
            trajectory = plan_rebound(**options, frames=124, fps=24)
        except ValidationError:
            return {"error": "Expected numeric rebound parameters and coordinate pairs."}
        except ValueError as exc:
            return {"error": f"Rebound: {exc}"}
        raw = {**raw, "path": trajectory}
    inputs = Inputs.model_validate_json(json.dumps(raw))
    Request(capability=capability, inputs=inputs, seed=0, max_inference_steps=capability.steps)
    result = {
        "capability": capability.id,
        "version": capability.version,
        "model": capability.model.id,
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
    except (ValueError, ArithmeticError, RecursionError):
        result = {"error": "Invalid JSON request."}
    except OSError:
        result = {"error": "Cannot read bundled example."}
    print(json.dumps(result, allow_nan=False))
