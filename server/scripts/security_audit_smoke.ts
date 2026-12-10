import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { execSync, spawn } from 'node:child_process';
import Database from 'better-sqlite3-multiple-ciphers';
import { unwrapVaultDek } from '../security/vaultService.js';

const TEST_PORT = Number(process.env.SMOKE_PORT || 3095);
const BASE_URL = `http://127.0.0.1:${TEST_PORT}`;

const dataDir = (process.env.GASTRO_DATA_DIR || '').trim();
if (!dataDir) {
  throw new Error('Define GASTRO_DATA_DIR apuntando a un directorio temporal aislado.');
}

async function waitForServerReady(timeoutMs = 20000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const r = await fetch(`${BASE_URL}/api/vault/status`);
      if (r.ok) return;
    } catch {
      // esperar arranque
    }
    await new Promise(r => setTimeout(r, 250));
  }
  throw new Error('Timeout esperando al servidor temporal de smoke test.');
}

function extractCookiePair(res: Response): string {
  const raw = res.headers.get('set-cookie') || '';
  const semi = raw.indexOf(';');
  return semi > 0 ? raw.slice(0, semi) : raw;
}

async function run() {
  const tsxCli = path.resolve('node_modules/tsx/dist/cli.mjs');
  const serverProc = spawn(process.execPath, [tsxCli, 'server/index.ts'], {
    env: {
      ...process.env,
      PORT: String(TEST_PORT),
      GASTRO_DATA_DIR: dataDir
    },
    stdio: 'pipe'
  });

  try {
    await waitForServerReady();
    console.log('1. Servidor temporal listo en puerto', TEST_PORT);

    // 1. Estado sellado inicial -> /api/bootstrap debe responder 503 VAULT_LOCKED
    const statusRes = await fetch(`${BASE_URL}/api/vault/status`);
    const vStatus = (await statusRes.json()) as any;
    assert.equal(vStatus.initialized, false);
    assert.equal(vStatus.unlocked, false);

    const bootLocked = await fetch(`${BASE_URL}/api/bootstrap`);
    assert.equal(bootLocked.status, 503);
    const bootLockedJson = (await bootLocked.json()) as any;
    assert.equal(bootLockedJson.code, 'VAULT_LOCKED');
    console.log('2. Estado SELLADO verificado (503 VAULT_LOCKED).');

    // 2. Verificar protección CSRF sin cabecera X-Requested-With
    const csrfFail = await fetch(`${BASE_URL}/api/vault/setup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ masterPassword: 'ClavePrueba#2026Seguro' })
    });
    assert.equal(csrfFail.status, 403);
    console.log('3. Protección CSRF verificada (403 sin X-Requested-With).');

    // 3. Setup / Migración con Contraseña Maestra temporal
    const masterPass1 = 'ClaveMaestraPrueba#2026!';
    const setupRes = await fetch(`${BASE_URL}/api/vault/setup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'GastroERP' },
      body: JSON.stringify({ masterPassword: masterPass1 })
    });
    assert.equal(setupRes.status, 200);
    const setupJson = (await setupRes.json()) as any;
    assert.ok(setupJson.recoveryCode && setupJson.recoveryCode.length >= 24);
    console.log('4. Migración a SQLCipher completada en BD aislada.');

    // 4. Verificar cabeceras HTTP endurecidas
    assert.equal(setupRes.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(setupRes.headers.get('x-frame-options'), 'DENY');
    assert.ok(setupRes.headers.get('content-security-policy'));
    assert.equal(setupRes.headers.get('cross-origin-opener-policy'), 'same-origin');
    console.log('5. Cabeceras HTTP de seguridad (CSP/XFO/COOP) verificadas.');

    // 5. Prueba negativa de cifrado en disco
    const dbFile = path.join(dataDir, 'erp_database.sqlite');
    const headBuf = fs.readFileSync(dbFile).subarray(0, 16);
    assert.notEqual(headBuf.toString('utf8'), 'SQLite format 3\0');

    let plainReadFailed = false;
    try {
      const plainAttempt = new Database(dbFile, { readonly: true });
      plainAttempt.prepare('SELECT count(*) FROM sqlite_master').get();
      plainAttempt.close();
    } catch {
      plainReadFailed = true;
    }
    assert.equal(plainReadFailed, true, 'El archivo cifrado NO debe poder leerse sin clave');
    console.log('6. Prueba negativa SQLCipher verificada (ilegible sin clave).');

    // 6. Obtener lista de usuarios en /api/auth/status, validar userId obligatorio y loguear Admin
    const authStatusRes = await fetch(`${BASE_URL}/api/auth/status`);
    assert.equal(authStatusRes.status, 200);
    const authStatusJson = (await authStatusRes.json()) as {
      loginUsers?: Array<{ id: string; name: string; role: string }>;
    };
    const loginUsers = authStatusJson.loginUsers || [];
    const adminUser = loginUsers.find(u => u.role === 'admin');
    const mozoUser = loginUsers.find(u => u.role === 'mozo');
    assert.ok(adminUser && mozoUser, 'Debe existir al menos un usuario admin y un usuario mozo');

    const missingUserLogin = await fetch(`${BASE_URL}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'GastroERP' },
      body: JSON.stringify({ pin: '753159' })
    });
    assert.equal(missingUserLogin.status, 400);

    const resetPinRes = await fetch(`${BASE_URL}/api/vault/reset-admin-pin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'GastroERP' },
      body: JSON.stringify({ masterPassword: masterPass1, newPin: '753159' })
    });
    assert.equal(resetPinRes.status, 200);

    const adminLogin = await fetch(`${BASE_URL}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'GastroERP' },
      body: JSON.stringify({ userId: adminUser.id, pin: '753159' })
    });
    assert.equal(adminLogin.status, 200);
    const setCookieRaw = adminLogin.headers.get('set-cookie') || '';
    assert.ok(setCookieRaw.includes('HttpOnly') && setCookieRaw.includes('SameSite=Strict'));
    const adminCookie = extractCookiePair(adminLogin);

    const enableAuth = await fetch(`${BASE_URL}/api/auth/config`, {
      method: 'POST',
      headers: {
        Cookie: adminCookie,
        'Content-Type': 'application/json',
        'X-Requested-With': 'GastroERP'
      },
      body: JSON.stringify({ requireAuth: true })
    });
    assert.equal(enableAuth.status, 200);
    console.log('7. Selector de usuario, Reset PIN Admin y cookie HttpOnly; SameSite=Strict verificados.');

    // 7. RBAC 403: loguear Mozo (PIN 3333) y probar acceso denegado a /api/backup y /api/security/audit-logs
    const mozoLogin = await fetch(`${BASE_URL}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'GastroERP' },
      body: JSON.stringify({ userId: mozoUser.id, pin: '3333' })
    });
    assert.equal(mozoLogin.status, 200);
    const mozoCookie = extractCookiePair(mozoLogin);

    const mozoBackup = await fetch(`${BASE_URL}/api/backup`, {
      method: 'POST',
      headers: { Cookie: mozoCookie, 'X-Requested-With': 'GastroERP' }
    });
    assert.equal(mozoBackup.status, 403);

    const mozoAudit = await fetch(`${BASE_URL}/api/security/audit-logs`, {
      headers: { Cookie: mozoCookie }
    });
    assert.equal(mozoAudit.status, 403);

    const mozoSuppliers = await fetch(`${BASE_URL}/api/suppliers`, {
      method: 'POST',
      headers: { Cookie: mozoCookie, 'Content-Type': 'application/json', 'X-Requested-With': 'GastroERP' },
      body: JSON.stringify([])
    });
    assert.equal(mozoSuppliers.status, 403);

    // Obtener primer productId de bootstrap para probar Modo 86 RBAC
    const bootAdmin = await fetch(`${BASE_URL}/api/bootstrap`, {
      headers: { Cookie: adminCookie }
    });
    assert.equal(bootAdmin.status, 200);
    const bootJson = (await bootAdmin.json()) as any;
    const sampleProduct = bootJson?.menuConfig?.lines?.[0]?.categories?.[0]?.products?.[0];
    assert.ok(sampleProduct?.id, 'Debe existir al menos un producto en el menú');

    const mozo86 = await fetch(`${BASE_URL}/api/menu-config/products/${encodeURIComponent(sampleProduct.id)}/active`, {
      method: 'PATCH',
      headers: { Cookie: mozoCookie, 'Content-Type': 'application/json', 'X-Requested-With': 'GastroERP' },
      body: JSON.stringify({ isActive: false })
    });
    assert.equal(mozo86.status, 403);

    const admin86Off = await fetch(`${BASE_URL}/api/menu-config/products/${encodeURIComponent(sampleProduct.id)}/active`, {
      method: 'PATCH',
      headers: { Cookie: adminCookie, 'Content-Type': 'application/json', 'X-Requested-With': 'GastroERP' },
      body: JSON.stringify({ isActive: false })
    });
    assert.equal(admin86Off.status, 200);

    const admin86On = await fetch(`${BASE_URL}/api/menu-config/products/${encodeURIComponent(sampleProduct.id)}/active`, {
      method: 'PATCH',
      headers: { Cookie: adminCookie, 'Content-Type': 'application/json', 'X-Requested-With': 'GastroERP' },
      body: JSON.stringify({ isActive: true })
    });
    assert.equal(admin86On.status, 200);
    console.log('8. Escalada de privilegios bloqueada (403 RBAC para mozo + Modo 86 por rol).');

    // 8. Validación estricta (400 en monto negativo) + bloqueo sin turno de caja abierto
    const badOrder = await fetch(`${BASE_URL}/api/orders`, {
      method: 'POST',
      headers: {
        Cookie: adminCookie,
        'Content-Type': 'application/json',
        'X-Requested-With': 'GastroERP'
      },
      body: JSON.stringify({
        id: 'ord-bad',
        ticketNumber: 1,
        total: -10,
        paymentMethod: 'efectivo',
        items: []
      })
    });
    assert.equal(badOrder.status, 400);

    const closedCashOrder = await fetch(`${BASE_URL}/api/orders`, {
      method: 'POST',
      headers: {
        Cookie: adminCookie,
        'Content-Type': 'application/json',
        'X-Requested-With': 'GastroERP'
      },
      body: JSON.stringify({
        id: 'ord-closed-cash',
        ticketNumber: 9001,
        createdAt: new Date().toISOString(),
        total: 10,
        subtotal: 8.47,
        tax: 1.53,
        totalFoodCost: 3,
        paymentMethod: 'efectivo',
        orderType: 'salon',
        items: []
      })
    });
    assert.equal(closedCashOrder.status, 400);
    const closedCashJson = (await closedCashOrder.json()) as any;
    assert.equal(closedCashJson.code, 'CASH_SHIFT_CLOSED');

    const openShiftRes = await fetch(`${BASE_URL}/api/cash-shifts`, {
      method: 'POST',
      headers: {
        Cookie: adminCookie,
        'Content-Type': 'application/json',
        'X-Requested-With': 'GastroERP'
      },
      body: JSON.stringify({
        id: 'shift-smoke-1',
        openedAt: new Date().toISOString(),
        openedBy: 'Admin Smoke',
        openingCash: 100,
        movements: [],
        status: 'abierto'
      })
    });
    assert.equal(openShiftRes.status, 200);

    const mozoOrderRes = await fetch(`${BASE_URL}/api/orders`, {
      method: 'POST',
      headers: {
        Cookie: mozoCookie,
        'Content-Type': 'application/json',
        'X-Requested-With': 'GastroERP'
      },
      body: JSON.stringify({
        id: 'ord-mozo-403',
        ticketNumber: 9002,
        createdAt: new Date().toISOString(),
        total: 10,
        subtotal: 8.47,
        tax: 1.53,
        totalFoodCost: 3,
        paymentMethod: 'efectivo',
        orderType: 'salon',
        items: []
      })
    });
    assert.equal(mozoOrderRes.status, 403);
    console.log('9. Validador estricto, bloqueo con caja cerrada y 403 orden de mozo verificados.');

    // 9. Respaldo cifrado + auditoría legible por Admin
    const backupRes = await fetch(`${BASE_URL}/api/backup`, {
      method: 'POST',
      headers: { Cookie: adminCookie, 'X-Requested-With': 'GastroERP' }
    });
    assert.equal(backupRes.status, 200);
    const backupJson = (await backupRes.json()) as any;
    assert.equal(backupJson.includesVaultKey, true);
    const backupFile = path.join(dataDir, 'backups', backupJson.fileName);
    assert.notEqual(fs.readFileSync(backupFile).subarray(0, 16).toString('utf8'), 'SQLite format 3\0');

    const dekHex = unwrapVaultDek(masterPass1, 'master');
    const backupDb = new Database(backupFile, { readonly: true });
    try {
      backupDb.pragma("cipher='sqlcipher'");
      backupDb.pragma('legacy=4');
      backupDb.pragma(`key="x'${dekHex}'"`);
      const backupTables = backupDb.prepare('SELECT count(*) as c FROM sqlite_master').get() as { c: number };
      assert.ok(backupTables.c > 0);
    } finally {
      backupDb.close();
    }

    const auditRes = await fetch(`${BASE_URL}/api/security/audit-logs`, {
      headers: { Cookie: adminCookie }
    });
    assert.equal(auditRes.status, 200);
    const logs = (await auditRes.json()) as any[];
    assert.ok(logs.length >= 4);
    console.log('10. Backup cifrado y bitácora de auditoría verificados.');

    // 10. Revocación real de sesión (logout -> 401 con cookie mozo)
    const logoutRes = await fetch(`${BASE_URL}/api/auth/logout`, {
      method: 'POST',
      headers: { Cookie: mozoCookie, 'X-Requested-With': 'GastroERP' }
    });
    assert.equal(logoutRes.status, 200);
    const revokedCheck = await fetch(`${BASE_URL}/api/bootstrap`, {
      headers: { Cookie: mozoCookie }
    });
    assert.equal(revokedCheck.status, 401);
    console.log('11. Revocación de sesión HttpOnly verificada (401 post-logout).');

    // 11. Sellado de bóveda (lock -> 503), desbloqueo con Código de Emergencia y rotación de contraseña maestra
    const lockRes = await fetch(`${BASE_URL}/api/vault/lock`, {
      method: 'POST',
      headers: { Cookie: adminCookie, 'X-Requested-With': 'GastroERP' }
    });
    assert.equal(lockRes.status, 200);

    const postLockBoot = await fetch(`${BASE_URL}/api/bootstrap`, {
      headers: { Cookie: adminCookie }
    });
    assert.equal(postLockBoot.status, 503);

    const unlockRecovery = await fetch(`${BASE_URL}/api/vault/unlock`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'GastroERP' },
      body: JSON.stringify({ secret: setupJson.recoveryCode, mode: 'recovery' })
    });
    assert.equal(unlockRecovery.status, 200);

    // Loguear de nuevo (la sesión anterior fue revocada al sellar bóveda!)
    const postSealAdmin = await fetch(`${BASE_URL}/api/bootstrap`, { headers: { Cookie: adminCookie } });
    assert.equal(postSealAdmin.status, 401);

    const adminLogin2 = await fetch(`${BASE_URL}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'GastroERP' },
      body: JSON.stringify({ userId: adminUser.id, pin: '753159' })
    });
    assert.equal(adminLogin2.status, 200);
    const adminCookie2 = extractCookiePair(adminLogin2);

    const rotateRes = await fetch(`${BASE_URL}/api/vault/rotate-password`, {
      method: 'POST',
      headers: {
        Cookie: adminCookie2,
        'Content-Type': 'application/json',
        'X-Requested-With': 'GastroERP'
      },
      body: JSON.stringify({
        currentSecret: setupJson.recoveryCode,
        mode: 'recovery',
        newPassword: 'NuevaClaveRotada#2026!'
      })
    });
    assert.equal(rotateRes.status, 200);
    console.log('12. Sellado, revocación masiva, desbloqueo por código de emergencia y rotación verificados.');

    // 12. PIN compartido entre dos usuarios sin conflicto de identidad
    const createDupA = await fetch(`${BASE_URL}/api/auth/users`, {
      method: 'POST',
      headers: {
        Cookie: adminCookie2,
        'Content-Type': 'application/json',
        'X-Requested-With': 'GastroERP'
      },
      body: JSON.stringify({ id: 'usr-dup-a', name: 'Mozo Compartido A', role: 'mozo', pin: '4545', isActive: true })
    });
    assert.equal(createDupA.status, 200);

    const createDupB = await fetch(`${BASE_URL}/api/auth/users`, {
      method: 'POST',
      headers: {
        Cookie: adminCookie2,
        'Content-Type': 'application/json',
        'X-Requested-With': 'GastroERP'
      },
      body: JSON.stringify({ id: 'usr-dup-b', name: 'Barra Compartido B', role: 'barra', pin: '4545', isActive: true })
    });
    assert.equal(createDupB.status, 200);

    const dupALogin = await fetch(`${BASE_URL}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'GastroERP' },
      body: JSON.stringify({ userId: 'usr-dup-a', pin: '4545' })
    });
    assert.equal(dupALogin.status, 200);
    const dupAJson = (await dupALogin.json()) as { user: { id: string; role: string } };
    assert.equal(dupAJson.user.id, 'usr-dup-a');
    assert.equal(dupAJson.user.role, 'mozo');

    const dupBLogin = await fetch(`${BASE_URL}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'GastroERP' },
      body: JSON.stringify({ userId: 'usr-dup-b', pin: '4545' })
    });
    assert.equal(dupBLogin.status, 200);
    const dupBJson = (await dupBLogin.json()) as { user: { id: string; role: string } };
    assert.equal(dupBJson.user.id, 'usr-dup-b');
    assert.equal(dupBJson.user.role, 'barra');
    console.log('13. PIN compartido entre dos usuarios sin colisión verificado.');

    // 13. Fuerza bruta aislada por cuenta sobre PIN (5 fallos en usr-dup-a -> 429; usr-dup-b sigue activo -> 200)
    for (let i = 0; i < 4; i++) {
      const badLogin = await fetch(`${BASE_URL}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'GastroERP' },
        body: JSON.stringify({ userId: 'usr-dup-a', pin: '999999' })
      });
      assert.equal(badLogin.status, 401);
    }
    const fifthBad = await fetch(`${BASE_URL}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'GastroERP' },
      body: JSON.stringify({ userId: 'usr-dup-a', pin: '999999' })
    });
    assert.equal(fifthBad.status, 429);
    assert.ok(fifthBad.headers.get('retry-after'));

    const dupBAfterLockout = await fetch(`${BASE_URL}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'GastroERP' },
      body: JSON.stringify({ userId: 'usr-dup-b', pin: '4545' })
    });
    assert.equal(dupBAfterLockout.status, 200);
    const dupBCookie = extractCookiePair(dupBAfterLockout);
    console.log('14. Rate-limit anti fuerza bruta aislado por cuenta verificado (429 en A, 200 en B).');

    // 14. Revocación individual de sesión por JTI
    const sessListRes = await fetch(`${BASE_URL}/api/auth/sessions`, {
      headers: { Cookie: adminCookie2 }
    });
    assert.equal(sessListRes.status, 200);
    const sessList = (await sessListRes.json()) as Array<{ jti: string; userId: string }>;
    const dupBSess = sessList.find(s => s.userId === 'usr-dup-b');
    assert.ok(dupBSess?.jti, 'Debe existir sesión activa para usr-dup-b');

    const revokeSingleRes = await fetch(`${BASE_URL}/api/auth/sessions/${encodeURIComponent(dupBSess.jti)}/revoke`, {
      method: 'POST',
      headers: { Cookie: adminCookie2, 'X-Requested-With': 'GastroERP' }
    });
    assert.equal(revokeSingleRes.status, 200);

    const dupBAfterRevoke = await fetch(`${BASE_URL}/api/bootstrap`, {
      headers: { Cookie: dupBCookie }
    });
    assert.equal(dupBAfterRevoke.status, 401);
    console.log('15. Revocación individual de sesión por JTI verificada (401 inmediato).');

    console.log('\nSECURITY_AUDIT_SMOKE_ALL_PASSED');
  } finally {
    if (serverProc.pid) {
      try {
        serverProc.kill();
      } catch {
        // ignorar si ya terminó
      }
      if (process.platform === 'win32') {
        try {
          execSync(`taskkill /PID ${serverProc.pid} /T /F`, { stdio: 'ignore' });
        } catch {
          // ignorar si ya terminó
        }
      }
    }
  }
}

run()
  .then(() => {
    process.exit(0);
  })
  .catch(err => {
    console.error('[SMOKE_TEST_FAILED]', err);
    process.exit(1);
  });
