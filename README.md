# LSP Studio

Agent-native platform for developing, validating and deploying reusable AI model capabilities through Latent Space Programming (LSP).

> Build new AI capabilities without training new models.

## LSP Desktop for macOS

The default build runs the [OpenFilm desktop entry point](https://github.com/openfilm/openfilm/blob/e5d80d05a806511596d98d7f727a4e4ce8b1c137/apps/desktop/shell/main.tsx). Its home page, mode switcher, timeline, agent picker, conversation history, file changes and undo come straight from that release. The build uses a separate application identity and project library. The earlier prototype windows are not launched or packaged.

### Use the SDK in chat

Choose an agent you have configured in OpenFilm. For example, in a test project ask “Use the LSP night-mail template. Change its prompt to ‘Follow the paper crane’, preserve the camera path and save the validated inputs. Do not render.” Inspect the changed file in the conversation and use Undo to restore its previous contents.

The [native plugin](plugins/lsp) exposes `openfilm lsp inspect` and `openfilm lsp apply` to the agent. It invokes the bundled, pinned SDK locally.

- Use `harbor` for selective scene changes. Use `night-mail` and `harbor-camera` to move the background relative to a protected subject. These actions save `lsp-inputs.json`.
- Use `move-object` to plan a subject's path within a fixed view. Give the agent a normalized first-frame box and either a path of absolute centers or a rebound with a start, a contact point and a contact frame. At 24 fps, frame 72 is three seconds from the start. Inspect the proposed path before saving it to `lsp-motion.json`. The camera draft stays intact.

These actions validate and save plans. Run the SDK separately on the source video to render and check the resulting motion. OpenFilm agents have access to local tools and can use their configured model services.

### See the path in Chat or Studio

Save a validated `lsp-motion.json` next to `film.html`. With one video in the timeline, the player shows the planned route in cyan. For a multi-clip timeline, select one video in Studio. Press the route button next to the playback controls to hide or show the guide. The marker follows the source frame when you play, scrub, trim or reverse a clip. The guide stays out of the exported video.

To compare a render with the original in a new OpenFilm project, run the following command with Node 24, FFmpeg and ffprobe.

```sh
node scripts/motion-review.mjs source.mp4 runs/edited review-project
```

The run folder must contain the SDK's `video.mp4` and `run.json`, plus a separate `measurements.json` from tracking the decoded result. Supply `fps` (24), `frames` (124) and `observed` (one normalized `[x, y]` center per frame in the motion window). Keep any available source and output checksums in the measurements. Independently inspect tracking quality before using the comparison.

Open `review-project` in the desktop app. The left panel shows the original track in amber. The right panel shows the requested path in cyan. White rings mark the tracked positions in each video, so a miss remains visible. The two pictures share one playback clock. Comparison projects play the result’s audio, falling back to the original track if the result has none. Each MP4 can contain one video track and at most one audio track. Use the OpenFilm player’s volume control to mute or unmute playback. The project stores the paths in `lsp-review.json`, separately from the unmarked `pair.mp4`.

### Build and verify

Use an Apple silicon Mac with Xcode, Node.js 24, npm, GitHub CLI, uv, FFmpeg and ffprobe. Place [LSP-SDK](https://github.com/alexj11324/LSP-SDK) next to this repository or set `LSP_SDK` to its path. The checkout must include [the pinned SDK commit](services/sdk/revision). The first build fetches the pinned OpenFilm archive and checks its SHA-256.

```sh
npm ci
npm run package
npm test
npm run typecheck
npm run test:editor
```

The local build produces `out/LSP Desktop.app` and `out/LSP-Desktop-arm64.zip`. Run `npm start` to open the app. For a renderer-only build, use `npm run build`. The renderer needs the native desktop host. The package test compares the shipped UI and native entry points against OpenFilm and calls the installed plugin with the bundled Node and SDK in an isolated project.

## Product roadmap

- Web Studio for industrial AI users: create, observe, validate, test, manage and deploy capabilities.
- LSP Agent: plan, author latent programs, execute isolated GPU experiments, independently evaluate and iteratively improve results.
- Capability registry, versioned API, async job control, budgets, usage tracking, access control and on-demand GPU orchestration.
- Image and video as the first validation modalities, not a dedicated media editor.

The open-source [LSP-SDK](https://github.com/alexj11324/LSP-SDK) owns the local runtime, model adapters, shared capability contracts and client libraries. Studio and Agent use the pinned SDK version; they do not maintain a duplicate runtime.

## Development plan

- [Full product and technical MVP plan (v0.1, canonical)](docs/MVP_PLAN.md)
- [Synchronized SDK plan](https://github.com/alexj11324/LSP-SDK/blob/main/docs/MVP_PLAN.md)

The MVP is complete only when the open-source SDK, Agent and Studio work end to end with real, reproducible cross-modal capabilities. Hosting and capability invocation are proposed commercial services.

## License

GPL-3.0; see [LICENSE](LICENSE). Third-party models, weights, datasets and dependencies retain their own licenses. Licensing decisions for separately deployed services require independent review.
