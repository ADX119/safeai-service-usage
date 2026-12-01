import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { loadUsageSnapshot } from '../usage.js';

const publicDir = new URL('../public/', import.meta.url);
const outputDir = new URL('../dist/', import.meta.url);
const [html, usage] = await Promise.all([
  readFile(new URL('index.html', publicDir), 'utf8'),
  loadUsageSnapshot(),
]);

const page = html.replace('name="usage-source" content="./api/usage"', 'name="usage-source" content="./usage.json"');
if (page === html) throw new Error('The dashboard is missing its usage source setting.');

await mkdir(outputDir, { recursive: true });
await Promise.all([
  writeFile(new URL('index.html', outputDir), page),
  writeFile(new URL('usage.json', outputDir), JSON.stringify(usage)),
  ...['styles.css', 'dashboard.js', 'metrics.js'].map((file) =>
    copyFile(new URL(file, publicDir), new URL(file, outputDir))),
]);
console.log('GitHub Pages dashboard built in dist/.');
