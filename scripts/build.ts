// Builds dist/extension, ready for "Load unpacked".
//
// Usage: npm run build

import { build } from 'esbuild';
import { copyFile, cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = join(root, 'src');
const dist = join(root, 'dist');

const target = ['chrome116'];

async function buildExtension(): Promise<void> {
  const out = join(dist, 'extension');
  await mkdir(out, { recursive: true });
  await build({
    entryPoints: ['popup', 'options', 'confirm', 'background', 'offscreen', 'content'].map(n => join(src, 'extension', `${n}.ts`)),
    outdir: out,
    bundle: true,
    format: 'iife',
    target,
    // No minification: injected functions are serialized as-is and the
    // shipped code stays readable for review.
    minify: false,
    legalComments: 'none',
  });
  for (const file of ['popup.html', 'options.html', 'confirm.html', 'offscreen.html', 'styles.css']) {
    await copyFile(join(src, 'extension', file), join(out, file));
  }
  await cp(join(src, 'extension', 'icons'), join(out, 'icons'), { recursive: true });

  await copyFile(join(root, 'LICENSE'), join(out, 'LICENSE'));

  // Keep manifest version in sync with package.json
  const pkg = JSON.parse(await readFile(join(root, 'package.json'), 'utf8')) as { version: string };
  const manifest = JSON.parse(await readFile(join(src, 'extension', 'manifest.json'), 'utf8')) as { version: string };
  manifest.version = pkg.version;
  await writeFile(join(out, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
}

await rm(dist, { recursive: true, force: true });
await buildExtension();
console.log('Готово: dist/extension');
