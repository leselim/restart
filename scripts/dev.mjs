// Development server with live rebuilds: http://localhost:5173
import * as esbuild from 'esbuild';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outdir = path.join(root, '.dev');
await mkdir(outdir, { recursive: true });

const template = await readFile(path.join(root, 'index.html'), 'utf8');
await writeFile(
  path.join(outdir, 'index.html'),
  template
    .replace('<!--STYLES-->', '<link rel="stylesheet" href="./app.css">')
    .replace('<!--SCRIPTS-->', '<script type="module" src="./app.js"></script>')
    .replace('<!--DEV-->', `<script>new EventSource('/esbuild').addEventListener('change', () => location.reload())</script>`),
);

const ctx = await esbuild.context({
  entryPoints: [path.join(root, 'src/main.tsx')],
  bundle: true,
  jsx: 'automatic',
  outdir,
  entryNames: 'app',
  assetNames: '[name]',
  loader: { '.woff': 'file', '.svg': 'dataurl' },
  define: { 'process.env.NODE_ENV': '"development"' },
  sourcemap: 'inline',
  logLevel: 'info',
});

await ctx.watch();
const port = Number(process.env.PORT ?? 5173);
await ctx.serve({ servedir: outdir, port });
console.log(`\n  RESTART is running at http://localhost:${port}\n`);
