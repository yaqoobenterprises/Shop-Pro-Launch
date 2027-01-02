import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { createServer } from 'node:net';
import { join, resolve } from 'node:path';
import { randomBytes } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { connect, databaseConfig } from './database.mjs';
import { backupDirectory } from './snapshot.mjs';
import { verifyRestore } from './verify-restore.mjs';

export const execute = async (tool, args, options = {}) => {
  try { return await promisify(execFile)(tool, args, { windowsHide: true, timeout: 180000, maxBuffer: 1024 * 1024, ...options }); }
  catch { throw new Error(`${tool} failed. Private process output is not logged.`); }
};
async function executeSilent(tool, args) {
  // A Windows postmaster inherits handles from pg_ctl. Pipe-based execFile can
  // wait forever for those handles after pg_ctl exits; no pipes are needed here.
  const child = spawn(tool,args,{windowsHide:true,stdio:'ignore'});
  const timer = setTimeout(() => child.kill(),180000);
  try { await new Promise((resolve,reject) => {
    child.on('error',() => reject(new Error(`${tool} could not start.`)));
    child.on('exit',code => code===0?resolve():reject(new Error(`${tool} failed; private diagnostics omitted.`)));
  }); } finally { clearTimeout(timer); }
}
async function unusedPort() {
  const socket = createServer();
  await new Promise((resolve, reject) => { socket.once('error', reject); socket.listen(0, '127.0.0.1', resolve); });
  const port = socket.address().port;
  await new Promise(resolve => socket.close(resolve));
  return port;
}
/** `afterwards` gets the connection of the verified copy, before its server stops. */
export async function rehearseLocalRestore(directory, afterwards) {
  const parent = backupDirectory(`backups/restore-${randomBytes(8).toString('hex')}`);
  await mkdir(parent, { mode: 0o700 });
  const cluster = join(parent, 'cluster'), port = await unusedPort();
  const database = `shop_pro_restore_${randomBytes(8).toString('hex')}`;
  const adminUrl = `postgresql://recovery_admin@127.0.0.1:${port}/postgres`;
  // Native tools run hidden; this fresh cluster accepts loopback connections only.
  // Never start/stop an existing server or operate on a user-selected PGDATA.
  await executeSilent('initdb', ['-D', cluster, '-U', 'recovery_admin', '--auth=trust', '--encoding=UTF8', '--no-locale']);
  let started = false;
  try {
    await executeSilent('pg_ctl', ['-D', cluster, '-l', join(parent, 'server.log'), '-w', '-o', `-h 127.0.0.1 -p ${port} -c unix_socket_directories=`, 'start']);
    started = true;
    const admin = await connect(databaseConfig(adminUrl, { isolated: true }));
    try { await admin.query(`CREATE DATABASE "${database}" TEMPLATE template0`); }
    finally { await admin.end(); }
    const connection = adminUrl.replace('/postgres', `/${database}`);
    const result = await verifyRestore({ connection, directory: resolve(directory) });
    if (afterwards) await afterwards(connection);
    return { ...result, privateClusterDirectory: parent };
  } finally {
    if (started) await executeSilent('pg_ctl', ['-D', cluster, '-w', '-m', 'fast', 'stop']);
    // Kept private for a failed-drill investigation. The caller removes only this
    // generated parent after success; never remove an existing recovery archive.
  }
}
