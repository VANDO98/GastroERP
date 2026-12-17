import React from 'react';
import {
  Plus,
  Sparkles,
  Edit3,
  ClipboardList,
  ArrowRight,
  ArrowLeft
} from 'lucide-react';
import type {
  BomItem,
  FlavorSlotConfig,
  Ingredient,
  IngredientCategory,
  Product,
  QuickModifier,
  ServingOptionConfig,
  ToppingMaster
} from '../../types';
import { SearchableSelect, type SearchableOption } from '../SearchableSelect';
import { ServingOptionsSection } from './ServingOptionsSection';
import type { AvailableSlotCategoryOption } from './RecipeCreateModal';
import {
  calculateBomItemsCost,
  calculateFlavorSlotProjectedCost,
  calculateFlavorSlotsTotalCost
} from '../../lib/ingredientHelpers';

export interface RecipeEditModalProps {
  isOpen: boolean;
  isLight: boolean;
  selectedProduct: Product | null;
  onClose: () => void;
  onSubmit: (e: React.FormEvent) => void;
  ingredients: Ingredient[];
  disposableIngredients: Ingredient[];
  ingredientCategories: IngredientCategory[];
  toppingsMaster: ToppingMaster[];
  ingredientOptions: SearchableOption[];
  toppingOptions: SearchableOption[];
  availableIngredientCategories: AvailableSlotCategoryOption[];
  editRecipeActiveTab: 'bom' | 'options';
  setEditRecipeActiveTab: React.Dispatch<React.SetStateAction<'bom' | 'options'>>;
  editProductName: string;
  setEditProductName: React.Dispatch<React.SetStateAction<string>>;
  editProductShortName: string;
  setEditProductShortName: React.Dispatch<React.SetStateAction<string>>;
  editProductPrice: string;
  setEditProductPrice: React.Dispatch<React.SetStateAction<string>>;
  showTaxAffectation?: boolean;
  editProductTaxAffectation: '10' | '20' | '30';
  setEditProductTaxAffectation: React.Dispatch<React.SetStateAction<'10' | '20' | '30'>>;
  editProductPrepNote: string;
  setEditProductPrepNote: React.Dispatch<React.SetStateAction<string>>;
  editProductDescription: string;
  setEditProductDescription: React.Dispatch<React.SetStateAction<string>>;
  editTempIngId: string;
  setEditTempIngId: React.Dispatch<React.SetStateAction<string>>;
  editTempQty: string;
  setEditTempQty: React.Dispatch<React.SetStateAction<string>>;
  onAddEditBomItem: () => void;
  onRemoveEditBomItem: (index: number) => void;
  editBomItems: BomItem[];
  editFlavorSlots: FlavorSlotConfig[];
  setEditFlavorSlots: React.Dispatch<React.SetStateAction<FlavorSlotConfig[]>>;
  editQuickModifiers: QuickModifier[];
  setEditQuickModifiers: React.Dispatch<React.SetStateAction<QuickModifier[]>>;
  newModLabel: string;
  setNewModLabel: React.Dispatch<React.SetStateAction<string>>;
  selectedToppingId: string;
  setSelectedToppingId: React.Dispatch<React.SetStateAction<string>>;
  editServingOptions: ServingOptionConfig[];
  setEditServingOptions: React.Dispatch<React.SetStateAction<ServingOptionConfig[]>>;
}

export const RecipeEditModal: React.FC<RecipeEditModalProps> = ({
  isOpen,
  isLight,
  selectedProduct,
  onClose,
  onSubmit,
  ingredients,
  disposableIngredients,
  ingredientCategories,
  toppingsMaster,
  ingredientOptions,
  toppingOptions,
  availableIngredientCategories,
  editRecipeActiveTab,
  setEditRecipeActiveTab,
  editProductName,
  setEditProductName,
  editProductShortName,
  setEditProductShortName,
  editProductPrice,
  setEditProductPrice,
  showTaxAffectation,
  editProductTaxAffectation,
  setEditProductTaxAffectation,
  editProductPrepNote,
  setEditProductPrepNote,
  editProductDescription,
  setEditProductDescription,
  editTempIngId,
  setEditTempIngId,
  editTempQty,
  setEditTempQty,
  onAddEditBomItem,
  onRemoveEditBomItem,
  editBomItems,
  editFlavorSlots,
  setEditFlavorSlots,
  editQuickModifiers,
  setEditQuickModifiers,
  newModLabel,
  setNewModLabel,
  selectedToppingId,
  setSelectedToppingId,
  editServingOptions,
  setEditServingOptions
}) => {
  if (!isOpen || !selectedProduct) return null;

  const editedEdibleItems = editBomItems.filter(b => {
    const ing = ingredients.find(i => i.id === b.ingredientId);
    return !b.isDisposable && ing?.itemType !== 'descartable';
  });
  const editSlotsCost = calculateFlavorSlotsTotalCost(editFlavorSlots, ingredients);
  const editedEdibleCost = calculateBomItemsCost(editedEdibleItems, ingredients) + editSlotsCost;
  const editedCost = calculateBomItemsCost(editBomItems, ingredients) + editSlotsCost;
  const editedSuggested30 = editedEdibleCost > 0 ? Number((editedEdibleCost / 0.3).toFixed(2)) : 0;
  const editedFloor45 = editedEdibleCost > 0 ? Number((editedEdibleCost / 0.45).toFixed(2)) : 0;
  const editedPriceNum = parseFloat(editProductPrice) || 0;
  const editedFc = editedPriceNum > 0 ? Number(((editedEdibleCost / editedPriceNum) * 100).toFixed(1)) : 0;

  return (
    <div className="fixed inset-0 bg-black/75 backdrop-blur-sm z-50 flex items-center justify-center p-3 sm:p-5">
      <div className="bg-slate-900 border border-slate-800 rounded-3xl p-5 sm:p-7 max-w-5xl w-full shadow-2xl space-y-4 animate-in fade-in zoom-in-95 max-h-[92vh] overflow-y-auto">
        <div className="flex items-center justify-between pb-3 border-b border-slate-800">
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-amber-500/15 text-amber-400 rounded-2xl">
              <Edit3 className="w-6 h-6" />
            </div>
            <div>
              <h3 className="font-black text-xl text-white">Editar Receta: {selectedProduct.name}</h3>
              <p className="text-xs text-slate-400">
                Modifica la composición de insumos (BOM), costos y opciones de servicio en POS
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-full bg-slate-800 text-slate-400 hover:text-white flex items-center justify-center font-bold transition-colors"
          >
            ✕
          </button>
        </div>

        <div className="flex items-center gap-2 border-b border-slate-800 pb-3">
          <button
            type="button"
            onClick={() => setEditRecipeActiveTab('bom')}
            className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-black transition-all ${
              editRecipeActiveTab === 'bom'
                ? 'bg-amber-500 text-slate-950 shadow-lg shadow-amber-500/20'
                : 'bg-slate-800/80 text-slate-300 hover:bg-slate-800 hover:text-white'
            }`}
          >
            <ClipboardList className="w-4 h-4" />
            <span>1. Ficha del Plato & Insumos (BOM)</span>
            <span
              className={`px-1.5 py-0.5 rounded-md text-[10px] font-mono ${
                editRecipeActiveTab === 'bom' ? 'bg-slate-950 text-amber-300' : 'bg-slate-900 text-slate-400'
              }`}
            >
              {editBomItems.length + editFlavorSlots.length}
            </span>
          </button>

          {selectedProduct.recipeType !== 'base' && (
            <button
              type="button"
              onClick={() => setEditRecipeActiveTab('options')}
              className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-black transition-all ${
                editRecipeActiveTab === 'options'
                  ? 'bg-cyan-500 text-slate-950 shadow-lg shadow-cyan-500/20'
                  : 'bg-slate-800/80 text-slate-300 hover:bg-slate-800 hover:text-white'
              }`}
            >
              <Sparkles className="w-4 h-4" />
              <span>2. Toppings & Servido (POS)</span>
              <span
                className={`px-1.5 py-0.5 rounded-md text-[10px] font-mono ${
                  editRecipeActiveTab === 'options' ? 'bg-slate-950 text-cyan-300' : 'bg-slate-900 text-slate-400'
                }`}
              >
                {editQuickModifiers.length + editServingOptions.length}
              </span>
            </button>
          )}
        </div>

        <form onSubmit={onSubmit} className="space-y-4">
          {editRecipeActiveTab === 'bom' && (
            <div className="space-y-4 animate-in fade-in">
              <div className="p-4 bg-slate-950/70 rounded-2xl border border-slate-800/90 space-y-3">
                <span className="text-[10px] uppercase font-bold tracking-wider text-slate-400 block">
                  Datos Generales de Carta:
                </span>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div className="min-w-0">
                    <label className="block text-xs font-bold text-slate-300 mb-1">
                      Nombre Completo (Carta / Clientes) *
                    </label>
                    <input
                      type="text"
                      required
                      value={editProductName}
                      onChange={e => setEditProductName(e.target.value)}
                      className="w-full bg-slate-900 border border-slate-700 text-white rounded-xl p-2.5 text-xs font-bold focus:outline-none focus:border-amber-500"
                    />
                  </div>

                  <div className="min-w-0">
                    <label className="block text-xs font-bold text-amber-400 mb-1 flex items-center justify-between">
                      <span>Nombre Corto (Comanda / KDS)</span>
                      <span className="text-[10px] text-slate-400 font-normal">Para barra (&lt; 3 min)</span>
                    </label>
                    <input
                      type="text"
                      placeholder="Ej. Mixto Caliente"
                      value={editProductShortName}
                      onChange={e => setEditProductShortName(e.target.value)}
                      className="w-full bg-slate-900 border border-amber-500/50 text-amber-200 rounded-xl p-2.5 text-xs font-bold focus:outline-none placeholder-amber-400/30"
                    />
                  </div>

                  <div className="min-w-0">
                    <label className="block text-xs font-bold text-slate-300 mb-1">Precio Carta (S/)</label>
                    <input
                      type="number"
                      step="any"
                      required
                      value={editProductPrice}
                      onChange={e => setEditProductPrice(e.target.value)}
                      className="w-full bg-slate-900 border border-slate-700 text-white rounded-xl p-2.5 text-xs font-bold focus:outline-none focus:border-amber-500"
                    />
                  </div>

                  <div className="min-w-0 flex flex-col justify-end">
                    <div className="p-2.5 bg-slate-900 border border-slate-800 rounded-xl flex items-center justify-between text-xs">
                      <span className="text-slate-400 font-medium">SKU Operativo:</span>
                      <span className="font-mono font-bold text-amber-400">{selectedProduct.sku}</span>
                    </div>
                  </div>
                </div>

                {showTaxAffectation && selectedProduct.recipeType !== 'base' && (
                  <div className="pt-1">
                    <label className="block text-xs font-bold text-slate-300 mb-1">
                      Tratamiento Tributario (IGV automático en POS)
                    </label>
                    <select
                      value={editProductTaxAffectation}
                      onChange={e => setEditProductTaxAffectation(e.target.value as '10' | '20' | '30')}
                      className="w-full bg-slate-900 border border-slate-700 text-white rounded-xl p-2.5 text-xs font-semibold focus:outline-none focus:border-amber-500"
                    >
                      <option value="10">Gravado con IGV (Estándar)</option>
                      <option value="20">Exonerado de IGV (Ej. fruta fresca / Amazonía)</option>
                      <option value="30">Inafecto de IGV</option>
                    </select>
                  </div>
                )}

                <div className="space-y-1">
                  <label className={`block text-xs font-bold flex items-center justify-between ${isLight ? 'text-slate-700' : 'text-slate-300'}`}>
                    <span>⚡ Paso Rápido de Barra (KDS - Opcional)</span>
                    <span className="text-[10px] text-slate-400 font-normal">Aparece en la comanda del operario</span>
                  </label>
                  <input
                    type="text"
                    placeholder="Ej. Licuar 35s con 4 cubos de hielo, servir frío"
                    value={editProductPrepNote}
                    onChange={e => setEditProductPrepNote(e.target.value)}
                    className={`w-full rounded-xl p-2.5 text-xs font-medium border focus:outline-none focus:border-amber-500 ${
                      isLight ? 'bg-slate-50 border-slate-300 text-slate-900 placeholder:text-slate-400' : 'bg-slate-900 border-slate-700 text-white placeholder:text-slate-500'
                    }`}
                  />
                </div>

                <div className="space-y-1">
                  <label className="block text-xs font-bold text-slate-300 flex items-center justify-between">
                    <span>Notas de Preparación / Descripción de Carta (Opcional)</span>
                    <span className="text-[10px] text-slate-400 font-normal">Instrucciones para barra o detalle en carta</span>
                  </label>
                  <textarea
                    rows={2}
                    placeholder="Ej: Licuar a velocidad media. Servir con sorbete de papel y rodaja de limón..."
                    value={editProductDescription}
                    onChange={e => setEditProductDescription(e.target.value)}
                    className="w-full bg-slate-900 border border-slate-700 text-white rounded-xl p-2.5 text-xs font-medium focus:outline-none focus:border-amber-500 resize-none"
                  />
                </div>
              </div>

              <div className="p-4 bg-slate-950/80 rounded-2xl border border-slate-800 space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <label className="text-xs font-black text-amber-300 uppercase tracking-wider block">
                      Composición de Insumos & Descartables (BOM) — Búsqueda Inteligente
                    </label>
                    <p className="text-[11px] text-slate-400">
                      Insumos alimenticios base y descartables fijos vinculados a esta receta.
                    </p>
                  </div>
                  <span className="text-xs font-bold text-slate-400 font-mono">
                    {editBomItems.length} componentes
                  </span>
                </div>

                <div className="flex flex-col sm:flex-row gap-2 items-stretch sm:items-center">
                  <div className="flex-1 min-w-0">
                    <SearchableSelect
                      options={ingredientOptions}
                      value={editTempIngId}
                      onChange={setEditTempIngId}
                      placeholder="Escribe para buscar insumo o subreceta..."
                      searchPlaceholder="Buscar: fresa, leche, cmc, base..."
                      isLight={isLight}
                    />
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <input
                      type="number"
                      step="any"
                      placeholder="Cant."
                      value={editTempQty}
                      onChange={e => setEditTempQty(e.target.value)}
                      className="w-24 bg-slate-900 border border-slate-700 text-white font-bold rounded-xl p-2 text-xs focus:outline-none text-center"
                    />

                    <button
                      type="button"
                      onClick={onAddEditBomItem}
                      className="px-4 py-2 bg-amber-500 hover:bg-amber-400 text-slate-950 font-black rounded-xl text-xs whitespace-nowrap active:scale-95 shadow transition-all flex items-center gap-1"
                    >
                      <Plus className="w-3.5 h-3.5 stroke-[3]" />
                      <span>Añadir</span>
                    </button>
                  </div>
                </div>

                {editBomItems.length === 0 ? (
                  <div className="p-4 bg-slate-900/60 rounded-xl text-center text-xs text-slate-500 italic border border-slate-800">
                    No hay insumos en esta receta aún.
                  </div>
                ) : (
                  <div className="space-y-1.5 mt-2 max-h-60 overflow-y-auto pr-1">
                    {editBomItems.map((b, i) => {
                      const ing = ingredients.find(x => x.id === b.ingredientId);
                      const cost = (ing?.costPerUnit || 0) * b.quantity;
                      return (
                        <div
                          key={i}
                          className="flex items-center justify-between bg-slate-900 px-3 py-2 rounded-xl border border-slate-800 text-xs"
                        >
                          <div className="flex items-center gap-2.5">
                            <span className="text-base">{ing?.icon || '📦'}</span>
                            <div>
                              <span className="text-white font-bold block">{ing?.name || b.ingredientId}</span>
                              <span className="text-[10px] text-slate-400 font-mono">
                                Costo: S/ {(ing?.costPerUnit || 0).toFixed(2)} / {ing?.unit}
                              </span>
                            </div>
                          </div>
                          <div className="flex items-center gap-3">
                            <span className="text-amber-400 font-mono font-bold">
                              {b.quantity} {b.unit}
                            </span>
                            <span className="text-slate-300 font-mono font-bold">S/ {cost.toFixed(2)}</span>
                            <button
                              type="button"
                              onClick={() => onRemoveEditBomItem(i)}
                              className="text-rose-400 hover:text-rose-300 p-1 hover:bg-rose-500/10 rounded transition-colors"
                              title="Quitar de la receta"
                            >
                              ✕
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="p-4 bg-amber-500/10 border border-amber-500/30 rounded-2xl flex flex-wrap items-center justify-between gap-3 text-xs">
                <div>
                  <span className="text-slate-400 block">Costo Comestible (Salón):</span>
                  <div className="font-black text-white text-lg">S/ {editedEdibleCost.toFixed(2)}</div>
                  <span className="text-[10px] text-slate-500">Total Llevar: S/ {editedCost.toFixed(2)}</span>
                </div>
                <div>
                  <span className="text-slate-400 block">Food Cost Salón:</span>
                  <div
                    className={`font-black text-lg ${
                      editedFc <= 30 ? 'text-emerald-400' : editedFc <= 45 ? 'text-amber-400' : 'text-rose-400'
                    }`}
                  >
                    {editedFc}%
                  </div>
                  <span className="text-[10px] text-slate-500">Meta: ≤30%</span>
                </div>
                <div className="text-right">
                  <span className="text-amber-300 font-bold block">Precio Sugerido (30% FC):</span>
                  <div className="font-black text-amber-400 text-xl">S/ {editedSuggested30.toFixed(2)}</div>
                  <span className="text-[10px] text-slate-400 font-mono">Piso 45%: S/ {editedFloor45.toFixed(2)}</span>
                </div>
              </div>

              {selectedProduct.recipeType !== 'base' && (
                <div className="p-4 bg-cyan-950/30 border border-cyan-500/30 rounded-2xl space-y-3">
                  <div className="flex items-center justify-between">
                    <div>
                      <h4 className="text-xs font-black text-cyan-300 flex items-center gap-1.5 uppercase tracking-wider">
                        <span>✨</span> Ranuras de Insumo Variable / A Elección (Panes, Helados, Leches, etc.)
                      </h4>
                      <p className="text-[11px] text-slate-400">
                        Configura qué opciones elegirá el mesero al tomar el pedido (ej. Tipo de Pan, Bola de Helado, Sabor de Jarabe).
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        const nextIdx = editFlavorSlots.length;
                        const defaultCat = availableIngredientCategories[0]?.id || 'helados';
                        const catConfig = availableIngredientCategories[0] || {
                          label: 'Opción a Elección',
                          defaultQty: 1,
                          defaultUnit: 'und'
                        };
                        const defaultAllowed = defaultCat
                          ? ingredients.filter(i => i.category === defaultCat).map(i => i.id)
                          : [];

                        setEditFlavorSlots(prev => [
                          ...prev,
                          {
                            slotIndex: nextIdx,
                            label: `Opción ${nextIdx + 1} (${catConfig.label || 'Elección'})`,
                            category: defaultCat,
                            quantity: catConfig.defaultQty || 1,
                            unit: (catConfig.defaultUnit as FlavorSlotConfig['unit']) || 'und',
                            required: true,
                            allowedIngredientIds: defaultAllowed.length > 0 ? defaultAllowed : undefined
                          }
                        ]);
                      }}
                      className="px-3.5 py-1.5 bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold rounded-xl text-xs flex items-center gap-1 shadow transition-all active:scale-95"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>+ Añadir Opción Variable</span>
                    </button>
                  </div>

                  {editFlavorSlots.length === 0 ? (
                    <p className="text-[11px] text-slate-500 italic py-1">
                      Sin ranuras variables. El producto no preguntará por sabores ni panes al tomar pedido.
                    </p>
                  ) : (
                    <div className="space-y-3 pt-1">
                      {editFlavorSlots.map((slot, sIdx) => {
                        const slotCost = calculateFlavorSlotProjectedCost(slot, ingredients);
                        const currentCat = slot.category || 'todas';
                        const categoryIngredients =
                          currentCat === 'todas' ? ingredients : ingredients.filter(i => i.category === currentCat);

                        return (
                          <div key={sIdx} className="bg-slate-900 border border-cyan-500/20 rounded-xl p-3 space-y-2.5 text-xs">
                            <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2">
                              <div className="flex items-center gap-2 flex-1">
                                <span className="font-bold text-cyan-400 shrink-0">Opción {sIdx + 1}:</span>
                                <input
                                  type="text"
                                  value={slot.label}
                                  onChange={e => {
                                    const val = e.target.value;
                                    setEditFlavorSlots(prev => prev.map((s, i) => (i === sIdx ? { ...s, label: val } : s)));
                                  }}
                                  className="bg-slate-950 border border-slate-700 text-white rounded-lg px-2.5 py-1 text-xs font-semibold flex-1 focus:border-cyan-500 focus:outline-none"
                                  placeholder="Ej. Tipo de Pan, Bola 1, Tipo de Leche"
                                />
                              </div>

                              <div className="flex items-center gap-2">
                                <span className="text-[10px] text-slate-400 shrink-0">Categoría:</span>
                                <select
                                  value={currentCat}
                                  onChange={e => {
                                    const newCat = e.target.value;
                                    const catConf = availableIngredientCategories.find(c => c.id === newCat);
                                    const allowed =
                                      newCat === 'todas'
                                        ? undefined
                                        : ingredients.filter(i => i.category === newCat).map(i => i.id);

                                    setEditFlavorSlots(prev =>
                                      prev.map((s, i) => {
                                        if (i !== sIdx) return s;
                                        return {
                                          ...s,
                                          category: newCat,
                                          quantity: catConf?.defaultQty || s.quantity,
                                          unit: (catConf?.defaultUnit as FlavorSlotConfig['unit']) || s.unit,
                                          label: s.label.startsWith('Opción')
                                            ? `Opción ${sIdx + 1} (${catConf?.label || 'Elección'})`
                                            : s.label,
                                          allowedIngredientIds: allowed && allowed.length > 0 ? allowed : undefined
                                        };
                                      })
                                    );
                                  }}
                                  className="bg-slate-950 border border-slate-700 text-cyan-300 font-bold rounded-lg px-2 py-1 text-xs focus:border-cyan-500 focus:outline-none"
                                >
                                  {availableIngredientCategories.map(cat => (
                                    <option key={cat.id} value={cat.id}>
                                      {cat.label}
                                    </option>
                                  ))}
                                </select>

                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditFlavorSlots(prev =>
                                      prev.filter((_, i) => i !== sIdx).map((s, idx) => ({ ...s, slotIndex: idx }))
                                    );
                                  }}
                                  className="text-rose-400 hover:text-rose-300 font-bold px-2 py-1 hover:bg-rose-500/10 rounded"
                                  title="Eliminar ranura"
                                >
                                  ✕
                                </button>
                              </div>
                            </div>

                            <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-800/80 text-[11px]">
                              <div className="flex items-center gap-2">
                                <span className="text-slate-400">Porción descontada:</span>
                                <input
                                  type="number"
                                  step="any"
                                  value={slot.quantity}
                                  onChange={e => {
                                    const val = parseFloat(e.target.value) || 0;
                                    setEditFlavorSlots(prev => prev.map((s, i) => (i === sIdx ? { ...s, quantity: val } : s)));
                                  }}
                                  className="w-16 bg-slate-950 border border-slate-700 text-white rounded-lg px-2 py-0.5 text-xs text-center font-bold"
                                />
                                <select
                                  value={slot.unit}
                                  onChange={e => {
                                    const u = e.target.value as FlavorSlotConfig['unit'];
                                    setEditFlavorSlots(prev => prev.map((s, i) => (i === sIdx ? { ...s, unit: u } : s)));
                                  }}
                                  className="bg-slate-950 border border-slate-700 text-amber-400 font-mono rounded-lg px-1.5 py-0.5 text-xs font-bold"
                                >
                                  <option value="und">und</option>
                                  <option value="L">L</option>
                                  <option value="kg">kg</option>
                                  <option value="ml">ml</option>
                                  <option value="g">g</option>
                                </select>
                                <span className="text-emerald-400 font-mono font-bold">
                                  ~S/ {slotCost.toFixed(2)} / porción
                                </span>
                              </div>

                              <div className="text-[10px] text-slate-400 flex items-center gap-1">
                                <span className="text-cyan-400 font-bold">{categoryIngredients.length} insumos elegibles:</span>
                                <span className="truncate max-w-[200px] text-slate-300">
                                  {categoryIngredients
                                    .map(i => i.name.replace(/^(Helado |Pan )/i, ''))
                                    .slice(0, 3)
                                    .join(', ')}
                                  {categoryIngredients.length > 3 ? '...' : ''}
                                </span>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {editRecipeActiveTab === 'options' && selectedProduct.recipeType !== 'base' && (
            <div className="space-y-4 animate-in fade-in">
              <div className="p-4 bg-slate-950/80 rounded-2xl border border-slate-800 space-y-3.5">
                <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                  <div>
                    <h4 className="text-xs font-black uppercase tracking-wider text-amber-400 flex items-center gap-1.5">
                      <span>✨</span> Personalizaciones Base & Toppings Maestros
                    </h4>
                    <p className="text-[11px] text-slate-400">
                      Personalizaciones de preparación (ej. Sin Azúcar) y Toppings con descuento estricto de inventario.
                    </p>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <span className="text-[10px] uppercase font-bold text-slate-400 tracking-wider">
                    1. Modificadores Base de Preparación:
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {[
                      { id: 'mod-sin-azucar', label: 'Sin Azúcar', priceDelta: 0, cancelsSugar: true },
                      { id: 'mod-poco-dulce', label: 'Poco Dulce', priceDelta: 0 },
                      { id: 'mod-al-tiempo', label: 'Al Tiempo', priceDelta: 0 },
                      { id: 'mod-con-hielo', label: 'Bien Helado', priceDelta: 0 }
                    ].map(preset => {
                      const alreadyAdded = editQuickModifiers.some(
                        m => m.id === preset.id || m.label.toLowerCase() === preset.label.toLowerCase()
                      );
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          disabled={alreadyAdded}
                          onClick={() => {
                            if (!alreadyAdded) {
                              setEditQuickModifiers(prev => [
                                ...prev,
                                {
                                  id: preset.id,
                                  label: preset.label,
                                  priceDelta: preset.priceDelta
                                }
                              ]);
                            }
                          }}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-all flex items-center gap-1 ${
                            alreadyAdded
                              ? 'bg-slate-800/50 border-slate-800 text-slate-500 cursor-not-allowed'
                              : 'bg-slate-900 border-slate-700 text-slate-300 hover:border-amber-500 hover:text-amber-300 active:scale-95'
                          }`}
                        >
                          <span>+</span>
                          <span>{preset.label}</span>
                          {preset.cancelsSugar && <span className="text-[9px] text-cyan-400 font-mono">[Anula azúcar]</span>}
                        </button>
                      );
                    })}
                  </div>

                  <div className="flex gap-2 pt-1">
                    <input
                      type="text"
                      placeholder="Otra instrucción base (ej. Sin sorbete, Poco hielo, Tibio)..."
                      value={newModLabel}
                      onChange={e => setNewModLabel(e.target.value)}
                      className="flex-1 bg-slate-900 border border-slate-800 text-white rounded-xl px-3 py-1.5 text-xs focus:outline-none focus:border-amber-500"
                    />
                    <button
                      type="button"
                      disabled={!newModLabel.trim()}
                      onClick={() => {
                        if (newModLabel.trim()) {
                          setEditQuickModifiers(prev => [
                            ...prev,
                            {
                              id: `mod-custom-${Date.now()}`,
                              label: newModLabel.trim(),
                              priceDelta: 0
                            }
                          ]);
                          setNewModLabel('');
                        }
                      }}
                      className="px-3.5 py-1.5 bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-slate-300 font-bold rounded-xl text-xs whitespace-nowrap active:scale-95"
                    >
                      + Añadir Base
                    </button>
                  </div>
                </div>

                <div className="space-y-1.5 pt-2 border-t border-slate-800/80">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] uppercase font-bold text-amber-400 tracking-wider">
                      2. Toppings Maestros (Descuentan Inventario por Porción):
                    </span>
                    <span className="text-[10px] text-slate-500">Solo desde Catálogo Maestro</span>
                  </div>

                  {toppingsMaster.length === 0 ? (
                    <div className="p-2 bg-slate-900 rounded-xl text-center text-xs text-slate-400">
                      No hay toppings registrados en el Catálogo Maestro de Toppings.
                    </div>
                  ) : (
                    <div className="flex flex-col sm:flex-row gap-2 items-stretch sm:items-center">
                      <div className="flex-1 min-w-0">
                        <SearchableSelect
                          options={toppingOptions}
                          value={selectedToppingId}
                          onChange={setSelectedToppingId}
                          placeholder="Buscar topping por nombre o porción..."
                          searchPlaceholder="Escribe: leche deslactosada, chantilly, fudge..."
                          isLight={isLight}
                        />
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          const tm = toppingsMaster.find(t => t.id === selectedToppingId) || toppingsMaster[0];
                          if (tm) {
                            const isExclude = tm.actionType === 'exclude';
                            const displayLabel = isExclude
                              ? tm.name.toLowerCase().startsWith('sin ')
                                ? tm.name
                                : `Sin ${tm.name}`
                              : `+ ${tm.name}`;
                            const alreadyAdded = editQuickModifiers.some(
                              m => m.toppingMasterId === tm.id || m.label.toLowerCase() === displayLabel.toLowerCase()
                            );
                            if (!alreadyAdded) {
                              setEditQuickModifiers(prev => [
                                ...prev,
                                {
                                  id: isExclude ? `mod-exc-${tm.id}` : `mod-top-${tm.id}`,
                                  label: displayLabel,
                                  actionType: isExclude ? 'exclude' : 'add',
                                  priceDelta: tm.defaultPriceDelta || 0,
                                  toppingMasterId: tm.id,
                                  ingredientId: tm.ingredientId,
                                  quantity: isExclude ? 0 : tm.portionQuantity,
                                  unit: tm.portionUnit,
                                  hasVariants: isExclude ? false : tm.hasVariants,
                                  variantCategory: isExclude ? undefined : tm.variantCategory,
                                  allowedIngredientIds: isExclude ? undefined : tm.allowedIngredientIds
                                }
                              ]);
                            }
                          }
                        }}
                        className="shrink-0 px-3.5 py-2 bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 text-slate-950 font-black rounded-xl text-xs whitespace-nowrap active:scale-95 shadow transition-all flex items-center justify-center gap-1"
                      >
                        <span>+ Añadir Topping</span>
                      </button>
                    </div>
                  )}
                </div>

                <div className="space-y-1.5 h-auto pr-1 pt-1 border-t border-slate-800/80">
                  <span className="text-[10px] uppercase font-bold text-slate-400 tracking-wider">
                    Modificadores Asignados ({editQuickModifiers.length}):
                  </span>
                  {editQuickModifiers.length === 0 ? (
                    <p className="text-[11px] text-slate-500 italic py-1">
                      No hay modificadores ni toppings asignados a esta receta.
                    </p>
                  ) : (
                    editQuickModifiers.map((mod, idx) => {
                      const masterTop = mod.toppingMasterId
                        ? toppingsMaster.find(t => t.id === mod.toppingMasterId)
                        : undefined;
                      const isExcludeMod = mod.actionType === 'exclude' || masterTop?.actionType === 'exclude';
                      const isSinAzucar =
                        !isExcludeMod &&
                        (mod.id === 'mod-sin-azucar' ||
                          mod.label.toLowerCase().includes('sin azucar') ||
                          mod.label.toLowerCase().includes('sin azúcar'));
                      const linkedIng =
                        mod.ingredientId || masterTop?.ingredientId
                          ? ingredients.find(i => i.id === (mod.ingredientId || masterTop?.ingredientId))
                          : undefined;
                      const hasPortion = !isExcludeMod && Boolean(mod.quantity && mod.quantity > 0);
                      const catObj = mod.variantCategory
                        ? ingredientCategories.find(c => c.id === mod.variantCategory)
                        : undefined;

                      return (
                        <div
                          key={mod.id || idx}
                          className="flex items-center justify-between bg-slate-900 px-3 py-1.5 rounded-xl border border-slate-800 text-xs"
                        >
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-bold text-white">{mod.label}</span>
                            {isExcludeMod && (
                              <span className="text-[9px] px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-300 font-bold border border-rose-500/30">
                                🚫 Excluye {linkedIng?.name || 'insumo'} del Kárdex FIFO
                              </span>
                            )}
                            {isSinAzucar && (
                              <span className="text-[9px] px-1.5 py-0.5 rounded bg-cyan-500/20 text-cyan-400 font-bold border border-cyan-500/30">
                                🚫 Anula consumo de azúcar en almacén
                              </span>
                            )}
                            {mod.hasVariants && !isExcludeMod ? (
                              <span className="text-[9px] px-1.5 py-0.5 rounded bg-cyan-500/20 text-cyan-300 font-bold border border-cyan-500/30 font-mono">
                                ✨ Selección en POS: {mod.quantity} {mod.unit} (
                                {catObj ? `${catObj.icon || '🏷️'} ${catObj.name}` : mod.variantCategory || 'Sabor a elección'})
                              </span>
                            ) : hasPortion ? (
                              <span className="text-[9px] px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 font-bold border border-amber-500/30 font-mono">
                                📦 Descuenta: {mod.quantity} {mod.unit || linkedIng?.unit} de {linkedIng?.name || 'almacén'}
                              </span>
                            ) : null}
                          </div>
                          <div className="flex items-center gap-3 shrink-0">
                            <span className="font-mono text-emerald-400 font-bold">
                              {mod.priceDelta > 0 ? `+ S/ ${mod.priceDelta.toFixed(2)}` : 'S/ 0.00'}
                            </span>
                            <button
                              type="button"
                              onClick={() => setEditQuickModifiers(prev => prev.filter((_, i) => i !== idx))}
                              className="text-rose-400 hover:text-rose-300 font-bold px-1"
                              title="Quitar modificador"
                            >
                              ✕
                            </button>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>

              <ServingOptionsSection
                options={editServingOptions}
                setOptions={setEditServingOptions}
                bomList={editBomItems}
                slotsList={editFlavorSlots}
                basePrice={editedPriceNum}
                ingredients={ingredients}
                disposableIngredients={disposableIngredients}
              />
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-800">
            <button
              type="button"
              onClick={onClose}
              className="px-5 py-3 bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold rounded-xl text-xs transition-colors"
            >
              Cancelar
            </button>

            <div className="flex items-center gap-2">
              {selectedProduct.recipeType !== 'base' && editRecipeActiveTab === 'bom' && (
                <button
                  type="button"
                  onClick={() => setEditRecipeActiveTab('options')}
                  className="px-4 py-3 bg-cyan-600/30 hover:bg-cyan-600/40 text-cyan-300 border border-cyan-500/40 font-bold rounded-xl text-xs flex items-center gap-1.5 transition-all active:scale-95"
                >
                  <span>Siguiente: Configurar Opciones POS</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              )}

              {selectedProduct.recipeType !== 'base' && editRecipeActiveTab === 'options' && (
                <button
                  type="button"
                  onClick={() => setEditRecipeActiveTab('bom')}
                  className="px-4 py-3 bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold rounded-xl text-xs flex items-center gap-1.5 transition-all"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Volver a Insumos BOM</span>
                </button>
              )}

              <button
                type="submit"
                disabled={!editProductName.trim() || (editBomItems.length === 0 && editFlavorSlots.length === 0)}
                className="px-6 py-3 bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-slate-950 font-black rounded-xl text-xs shadow-lg shadow-amber-500/25 active:scale-95 transition-all flex items-center gap-1.5"
              >
                <span>Actualizar Receta</span>
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
