# create-campsitejs

Create a new [CampsiteJS](https://campsitejs.dev) site, a cozy static site generator.

```bash
npm create campsitejs@latest my-site
cd my-site
npm run dev
```

Your site is running at http://localhost:4173 with live reload.

## No prompts (CI, scripts and AI coding agents)

```bash
npx create-campsitejs@latest my-site --yes
npx create-campsitejs@latest my-site --yes --no-tailwind --js alpine --pm pnpm
npx create-campsitejs@latest my-site --yes --json   # machine-readable summary
```

Prompts are skipped automatically in CI and non-interactive shells. Run `npx create-campsitejs@latest --help` for every flag.

## What you get

```
my-site/
  src/                pages, layouts, partials, collections, styles
  static/             assets copied as-is
  campsite.config.js  site settings
  AGENTS.md           guide for AI coding agents
  CLAUDE.md           points Claude Code at AGENTS.md
```

Tailwind CSS is set up by default and compiled by the build itself, so there are no extra CSS scripts.

## Links

- Documentation: https://campsitejs.dev/docs
- Changelog: https://github.com/FoxGroveMedia/CampsiteJS/blob/main/CHANGELOG.md
- Source: https://github.com/FoxGroveMedia/CampsiteJS

MIT License
