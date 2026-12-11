import { build } from 'esbuild';
import { copyFile, mkdir } from 'node:fs/promises';

await mkdir('dist', { recursive: true });
await build({
  entryPoints: ['client/main.tsx'],
  bundle: true,
  minify: true,
  outfile: 'dist/app.js',
  define: { 'process.env.NODE_ENV': '"production"' },
  target: ['es2022'],
  legalComments: 'eof'
});
await copyFile('client/index.html', 'dist/index.html');
await copyFile('client/style.css', 'dist/style.css');
await copyFile(
  'node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2',
  'dist/inter-latin.woff2'
);
