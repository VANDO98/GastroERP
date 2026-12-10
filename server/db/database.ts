import Database from 'better-sqlite3-multiple-ciphers';
import fs from 'node:fs';
import path from 'node:path';
import { hashPin } from '../auth/authService.js';
import {
  buildVaultEnvelope,
  getDataDir,
  getDatabasePath,
  isPlainSqliteFile,
  isVaultInitialized,
  saveVaultEnvelope
} from '../security/vaultService.js';

export const dbPath = getDatabasePath();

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

export function openEncryptedDatabase(dekHex: string): void {
  if (activeDb) return;
  if (!/^[0-9a-fA-F]{64}$/.test(dekHex)) {
    throw new Error('DEK inválida.');
  }

  const targetDbPath = getDatabasePath();
  fs.mkdirSync(path.dirname(targetDbPath), { recursive: true });
  const instance = new Database(targetDbPath);
  try {
    // 1) Declarar cipher y key ANTES de WAL o cualquier consulta
    instance.pragma("cipher='sqlcipher'");
    instance.pragma('legacy=4');
    instance.pragma(`key="x'${dekHex}'"`);

    // 2) Verificación inmediata de descifrado
    instance.prepare('SELECT count(*) AS total FROM sqlite_master').get();

    // 3) Habilitar WAL y claves foráneas
    instance.pragma('journal_mode = WAL');
    instance.pragma('foreign_keys = ON');

    activeDb = instance;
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

export function closeDatabase(): void {
  if (!activeDb) return;
  try {
    activeDb.pragma('wal_checkpoint(TRUNCATE)');
  } catch {
    // continuar con el cierre incluso si el checkpoint falla
  }
  try {
    activeDb.close();
  } finally {
    activeDb = null;
  }
}

function copySqliteGroupIfExists(srcBase: string, destDir: string): void {
  for (const suffix of ['', '-wal', '-shm']) {
    const src = `${srcBase}${suffix}`;
    if (fs.existsSync(src)) {
      fs.copyFileSync(src, path.join(destDir, path.basename(src)));
    }
  }
}

function removeWalSidecars(baseFile: string): void {
  for (const suffix of ['-wal', '-shm']) {
    const sidecar = `${baseFile}${suffix}`;
    if (fs.existsSync(sidecar)) {
      fs.unlinkSync(sidecar);
    }
  }
}

/**
 * Inicializa la bóveda SQLCipher por primera vez.
 * Si existe una BD en texto plano, consolida WAL, genera respaldo intacto, cifra la copia,
 * valida integrity_check y reemplaza erp_database.sqlite atómicamente antes de abrirla en RAM.
 */
export function setupOrMigrateVaultDatabase(masterPassword: string): {
  dekHex: string;
  recoveryCode: string;
  migratedFromPlain: boolean;
  backupFolder: string | null;
} {
  if (isVaultInitialized()) {
    throw new Error('La bóveda ya está inicializada.');
  }

  const targetDbPath = getDatabasePath();
  const dataDir = getDataDir();
  fs.mkdirSync(dataDir, { recursive: true });

  const { dekHex, recoveryCode, envelope } = buildVaultEnvelope(masterPassword);

  if (!fs.existsSync(targetDbPath)) {
    saveVaultEnvelope(envelope);
    openEncryptedDatabase(dekHex);
    return {
      dekHex,
      recoveryCode,
      migratedFromPlain: false,
      backupFolder: null
    };
  }

  if (!isPlainSqliteFile(targetDbPath)) {
    throw new Error('El archivo erp_database.sqlite existente no es SQLite plano o ya está cifrado sin vault.key.json.');
  }

  const ts = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 15);
  const backupFolder = path.join(dataDir, `backup_pre_sqlcipher_${ts}`);
  fs.mkdirSync(backupFolder, { recursive: true });
  copySqliteGroupIfExists(targetDbPath, backupFolder);

  const migratingPath = path.join(dataDir, 'erp_database.migrating.sqlite');
  for (const suffix of ['', '-wal', '-shm']) {
    const src = `${targetDbPath}${suffix}`;
    const dst = `${migratingPath}${suffix}`;
    if (fs.existsSync(dst)) fs.unlinkSync(dst);
    if (fs.existsSync(src)) fs.copyFileSync(src, dst);
  }

  try {
    const tmpDb = new Database(migratingPath);
    try {
      tmpDb.pragma('wal_checkpoint(TRUNCATE)');
      tmpDb.pragma('journal_mode = DELETE');
      tmpDb.pragma("cipher='sqlcipher'");
      tmpDb.pragma('legacy=4');
      tmpDb.pragma(`rekey="x'${dekHex}'"`);
    } finally {
      tmpDb.close();
    }

    const verifyDb = new Database(migratingPath);
    try {
      verifyDb.pragma("cipher='sqlcipher'");
      verifyDb.pragma('legacy=4');
      verifyDb.pragma(`key="x'${dekHex}'"`);
      const integrity = verifyDb.pragma('integrity_check', { simple: true });
      if (integrity !== 'ok') {
        throw new Error(`Integrity check falló: ${String(integrity)}`);
      }
      const tablesCount = verifyDb
        .prepare("SELECT count(*) as c FROM sqlite_master WHERE type='table'")
        .get() as { c: number };
      if (!tablesCount || tablesCount.c <= 0) {
        throw new Error('La base de datos migrada no contiene tablas.');
      }
    } finally {
      verifyDb.close();
    }

    removeWalSidecars(targetDbPath);
    removeWalSidecars(migratingPath);
    fs.renameSync(migratingPath, targetDbPath);
    saveVaultEnvelope(envelope);
    openEncryptedDatabase(dekHex);

    return {
      dekHex,
      recoveryCode,
      migratedFromPlain: true,
      backupFolder
    };
  } catch (err) {
    removeWalSidecars(migratingPath);
    if (fs.existsSync(migratingPath)) {
      try {
        fs.unlinkSync(migratingPath);
      } catch {
        // ignorar limpieza fallida
      }
    }
    throw err;
  }
}

export function initDatabase() {
  const db = getDb();
  db.exec(`
    -- Configuración general del local
    CREATE TABLE IF NOT EXISTS company_config (
      id TEXT PRIMARY KEY,
      data TEXT NOT NULL,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    -- Configuración de mesas del local
    CREATE TABLE IF NOT EXISTS tables_config (
      id TEXT PRIMARY KEY,
      data TEXT NOT NULL,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    -- Carta / Menú y recetas (100% dinámico y configurable)
    CREATE TABLE IF NOT EXISTS menu_config (
      id TEXT PRIMARY KEY,
      data TEXT NOT NULL,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    -- Insumos y Materias Primas con control de lotes y stock
    CREATE TABLE IF NOT EXISTS ingredients (
      id TEXT PRIMARY KEY,
      code TEXT,
      name TEXT NOT NULL,
      item_type TEXT NOT NULL,
      category TEXT,
      icon TEXT,
      unit TEXT NOT NULL,
      stock REAL NOT NULL DEFAULT 0,
      min_stock REAL NOT NULL DEFAULT 0,
      cost_per_unit REAL NOT NULL DEFAULT 0,
      is_tax_affected INTEGER NOT NULL DEFAULT 1,
      batches TEXT DEFAULT '[]',
      is_intermediate_recipe INTEGER DEFAULT 0,
      recipe_id TEXT,
      metadata TEXT DEFAULT '{}',
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    -- Maestro de Toppings y Adicionales
    CREATE TABLE IF NOT EXISTS toppings_master (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      category TEXT,
      price REAL NOT NULL DEFAULT 0,
      cost REAL NOT NULL DEFAULT 0,
      data TEXT NOT NULL,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    -- Combos y Promociones
    CREATE TABLE IF NOT EXISTS combos (
      id TEXT PRIMARY KEY,
      sku TEXT,
      name TEXT NOT NULL,
      short_name TEXT,
      price REAL NOT NULL,
      data TEXT NOT NULL,
      is_active INTEGER DEFAULT 1,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    -- Proveedores del local
    CREATE TABLE IF NOT EXISTS suppliers (
      id TEXT PRIMARY KEY,
      ruc TEXT,
      name TEXT NOT NULL,
      category TEXT,
      contact TEXT,
      phone TEXT,
      email TEXT,
      address TEXT,
      payment_condition TEXT,
      is_active INTEGER DEFAULT 1,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    -- Compras detalladas (Facturas / Boletas de insumos)
    CREATE TABLE IF NOT EXISTS purchase_invoices (
      id TEXT PRIMARY KEY,
      code_number TEXT,
      register_date TEXT,
      purchase_date TEXT,
      document_type TEXT,
      series TEXT,
      number TEXT,
      supplier TEXT,
      subtotal REAL,
      taxable_operation REAL,
      unaffected_operation REAL,
      taxes REAL,
      total REAL,
      status TEXT DEFAULT 'Activo',
      data TEXT NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    -- Órdenes de Compra a Proveedores
    CREATE TABLE IF NOT EXISTS purchase_orders (
      id TEXT PRIMARY KEY,
      order_number TEXT,
      supplier_id TEXT,
      supplier_name TEXT,
      status TEXT,
      total REAL,
      data TEXT NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    -- Mermas y Desperdicios operativos
    CREATE TABLE IF NOT EXISTS wastes (
      id TEXT PRIMARY KEY,
      date TEXT,
      ingredient_id TEXT,
      ingredient_name TEXT,
      quantity REAL,
      unit TEXT,
      cost REAL,
      reason TEXT,
      responsible TEXT,
      notes TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    -- Órdenes de Producción (Subrecetas / Lotes base)
    CREATE TABLE IF NOT EXISTS production_orders (
      id TEXT PRIMARY KEY,
      data TEXT NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    -- Mesas activas en salón (Estado en tiempo real)
    CREATE TABLE IF NOT EXISTS active_tables (
      table_id TEXT PRIMARY KEY,
      table_name TEXT NOT NULL,
      status TEXT NOT NULL,
      order_id TEXT,
      total REAL DEFAULT 0,
      customer_name TEXT,
      enable_disposables INTEGER DEFAULT 1,
      manual_disposables TEXT DEFAULT '[]',
      items TEXT DEFAULT '[]',
      sent_to_kitchen_at TEXT,
      merged_parent_id TEXT,
      merged_children TEXT DEFAULT '[]',
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    -- Historial de Ventas / Pedidos cobrados
    CREATE TABLE IF NOT EXISTS sales_orders (
      id TEXT PRIMARY KEY,
      ticket_number INTEGER,
      table_id TEXT,
      table_name TEXT,
      created_at TEXT,
      total REAL NOT NULL,
      subtotal REAL,
      tax REAL,
      total_food_cost REAL,
      payment_method TEXT,
      customer_name TEXT,
      order_type TEXT,
      status TEXT DEFAULT 'completado',
      data TEXT NOT NULL
    );

    -- Categorías personalizadas de insumos
    CREATE TABLE IF NOT EXISTS custom_categories (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL UNIQUE
    );

    -- Maestro Central de Categorías de Insumos (con control de slots para recetas y POS)
    CREATE TABLE IF NOT EXISTS ingredient_categories (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL UNIQUE,
      label TEXT NOT NULL,
      icon TEXT DEFAULT '🏷️',
      default_unit TEXT DEFAULT 'und',
      default_qty REAL DEFAULT 1,
      is_slot_category INTEGER DEFAULT 0,
      default_lead_time_days REAL,
      default_shelf_life_days REAL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    -- Usuarios del local y roles para bloqueo opcional con PIN
    CREATE TABLE IF NOT EXISTS staff_users (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      role TEXT NOT NULL,
      pin_hash TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      must_change_pin INTEGER NOT NULL DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    -- Sesiones activas revocables (cookies HttpOnly)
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

    -- Bitácora de auditoría de seguridad inmutable (append-only)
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

    -- Configuración de seguridad (require_auth = 0 por defecto en LAN)
    CREATE TABLE IF NOT EXISTS security_config (
      id TEXT PRIMARY KEY,
      require_auth INTEGER NOT NULL DEFAULT 0,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    -- Turnos de Caja y Arqueo Z
    CREATE TABLE IF NOT EXISTS cash_shifts (
      id TEXT PRIMARY KEY,
      status TEXT NOT NULL DEFAULT 'abierto',
      opened_at TEXT NOT NULL,
      closed_at TEXT,
      data TEXT NOT NULL,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
  `);

  // Migraciones seguras para columnas agregadas
  try {
    const ingTableInfo = db.prepare("PRAGMA table_info(ingredients)").all() as any[];
    if (!ingTableInfo.some(col => col.name === 'icon')) {
      db.prepare("ALTER TABLE ingredients ADD COLUMN icon TEXT").run();
    }
    if (!ingTableInfo.some(col => col.name === 'metadata')) {
      db.prepare("ALTER TABLE ingredients ADD COLUMN metadata TEXT DEFAULT '{}'").run();
    }

    const catTableInfo = db.prepare("PRAGMA table_info(ingredient_categories)").all() as any[];
    if (!catTableInfo.some(col => col.name === 'default_lead_time_days')) {
      db.prepare("ALTER TABLE ingredient_categories ADD COLUMN default_lead_time_days REAL").run();
    }
    if (!catTableInfo.some(col => col.name === 'default_shelf_life_days')) {
      db.prepare("ALTER TABLE ingredient_categories ADD COLUMN default_shelf_life_days REAL").run();
    }

    const activeTablesInfo = db.prepare("PRAGMA table_info(active_tables)").all() as any[];
    if (!activeTablesInfo.some(col => col.name === 'merged_parent_id')) {
      db.prepare("ALTER TABLE active_tables ADD COLUMN merged_parent_id TEXT").run();
    }
    if (!activeTablesInfo.some(col => col.name === 'merged_children')) {
      db.prepare("ALTER TABLE active_tables ADD COLUMN merged_children TEXT DEFAULT '[]'").run();
    }

    const staffUsersInfo = db.prepare("PRAGMA table_info(staff_users)").all() as any[];
    if (!staffUsersInfo.some(col => col.name === 'must_change_pin')) {
      db.prepare("ALTER TABLE staff_users ADD COLUMN must_change_pin INTEGER NOT NULL DEFAULT 0").run();
    }
  } catch (err) {
    console.error('Error verificando migraciones de columnas:', err);
  }

  // Sembrar usuarios iniciales y configuración de seguridad si no existen
  try {
    const userCount = db.prepare('SELECT COUNT(*) as count FROM staff_users').get() as { count: number };
    if (!userCount || userCount.count === 0) {
      const insertUser = db.prepare(
        'INSERT INTO staff_users (id, name, role, pin_hash, is_active) VALUES (?, ?, ?, ?, 1)'
      );
      const adminPin = (process.env.ADMIN_DEFAULT_PIN || '1234').trim();
      insertUser.run('usr-admin', 'Administrador', 'admin', hashPin(adminPin));
      insertUser.run('usr-caja', 'Caja Principal', 'caja', hashPin('2222'));
      insertUser.run('usr-mozo', 'Mozo Salón', 'mozo', hashPin('3333'));
      insertUser.run('usr-barra', 'Operario Barra KDS', 'barra', hashPin('4444'));
    }

    const secRow = db.prepare('SELECT id FROM security_config WHERE id = ?').get('current');
    if (!secRow) {
      const initialRequire = process.env.REQUIRE_AUTH === 'true' ? 1 : 0;
      db.prepare('INSERT INTO security_config (id, require_auth) VALUES (?, ?)').run('current', initialRequire);
    }
  } catch (err) {
    console.error('Error inicializando configuración de seguridad:', err);
  }
}

