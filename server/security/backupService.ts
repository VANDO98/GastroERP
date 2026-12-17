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
  externalPath?: string | null;
  externalReplicated: boolean;
  externalError?: string | null;
}

function pruneOldSqliteBackups(dir: string, prefix: string, maxRetention: number): void {
  if (maxRetention <= 0) return;
  try {
    const matching = fs
      .readdirSync(dir)
      .filter(f => f.startsWith(`${prefix}_`) && f.endsWith('.sqlite'))
      .map(name => ({
        name,
        fullPath: path.join(dir, name),
        mtimeMs: fs.statSync(path.join(dir, name)).mtimeMs
      }))
      .sort((a, b) => b.mtimeMs - a.mtimeMs);

    for (const obsolete of matching.slice(maxRetention)) {
      fs.unlinkSync(obsolete.fullPath);
    }
  } catch {
    // No interrumpir el respaldo si falla limpieza de retención
  }
}

/**
 * Crea un respaldo cifrado en caliente mediante VACUUM INTO (sin bloquear lecturas/escrituras WAL).
 * Si `BACKUP_EXTERNAL_DIR` está definido, replica únicamente el snapshot `.sqlite` (nunca `vault.key.json`)
 * hacia esa ruta externa para separar datos cifrados de la clave de bóveda.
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

  pruneOldSqliteBackups(backupsDir, prefix, maxRetention);

  // Replicación externa (solo .sqlite cifrado; nunca copiar vault.key.json junto al backup externo)
  let externalPath: string | null = null;
  let externalReplicated = false;
  let externalError: string | null = null;
  const externalDirRaw = String(process.env.BACKUP_EXTERNAL_DIR || '').trim();
  if (externalDirRaw) {
    try {
      const externalDir = path.resolve(externalDirRaw);
      if (externalDir === backupsDir) {
        throw new Error('BACKUP_EXTERNAL_DIR no puede apuntar al mismo directorio local data/backups.');
      }
      fs.mkdirSync(externalDir, { recursive: true });
      const destFile = path.join(externalDir, fileName);
      fs.copyFileSync(targetPath, destFile);
      pruneOldSqliteBackups(externalDir, prefix, maxRetention);
      externalPath = destFile;
      externalReplicated = true;
    } catch (err: any) {
      externalError = err?.message || 'Error replicando respaldo externo';
      console.error('[Backup] No se pudo replicar respaldo en BACKUP_EXTERNAL_DIR:', externalError);
    }
  }

  const stat = fs.statSync(targetPath);
  return {
    fileName,
    targetPath,
    sizeBytes: stat.size,
    createdAt: now.toISOString(),
    includesVaultKey,
    externalPath,
    externalReplicated,
    externalError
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
