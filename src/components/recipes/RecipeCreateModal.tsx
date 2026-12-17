import React from 'react';
import {
  BookOpen,
  Plus,
  Sparkles,
  ClipboardList,
  ArrowRight,
  ArrowLeft
} from 'lucide-react';
import type {
  BomItem,
  FlavorSlotConfig,
  Ingredient,
  IngredientCategory,
  MenuConfig,
  QuickModifier,
  ServingOptionConfig,
  ToppingMaster
} from '../../types';
import { SearchableSelect, type SearchableOption } from '../SearchableSelect';
import { ServingOptionsSection } from './ServingOptionsSection';
import { calculateFlavorSlotProjectedCost } from '../../lib/ingredientHelpers';

export interface AvailableSlotCategoryOption {
  id: string;
  label: string;
  defaultUnit: string;
  defaultQty: number;
}

export interface RecipeCreateModalProps {
  isOpen: boolean;
  isLight: boolean;
  onClose: () => void;
  onSubmit: (e: React.FormEvent) => void;
  menuConfig: MenuConfig;
  ingredients: Ingredient[];
  disposableIngredients: Ingredient[];
  ingredientCategories: IngredientCategory[];
  toppingsMaster: ToppingMaster[];
  ingredientOptions: SearchableOption[];
  toppingOptions: SearchableOption[];
  availableIngredientCategories: AvailableSlotCategoryOption[];
  generateNextSku: (type: 'final' | 'intermedia' | 'base', line: string) => string;
  newRecipeActiveTab: 'bom' | 'options';
  setNewRecipeActiveTab: React.Dispatch<React.SetStateAction<'bom' | 'options'>>;
  newProductType: 'final' | 'intermedia' | 'base';
  setNewProductType: React.Dispatch<React.SetStateAction<'final' | 'intermedia' | 'base'>>;
  newProductName: string;
  setNewProductName: React.Dispatch<React.SetStateAction<string>>;
  newProductShortName: string;
  setNewProductShortName: React.Dispatch<React.SetStateAction<string>>;
  newProductLine: string;
  setNewProductLine: React.Dispatch<React.SetStateAction<string>>;
  newProductPrice: string;
  setNewProductPrice: React.Dispatch<React.SetStateAction<string>>;
  showTaxAffectation?: boolean;
  newProductTaxAffectation: '10' | '20' | '30';
  setNewProductTaxAffectation: React.Dispatch<React.SetStateAction<'10' | '20' | '30'>>;
  newProductYieldUnit: 'kg' | 'L' | 'und';
  setNewProductYieldUnit: React.Dispatch<React.SetStateAction<'kg' | 'L' | 'und'>>;
  newProductSku: string;
  setNewProductSku: React.Dispatch<React.SetStateAction<string>>;
  newProductCategoryId: string;
  setNewProductCategoryId: React.Dispatch<React.SetStateAction<string>>;
  newProductPrepNote: string;
  setNewProductPrepNote: React.Dispatch<React.SetStateAction<string>>;
  newProductDescription: string;
  setNewProductDescription: React.Dispatch<React.SetStateAction<string>>;
  tempIngId: string;
  setTempIngId: React.Dispatch<React.SetStateAction<string>>;
  tempQty: string;
  setTempQty: React.Dispatch<React.SetStateAction<string>>;
  onAddBomItem: () => void;
  onRemoveBomItem: (index: number) => void;
  newBomItems: BomItem[];
  newFlavorSlots: FlavorSlotConfig[];
  setNewFlavorSlots: React.Dispatch<React.SetStateAction<FlavorSlotConfig[]>>;
  newQuickModifiers: QuickModifier[];
  setNewQuickModifiers: React.Dispatch<React.SetStateAction<QuickModifier[]>>;
  newModBaseLabel: string;
  setNewModBaseLabel: React.Dispatch<React.SetStateAction<string>>;
  newSelectedToppingId: string;
  setNewSelectedToppingId: React.Dispatch<React.SetStateAction<string>>;
  newServingOptions: ServingOptionConfig[];
  setNewServingOptions: React.Dispatch<React.SetStateAction<ServingOptionConfig[]>>;
  newRecipeEdibleCost: number;
  newRecipeCost: number;
  newRecipeSuggestedPrice30: number;
  newRecipeFloorPrice45: number;
}

export const RecipeCreateModal: React.FC<RecipeCreateModalProps> = ({
  isOpen,
  isLight,
  onClose,
  onSubmit,
  menuConfig,
  ingredients,
  disposableIngredients,
  ingredientCategories,
  toppingsMaster,
  ingredientOptions,
  toppingOptions,
  availableIngredientCategories,
  generateNextSku,
  newRecipeActiveTab,
  setNewRecipeActiveTab,
  newProductType,
  setNewProductType,
  newProductName,
  setNewProductName,
  newProductShortName,
  setNewProductShortName,
  newProductLine,
  setNewProductLine,
  newProductPrice,
  setNewProductPrice,
  showTaxAffectation,
  newProductTaxAffectation,
  setNewProductTaxAffectation,
  newProductYieldUnit,
  setNewProductYieldUnit,
  newProductSku,
  setNewProductSku,
  newProductCategoryId,
  setNewProductCategoryId,
  newProductPrepNote,
  setNewProductPrepNote,
  newProductDescription,
  setNewProductDescription,
  tempIngId,
  setTempIngId,
  tempQty,
  setTempQty,
  onAddBomItem,
  onRemoveBomItem,
  newBomItems,
  newFlavorSlots,
  setNewFlavorSlots,
  newQuickModifiers,
  setNewQuickModifiers,
  newModBaseLabel,
  setNewModBaseLabel,
  newSelectedToppingId,
  setNewSelectedToppingId,
  newServingOptions,
  setNewServingOptions,
  newRecipeEdibleCost,
  newRecipeCost,
  newRecipeSuggestedPrice30,
  newRecipeFloorPrice45
}) => {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 bg-black/75 backdrop-blur-sm z-50 flex items-center justify-center p-3 sm:p-5">
      <div className="bg-slate-900 border border-slate-800 rounded-3xl p-5 sm:p-7 max-w-5xl w-full shadow-2xl space-y-4 animate-in fade-in zoom-in-95 max-h-[92vh] overflow-y-auto">
        <div className="flex items-center justify-between pb-3 border-b border-slate-800">
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-amber-500/15 text-amber-400 rounded-2xl">
              <BookOpen className="w-6 h-6" />
            </div>
            <div>
              <h3 className="font-black text-xl text-white">
                {newProductType === 'base' || newProductType === 'intermedia'
                  ? 'Crear Subreceta / Pre-elaborado'
                  : 'Crear Nueva Receta / Plato en Carta'}
              </h3>
              <p className="text-xs text-slate-400">
                Define la ficha técnica, composición de insumos (BOM) y personalizaciones para el POS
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
            onClick={() => setNewRecipeActiveTab('bom')}
            className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-black transition-all ${
              newRecipeActiveTab === 'bom'
                ? 'bg-amber-500 text-slate-950 shadow-lg shadow-amber-500/20'
                : 'bg-slate-800/80 text-slate-300 hover:bg-slate-800 hover:text-white'
            }`}
          >
            <ClipboardList className="w-4 h-4" />
            <span>1. Ficha del Plato & Insumos (BOM)</span>
            <span
              className={`px-1.5 py-0.5 rounded-md text-[10px] font-mono ${
                newRecipeActiveTab === 'bom' ? 'bg-slate-950 text-amber-300' : 'bg-slate-900 text-slate-400'
              }`}
            >
              {newBomItems.length + newFlavorSlots.length}
            </span>
          </button>

          {newProductType === 'final' && (
            <button
              type="button"
              onClick={() => setNewRecipeActiveTab('options')}
              className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-black transition-all ${
                newRecipeActiveTab === 'options'
                  ? 'bg-cyan-500 text-slate-950 shadow-lg shadow-cyan-500/20'
                  : 'bg-slate-800/80 text-slate-300 hover:bg-slate-800 hover:text-white'
              }`}
            >
              <Sparkles className="w-4 h-4" />
              <span>2. Toppings & Servido (POS)</span>
              <span
                className={`px-1.5 py-0.5 rounded-md text-[10px] font-mono ${
                  newRecipeActiveTab === 'options' ? 'bg-slate-950 text-cyan-300' : 'bg-slate-900 text-slate-400'
                }`}
              >
                {newQuickModifiers.length + newServingOptions.length}
              </span>
            </button>
          )}
        </div>

        <form onSubmit={onSubmit} className="space-y-4">
          {newRecipeActiveTab === 'bom' && (
            <div className="space-y-4 animate-in fade-in">
              <div className="p-4 bg-slate-950/70 rounded-2xl border border-slate-800/90 space-y-3">
                <span className="text-[10px] uppercase font-bold tracking-wider text-slate-400 block">
                  Datos Generales de Carta & Clasificación:
                </span>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-300 mb-1">Tipo de Creación</label>
                    <select
                      value={newProductType}
                      onChange={e => {
                        const val = e.target.value as 'final' | 'intermedia' | 'base';
                        setNewProductType(val);
                        setNewProductSku(generateNextSku(val, newProductLine));
                        if (val === 'base') setNewRecipeActiveTab('bom');
                      }}
                      className="w-full bg-slate-900 border border-slate-700 text-white rounded-xl p-2.5 text-xs font-semibold focus:outline-none"
                    >
                      <option value="final">🍽️ Receta Final (Plato en Carta)</option>
                      <option value="base">🥣 Subreceta / Pre-elaborado (Stock)</option>
                    </select>
                  </div>

                  <div className="sm:col-span-2">
                    <label className="block text-xs font-bold text-slate-300 mb-1">
                      {newProductType === 'base' || newProductType === 'intermedia'
                        ? 'Nombre de la Subreceta *'
                        : 'Nombre Completo (Carta / Clientes) *'}
                    </label>
                    <input
                      type="text"
                      required
                      placeholder={
                        newProductType === 'base' || newProductType === 'intermedia'
                          ? 'Ej. Pulpa de Mango Congelada'
                          : 'Ej. Sándwich Mixto Caliente Especial'
                      }
                      value={newProductName}
                      onChange={e => setNewProductName(e.target.value)}
                      className="w-full bg-slate-900 border border-slate-700 text-white rounded-xl p-2.5 text-xs font-bold focus:outline-none focus:border-amber-500"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                  {newProductType === 'final' ? (
                    <>
                      <div className="sm:col-span-2 min-w-0">
                        <label className="block text-xs font-bold text-amber-400 mb-1 flex items-center justify-between">
                          <span>Nombre Corto (Comanda / KDS)</span>
                          <span className="text-[10px] text-slate-400 font-normal">Para barra (&lt; 3 min)</span>
                        </label>
                        <input
                          type="text"
                          placeholder="Ej. Mixto Caliente"
                          value={newProductShortName}
                          onChange={e => setNewProductShortName(e.target.value)}
                          className="w-full bg-slate-900 border border-amber-500/50 text-amber-200 rounded-xl p-2.5 text-xs font-bold focus:outline-none placeholder-amber-400/30"
                        />
                      </div>

                      <div className="min-w-0">
                        <label className="block text-xs font-bold text-slate-300 mb-1">Línea Operativa</label>
                        <select
                          value={newProductLine}
                          onChange={e => {
                            const l = e.target.value;
                            setNewProductLine(l);
                            setNewProductSku(generateNextSku('final', l));
                            const lineObj = menuConfig.lines.find(x => x.id === l);
                            if (lineObj && lineObj.categories.length > 0) {
                              setNewProductCategoryId(lineObj.categories[0].id);
                            }
                          }}
                          className="w-full bg-slate-900 border border-slate-700 text-white rounded-xl p-2.5 text-xs font-semibold focus:outline-none"
                        >
                          {menuConfig.lines.map(line => (
                            <option key={line.id} value={line.id}>
                              {line.name}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="min-w-0">
                        <label className="block text-xs font-bold text-slate-300 mb-1">Precio Carta (S/)</label>
                        <input
                          type="number"
                          step="any"
                          required
                          value={newProductPrice}
                          onChange={e => setNewProductPrice(e.target.value)}
                          className="w-full bg-slate-900 border border-slate-700 text-white rounded-xl p-2.5 text-xs font-bold focus:outline-none focus:border-amber-500"
                        />
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="sm:col-span-2">
                        <label className="block text-xs font-bold text-purple-300 mb-1">
                          Unidad de Rendimiento del Batch:
                        </label>
                        <select
                          value={newProductYieldUnit}
                          onChange={e => setNewProductYieldUnit(e.target.value as 'kg' | 'L' | 'und')}
                          className="w-full bg-purple-950/60 border border-purple-500/50 text-white rounded-xl p-2.5 text-xs font-bold"
                        >
                          <option value="kg">Kilos (kg)</option>
                          <option value="L">Litros (L)</option>
                          <option value="und">Unidades (und)</option>
                        </select>
                      </div>

                      <div className="sm:col-span-2 flex flex-col justify-end">
                        <div className="p-2.5 bg-slate-900 border border-slate-800 rounded-xl flex items-center justify-between text-xs">
                          <span className="text-slate-400 font-medium">SKU Operativo:</span>
                          <span className="font-mono font-bold text-amber-400">{newProductSku}</span>
                        </div>
                      </div>
                    </>
                  )}
                </div>

                {newProductType === 'final' && showTaxAffectation && (
                  <div className="pt-1">
                    <label className="block text-xs font-bold text-slate-300 mb-1">
                      Tratamiento Tributario (IGV automático en POS)
                    </label>
                    <select
                      value={newProductTaxAffectation}
                      onChange={e => setNewProductTaxAffectation(e.target.value as '10' | '20' | '30')}
                      className="w-full bg-slate-900 border border-slate-700 text-white rounded-xl p-2.5 text-xs font-semibold focus:outline-none focus:border-amber-500"
                    >
                      <option value="10">Gravado con IGV (Estándar)</option>
                      <option value="20">Exonerado de IGV (Ej. fruta fresca / Amazonía)</option>
                      <option value="30">Inafecto de IGV</option>
                    </select>
                  </div>
                )}

                {newProductType === 'final' && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                    <div>
                      <label className="block text-xs font-bold text-slate-300 mb-1">Categoría en Menú</label>
                      <select
                        value={newProductCategoryId}
                        onChange={e => setNewProductCategoryId(e.target.value)}
                        className="w-full bg-slate-900 border border-slate-700 text-white rounded-xl p-2.5 text-xs font-semibold focus:outline-none"
                      >
                        {menuConfig.lines
                          .find(l => l.id === newProductLine)
                          ?.categories.map(c => (
                            <option key={c.id} value={c.id}>
                              {c.icon || '🏷️'} {c.name}
                            </option>
                          )) || <option value="">Sin categorías disponibles</option>}
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-slate-300 mb-1">Código SKU (Secuencial)</label>
                      <input
                        type="text"
                        required
                        value={newProductSku}
                        onChange={e => setNewProductSku(e.target.value)}
                        className="w-full bg-slate-900 border border-slate-700 text-white font-mono rounded-xl p-2.5 text-xs font-bold focus:outline-none"
                      />
                    </div>
                  </div>
                )}

                <div>
                  <label className={`block text-xs font-bold mb-1 flex items-center justify-between ${isLight ? 'text-slate-700' : 'text-slate-300'}`}>
                    <span>⚡ Paso Rápido de Barra (KDS - Opcional)</span>
                    <span className="text-[10px] text-slate-400 font-normal">Aparece en la comanda del operario</span>
                  </label>
                  <input
                    type="text"
                    placeholder="Ej. Licuar 35s con 4 cubos de hielo, servir frío"
                    value={newProductPrepNote}
                    onChange={e => setNewProductPrepNote(e.target.value)}
                    className={`w-full rounded-xl p-2.5 text-xs font-medium border focus:outline-none focus:border-amber-500 ${
                      isLight ? 'bg-slate-50 border-slate-300 text-slate-900 placeholder:text-slate-400' : 'bg-slate-900 border-slate-700 text-white placeholder:text-slate-500'
                    }`}
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-300 mb-1 flex items-center justify-between">
                    <span>Notas de Preparación / Descripción de Carta (Opcional)</span>
                    <span className="text-[10px] text-slate-400 font-normal">Instrucciones para barra o detalle en carta</span>
                  </label>
                  <textarea
                    rows={2}
                    placeholder="Ej. Licuar a velocidad media. Servir con sorbete de papel y rodaja de limón..."
                    value={newProductDescription}
                    onChange={e => setNewProductDescription(e.target.value)}
                    className="w-full bg-slate-900 border border-slate-700 text-white rounded-xl p-2.5 text-xs font-medium focus:outline-none focus:border-amber-500 resize-none"
                  />
                </div>
              </div>

              <div className="p-4 bg-slate-950/80 rounded-2xl border border-slate-800 space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <label className="text-xs font-black text-amber-300 uppercase tracking-wider block">
                      Composición de Insumos & Subrecetas (BOM) — Búsqueda Inteligente
                    </label>
                    <p className="text-[11px] text-slate-400">
                      Agrega los insumos o subrecetas que componen esta receta base.
                    </p>
                  </div>
                  <span className="text-xs font-bold text-slate-400 font-mono">
                    {newBomItems.length} componentes
                  </span>
                </div>

                <div className="flex flex-col sm:flex-row gap-2 items-stretch sm:items-center">
                  <div className="flex-1 min-w-0">
                    <SearchableSelect
                      options={ingredientOptions}
                      value={tempIngId}
                      onChange={setTempIngId}
                      placeholder="Escribe para buscar insumo o subreceta..."
                      searchPlaceholder="Buscar por nombre, código o categoría..."
                      isLight={isLight}
                    />
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <input
                      type="number"
                      step="any"
                      placeholder="Cant."
                      value={tempQty}
                      onChange={e => setTempQty(e.target.value)}
                      className="w-24 bg-slate-900 border border-slate-700 text-white font-bold rounded-xl p-2 text-xs focus:outline-none text-center"
                    />

                    <button
                      type="button"
                      onClick={onAddBomItem}
                      className="px-4 py-2 bg-amber-500 hover:bg-amber-400 text-slate-950 font-black rounded-xl text-xs whitespace-nowrap active:scale-95 shadow transition-all flex items-center gap-1"
                    >
                      <Plus className="w-3.5 h-3.5 stroke-[3]" />
                      <span>Añadir</span>
                    </button>
                  </div>
                </div>

                {newBomItems.length === 0 ? (
                  <div className="p-4 bg-slate-900/60 rounded-xl text-center text-xs text-slate-500 italic border border-slate-800">
                    No hay insumos añadidos a la composición BOM aún.
                  </div>
                ) : (
                  <div className="space-y-1.5 mt-2 max-h-60 overflow-y-auto pr-1">
                    {newBomItems.map((b, i) => {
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
                              onClick={() => onRemoveBomItem(i)}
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
                  <div className="font-black text-white text-lg">S/ {newRecipeEdibleCost.toFixed(2)}</div>
                  <span className="text-[10px] text-slate-500">Total con empaques: S/ {newRecipeCost.toFixed(2)}</span>
                </div>

                {newProductType === 'final' && (
                  <div className="text-right">
                    <span className="text-amber-300 font-bold block">Precio Sugerido (30% FC):</span>
                    <div className="font-black text-amber-400 text-xl">S/ {newRecipeSuggestedPrice30.toFixed(2)}</div>
                    <span className="text-[10px] text-slate-400 font-mono">
                      Piso Quiebre (45% FC): S/ {newRecipeFloorPrice45.toFixed(2)}
                    </span>
                  </div>
                )}
              </div>

              {newProductType === 'final' && (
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
                        const nextIdx = newFlavorSlots.length;
                        const defaultCat = availableIngredientCategories[0]?.id || 'helados';
                        const catConfig = availableIngredientCategories[0] || {
                          label: 'Opción a Elección',
                          defaultQty: 1,
                          defaultUnit: 'und'
                        };
                        const defaultAllowed = defaultCat
                          ? ingredients.filter(i => i.category === defaultCat).map(i => i.id)
                          : [];

                        setNewFlavorSlots(prev => [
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

                  {newFlavorSlots.length === 0 ? (
                    <p className="text-[11px] text-slate-500 italic py-1">
                      Sin ranuras variables. El producto no preguntará por sabores ni tipos de pan al agregarse al pedido.
                    </p>
                  ) : (
                    <div className="space-y-3 pt-1">
                      {newFlavorSlots.map((slot, sIdx) => {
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
                                    setNewFlavorSlots(prev => prev.map((s, i) => (i === sIdx ? { ...s, label: val } : s)));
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

                                    setNewFlavorSlots(prev =>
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
                                    setNewFlavorSlots(prev =>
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
                                    setNewFlavorSlots(prev => prev.map((s, i) => (i === sIdx ? { ...s, quantity: val } : s)));
                                  }}
                                  className="w-16 bg-slate-950 border border-slate-700 text-white rounded-lg px-2 py-0.5 text-xs text-center font-bold"
                                />
                                <select
                                  value={slot.unit}
                                  onChange={e => {
                                    const u = e.target.value as FlavorSlotConfig['unit'];
                                    setNewFlavorSlots(prev => prev.map((s, i) => (i === sIdx ? { ...s, unit: u } : s)));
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

          {newRecipeActiveTab === 'options' && newProductType === 'final' && (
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
                      const alreadyAdded = newQuickModifiers.some(
                        m => m.id === preset.id || m.label.toLowerCase() === preset.label.toLowerCase()
                      );
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          disabled={alreadyAdded}
                          onClick={() => {
                            if (!alreadyAdded) {
                              setNewQuickModifiers(prev => [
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
                      value={newModBaseLabel}
                      onChange={e => setNewModBaseLabel(e.target.value)}
                      className="flex-1 bg-slate-900 border border-slate-800 text-white rounded-xl px-3 py-1.5 text-xs focus:outline-none focus:border-amber-500"
                    />
                    <button
                      type="button"
                      disabled={!newModBaseLabel.trim()}
                      onClick={() => {
                        if (newModBaseLabel.trim()) {
                          setNewQuickModifiers(prev => [
                            ...prev,
                            {
                              id: `mod-custom-${Date.now()}`,
                              label: newModBaseLabel.trim(),
                              priceDelta: 0
                            }
                          ]);
                          setNewModBaseLabel('');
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
                          value={newSelectedToppingId}
                          onChange={setNewSelectedToppingId}
                          placeholder="Buscar topping por nombre o porción..."
                          searchPlaceholder="Escribe: leche deslactosada, chantilly, fudge..."
                          isLight={isLight}
                        />
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          const tm = toppingsMaster.find(t => t.id === newSelectedToppingId) || toppingsMaster[0];
                          if (tm) {
                            const isExclude = tm.actionType === 'exclude';
                            const displayLabel = isExclude
                              ? tm.name.toLowerCase().startsWith('sin ')
                                ? tm.name
                                : `Sin ${tm.name}`
                              : `+ ${tm.name}`;
                            const alreadyAdded = newQuickModifiers.some(
                              m => m.toppingMasterId === tm.id || m.label.toLowerCase() === displayLabel.toLowerCase()
                            );
                            if (!alreadyAdded) {
                              setNewQuickModifiers(prev => [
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
                    Modificadores Asignados ({newQuickModifiers.length}):
                  </span>
                  {newQuickModifiers.length === 0 ? (
                    <p className="text-[11px] text-slate-500 italic py-1">
                      No hay modificadores ni toppings asignados a esta receta.
                    </p>
                  ) : (
                    newQuickModifiers.map((mod, idx) => {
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
                              onClick={() => setNewQuickModifiers(prev => prev.filter((_, i) => i !== idx))}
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
                options={newServingOptions}
                setOptions={setNewServingOptions}
                bomList={newBomItems}
                slotsList={newFlavorSlots}
                basePrice={parseFloat(newProductPrice) || 0}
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
              {newProductType === 'final' && newRecipeActiveTab === 'bom' && (
                <button
                  type="button"
                  onClick={() => setNewRecipeActiveTab('options')}
                  className="px-4 py-3 bg-cyan-600/30 hover:bg-cyan-600/40 text-cyan-300 border border-cyan-500/40 font-bold rounded-xl text-xs flex items-center gap-1.5 transition-all active:scale-95"
                >
                  <span>Siguiente: Configurar Opciones POS</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              )}

              {newProductType === 'final' && newRecipeActiveTab === 'options' && (
                <button
                  type="button"
                  onClick={() => setNewRecipeActiveTab('bom')}
                  className="px-4 py-3 bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold rounded-xl text-xs flex items-center gap-1.5 transition-all"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Volver a Insumos BOM</span>
                </button>
              )}

              <button
                type="submit"
                disabled={!newProductName.trim() || (newBomItems.length === 0 && newFlavorSlots.length === 0)}
                className="px-6 py-3 bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-slate-950 font-black rounded-xl text-xs shadow-lg shadow-amber-500/25 active:scale-95 transition-all flex items-center gap-1.5"
              >
                <span>Guardar & Publicar Receta</span>
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
