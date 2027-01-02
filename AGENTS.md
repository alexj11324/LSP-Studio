# LSP Studio

## 第一性原理 · First-principles engineering

- **Delete and rebuild before patching.** Keep the desktop surface OpenFilm-only (never reopen retired `apps/studio/`), fix root causes rather than adding UI workarounds, and sweep sibling surfaces in the same pass.
- **Keep cross-repo contracts synchronized.** Derive frame counts (`17*n+5`, `124..345` @ 24 fps), resolutions, review JSON schemas, and audio tracks from `LSP-SDK`'s real contract; never hardcode single-duration assumptions.
- **Preserve strict latent-only and media boundaries.** Keep trajectory guides, clocks, and measurements in separate review overlays (`lsp-review.json`); never alter decoded model pixels or double-mix comparison audio (always keep one primary stereo soundtrack).
- **Verify end-to-end and land via Mergify.** Lock every defect with a deterministic `npm test` regression, run `node --check` + `npm test` locally, and merge through GitHub Actions CI and the Mergify merge queue.
