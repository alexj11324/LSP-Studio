---
name: lsp
description: Inspect, validate and save LSP SDK inputs for a setting change or a camera reframe in the current project. Use for LSP templates, harbor fireworks, regional noise, protected tracks, camera paths and lsp-inputs.json.
---

# LSP SDK

Work in the current OpenFilm project. Choose the template the user requested. For a bundled comparison, its source clip identifies the template. In any other project ask which template to use if unclear. Never assume harbor.

- `harbor` is the fireworks setting change with western and eastern sky regions.
- `night-mail` is the mail carrier reframe with four camera points.
- `harbor-camera` is the harbor reframe with two camera points.

Run `openfilm lsp inspect night-mail` with the chosen name. The result identifies whether the inputs come from the project or the template. Read the actual values before editing. When the user wants a plan only, leave the project unchanged.

For a requested edit use `openfilm lsp apply night-mail --patch '{"prompt":"Follow the paper crane."}'` with the chosen name and only the changed fields. For a new draft without changes, use `openfilm lsp apply night-mail`. The project has one draft. Existing inputs take precedence over defaults. Preserve all other fields and required cue phrases. Replace changed arrays in full. For regional noise, retain every region, box and name, editing only the requested noise value. For camera moves, preserve the path's increasing normalized time from 0 to 1.

Use these commands for all SDK edits. Report validation errors and keep the last valid draft. A successful apply saves `lsp-inputs.json` for the project and can be undone in chat. The commands do not render video, change the timeline or start a GPU job.
