import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createServer } from 'node:http';
const execute = promisify(execFile);
export async function docker(args) { return (await execute('docker', args, { maxBuffer: 4 * 1024 ** 2, windowsHide: true })).stdout; }
export async function inspect(name) { return JSON.parse(await docker(['inspect', name]))[0]; }
export async function cloneService(sourceName, kind, database, directory, nonce, created) {
  const source = await inspect(sourceName), name = `shop-pro-restore-${kind}-${nonce}`;
  const env = source.Config.Env.map(entry => {
    const equal = entry.indexOf('='), key = entry.slice(0, equal), value = entry.slice(equal + 1);
    if (['GOTRUE_DB_DATABASE_URL', 'PGRST_DB_URI', 'DATABASE_URL'].includes(key)) { const url = new URL(value); url.pathname = `/${database}`; return `${key}=${url.href}`; }
    if (key === 'POSTGREST_URL') return `${key}=http://shop-pro-restore-rest-${nonce}:3000`;
    if (['AUTH_URL', 'SUPABASE_AUTH_URL'].includes(key)) return `${key}=http://shop-pro-restore-auth-${nonce}:9999`;
    return entry;
  });
  const envFile = join(directory, `${kind}-private.env`); await writeFile(envFile, env.join('\n'), { mode: 0o600 });
  const port = kind === 'auth' ? 9999 : kind === 'rest' ? 3000 : 5000;
  const network = Object.keys(source.NetworkSettings.Networks)[0];
  const args = ['run', '-d', '--name', name, '--label', 'shop-pro.isolated-restore=1', '--network', network, '--env-file', envFile, '-p', `127.0.0.1::${port}`];
  if (kind === 'storage') args.push('-v', '/var/lib/storage');
  args.push(source.Config.Image);
  // Official service images provide their command in the image. Do not copy source volumes.
  await docker(args); created.push(name);
  const instance = await inspect(name), published = instance.NetworkSettings.Ports[`${port}/tcp`][0].HostPort;
  return `http://127.0.0.1:${published}`;
}
export async function proxy(services) {
  const server = createServer(async (request, response) => {
    const kind = request.url.startsWith('/auth/v1/') ? 'auth' : request.url.startsWith('/rest/v1/') ? 'rest' : request.url.startsWith('/storage/v1/') ? 'storage' : null;
    if (!kind) { response.writeHead(404); response.end(); return; }
    try {
      const prefix = { auth: '/auth/v1', rest: '/rest/v1', storage: '/storage/v1' }[kind];
      const body = []; for await (const chunk of request) body.push(chunk);
      const headers = { ...request.headers }; delete headers.host;
      const result = await fetch(services[kind] + request.url.slice(prefix.length), { method: request.method, headers, ...(!['GET', 'HEAD'].includes(request.method) ? { body: Buffer.concat(body) } : {}), redirect: 'manual' });
      response.writeHead(result.status, Object.fromEntries([...result.headers].filter(([name]) => !['content-encoding','content-length','transfer-encoding'].includes(name))));
      response.end(Buffer.from(await result.arrayBuffer()));
    } catch { response.writeHead(502); response.end('Isolated service not ready'); }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  return { url: `http://127.0.0.1:${server.address().port}`, close: () => new Promise(resolve => server.close(resolve)) };
}
export async function stopClones(created) {
  for (const name of created) {
    if (!/^shop-pro-restore-(auth|rest|storage)-[a-f0-9]{8}$/.test(name)) throw new Error('Unexpected restore container identity.');
    const instance = await inspect(name).catch(() => null);
    if (instance?.Config.Labels['shop-pro.isolated-restore'] === '1') await docker(['rm', '-f', '-v', name]);
  }
}
