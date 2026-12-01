import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { cleanUsage } from './usage.js';

async function start() {
  const port = Number(process.env.PORT ?? 3000);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error('PORT must be an integer between 0 and 65535.');
  }

  const source = await readFile(new URL('./data/service-usage.json', import.meta.url), 'utf8');
  const usage = cleanUsage(JSON.parse(source.replace(/^\uFEFF/, '')));
  const routes = new Map([
    ['/api/usage', ['application/json; charset=utf-8', JSON.stringify(usage)]],
  ]);
  for (const [path, file, type] of [
    ['/', './public/index.html', 'text/html'],
    ['/styles.css', './public/styles.css', 'text/css'],
    ['/dashboard.js', './public/dashboard.js', 'text/javascript'],
    ['/metrics.js', './public/metrics.js', 'text/javascript'],
  ]) {
    const body = await readFile(new URL(file, import.meta.url));
    routes.set(path, [type + '; charset=utf-8', body]);
  }

  const server = createServer((request, response) => {
    response.setHeader('X-Content-Type-Options', 'nosniff');
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      response.writeHead(405, { Allow: 'GET, HEAD' }).end();
      return;
    }
    const route = routes.get(request.url.split('?')[0]);
    if (!route) {
      response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Not found');
      return;
    }
    const [type, body] = route;
    response.writeHead(200, { 'Content-Type': type, 'Content-Length': Buffer.byteLength(body) });
    response.end(request.method === 'HEAD' ? undefined : body);
  });

  server.on('error', (error) => {
    console.error('Could not serve the dashboard. ' + error.message);
    process.exitCode = 1;
  });
  const host = '127.0.0.1';
  server.listen(port, host, () => console.log('Dashboard at http://' + host + ':' + server.address().port));
}

start().catch((error) => {
  console.error('Could not load the dashboard snapshot. ' + error.message);
  process.exitCode = 1;
});
