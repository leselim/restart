// Production build.
//   node scripts/build.mjs            -> dist/ (index.html + hashed JS/CSS/fonts)
//   node scripts/build.mjs --preview  -> preview/index.html (one self-contained file, opens from disk)
import * as esbuild from 'esbuild';
import { mkdir, readFile, rm, writeFile, readdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const preview = process.argv.includes('--preview');
const outdir = path.join(root, preview ? 'preview' : 'dist');

export const sharedOptions = {
  entryPoints: [path.join(root, 'src/main.tsx')],
  bundle: true,
  jsx: 'automatic',
  target: ['es2020', 'chrome100', 'safari15', 'firefox100'],
  loader: { '.woff': preview ? 'dataurl' : 'file', '.svg': 'dataurl' },
  define: { 'process.env.NODE_ENV': '"production"' },
  legalComments: 'none',
  logLevel: 'warning',
};

async function run() {
  await rm(outdir, { recursive: true, force: true });
  await mkdir(outdir, { recursive: true });

  const result = await esbuild.build({
    ...sharedOptions,
    outdir: preview ? path.join(outdir, '.tmp') : path.join(outdir, 'assets'),
    entryNames: preview ? 'app' : 'app-[hash]',
    assetNames: '[name]-[hash]',
    minify: true,
    sourcemap: false,
    metafile: true,
    write: true,
  });

  const template = await readFile(path.join(root, 'index.html'), 'utf8');
  const outputs = Object.keys(result.metafile.outputs);
  const jsFile = outputs.find((f) => f.endsWith('.js'));
  const cssFile = outputs.find((f) => f.endsWith('.css'));

  let html;
  if (preview) {
    const js = await readFile(path.join(root, jsFile), 'utf8');
    const css = cssFile ? await readFile(path.join(root, cssFile), 'utf8') : '';
    // Escape closing script tags inside the bundle so the inline script stays intact.
    const safeJs = js.replace(/<\/script/gi, '<\\/script');
    html = template
      // Function replacers: the bundle contains "$'" and "$&" sequences that string replacement would expand.
      .replace('<!--STYLES-->', () => `<style>${css}</style>`)
      .replace('<!--SCRIPTS-->', () => `<script type="module">${safeJs}</script>`)
      .replace('<!--DEV-->', '');
    await rm(path.join(outdir, '.tmp'), { recursive: true, force: true });
  } else {
    const rel = (f) => './' + path.relative(outdir, path.join(root, f)).split(path.sep).join('/');
    html = template
      .replace('<!--STYLES-->', cssFile ? `<link rel="stylesheet" href="${rel(cssFile)}">` : '')
      .replace('<!--SCRIPTS-->', `<script type="module" src="${rel(jsFile)}"></script>`)
      .replace('<!--DEV-->', '');
  }
  await writeFile(path.join(outdir, 'index.html'), html);

  const files = existsSync(outdir) ? await readdir(outdir, { recursive: true }) : [];
  const size = (await readFile(path.join(outdir, 'index.html'))).length;
  console.log(`✓ ${preview ? 'preview' : 'dist'} built (${files.length} files, index.html ${(size / 1024).toFixed(0)} KB)`);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
