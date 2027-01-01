# LSP Studio

Agent-native platform for developing, validating and deploying reusable AI model capabilities through Latent Space Programming (LSP).

> Build new AI capabilities without training new models.

## LSP Studio Editor for macOS

Open one of the three included comparisons and use the chat panel on the right. In 港口烟花, try `跳到第 62 帧`, then `把西侧天空的噪声强度改为 0.82`. Review the proposed change, apply it, and export the validated SDK inputs as JSON. You can undo a change from its message.

The desktop app uses [OpenFilm's editor, timeline and chat components](https://github.com/openfilm/openfilm/tree/e5d80d05a806511596d98d7f727a4e4ce8b1c137/apps/desktop). The default commands run locally. Codex and Claude Code are optional and use their respective installed, signed-in CLIs. Each example has its own draft. The preview shows previously rendered footage. Editing a draft does not run a GPU job.

### Build and test

Use an Apple silicon Mac with Xcode, Node.js 24, GitHub CLI, uv, FFmpeg and ffprobe. Place [LSP-SDK](https://github.com/alexj11324/LSP-SDK) next to this repository or set `LSP_SDK` to its checkout. The build reads the commit in [services/sdk/revision](services/sdk/revision). The first build downloads and checks the pinned OpenFilm source archive.

```sh
npm ci
npm run package:editor
npm test
STUDIO_PATH="$PWD/out/LSP Studio Editor-darwin-arm64/LSP Studio Editor.app/Contents/MacOS/LSP Studio Editor" npm run test:editor
```

Open `out/LSP Studio Editor-darwin-arm64/LSP Studio Editor.app` for local use. The renderer in `.build/editor` runs inside the desktop host with its local editing service. The separate `npm run package` target builds the earlier review app.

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
