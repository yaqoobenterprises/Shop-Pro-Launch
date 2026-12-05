import assert from 'node:assert/strict';
import { createServer, request as forward } from 'node:http';
import { createServer as httpsServer } from 'node:https';
import { readFile } from 'node:fs/promises';
import { resolve, sep, extname, join } from 'node:path';
assert.equal(process.env.SHOP_PRO_ISOLATED_TESTS, '1');
const status = JSON.parse(await readFile(process.env.SHOP_PRO_BROWSER_STATUS_FILE, 'utf8'));
const api = new URL(status.API_URL || status.api_url);
assert(['127.0.0.1','localhost'].includes(api.hostname));
assert.equal(api.protocol,'http:'); assert.equal(api.port,'54321');
assert(process.env.RUNNER_TEMP);
// Keep the production HTTPS-only configuration guard intact. This proxy is
// loopback-only, uses a temporary test certificate and forwards only to local Supabase.
httpsServer({ key: await readFile(join(process.env.RUNNER_TEMP,'shop-pro-ui-test.key')), cert: await readFile(join(process.env.RUNNER_TEMP,'shop-pro-ui-test.crt')) }, (request,response) => {
  const incoming = new URL(request.url,'http://loopback.invalid'), destination = new URL(api);
  destination.pathname = incoming.pathname; destination.search = incoming.search;
  const upstream = forward(destination, { method: request.method, headers: { ...request.headers, host: api.host } }, result => {
    response.writeHead(result.statusCode || 502,result.headers); result.pipe(response);
  });
  upstream.on('error', () => { response.writeHead(502); response.end(); }); request.pipe(upstream);
}).listen(54329,'127.0.0.1');
const vercel = JSON.parse(await readFile('vercel.json', 'utf8'));
const headers = Object.fromEntries(vercel.headers.find(rule => rule.source === '/(.*)').headers.map(header => [header.key, header.value]));
// Only the isolated API origin differs from production's allow-list.
headers['Content-Security-Policy'] = headers['Content-Security-Policy'].replace("connect-src 'self'", "connect-src 'self' https://127.0.0.1:54329 wss://127.0.0.1:54329");
const root = resolve('dist');
const types = { '.html':'text/html', '.js':'text/javascript', '.css':'text/css', '.json':'application/json', '.svg':'image/svg+xml', '.png':'image/png', '.ico':'image/x-icon', '.woff':'font/woff', '.woff2':'font/woff2' };
createServer(async (request, response) => {
  try {
    if (!['GET','HEAD'].includes(request.method)) { response.writeHead(405); response.end(); return; }
    const path = decodeURIComponent(new URL(request.url, 'http://127.0.0.1:3101').pathname);
    if (path.startsWith('/api/')) { response.writeHead(404); response.end(); return; }
    const file = resolve(root, '.' + (extname(path) ? path : '/index.html'));
    if (!file.startsWith(root + sep)) { response.writeHead(400); response.end(); return; }
    const content = await readFile(file);
    response.writeHead(200, { ...headers, 'Content-Type': types[extname(file)] || 'application/octet-stream', 'Cache-Control':'no-store' });
    response.end(request.method === 'HEAD' ? undefined : content);
  } catch { response.writeHead(404); response.end(); }
}).listen(3101, '127.0.0.1');
