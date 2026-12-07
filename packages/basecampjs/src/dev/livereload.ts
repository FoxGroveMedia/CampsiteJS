import type { IncomingMessage, ServerResponse } from "http";

/** URL the browser connects to for live-reload events (Server-Sent Events). */
export const LIVE_RELOAD_PATH = "/__campsite/livereload";

/**
 * Injected into every HTML page served by `camper dev`. Reloads the page after a
 * rebuild, swaps stylesheets in place when only CSS changed, and shows build errors
 * in a banner until the next successful build. Never added to production output.
 */
export const LIVE_RELOAD_SCRIPT = `<script data-campsite-livereload>
(() => {
  const es = new EventSource("${LIVE_RELOAD_PATH}");
  let banner = null;
  const clear = () => { if (banner) { banner.remove(); banner = null; } };
  es.addEventListener("reload", () => location.reload());
  es.addEventListener("css", () => {
    clear();
    document.querySelectorAll('link[rel="stylesheet"]').forEach((link) => {
      const url = new URL(link.href, location.href);
      if (url.origin !== location.origin) return;
      url.searchParams.set("campsite", Date.now());
      link.href = url.href;
    });
  });
  es.addEventListener("build-error", (event) => {
    clear();
    banner = document.createElement("div");
    banner.setAttribute("role", "alert");
    banner.style.cssText = "position:fixed;left:16px;right:16px;bottom:16px;z-index:2147483647;padding:14px 16px;border-radius:10px;background:#2b0b0b;color:#ffd7d7;font:13px/1.5 ui-monospace,Menlo,monospace;white-space:pre-wrap;box-shadow:0 10px 30px rgba(0,0,0,.4)";
    banner.textContent = "CampsiteJS build failed\\n\\n" + JSON.parse(event.data);
    document.body.appendChild(banner);
  });
})();
</script>`;

/** Insert the live-reload script before </body> (or at the end if there is none). */
export function injectLiveReload(html: string): string {
  const index = html.toLowerCase().lastIndexOf("</body>");
  return index === -1 ? html + LIVE_RELOAD_SCRIPT : html.slice(0, index) + LIVE_RELOAD_SCRIPT + html.slice(index);
}

export interface LiveReload {
  /** Handles the live-reload endpoint. Returns true when the request was handled. */
  handle(req: IncomingMessage, res: ServerResponse): boolean;
  /** Full page reload in every connected browser. */
  reload(): void;
  /** Re-fetch stylesheets without reloading the page. */
  reloadCss(): void;
  /** Show a build error banner in every connected browser. */
  error(message: string): void;
  /** Number of connected browsers. */
  readonly clients: number;
  close(): void;
}

export function createLiveReload(): LiveReload {
  const clients = new Set<ServerResponse>();

  const send = (event: string, data: unknown = ""): void => {
    const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const res of clients) res.write(payload);
  };

  // Comments keep idle connections from being closed by proxies or the browser
  const keepAlive = setInterval(() => {
    for (const res of clients) res.write(": keep-alive\n\n");
  }, 30_000);
  keepAlive.unref();

  return {
    handle(req, res) {
      if ((req.url || "").split("?")[0] !== LIVE_RELOAD_PATH) return false;
      res.writeHead(200, {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache",
        Connection: "keep-alive"
      });
      res.write(": connected\n\n");
      clients.add(res);
      req.on("close", () => clients.delete(res));
      return true;
    },
    reload: () => send("reload"),
    reloadCss: () => send("css"),
    error: (message) => send("build-error", message),
    get clients() {
      return clients.size;
    },
    close() {
      clearInterval(keepAlive);
      for (const res of clients) res.end();
      clients.clear();
    }
  };
}
