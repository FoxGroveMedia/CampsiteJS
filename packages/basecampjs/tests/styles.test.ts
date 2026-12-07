import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdtemp, rm, mkdir, writeFile, readFile, symlink, realpath } from 'fs/promises';
import { existsSync } from 'fs';
import { tmpdir } from 'os';
import { join, dirname } from 'path';
import { spawn } from 'child_process';
import { createRequire } from 'module';
import { fileURLToPath } from 'url';
import { build } from '../src/build/pipeline.js';
import { defaultConfig } from '../src/config.js';
import { resolveStyleEntries, usesTailwindCss, findTailwindCli } from '../src/build/styles.js';
import type { CampsiteConfig } from '../src/types.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const cliPath = join(__dirname, '../dist/index.js');
const engineRequire = createRequire(import.meta.url);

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

/** Make the real Tailwind v4 packages (dev dependencies of basecampjs) resolvable from a test project. */
async function linkTailwind(root: string): Promise<void> {
  await mkdir(join(root, 'node_modules', '@tailwindcss'), { recursive: true });
  for (const name of ['tailwindcss', '@tailwindcss/cli']) {
    const pkgDir = dirname(await realpath(engineRequire.resolve(`${name}/package.json`)));
    await symlink(pkgDir, join(root, 'node_modules', name), 'dir');
  }
}

const config = (overrides: Partial<CampsiteConfig> = {}): CampsiteConfig => ({ ...defaultConfig, ...overrides }) as CampsiteConfig;

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'campsite-styles-'));
  vi.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(async () => {
  vi.restoreAllMocks();
  await rm(dir, { recursive: true, force: true });
});

describe('finding stylesheets', () => {
  it('builds every src/styles/*.css file except _partials, by default', async () => {
    await writeProject(dir, {
      'src/styles/style.css': '@import "tailwindcss";',
      'src/styles/print.css': 'body{color:#000}',
      'src/styles/_buttons.css': '.btn{}',
      'src/styles/notes.txt': ''
    });
    const entries = resolveStyleEntries(config(), dir);
    expect(entries.map((e) => [e.output, e.tailwind])).toEqual([['print.css', false], ['style.css', true]]);
  });

  it('uses the styles map when given, and nothing when styles is false', async () => {
    await writeProject(dir, { 'src/styles/tailwind.css': '@tailwind utilities;', 'src/styles/other.css': '' });
    const mapped = resolveStyleEntries(config({ styles: { 'style.css': 'src/styles/tailwind.css' } }), dir);
    expect(mapped).toEqual([{ input: join(dir, 'src/styles/tailwind.css'), output: 'style.css', tailwind: true }]);
    expect(resolveStyleEntries(config({ styles: false }), dir)).toEqual([]);
  });

  it('recognizes Tailwind v4 and v3 stylesheets', () => {
    expect(usesTailwindCss('@import "tailwindcss";')).toBe(true);
    expect(usesTailwindCss("@import 'tailwindcss/utilities' layer(utilities);")).toBe(true);
    expect(usesTailwindCss('@tailwind base;\n@tailwind utilities;')).toBe(true);
    expect(usesTailwindCss('@import "./base.css"; .tailwindcss-like{}')).toBe(false);
  });
});

describe('building stylesheets', () => {
  it('copies plain stylesheets to the site root', async () => {
    await writeProject(dir, {
      'campsite.config.js': 'export default {};',
      'src/pages/index.html': '<link rel="stylesheet" href="/style.css">',
      'src/styles/style.css': 'h1 { color: tomato; }',
      'src/styles/_partial.css': '.x{}'
    });
    await build(dir, { devMode: true });
    expect(await readFile(join(dir, 'public/style.css'), 'utf8')).toBe('h1 { color: tomato; }');
    expect(existsSync(join(dir, 'public/_partial.css'))).toBe(false);
  });

  it('compiles Tailwind with the project CLI, only including classes the templates use', async () => {
    await writeProject(dir, {
      'campsite.config.js': 'export default { minifyCSS: false };',
      'src/pages/index.html': '<h1 class="text-red-500 underline">Hi</h1>',
      'src/styles/style.css': '@import "tailwindcss";\n.brand { color: #4a7c2c; }'
    });
    await linkTailwind(dir);
    expect(findTailwindCli(dir)).toMatch(/@tailwindcss[\\/]cli/);

    await build(dir, {});
    const css = await readFile(join(dir, 'public/style.css'), 'utf8');
    expect(css).toContain('.text-red-500');
    expect(css).toContain('.underline');
    expect(css).toContain('.brand');
    expect(css).not.toContain('.text-blue-500');
    expect(css).not.toContain('@import "tailwindcss"');
    // Minified by Tailwind in production even with minifyCSS: false
    expect(css.split('\n').length).toBeLessThan(10);

    await build(dir, { devMode: true });
    const devCss = await readFile(join(dir, 'public/style.css'), 'utf8');
    expect(devCss.split('\n').length).toBeGreaterThan(50);
  }, 30000);

  it('replaces a leftover static/style.css and says so', async () => {
    await writeProject(dir, {
      'campsite.config.js': 'export default {};',
      'src/pages/index.html': '<p>x</p>',
      'src/styles/style.css': '/* new */',
      'static/style.css': '/* old */'
    });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await build(dir, { devMode: true });
    expect(await readFile(join(dir, 'public/style.css'), 'utf8')).toBe('/* new */');
    expect(warn.mock.calls.flat().join('\n')).toContain('static/style.css is replaced by the compiled src/styles/style.css');
  });

  it('explains how to install Tailwind when its CLI is missing', async () => {
    await writeProject(dir, {
      'campsite.config.js': 'export default {};',
      'src/pages/index.html': '<p>x</p>',
      'src/styles/style.css': '@import "tailwindcss";'
    });
    await expect(build(dir, { devMode: true })).rejects.toThrow(
      /src[\\/]styles[\\/]style\.css uses Tailwind, but the Tailwind CLI isn't installed\. Run: npm install -D tailwindcss @tailwindcss\/cli/
    );
  });

  it('names the stylesheet when Tailwind fails', async () => {
    await writeProject(dir, {
      'campsite.config.js': 'export default {};',
      'src/pages/index.html': '<p>x</p>',
      'src/styles/style.css': '@import "tailwindcss";\n@apply not-a-real-utility;'
    });
    await linkTailwind(dir);
    await expect(build(dir, { devMode: true })).rejects.toThrow(/src[\\/]styles[\\/]style\.css: Tailwind failed/);
  }, 30000);

  it('reports a missing input listed in the styles map', async () => {
    await writeProject(dir, {
      'campsite.config.js': 'export default { styles: { "style.css": "src/styles/missing.css" } };',
      'src/pages/index.html': '<p>x</p>'
    });
    await expect(build(dir, { devMode: true })).rejects.toThrow(/src[\\/]styles[\\/]missing\.css: stylesheet not found/);
  });
});

describe('camper check and stylesheets', () => {
  const healthy = {
    'campsite.config.js': 'export default { siteUrl: "https://acme.test" };',
    'src/pages/index.html': '<p>x</p>',
    'src/layouts/base.njk': '{{ content | safe }}',
    'static/.keep': '',
    'package.json': '{"dependencies":{"basecampjs":"*"}}'
  };

  it('lists the stylesheets it will build', async () => {
    await writeProject(dir, { ...healthy, 'src/styles/style.css': 'body{}' });
    const result = await runNode([cliPath, 'check'], dir);
    expect(result.stdout).toMatch(/Stylesheet: src[\\/]styles[\\/]style\.css → \/style\.css/);
    expect(result.code).toBe(0);
  });

  it('fails when Tailwind is used but not installed', async () => {
    await writeProject(dir, { ...healthy, 'src/styles/style.css': '@import "tailwindcss";' });
    const result = await runNode([cliPath, 'check'], dir);
    expect(result.stdout).toContain("Tailwind is used but its CLI isn't installed");
    expect(result.code).toBe(1);
  });
});
