# Guía de Seguridad Integral: SQLCipher + Bóveda en Memoria y Endurecimiento OWASP ASVS

> **Estado:** Documento de diseño e instrucciones para ejecución futura controlada (sin cambios aplicados todavía en el código).  
> **Alcance (dos pilares integrados, 100% local y sin servicios de terceros):**  
> 1. **Secciones 1–7 — Cifrado en reposo y Bóveda en Memoria (*Envelope Encryption*):** cifrar `data/erp_database.sqlite` y sus respaldos usando **SQLCipher (`better-sqlite3-multiple-ciphers`)**, manteniendo la clave de descifrado **únicamente en memoria RAM** durante la jornada laboral y sin almacenar secretos en `.env`.  
> 2. **Sección 8 — Endurecimiento de Aplicación (estándar OWASP ASVS / Defensa en Profundidad):** blindar autenticación, sesiones revocables con cookies `HttpOnly`, validación estricta de payloads y WebSockets, cabeceras HTTP/CSP/CSRF, bitácora de auditoría inmutable y batería local de pruebas de seguridad.

---

## 1. Resumen y objetivo arquitectónico

### Estado actual
- `server/db/database.ts` abre `data/erp_database.sqlite` inmediatamente al importar el módulo (`export const db = new Database(dbPath)`) usando `better-sqlite3` sin cifrado.
- Cualquier archivo `.sqlite` o respaldo en `data/backups/` puede leerse directamente con un visor SQLite estándar si alguien copia el disco o el backup.

### Arquitectura objetivo (Bóveda en Memoria)
- El servidor arranca en estado **`SELLADO`**: **no abre la base de datos** ni responde endpoints operativos.
- Todas las rutas `/api/*` (excepto `/api/vault/*`) responden `503 Service Unavailable` con `{ code: 'VAULT_LOCKED' }`.
- Al iniciar el turno, el dueño desbloquea la bóveda ingresando su **contraseña maestra** (por defecto únicamente desde `localhost` en la PC servidor).
- La contraseña maestra descifra la clave real de la base de datos (**DEK**, *Data Encryption Key*) únicamente en **RAM**, abre SQLCipher y habilita el sistema (POS, KDS, Mesas, PINs de empleados).
- Al cerrar jornada o apagar el servidor, se ejecuta `closeDatabase()` y la clave en RAM se descarta: la base de datos vuelve a quedar ilegible en disco.

```text
+-------------------------------------------------------------------+
| 1. ARRANQUE DEL SERVIDOR (Estado: SELLADO)                        |
|    - db = null                                                    |
|    - /api/* -> 503 VAULT_LOCKED                                   |
|    - Frontend muestra VaultUnlockScreen                           |
+---------------------------------+---------------------------------+
                                  |
                                  | POST /api/vault/unlock (localhost)
                                  | (Contraseña Maestra o Código Recup.)
                                  v
+-------------------------------------------------------------------+
| 2. DESBLOQUEO EN RAM (Envelope Encryption)                        |
|    - scryptSync(password, salt) -> KEK                            |
|    - AES-256-GCM descifra DEK desde data/vault.key.json           |
|    - better-sqlite3-multiple-ciphers abre DB con key="x'<DEK>'"   |
|    - Se descarta contraseña y KEK; solo la conexión activa queda  |
|    - Socket.io emite "vault:unlocked"                             |
+---------------------------------+---------------------------------+
                                  |
                                  v
+-------------------------------------------------------------------+
| 3. OPERACIÓN NORMAL DEL LOCAL                                     |
|    - Pasa a PinLockScreen (PIN de cajeros/barra/mozo)             |
|    - POS, KDS, Inventario y Kardex operan normal                  |
|    - POST /api/backup usa db.backup() -> backups salen CIFRADOS   |
+---------------------------------+---------------------------------+
                                  |
                                  | POST /api/vault/lock (admin)
                                  | o apagado SIGINT / SIGTERM
                                  v
+-------------------------------------------------------------------+
| 4. CIERRE DE JORNADA (Estado: SELLADO)                            |
|    - PRAGMA wal_checkpoint(TRUNCATE) + db.close()                 |
|    - db = null (DEK eliminada de la referencia activa)            |
+-------------------------------------------------------------------+
```

### Qué protege exactamente y límites reales

| Escenario | ¿Protegido? | Notas |
| --- | --- | --- |
| Robo físico de la PC apagada | **Sí** | Sin la contraseña maestra en RAM, `erp_database.sqlite` es ruido AES-256. |
| Copia o filtración de `.sqlite` o `data/backups/*.sqlite` | **Sí** | Tanto la BD principal como los backups quedan cifrados por página. |
| Acceso de cajeros con PIN operativo a leer la BD cruda | **Sí** | Los PINs de turno no descifran SQLCipher; solo abren sesión dentro de la app. |
| Corte de luz / reinicio repentino | **Aviso** | El sistema arrancará sellado y pedirá la contraseña maestra de nuevo. Se recomienda un **UPS**. |
| Atacante con acceso `admin` en Windows **mientras el servidor está encendido** | **Parcial** | Mientras la BD está abierta, los datos y buffers residen en la RAM del proceso Node. |
| Desbloqueo desde celular/tablet por Wi-Fi HTTP sin cifrar | **Mitigado** | Por seguridad, `/api/vault/unlock` debe restringirse a `127.0.0.1` / `::1` mientras no exista HTTPS. |

---

## 2. Diseño criptográfico (*Envelope Encryption*)

En lugar de derivar directamente la clave de SQLCipher desde tu contraseña maestra, se utiliza un esquema de **doble capa (sobre criptográfico)** almacenado en `data/vault.key.json` (archivo **no secreto**; sí debe respaldarse junto a los backups).

### Estructura de `data/vault.key.json`

```json
{
  "version": 1,
  "cipher": "aes-256-gcm",
  "kdf": {
    "algorithm": "scrypt",
    "N": 16384,
    "r": 8,
    "p": 1,
    "keyLen": 32
  },
  "masterSlot": {
    "saltHex": "...",
    "ivHex": "...",
    "authTagHex": "...",
    "encryptedDekHex": "..."
  },
  "recoverySlot": {
    "saltHex": "...",
    "ivHex": "...",
    "authTagHex": "...",
    "encryptedDekHex": "..."
  },
  "createdAt": "2026-12-07T00:00:00.000Z",
  "updatedAt": "2026-12-07T00:00:00.000Z"
}
```

### Cómo funciona
1. **DEK (*Data Encryption Key*):** clave aleatoria de 32 bytes (`crypto.randomBytes(32).toString('hex')` = 64 caracteres hex) que cifra la base de datos SQLCipher.
2. **`masterSlot`:** cifra la DEK con `AES-256-GCM` usando la **KEK** (*Key Encryption Key*) derivada con `crypto.scryptSync(masterPassword, salt, 32, { N: 16384, r: 8, p: 1 })`.
3. **`recoverySlot`:** cifra **la misma DEK** con un **Código de Recuperación** aleatorio de alta entropía (por ejemplo, 24 caracteres alfanuméricos agrupados como `XXXX-XXXX-XXXX-XXXX-XXXX-XXXX` generados con `crypto.randomBytes`). El dueño debe imprimirlo o guardarlo fuera del local.

### Ventajas de usar *Envelope Encryption*
- **Rotación instantánea de contraseña maestra:** cambiar la contraseña solo re-envuelve `masterSlot` con la misma DEK. No hay que ejecutar `PRAGMA rekey` sobre toda la BD ni se invalidan backups anteriores.
- **Recuperación ante olvido:** si el dueño olvida su contraseña maestra, puede desbloquear con el `recoveryCode` de emergencia sin perder ventas ni inventario.
- **Mejora opcional sobre sesiones PIN (`server/auth/authService.ts`):** actualmente `authService.ts` persiste un secreto HMAC en `data/.auth_secret` y emite tokens *stateless* guardados en `sessionStorage`. Opcionalmente, al mantener el secreto HMAC solo en RAM (regenerado en cada desbloqueo de bóveda) o al implementar la tabla `auth_sessions` con cookies `HttpOnly` descrita en la **Sección 8.3 (Capa 2)**, todos los tokens de sesión de cajeros caducan y se revocan automáticamente al cerrar o sellar la jornada.

---

## 3. Prerrequisitos y verificación previa (Windows / Node)

Antes de ejecutar cualquier paso de implementación:

1. **Detener el backend y Vite**
   - En Windows, SQLite mantiene bloqueos exclusivos sobre `data/erp_database.sqlite`, `-wal` y `-shm` mientras el proceso Node está activo.
   - Detén completamente `npm run server` (y verifica que no quede ningún proceso `tsx` / `node` colgando).

2. **Hacer respaldo manual externo**
   - Copia manualmente la carpeta `data/` completa (incluyendo `erp_database.sqlite`, y si existen, `erp_database.sqlite-wal` y `erp_database.sqlite-shm`) a una ubicación segura fuera del repositorio (ej. escritorio o USB).

3. **Cambiar el paquete del driver SQLite**
   ```bash
   npm uninstall better-sqlite3
   npm install better-sqlite3-multiple-ciphers
   ```

4. **Consideraciones de Windows y Node 24**
   - `better-sqlite3-multiple-ciphers` provee binarios precompilados (`prebuilds`) para Windows `x64`/`arm64`.
   - Si tu versión exacta de Node (el proyecto declara `@types/node` `^24.19.2`) aún no tuviera prebuild publicado en el momento de instalar, `npm install` intentará compilar el addon nativo C++ vía `node-gyp`, lo que requiere **Python** y **Microsoft Visual Studio C++ Build Tools** instalados en Windows.
   - **Tipado TypeScript:** conserva `@types/better-sqlite3` o añade un archivo `server/types/better-sqlite3-multiple-ciphers.d.ts` re-exportando el tipo `Database` de `@types/better-sqlite3` para que `tsc -b` / TypeScript reconozca el paquete sin errores.

---

## 4. Plan de cambios archivo por archivo

### 4.1. Nuevo módulo: `server/security/vaultService.ts`

Responsable exclusivo de crear, leer, validar y rotar `data/vault.key.json` usando únicamente `node:crypto` y `node:fs` (sin dependencias externas).

**Funciones a implementar:**
- `isVaultInitialized(): boolean` → comprueba existencia y estructura válida de `data/vault.key.json`.
- `createVaultEnvelope(masterPassword: string): { dekHex: string; recoveryCode: string }`
  - Valida longitud mínima de `masterPassword` (ej. ≥ 10 caracteres).
  - Genera `dek = crypto.randomBytes(32)` y `recoveryCode` legible con `crypto.randomBytes`.
  - Cifra la DEK en `masterSlot` y `recoverySlot` con `scryptSync` + `aes-256-gcm` (IV aleatorio de 12 bytes por slot, `authTag` de 16 bytes).
  - Escribe `data/vault.key.json` de forma atómica (`writeFileSync` a `.tmp` + `renameSync`).
  - Devuelve `{ dekHex, recoveryCode }` en RAM; **no almacena ni la contraseña ni el código de recuperación en texto claro**.
- `unwrapVaultDek(secret: string, mode: 'master' | 'recovery'): string`
  - Verifica límite de intentos fallidos (*rate limiting* en memoria: ej. tras 3 errores consecutivos, bloqueo progresivo de 30s / 60s / 300s; consulta `getLockoutRemainingSeconds()`).
  - Selecciona `masterSlot` o `recoverySlot`, deriva KEK y descifra con `createDecipheriv('aes-256-gcm', ...)`.
  - Si el `authTag` no coincide, incrementa contador de fallos y lanza error controlado (`Contraseña o código incorrecto`).
- `rotateMasterPassword(currentMasterPassword: string, newMasterPassword: string): void`
  - Descifra la DEK usando `currentMasterPassword`.
  - Re-genera `saltHex`, `ivHex`, `authTagHex` y `encryptedDekHex` únicamente para `masterSlot` con `newMasterPassword`.
  - Escribe el nuevo `data/vault.key.json` de forma atómica preservando `recoverySlot`.

---

### 4.2. `server/db/database.ts`

Actualmente la línea 11 exporta la conexión abierta de inmediato:
```ts
export const db = new Database(dbPath);
```
Esto impide arrancar el servidor antes de tener la clave. Hay que cambiarlo a inicialización bajo demanda:

1. **Reemplazar la conexión global estática por estado controlado:**
   ```ts
   import Database from 'better-sqlite3-multiple-ciphers';

   let activeDb: Database.Database | null = null;

   export function isDatabaseUnlocked(): boolean {
     return activeDb !== null;
   }

   export function getDb(): Database.Database {
     if (!activeDb) {
       throw new Error('VAULT_LOCKED: La bóveda de base de datos está sellada.');
     }
     return activeDb;
   }
   ```

2. **Implementar `openEncryptedDatabase(dekHex: string): void` con el orden estricto de `PRAGMA`:**
   ```ts
   export function openEncryptedDatabase(dekHex: string): void {
     if (activeDb) return;
     if (!/^[0-9a-fA-F]{64}$/.test(dekHex)) {
       throw new Error('DEK inválida.');
     }

     const instance = new Database(dbPath);
     try {
       // 1) SIEMPRE declarar cipher y key ANTES de WAL o cualquier consulta
       instance.pragma("cipher='sqlcipher'");
       instance.pragma('legacy=4');
       instance.pragma(`key="x'${dekHex}'"`);

       // 2) Validación rápida: si la clave no corresponde o el archivo está dañado, falla aquí
       instance.prepare('SELECT count(*) AS total FROM sqlite_master').get();

       // 3) Recién ahora habilitar WAL y claves foráneas
       instance.pragma('journal_mode = WAL');
       instance.pragma('foreign_keys = ON');

       activeDb = instance;

       // 4) Crear tablas faltantes y sembrar datos iniciales si la BD es nueva
       initDatabase();
     } catch (err) {
       try {
         instance.close();
       } catch {
         // ignorar error al cerrar instancia fallida
       }
       activeDb = null;
       throw err;
     }
   }
   ```

3. **Implementar `closeDatabase(): void` para sellar la bóveda:**
   ```ts
   export function closeDatabase(): void {
     if (!activeDb) return;
     try {
       activeDb.pragma('wal_checkpoint(TRUNCATE)');
     } catch {
       // continuar con el cierre incluso si el checkpoint falla
     }
     activeDb.close();
     activeDb = null;
   }
   ```

4. **Actualizar `initDatabase()`** dentro de `server/db/database.ts` para usar `const db = getDb();` en su interior.

> **Nota de diseño (`getDb()` vs `Proxy`):** es preferible reemplazar `db` por `getDb()` en los módulos consumidores (`api.ts`, `seed.ts`, `index.ts`) antes que envolver `db` en un `Proxy`, porque `getDb()` mantiene tipado estricto en TypeScript y evita errores sutiles con métodos nativos vinculados (`bind`) de C++ en `better-sqlite3`.

---

### 4.3. `server/index.ts`

1. **Eliminar el arranque temprano de BD (líneas 43-44 actuales):**
   - Quitar `initDatabase()` y `seedDatabaseIfEmpty()` del nivel superior del archivo.
   - Llamar a `seedDatabaseIfEmpty()` inmediatamente después de `openEncryptedDatabase(dekHex)` durante el flujo de `/api/vault/setup` o `/api/vault/unlock`.

2. **Helper de restricción a `localhost`:**
   ```ts
   function isLocalhostRequest(req: express.Request): boolean {
     if (process.env.ALLOW_REMOTE_VAULT_UNLOCK === 'true') return true;
     const ip = req.ip || req.socket.remoteAddress || '';
     return ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1';
   }
   ```
   > **Por qué:** mientras el ERP corra sobre HTTP plano en la LAN, enviar la contraseña maestra desde otra tablet/celular la expondría en red local. Exigir `localhost` fuerza a que el dueño desbloquee desde la PC principal (o habilite HTTPS antes de activar `ALLOW_REMOTE_VAULT_UNLOCK=true`).

3. **Middleware de bóveda antes de `/api`:**
   - Exponer rutas públicas de estado/desbloqueo bajo `/api/vault/*`:
     - `GET /api/vault/status` → `{ initialized: isVaultInitialized(), unlocked: isDatabaseUnlocked(), lockedOutSeconds: getLockoutRemainingSeconds() }`
     - `POST /api/vault/setup` (solo `localhost` y solo si `!isVaultInitialized()`) → crea `vault.key.json`, cifra la BD nueva (o aborta si detecta una BD preexistente sin migrar), abre `openEncryptedDatabase(dekHex)`, siembra si está vacía, emite `io.emit('vault:unlocked')` y devuelve `{ success: true, recoveryCode }` **una única vez**.
     - `POST /api/vault/unlock` (solo `localhost`) → recibe `{ secret, mode: 'master' | 'recovery' }`, llama `unwrapVaultDek()`, abre `openEncryptedDatabase(dekHex)`, ejecuta `seedDatabaseIfEmpty()`, emite `io.emit('vault:unlocked')` y responde `{ success: true }`.
     - `POST /api/vault/lock` (requiere bóveda abierta; si `require_auth` está activo en `security_config`, valida token Bearer con rol `admin`) → ejecuta `closeDatabase()`, emite `io.emit('vault:locked')`.
     - `POST /api/vault/rotate-password` (solo `localhost`, bóveda abierta y rol `admin` si `require_auth` está activo) → llama `rotateMasterPassword(currentPassword, newPassword)`.
   - Montar un middleware justo antes de `app.use('/api', createApiRouter(io))`:
     ```ts
     app.use('/api', (req, res, next) => {
       if (req.path.startsWith('/vault/')) return next();
       if (!isDatabaseUnlocked()) {
         return res.status(503).json({
           error: 'La bóveda del sistema está sellada. Desbloquéala desde la PC principal.',
           code: 'VAULT_LOCKED'
         });
       }
       return next();
     });
     ```

4. **Ajuste en el middleware `io.use(...)` de Socket.io (líneas 47-65 actuales):**
   - Actualmente `io.use` consulta `db.prepare('SELECT require_auth FROM security_config...')` apenas un cliente intenta conectarse.
   - Si `!isDatabaseUnlocked()`, evitar consultar SQLite: permitir el socket en modo solo-escucha (para que tablets/cajeros reciban automáticamente el evento `vault:unlocked` y recarguen) o rechazar eventos entrantes hasta que la bóveda esté abierta.

5. **Cierre limpio al apagar el servidor:**
   ```ts
   for (const signal of ['SIGINT', 'SIGTERM'] as const) {
     process.on(signal, () => {
       closeDatabase();
       process.exit(0);
     });
   }
   ```

---

### 4.4. `server/routes/api.ts`, `server/db/seed.ts` y `server/db/seed_linked_subrecipes.ts`

- Reemplazar `import { db, dbPath } from '../db/database.js'` por `import { getDb, dbPath } from '../db/database.js'`.
- Dentro de las rutas/funciones (`isAuthRequired()`, handlers de `router`, `seedDatabaseIfEmpty()`, etc.), usar `const db = getDb();` en el scope de ejecución (nunca al nivel superior del módulo).
- **Respaldos (`POST /api/backup` en `server/routes/api.ts`):**
  - El código actual usa `await db.backup(targetPath)`. Con `better-sqlite3-multiple-ciphers`, `.backup()` copia páginas cifradas crudas, por lo que **cada `erp_backup_YYYYMMDD_HHMMSS.sqlite` quedará automáticamente cifrado con la misma DEK**.
  - **Detalle crítico:** junto con los archivos `.sqlite` en `data/backups/`, se debe respaldar también una copia de `data/vault.key.json` (por ejemplo copiando `vault.key.json` en `data/backups/` o incluyéndolo en la guía de respaldo externo), porque sin `vault.key.json` (o la DEK cruda) la contraseña maestra por sí sola no puede derivar la clave del archivo `.sqlite`.

---

### 4.5. Frontend (`src/services/apiService.ts`, `src/context/AppContext.tsx`, `src/App.tsx`, `src/components/`)

1. **`src/services/apiService.ts`:**
   - En `apiFetch`, si `res.status === 503` y el JSON trae `code === 'VAULT_LOCKED'`, disparar un evento global `window.dispatchEvent(new CustomEvent('gastro:vault-locked'))` (análogo al evento `gastro:unauthorized` existente en la línea 72).
   - Agregar funciones HTTP: `fetchVaultStatus()`, `setupVaultApi(masterPassword)`, `unlockVaultApi(secret, mode)`, `lockVaultApi()`, `rotateVaultPasswordApi(currentPassword, newPassword)`.

2. **`src/context/AppContext.tsx`:**
   - Nuevo estado de bóveda:
     - `vaultChecking: boolean`
     - `vaultInitialized: boolean`
     - `vaultUnlocked: boolean`
   - En la secuencia de arranque (`useEffect` inicial):
     1. Consultar primero `GET /api/vault/status`.
     2. Solo si `vaultUnlocked === true`, continuar con `GET /api/auth/status` y `GET /api/bootstrap`.
     3. Escuchar `gastro:vault-locked`, `socket.on('vault:unlocked')` y `socket.on('vault:locked')` para sincronizar automáticamente todas las pantallas en red local.

3. **Nuevo componente `src/components/VaultUnlockScreen.tsx`:**
   - Modo **Configuración inicial** (`!vaultInitialized`):
     - Formulario para definir Contraseña Maestra (mínimo 10 caracteres) + confirmación.
     - Al enviar `POST /api/vault/setup`, muestra en pantalla el **Código de Recuperación** generado con un botón para copiar/imprimir y un checkbox obligatorio *"Confirmo que guardé el código de recuperación fuera de este equipo"* antes de continuar al ERP.
   - Modo **Desbloqueo diario** (`vaultInitialized && !vaultUnlocked`):
     - Si el usuario accede desde otra IP de la LAN, mostrar mensaje claro indicando que el desbloqueo debe realizarse desde la PC principal (`localhost`).
     - Campo de contraseña maestra (con botón para alternar a *"Usar código de recuperación"* si fuera necesario) y contador regresivo si hay bloqueo temporal por intentos fallidos.

4. **`src/App.tsx`:**
   - Renderizar `VaultUnlockScreen` **antes** que `PinLockScreen`:
     - Si `!vaultChecking && !vaultUnlocked` → mostrar `<VaultUnlockScreen />`.
     - Luego, el flujo existente de `<PinLockScreen />` y carga de módulos.

5. **`src/components/SettingsModule.tsx` (pestaña `Seguridad & Respaldos`):**
   - Agregar sección **"Bóveda del Sistema (SQLCipher)"**:
     - Botón **"Sellar bóveda (Fin de jornada)"** → llama `POST /api/vault/lock` (con confirmación previa para evitar cerrar mesas activas por error).
     - Formulario **"Cambiar contraseña maestra"** → llama `POST /api/vault/rotate-password` (disponible en `localhost`).
     - Aviso visible recordando respaldar `data/vault.key.json` junto con los archivos `.sqlite` de `data/backups/`.

---

## 5. Procedimiento seguro de migración de la BD actual (texto plano → SQLCipher)

Para no perder los datos ya registrados en `data/erp_database.sqlite`, crear un script de ejecución única `server/scripts/migrate_to_sqlcipher.ts` que siga exactamente este orden:

> ⚠️ **ADVERTENCIA CRÍTICA SOBRE MODO WAL:**  
> Tu base actual opera con `journal_mode = WAL`. Ejecutar `PRAGMA rekey` directamente sobre una base de datos en modo WAL puede causar corrupción. **Es obligatorio consolidar y cambiar a `journal_mode = DELETE` antes de cifrar.**

### Flujo exacto del script `server/scripts/migrate_to_sqlcipher.ts`

1. **Verificaciones previas:**
   - Comprobar que existe `data/erp_database.sqlite`.
   - Comprobar que **no** existe `data/vault.key.json` (evita re-cifrar una base ya migrada).
   - Solicitar la **contraseña maestra** por consola (idealmente sin eco en pantalla) y confirmarla dos veces.

2. **Respaldo intacto y copia de trabajo:**
   - Copiar `data/erp_database.sqlite` (y `-wal`/`-shm` si existen) a `data/erp_database.backup_plain.sqlite` (respaldo intocable).
   - Copiar `data/erp_database.sqlite` a `data/erp_database.migrating.sqlite`.

3. **Consolidar WAL y cifrar la copia de trabajo:**
   - Abrir `data/erp_database.migrating.sqlite` **sin clave** (porque la copia todavía está en texto claro) usando `better-sqlite3-multiple-ciphers`:
     ```ts
     const tmpDb = new Database(migratingPath);
     tmpDb.pragma('wal_checkpoint(TRUNCATE)');
     tmpDb.pragma('journal_mode = DELETE');

     // Generar sobre criptográfico (DEK aleatoria + masterSlot + recoverySlot)
     const { dekHex, recoveryCode, envelope } = buildVaultEnvelope(masterPassword);

     // Cifrar la base de datos en SQLCipher 4
     tmpDb.pragma("cipher='sqlcipher'");
     tmpDb.pragma('legacy=4');
     tmpDb.pragma(`rekey="x'${dekHex}'"`);
     tmpDb.close();
     ```

4. **Validación obligatoria antes de reemplazar la BD real:**
   - Reabrir `data/erp_database.migrating.sqlite` **con la DEK**:
     ```ts
     const verifyDb = new Database(migratingPath);
     verifyDb.pragma("cipher='sqlcipher'");
     verifyDb.pragma('legacy=4');
     verifyDb.pragma(`key="x'${dekHex}'"`);

     const integrity = verifyDb.pragma('integrity_check', { simple: true });
     if (integrity !== 'ok') {
       throw new Error(`Integrity check falló: ${integrity}`);
     }

     const tablesCount = verifyDb
       .prepare("SELECT count(*) as c FROM sqlite_master WHERE type='table'")
       .get() as { c: number };
     const usersCount = verifyDb
       .prepare('SELECT count(*) as c FROM staff_users')
       .get() as { c: number };
     verifyDb.close();
     ```

5. **Intercambio atómico:**
   - Solo si la validación anterior pasó sin errores:
     - Eliminar `data/erp_database.sqlite-wal` y `data/erp_database.sqlite-shm` antiguos si existen.
     - Reemplazar `data/erp_database.sqlite` con `data/erp_database.migrating.sqlite`.
     - Guardar `data/vault.key.json` de forma atómica.
     - Mostrar en consola el **`recoveryCode`** para que el dueño lo anote/imprima y guarde fuera del local.

6. **Limpieza posterior:**
   - Una vez verificado que el sistema arranca, desbloquea y opera normalmente durante un par de días, eliminar de forma segura `data/erp_database.backup_plain.sqlite` (y el respaldo temporal en escritorio) para que no quede ninguna copia sin cifrar en disco.

---

## 6. Checklist de verificación y pruebas (*Definition of Done*)

Ejecutar todas estas comprobaciones tras implementar la migración:

- [ ] **Prueba negativa de cifrado (SQLite estándar):** intentar abrir `data/erp_database.sqlite` con un visor SQLite estándar (sin soporte SQLCipher) o inspeccionar el archivo buscando el nombre de un insumo/usuario → debe fallar (`file is not a database`) y no mostrar texto legible.
- [ ] **Prueba positiva externa:** abrir una copia de `data/erp_database.sqlite` en *DB Browser for SQLite (SQLCipher)* seleccionando perfil **SQLCipher 4** y la **DEK** en modo *Raw key (hex)* (`0x...`) → todas las tablas y registros deben leerse íntegros.
- [ ] **Prueba de estado sellado:** arrancar `npm run server` y consultar `GET /api/bootstrap` antes de desbloquear → debe responder `503` con `VAULT_LOCKED`.
- [ ] **Prueba de restricción de red:** intentar llamar a `POST /api/vault/unlock` desde otro dispositivo de la LAN → debe rechazarse si no es `localhost` (cuando HTTPS no está habilitado).
- [ ] **Prueba de desbloqueo y operación:** desbloquear desde `localhost`, verificar que Socket.io notifica al navegador, entrar con PIN y probar POS, KDS, Mesas e Inventario.
- [ ] **Prueba de respaldo cifrado:** ejecutar `POST /api/backup` desde `Seguridad & Respaldos` y verificar que el archivo generado en `data/backups/` tampoco se abre sin la clave.
- [ ] **Prueba de sellado y recuperación:** pulsar *"Sellar bóveda"*, confirmar que `/api/bootstrap` vuelve a responder `503`, desbloquear usando el **Código de Recuperación** y probar la rotación de la contraseña maestra.
- [ ] **Calidad y compilación:** ejecutar `npm run build` (0 errores TypeScript/Vite) y `npx oxlint src server` (0 errores).

---

## 7. Plan de contingencia (*Rollback*) y recomendaciones operativas

### Si algo falla durante la migración
1. Detener el servidor Node.
2. Restaurar `data/erp_database.backup_plain.sqlite` → `data/erp_database.sqlite` (y eliminar `data/vault.key.json` si se llegó a crear).
3. Revertir cambios en código (`git checkout` o restaurar la rama previa) y ejecutar `npm install better-sqlite3`.

### Recomendaciones operativas para el negocio
1. **UPS (batería de respaldo):** indispensable en la PC principal para evitar que un microcorte de luz reinicie el servidor y deje bloqueados el POS y el KDS en hora punta.
2. **Código de Recuperación físico:** imprimir el `recoveryCode` y guardarlo fuera de la caja/PC (nunca en un Bloc de Notas en el escritorio).
3. **Cuentas de Windows separadas:** usar una cuenta estándar de Windows (sin permisos de administrador) para la operación diaria de cajeros/turnos y dejar la cuenta administradora protegida para el dueño.
4. **Respaldo conjunto:** cada vez que respaldes `data/backups/*.sqlite` en USB o nube, incluye también `data/vault.key.json`.

---

## 8. Plan de Endurecimiento de Seguridad de Aplicación (Estándar OWASP ASVS)

### 8.1. Principio de diseño: defensa en profundidad (estándar de plataformas seguras)

La solidez de seguridad de plataformas masivas (como Instagram) no proviene de copiar sus pantallas visibles, sino de aplicar **arquitectura por capas independientes** basada en los estándares **OWASP Top 10** y **OWASP ASVS** (*Application Security Verification Standard*): si una capa falla o es evadida, la siguiente contiene el impacto.

Mientras las **Secciones 1–7** protegen los datos **en reposo** (disco duro, archivos `.sqlite` y respaldos mediante SQLCipher + Bóveda en Memoria), esta **Sección 8** protege la aplicación **en ejecución** mediante 6 capas adicionales construidas 100% en local sobre el stack actual (`React 19 + Express 5 + Socket.io 4 + SQLite`), sin depender de servicios de terceros.

---

### 8.2. Diagnóstico actual vs. estado objetivo

| Capa de seguridad | Estado actual en GastroERP | Estado objetivo (OWASP ASVS / Defensa en Profundidad) |
| --- | --- | --- |
| **Credenciales / Login PIN** (`server/routes/api.ts`, `server/auth/authService.ts`) | Hash seguro con `scrypt` + salt y comparación con `crypto.timingSafeEqual`; roles (`admin`, `caja`, `mozo`, `barra`) activos en HTTP y Socket.io cuando `require_auth = 1`. Sin *rate limiting*, sin bloqueo progresivo y con PINs por defecto (`1234`, `2222`, `3333`, `4444`) sin alerta forzada. | Rate limiting por IP + ruta con bloqueo temporal progresivo (`429`), soporte y recomendación de PINs de 6–8 dígitos, y alerta/bandera `must_change_pin` obligatoria si siguen los PINs iniciales con `require_auth = 1`. |
| **Sesiones** (`src/services/apiService.ts`, `server/auth/authService.ts`) | Token HMAC-SHA256 con TTL de 12 h guardado en `sessionStorage` y enviado por cabecera `Authorization: Bearer`. Al ser *stateless*, no permite revocar dispositivos desde servidor antes de vencer las 12 h. | Cookie `HttpOnly; SameSite=Strict; Path=/` (+ `Secure` bajo HTTPS), lectura de cookie en `io.use` y tabla `auth_sessions` en SQLite con `jti` para revocación individual o masiva (incluyendo revocación al sellar la bóveda). |
| **Validación de entrada** (`server/routes/api.ts`, `server/index.ts`) | Validaciones básicas como `Array.isArray(req.body)` en colecciones; faltan esquemas estrictos por campo, rechazo uniforme de precios/cantidades negativas, listas blancas anti *Mass Assignment* y validación de eventos WebSocket (`kds:item_dispatched`, `order:new`). | Módulo `validators.ts` con esquemas estrictos de tipos, rangos y longitudes en `POST`/`PATCH`/`PUT`, listas blancas de propiedades permitidas y verificación de identidad/rol y payload en eventos entrantes de Socket.io. |
| **Cabeceras HTTP, CORS y anti-DoS** (`server/index.ts`) | Incluye `app.disable('x-powered-by')`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, `ALLOWED_ORIGINS` opcional y límite global `express.json({ limit: '5mb' })`. Faltan CSP, `Permissions-Policy`, `COOP/CORP`, CSRF para cookies y límites por ruta. | `Content-Security-Policy` diferenciada (desarrollo Vite vs. producción), `Permissions-Policy`, `COOP`/`CORP: same-origin`, `Strict-Transport-Security` bajo HTTPS, validación CSRF (`X-Requested-With` + `Origin`) y límites de JSON ajustados por ruta (`64kb`, `1mb`, `5mb`). |
| **Auditoría de seguridad** (`server/db/database.ts`) | No existe una tabla dedicada e inmutable de eventos críticos de seguridad. | Tabla `security_audit_logs` (*append-only*, sin rutas de edición ni borrado) consultable solo por `admin` desde `Seguridad & Respaldos`. |
| **Transporte y verificación continua** | Comunicación por HTTP plano en LAN (`0.0.0.0:3001`) y sin batería automatizada local de ataques controlados contra la API. | Proxy inverso local con TLS/HTTPS (Caddy o Nginx) previo a habilitar acceso remoto a la bóveda, más script `security_audit_smoke.ts` y checklist OWASP ASVS en `.agents/skills/gastro-erp-audit/SKILL.md`. |

---

### 8.3. Plan técnico capa por capa (archivos y cambios)

#### Capa 1 — Anti-fuerza bruta y política de PINs
- **Archivos:** `server/security/rateLimiter.ts` (nuevo), `server/routes/api.ts`, `server/db/database.ts`, `src/components/SettingsModule.tsx`.
- **Rate limiter en memoria por IP + ruta:**
  - Aplicar sobre `POST /api/auth/login` (y coordinar con `POST /api/vault/unlock` de la Sección 4.1).
  - Ventana sugerida: máximo **5 intentos fallidos en 10 minutos** por IP; al superar el umbral, aplicar bloqueo progresivo (**60 s → 300 s → 900 s**) respondiendo HTTP `429 Too Many Requests` con cabecera `Retry-After` y cuerpo JSON `{ error, retryAfterSeconds }`.
  - Limpiar el contador de la IP cuando un inicio de sesión sea exitoso y depurar periódicamente entradas expiradas en memoria para evitar crecimiento indefinido.
- **Política de PINs seguros:**
  - Habilitar y recomendar PINs numéricos/alfanuméricos de **6 a 8 dígitos** en `staff_users` (manteniendo compatibilidad con cuentas existentes durante la transición).
  - Añadir columna opcional `must_change_pin INTEGER NOT NULL DEFAULT 0` en `staff_users` (migración segura con `PRAGMA table_info`) y mostrar alerta persistente en `SettingsModule.tsx` si `require_auth = 1` mientras algún usuario activo conserva los PINs iniciales de demostración (`1234`, `2222`, `3333`, `4444`).

#### Capa 2 — Sesiones endurecidas con cookies `HttpOnly` y revocación real
- **Archivos:** `server/auth/authService.ts`, `server/db/database.ts`, `server/routes/api.ts`, `server/index.ts`, `src/services/apiService.ts`, `src/components/SettingsModule.tsx`.
- **Transporte en cookie `HttpOnly`:**
  - Dejar de guardar el token en `sessionStorage` del navegador (`src/services/apiService.ts`) y emitirlo desde `POST /api/auth/login` mediante cabecera `Set-Cookie` con atributos `HttpOnly; SameSite=Strict; Path=/` (añadiendo `; Secure` automáticamente cuando `process.env.HTTPS_ENABLED === 'true'` o `req.secure === true`).
  - Actualizar `apiFetch` en `src/services/apiService.ts` para enviar `credentials: 'include'` en todas las peticiones `fetch`, eliminando el envío manual de `Authorization: Bearer` desde JavaScript del cliente.
  - Configurar CORS en `server/index.ts` (`app.use(cors(...))` y `new Server(server, { cors: ... })`) con `credentials: true` y origen explícito (lista desde `ALLOWED_ORIGINS` o reflexión segura del `Origin` en LAN cuando no se use wildcard `*`, ya que los navegadores rechazan `Access-Control-Allow-Origin: *` con `credentials: true`).
  - Actualizar el middleware `io.use` en `server/index.ts` y el cliente `socket` en `src/services/apiService.ts` (`withCredentials: true`) para leer y verificar la cookie directamente desde `socket.handshake.headers.cookie`.
- **Tabla de sesiones revocables en SQLite (`auth_sessions`):**
  ```sql
  CREATE TABLE IF NOT EXISTS auth_sessions (
    jti TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    role TEXT NOT NULL,
    ip TEXT,
    user_agent TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    last_seen_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    expires_at INTEGER NOT NULL,
    revoked_at DATETIME
  );
  ```
  - Incluir `jti` (UUID/hex generado con `crypto.randomBytes(16).toString('hex')`) dentro de `AuthUserPayload` en `server/auth/authService.ts`.
  - En cada petición protegida o conexión Socket.io, además de verificar la firma HMAC-SHA256 y `exp`, comprobar que la sesión existe en `auth_sessions` con `revoked_at IS NULL`.
- **Nuevos endpoints y revocación automática:**
  - `POST /api/auth/logout` → marca `revoked_at = CURRENT_TIMESTAMP` para el `jti` actual y limpia la cookie.
  - `GET /api/auth/sessions` → lista sesiones activas (`admin` ve todas; otros roles solo las propias).
  - `POST /api/auth/sessions/revoke-all` → revoca todas las sesiones activas (solo `admin` o para cerrar las propias sesiones en otros dispositivos).
  - Revocar automáticamente todas las sesiones de un usuario al cambiar su PIN o desactivarlo, y revocar todas las sesiones al ejecutar `POST /api/vault/lock` (sellar la bóveda).

#### Capa 3 — Validación estricta de entrada y blindaje de WebSockets
- **Archivos:** `server/security/validators.ts` (nuevo), `server/routes/api.ts`, `server/index.ts`.
- **Esquemas estrictos y anti *Mass Assignment*:**
  - Crear funciones de validación tipadas (sin dependencias pesadas o con esquemas explícitos en TypeScript puro) para cada ruta `POST`/`PATCH`/`PUT`.
  - Reglas mínimas transversales:
    - Validar tipos exactos (`string`, `number`, `boolean`, `array`) y rechazar `NaN` o `Infinity`.
    - Rechazar valores negativos en precios, costos, totales, descuentos no autorizados, cantidades de ítems y stock (`>= 0`, o `> 0` donde corresponda).
    - Limitar longitud máxima de cadenas de texto (ej. nombres, notas KDS, direcciones, razones de merma) para evitar payloads abusivos en UI/PDF/BD.
    - Construir objetos mediante **lista blanca de propiedades** antes de persistir en SQLite, ignorando o rechazando campos inesperados (ej. evitar que un cliente inyecte `role`, `id`, `pin_hash` o propiedades arbitrarias).
- **Blindaje de eventos Socket.io (`server/index.ts`):**
  - Bloquear los manejadores `kds:item_dispatched` y `order:new` si la bóveda está sellada (`!isDatabaseUnlocked()`).
  - Si `require_auth = 1`, exigir `socket.data.user` válido, comprobar roles permitidos por evento (ej. `barra`/`admin` para `kds:item_dispatched`) y validar la estructura/tipos básicos del objeto antes de retransmitirlo con `io.emit`.

#### Capa 4 — Cabeceras de seguridad completas, CSP, CSRF y límites anti-DoS
- **Archivos:** `server/index.ts`, `src/services/apiService.ts`.
- **Cabeceras HTTP endurecidas en `server/index.ts`:**
  - Mantener `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY` y `Referrer-Policy: no-referrer`.
  - Añadir:
    - `Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=()`
    - `Cross-Origin-Opener-Policy: same-origin`
    - `Cross-Origin-Resource-Policy: same-origin`
    - `Content-Security-Policy`:
      - En producción (cuando Express sirva el bundle compilado): política estricta sin `unsafe-eval`, restringiendo `default-src 'self'`, `script-src 'self'`, `img-src 'self' data:`, `connect-src 'self' ws: wss:`, `object-src 'none'`, `frame-ancestors 'none'`.
      - En desarrollo local con Vite HMR: perfil compatible con `ws:` local y estilos en línea sin abrir orígenes externos.
    - `Strict-Transport-Security: max-age=31536000; includeSubDomains` únicamente cuando `process.env.HTTPS_ENABLED === 'true'` o la petición entre por HTTPS.
- **Protección CSRF para mutaciones con cookies `HttpOnly`:**
  - En `src/services/apiService.ts`, enviar la cabecera personalizada `X-Requested-With: GastroERP` en todas las llamadas `apiFetch`.
  - En `server/index.ts` / `server/routes/api.ts`, para toda petición `POST`, `PUT`, `PATCH` o `DELETE` bajo `/api/*`:
    1. Exigir `X-Requested-With === 'GastroERP'` (los formularios HTML/navegación cross-site simples no pueden fijar cabeceras personalizadas).
    2. Verificar que la cabecera `Origin` (o `Referer` como respaldo) coincida con los orígenes permitidos en `ALLOWED_ORIGINS` o con el host de red local cuando se opere en LAN.
- **Límites de tamaño de JSON por ruta (anti-DoS):**
  - Reemplazar el `express.json({ limit: '5mb' })` único por límites diferenciados:
    - `/api/auth/*` y `/api/vault/*`: `limit: '64kb'`
    - `/api/tables/*`, `/api/sales/*`, `/api/inventory/*`, `/api/waste/*`, `/api/staff/*`, `/api/security/*`: `limit: '1mb'`
    - `/api/menu` (catálogos/recetas extensos): `limit: '5mb'`

#### Capa 5 — Bitácora de auditoría de seguridad inmutable (*Security Audit Log*)
- **Archivos:** `server/db/database.ts`, `server/security/auditLogger.ts` (nuevo), `server/routes/api.ts`, `src/components/SettingsModule.tsx`.
- **Esquema en SQLite (solo inserción / *append-only*):**
  ```sql
  CREATE TABLE IF NOT EXISTS security_audit_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    event_type TEXT NOT NULL,
    actor_id TEXT,
    actor_name TEXT,
    actor_role TEXT,
    ip TEXT,
    target_id TEXT,
    outcome TEXT NOT NULL,
    metadata_json TEXT DEFAULT '{}'
  );
  ```
  - No exponer ningún endpoint `PUT`, `PATCH` o `DELETE` sobre `security_audit_logs`.
- **Catálogo de eventos obligatorios a registrar:**
  - `VAULT_UNLOCK`, `VAULT_UNLOCK_FAILED`, `VAULT_LOCK`, `VAULT_PASSWORD_ROTATED`
  - `AUTH_LOGIN_OK`, `AUTH_LOGIN_FAILED`, `AUTH_LOCKOUT`, `AUTH_SESSION_REVOKED`
  - `STAFF_PIN_CHANGED`, `ROLE_DENIED`, `TABLE_CANCELLED`, `BACKUP_CREATED`, `SECURITY_CONFIG_CHANGED`
  - Nunca guardar PINs, contraseñas ni tokens en `metadata_json`.
- **Consulta y visualización:**
  - Exponer `GET /api/security/audit-logs?limit=50&offset=0&eventType=...` protegido con `requireRoles(['admin'])`.
  - Mostrar tabla de actividad reciente de seguridad (filtrable por evento y resultado) dentro de la pestaña `Seguridad & Respaldos` en `src/components/SettingsModule.tsx`.

#### Capa 6 — Transporte cifrado (HTTPS en LAN) y batería local de pruebas de seguridad
- **Archivos:** `docs/MIGRACION_BOVEDA_SQLCIPHER.md` (esta guía), `server/scripts/security_audit_smoke.ts` (nuevo), `.agents/skills/gastro-erp-audit/SKILL.md`.
- **Transporte cifrado local (HTTPS con Caddy o Nginx):**
  - Mientras GastroERP corra por HTTP plano (`http://IP:5173` / `http://IP:3001`), el tráfico de red Wi-Fi puede ser interceptado dentro de la misma red y `ALLOW_REMOTE_VAULT_UNLOCK` debe permanecer desactivado.
  - Para cifrar el tráfico entre tablets, barra y caja dentro del local (y habilitar las cookies con atributo `Secure`):
    1. Instalar un proxy inverso ligero en la PC servidor (**Caddy** con `tls internal`, o **Nginx** con certificado local confiable emitido por `mkcert`).
    2. Reenviar `/` al frontend compilado (o Vite en puerto `5173`) y `/api/*` + `/socket.io/*` a `127.0.0.1:3001` preservando `X-Forwarded-Proto: https` y `X-Forwarded-For`.
    3. Configurar `ALLOWED_ORIGINS=https://caja.local,https://<IP-LOCAL>` y `HTTPS_ENABLED=true` antes de permitir cualquier desbloqueo fuera de `localhost`.
- **Batería automatizada de pruebas locales (`server/scripts/security_audit_smoke.ts`):**
  - Script de ejecución local contra el servidor activo (`http://127.0.0.1:3001`) que ejecute ataques controlados de caja negra y verifique los rechazos esperados:
    1. **Fuerza bruta sobre `POST /api/auth/login`:** 6 intentos fallidos consecutivos deben devolver `429` con `Retry-After`.
    2. **Escalada de privilegios (`403`):** autenticar rol `mozo` y confirmar rechazo `403` al intentar crear respaldo (`/api/backup`), leer logs de auditoría (`/api/security/audit-logs`) o cambiar configuración de seguridad.
    3. **Payloads maliciosos / negativos / XSS (`400` y escape):** enviar precios o cantidades negativas, campos extra no permitidos y cadenas `<script>alert(1)</script>` para comprobar rechazo `400` y ausencia de ejecución sin escape en SVG/respuestas.
    4. **Revocación real de sesión (`401`):** iniciar sesión, revocar sesiones (`/api/auth/sessions/revoke-all` o `/api/auth/logout`) y comprobar que la cookie previa queda rechazada con `401`.
    5. **Protección CSRF y cabeceras HTTP:** enviar mutación `POST` sin cabecera `X-Requested-With` (debe rechazarse) y verificar presencia de `Content-Security-Policy`, `X-Content-Type-Options`, `X-Frame-Options` y cookie `HttpOnly; SameSite=Strict`.
    6. **Auditoría de dependencias:** ejecutar `npm audit --omit=dev` en local para detectar CVEs en paquetes de producción.
- **Actualización de skill local:**
  - Incorporar este checklist OWASP ASVS en `.agents/skills/gastro-erp-audit/SKILL.md` para que futuras auditorías locales validen automáticamente estas 6 capas además del cifrado SQLCipher.

---

### 8.4. Orden recomendado de ejecución (Roadmap por oleadas)

Para implementar todo sin romper la operación diaria del POS y KDS, ejecutar en 4 oleadas incrementales:

1. **Oleada 1 — Endurecimiento rápido sin cambios de driver:**
   - Implementar `rateLimiter.ts`, `security_audit_logs` + `auditLogger.ts`, `validators.ts`, validación de WebSockets en `server/index.ts`, cabeceras completas + CSP + límites de payload por ruta, y `server/scripts/security_audit_smoke.ts`.
2. **Oleada 2 — Sesiones revocables e inmunes a XSS:**
   - Migrar de `sessionStorage` + Bearer a cookies `HttpOnly; SameSite=Strict` con `auth_sessions`, endpoints de logout/revocación, protección CSRF (`X-Requested-With` + `Origin`) y alerta de PINs por defecto en `SettingsModule.tsx`.
3. **Oleada 3 — Cifrado en reposo (Secciones 1–7 de esta guía):**
   - Migrar `better-sqlite3` a `better-sqlite3-multiple-ciphers`, activar `vaultService.ts` + `VaultUnlockScreen.tsx`, ejecutar `migrate_to_sqlcipher.ts` y conectar `POST /api/vault/lock` para revocar todas las `auth_sessions` activas al sellar la bóveda.
4. **Oleada 4 — Transporte cifrado en LAN y auditoría final:**
   - Configurar proxy inverso HTTPS local (Caddy/Nginx + `HTTPS_ENABLED=true`), activar `ALLOW_REMOTE_VAULT_UNLOCK` solo si el dueño necesita desbloquear desde otro equipo ya bajo TLS, y validar al 100% los checklists de la **Sección 6** y la **Sección 8.5**.

---

### 8.5. Checklist de verificación OWASP ASVS (*Definition of Done* de Seguridad)

- [ ] **Fuerza bruta bloqueada (`429`):** más de 5 intentos fallidos en `POST /api/auth/login` activan bloqueo temporal con cabecera `Retry-After` y registro `AUTH_LOCKOUT` en `security_audit_logs`.
- [ ] **Cookies endurecidas:** `POST /api/auth/login` emite cookie con `HttpOnly; SameSite=Strict` (y `Secure` en HTTPS); `sessionStorage`/`localStorage` no contienen tokens de sesión.
- [ ] **Revocación inmediata (`401`):** tras `POST /api/auth/logout`, `POST /api/auth/sessions/revoke-all` o `POST /api/vault/lock`, cualquier cookie emitida previamente falla con `401` tanto en HTTP como en Socket.io.
- [ ] **Sin escalada de privilegios (`403`):** usuarios `mozo` y `barra` reciben `403` en rutas administrativas (`/api/backup`, `/api/security/*`, `/api/staff/*`, configuración) y queda registrado `ROLE_DENIED`.
- [ ] **Validación estricta (`400`) y blindaje WS:** precios/cantidades negativas, textos fuera de límite y propiedades no permitidas son rechazados con `400`; eventos WebSocket no autorizados o malformados son descartados.
- [ ] **Bitácora inmutable operativa:** `GET /api/security/audit-logs` muestra logins, fallos, cambios de PIN, anulaciones, respaldos y eventos de bóveda; no existen rutas para editar ni borrar registros.
- [ ] **Cabeceras y CSRF activos:** respuestas HTTP incluyen `Content-Security-Policy`, `Permissions-Policy`, `COOP`, `CORP`, `X-Content-Type-Options` y `X-Frame-Options`; mutaciones sin `X-Requested-With` o con `Origin` externo son rechazadas.
- [ ] **Batería automatizada, dependencias y compilación:** `server/scripts/security_audit_smoke.ts` pasa al 100%, `npm audit --omit=dev` no reporta vulnerabilidades críticas/altas sin atender, y tanto `npx oxlint src server` como `npm run build` terminan con **0 errores**.
