# Changelog

All notable changes to CampsiteJS: the `basecampjs` engine and the `create-campsitejs` scaffolder. Both packages share version numbers from 0.1.0 on.

## 0.1.0

The first release with a stable baseline. Upgrading from 0.0.x: see [Upgrading to 0.1.0](https://campsitejs.dev/docs/getting-started/upgrading).

### Added

- **Built-in stylesheets and Tailwind.** Every `.css` file in `src/styles/` is built to the site root (`src/styles/style.css` → `/style.css`); `_partials.css` are skipped. Files that import Tailwind (v4 or v3) are compiled with the project's own Tailwind CLI, minified in production builds. `camper dev` rebuilds them on every change. Remap names or turn the step off with the new `styles` option. `camper check` lists stylesheets and reports a missing Tailwind CLI.
- **Live reload** in `camper dev`: pages reload after each rebuild, CSS-only changes swap stylesheets without reloading, and build errors appear in an in-page banner.
- **Responsive images.** With `compressPhotos`, production builds also generate the widths in `compressionSettings.widths` (default `[640, 1280, 1920]`, never upscaled) and list them in each `<source>`'s `srcset`, with `sizes` from the `<img>`, `compressionSettings.sizes`, or `100vw`. Photos are auto-rotated from EXIF data.
- **Image build cache** in `node_modules/.cache/campsite/images`: unchanged photos are copied instead of re-encoded, and stale entries are pruned.
- **`Config` type and `defineConfig()`** for editor autocomplete in `campsite.config.js` (`/** @type {import('basecampjs').Config} */`). New projects include the comment.
- `make:page` and `make:post` print the URL of each new page.
- READMEs on npm for both packages.

### Changed

- **`make:page about` creates `src/pages/about/index.njk`** (served at `/about/`). Nested names such as `services/soil` work. `--flat` creates `src/pages/about.njk` (`/about.html`) as before. Same for `make:post`.
- **Collections can no longer replace built-in template variables.** `page`, `frontmatter`, `collections`, `content`, `title` and `isActive` always mean the built-in values; a collection with one of those names is available as `collections.<name>`, and the build and `camper check` warn. `site.json` extends `site` (`site.phone`), while `site.config` is always the real config.
- `frontmatter` is an alias of `page` in page bodies as well as layouts.
- New projects no longer have `build:css`/`dev:css`/`prebuild` scripts or `npm-run-all`; `npm run dev` and `npm run build` run `camper` directly. The template stylesheet is `src/styles/style.css`.
- Template errors name the file (`src/pages/about/index.njk: [Line 4, Column 3] …`) instead of "(unknown path)".
- The dev and preview server send correct types for AVIF, WOFF/WOFF2, PDF, XML, video and audio files.
- Generated page titles read naturally (`soil-testing` → "Soil testing").

### Upgrading from 0.0.x

1. `npm install basecampjs@^0.1.0` (0.0.x versions never upgrade automatically).
2. If you compile Tailwind with `build:css`/`dev:css` scripts: rename `src/styles/tailwind.css` to `src/styles/style.css` (or set `styles: { "style.css": "src/styles/tailwind.css" }`), set `"dev": "camper dev"` and `"build": "camper build"`, remove the CSS scripts and `npm-run-all`, and delete `static/style.css`.
3. Run `npm run build` and `npx camper check`, and follow any warnings.

## 0.0.27

### Removed

- `camper add:template`. Its template repository never existed, so the command always failed. Running it now explains that starter templates aren't available.

## 0.0.26

### Added

- Non-interactive project creation: `create-campsitejs --yes`, `--json`, and a flag for every prompt. Prompts are skipped automatically in CI and non-interactive shells.
- `AGENTS.md` and `CLAUDE.md` in every new project; `camper agents` adds them to existing projects.
- Automatic `<picture>` tags that serve the generated AVIF/WebP images (`compressionSettings.pictureElements`).
- Nested layouts: a layout can set `layout:` in its own front matter.
- Config validation: builds refuse an `outDir` that equals `staticDir`, is the project root, or contains `srcDir`, and warn while `siteUrl` is `example.com`.

### Changed

- The default folders are `src/` (source), `static/` (static assets) and `public/` (build output).
- `camper build` and `camper check` exit with code 1 on problems, with a one-line message.
- A broken `campsite.config.js` is an error instead of silently falling back to defaults.
- Importing `basecampjs` as a library no longer runs the CLI.
