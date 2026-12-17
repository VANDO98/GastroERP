import type {
  BatchProduction,
  CashShift,
  Combo,
  DetailedPurchaseInvoice,
  Ingredient,
  IngredientCategory,
  MenuConfig,
  Order,
  OrderItem,
  Product,
  ProductionOrder,
  PurchaseOrder,
  PurchaseRecord,
  Supplier,
  ToppingMaster,
  WasteRecord
} from '../types';
import {
  findCategoryForIngredient,
  formatLocalYmd,
  getEffectiveLeadTime,
  getEffectiveShelfLife
} from './ingredientHelpers';

export type ConfidenceLevel = 'inicial' | 'media' | 'alta';
export type MenuEngineeringClass = 'Estrella' | 'Caballito' | 'Rompecabezas' | 'Perro';
export type ReorderStatus =
  | 'critico'
  | 'reponer'
  | 'sin_lead_time'
  | 'sobrestock_perecible'
  | 'saludable'
  | 'sin_movimiento';

export interface ReplenishmentPolicyParams {
  zClassA: number;             // Nivel de servicio Clase A (ej. 1.65 = 95%)
  zClassBC: number;            // Nivel de servicio Clases B y C (ej. 1.28 = 90%)
  initialSafetyPercent: number; // Margen % cuando historial < 7 días operativos
}

export interface AnalyticsInput {
  orders: Order[];
  ingredients: Ingredient[];
  ingredientCategories: IngredientCategory[];
  menuConfig: MenuConfig;
  combos: Combo[];
  toppingsMaster: ToppingMaster[];
  detailedInvoices: DetailedPurchaseInvoice[];
  purchases: PurchaseRecord[];
  purchaseOrders: PurchaseOrder[];
  suppliers: Supplier[];
  wastes: WasteRecord[];
  productionOrders: ProductionOrder[];
  batches: BatchProduction[];
  cashShifts: CashShift[];
  startDate: string; // YYYY-MM-DD
  endDate: string;   // YYYY-MM-DD
  policy: ReplenishmentPolicyParams;
  fiscalTax?: {
    taxRegime: 'GENERAL' | 'MYPE_RESTAURANTE' | 'NRUS';
    igvRate: number;
  };
}

export interface MenuItemAnalysisRow {
  productId: string;
  name: string;
  isCombo: boolean;
  unitsSold: number;
  mixPercent: number;
  revenue: number;
  cogs: number;
  grossMarginTotal: number;
  unitMargin: number;
  foodCostPercent: number;
  classification: MenuEngineeringClass;
}

export interface SalesAnalyticsReport {
  completedOrdersCount: number;
  cancelledOrdersCount: number;
  operatingDaysCount: number;
  grossSales: number;
  discountsTotal: number;
  netSales: number;
  subtotalExTax: number;
  igvTotal: number;
  taxRegime: 'GENERAL' | 'MYPE_RESTAURANTE' | 'NRUS';
  igvRate: number;
  cogsTotal: number;
  grossProfit: number;
  foodCostPercent: number;
  avgTicket: number;
  disposablesCostReal: number;
  disposablesCharged: number;
  disposablesGap: number;
  byPaymentMethod: {
    efectivo: number;
    yape_plin: number;
    tarjeta: number;
  };
  byChannel: {
    salonCount: number;
    salonTotal: number;
    takeoutCount: number;
    takeoutTotal: number;
  };
  byWeekday: Array<{ dayIndex: number; label: string; orders: number; total: number }>;
  byHour: Array<{ hour: number; label: string; orders: number; total: number }>;
  cashShiftsSummary: {
    shiftsCount: number;
    closedShiftsCount: number;
    totalDifference: number;
    totalCashInflows: number;
    totalCashOutflows: number;
  };
  menuEngineering: MenuItemAnalysisRow[];
  avgPopularityThreshold: number;
  avgWeightedUnitMargin: number;
}

export interface IngredientDemandRow {
  ingredient: Ingredient;
  categoryLabel: string;
  totalConsumed: number;
  consumedCostValue: number;
  consumptionSharePercent: number;
  cumulativeValuePercent: number;
  abcClass: 'A' | 'B' | 'C';
  abcSource: 'manual' | 'pareto';
  dailyAvg: number;
  peakDaily: number;
  dailyStdDev: number;
  coverageDays: number | null;
  effectiveLeadTimeDays: number | null;
  leadTimeSource: 'insumo' | 'categoria' | 'ninguno';
  effectiveShelfLifeDays: number | null;
  shelfLifeSource: 'insumo' | 'categoria' | 'ninguno';
  safetyStock: number | null;
  suggestedMinStock: number | null;
  suggestedMaxStock: number | null;
  suggestedOrderQty: number;
  perishabilityWarning: boolean;
  status: ReorderStatus;
}

export interface DemandAndStockReport {
  operatingDaysCount: number;
  confidenceLevel: ConfidenceLevel;
  totalConsumptionValue: number;
  classACount: number;
  needReorderCount: number;
  missingLeadTimeCount: number;
  perishabilityWarningsCount: number;
  rows: IngredientDemandRow[];
}

export interface InventoryValuationRow {
  ingredient: Ingredient;
  categoryLabel: string;
  stockValue: number;
  activeBatchesCount: number;
  oldestBatchDays: number | null;
  effectiveShelfLifeDays: number | null;
  isNearExpiry: boolean;
  isBelowMin: boolean;
}

export interface InventoryAndWasteReport {
  totalInventoryValue: number;
  totalItemsCount: number;
  lowStockCount: number;
  nearExpiryCount: number;
  byCategory: Array<{ label: string; itemsCount: number; value: number; percent: number }>;
  valuationRows: InventoryValuationRow[];
  totalWasteCost: number;
  recoveredWasteCount: number;
  wasteCount: number;
  wasteByReason: Array<{ reason: string; label: string; count: number; costLost: number }>;
  wastesFiltered: WasteRecord[];
  productionSummary: {
    completedCount: number;
    totalEstimatedQty: number;
    totalResultQty: number;
    efficiencyPercent: number;
    totalActualCost: number;
  };
  productionFiltered: ProductionOrder[];
}

export interface PurchasesAndTaxReport {
  invoicesCount: number;
  quickPurchasesCount: number;
  taxableOperationTotal: number;
  unaffectedOperationTotal: number;
  igvTotal: number;
  invoicesGrandTotal: number;
  quickPurchasesTotal: number;
  totalSpend: number;
  pendingCreditCount: number;
  pendingCreditAmount: number;
  pendingPurchaseOrdersCount: number;
  bySupplier: Array<{ supplier: string; docsCount: number; totalSpend: number; sharePercent: number }>;
  priceAlerts: Array<{
    ingredientId: string;
    ingredientName: string;
    unit: string;
    invoiceNumber: string;
    date: string;
    unitValue: number;
    costVariationPercent: number;
    presentationMaxCost: number | null;
    exceededMaxCost: boolean;
  }>;
  invoicesFiltered: DetailedPurchaseInvoice[];
}

export interface FullAnalyticsReport {
  startDate: string;
  endDate: string;
  sales: SalesAnalyticsReport;
  demand: DemandAndStockReport;
  inventory: InventoryAndWasteReport;
  purchases: PurchasesAndTaxReport;
}

function isInDateRange(dateInput: string | undefined, startDate: string, endDate: string): boolean {
  if (!dateInput) return false;
  const ymd = formatLocalYmd(dateInput);
  if (!ymd) return false;
  return ymd >= startDate && ymd <= endDate;
}

function getRescueSubstitution(origId: string, origQty: number, usePulp: boolean) {
  if (!usePulp) return { targetId: origId, quantity: origQty };
  if (origId === 'sub-mix-surtido-fresco' || origId.includes('surtid')) {
    return { targetId: 'ing-pulpa-mixta', quantity: 0.15 };
  }
  if (origId === 'sub-porcion-mango-fresco' || origId === 'ing-mango' || origId.includes('mango')) {
    return { targetId: 'ing-pulpa-mango', quantity: 0.18 };
  }
  if (origId === 'sub-porcion-fresa-limpia' || origId === 'ing-fresa' || origId.includes('fresa')) {
    return { targetId: 'ing-pulpa-fresa', quantity: 0.15 };
  }
  if (origId === 'sub-porcion-papaya-limpia' || origId === 'ing-papaya' || origId.includes('papaya')) {
    return { targetId: 'ing-pulpa-papaya', quantity: 0.15 };
  }
  if (origId === 'sub-porcion-pina-limpia' || origId === 'ing-pina' || origId.includes('pina') || origId.includes('piña')) {
    return { targetId: 'ing-pulpa-pina', quantity: 0.15 };
  }
  return { targetId: origId, quantity: origQty };
}

function explodeOrderItemIngredients(
  item: OrderItem,
  enableDisposables: boolean,
  ingredientsMap: Map<string, Ingredient>,
  productsMap: Map<string, Product>,
  toppingsMap: Map<string, ToppingMaster>
): Array<{ ingredientId: string; totalQty: number }> {
  const modLabelsLower = (item.selectedModifiers || []).map(m => m.label.toLowerCase());
  const hasSinAzucar =
    item.selectedModifiers?.some(m => m.id === 'mod-sin-azucar') ||
    modLabelsLower.some(l => l.includes('sin azucar') || l.includes('sin azúcar'));
  const hasSinMayonesa = modLabelsLower.some(l => l.includes('sin mayonesa'));
  const hasSinMantequilla = modLabelsLower.some(l => l.includes('sin mantequilla'));

  const excludedIngredientIds = new Set<string>();
  (item.selectedModifiers || []).forEach(mod => {
    const masterTop = mod.toppingMasterId ? toppingsMap.get(mod.toppingMasterId) : undefined;
    if (mod.actionType === 'exclude' || masterTop?.actionType === 'exclude') {
      const targetId = mod.ingredientId || masterTop?.ingredientId;
      if (targetId) excludedIngredientIds.add(targetId);
    }
  });

  const isExcluded = (ingId: string) => {
    if (excludedIngredientIds.has(ingId)) return true;
    const ingNameLower = (ingredientsMap.get(ingId)?.name || '').toLowerCase();
    if (hasSinAzucar && (ingId.includes('azucar') || ingNameLower.includes('azucar') || ingNameLower.includes('azúcar'))) {
      return true;
    }
    if (hasSinMayonesa && (ingId.includes('mayonesa') || ingNameLower.includes('mayonesa'))) return true;
    if (hasSinMantequilla && (ingId.includes('mantequilla') || ingNameLower.includes('mantequilla'))) return true;
    return false;
  };

  const isUsingRescuePulp = item.selectedSourceType === 'pulpa_rescate';
  const entries: Array<{ ingredientId: string; qtyPerUnit: number }> = [];

  if (item.isCombo && item.comboItems) {
    item.comboItems.forEach(ci => {
      const prod = productsMap.get(ci.productId);
      if (!prod) return;
      (prod.recipeBom || []).forEach(bom => {
        const fruitSel = item.selectedFruitSources?.[bom.ingredientId];
        const usePulp = fruitSel !== undefined ? fruitSel === 'pulpa_rescate' : isUsingRescuePulp;
        const { targetId, quantity } = getRescueSubstitution(bom.ingredientId, bom.quantity, usePulp);
        const ing = ingredientsMap.get(targetId);
        const isDisp = Boolean(bom.isDisposable || ing?.itemType === 'descartable');
        if (isDisp && !enableDisposables) return;
        if (isExcluded(targetId)) return;
        entries.push({ ingredientId: targetId, qtyPerUnit: quantity * ci.quantity });
      });
    });
  } else {
    const prod = productsMap.get(item.productId);
    const sourceBom = item.recipeBom && item.recipeBom.length > 0 ? item.recipeBom : prod?.recipeBom || [];
    sourceBom.forEach(bom => {
      const fruitSel = item.selectedFruitSources?.[bom.ingredientId];
      const usePulp = fruitSel !== undefined ? fruitSel === 'pulpa_rescate' : isUsingRescuePulp;
      const { targetId, quantity } = getRescueSubstitution(bom.ingredientId, bom.quantity, usePulp);
      const ing = ingredientsMap.get(targetId);
      const isDisp = Boolean(bom.isDisposable || ing?.itemType === 'descartable');
      if (isDisp && !enableDisposables) return;
      if (isExcluded(targetId)) return;
      entries.push({ ingredientId: targetId, qtyPerUnit: quantity });
    });
  }

  (item.selectedSlots || []).forEach(slot => {
    if (slot.ingredientId && slot.quantity > 0) {
      entries.push({ ingredientId: slot.ingredientId, qtyPerUnit: slot.quantity });
    }
  });

  if (item.selectedServing) {
    if (item.selectedServing.disposables && item.selectedServing.disposables.length > 0) {
      item.selectedServing.disposables.forEach(d => {
        if (d.ingredientId && d.quantity > 0) {
          entries.push({ ingredientId: d.ingredientId, qtyPerUnit: d.quantity });
        }
      });
    } else if (item.selectedServing.ingredientId) {
      entries.push({ ingredientId: item.selectedServing.ingredientId, qtyPerUnit: 1 });
    }
  }

  (item.selectedModifiers || []).forEach(mod => {
    const masterTop = mod.toppingMasterId ? toppingsMap.get(mod.toppingMasterId) : undefined;
    if (mod.actionType === 'exclude' || masterTop?.actionType === 'exclude') return;

    const effIngId = mod.selectedVariantIngredientId || mod.ingredientId;
    if (effIngId && mod.quantity && mod.quantity > 0) {
      entries.push({ ingredientId: effIngId, qtyPerUnit: mod.quantity });
      return;
    }
    if (masterTop) {
      const targetId = mod.selectedVariantIngredientId || masterTop.ingredientId;
      if (masterTop.portionQuantity > 0) {
        entries.push({ ingredientId: targetId, qtyPerUnit: masterTop.portionQuantity });
      }
      return;
    }
    const prod = productsMap.get(item.productId);
    const foundMod = prod?.quickModifiers.find(m => m.id === mod.id);
    if (foundMod?.actionType === 'exclude') return;
    const fallbackId = mod.selectedVariantIngredientId || foundMod?.ingredientId;
    if (fallbackId && foundMod?.quantity) {
      entries.push({ ingredientId: fallbackId, qtyPerUnit: foundMod.quantity });
    } else if (foundMod?.inventoryImpact) {
      foundMod.inventoryImpact.forEach(imp => {
        entries.push({ ingredientId: imp.ingredientId, qtyPerUnit: imp.qtyDelta });
      });
    }
  });

  const qty = Number(item.quantity) || 1;
  return entries.map(e => ({
    ingredientId: e.ingredientId,
    totalQty: e.qtyPerUnit * qty
  }));
}

function getCategoryLabel(ing: Ingredient, categories: IngredientCategory[]): string {
  if (ing.itemType === 'subreceta') return '🥣 Subrecetas';
  if (ing.itemType === 'descartable') return '📦 Descartables';
  if (ing.itemType === 'consumible') return '🧼 Consumibles';
  const cat = findCategoryForIngredient(ing, categories);
  if (cat) return `${cat.icon || '🏷️'} ${cat.label}`;
  return ing.category ? `🏷️ ${ing.category}` : '🏷️ Sin categoría';
}

const WEEKDAY_LABELS = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
const WASTE_REASON_LABELS: Record<string, string> = {
  vencimiento: 'Vencimiento',
  deterioro_frio: 'Deterioro / Frío',
  error_preparacion: 'Error de preparación',
  merma_corte: 'Merma de corte / pelado'
};

export function buildFullAnalyticsReport(input: AnalyticsInput): FullAnalyticsReport {
  const {
    orders,
    ingredients,
    ingredientCategories,
    menuConfig,
    toppingsMaster,
    detailedInvoices,
    purchases,
    purchaseOrders,
    wastes,
    productionOrders,
    batches,
    cashShifts,
    startDate,
    endDate,
    policy,
    fiscalTax
  } = input;

  const effectiveTaxRegime = fiscalTax?.taxRegime ?? 'GENERAL';
  const effectiveIgvRate =
    effectiveTaxRegime === 'NRUS' ? 0 : Number(fiscalTax?.igvRate ?? 0.18);

  const ingredientsMap = new Map(ingredients.map(i => [i.id, i]));
  const productsMap = new Map<string, Product>();
  menuConfig.lines.forEach(l => l.categories.forEach(c => c.products.forEach(p => productsMap.set(p.id, p))));
  const toppingsMap = new Map(toppingsMaster.map(t => [t.id, t]));

  // ---------------- 1. VENTAS, P&L & INGENIERÍA DE MENÚ ----------------
  const ordersInRange = orders.filter(o => isInDateRange(o.createdAt, startDate, endDate));
  const completedOrders = ordersInRange.filter(o => o.status === 'completado');
  const cancelledOrdersCount = ordersInRange.length - completedOrders.length;

  const operatingDatesSet = new Set<string>();
  let netSales = 0;
  let discountsTotal = 0;
  let subtotalExTax = 0;
  let igvTotal = 0;
  let cogsTotal = 0;
  let disposablesCostReal = 0;
  let disposablesCharged = 0;
  const byPaymentMethod = { efectivo: 0, yape_plin: 0, tarjeta: 0 };
  let salonCount = 0;
  let salonTotal = 0;
  let takeoutCount = 0;
  let takeoutTotal = 0;

  const weekdayBuckets = WEEKDAY_LABELS.map((label, idx) => ({
    dayIndex: idx,
    label,
    orders: 0,
    total: 0
  }));

  const hourBuckets = Array.from({ length: 18 }, (_, i) => {
    const h = i + 6; // 06:00 - 23:00
    return {
      hour: h,
      label: `${String(h).padStart(2, '0')}:00`,
      orders: 0,
      total: 0
    };
  });

  const menuItemMap = new Map<
    string,
    {
      productId: string;
      name: string;
      isCombo: boolean;
      unitsSold: number;
      revenue: number;
      cogs: number;
    }
  >();

  // Acumulador de consumo diario por insumo
  const usageByIng = new Map<string, { totalQty: number; byDay: Map<string, number> }>();
  const addUsage = (ingId: string, ymd: string, qty: number) => {
    if (!Number.isFinite(qty) || qty <= 0) return;
    let rec = usageByIng.get(ingId);
    if (!rec) {
      rec = { totalQty: 0, byDay: new Map() };
      usageByIng.set(ingId, rec);
    }
    rec.totalQty += qty;
    rec.byDay.set(ymd, (rec.byDay.get(ymd) || 0) + qty);
  };

  completedOrders.forEach(order => {
    const ymd = formatLocalYmd(order.createdAt);
    if (ymd) operatingDatesSet.add(ymd);

    const total = Number(order.total) || 0;
    const disc = Number(order.discountAmount) || 0;
    let sub = total;
    let tax = 0;
    if (effectiveTaxRegime !== 'NRUS' && order.taxRegime !== 'NRUS' && order.igvRate !== 0) {
      const rate = order.igvRate !== undefined ? order.igvRate : effectiveIgvRate;
      if (rate > 0) {
        if (order.igvRate !== undefined && Number(order.subtotal) > 0) {
          sub = Number(order.subtotal);
          tax = Number(order.tax) || Number((total - sub).toFixed(2));
        } else {
          sub = Number((total / (1 + rate)).toFixed(2));
          tax = Number((total - sub).toFixed(2));
        }
      }
    }
    const foodCost = Number(order.totalFoodCost) || 0;

    netSales += total;
    discountsTotal += disc;
    subtotalExTax += sub;
    igvTotal += tax;
    cogsTotal += foodCost;
    disposablesCostReal += Number(order.disposablesCostReal) || 0;
    disposablesCharged += Number(order.disposablesCharged) || 0;

    if (order.paymentMethod === 'mixto' && order.paymentBreakdown) {
      byPaymentMethod.efectivo += Number(order.paymentBreakdown.efectivo) || 0;
      byPaymentMethod.yape_plin += Number(order.paymentBreakdown.yape_plin) || 0;
      byPaymentMethod.tarjeta += Number(order.paymentBreakdown.tarjeta) || 0;
    } else if (order.paymentMethod === 'yape_plin') {
      byPaymentMethod.yape_plin += total;
    } else if (order.paymentMethod === 'tarjeta') {
      byPaymentMethod.tarjeta += total;
    } else {
      byPaymentMethod.efectivo += total;
    }

    if (order.orderType === 'para_llevar') {
      takeoutCount++;
      takeoutTotal += total;
    } else {
      salonCount++;
      salonTotal += total;
    }

    const dt = new Date(order.createdAt);
    if (!Number.isNaN(dt.getTime())) {
      const wd = weekdayBuckets[dt.getDay()];
      if (wd) {
        wd.orders++;
        wd.total += total;
      }
      const h = dt.getHours();
      const hb = hourBuckets.find(b => b.hour === h);
      if (hb) {
        hb.orders++;
        hb.total += total;
      }
    }

    const orderItemsSubtotal = (order.items || []).reduce((acc, it) => acc + (Number(it.itemTotal) || 0), 0);
    const discountRatio = orderItemsSubtotal > 0 && disc > 0 ? Math.max(0, 1 - disc / orderItemsSubtotal) : 1;

    (order.items || []).forEach(it => {
      const units = Number(it.quantity) || 1;
      const itemRev = (Number(it.itemTotal) || 0) * discountRatio;
      const itemCost =
        it.totalCost !== undefined
          ? Number(it.totalCost)
          : it.unitCost !== undefined
          ? Number(it.unitCost) * units
          : 0;

      const key = it.isCombo && it.comboId ? `combo:${it.comboId}` : `prod:${it.productId || it.name}`;
      const existing = menuItemMap.get(key);
      if (existing) {
        existing.unitsSold += units;
        existing.revenue += itemRev;
        existing.cogs += itemCost;
      } else {
        menuItemMap.set(key, {
          productId: it.comboId || it.productId || key,
          name: it.name,
          isCombo: Boolean(it.isCombo),
          unitsSold: units,
          revenue: itemRev,
          cogs: itemCost
        });
      }

      // Explotar consumo de insumos para demanda real
      const enableDisp = order.orderType === 'para_llevar';
      const exploded = explodeOrderItemIngredients(it, enableDisp, ingredientsMap, productsMap, toppingsMap);
      exploded.forEach(ex => addUsage(ex.ingredientId, ymd, ex.totalQty));
    });

    (order.manualDisposables || []).forEach(md => {
      addUsage(md.ingredientId, ymd, Number(md.quantity) || 0);
    });
  });

  // Sumar también consumo de producción interna (subrecetas OP-xxxx y batches)
  const productionFiltered = productionOrders.filter(op =>
    isInDateRange(op.preparedAt || op.createdAt, startDate, endDate)
  );
  productionFiltered.forEach(op => {
    if (op.status !== 'completado') return;
    const ymd = formatLocalYmd(op.preparedAt || op.createdAt);
    if (ymd) operatingDatesSet.add(ymd);
    (op.requiredIngredients || []).forEach(ri => {
      const qty = ri.quantityReal !== undefined ? Number(ri.quantityReal) : Number(ri.quantityRequired);
      addUsage(ri.ingredientId, ymd, qty);
    });
  });

  batches
    .filter(b => isInDateRange(b.date, startDate, endDate))
    .forEach(b => {
      const ymd = formatLocalYmd(b.date);
      if (ymd) operatingDatesSet.add(ymd);
      (b.consumedIngredients || []).forEach(ci => addUsage(ci.ingredientId, ymd, Number(ci.quantity) || 0));
    });

  // Ingeniería de Menú (Matriz Kasavana & Smith)
  const menuRaw = Array.from(menuItemMap.values());
  const totalMenuUnits = menuRaw.reduce((acc, r) => acc + r.unitsSold, 0);
  const totalMenuRevenue = menuRaw.reduce((acc, r) => acc + r.revenue, 0);
  const totalMenuMargin = menuRaw.reduce((acc, r) => acc + (r.revenue - r.cogs), 0);

  const avgPopularityThreshold =
    menuRaw.length > 0 ? (100 / menuRaw.length) * 0.7 : 0;
  const avgWeightedUnitMargin =
    totalMenuUnits > 0 ? totalMenuMargin / totalMenuUnits : 0;

  const menuEngineering: MenuItemAnalysisRow[] = menuRaw
    .map(r => {
      const mixPercent = totalMenuUnits > 0 ? (r.unitsSold / totalMenuUnits) * 100 : 0;
      const grossMarginTotal = r.revenue - r.cogs;
      const unitMargin = r.unitsSold > 0 ? grossMarginTotal / r.unitsSold : 0;
      const foodCostPercent = r.revenue > 0 ? (r.cogs / r.revenue) * 100 : 0;

      const highPop = mixPercent >= avgPopularityThreshold;
      const highProfit = unitMargin >= avgWeightedUnitMargin;

      let classification: MenuEngineeringClass = 'Perro';
      if (highPop && highProfit) classification = 'Estrella';
      else if (highPop && !highProfit) classification = 'Caballito';
      else if (!highPop && highProfit) classification = 'Rompecabezas';

      return {
        productId: r.productId,
        name: r.name,
        isCombo: r.isCombo,
        unitsSold: r.unitsSold,
        mixPercent,
        revenue: r.revenue,
        cogs: r.cogs,
        grossMarginTotal,
        unitMargin,
        foodCostPercent,
        classification
      };
    })
    .sort((a, b) => b.revenue - a.revenue);

  // Arqueos de caja Z en el rango
  const shiftsInRange = cashShifts.filter(s => isInDateRange(s.openedAt, startDate, endDate));
  const closedShifts = shiftsInRange.filter(s => s.status === 'cerrado');
  let totalCashInflows = 0;
  let totalCashOutflows = 0;
  shiftsInRange.forEach(s => {
    (s.movements || []).forEach(m => {
      if (m.type === 'ingreso') totalCashInflows += Number(m.amount) || 0;
      else totalCashOutflows += Number(m.amount) || 0;
    });
  });

  const grossSales = netSales + discountsTotal;
  const grossProfit = netSales - cogsTotal;
  const foodCostPercent = netSales > 0 ? (cogsTotal / netSales) * 100 : 0;
  const avgTicket = completedOrders.length > 0 ? netSales / completedOrders.length : 0;
  const operatingDaysCount = operatingDatesSet.size;

  const sales: SalesAnalyticsReport = {
    completedOrdersCount: completedOrders.length,
    cancelledOrdersCount,
    operatingDaysCount,
    grossSales,
    discountsTotal,
    netSales,
    subtotalExTax,
    igvTotal,
    taxRegime: effectiveTaxRegime,
    igvRate: effectiveIgvRate,
    cogsTotal,
    grossProfit,
    foodCostPercent,
    avgTicket,
    disposablesCostReal,
    disposablesCharged,
    disposablesGap: disposablesCharged - disposablesCostReal,
    byPaymentMethod,
    byChannel: {
      salonCount,
      salonTotal,
      takeoutCount,
      takeoutTotal
    },
    byWeekday: [
      ...weekdayBuckets.slice(1), // Lun..Sáb
      weekdayBuckets[0]           // Dom al final
    ],
    byHour: hourBuckets.filter(b => b.orders > 0 || (b.hour >= 9 && b.hour <= 22)),
    cashShiftsSummary: {
      shiftsCount: shiftsInRange.length,
      closedShiftsCount: closedShifts.length,
      totalDifference: closedShifts.reduce((acc, s) => acc + (Number(s.difference) || 0), 0),
      totalCashInflows,
      totalCashOutflows
    },
    menuEngineering,
    avgPopularityThreshold,
    avgWeightedUnitMargin
  };

  // ---------------- 2. DEMANDA DE INSUMOS (ABC) & STOCK MÍNIMO ----------------
  const confidenceLevel: ConfidenceLevel =
    operatingDaysCount < 7 ? 'inicial' : operatingDaysCount < 30 ? 'media' : 'alta';

  const baseDemandList = ingredients.map(ing => {
    const rec = usageByIng.get(ing.id);
    const totalConsumed = rec?.totalQty || 0;
    const consumedCostValue = totalConsumed * (Number(ing.costPerUnit) || 0);
    return { ing, rec, totalConsumed, consumedCostValue };
  });

  const totalConsumptionValue = baseDemandList.reduce((acc, r) => acc + r.consumedCostValue, 0);
  const sortedForPareto = [...baseDemandList].sort((a, b) => b.consumedCostValue - a.consumedCostValue);

  let cumulativeVal = 0;
  const opDaysList = Array.from(operatingDatesSet);

  const demandRows: IngredientDemandRow[] = sortedForPareto.map(({ ing, rec, totalConsumed, consumedCostValue }) => {
    cumulativeVal += consumedCostValue;
    const sharePercent = totalConsumptionValue > 0 ? (consumedCostValue / totalConsumptionValue) * 100 : 0;
    const cumulativeValuePercent = totalConsumptionValue > 0 ? (cumulativeVal / totalConsumptionValue) * 100 : 100;

    let paretoClass: 'A' | 'B' | 'C' = 'C';
    if (totalConsumptionValue > 0 && totalConsumed > 0) {
      const prevCum = cumulativeValuePercent - sharePercent;
      if (prevCum < 80) paretoClass = 'A';
      else if (prevCum < 95) paretoClass = 'B';
      else paretoClass = 'C';
    }

    const effectiveAbc = ing.abcClass || paretoClass;
    const abcSource: 'manual' | 'pareto' = ing.abcClass ? 'manual' : 'pareto';

    const dailyAvg = operatingDaysCount > 0 ? totalConsumed / operatingDaysCount : 0;
    let peakDaily = 0;
    let dailyStdDev = 0;

    if (operatingDaysCount > 0 && rec && totalConsumed > 0) {
      let sqSum = 0;
      opDaysList.forEach(d => {
        const val = rec.byDay.get(d) || 0;
        if (val > peakDaily) peakDaily = val;
        const diff = val - dailyAvg;
        sqSum += diff * diff;
      });
      dailyStdDev = Math.sqrt(sqSum / operatingDaysCount);
    }

    const effLead = getEffectiveLeadTime(ing, ingredientCategories);
    const effShelf = getEffectiveShelfLife(ing, ingredientCategories);

    const coverageDays = dailyAvg > 0 ? ing.stock / dailyAvg : null;

    let safetyStock: number | null = null;
    let suggestedMinStock: number | null = null;
    if (effLead.value !== null && dailyAvg > 0) {
      const L = effLead.value;
      const z = effectiveAbc === 'A' ? policy.zClassA : policy.zClassBC;
      safetyStock =
        confidenceLevel === 'inicial'
          ? dailyAvg * L * (policy.initialSafetyPercent / 100)
          : z * dailyStdDev * Math.sqrt(L);
      suggestedMinStock = dailyAvg * L + safetyStock;
    }

    let suggestedMaxStock: number | null = null;
    if (effShelf.value !== null && dailyAvg > 0) {
      suggestedMaxStock = dailyAvg * effShelf.value;
    }

    const perishabilityWarning =
      suggestedMinStock !== null &&
      suggestedMaxStock !== null &&
      suggestedMinStock > suggestedMaxStock;

    let suggestedOrderQty = 0;
    const referenceMin = suggestedMinStock ?? ing.minStock;
    if (dailyAvg > 0) {
      if (suggestedMaxStock !== null) {
        if (ing.stock <= referenceMin) {
          suggestedOrderQty = Math.max(0, suggestedMaxStock - ing.stock);
        }
      } else if (suggestedMinStock !== null && ing.stock <= suggestedMinStock) {
        suggestedOrderQty = Math.max(0, suggestedMinStock * 1.5 - ing.stock);
      }
    }

    let status: ReorderStatus = 'saludable';
    if (dailyAvg <= 0) {
      status = 'sin_movimiento';
    } else if (effLead.value === null) {
      status = ing.stock <= ing.minStock ? 'critico' : 'sin_lead_time';
    } else if (ing.stock <= 0 || (suggestedMinStock !== null && ing.stock <= suggestedMinStock * 0.5)) {
      status = 'critico';
    } else if (suggestedMinStock !== null && ing.stock <= suggestedMinStock) {
      status = 'reponer';
    } else if (suggestedMaxStock !== null && ing.stock > suggestedMaxStock * 1.15) {
      status = 'sobrestock_perecible';
    }

    return {
      ingredient: ing,
      categoryLabel: getCategoryLabel(ing, ingredientCategories),
      totalConsumed,
      consumedCostValue,
      consumptionSharePercent: sharePercent,
      cumulativeValuePercent,
      abcClass: effectiveAbc,
      abcSource,
      dailyAvg,
      peakDaily,
      dailyStdDev,
      coverageDays,
      effectiveLeadTimeDays: effLead.value,
      leadTimeSource: effLead.source,
      effectiveShelfLifeDays: effShelf.value,
      shelfLifeSource: effShelf.source,
      safetyStock,
      suggestedMinStock,
      suggestedMaxStock,
      suggestedOrderQty,
      perishabilityWarning,
      status
    };
  });

  const demand: DemandAndStockReport = {
    operatingDaysCount,
    confidenceLevel,
    totalConsumptionValue,
    classACount: demandRows.filter(r => r.abcClass === 'A').length,
    needReorderCount: demandRows.filter(r => r.status === 'critico' || r.status === 'reponer').length,
    missingLeadTimeCount: demandRows.filter(r => r.dailyAvg > 0 && r.effectiveLeadTimeDays === null).length,
    perishabilityWarningsCount: demandRows.filter(r => r.perishabilityWarning || r.status === 'sobrestock_perecible').length,
    rows: demandRows
  };

  // ---------------- 3. INVENTARIO VALORIZADO FIFO & MERMAS ----------------
  const nowMs = Date.now();
  const byCategoryMap = new Map<string, { label: string; itemsCount: number; value: number }>();
  let totalInventoryValue = 0;
  let lowStockCount = 0;
  let nearExpiryCount = 0;

  const valuationRows: InventoryValuationRow[] = ingredients.map(ing => {
    const val = (Number(ing.stock) || 0) * (Number(ing.costPerUnit) || 0);
    totalInventoryValue += val;
    const isBelowMin = ing.stock <= ing.minStock;
    if (isBelowMin) lowStockCount++;

    const catLabel = getCategoryLabel(ing, ingredientCategories);
    const catRec = byCategoryMap.get(catLabel) || { label: catLabel, itemsCount: 0, value: 0 };
    catRec.itemsCount += 1;
    catRec.value += val;
    byCategoryMap.set(catLabel, catRec);

    const activeBatches = (ing.batches || []).filter(b => b.remainingQty > 0.0001);
    let oldestBatchDays: number | null = null;
    activeBatches.forEach(b => {
      const ms = new Date(b.date).getTime();
      if (!Number.isNaN(ms)) {
        const age = Math.max(0, Math.floor((nowMs - ms) / (1000 * 60 * 60 * 24)));
        oldestBatchDays = oldestBatchDays === null ? age : Math.max(oldestBatchDays, age);
      }
    });

    const effShelf = getEffectiveShelfLife(ing, ingredientCategories);
    const isNearExpiry =
      effShelf.value !== null && oldestBatchDays !== null && oldestBatchDays >= effShelf.value * 0.8;
    if (isNearExpiry) nearExpiryCount++;

    return {
      ingredient: ing,
      categoryLabel: catLabel,
      stockValue: val,
      activeBatchesCount: activeBatches.length,
      oldestBatchDays,
      effectiveShelfLifeDays: effShelf.value,
      isNearExpiry,
      isBelowMin
    };
  }).sort((a, b) => b.stockValue - a.stockValue);

  const byCategory = Array.from(byCategoryMap.values())
    .map(c => ({
      ...c,
      percent: totalInventoryValue > 0 ? (c.value / totalInventoryValue) * 100 : 0
    }))
    .sort((a, b) => b.value - a.value);

  const wastesFiltered = wastes.filter(w => isInDateRange(w.date, startDate, endDate));
  const wasteReasonMap = new Map<string, { reason: string; label: string; count: number; costLost: number }>();
  let totalWasteCost = 0;
  let recoveredWasteCount = 0;

  wastesFiltered.forEach(w => {
    totalWasteCost += Number(w.costLost) || 0;
    if (w.recoveredIntoBatch) recoveredWasteCount++;
    const key = w.reason || 'otros';
    const rec = wasteReasonMap.get(key) || {
      reason: key,
      label: WASTE_REASON_LABELS[key] || key,
      count: 0,
      costLost: 0
    };
    rec.count += 1;
    rec.costLost += Number(w.costLost) || 0;
    wasteReasonMap.set(key, rec);
  });

  const completedProductions = productionFiltered.filter(p => p.status === 'completado');
  let totalEstQty = 0;
  let totalResQty = 0;
  let totalProdCost = 0;
  completedProductions.forEach(op => {
    totalProdCost += Number(op.totalActualCost) || 0;
    (op.items || []).forEach(it => {
      totalEstQty += Number(it.estimatedQuantity) || 0;
      totalResQty += Number(it.resultQuantity) || 0;
    });
  });

  const inventory: InventoryAndWasteReport = {
    totalInventoryValue,
    totalItemsCount: ingredients.length,
    lowStockCount,
    nearExpiryCount,
    byCategory,
    valuationRows,
    totalWasteCost,
    recoveredWasteCount,
    wasteCount: wastesFiltered.length,
    wasteByReason: Array.from(wasteReasonMap.values()).sort((a, b) => b.costLost - a.costLost),
    wastesFiltered,
    productionSummary: {
      completedCount: completedProductions.length,
      totalEstimatedQty: totalEstQty,
      totalResultQty: totalResQty,
      efficiencyPercent: totalEstQty > 0 ? (totalResQty / totalEstQty) * 100 : 100,
      totalActualCost: totalProdCost
    },
    productionFiltered
  };

  // ---------------- 4. COMPRAS, PROVEEDORES E IGV ----------------
  const invoicesFiltered = detailedInvoices.filter(
    inv => inv.status !== 'Anulado' && isInDateRange(inv.purchaseDate || inv.registerDate, startDate, endDate)
  );
  const quickPurchasesFiltered = purchases.filter(p => isInDateRange(p.date, startDate, endDate));

  let taxableOperationTotal = 0;
  let unaffectedOperationTotal = 0;
  let purchaseIgvTotal = 0;
  let invoicesGrandTotal = 0;
  let pendingCreditCount = 0;
  let pendingCreditAmount = 0;

  const supplierSpendMap = new Map<string, { supplier: string; docsCount: number; totalSpend: number }>();
  const priceAlerts: PurchasesAndTaxReport['priceAlerts'] = [];

  invoicesFiltered.forEach(inv => {
    taxableOperationTotal += Number(inv.taxableOperation) || 0;
    unaffectedOperationTotal += Number(inv.unaffectedOperation) || 0;
    purchaseIgvTotal += Number(inv.taxes) || 0;
    invoicesGrandTotal += Number(inv.total) || 0;

    if (inv.paymentType && inv.paymentType.toLowerCase().includes('crédito')) {
      pendingCreditCount++;
      pendingCreditAmount += Number(inv.total) || 0;
    }

    const supName = (inv.supplier || 'Sin proveedor').trim();
    const sRec = supplierSpendMap.get(supName) || { supplier: supName, docsCount: 0, totalSpend: 0 };
    sRec.docsCount += 1;
    sRec.totalSpend += Number(inv.total) || 0;
    supplierSpendMap.set(supName, sRec);

    (inv.items || []).forEach(it => {
      const ing = ingredientsMap.get(it.ingredientId);
      const ctrlPres = ing?.presentations?.find(p => p.isControlUnit) || ing?.presentations?.[0];
      const maxCost = ctrlPres && ctrlPres.maxCost > 0 ? ctrlPres.maxCost : null;
      const unitVal = Number(it.unitValue) || (it.quantity > 0 ? it.total / it.quantity : 0);
      const exceededMaxCost = maxCost !== null && unitVal > maxCost;

      if ((Number(it.costVariationPercent) || 0) > 0 || exceededMaxCost) {
        priceAlerts.push({
          ingredientId: it.ingredientId,
          ingredientName: it.name,
          unit: ing?.unit || 'und',
          invoiceNumber: `${inv.series}-${inv.number}`,
          date: inv.purchaseDate || inv.registerDate,
          unitValue: unitVal,
          costVariationPercent: Number(it.costVariationPercent) || 0,
          presentationMaxCost: maxCost,
          exceededMaxCost
        });
      }
    });
  });

  let quickPurchasesTotal = 0;
  quickPurchasesFiltered.forEach(p => {
    quickPurchasesTotal += Number(p.totalAmount) || 0;
    const supName = (p.supplier || 'Mercado / Compra rápida').trim();
    const sRec = supplierSpendMap.get(supName) || { supplier: supName, docsCount: 0, totalSpend: 0 };
    sRec.docsCount += 1;
    sRec.totalSpend += Number(p.totalAmount) || 0;
    supplierSpendMap.set(supName, sRec);
  });

  const totalSpend = invoicesGrandTotal + quickPurchasesTotal;
  const bySupplier = Array.from(supplierSpendMap.values())
    .map(s => ({
      ...s,
      sharePercent: totalSpend > 0 ? (s.totalSpend / totalSpend) * 100 : 0
    }))
    .sort((a, b) => b.totalSpend - a.totalSpend);

  const pendingPurchaseOrdersCount = purchaseOrders.filter(
    po => po.status === 'borrador' || po.status === 'enviada'
  ).length;

  const purchasesReport: PurchasesAndTaxReport = {
    invoicesCount: invoicesFiltered.length,
    quickPurchasesCount: quickPurchasesFiltered.length,
    taxableOperationTotal,
    unaffectedOperationTotal,
    igvTotal: purchaseIgvTotal,
    invoicesGrandTotal,
    quickPurchasesTotal,
    totalSpend,
    pendingCreditCount,
    pendingCreditAmount,
    pendingPurchaseOrdersCount,
    bySupplier,
    priceAlerts: priceAlerts.sort((a, b) => b.costVariationPercent - a.costVariationPercent),
    invoicesFiltered
  };

  void totalMenuRevenue;

  return {
    startDate,
    endDate,
    sales,
    demand,
    inventory,
    purchases: purchasesReport
  };
}
