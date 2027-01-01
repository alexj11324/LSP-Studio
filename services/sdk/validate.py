import json
import sys
from pathlib import Path

from lsp import Capability, Inputs, Request
from pydantic import ValidationError

EXAMPLES = {
    "harbor": ("change-setting", "inputs.json"),
    "night-mail": ("reframe", "night-mail.json"),
    "harbor-camera": ("reframe", "inputs.json"),
}


def validate(message):
    if not isinstance(message, dict) or message.keys() - {"example", "inputs"}:
        return {"error": "Expected an example and optional inputs."}
    example = message.get("example")
    if not isinstance(example, str) or example not in EXAMPLES:
        return {"error": "Unknown example."}

    name, filename = EXAMPLES[example]
    directory = Path(__file__).parent / "examples" / name
    capability = Capability.load(directory)
    raw = json.dumps(message["inputs"]) if "inputs" in message else (directory / filename).read_bytes()
    inputs = Inputs.model_validate_json(raw)
    Request(capability=capability, inputs=inputs, seed=0, max_inference_steps=capability.steps)
    return {
        "capability": capability.id,
        "version": capability.version,
        "model": capability.model.id,
        "steps": capability.steps,
        "digest": capability.digest,
        "inputs": inputs.model_dump(mode="json"),
    }


if __name__ == "__main__":
    try:
        result = validate(json.load(sys.stdin.buffer))
    except ValidationError as exc:
        # The full exception contains submitted prompts and potentially private fields.
        error = exc.errors(include_input=False, include_context=False)[0]
        field = error["loc"][0] if error["loc"] else None
        label = field if field in Inputs.model_fields else "Inputs"
        result = {"error": f"{label}: {error['msg']}"}
    except (ValueError, RecursionError):
        result = {"error": "Invalid JSON request."}
    except OSError:
        result = {"error": "Cannot read bundled example."}
    print(json.dumps(result, allow_nan=False))
