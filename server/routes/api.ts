import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { db, dbPath } from '../db/database.js';
import { Server } from 'socket.io';
import { hashPin, signToken, verifyPin, verifyToken, type AuthUserPayload, type StaffRole } from '../auth/authService.js';

function isAuthRequired(): boolean {
  const row = db.prepare('SELECT require_auth FROM security_config WHERE id = ?').get('current') as
    | { require_auth: number }
    | undefined;
  return Boolean(row?.require_auth);
}

function extractBearerToken(req: express.Request): string {
  const auth = req.headers.authorization || '';
  if (auth.startsWith('Bearer ')) {
    return auth.slice(7).trim();
  }
  return '';
}

function requireRoles(roles: StaffRole[]): express.RequestHandler {
  return (req, res, next) => {
    if (!isAuthRequired()) return next();
    const user = (req as any).user as AuthUserPayload | undefined;
    if (!user) {
      return res.status(401).json({ error: 'Sesión expirada o PIN requerido.' });
    }
    if (!roles.includes(user.role)) {
      return res.status(403).json({ error: 'Tu rol actual no tiene permisos para esta acción administrativa.' });
    }
    return next();
  };
}

export function createApiRouter(io: Server) {
  const router = express.Router();

  // 0. Rutas públicas de autenticación con PIN
  router.get('/auth/status', (req, res) => {
    try {
      const requireAuth = isAuthRequired();
      const token = extractBearerToken(req);
      const user = token ? verifyToken(token) : null;
      res.json({
        requireAuth,
        authenticated: Boolean(user),
        user: user ? { id: user.id, name: user.name, role: user.role } : null
      });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  router.post('/auth/login', (req, res) => {
    try {
      const pin = String(req.body?.pin || '').trim();
      if (!pin) {
        return res.status(400).json({ error: 'Ingresa tu PIN de acceso.' });
      }
      const users = db
        .prepare('SELECT id, name, role, pin_hash FROM staff_users WHERE is_active = 1')
        .all() as Array<{ id: string; name: string; role: StaffRole; pin_hash: string }>;

      const matched = users.find(u => verifyPin(pin, u.pin_hash));
      if (!matched) {
        return res.status(401).json({ error: 'PIN incorrecto o usuario desactivado.' });
      }

      const token = signToken({ id: matched.id, name: matched.name, role: matched.role });
      res.json({
        token,
        user: { id: matched.id, name: matched.name, role: matched.role }
      });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // Middleware de protección global sobre /api/* cuando require_auth está activo
  router.use((req, res, next) => {
    const token = extractBearerToken(req);
    const user = token ? verifyToken(token) : null;
    if (user) {
      (req as any).user = user;
    }
    if (!isAuthRequired()) {
      return next();
    }
    if (!user) {
      return res.status(401).json({ error: 'No autorizado. Ingresa tu PIN para continuar.' });
    }
    return next();
  });

  // 1. Obtener estado inicial consolidado para la aplicación
  router.get('/bootstrap', (req, res) => {
    try {
      const companyConfigRow = db.prepare('SELECT data FROM company_config WHERE id = ?').get('current') as { data: string } | undefined;
      const tablesConfigRow = db.prepare('SELECT data FROM tables_config WHERE id = ?').get('current') as { data: string } | undefined;
      const menuConfigRow = db.prepare('SELECT data FROM menu_config WHERE id = ?').get('current') as { data: string } | undefined;
      const tablesConfig: any[] = tablesConfigRow ? JSON.parse(tablesConfigRow.data) : [];

      const ingredientsRows = db.prepare('SELECT * FROM ingredients').all() as any[];
      const ingredients = ingredientsRows.map(row => ({
        id: row.id,
        code: row.code,
        name: row.name,
        itemType: row.item_type,
        category: row.category,
        icon: row.icon || undefined,
        unit: row.unit,
        stock: row.stock,
        minStock: row.min_stock,
        costPerUnit: row.cost_per_unit,
        isTaxAffected: Boolean(row.is_tax_affected),
        batches: JSON.parse(row.batches || '[]'),
        isIntermediateRecipe: Boolean(row.is_intermediate_recipe),
        recipeId: row.recipe_id
      }));

      const activeTablesRows = db.prepare('SELECT * FROM active_tables').all() as any[];
      const configuredIds = new Set<string>(tablesConfig.map(t => t.id));
      const delOrphanStmt = db.prepare('DELETE FROM active_tables WHERE table_id = ?');
      const insertMissingStmt = db.prepare(`
        INSERT OR IGNORE INTO active_tables
        (table_id, table_name, status, order_id, total, customer_name, enable_disposables, manual_disposables, items, sent_to_kitchen_at, merged_parent_id, merged_children, updated_at)
        VALUES (?, ?, 'libre', NULL, 0, '', ?, '[]', '[]', NULL, NULL, '[]', CURRENT_TIMESTAMP)
      `);

      const configNameById = new Map<string, string>(tablesConfig.map(t => [t.id, t.numberName]));
      const activeById = new Map<string, any>();
      activeTablesRows.forEach(row => {
        const parsedItems = JSON.parse(row.items || '[]');
        const isConfigured = configuredIds.has(row.table_id);
        const isDynamicTakeout = String(row.table_id).startsWith('llevar-');
        if (!isConfigured && !isDynamicTakeout && row.status === 'libre' && parsedItems.length === 0) {
          delOrphanStmt.run(row.table_id);
          return;
        }
        const parsedChildren: string[] = JSON.parse(row.merged_children || '[]').filter((cid: string) =>
          configuredIds.has(cid)
        );
        activeById.set(row.table_id, {
          tableId: row.table_id,
          tableName: row.table_name,
          status: row.status,
          orderId: row.order_id,
          total: row.total,
          customerName: row.customer_name,
          enableDisposables: Boolean(row.enable_disposables),
          manualDisposables: JSON.parse(row.manual_disposables || '[]'),
          items: parsedItems,
          sentToKitchenAt: row.sent_to_kitchen_at,
          mergedParentId: row.merged_parent_id && configuredIds.has(row.merged_parent_id) ? row.merged_parent_id : undefined,
          mergedChildren: parsedChildren
        });
      });

      const activeTables: any[] = [];
      tablesConfig.forEach(tc => {
        const existing = activeById.get(tc.id);
        if (existing) {
          const validChildren: string[] = Array.isArray(existing.mergedChildren) ? existing.mergedChildren : [];
          const resolvedName =
            validChildren.length > 0
              ? [tc.numberName, ...validChildren.map(cid => configNameById.get(cid) || cid)].join(' + ')
              : tc.numberName;
          activeTables.push({ ...existing, tableName: resolvedName });
          activeById.delete(tc.id);
        } else {
          const isTakeoutZone = tc.zone === 'llevar';
          insertMissingStmt.run(tc.id, tc.numberName, isTakeoutZone ? 1 : 0);
          activeTables.push({
            tableId: tc.id,
            tableName: tc.numberName,
            status: 'libre',
            orderId: null,
            total: 0,
            customerName: '',
            enableDisposables: isTakeoutZone,
            manualDisposables: [],
            items: [],
            sentToKitchenAt: null,
            mergedParentId: undefined,
            mergedChildren: []
          });
        }
      });

      // Agregar pedidos dinámicos para llevar o mesas huérfanas con comanda abierta
      activeById.forEach(rem => {
        if (String(rem.tableId).startsWith('llevar-') || rem.status !== 'libre' || rem.items.length > 0) {
          activeTables.push(rem);
        }
      });

      const ordersRows = db.prepare('SELECT data FROM sales_orders ORDER BY created_at DESC LIMIT 500').all() as { data: string }[];
      const orders = ordersRows.map(r => JSON.parse(r.data));

      const invoicesRows = db.prepare('SELECT data FROM purchase_invoices ORDER BY register_date DESC').all() as { data: string }[];
      const detailedInvoices = invoicesRows.map(r => JSON.parse(r.data));

      const poRows = db.prepare('SELECT data FROM purchase_orders ORDER BY created_at DESC').all() as { data: string }[];
      const purchaseOrders = poRows.map(r => JSON.parse(r.data));

      const toppingsRows = db.prepare('SELECT data FROM toppings_master').all() as { data: string }[];
      const toppingsMaster = toppingsRows.map(r => JSON.parse(r.data));

      const combosRows = db.prepare('SELECT data FROM combos WHERE is_active = 1').all() as { data: string }[];
      const combos = combosRows.map(r => JSON.parse(r.data));

      const suppliersRows = db.prepare('SELECT * FROM suppliers').all() as any[];
      const suppliers = suppliersRows.map(r => ({
        id: r.id,
        ruc: r.ruc,
        name: r.name,
        category: r.category,
        contact: r.contact,
        phone: r.phone,
        email: r.email,
        address: r.address,
        paymentCondition: r.payment_condition,
        isActive: Boolean(r.is_active)
      }));

      const wastesRows = db.prepare('SELECT * FROM wastes ORDER BY date DESC').all() as any[];
      const wastes = wastesRows.map(r => ({
        id: r.id,
        date: r.date,
        ingredientId: r.ingredient_id,
        ingredientName: r.ingredient_name,
        quantity: r.quantity,
        unit: r.unit,
        cost: r.cost,
        reason: r.reason,
        responsible: r.responsible,
        notes: r.notes
      }));

      const prodRows = db.prepare('SELECT data FROM production_orders ORDER BY created_at DESC').all() as { data: string }[];
      const productionOrders = prodRows.map(r => JSON.parse(r.data));

      const categoriesRows = db.prepare('SELECT name FROM custom_categories').all() as { name: string }[];
      const customCategories = categoriesRows.map(c => c.name);

      const ingCatRows = db.prepare('SELECT * FROM ingredient_categories ORDER BY label ASC').all() as any[];
      const ingredientCategories = ingCatRows.map(c => ({
        id: c.id,
        name: c.name,
        label: c.label,
        icon: c.icon || '🏷️',
        defaultUnit: c.default_unit || 'und',
        defaultQty: Number(c.default_qty) || 1,
        isSlotCategory: Boolean(c.is_slot_category)
      }));

      const cashShiftsRows = db.prepare('SELECT data FROM cash_shifts ORDER BY opened_at DESC').all() as { data: string }[];
      const cashShifts = cashShiftsRows.map(r => JSON.parse(r.data));

      res.json({
        companyConfig: companyConfigRow ? JSON.parse(companyConfigRow.data) : null,
        tablesConfig,
        menuConfig: menuConfigRow ? JSON.parse(menuConfigRow.data) : null,
        ingredients,
        activeTables,
        orders,
        detailedInvoices,
        purchaseOrders,
        toppingsMaster,
        combos,
        suppliers,
        wastes,
        productionOrders,
        customCategories,
        ingredientCategories,
        cashShifts
      });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // 2. Actualizar configuración de la empresa
  router.post('/company-config', requireRoles(['admin']), (req, res) => {
    try {
      const config = req.body;
      db.prepare('INSERT OR REPLACE INTO company_config (id, data, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP)').run(
        'current',
        JSON.stringify(config)
      );
      io.emit('company_config:updated', config);
      res.json({ success: true, config });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // 3. Guardar menú / recetas
  router.post('/menu-config', requireRoles(['admin']), (req, res) => {
    try {
      const menu = req.body;
      db.prepare('INSERT OR REPLACE INTO menu_config (id, data, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP)').run(
        'current',
        JSON.stringify(menu)
      );
      io.emit('menu:updated', menu);
      res.json({ success: true, menu });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // 4. Actualizar insumos completos o lote (persistencia estricta en SQLite)
  router.post('/ingredients', (req, res) => {
    try {
      if (!Array.isArray(req.body)) {
        return res.status(400).json({ error: 'Se esperaba un arreglo válido de insumos.' });
      }
      const ingredients = req.body as any[];
      const stmt = db.prepare(`
        INSERT OR REPLACE INTO ingredients 
        (id, code, name, item_type, category, icon, unit, stock, min_stock, cost_per_unit, is_tax_affected, batches, is_intermediate_recipe, recipe_id, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
      `);

      const tx = db.transaction(() => {
        const currentIds = ingredients.map(i => i.id);
        if (currentIds.length > 0) {
          const placeholders = currentIds.map(() => '?').join(',');
          db.prepare(`DELETE FROM ingredients WHERE id NOT IN (${placeholders})`).run(...currentIds);
        } else {
          db.prepare('DELETE FROM ingredients').run();
        }
        ingredients.forEach(ing => {
          stmt.run(
            ing.id,
            ing.code || '',
            ing.name,
            ing.itemType,
            ing.category || '',
            ing.icon || null,
            ing.unit,
            ing.stock,
            ing.minStock,
            ing.costPerUnit,
            ing.isTaxAffected ? 1 : 0,
            JSON.stringify(ing.batches || []),
            ing.isIntermediateRecipe ? 1 : 0,
            ing.recipeId || null
          );
        });
      });

      tx();
      io.emit('ingredients:updated', ingredients);
      res.json({ success: true, count: ingredients.length });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // 5. Mesas y pedidos en vivo (Sincronización KDS y Salón)
  router.post('/tables', (req, res) => {
    try {
      if (!Array.isArray(req.body)) {
        return res.status(400).json({ error: 'Se esperaba un arreglo válido de mesas.' });
      }
      const tables = req.body as any[];
      const senderSocketId = req.headers['x-socket-id'] as string | undefined;

      const stmt = db.prepare(`
        INSERT OR REPLACE INTO active_tables 
        (table_id, table_name, status, order_id, total, customer_name, enable_disposables, manual_disposables, items, sent_to_kitchen_at, merged_parent_id, merged_children, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
      `);

      const tx = db.transaction(() => {
        const currentIds = tables.map(t => t.tableId);
        if (currentIds.length > 0) {
          const placeholders = currentIds.map(() => '?').join(',');
          db.prepare(`DELETE FROM active_tables WHERE table_id NOT IN (${placeholders})`).run(...currentIds);
        } else {
          db.prepare('DELETE FROM active_tables').run();
        }
        tables.forEach(t => {
          stmt.run(
            t.tableId,
            t.tableName,
            t.status,
            t.orderId || null,
            t.total || 0,
            t.customerName || '',
            t.enableDisposables ? 1 : 0,
            JSON.stringify(t.manualDisposables || []),
            JSON.stringify(t.items || []),
            t.sentToKitchenAt || null,
            t.mergedParentId || null,
            JSON.stringify(t.mergedChildren || [])
          );
        });
      });

      tx();

      // Emitir solo a los DEMÁS dispositivos si conocemos al remitente; si no, a todos
      if (senderSocketId && io.sockets.sockets.has(senderSocketId)) {
        io.sockets.sockets.get(senderSocketId)?.broadcast.emit('tables:updated', tables);
      } else {
        io.emit('tables:updated', tables);
      }

      res.json({ success: true });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // 5b. Actualización atómica de una sola mesa (evita colisiones entre tablets concurrentes)
  router.patch('/tables/:tableId', (req, res) => {
    try {
      const { tableId } = req.params;
      const t = req.body;
      if (!t || typeof t !== 'object' || Array.isArray(t)) {
        return res.status(400).json({ error: 'Se esperaba un objeto de mesa válido.' });
      }
      const senderSocketId = req.headers['x-socket-id'] as string | undefined;

      let orderedTables: any[] = [];
      const tx = db.transaction(() => {
        db.prepare(`
          INSERT OR REPLACE INTO active_tables
          (table_id, table_name, status, order_id, total, customer_name, enable_disposables, manual_disposables, items, sent_to_kitchen_at, merged_parent_id, merged_children, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
        `).run(
          tableId,
          t.tableName || tableId,
          t.status || 'libre',
          t.orderId || null,
          Number(t.total) || 0,
          t.customerName || '',
          t.enableDisposables ? 1 : 0,
          JSON.stringify(t.manualDisposables || []),
          JSON.stringify(t.items || []),
          t.sentToKitchenAt || null,
          t.mergedParentId || null,
          JSON.stringify(t.mergedChildren || [])
        );

        const tablesConfigRow = db.prepare('SELECT data FROM tables_config WHERE id = ?').get('current') as
          | { data: string }
          | undefined;
        const tablesConfig: any[] = tablesConfigRow ? JSON.parse(tablesConfigRow.data) : [];
        const configuredIds = new Set<string>(tablesConfig.map(tc => tc.id));
        const configNameById = new Map<string, string>(tablesConfig.map(tc => [tc.id, tc.numberName]));

        const rows = db.prepare('SELECT * FROM active_tables').all() as any[];
        const rowMap = new Map<string, any>();
        rows.forEach(row => {
          const validChildren: string[] = JSON.parse(row.merged_children || '[]').filter((cid: string) =>
            configuredIds.has(cid)
          );
          rowMap.set(row.table_id, {
            tableId: row.table_id,
            tableName: row.table_name,
            status: row.status,
            orderId: row.order_id,
            total: row.total,
            customerName: row.customer_name,
            enableDisposables: Boolean(row.enable_disposables),
            manualDisposables: JSON.parse(row.manual_disposables || '[]'),
            items: JSON.parse(row.items || '[]'),
            sentToKitchenAt: row.sent_to_kitchen_at,
            mergedParentId: row.merged_parent_id && configuredIds.has(row.merged_parent_id) ? row.merged_parent_id : undefined,
            mergedChildren: validChildren
          });
        });

        tablesConfig.forEach(tc => {
          const existing = rowMap.get(tc.id);
          if (existing) {
            const validChildren: string[] = existing.mergedChildren || [];
            const resolvedName =
              validChildren.length > 0
                ? [tc.numberName, ...validChildren.map(cid => configNameById.get(cid) || cid)].join(' + ')
                : tc.numberName;
            orderedTables.push({ ...existing, tableName: resolvedName });
            rowMap.delete(tc.id);
          }
        });

        rowMap.forEach(rem => {
          if (String(rem.tableId).startsWith('llevar-') || rem.status !== 'libre' || rem.items.length > 0) {
            orderedTables.push(rem);
          }
        });
      });

      tx();

      if (senderSocketId && io.sockets.sockets.has(senderSocketId)) {
        io.sockets.sockets.get(senderSocketId)?.broadcast.emit('tables:updated', orderedTables);
      } else {
        io.emit('tables:updated', orderedTables);
      }

      res.json({ success: true });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // 6. Registro de ventas / cobro de comanda
  router.post('/orders', (req, res) => {
    try {
      const order = req.body;
      db.prepare(`
        INSERT OR REPLACE INTO sales_orders 
        (id, ticket_number, table_id, table_name, created_at, total, subtotal, tax, total_food_cost, payment_method, customer_name, order_type, status, data)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        order.id,
        order.ticketNumber,
        order.tableId || null,
        order.tableName || null,
        order.createdAt,
        order.total,
        order.subtotal,
        order.tax,
        order.totalFoodCost,
        order.paymentMethod,
        order.customerName || '',
        order.orderType,
        order.status || 'completado',
        JSON.stringify(order)
      );

      io.emit('order:created', order);
      res.json({ success: true, order });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // 7. Registro de compras / facturas de proveedores
  router.post('/invoices', (req, res) => {
    try {
      const inv = req.body;
      db.prepare(`
        INSERT OR REPLACE INTO purchase_invoices 
        (id, code_number, register_date, purchase_date, document_type, series, number, supplier, subtotal, taxable_operation, unaffected_operation, taxes, total, status, data)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        inv.id,
        inv.codeNumber,
        inv.registerDate,
        inv.purchaseDate,
        inv.documentType,
        inv.series,
        inv.number,
        inv.supplier,
        inv.subtotal,
        inv.taxableOperation,
        inv.unaffectedOperation,
        inv.taxes,
        inv.total,
        inv.status,
        JSON.stringify(inv)
      );

      io.emit('invoice:created', inv);
      res.json({ success: true, invoice: inv });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // 8. Proveedores
  router.post('/suppliers', requireRoles(['admin', 'caja']), (req, res) => {
    try {
      if (!Array.isArray(req.body)) {
        return res.status(400).json({ error: 'Se esperaba un arreglo válido de proveedores.' });
      }
      const suppliers = req.body as any[];
      const stmt = db.prepare(`
        INSERT OR REPLACE INTO suppliers 
        (id, ruc, name, category, contact, phone, email, address, payment_condition, is_active)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);

      const tx = db.transaction(() => {
        suppliers.forEach(s => {
          stmt.run(
            s.id,
            s.ruc || '',
            s.name,
            s.category || '',
            s.contact || '',
            s.phone || '',
            s.email || '',
            s.address || '',
            s.paymentCondition || '',
            s.isActive ? 1 : 0
          );
        });
      });

      tx();
      io.emit('suppliers:updated', suppliers);
      res.json({ success: true });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // 9. Mermas
  router.post('/wastes', (req, res) => {
    try {
      const w = req.body;
      db.prepare(`
        INSERT OR REPLACE INTO wastes 
        (id, date, ingredient_id, ingredient_name, quantity, unit, cost, reason, responsible, notes)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        w.id,
        w.date,
        w.ingredientId,
        w.ingredientName,
        w.quantity,
        w.unit,
        w.cost,
        w.reason,
        w.responsible,
        w.notes || ''
      );

      io.emit('waste:created', w);
      res.json({ success: true, waste: w });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // 10. Órdenes de Producción (Mise en Place / Subrecetas)
  router.post('/production-orders', (req, res) => {
    try {
      const op = req.body;
      db.prepare(`
        INSERT OR REPLACE INTO production_orders 
        (id, data, created_at)
        VALUES (?, ?, CURRENT_TIMESTAMP)
      `).run(op.id, JSON.stringify(op));

      io.emit('production_order:created', op);
      res.json({ success: true, order: op });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  router.delete('/production-orders/:id', (req, res) => {
    try {
      const { id } = req.params;
      db.prepare('DELETE FROM production_orders WHERE id = ?').run(id);
      io.emit('production_order:deleted', id);
      res.json({ success: true });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // 11. Configuración de Mesas del Local
  router.post('/tables-config', requireRoles(['admin']), (req, res) => {
    try {
      if (!Array.isArray(req.body)) {
        return res.status(400).json({ error: 'Se esperaba un arreglo válido de configuración de mesas.' });
      }
      const tablesConfig = req.body as any[];
      const configuredIds = new Set<string>(tablesConfig.map(t => t.id));
      let syncedActiveTables: any[] = [];

      const tx = db.transaction(() => {
        db.prepare('INSERT OR REPLACE INTO tables_config (id, data, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP)').run(
          'current',
          JSON.stringify(tablesConfig)
        );

        const existingRows = db.prepare('SELECT * FROM active_tables').all() as any[];
        const configNameById = new Map<string, string>(tablesConfig.map(t => [t.id, t.numberName]));
        const existingMap = new Map<string, any>();
        const delStmt = db.prepare('DELETE FROM active_tables WHERE table_id = ?');

        existingRows.forEach(row => {
          const parsedItems = JSON.parse(row.items || '[]');
          const isConfigured = configuredIds.has(row.table_id);
          const isDynamic = String(row.table_id).startsWith('llevar-');
          if (!isConfigured && !isDynamic && row.status === 'libre' && parsedItems.length === 0) {
            delStmt.run(row.table_id);
            return;
          }
          const validChildren: string[] = JSON.parse(row.merged_children || '[]').filter((cid: string) =>
            configuredIds.has(cid)
          );
          const validParent = row.merged_parent_id && configuredIds.has(row.merged_parent_id) ? row.merged_parent_id : undefined;
          existingMap.set(row.table_id, {
            tableId: row.table_id,
            tableName: row.table_name,
            status: row.status,
            orderId: row.order_id,
            total: row.total,
            customerName: row.customer_name,
            enableDisposables: Boolean(row.enable_disposables),
            manualDisposables: JSON.parse(row.manual_disposables || '[]'),
            items: parsedItems,
            sentToKitchenAt: row.sent_to_kitchen_at,
            mergedParentId: validParent,
            mergedChildren: validChildren
          });
        });

        const updMergeStmt = db.prepare(
          'UPDATE active_tables SET table_name = ?, merged_parent_id = ?, merged_children = ?, updated_at = CURRENT_TIMESTAMP WHERE table_id = ?'
        );
        const insStmt = db.prepare(`
          INSERT OR REPLACE INTO active_tables
          (table_id, table_name, status, order_id, total, customer_name, enable_disposables, manual_disposables, items, sent_to_kitchen_at, merged_parent_id, merged_children, updated_at)
          VALUES (?, ?, 'libre', NULL, 0, '', ?, '[]', '[]', NULL, NULL, '[]', CURRENT_TIMESTAMP)
        `);

        const ordered: any[] = [];
        tablesConfig.forEach(tc => {
          const ex = existingMap.get(tc.id);
          if (ex) {
            const validChildren: string[] = Array.isArray(ex.mergedChildren) ? ex.mergedChildren : [];
            const resolvedName =
              validChildren.length > 0
                ? [tc.numberName, ...validChildren.map(cid => configNameById.get(cid) || cid)].join(' + ')
                : tc.numberName;
            updMergeStmt.run(resolvedName, ex.mergedParentId || null, JSON.stringify(validChildren), tc.id);
            ex.tableName = resolvedName;
            ordered.push(ex);
            existingMap.delete(tc.id);
          } else {
            const isTakeoutZone = tc.zone === 'llevar';
            insStmt.run(tc.id, tc.numberName, isTakeoutZone ? 1 : 0);
            ordered.push({
              tableId: tc.id,
              tableName: tc.numberName,
              status: 'libre',
              orderId: null,
              total: 0,
              customerName: '',
              enableDisposables: isTakeoutZone,
              manualDisposables: [],
              items: [],
              sentToKitchenAt: null,
              mergedParentId: undefined,
              mergedChildren: []
            });
          }
        });

        existingMap.forEach(rem => ordered.push(rem));
        syncedActiveTables = ordered;
      });

      tx();
      io.emit('tables_config:updated', tablesConfig);
      io.emit('tables:updated', syncedActiveTables);
      res.json({ success: true });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // 12. Maestro de Toppings y Adicionales
  router.post('/toppings-master', (req, res) => {
    try {
      if (!Array.isArray(req.body)) {
        return res.status(400).json({ error: 'Se esperaba un arreglo válido de toppings.' });
      }
      const toppings = req.body as any[];
      const stmt = db.prepare(`
        INSERT OR REPLACE INTO toppings_master 
        (id, name, category, price, cost, data, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
      `);
      const tx = db.transaction(() => {
        const ids = toppings.map(t => t.id);
        if (ids.length > 0) {
          const ph = ids.map(() => '?').join(',');
          db.prepare(`DELETE FROM toppings_master WHERE id NOT IN (${ph})`).run(...ids);
        } else {
          db.prepare('DELETE FROM toppings_master').run();
        }
        toppings.forEach(t => {
          stmt.run(t.id, t.name, t.category || '', t.price || 0, t.cost || 0, JSON.stringify(t));
        });
      });
      tx();
      io.emit('toppings:updated', toppings);
      res.json({ success: true });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // 13. Órdenes de Compra (OC)
  router.post('/purchase-orders', (req, res) => {
    try {
      if (!Array.isArray(req.body)) {
        return res.status(400).json({ error: 'Se esperaba un arreglo válido de órdenes de compra.' });
      }
      const orders = req.body as any[];
      const stmt = db.prepare(`
        INSERT OR REPLACE INTO purchase_orders 
        (id, order_number, supplier_id, supplier_name, status, total, data, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `);
      const tx = db.transaction(() => {
        orders.forEach(po => {
          stmt.run(
            po.id,
            po.poNumber || po.orderNumber || '',
            po.supplierId || '',
            po.supplierName || '',
            po.status || 'borrador',
            po.total || 0,
            JSON.stringify(po),
            po.createdAt || new Date().toISOString()
          );
        });
      });
      tx();
      io.emit('purchase_orders:updated', orders);
      res.json({ success: true });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // 14. Combos y Promociones
  router.post('/combos', (req, res) => {
    try {
      if (!Array.isArray(req.body)) {
        return res.status(400).json({ error: 'Se esperaba un arreglo válido de combos.' });
      }
      const combos = req.body as any[];
      const stmt = db.prepare(`
        INSERT OR REPLACE INTO combos 
        (id, sku, name, short_name, price, data, is_active, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `);
      const tx = db.transaction(() => {
        combos.forEach(c => {
          stmt.run(
            c.id,
            c.sku || '',
            c.name,
            c.shortName || '',
            c.price,
            JSON.stringify(c),
            c.isActive ? 1 : 0,
            c.createdAt || new Date().toISOString()
          );
        });
      });
      tx();
      io.emit('combos:updated', combos);
      res.json({ success: true });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // 15. Categorías personalizadas
  router.post('/custom-categories', (req, res) => {
    try {
      if (!Array.isArray(req.body)) {
        return res.status(400).json({ error: 'Se esperaba un arreglo válido de categorías.' });
      }
      const categories = req.body as string[];
      const stmt = db.prepare('INSERT OR REPLACE INTO custom_categories (id, name) VALUES (?, ?)');
      const tx = db.transaction(() => {
        db.prepare('DELETE FROM custom_categories').run();
        categories.forEach(name => {
          const cleanName = String(name).trim();
          if (!cleanName) return;
          const catId = cleanName.toLowerCase().replace(/[^a-z0-9_-]/g, '_');
          stmt.run(catId, cleanName);
        });
      });
      tx();
      io.emit('custom_categories:updated', categories);
      res.json({ success: true });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // 16. Maestro Central de Categorías de Insumos (con control de Slots para Recetas y POS)
  router.get('/ingredient-categories', (_req, res) => {
    try {
      const rows = db.prepare('SELECT * FROM ingredient_categories ORDER BY label ASC').all() as any[];
      const categories = rows.map(c => ({
        id: c.id,
        name: c.name,
        label: c.label,
        icon: c.icon || '🏷️',
        defaultUnit: c.default_unit || 'und',
        defaultQty: Number(c.default_qty) || 1,
        isSlotCategory: Boolean(c.is_slot_category)
      }));
      res.json(categories);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  router.post('/ingredient-categories', (req, res) => {
    try {
      const { id, name, label, icon, defaultUnit, defaultQty, isSlotCategory } = req.body;
      const cleanName = (name || '').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '_');
      const catId = id || cleanName || `cat_${Date.now()}`;
      const catLabel = label || name || 'Nueva Categoría';

      const stmt = db.prepare(`
        INSERT INTO ingredient_categories (id, name, label, icon, default_unit, default_qty, is_slot_category, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
        ON CONFLICT(id) DO UPDATE SET
          name = excluded.name,
          label = excluded.label,
          icon = excluded.icon,
          default_unit = excluded.default_unit,
          default_qty = excluded.default_qty,
          is_slot_category = excluded.is_slot_category,
          updated_at = CURRENT_TIMESTAMP
      `);

      stmt.run(
        catId,
        cleanName || catId,
        catLabel,
        icon || '🏷️',
        defaultUnit || 'und',
        Number(defaultQty) || 1,
        isSlotCategory ? 1 : 0
      );

      const allRows = db.prepare('SELECT * FROM ingredient_categories ORDER BY label ASC').all() as any[];
      const categories = allRows.map(c => ({
        id: c.id,
        name: c.name,
        label: c.label,
        icon: c.icon || '🏷️',
        defaultUnit: c.default_unit || 'und',
        defaultQty: Number(c.default_qty) || 1,
        isSlotCategory: Boolean(c.is_slot_category)
      }));

      io.emit('ingredient_categories:updated', categories);
      res.json({ success: true, category: { id: catId, name: cleanName, label: catLabel, icon, defaultUnit, defaultQty, isSlotCategory: Boolean(isSlotCategory) } });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  router.put('/ingredient-categories/:id', (req, res) => {
    try {
      const { id } = req.params;
      const { name, label, icon, defaultUnit, defaultQty, isSlotCategory } = req.body;

      db.prepare(`
        UPDATE ingredient_categories
        SET name = COALESCE(?, name),
            label = COALESCE(?, label),
            icon = COALESCE(?, icon),
            default_unit = COALESCE(?, default_unit),
            default_qty = COALESCE(?, default_qty),
            is_slot_category = COALESCE(?, is_slot_category),
            updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
      `).run(
        name ? name.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '_') : null,
        label ? label.trim() : null,
        icon ?? null,
        defaultUnit ?? null,
        defaultQty !== undefined ? Number(defaultQty) : null,
        isSlotCategory !== undefined ? (isSlotCategory ? 1 : 0) : null,
        id
      );

      const allRows = db.prepare('SELECT * FROM ingredient_categories ORDER BY label ASC').all() as any[];
      const categories = allRows.map(c => ({
        id: c.id,
        name: c.name,
        label: c.label,
        icon: c.icon || '🏷️',
        defaultUnit: c.default_unit || 'und',
        defaultQty: Number(c.default_qty) || 1,
        isSlotCategory: Boolean(c.is_slot_category)
      }));

      io.emit('ingredient_categories:updated', categories);
      res.json({ success: true });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  router.delete('/ingredient-categories/:id', (req, res) => {
    try {
      const { id } = req.params;
      // Verificar si hay insumos asociados
      const inUse = db.prepare('SELECT count(*) as count FROM ingredients WHERE category = ?').get(id) as { count: number };
      if (inUse && inUse.count > 0) {
        return res.status(400).json({ error: `No se puede eliminar la categoría porque tiene ${inUse.count} insumo(s) asignado(s).` });
      }

      db.prepare('DELETE FROM ingredient_categories WHERE id = ?').run(id);

      const allRows = db.prepare('SELECT * FROM ingredient_categories ORDER BY label ASC').all() as any[];
      const categories = allRows.map(c => ({
        id: c.id,
        name: c.name,
        label: c.label,
        icon: c.icon || '🏷️',
        defaultUnit: c.default_unit || 'und',
        defaultQty: Number(c.default_qty) || 1,
        isSlotCategory: Boolean(c.is_slot_category)
      }));

      io.emit('ingredient_categories:updated', categories);
      res.json({ success: true });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // 17. Gestión de Usuarios / PINs y Seguridad
  router.get('/auth/users', requireRoles(['admin']), (_req, res) => {
    try {
      const rows = db
        .prepare('SELECT id, name, role, is_active, created_at FROM staff_users ORDER BY created_at ASC')
        .all() as any[];
      res.json(
        rows.map(r => ({
          id: r.id,
          name: r.name,
          role: r.role,
          isActive: Boolean(r.is_active),
          createdAt: r.created_at
        }))
      );
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  router.post('/auth/users', requireRoles(['admin']), (req, res) => {
    try {
      const { id, name, role, pin, isActive } = req.body || {};
      const cleanName = String(name || '').trim();
      const validRoles: StaffRole[] = ['admin', 'caja', 'mozo', 'barra'];
      if (!cleanName) {
        return res.status(400).json({ error: 'El nombre del usuario es obligatorio.' });
      }
      if (!validRoles.includes(role)) {
        return res.status(400).json({ error: 'Rol inválido.' });
      }

      const cleanPin = pin !== undefined ? String(pin).trim() : '';
      if (id) {
        const existing = db.prepare('SELECT id, pin_hash FROM staff_users WHERE id = ?').get(id) as
          | { id: string; pin_hash: string }
          | undefined;
        if (existing) {
          if (cleanPin && !/^\d{4,8}$/.test(cleanPin)) {
            return res.status(400).json({ error: 'El PIN debe tener entre 4 y 8 dígitos numéricos.' });
          }
          const nextHash = cleanPin ? hashPin(cleanPin) : existing.pin_hash;
          const activeFlag = isActive !== undefined ? (isActive ? 1 : 0) : 1;
          db.prepare('UPDATE staff_users SET name = ?, role = ?, pin_hash = ?, is_active = ? WHERE id = ?').run(
            cleanName,
            role,
            nextHash,
            activeFlag,
            id
          );
          return res.json({ success: true, id });
        }
      }

      if (!/^\d{4,8}$/.test(cleanPin)) {
        return res.status(400).json({ error: 'Para crear un usuario, ingresa un PIN de 4 a 8 dígitos.' });
      }

      const newId = id || `usr-${Date.now()}`;
      db.prepare('INSERT INTO staff_users (id, name, role, pin_hash, is_active) VALUES (?, ?, ?, ?, ?)').run(
        newId,
        cleanName,
        role,
        hashPin(cleanPin),
        isActive !== undefined ? (isActive ? 1 : 0) : 1
      );
      return res.json({ success: true, id: newId });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  router.delete('/auth/users/:id', requireRoles(['admin']), (req, res) => {
    try {
      const { id } = req.params;
      const target = db.prepare('SELECT id, role, is_active FROM staff_users WHERE id = ?').get(id) as
        | { id: string; role: string; is_active: number }
        | undefined;
      if (!target) {
        return res.status(404).json({ error: 'Usuario no encontrado.' });
      }
      if (target.role === 'admin') {
        const admins = db
          .prepare("SELECT COUNT(*) as count FROM staff_users WHERE role = 'admin' AND is_active = 1 AND id != ?")
          .get(id) as { count: number };
        if (!admins || admins.count === 0) {
          return res.status(400).json({ error: 'Debe quedar al menos un Administrador activo.' });
        }
      }
      db.prepare('DELETE FROM staff_users WHERE id = ?').run(id);
      res.json({ success: true });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  router.post('/auth/config', requireRoles(['admin']), (req, res) => {
    try {
      const requireAuth = Boolean(req.body?.requireAuth);
      db.prepare('INSERT OR REPLACE INTO security_config (id, require_auth, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP)').run(
        'current',
        requireAuth ? 1 : 0
      );
      res.json({ success: true, requireAuth });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // 18. Respaldo seguro en vivo de SQLite (data/backups/)
  router.post('/backup', requireRoles(['admin']), async (_req, res) => {
    try {
      const backupsDir = path.resolve(path.dirname(dbPath), 'backups');
      fs.mkdirSync(backupsDir, { recursive: true });
      const now = new Date();
      const pad = (n: number) => String(n).padStart(2, '0');
      const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}_${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
      const fileName = `erp_backup_${stamp}.sqlite`;
      const targetPath = path.join(backupsDir, fileName);

      await db.backup(targetPath);
      const stat = fs.statSync(targetPath);
      res.json({
        success: true,
        fileName,
        sizeBytes: stat.size,
        createdAt: now.toISOString()
      });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  router.get('/backup/list', requireRoles(['admin']), (_req, res) => {
    try {
      const backupsDir = path.resolve(path.dirname(dbPath), 'backups');
      if (!fs.existsSync(backupsDir)) {
        return res.json([]);
      }
      const files = fs
        .readdirSync(backupsDir)
        .filter(f => f.endsWith('.sqlite'))
        .map(fileName => {
          const stat = fs.statSync(path.join(backupsDir, fileName));
          return {
            fileName,
            sizeBytes: stat.size,
            createdAt: stat.mtime.toISOString()
          };
        })
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .slice(0, 20);
      res.json(files);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // 19. Turnos de Caja y Arqueo Z
  router.post('/cash-shifts', requireRoles(['admin', 'caja']), (req, res) => {
    try {
      const shift = req.body;
      if (!shift || typeof shift !== 'object' || Array.isArray(shift) || !shift.id || !shift.openedAt) {
        return res.status(400).json({ error: 'Se esperaba un objeto de turno de caja válido con id y openedAt.' });
      }
      db.prepare(`
        INSERT OR REPLACE INTO cash_shifts (id, status, opened_at, closed_at, data, updated_at)
        VALUES (?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
      `).run(
        String(shift.id),
        shift.status === 'cerrado' ? 'cerrado' : 'abierto',
        String(shift.openedAt),
        shift.closedAt || null,
        JSON.stringify(shift)
      );

      const rows = db.prepare('SELECT data FROM cash_shifts ORDER BY opened_at DESC').all() as { data: string }[];
      const allShifts = rows.map(r => JSON.parse(r.data));
      io.emit('cashShifts:updated', allShifts);
      res.json({ success: true, shift });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  return router;
}

