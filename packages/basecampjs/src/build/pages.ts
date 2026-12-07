import { existsSync } from "fs";
import { cp, readFile, writeFile } from "fs/promises";
import { dirname, join, relative } from "path";
import matter from "gray-matter";
import nunjucks from "nunjucks";
import { Liquid } from "liquidjs";
import { ensureDir, getExt } from "../utils/fs.js";
import { toUrlPath, normalizeUrl } from "../utils/paths.js";
import { md, loadMustachePartials, renderWithLayout, Mustache } from "../render/engines.js";
import type { CampsiteConfig, PageFrontmatter, PageContext, Collections, RenderOptions } from "../types.js";

/**
 * Read and parse frontmatter from a file
 */
export async function readWithFrontmatter(filePath: string): Promise<matter.GrayMatterFile<string>> {
  const raw = await readFile(filePath, "utf8");
  return matter(raw);
}

/**
 * Names CampsiteJS puts in every template context. A collection with one of these names
 * (e.g. src/collections/page.json) is still available as `collections.<name>`, but is
 * not copied to the top level, so it can't silently replace a built-in.
 * `site` is special: see pageContext().
 */
export const RESERVED_CONTEXT_NAMES = ["site", "page", "frontmatter", "collections", "content", "title", "isActive"] as const;

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * Plain-language warnings for collections whose names clash with built-in template
 * variables. Empty when there's nothing to report.
 */
export function getCollectionWarnings(data: Collections, config: CampsiteConfig): string[] {
  const warnings: string[] = [];
  for (const name of RESERVED_CONTEXT_NAMES) {
    if (!(name in data)) continue;
    if (name === "site") {
      const site = data.site;
      if (!isPlainObject(site)) {
        warnings.push(`src/collections/site.json isn't a JSON object, so it can't extend \`site\`. Use \`collections.site\` in templates.`);
        continue;
      }
      if ("config" in site) {
        warnings.push(`src/collections/site.json has a "config" key. \`site.config\` is always your campsite.config.js; use \`collections.site.config\` for the JSON value.`);
      }
      if (typeof site.name === "string" && site.name !== config.siteName) {
        warnings.push(`\`site.name\` is "${site.name}" from src/collections/site.json, which differs from siteName "${config.siteName}" in campsite.config.js. Set them to the same value to avoid confusion.`);
      }
      continue;
    }
    warnings.push(`src/collections/${name}.json uses a reserved name, so \`${name}\` in templates is the built-in value. Use \`collections.${name}\` to reach your data, or rename the file.`);
  }
  return warnings;
}

/**
 * Build page context object for template rendering.
 *
 * Every collection is available as `collections.<name>` and, unless its name is reserved,
 * as a top-level variable. Built-ins always win. A `site.json` collection extends `site`
 * (so `site.phone` works), but `site.config` is always the real config.
 * `page` and `frontmatter` are the same object; `page` is the documented name.
 */
export function pageContext(
  frontmatter: PageFrontmatter,
  html: string,
  config: CampsiteConfig,
  relPath: string,
  data: Collections,
  path: string = "/"
): PageContext {
  // Helper function to check if a URL is active/current
  const isActive = (url: string): boolean => {
    if (!url) return false;
    return normalizeUrl(path) === normalizeUrl(url);
  };

  const topLevelData: Collections = {};
  for (const [name, value] of Object.entries(data)) {
    if (!(RESERVED_CONTEXT_NAMES as readonly string[]).includes(name)) topLevelData[name] = value;
  }
  const siteData = isPlainObject(data.site) ? data.site : {};
  const page = { ...frontmatter, content: html, source: relPath, path };

  return {
    ...topLevelData,
    site: { name: config.siteName, ...siteData, config },
    page,
    frontmatter: page,
    collections: data,
    isActive
  };
}

/**
 * Determine if markdown rendering should be applied
 */
export function shouldRenderMarkdown(
  frontmatter: PageFrontmatter | undefined,
  _config: CampsiteConfig,
  defaultValue: boolean
): boolean {
  if (typeof frontmatter?.markdown === "boolean") return frontmatter.markdown;
  return defaultValue;
}

/**
 * Render a single page file
 */
export async function renderPage(filePath: string, options: RenderOptions): Promise<void> {
  try {
    await renderPageFile(filePath, options);
  } catch (err) {
    // Name the file that failed: template engines often report "(unknown path)"
    const file = relative(dirname(dirname(options.pagesDir)), filePath);
    const message = (err instanceof Error ? err.message : String(err)).replace(/^\(unknown path\)\s*/, "");
    const wrapped = new Error(`${file}: ${message}`);
    (wrapped as Error & { cause?: unknown }).cause = err;
    throw wrapped;
  }
}

async function renderPageFile(filePath: string, options: RenderOptions): Promise<void> {
  const { pagesDir, layoutsDir, outDir, env, liquidEnv, config, data, partialsDir } = options;
  const rel = relative(pagesDir, filePath);
  const ext = getExt(filePath);
  const outRel = rel.replace(/\.liquid(\.html)?$/i, ".html").replace(ext, ".html");
  const outPath = join(outDir, outRel);
  const path = toUrlPath(outRel);
  await ensureDir(dirname(outPath));
  
  // Load Mustache partials if needed
  const fileContent = await readFile(filePath, "utf8");
  const partials = (ext === ".mustache" || fileContent.match(/layout:.*\.mustache/)) 
    ? await loadMustachePartials(partialsDir) 
    : {};

  // Helper function to finalize and write the rendered page
  const finalizePage = async (pageHtml: string, frontmatter: PageFrontmatter): Promise<void> => {
    const ctx = pageContext(frontmatter, pageHtml, config, rel, data, path);
    const rendered = await renderWithLayout(
      frontmatter.layout,
      pageHtml,
      ctx,
      env as nunjucks.Environment,
      liquidEnv as Liquid,
      layoutsDir,
      partials
    );
    await writeFile(outPath, rendered, "utf8");
  };

  if (ext === ".md") {
    const parsed = await readWithFrontmatter(filePath);
    const html = md.render(parsed.content);
    await finalizePage(html, parsed.data as PageFrontmatter);
    return;
  }

  if (ext === ".njk") {
    const parsed = await readWithFrontmatter(filePath);
    const ctx = pageContext(parsed.data as PageFrontmatter, parsed.content, config, rel, data, path);
    // Note: path option not officially in types but supported by nunjucks
    let pageHtml: string = (env as nunjucks.Environment).renderString(parsed.content, ctx);
    if (shouldRenderMarkdown(parsed.data as PageFrontmatter, config, false)) {
      pageHtml = md.render(pageHtml);
    }
    await finalizePage(pageHtml, parsed.data as PageFrontmatter);
    return;
  }

  if (ext === ".liquid" || filePath.toLowerCase().endsWith(".liquid.html")) {
    const parsed = await readWithFrontmatter(filePath);
    const ctx = pageContext(parsed.data as PageFrontmatter, parsed.content, config, rel, data, path);
    let pageHtml = await (liquidEnv as Liquid).parseAndRender(parsed.content, ctx) as string;
    if (shouldRenderMarkdown(parsed.data as PageFrontmatter, config, false)) {
      pageHtml = md.render(pageHtml);
    }
    await finalizePage(pageHtml, parsed.data as PageFrontmatter);
    return;
  }

  if (ext === ".mustache") {
    const parsed = await readWithFrontmatter(filePath);
    const ctx = pageContext(parsed.data as PageFrontmatter, parsed.content, config, rel, data, path);
    let pageHtml = Mustache.render(parsed.content, ctx, partials);
    if (shouldRenderMarkdown(parsed.data as PageFrontmatter, config, false)) {
      pageHtml = md.render(pageHtml);
    }
    await finalizePage(pageHtml, parsed.data as PageFrontmatter);
    return;
  }

  if (ext === ".html") {
    const parsed = await readWithFrontmatter(filePath);
    let pageHtml = parsed.content;
    if (shouldRenderMarkdown(parsed.data as PageFrontmatter, config, false)) {
      pageHtml = md.render(pageHtml);
    }
    await finalizePage(pageHtml, parsed.data as PageFrontmatter);
    return;
  }

  await cp(filePath, outPath);
}
