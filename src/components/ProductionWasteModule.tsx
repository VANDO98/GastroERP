import React, { useState, useMemo } from 'react';
import {
  Trash2,
  Sparkles,
  CheckCircle2,
  Clock,
  Plus,
  Search,
  Eye,
  Factory
} from 'lucide-react';
import confetti from 'canvas-confetti';
import { useApp } from '../context/AppContext';
import type {
  ProductionOrder,
  ProductionOrderItem,
  ProductionOrderIngredient,
  MeasurementUnit,
  BomItem
} from '../types';
import { ProductionHistoryTab } from './production/ProductionHistoryTab';
import { ProductionWastesTab } from './production/ProductionWastesTab';
import {
  ProductionDetailModals,
  type ProductionRecipePreviewItem
} from './production/ProductionDetailModals';

interface RecipeOption {
  id: string;
  code: string;
  name: string;
  unit: MeasurementUnit;
  recipeBom: BomItem[];
  targetIngredientId?: string;
  isSubrecipe: boolean;
}

type FormRecipeItem = ProductionRecipePreviewItem;

export const ProductionWasteModule: React.FC = () => {
  const {
    ingredients,
    menuConfig,
    companyConfig,
    wastes,
    addWaste,
    productionOrders,
    addProductionOrder,
    themeMode
  } = useApp();

  const isLight = themeMode !== 'dark';
  const [activeSubTab, setActiveSubTab] = useState<'prepare' | 'history' | 'wastes'>('prepare');

  // =========================================================================
  // 1. PREPARAR RECETAS (NUEVA ORDEN DE PRODUCCIÓN)
  // =========================================================================
  const [opWarehouse, setOpWarehouse] = useState<string>('Barra Central / Zumos');
  const [opDate, setOpDate] = useState<string>(() => new Date().toISOString().split('T')[0]);
  const [opResponsible, setOpResponsible] = useState<string>('Operario Barra / Turno 1');
  const [opNotes, setOpNotes] = useState<string>('');
  const [recipeSearch, setRecipeSearch] = useState<string>('');
  const [viewingOpDetail, setViewingOpDetail] = useState<ProductionOrder | null>(null);
  const [opDetailTab, setOpDetailTab] = useState<'byRecipe' | 'byCategory'>('byRecipe');
  const [notificationMsg, setNotificationMsg] = useState<string | null>(null);
  const [ingredientWasteInput, setIngredientWasteInput] = useState<Record<string, number>>({});
  const [ingredientRealInput, setIngredientRealInput] = useState<Record<string, number>>({});
  const [viewingRecipeDetail, setViewingRecipeDetail] = useState<FormRecipeItem | null>(null);

  const showNotice = (msg: string) => {
    setNotificationMsg(msg);
    setTimeout(() => setNotificationMsg(null), 4000);
  };

  // Recopilar catálogo de todas las recetas y subrecetas disponibles para producción
  const availableRecipes: RecipeOption[] = useMemo(() => {
    const list: RecipeOption[] = [];

    // 1. Recetas y Subrecetas desde el Menú Oficial persistido en SQLite
    menuConfig.lines.forEach(line => {
      line.categories.forEach(cat => {
        cat.products.forEach(p => {
          if (p.recipeType === 'base' || p.sku.startsWith('SUB-') || (p.recipeBom && p.recipeBom.length > 0)) {
            const derivedIngId = `ing-${p.id.replace('prod-', '').replace('rec-', '')}`;
            const matchingIng =
              ingredients.find(i => i.recipeId === p.id) ||
              ingredients.find(i => i.id === derivedIngId) ||
              ingredients.find(i => i.code === p.sku);
            list.push({
              id: p.id,
              code: p.sku,
              name: p.name,
              unit: (p.yieldUnit as MeasurementUnit) || 'kg',
              recipeBom: p.recipeBom || [],
              targetIngredientId: matchingIng?.id,
              isSubrecipe: cat.id === 'cat-subrecetas-base' || p.recipeType === 'base' || p.sku.startsWith('SUB-')
            });
          }
        });
      });
    });

    return list;
  }, [menuConfig, ingredients]);

  // Recetas seleccionadas en la orden de preparación actual (comienza en blanco según solicitud del usuario)
  const [selectedRecipes, setSelectedRecipes] = useState<FormRecipeItem[]>([]);

  // Número de orden autogenerado
  const nextOrderNumber = useMemo(() => {
    return `OP-${3635 + productionOrders.length}`;
  }, [productionOrders.length]);

  // Lote autogenerado
  const nextBatchNumber = useMemo(() => {
    const dateClean = opDate.replace(/-/g, '');
    const firstCode = selectedRecipes[0]?.recipeCode || 'BATCH';
    return `LOTE-${firstCode}-${dateClean}`;
  }, [opDate, selectedRecipes]);

  // Añadir receta a la tabla de preparación
  const handleAddRecipeToForm = (recipe: RecipeOption) => {
    if (selectedRecipes.some(r => r.recipeId === recipe.id)) {
      showNotice(`La receta "${recipe.name}" ya está en la lista.`);
      return;
    }
    const isUnit = recipe.unit === 'und';
    const defaultQty = isUnit ? 1 : 1.0;

    setSelectedRecipes(prev => [
      ...prev,
      {
        recipeId: recipe.id,
        recipeCode: recipe.code,
        recipeName: recipe.name,
        unit: recipe.unit,
        estimatedQuantity: defaultQty,
        resultQuantity: defaultQty,
        bom: recipe.recipeBom,
        targetIngredientId: recipe.targetIngredientId
      }
    ]);
    setRecipeSearch('');
  };

  const handleUpdateRecipeQuantities = (
    index: number,
    field: 'estimatedQuantity' | 'resultQuantity',
    value: number
  ) => {
    setSelectedRecipes(prev => {
      const next = [...prev];
      next[index] = { ...next[index], [field]: value };
      return next;
    });
  };

  const handleRemoveRecipeFromForm = (index: number) => {
    setSelectedRecipes(prev => prev.filter((_, i) => i !== index));
  };

  // Explosión BOM de Insumos requeridos calculados en tiempo real (Excluye estrictamente descartables)
  const explodedRequiredIngredients = useMemo(() => {
    const map = new Map<string, {
      ingredient: typeof ingredients[0];
      quantityRequired: number;
      unit: MeasurementUnit;
    }>();

    selectedRecipes.forEach(rec => {
      rec.bom.forEach(bomItem => {
        const ing = ingredients.find(i => i.id === bomItem.ingredientId);
        if (!ing) return;

        // Los descartables (empaques, vasos, tapas, bolsas) NO se consumen en cocina/producción
        // Su salida se efectúa exclusivamente en el POS con las órdenes de venta
        const isDisposable = bomItem.isDisposable ||
          ing.itemType === 'descartable' ||
          (ing.category || '').toLowerCase().includes('descartable') ||
          ing.code?.startsWith('DES-');
        if (isDisposable) return;

        const needed = bomItem.quantity * rec.estimatedQuantity;

        if (map.has(ing.id)) {
          const curr = map.get(ing.id)!;
          curr.quantityRequired += needed;
        } else {
          map.set(ing.id, {
            ingredient: ing,
            quantityRequired: needed,
            unit: bomItem.unit
          });
        }
      });
    });

    const result: ProductionOrderIngredient[] = [];
    map.forEach(entry => {
      const ing = entry.ingredient;
      const reqQty = Number(entry.quantityRequired.toFixed(3));
      // Cantidad real retirada del almacén (editable por el operario, por defecto igual al requerimiento teórico)
      const realQty = ingredientRealInput[ing.id] !== undefined
        ? ingredientRealInput[ing.id]
        : reqQty;
      // Merma real reportada durante el proceso de preparación (opcional, 0 por defecto)
      const wasteQty = ingredientWasteInput[ing.id] || 0;
      // % Merma real calculado en base a lo retirado: (Merma / Cant. Real) * 100
      const wastePercent = realQty > 0 ? Number(((wasteQty / realQty) * 100).toFixed(2)) : 0;
      // La cantidad a descontar del almacén es EXACTAMENTE la cantidad real retirada
      const totalToDeduct = Number(realQty.toFixed(3));
      const totalCost = Number((totalToDeduct * ing.costPerUnit).toFixed(2));

      result.push({
        ingredientId: ing.id,
        ingredientName: ing.name,
        ingredientCode: ing.code || 'INS-00',
        category: ing.category || 'general',
        quantityRequired: reqQty,
        quantityReal: realQty,
        unit: entry.unit,
        wastePercent,
        wasteQuantity: Number(wasteQty.toFixed(3)),
        unitCost: ing.costPerUnit,
        totalCost: totalCost,
        currentStock: ing.stock
      });
    });

    return result;
  }, [selectedRecipes, ingredients, ingredientWasteInput, ingredientRealInput]);

  // Descartables asociados a las recetas seleccionadas (Informativos para despacho POS)
  const associatedDisposables = useMemo(() => {
    const map = new Map<string, { ingredient: typeof ingredients[0]; quantity: number }>();
    selectedRecipes.forEach(rec => {
      rec.bom.forEach(bomItem => {
        const ing = ingredients.find(i => i.id === bomItem.ingredientId);
        if (!ing) return;
        const isDisposable = bomItem.isDisposable ||
          ing.itemType === 'descartable' ||
          (ing.category || '').toLowerCase().includes('descartable') ||
          ing.code?.startsWith('DES-');
        if (isDisposable) {
          const needed = bomItem.quantity * rec.estimatedQuantity;
          if (map.has(ing.id)) {
            map.get(ing.id)!.quantity += needed;
          } else {
            map.set(ing.id, { ingredient: ing, quantity: needed });
          }
        }
      });
    });
    return Array.from(map.values());
  }, [selectedRecipes, ingredients]);

  const totalExplodedCost = useMemo(() => {
    return explodedRequiredIngredients.reduce((acc, curr) => acc + curr.totalCost, 0);
  }, [explodedRequiredIngredients]);

  // Finalizar y Registrar Orden de Producción
  const handleFinalizeProduction = () => {
    if (selectedRecipes.length === 0) {
      alert('Por favor agrega al menos una receta a la orden de producción.');
      return;
    }

    const invalidItem = selectedRecipes.find(r => r.estimatedQuantity <= 0 || r.resultQuantity <= 0);
    if (invalidItem) {
      alert(`La receta ${invalidItem.recipeName} tiene una cantidad estimada o resultante inválida.`);
      return;
    }

    // Construir ProductionOrder
    const finalItems: ProductionOrderItem[] = selectedRecipes.map(rec => {
      const wasteQty = Math.max(0, rec.estimatedQuantity - rec.resultQuantity);
      const wastePct = rec.estimatedQuantity > 0 ? (wasteQty / rec.estimatedQuantity) * 100 : 0;
      // Costo proporcional de insumos asignado a esta receta
      const portionCost = totalExplodedCost / selectedRecipes.length;
      const unitCost = rec.resultQuantity > 0 ? portionCost / rec.resultQuantity : 0;

      return {
        recipeId: rec.recipeId,
        recipeName: rec.recipeName,
        recipeCode: rec.recipeCode,
        estimatedQuantity: rec.estimatedQuantity,
        resultQuantity: rec.resultQuantity,
        unit: rec.unit,
        wastePercent: Number(wastePct.toFixed(1)),
        wasteQuantity: Number(wasteQty.toFixed(3)),
        unitCost: Number(unitCost.toFixed(2)),
        totalCost: Number(portionCost.toFixed(2)),
        targetIngredientId: rec.targetIngredientId
      };
    });

    const newOp: ProductionOrder = {
      id: `op-${Date.now()}`,
      orderNumber: nextOrderNumber,
      batchNumber: nextBatchNumber,
      warehouseName: opWarehouse,
      preparedAt: opDate,
      status: 'completado',
      responsibleName: opResponsible,
      items: finalItems,
      requiredIngredients: explodedRequiredIngredients,
      totalEstimatedCost: totalExplodedCost,
      totalActualCost: totalExplodedCost,
      notes: opNotes || undefined,
      createdAt: new Date().toISOString()
    };

    addProductionOrder(newOp);
    confetti({ particleCount: 75, spread: 65, origin: { y: 0.6 } });
    showNotice(`¡Orden de Producción ${newOp.orderNumber} finalizada con éxito! Stock actualizado en almacén.`);
    setActiveSubTab('history');
  };

  // =========================================================================
  // 2. HISTORIAL DE ÓRDENES DE PRODUCCIÓN
  // =========================================================================
  const [historySearch, setHistorySearch] = useState<string>('');

  const filteredProductionOrders = useMemo(() => {
    return productionOrders.filter(op => {
      if (!historySearch.trim()) return true;
      const term = historySearch.toLowerCase();
      return (
        op.orderNumber.toLowerCase().includes(term) ||
        op.responsibleName.toLowerCase().includes(term) ||
        op.items.some(it => it.recipeName.toLowerCase().includes(term))
      );
    });
  }, [productionOrders, historySearch]);

  // Agrupación para modal detalle: Insumos por categoría
  const ingredientsByCategoryInModal = useMemo(() => {
    if (!viewingOpDetail) return [];
    const grouped = new Map<string, { category: string; items: ProductionOrderIngredient[]; total: number }>();

    viewingOpDetail.requiredIngredients.forEach(ing => {
      const cat = ing.category || 'Otros';
      if (!grouped.has(cat)) {
        grouped.set(cat, { category: cat, items: [], total: 0 });
      }
      const g = grouped.get(cat)!;
      g.items.push(ing);
      g.total += ing.totalCost;
    });

    return Array.from(grouped.values());
  }, [viewingOpDetail]);

  // =========================================================================
  // 3. REGISTRO DE MERMAS DIRECTAS
  // =========================================================================
  const [wasteIngId, setWasteIngId] = useState<string>(ingredients[0]?.id || '');
  const [wasteSearchInput, setWasteSearchInput] = useState<string>('');
  const [wasteQty, setWasteQty] = useState<string>('');
  const [wasteReason, setWasteReason] = useState<'vencimiento' | 'deterioro_frio' | 'error_preparacion' | 'merma_corte'>('deterioro_frio');
  const [wasteTimeRange, setWasteTimeRange] = useState<'today' | '7days' | 'month' | 'all'>('today');

  const filteredWasteIngSuggestions = ingredients.filter(ing => {
    if (!wasteSearchInput.trim()) return true;
    const term = wasteSearchInput.toLowerCase();
    return ing.name.toLowerCase().includes(term) || (ing.code && ing.code.toLowerCase().includes(term));
  }).slice(0, 6);

  const handleRecordDirectWaste = (e: React.FormEvent) => {
    e.preventDefault();
    const qty = parseFloat(wasteQty) || 0;
    if (qty <= 0) return;

    const ing = ingredients.find(i => i.id === wasteIngId);
    if (!ing) return;

    addWaste({
      ingredientId: ing.id,
      ingredientName: ing.name,
      quantity: qty,
      unit: ing.unit,
      reason: wasteReason,
      notes: `Merma manual directa: ${wasteReason.replace('_', ' ')}`,
      date: new Date().toISOString()
    });

    showNotice(`Merma de ${qty} ${ing.unit} de ${ing.name} registrada y descontada de inventario.`);
    setWasteQty('');
  };

  const filteredWastes = wastes.filter(w => {
    if (wasteTimeRange === 'all') return true;
    const wasteDate = new Date(w.date).getTime();
    const now = Date.now();
    const oneDayMs = 24 * 60 * 60 * 1000;
    if (wasteTimeRange === 'today') {
      return new Date(w.date).toDateString() === new Date().toDateString();
    }
    if (wasteTimeRange === '7days') return now - wasteDate <= 7 * oneDayMs;
    if (wasteTimeRange === 'month') return now - wasteDate <= 30 * oneDayMs;
    return true;
  });

  const totalWasteLossSol = filteredWastes.reduce((acc, curr) => acc + curr.costLost, 0);

  return (
    <div className={'flex-1 overflow-y-auto p-4 sm:p-6 flex flex-col ' + (isLight ? 'bg-slate-100 text-slate-800' : 'bg-slate-950 text-slate-100')}>
      {/* Notificación Toast */}
      {notificationMsg && (
        <div className="fixed top-5 right-5 z-50 bg-emerald-600 text-white px-4 py-3 rounded-2xl shadow-2xl flex items-center gap-2 text-xs font-black animate-bounce">
          <CheckCircle2 className="w-4 h-4" />
          <span>{notificationMsg}</span>
        </div>
      )}

      {/* Cabecera Principal del Módulo */}
      <div className={`flex flex-wrap items-center justify-between gap-3 pb-4 mb-5 border-b ${isLight ? 'border-slate-300' : 'border-slate-800'}`}>
        <div>
          <div className="flex items-center gap-2">
            <span className={`text-[10px] font-mono uppercase tracking-wider px-2.5 py-0.5 rounded-full font-bold border ${
              isLight ? 'bg-amber-100 text-amber-900 border-amber-300' : 'bg-amber-500/20 text-amber-400 border-amber-500/30'
            }`}>
              Módulo de Producción & Mermas
            </span>
            <span className="text-xs text-slate-400 font-semibold">
              Control de Rendimiento BOM y Trazabilidad por Lote
            </span>
          </div>
          <h1 className={`text-2xl font-black mt-1 flex items-center gap-2.5 ${isLight ? 'text-slate-900' : 'text-white'}`}>
            <Factory className="w-6 h-6 text-orange-500" />
            <span>Gestión de Producción</span>
          </h1>
        </div>

        {/* Selector de Subpestañas */}
        <div className={`flex items-center gap-2 p-1 rounded-2xl border ${
          isLight ? 'bg-slate-100 border-slate-200' : 'bg-slate-900/60 border-slate-800'
        }`}>
          <button
            onClick={() => setActiveSubTab('prepare')}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-black transition-all ${
              activeSubTab === 'prepare'
                ? 'bg-orange-600 text-white shadow-lg shadow-orange-600/30'
                : isLight ? 'text-slate-600 hover:text-slate-900 hover:bg-slate-200' : 'text-slate-400 hover:text-white hover:bg-slate-800'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Preparar Recetas (Nueva OP)</span>
          </button>

          <button
            onClick={() => setActiveSubTab('history')}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-black transition-all ${
              activeSubTab === 'history'
                ? 'bg-orange-600 text-white shadow-lg shadow-orange-600/30'
                : isLight ? 'text-slate-600 hover:text-slate-900 hover:bg-slate-200' : 'text-slate-400 hover:text-white hover:bg-slate-800'
            }`}
          >
            <Clock className="w-3.5 h-3.5" />
            <span>Historial de OPs ({productionOrders.length})</span>
          </button>

          <button
            onClick={() => setActiveSubTab('wastes')}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-black transition-all ${
              activeSubTab === 'wastes'
                ? 'bg-rose-600 text-white shadow-lg shadow-rose-600/30'
                : isLight ? 'text-slate-600 hover:text-slate-900 hover:bg-slate-200' : 'text-slate-400 hover:text-white hover:bg-slate-800'
            }`}
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Mermas Directas</span>
          </button>
        </div>
      </div>

      {/* ========================================================================= */}
      {/* VISTA 1: PREPARAR RECETAS (NUEVA OP) — EXACTO A LA FOTO REFERENCIA */}
      {/* ========================================================================= */}
      {activeSubTab === 'prepare' && (
        <div className="space-y-4">
          {/* Tarjeta de Metadatos de la Orden */}
          <div className={`p-4 rounded-3xl border shadow-sm ${isLight ? 'bg-white border-slate-200' : 'bg-slate-900/80 border-slate-800'}`}>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 text-xs">
              <div>
                <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block mb-1">Local</label>
                <div className="font-black text-slate-900 dark:text-white truncate">{companyConfig?.tradeName || 'Local Principal'}</div>
              </div>

              <div>
                <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block mb-1">Almacén Producción</label>
                <select
                  value={opWarehouse}
                  onChange={e => setOpWarehouse(e.target.value)}
                  className={`w-full p-1.5 rounded-xl border text-xs font-bold ${
                    isLight ? 'bg-slate-50 border-slate-300 text-slate-900' : 'bg-slate-950 border-slate-700 text-white'
                  }`}
                >
                  <option value="Barra Central / Zumos">Barra Central / Zumos</option>
                  <option value="Producción Cocina TV">Producción Cocina TV</option>
                  <option value="Almacén Principal">Almacén Principal</option>
                </select>
              </div>

              <div>
                <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block mb-1">Código OP</label>
                <div className="font-mono font-black text-orange-500 bg-orange-500/10 px-2.5 py-1 rounded-lg border border-orange-500/20 w-fit">
                  {nextOrderNumber}
                </div>
              </div>

              <div>
                <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block mb-1">Fecha</label>
                <input
                  type="date"
                  value={opDate}
                  onChange={e => setOpDate(e.target.value)}
                  className={`w-full p-1.5 rounded-xl border text-xs font-bold ${
                    isLight ? 'bg-slate-50 border-slate-300 text-slate-900' : 'bg-slate-950 border-slate-700 text-white'
                  }`}
                />
              </div>

              <div>
                <label className={`text-[10px] font-bold uppercase tracking-wider block mb-1 ${isLight ? 'text-slate-600' : 'text-slate-400'}`}>Lote Generado</label>
                <div className={`font-mono text-[11px] font-bold p-1.5 rounded-xl border truncate ${
                  isLight ? 'bg-slate-100 text-slate-700 border-slate-300' : 'bg-slate-950/60 text-slate-400 border-slate-800'
                }`}>
                  {nextBatchNumber}
                </div>
              </div>

              <div>
                <label className={`text-[10px] font-bold uppercase tracking-wider block mb-1 ${isLight ? 'text-slate-600' : 'text-slate-400'}`}>Responsable</label>
                <input
                  type="text"
                  value={opResponsible}
                  onChange={e => setOpResponsible(e.target.value)}
                  className={`w-full p-1.5 rounded-xl border text-xs font-bold ${
                    isLight ? 'bg-slate-50 border-slate-300 text-slate-900 focus:bg-white' : 'bg-slate-950 border-slate-700 text-white'
                  }`}
                  placeholder="Operario a cargo..."
                />
              </div>
            </div>
          </div>

          {/* Grid Principal Dividido: Panel Izquierdo (Recetas) + Panel Derecho (Resultantes + Insumos) */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            
            {/* PANEL IZQUIERDO: RECETAS A PREPARAR (6 columnas) */}
            <div className={`lg:col-span-6 p-4 rounded-3xl border flex flex-col justify-between ${
              isLight ? 'bg-white border-slate-200 shadow-sm' : 'bg-slate-900/80 border-slate-800'
            }`}>
              <div>
                <div className="flex items-center justify-between gap-2 mb-3">
                  <h3 className="text-sm font-black flex items-center gap-2 text-slate-900 dark:text-white">
                    <span className="w-2.5 h-2.5 rounded-full bg-orange-500"></span>
                    <span>Recetas a preparar</span>
                  </h3>
                  <span className="text-[11px] font-mono text-slate-400">
                    {selectedRecipes.length} recetas en orden
                  </span>
                </div>

                {/* Buscador de recetas */}
                <div className="relative mb-3">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                  <input
                    type="text"
                    value={recipeSearch}
                    onChange={e => setRecipeSearch(e.target.value)}
                    placeholder="Busca por código o nombre de receta..."
                    className={`w-full pl-9 pr-3 py-2 rounded-xl text-xs border font-semibold ${
                      isLight ? 'bg-slate-50 border-slate-300 text-slate-900' : 'bg-slate-950 border-slate-800 text-white'
                    }`}
                  />
                  {recipeSearch.trim() && (
                    <div className={`absolute left-0 right-0 top-full mt-1 border rounded-xl shadow-2xl z-20 max-h-48 overflow-y-auto divide-y ${
                      isLight ? 'bg-white border-slate-200 divide-slate-100' : 'bg-slate-900 border-slate-800 divide-slate-800'
                    }`}>
                      {availableRecipes
                        .filter(r => r.name.toLowerCase().includes(recipeSearch.toLowerCase()) || r.code.toLowerCase().includes(recipeSearch.toLowerCase()))
                        .map(r => (
                          <div
                            key={r.id}
                            onClick={() => handleAddRecipeToForm(r)}
                            className={`p-2 cursor-pointer flex items-center justify-between text-xs transition-colors ${
                              isLight ? 'hover:bg-slate-100 text-slate-900' : 'hover:bg-slate-800 text-white'
                            }`}
                          >
                            <div>
                              <span className="font-mono text-orange-600 dark:text-orange-400 font-bold mr-2">{r.code}</span>
                              <span className="font-bold">{r.name}</span>
                            </div>
                            <span className="text-[10px] text-slate-500 dark:text-slate-400 font-mono">+{r.unit}</span>
                          </div>
                        ))}
                    </div>
                  )}
                </div>

                {/* Accesos Rápidos de Preparación Frecuente */}
                <div className="flex items-center gap-1.5 overflow-x-auto pb-2 mb-3 no-scrollbar">
                  <span className={`text-[10px] font-bold uppercase whitespace-nowrap ${isLight ? 'text-slate-600' : 'text-slate-400'}`}>Rápidos:</span>
                  {availableRecipes.slice(0, 5).map(r => (
                    <button
                      key={r.id}
                      type="button"
                      onClick={() => handleAddRecipeToForm(r)}
                      className={`px-2 py-1 rounded-lg text-[10px] font-bold border whitespace-nowrap transition-all ${
                        isLight
                          ? 'bg-slate-100 hover:bg-orange-100 text-slate-700 hover:text-orange-700 border-slate-300'
                          : 'bg-slate-800/80 hover:bg-orange-600/30 text-slate-300 hover:text-orange-300 border-slate-700'
                      }`}
                    >
                      + {r.name.replace('Pulpa Congelada de ', 'Pulpa ')}
                    </button>
                  ))}
                </div>

                {/* Tabla de Recetas Seleccionadas */}
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className={`border-b ${isLight ? 'border-slate-200 text-slate-500' : 'border-slate-800 text-slate-400'}`}>
                        <th className="pb-2 font-mono text-[10px]">CÓDIGO</th>
                        <th className="pb-2 font-bold">RECETA</th>
                        <th className="pb-2 text-center font-bold">BOM</th>
                        <th className="pb-2 text-center font-bold">CANT. ESTIMADA</th>
                        <th className="pb-2 text-center font-bold">CANT. RESULTANTE</th>
                        <th className="pb-2 text-center font-bold">UNIDAD</th>
                        <th className="pb-2 text-right"></th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/40">
                      {selectedRecipes.length === 0 ? (
                        <tr>
                          <td colSpan={7} className="py-8 text-center text-slate-500 text-xs">
                            No has agregado recetas a preparar aún. Usa el buscador superior.
                          </td>
                        </tr>
                      ) : (
                        selectedRecipes.map((rec, idx) => (
                          <tr key={idx} className={isLight ? 'hover:bg-slate-50' : 'hover:bg-slate-800/20'}>
                            <td className="py-2.5 font-mono text-orange-600 dark:text-orange-400 font-bold whitespace-nowrap">
                              {rec.recipeCode}
                            </td>
                            <td className="py-2.5 font-bold text-slate-900 dark:text-white pr-2">
                              {rec.recipeName}
                            </td>
                            <td className="py-2.5 text-center">
                              <button
                                type="button"
                                onClick={() => setViewingRecipeDetail(rec)}
                                title="Ver composición y fórmula BOM de esta receta"
                                className={`p-1.5 rounded-lg border transition-all inline-flex items-center justify-center ${
                                  isLight
                                    ? 'bg-amber-50 hover:bg-amber-100 text-amber-700 border-amber-300 hover:border-amber-400 shadow-sm'
                                    : 'bg-amber-500/10 hover:bg-amber-500/20 text-amber-400 border-amber-500/30'
                                }`}
                              >
                                <Eye className="w-3.5 h-3.5" />
                              </button>
                            </td>
                            <td className="py-2.5 text-center">
                              <input
                                type="number"
                                step="0.1"
                                min="0.1"
                                value={rec.estimatedQuantity}
                                onChange={e => handleUpdateRecipeQuantities(idx, 'estimatedQuantity', parseFloat(e.target.value) || 0)}
                                className={`w-16 p-1 text-center font-mono font-black rounded-lg border text-xs ${
                                  isLight ? 'bg-slate-50 border-slate-300 text-slate-900' : 'bg-slate-950 border-slate-700 text-white'
                                }`}
                              />
                            </td>
                            <td className="py-2.5 text-center">
                              <input
                                type="number"
                                step="0.1"
                                min="0.1"
                                value={rec.resultQuantity}
                                onChange={e => handleUpdateRecipeQuantities(idx, 'resultQuantity', parseFloat(e.target.value) || 0)}
                                className={`w-16 p-1 text-center font-mono font-black rounded-lg border text-xs ${
                                  isLight ? 'bg-emerald-50 border-emerald-400 text-emerald-800 font-black' : 'bg-emerald-950/40 border-emerald-600/50 text-emerald-300'
                                }`}
                              />
                            </td>
                            <td className="py-2.5 text-center font-mono text-[11px] text-slate-500 dark:text-slate-400">
                              {rec.unit}
                            </td>
                            <td className="py-2.5 text-right">
                              <button
                                type="button"
                                onClick={() => handleRemoveRecipeFromForm(idx)}
                                className="p-1 rounded-md text-slate-400 hover:text-rose-500 transition-all"
                                title="Quitar receta"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Input opcional de notas */}
              <div className="mt-4 pt-3 border-t border-slate-800/60">
                <input
                  type="text"
                  value={opNotes}
                  onChange={e => setOpNotes(e.target.value)}
                  placeholder="Observaciones de la preparación (ej. frutas de rescate maduras de refrigerador)..."
                  className={`w-full p-2 rounded-xl text-xs border ${
                    isLight ? 'bg-slate-50 border-slate-300 text-slate-900' : 'bg-slate-950 border-slate-800 text-white'
                  }`}
                />
              </div>
            </div>

            {/* PANEL DERECHO: RESULTANTES + INSUMOS REQUERIDOS BOM (6 columnas) */}
            <div className="lg:col-span-6 space-y-4">
              
              {/* CAJA SUPERIOR: CANTIDADES RESULTANTES PREPARADOS */}
              <div className={`p-4 rounded-3xl border ${
                isLight ? 'bg-white border-slate-200 shadow-sm' : 'bg-slate-900/80 border-slate-800'
              }`}>
                <h3 className="text-sm font-black flex items-center gap-2 text-slate-900 dark:text-white mb-2.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-500"></span>
                  <span>Cantidades resultantes preparados</span>
                </h3>

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className={`border-b ${isLight ? 'border-slate-200 text-slate-500' : 'border-slate-800 text-slate-400'}`}>
                        <th className="pb-1.5 font-bold">RECETA</th>
                        <th className="pb-1.5 text-center font-bold">CANTIDAD RESULTANTE</th>
                        <th className="pb-1.5 text-center font-bold">PRESENTACIÓN</th>
                        <th className="pb-1.5 text-right font-bold">% MERMA</th>
                      </tr>
                    </thead>
                    <tbody className={`divide-y ${isLight ? 'divide-slate-200' : 'divide-slate-800/40'}`}>
                      {selectedRecipes.map((rec, idx) => {
                        const wasteQty = Math.max(0, rec.estimatedQuantity - rec.resultQuantity);
                        const wastePercent = rec.estimatedQuantity > 0 ? (wasteQty / rec.estimatedQuantity) * 100 : 0;
                        return (
                          <tr key={idx}>
                            <td className="py-2 font-bold text-slate-800 dark:text-slate-200">{rec.recipeName}</td>
                            <td className="py-2 text-center font-mono font-black text-emerald-700 dark:text-emerald-400">
                              {rec.resultQuantity.toFixed(2)}
                            </td>
                            <td className={`py-2 text-center font-mono ${isLight ? 'text-slate-600' : 'text-slate-400'}`}>{rec.unit}</td>
                            <td className="py-2 text-right font-mono font-black">
                              <span className={`px-2 py-0.5 rounded-full text-[10px] border ${
                                wastePercent > 10
                                  ? isLight ? 'bg-rose-100 text-rose-900 border-rose-300' : 'bg-rose-500/20 text-rose-400 border-rose-500/30'
                                  : wastePercent > 0
                                  ? isLight ? 'bg-amber-100 text-amber-900 border-amber-300' : 'bg-amber-500/20 text-amber-400 border-amber-500/30'
                                  : isLight ? 'bg-emerald-100 text-emerald-900 border-emerald-300' : 'bg-emerald-500/20 text-emerald-400 border-emerald-500/30'
                              }`}>
                                {wastePercent.toFixed(1)}%
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* CAJA INFERIOR: INSUMOS QUE NECESITAS (EXPLOSIÓN BOM) */}
              <div className={`p-4 rounded-3xl border flex flex-col justify-between ${
                isLight ? 'bg-white border-slate-200/80 shadow-sm' : 'bg-slate-900/80 border-slate-800'
              }`}>
                <div>
                  <div className="flex items-center justify-between mb-3">
                    <h3 className="text-sm font-black flex items-center gap-2 text-slate-900 dark:text-white">
                      <span className="w-2.5 h-2.5 rounded-full bg-cyan-500"></span>
                      <span>Insumos que necesitas</span>
                      <span className={`text-[11px] font-medium ${isLight ? 'text-slate-600' : 'text-slate-400'}`}>({explodedRequiredIngredients.length} insumos requeridos)</span>
                    </h3>
                    <span className={`text-xs font-mono font-black px-2.5 py-1 rounded-xl border ${
                      isLight
                        ? 'text-emerald-800 bg-emerald-100 border-emerald-300'
                        : 'text-emerald-400 bg-emerald-500/10 border-emerald-500/20'
                    }`}>
                      Total Costo: S/ {totalExplodedCost.toFixed(2)}
                    </span>
                  </div>

                  {/* Vista Desktop / Tablet: Tabla responsiva con scroll horizontal contenido y scroll vertical */}
                  <div className={`hidden sm:block overflow-x-auto max-h-72 rounded-2xl border shadow-inner ${isLight ? 'border-slate-200' : 'border-slate-800/80'}`}>
                    <table className="w-full text-left text-xs min-w-[640px]">
                      <thead className={`sticky top-0 z-10 ${isLight ? 'bg-slate-100 text-slate-800' : 'bg-slate-950/95 text-slate-400'} backdrop-blur-sm`}>
                        <tr className={`border-b ${isLight ? 'border-slate-200' : 'border-slate-800'}`}>
                          <th className="py-2.5 px-3 font-bold">INSUMO</th>
                          <th className="py-2.5 px-2 text-center font-bold">CANT. TEÓRICA (BOM)</th>
                          <th className={`py-2.5 px-2 text-center font-bold ${isLight ? 'text-sky-800' : 'text-cyan-400'}`}>CANT. REAL RETIRADA</th>
                          <th className={`py-2.5 px-2 text-center font-bold ${isLight ? 'text-amber-800' : 'text-amber-400'}`}>MERMA REPORTADA</th>
                          <th className="py-2.5 px-2 text-center font-bold">% MERMA REAL</th>
                          <th className={`py-2.5 px-2 text-center font-bold ${isLight ? 'text-orange-700' : 'text-orange-400'}`}>TOTAL A DESCONTAR</th>
                          <th className="py-2.5 px-2 text-center font-bold">STOCK ALMACÉN</th>
                          <th className="py-2.5 px-3 text-right font-bold">VALORIZACIÓN S/</th>
                        </tr>
                      </thead>
                      <tbody className={`divide-y ${isLight ? 'divide-slate-200' : 'divide-slate-800/40'}`}>
                        {explodedRequiredIngredients.map((item, idx) => {
                          const realQty = item.quantityReal ?? item.quantityRequired;
                          const hasStock = item.currentStock >= realQty;

                          return (
                            <tr key={idx} className={isLight ? 'hover:bg-slate-50' : 'hover:bg-slate-800/30'}>
                              <td className="py-2 px-3">
                                <span className={`font-bold block truncate ${isLight ? 'text-slate-900' : 'text-slate-100'}`}>{item.ingredientName}</span>
                                <span className={`text-[10px] font-mono ${isLight ? 'text-slate-600' : 'text-slate-400'}`}>{item.ingredientCode}</span>
                              </td>
                              <td className={`py-2 px-2 text-center font-mono font-semibold ${isLight ? 'text-slate-700' : 'text-slate-400'}`}>
                                {item.quantityRequired.toFixed(3)} {item.unit}
                              </td>
                              {/* Cantidad Real Retirada del Almacén */}
                              <td className="py-2 px-2 text-center">
                                <div className="flex items-center justify-center gap-1">
                                  <input
                                    type="number"
                                    step="0.001"
                                    min="0"
                                    value={ingredientRealInput[item.ingredientId] !== undefined ? ingredientRealInput[item.ingredientId] : item.quantityRequired}
                                    onChange={e => {
                                      const val = parseFloat(e.target.value) || 0;
                                      setIngredientRealInput(prev => ({
                                        ...prev,
                                        [item.ingredientId]: val
                                      }));
                                    }}
                                    className={`w-16 p-1 text-center font-mono font-black rounded-lg border text-xs ${
                                      isLight ? 'bg-sky-50 border-sky-400 text-sky-950 focus:bg-white' : 'bg-cyan-950/40 border-cyan-500/50 text-cyan-300'
                                    }`}
                                  />
                                  <span className={`text-[10px] font-mono ${isLight ? 'text-slate-600' : 'text-slate-400'}`}>{item.unit}</span>
                                </div>
                              </td>
                              {/* Merma Reportada */}
                              <td className="py-2 px-2 text-center">
                                <div className="flex items-center justify-center gap-1">
                                  <input
                                    type="number"
                                    step="0.001"
                                    min="0"
                                    placeholder="0.000"
                                    value={ingredientWasteInput[item.ingredientId] !== undefined ? ingredientWasteInput[item.ingredientId] : ''}
                                    onChange={e => {
                                      const val = parseFloat(e.target.value) || 0;
                                      setIngredientWasteInput(prev => ({
                                        ...prev,
                                        [item.ingredientId]: val
                                      }));
                                    }}
                                    className={`w-16 p-1 text-center font-mono font-bold rounded-lg border text-xs ${
                                      (ingredientWasteInput[item.ingredientId] || 0) > 0
                                        ? isLight
                                          ? 'bg-amber-100 border-amber-500 text-amber-950 font-black'
                                          : 'bg-amber-500/15 border-amber-500/50 text-amber-400 font-black'
                                        : isLight
                                        ? 'bg-white border-slate-400 text-slate-900 placeholder:text-slate-500'
                                        : 'bg-slate-950 border-slate-700 text-slate-300'
                                    }`}
                                  />
                                  <span className={`text-[10px] font-mono ${isLight ? 'text-slate-600' : 'text-slate-400'}`}>{item.unit}</span>
                                </div>
                              </td>
                              {/* % Merma Real */}
                              <td className="py-2 px-2 text-center">
                                <span className={`px-2 py-0.5 rounded-full font-mono text-[10px] font-black border ${
                                  item.wastePercent > 10
                                    ? isLight ? 'bg-rose-100 text-rose-900 border-rose-300' : 'bg-rose-500/20 text-rose-400 border-rose-500/30'
                                    : item.wastePercent > 0
                                    ? isLight ? 'bg-amber-100 text-amber-900 border-amber-300' : 'bg-amber-500/20 text-amber-400 border-amber-500/30'
                                    : isLight ? 'bg-emerald-100 text-emerald-900 border-emerald-300' : 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20'
                                }`}>
                                  {item.wastePercent.toFixed(2)}%
                                </span>
                              </td>
                              {/* Total a Descontar (= Cantidad Real) */}
                              <td className={`py-2 px-2 text-center font-mono font-black ${isLight ? 'text-orange-700' : 'text-orange-400'}`}>
                                {realQty.toFixed(3)} {item.unit}
                              </td>
                              {/* Stock en Almacén */}
                              <td className="py-2 px-2 text-center font-mono">
                                <span className={`px-2 py-0.5 rounded-lg text-[10px] font-black border ${
                                  hasStock
                                    ? isLight ? 'text-emerald-900 bg-emerald-100 border-emerald-300' : 'text-emerald-400 bg-emerald-500/10 border-emerald-500/20'
                                    : isLight ? 'text-rose-900 bg-rose-100 border-rose-300' : 'text-rose-400 bg-rose-500/15 border-rose-500/30'
                                }`}>
                                  {item.currentStock} {item.unit}
                                </span>
                              </td>
                              {/* Valorización Soles */}
                              <td className={`py-2 px-3 text-right font-mono font-black ${isLight ? 'text-slate-900' : 'text-white'}`}>
                                S/ {item.totalCost.toFixed(2)}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  {/* Vista Móvil: Tarjetas individuales en lugar de tabla horizontal apretada */}
                  <div className="sm:hidden space-y-2.5 max-h-80 overflow-y-auto pr-1">
                    {explodedRequiredIngredients.map((item, idx) => {
                      const realQty = item.quantityReal ?? item.quantityRequired;
                      const hasStock = item.currentStock >= realQty;

                      return (
                        <div key={idx} className={`p-3 rounded-2xl border text-xs space-y-2 ${
                          isLight ? 'bg-slate-50 border-slate-200' : 'bg-slate-950/60 border-slate-800'
                        }`}>
                          <div className="flex items-center justify-between">
                            <div>
                              <span className="font-bold text-slate-900 dark:text-white block">{item.ingredientName}</span>
                              <span className="text-[10px] font-mono text-slate-400">{item.ingredientCode} • Teórico: {item.quantityRequired.toFixed(3)} {item.unit}</span>
                            </div>
                            <span className={`px-2 py-0.5 rounded-lg text-[10px] font-mono font-bold ${
                              hasStock ? 'text-emerald-600 bg-emerald-500/10' : 'text-rose-500 bg-rose-500/15'
                            }`}>
                              Stock: {item.currentStock} {item.unit}
                            </span>
                          </div>

                          <div className="grid grid-cols-2 gap-2 pt-1 border-t border-slate-200 dark:border-slate-800/80">
                            <div>
                              <span className="text-[10px] font-bold text-cyan-600 dark:text-cyan-400 block mb-0.5">Cant. Real Retirada:</span>
                              <div className="flex items-center gap-1">
                                <input
                                  type="number"
                                  step="0.001"
                                  min="0"
                                  value={ingredientRealInput[item.ingredientId] !== undefined ? ingredientRealInput[item.ingredientId] : item.quantityRequired}
                                  onChange={e => {
                                    const val = parseFloat(e.target.value) || 0;
                                    setIngredientRealInput(prev => ({ ...prev, [item.ingredientId]: val }));
                                  }}
                                  className={`w-full p-1.5 text-center font-mono font-black rounded-lg border text-xs ${
                                    isLight ? 'bg-white border-cyan-300 text-cyan-900' : 'bg-cyan-950/40 border-cyan-500/50 text-cyan-300'
                                  }`}
                                />
                                <span className="text-[10px] text-slate-400">{item.unit}</span>
                              </div>
                            </div>

                            <div>
                              <span className="text-[10px] font-bold text-amber-600 dark:text-amber-400 block mb-0.5">Merma Reportada:</span>
                              <div className="flex items-center gap-1">
                                <input
                                  type="number"
                                  step="0.001"
                                  min="0"
                                  placeholder="0.000"
                                  value={ingredientWasteInput[item.ingredientId] !== undefined ? ingredientWasteInput[item.ingredientId] : ''}
                                  onChange={e => {
                                    const val = parseFloat(e.target.value) || 0;
                                    setIngredientWasteInput(prev => ({ ...prev, [item.ingredientId]: val }));
                                  }}
                                  className={`w-full p-1.5 text-center font-mono font-bold rounded-lg border text-xs ${
                                    (ingredientWasteInput[item.ingredientId] || 0) > 0
                                      ? 'bg-amber-500/15 border-amber-500/50 text-amber-500 font-black'
                                      : isLight ? 'bg-white border-slate-300 text-slate-700' : 'bg-slate-950 border-slate-700 text-slate-300'
                                  }`}
                                />
                                <span className="text-[10px] text-slate-400">{item.unit}</span>
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center justify-between pt-1 border-t border-slate-200 dark:border-slate-800/80 text-[11px]">
                            <span className="text-slate-500">Descuento: <b className="text-orange-500 font-mono">{realQty.toFixed(3)} {item.unit}</b></span>
                            <span className="font-mono font-bold text-slate-900 dark:text-white">Costo: S/ {item.totalCost.toFixed(2)}</span>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Panel Informativo de Descartables Asociados para Venta/Despacho */}
                  {associatedDisposables.length > 0 && (
                    <div className={`mt-3 p-3.5 rounded-2xl border text-xs ${
                      isLight
                        ? 'bg-sky-50 border-sky-300 text-slate-800'
                        : 'bg-cyan-500/10 border-cyan-500/30'
                    }`}>
                      <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                        <span className={`font-black flex items-center gap-1.5 ${isLight ? 'text-sky-900' : 'text-cyan-400'}`}>
                          <span>🛍️</span>
                          <span>Descartables Asociados para Despacho en POS ({associatedDisposables.length})</span>
                        </span>
                        <span className={`text-[10px] font-mono font-bold px-2.5 py-0.5 rounded-md border ${
                          isLight
                            ? 'bg-sky-200/90 text-sky-950 border-sky-400'
                            : 'bg-cyan-500/20 text-cyan-300 border-cyan-500/40'
                        }`}>
                          Salida por Venta en POS
                        </span>
                      </div>
                      <p className={`text-[11px] mb-2.5 leading-relaxed ${isLight ? 'text-slate-700' : 'text-slate-400'}`}>
                        Los descartables no se consumen durante la elaboración culinaria en cocina/barra. Su salida de almacén se registrará automáticamente cuando los platos o bebidas sean cobrados o despachados para llevar en el POS.
                      </p>
                      <div className="flex flex-wrap gap-2">
                        {associatedDisposables.map((d, dIdx) => (
                          <span
                            key={dIdx}
                            className={`px-2.5 py-1 rounded-xl border text-[11px] font-semibold flex items-center gap-1.5 ${
                              isLight
                                ? 'bg-white border-sky-300 text-slate-900 shadow-sm'
                                : 'bg-slate-950 border-slate-800 text-slate-300'
                            }`}
                          >
                            <span>📦</span>
                            <span>{d.ingredient.name}:</span>
                            <strong className={`font-mono font-black ${isLight ? 'text-sky-800' : 'text-cyan-300'}`}>
                              {d.quantity} {d.ingredient.unit}
                            </strong>
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* BOTÓN DE ACCIÓN: FINALIZAR Y REGISTRAR PRODUCCIÓN */}
                <div className={`pt-3 mt-3 border-t flex items-center justify-between gap-3 ${
                  isLight ? 'border-slate-200' : 'border-slate-800'
                }`}>
                  <div className="text-xs">
                    <span className={`block text-[10px] ${isLight ? 'text-slate-600 font-semibold' : 'text-slate-400'}`}>
                      Costo Valorizado Estimado
                    </span>
                    <span className={`text-base font-mono font-black ${isLight ? 'text-emerald-700' : 'text-emerald-400'}`}>
                      S/ {totalExplodedCost.toFixed(2)}
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={handleFinalizeProduction}
                    className="px-6 py-3 rounded-2xl bg-orange-600 hover:bg-orange-500 text-white font-black text-xs shadow-xl shadow-orange-600/30 flex items-center gap-2 active:scale-95 transition-all"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    <span>FINALIZAR Y REGISTRAR PRODUCCIÓN</span>
                  </button>
                </div>
              </div>

            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* VISTA 2: HISTORIAL DE ÓRDENES DE PRODUCCIÓN — EXACTO A LA FOTO REFERENCIA */}
      {activeSubTab === 'history' && (
        <ProductionHistoryTab
          isLight={isLight}
          historySearch={historySearch}
          setHistorySearch={setHistorySearch}
          filteredProductionOrders={filteredProductionOrders}
          onNewOrder={() => setActiveSubTab('prepare')}
          onViewOrderDetail={op => {
            setViewingOpDetail(op);
            setOpDetailTab('byRecipe');
          }}
        />
      )}

      {activeSubTab === 'wastes' && (
        <ProductionWastesTab
          isLight={isLight}
          wasteSearchInput={wasteSearchInput}
          setWasteSearchInput={setWasteSearchInput}
          filteredWasteIngSuggestions={filteredWasteIngSuggestions}
          wasteIngId={wasteIngId}
          setWasteIngId={setWasteIngId}
          wasteQty={wasteQty}
          setWasteQty={setWasteQty}
          wasteReason={wasteReason}
          setWasteReason={setWasteReason}
          onRecordDirectWaste={handleRecordDirectWaste}
          wasteTimeRange={wasteTimeRange}
          setWasteTimeRange={setWasteTimeRange}
          filteredWastes={filteredWastes}
          totalWasteLossSol={totalWasteLossSol}
        />
      )}

      <ProductionDetailModals
        isLight={isLight}
        ingredients={ingredients}
        viewingOpDetail={viewingOpDetail}
        onCloseOpDetail={() => setViewingOpDetail(null)}
        opDetailTab={opDetailTab}
        setOpDetailTab={setOpDetailTab}
        ingredientsByCategoryInModal={ingredientsByCategoryInModal}
        viewingRecipeDetail={viewingRecipeDetail}
        onCloseRecipeDetail={() => setViewingRecipeDetail(null)}
      />

    </div>
  );
};
