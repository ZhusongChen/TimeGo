import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { build } from 'esbuild';

const output = 'dist/timego';
await mkdir(`${output}/calendar`, { recursive: true });
const assets = [
  'app.css',
  'app.js',
  'calendar/calendar-data.json',
  'calendar/lunar-calendar.mjs',
  'calendar/recurrence.mjs',
  'calendar/task-entry.mjs',
];
await Promise.all(assets.map(file => copyFile(file, `${output}/${file}`)));
const html = await readFile('index.html', 'utf8');
const bootstrap = '<script type="module" src="/installed.js"></script>';
const policy = '<meta http-equiv="Content-Security-Policy" content="default-src \'self\'; style-src \'self\' \'unsafe-inline\'; img-src \'self\' data:; object-src \'none\'; base-uri \'none\'">';
await writeFile(`${output}/index.html`, html.replace('<script type="module" src="/app.js"></script>', `${policy}\n  ${bootstrap}`));
await writeFile(`${output}/widget-sync.html`,
  `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">${policy}</head><body><script type="module" src="/widget-sync.js"></script></body></html>`);
await build({
  entryPoints: ['native/installed.mjs', 'native/widget-sync.mjs'],
  bundle: true, format: 'esm', external: ['./app.js'], outdir: output, target: 'chrome105',
});
