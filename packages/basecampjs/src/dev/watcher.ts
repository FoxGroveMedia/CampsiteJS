import { relative, resolve } from "path";
import chokidar from "chokidar";
import { loadConfig } from "../config.js";
import { build } from "../build/pipeline.js";
import { serve } from "./server.js";
import { createLiveReload } from "./livereload.js";
import { getExt } from "../utils/fs.js";
import { kolor } from "../utils/logger.js";

/**
 * Start development mode: build, serve, rebuild on every change, and live-reload
 * open browsers (stylesheets are swapped in place when only CSS changed).
 */
export async function dev(cwdArg: string = process.cwd()): Promise<void> {
  const liveReload = createLiveReload();
  let building = false;
  let pending = false;
  let changed = new Set<string>();

  const runBuild = async (): Promise<void> => {
    if (building) {
      pending = true;
      return;
    }
    building = true;
    const batch = changed;
    changed = new Set();
    try {
      // Skip image compression, minification, and cache busting during dev mode for faster rebuilds
      await build(cwdArg, { skipImageCompression: true, devMode: true });
      const cssOnly = batch.size > 0 && [...batch].every((file) => getExt(file) === ".css");
      if (cssOnly) liveReload.reloadCss();
      else liveReload.reload();
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error(kolor.red(`Build failed: ${message}`));
      liveReload.error(message);
    } finally {
      building = false;
      if (pending) {
        pending = false;
        runBuild();
      }
    }
  };

  await runBuild();

  const config = await loadConfig(cwdArg);
  const srcDir = resolve(cwdArg, config.srcDir || "src");
  const publicDir = resolve(cwdArg, config.staticDir || "static");
  const outDir = resolve(cwdArg, config.outDir || "public");
  const watcher = chokidar.watch([srcDir, publicDir], { ignoreInitial: true });

  watcher.on("all", (event: string, path: string) => {
    console.log(kolor.cyan(`↻ ${event}: ${relative(cwdArg, path)}`));
    changed.add(path);
    runBuild();
  });

  serve(outDir, config.port || 4173, { liveReload });
  console.log(kolor.dim("Live reload is on: open pages refresh after each change."));
}
