import Database from 'better-sqlite3-multiple-ciphers';
import fs from 'node:fs';
import path from 'node:path';
import { hashPin } from '../auth/authService.js';
import {
  buildVaultEnvelope,
  clearRuntimeSecretsKey,
  getDataDir,
  getDatabasePath,
  isCloudSyncedPath,
  isPlainSqliteFile,
  isVaultInitialized,
  saveVaultEnvelope,
  setRuntimeSecretsKeyFromDek
} from '../security/vaultService.js';

export const dbPath = getDatabasePath();

let activeDb: Database.Database | null = null;
let activeDekHex: string | null = null;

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
  if (isCloudSyncedPath(targetDbPath)) {
    console.warn(
      `⚠️  [SQLite/WAL] La base de datos activa está dentro de una carpeta sincronizada en vivo (${targetDbPath}). Configura GASTRO_DATA_DIR en una ruta local dedicada (ej. C:\\GastroERP\\data) para evitar bloqueos o corrupción del WAL.`
    );
  }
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
    activeDekHex = dekHex;
    setRuntimeSecretsKeyFromDek(dekHex);
    initDatabase();
  } catch (err) {
    activeDekHex = null;
    clearRuntimeSecretsKey();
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
  activeDekHex = null;
  clearRuntimeSecretsKey();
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

/**
 * Restaura atómicamente la base SQLCipher desde un archivo de respaldo verificado,
 * activando automáticamente la Cuarentena Fiscal (`needs_correlative_resync = 1`)
 * para evitar cualquier emisión con correlativos duplicados.
 */
export function replaceEncryptedDatabaseFromBackup(backupPath: string): void {
  if (!activeDb || !activeDekHex) {
    throw new Error('VAULT_LOCKED: La bóveda debe estar desbloqueada para restaurar un respaldo.');
  }
  if (!fs.existsSync(backupPath)) {
    throw new Error('El archivo de respaldo seleccionado no existe.');
  }

  const dekHex = activeDekHex;

  // 1. Verificar que el respaldo se descifra con la DEK vigente y pasa integrity_check
  const probeDb = new Database(backupPath, { readonly: true });
  try {
    probeDb.pragma("cipher='sqlcipher'");
    probeDb.pragma('legacy=4');
    probeDb.pragma(`key="x'${dekHex}'"`);
    const integrity = probeDb.pragma('integrity_check', { simple: true });
    if (integrity !== 'ok') {
      throw new Error(`El respaldo falló integrity_check: ${String(integrity)}`);
    }
    const tablesCount = probeDb
      .prepare("SELECT count(*) as c FROM sqlite_master WHERE type='table'")
      .get() as { c: number };
    if (!tablesCount || tablesCount.c <= 0) {
      throw new Error('El respaldo no contiene tablas válidas.');
    }
  } finally {
    probeDb.close();
  }

  // 2. Consolidar WAL a modo DELETE (elimina -wal/-shm desde SQLite), cerrar conexión y reemplazar
  const targetDbPath = getDatabasePath();
  try {
    activeDb.pragma('wal_checkpoint(TRUNCATE)');
    activeDb.pragma('journal_mode = DELETE');
  } catch {
    // continuar con cierre seguro
  }
  closeDatabase();

  try {
    removeWalSidecars(targetDbPath);
    fs.copyFileSync(backupPath, targetDbPath);
    openEncryptedDatabase(dekHex);
  } catch (ioErr) {
    if (!activeDb) {
      try {
        openEncryptedDatabase(dekHex);
      } catch {
        // la bóveda quedó sellada si tampoco se pudo reabrir la BD previa
      }
    }
    throw ioErr;
  }

  // 3. Activar Cuarentena Fiscal Post-Restauración
  const restoredDb = getDb();
  restoredDb
    .prepare(
      "UPDATE fiscal_config SET needs_correlative_resync = 1, updated_at = CURRENT_TIMESTAMP WHERE id = 'current'"
    )
    .run();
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

    -- Configuración Fiscal y SUNAT (administración exclusiva MASTER_TECH)
    CREATE TABLE IF NOT EXISTS fiscal_config (
      id TEXT PRIMARY KEY,
      ruc TEXT NOT NULL DEFAULT '',
      razon_social TEXT NOT NULL DEFAULT '',
      nombre_comercial TEXT NOT NULL DEFAULT '',
      direccion_fiscal TEXT NOT NULL DEFAULT '',
      ubigeo TEXT NOT NULL DEFAULT '',
      tax_regime TEXT NOT NULL DEFAULT 'GENERAL',
      igv_rate REAL NOT NULL DEFAULT 0.18,
      billing_mode TEXT NOT NULL DEFAULT 'INTERNAL_ONLY',
      provider_code TEXT NOT NULL DEFAULT 'NULL',
      api_url TEXT NOT NULL DEFAULT '',
      api_token_encrypted TEXT NOT NULL DEFAULT '',
      environment TEXT NOT NULL DEFAULT 'SANDBOX',
      needs_correlative_resync INTEGER NOT NULL DEFAULT 0,
      is_locked_by_master INTEGER NOT NULL DEFAULT 1,
      feature_flags TEXT NOT NULL DEFAULT '{}',
      padron_provider TEXT NOT NULL DEFAULT 'LOCAL_ONLY',
      padron_token_encrypted TEXT NOT NULL DEFAULT '',
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    -- Series y Correlativos Fiscales / Internos con control atómico
    CREATE TABLE IF NOT EXISTS document_series (
      id TEXT PRIMARY KEY,
      doc_type TEXT NOT NULL,
      series TEXT NOT NULL,
      current_correlative INTEGER NOT NULL DEFAULT 0,
      active INTEGER NOT NULL DEFAULT 1,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(doc_type, series)
    );

    -- Comprobantes Electrónicos (SUNAT) y Notas de Venta Internas
    CREATE TABLE IF NOT EXISTS electronic_documents (
      id TEXT PRIMARY KEY,
      sale_id TEXT NOT NULL,
      parent_document_id TEXT,
      doc_type TEXT NOT NULL,
      series TEXT NOT NULL,
      correlative INTEGER NOT NULL,
      full_number TEXT NOT NULL,
      issue_date TEXT NOT NULL,
      customer_doc_type TEXT NOT NULL DEFAULT '0',
      customer_doc_number TEXT NOT NULL DEFAULT '00000000',
      customer_name TEXT NOT NULL DEFAULT 'CLIENTES VARIOS',
      customer_address TEXT NOT NULL DEFAULT '',
      taxable_amount REAL NOT NULL DEFAULT 0,
      igv_amount REAL NOT NULL DEFAULT 0,
      total_amount REAL NOT NULL DEFAULT 0,
      igv_rate REAL NOT NULL DEFAULT 0.18,
      status TEXT NOT NULL DEFAULT 'LOCAL_ONLY',
      provider_code TEXT NOT NULL DEFAULT 'NULL',
      hash_code TEXT NOT NULL DEFAULT '',
      qr_string TEXT NOT NULL DEFAULT '',
      sunat_response_code TEXT NOT NULL DEFAULT '',
      sunat_description TEXT NOT NULL DEFAULT '',
      pdf_url TEXT NOT NULL DEFAULT '',
      xml_url TEXT NOT NULL DEFAULT '',
      cdr_url TEXT NOT NULL DEFAULT '',
      retry_count INTEGER NOT NULL DEFAULT 0,
      next_retry_at TEXT,
      last_error TEXT NOT NULL DEFAULT '',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(doc_type, series, correlative)
    );

    CREATE INDEX IF NOT EXISTS idx_edocs_sale_id ON electronic_documents(sale_id);
    CREATE INDEX IF NOT EXISTS idx_edocs_status ON electronic_documents(status);
    CREATE INDEX IF NOT EXISTS idx_edocs_full_number ON electronic_documents(full_number);

    -- Guías de Remisión Electrónicas Remitente (09 - GRE APISUNAT /api/v3/dispatches)
    CREATE TABLE IF NOT EXISTS dispatch_guides (
      id TEXT PRIMARY KEY,
      series TEXT NOT NULL,
      correlative INTEGER NOT NULL,
      full_number TEXT NOT NULL,
      issue_date TEXT NOT NULL,
      transfer_date TEXT NOT NULL,
      reason_code TEXT NOT NULL DEFAULT '01',
      transport_mode TEXT NOT NULL DEFAULT '02',
      recipient_doc_type TEXT NOT NULL DEFAULT '6',
      recipient_doc_number TEXT NOT NULL DEFAULT '',
      recipient_name TEXT NOT NULL DEFAULT '',
      origin_ubigeo TEXT NOT NULL DEFAULT '',
      origin_address TEXT NOT NULL DEFAULT '',
      dest_ubigeo TEXT NOT NULL DEFAULT '',
      dest_address TEXT NOT NULL DEFAULT '',
      gross_weight REAL NOT NULL DEFAULT 1,
      packages_count INTEGER NOT NULL DEFAULT 1,
      status TEXT NOT NULL DEFAULT 'LOCAL_ONLY',
      hash_code TEXT NOT NULL DEFAULT '',
      pdf_url TEXT NOT NULL DEFAULT '',
      xml_url TEXT NOT NULL DEFAULT '',
      cdr_url TEXT NOT NULL DEFAULT '',
      sunat_description TEXT NOT NULL DEFAULT '',
      related_document_id TEXT NOT NULL DEFAULT '',
      related_document_number TEXT NOT NULL DEFAULT '',
      payload_json TEXT NOT NULL DEFAULT '{}',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(series, correlative)
    );

    -- Directorio / Caché Local Verificada de Clientes (DNI / RUC) para no repetir consultas externas
    CREATE TABLE IF NOT EXISTS fiscal_directory (
      doc_type TEXT NOT NULL,
      doc_number TEXT NOT NULL,
      name TEXT NOT NULL DEFAULT '',
      address TEXT NOT NULL DEFAULT '',
      ubigeo TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT '',
      condition TEXT NOT NULL DEFAULT '',
      source TEXT NOT NULL DEFAULT 'MANUAL',
      verified INTEGER NOT NULL DEFAULT 0,
      fetched_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (doc_type, doc_number)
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

    // Garantizar siempre un usuario técnico MASTER_TECH idempotente para configuración fiscal y restauración
    const masterTechCount = db
      .prepare("SELECT COUNT(*) as count FROM staff_users WHERE role = 'master_tech' AND is_active = 1")
      .get() as { count: number };
    if (!masterTechCount || masterTechCount.count === 0) {
      const masterTechPin = (process.env.MASTER_TECH_DEFAULT_PIN || '999999').trim();
      db.prepare(
        'INSERT OR REPLACE INTO staff_users (id, name, role, pin_hash, is_active) VALUES (?, ?, ?, ?, 1)'
      ).run('usr-master-tech', 'Soporte Técnico Master', 'master_tech', hashPin(masterTechPin));
    }

    const secRow = db.prepare('SELECT id FROM security_config WHERE id = ?').get('current');
    if (!secRow) {
      const initialRequire = process.env.REQUIRE_AUTH === 'true' ? 1 : 0;
      db.prepare('INSERT INTO security_config (id, require_auth) VALUES (?, ?)').run('current', initialRequire);
    }

    // Sembrar configuración fiscal inicial en modo interno seguro (NULL) heredando datos básicos de company_config si existen
    const fiscalRow = db.prepare('SELECT id FROM fiscal_config WHERE id = ?').get('current');
    if (!fiscalRow) {
      let initRuc = '';
      let initRazon = '';
      let initComercial = '';
      let initDir = '';
      try {
        const compRow = db.prepare('SELECT data FROM company_config WHERE id = ?').get('current') as
          | { data: string }
          | undefined;
        if (compRow?.data) {
          const parsedComp = JSON.parse(compRow.data);
          initRuc = String(parsedComp.ruc || '').trim();
          initRazon = String(parsedComp.businessName || '').trim();
          initComercial = String(parsedComp.tradeName || '').trim();
          initDir = String(parsedComp.address || '').trim();
        }
      } catch {
        // continuar con valores vacíos si company_config aún no existe
      }
      db.prepare(`
        INSERT INTO fiscal_config
        (id, ruc, razon_social, nombre_comercial, direccion_fiscal, ubigeo, tax_regime, igv_rate, billing_mode, provider_code, api_url, api_token_encrypted, environment, needs_correlative_resync, is_locked_by_master, feature_flags)
        VALUES ('current', ?, ?, ?, ?, '', 'GENERAL', 0.18, 'INTERNAL_ONLY', 'NULL', '', '', 'SANDBOX', 0, 1, '{}')
      `).run(initRuc, initRazon, initComercial, initDir);
    } else {
      // Migración idempotente para bases existentes sin columna tax_regime o feature_flags
      const fiscalCols = db.prepare('PRAGMA table_info(fiscal_config)').all() as Array<{ name: string }>;
      if (!fiscalCols.some(c => c.name === 'tax_regime')) {
        db.prepare("ALTER TABLE fiscal_config ADD COLUMN tax_regime TEXT NOT NULL DEFAULT 'GENERAL'").run();
      }
      if (!fiscalCols.some(c => c.name === 'feature_flags')) {
        db.prepare("ALTER TABLE fiscal_config ADD COLUMN feature_flags TEXT NOT NULL DEFAULT '{}'").run();
      }
      if (!fiscalCols.some(c => c.name === 'padron_provider')) {
        db.prepare("ALTER TABLE fiscal_config ADD COLUMN padron_provider TEXT NOT NULL DEFAULT 'LOCAL_ONLY'").run();
      }
      if (!fiscalCols.some(c => c.name === 'padron_token_encrypted')) {
        db.prepare("ALTER TABLE fiscal_config ADD COLUMN padron_token_encrypted TEXT NOT NULL DEFAULT ''").run();
      }
      if (!fiscalCols.some(c => c.name === 'allow_internal_ticket_roles')) {
        db.prepare(
          `ALTER TABLE fiscal_config ADD COLUMN allow_internal_ticket_roles TEXT NOT NULL DEFAULT '["admin","master_tech"]'`
        ).run();
      }
      if (!fiscalCols.some(c => c.name === 'nrus_category')) {
        db.prepare('ALTER TABLE fiscal_config ADD COLUMN nrus_category INTEGER NOT NULL DEFAULT 1').run();
      }
      // Inferir MYPE si tenía igv_rate ~0.10 o 0.105 heredado de versión previa
      db.prepare(
        "UPDATE fiscal_config SET tax_regime = 'MYPE_RESTAURANTE' WHERE tax_regime = 'GENERAL' AND igv_rate > 0.05 AND igv_rate < 0.15"
      ).run();
    }

    // Migración idempotente para dispatch_guides (vinculación con comprobante origen)
    const dispatchCols = db.prepare('PRAGMA table_info(dispatch_guides)').all() as Array<{ name: string }>;
    if (!dispatchCols.some(c => c.name === 'related_document_id')) {
      db.prepare("ALTER TABLE dispatch_guides ADD COLUMN related_document_id TEXT NOT NULL DEFAULT ''").run();
    }
    if (!dispatchCols.some(c => c.name === 'related_document_number')) {
      db.prepare("ALTER TABLE dispatch_guides ADD COLUMN related_document_number TEXT NOT NULL DEFAULT ''").run();
    }

    // Migración idempotente para fiscal_directory (soporte de ubigeo en caché)
    const dirCols = db.prepare('PRAGMA table_info(fiscal_directory)').all() as Array<{ name: string }>;
    if (!dirCols.some(c => c.name === 'ubigeo')) {
      db.prepare("ALTER TABLE fiscal_directory ADD COLUMN ubigeo TEXT NOT NULL DEFAULT ''").run();
    }

    // Migración idempotente para electronic_documents (anulación pendiente y payload de depuración capa 01)
    const edocCols = db.prepare('PRAGMA table_info(electronic_documents)').all() as Array<{ name: string }>;
    if (!edocCols.some(c => c.name === 'void_reference_id')) {
      db.prepare("ALTER TABLE electronic_documents ADD COLUMN void_reference_id TEXT NOT NULL DEFAULT ''").run();
    }
    if (!edocCols.some(c => c.name === 'debug_payload_json')) {
      db.prepare("ALTER TABLE electronic_documents ADD COLUMN debug_payload_json TEXT NOT NULL DEFAULT ''").run();
    }

    // Sembrar series estándar si no existen (idempotente para BD existentes)
    const insSeries = db.prepare(
      'INSERT OR IGNORE INTO document_series (id, doc_type, series, current_correlative, active) VALUES (?, ?, ?, 0, 1)'
    );
    insSeries.run('ser-t001', '00', 'T001');
    insSeries.run('ser-b001', '03', 'B001');
    insSeries.run('ser-f001', '01', 'F001');
    insSeries.run('ser-bc01', '07', 'BC01');
    insSeries.run('ser-fc01', '07', 'FC01');
    insSeries.run('ser-bd01', '08', 'BD01');
    insSeries.run('ser-fd01', '08', 'FD01');
    // En GRE Remitente API (09) la serie válida inicia con T (ej. T001); EG01 es solo Portal SOL
    db.prepare("UPDATE document_series SET active = 0 WHERE doc_type = '09' AND series = 'EG01'").run();
    insSeries.run('ser-gre-t001', '09', 'T001');
  } catch (err) {
    console.error('Error inicializando configuración de seguridad:', err);
  }
}

