import { existsSync } from "fs";
import { readFile } from "fs/promises";
import { join, dirname, resolve, sep } from "path";
import { pathToFileURL, fileURLToPath } from "url";
import type { CampsiteConfig, Config } from "./types.js";

/**
 * Optional helper for campsite.config.js that gives editors autocomplete:
 * `import { defineConfig } from "basecampjs"; export default defineConfig({ ... })`.
 * Returns the config unchanged. The JSDoc `@type {import('basecampjs').Config}` comment does the same without an import.
 */
export function defineConfig(config: Config): Config {
  return config;
}

const __dirname = dirname(fileURLToPath(import.meta.url));

/** Placeholder siteUrl written by the scaffolder. Builds warn until it's replaced. */
export const PLACEHOLDER_SITE_URL = "https://example.com";

/**
 * Default configuration.
 *
 * Folder convention: `src/` holds your source, `static/` holds static assets that
 * are copied as-is, and `public/` is the generated build output (deploy this folder).
 */
export const defaultConfig: CampsiteConfig = {
  siteName: "Campsite",
  siteUrl: PLACEHOLDER_SITE_URL,
  srcDir: "src",
  outDir: "public",
  staticDir: "static",
  templateEngine: "nunjucks",
  frontmatter: true,
  minifyCSS: false,
  minifyHTML: false,
  cacheBustAssets: false,
  excludeFiles: [],
  compressPhotos: false,
  compressionSettings: {
    quality: 80,
    formats: [".webp"],
    inputFormats: [".jpg", ".jpeg", ".png"],
    preserveOriginal: true,
    pictureElements: true,
    widths: [640, 1280, 1920]
  },
  port: 4173,
  integrations: { nunjucks: true, liquid: false, mustache: false, vue: false, alpine: false }
};

/**
 * Load campsite.config.js from a project root, merged with defaults.
 *
 * Throws if campsite.config.js exists but can't be loaded, instead of silently
 * building with defaults.
 */
export async function loadConfig(root: string): Promise<CampsiteConfig> {
  const configPath = join(root, "campsite.config.js");
  const defaults: CampsiteConfig = {
    ...defaultConfig,
    compressionSettings: { ...defaultConfig.compressionSettings },
    integrations: { ...defaultConfig.integrations }
  };
  if (!existsSync(configPath)) return defaults;

  let user: Partial<CampsiteConfig>;
  try {
    const imported = await import(pathToFileURL(configPath).href);
    user = imported.default || imported;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    throw new Error(`Could not load campsite.config.js: ${message}`);
  }

  const merged: CampsiteConfig = { ...defaults, ...user };
  merged.compressionSettings = { ...defaults.compressionSettings, ...(user.compressionSettings || {}) };
  merged.integrations = { ...defaults.integrations, ...(user.integrations || {}) };

  // Legacy projects that build *into* static/ keep their assets in public/.
  if (!("staticDir" in user) && merged.outDir === "static") {
    merged.staticDir = "public";
  }
  return merged;
}

export interface ConfigIssues {
  /** Problems that would break the build or delete files. Builds stop on these. */
  errors: string[];
  /** Problems worth fixing before you deploy. Builds continue. */
  warnings: string[];
}

/**
 * Validate a resolved config against its project root.
 */
export function getConfigIssues(config: CampsiteConfig, root: string): ConfigIssues {
  const errors: string[] = [];
  const warnings: string[] = [];
  const rootDir = resolve(root);
  const out = resolve(root, config.outDir || "public");
  const assets = resolve(root, config.staticDir || "static");
  const src = resolve(root, config.srcDir || "src");

  if (out === rootDir) {
    errors.push(`outDir "${config.outDir}" is the project root. The build empties outDir before every run. Use outDir: "public".`);
  }
  if (out === assets) {
    errors.push(`outDir and staticDir are both "${config.outDir}". The build empties outDir before every run, which would delete your static assets. Use outDir: "public" and staticDir: "static".`);
  }
  if (out === src || src.startsWith(out + sep)) {
    errors.push(`outDir "${config.outDir}" contains your source folder "${config.srcDir}", which the build would delete. Use outDir: "public".`);
  }
  if (!config.siteUrl || /^https?:\/\/(www\.)?example\.com\/?$/i.test(config.siteUrl)) {
    warnings.push(`siteUrl is "${config.siteUrl || ""}". Set siteUrl in campsite.config.js to your real domain so sitemap.xml and robots.txt link to the right place.`);
  }
  return { errors, warnings };
}

/**
 * Get the version from package.json
 */
export async function getVersion(): Promise<string> {
  try {
    const pkgPath = join(__dirname, "..", "package.json");
    const raw = await readFile(pkgPath, "utf8");
    const pkg = JSON.parse(raw) as { version?: string };
    return pkg.version || "0.0.0";
  } catch {
    return "0.0.0";
  }
}
