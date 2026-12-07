// Replaced by create-campsitejs with your chosen options when the project is created.
/** @type {import('basecampjs').Config} */
export default {
  port: 4173,
  siteName: "Campsite",
  siteUrl: "https://example.com", // set to your real domain before deploying
  srcDir: "src",       // pages, layouts, partials, collections
  staticDir: "static", // static assets, copied as-is to the site root
  outDir: "public",    // build output (generated; deploy this folder)
  templateEngine: "nunjucks",
  frontmatter: true,
  minifyCSS: false,
  minifyHTML: false,
  cacheBustAssets: false,
  excludeFiles: [],
  compressPhotos: false,
  compressionSettings: {
    quality: 80,
    formats: [],
    inputFormats: [".jpg", ".jpeg", ".png"],
    preserveOriginal: true,
    pictureElements: true,
    widths: [640, 1280, 1920] // responsive sizes for srcset; [] turns resizing off
  },
  integrations: {
    nunjucks: true,
    liquid: false,
    mustache: false,
    vue: false,
    alpine: false
  }
};
