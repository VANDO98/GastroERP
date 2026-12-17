import type {
  Ingredient,
  InventoryBatch,
  OrderItem,
  Product,
  ToppingMaster
} from '../types';
import { getEffectiveBomMultiplier } from './servingHelpers';

export const DEFAULT_ICE_CREAM_DENSITY_KG_PER_L = 0.63;

/**
 * Convierte una cantidad desde la unidad de receta/slot (`fromUnit`: kg, g, L, ml, und)
 * hacia la unidad base del insumo en inventario (`toUnit`: kg, L, und).
 * Evita asumir 1 L = 1 kg en insumos con densidad distinta (ej. helado artesanal ~0.63 kg/L).
 */
export function convertRecipeUnitToIngredientUnit(
  qty: number,
  fromUnit?: string,
  toUnit?: string,
  densityKgPerL?: number | null
): number {
  const cleanQty = Number(qty || 0);
  if (!Number.isFinite(cleanQty) || cleanQty === 0) return 0;

  const norm = (u?: string): { base: 'kg' | 'L' | 'und' | 'other'; factor: number } => {
    const clean = String(u || '').trim().toLowerCase();
    if (clean === 'kg' || clean === 'kgm') return { base: 'kg', factor: 1 };
    if (clean === 'g' || clean === 'gr' || clean === 'grm') return { base: 'kg', factor: 0.001 };
    if (clean === 'l' || clean === 'lt' || clean === 'ltr') return { base: 'L', factor: 1 };
    if (clean === 'ml' || clean === 'mlt') return { base: 'L', factor: 0.001 };
    if (clean === 'und' || clean === 'niu' || clean === 'u') return { base: 'und', factor: 1 };
    return { base: 'other', factor: 1 };
  };

  const src = norm(fromUnit);
  const dst = norm(toUnit || fromUnit);
  if (src.base === 'other' || dst.base === 'other') return cleanQty;

  const baseQty = cleanQty * src.factor;
  if (src.base === dst.base) {
    return Number((baseQty / dst.factor).toFixed(4));
  }

  const effectiveDensity =
    densityKgPerL !== undefined && densityKgPerL !== null && Number(densityKgPerL) > 0
      ? Number(densityKgPerL)
      : DEFAULT_ICE_CREAM_DENSITY_KG_PER_L;

  if (src.base === 'L' && dst.base === 'kg') {
    return Number(((baseQty * effectiveDensity) / dst.factor).toFixed(4));
  }
  if (src.base === 'kg' && dst.base === 'L') {
    return Number((baseQty / effectiveDensity / dst.factor).toFixed(4));
  }
  return cleanQty;
}

export interface ItemDeductionEntry {
  ingredientId: string;
  totalQty: number;
  isDisposable: boolean;
}

export interface ComputeOrderItemDeductionsParams {
  item: OrderItem;
  ingredientsList: Ingredient[];
  allProducts: Product[];
  toppingsMaster: ToppingMaster[];
  enableDisposables?: boolean;
}

/**
 * Deduce una cantidad de un insumo usando lotes FIFO y recalcula su costo promedio ponderado restante.
 */
export function deductFifoFromIngredient(
  ing: Ingredient,
  amountToDeduct: number
): { updatedIngredient: Ingredient; costOfDeduction: number } {
  let remainingNeeded = amountToDeduct;
  let costOfDeduction = 0;

  const currentBatches: InventoryBatch[] =
    ing.batches && ing.batches.length > 0
      ? ing.batches.map(b => ({ ...b }))
      : [
          {
            id: `batch-${ing.id}-legacy`,
            date: new Date().toISOString(),
            initialQty: Math.max(ing.stock, 0),
            remainingQty: Math.max(ing.stock, 0),
            unitCost: ing.costPerUnit
          }
        ];

  const updatedBatches: InventoryBatch[] = [];

  for (const batch of currentBatches) {
    if (remainingNeeded <= 0) {
      updatedBatches.push(batch);
      continue;
    }

    if (batch.remainingQty <= remainingNeeded) {
      costOfDeduction += batch.remainingQty * batch.unitCost;
      remainingNeeded -= batch.remainingQty;
      updatedBatches.push({ ...batch, remainingQty: 0 });
    } else {
      costOfDeduction += remainingNeeded * batch.unitCost;
      updatedBatches.push({
        ...batch,
        remainingQty: Number((batch.remainingQty - remainingNeeded).toFixed(3))
      });
      remainingNeeded = 0;
    }
  }

  const activeBatches = updatedBatches.filter(b => b.remainingQty > 0.0001);
  const newStock = Number((ing.stock - amountToDeduct).toFixed(3));

  let newAvgCost = ing.costPerUnit;
  if (activeBatches.length > 0) {
    const totalBatchValue = activeBatches.reduce((acc, b) => acc + b.remainingQty * b.unitCost, 0);
    const totalBatchQty = activeBatches.reduce((acc, b) => acc + b.remainingQty, 0);
    if (totalBatchQty > 0) {
      newAvgCost = Number((totalBatchValue / totalBatchQty).toFixed(2));
    }
  }

  return {
    updatedIngredient: {
      ...ing,
      stock: newStock,
      costPerUnit: newAvgCost,
      batches: activeBatches,
      lastUpdated: new Date().toISOString()
    },
    costOfDeduction
  };
}

/**
 * Resuelve de forma determinista el consumo total de inventario (BOM + pulpas rescate + slots +
 * presentaciones + toppings - exclusiones) y el costo unitario proyectado de un OrderItem.
 */
export function computeOrderItemDeductions({
  item,
  ingredientsList,
  allProducts,
  toppingsMaster,
  enableDisposables = false
}: ComputeOrderItemDeductionsParams): {
  entries: ItemDeductionEntry[];
  unitCost: number;
} {
  const modLabelsLower = (item.selectedModifiers || []).map(m => m.label.toLowerCase());
  const hasSinAzucar =
    item.selectedModifiers?.some(m => m.id === 'mod-sin-azucar') ||
    modLabelsLower.some(l => l.includes('sin azucar') || l.includes('sin azúcar'));
  const hasSinMayonesa = modLabelsLower.some(l => l.includes('sin mayonesa'));
  const hasSinMantequilla = modLabelsLower.some(l => l.includes('sin mantequilla'));

  const isUsingRescuePulp = item.selectedSourceType === 'pulpa_rescate';
  const getEffectiveIngredientAndQty = (origId: string, origQty: number) => {
    const fruitSelection = item.selectedFruitSources?.[origId];
    const usePulp = fruitSelection !== undefined ? fruitSelection === 'pulpa_rescate' : isUsingRescuePulp;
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
  };

  // Exclusiones dinámicas configuradas desde ToppingsMaster / Recetas (actionType === 'exclude')
  const excludedIngredientIds = new Set<string>();
  (item.selectedModifiers || []).forEach(mod => {
    const masterTop = mod.toppingMasterId
      ? toppingsMaster.find(t => t.id === mod.toppingMasterId)
      : undefined;
    if (mod.actionType === 'exclude' || masterTop?.actionType === 'exclude') {
      const targetExcludedId = mod.ingredientId || masterTop?.ingredientId;
      if (targetExcludedId) excludedIngredientIds.add(targetExcludedId);
    }
  });

  const isExcludedIngredient = (ingId: string, ingName?: string) => {
    if (excludedIngredientIds.has(ingId)) return true;
    const lower = (ingName || '').toLowerCase();
    if (hasSinAzucar && (ingId.includes('azucar') || lower.includes('azucar') || lower.includes('azúcar'))) {
      return true;
    }
    if (hasSinMayonesa && (ingId.includes('mayonesa') || lower.includes('mayonesa'))) {
      return true;
    }
    if (hasSinMantequilla && (ingId.includes('mantequilla') || lower.includes('mantequilla'))) {
      return true;
    }
    return false;
  };

  const perUnitEntries: Array<{ ingredientId: string; qtyPerUnit: number; isDisposable: boolean }> = [];
  const bomMult = getEffectiveBomMultiplier(item.selectedServing);

  if (item.isCombo && item.comboItems) {
    item.comboItems.forEach(ci => {
      const prod = allProducts.find(p => p.id === ci.productId);
      if (!prod) return;
      prod.recipeBom.forEach(bom => {
        const { targetId, quantity } = getEffectiveIngredientAndQty(bom.ingredientId, bom.quantity);
        const ing = ingredientsList.find(i => i.id === targetId);
        const isDisp = Boolean(bom.isDisposable || ing?.itemType === 'descartable');
        if (isDisp && !enableDisposables) return;
        if (isExcludedIngredient(targetId, ing?.name)) return;
        perUnitEntries.push({
          ingredientId: targetId,
          qtyPerUnit: convertRecipeUnitToIngredientUnit(
            quantity * ci.quantity,
            bom.unit,
            ing?.unit,
            ing?.densityKgPerL
          ),
          isDisposable: isDisp
        });
      });
    });
  } else {
    const prod = allProducts.find(p => p.id === item.productId);
    const sourceBom = item.recipeBom && item.recipeBom.length > 0 ? item.recipeBom : prod?.recipeBom || [];
    sourceBom.forEach(bom => {
      const { targetId, quantity } = getEffectiveIngredientAndQty(bom.ingredientId, bom.quantity);
      const ing = ingredientsList.find(i => i.id === targetId);
      const isDisp = Boolean(bom.isDisposable || ing?.itemType === 'descartable');
      if (isDisp && !enableDisposables) return;
      if (isExcludedIngredient(targetId, ing?.name)) return;
      perUnitEntries.push({
        ingredientId: targetId,
        qtyPerUnit: convertRecipeUnitToIngredientUnit(
          isDisp ? quantity : quantity * bomMult,
          bom.unit,
          ing?.unit,
          ing?.densityKgPerL
        ),
        isDisposable: isDisp
      });
    });
  }

  // Slots dinámicos (ej. bolas de helado, panes, proteínas) escalados por presentación y convertidos a unidad del insumo
  if (item.selectedSlots && item.selectedSlots.length > 0) {
    item.selectedSlots.forEach(slot => {
      if (slot.ingredientId && slot.quantity > 0) {
        const ing = ingredientsList.find(i => i.id === slot.ingredientId);
        perUnitEntries.push({
          ingredientId: slot.ingredientId,
          qtyPerUnit: convertRecipeUnitToIngredientUnit(
            slot.quantity * bomMult,
            slot.unit,
            ing?.unit,
            ing?.densityKgPerL
          ),
          isDisposable: false
        });
      }
    });
  }

  // Presentación / descartables de servido seleccionados explícitamente (quedan 1×)
  if (item.selectedServing) {
    if (item.selectedServing.disposables && item.selectedServing.disposables.length > 0) {
      item.selectedServing.disposables.forEach(d => {
        if (d.ingredientId && d.quantity > 0) {
          perUnitEntries.push({ ingredientId: d.ingredientId, qtyPerUnit: d.quantity, isDisposable: true });
        }
      });
    } else if (item.selectedServing.ingredientId) {
      perUnitEntries.push({ ingredientId: item.selectedServing.ingredientId, qtyPerUnit: 1, isDisposable: true });
    }
  }

  // Modificadores y toppings adicionales (excluyendo actionType === 'exclude')
  (item.selectedModifiers || []).forEach(mod => {
    const masterTop = mod.toppingMasterId
      ? toppingsMaster.find(t => t.id === mod.toppingMasterId)
      : undefined;
    if (mod.actionType === 'exclude' || masterTop?.actionType === 'exclude') {
      return;
    }

    const effectiveIngredientId = mod.selectedVariantIngredientId || mod.ingredientId;
    if (effectiveIngredientId && mod.quantity && mod.quantity > 0) {
      const ing = ingredientsList.find(i => i.id === effectiveIngredientId);
      perUnitEntries.push({
        ingredientId: effectiveIngredientId,
        qtyPerUnit: convertRecipeUnitToIngredientUnit(
          mod.quantity,
          mod.unit,
          ing?.unit,
          ing?.densityKgPerL
        ),
        isDisposable: false
      });
      return;
    }
    if (masterTop) {
      const targetIngId = mod.selectedVariantIngredientId || masterTop.ingredientId;
      if (masterTop.portionQuantity > 0) {
        perUnitEntries.push({ ingredientId: targetIngId, qtyPerUnit: masterTop.portionQuantity, isDisposable: false });
      }
      return;
    }
    const prod = allProducts.find(p => p.id === item.productId);
    const foundMod = prod?.quickModifiers.find(m => m.id === mod.id);
    if (foundMod?.actionType === 'exclude') return;
    const fallbackIngId = mod.selectedVariantIngredientId || foundMod?.ingredientId;
    if (fallbackIngId && foundMod?.quantity) {
      perUnitEntries.push({ ingredientId: fallbackIngId, qtyPerUnit: foundMod.quantity, isDisposable: false });
    } else if (foundMod?.inventoryImpact) {
      foundMod.inventoryImpact.forEach(impact => {
        perUnitEntries.push({ ingredientId: impact.ingredientId, qtyPerUnit: impact.qtyDelta, isDisposable: false });
      });
    }
  });

  let unitCost = perUnitEntries.reduce((acc, entry) => {
    const ing = ingredientsList.find(i => i.id === entry.ingredientId);
    return acc + (ing ? ing.costPerUnit * entry.qtyPerUnit : 0);
  }, 0);

  if (perUnitEntries.length === 0) {
    const prod = allProducts.find(p => p.id === item.productId);
    if (prod?.targetCost) unitCost = prod.targetCost;
  }

  return {
    entries: perUnitEntries.map(e => ({
      ingredientId: e.ingredientId,
      totalQty: e.qtyPerUnit * item.quantity,
      isDisposable: e.isDisposable
    })),
    unitCost: Number(unitCost.toFixed(2))
  };
}
