import { existsSync, readFileSync } from "fs";
import { readFile, readdir, rm, writeFile } from "fs/promises";
import { basename, dirname, extname, join, relative, resolve } from "path";
import { loadConfig, getConfigIssues, getVersion } from "./config.js";
import { agentsGuide, CLAUDE_MD } from "./agents.js";
import { ensureDir, walkFiles } from "./utils/fs.js";
import { slugify, formatDate } from "./utils/paths.js";
import { kolor } from "./utils/logger.js";
import { loadData } from "./build/data.js";
import { getCollectionWarnings } from "./build/pages.js";
import { resolveStyleEntries, findTailwindCli, describeStyleEntry, TAILWIND_INSTALL_HINT } from "./build/styles.js";
const cwd = process.cwd();
/**
 * Detect the user's preferred package manager.
 * Priority:
 *  1. packageManager field in an existing package.json (Corepack style)
 *  2. npm_config_user_agent environment variable (set by npm/pnpm/yarn/bun)
 *  3. Default to npm
 */
function detectPackageManager(dir = cwd) {
    // 1. Check for explicit packageManager field (Corepack / modern workflows)
    try {
        const pkgPath = join(dir, "package.json");
        if (existsSync(pkgPath)) {
            const raw = readFileSync(pkgPath, "utf8");
            const pkg = JSON.parse(raw);
            if (typeof pkg.packageManager === "string") {
                const pm = pkg.packageManager.split("@")[0];
                if (["npm", "pnpm", "yarn", "bun"].includes(pm)) {
                    return pm;
                }
            }
        }
    }
    catch {
        // ignore parse errors
    }
    // 2. Check the user agent (most reliable when run via npx / pnpm dlx / bunx / yarn dlx)
    const ua = process.env.npm_config_user_agent || "";
    if (ua.startsWith("pnpm/"))
        return "pnpm";
    if (ua.startsWith("yarn/"))
        return "yarn";
    if (ua.startsWith("bun/"))
        return "bun";
    // 3. Fallback
    return "npm";
}
/**
 * Initialize a new Campsite project
 */
export async function init() {
    const targetDir = cwd;
    console.log(kolor.cyan(kolor.bold("🏕️  Initializing Campsite in current directory...")));
    // Check if already initialized
    if (existsSync(join(targetDir, "campsite.config.js"))) {
        console.log(kolor.yellow("⚠️  This directory already has a campsite.config.js file."));
        console.log(kolor.dim("Run 'camper dev' to start developing.\n"));
        return;
    }
    // Create basic structure
    const dirs = [
        join(targetDir, "src", "pages"),
        join(targetDir, "src", "layouts"),
        join(targetDir, "static")
    ];
    for (const dir of dirs) {
        await ensureDir(dir);
    }
    // Create basic config file
    const configContent = `/** @type {import('basecampjs').Config} */
export default {
  siteName: "My Campsite",
  siteUrl: "https://example.com", // set to your real domain before deploying
  srcDir: "src",       // pages, layouts, partials, collections
  staticDir: "static", // static assets, copied as-is
  outDir: "public",    // build output (generated; deploy this folder)
  templateEngine: "nunjucks",
  frontmatter: true,
  integrations: {
    nunjucks: true,
    liquid: false,
    mustache: false,
    vue: false,
    alpine: false
  }
};
`;
    await writeFile(join(targetDir, "campsite.config.js"), configContent, "utf8");
    // Create basic layout
    const layoutContent = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>{{ title or site.name }}</title>
  <link rel="stylesheet" href="/style.css">
</head>
<body>
  {% block content %}
  {{ content | safe }}
  {% endblock %}
</body>
</html>
`;
    await writeFile(join(targetDir, "src", "layouts", "base.njk"), layoutContent, "utf8");
    // Create sample page
    const pageContent = `---
layout: base.njk
title: Welcome to Campsite
---

# Welcome to Campsite! 🏕️

Your cozy static site is ready to build.

## Get Started

- Run \`camper dev\` to start developing
- Edit pages in \`src/pages/\`
- Customize layouts in \`src/layouts/\`

Happy camping! 🌲🦊
`;
    await writeFile(join(targetDir, "src", "pages", "index.md"), pageContent, "utf8");
    // Create basic CSS
    const cssContent = `* {
  margin: 0;
  padding: 0;
  box-sizing: border-box;
}

body {
  font-family: system-ui, -apple-system, sans-serif;
  line-height: 1.6;
  padding: 2rem;
  max-width: 800px;
  margin: 0 auto;
}

h1 { color: #2d5016; margin-bottom: 1rem; }
h2 { color: #4a7c2c; margin-top: 1.5rem; }
`;
    await writeFile(join(targetDir, "static", "style.css"), cssContent, "utf8");
    // Create .gitignore
    const gitignoreContent = `node_modules/
public/
.DS_Store
`;
    await writeFile(join(targetDir, ".gitignore"), gitignoreContent, "utf8");
    // Create package.json
    const packageJson = {
        name: basename(targetDir),
        version: "0.0.1",
        type: "module",
        scripts: {
            dev: "camper dev",
            build: "camper build",
            serve: "camper serve",
            preview: "camper preview"
        },
        dependencies: {
            basecampjs: `^${await getVersion()}`
        }
    };
    await writeFile(join(targetDir, "package.json"), JSON.stringify(packageJson, null, 2), "utf8");
    // Detect package manager (prefers user agent, falls back to existing package.json)
    const pm = detectPackageManager(targetDir);
    // For pnpm users, create modern config files so native dependencies (like sharp) work out of the box
    if (pm === "pnpm") {
        await writeFile(join(targetDir, ".npmrc"), "allowedBuilds=sharp\n", "utf8");
        const workspaceContent = `onlyBuiltDependencies:\n  - sharp\n`;
        await writeFile(join(targetDir, "pnpm-workspace.yaml"), workspaceContent, "utf8");
    }
    // Guide for AI coding agents (and humans): commands, folders, rules
    await writeAgentFiles(targetDir, { packageManager: pm, tailwind: false });
    console.log(kolor.green("✅ Campsite initialized successfully!\n"));
    const installCmd = pm === "bun" ? "bun install" : `${pm} install`;
    console.log(kolor.bold("Next steps:"));
    console.log(kolor.dim(`  1. Install dependencies: ${installCmd}`));
    if (pm === "pnpm") {
        console.log(kolor.dim("     (Created .npmrc + pnpm-workspace.yaml so native dependencies like sharp work automatically)"));
    }
    console.log(kolor.dim("  2. Start developing: camper dev"));
    console.log(kolor.dim("  AGENTS.md describes the project for AI coding agents.\n"));
}
/** Detect whether a project compiles Tailwind CSS. */
function usesTailwind(dir) {
    if (existsSync(join(dir, "src", "styles", "tailwind.css")) || existsSync(join(dir, "src", "styles", "style.css")))
        return true;
    try {
        const pkg = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
        return Boolean(pkg.dependencies?.tailwindcss || pkg.devDependencies?.tailwindcss);
    }
    catch {
        return false;
    }
}
/**
 * Write AGENTS.md (and a CLAUDE.md that imports it). Existing files are kept
 * unless `overwrite` is true. Returns the files written.
 */
export async function writeAgentFiles(dir, options = {}) {
    const written = [];
    const agentsPath = join(dir, "AGENTS.md");
    if (options.overwrite || !existsSync(agentsPath)) {
        await writeFile(agentsPath, agentsGuide(options), "utf8");
        written.push("AGENTS.md");
    }
    const claudePath = join(dir, "CLAUDE.md");
    if (!existsSync(claudePath)) {
        await writeFile(claudePath, CLAUDE_MD, "utf8");
        written.push("CLAUDE.md");
    }
    return written;
}
/**
 * `camper agents`: add or refresh AGENTS.md for AI coding agents.
 */
export async function agents(force = false) {
    if (!existsSync(join(cwd, "campsite.config.js"))) {
        console.log(kolor.red("❌ Not in a Campsite project directory (no campsite.config.js)"));
        process.exitCode = 1;
        return;
    }
    const config = await loadConfig(cwd).catch(() => null);
    const entries = config ? resolveStyleEntries(config, cwd) : [];
    const main = entries.find((entry) => entry.tailwind) || entries[0];
    const written = await writeAgentFiles(cwd, {
        packageManager: detectPackageManager(cwd),
        tailwind: entries.length > 0 ? entries.some((entry) => entry.tailwind) : usesTailwind(cwd),
        stylesheet: main ? { input: relative(cwd, main.input), output: `/${main.output}` } : undefined,
        overwrite: force
    });
    if (written.length === 0) {
        console.log(kolor.yellow("AGENTS.md and CLAUDE.md already exist. Run 'camper agents --force' to regenerate AGENTS.md."));
        return;
    }
    written.forEach((file) => console.log(kolor.green(`✅ Wrote ${file}`)));
    console.log(kolor.dim("AI coding agents (Claude Code, Codex, Cursor, Copilot…) read these automatically.\n"));
}
/**
 * Clean the build output directory
 */
export async function clean() {
    const config = await loadConfig(cwd);
    const outDir = resolve(cwd, config.outDir || "public");
    if (!existsSync(outDir)) {
        console.log(kolor.dim(`Nothing to clean. ${outDir} does not exist.`));
        return;
    }
    console.log(kolor.cyan(`🧹 Cleaning ${relative(cwd, outDir)}...`));
    await rm(outDir, { recursive: true, force: true });
    console.log(kolor.green(`✅ Cleaned ${relative(cwd, outDir)}\n`));
}
/**
 * Check project configuration and structure
 */
export async function check() {
    console.log(kolor.cyan(kolor.bold("🔍 Checking Campsite project...\n")));
    let hasIssues = false;
    // Check if campsite.config.js exists
    const configPath = join(cwd, "campsite.config.js");
    if (!existsSync(configPath)) {
        console.log(kolor.red("❌ campsite.config.js not found"));
        console.log(kolor.dim("   Run 'camper init' to initialize a project\n"));
        hasIssues = true;
    }
    else {
        console.log(kolor.green("✅ campsite.config.js found"));
    }
    // Load and validate config
    let config;
    try {
        config = await loadConfig(cwd);
    }
    catch (err) {
        console.log(kolor.red(`❌ ${err instanceof Error ? err.message : String(err)}`));
        console.log(kolor.yellow("\n⚠️  Fix campsite.config.js, then run 'camper check' again.\n"));
        process.exitCode = 1;
        return;
    }
    const { errors: configErrors, warnings: configWarnings } = getConfigIssues(config, cwd);
    configErrors.forEach((error) => console.log(kolor.red(`❌ ${error}`)));
    configWarnings.forEach((warning) => console.log(kolor.yellow(`⚠️  ${warning}`)));
    if (configErrors.length > 0)
        hasIssues = true;
    const srcDir = resolve(cwd, config.srcDir || "src");
    const pagesDir = join(srcDir, "pages");
    const layoutsDir = join(srcDir, "layouts");
    const publicDir = resolve(cwd, config.staticDir || "static");
    const collectionData = await loadData([join(srcDir, "data"), join(srcDir, "collections")]);
    getCollectionWarnings(collectionData, config).forEach((warning) => console.log(kolor.yellow(`⚠️  ${warning}`)));
    // Stylesheets built from src/styles/ (or the `styles` option)
    const styleEntries = resolveStyleEntries(config, cwd);
    for (const entry of styleEntries) {
        if (!existsSync(entry.input)) {
            console.log(kolor.red(`❌ Stylesheet not found: ${relative(cwd, entry.input)} (listed in \`styles\`)`));
            hasIssues = true;
        }
        else {
            console.log(kolor.green(`✅ Stylesheet: ${describeStyleEntry(entry, cwd)}`));
        }
    }
    if (styleEntries.some((entry) => entry.tailwind) && !findTailwindCli(cwd)) {
        console.log(kolor.red(`❌ Tailwind is used but its CLI isn't installed. Run: ${TAILWIND_INSTALL_HINT}`));
        hasIssues = true;
    }
    // Check src directory
    if (!existsSync(srcDir)) {
        console.log(kolor.red(`❌ Source directory not found: ${relative(cwd, srcDir)}`));
        hasIssues = true;
    }
    else {
        console.log(kolor.green(`✅ Source directory exists: ${relative(cwd, srcDir)}`));
    }
    // Check pages directory
    if (!existsSync(pagesDir)) {
        console.log(kolor.yellow(`⚠️  Pages directory not found: ${relative(cwd, pagesDir)}`));
        hasIssues = true;
    }
    else {
        const files = await walkFiles(pagesDir);
        if (files.length === 0) {
            console.log(kolor.yellow(`⚠️  No pages found in ${relative(cwd, pagesDir)}`));
            hasIssues = true;
        }
        else {
            console.log(kolor.green(`✅ Found ${files.length} page(s) in ${relative(cwd, pagesDir)}`));
        }
    }
    // Check layouts directory
    if (existsSync(layoutsDir)) {
        const layouts = await readdir(layoutsDir).catch(() => []);
        console.log(kolor.green(`✅ Found ${layouts.length} layout(s) in ${relative(cwd, layoutsDir)}`));
    }
    else {
        console.log(kolor.dim(`ℹ️  No layouts directory (${relative(cwd, layoutsDir)})`));
    }
    // Check static assets directory
    if (existsSync(publicDir)) {
        console.log(kolor.green(`✅ Static directory exists: ${relative(cwd, publicDir)}`));
    }
    else {
        console.log(kolor.dim(`ℹ️  No static directory (${relative(cwd, publicDir)})`));
    }
    // Check for package.json and dependencies
    const pkgPath = join(cwd, "package.json");
    if (existsSync(pkgPath)) {
        try {
            const pkgRaw = await readFile(pkgPath, "utf8");
            const pkg = JSON.parse(pkgRaw);
            if (pkg.dependencies?.basecampjs || pkg.devDependencies?.basecampjs) {
                console.log(kolor.green("✅ basecampjs dependency found"));
            }
            else {
                console.log(kolor.yellow("⚠️  basecampjs not listed in dependencies"));
                console.log(kolor.dim("   Consider adding: npm install basecampjs"));
            }
        }
        catch {
            console.log(kolor.yellow("⚠️  Could not parse package.json"));
        }
    }
    else {
        console.log(kolor.dim("ℹ️  No package.json found"));
    }
    if (!existsSync(join(cwd, "AGENTS.md"))) {
        console.log(kolor.dim("ℹ️  No AGENTS.md. Run 'camper agents' to add a guide for AI coding agents."));
    }
    console.log();
    if (hasIssues) {
        console.log(kolor.yellow("⚠️  Some issues found. Review the messages above."));
        process.exitCode = 1;
    }
    else {
        console.log(kolor.green(kolor.bold("🎉 Everything looks good! Ready to build.")));
    }
    console.log();
}
/**
 * List all project content
 */
export async function list() {
    console.log(kolor.cyan(kolor.bold("🗺️  Listing Campsite content...\n")));
    const config = await loadConfig(cwd);
    const srcDir = resolve(cwd, config.srcDir || "src");
    const pagesDir = join(srcDir, "pages");
    const layoutsDir = join(srcDir, "layouts");
    const componentsDir = join(srcDir, "components");
    const partialsDir = join(srcDir, "partials");
    const collectionsDir = join(srcDir, "collections");
    const dataDir = join(srcDir, "data");
    // List pages
    if (existsSync(pagesDir)) {
        const pages = await walkFiles(pagesDir);
        if (pages.length > 0) {
            console.log(kolor.bold("📄 Pages (") + kolor.cyan(pages.length.toString()) + kolor.bold(")"));
            pages.forEach(page => {
                const rel = relative(pagesDir, page);
                console.log("  " + kolor.dim("• ") + rel);
            });
            console.log();
        }
    }
    // List layouts
    if (existsSync(layoutsDir)) {
        const layouts = await readdir(layoutsDir).catch(() => []);
        if (layouts.length > 0) {
            console.log(kolor.bold("📝 Layouts (") + kolor.cyan(layouts.length.toString()) + kolor.bold(")"));
            layouts.forEach(layout => {
                console.log("  " + kolor.dim("• ") + layout);
            });
            console.log();
        }
    }
    // List components
    if (existsSync(componentsDir)) {
        const components = await readdir(componentsDir).catch(() => []);
        if (components.length > 0) {
            console.log(kolor.bold("🧩 Components (") + kolor.cyan(components.length.toString()) + kolor.bold(")"));
            components.forEach(component => {
                console.log("  " + kolor.dim("• ") + component);
            });
            console.log();
        }
    }
    // List partials
    if (existsSync(partialsDir)) {
        const partials = await readdir(partialsDir).catch(() => []);
        if (partials.length > 0) {
            console.log(kolor.bold("🧰 Partials (") + kolor.cyan(partials.length.toString()) + kolor.bold(")"));
            partials.forEach(partial => {
                console.log("  " + kolor.dim("• ") + partial);
            });
            console.log();
        }
    }
    // List collections
    if (existsSync(collectionsDir)) {
        const collections = await readdir(collectionsDir).catch(() => []);
        const jsonFiles = collections.filter(f => f.endsWith(".json"));
        if (jsonFiles.length > 0) {
            console.log(kolor.bold("📁 Collections (") + kolor.cyan(jsonFiles.length.toString()) + kolor.bold(")"));
            jsonFiles.forEach(collection => {
                console.log("  " + kolor.dim("• ") + collection);
            });
            console.log();
        }
    }
    // List data files
    if (existsSync(dataDir)) {
        const dataFiles = await readdir(dataDir).catch(() => []);
        const jsonFiles = dataFiles.filter(f => f.endsWith(".json"));
        if (jsonFiles.length > 0) {
            console.log(kolor.bold("📊 Data (") + kolor.cyan(jsonFiles.length.toString()) + kolor.bold(")"));
            jsonFiles.forEach(dataFile => {
                console.log("  " + kolor.dim("• ") + dataFile);
            });
            console.log();
        }
    }
    console.log(kolor.dim("🌲 Tip: Use 'camper make:<type> <name>' to create new content\n"));
}
/**
 * Upgrade CampsiteJS to latest version
 */
export async function upgrade() {
    console.log(kolor.cyan(kolor.bold("⬆️  Checking for CampsiteJS updates...\n")));
    // Check if package.json exists
    const pkgPath = join(cwd, "package.json");
    if (!existsSync(pkgPath)) {
        console.log(kolor.red("❌ package.json not found"));
        console.log(kolor.dim("This command should be run in a Campsite project directory.\n"));
        process.exit(1);
    }
    // Read current package.json
    let pkg;
    try {
        const pkgRaw = await readFile(pkgPath, "utf8");
        pkg = JSON.parse(pkgRaw);
    }
    catch {
        console.log(kolor.red("❌ Could not read package.json\n"));
        process.exit(1);
    }
    const currentVersion = pkg.dependencies?.basecampjs || pkg.devDependencies?.basecampjs;
    if (!currentVersion) {
        console.log(kolor.yellow("⚠️  basecampjs not found in dependencies"));
        console.log(kolor.dim("Install it with: npm install basecampjs\n"));
        process.exit(1);
    }
    console.log(kolor.dim(`Current version: ${currentVersion}`));
    console.log(kolor.cyan("\nUpgrading basecampjs to latest version...\n"));
    // Use dynamic import to run npm commands
    const { spawn } = await import("child_process");
    return new Promise((resolve, reject) => {
        const child = spawn("npm", ["install", "basecampjs@latest"], {
            cwd,
            stdio: "inherit",
            shell: process.platform === "win32"
        });
        child.on("close", async (code) => {
            if (code === 0) {
                console.log();
                console.log(kolor.green("✅ CampsiteJS updated successfully!"));
                // Read updated version
                try {
                    const updatedPkgRaw = await readFile(pkgPath, "utf8");
                    const updatedPkg = JSON.parse(updatedPkgRaw);
                    const newVersion = updatedPkg.dependencies?.basecampjs || updatedPkg.devDependencies?.basecampjs;
                    console.log(kolor.dim(`New version: ${newVersion}`));
                }
                catch {
                    // Ignore errors reading updated version
                }
                console.log();
                console.log(kolor.dim("🌲 Tip: Run 'camper dev' to start developing with the latest version\n"));
                resolve();
            }
            else {
                console.log();
                console.log(kolor.red(`❌ Update failed with code ${code}\n`));
                reject(new Error(`npm install failed with code ${code}`));
            }
        });
        child.on("error", (err) => {
            console.log(kolor.red(`❌ Update failed: ${err.message}\n`));
            reject(err);
        });
    });
}
/**
 * Create new content (page, post, layout, component, partial, collection)
 */
export async function makeContent(type, args) {
    if (!args || args.length === 0) {
        console.log(kolor.red("❌ Missing name argument"));
        console.log(kolor.dim(`Usage: camper make:${type} <name> [name2, name3, ...]`));
        console.log(kolor.dim("\nExamples:"));
        console.log(kolor.dim("  camper make:page about              → src/pages/about/index.njk (/about/)"));
        console.log(kolor.dim("  camper make:page about --flat       → src/pages/about.njk (/about.html)"));
        console.log(kolor.dim("  camper make:page services/soil      → src/pages/services/soil/index.njk"));
        console.log(kolor.dim("  camper make:page home, about, contact"));
        console.log(kolor.dim("  camper make:collection products, categories\n"));
        process.exit(1);
    }
    // Join all args and split by comma to support both formats:
    // camper make:page home about contact
    // camper make:page home, about, contact
    const flat = args.includes("--flat");
    const namesString = args.filter((arg) => arg !== "--flat").join(" ");
    const names = namesString.split(",").map(n => n.trim()).filter(n => n.length > 0);
    if (names.length === 0) {
        console.log(kolor.red("❌ No valid names provided\n"));
        process.exit(1);
    }
    console.log(kolor.cyan(`\n🏕️  Creating ${names.length} ${type}(s)...\n`));
    const config = await loadConfig(cwd);
    const srcDir = resolve(cwd, config.srcDir || "src");
    // Determine file extension based on template engine
    const engineExtMap = {
        nunjucks: ".njk",
        liquid: ".liquid",
        mustache: ".mustache"
    };
    const defaultExt = engineExtMap[config.templateEngine] || ".njk";
    let successCount = 0;
    let skipCount = 0;
    for (const name of names) {
        const result = await createSingleContent(type, name, srcDir, config, defaultExt, flat);
        if (result.success)
            successCount++;
        if (result.skipped)
            skipCount++;
    }
    console.log();
    if (successCount > 0) {
        console.log(kolor.green(`✅ Created ${successCount} ${type}(s)`));
    }
    if (skipCount > 0) {
        console.log(kolor.yellow(`⚠️  Skipped ${skipCount} existing file(s)`));
    }
    console.log(kolor.dim("\n🌲 Happy camping!\n"));
}
async function createSingleContent(type, name, srcDir, config, defaultExt, flat = false) {
    // Check if user provided an extension
    const providedExt = extname(name) || null;
    const nameWithoutExt = providedExt ? basename(name, providedExt) : basename(name);
    // Pages and posts may be nested: "services/soil" → ["services", "soil"]
    const pathWithoutExt = providedExt ? name.slice(0, -providedExt.length) : name;
    const segments = pathWithoutExt.split(/[\\/]+/).map((segment) => slugify(segment)).filter(Boolean);
    const slug = slugify(nameWithoutExt);
    const today = formatDate(new Date());
    const words = nameWithoutExt.replace(/[-_]+/g, " ").trim();
    const title = words.charAt(0).toUpperCase() + words.slice(1);
    /**
     * Clean URLs by default: about → about/index.njk (/about/). --flat or an "index"
     * name keeps a single file: about.njk (/about.html), index.njk (/).
     */
    const pageTarget = (baseDir, ext) => {
        const parts = segments.length > 0 ? segments : [slug || "page"];
        const last = parts[parts.length - 1];
        const parent = parts.slice(0, -1);
        const pagesRoot = join(srcDir, "pages");
        const urlBase = "/" + relative(pagesRoot, baseDir).split(/[\\/]+/).filter(Boolean).join("/");
        const prefix = urlBase === "/" ? "/" : `${urlBase}/`;
        if (last === "index") {
            const dirUrl = parent.length ? `${prefix}${parent.join("/")}/` : prefix;
            return { path: join(baseDir, ...parent, `index${ext}`), url: dirUrl };
        }
        if (flat) {
            return { path: join(baseDir, ...parts.slice(0, -1), `${last}${ext}`), url: `${prefix}${parts.join("/")}.html` };
        }
        return { path: join(baseDir, ...parts, `index${ext}`), url: `${prefix}${parts.join("/")}/` };
    };
    let pageUrl;
    let targetPath;
    let content;
    let fileExt;
    switch (type.toLowerCase()) {
        case "page": {
            // Priority: provided extension > template engine
            if (providedExt) {
                fileExt = providedExt;
            }
            else {
                fileExt = defaultExt;
            }
            const target = pageTarget(join(srcDir, "pages"), fileExt);
            targetPath = target.path;
            pageUrl = target.url;
            // Determine if we should use markdown content based on extension
            const useMarkdown = fileExt === ".md";
            if (useMarkdown) {
                content = `---
layout: base${defaultExt}
title: ${title}
---

# ${title}

Your new page content goes here.
`;
            }
            else {
                content = `---
layout: base${defaultExt}
title: ${title}
---

<h1>${title}</h1>
<p>Your new page content goes here.</p>
`;
            }
            break;
        }
        case "post": {
            const postsDir = join(srcDir, "pages", "blog");
            await ensureDir(postsDir);
            if (providedExt) {
                fileExt = providedExt;
            }
            else {
                fileExt = defaultExt;
            }
            const target = pageTarget(postsDir, fileExt);
            targetPath = target.path;
            pageUrl = target.url;
            const useMarkdown = fileExt === ".md";
            if (useMarkdown) {
                content = `---
layout: base${defaultExt}
title: ${title}
date: ${today}
author: Your Name
---

# ${title}

Your blog post content goes here.
`;
            }
            else {
                content = `---
layout: base${defaultExt}
title: ${title}
date: ${today}
author: Your Name
---

<h1>${title}</h1>
<p>Your blog post content goes here.</p>
`;
            }
            break;
        }
        case "layout": {
            const layoutsDir = join(srcDir, "layouts");
            await ensureDir(layoutsDir);
            targetPath = join(layoutsDir, `${slug}${defaultExt}`);
            fileExt = defaultExt;
            content = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>{{ title or site.name }}</title>
  <link rel="stylesheet" href="/style.css">
</head>
<body>
  <main>
    {% block content %}
    {{ content | safe }}
    {% endblock %}
  </main>
</body>
</html>
`;
            break;
        }
        case "component": {
            const componentsDir = join(srcDir, "components");
            await ensureDir(componentsDir);
            targetPath = join(componentsDir, `${slug}${defaultExt}`);
            fileExt = defaultExt;
            content = `{# ${title} Component #}
<div class="${slug}">
  {{ content | safe }}
</div>
`;
            break;
        }
        case "partial": {
            const partialsDir = join(srcDir, "partials");
            await ensureDir(partialsDir);
            targetPath = join(partialsDir, `${slug}${defaultExt}`);
            fileExt = defaultExt;
            content = `{# ${title} Partial #}
<div class="${slug}">
  {# Your partial content here #}
</div>
`;
            break;
        }
        case "collection": {
            const collectionsDir = join(srcDir, "collections");
            await ensureDir(collectionsDir);
            targetPath = join(collectionsDir, `${slug}.json`);
            fileExt = ".json";
            content = `[
  {
    "id": 1,
    "title": "Sample ${title} Item",
    "description": "Add your collection items here"
  }
]
`;
            break;
        }
        default:
            console.log(kolor.red(`❌ Unknown content type: ${type}`));
            console.log(kolor.dim("\nSupported types: page, post, layout, component, partial, collection\n"));
            return { success: false, skipped: false };
    }
    if (existsSync(targetPath)) {
        console.log(kolor.dim(`  ⚠️  Skipped ${relative(cwd, targetPath)} (already exists)`));
        return { success: false, skipped: true };
    }
    await ensureDir(dirname(targetPath));
    await writeFile(targetPath, content, "utf8");
    console.log(kolor.dim(`  ✅ ${relative(cwd, targetPath)}${pageUrl ? ` → ${pageUrl}` : ""}`));
    return { success: true, skipped: false };
}
//# sourceMappingURL=scaffolding.js.map