import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtemp, rm, mkdir, writeFile, readFile } from 'fs/promises';
import { existsSync } from 'fs';
import { tmpdir } from 'os';
import { join, dirname } from 'path';
import { spawn } from 'child_process';
import { fileURLToPath } from 'url';
import sharp from 'sharp';
import { build } from '../src/build/pipeline.js';
import { loadConfig, getConfigIssues, defaultConfig } from '../src/config.js';
import { wrapImagesInPicture } from '../src/build/assets.js';
import { agentsGuide } from '../src/agents.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const cliPath = join(__dirname, '../dist/index.js');

function runNode(args: string[], cwd: string, env: Record<string, string> = {}): Promise<{ stdout: string; stderr: string; code: number }> {
  return new Promise((resolve, reject) => {
    const child = spawn('node', args, { cwd, env: { ...process.env, CI: '1', ...env } });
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

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'campsite-agent-'));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe('folder convention: public/ output, static/ assets', () => {
  it('defaults to outDir public and staticDir static', async () => {
    const config = await loadConfig(dir);
    expect(config.outDir).toBe('public');
    expect(config.staticDir).toBe('static');
  });

  it('refuses to build when outDir and staticDir are the same folder, leaving assets intact', async () => {
    await writeProject(dir, {
      'campsite.config.js': 'export default { outDir: "public", staticDir: "public" };',
      'public/logo.svg': '<svg/>',
      'src/pages/index.html': '<h1>Hi</h1>'
    });
    await expect(build(dir, {})).rejects.toThrow(/outDir and staticDir are both "public"/);
    expect(existsSync(join(dir, 'public', 'logo.svg'))).toBe(true);
  });

  it('refuses to build when outDir is the project root or contains src', () => {
    expect(getConfigIssues({ ...defaultConfig, outDir: '.' }, dir).errors.join()).toMatch(/project root/);
    expect(getConfigIssues({ ...defaultConfig, outDir: 'src' }, dir).errors.join()).toMatch(/contains your source folder/);
  });

  it('throws a clear error for a broken campsite.config.js instead of silently using defaults', async () => {
    await writeProject(dir, { 'campsite.config.js': 'export default { outDir: ' });
    await expect(loadConfig(dir)).rejects.toThrow(/Could not load campsite.config.js/);
  });
});

describe('siteUrl placeholder warning', () => {
  it('warns while siteUrl is example.com and stops once it is set', () => {
    expect(getConfigIssues(defaultConfig, dir).warnings.join()).toMatch(/siteUrl/);
    expect(getConfigIssues({ ...defaultConfig, siteUrl: 'https://www.example.com/' }, dir).warnings).toHaveLength(1);
    expect(getConfigIssues({ ...defaultConfig, siteUrl: 'https://campsitejs.dev' }, dir).warnings).toHaveLength(0);
  });
});

describe('layout chaining', () => {
  it('wraps a Nunjucks layout in the parent named in its front matter', async () => {
    await writeProject(dir, {
      'src/layouts/base.njk': '<html><title>{{ page.title }} | {{ page.section }}</title><body>{{ content | safe }}</body></html>',
      'src/layouts/post.njk': '---\nlayout: base.njk\nsection: Blog\n---\n<article class="post">{{ content | safe }}</article>',
      'src/pages/hello.njk': '---\ntitle: Hello\nlayout: post.njk\n---\n<p>Body</p>'
    });
    await build(dir, {});
    const html = await readFile(join(dir, 'public', 'hello.html'), 'utf8');
    expect(html).toContain('<title>Hello | Blog</title>');
    expect(html).toMatch(/<body>\s*<article class="post">\s*<p>Body<\/p>\s*<\/article>\s*<\/body>/);
  });

  it('lets page front matter override layout defaults', async () => {
    await writeProject(dir, {
      'src/layouts/base.njk': '<div data-section="{{ page.section }}">{{ content | safe }}</div>',
      'src/layouts/post.njk': '---\nlayout: base.njk\nsection: Blog\n---\n{{ content | safe }}',
      'src/pages/news.njk': '---\nlayout: post.njk\nsection: News\n---\nx'
    });
    await build(dir, {});
    expect(await readFile(join(dir, 'public', 'news.html'), 'utf8')).toContain('data-section="News"');
  });

  it('chains Liquid layouts', async () => {
    await writeProject(dir, {
      'src/layouts/base.liquid': '<main>{{ content }}</main>',
      'src/layouts/inner.liquid': '---\nlayout: base.liquid\n---\n<section>{{ content }}</section>',
      'src/pages/about.md': '---\nlayout: inner.liquid\n---\nAbout'
    });
    await build(dir, {});
    const html = await readFile(join(dir, 'public', 'about.html'), 'utf8');
    expect(html).toMatch(/<main><section><p>About<\/p>\s*<\/section><\/main>/);
  });

  it('reports layout loops instead of recursing forever', async () => {
    await writeProject(dir, {
      'src/layouts/a.njk': '---\nlayout: b.njk\n---\n{{ content | safe }}',
      'src/layouts/b.njk': '---\nlayout: a.njk\n---\n{{ content | safe }}',
      'src/pages/index.njk': '---\nlayout: a.njk\n---\nx'
    });
    await expect(build(dir, {})).rejects.toThrow(/Layout loop: a\.njk → b\.njk → a\.njk/);
  });

  it('keeps Nunjucks {% extends %} layouts working', async () => {
    await writeProject(dir, {
      'src/layouts/base.njk': '<body>{% block content %}{{ content | safe }}{% endblock %}</body>',
      'src/layouts/docs.njk': '{% extends "base.njk" %}{% block content %}<nav></nav>{{ content | safe }}{% endblock %}',
      'src/pages/index.md': '---\nlayout: docs.njk\n---\nDocs'
    });
    await build(dir, {});
    expect(await readFile(join(dir, 'public', 'index.html'), 'utf8')).toMatch(/<body><nav><\/nav><p>Docs<\/p>\s*<\/body>/);
  });
});

describe('<picture> wrapping for compressed images', () => {
  const config = {
    ...defaultConfig,
    compressPhotos: true,
    compressionSettings: { ...defaultConfig.compressionSettings, formats: ['.webp', '.avif'] }
  };

  it('wraps local images that have generated variants, AVIF first', async () => {
    await writeProject(dir, {
      'public/img/a.jpg': 'x',
      'public/img/a.webp': 'x',
      'public/img/a.avif': 'x',
      'public/index.html': '<img src="/img/a.jpg" alt="A" class="hero">'
    });
    expect(await wrapImagesInPicture(join(dir, 'public'), config)).toBe(1);
    expect(await readFile(join(dir, 'public', 'index.html'), 'utf8')).toBe(
      '<picture><source type="image/avif" srcset="/img/a.avif"><source type="image/webp" srcset="/img/a.webp"><img src="/img/a.jpg" alt="A" class="hero"></picture>'
    );
  });

  it('resolves relative src paths from the page folder', async () => {
    await writeProject(dir, {
      'public/blog/photo.png': 'x',
      'public/blog/photo.webp': 'x',
      'public/blog/index.html': '<img src="photo.png" alt="">'
    });
    await wrapImagesInPicture(join(dir, 'public'), config);
    expect(await readFile(join(dir, 'public', 'blog', 'index.html'), 'utf8')).toContain('<source type="image/webp" srcset="photo.webp">');
  });

  it('leaves remote, opted-out, srcset, already-wrapped and variant-less images alone', async () => {
    const html = [
      '<img src="https://cdn.example.com/a.jpg" alt="">',
      '<img src="/a.jpg" alt="" data-no-picture>',
      '<img src="/a.jpg" srcset="/a.jpg 1x" alt="">',
      '<picture><source srcset="/a.avif"><img src="/a.jpg" alt=""></picture>',
      '<img src="/none.jpg" alt="">',
      '<img src="data:image/png;base64,AAAA" alt="">'
    ].join('\n');
    await writeProject(dir, { 'public/a.jpg': 'x', 'public/a.webp': 'x', 'public/none.jpg': 'x', 'public/index.html': html });
    expect(await wrapImagesInPicture(join(dir, 'public'), config)).toBe(0);
    expect(await readFile(join(dir, 'public', 'index.html'), 'utf8')).toBe(html);
  });

  it('serves real compressed images in production builds but not in dev builds', async () => {
    await mkdir(join(dir, 'static', 'images'), { recursive: true });
    await sharp({ create: { width: 8, height: 8, channels: 3, background: '#4a7c2c' } }).jpeg().toFile(join(dir, 'static', 'images', 'tent.jpg'));
    await writeProject(dir, {
      'campsite.config.js': 'export default { siteUrl: "https://campsitejs.dev", compressPhotos: true, compressionSettings: { formats: [".webp"] } };',
      'src/pages/index.html': '<img src="/images/tent.jpg" alt="Tent">'
    });

    await build(dir, { skipImageCompression: true, devMode: true });
    expect(await readFile(join(dir, 'public', 'index.html'), 'utf8')).not.toContain('<picture>');

    await build(dir, {});
    expect(existsSync(join(dir, 'public', 'images', 'tent.webp'))).toBe(true);
    expect(await readFile(join(dir, 'public', 'index.html'), 'utf8')).toContain('<picture><source type="image/webp" srcset="/images/tent.webp"><img src="/images/tent.jpg" alt="Tent"></picture>');
  });

  it('can be turned off with compressionSettings.pictureElements: false', async () => {
    await mkdir(join(dir, 'static'), { recursive: true });
    await sharp({ create: { width: 8, height: 8, channels: 3, background: '#000' } }).png().toFile(join(dir, 'static', 'a.png'));
    await writeProject(dir, {
      'campsite.config.js': 'export default { siteUrl: "https://x.dev", compressPhotos: true, compressionSettings: { formats: [".webp"], pictureElements: false } };',
      'src/pages/index.html': '<img src="/a.png" alt="">'
    });
    await build(dir, {});
    expect(await readFile(join(dir, 'public', 'index.html'), 'utf8')).toBe('<img src="/a.png" alt="">');
  });
});

describe('AGENTS.md', () => {
  it('create-campsitejs ships the same AGENTS.md that agentsGuide() generates', async () => {
    const shipped = await readFile(join(__dirname, '../../create-campsitejs/template/AGENTS.md'), 'utf8');
    expect(shipped).toBe(agentsGuide({ packageManager: 'npm', tailwind: true }));
  });

  it('tailors commands to the package manager', () => {
    const guide = agentsGuide({ packageManager: 'pnpm' });
    expect(guide).toContain('`pnpm run build`');
    expect(guide).toContain('`pnpm exec camper check`');
    expect(guide).not.toContain('`npm run build`');
    expect(guide).not.toContain('npx camper');
  });

  it('camper agents writes AGENTS.md and CLAUDE.md, and keeps them unless --force', async () => {
    await writeProject(dir, { 'campsite.config.js': 'export default {};' });
    const first = await runNode([cliPath, 'agents'], dir);
    expect(first.code).toBe(0);
    expect(await readFile(join(dir, 'AGENTS.md'), 'utf8')).toContain('# AGENTS.md');
    expect(await readFile(join(dir, 'CLAUDE.md'), 'utf8')).toBe('@AGENTS.md\n');

    await writeFile(join(dir, 'AGENTS.md'), 'custom');
    await runNode([cliPath, 'agents'], dir);
    expect(await readFile(join(dir, 'AGENTS.md'), 'utf8')).toBe('custom');
    await runNode([cliPath, 'agents', '--force'], dir);
    expect(await readFile(join(dir, 'AGENTS.md'), 'utf8')).toContain('# AGENTS.md');
  });
});

describe('CLI behavior for agents and CI', () => {
  it('importing basecampjs as a library does not run the CLI', async () => {
    const result = await runNode(['--input-type=module', '-e', `const m = await import(${JSON.stringify(cliPath)}); console.log(typeof m.build, typeof m.agentsGuide);`], dir);
    expect(result.code).toBe(0);
    expect(result.stdout.trim()).toBe('function function');
  });

  it('camper build exits 1 with a readable message on an invalid config', async () => {
    await writeProject(dir, { 'campsite.config.js': 'export default { staticDir: "public" };', 'src/pages/index.html': 'x' });
    const result = await runNode([cliPath, 'build'], dir);
    expect(result.code).toBe(1);
    expect(result.stderr).toContain('outDir and staticDir are both "public"');
    expect(result.stderr).not.toMatch(/\n\s+at /); // no stack trace unless DEBUG is set
  });

  it('camper check exits 1 when there are problems and 0 when the project is healthy', async () => {
    const bad = await runNode([cliPath, 'check'], dir);
    expect(bad.code).toBe(1);

    await writeProject(dir, { 'campsite.config.js': 'export default { siteUrl: "https://x.dev" };', 'src/pages/index.html': 'x', 'package.json': '{"dependencies":{"basecampjs":"*"}}' });
    const good = await runNode([cliPath, 'check'], dir);
    expect(good.code).toBe(0);
  });

  it('camper add:template explains it is not available and exits 1', async () => {
    const result = await runNode([cliPath, 'add:template', 'blog'], dir);
    expect(result.code).toBe(1);
    expect(result.stdout).toContain("'add:template' is not available");
    expect(result.stdout).toContain('make:page');
  });

  it('help no longer lists add:template', async () => {
    const result = await runNode([cliPath, '--help'], dir);
    expect(result.stdout).not.toContain('add:template');
  });
});
