import { existsSync } from "fs";
import { copyFile, readdir, readFile, rename, rm, stat, writeFile } from "fs/promises";
import { cpus } from "os";
import { basename, dirname, extname, join, relative } from "path";
import { createHash } from "crypto";
import { minify as minifyCss } from "csso";
import { minify as minifyHtml } from "html-minifier-terser";
import sharp from "sharp";
import { walkFiles, getExt, formatBytes, ensureDir } from "../utils/fs.js";
import { kolor } from "../utils/logger.js";
import type { CampsiteConfig, ProcessedImage, AssetMap, SitemapUrl } from "../types.js";

interface ImageSettings {
  quality: number;
  formats: string[];
  preserveOriginal: boolean;
  /** Extra widths (px) to generate, smaller than the original. Empty: formats only. */
  widths?: number[];
}

/**
 * Check if an image should be processed for compression
 */
export function shouldProcessImage(filePath: string, config: CampsiteConfig): boolean {
  if (!config.compressPhotos) return false;
  const ext = getExt(filePath);
  const inputFormats = config.compressionSettings?.inputFormats || [".jpg", ".jpeg", ".png"];
  return inputFormats.includes(ext);
}

/** Widths generated for responsive images unless compressionSettings.widths says otherwise. */
export const DEFAULT_IMAGE_WIDTHS = [640, 1280, 1920];
/** `sizes` used on <source> elements unless the <img> or compressionSettings.sizes sets one. */
export const DEFAULT_IMAGE_SIZES = "100vw";

/** File name suffix for a resized variant: photo.jpg → photo-640w.avif */
export const widthSuffix = (width: number): string => `-${width}w`;

/** The responsive widths to generate, from config (sorted, unique, positive integers). */
export function resolveImageWidths(config: CampsiteConfig): number[] {
  const widths = config.compressionSettings?.widths;
  const list = Array.isArray(widths) ? widths : DEFAULT_IMAGE_WIDTHS;
  return [...new Set(list.filter((w) => Number.isInteger(w) && w > 0))].sort((a, b) => a - b);
}

/** Displayed width of an image, honoring EXIF rotation. */
async function displayWidth(input: string | Buffer): Promise<number | undefined> {
  try {
    const meta = await sharp(input).metadata();
    return meta.orientation && meta.orientation >= 5 ? meta.height : meta.width;
  } catch {
    return undefined;
  }
}

/** Run fn over items with at most `limit` running at once. */
async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await fn(items[index]);
    }
  });
  await Promise.all(workers);
  return results;
}

/**
 * Process a single image file: convert it to each format at full size and at every
 * configured width smaller than the original (photo-640w.avif …). When `cacheDir` is
 * given, results are reused across builds for unchanged images and settings.
 */
export async function processImage(
  inputPath: string,
  _outDir: string,
  settings: ImageSettings,
  cacheDir?: string,
  usedCacheFiles?: Set<string>
): Promise<ProcessedImage[]> {
  const ext = extname(inputPath);
  const baseName = basename(inputPath, ext);
  const dir = dirname(inputPath);
  const quality = settings.quality || 80;
  const formats = settings.formats || [".webp"];

  const results: ProcessedImage[] = [];
  let input: Buffer;
  try {
    input = await readFile(inputPath);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(kolor.red(`Failed to read ${basename(inputPath)}: ${message}`));
    return results;
  }
  const originalWidth = await displayWidth(input);
  const widths = originalWidth ? (settings.widths || []).filter((w) => w < originalWidth) : [];
  const hash = createHash("sha1").update(input).update(JSON.stringify({ quality, v: 1 })).digest("hex");

  for (const format of formats) {
    const targets: Array<number | undefined> = [undefined, ...widths];
    for (const width of targets) {
      // Never overwrite the original with itself
      if (width === undefined && format.toLowerCase() === ext.toLowerCase()) continue;
      const suffix = width === undefined ? "" : widthSuffix(width);
      const outputPath = join(dir, `${baseName}${suffix}${format}`);
      const cacheFile = cacheDir ? join(cacheDir, `${hash}${suffix}${format}`) : undefined;
      if (cacheFile) usedCacheFiles?.add(cacheFile);
      try {
        let cached = false;
        if (cacheFile && existsSync(cacheFile)) {
          await copyFile(cacheFile, outputPath);
          cached = true;
        } else {
          let image = sharp(input).rotate();
          if (width !== undefined) image = image.resize({ width, withoutEnlargement: true });
          if (format === ".webp") image = image.webp({ quality });
          else if (format === ".avif") image = image.avif({ quality });
          else if (format === ".jpg" || format === ".jpeg") image = image.jpeg({ quality });
          else if (format === ".png") image = image.png({ quality });
          else continue;
          await image.toFile(outputPath);
          if (cacheFile && cacheDir) {
            await ensureDir(cacheDir);
            await copyFile(outputPath, cacheFile);
          }
        }
        const stats = await stat(outputPath);
        results.push({ path: outputPath, format, size: stats.size, width: width ?? originalWidth, cached });
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        const label = width === undefined ? format : `${format} (${width}px)`;
        console.error(kolor.red(`Failed to convert ${basename(inputPath)} to ${label}: ${message}`));
      }
    }
  }

  return results;
}

export interface ProcessImagesOptions {
  /** Reuse generated images across builds (default: none). The build uses node_modules/.cache/campsite/images. */
  cacheDir?: string;
}

/**
 * Process all images in output directory
 */
export async function processImages(outDir: string, config: CampsiteConfig, options: ProcessImagesOptions = {}): Promise<void> {
  if (!config.compressPhotos) return;

  const settings: ImageSettings = {
    quality: config.compressionSettings?.quality || 80,
    formats: config.compressionSettings?.formats || [".webp"],
    preserveOriginal: config.compressionSettings?.preserveOriginal !== false,
    widths: resolveImageWidths(config)
  };

  console.log(kolor.cyan("🖼️  Processing images..."));

  const files = await walkFiles(outDir);
  const imageFiles = files.filter((file) => shouldProcessImage(file, config));

  if (imageFiles.length === 0) {
    console.log(kolor.dim("No images found to process"));
    return;
  }

  let totalGenerated = 0;
  let totalCached = 0;
  let totalOriginalSize = 0;
  let totalConvertedSize = 0;
  const concurrency = Math.max(2, Math.min(8, cpus().length));
  const usedCacheFiles = new Set<string>();

  await mapLimit(imageFiles, concurrency, async (file) => {
    const originalStats = await stat(file);
    totalOriginalSize += originalStats.size;

    const results = await processImage(file, outDir, settings, options.cacheDir, usedCacheFiles);

    if (results.length > 0) {
      const formats = [...new Set(results.map((r) => r.format.slice(1)))].join(", ");
      const sizes = new Set(results.map((r) => r.width)).size;
      const rel = relative(outDir, file);
      console.log(kolor.dim(`  ${rel} → ${formats}${sizes > 1 ? ` (${sizes} sizes)` : ""}`));

      results.forEach((r) => {
        totalConvertedSize += r.size;
        totalGenerated++;
        if (r.cached) totalCached++;
      });
    }

    // Remove original if preserveOriginal is false
    if (!settings.preserveOriginal && results.length > 0) {
      await rm(file, { force: true });
    }
  });

  // Drop cache entries for images or settings that are no longer used, so the cache doesn't grow forever
  if (options.cacheDir && existsSync(options.cacheDir)) {
    const entries = await readdir(options.cacheDir).catch(() => [] as string[]);
    await Promise.all(entries
      .map((name) => join(options.cacheDir!, name))
      .filter((file) => !usedCacheFiles.has(file))
      .map((file) => rm(file, { force: true })));
  }

  const savedBytes = totalOriginalSize - totalConvertedSize;
  const savedPercent = totalOriginalSize > 0 ? ((savedBytes / totalOriginalSize) * 100).toFixed(1) : 0;

  const fromCache = totalCached > 0 ? ` (${totalCached} reused from cache)` : "";
  console.log(kolor.green(`✓ Generated ${totalGenerated} image(s)${fromCache}`));
  if (!settings.preserveOriginal) {
    console.log(kolor.green(`  Saved ${formatBytes(savedBytes)} (${savedPercent}% reduction)`));
  }
}

const IMAGE_MIME: Record<string, string> = {
  ".avif": "image/avif",
  ".webp": "image/webp",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png"
};
/** Most efficient formats first; browsers use the first <source> they support. */
const SOURCE_ORDER = [".avif", ".webp", ".png", ".jpg", ".jpeg"];

const escapeRegExp = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const escapeAttr = (text: string): string => text.replace(/&/g, "&amp;").replace(/"/g, "&quot;");

/**
 * Wrap local <img> tags in <picture> elements that offer the compressed formats
 * generated by processImages(). When resized variants exist (photo-640w.avif …),
 * each <source> lists them in `srcset` with width descriptors plus a `sizes`
 * attribute (from the <img>'s own `sizes`, compressionSettings.sizes, or "100vw"),
 * so browsers download the smallest file that fits.
 *
 * Only images whose variants exist on disk are wrapped. Skips remote/data URLs,
 * images already inside <picture>, images with their own srcset, and any
 * <img data-no-picture>.
 *
 * Returns the number of images wrapped.
 */
export async function wrapImagesInPicture(outDir: string, config: CampsiteConfig): Promise<number> {
  const settings = config.compressionSettings;
  const inputFormats = (settings?.inputFormats || [".jpg", ".jpeg", ".png"]).map((f) => f.toLowerCase());
  const formats = (settings?.formats || [])
    .map((f) => f.toLowerCase())
    .filter((f) => IMAGE_MIME[f])
    .sort((a, b) => SOURCE_ORDER.indexOf(a) - SOURCE_ORDER.indexOf(b));
  if (formats.length === 0) return 0;
  const defaultSizes = settings?.sizes || DEFAULT_IMAGE_SIZES;

  const dirListings = new Map<string, string[]>();
  const listDir = async (dir: string): Promise<string[]> => {
    if (!dirListings.has(dir)) dirListings.set(dir, await readdir(dir).catch(() => []));
    return dirListings.get(dir)!;
  };
  const widthCache = new Map<string, Promise<number | undefined>>();
  const widthOf = (file: string): Promise<number | undefined> => {
    if (!widthCache.has(file)) widthCache.set(file, displayWidth(file));
    return widthCache.get(file)!;
  };

  const htmlFiles = (await walkFiles(outDir)).filter((file) => getExt(file) === ".html");
  let wrapped = 0;

  for (const htmlFile of htmlFiles) {
    const html = await readFile(htmlFile, "utf8");
    const pictureRanges: Array<[number, number]> = [];
    for (const m of html.matchAll(/<picture\b[\s\S]*?<\/picture>/gi)) {
      pictureRanges.push([m.index ?? 0, (m.index ?? 0) + m[0].length]);
    }

    const pictureFor = async (tag: string, offset: number): Promise<string | null> => {
      if (pictureRanges.some(([start, end]) => offset >= start && offset < end)) return null;
      if (/\sdata-no-picture\b/i.test(tag) || /\ssrcset\s*=/i.test(tag)) return null;

      const srcMatch = tag.match(/\ssrc\s*=\s*(["'])(.*?)\1/i);
      if (!srcMatch) return null;
      const src = srcMatch[2];
      if (/^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(src)) return null; // http:, data:, //cdn...

      const cut = src.search(/[?#]/);
      const path = cut >= 0 ? src.slice(0, cut) : src;
      const ext = extname(path).toLowerCase();
      if (!inputFormats.includes(ext)) return null;

      let filePath: string;
      try {
        const decoded = decodeURIComponent(path);
        filePath = decoded.startsWith("/") ? join(outDir, decoded) : join(dirname(htmlFile), decoded);
      } catch {
        return null;
      }

      const stem = path.slice(0, path.length - ext.length);
      const fileStem = filePath.slice(0, filePath.length - ext.length);
      const fileBase = basename(fileStem);
      const listing = await listDir(dirname(filePath));
      const sizesMatch = tag.match(/\ssizes\s*=\s*(["'])(.*?)\1/i);
      const sizes = sizesMatch ? sizesMatch[2] : defaultSizes;

      const sources: string[] = [];
      for (const format of formats) {
        if (format === ext) continue;
        const hasFull = listing.includes(`${fileBase}${format}`);
        const variantPattern = new RegExp(`^${escapeRegExp(fileBase)}-(\\d+)w${escapeRegExp(format)}$`);
        const variantWidths = listing
          .map((name) => name.match(variantPattern))
          .filter((m): m is RegExpMatchArray => m !== null)
          .map((m) => Number(m[1]))
          .sort((a, b) => a - b);
        if (!hasFull && variantWidths.length === 0) continue;

        if (variantWidths.length === 0) {
          sources.push(`<source type="${IMAGE_MIME[format]}" srcset="${stem}${format}">`);
          continue;
        }
        const candidates = variantWidths.map((w) => `${stem}${widthSuffix(w)}${format} ${w}w`);
        if (hasFull) {
          const fullWidth = (existsSync(filePath) ? await widthOf(filePath) : undefined) ?? (await widthOf(fileStem + format));
          if (fullWidth && fullWidth > variantWidths[variantWidths.length - 1]) {
            candidates.push(`${stem}${format} ${fullWidth}w`);
          }
        }
        sources.push(`<source type="${IMAGE_MIME[format]}" srcset="${candidates.join(", ")}" sizes="${escapeAttr(sizes)}">`);
      }
      if (sources.length === 0) return null;
      return `<picture>${sources.join("")}${tag}</picture>`;
    };

    let updated = "";
    let last = 0;
    for (const m of html.matchAll(/<img\b[^>]*>/gi)) {
      const offset = m.index ?? 0;
      const picture = await pictureFor(m[0], offset);
      if (picture === null) continue;
      updated += html.slice(last, offset) + picture;
      last = offset + m[0].length;
      wrapped++;
    }

    if (last > 0) {
      await writeFile(htmlFile, updated + html.slice(last), "utf8");
    }
  }

  return wrapped;
}

/**
 * Minify all CSS files in output directory
 */
export async function minifyCSSFiles(outDir: string): Promise<void> {
  const files = await walkFiles(outDir);
  const cssFiles = files.filter((file) => getExt(file) === ".css");

  await Promise.all(cssFiles.map(async (file) => {
    try {
      const css = await readFile(file, "utf8");
      const { css: minified } = minifyCss(css);
      await writeFile(file, minified, "utf8");
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error(kolor.red(`Failed to minify CSS ${relative(outDir, file)}: ${message}`));
    }
  }));
}

/**
 * Minify all HTML files in output directory
 */
export async function minifyHTMLFiles(outDir: string, config: CampsiteConfig): Promise<void> {
  const files = await walkFiles(outDir);
  const htmlFiles = files.filter((file) => getExt(file) === ".html");

  await Promise.all(htmlFiles.map(async (file) => {
    try {
      const html = await readFile(file, "utf8");
      const minified = await minifyHtml(html, {
        collapseWhitespace: true,
        removeComments: true,
        minifyCSS: !!config.minifyCSS,
        minifyJS: true,
        keepClosingSlash: true,
        removeRedundantAttributes: true,
        removeScriptTypeAttributes: true,
        removeStyleLinkTypeAttributes: true
      });
      await writeFile(file, minified, "utf8");
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error(kolor.red(`Failed to minify HTML ${relative(outDir, file)}: ${message}`));
    }
  }));
}

/**
 * Add content hashes to CSS and JS filenames for cache busting
 */
export async function cacheBustAssets(outDir: string): Promise<AssetMap> {
  const assetMap: AssetMap = {}; // original path -> hashed path
  const files = await walkFiles(outDir);
  const assetFiles = files.filter((file) => {
    const ext = getExt(file);
    return ext === ".css" || ext === ".js";
  });

  // Hash and rename each asset
  for (const file of assetFiles) {
    try {
      const content = await readFile(file);
      const hash = createHash("sha256").update(content).digest("hex").slice(0, 10);
      const ext = extname(file);
      const base = basename(file, ext);
      const dir = dirname(file);
      const hashedName = `${base}-${hash}${ext}`;
      const hashedPath = join(dir, hashedName);
      
      await rename(file, hashedPath);
      
      // Store mapping of original relative path to hashed relative path
      const originalRel = relative(outDir, file).replace(/\\/g, "/");
      const hashedRel = relative(outDir, hashedPath).replace(/\\/g, "/");
      assetMap[originalRel] = hashedRel;
      
      // Log the cache-busted file
      console.log(kolor.dim(`  ${originalRel}`) + kolor.cyan(` → `) + kolor.green(hashedRel));
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error(kolor.red(`Failed to cache-bust ${relative(outDir, file)}: ${message}`));
    }
  }

  // Update HTML files to reference hashed assets
  const htmlFiles = files.filter((file) => getExt(file) === ".html");
  
  for (const htmlFile of htmlFiles) {
    try {
      let html = await readFile(htmlFile, "utf8");
      let updated = false;

      // Update <link> tags (CSS)
      for (const [original, hashed] of Object.entries(assetMap)) {
        if (original.endsWith(".css")) {
          // Match href="/path" or href="path" but ensure we stay within the tag
          const escaped = original.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
          const pattern = new RegExp(`(<link[^>]*?\\shref=["'])/?${escaped}(["'])`, "gi");
          
          const newHtml = html.replace(pattern, `$1/${hashed}$2`);
          if (newHtml !== html) {
            html = newHtml;
            updated = true;
          }
        }
      }

      // Update <script> tags (JS)
      for (const [original, hashed] of Object.entries(assetMap)) {
        if (original.endsWith(".js")) {
          // Match src="/path" or src="path" but ensure we stay within the tag
          const escaped = original.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
          const pattern = new RegExp(`(<script[^>]*?\\ssrc=["'])/?${escaped}(["'])`, "gi");
          
          const newHtml = html.replace(pattern, `$1/${hashed}$2`);
          if (newHtml !== html) {
            html = newHtml;
            updated = true;
          }
        }
      }

      if (updated) {
        await writeFile(htmlFile, html, "utf8");
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error(kolor.red(`Failed to update asset references in ${relative(outDir, htmlFile)}: ${message}`));
    }
  }

  return assetMap;
}

/**
 * Generate sitemap.xml for all HTML files
 */
export async function generateSitemap(outDir: string, siteUrl: string): Promise<string> {
  const htmlFiles = await walkFiles(outDir);
  const urls: SitemapUrl[] = [];
  
  for (const file of htmlFiles) {
    if (getExt(file) !== ".html") continue;
    
    // Get relative path from output directory
    const rel = relative(outDir, file);
    
    // Convert file path to URL path
    let urlPath = rel.replace(/\\/g, "/");
    
    // Convert index.html to directory path
    if (urlPath === "index.html") {
      urlPath = "";
    } else if (urlPath.endsWith("/index.html")) {
      urlPath = urlPath.slice(0, -11); // Remove "/index.html"
    } else if (urlPath.endsWith(".html")) {
      urlPath = urlPath.slice(0, -5); // Remove ".html"
    }
    
    // Get file modification time for lastmod
    const stats = await stat(file);
    const lastmod = stats.mtime.toISOString().split("T")[0];
    
    // Build full URL
    const fullUrl = siteUrl.replace(/\/$/, "") + "/" + urlPath;
    
    urls.push({ loc: fullUrl, lastmod });
  }
  
  // Generate XML sitemap
  let xml = '<?xml version="1.0" encoding="UTF-8"?>\n';
  xml += '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n';
  
  for (const url of urls) {
    xml += "  <url>\n";
    xml += `    <loc>${url.loc}</loc>\n`;
    xml += `    <lastmod>${url.lastmod}</lastmod>\n`;
    xml += "  </url>\n";
  }
  
  xml += "</urlset>\n";
  
  return xml;
}
