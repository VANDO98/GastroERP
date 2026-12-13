import React from 'react';
import { Eye, X } from 'lucide-react';
import type {
  BomItem,
  Ingredient,
  MeasurementUnit,
  ProductionOrder,
  ProductionOrderIngredient
} from '../../types';

export interface ProductionRecipePreviewItem {
  recipeId: string;
  recipeCode: string;
  recipeName: string;
  unit: MeasurementUnit;
  estimatedQuantity: number;
  resultQuantity: number;
  bom: BomItem[];
  targetIngredientId?: string;
}

export interface ProductionDetailModalsProps {
  isLight: boolean;
  ingredients: Ingredient[];
  viewingOpDetail: ProductionOrder | null;
  onCloseOpDetail: () => void;
  opDetailTab: 'byRecipe' | 'byCategory';
  setOpDetailTab: React.Dispatch<React.SetStateAction<'byRecipe' | 'byCategory'>>;
  ingredientsByCategoryInModal: Array<{ category: string; items: ProductionOrderIngredient[]; total: number }>;
  viewingRecipeDetail: ProductionRecipePreviewItem | null;
  onCloseRecipeDetail: () => void;
}

export const ProductionDetailModals: React.FC<ProductionDetailModalsProps> = ({
  isLight,
  ingredients,
  viewingOpDetail,
  onCloseOpDetail,
  opDetailTab,
  setOpDetailTab,
  ingredientsByCategoryInModal,
  viewingRecipeDetail,
  onCloseRecipeDetail
}) => {
  return (
    <>
      {viewingOpDetail && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div
            className={`w-full max-w-4xl max-h-[90vh] rounded-3xl border shadow-2xl flex flex-col overflow-hidden ${
              isLight ? 'bg-white border-slate-300' : 'bg-slate-900 border-slate-800'
            }`}
          >
            <div
              className={`p-4 border-b flex items-center justify-between ${
                isLight ? 'bg-slate-50 border-slate-200' : 'bg-slate-950/60 border-slate-800'
              }`}
            >
              <div>
                <span
                  className={`text-[10px] font-mono uppercase font-black tracking-wider ${
                    isLight ? 'text-orange-700' : 'text-orange-400'
                  }`}
                >
                  Detalle de Órden de Producción
                </span>
                <h2 className={`text-xl font-black flex items-center gap-2 ${isLight ? 'text-slate-900' : 'text-white'}`}>
                  <span>Órden de producción #{viewingOpDetail.orderNumber}</span>
                  <span
                    className={`px-2 py-0.5 rounded-full text-xs font-bold border ${
                      isLight
                        ? 'bg-emerald-100 text-emerald-900 border-emerald-300'
                        : 'bg-emerald-500/20 text-emerald-400 border-emerald-500/30'
                    }`}
                  >
                    Completada
                  </span>
                </h2>
              </div>
              <button
                type="button"
                onClick={onCloseOpDetail}
                className={`p-2 rounded-xl transition-all ${
                  isLight
                    ? 'text-slate-600 hover:text-slate-900 hover:bg-slate-200'
                    : 'text-slate-400 hover:text-white hover:bg-slate-800'
                }`}
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div
              className={`px-5 py-3 border-b flex flex-wrap items-center justify-between gap-3 text-xs ${
                isLight ? 'bg-slate-100/60 border-slate-200' : 'bg-slate-950/40 border-slate-800'
              }`}
            >
              <div className={`flex flex-wrap items-center gap-4 ${isLight ? 'text-slate-700' : 'text-slate-400'}`}>
                <div>
                  <span className={`font-bold ${isLight ? 'text-slate-900' : 'text-slate-300'}`}>Fecha:</span>{' '}
                  {viewingOpDetail.preparedAt}
                </div>
                <div>
                  <span className={`font-bold ${isLight ? 'text-slate-900' : 'text-slate-300'}`}>Responsable:</span>{' '}
                  {viewingOpDetail.responsibleName}
                </div>
                <div>
                  <span className={`font-bold ${isLight ? 'text-slate-900' : 'text-slate-300'}`}>Almacén:</span>{' '}
                  {viewingOpDetail.warehouseName}
                </div>
                <div>
                  <span className={`font-bold ${isLight ? 'text-slate-900' : 'text-slate-300'}`}>Lote:</span>{' '}
                  {viewingOpDetail.batchNumber}
                </div>
              </div>

              <div
                className={`flex items-center gap-1 p-1 rounded-xl border ${
                  isLight ? 'bg-white border-slate-300' : 'bg-slate-900 border-slate-800'
                }`}
              >
                <button
                  type="button"
                  onClick={() => setOpDetailTab('byRecipe')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
                    opDetailTab === 'byRecipe'
                      ? 'bg-orange-600 text-white shadow-sm'
                      : isLight
                      ? 'text-slate-700 hover:text-slate-950'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  Insumos por receta
                </button>
                <button
                  type="button"
                  onClick={() => setOpDetailTab('byCategory')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
                    opDetailTab === 'byCategory'
                      ? 'bg-orange-600 text-white shadow-sm'
                      : isLight
                      ? 'text-slate-700 hover:text-slate-950'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  Insumos por categoría
                </button>
              </div>
            </div>

            <div className="p-5 flex-1 overflow-y-auto space-y-4">
              {opDetailTab === 'byRecipe' && (
                <div className="space-y-4">
                  {viewingOpDetail.items.map((prodItem, idx) => (
                    <div
                      key={idx}
                      className={`p-4 rounded-2xl border ${
                        isLight ? 'bg-slate-50 border-slate-200' : 'bg-slate-950/60 border-slate-800'
                      }`}
                    >
                      <div
                        className={`flex items-center justify-between pb-2 mb-2 border-b ${
                          isLight ? 'border-slate-200' : 'border-slate-800/40'
                        }`}
                      >
                        <div className="flex items-center gap-2">
                          <span className={`font-mono font-bold ${isLight ? 'text-orange-700' : 'text-orange-400'}`}>
                            {prodItem.recipeCode}
                          </span>
                          <span className={`font-black text-sm ${isLight ? 'text-slate-900' : 'text-white'}`}>
                            {prodItem.recipeName}
                          </span>
                        </div>
                        <div className={`text-xs font-mono font-bold ${isLight ? 'text-slate-600' : 'text-slate-400'}`}>
                          Resultante:{' '}
                          <span className={`font-black ${isLight ? 'text-emerald-700' : 'text-emerald-400'}`}>
                            {prodItem.resultQuantity} {prodItem.unit}
                          </span>{' '}
                          (Estimado: {prodItem.estimatedQuantity} {prodItem.unit})
                        </div>
                      </div>

                      <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs">
                          <thead>
                            <tr
                              className={`font-bold border-b ${
                                isLight ? 'text-slate-600 border-slate-200' : 'text-slate-400 border-slate-800/40'
                              }`}
                            >
                              <th className="pb-1.5">INSUMO</th>
                              <th className="pb-1.5 text-center">CANT. REQUERIDA</th>
                              <th className="pb-1.5 text-center">% MERMA</th>
                              <th className="pb-1.5 text-center">TOTAL DESCONTADO</th>
                              <th className="pb-1.5 text-right">COSTO UNITARIO</th>
                              <th className="pb-1.5 text-right">TOTAL</th>
                            </tr>
                          </thead>
                          <tbody className={`divide-y ${isLight ? 'divide-slate-200' : 'divide-slate-800/30'}`}>
                            {viewingOpDetail.requiredIngredients.map((ing, ingIdx) => (
                              <tr key={ingIdx} className={isLight ? 'hover:bg-slate-100/60' : 'hover:bg-slate-900/40'}>
                                <td className={`py-1.5 font-bold ${isLight ? 'text-slate-900' : 'text-slate-200'}`}>
                                  {ing.ingredientName}
                                </td>
                                <td className={`py-1.5 text-center font-mono ${isLight ? 'text-slate-700' : 'text-slate-300'}`}>
                                  {ing.quantityRequired} {ing.unit}
                                </td>
                                <td className={`py-1.5 text-center font-mono ${isLight ? 'text-slate-500' : 'text-slate-400'}`}>
                                  {ing.wastePercent}%
                                </td>
                                <td className="py-1.5 text-center font-mono font-bold text-orange-600 dark:text-orange-400">
                                  {(ing.quantityReal ?? ing.quantityRequired + (ing.wasteQuantity || 0)).toFixed(3)}{' '}
                                  {ing.unit}
                                </td>
                                <td
                                  className={`py-1.5 text-right font-mono ${
                                    isLight ? 'text-slate-700 font-semibold' : 'text-slate-300'
                                  }`}
                                >
                                  S/ {ing.unitCost.toFixed(2)}
                                </td>
                                <td
                                  className={`py-1.5 text-right font-mono font-black ${
                                    isLight ? 'text-slate-900' : 'text-slate-100'
                                  }`}
                                >
                                  S/ {ing.totalCost.toFixed(2)}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {opDetailTab === 'byCategory' && (
                <div className="space-y-4">
                  {ingredientsByCategoryInModal.map((group, idx) => (
                    <div
                      key={idx}
                      className={`p-4 rounded-2xl border ${
                        isLight ? 'bg-slate-50 border-slate-200' : 'bg-slate-950/60 border-slate-800'
                      }`}
                    >
                      <div
                        className={`flex items-center justify-between pb-2 mb-2 border-b ${
                          isLight ? 'border-slate-200' : 'border-slate-800/40'
                        }`}
                      >
                        <span
                          className={`font-bold uppercase tracking-wider text-xs ${
                            isLight ? 'text-orange-700' : 'text-orange-400'
                          }`}
                        >
                          {group.category}
                        </span>
                        <span
                          className={`text-xs font-mono font-black ${
                            isLight ? 'text-emerald-700' : 'text-emerald-400'
                          }`}
                        >
                          Subtotal: S/ {group.total.toFixed(2)}
                        </span>
                      </div>

                      <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs">
                          <thead>
                            <tr
                              className={`font-bold border-b ${
                                isLight ? 'text-slate-600 border-slate-200' : 'text-slate-400 border-slate-800/40'
                              }`}
                            >
                              <th className="pb-1.5">INSUMO</th>
                              <th className="pb-1.5 text-center">CANT. CONSUMIDA</th>
                              <th className="pb-1.5 text-right">COSTO UNITARIO</th>
                              <th className="pb-1.5 text-right">VALORIZADO S/</th>
                            </tr>
                          </thead>
                          <tbody className={`divide-y ${isLight ? 'divide-slate-200' : 'divide-slate-800/30'}`}>
                            {group.items.map((ing, ingIdx) => (
                              <tr key={ingIdx} className={isLight ? 'hover:bg-slate-100/60' : 'hover:bg-slate-900/40'}>
                                <td className={`py-1.5 font-bold ${isLight ? 'text-slate-900' : 'text-slate-200'}`}>
                                  {ing.ingredientName}
                                </td>
                                <td className="py-1.5 text-center font-mono font-bold text-orange-600 dark:text-orange-400">
                                  {(ing.quantityReal ?? ing.quantityRequired + (ing.wasteQuantity || 0)).toFixed(3)}{' '}
                                  {ing.unit}
                                </td>
                                <td
                                  className={`py-1.5 text-right font-mono ${
                                    isLight ? 'text-slate-700 font-semibold' : 'text-slate-300'
                                  }`}
                                >
                                  S/ {ing.unitCost.toFixed(2)}
                                </td>
                                <td
                                  className={`py-1.5 text-right font-mono font-black ${
                                    isLight ? 'text-slate-900' : 'text-slate-100'
                                  }`}
                                >
                                  S/ {ing.totalCost.toFixed(2)}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {viewingOpDetail.notes && (
                <div
                  className={`p-3.5 rounded-2xl border text-xs ${
                    isLight ? 'bg-amber-50/80 border-amber-200 text-amber-950' : 'bg-amber-500/10 border-amber-500/20 text-amber-200'
                  }`}
                >
                  <span className="font-bold text-[10px] uppercase block text-amber-500 mb-0.5 tracking-wider">
                    📝 Observaciones Registradas en Almacén:
                  </span>
                  <p className="font-medium italic leading-relaxed">{viewingOpDetail.notes}</p>
                </div>
              )}

              <div
                className={`p-4 rounded-2xl border flex items-center justify-between ${
                  isLight ? 'bg-slate-100 border-slate-300' : 'bg-slate-950 border-slate-800'
                }`}
              >
                <div>
                  <span className="text-[10px] text-slate-400 uppercase font-bold block">Lote Asignado a Almacén</span>
                  <span className="text-xs font-mono font-black text-orange-400">{viewingOpDetail.batchNumber}</span>
                </div>
                <div className="text-right">
                  <span className="text-[10px] text-slate-400 uppercase font-bold block">Total Insumos Valorizados</span>
                  <span className="text-xl font-mono font-black text-emerald-500">
                    S/ {viewingOpDetail.totalActualCost.toFixed(2)}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {viewingRecipeDetail && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div
            className={`w-full max-w-lg rounded-3xl border shadow-2xl flex flex-col overflow-hidden animate-in fade-in duration-200 ${
              isLight ? 'bg-white border-slate-300 text-slate-800' : 'bg-slate-900 border-slate-800 text-slate-100'
            }`}
          >
            <div
              className={`p-4 border-b flex items-center justify-between ${
                isLight ? 'bg-amber-50/80 border-slate-200' : 'bg-slate-950/80 border-slate-800'
              }`}
            >
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-500">
                  <Eye className="w-4 h-4" />
                </div>
                <div>
                  <span className="text-[10px] uppercase font-mono font-bold text-amber-500 block">
                    Ficha Técnica de Composición (BOM)
                  </span>
                  <h3 className="text-base font-black text-slate-900 dark:text-white flex items-center gap-2">
                    <span className="font-mono text-orange-500">{viewingRecipeDetail.recipeCode}</span>
                    <span>{viewingRecipeDetail.recipeName}</span>
                  </h3>
                </div>
              </div>
              <button
                type="button"
                onClick={onCloseRecipeDetail}
                className={`p-1.5 rounded-xl border transition-all ${
                  isLight
                    ? 'bg-slate-100 hover:bg-slate-200 text-slate-600 border-slate-200'
                    : 'bg-slate-800 hover:bg-slate-700 text-slate-300 border-slate-700'
                }`}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div
              className={`px-4 py-2.5 border-b grid grid-cols-3 gap-2 text-xs ${
                isLight ? 'bg-slate-50 border-slate-200' : 'bg-slate-950/40 border-slate-800'
              }`}
            >
              <div>
                <span className="text-[10px] text-slate-400 uppercase font-bold block">Cant. a Producir:</span>
                <span className="font-mono font-black text-emerald-600 dark:text-emerald-400">
                  {viewingRecipeDetail.resultQuantity || viewingRecipeDetail.estimatedQuantity} {viewingRecipeDetail.unit}
                </span>
              </div>
              <div>
                <span className="text-[10px] text-slate-400 uppercase font-bold block">Presentación Base:</span>
                <span className="font-mono font-bold text-slate-700 dark:text-slate-300">
                  1.00 {viewingRecipeDetail.unit}
                </span>
              </div>
              <div>
                <span className="text-[10px] text-slate-400 uppercase font-bold block">Líneas de Insumos:</span>
                <span className="font-mono font-bold text-slate-700 dark:text-slate-300">
                  {viewingRecipeDetail.bom.length} componentes
                </span>
              </div>
            </div>

            <div className="p-4 overflow-y-auto max-h-[60vh]">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className={`border-b ${isLight ? 'border-slate-200 text-slate-500' : 'border-slate-800 text-slate-400'}`}>
                    <th className="pb-2 font-bold">INSUMO COMPONENTE</th>
                    <th className="pb-2 text-center font-bold">DOSIS UNITARIA (1 {viewingRecipeDetail.unit})</th>
                    <th className="pb-2 text-center font-bold text-orange-600 dark:text-orange-400">TOTAL ESTA OP</th>
                    <th className="pb-2 text-right font-bold">COSTO S/</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800/40">
                  {viewingRecipeDetail.bom.map((bomItem, bIdx) => {
                    const ing = ingredients.find(i => i.id === bomItem.ingredientId);
                    const qtyMultiplier = viewingRecipeDetail.resultQuantity || viewingRecipeDetail.estimatedQuantity || 1;
                    const totalQty = bomItem.quantity * qtyMultiplier;
                    const unitCost = ing?.costPerUnit || 0;
                    const totalCost = totalQty * unitCost;

                    return (
                      <tr key={bIdx} className={isLight ? 'hover:bg-slate-50' : 'hover:bg-slate-800/20'}>
                        <td className="py-2.5 pr-2">
                          <span className="font-bold text-slate-900 dark:text-slate-100 block">
                            {ing ? ing.name : bomItem.ingredientId}
                          </span>
                          <span className="text-[10px] font-mono text-slate-400">
                            {ing ? ing.code : ''} • Stock: {ing ? `${ing.stock} ${ing.unit}` : '-'}
                          </span>
                        </td>
                        <td className="py-2.5 text-center font-mono text-slate-600 dark:text-slate-300">
                          {bomItem.quantity.toFixed(3)} {bomItem.unit}
                        </td>
                        <td className="py-2.5 text-center font-mono font-black text-orange-600 dark:text-orange-400">
                          {totalQty.toFixed(3)} {bomItem.unit}
                        </td>
                        <td className="py-2.5 text-right font-mono font-black text-slate-900 dark:text-white">
                          S/ {totalCost.toFixed(2)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>

              {viewingRecipeDetail.bom.length === 0 && (
                <div className="py-6 text-center text-slate-400 text-xs italic">
                  Esta receta no tiene insumos vinculados en su fórmula BOM.
                </div>
              )}
            </div>

            <div
              className={`p-4 border-t flex items-center justify-between ${
                isLight ? 'bg-slate-50 border-slate-200' : 'bg-slate-950 border-slate-800'
              }`}
            >
              <div>
                <span className="text-[10px] text-slate-400 uppercase font-bold block">Costo Estimado de esta receta</span>
                <span className="text-xs font-mono font-bold text-slate-600 dark:text-slate-300">
                  {viewingRecipeDetail.resultQuantity} {viewingRecipeDetail.unit} preparados
                </span>
              </div>
              <div className="text-right">
                <span className="text-lg font-mono font-black text-emerald-600 dark:text-emerald-400">
                  S/{' '}
                  {viewingRecipeDetail.bom
                    .reduce((acc, b) => {
                      const ing = ingredients.find(i => i.id === b.ingredientId);
                      const qtyMultiplier = viewingRecipeDetail.resultQuantity || viewingRecipeDetail.estimatedQuantity || 1;
                      return acc + b.quantity * qtyMultiplier * (ing?.costPerUnit || 0);
                    }, 0)
                    .toFixed(2)}
                </span>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
