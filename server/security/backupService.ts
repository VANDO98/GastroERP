import fs from 'node:fs';
import path from 'node:path';
import type Database from 'better-sqlite3-multiple-ciphers';
import { getDataDir, getVaultKeyPath } from './vaultService.js';
import { replaceEncryptedDatabaseFromBackup } from '../db/database.js';

export interface BackupCreationResult {
  fileName: string;
  targetPath: string;
  sizeBytes: number;
  createdAt: string;
  includesVaultKey: boolean;
}

/**
 * Crea un respaldo cifrado en caliente mediante VACUUM INTO (sin bloquear lecturas/escrituras WAL).
 * Si `prefix` es 'auto_z' y `maxRetention` > 0, mantiene solo los últimos N respaldos automáticos.
 */
export function createEncryptedSqliteBackup(
  db: Database.Database,
  options?: { prefix?: string; maxRetention?: number }
): BackupCreationResult {
  const prefix = (options?.prefix || 'erp_backup').replace(/[^a-zA-Z0-9_-]/g, '');
  const maxRetention = options?.maxRetention ?? 0;

  const backupsDir = path.resolve(getDataDir(), 'backups');
  fs.mkdirSync(backupsDir, { recursive: true });

  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}_${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  const fileName = `${prefix}_${stamp}.sqlite`;
  const targetPath = path.join(backupsDir, fileName);

  if (fs.existsSync(targetPath)) {
    fs.unlinkSync(targetPath);
  }
  const escapedTargetPath = targetPath.replace(/'/g, "''");
  db.exec(`VACUUM INTO '${escapedTargetPath}'`);

  const vaultKeySrc = getVaultKeyPath();
  const includesVaultKey = fs.existsSync(vaultKeySrc);
  if (includesVaultKey) {
    fs.copyFileSync(vaultKeySrc, path.join(backupsDir, 'vault.key.json'));
  }

  if (maxRetention > 0) {
    try {
      const matching = fs
        .readdirSync(backupsDir)
        .filter(f => f.startsWith(`${prefix}_`) && f.endsWith('.sqlite'))
        .map(name => ({
          name,
          fullPath: path.join(backupsDir, name),
          mtimeMs: fs.statSync(path.join(backupsDir, name)).mtimeMs
        }))
        .sort((a, b) => b.mtimeMs - a.mtimeMs);

      for (const obsolete of matching.slice(maxRetention)) {
        fs.unlinkSync(obsolete.fullPath);
      }
    } catch {
      // No interrumpir el respaldo si falla limpieza de retención
    }
  }

  const stat = fs.statSync(targetPath);
  return {
    fileName,
    targetPath,
    sizeBytes: stat.size,
    createdAt: now.toISOString(),
    includesVaultKey
  };
}

export function getFiscalHighwaterPath(): string {
  return path.join(getDataDir(), 'fiscal_highwater.json');
}

export function readFiscalHighwater(): Record<string, number> {
  const hwPath = getFiscalHighwaterPath();
  if (!fs.existsSync(hwPath)) return {};
  try {
    const parsed = JSON.parse(fs.readFileSync(hwPath, 'utf8'));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: Record<string, number> = {};
    for (const [k, v] of Object.entries(parsed)) {
      const num = Number(v);
      if (/^[A-Z0-9]{4}$/i.test(k) && Number.isInteger(num) && num >= 0) {
        out[k.toUpperCase()] = num;
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function updateFiscalHighwater(series: string, correlative: number): Record<string, number> {
  const cleanSeries = String(series || '').trim().toUpperCase();
  if (!/^[A-Z0-9]{4}$/.test(cleanSeries) || !Number.isInteger(correlative) || correlative < 0) {
    return readFiscalHighwater();
  }
  const current = readFiscalHighwater();
  const prev = current[cleanSeries] ?? 0;
  if (correlative > prev) {
    current[cleanSeries] = correlative;
    const hwPath = getFiscalHighwaterPath();
    fs.mkdirSync(path.dirname(hwPath), { recursive: true });
    const tmpPath = `${hwPath}.${process.pid}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(current, null, 2), 'utf8');
    fs.renameSync(tmpPath, hwPath);
  }
  return current;
}

export function restoreEncryptedBackupFile(
  db: Database.Database,
  fileName: string
): { restoredFile: string; preRestoreBackup: string; needsCorrelativeResync: boolean } {
  const cleanName = String(fileName || '').trim();
  if (!/^[a-zA-Z0-9._-]+\.sqlite$/.test(cleanName)) {
    throw new Error('Nombre de archivo de respaldo inválido.');
  }
  const backupsDir = path.resolve(getDataDir(), 'backups');
  const backupPath = path.resolve(backupsDir, cleanName);
  if (!backupPath.startsWith(backupsDir + path.sep) || !fs.existsSync(backupPath)) {
    throw new Error('El respaldo solicitado no existe dentro de data/backups.');
  }

  // Respaldo preventivo previo antes de sobrescribir la base activa
  const preRestore = createEncryptedSqliteBackup(db, { prefix: 'pre_restore', maxRetention: 10 });
  replaceEncryptedDatabaseFromBackup(backupPath);

  return {
    restoredFile: cleanName,
    preRestoreBackup: preRestore.fileName,
    needsCorrelativeResync: true
  };
}
