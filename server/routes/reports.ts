import express from 'express';
import type { Server } from 'socket.io';
import { getDb } from '../db/database.js';
import type { AuthUserPayload } from '../auth/authService.js';
import { recordAuditEvent } from '../security/auditLogger.js';
import { validateCashShiftPayload } from '../security/validators.js';
import {
  getClientIp,
  mapActiveTableRow,
  mapIngredientCategoryRow,
  parseIngredientMetadata,
  requireRoles
} from './httpHelpers.js';

/**
 * Rutas de arranque consolidado, configuración de empresa y turnos de caja / arqueo Z.
 */
export function createReportsRouter(io: Server) {
  const router = express.Router();

  router.get('/bootstrap', (_req, res) => {
    try {
      const db = getDb();
      const companyConfigRow = db.prepare('SELECT data FROM company_config WHERE id = ?').get('current') as
        | { data: string }
        | undefined;
      const tablesConfigRow = db.prepare('SELECT data FROM tables_config WHERE id = ?').get('current') as
        | { data: string }
        | undefined;
      const menuConfigRow = db.prepare('SELECT data FROM menu_config WHERE id = ?').get('current') as
        | { data: string }
        | undefined;
      const tablesConfig: any[] = tablesConfigRow ? JSON.parse(tablesConfigRow.data) : [];

      const ingredientsRows = db.prepare('SELECT * FROM ingredients').all() as any[];
      const ingredients = ingredientsRows.map(row => {
        const meta = parseIngredientMetadata(row.metadata);
        return {
          id: row.id,
          code: row.code,
          internalCode: meta.internalCode || undefined,
          name: row.name,
          itemType: row.item_type,
          category: row.category,
          icon: row.icon || undefined,
          unit: row.unit,
          stock: row.stock,
          minStock: row.min_stock,
          maxStock: meta.maxStock ?? null,
          leadTimeDays: meta.leadTimeDays ?? null,
          shelfLifeDays: meta.shelfLifeDays ?? null,
          purchaseWastePercent: meta.purchaseWastePercent ?? undefined,
          defaultSupplierId: meta.defaultSupplierId || undefined,
          abcClass: meta.abcClass || undefined,
          presentations: Array.isArray(meta.presentations) ? meta.presentations : undefined,
          costPerUnit: row.cost_per_unit,
          isTaxAffected: Boolean(row.is_tax_affected),
          batches: JSON.parse(row.batches || '[]'),
          isIntermediateRecipe: Boolean(row.is_intermediate_recipe),
          recipeId: row.recipe_id
        };
      });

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
        activeById.set(row.table_id, mapActiveTableRow(row, configuredIds));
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

      activeById.forEach(rem => {
        if (String(rem.tableId).startsWith('llevar-') || rem.status !== 'libre' || rem.items.length > 0) {
          activeTables.push(rem);
        }
      });

      const ordersRows = db.prepare('SELECT data FROM sales_orders ORDER BY created_at DESC LIMIT 500').all() as {
        data: string;
      }[];
      const orders = ordersRows.map(r => JSON.parse(r.data));

      const invoicesRows = db.prepare('SELECT data FROM purchase_invoices ORDER BY register_date DESC').all() as {
        data: string;
      }[];
      const detailedInvoices = invoicesRows.map(r => JSON.parse(r.data));

      const poRows = db.prepare('SELECT data FROM purchase_orders ORDER BY created_at DESC').all() as {
        data: string;
      }[];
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

      const prodRows = db.prepare('SELECT data FROM production_orders ORDER BY created_at DESC').all() as {
        data: string;
      }[];
      const productionOrders = prodRows.map(r => JSON.parse(r.data));

      const categoriesRows = db.prepare('SELECT name FROM custom_categories').all() as { name: string }[];
      const customCategories = categoriesRows.map(c => c.name);

      const ingCatRows = db.prepare('SELECT * FROM ingredient_categories ORDER BY label ASC').all() as any[];
      const ingredientCategories = ingCatRows.map(mapIngredientCategoryRow);

      const cashShiftsRows = db.prepare('SELECT data FROM cash_shifts ORDER BY opened_at DESC').all() as {
        data: string;
      }[];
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

  router.post('/company-config', requireRoles(['admin']), (req, res) => {
    try {
      const db = getDb();
      const config = req.body;
      if (!config || typeof config !== 'object' || Array.isArray(config)) {
        return res.status(400).json({ error: 'Configuración de empresa inválida.' });
      }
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

  router.post('/cash-shifts', requireRoles(['admin', 'caja']), (req, res) => {
    try {
      const db = getDb();
      const validated = validateCashShiftPayload(req.body);
      if (!validated.ok || !validated.data.id || !validated.data.openedAt) {
        return res.status(400).json({
          error: !validated.ok ? validated.error : 'Se esperaba un turno válido con id y openedAt.'
        });
      }
      const shift = validated.data;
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

      const actor = (req as express.Request & { user?: AuthUserPayload }).user;
      recordAuditEvent(db, {
        eventType: shift.status === 'cerrado' ? 'CASH_SHIFT_CLOSED' : 'CASH_SHIFT_OPENED',
        actorId: actor?.id,
        actorName: actor?.name,
        actorRole: actor?.role,
        ip: getClientIp(req),
        targetId: String(shift.id),
        outcome: 'OK',
        metadata: {
          openingCash: shift.openingCash,
          countedCash: shift.countedCash ?? null
        }
      });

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
