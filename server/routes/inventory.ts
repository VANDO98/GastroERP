import express from 'express';
import type { Server } from 'socket.io';
import { getDb } from '../db/database.js';
import type { AuthUserPayload } from '../auth/authService.js';
import { recordAuditEvent } from '../security/auditLogger.js';
import {
  validateIngredientsArray,
  validateInvoicePayload,
  validateWastePayload
} from '../security/validators.js';
import {
  getClientIp,
  mapIngredientCategoryRow,
  parseNullablePositiveNumber,
  requireRoles,
  serializeIngredientMetadata
} from './httpHelpers.js';

/**
 * Rutas de inventario maestro, compras, proveedores, mermas, producción y categorías.
 */
export function createInventoryRouter(io: Server) {
  const router = express.Router();

  router.post('/ingredients', requireRoles(['admin', 'caja', 'barra']), (req, res) => {
    try {
      const db = getDb();
      const validated = validateIngredientsArray(req.body);
      if (!validated.ok) {
        return res.status(400).json({ error: validated.error });
      }
      const ingredients = validated.data;
      const stmt = db.prepare(`
        INSERT OR REPLACE INTO ingredients 
        (id, code, name, item_type, category, icon, unit, stock, min_stock, cost_per_unit, is_tax_affected, batches, is_intermediate_recipe, recipe_id, metadata, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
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
            ing.recipeId || null,
            serializeIngredientMetadata(ing)
          );
        });
      });

      tx();
      const actor = (req as express.Request & { user?: AuthUserPayload }).user;
      recordAuditEvent(db, {
        eventType: 'INGREDIENTS_SYNCED',
        actorId: actor?.id,
        actorName: actor?.name,
        actorRole: actor?.role,
        ip: getClientIp(req),
        outcome: 'OK',
        metadata: { count: ingredients.length }
      });
      io.emit('ingredients:updated', ingredients);
      res.json({ success: true, count: ingredients.length });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  router.post('/invoices', requireRoles(['admin', 'caja']), (req, res) => {
    try {
      const db = getDb();
      const validated = validateInvoicePayload(req.body);
      if (!validated.ok) {
        return res.status(400).json({ error: validated.error });
      }
      const inv = validated.data;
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

  router.post('/suppliers', requireRoles(['admin']), (req, res) => {
    try {
      const db = getDb();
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

  router.post('/wastes', requireRoles(['admin', 'caja', 'barra']), (req, res) => {
    try {
      const db = getDb();
      const validated = validateWastePayload(req.body);
      if (!validated.ok) {
        return res.status(400).json({ error: validated.error });
      }
      const w = validated.data;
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
        w.costLost,
        w.reason,
        w.responsible,
        w.notes || ''
      );

      const actor = (req as express.Request & { user?: AuthUserPayload }).user;
      recordAuditEvent(db, {
        eventType: 'WASTE_RECORDED',
        actorId: actor?.id,
        actorName: actor?.name,
        actorRole: actor?.role,
        ip: getClientIp(req),
        targetId: String(w.id),
        outcome: 'OK',
        metadata: {
          ingredientId: w.ingredientId,
          quantity: w.quantity,
          costLost: w.costLost,
          reason: w.reason
        }
      });

      io.emit('waste:created', w);
      res.json({ success: true, waste: w });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  router.post('/production-orders', requireRoles(['admin', 'caja', 'barra']), (req, res) => {
    try {
      const db = getDb();
      const op = req.body;
      if (!op || typeof op !== 'object' || !op.id) {
        return res.status(400).json({ error: 'Orden de producción inválida.' });
      }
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

  router.delete('/production-orders/:id', requireRoles(['admin', 'caja', 'barra']), (req, res) => {
    try {
      const db = getDb();
      const { id } = req.params;
      db.prepare('DELETE FROM production_orders WHERE id = ?').run(id);
      io.emit('production_order:deleted', id);
      res.json({ success: true });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  router.post('/purchase-orders', requireRoles(['admin']), (req, res) => {
    try {
      const db = getDb();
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

  router.post('/custom-categories', requireRoles(['admin']), (req, res) => {
    try {
      const db = getDb();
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

  router.get('/ingredient-categories', (_req, res) => {
    try {
      const db = getDb();
      const rows = db.prepare('SELECT * FROM ingredient_categories ORDER BY label ASC').all() as any[];
      res.json(rows.map(mapIngredientCategoryRow));
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  router.post('/ingredient-categories', requireRoles(['admin']), (req, res) => {
    try {
      const db = getDb();
      const {
        id,
        name,
        label,
        icon,
        defaultUnit,
        defaultQty,
        isSlotCategory,
        defaultLeadTimeDays,
        defaultShelfLifeDays
      } = req.body;
      const cleanName = (name || '').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '_');
      const catId = id || cleanName || `cat_${Date.now()}`;
      const catLabel = label || name || 'Nueva Categoría';
      const parsedLead = parseNullablePositiveNumber(defaultLeadTimeDays);
      const parsedShelf = parseNullablePositiveNumber(defaultShelfLifeDays);

      db.prepare(`
        INSERT INTO ingredient_categories (id, name, label, icon, default_unit, default_qty, is_slot_category, default_lead_time_days, default_shelf_life_days, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
        ON CONFLICT(id) DO UPDATE SET
          name = excluded.name,
          label = excluded.label,
          icon = excluded.icon,
          default_unit = excluded.default_unit,
          default_qty = excluded.default_qty,
          is_slot_category = excluded.is_slot_category,
          default_lead_time_days = excluded.default_lead_time_days,
          default_shelf_life_days = excluded.default_shelf_life_days,
          updated_at = CURRENT_TIMESTAMP
      `).run(
        catId,
        cleanName || catId,
        catLabel,
        icon || '🏷️',
        defaultUnit || 'und',
        Number(defaultQty) || 1,
        isSlotCategory ? 1 : 0,
        parsedLead,
        parsedShelf
      );

      const allRows = db.prepare('SELECT * FROM ingredient_categories ORDER BY label ASC').all() as any[];
      const categories = allRows.map(mapIngredientCategoryRow);

      io.emit('ingredient_categories:updated', categories);
      res.json({
        success: true,
        category: {
          id: catId,
          name: cleanName,
          label: catLabel,
          icon,
          defaultUnit,
          defaultQty,
          isSlotCategory: Boolean(isSlotCategory),
          defaultLeadTimeDays: parsedLead,
          defaultShelfLifeDays: parsedShelf
        }
      });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  router.put('/ingredient-categories/:id', requireRoles(['admin']), (req, res) => {
    try {
      const db = getDb();
      const { id } = req.params;
      const { name, label, icon, defaultUnit, defaultQty, isSlotCategory, defaultLeadTimeDays, defaultShelfLifeDays } =
        req.body;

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

      if ('defaultLeadTimeDays' in req.body) {
        db.prepare('UPDATE ingredient_categories SET default_lead_time_days = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(
          parseNullablePositiveNumber(defaultLeadTimeDays),
          id
        );
      }
      if ('defaultShelfLifeDays' in req.body) {
        db.prepare('UPDATE ingredient_categories SET default_shelf_life_days = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(
          parseNullablePositiveNumber(defaultShelfLifeDays),
          id
        );
      }

      const allRows = db.prepare('SELECT * FROM ingredient_categories ORDER BY label ASC').all() as any[];
      const categories = allRows.map(mapIngredientCategoryRow);

      io.emit('ingredient_categories:updated', categories);
      res.json({ success: true });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  router.delete('/ingredient-categories/:id', requireRoles(['admin']), (req, res) => {
    try {
      const db = getDb();
      const { id } = req.params;
      const inUse = db.prepare('SELECT count(*) as count FROM ingredients WHERE category = ?').get(id) as { count: number };
      if (inUse && inUse.count > 0) {
        return res
          .status(400)
          .json({ error: `No se puede eliminar la categoría porque tiene ${inUse.count} insumo(s) asignado(s).` });
      }

      db.prepare('DELETE FROM ingredient_categories WHERE id = ?').run(id);
      const allRows = db.prepare('SELECT * FROM ingredient_categories ORDER BY label ASC').all() as any[];
      const categories = allRows.map(mapIngredientCategoryRow);

      io.emit('ingredient_categories:updated', categories);
      res.json({ success: true });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  return router;
}
