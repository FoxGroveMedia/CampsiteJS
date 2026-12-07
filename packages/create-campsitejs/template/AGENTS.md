# AGENTS.md

This is a [CampsiteJS](https://campsitejs.dev) static site. The build engine is the `basecampjs` package and its CLI is `camper`. These notes are for AI coding agents and the people working with them.

## Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Dev server at http://localhost:4173 that rebuilds on every change. Skips minifying and image compression. |
| `npm run build` | Production build into `public/`. Exits non-zero if the build fails. |
| `npx camper check` | Validates the config and project structure. Exits 1 if anything needs fixing. |
| `npx camper make:page about` | Creates `src/pages/about.njk` (served at `/about.html`). Also: `make:layout`, `make:partial`, `make:collection`, `make:post`, `make:component`. |
| `npx camper --help` | Lists every command. |

After changing anything, run `npm run build` and confirm it exits 0 with no warnings.

## Folders

| Path | What goes here |
| --- | --- |
| `src/pages/` | Pages. The file path is the URL: `src/pages/about.njk` → `/about.html`, and `src/pages/about/index.njk` → `/about/` (use folders for clean URLs). Supports `.njk`, `.md`, `.liquid`, `.mustache` and `.html`. |
| `src/layouts/` | Layouts. A page picks one with `layout: base.njk` in its front matter. |
| `src/partials/` | Reusable snippets: `{% include "header.njk" %}`. |
| `src/collections/` | JSON data. `src/collections/team.json` is available in every template as `collections.team` (and `team`). |
| `static/` | Static assets copied as-is to the site root: `static/images/logo.svg` → `/images/logo.svg`. |
| `public/` | **Build output. Generated, never edit.** Deleted and rebuilt on every build. Deploy this folder. |
| `campsite.config.js` | Site settings: `siteName`, `siteUrl`, minifying, image compression, template engine hooks. |

## Rules

- Never edit files in `public/`. Change the source in `src/` or `static/` and rebuild.
- Put images, fonts, scripts and other static files in `static/` and link to them with root-relative URLs, like `/images/photo.jpg`.
- Styles: edit `src/styles/tailwind.css`. It compiles to `static/style.css`, which is generated, so don't edit it directly.
- Shared data (navigation, contact details, prices, team members) belongs in `src/collections/*.json`, not hardcoded in several templates.
- Set `siteUrl` in `campsite.config.js` before deploying. The build warns while it's still `https://example.com`.

## Templates (Nunjucks by default)

Available in every page and layout:

- `page.*`: the current page's front matter, plus `page.path` (its URL)
- `site.name`, `site.config`: values from `campsite.config.js`
- `collections.*`: every JSON file in `src/collections/`
- `content`: inside a layout, the rendered page. Output it with `{{ content | safe }}`.
- `{{ item.url | isActive(page.path) }}`: true for the current page's URL, for navigation menus

Page front matter:

```yaml
---
title: About us
description: Used for the meta description and social cards.
layout: base.njk
markdown: true   # optional: also render a .njk or .html page as Markdown
---
```

Nested layouts: a layout can set its own `layout:` in front matter to wrap itself in a parent layout. Nunjucks layouts can also use `{% extends "base.njk" %}` with blocks.

Custom Nunjucks filters and globals go in `campsite.config.js`:

```js
hooks: {
  nunjucksEnv(env) {
    env.addFilter("upper", (s) => String(s).toUpperCase());
  }
}
```

## Images

With `compressPhotos: true`, production builds create AVIF/WebP versions of the JPEG and PNG files in `static/` and wrap each local `<img>` in a `<picture>` element that serves them. Use plain `<img src="/images/photo.jpg" alt="…">` tags. Add `data-no-picture` to an `<img>` to skip it.

Docs: https://campsitejs.dev/docs · Agent guide: https://campsitejs.dev/docs/ai-agents · Full docs for LLMs: https://campsitejs.dev/llms-full.txt
