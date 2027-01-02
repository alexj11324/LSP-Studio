---
name: lsp
description: Inspect, plan, validate and save LSP SDK inputs for object motion, rebounds, setting changes or camera reframing. Use for moving a tracked subject, collisions, regional noise, protected tracks and camera paths.
---

# LSP SDK

Work in the current OpenFilm project. Determine whether the person wants to move a subject, change a setting, or move the camera. Use the project's source and the person's request to program the shot. Ask for missing information when the subject, its location or the intended motion is unclear.

All H3 clips run at 24 fps with a native frame count `17*n + 5` in `124..345` (default `124`). Pass top-level `frames` whenever the source clip uses a longer native H3 duration (for example `192`, `243`, or `345`).

## Moving a subject

Use `openfilm lsp inspect move-object` to read the object draft. A result marked `template` is only a format reference. Never use the example coordinates as a selection or trajectory for another video.

For each edit, identify the subject in the source and supply `patch.target_region` as its normalized initial box [left, top, right, bottom]. Coordinates start at the upper left, with y increasing downwards. Set `patch.resolution` to match the source, either `384x256` or `1344x768`. Supply exactly one trajectory.

- For a custom motion, program `patch.path` as [time, x, y] points with absolute normalized subject centers. Time starts at 0, increases strictly, and ends at 1.
- For a collision, supply a top-level `rebound` instead of `patch.path`. Set `start` and `contact` to [x, y] centers and `contact_frame` to a zero-based frame from 1 to `frames - 2` (up to `343`). The SDK computes `frames` samples at 24 fps. Specify `gravity` in image heights per second squared, `normal` as the surface normal, and `restitution` as the fraction of normal speed retained. An optional `ground_y` limits the center's descent.
- Replacing the trajectory with a custom `patch.path` or `rebound` clears the template's scene-specific `goal` automatically unless you explicitly supply `patch.goal` (or `null` to clear).
- Optional object-motion fields on `patch`: `framing` (`"strict"` for in-frame centers or `"clip"` when waypoints leave the view), `goal`, `angles`, `scales`, and `camera_offsets`.

Pass a JSON object with `example` set to `move-object`, any `frames`, the `patch` and any `rebound` to `openfilm lsp inspect --json -` on standard input for a read-only preview. For a requested change, run `openfilm lsp apply --json -` with the explicit selection and trajectory. This saves `lsp-motion.json` independently of camera and setting drafts.

## Camera and setting drafts

Choose the matching template explicitly. `night-mail` and `harbor-camera` reframe the camera. `harbor` changes the setting. These share `lsp-inputs.json`. Run `openfilm lsp inspect night-mail` with the chosen name and read the current values before editing. Existing inputs take precedence over template defaults.

Use `openfilm lsp apply night-mail --patch '{"prompt":"Pan across the harbor."}'` with the chosen name and only changed fields. `patch.resolution` (`384x256` or `1344x768`) is validated by the SDK for each capability (`reframe` supports both; `harbor` requires `1344x768` for its cue boxes). Preserve all other fields and required cue phrases. Replace changed arrays in full. For regional noise, retain every region, box and name, editing only the requested noise value.

Use inspect alone for a plan. Report validation errors and keep the last valid draft. Chat can undo an applied change. These commands do not render video, change the timeline or start a GPU job.
