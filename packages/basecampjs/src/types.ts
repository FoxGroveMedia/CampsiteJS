/**
 * Core type definitions for BasecampJS
 */

// Configuration types
export interface CompressionSettings {
  quality: number;
  formats: string[];
  inputFormats: string[];
  preserveOriginal: boolean;
  /**
   * Wrap local <img> tags in <picture> with <source> entries for the generated
   * formats (AVIF/WebP), so compressed images are actually served. Production
   * builds only. Opt out per image with `data-no-picture`. Default: true.
   */
  pictureElements?: boolean;
  /**
   * Responsive widths (px) to generate for each photo, in addition to the full size:
   * photo.jpg → photo-640w.avif, photo-1280w.avif … Only widths smaller than the original
   * are created. `[]` turns resizing off. Default: [640, 1280, 1920].
   */
  widths?: number[];
  /**
   * Default `sizes` attribute for <source> elements when an <img> has no `sizes` of its
   * own, e.g. "(min-width: 1024px) 50vw, 100vw". Default: "100vw".
   */
  sizes?: string;
}

export interface Integrations {
  nunjucks: boolean;
  liquid: boolean;
  mustache: boolean;
  vue: boolean;
  alpine: boolean;
}

export interface ConfigHooks {
  nunjucksEnv?: (env: unknown) => void;
  liquidEnv?: (env: unknown) => void;
}

export interface CampsiteConfig {
  siteName: string;
  siteUrl: string;
  srcDir: string;
  outDir: string;
  staticDir: string;
  templateEngine: 'nunjucks' | 'liquid' | 'mustache' | string;
  frontmatter: boolean;
  minifyCSS: boolean;
  minifyHTML: boolean;
  cacheBustAssets: boolean;
  excludeFiles: string[];
  compressPhotos: boolean;
  compressionSettings: CompressionSettings;
  port: number;
  integrations: Integrations;
  hooks?: ConfigHooks;
  /**
   * Stylesheets to build. By default every `.css` file directly in `src/styles/` is built
   * to the site root under the same name (`src/styles/style.css` → `/style.css`); files
   * starting with `_` are partials. Files that import Tailwind are compiled with the
   * project's Tailwind CLI; others are copied. Map outputs to inputs to override, e.g.
   * `{ "style.css": "src/styles/tailwind.css" }`, or set `false` to turn this off.
   */
  styles?: Record<string, string> | false;
}

/**
 * The shape of `campsite.config.js`. Every option is optional; unset options use the
 * defaults. Add this line above `export default` for editor autocomplete and checking:
 *
 * ```js
 * /** @type {import('basecampjs').Config} *\/
 * ```
 */
export type Config = Partial<Omit<CampsiteConfig, "compressionSettings" | "integrations">> & {
  compressionSettings?: Partial<CompressionSettings>;
  integrations?: Partial<Integrations>;
};

// Page and rendering types
export interface PageFrontmatter {
  layout?: string;
  title?: string;
  date?: string;
  author?: string;
  markdown?: boolean;
  [key: string]: unknown;
}

export interface PageContext {
  site: {
    name: string;
    config: CampsiteConfig;
    /** Extra keys from src/collections/site.json, if it exists. */
    [key: string]: unknown;
  };
  page: PageFrontmatter & {
    content: string;
    source: string;
    path: string;
  };
  /** Alias of `page` (same object). Prefer `page` in new templates. */
  frontmatter?: PageContext["page"];
  collections: Collections;
  isActive: (url: string) => boolean;
  [key: string]: unknown;
}

export interface RenderOptions {
  pagesDir: string;
  layoutsDir: string;
  outDir: string;
  env: unknown; // Nunjucks environment
  liquidEnv: unknown; // Liquid environment
  config: CampsiteConfig;
  data: Collections;
  partialsDir: string;
}

// Data types
export type Collections = Record<string, unknown[]>;

// Build options
export interface BuildOptions {
  skipImageCompression?: boolean;
  devMode?: boolean;
}

// Asset processing types
export interface ProcessedImage {
  path: string;
  format: string;
  size: number;
  /** Pixel width of the generated file. */
  width?: number;
  /** True when the file was copied from the build cache instead of re-encoded. */
  cached?: boolean;
}

export interface AssetMap {
  [originalPath: string]: string;
}

// Sitemap types
export interface SitemapUrl {
  loc: string;
  lastmod: string;
}

// Make content result
export interface MakeContentResult {
  success: boolean;
  skipped: boolean;
}
