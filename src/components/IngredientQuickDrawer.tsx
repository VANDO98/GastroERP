import React, { useMemo, useState } from 'react';
import {
  X,
  Edit3,
  Clock,
  Hourglass,
  Layers,
  ShoppingBag,
  UtensilsCrossed,
  Building2,
  AlertTriangle
} from 'lucide-react';
import type {
  Combo,
  DetailedPurchaseInvoice,
  Ingredient,
  IngredientCategory,
  MenuConfig,
  PurchaseRecord,
  Supplier
} from '../types';
import {
  computeIngredientQuickStats,
  findCategoryForIngredient,
  getEffectiveLeadTime,
  getEffectiveShelfLife,
  unitToRestauranLabel
} from '../lib/ingredientHelpers';

interface IngredientQuickDrawerProps {
  ingredient: Ingredient;
  categories: IngredientCategory[];
  menuConfig: MenuConfig;
  combos: Combo[];
  detailedInvoices: DetailedPurchaseInvoice[];
  purchases: PurchaseRecord[];
  suppliers: Supplier[];
  isLight: boolean;
  onClose: () => void;
  onOpenFullEditor: (ing: Ingredient) => void;
}

export const IngredientQuickDrawer: React.FC<IngredientQuickDrawerProps> = ({
  ingredient,
  categories,
  menuConfig,
  combos,
  detailedInvoices,
  purchases,
  suppliers,
  isLight,
  onClose,
  onOpenFullEditor
}) => {
  const category = useMemo(
    () => findCategoryForIngredient(ingredient, categories),
    [ingredient, categories]
  );

  const effectiveLead = useMemo(
    () => getEffectiveLeadTime(ingredient, categories),
    [ingredient, categories]
  );

  const effectiveShelf = useMemo(
    () => getEffectiveShelfLife(ingredient, categories),
    [ingredient, categories]
  );

  const stats = useMemo(
    () =>
      computeIngredientQuickStats({
        ingredient,
        menuConfig,
        combos,
        detailedInvoices,
        purchases,
        suppliers
      }),
    [ingredient, menuConfig, combos, detailedInvoices, purchases, suppliers]
  );

  const presentations = useMemo(() => {
    if (ingredient.presentations && ingredient.presentations.length > 0) {
      return ingredient.presentations;
    }
    return [
      {
        id: 'default-unit',
        name: unitToRestauranLabel(ingredient.unit),
        quantity: 1,
        unit: ingredient.unit,
        cost: ingredient.costPerUnit,
        minCost: stats.minObservedUnitCost ?? ingredient.costPerUnit,
        maxCost: stats.maxObservedUnitCost ?? ingredient.costPerUnit,
        isControlUnit: true,
        isForSale: false,
        salePrice: 0,
        isStandard: false,
        isActive: true
      }
    ];
  }, [ingredient, stats]);

  const [renderedAtMs] = useState(() => Date.now());

  const activeBatches = useMemo(() => {
    return (ingredient.batches || [])
      .filter(b => b.remainingQty > 0.0001)
      .map(b => {
        const ms = new Date(b.date).getTime();
        const ageDays = Number.isNaN(ms) ? 0 : Math.max(0, Math.floor((renderedAtMs - ms) / (1000 * 60 * 60 * 24)));
        return { ...b, ageDays };
      })
      .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
  }, [ingredient.batches, renderedAtMs]);

  const totalValue = ingredient.stock * ingredient.costPerUnit;
  const isLowStock = ingredient.stock <= ingredient.minStock;
  const isNearExpiry =
    effectiveShelf.value !== null &&
    activeBatches.some(b => b.ageDays >= effectiveShelf.value! * 0.8);

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/55 backdrop-blur-xs animate-in fade-in">
      <div className="flex-1" onClick={onClose} />
      <aside
        className={`w-full max-w-xl h-full flex flex-col border-l shadow-2xl animate-in slide-in-from-right duration-200 ${
          isLight
            ? 'bg-white border-slate-200 text-slate-900'
            : 'bg-slate-900 border-slate-800 text-slate-100'
        }`}
      >
        {/* Cabecera estilo Restauran.pe */}
        <div
          className={`px-6 py-4 border-b flex items-start justify-between gap-3 ${
            isLight ? 'bg-slate-50 border-slate-200' : 'bg-slate-950/70 border-slate-800'
          }`}
        >
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-xl">
                {ingredient.icon || category?.icon || (ingredient.itemType === 'descartable' ? '📦' : '🏷️')}
              </span>
              <h3 className="text-base sm:text-lg font-black tracking-tight truncate">
                Insumo: {ingredient.name}
              </h3>
            </div>
            <div className={`mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] ${isLight ? 'text-slate-600' : 'text-slate-400'}`}>
              <span>
                <strong className={isLight ? 'text-slate-800' : 'text-slate-200'}>Código:</strong>{' '}
                <span className="font-mono">{ingredient.code || 'S/C'}</span>
              </span>
              <span>
                <strong className={isLight ? 'text-slate-800' : 'text-slate-200'}>Categoría:</strong>{' '}
                {category ? `${category.icon || ''} ${category.label}` : ingredient.itemType.toUpperCase()}
              </span>
              <span>
                <strong className={isLight ? 'text-slate-800' : 'text-slate-200'}>IGV:</strong>{' '}
                {ingredient.isTaxAffected ? 'Afecto (18%)' : 'Inafecto'}
              </span>
              <span>
                <strong className={isLight ? 'text-slate-800' : 'text-slate-200'}>Presentaciones:</strong>{' '}
                {presentations.length}
              </span>
            </div>
            {stats.lastSupplierName && (
              <div className={`mt-1 flex items-center gap-1.5 text-[11px] ${isLight ? 'text-cyan-700' : 'text-cyan-400'}`}>
                <Building2 className="w-3.5 h-3.5 shrink-0" />
                <span className="font-bold truncate">Proveedor: {stats.lastSupplierName}</span>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar panel de insumo"
            className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 transition-colors ${
              isLight ? 'bg-slate-200 hover:bg-slate-300 text-slate-700' : 'bg-slate-800 hover:bg-slate-700 text-slate-300'
            }`}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Cuerpo desplazable */}
        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {/* Parámetros de Reposición y Perecibilidad */}
          <div className="grid grid-cols-2 gap-3">
            <div className={`p-3 rounded-2xl border ${isLight ? 'bg-slate-50 border-slate-200' : 'bg-slate-950/70 border-slate-800'}`}>
              <div className="flex items-center gap-1.5 text-[11px] font-bold text-cyan-500">
                <Clock className="w-3.5 h-3.5" />
                <span>Tiempo de Reposición (Lead Time)</span>
              </div>
              <div className="mt-1 flex items-baseline justify-between gap-2">
                <span className="text-base font-black font-mono">
                  {effectiveLead.value !== null ? `${effectiveLead.value} días` : 'Sin definir'}
                </span>
                <span className={`text-[10px] px-1.5 py-0.5 rounded font-bold ${
                  effectiveLead.source === 'insumo'
                    ? 'bg-cyan-500/15 text-cyan-500'
                    : effectiveLead.source === 'categoria'
                    ? isLight ? 'bg-slate-200 text-slate-700' : 'bg-slate-800 text-slate-300'
                    : 'bg-amber-500/15 text-amber-500'
                }`}>
                  {effectiveLead.source === 'insumo'
                    ? 'Propio'
                    : effectiveLead.source === 'categoria'
                    ? 'De categoría'
                    : 'Pendiente'}
                </span>
              </div>
            </div>

            <div className={`p-3 rounded-2xl border ${isLight ? 'bg-slate-50 border-slate-200' : 'bg-slate-950/70 border-slate-800'}`}>
              <div className="flex items-center gap-1.5 text-[11px] font-bold text-amber-500">
                <Hourglass className="w-3.5 h-3.5" />
                <span>Vida Útil Promedio</span>
              </div>
              <div className="mt-1 flex items-baseline justify-between gap-2">
                <span className="text-base font-black font-mono">
                  {effectiveShelf.value !== null ? `${effectiveShelf.value} días` : 'No perecible'}
                </span>
                <span className={`text-[10px] px-1.5 py-0.5 rounded font-bold ${
                  effectiveShelf.source === 'insumo'
                    ? 'bg-amber-500/15 text-amber-500'
                    : effectiveShelf.source === 'categoria'
                    ? isLight ? 'bg-slate-200 text-slate-700' : 'bg-slate-800 text-slate-300'
                    : isLight ? 'bg-slate-200 text-slate-500' : 'bg-slate-800 text-slate-400'
                }`}>
                  {effectiveShelf.source === 'insumo'
                    ? 'Propio'
                    : effectiveShelf.source === 'categoria'
                    ? 'De categoría'
                    : 'Sin tope'}
                </span>
              </div>
            </div>
          </div>

          {isNearExpiry && (
            <div className="p-3 rounded-2xl bg-amber-500/10 border border-amber-500/30 flex items-center gap-2 text-xs font-bold text-amber-500">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>Lote FIFO cercano al límite de vida útil ({effectiveShelf.value} días). Prioriza rotación o rescate.</span>
            </div>
          )}

          {/* Almacén Principal */}
          <div className="space-y-2">
            <h4 className={`text-xs font-black uppercase tracking-wider ${isLight ? 'text-slate-700' : 'text-slate-300'}`}>
              Existencias & Valorización en Almacén
            </h4>
            <div className={`rounded-2xl border overflow-hidden ${isLight ? 'border-slate-200' : 'border-slate-800'}`}>
              <table className="w-full text-xs text-left">
                <thead className={`text-[10px] uppercase font-extrabold ${isLight ? 'bg-slate-100 text-slate-600' : 'bg-slate-950 text-slate-400'}`}>
                  <tr>
                    <th className="px-3 py-2">Almacén</th>
                    <th className="px-3 py-2 text-right">Stock</th>
                    <th className="px-3 py-2 text-right">Costo Prom.</th>
                    <th className="px-3 py-2 text-right">Valorizado</th>
                  </tr>
                </thead>
                <tbody>
                  <tr className={isLight ? 'bg-white' : 'bg-slate-900'}>
                    <td className="px-3 py-2.5 font-bold">
                      Almacén Principal
                      <span className={`block text-[10px] font-mono ${isLowStock ? 'text-rose-500' : isLight ? 'text-slate-500' : 'text-slate-400'}`}>
                        Mín: {ingredient.minStock} {ingredient.unit}
                        {ingredient.maxStock ? ` • Máx: ${ingredient.maxStock} ${ingredient.unit}` : ''}
                      </span>
                    </td>
                    <td className={`px-3 py-2.5 text-right font-mono font-black ${isLowStock ? 'text-rose-500' : ''}`}>
                      {ingredient.stock.toFixed(3)} {unitToRestauranLabel(ingredient.unit)}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono">
                      S/ {ingredient.costPerUnit.toFixed(2)}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono font-black text-emerald-500">
                      S/ {totalValue.toFixed(2)}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          {/* Lista de Presentaciones de Compra */}
          <div className="space-y-2">
            <h4 className={`text-xs font-black uppercase tracking-wider ${isLight ? 'text-slate-700' : 'text-slate-300'}`}>
              Lista de presentaciones de compra ({presentations.length})
            </h4>
            <div className={`rounded-2xl border overflow-hidden ${isLight ? 'border-slate-200' : 'border-slate-800'}`}>
              <table className="w-full text-xs text-left">
                <thead className={`text-[10px] uppercase font-extrabold ${isLight ? 'bg-slate-100 text-slate-600' : 'bg-slate-950 text-slate-400'}`}>
                  <tr>
                    <th className="px-3 py-2">Presentación</th>
                    <th className="px-3 py-2 text-right">Equivale</th>
                    <th className="px-3 py-2 text-right">Costo</th>
                    <th className="px-3 py-2 text-right">Rango Mín–Máx</th>
                  </tr>
                </thead>
                <tbody className={`divide-y ${isLight ? 'divide-slate-100' : 'divide-slate-800'}`}>
                  {presentations.map(pres => (
                    <tr key={pres.id} className={!pres.isActive ? 'opacity-50' : ''}>
                      <td className="px-3 py-2 font-bold">
                        {pres.name}
                        {pres.isControlUnit && (
                          <span className="ml-1.5 text-[9px] px-1.5 py-0.5 rounded bg-cyan-500/15 text-cyan-500 font-bold">
                            U. control
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2 text-right font-mono">
                        {pres.quantity.toFixed(2)} {unitToRestauranLabel(pres.unit)}
                      </td>
                      <td className="px-3 py-2 text-right font-mono font-bold">
                        S/ {Number(pres.cost || 0).toFixed(2)}
                      </td>
                      <td className={`px-3 py-2 text-right font-mono text-[11px] ${isLight ? 'text-slate-500' : 'text-slate-400'}`}>
                        S/ {Number(pres.minCost || 0).toFixed(2)} – {Number(pres.maxCost || 0).toFixed(2)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Lotes FIFO Activos */}
          {activeBatches.length > 0 && (
            <div className="space-y-2">
              <h4 className={`text-xs font-black uppercase tracking-wider flex items-center gap-1.5 ${isLight ? 'text-slate-700' : 'text-slate-300'}`}>
                <Layers className="w-3.5 h-3.5 text-cyan-500" />
                <span>Lotes FIFO Activos ({activeBatches.length})</span>
              </h4>
              <div className={`rounded-2xl border overflow-hidden ${isLight ? 'border-slate-200' : 'border-slate-800'}`}>
                <table className="w-full text-[11px] text-left">
                  <thead className={`text-[10px] uppercase font-extrabold ${isLight ? 'bg-slate-100 text-slate-600' : 'bg-slate-950 text-slate-400'}`}>
                    <tr>
                      <th className="px-3 py-1.5">Ingreso</th>
                      <th className="px-3 py-1.5 text-right">Saldo</th>
                      <th className="px-3 py-1.5 text-right">Costo/u</th>
                      <th className="px-3 py-1.5 text-right">Antigüedad</th>
                    </tr>
                  </thead>
                  <tbody className={`divide-y ${isLight ? 'divide-slate-100' : 'divide-slate-800'}`}>
                    {activeBatches.slice(0, 6).map((b, idx) => {
                      const parsedDate = b.date ? new Date(b.date) : null;
                      const dateLabel =
                        parsedDate && !Number.isNaN(parsedDate.getTime())
                          ? parsedDate.toLocaleDateString('es-PE')
                          : b.date || 'Inicial';
                      return (
                        <tr key={`${b.id || 'batch'}-${idx}`}>
                          <td className="px-3 py-1.5 font-mono">{dateLabel}</td>
                          <td className="px-3 py-1.5 text-right font-mono font-bold">
                            {b.remainingQty.toFixed(3)} {ingredient.unit}
                          </td>
                          <td className="px-3 py-1.5 text-right font-mono">
                            S/ {b.unitCost.toFixed(2)}
                          </td>
                          <td className={`px-3 py-1.5 text-right font-mono ${
                            effectiveShelf.value !== null && b.ageDays >= effectiveShelf.value ? 'text-rose-500 font-bold' : ''
                          }`}>
                            {b.ageDays} d
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Estadísticas estilo Restauran.pe */}
          <div className={`p-4 rounded-2xl border space-y-3 ${isLight ? 'bg-slate-50 border-slate-200' : 'bg-slate-950/70 border-slate-800'}`}>
            <h4 className={`text-xs font-black uppercase tracking-wider flex items-center gap-1.5 ${isLight ? 'text-slate-700' : 'text-slate-300'}`}>
              <UtensilsCrossed className="w-3.5 h-3.5 text-orange-500" />
              <span>Estadísticas del Insumo (en vivo)</span>
            </h4>
            <div className="grid grid-cols-2 gap-y-2 gap-x-4 text-xs">
              <span className={isLight ? 'text-slate-600' : 'text-slate-400'}>Cantidad de recetas:</span>
              <span className="font-mono font-bold text-right">{stats.recipesCount}</span>

              <span className={isLight ? 'text-slate-600' : 'text-slate-400'}>Cantidad de platos / combos:</span>
              <span className="font-mono font-bold text-right">{stats.finalDishesCount}</span>
            </div>

            <div className={`pt-2 border-t text-[11px] font-bold uppercase tracking-wider flex items-center gap-1.5 ${
              isLight ? 'border-slate-200 text-slate-600' : 'border-slate-800 text-slate-400'
            }`}>
              <ShoppingBag className="w-3.5 h-3.5 text-emerald-500" />
              <span>Últimos 3 meses (Compras)</span>
            </div>

            <div className="grid grid-cols-2 gap-y-2 gap-x-4 text-xs">
              <span className={isLight ? 'text-slate-600' : 'text-slate-400'}>Cantidad de compras:</span>
              <span className="font-mono font-bold text-right">{stats.purchaseCount90d}</span>

              <span className={isLight ? 'text-slate-600' : 'text-slate-400'}>Proveedores distintos:</span>
              <span className="font-mono font-bold text-right">{stats.distinctSuppliersCount}</span>

              <span className={isLight ? 'text-slate-600' : 'text-slate-400'}>Frecuencia de compra:</span>
              <span className="font-mono font-bold text-right">
                {stats.avgPurchaseFrequencyDays !== null ? `Cada ${stats.avgPurchaseFrequencyDays} días` : 'Sin historial'}
              </span>

              <span className={isLight ? 'text-slate-600' : 'text-slate-400'}>Volumen de compras (%):</span>
              <span className="font-mono font-bold text-right">
                {stats.purchaseVolumeSharePercent.toFixed(2)}%
              </span>
            </div>
          </div>
        </div>

        {/* Pie fijo */}
        <div
          className={`px-6 py-3.5 border-t flex items-center justify-end gap-2.5 ${
            isLight ? 'bg-slate-50 border-slate-200' : 'bg-slate-950/70 border-slate-800'
          }`}
        >
          <button
            type="button"
            onClick={onClose}
            className={`px-4 py-2 rounded-xl text-xs font-bold transition-colors ${
              isLight ? 'bg-slate-200 hover:bg-slate-300 text-slate-800' : 'bg-slate-800 hover:bg-slate-700 text-slate-200'
            }`}
          >
            Cerrar
          </button>
          <button
            type="button"
            onClick={() => onOpenFullEditor(ingredient)}
            className="px-4 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-black flex items-center gap-1.5 shadow-lg shadow-cyan-600/20"
          >
            <Edit3 className="w-3.5 h-3.5" />
            <span>Ver / Editar ficha completa</span>
          </button>
        </div>
      </aside>
    </div>
  );
};
