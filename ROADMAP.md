# Roadmap

Planned work that has been discussed but not started. See [CHANGELOG.md](CHANGELOG.md) for what has shipped.

## Merge into a single `campsitejs` package

**Status:** proposed (December 2026), not started.

Today the project publishes two packages: `basecampjs` (the engine and `camper` CLI) and `create-campsitejs` (the scaffolder behind `npm create campsitejs`). The brand is CampsiteJS, and the `campsitejs` name on npm is owned by the `foxgrove` account (it holds an old 0.0.7 scaffolder, superseded by `create-campsitejs`). Downloads are low (about 50–115 a month per package as of December 2026), so a rename affects few people.

**Constraint:** `npm create campsitejs` and `npm init campsitejs` always run a package named `create-campsitejs`. This is npm behavior and can't be changed.

**Recommended plan:**

1. Publish the engine as **`campsitejs` 0.2.0** (above the old 0.0.7).
2. Fold the scaffolder into it and replace the two separate scaffolders (`camper init` in basecampjs and `create-campsitejs`) with one command:
   - `camper new my-site` creates a project in a new folder
   - `camper init` sets up the current folder
   - both keep every no-prompt flag, `--json` output and AGENTS.md generation
3. Keep the `camper` and `campsite` bins, and add a `campsitejs` bin so `npx campsitejs new my-site` works.
4. Reduce `create-campsitejs` to a ~10-line shim that runs `campsitejs new`. Its dependency on `campsitejs` should accept any later version (e.g. `>=0.2.0`), so the shim never needs republishing and `npm create campsitejs@latest` keeps working.
   - Alternative: deprecate `create-campsitejs` and document `npx campsitejs@latest new my-site`.
5. Rename everywhere:
   - generated projects depend on `campsitejs`, and configs use `/** @type {import('campsitejs').Config} */`
   - the AGENTS.md guide (`src/agents.ts`) and the template AGENTS.md
   - READMEs, CI smoke tests and the test suite
   - the website docs (about 15 pages, plus `llms.txt`)
6. Deprecate `basecampjs` with a message pointing to `campsitejs`. Existing projects keep working on their pinned version. Add the one-line migration to the docs' upgrade guide.
7. Release order: publish `campsitejs`, then the `create-campsitejs` shim, then run `npm deprecate basecampjs "Renamed to campsitejs: npm install campsitejs"`.
8. Move known sites to `campsitejs`: campsitejs.dev (CampsiteWebsite) and tremblayag.

Verify the same way as 0.1.0: run the full test suite, build a project from packed tarballs outside the monorepo before publishing, and run an end-to-end test from npm after.

## Smaller follow-ups

- **Separate AVIF quality default.** `compressionSettings.quality` (80) applies to every format, but AVIF's scale is stricter, so full-size AVIFs can be as large as already-compressed JPEGs (6 of 11 photos on tremblayag). Use a lower default for AVIF (around 50–60), or allow per-format quality such as `quality: { avif: 55, webp: 80 }`.
- **CampsiteWebsite:** remove the stray `"install": "^0.13.0"` dependency in `package.json`.
- **Branches:** delete the merged `feat/*` branches on GitHub in both repos.
