# LSP Studio

Agent-native platform for developing, validating and deploying reusable AI model capabilities through Latent Space Programming (LSP).

> Build new AI capabilities without training new models.

**Status:** MVP planning; implementation and real GPU validation are pending.

## MVP scope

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
