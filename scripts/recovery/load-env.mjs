import { readFile } from 'node:fs/promises';

export async function loadBackupEnvironment() {
  // Explicit local operator input only. Never discover/copy arbitrary .env secrets.
  if (process.env.BACKUP_ENV_FILE) {
    const text = await readFile(process.env.BACKUP_ENV_FILE, 'utf8');
    for (const line of text.split(/\r?\n/)) {
      const match = line.match(/^\s*(BACKUP_DATABASE_URL|BACKUP_DATABASE_PASSWORD)\s*=\s*(.*)$/);
      if (match && !process.env[match[1]]) process.env[match[1]] = match[2].trim().replace(/^(['"])(.*)\1$/, '$2');
    }
  }
  if (process.env.BACKUP_DATABASE_CA_FILE) process.env.BACKUP_DATABASE_CA = await readFile(process.env.BACKUP_DATABASE_CA_FILE, 'utf8');
}
