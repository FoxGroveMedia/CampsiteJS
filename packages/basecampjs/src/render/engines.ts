import { existsSync } from "fs";
import { readFile } from "fs/promises";
import { basename, join } from "path";
import nunjucks from "nunjucks";
import { Liquid } from "liquidjs";
import Mustache from "mustache";
import MarkdownIt from "markdown-it";
import matter from "gray-matter";
import { normalizeUrl } from "../utils/paths.js";
import { walkFiles, getExt } from "../utils/fs.js";
import { kolor } from "../utils/logger.js";

export const md = new MarkdownIt({ html: true, linkify: true, typographer: true });

/**
 * Create and configure a Nunjucks environment
 */
export function createNunjucksEnv(
  layoutsDir: string,
  pagesDir: string,
  srcDir: string,
  partialsDir: string
): nunjucks.Environment {
  // Allow templates to resolve from layouts, partials, pages, or the src root
  const searchPaths = [layoutsDir, partialsDir, pagesDir, srcDir].filter(Boolean);
  const env = new nunjucks.Environment(
    new nunjucks.FileSystemLoader(searchPaths, { noCache: true }),
    { autoescape: false }
  );
  
  // Add isActive filter for navigation menus
  // Usage: {{ item.url | isActive(page.path) }}
  env.addFilter('isActive', function(url: string, currentPath: string) {
    if (!url || !currentPath) return false;
    return normalizeUrl(url) === normalizeUrl(currentPath);
  });
  
  return env;
}

/**
 * Create and configure a Liquid environment
 */
export function createLiquidEnv(
  layoutsDir: string,
  pagesDir: string,
  srcDir: string,
  partialsDir: string
): Liquid {
  // Liquid loader will search these roots for partials/layouts
  const root = [layoutsDir, partialsDir, pagesDir, srcDir].filter(Boolean);
  const liquidEnv = new Liquid({
    root,
    extname: ".liquid",
    cache: false
  });
  
  // Add isActive filter for navigation menus
  // Usage: {{ item.url | isActive: page.path }}
  liquidEnv.registerFilter('isActive', function(url: string, currentPath: string) {
    if (!url || !currentPath) return false;
    return normalizeUrl(url) === normalizeUrl(currentPath);
  });
  
  return liquidEnv;
}

/**
 * Load all Mustache partials from a directory
 */
export async function loadMustachePartials(partialsDir: string): Promise<Record<string, string>> {
  const partials: Record<string, string> = {};
  if (!existsSync(partialsDir)) return partials;
  
  try {
    const files = await walkFiles(partialsDir);
    await Promise.all(files.map(async (file) => {
      if (getExt(file) === ".mustache") {
        const content = await readFile(file, "utf8");
        const partialName = basename(file, ".mustache");
        partials[partialName] = content;
      }
    }));
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(kolor.yellow(`Warning: Failed to load Mustache partials: ${message}`));
  }
  
  return partials;
}

interface LayoutContext {
  page?: Record<string, unknown>;
  site?: { name?: string };
  [key: string]: unknown;
}

/** Maximum depth of nested layouts (layout → parent → …) before the build errors. */
export const MAX_LAYOUT_DEPTH = 10;

/**
 * Render content with a layout.
 *
 * Layouts can be chained: a layout file may start with front matter that sets its
 * own `layout:`, and its rendered output becomes the `content` of that parent.
 * Other front matter keys in a layout act as defaults for `page.*` (the page's own
 * front matter wins). Works for Nunjucks, Liquid and Mustache layouts.
 *
 *   ---                      ← src/layouts/post.njk
 *   layout: base.njk
 *   ---
 *   <article>{{ content | safe }}</article>
 *
 * Nunjucks layouts can also use `{% extends "base.njk" %}` with blocks.
 */
export async function renderWithLayout(
  layoutName: string | undefined,
  html: string,
  ctx: LayoutContext,
  env: nunjucks.Environment,
  liquidEnv: Liquid,
  layoutsDir: string,
  partials: Record<string, string> = {},
  chain: string[] = []
): Promise<string> {
  if (!layoutName) return html;
  if (chain.includes(layoutName)) {
    throw new Error(`Layout loop: ${[...chain, layoutName].join(" → ")}`);
  }
  if (chain.length >= MAX_LAYOUT_DEPTH) {
    throw new Error(`Layouts are nested more than ${MAX_LAYOUT_DEPTH} levels deep: ${[...chain, layoutName].join(" → ")}`);
  }

  // Read the layout's own front matter, if it has any.
  const layoutPath = join(layoutsDir, layoutName);
  let layoutData: Record<string, unknown> = {};
  let layoutBody: string | null = null;
  if (existsSync(layoutPath)) {
    const raw = await readFile(layoutPath, "utf8");
    if (/^---\r?\n/.test(raw)) {
      const parsed = matter(raw);
      layoutData = parsed.data;
      layoutBody = parsed.content;
    } else if (getExt(layoutName) === ".mustache") {
      layoutBody = raw;
    }
  }
  const { layout: parentLayout, ...layoutDefaults } = layoutData;
  const page = { ...layoutDefaults, ...(ctx.page || {}) };

  const layoutCtx = {
    ...ctx,
    page,
    frontmatter: page,
    content: html,
    title: (page.title as string | undefined) ?? ctx.site?.name
  };

  const ext = getExt(layoutName);
  let rendered: string;
  if (ext === ".njk") {
    rendered = layoutBody !== null ? env.renderString(layoutBody, layoutCtx) : env.render(layoutName, layoutCtx);
  } else if (ext === ".liquid" || layoutName.toLowerCase().endsWith(".liquid.html")) {
    rendered = layoutBody !== null
      ? await liquidEnv.parseAndRender(layoutBody, layoutCtx) as string
      : await liquidEnv.renderFile(layoutName, layoutCtx) as string;
  } else if (ext === ".mustache" && layoutBody !== null) {
    rendered = Mustache.render(layoutBody, layoutCtx, partials);
  } else {
    // Unknown layout type or missing Mustache layout: return unwrapped content
    return html;
  }

  if (typeof parentLayout === "string" && parentLayout) {
    return renderWithLayout(parentLayout, rendered, { ...ctx, page }, env, liquidEnv, layoutsDir, partials, [...chain, layoutName]);
  }
  return rendered;
}

// Re-export Mustache for use in page rendering
export { Mustache };
