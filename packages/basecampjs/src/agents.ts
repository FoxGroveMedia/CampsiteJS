/**
 * AGENTS.md generator.
 *
 * Every CampsiteJS project gets an AGENTS.md (the cross-tool convention read by
 * Codex, Cursor, Copilot, Gemini, Claude Code and others) describing the project's
 * commands, folders and rules, so AI coding agents work correctly on the first try.
 *
 * Keep packages/create-campsitejs/template/AGENTS.md in sync with
 * agentsGuide({ packageManager: "npm" }). A test enforces it.
 */

export type PackageManager = "npm" | "pnpm" | "yarn" | "bun";

export interface AgentsGuideOptions {
  packageManager?: PackageManager | string;
  /** Whether the project uses Tailwind CSS (compiled by camper from src/styles/). */
  tailwind?: boolean;
  /** The main stylesheet source and the URL it's served at. Default: src/styles/style.css → /style.css */
  stylesheet?: { input: string; output: string };
}

/** How to run a package.json script with each package manager. */
export function runScript(pm: string, script: string): string {
  return pm === "npm" ? `npm run ${script}` : `${pm} run ${script}`;
}

/** How to run the local `camper` CLI with each package manager. */
export function runCamper(pm: string, args: string): string {
  switch (pm) {
    case "pnpm": return `pnpm exec camper ${args}`;
    case "yarn": return `yarn camper ${args}`;
    case "bun": return `bunx camper ${args}`;
    default: return `npx camper ${args}`;
  }
}

export function agentsGuide(options: AgentsGuideOptions = {}): string {
  const pm = options.packageManager || "npm";
  const tailwind = options.tailwind !== false;
  const sheet = options.stylesheet || { input: "src/styles/style.css", output: "/style.css" };
  const run = (s: string) => runScript(pm, s);
  const camper = (a: string) => runCamper(pm, a);

  return `# AGENTS.md

This is a [CampsiteJS](https://campsitejs.dev) static site. The build engine is the \`basecampjs\` package and its CLI is \`camper\`. These notes are for AI coding agents and the people working with them.

## Commands

| Command | What it does |
| --- | --- |
| \`${run("dev")}\` | Dev server at http://localhost:4173 that rebuilds on every change and live-reloads open pages (build errors appear in the page). Skips minifying and image compression. |
| \`${run("build")}\` | Production build into \`public/\`. Exits non-zero if the build fails. |
| \`${camper("check")}\` | Validates the config and project structure. Exits 1 if anything needs fixing. |
| \`${camper("make:page about")}\` | Creates \`src/pages/about/index.njk\` (served at \`/about/\`). Nested: \`make:page services/soil\`. Add \`--flat\` for \`src/pages/about.njk\` (\`/about.html\`). Also: \`make:layout\`, \`make:partial\`, \`make:collection\`, \`make:post\`, \`make:component\`. |
| \`${camper("--help")}\` | Lists every command. |

After changing anything, run \`${run("build")}\` and confirm it exits 0 with no warnings.

## Folders

| Path | What goes here |
| --- | --- |
| \`src/pages/\` | Pages. The file path is the URL: \`src/pages/about/index.njk\` → \`/about/\` (preferred, clean URLs) and \`src/pages/about.njk\` → \`/about.html\`. Supports \`.njk\`, \`.md\`, \`.liquid\`, \`.mustache\` and \`.html\`. |
| \`src/layouts/\` | Layouts. A page picks one with \`layout: base.njk\` in its front matter. |
| \`src/partials/\` | Reusable snippets: \`{% include "header.njk" %}\`. |
| \`src/styles/\` | Stylesheets. Each \`.css\` file here is built to the site root on every build: \`src/styles/style.css\` → \`/style.css\`. Files starting with \`_\` are partials for \`@import\`. |
| \`src/collections/\` | JSON data. \`src/collections/team.json\` is available in every template as \`collections.team\` (and \`team\`). \`site.json\` adds keys to \`site\` (\`site.phone\`). Don't name a collection \`page\`, \`frontmatter\`, \`collections\`, \`content\`, \`title\` or \`isActive\`: those stay built-in and the build warns. |
| \`static/\` | Static assets copied as-is to the site root: \`static/images/logo.svg\` → \`/images/logo.svg\`. |
| \`public/\` | **Build output. Generated, never edit.** Deleted and rebuilt on every build. Deploy this folder. |
| \`campsite.config.js\` | Site settings: \`siteName\`, \`siteUrl\`, minifying, image compression, template engine hooks. |

## Rules

- Never edit files in \`public/\`. Change the source in \`src/\` or \`static/\` and rebuild.
- Put images, fonts, scripts and other static files in \`static/\` and link to them with root-relative URLs, like \`/images/photo.jpg\`.${tailwind ? `
- Styles: this project uses Tailwind. Use Tailwind classes in templates, and put custom CSS in \`${sheet.input}\`. \`camper build\` and \`camper dev\` compile it to \`${sheet.output}\`; there is no separate CSS command, and no CSS file belongs in \`static/\`.` : ""}
- Shared data (navigation, contact details, prices, team members) belongs in \`src/collections/*.json\`, not hardcoded in several templates.
- Set \`siteUrl\` in \`campsite.config.js\` before deploying. The build warns while it's still \`https://example.com\`.

## Templates (Nunjucks by default)

Available in every page and layout:

- \`page.*\`: the current page's front matter, plus \`page.path\` (its URL). \`frontmatter.*\` is an older alias for the same object; use \`page\`.
- \`site.name\`, \`site.config\`: values from \`campsite.config.js\`, plus any keys in \`src/collections/site.json\`
- \`collections.*\`: every JSON file in \`src/collections/\`
- \`content\`: inside a layout, the rendered page. Output it with \`{{ content | safe }}\`.
- \`{{ item.url | isActive(page.path) }}\`: true for the current page's URL, for navigation menus

Page front matter:

\`\`\`yaml
---
title: About us
description: Used for the meta description and social cards.
layout: base.njk
markdown: true   # optional: also render a .njk or .html page as Markdown
---
\`\`\`

Nested layouts: a layout can set its own \`layout:\` in front matter to wrap itself in a parent layout. Nunjucks layouts can also use \`{% extends "base.njk" %}\` with blocks.

Custom Nunjucks filters and globals go in \`campsite.config.js\`:

\`\`\`js
hooks: {
  nunjucksEnv(env) {
    env.addFilter("upper", (s) => String(s).toUpperCase());
  }
}
\`\`\`

## Images

With \`compressPhotos: true\`, production builds create AVIF/WebP versions of the JPEG and PNG files in \`static/\`, in several widths (640, 1280 and 1920px by default, never larger than the original), and wrap each local \`<img>\` in a \`<picture>\` element with \`srcset\`, so browsers download the smallest file that fits. Use plain \`<img src="/images/photo.jpg" alt="…">\` tags. For an image that isn't full-width, add a \`sizes\` attribute, e.g. \`sizes="(min-width: 1024px) 50vw, 100vw"\`. Add \`data-no-picture\` to an \`<img>\` to skip it. Generated images are cached in \`node_modules/.cache/campsite\`, so only new or changed photos are re-encoded.

Docs: https://campsitejs.dev/docs · Agent guide: https://campsitejs.dev/docs/ai-agents · Full docs for LLMs: https://campsitejs.dev/llms-full.txt
`;
}

/** CLAUDE.md that imports AGENTS.md, so Claude Code and AGENTS.md-aware tools share one file. */
export const CLAUDE_MD = `@AGENTS.md
`;
