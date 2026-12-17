import type { StaffRole } from '../auth/authService.js';

export type ValidationResult<T> = { ok: true; data: T } | { ok: false; error: string };

const ALLOWED_ROLES: StaffRole[] = ['master_tech', 'admin', 'caja', 'mozo', 'barra'];
const ALLOWED_PAYMENT_METHODS = ['efectivo', 'yape_plin', 'tarjeta', 'mixto'] as const;
const ALLOWED_WASTE_REASONS = ['vencimiento', 'deterioro_frio', 'error_preparacion', 'merma_corte'] as const;
const ALLOWED_UNITS = ['kg', 'L', 'und'] as const;
const ALLOWED_ITEM_TYPES = ['insumo', 'subreceta', 'descartable', 'consumible'] as const;

export function isNonNegFinite(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0;
}

export function isPosFinite(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v) && v > 0;
}

export function isFiniteNum(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

export function cleanString(v: unknown, maxLen: number): string {
  if (typeof v !== 'string') return '';
  return v.trim().slice(0, maxLen);
}

export function validateStaffUserInput(body: unknown): ValidationResult<{
  id?: string;
  name: string;
  role: StaffRole;
  pin?: string;
  isActive: boolean;
}> {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, error: 'Cuerpo de usuario inválido.' };
  }
  const obj = body as Record<string, unknown>;
  const name = cleanString(obj.name, 80);
  if (!name || name.length < 2) {
    return { ok: false, error: 'Nombre de usuario requerido (mínimo 2 caracteres).' };
  }
  const role = String(obj.role || '') as StaffRole;
  if (!ALLOWED_ROLES.includes(role)) {
    return { ok: false, error: 'Rol de usuario inválido.' };
  }
  const rawPin = obj.pin !== undefined ? String(obj.pin).trim() : undefined;
  if (rawPin !== undefined && rawPin.length > 0 && !/^\d{4,8}$/.test(rawPin)) {
    return { ok: false, error: 'El PIN debe tener entre 4 y 8 dígitos numéricos.' };
  }
  return {
    ok: true,
    data: {
      id: typeof obj.id === 'string' && obj.id.trim() ? cleanString(obj.id, 64) : undefined,
      name,
      role,
      pin: rawPin,
      isActive: obj.isActive === undefined ? true : Boolean(obj.isActive)
    }
  };
}

export function validateOrderPayload(body: unknown): ValidationResult<Record<string, any>> {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, error: 'Se esperaba un objeto de orden válido.' };
  }
  const o = body as Record<string, any>;
  if (!cleanString(o.id, 80)) {
    return { ok: false, error: 'ID de orden inválido.' };
  }
  const total = Number(o.total);
  const subtotal = Number(o.subtotal ?? 0);
  const tax = Number(o.tax ?? 0);
  const totalFoodCost = Number(o.totalFoodCost ?? 0);
  if (!isNonNegFinite(total) || !isNonNegFinite(subtotal) || !isNonNegFinite(tax) || !isNonNegFinite(totalFoodCost)) {
    return { ok: false, error: 'Montos numéricos negativos o inválidos en la orden.' };
  }
  if (!ALLOWED_PAYMENT_METHODS.includes(o.paymentMethod)) {
    return { ok: false, error: 'Método de pago no permitido.' };
  }
  if (!Array.isArray(o.items)) {
    return { ok: false, error: 'La orden debe contener una lista de ítems.' };
  }
  for (const it of o.items) {
    if (!it || typeof it !== 'object') {
      return { ok: false, error: 'Ítem de orden inválido.' };
    }
    if (!isPosFinite(Number(it.quantity)) || !isNonNegFinite(Number(it.price)) || !isNonNegFinite(Number(it.itemTotal))) {
      return { ok: false, error: 'Cantidad o precio negativo inválido en ítems de la orden.' };
    }
  }
  if (o.discountAmount !== undefined && !isNonNegFinite(Number(o.discountAmount))) {
    return { ok: false, error: 'Descuento inválido en la orden.' };
  }
  if (o.cashReceived !== undefined && o.cashReceived !== null && !isNonNegFinite(Number(o.cashReceived))) {
    return { ok: false, error: 'Monto recibido en efectivo inválido en la orden.' };
  }
  if (o.cashChange !== undefined && o.cashChange !== null && !isNonNegFinite(Number(o.cashChange))) {
    return { ok: false, error: 'Vuelto inválido en la orden.' };
  }
  if (o.paymentMethod === 'mixto') {
    const bd = o.paymentBreakdown;
    if (!bd || typeof bd !== 'object' || Array.isArray(bd)) {
      return { ok: false, error: 'El pago mixto requiere desglose de montos.' };
    }
    const ef = Number(bd.efectivo ?? 0);
    const yp = Number(bd.yape_plin ?? 0);
    const tj = Number(bd.tarjeta ?? 0);
    if (!isNonNegFinite(ef) || !isNonNegFinite(yp) || !isNonNegFinite(tj)) {
      return { ok: false, error: 'El desglose de pago mixto no puede contener montos negativos o inválidos.' };
    }
    if (Math.abs((ef + yp + tj) - Number(o.total)) > 0.05) {
      return { ok: false, error: 'La suma del desglose mixto debe coincidir con el total de la orden.' };
    }
  }
  return {
    ok: true,
    data: {
      ...o,
      id: cleanString(o.id, 80),
      customerName: cleanString(o.customerName, 120),
      discountReason: o.discountReason ? cleanString(o.discountReason, 160) : undefined,
      total,
      subtotal,
      tax,
      totalFoodCost
    }
  };
}

export function validateTablePatchPayload(body: unknown): ValidationResult<Record<string, any>> {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, error: 'Se esperaba un objeto de mesa válido.' };
  }
  const t = body as Record<string, any>;
  const total = Number(t.total ?? 0);
  if (!isNonNegFinite(total)) {
    return { ok: false, error: 'El total de mesa no puede ser negativo ni NaN.' };
  }
  if (t.items !== undefined && !Array.isArray(t.items)) {
    return { ok: false, error: 'Los ítems de la mesa deben ser un arreglo.' };
  }
  if (Array.isArray(t.items)) {
    for (const it of t.items) {
      if (!it || typeof it !== 'object') return { ok: false, error: 'Ítem de mesa inválido.' };
      if (!isPosFinite(Number(it.quantity)) || !isNonNegFinite(Number(it.price))) {
        return { ok: false, error: 'Cantidad o precio inválido en mesa.' };
      }
    }
  }
  return {
    ok: true,
    data: {
      ...t,
      tableName: cleanString(t.tableName, 100),
      customerName: cleanString(t.customerName, 120),
      total
    }
  };
}

export function validateWastePayload(body: unknown): ValidationResult<Record<string, any>> {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, error: 'Se esperaba un registro de merma válido.' };
  }
  const w = body as Record<string, any>;
  const quantity = Number(w.quantity);
  const costLost = Number(w.costLost ?? 0);
  if (!isPosFinite(quantity) || !isNonNegFinite(costLost)) {
    return { ok: false, error: 'Cantidad o costo perdido inválido en merma.' };
  }
  const reason = cleanString(w.reason, 60);
  if (!ALLOWED_WASTE_REASONS.includes(reason as any) && reason.length === 0) {
    return { ok: false, error: 'Motivo de merma requerido.' };
  }
  return {
    ok: true,
    data: {
      id: cleanString(w.id, 80) || `waste-${Date.now()}`,
      date: cleanString(w.date, 40) || new Date().toISOString(),
      ingredientId: cleanString(w.ingredientId, 80),
      ingredientName: cleanString(w.ingredientName, 160),
      quantity,
      unit: cleanString(w.unit, 16) || 'und',
      costLost,
      reason,
      responsible: cleanString(w.responsible, 80),
      recoveredIntoBatch: Boolean(w.recoveredIntoBatch),
      notes: cleanString(w.notes, 300)
    }
  };
}

export function validateCashShiftPayload(body: unknown): ValidationResult<Record<string, any>> {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, error: 'Se esperaba un objeto de turno de caja válido.' };
  }
  const s = body as Record<string, any>;
  const openingCash = Number(s.openingCash ?? 0);
  if (typeof s.openingCash === 'boolean' || s.openingCash === '' || s.openingCash === null || !isNonNegFinite(openingCash)) {
    return { ok: false, error: 'Monto de apertura inválido.' };
  }
  if (s.status === 'cerrado') {
    if (s.countedCash === undefined || s.countedCash === null || typeof s.countedCash === 'boolean' || !isNonNegFinite(Number(s.countedCash))) {
      return { ok: false, error: 'El cierre de caja requiere un monto contado válido y no negativo.' };
    }
  } else if (s.countedCash !== undefined && s.countedCash !== null && !isNonNegFinite(Number(s.countedCash))) {
    return { ok: false, error: 'Monto contado inválido.' };
  }
  if (Array.isArray(s.movements)) {
    for (const mv of s.movements) {
      if (!mv || typeof mv !== 'object') {
        return { ok: false, error: 'Movimiento de caja inválido.' };
      }
      if (mv.type !== 'ingreso' && mv.type !== 'egreso') {
        return { ok: false, error: 'Tipo de movimiento de caja inválido.' };
      }
      if (!isPosFinite(Number(mv.amount))) {
        return { ok: false, error: 'Movimiento de caja con monto inválido.' };
      }
      if (!cleanString(mv.reason, 160)) {
        return { ok: false, error: 'Todo movimiento de caja debe indicar un motivo válido.' };
      }
    }
  }
  return {
    ok: true,
    data: {
      ...s,
      id: cleanString(s.id, 80),
      openedBy: cleanString(s.openedBy, 100),
      closedBy: s.closedBy ? cleanString(s.closedBy, 100) : undefined,
      notes: s.notes ? cleanString(s.notes, 300) : undefined,
      openingCash
    }
  };
}

export function validateIngredientsArray(body: unknown): ValidationResult<any[]> {
  if (!Array.isArray(body)) {
    return { ok: false, error: 'Se esperaba un arreglo válido de insumos.' };
  }
  for (const ing of body) {
    if (!ing || typeof ing !== 'object') {
      return { ok: false, error: 'Elemento de insumo inválido.' };
    }
    const id = cleanString(ing.id, 80);
    if (!id) {
      return { ok: false, error: 'Cada insumo debe tener identificador válido.' };
    }
    const name = cleanString(ing.name, 160);
    if (!name) {
      return { ok: false, error: 'Cada insumo debe tener nombre válido.' };
    }
    if (!ALLOWED_UNITS.includes(ing.unit)) {
      return { ok: false, error: `Unidad inválida en insumo "${name}".` };
    }
    if (!ALLOWED_ITEM_TYPES.includes(ing.itemType)) {
      return { ok: false, error: `Tipo inválido en insumo "${name}".` };
    }
    if (!isFiniteNum(Number(ing.stock)) || !isNonNegFinite(Number(ing.minStock)) || !isNonNegFinite(Number(ing.costPerUnit))) {
      return { ok: false, error: `Valores numéricos inválidos en insumo "${name}".` };
    }
    if (ing.batches !== undefined) {
      if (!Array.isArray(ing.batches)) {
        return { ok: false, error: `Lotes inválidos en insumo "${name}".` };
      }
      for (const b of ing.batches) {
        if (!b || typeof b !== 'object' || !isNonNegFinite(Number(b.remainingQty)) || !isNonNegFinite(Number(b.unitCost))) {
          return { ok: false, error: `Lote con cantidad o costo inválido en insumo "${name}".` };
        }
      }
    }
  }
  return { ok: true, data: body };
}

export function validateInvoicePayload(body: unknown): ValidationResult<Record<string, any>> {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, error: 'Se esperaba una factura o boleta válida.' };
  }
  const inv = body as Record<string, any>;
  if (!cleanString(inv.id, 80) || !cleanString(inv.supplier, 160)) {
    return { ok: false, error: 'ID y proveedor de factura son obligatorios.' };
  }
  if (!isNonNegFinite(Number(inv.total)) || !isNonNegFinite(Number(inv.subtotal ?? 0)) || !isNonNegFinite(Number(inv.taxes ?? 0))) {
    return { ok: false, error: 'Montos negativos o inválidos en factura.' };
  }
  return { ok: true, data: inv };
}

export function isValidWsKdsDispatch(data: unknown): boolean {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return false;
  const obj = data as Record<string, unknown>;
  return typeof obj.tableId === 'string' && obj.tableId.length > 0 && obj.tableId.length <= 80;
}

export function isValidWsOrderPayload(data: unknown): boolean {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return false;
  const obj = data as Record<string, unknown>;
  return typeof obj.id === 'string' && obj.id.length > 0 && isNonNegFinite(Number(obj.total));
}
