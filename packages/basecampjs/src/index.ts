#!/usr/bin/env node
/**
 * BasecampJS - The engine powering CampsiteJS
 * 
 * This is the main entry point that re-exports the public API
 * and runs the CLI when executed directly.
 */

// Type exports
export type {
  Config,
  CampsiteConfig,
  CompressionSettings,
  Integrations,
  ConfigHooks,
  PageFrontmatter,
  PageContext,
  RenderOptions,
  Collections,
  BuildOptions,
  ProcessedImage,
  AssetMap,
  SitemapUrl,
  MakeContentResult
} from "./types.js";

export type { ConfigIssues } from "./config.js";
export type { AgentsGuideOptions } from "./agents.js";
export type { StyleEntry } from "./build/styles.js";
export type { ServeOptions } from "./dev/server.js";

// Public API exports
export { loadConfig, defaultConfig, getVersion, getConfigIssues, defineConfig } from "./config.js";
export { build } from "./build/pipeline.js";
export { serve } from "./dev/server.js";
export { dev } from "./dev/watcher.js";
export { init, clean, check, list, upgrade, makeContent, agents, writeAgentFiles } from "./scaffolding.js";
export { agentsGuide } from "./agents.js";
export { wrapImagesInPicture } from "./build/assets.js";
export { compileStyles, resolveStyleEntries } from "./build/styles.js";

// Template engine utilities
export { createNunjucksEnv, createLiquidEnv, md } from "./render/engines.js";

// Utility exports for advanced users
export { slugify, formatDate, toUrlPath, normalizeUrl } from "./utils/paths.js";
export { walkFiles, ensureDir, cleanDir, getExt, formatBytes } from "./utils/fs.js";

// Run the CLI only when executed as `camper` / `campsite`, not when imported as a library
import { realpathSync } from "fs";
import { fileURLToPath } from "url";
import { main } from "./cli.js";
import { kolor } from "./utils/logger.js";

function isCliEntry(): boolean {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    return realpathSync(entry) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isCliEntry()) {
  main().catch((err) => {
    const message = err instanceof Error ? err.message : String(err);
    console.error(kolor.red(`✖ ${message}`));
    if (process.env.DEBUG) console.error(err);
    process.exit(1);
  });
}
