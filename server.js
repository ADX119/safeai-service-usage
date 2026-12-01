import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { gzipSync } from 'node:zlib';
import { cleanUsage } from './usage.js';

function makeRoute(type, content) {
  const body = Buffer.isBuffer(content) ? content : Buffer.from(content);
  return {
    type: type + '; charset=utf-8',
    body,
    gzip: gzipSync(body),
    etag: 'W/"' + createHash('sha256').update(body).digest('hex') + '"',
  };
}

function acceptsGzip(header = '') {
  const encodings = new Map(header.toLowerCase().split(',').map((item) => {
    const [encoding, ...parameters] = item.trim().split(';');
    const quality = parameters.map((value) => value.trim()).find((value) => value.startsWith('q='));
    return [encoding.trim(), quality === undefined ? 1 : Number(quality.slice(2))];
  }));
  return (encodings.get('gzip') ?? encodings.get('*') ?? 0) > 0;
}

async function start() {
  const port = Number(process.env.PORT ?? 3000);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error('PORT must be an integer between 0 and 65535.');
  }

  const source = await readFile(new URL('./data/service-usage.json', import.meta.url), 'utf8');
  const usage = cleanUsage(JSON.parse(source.replace(/^\uFEFF/, '')));
  const routes = new Map([
    ['/api/usage', makeRoute('application/json', JSON.stringify(usage))],
  ]);
  for (const [path, file, type] of [
    ['/', './public/index.html', 'text/html'],
    ['/styles.css', './public/styles.css', 'text/css'],
    ['/dashboard.js', './public/dashboard.js', 'text/javascript'],
    ['/metrics.js', './public/metrics.js', 'text/javascript'],
  ]) {
    routes.set(path, makeRoute(type, await readFile(new URL(file, import.meta.url))));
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
    response.setHeader('Cache-Control', 'no-cache');
    response.setHeader('ETag', route.etag);
    response.setHeader('Vary', 'Accept-Encoding');
    const validators = request.headers['if-none-match']?.split(',') ?? [];
    if (validators.some((value) => {
      const tag = value.trim();
      return tag === '*' || tag.replace(/^W\//, '') === route.etag.slice(2);
    })) {
      response.writeHead(304).end();
      return;
    }

    const encoded = acceptsGzip(request.headers['accept-encoding']);
    const body = encoded ? route.gzip : route.body;
    if (encoded) response.setHeader('Content-Encoding', 'gzip');
    response.writeHead(200, { 'Content-Type': route.type, 'Content-Length': body.length });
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
