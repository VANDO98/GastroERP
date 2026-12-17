import React from 'react';
import { AlertTriangle } from 'lucide-react';
import type { Ingredient, Product, QuickModifier, ToppingMaster } from '../../types';
import { ColorFigure } from '../ui/ColorFigure';
import { SodaIcon } from '../ui/SodaIcons';
import type { CupSizesData } from '../../lib/colorfigures/figures';
import { buildCupSizeOptions, getEffectiveBomMultiplier, getServingEmoji } from '../../lib/servingHelpers';

export interface FlavorInfoResult {
  ing: Ingredient | undefined;
  id: string;
  name: string;
  fullName: string;
  emoji: string;
  stock: number;
  unit: string;
  cost: number;
  isAvailable: boolean;
}

export interface PosProductCustomizeModalProps {
  product: Product | null;
  isLight: boolean;
  brandHex: string;
  ingredients: Ingredient[];
  toppingsMaster: ToppingMaster[];
  tempSlotSelections: Record<number, string>;
  setTempSlotSelections: React.Dispatch<React.SetStateAction<Record<number, string>>>;
  tempServingSelection: string;
  setTempServingSelection: React.Dispatch<React.SetStateAction<string>>;
  tempModifiers: (QuickModifier & { selectedVariantIngredientId?: string; selectedVariantName?: string })[];
  variantPickingMod: QuickModifier | null;
  setVariantPickingMod: React.Dispatch<React.SetStateAction<QuickModifier | null>>;
  tempItemNote: string;
  setTempItemNote: React.Dispatch<React.SetStateAction<string>>;
  getFlavorInfo: (ingredientId: string, requiredQuantity?: number, requiredUnit?: string) => FlavorInfoResult;
  onToggleModifier: (mod: QuickModifier) => void;
  onSelectModifierVariant: (mod: QuickModifier, variantIngId: string) => void;
  onClose: () => void;
  onConfirmAdd: () => void;
}

export const PosProductCustomizeModal: React.FC<PosProductCustomizeModalProps> = ({
  product,
  isLight,
  brandHex,
  ingredients,
  toppingsMaster,
  tempSlotSelections,
  setTempSlotSelections,
  tempServingSelection,
  setTempServingSelection,
  tempModifiers,
  variantPickingMod,
  setVariantPickingMod,
  tempItemNote,
  setTempItemNote,
  getFlavorInfo,
  onToggleModifier,
  onSelectModifierVariant,
  onClose,
  onConfirmAdd
}) => {
  if (!product) return null;

  return (
    <div className="fixed inset-0 bg-black/75 backdrop-blur-sm z-50 flex items-center justify-center p-3 sm:p-4">
      <div
        className={
          'border rounded-3xl p-5 max-w-lg w-full max-h-[90vh] overflow-y-auto shadow-2xl animate-in fade-in zoom-in-95 flex flex-col justify-between ' +
          (isLight ? 'bg-white border-slate-200 text-slate-800' : 'bg-slate-900 border-slate-800 text-white')
        }
      >
        <div>
          <div className="flex items-start justify-between pb-3 border-b border-slate-200 dark:border-slate-800 mb-4">
            <div>
              <div className="flex items-center gap-2">
                <span className="text-xs font-mono text-orange-500 uppercase font-black">
                  {product.flavorSlots?.length ? '✨ Personalizar Receta / Opciones' : 'Personalizar Receta'}
                </span>
                <span className="text-[10px] font-mono text-slate-400">({product.sku})</span>
              </div>
              <h3 className="text-xl font-black mt-0.5">{product.name}</h3>
              <div className="flex items-center gap-2 mt-1">
                <span className="text-emerald-600 dark:text-emerald-400 font-black text-sm">
                  Precio Base: S/ {product.price.toFixed(2)}
                </span>
                {product.flavorSlots && product.flavorSlots.length > 0 && (
                  <span className="text-[10px] px-2 py-0.5 rounded-full bg-cyan-500/20 text-cyan-500 font-bold">
                    {product.flavorSlots.length}{' '}
                    {product.flavorSlots.length === 1 ? 'opción requerida' : 'opciones requeridas'}
                  </span>
                )}
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="w-8 h-8 rounded-full bg-slate-200 dark:bg-slate-800 text-slate-500 hover:text-slate-800 dark:hover:text-white flex items-center justify-center font-bold"
            >
              ✕
            </button>
          </div>

          {product.flavorSlots && product.flavorSlots.length > 0 && (
            <div className="mb-5 space-y-4 bg-cyan-500/5 p-4 rounded-2xl border border-cyan-500/20">
              <div className="flex items-center justify-between">
                <span className="text-xs font-black uppercase text-cyan-600 dark:text-cyan-400 flex items-center gap-1.5">
                  <span>✨</span>
                  <span>1. Opciones & Variantes a Elección (Obligatorio)</span>
                </span>
                <span className="text-[10px] text-slate-400 font-mono">
                  {product.flavorSlots.length}{' '}
                  {product.flavorSlots.length === 1 ? 'opción requerida' : 'opciones requeridas'}
                </span>
              </div>

              <div className="space-y-3.5">
                {product.flavorSlots.map(slot => {
                  const selectedIngId = tempSlotSelections[slot.slotIndex];
                  const selectedInfo = selectedIngId ? getFlavorInfo(selectedIngId, slot.quantity, slot.unit) : null;

                  let allowedIds: string[] = [];
                  if (slot.allowedIngredientIds && slot.allowedIngredientIds.length > 0) {
                    allowedIds = slot.allowedIngredientIds;
                  } else if (slot.category && slot.category !== 'todas') {
                    allowedIds = ingredients.filter(i => i.category === slot.category).map(i => i.id);
                  } else {
                    allowedIds = ingredients.map(i => i.id);
                  }

                  return (
                    <div key={slot.slotIndex} className="space-y-1.5">
                      <div className="flex items-center justify-between text-xs font-bold">
                        <span className="text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                          <span className="w-4 h-4 rounded-full bg-cyan-500/20 text-cyan-500 text-[10px] flex items-center justify-center font-bold">
                            {slot.slotIndex + 1}
                          </span>
                          <span>{slot.label}:</span>
                          <span className="text-[10px] font-normal text-slate-400 font-mono">
                            ({slot.quantity} {slot.unit})
                          </span>
                        </span>
                        <span className="text-cyan-600 dark:text-cyan-400 font-black flex items-center gap-1">
                          {selectedInfo ? `${selectedInfo.emoji} ${selectedInfo.name} ✓` : 'Toca una opción'}
                        </span>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                        {allowedIds.map(ingId => {
                          const info = getFlavorInfo(ingId, slot.quantity, slot.unit);
                          const isSlotSelected = selectedIngId === ingId;

                          return (
                            <button
                              key={ingId}
                              type="button"
                              disabled={!info.isAvailable}
                              onClick={() =>
                                setTempSlotSelections(prev => ({
                                  ...prev,
                                  [slot.slotIndex]: ingId
                                }))
                              }
                              className={`p-2 rounded-xl border text-center transition-all flex flex-col items-center justify-center gap-0.5 ${
                                !info.isAvailable
                                  ? 'opacity-40 cursor-not-allowed bg-slate-100 dark:bg-slate-900 border-slate-300 dark:border-slate-800'
                                  : isSlotSelected
                                  ? 'bg-cyan-500 text-slate-950 font-black border-cyan-400 shadow-md ring-2 ring-cyan-400'
                                  : isLight
                                  ? 'bg-white hover:bg-cyan-50 border-slate-300 text-slate-800'
                                  : 'bg-slate-800/90 hover:bg-slate-700 border-slate-700 text-slate-200'
                              }`}
                            >
                              <span className="text-base leading-none">{info.emoji}</span>
                              <span className="text-[11px] font-bold truncate max-w-full">{info.name}</span>
                              <span
                                className={`text-[9px] font-mono ${
                                  isSlotSelected ? 'text-slate-900 font-semibold' : 'text-slate-400'
                                }`}
                              >
                                {info.isAvailable
                                  ? `Stock: ${info.stock.toFixed(info.unit === 'und' ? 0 : 1)} ${info.unit}`
                                  : 'Agotado'}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {product.servingOptions &&
            product.servingOptions.length > 0 &&
            (() => {
              const srvOpts = product.servingOptions;
              const cupOpts = buildCupSizeOptions(srvOpts);

              return (
                <div className="mb-5 space-y-2">
                  <span className="text-xs font-black uppercase text-slate-600 dark:text-slate-400 flex items-center gap-1.5">
                    <SodaIcon name="cup" size={16} />
                    <span>Presentación / Opciones de Servido</span>
                  </span>

                  {cupOpts.length >= 2 && (
                    <ColorFigure
                      figureId="cupSizes"
                      raw={true}
                      hand={true}
                      brandHex={brandHex}
                      fitKey={`cups-${cupOpts.map(c => `${c.kind}-${c.shortLabel}`).join('_')}`}
                      data={{ options: cupOpts } satisfies CupSizesData}
                      weights={cupOpts.map(o => (o.id === tempServingSelection ? 1 : 0))}
                      onClick={e => {
                        const rect = e.currentTarget.getBoundingClientRect();
                        const ratio = (e.clientX - rect.left) / Math.max(1, rect.width);
                        const pickedIdx = Math.max(
                          0,
                          Math.min(cupOpts.length - 1, Math.floor(ratio * cupOpts.length))
                        );
                        setTempServingSelection(cupOpts[pickedIdx].id);
                      }}
                      className="w-full h-28 cf-card-soft p-2 cursor-pointer"
                      ariaLabel="Selector visual de tamaños o presentaciones"
                    />
                  )}

                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {srvOpts.map(srv => {
                      const isSelected = tempServingSelection === srv.id;
                      const icon = getServingEmoji(srv.name, srv.visualKind);
                      const mult = getEffectiveBomMultiplier(srv);

                      return (
                        <button
                          key={srv.id}
                          type="button"
                          onClick={() => setTempServingSelection(srv.id)}
                          className={`p-2.5 rounded-xl border text-xs font-bold transition-all flex items-center justify-center gap-1.5 flex-wrap ${
                            isSelected
                              ? 'bg-orange-600 text-white border-orange-500 shadow-md ring-2 ring-orange-400'
                              : isLight
                              ? 'bg-slate-50 hover:bg-slate-100 border-slate-300 text-slate-700'
                              : 'bg-slate-800 hover:bg-slate-700 border-slate-700 text-slate-300'
                          }`}
                        >
                          <span>{icon}</span>
                          <span>{srv.name}</span>
                          {mult !== 1 && (
                            <span className="text-[10px] px-1.5 py-0.2 rounded bg-black/15 font-mono font-black">
                              ×{mult}
                            </span>
                          )}
                          {srv.priceDelta && srv.priceDelta > 0 ? (
                            <span className="text-[10px] opacity-80 font-mono font-normal">
                              (+S/ {srv.priceDelta.toFixed(2)})
                            </span>
                          ) : null}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })()}

          {product.quickModifiers.length > 0 && (
            <div className="space-y-2 mb-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-black uppercase text-amber-600 dark:text-amber-400 flex items-center gap-1.5">
                  <span>✨</span>
                  <span>3. Toppings & Adicionales (Opcional)</span>
                </span>
                <span className="text-[10px] text-slate-400">Toppings con costo extra</span>
              </div>

              {variantPickingMod && (
                <div className="p-3 bg-amber-500/10 border border-amber-500/40 rounded-2xl mb-3 space-y-2 animate-in fade-in">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-amber-500 flex items-center gap-1">
                      <span>✨</span>
                      <span>¿Qué variedad / opción deseas para "{variantPickingMod.label}"?</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => setVariantPickingMod(null)}
                      className="text-[10px] text-slate-400 hover:text-white"
                    >
                      Cancelar
                    </button>
                  </div>

                  <div className="grid grid-cols-3 gap-1.5 max-h-48 overflow-y-auto no-scrollbar">
                    {(variantPickingMod.allowedIngredientIds && variantPickingMod.allowedIngredientIds.length > 0
                      ? variantPickingMod.allowedIngredientIds
                      : ingredients.filter(i => i.category === 'helados').map(i => i.id)
                    ).map(ingId => {
                      const info = getFlavorInfo(ingId);
                      return (
                        <button
                          key={ingId}
                          type="button"
                          disabled={!info.isAvailable}
                          onClick={() => onSelectModifierVariant(variantPickingMod, ingId)}
                          className={`p-2 rounded-xl border text-center transition-all flex flex-col items-center justify-center gap-0.5 ${
                            !info.isAvailable
                              ? isLight
                                ? 'opacity-40 cursor-not-allowed bg-slate-100 border-slate-300 text-slate-400'
                                : 'opacity-40 cursor-not-allowed bg-slate-800 border-slate-700'
                              : isLight
                              ? 'bg-white hover:bg-amber-500 hover:text-white border-amber-300 text-slate-800'
                              : 'bg-slate-900 hover:bg-amber-500 hover:text-slate-950 border-amber-500/30 text-slate-200'
                          }`}
                        >
                          <span className="text-base">{info.emoji}</span>
                          <span className="text-[11px] font-bold truncate max-w-full">{info.name}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {product.quickModifiers.map(mod => {
                  const isSelected = tempModifiers.some(m => m.id === mod.id);
                  const selectedVariant = tempModifiers.find(m => m.id === mod.id);

                  const masterTop = mod.toppingMasterId
                    ? toppingsMaster.find(t => t.id === mod.toppingMasterId)
                    : toppingsMaster.find(t => t.name.toLowerCase() === mod.label.toLowerCase());

                  const isExclude = mod.actionType === 'exclude' || masterTop?.actionType === 'exclude';
                  const hasVariants = !isExclude && Boolean(mod.hasVariants || masterTop?.hasVariants);
                  const targetIngId =
                    selectedVariant?.selectedVariantIngredientId || mod.ingredientId || masterTop?.ingredientId;
                  const linkedIng = targetIngId ? ingredients.find(i => i.id === targetIngId) : null;
                  const isLowStock =
                    !isExclude &&
                    linkedIng &&
                    (linkedIng.stock <= 0 || linkedIng.stock < (masterTop?.portionQuantity || 0.001));

                  return (
                    <button
                      key={mod.id}
                      type="button"
                      onClick={() => onToggleModifier(mod)}
                      className={
                        'p-3 rounded-xl border text-left flex items-center justify-between transition-all ' +
                        (isSelected
                          ? isExclude
                            ? 'bg-rose-500/15 border-rose-500 text-rose-700 dark:text-rose-200 shadow-md ring-1 ring-rose-500'
                            : 'bg-orange-500/20 border-orange-500 text-orange-600 dark:text-orange-200 shadow-md ring-1 ring-orange-500'
                          : isLight
                          ? 'bg-slate-50 border-slate-300 text-slate-700 hover:border-slate-400'
                          : 'bg-slate-800/80 border-slate-700 text-slate-300 hover:border-slate-500')
                      }
                    >
                      <div className="flex-1 pr-2">
                        <div className="text-xs font-bold flex items-center gap-1">
                          <span>{isExclude ? `🚫 ${mod.label}` : selectedVariant?.label || mod.label}</span>
                          {hasVariants && !selectedVariant && (
                            <span className="text-[9px] bg-cyan-500/20 text-cyan-400 border border-cyan-500/30 px-1 rounded font-mono">
                              🍨 [Elige sabor]
                            </span>
                          )}
                        </div>
                        <div
                          className={`text-[11px] font-mono font-semibold ${
                            isExclude ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-600'
                          }`}
                        >
                          {isExclude
                            ? 'Exclusión (No descuenta stock)'
                            : mod.priceDelta > 0
                            ? `+S/ ${mod.priceDelta.toFixed(2)}`
                            : 'Sin recargo'}
                        </div>
                        {isLowStock && (
                          <div className="mt-1 inline-flex items-center gap-1 text-[9px] font-bold text-amber-600 dark:text-amber-400 bg-amber-500/10 px-1.5 py-0.5 rounded border border-amber-500/20">
                            <AlertTriangle className="w-2.5 h-2.5 text-amber-500 shrink-0" />
                            <span>
                              Kárdex: {linkedIng?.stock.toFixed(2)} {linkedIng?.unit}
                            </span>
                          </div>
                        )}
                      </div>
                      <div
                        className={
                          'w-5 h-5 rounded-md border flex items-center justify-center text-xs font-bold shrink-0 ' +
                          (isSelected
                            ? isExclude
                              ? 'bg-rose-500 border-rose-500 text-white'
                              : 'bg-orange-500 border-orange-500 text-white'
                            : 'border-slate-400')
                        }
                      >
                        {isSelected ? '✓' : ''}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="mb-3">
            <label className="text-[10px] font-black uppercase text-slate-500 block mb-1">
              📝 Nota rápida para barra / cocina (opcional)
            </label>
            <input
              type="text"
              value={tempItemNote}
              onChange={e => setTempItemNote(e.target.value)}
              placeholder="Ej. Poco hielo, bien dorado, servir primero..."
              maxLength={90}
              className={`w-full px-3 py-2 rounded-xl border text-xs font-semibold ${
                isLight
                  ? 'bg-slate-50 border-slate-300 text-slate-900'
                  : 'bg-slate-950 border-slate-700 text-white'
              }`}
            />
          </div>
        </div>

        <div className="pt-4 border-t border-slate-200 dark:border-slate-800 mt-2">
          <div className="flex items-center justify-between mb-3 px-1">
            <span className="text-xs font-bold text-slate-400">Total a Pagar Ítem:</span>
            <span className="text-xl font-mono font-black text-emerald-600 dark:text-emerald-400">
              S/{' '}
              {(
                product.price +
                tempModifiers.reduce((acc, m) => acc + m.priceDelta, 0) +
                (product.servingOptions?.find(s => s.id === tempServingSelection)?.priceDelta || 0)
              ).toFixed(2)}
            </span>
          </div>

          <div className="flex gap-2">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 py-3 rounded-2xl bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-bold text-xs"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={onConfirmAdd}
              className="flex-1 py-3 rounded-2xl bg-orange-600 hover:bg-orange-500 text-white font-black text-xs shadow-lg shadow-orange-600/30 active:scale-95 transition-all"
            >
              Añadir al Ticket
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
