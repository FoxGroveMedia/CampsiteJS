![NPM Version](https://img.shields.io/npm/v/create-campsitejs?color=3eb812)
![repo size](https://img.shields.io/github/repo-size/FoxGroveMedia/CampsiteJS.svg?color=3eb812)
![License MIT](https://img.shields.io/badge/license-MIT-brightgreen.svg?color=3eb812)
![Monthly Downloads](https://img.shields.io/npm/dm/create-campsitejs?color=3eb812)
![docs](https://img.shields.io/website?url=https%3A%2F%2Fcampsitejs.dev&up_message=online&label=docs&color=3eb812)
![Tests](https://github.com/FoxGroveMedia/CampsiteJS/actions/workflows/test.yml/badge.svg)

# ⛺ CampsiteJS - A Cozy Static Site Generator
Welcome to CampsiteJS, the static site generator that feels like a weekend in the woods. Pack light, pitch fast, and ship sites with a cozy developer experience.

> **Please Note:** CampsiteJS is in active development. While it's stable for many use cases, some features are still being refined. Your feedback and contributions are warmly welcomed, as I stumble through the forest with my headlights on!
>
> ~**Chris**

![CampsiteJS screenshot](https://cdn.foxgrove.media/csjs/screenshot.jpg)

## 🗺️ Trail Map
- packages/basecampjs — the build/dev/serve engine
- packages/create-campsitejs — scaffolder invoked via `npm create campsitejs@latest` (or `npx create-campsitejs@latest`)

## 🏕️ Why Camp With Us?
- Quick setup: new sites in a few prompts, or one command with no prompts at all
- AI-agent friendly: every project ships an `AGENTS.md`, commands exit non-zero on problems, and `--json` output for scripts
- Flexible templating: Mustache, Markdown, Nunjucks, Liquid, optional Vue/Alpine sprinkles
- Friendly defaults: warm colors, simple layouts, and Tailwind-ready styles
- Batteries included: dev server with live reload, built-in Tailwind CSS (no extra scripts), responsive image compression with automatic `<picture>`/`srcset`, and static output to `public/`

## 🚀 Fast Start (New Site)
```
npm create campsitejs@latest my-campsite-name
```
- Choose your site name when prompted
- Select to include Markdown + Frontmatter support (yes/no)
- Choose your template languages (Mustache/Nunjucks/Liquid)
- Choose to include JS framework support (Vue/Alpine/None)
- Choose whether to install Tailwind CSS (yes/no)
- Choose to enable cache busting for CSS/JS assets (yes/no)
- Choose to enable HTML/CSS minification (yes/no)
- Choose your package manager (npm/yarn/pnpm/bun)
- Then choose to install dependencies right away (yes/no)

### No prompts (CI, scripts, AI coding agents)
Pass `--yes` to accept defaults, plus any flags you want to change. Prompts are also skipped automatically when no one can answer them (CI or a non-interactive shell).
```
npm create campsitejs@latest my-site -- --yes
npx create-campsitejs@latest my-site --yes --no-tailwind --js alpine --pm pnpm
npx create-campsitejs@latest my-site --json   # JSON summary on stdout
```
Run `npx create-campsitejs@latest --help` for every option.

Then navigate to your new campsite folder:
```
cd my-campsite-name
npm run dev
```
- Swap `_gitignore` to `.gitignore` is handled automatically by the scaffolder

## 🌎 Global CLI Install
Install once and use the `camper` commands anywhere:
```
npm install -g basecampjs
camper dev    # watch, rebuild, and serve
camper build  # production build into public/
camper serve  # serve the existing public/ folder
```
- `campsite` is kept as an alias to `camper`
- Prefer `npx camper ...` if you do not want a global install
- Full docs: https://campsitejs.dev/docs

## 🛠️ Working in This Repo
```
pnpm install
cd campsite01
pnpm install
pnpm run dev
```
- Runs the sample site using the local basecampjs build
- Scripts: `pnpm run build` (clean production ready build to public/), `pnpm run serve` (serve existing public/)
- HTML/CSS minification, you can enable it in `campsite.config.js`
- Responsive image compression (WebP/AVIF in several widths) with automatic `<picture>`/`srcset`: enable `compressPhotos` in `campsite.config.js`

## 🚦 CampsiteJS Commands
- `npx camper init` — scaffold config, folders, and starter files in cwd
- `npx camper dev` — watch `src/` and `static/`, rebuild, serve from `public/`, and live-reload open pages (CSS swaps in place; build errors show in the page)
- `npx camper build` — clean build to `public/`
- `npx camper preview` — build then serve the production output
- `npx camper serve` — serve an existing `public/`
- `npx camper list` — list pages, layouts, components, collections
- `npx camper clean` — remove the build output directory
- `npx camper check` — validate config and project structure (exits 1 if there are problems)
- `npx camper agents` — add `AGENTS.md` + `CLAUDE.md` for AI coding agents (`--force` regenerates)
- `npx camper upgrade` — update CampsiteJS/basecampjs dependencies
- `npx camper make:page <name>` — add `src/pages/<name>/index.njk`, served at `/<name>/` (nested names like `services/soil` work; `--flat` creates `src/pages/<name>.njk` → `/<name>.html`)
- `npx camper make:post <name>` — add a blog post in `src/pages/blog/<name>/`
- `npx camper make:layout <name>` — add a layout in `src/layouts/`
- `npx camper make:component <name>` — add a component in `src/components/`
- `npx camper make:partial <name>` — add a partial in `src/partials/`
- `npx camper make:collection <name>` — add a JSON collection in `src/collections/`

Tip: the `make:` generators accept a comma-separated list to create several items at once (e.g., `npx camper make:page about,team,contact`).

Read more guides and examples: https://campsitejs.dev/docs

## 🗂️ Project Layout
- packages/create-campsitejs — CLI that copies the starter template and installs deps
- packages/basecampjs — exposes `camper dev|build|serve` (with `campsite` kept as an alias)
- projects use `src/` for source, `static/` for static assets (copied as-is), and `public/` for build output (Laravel Valet/Herd friendly). The build refuses configs where these overlap.

## 🔥 Core Concepts
- Config: `campsite.config.js` controls `siteName`, `srcDir`, `outDir`, engines, integrations.
- Pages: Markdown with frontmatter or `.njk` templates; other files copy through.
- Layouts: Nunjucks defaults with a base layout and content block. Layouts can nest: set `layout:` in a layout's own front matter (any engine), or use Nunjucks `{% extends %}`.
- Dev loop: file watcher rebuilds on change and live-reloads the browser; output served from `public/`.
- Stylesheets: every `.css` file in `src/styles/` is built to the site root (`src/styles/style.css` → `/style.css`; `_partials.css` are skipped). Files that `@import "tailwindcss"` are compiled with the project's Tailwind CLI, so there are no separate CSS scripts. Override with the `styles` option, or set `styles: false`.
- Editor support: add `/** @type {import('basecampjs').Config} */` above `export default` in `campsite.config.js` for autocomplete.
- Template data: `page.*` (front matter, plus `page.path`), `site.*` (config, plus `src/collections/site.json`), and `collections.*`. Each collection is also a top-level variable unless its name is reserved (`page`, `frontmatter`, `collections`, `content`, `title`, `isActive`); built-ins always win and the build warns about clashes. `frontmatter` is an alias of `page`.
- Partials: reusable snippets in `src/partials/`.
- Static assets: basecamp copies files from `static/` (default) or your `staticDir` into the output root on build.
- Images: with `compressPhotos: true`, production builds create WebP/AVIF versions in several widths (`compressionSettings.widths`, default `[640, 1280, 1920]`, never upscaled) and wrap local `<img>` tags in `<picture>` with `srcset`/`sizes`. Set `sizes` on an `<img>` (or `compressionSettings.sizes`) for images that aren't full-width. Generated images are cached in `node_modules/.cache/campsite`, so rebuilds only encode new or changed photos. Opt out per image with `data-no-picture`, or globally with `compressionSettings.pictureElements: false`.
- AI agents: `AGENTS.md` in each project documents commands, folders and rules. Full docs for LLMs: https://campsitejs.dev/llms-full.txt
- Cache busting: enable `cacheBustAssets: true` in config to add content hashes to CSS/JS filenames (e.g., `style.css` → `style-a7e4fj3f9g.css`) and automatically update HTML references on build.

## 📜 Changelog
See [CHANGELOG.md](CHANGELOG.md). Upgrading from 0.0.x: [Upgrading to 0.1.0](https://campsitejs.dev/docs/getting-started/upgrading).

## 🤝 Contributing
Pull up a camp chair and open a PR. Keep it cozy, documented, and easy to extend.
