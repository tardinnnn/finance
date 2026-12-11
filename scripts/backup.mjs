import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

const rootDir = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

function resolveDataFile() {
  const configured = process.env.DATABASE_FILE || process.env.DATA_FILE || '';
  if (!configured) return path.join(rootDir, 'data', 'db.db');
  const resolved = path.isAbsolute(configured) ? configured : path.resolve(rootDir, configured);
  return /\.json$/i.test(resolved) ? resolved.replace(/\.json$/i, '.db') : resolved;
}

function stamp(date = new Date()) {
  const pad = (value) => String(value).padStart(2, '0');
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
}

const source = resolveDataFile();
if (!fs.existsSync(source)) {
  console.error(`Banco não encontrado: ${source}`);
  process.exit(1);
}

const backupDir = process.env.BACKUP_DIR
  ? (path.isAbsolute(process.env.BACKUP_DIR) ? process.env.BACKUP_DIR : path.resolve(rootDir, process.env.BACKUP_DIR))
  : path.join(rootDir, 'backups');
fs.mkdirSync(backupDir, { recursive: true });
const destination = path.join(backupDir, `hoje-${stamp()}.db`);

const db = new DatabaseSync(source);
try {
  db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
  const escaped = destination.replaceAll("'", "''");
  db.exec(`VACUUM INTO '${escaped}';`);
} finally {
  db.close();
}

const check = new DatabaseSync(destination, { readOnly: true });
try {
  const row = check.prepare('SELECT COUNT(*) AS total FROM users').get();
  if (!row || typeof row.total !== 'number') throw new Error('Verificação do backup falhou.');
} finally {
  check.close();
}

const { size } = fs.statSync(destination);
console.log(`Backup criado: ${destination} (${size} bytes)`);
