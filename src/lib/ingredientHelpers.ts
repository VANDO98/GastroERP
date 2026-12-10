import type {
  Combo,
  DetailedPurchaseInvoice,
  Ingredient,
  IngredientCategory,
  MenuConfig,
  MeasurementUnit,
  PurchaseRecord,
  Supplier
} from '../types';

export interface EffectiveParamResult {
  value: number | null;
  source: 'insumo' | 'categoria' | 'ninguno';
  categoryLabel?: string;
}

export function formatLocalYmd(input: string | Date): string {
  if (typeof input === 'string') {
    const trimmed = input.trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
    const d = new Date(trimmed);
    if (!Number.isNaN(d.getTime())) {
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, '0');
      const day = String(d.getDate()).padStart(2, '0');
      return `${y}-${m}-${day}`;
    }
    return trimmed.slice(0, 10);
  }
  const y = input.getFullYear();
  const m = String(input.getMonth() + 1).padStart(2, '0');
  const day = String(input.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function findCategoryForIngredient(
  ing: Ingredient,
  categories: IngredientCategory[]
): IngredientCategory | undefined {
  if (!ing.category) return undefined;
  return categories.find(c => c.id === ing.category || c.name === ing.category);
}

/**
 * Resuelve el Lead Time efectivo (en días) sin valores hardcodeados.
 * Prioriza configuración individual del insumo y luego la de su categoría.
 */
export function getEffectiveLeadTime(
  ing: Ingredient,
  categories: IngredientCategory[]
): EffectiveParamResult {
  if (ing.leadTimeDays !== undefined && ing.leadTimeDays !== null && Number.isFinite(ing.leadTimeDays) && ing.leadTimeDays > 0) {
    return { value: Number(ing.leadTimeDays), source: 'insumo' };
  }
  const cat = findCategoryForIngredient(ing, categories);
  if (cat && cat.defaultLeadTimeDays !== undefined && cat.defaultLeadTimeDays !== null && Number.isFinite(cat.defaultLeadTimeDays) && cat.defaultLeadTimeDays > 0) {
    return { value: Number(cat.defaultLeadTimeDays), source: 'categoria', categoryLabel: cat.label };
  }
  return { value: null, source: 'ninguno', categoryLabel: cat?.label };
}

/**
 * Resuelve la Vida Útil promedio efectiva (en días) sin valores hardcodeados.
 * Prioriza configuración individual del insumo y luego la de su categoría.
 */
export function getEffectiveShelfLife(
  ing: Ingredient,
  categories: IngredientCategory[]
): EffectiveParamResult {
  if (ing.shelfLifeDays !== undefined && ing.shelfLifeDays !== null && Number.isFinite(ing.shelfLifeDays) && ing.shelfLifeDays > 0) {
    return { value: Number(ing.shelfLifeDays), source: 'insumo' };
  }
  const cat = findCategoryForIngredient(ing, categories);
  if (cat && cat.defaultShelfLifeDays !== undefined && cat.defaultShelfLifeDays !== null && Number.isFinite(cat.defaultShelfLifeDays) && cat.defaultShelfLifeDays > 0) {
    return { value: Number(cat.defaultShelfLifeDays), source: 'categoria', categoryLabel: cat?.label };
  }
  return { value: null, source: 'ninguno', categoryLabel: cat?.label };
}

export function unitToRestauranLabel(unit: MeasurementUnit): string {
  if (unit === 'kg') return 'KILOS';
  if (unit === 'L') return 'LITROS';
  return 'UNIDADES';
}

export interface IngredientQuickStats {
  recipesCount: number;
  finalDishesCount: number;
  purchaseCount90d: number;
  distinctSuppliersCount: number;
  avgPurchaseFrequencyDays: number | null;
  purchaseVolumeSharePercent: number;
  minObservedUnitCost: number | null;
  maxObservedUnitCost: number | null;
  lastSupplierName: string | null;
}

/**
 * Calcula estadísticas en vivo para el Drawer de visualización rápida de un insumo.
 */
export function computeIngredientQuickStats(params: {
  ingredient: Ingredient;
  menuConfig: MenuConfig;
  combos: Combo[];
  detailedInvoices: DetailedPurchaseInvoice[];
  purchases: PurchaseRecord[];
  suppliers: Supplier[];
}): IngredientQuickStats {
  const { ingredient, menuConfig, combos, detailedInvoices, purchases, suppliers } = params;
  const allProducts = menuConfig.lines.flatMap(l => l.categories.flatMap(c => c.products));

  let recipesCount = 0;
  let finalDishesCount = 0;
  const matchedFinalIds = new Set<string>();

  allProducts.forEach(p => {
    const usesInBom = (p.recipeBom || []).some(b => b.ingredientId === ingredient.id);
    const usesInMods = (p.quickModifiers || []).some(
      m =>
        m.ingredientId === ingredient.id ||
        (m.inventoryImpact || []).some(imp => imp.ingredientId === ingredient.id) ||
        (m.allowedIngredientIds || []).includes(ingredient.id)
    );
    const usesInSlots = (p.flavorSlots || []).some(
      s =>
        s.category === ingredient.category ||
        (s.allowedIngredientIds || []).includes(ingredient.id)
    );
    const usesInServings = (p.servingOptions || []).some(
      so =>
        so.ingredientId === ingredient.id ||
        (so.disposables || []).some(d => d.ingredientId === ingredient.id)
    );

    if (usesInBom || usesInMods || usesInSlots || usesInServings) {
      recipesCount++;
      const isBase = p.recipeType === 'base' || p.recipeType === 'intermedia' || p.sku.startsWith('SUB-');
      if (!isBase) {
        finalDishesCount++;
        matchedFinalIds.add(p.id);
      }
    }
  });

  combos.forEach(c => {
    if ((c.items || []).some(ci => matchedFinalIds.has(ci.productId))) {
      finalDishesCount++;
    }
  });

  // Compras de los últimos 90 días
  const nowMs = Date.now();
  const ninetyDaysAgoMs = nowMs - 90 * 24 * 60 * 60 * 1000;

  let totalAllPurchasesAmount90d = 0;
  let ingPurchaseAmount90d = 0;
  let purchaseCount90d = 0;
  const purchaseTimestamps: number[] = [];
  const supplierSet = new Set<string>();
  let minObservedUnitCost: number | null = null;
  let maxObservedUnitCost: number | null = null;
  let lastPurchaseDateMs = 0;
  let lastSupplierName: string | null = null;

  const trackCost = (unitCost: number) => {
    if (!Number.isFinite(unitCost) || unitCost <= 0) return;
    minObservedUnitCost = minObservedUnitCost === null ? unitCost : Math.min(minObservedUnitCost, unitCost);
    maxObservedUnitCost = maxObservedUnitCost === null ? unitCost : Math.max(maxObservedUnitCost, unitCost);
  };

  detailedInvoices.forEach(inv => {
    if (inv.status === 'Anulado') return;
    const ms = new Date(inv.purchaseDate || inv.registerDate).getTime();
    if (Number.isNaN(ms)) return;
    const isIn90d = ms >= ninetyDaysAgoMs;

    inv.items.forEach(it => {
      if (isIn90d) totalAllPurchasesAmount90d += it.total || 0;
      if (it.ingredientId === ingredient.id) {
        const unitCost = it.quantity > 0 ? it.total / it.quantity : it.unitValue;
        trackCost(unitCost);
        if (isIn90d) {
          purchaseCount90d++;
          ingPurchaseAmount90d += it.total || 0;
          purchaseTimestamps.push(ms);
          if (inv.supplier) supplierSet.add(inv.supplier.trim());
        }
        if (ms >= lastPurchaseDateMs && inv.supplier) {
          lastPurchaseDateMs = ms;
          lastSupplierName = inv.supplier;
        }
      }
    });
  });

  purchases.forEach(p => {
    const ms = new Date(p.date).getTime();
    if (Number.isNaN(ms)) return;
    const isIn90d = ms >= ninetyDaysAgoMs;
    if (isIn90d) totalAllPurchasesAmount90d += p.totalAmount || 0;
    if (p.ingredientId === ingredient.id) {
      trackCost(p.costPerUnit);
      if (isIn90d) {
        purchaseCount90d++;
        ingPurchaseAmount90d += p.totalAmount || 0;
        purchaseTimestamps.push(ms);
        if (p.supplier) supplierSet.add(p.supplier.trim());
      }
      if (ms >= lastPurchaseDateMs && p.supplier) {
        lastPurchaseDateMs = ms;
        lastSupplierName = p.supplier;
      }
    }
  });

  let avgPurchaseFrequencyDays: number | null = null;
  if (purchaseTimestamps.length >= 2) {
    const sorted = [...purchaseTimestamps].sort((a, b) => a - b);
    const spanDays = (sorted[sorted.length - 1] - sorted[0]) / (1000 * 60 * 60 * 24);
    avgPurchaseFrequencyDays = Math.max(1, Math.round(spanDays / (sorted.length - 1)));
  } else if (purchaseTimestamps.length === 1) {
    avgPurchaseFrequencyDays = 1;
  }

  const configuredSupplier = ingredient.defaultSupplierId
    ? suppliers.find(s => s.id === ingredient.defaultSupplierId)?.name
    : undefined;

  return {
    recipesCount,
    finalDishesCount,
    purchaseCount90d,
    distinctSuppliersCount: supplierSet.size,
    avgPurchaseFrequencyDays,
    purchaseVolumeSharePercent:
      totalAllPurchasesAmount90d > 0 ? (ingPurchaseAmount90d / totalAllPurchasesAmount90d) * 100 : 0,
    minObservedUnitCost,
    maxObservedUnitCost,
    lastSupplierName: configuredSupplier || lastSupplierName
  };
}
