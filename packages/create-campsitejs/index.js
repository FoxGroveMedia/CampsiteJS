#!/usr/bin/env node
import { cp, mkdir, readFile, readdir, rm, writeFile } from "fs/promises";
import { existsSync, realpathSync } from "fs";
import { dirname, join, relative, resolve } from "path";
import { fileURLToPath } from "url";
import { spawn } from "child_process";
import prompts from "prompts";
import kleur from "kleur";

const __dirname = dirname(fileURLToPath(import.meta.url));
const templateDir = join(__dirname, "template");
const pkgJsonPath = join(__dirname, "package.json");

const ENGINES = ["nunjucks", "liquid", "mustache"];
const JS_FRAMEWORKS = ["none", "alpine", "vue"];
const IMAGE_FORMATS = [".webp", ".avif"];
const PACKAGE_MANAGERS = ["npm", "pnpm", "yarn", "bun"];

/** Defaults used for any option that isn't passed as a flag or answered in a prompt. */
const DEFAULTS = {
  frontmatter: true,
  templateEngines: ["nunjucks"],
  jsFrameworks: "none",
  tailwind: true,
  cacheBustAssets: true,
  minifyAssets: true,
  photoCompression: [".webp", ".avif"],
  install: true
};

async function getCliVersion() {
  try {
    const pkg = JSON.parse(await readFile(pkgJsonPath, "utf8"));
    return pkg.version || "0.0.0";
  } catch {
    return "0.0.0";
  }
}

function showHelp(version) {
  console.log(kleur.bold().cyan(`\n🏕️  CampsiteJS v${version}`));
  console.log(kleur.dim("Create a new static site with CampsiteJS.\n"));

  console.log(kleur.bold("Usage:"));
  console.log("  npm create campsitejs@latest [project-name] [options]");
  console.log("  npx create-campsitejs@latest [project-name] [options]\n");

  console.log(kleur.bold("Options:"));
  console.log("  -y, --yes                 Use defaults for anything not passed as a flag; never prompt");
  console.log("  --engines <list>          Template engines: nunjucks,liquid,mustache (default: nunjucks)");
  console.log("  --js <name>               JS framework: none | alpine | vue (default: none)");
  console.log("  --tailwind, --no-tailwind Install Tailwind CSS (default: yes)");
  console.log("  --images <list|none>      Photo compression formats: webp,avif | none (default: webp,avif)");
  console.log("  --minify, --no-minify     Minify CSS and HTML (default: yes)");
  console.log("  --cache-bust, --no-cache-bust  Hash CSS/JS file names (default: yes)");
  console.log("  --frontmatter, --no-frontmatter  Front matter in pages (default: yes)");
  console.log("  --pm <name>               Package manager: npm | pnpm | yarn | bun (default: the one you ran this with)");
  console.log("  --install, --no-install   Install dependencies (default: yes)");
  console.log("  --force                   Allow creating the project in a non-empty folder");
  console.log("  --json                    Print a JSON summary on stdout (logs go to stderr); never prompts");
  console.log("  -h, --help                Show this help message");
  console.log("  -v, --version             Show version number\n");

  console.log(kleur.bold("Examples:"));
  console.log("  " + kleur.dim("# Interactive"));
  console.log("  npm create campsitejs@latest");
  console.log("  " + kleur.dim("# One command, no prompts (CI, scripts, AI coding agents)"));
  console.log("  npm create campsitejs@latest my-site -- --yes");
  console.log("  npx create-campsitejs@latest my-site --yes --no-tailwind --js alpine --pm npm\n");

  console.log(kleur.dim("Prompts are skipped automatically when no one can answer them (CI or a non-interactive shell)."));
  console.log(kleur.dim("Every new project includes AGENTS.md, a guide for AI coding agents.\n"));

  console.log(kleur.bold("After Setup:"));
  console.log("  cd your-project-name");
  console.log("  npm run dev         " + kleur.dim("# Start development server"));
  console.log("  npm run build       " + kleur.dim("# Build for production into public/"));
  console.log("  npx camper --help   " + kleur.dim("# See all available commands\n"));

  console.log(kleur.dim("For more information, visit: https://campsitejs.dev"));
  console.log();
}

/* ---------------------------------------------------------------------------
 * Argument parsing
 * ------------------------------------------------------------------------- */

class UsageError extends Error {}

const listOf = (value) => String(value).split(",").map((v) => v.trim().toLowerCase()).filter(Boolean);

/**
 * Parse CLI arguments into { projectName, answers, flags }. `answers` only
 * contains options that were explicitly passed.
 */
export function parseArgs(argv) {
  const answers = {};
  const flags = { yes: false, force: false, json: false, help: false, version: false };
  let projectName;

  const takeValue = (i, name) => {
    const arg = argv[i];
    const eq = arg.indexOf("=");
    if (eq !== -1) return { value: arg.slice(eq + 1), next: i };
    const value = argv[i + 1];
    if (value === undefined || value.startsWith("-")) throw new UsageError(`${name} needs a value`);
    return { value, next: i + 1 };
  };
  const toggles = {
    tailwind: "tailwind",
    minify: "minifyAssets",
    "cache-bust": "cacheBustAssets",
    frontmatter: "frontmatter",
    install: "install"
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const name = arg.split("=")[0];

    if (!arg.startsWith("-")) {
      if (projectName) throw new UsageError(`Unexpected argument "${arg}". Only one project name is allowed.`);
      projectName = arg;
      continue;
    }
    if (name === "-h" || name === "--help") { flags.help = true; continue; }
    if (name === "-v" || name === "--version") { flags.version = true; continue; }
    if (name === "-y" || name === "--yes") { flags.yes = true; continue; }
    if (name === "--force") { flags.force = true; continue; }
    if (name === "--json") { flags.json = true; continue; }

    const toggle = name.replace(/^--(no-)?/, "");
    if (toggles[toggle]) {
      answers[toggles[toggle]] = !name.startsWith("--no-");
      continue;
    }

    if (name === "--engines" || name === "--engine") {
      const { value, next } = takeValue(i, name); i = next;
      const engines = listOf(value);
      const bad = engines.filter((e) => !ENGINES.includes(e));
      if (bad.length || engines.length === 0) throw new UsageError(`--engines must be one or more of: ${ENGINES.join(", ")}`);
      answers.templateEngines = engines;
      continue;
    }
    if (name === "--js") {
      const { value, next } = takeValue(i, name); i = next;
      if (!JS_FRAMEWORKS.includes(value.toLowerCase())) throw new UsageError(`--js must be one of: ${JS_FRAMEWORKS.join(", ")}`);
      answers.jsFrameworks = value.toLowerCase();
      continue;
    }
    if (name === "--images") {
      const { value, next } = takeValue(i, name); i = next;
      const formats = value.toLowerCase() === "none" ? [] : listOf(value).map((f) => (f.startsWith(".") ? f : `.${f}`));
      const bad = formats.filter((f) => !IMAGE_FORMATS.includes(f));
      if (bad.length) throw new UsageError(`--images must be "none" or one or more of: webp, avif`);
      answers.photoCompression = formats;
      continue;
    }
    if (name === "--pm" || name === "--package-manager") {
      const { value, next } = takeValue(i, name); i = next;
      if (!PACKAGE_MANAGERS.includes(value.toLowerCase())) throw new UsageError(`--pm must be one of: ${PACKAGE_MANAGERS.join(", ")}`);
      answers.packageManager = value.toLowerCase();
      continue;
    }
    throw new UsageError(`Unknown option "${arg}". Run with --help to see all options.`);
  }

  return { projectName, answers, flags };
}

/* ---------------------------------------------------------------------------
 * Helpers
 * ------------------------------------------------------------------------- */

/** True when a person can answer prompts (not CI, not a piped or agent-driven shell). */
function isInteractive() {
  return Boolean(process.stdin.isTTY && process.stdout.isTTY) && !process.env.CI;
}

/** Package manager this command was run with (npm create, pnpm create, yarn create, bun create). */
function detectPackageManager() {
  const ua = process.env.npm_config_user_agent || "";
  if (ua.startsWith("pnpm/")) return "pnpm";
  if (ua.startsWith("yarn/")) return "yarn";
  if (ua.startsWith("bun/")) return "bun";
  return "npm";
}

function formatPackageName(name) {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, "-")
    .replace(/^-+/, "")
    .replace(/-+$/, "") || "campsite01";
}

function nextCampsiteName(rootDir) {
  let i = 1;
  // Find the first campsiteXX that doesn't exist in the target root
  while (true) {
    const candidate = `campsite${String(i).padStart(2, "0")}`;
    if (!existsSync(join(rootDir, candidate))) return candidate;
    i += 1;
  }
}

async function ensureTargetDir(targetDir, { force, interactive }) {
  if (!existsSync(targetDir)) {
    await mkdir(targetDir, { recursive: true });
    return;
  }
  const files = (await readdir(targetDir)).filter((f) => f !== ".git" && f !== ".DS_Store");
  if (files.length === 0 || force) return;

  if (!interactive) {
    throw new UsageError(`Directory ${targetDir} is not empty. Pass --force to create the project there anyway, or choose a new name.`);
  }
  const { overwrite } = await prompts({
    type: "confirm",
    name: "overwrite",
    message: `Directory ${targetDir} is not empty. Continue and potentially overwrite?`,
    initial: false
  });
  if (!overwrite) {
    throw new UsageError("Aborted to avoid overwriting files.");
  }
}

async function copyBaseTemplate(targetDir) {
  await cp(templateDir, targetDir, { recursive: true });
  const gitignoreSource = join(targetDir, "_gitignore");
  const gitignoreDest = join(targetDir, ".gitignore");
  if (existsSync(gitignoreSource)) {
    await rm(gitignoreDest).catch(() => {});
    await cp(gitignoreSource, gitignoreDest);
    await rm(gitignoreSource);
  }
}

async function writeConfig(targetDir, answers) {
  const configPath = join(targetDir, "campsite.config.js");
  const photoFormats = answers.photoCompression.length > 0
    ? JSON.stringify(answers.photoCompression)
    : "[]";
  const compressPhotos = answers.photoCompression.length > 0;

  const config = `export default {
  port: 4173,
  siteName: "${answers.projectName}",
  siteUrl: "https://example.com", // set to your real domain before deploying
  srcDir: "src",       // pages, layouts, partials, collections
  staticDir: "static", // static assets, copied as-is to the site root
  outDir: "public",    // build output (generated; deploy this folder)
  templateEngine: "${answers.templateEngines[0] || "nunjucks"}",
  frontmatter: ${answers.frontmatter},
  minifyCSS: ${answers.minifyAssets},
  minifyHTML: ${answers.minifyAssets},
  cacheBustAssets: ${answers.cacheBustAssets},
  excludeFiles: [],
  compressPhotos: ${compressPhotos},
  compressionSettings: {
    quality: 80,
    formats: ${photoFormats},
    inputFormats: [".jpg", ".jpeg", ".png"],
    preserveOriginal: true,
    pictureElements: true, // serve compressed images by wrapping <img> in <picture>
    widths: [640, 1280, 1920] // responsive sizes for srcset; [] turns resizing off
  },
  integrations: {
    nunjucks: ${answers.templateEngines.includes("nunjucks")},
    liquid: ${answers.templateEngines.includes("liquid")},
    mustache: ${answers.templateEngines.includes("mustache")},
    vue: ${answers.jsFrameworks === "vue"},
    alpine: ${answers.jsFrameworks === "alpine"}
  }
};
`;
  await writeFile(configPath, config, "utf8");
}

/** Use the local basecampjs only when running from inside the CampsiteJS monorepo. */
function localCoreDir() {
  const workspaceFile = resolve(__dirname, "../../pnpm-workspace.yaml");
  const coreDir = resolve(__dirname, "../basecampjs");
  return existsSync(workspaceFile) && existsSync(join(coreDir, "package.json")) ? coreDir : null;
}

async function updatePackageJson(targetDir, answers) {
  const pkgPath = join(targetDir, "package.json");
  const pkg = JSON.parse(await readFile(pkgPath, "utf8"));
  pkg.name = formatPackageName(answers.projectName);
  pkg.dependencies = pkg.dependencies || {};
  pkg.devDependencies = pkg.devDependencies || {};
  const deps = pkg.dependencies;
  const devDeps = pkg.devDependencies;
  pkg.scripts = pkg.scripts || {};

  // basecampjs version comes from template/package.json (single source of truth)
  const coreDir = localCoreDir();
  if (coreDir) {
    deps["basecampjs"] = `file:${relative(targetDir, coreDir) || "."}`;
  }
  if (answers.templateEngines.includes("nunjucks")) devDeps["nunjucks"] = "^3.2.4";
  if (answers.templateEngines.includes("liquid")) devDeps["liquidjs"] = "^10.12.0";
  if (answers.templateEngines.includes("mustache")) devDeps["mustache"] = "^4.2.0";
  if (answers.jsFrameworks === "vue") deps["vue"] = "^3.4.0";
  if (answers.jsFrameworks === "alpine") deps["alpinejs"] = "^3.13.0";

  // Reset CSS-related scripts before applying Tailwind-specific ones
  ["build:css", "dev:css", "dev:site", "prebuild", "postinstall"].forEach((script) => {
    delete pkg.scripts[script];
  });

  if (answers.tailwind) {
    devDeps["tailwindcss"] = "^4.1.18";
    devDeps["@tailwindcss/cli"] = "^4.1.18";
    devDeps["npm-run-all"] = "^4.1.5";
    // Tailwind compiles into static/ (source assets); the build copies it into public/
    pkg.scripts["build:css"] = "tailwindcss -i ./src/styles/tailwind.css -o ./static/style.css --minify";
    pkg.scripts["dev:css"] = "tailwindcss -i ./src/styles/tailwind.css -o ./static/style.css --watch";
    pkg.scripts["dev:site"] = "camper dev";
    pkg.scripts["dev"] = "npm-run-all -p dev:css dev:site";
    pkg.scripts["prebuild"] = `${answers.packageManager} run build:css`;
    pkg.scripts["build"] = "camper build";
    pkg.scripts["serve"] = "camper serve";
  } else {
    delete devDeps["tailwindcss"];
    delete devDeps["@tailwindcss/cli"];
    delete devDeps["npm-run-all"];
    pkg.scripts["dev"] = "camper dev";
    pkg.scripts["build"] = "camper build";
    pkg.scripts["serve"] = "camper serve";
  }

  await writeFile(pkgPath, JSON.stringify(pkg, null, 2) + "\n", "utf8");
}

/**
 * Tailor the shipped AGENTS.md (written for npm + Tailwind) to this project.
 * The template is generated by basecampjs' agentsGuide(); a test keeps them in sync.
 */
async function writeAgentFiles(targetDir, answers) {
  const agentsPath = join(targetDir, "AGENTS.md");
  if (!existsSync(agentsPath)) return;
  const pm = answers.packageManager;
  const exec = { npm: "npx camper", pnpm: "pnpm exec camper", yarn: "yarn camper", bun: "bunx camper" }[pm] || "npx camper";
  let guide = await readFile(agentsPath, "utf8");
  if (pm !== "npm") guide = guide.replace(/`npm run /g, `\`${pm} run `);
  guide = guide.replace(/`npx camper /g, `\`${exec} `);
  if (!answers.tailwind) {
    guide = guide.split("\n").filter((line) => !line.startsWith("- Styles: edit `src/styles/tailwind.css`")).join("\n");
  }
  await writeFile(agentsPath, guide, "utf8");
  if (!existsSync(join(targetDir, "CLAUDE.md"))) {
    await writeFile(join(targetDir, "CLAUDE.md"), "@AGENTS.md\n", "utf8");
  }
}

async function pruneComponents(targetDir, answers) {
  const componentDir = join(targetDir, "src", "components");
  if (answers.jsFrameworks !== "vue") {
    await rm(join(componentDir, "HelloCampsite.vue")).catch(() => {});
  }
  if (answers.jsFrameworks !== "alpine") {
    await rm(join(componentDir, "alpine-card.html")).catch(() => {});
  }
}

async function pruneCssFramework(targetDir, answers) {
  // Remove tailwind.css if not installing Tailwind (but keep base.css)
  if (!answers.tailwind) {
    await rm(join(targetDir, "src", "styles", "tailwind.css")).catch(() => {});
  }
}

/** Run a command; `quiet` captures output, otherwise output goes to `stdio`. */
function run(cmd, args, cwd, { quiet = false, toStderr = false } = {}) {
  return new Promise((res) => {
    const stdio = quiet ? ["ignore", "pipe", "pipe"] : toStderr ? ["ignore", 2, 2] : "inherit";
    const child = spawn(cmd, args, { cwd, stdio, shell: process.platform === "win32" });
    let output = "";
    child.stdout?.on("data", (d) => (output += d.toString()));
    child.stderr?.on("data", (d) => (output += d.toString()));
    child.on("close", (code) => res({ code, output }));
    child.on("error", (err) => res({ code: 1, output: err.message }));
  });
}

async function installDependencies(targetDir, packageManager, { toStderr }) {
  if (packageManager !== "pnpm") {
    const result = await run(packageManager, ["install"], targetDir, { toStderr });
    if (result.code !== 0) throw new Error(`${packageManager} install failed with code ${result.code}`);
    return;
  }

  // pnpm: first attempt is silent so we can detect blocked build scripts (sharp)
  const first = await run("pnpm", ["install"], targetDir, { quiet: true });
  if (first.code === 0) return;
  const blockedByBuilds = first.output.includes("IGNORED_BUILDS") || first.output.includes("ignored build scripts");
  if (!blockedByBuilds) throw new Error(`pnpm install failed with code ${first.code}`);

  log(kleur.dim("pnpm blocked some build scripts. Approving sharp automatically..."));
  await run("pnpm", ["approve-builds", "sharp", "--yes"], targetDir, { toStderr });
  log(kleur.dim("Retrying install..."));
  const second = await run("pnpm", ["install"], targetDir, { toStderr });
  if (second.code !== 0) throw new Error(`pnpm install failed with code ${second.code}`);
}

/** Logs go to stderr in --json mode so stdout stays machine-readable. */
let log = (...args) => console.log(...args);

/* ---------------------------------------------------------------------------
 * Main
 * ------------------------------------------------------------------------- */

async function main() {
  const version = await getCliVersion();
  const { projectName: argProjectName, answers: given, flags } = parseArgs(process.argv.slice(2));

  if (flags.help) { showHelp(version); return; }
  if (flags.version) { console.log(`v${version}`); return; }
  if (flags.json) log = (...args) => console.error(...args);

  const interactive = isInteractive() && !flags.yes && !flags.json;
  const detectedPm = detectPackageManager();

  log(kleur.bold().cyan(`\n🏕️  Welcome to CampsiteJS v${version}`));
  log(kleur.dim("Build a cozy static campsite in seconds.\n"));

  const defaultProjectName = argProjectName || nextCampsiteName(process.cwd());
  let answers;

  if (interactive) {
    // Ask only for what wasn't passed as a flag
    prompts.override({ ...(argProjectName ? { projectName: argProjectName } : {}), ...given });
    answers = await prompts([
      { type: "text", name: "projectName", message: "Project name", initial: defaultProjectName },
      { type: "toggle", name: "frontmatter", message: "Include Frontmatter?", initial: DEFAULTS.frontmatter, active: "yes", inactive: "no" },
      {
        type: "multiselect", name: "templateEngines", message: "Choose templating languages",
        hint: "Use space to toggle, enter to confirm", instructions: false, min: 0,
        choices: [
          { title: "Liquid", value: "liquid", selected: false },
          { title: "Mustache", value: "mustache", selected: false },
          { title: "Nunjucks", value: "nunjucks", selected: true }
        ]
      },
      {
        type: "select", name: "jsFrameworks", message: "JS Framework", initial: 0,
        choices: [
          { title: "None", value: "none" },
          { title: "Alpine.js", value: "alpine" },
          { title: "Vue.js", value: "vue" }
        ]
      },
      { type: "toggle", name: "tailwind", message: "Install Tailwind CSS?", initial: DEFAULTS.tailwind, active: "yes", inactive: "no" },
      { type: "toggle", name: "cacheBustAssets", message: "Enable cache busting for CSS/JS assets?", initial: DEFAULTS.cacheBustAssets, active: "yes", inactive: "no" },
      { type: "toggle", name: "minifyAssets", message: "Minify CSS and HTML assets?", initial: DEFAULTS.minifyAssets, active: "yes", inactive: "no" },
      {
        type: "multiselect", name: "photoCompression", message: "Photo compression formats",
        hint: "Use space to toggle, enter to confirm", instructions: false, min: 0,
        choices: [
          { title: "WebP", value: ".webp", selected: true },
          { title: "AVIF", value: ".avif", selected: true }
        ]
      },
      {
        type: "select", name: "packageManager", message: "Package manager",
        initial: Math.max(0, ["pnpm", "bun", "yarn", "npm"].indexOf(detectedPm)),
        choices: [
          { title: "🚀 PNPM", value: "pnpm" },
          { title: "🥯 Bun", value: "bun" },
          { title: "🧶 Yarn", value: "yarn" },
          { title: "🐢 NPM", value: "npm" }
        ]
      },
      { type: "toggle", name: "install", message: "Install dependencies now?", initial: DEFAULTS.install, active: "yes", inactive: "no" }
    ], {
      onCancel: () => {
        log(kleur.yellow("Setup cancelled."));
        process.exit(1);
      }
    });
  } else {
    answers = { ...DEFAULTS, packageManager: detectedPm, projectName: defaultProjectName, ...given };
  }

  if (!answers.templateEngines || answers.templateEngines.length === 0) answers.templateEngines = ["nunjucks"];
  answers.photoCompression = answers.photoCompression || [];

  const targetDir = resolve(process.cwd(), answers.projectName);
  await ensureTargetDir(targetDir, { force: flags.force, interactive });
  await copyBaseTemplate(targetDir);
  await pruneComponents(targetDir, answers);
  await pruneCssFramework(targetDir, answers);
  await writeConfig(targetDir, answers);
  await updatePackageJson(targetDir, answers);
  await writeAgentFiles(targetDir, answers);

  let installed = false;
  let installError = null;
  if (answers.install) {
    log(kleur.green("Setting up your campsite..."));
    try {
      await installDependencies(targetDir, answers.packageManager, { toStderr: flags.json });
      installed = true;
    } catch (err) {
      installError = err.message;
      log(kleur.yellow(`Dependency installation failed: ${err.message}`));
      if (answers.packageManager === "pnpm") {
        log(kleur.dim("\nAutomatic approval of sharp failed."));
        log(kleur.dim("Please run this command manually inside the project:"));
        log(kleur.cyan(`   pnpm approve-builds sharp`));
      }
    }
  }

  const pm = answers.packageManager;
  const nextSteps = [
    `cd ${relative(process.cwd(), targetDir) || "."}`,
    ...(installed ? [] : [`${pm} install`]),
    ...(answers.tailwind ? [`${pm} run build:css`] : []),
    `${pm} run dev`
  ];

  if (flags.json) {
    process.stdout.write(JSON.stringify({
      ok: !installError,
      projectDir: targetDir,
      packageManager: pm,
      installed,
      installError,
      options: {
        templateEngines: answers.templateEngines,
        jsFramework: answers.jsFrameworks,
        tailwind: answers.tailwind,
        minify: answers.minifyAssets,
        cacheBust: answers.cacheBustAssets,
        images: answers.photoCompression.map((f) => f.slice(1)),
        frontmatter: answers.frontmatter
      },
      commands: {
        dev: `${pm} run dev`,
        build: `${pm} run build`,
        check: { npm: "npx camper check", pnpm: "pnpm exec camper check", yarn: "yarn camper check", bun: "bunx camper check" }[pm]
      },
      folders: { source: "src", static: "static", output: "public" },
      nextSteps
    }, null, 2) + "\n");
    if (installError) process.exitCode = 1;
    return;
  }

  log(kleur.bold().green("Setup Complete...") + " " + kleur.bold().cyan("Happy Camping! 🌲⛺🔥"));
  log(`\n🧭 Next steps:`);
  nextSteps.forEach((step) => log(`   ${kleur.cyan(step)}`));
  log(kleur.dim("\n   AGENTS.md in your project explains the commands and folders to AI coding agents."));
  log("\n");
}

/** Run only when executed as the create-campsitejs / campsitejs command, not when imported. */
function isCliEntry() {
  if (!process.argv[1]) return false;
  try {
    return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isCliEntry()) {
  main().catch((err) => {
    console.error(kleur.red(`✖ ${err.message}`));
    if (!(err instanceof UsageError) && process.env.DEBUG) console.error(err);
    process.exit(1);
  });
}
