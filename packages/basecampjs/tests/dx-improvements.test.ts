import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdtemp, rm, mkdir, writeFile, readFile, readdir } from 'fs/promises';
import { existsSync } from 'fs';
import { tmpdir } from 'os';
import { join, dirname } from 'path';
import { spawn } from 'child_process';
import { fileURLToPath } from 'url';
import { request, type Server } from 'http';
import type { AddressInfo } from 'net';
import sharp from 'sharp';
import { build } from '../src/build/pipeline.js';
import { defaultConfig } from '../src/config.js';
import { pageContext, getCollectionWarnings } from '../src/build/pages.js';
import { processImage, wrapImagesInPicture, resolveImageWidths } from '../src/build/assets.js';
import { serve } from '../src/dev/server.js';
import { createLiveReload, injectLiveReload, LIVE_RELOAD_PATH } from '../src/dev/livereload.js';
import type { CampsiteConfig } from '../src/types.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const cliPath = join(__dirname, '../dist/index.js');

function runNode(args: string[], cwd: string): Promise<{ stdout: string; stderr: string; code: number }> {
  return new Promise((resolve, reject) => {
    const child = spawn('node', args, { cwd, env: { ...process.env, CI: '1' } });
    let stdout = '';
    let stderr = '';
    child.stdout?.on('data', (d) => (stdout += d.toString()));
    child.stderr?.on('data', (d) => (stderr += d.toString()));
    child.on('close', (code) => resolve({ stdout, stderr, code: code ?? 0 }));
    child.on('error', reject);
  });
}

async function writeProject(root: string, files: Record<string, string>): Promise<void> {
  for (const [path, content] of Object.entries(files)) {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), content);
  }
}

const config = (overrides: Partial<CampsiteConfig> = {}): CampsiteConfig =>
  ({ ...defaultConfig, siteName: 'Acme', ...overrides, compressionSettings: { ...defaultConfig.compressionSettings, ...(overrides.compressionSettings || {}) } }) as CampsiteConfig;

const photo = (file: string, width: number, height = Math.round(width * 0.66)) =>
  sharp({ create: { width, height, channels: 3, background: '#7a9a3c' } }).jpeg().toFile(file);

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'campsite-dx-'));
});
afterEach(async () => {
  vi.restoreAllMocks();
  await rm(dir, { recursive: true, force: true });
});

describe('#1 collections cannot replace built-in template variables', () => {
  it('keeps site.config and lets site.json add keys like site.phone', () => {
    const ctx = pageContext({ title: 'Home' }, '', config(), 'index.njk', { site: { phone: '555-0100', name: 'Acme' } }, '/');
    expect(ctx.site.config.siteName).toBe('Acme');
    expect(ctx.site.phone).toBe('555-0100');
    expect(ctx.site.name).toBe('Acme');
    expect((ctx.collections.site as Record<string, unknown>).phone).toBe('555-0100');
  });

  it('never lets a site.json "config" key replace the real config', () => {
    const ctx = pageContext({}, '', config(), 'index.njk', { site: { config: 'oops' } }, '/');
    expect(ctx.site.config.siteName).toBe('Acme');
  });

  it('keeps reserved names built-in and reachable through collections', () => {
    const data = { page: [{ x: 1 }], collections: 'nope', isActive: true, title: 'data title', team: ['Ana'] };
    const ctx = pageContext({ title: 'About' }, '<p/>', config(), 'about.njk', data, '/about/');
    expect(ctx.page.title).toBe('About');
    expect(ctx.collections.page).toEqual([{ x: 1 }]);
    expect(typeof ctx.isActive).toBe('function');
    expect(ctx.title).toBeUndefined();
    expect(ctx.team).toEqual(['Ana']); // non-reserved collections are still top-level
  });

  it('explains clashes in plain language', () => {
    const warnings = getCollectionWarnings({ page: [], site: { name: 'Other', config: 1 }, team: [] }, config());
    expect(warnings.some((w) => w.includes('src/collections/page.json') && w.includes('collections.page'))).toBe(true);
    expect(warnings.some((w) => w.includes('"config" key'))).toBe(true);
    expect(warnings.some((w) => w.includes('differs from siteName "Acme"'))).toBe(true);
    expect(getCollectionWarnings({ team: [], site: { name: 'Acme' } }, config())).toEqual([]);
  });

  it('builds correctly with a page.json collection and warns about it', async () => {
    await writeProject(dir, {
      'campsite.config.js': 'export default { siteName: "Acme" };',
      'src/collections/page.json': '{"title": "WRONG"}',
      'src/collections/site.json': '{"phone": "555-0100"}',
      'src/layouts/base.njk': '<title>{{ page.title }} | {{ site.name }}</title><p>{{ site.phone }}</p>{{ content | safe }}',
      'src/pages/index.njk': '---\nlayout: base.njk\ntitle: Home\n---\n<h1>{{ page.title }}</h1>'
    });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'log').mockImplementation(() => {});
    await build(dir, {});
    const html = await readFile(join(dir, 'public', 'index.html'), 'utf8');
    expect(html).toContain('<title>Home | Acme</title>');
    expect(html).toContain('<h1>Home</h1>');
    expect(html).toContain('555-0100');
    expect(html).not.toContain('WRONG');
    expect(warn.mock.calls.flat().join('\n')).toContain('src/collections/page.json uses a reserved name');
  });
});

describe('#4 page and frontmatter are the same object everywhere', () => {
  it('makes frontmatter available in page bodies as well as layouts', async () => {
    await writeProject(dir, {
      'campsite.config.js': 'export default {};',
      'src/layouts/base.njk': '<i>{{ frontmatter.title }}|{{ page.title }}</i>{{ content | safe }}',
      'src/pages/index.njk': '---\nlayout: base.njk\ntitle: Same\n---\n<b>{{ frontmatter.title }}|{{ page.title }}</b>'
    });
    vi.spyOn(console, 'log').mockImplementation(() => {});
    await build(dir, { devMode: true });
    const html = await readFile(join(dir, 'public', 'index.html'), 'utf8');
    expect(html).toContain('<i>Same|Same</i>');
    expect(html).toContain('<b>Same|Same</b>');
  });
});

function get(server: Server, path: string): Promise<{ status: number; type: string; body: string }> {
  const { port } = server.address() as AddressInfo;
  return new Promise((resolve, reject) => {
    request({ host: '127.0.0.1', port, path }, (res) => {
      let body = '';
      res.on('data', (d) => (body += d));
      res.on('end', () => resolve({ status: res.statusCode ?? 0, type: String(res.headers['content-type']), body }));
    }).on('error', reject).end();
  });
}

function listening(server: Server): Promise<void> {
  return new Promise((resolve) => (server.listening ? resolve() : server.once('listening', () => resolve())));
}

describe('#2 live reload in camper dev', () => {
  it('injects the script before </body>, or at the end when there is none', () => {
    expect(injectLiveReload('<html><body><p>x</p></body></html>')).toMatch(/<p>x<\/p><script data-campsite-livereload>[\s\S]*<\/script><\/body><\/html>$/);
    expect(injectLiveReload('<p>fragment</p>')).toMatch(/^<p>fragment<\/p><script data-campsite-livereload>/);
  });

  it('adds the script to HTML only when live reload is on, and serves correct MIME types', async () => {
    await writeProject(dir, { 'index.html': '<body><h1>Hi</h1></body>', 'style.css': 'h1{}', 'photo.avif': 'x', 'font.woff2': 'x' });
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const liveReload = createLiveReload();
    const devServer = serve(dir, 0, { liveReload });
    const prodServer = serve(dir, 0);
    try {
      await Promise.all([listening(devServer), listening(prodServer)]);
      expect((await get(devServer, '/')).body).toContain('data-campsite-livereload');
      expect((await get(devServer, '/style.css')).body).toBe('h1{}');
      expect((await get(prodServer, '/')).body).not.toContain('data-campsite-livereload');
      expect((await get(prodServer, '/photo.avif')).type).toBe('image/avif');
      expect((await get(prodServer, '/font.woff2')).type).toBe('font/woff2');
    } finally {
      liveReload.close();
      devServer.close();
      prodServer.close();
    }
  });

  it('streams reload, css and build-error events to connected browsers', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const liveReload = createLiveReload();
    const server = serve(dir, 0, { liveReload });
    await listening(server);
    const { port } = server.address() as AddressInfo;
    const received = await new Promise<string>((resolve, reject) => {
      request({ host: '127.0.0.1', port, path: LIVE_RELOAD_PATH }, (res) => {
        expect(res.headers['content-type']).toBe('text/event-stream');
        let body = '';
        res.on('data', (d) => {
          body += d;
          if (body.includes('build-error')) resolve(body);
        });
        // Wait until the server has registered this browser, then send events
        const sendWhenConnected = () => {
          if (liveReload.clients === 0) return setTimeout(sendWhenConnected, 5);
          liveReload.reload();
          liveReload.reloadCss();
          liveReload.error('Layout loop: a.njk → a.njk');
        };
        sendWhenConnected();
      }).on('error', reject).end();
    });
    liveReload.close();
    server.close();
    expect(received).toContain('event: reload');
    expect(received).toContain('event: css');
    expect(received).toContain('event: build-error\ndata: "Layout loop: a.njk → a.njk"');
  });
});

describe('#3 responsive images', () => {
  const settings = { quality: 60, formats: ['.webp'], preserveOriginal: true, widths: [640, 1280, 1920] };

  it('generates every configured width smaller than the original, plus full size', async () => {
    const file = join(dir, 'hero.jpg');
    await photo(file, 1500);
    const results = await processImage(file, dir, settings);
    const names = (await readdir(dir)).sort();
    expect(names).toEqual(['hero-1280w.webp', 'hero-640w.webp', 'hero.jpg', 'hero.webp']);
    expect(results.map((r) => r.width).sort((a, b) => (a ?? 0) - (b ?? 0))).toEqual([640, 1280, 1500]);
    expect((await sharp(join(dir, 'hero-640w.webp')).metadata()).width).toBe(640);
  });

  it('respects widths: [] (formats only) and dedupes/sorts the configured list', async () => {
    expect(resolveImageWidths(config({ compressionSettings: { widths: [] } as never }))).toEqual([]);
    expect(resolveImageWidths(config({ compressionSettings: { widths: [1280, 640, 640, -1, 2.5] } as never }))).toEqual([640, 1280]);
    expect(resolveImageWidths(config())).toEqual([640, 1280, 1920]);
  });

  it('writes srcset with width descriptors and sizes, honoring the <img> sizes attribute', async () => {
    await mkdir(join(dir, 'images'));
    await photo(join(dir, 'images', 'hero.jpg'), 1500);
    await processImage(join(dir, 'images', 'hero.jpg'), dir, { ...settings, formats: ['.webp', '.avif'] });
    await writeFile(join(dir, 'index.html'), '<img src="/images/hero.jpg" alt="a"><img src="/images/hero.jpg" sizes="50vw" alt="b">');
    const wrapped = await wrapImagesInPicture(dir, config({ compressionSettings: { formats: ['.webp', '.avif'] } as never }));
    const html = await readFile(join(dir, 'index.html'), 'utf8');
    expect(wrapped).toBe(2);
    expect(html).toContain('<source type="image/avif" srcset="/images/hero-640w.avif 640w, /images/hero-1280w.avif 1280w, /images/hero.avif 1500w" sizes="100vw">');
    expect(html).toContain('<source type="image/webp" srcset="/images/hero-640w.webp 640w, /images/hero-1280w.webp 1280w, /images/hero.webp 1500w" sizes="50vw">');
    expect(html.indexOf('image/avif')).toBeLessThan(html.indexOf('image/webp'));
  });

  it('uses compressionSettings.sizes as the default', async () => {
    await photo(join(dir, 'a.jpg'), 900);
    await processImage(join(dir, 'a.jpg'), dir, settings);
    await writeFile(join(dir, 'index.html'), '<img src="a.jpg" alt="">');
    await wrapImagesInPicture(dir, config({ compressionSettings: { formats: ['.webp'], sizes: '(min-width: 1024px) 50vw, 100vw' } as never }));
    expect(await readFile(join(dir, 'index.html'), 'utf8')).toContain('srcset="a-640w.webp 640w, a.webp 900w" sizes="(min-width: 1024px) 50vw, 100vw"');
  });

  it('reuses unchanged images from the cache and prunes stale entries', async () => {
    await writeProject(dir, {
      'campsite.config.js': 'export default { compressPhotos: true, compressionSettings: { formats: [".webp"], widths: [640] } };',
      'src/pages/index.html': '<img src="/hero.jpg" alt="">'
    });
    await mkdir(join(dir, 'static'));
    await photo(join(dir, 'static', 'hero.jpg'), 1200);
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const cacheDir = join(dir, 'node_modules', '.cache', 'campsite', 'images');

    await build(dir, {});
    expect(log.mock.calls.flat().join('\n')).toMatch(/Generated 2 image\(s\)(?! \()/);
    expect((await readdir(cacheDir)).length).toBe(2);

    log.mockClear();
    await build(dir, {});
    expect(log.mock.calls.flat().join('\n')).toContain('Generated 2 image(s) (2 reused from cache)');
    expect(await readFile(join(dir, 'public', 'index.html'), 'utf8')).toContain('/hero-640w.webp 640w');

    // Replace the photo: new cache entries are created and the old ones removed
    await sharp({ create: { width: 1000, height: 600, channels: 3, background: '#123456' } }).jpeg().toFile(join(dir, 'static', 'hero.jpg'));
    log.mockClear();
    await build(dir, {});
    expect(log.mock.calls.flat().join('\n')).not.toContain('reused from cache');
    expect((await readdir(cacheDir)).length).toBe(2);
  });
});

describe('#5 make:page creates clean URLs by default', () => {
  beforeEach(async () => {
    await writeProject(dir, { 'campsite.config.js': 'export default {};' });
  });

  it('creates folder/index pages, nested pages, flat pages and index pages', async () => {
    const result = await runNode([cliPath, 'make:page', 'about,', 'services/soil-testing,', 'index,', 'blog/index'], dir);
    expect(result.code).toBe(0);
    expect(existsSync(join(dir, 'src/pages/about/index.njk'))).toBe(true);
    expect(existsSync(join(dir, 'src/pages/services/soil-testing/index.njk'))).toBe(true);
    expect(existsSync(join(dir, 'src/pages/index.njk'))).toBe(true);
    expect(existsSync(join(dir, 'src/pages/blog/index.njk'))).toBe(true);
    expect(result.stdout).toContain('→ /about/');
    expect(result.stdout).toContain('→ /services/soil-testing/');
    expect(result.stdout).toContain('src/pages/index.njk → /');
    expect(await readFile(join(dir, 'src/pages/services/soil-testing/index.njk'), 'utf8')).toContain('title: Soil testing');

    const flat = await runNode([cliPath, 'make:page', 'contact.md', '--flat'], dir);
    expect(existsSync(join(dir, 'src/pages/contact.md'))).toBe(true);
    expect(flat.stdout).toContain('→ /contact.html');
  });

  it('puts posts in their own folder under blog/', async () => {
    const result = await runNode([cliPath, 'make:post', 'My', 'First', 'Post'], dir);
    expect(result.code).toBe(0);
    expect(existsSync(join(dir, 'src/pages/blog/my-first-post/index.njk'))).toBe(true);
    expect(result.stdout).toContain('→ /blog/my-first-post/');
  });

  it('builds the generated page at its clean URL', async () => {
    await writeProject(dir, { 'src/layouts/base.njk': '{{ content | safe }}' });
    await runNode([cliPath, 'make:page', 'about'], dir);
    vi.spyOn(console, 'log').mockImplementation(() => {});
    await build(dir, { devMode: true });
    expect(await readFile(join(dir, 'public/about/index.html'), 'utf8')).toContain('<h1>About</h1>');
  });
});

describe('template errors name the file', () => {
  it('prefixes render errors with the page path instead of "(unknown path)"', async () => {
    await writeProject(dir, {
      'campsite.config.js': 'export default {};',
      'src/pages/ok.njk': '<p>fine</p>',
      'src/pages/blog/broken.njk': '---\ntitle: Broken\n---\n{% if %}oops'
    });
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const error = await build(dir, { devMode: true }).catch((e: Error) => e);
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toMatch(/^src[\\/]pages[\\/]blog[\\/]broken\.njk: \[Line 1, Column \d+\]/);
    expect((error as Error).message).not.toContain('unknown path');
  });
});

describe('camper check reports collection clashes', () => {
  it('warns about a reserved collection name without failing', async () => {
    await writeProject(dir, {
      'campsite.config.js': 'export default { siteUrl: "https://acme.test" };',
      'src/pages/index.njk': '<h1>Hi</h1>',
      'src/layouts/base.njk': '{{ content | safe }}',
      'static/.keep': '',
      'package.json': '{"dependencies":{"basecampjs":"*"}}',
      'src/collections/page.json': '{}'
    });
    const result = await runNode([cliPath, 'check'], dir);
    expect(result.stdout).toContain('src/collections/page.json uses a reserved name');
    expect(result.code).toBe(0);
  });
});
