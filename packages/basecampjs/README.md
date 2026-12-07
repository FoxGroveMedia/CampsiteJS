# basecampjs

The engine behind [CampsiteJS](https://campsitejs.dev), a cozy static site generator. It builds, serves and watches CampsiteJS sites, and provides the `camper` CLI.

**Starting a new site?** Run `npm create campsitejs@latest my-site` instead. It sets up a project that uses this package.

## Install

```bash
npm install basecampjs
```

## Commands

| Command | What it does |
| --- | --- |
| `camper dev` | Builds, serves at http://localhost:4173, rebuilds on every change and live-reloads open pages |
| `camper build` | Production build into `public/`. Exits 1 on errors |
| `camper check` | Validates the config and project. Exits 1 if anything needs fixing |
| `camper make:page about` | Creates `src/pages/about/index.njk` (served at `/about/`) |
| `camper agents` | Writes `AGENTS.md` and `CLAUDE.md` for AI coding agents |
| `camper --help` | Every command |

## Project layout

```
src/pages/        pages (the path is the URL)
src/layouts/      layouts
src/partials/     reusable snippets
src/collections/  JSON data available in every template
src/styles/       stylesheets, built to the site root (Tailwind included)
static/           assets copied as-is
public/           build output: deploy this folder
```

## What it does

- Nunjucks, Liquid, Mustache and Markdown pages, with nested layouts
- Stylesheets from `src/styles/`, with Tailwind CSS compiled automatically
- Responsive AVIF/WebP images with automatic `<picture>` and `srcset`, cached between builds
- Live reload, with build errors shown in the page
- Minifying, cache busting, `sitemap.xml` and `robots.txt`
- Clear errors and exit codes, and an `AGENTS.md` guide, so AI coding agents work reliably

## Configuration

```javascript
/** @type {import('basecampjs').Config} */
export default {
  siteName: "My Site",
  siteUrl: "https://example.com",
  compressPhotos: true
};
```

The `@type` comment gives your editor autocomplete for every option.

## Links

- Documentation: https://campsitejs.dev/docs
- Full docs for LLMs: https://campsitejs.dev/llms-full.txt
- Changelog: https://github.com/FoxGroveMedia/CampsiteJS/blob/main/CHANGELOG.md
- Source: https://github.com/FoxGroveMedia/CampsiteJS

MIT License
