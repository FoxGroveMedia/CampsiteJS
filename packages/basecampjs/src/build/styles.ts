import { existsSync, readdirSync, readFileSync, statSync } from "fs";
import { copyFile } from "fs/promises";
import { basename, dirname, join, relative, resolve } from "path";
import { spawn } from "child_process";
import { ensureDir } from "../utils/fs.js";
import type { CampsiteConfig } from "../types.js";

/** One stylesheet the build produces: `input` (absolute) → `output` (relative to outDir). */
export interface StyleEntry {
  input: string;
  output: string;
  tailwind: boolean;
}

/** True when a stylesheet uses Tailwind (v4 `@import "tailwindcss"` or v3 `@tailwind`). */
export function usesTailwindCss(css: string): boolean {
  return /@import\s+(?:url\(\s*)?["']tailwindcss(?:\/[^"']*)?["']/.test(css) || /@tailwind\s+[a-z-]+/.test(css);
}

/**
 * The stylesheets to build.
 *
 * - `styles: { "style.css": "src/styles/tailwind.css" }` in the config maps outputs to inputs.
 * - `styles: false` turns the step off.
 * - Otherwise every `.css` file directly in `src/styles/` is an entry, served at the site
 *   root under the same name. Files starting with `_` are partials (imported, not built).
 */
export function resolveStyleEntries(config: CampsiteConfig, root: string): StyleEntry[] {
  if (config.styles === false) return [];
  const srcDir = resolve(root, config.srcDir || "src");
  const pairs: Array<[string, string]> = [];

  if (config.styles && typeof config.styles === "object") {
    for (const [output, input] of Object.entries(config.styles)) {
      pairs.push([output.replace(/^\/+/, ""), resolve(root, input)]);
    }
  } else {
    const stylesDir = join(srcDir, "styles");
    if (!existsSync(stylesDir)) return [];
    let names: string[] = [];
    try {
      names = readdirSync(stylesDir).filter((name) => statSync(join(stylesDir, name)).isFile());
    } catch {
      return [];
    }
    for (const name of names.sort()) {
      if (!name.toLowerCase().endsWith(".css") || name.startsWith("_")) continue;
      pairs.push([name, join(stylesDir, name)]);
    }
  }

  return pairs.map(([output, input]) => {
    let tailwind = false;
    try {
      tailwind = usesTailwindCss(readFileSync(input, "utf8"));
    } catch {
      // Missing inputs are reported by compileStyles()/check
    }
    return { input, output, tailwind };
  });
}

/**
 * Path to the project's Tailwind CLI script (`@tailwindcss/cli` for v4, `tailwindcss` for v3),
 * or null when it isn't installed. Resolved from the project, so it uses the project's version.
 */
export function findTailwindCli(root: string): string | null {
  for (const pkgName of ["@tailwindcss/cli", "tailwindcss"]) {
    // Walk up through node_modules folders like Node does, but never into global paths
    // (NODE_PATH, ~/.node_modules), so only the project's own install counts.
    let dir = resolve(root);
    while (true) {
      const pkgJsonPath = join(dir, "node_modules", pkgName, "package.json");
      if (existsSync(pkgJsonPath)) {
        try {
          const pkg = JSON.parse(readFileSync(pkgJsonPath, "utf8")) as { bin?: string | Record<string, string> };
          const bin = typeof pkg.bin === "string" ? pkg.bin : pkg.bin?.tailwindcss;
          if (bin) return join(dirname(pkgJsonPath), bin);
        } catch {
          // unreadable package.json; keep looking
        }
        break;
      }
      const parent = dirname(dir);
      if (parent === dir) break;
      dir = parent;
    }
  }
  return null;
}

export const TAILWIND_INSTALL_HINT = "npm install -D tailwindcss @tailwindcss/cli";

function runTailwind(cli: string, args: string[], cwd: string): Promise<{ code: number; output: string }> {
  return new Promise((resolvePromise) => {
    const child = spawn(process.execPath, [cli, ...args], { cwd, env: process.env });
    let output = "";
    child.stdout?.on("data", (d) => (output += d.toString()));
    child.stderr?.on("data", (d) => (output += d.toString()));
    child.on("error", (err) => resolvePromise({ code: 1, output: err.message }));
    child.on("close", (code) => resolvePromise({ code: code ?? 1, output }));
  });
}

export interface CompileStylesResult {
  entries: StyleEntry[];
  warnings: string[];
}

/**
 * Build every stylesheet into outDir. Tailwind files go through the project's Tailwind CLI
 * (minified in production builds); other files are copied. Runs after static/
 * has been copied, so a compiled file replaces a same-named file from static/ (with a warning).
 * Throws a readable error naming the file when something fails.
 */
export async function compileStyles(
  root: string,
  outDir: string,
  config: CampsiteConfig,
  options: { devMode?: boolean } = {}
): Promise<CompileStylesResult> {
  const entries = resolveStyleEntries(config, root);
  const warnings: string[] = [];
  const staticDir = config.staticDir || "static";
  let cli: string | null | undefined;

  await Promise.all(entries.map(async (entry) => {
    const relInput = relative(root, entry.input) || entry.input;
    if (!existsSync(entry.input)) {
      throw new Error(`${relInput}: stylesheet not found (listed in \`styles\` in campsite.config.js)`);
    }
    const outPath = join(outDir, entry.output);
    if (existsSync(outPath)) {
      warnings.push(`${staticDir}/${entry.output} is replaced by the compiled ${relInput}. Delete ${staticDir}/${entry.output}; it's no longer needed.`);
    }
    await ensureDir(dirname(outPath));

    if (!entry.tailwind) {
      await copyFile(entry.input, outPath);
      return;
    }

    if (cli === undefined) cli = findTailwindCli(root);
    if (!cli) {
      throw new Error(`${relInput} uses Tailwind, but the Tailwind CLI isn't installed. Run: ${TAILWIND_INSTALL_HINT}`);
    }
    const args = ["-i", entry.input, "-o", outPath];
    // Tailwind minifies its own output safely, so production builds always minify it
    // (as the old `build:css` scripts did). minifyCSS controls the general CSS minifier.
    if (!options.devMode) args.push("--minify");
    const result = await runTailwind(cli, args, root);
    if (result.code !== 0 || !existsSync(outPath)) {
      const details = result.output.trim().split("\n").filter((line) => !/^≈ tailwindcss/.test(line)).join("\n");
      throw new Error(`${relInput}: Tailwind failed${details ? `\n${details}` : ""}`);
    }
  }));

  return { entries, warnings };
}

/** Human-readable list for logs: "src/styles/style.css → /style.css (Tailwind)". */
export function describeStyleEntry(entry: StyleEntry, root: string): string {
  return `${relative(root, entry.input) || basename(entry.input)} → /${entry.output}${entry.tailwind ? " (Tailwind)" : ""}`;
}
