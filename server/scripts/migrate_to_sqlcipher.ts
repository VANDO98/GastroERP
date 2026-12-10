import readline from 'node:readline';
import { closeDatabase, setupOrMigrateVaultDatabase } from '../db/database.js';
import { getDatabasePath, isVaultInitialized } from '../security/vaultService.js';

function askHidden(promptText: string): Promise<string> {
  return new Promise(resolve => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    const stdin = process.stdin;
    let muted = false;

    const origWrite = (process.stdout as any)._writeToOutput;
    (process.stdout as any)._writeToOutput = function (str: string) {
      if (muted && str !== '\n' && str !== '\r\n') return;
      return origWrite.apply(process.stdout, arguments);
    };

    rl.question(promptText, answer => {
      muted = false;
      (process.stdout as any)._writeToOutput = origWrite;
      process.stdout.write('\n');
      rl.close();
      resolve(answer);
    });
    muted = true;
    void stdin;
  });
}

async function main() {
  console.log('=======================================================');
  console.log('  Migración Segura SQLite -> SQLCipher 4 (GastroERP)');
  console.log('  BD objetivo:', getDatabasePath());
  console.log('=======================================================');

  if (isVaultInitialized()) {
    console.error('[ERROR] Ya existe data/vault.key.json. La bóveda ya está inicializada.');
    process.exit(1);
  }

  const p1 = (process.env.VAULT_MASTER_PASSWORD || '').trim() || (await askHidden('Ingresa tu nueva Contraseña Maestra (mín. 10 caracteres): '));
  if (p1.length < 10) {
    console.error('[ERROR] La contraseña debe tener al menos 10 caracteres.');
    process.exit(1);
  }

  if (!process.env.VAULT_MASTER_PASSWORD) {
    const p2 = await askHidden('Confirma la Contraseña Maestra: ');
    if (p1 !== p2) {
      console.error('[ERROR] Las contraseñas no coinciden.');
      process.exit(1);
    }
  }

  const result = setupOrMigrateVaultDatabase(p1);
  closeDatabase();

  console.log('\n[OK] Migración completada e integridad verificada (PRAGMA integrity_check = ok).');
  if (result.backupFolder) {
    console.log('[OK] Respaldo previo guardado en:', result.backupFolder);
  }
  console.log('\n=======================================================');
  console.log('  CÓDIGO DE RECUPERACIÓN (guárdalo impreso fuera del local)');
  console.log(`  ${result.recoveryCode}`);
  console.log('=======================================================\n');
}

main().catch(err => {
  console.error('[ERROR]', err?.message || err);
  process.exit(1);
});
