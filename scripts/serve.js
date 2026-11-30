/**
 * Zero-dependency static file server for local development.
 *
 * The app uses native ES modules, which browsers refuse to load from file:// URLs,
 * so it has to be served over HTTP. Usage: `npm start` (PORT and HOST env vars are optional).
 */
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const PORT = Number(process.env.PORT) || 8080;
const HOST = process.env.HOST || '127.0.0.1';

const CONTENT_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

/** Map a URL path to a file inside ROOT, or null if it points outside it or at a dotfile. */
function resolvePath(urlPath) {
  let pathname;
  try {
    pathname = decodeURIComponent(new URL(urlPath, 'http://localhost').pathname);
  } catch {
    return null;
  }
  if (pathname.endsWith('/')) pathname += 'index.html';
  if (pathname.split('/').some((segment) => segment.startsWith('.'))) return null;

  const file = resolve(ROOT, `.${pathname}`);
  return file.startsWith(resolve(ROOT) + sep) ? file : null;
}

function send(response, status, body, contentType = 'text/plain; charset=utf-8') {
  response.writeHead(status, { 'Content-Type': contentType, 'Cache-Control': 'no-cache' });
  response.end(body);
}

const server = createServer(async (request, response) => {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    send(response, 405, 'Method not allowed');
    return;
  }

  const file = resolvePath(request.url);
  if (!file) {
    send(response, 404, 'Not found');
    return;
  }

  try {
    const body = await readFile(file);
    const type = CONTENT_TYPES[extname(file)] ?? 'application/octet-stream';
    send(response, 200, request.method === 'HEAD' ? undefined : body, type);
  } catch {
    send(response, 404, 'Not found');
  }
});

server.listen(PORT, HOST, () => {
  console.log(`Cron Quiz is running at http://${HOST}:${PORT}/`);
});
