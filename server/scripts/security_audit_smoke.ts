import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { execSync, spawn } from 'node:child_process';
import Database from 'better-sqlite3-multiple-ciphers';
import {
  clearRuntimeSecretsKey,
  decryptSecret,
  encryptSecret,
  maskSecret,
  setRuntimeSecretsKeyFromDek,
  unwrapVaultDek
} from '../security/vaultService.js';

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
    const plainAttempt = new Database(dbFile, { readonly: true });
    try {
      plainAttempt.prepare('SELECT count(*) FROM sqlite_master').get();
    } catch {
      plainReadFailed = true;
    } finally {
      plainAttempt.close();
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
    let sampleProduct = bootJson?.menuConfig?.lines?.[0]?.categories?.[0]?.products?.[0];
    if (!sampleProduct?.id) {
      const seedMenuRes = await fetch(`${BASE_URL}/api/menu-config`, {
        method: 'POST',
        headers: { Cookie: adminCookie, 'Content-Type': 'application/json', 'X-Requested-With': 'GastroERP' },
        body: JSON.stringify({
          lines: [
            {
              id: 'line-smoke',
              name: 'Línea Smoke',
              categories: [
                {
                  id: 'cat-smoke',
                  name: 'Categoría Smoke',
                  products: [
                    {
                      id: 'prod-smoke-1',
                      sku: 'SMK-01',
                      name: 'Jugo Smoke Test',
                      price: 10,
                      isActive: true,
                      items: []
                    }
                  ]
                }
              ]
            }
          ]
        })
      });
      assert.equal(seedMenuRes.status, 200);
      sampleProduct = { id: 'prod-smoke-1' };
    }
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
    const dupBCookiePayloadRaw = decodeURIComponent(dupBCookie.split('=')[1] || '').split('.')[0] || '';
    const dupBCookieParsed = JSON.parse(Buffer.from(dupBCookiePayloadRaw, 'base64url').toString('utf8')) as {
      jti?: string;
    };
    const dupBSess = sessList.find(s => s.jti === dupBCookieParsed.jti) || sessList.find(s => s.userId === 'usr-dup-b');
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

    // 15. Casos borde de caja, órdenes mixtas, lotes negativos, merma y bitácora operativa
    const badOpeningShift = await fetch(`${BASE_URL}/api/cash-shifts`, {
      method: 'POST',
      headers: { Cookie: adminCookie2, 'Content-Type': 'application/json', 'X-Requested-With': 'GastroERP' },
      body: JSON.stringify({
        id: 'shift-bad-opening',
        openedAt: new Date().toISOString(),
        openedBy: 'Admin Smoke',
        openingCash: -25,
        movements: [],
        status: 'abierto'
      })
    });
    assert.equal(badOpeningShift.status, 400);

    for (const badAmount of [-10, 0]) {
      const badMovementShift = await fetch(`${BASE_URL}/api/cash-shifts`, {
        method: 'POST',
        headers: { Cookie: adminCookie2, 'Content-Type': 'application/json', 'X-Requested-With': 'GastroERP' },
        body: JSON.stringify({
          id: 'shift-bad-mov',
          openedAt: new Date().toISOString(),
          openedBy: 'Admin Smoke',
          openingCash: 100,
          movements: [{ id: 'mov-bad', type: 'egreso', amount: badAmount, reason: 'Compra hielo', createdAt: new Date().toISOString() }],
          status: 'abierto'
        })
      });
      assert.equal(badMovementShift.status, 400);
    }

    const badClosedShift = await fetch(`${BASE_URL}/api/cash-shifts`, {
      method: 'POST',
      headers: { Cookie: adminCookie2, 'Content-Type': 'application/json', 'X-Requested-With': 'GastroERP' },
      body: JSON.stringify({
        id: 'shift-bad-close',
        openedAt: new Date().toISOString(),
        closedAt: new Date().toISOString(),
        openedBy: 'Admin Smoke',
        openingCash: 100,
        countedCash: -5,
        movements: [],
        status: 'cerrado'
      })
    });
    assert.equal(badClosedShift.status, 400);

    const unbalancedMixtoOrder = await fetch(`${BASE_URL}/api/orders`, {
      method: 'POST',
      headers: { Cookie: adminCookie2, 'Content-Type': 'application/json', 'X-Requested-With': 'GastroERP' },
      body: JSON.stringify({
        id: 'ord-mixto-unbalanced',
        ticketNumber: 9101,
        createdAt: new Date().toISOString(),
        total: 20,
        subtotal: 16.95,
        tax: 3.05,
        totalFoodCost: 5,
        paymentMethod: 'mixto',
        paymentBreakdown: { efectivo: 10, yape_plin: 5, tarjeta: 0 },
        orderType: 'salon',
        items: []
      })
    });
    assert.equal(unbalancedMixtoOrder.status, 400);

    const negativeMixtoOrder = await fetch(`${BASE_URL}/api/orders`, {
      method: 'POST',
      headers: { Cookie: adminCookie2, 'Content-Type': 'application/json', 'X-Requested-With': 'GastroERP' },
      body: JSON.stringify({
        id: 'ord-mixto-negative',
        ticketNumber: 9102,
        createdAt: new Date().toISOString(),
        total: 10,
        subtotal: 8.47,
        tax: 1.53,
        totalFoodCost: 3,
        paymentMethod: 'mixto',
        paymentBreakdown: { efectivo: 15, yape_plin: -5, tarjeta: 0 },
        orderType: 'salon',
        items: []
      })
    });
    assert.equal(negativeMixtoOrder.status, 400);

    const badCostIngredient = await fetch(`${BASE_URL}/api/ingredients`, {
      method: 'POST',
      headers: { Cookie: adminCookie2, 'Content-Type': 'application/json', 'X-Requested-With': 'GastroERP' },
      body: JSON.stringify([
        {
          id: 'ing-bad-cost',
          code: 'INS-BAD1',
          name: 'Insumo Costo Negativo',
          itemType: 'insumo',
          unit: 'kg',
          stock: 1,
          minStock: 0,
          costPerUnit: -3,
          batches: []
        }
      ])
    });
    assert.equal(badCostIngredient.status, 400);

    const badBatchIngredient = await fetch(`${BASE_URL}/api/ingredients`, {
      method: 'POST',
      headers: { Cookie: adminCookie2, 'Content-Type': 'application/json', 'X-Requested-With': 'GastroERP' },
      body: JSON.stringify([
        {
          id: 'ing-bad-batch',
          code: 'INS-BAD2',
          name: 'Insumo Lote Negativo',
          itemType: 'insumo',
          unit: 'kg',
          stock: 1,
          minStock: 0,
          costPerUnit: 5,
          batches: [{ id: 'lot-1', date: new Date().toISOString(), initialQty: 1, remainingQty: -1, unitCost: 5 }]
        }
      ])
    });
    assert.equal(badBatchIngredient.status, 400);

    const badWasteRes = await fetch(`${BASE_URL}/api/wastes`, {
      method: 'POST',
      headers: { Cookie: adminCookie2, 'Content-Type': 'application/json', 'X-Requested-With': 'GastroERP' },
      body: JSON.stringify({
        id: 'waste-bad-qty',
        date: new Date().toISOString(),
        ingredientId: 'ing-smoke-1',
        ingredientName: 'Pulpa Smoke',
        quantity: 0,
        unit: 'kg',
        costLost: 0,
        reason: 'Deterioro',
        responsible: 'Admin Smoke'
      })
    });
    assert.equal(badWasteRes.status, 400);

    // Flujo operativo válido + verificación de trazabilidad en auditLogger
    const validWasteRes = await fetch(`${BASE_URL}/api/wastes`, {
      method: 'POST',
      headers: { Cookie: adminCookie2, 'Content-Type': 'application/json', 'X-Requested-With': 'GastroERP' },
      body: JSON.stringify({
        id: 'waste-smoke-ok',
        date: new Date().toISOString(),
        ingredientId: 'ing-smoke-1',
        ingredientName: 'Pulpa Smoke',
        quantity: 0.5,
        unit: 'kg',
        costLost: 4.5,
        reason: 'Merma de prueba',
        responsible: 'Admin Smoke'
      })
    });
    assert.equal(validWasteRes.status, 200);

    const validOrderRes = await fetch(`${BASE_URL}/api/orders`, {
      method: 'POST',
      headers: { Cookie: adminCookie2, 'Content-Type': 'application/json', 'X-Requested-With': 'GastroERP' },
      body: JSON.stringify({
        id: 'ord-smoke-ok',
        ticketNumber: 9200,
        createdAt: new Date().toISOString(),
        total: 10,
        subtotal: 8.47,
        tax: 1.53,
        totalFoodCost: 3,
        paymentMethod: 'efectivo',
        cashReceived: 20,
        cashChange: 10,
        orderType: 'salon',
        cashShiftId: 'shift-smoke-1',
        items: []
      })
    });
    assert.equal(validOrderRes.status, 200);

    const closeShiftRes = await fetch(`${BASE_URL}/api/cash-shifts`, {
      method: 'POST',
      headers: { Cookie: adminCookie2, 'Content-Type': 'application/json', 'X-Requested-With': 'GastroERP' },
      body: JSON.stringify({
        id: 'shift-smoke-1',
        openedAt: new Date().toISOString(),
        closedAt: new Date().toISOString(),
        openedBy: 'Admin Smoke',
        openingCash: 100,
        countedCash: 110,
        movements: [],
        status: 'cerrado'
      })
    });
    assert.equal(closeShiftRes.status, 200);
    const closeShiftJson = (await closeShiftRes.json()) as {
      autoBackup?: { fileName: string; sizeBytes: number } | null;
    };
    assert.ok(closeShiftJson.autoBackup?.fileName?.startsWith('auto_z_'), 'El cierre de Caja Z debe generar respaldo automático auto_z_*');
    const autoBackupFile = path.join(dataDir, 'backups', closeShiftJson.autoBackup!.fileName);
    assert.ok(fs.existsSync(autoBackupFile), 'El archivo de respaldo automático de Caja Z debe existir en disco');
    assert.notEqual(
      fs.readFileSync(autoBackupFile).subarray(0, 16).toString('utf8'),
      'SQLite format 3\0',
      'El respaldo automático de Caja Z debe estar cifrado con SQLCipher'
    );

    // Verificar blindaje MASTER_TECH: admin no puede crear/modificar cuentas técnicas; master_tech sí puede autenticarse
    const adminCreateMaster = await fetch(`${BASE_URL}/api/auth/users`, {
      method: 'POST',
      headers: { Cookie: adminCookie2, 'Content-Type': 'application/json', 'X-Requested-With': 'GastroERP' },
      body: JSON.stringify({ id: 'usr-hack-master', name: 'Intento Escalada', role: 'master_tech', pin: '112233', isActive: true })
    });
    assert.equal(adminCreateMaster.status, 403);

    const masterLoginRes = await fetch(`${BASE_URL}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'GastroERP' },
      body: JSON.stringify({ userId: 'usr-master-tech', pin: '999999' })
    });
    assert.equal(masterLoginRes.status, 200);
    const masterLoginJson = (await masterLoginRes.json()) as { user: { id: string; role: string } };
    assert.equal(masterLoginJson.user.role, 'master_tech');
    const masterCookie = extractCookiePair(masterLoginRes);

    // Verificar cifrado HKDF/AES-256-GCM de secretos fiscales en RAM
    setRuntimeSecretsKeyFromDek(dekHex);
    const sampleToken = 'apisunat_live_token_secret_89AF';
    const encryptedToken = encryptSecret(sampleToken);
    assert.ok(encryptedToken.startsWith('v1:') && !encryptedToken.includes(sampleToken));
    assert.equal(decryptSecret(encryptedToken), sampleToken);
    assert.equal(maskSecret(sampleToken), '••••89AF');
    clearRuntimeSecretsKey();
    assert.throws(() => decryptSecret(encryptedToken), /VAULT_LOCKED/);

    const fullAuditRes = await fetch(`${BASE_URL}/api/security/audit-logs?limit=100`, {
      headers: { Cookie: adminCookie2 }
    });
    assert.equal(fullAuditRes.status, 200);
    const fullLogs = (await fullAuditRes.json()) as Array<{
      event_type?: string;
      eventType?: string;
      actor_id?: string;
      actorId?: string;
    }>;
    const eventTypes = new Set(fullLogs.map(l => l.event_type || l.eventType));
    for (const requiredEvent of [
      'CASH_SHIFT_OPENED',
      'ORDER_CREATED',
      'WASTE_RECORDED',
      'CASH_SHIFT_CLOSED',
      'BACKUP_AUTO_CASH_CLOSE'
    ]) {
      assert.ok(eventTypes.has(requiredEvent), `Falta evento de auditoría esperado: ${requiredEvent}`);
    }
    const orderCreatedLog = fullLogs.find(l => (l.event_type || l.eventType) === 'ORDER_CREATED');
    assert.equal(orderCreatedLog?.actor_id || orderCreatedLog?.actorId, 'usr-admin');
    console.log('16. Casos borde, backup automático Caja Z, blindaje MASTER_TECH, cifrado HKDF y auditoría verificados.');

    // 16B. Fase 2 Fiscal: segregación admin vs master_tech (incluso en LAN abierta), enmascarado de token,
    // highwater, restauración exclusiva MASTER_TECH, cuarentena fiscal y resincronización
    const adminCompanyTry = await fetch(`${BASE_URL}/api/company-config`, {
      method: 'POST',
      headers: { Cookie: adminCookie2, 'Content-Type': 'application/json', 'X-Requested-With': 'GastroERP' },
      body: JSON.stringify({ ruc: '20111222333', businessName: 'Intento Admin' })
    });
    assert.equal(adminCompanyTry.status, 403);

    const adminCommercialUpdate = await fetch(`${BASE_URL}/api/company-config`, {
      method: 'POST',
      headers: { Cookie: adminCookie2, 'Content-Type': 'application/json', 'X-Requested-With': 'GastroERP' },
      body: JSON.stringify({ tradeName: 'Sabor & Fruta Comercial', phone: '999888777' })
    });
    assert.equal(adminCommercialUpdate.status, 200);

    const adminFiscalPut = await fetch(`${BASE_URL}/api/admin/fiscal/config`, {
      method: 'PUT',
      headers: { Cookie: adminCookie2, 'Content-Type': 'application/json', 'X-Requested-With': 'GastroERP' },
      body: JSON.stringify({ ruc: '20111222333', igvRate: 0.1 })
    });
    assert.equal(adminFiscalPut.status, 403);

    const adminSeriesPost = await fetch(`${BASE_URL}/api/admin/fiscal/series`, {
      method: 'POST',
      headers: { Cookie: adminCookie2, 'Content-Type': 'application/json', 'X-Requested-With': 'GastroERP' },
      body: JSON.stringify({ docType: '03', series: 'B002', currentCorrelative: 0 })
    });
    assert.equal(adminSeriesPost.status, 403);

    const adminRestoreTry = await fetch(`${BASE_URL}/api/admin/fiscal/restore-backup`, {
      method: 'POST',
      headers: { Cookie: adminCookie2, 'Content-Type': 'application/json', 'X-Requested-With': 'GastroERP' },
      body: JSON.stringify({ fileName: closeShiftJson.autoBackup!.fileName })
    });
    assert.equal(adminRestoreTry.status, 403);

    // Desactivar requireAuth (LAN abierta) y comprobar que MASTER_TECH sigue exigiendo autenticación y rol
    const disableAuthRes = await fetch(`${BASE_URL}/api/auth/config`, {
      method: 'POST',
      headers: { Cookie: adminCookie2, 'Content-Type': 'application/json', 'X-Requested-With': 'GastroERP' },
      body: JSON.stringify({ requireAuth: false })
    });
    assert.equal(disableAuthRes.status, 200);

    const anonFiscalPut = await fetch(`${BASE_URL}/api/admin/fiscal/config`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'GastroERP' },
      body: JSON.stringify({ ruc: '20111222333' })
    });
    assert.equal(anonFiscalPut.status, 401);

    const adminOpenLanPut = await fetch(`${BASE_URL}/api/admin/fiscal/config`, {
      method: 'PUT',
      headers: { Cookie: adminCookie2, 'Content-Type': 'application/json', 'X-Requested-With': 'GastroERP' },
      body: JSON.stringify({ ruc: '20111222333' })
    });
    assert.equal(adminOpenLanPut.status, 403);

    const reenableAuthRes = await fetch(`${BASE_URL}/api/auth/config`, {
      method: 'POST',
      headers: { Cookie: adminCookie2, 'Content-Type': 'application/json', 'X-Requested-With': 'GastroERP' },
      body: JSON.stringify({ requireAuth: true })
    });
    assert.equal(reenableAuthRes.status, 200);

    // master_tech guarda configuración fiscal con token APISUNAT cifrado y IGV 10%
    const masterFiscalPut = await fetch(`${BASE_URL}/api/admin/fiscal/config`, {
      method: 'PUT',
      headers: { Cookie: masterCookie, 'Content-Type': 'application/json', 'X-Requested-With': 'GastroERP' },
      body: JSON.stringify({
        ruc: '20601234567',
        razonSocial: 'Sabor y Fruta SAC',
        nombreComercial: 'Sabor & Fruta',
        direccionFiscal: 'Av. Universitaria 4520',
        ubigeo: '150106',
        igvRate: 0.1,
        billingMode: 'HYBRID',
        providerCode: 'APISUNAT',
        environment: 'SANDBOX',
        apiToken: 'token_apisunat_secret_7788'
      })
    });
    assert.equal(masterFiscalPut.status, 200);

    // Admin lee fiscal config solo lectura y token enmascarado (nunca el secreto real)
    const adminReadFiscal = await fetch(`${BASE_URL}/api/admin/fiscal/config`, {
      headers: { Cookie: adminCookie2 }
    });
    assert.equal(adminReadFiscal.status, 200);
    const adminFiscalRaw = await adminReadFiscal.text();
    assert.ok(!adminFiscalRaw.includes('token_apisunat_secret_7788'), 'El API token nunca debe viajar en claro al frontend');
    const adminFiscalJson = JSON.parse(adminFiscalRaw) as any;
    assert.equal(adminFiscalJson.canEditFiscal, false);
    assert.equal(adminFiscalJson.config.igvRate, 0.1);
    assert.equal(adminFiscalJson.config.billingMode, 'HYBRID');
    assert.equal(adminFiscalJson.config.hasToken, true);
    assert.equal(adminFiscalJson.config.maskedToken, '••••7788');

    // Adelantar serie B001 a 15 -> generar backup -> adelantar a 18 (simula emisiones post-backup) -> restaurar
    const bump15 = await fetch(`${BASE_URL}/api/admin/fiscal/series/ser-b001`, {
      method: 'PATCH',
      headers: { Cookie: masterCookie, 'Content-Type': 'application/json', 'X-Requested-With': 'GastroERP' },
      body: JSON.stringify({ currentCorrelative: 15 })
    });
    assert.equal(bump15.status, 200);

    const backupBeforeGap = await fetch(`${BASE_URL}/api/backup`, {
      method: 'POST',
      headers: { Cookie: adminCookie2, 'X-Requested-With': 'GastroERP' }
    });
    assert.equal(backupBeforeGap.status, 200);
    const backupGapJson = (await backupBeforeGap.json()) as { fileName: string };

    const bump18 = await fetch(`${BASE_URL}/api/admin/fiscal/series/ser-b001`, {
      method: 'PATCH',
      headers: { Cookie: masterCookie, 'Content-Type': 'application/json', 'X-Requested-With': 'GastroERP' },
      body: JSON.stringify({ currentCorrelative: 18 })
    });
    assert.equal(bump18.status, 200);

    // Restaurar backup antiguo: debe activar Cuarentena Fiscal y mostrar highwater 18 > backup 15
    const masterRestoreRes = await fetch(`${BASE_URL}/api/admin/fiscal/restore-backup`, {
      method: 'POST',
      headers: { Cookie: masterCookie, 'Content-Type': 'application/json', 'X-Requested-With': 'GastroERP' },
      body: JSON.stringify({ fileName: backupGapJson.fileName })
    });
    if (masterRestoreRes.status !== 200) {
      throw new Error(`restore-backup devolvió ${masterRestoreRes.status}: ${await masterRestoreRes.text()}`);
    }
    const restoreJson = (await masterRestoreRes.json()) as any;
    assert.equal(restoreJson.needsCorrelativeResync, true);
    assert.equal(restoreJson.highwater.B001, 18);

    // Sondear correlativos sugeridos
    const probeRes = await fetch(`${BASE_URL}/api/admin/fiscal/probe-correlatives`, {
      method: 'POST',
      headers: { Cookie: masterCookie, 'Content-Type': 'application/json', 'X-Requested-With': 'GastroERP' }
    });
    assert.equal(probeRes.status, 200);
    const probeJson = (await probeRes.json()) as {
      needsCorrelativeResync: boolean;
      probes: Array<{ series: string; backupCorrelative: number; highwaterCorrelative: number; suggestedCorrelative: number }>;
    };
    assert.equal(probeJson.needsCorrelativeResync, true);
    const b001Probe = probeJson.probes.find(p => p.series === 'B001');
    assert.equal(b001Probe?.backupCorrelative, 15);
    assert.equal(b001Probe?.highwaterCorrelative, 18);
    assert.ok((b001Probe?.suggestedCorrelative ?? 0) >= 18);

    // Confirmar correlativo menor al backup debe fallar (400)
    const badConfirmRes = await fetch(`${BASE_URL}/api/admin/fiscal/confirm-correlatives`, {
      method: 'POST',
      headers: { Cookie: masterCookie, 'Content-Type': 'application/json', 'X-Requested-With': 'GastroERP' },
      body: JSON.stringify({
        adjustments: [{ seriesId: 'ser-b001', confirmedCorrelative: 10 }],
        reason: 'Intento retroceso inválido'
      })
    });
    assert.equal(badConfirmRes.status, 400);

    // Confirmar correlativo 19 levanta cuarentena fiscal
    const okConfirmRes = await fetch(`${BASE_URL}/api/admin/fiscal/confirm-correlatives`, {
      method: 'POST',
      headers: { Cookie: masterCookie, 'Content-Type': 'application/json', 'X-Requested-With': 'GastroERP' },
      body: JSON.stringify({
        adjustments: [{ seriesId: 'ser-b001', confirmedCorrelative: 19 }],
        reason: 'Confirmado en panel APISUNAT tras restauración'
      })
    });
    assert.equal(okConfirmRes.status, 200);
    const okConfirmJson = (await okConfirmRes.json()) as any;
    assert.equal(okConfirmJson.config.needsCorrelativeResync, false);

    // Verificar auditoría de eventos fiscales + restauración
    const fiscalAuditRes = await fetch(`${BASE_URL}/api/security/audit-logs?limit=50`, {
      headers: { Cookie: masterCookie }
    });
    assert.equal(fiscalAuditRes.status, 200);
    const fiscalLogs = (await fiscalAuditRes.json()) as Array<{ event_type?: string; eventType?: string }>;
    const fiscalEventSet = new Set(fiscalLogs.map(l => l.event_type || l.eventType));
    for (const ev of ['FISCAL_CONFIG_UPDATED', 'FISCAL_SERIES_UPDATED', 'BACKUP_RESTORED', 'FISCAL_CORRELATIVE_RESYNCED']) {
      assert.ok(fiscalEventSet.has(ev), `Falta evento fiscal esperado en auditoría: ${ev}`);
    }
    console.log('17. Fase 2 Fiscal verificada: RBAC MASTER_TECH, token enmascarado, highwater, restore con cuarentena y resync.');

    // 17B. Fase 3 Billing: series en 0 editables/borrables, emisión T001, conversión HYBRID, bloqueo doble facturación y void-and-reissue con PIN
    const createSerTmp = await fetch(`${BASE_URL}/api/admin/fiscal/series`, {
      method: 'POST',
      headers: { Cookie: masterCookie, 'Content-Type': 'application/json', 'X-Requested-With': 'GastroERP' },
      body: JSON.stringify({ docType: '03', series: 'B009', currentCorrelative: 0, active: false })
    });
    assert.equal(createSerTmp.status, 200);
    const createdSerJson = (await createSerTmp.json()) as { series: { id: string } };

    // Renombrar serie B009 -> B010 (válido porque está en 0)
    const renameSerRes = await fetch(`${BASE_URL}/api/admin/fiscal/series/${createdSerJson.series.id}`, {
      method: 'PATCH',
      headers: { Cookie: masterCookie, 'Content-Type': 'application/json', 'X-Requested-With': 'GastroERP' },
      body: JSON.stringify({ series: 'B010' })
    });
    assert.equal(renameSerRes.status, 200);

    // Eliminar serie B010 en 0
    const deleteSerRes = await fetch(`${BASE_URL}/api/admin/fiscal/series/${createdSerJson.series.id}`, {
      method: 'DELETE',
      headers: { Cookie: masterCookie, 'X-Requested-With': 'GastroERP' }
    });
    assert.equal(deleteSerRes.status, 200);

    // Intentar renombrar B001 (ya tiene correlativo 19) -> debe fallar 400
    const renameUsedRes = await fetch(`${BASE_URL}/api/admin/fiscal/series/ser-b001`, {
      method: 'PATCH',
      headers: { Cookie: masterCookie, 'Content-Type': 'application/json', 'X-Requested-With': 'GastroERP' },
      body: JSON.stringify({ series: 'B099' })
    });
    assert.equal(renameUsedRes.status, 400);

    // Configurar apiUrl local cerrada para que APISUNAT pase rápido a cola PENDING_SEND sin esperar internet
    const setLocalProviderUrl = await fetch(`${BASE_URL}/api/admin/fiscal/config`, {
      method: 'PUT',
      headers: { Cookie: masterCookie, 'Content-Type': 'application/json', 'X-Requested-With': 'GastroERP' },
      body: JSON.stringify({ apiUrl: 'http://127.0.0.1:59999' })
    });
    assert.equal(setLocalProviderUrl.status, 200);

    // Emitir Nota de Venta T001 sobre ord-smoke-ok
    const emitTicketRes = await fetch(`${BASE_URL}/api/billing/emit`, {
      method: 'POST',
      headers: { Cookie: adminCookie2, 'Content-Type': 'application/json', 'X-Requested-With': 'GastroERP' },
      body: JSON.stringify({ saleId: 'ord-smoke-ok', docType: '00' })
    });
    assert.equal(emitTicketRes.status, 200);
    const emitTicketJson = (await emitTicketRes.json()) as { document: { id: string; fullNumber: string; status: string } };
    assert.equal(emitTicketJson.document.fullNumber, 'T001-000001');
    assert.equal(emitTicketJson.document.status, 'LOCAL_ONLY');

    // Emitir segundo comprobante directo sobre la misma ord-smoke-ok -> 409 SALE_ALREADY_BILLED
    const doubleEmitRes = await fetch(`${BASE_URL}/api/billing/emit`, {
      method: 'POST',
      headers: { Cookie: adminCookie2, 'Content-Type': 'application/json', 'X-Requested-With': 'GastroERP' },
      body: JSON.stringify({ saleId: 'ord-smoke-ok', docType: '03' })
    });
    assert.equal(doubleEmitRes.status, 409);

    // Convertir T001-000001 a Boleta B001 en modo HYBRID
    const convertRes = await fetch(`${BASE_URL}/api/billing/documents/${emitTicketJson.document.id}/convert`, {
      method: 'POST',
      headers: { Cookie: adminCookie2, 'Content-Type': 'application/json', 'X-Requested-With': 'GastroERP' },
      body: JSON.stringify({
        targetDocType: '03',
        customer: { docType: '1', docNumber: '12345678', name: 'Juan Pérez' }
      })
    });
    assert.equal(convertRes.status, 200);
    const convertJson = (await convertRes.json()) as {
      document: { id: string; fullNumber: string; status: string; igvRate: number };
    };
    assert.equal(convertJson.document.fullNumber, 'B001-000020');
    assert.equal(convertJson.document.igvRate, 0.1);
    assert.equal(convertJson.document.status, 'PENDING_SEND');

    // Doble conversión del mismo T001 debe fallar (409)
    const doubleConvertRes = await fetch(`${BASE_URL}/api/billing/documents/${emitTicketJson.document.id}/convert`, {
      method: 'POST',
      headers: { Cookie: adminCookie2, 'Content-Type': 'application/json', 'X-Requested-With': 'GastroERP' },
      body: JSON.stringify({ targetDocType: '03' })
    });
    assert.equal(doubleConvertRes.status, 409);

    // Anular y Reemitir B001-000020 -> Factura F001-000001: PIN de mozo/inválido -> 403; PIN admin ('753159') -> 200
    const badVoidPin = await fetch(`${BASE_URL}/api/billing/documents/${convertJson.document.id}/void-and-reissue`, {
      method: 'POST',
      headers: { Cookie: adminCookie2, 'Content-Type': 'application/json', 'X-Requested-With': 'GastroERP' },
      body: JSON.stringify({
        approverPin: '4545',
        reasonCode: '01',
        reasonDescription: 'Cliente pidió Factura',
        reissueTarget: {
          docType: '01',
          customer: { docType: '6', docNumber: '20100100100', name: 'Empresa Cliente SAC', address: 'Av. Lima 100' }
        }
      })
    });
    assert.equal(badVoidPin.status, 403);

    const okVoidReissue = await fetch(`${BASE_URL}/api/billing/documents/${convertJson.document.id}/void-and-reissue`, {
      method: 'POST',
      headers: { Cookie: adminCookie2, 'Content-Type': 'application/json', 'X-Requested-With': 'GastroERP' },
      body: JSON.stringify({
        approverPin: '753159',
        reasonCode: '01',
        reasonDescription: 'Cambio de Boleta a Factura',
        reissueTarget: {
          docType: '01',
          customer: { docType: '6', docNumber: '20100100100', name: 'Empresa Cliente SAC', address: 'Av. Lima 100' }
        }
      })
    });
    assert.equal(okVoidReissue.status, 200);
    const voidReissueJson = (await okVoidReissue.json()) as {
      voidedDocument: { status: string };
      creditNote: { docType: string; fullNumber: string };
      reissuedDocument: { docType: string; fullNumber: string };
    };
    assert.equal(voidReissueJson.voidedDocument.status, 'VOIDED_NC');
    assert.equal(voidReissueJson.creditNote.docType, '07');
    assert.equal(voidReissueJson.creditNote.fullNumber, 'BC01-000001');
    assert.equal(voidReissueJson.reissuedDocument.docType, '01');
    assert.equal(voidReissueJson.reissuedDocument.fullNumber, 'F001-000001');
    console.log('18. Fase 3 Billing verificada: series en 0 editables, T001->B001, anti-doble facturación y Anular+Reemitir con PIN.');

    // 16. Fuerza bruta al desbloqueo de bóveda (3 fallos -> 429 + lockedOutSeconds > 0)
    const lockForBrute = await fetch(`${BASE_URL}/api/vault/lock`, {
      method: 'POST',
      headers: { Cookie: adminCookie2, 'X-Requested-With': 'GastroERP' }
    });
    assert.equal(lockForBrute.status, 200);

    for (let i = 0; i < 2; i++) {
      const badVaultTry = await fetch(`${BASE_URL}/api/vault/unlock`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'GastroERP' },
        body: JSON.stringify({ secret: 'ClaveIncorrectaSmoke#999', mode: 'master' })
      });
      assert.equal(badVaultTry.status, 401);
    }

    const thirdVaultTry = await fetch(`${BASE_URL}/api/vault/unlock`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'GastroERP' },
      body: JSON.stringify({ secret: 'ClaveIncorrectaSmoke#999', mode: 'master' })
    });
    assert.equal(thirdVaultTry.status, 429);

    const lockedVaultStatus = await fetch(`${BASE_URL}/api/vault/status`);
    assert.equal(lockedVaultStatus.status, 200);
    const lockedVaultJson = (await lockedVaultStatus.json()) as { lockedOutSeconds?: number };
    assert.ok((lockedVaultJson.lockedOutSeconds ?? 0) > 0, 'Debe reportar lockedOutSeconds > 0 tras bloqueo de bóveda');
    console.log('17. Bloqueo por fuerza bruta sobre bóveda verificado (401 -> 401 -> 429 y lockedOutSeconds > 0).');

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
