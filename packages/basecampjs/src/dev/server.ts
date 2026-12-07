import { createServer, IncomingMessage, ServerResponse, Server } from "http";
import { existsSync } from "fs";
import { readFile, stat } from "fs/promises";
import { join } from "path";
import { getExt } from "../utils/fs.js";
import { kolor } from "../utils/logger.js";
import { injectLiveReload, type LiveReload } from "./livereload.js";

const MIME_TYPES: Record<string, string> = {
  ".html": "text/html",
  ".css": "text/css",
  ".js": "application/javascript",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".avif": "image/avif",
  ".ico": "image/x-icon",
  ".txt": "text/plain",
  ".xml": "application/xml",
  ".map": "application/json",
  ".pdf": "application/pdf",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".otf": "font/otf",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".mp3": "audio/mpeg",
  ".webmanifest": "application/manifest+json"
};

export interface ServeOptions {
  /** Live reload (used by `camper dev`): injects a small script into HTML pages. */
  liveReload?: LiveReload;
}

/**
 * Serve static files from a directory
 */
export function serve(outDir: string, port: number = 4173, options: ServeOptions = {}): Server {
  const { liveReload } = options;
  const server = createServer(async (req: IncomingMessage, res: ServerResponse) => {
    if (liveReload?.handle(req, res)) return;
    const urlPath = decodeURI((req.url || "/").split("?")[0]);
    const safePath = urlPath.replace(/\.\.+/g, "");
    const requestPath = safePath.replace(/^\/+/, "") || "index.html";
    let filePath = join(outDir, requestPath);
    const notFoundPath = join(outDir, "404.html");
    const indexPath = join(outDir, "index.html");
    let isNotFoundResponse = false;

    try {
      const stats = await stat(filePath);
      if (stats.isDirectory()) {
        filePath = join(filePath, "index.html");
        await stat(filePath);
      }
    } catch {
      if (existsSync(notFoundPath)) {
        filePath = notFoundPath;
        isNotFoundResponse = true;
      } else {
        filePath = indexPath;
      }
    }

    try {
      const data = await readFile(filePath);
      const ext = getExt(filePath);
      const type = MIME_TYPES[ext] || "text/plain";
      const headers: Record<string, string> = { "Content-Type": type.startsWith("text/") || type.endsWith("javascript") || type.endsWith("json") || type.endsWith("xml") ? `${type}; charset=utf-8` : type };
      if (liveReload) headers["Cache-Control"] = "no-store";
      res.writeHead(isNotFoundResponse ? 404 : 200, headers);
      res.end(liveReload && ext === ".html" ? injectLiveReload(data.toString("utf8")) : data);
    } catch {
      res.writeHead(404, { "Content-Type": "text/plain" });
      res.end("Not found");
    }
  });

  server.listen(port, () => {
    console.log(kolor.green(`Serving at http://localhost:${port}`));
  });

  return server;
}
