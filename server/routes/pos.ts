import express from 'express';
import type { Server } from 'socket.io';
import { getDb } from '../db/database.js';
import type { AuthUserPayload } from '../auth/authService.js';
import { recordAuditEvent } from '../security/auditLogger.js';
import { validateOrderPayload, validateTablePatchPayload } from '../security/validators.js';
import { getClientIp, mapActiveTableRow, requireRoles } from './httpHelpers.js';

/**
 * Rutas de operación en Salón, POS, KDS, Carta/Recetas, Toppings y Combos.
 */
export function createPosRouter(io: Server) {
  const router = express.Router();

  router.post('/menu-config', requireRoles(['admin']), (req, res) => {
    try {
      const db = getDb();
      const menu = req.body;
      if (!menu || typeof menu !== 'object' || !Array.isArray(menu.lines)) {
        return res.status(400).json({ error: 'Estructura de menú inválida.' });
      }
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

  router.patch('/menu-config/products/:productId/active', requireRoles(['admin', 'caja', 'barra']), (req, res) => {
    try {
      const db = getDb();
      const productId = String(req.params.productId || '').trim();
      if (!productId || typeof req.body?.isActive !== 'boolean') {
        return res.status(400).json({ error: 'Se requiere productId válido y estado booleano isActive.' });
      }
      const isActive = req.body.isActive;
      const row = db.prepare('SELECT data FROM menu_config WHERE id = ?').get('current') as { data: string } | undefined;
      if (!row) {
        return res.status(404).json({ error: 'No se encontró configuración de menú.' });
      }
      const menu = JSON.parse(row.data);
      let found = false;
      const nextMenu = {
        ...menu,
        lines: Array.isArray(menu.lines)
          ? menu.lines.map((line: any) => ({
              ...line,
              categories: Array.isArray(line.categories)
                ? line.categories.map((cat: any) => ({
                    ...cat,
                    products: Array.isArray(cat.products)
                      ? cat.products.map((p: any) => {
                          if (p.id === productId) {
                            found = true;
                            return { ...p, isActive };
                          }
                          return p;
                        })
                      : []
                  }))
                : []
            }))
          : []
      };
      if (!found) {
        return res.status(404).json({ error: 'Producto no encontrado en el menú.' });
      }

      db.prepare('INSERT OR REPLACE INTO menu_config (id, data, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP)').run(
        'current',
        JSON.stringify(nextMenu)
      );
      io.emit('menu:updated', nextMenu);
      res.json({ success: true, productId, isActive });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  router.post('/tables', requireRoles(['admin', 'caja', 'mozo', 'barra']), (req, res) => {
    try {
      const db = getDb();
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
            Number(t.total) || 0,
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

  router.patch('/tables/:tableId', requireRoles(['admin', 'caja', 'mozo', 'barra']), (req, res) => {
    try {
      const db = getDb();
      const { tableId } = req.params;
      const validated = validateTablePatchPayload(req.body);
      if (!validated.ok) {
        return res.status(400).json({ error: validated.error });
      }
      const t = validated.data;
      const senderSocketId = req.headers['x-socket-id'] as string | undefined;

      const prevRow = db.prepare('SELECT status, items FROM active_tables WHERE table_id = ?').get(tableId) as
        | { status: string; items: string }
        | undefined;
      const prevItems = prevRow ? JSON.parse(prevRow.items || '[]') : [];

      const orderedTables: any[] = [];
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
          t.total,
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
          rowMap.set(row.table_id, mapActiveTableRow(row, configuredIds));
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

      if (prevItems.length > 0 && t.status === 'libre' && (!t.items || t.items.length === 0)) {
        const actor = (req as any).user as AuthUserPayload | undefined;
        recordAuditEvent(db, {
          eventType: 'TABLE_CANCELLED',
          actorId: actor?.id,
          actorName: actor?.name,
          actorRole: actor?.role,
          ip: getClientIp(req),
          targetId: String(tableId || ''),
          outcome: 'OK',
          metadata: { previousItemsCount: prevItems.length }
        });
      }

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

  router.post('/orders', requireRoles(['admin', 'caja']), (req, res) => {
    try {
      const db = getDb();
      const validated = validateOrderPayload(req.body);
      if (!validated.ok) {
        return res.status(400).json({ error: validated.error });
      }
      const openShift = db
        .prepare("SELECT id FROM cash_shifts WHERE status = 'abierto' LIMIT 1")
        .get() as { id: string } | undefined;
      if (!openShift) {
        return res.status(400).json({
          error: 'Caja cerrada: abre un turno de caja antes de emitir órdenes o cobrar.',
          code: 'CASH_SHIFT_CLOSED'
        });
      }
      const order = validated.data;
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

      const actor = (req as express.Request & { user?: AuthUserPayload }).user;
      recordAuditEvent(db, {
        eventType: 'ORDER_CREATED',
        actorId: actor?.id,
        actorName: actor?.name,
        actorRole: actor?.role,
        ip: getClientIp(req),
        targetId: String(order.id),
        outcome: 'OK',
        metadata: {
          total: order.total,
          paymentMethod: order.paymentMethod
        }
      });

      io.emit('order:created', order);
      res.json({ success: true, order });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  router.post('/tables-config', requireRoles(['admin']), (req, res) => {
    try {
      const db = getDb();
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
          existingMap.set(row.table_id, mapActiveTableRow(row, configuredIds));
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

  router.post('/toppings-master', requireRoles(['admin']), (req, res) => {
    try {
      const db = getDb();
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

  router.post('/combos', requireRoles(['admin']), (req, res) => {
    try {
      const db = getDb();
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

  return router;
}
