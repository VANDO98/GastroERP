import Database from 'better-sqlite3-multiple-ciphers';
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import {
  getDataDir,
  getDatabasePath,
  getVaultKeyPath,
  unwrapVaultDek
} from '../security/vaultService.js';

interface CliOptions {
  backupPath: string;
  vaultKeyPath?: string;
  dataDir?: string;
  mode: 'master' | 'recovery';
  secret?: string;
}

function parseCliArgs(argv: string[]): CliOptions {
  const opts: Partial<CliOptions> = { mode: 'master' };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const next = argv[i + 1];
    if (arg === '--backup' && next) {
      opts.backupPath = next;
      i++;
    } else if (arg === '--vault-key' && next) {
      opts.vaultKeyPath = next;
      i++;
    } else if (arg === '--data-dir' && next) {
      opts.dataDir = next;
      i++;
    } else if (arg === '--mode' && next) {
      opts.mode = next === 'recovery' ? 'recovery' : 'master';
      i++;
    } else if (arg === '--secret' && next) {
      opts.secret = next;
      i++;
    } else if (arg === '--help' || arg === '-h') {
      console.log(
        'Uso: npx tsx server/scripts/restore_from_backup.ts --backup <ruta.sqlite> [--vault-key <ruta/vault.key.json>] [--data-dir <dir>] [--mode master|recovery] [--secret <clave>]'
      );
      process.exit(0);
    }
  }

  if (!opts.backupPath) {
    throw new Error('Debes indicar --backup <ruta/al/respaldo.sqlite>.');
  }
  return opts as CliOptions;
}

function askHidden(promptText: string): Promise<string> {
  return new Promise(resolve => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    let muted = false;
    const stdoutAny = process.stdout as unknown as {
      _writeToOutput?: (chunk: string, encoding?: BufferEncoding, cb?: () => void) => void;
    };
    const origWrite = stdoutAny._writeToOutput;
    stdoutAny._writeToOutput = function (chunk: string, encoding?: BufferEncoding, cb?: () => void) {
      if (muted && chunk !== '\n' && chunk !== '\r\n') return;
      return origWrite?.call(process.stdout, chunk, encoding, cb);
    };

    rl.question(promptText, answer => {
      muted = false;
      stdoutAny._writeToOutput = origWrite;
      process.stdout.write('\n');
      rl.close();
      resolve(answer);
    });
    muted = true;
  });
}

function removeWalSidecars(baseFile: string): void {
  for (const suffix of ['-wal', '-shm']) {
    const sidecar = `${baseFile}${suffix}`;
    if (fs.existsSync(sidecar)) {
      fs.unlinkSync(sidecar);
    }
  }
}

async function main() {
  const opts = parseCliArgs(process.argv.slice(2));
  if (opts.dataDir) {
    process.env.GASTRO_DATA_DIR = path.resolve(opts.dataDir);
  }

  const backupAbs = path.resolve(opts.backupPath);
  if (!fs.existsSync(backupAbs)) {
    throw new Error(`No existe el archivo de respaldo: ${backupAbs}`);
  }

  const dataDir = getDataDir();
  fs.mkdirSync(dataDir, { recursive: true });
  const targetDbPath = getDatabasePath();
  const targetKeyPath = getVaultKeyPath();

  console.log('=======================================================');
  console.log('  Restauración en Frío SQLCipher 4 (GastroERP)');
  console.log('  Respaldo origen :', backupAbs);
  console.log('  Directorio datos:', dataDir);
  console.log('=======================================================');

  if (opts.vaultKeyPath) {
    const srcKeyAbs = path.resolve(opts.vaultKeyPath);
    if (!fs.existsSync(srcKeyAbs)) {
      throw new Error(`No existe el archivo vault.key.json indicado: ${srcKeyAbs}`);
    }
    if (fs.existsSync(targetKeyPath) && srcKeyAbs !== targetKeyPath) {
      const ts = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 15);
      fs.copyFileSync(targetKeyPath, path.join(dataDir, `vault.key.pre_restore_${ts}.json`));
    }
    if (srcKeyAbs !== targetKeyPath) {
      fs.copyFileSync(srcKeyAbs, targetKeyPath);
      console.log('[OK] vault.key.json copiado hacia:', targetKeyPath);
    }
  }

  if (!fs.existsSync(targetKeyPath)) {
    throw new Error(
      `No se encontró vault.key.json en ${targetKeyPath}. Pásalo con --vault-key <ruta/vault.key.json>.`
    );
  }

  const secret =
    (opts.secret || process.env.VAULT_RESTORE_SECRET || '').trim() ||
    (await askHidden(
      opts.mode === 'recovery'
        ? 'Ingresa el Código de Recuperación de la bóveda: '
        : 'Ingresa la Contraseña Maestra de la bóveda: '
    ));

  if (!secret) {
    throw new Error('Se requiere contraseña maestra o código de recuperación para validar el respaldo.');
  }

  const dekHex = unwrapVaultDek(secret, opts.mode);

  // 1. Verificar descifrado e integridad del archivo de respaldo antes de tocar la BD destino
  const probeDb = new Database(backupAbs, { readonly: true });
  try {
    probeDb.pragma("cipher='sqlcipher'");
    probeDb.pragma('legacy=4');
    probeDb.pragma(`key="x'${dekHex}'"`);
    const integrity = probeDb.pragma('integrity_check', { simple: true });
    if (integrity !== 'ok') {
      throw new Error(`El respaldo falló PRAGMA integrity_check: ${String(integrity)}`);
    }
    const tables = probeDb
      .prepare("SELECT name FROM sqlite_master WHERE type='table'")
      .all() as Array<{ name: string }>;
    const tableSet = new Set(tables.map(t => t.name));
    if (!tableSet.has('fiscal_config') || !tableSet.has('document_series')) {
      throw new Error('El respaldo no contiene tablas fiscales válidas (fiscal_config / document_series).');
    }
  } finally {
    probeDb.close();
  }
  console.log('[OK] Respaldo descifrado y verificado (PRAGMA integrity_check = ok).');

  // 2. Resguardar cualquier BD previa/corrupta junto con sus sidecars WAL/SHM
  if (fs.existsSync(targetDbPath) || fs.existsSync(`${targetDbPath}-wal`) || fs.existsSync(`${targetDbPath}-shm`)) {
    const ts = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 15);
    const archiveDir = path.join(dataDir, `pre_cold_restore_${ts}`);
    fs.mkdirSync(archiveDir, { recursive: true });
    for (const suffix of ['', '-wal', '-shm']) {
      const src = `${targetDbPath}${suffix}`;
      if (fs.existsSync(src)) {
        fs.copyFileSync(src, path.join(archiveDir, path.basename(src)));
      }
    }
    removeWalSidecars(targetDbPath);
    if (fs.existsSync(targetDbPath)) {
      fs.unlinkSync(targetDbPath);
    }
    console.log('[OK] Estado previo resguardado en:', archiveDir);
  }

  // 3. Copiar snapshot validado y activar Cuarentena Fiscal (needs_correlative_resync = 1)
  fs.copyFileSync(backupAbs, targetDbPath);
  const restoredDb = new Database(targetDbPath);
  try {
    restoredDb.pragma("cipher='sqlcipher'");
    restoredDb.pragma('legacy=4');
    restoredDb.pragma(`key="x'${dekHex}'"`);
    restoredDb.pragma('journal_mode = WAL');
    restoredDb
      .prepare(
        "UPDATE fiscal_config SET needs_correlative_resync = 1, updated_at = CURRENT_TIMESTAMP WHERE id = 'current'"
      )
      .run();
    restoredDb.pragma('wal_checkpoint(TRUNCATE)');
  } finally {
    restoredDb.close();
  }

  console.log('[OK] Base de datos restaurada en:', targetDbPath);
  console.log('[OK] Cuarentena Fiscal activada (needs_correlative_resync = 1).');
  console.log('IMPORTANTE: Inicia GastroERP, desbloquea la bóveda y resincroniza correlativos con rol MASTER_TECH antes de emitir CPE.');
}

main().catch(err => {
  console.error('[ERROR]', err?.message || err);
  process.exit(1);
});
