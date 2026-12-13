import React from 'react';
import { Plus } from 'lucide-react';
import type {
  BomItem,
  FlavorSlotConfig,
  Ingredient,
  ServingOptionConfig,
  ServingVisualKind
} from '../../types';
import { getEffectiveBomMultiplier, getServingEmoji } from '../../lib/servingHelpers';
import { calculateBomItemsCost, calculateFlavorSlotsTotalCost } from '../../lib/ingredientHelpers';

export interface ServingOptionsSectionProps {
  options: ServingOptionConfig[];
  setOptions: React.Dispatch<React.SetStateAction<ServingOptionConfig[]>>;
  bomList: BomItem[];
  slotsList: FlavorSlotConfig[];
  basePrice: number;
  ingredients: Ingredient[];
  disposableIngredients: Ingredient[];
}

export const ServingOptionsSection: React.FC<ServingOptionsSectionProps> = ({
  options,
  setOptions,
  bomList,
  slotsList,
  basePrice,
  ingredients,
  disposableIngredients
}) => {
  const edibleItems = bomList.filter(bom => {
    const ing = ingredients.find(i => i.id === bom.ingredientId);
    return !bom.isDisposable && ing?.itemType !== 'descartable';
  });
  const edibleBomCost =
    calculateBomItemsCost(edibleItems, ingredients) +
    calculateFlavorSlotsTotalCost(slotsList, ingredients);

  return (
    <div className="p-4 bg-slate-950/80 rounded-2xl border border-slate-800 space-y-3">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div>
          <span className="text-xs font-bold text-amber-300 flex items-center gap-1.5 uppercase tracking-wider">
            <span>🍽️</span>
            <span>Presentación & Formas de Servido (Opcional)</span>
          </span>
          <span className="text-[10px] text-slate-400 block">
            Configura presentaciones (Vaso, Jarra 1/2 Lt, Jarra 1 Lt, Plato, Para Llevar), su multiplicador de receta (BOM ×) y su dibujo en POS.
          </span>
        </div>
        <button
          type="button"
          onClick={() => {
            const newId = `srv-${Date.now()}`;
            setOptions(prev => [
              ...prev,
              {
                id: newId,
                name: '',
                priceDelta: 0,
                bomMultiplier: 1,
                visualKind: 'auto'
              }
            ]);
          }}
          className="px-3 py-1.5 bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-500/40 rounded-xl text-xs font-bold flex items-center gap-1 transition-all active:scale-95"
        >
          <Plus className="w-3.5 h-3.5 stroke-[3]" />
          <span>+ Añadir Opción</span>
        </button>
      </div>

      {options.length === 0 ? (
        <p className="text-[11px] text-slate-500 italic py-1">
          Sin opciones de presentación. En el POS se cobrará directamente sin preguntar cómo servirlo.
        </p>
      ) : (
        <div className="space-y-2.5">
          {options.map((srv, srvIdx) => {
            const currentDisposables =
              srv.disposables && srv.disposables.length > 0
                ? srv.disposables
                : srv.ingredientId
                ? [{ ingredientId: srv.ingredientId, quantity: 1 }]
                : [];

            const mult = getEffectiveBomMultiplier(srv);
            const dispCost = currentDisposables.reduce((acc, d) => {
              const ing = ingredients.find(i => i.id === d.ingredientId);
              return acc + (ing ? ing.costPerUnit * d.quantity : 0);
            }, 0);
            const estCost = edibleBomCost * mult + dispCost;
            const finalPrice = Math.max(0, basePrice + (srv.priceDelta || 0));
            const fcPct = finalPrice > 0 ? Math.round((estCost / finalPrice) * 100) : 0;

            return (
              <div key={srv.id || srvIdx} className="p-3 bg-slate-900 border border-slate-800 rounded-2xl space-y-2.5 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex-1 min-w-[180px]">
                    <input
                      type="text"
                      required
                      placeholder="Nombre: Ej. Vaso / Jarra 1/2 Lt / Para Llevar"
                      value={srv.name}
                      onChange={e => {
                        const val = e.target.value;
                        setOptions(prev => prev.map((s, i) => (i === srvIdx ? { ...s, name: val } : s)));
                      }}
                      className="w-full bg-slate-950 border border-slate-700 text-white rounded-xl px-3 py-1.5 text-xs font-bold focus:outline-none focus:border-amber-500"
                    />
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0" title="Recargo adicional sobre el precio base">
                    <span className="text-[11px] text-slate-400 font-bold">Recargo S/:</span>
                    <input
                      type="number"
                      step="any"
                      value={srv.priceDelta || 0}
                      onChange={e => {
                        const val = parseFloat(e.target.value) || 0;
                        setOptions(prev => prev.map((s, i) => (i === srvIdx ? { ...s, priceDelta: val } : s)));
                      }}
                      className="w-20 bg-slate-950 border border-slate-700 text-emerald-400 font-mono font-bold rounded-xl px-2 py-1.5 text-xs text-right focus:outline-none"
                    />
                  </div>

                  <div
                    className="flex items-center gap-1.5 shrink-0"
                    title="Multiplica los insumos comestibles de la receta (ej. 1.5 para medio litro, 2.5 para 1 litro). No multiplica descartables."
                  >
                    <span className="text-[11px] text-cyan-300 font-bold">Factor BOM (×):</span>
                    <input
                      type="number"
                      step="0.05"
                      min="0.1"
                      value={srv.bomMultiplier ?? 1}
                      onChange={e => {
                        const raw = parseFloat(e.target.value);
                        const val = Number.isFinite(raw) && raw > 0 ? raw : 1;
                        setOptions(prev => prev.map((s, i) => (i === srvIdx ? { ...s, bomMultiplier: val } : s)));
                      }}
                      className="w-16 bg-slate-950 border border-cyan-500/40 text-cyan-300 font-mono font-bold rounded-xl px-2 py-1.5 text-xs text-center focus:outline-none"
                    />
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0" title="Figura visual que se mostrará en el POS">
                    <span className="text-[11px] text-slate-400 font-bold">Dibujo:</span>
                    <select
                      value={srv.visualKind || 'auto'}
                      onChange={e => {
                        const val = e.target.value as ServingVisualKind;
                        setOptions(prev => prev.map((s, i) => (i === srvIdx ? { ...s, visualKind: val } : s)));
                      }}
                      className="bg-slate-950 border border-slate-700 text-slate-200 rounded-xl px-2 py-1.5 text-xs font-bold focus:outline-none"
                    >
                      <option value="auto">Auto</option>
                      <option value="vaso">🥤 Vaso</option>
                      <option value="jarra">🫗 Jarra</option>
                      <option value="plato">🍽️ Plato</option>
                      <option value="llevar">🛍️ Llevar</option>
                    </select>
                  </div>

                  <button
                    type="button"
                    onClick={() => setOptions(prev => prev.filter((_, i) => i !== srvIdx))}
                    className="p-1.5 text-rose-400 hover:text-rose-300 hover:bg-rose-500/10 rounded-xl font-bold shrink-0"
                    title="Eliminar presentación"
                  >
                    ✕
                  </button>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl bg-slate-950/60 border border-slate-800/70 text-[11px]">
                  <span className="text-slate-300 font-semibold">
                    {getServingEmoji(srv.name, srv.visualKind)} Escala insumos comestibles:{' '}
                    <b className="text-cyan-300 font-mono">×{mult}</b> (descartables quedan 1×)
                  </span>
                  <span className="font-mono font-bold text-emerald-400">
                    Costo est.: S/ {estCost.toFixed(2)} · FC: {fcPct}%
                  </span>
                </div>

                <div className="p-2.5 bg-slate-950/70 border border-slate-800/80 rounded-xl space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold text-cyan-300 flex items-center gap-1">
                      <span>📦</span>
                      <span>Descartables a descontar en esta presentación ({currentDisposables.length}):</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        const defaultId = disposableIngredients[0]?.id || '';
                        const next = [...currentDisposables, { ingredientId: defaultId, quantity: 1 }];
                        setOptions(prev =>
                          prev.map((s, i) =>
                            i === srvIdx ? { ...s, disposables: next, ingredientId: undefined } : s
                          )
                        );
                      }}
                      className="px-2 py-0.5 bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-300 border border-cyan-500/30 rounded-lg text-[10px] font-bold flex items-center gap-1 transition-all"
                    >
                      <Plus className="w-3 h-3 stroke-[3]" />
                      <span>+ Agregar Descartable</span>
                    </button>
                  </div>

                  {currentDisposables.length === 0 ? (
                    <p className="text-[10px] text-slate-500 italic">
                      🍽️ Vajilla reutilizable (no descuenta descartables del almacén).
                    </p>
                  ) : (
                    <div className="space-y-1.5">
                      {currentDisposables.map((disp, dIdx) => (
                        <div key={dIdx} className="flex items-center gap-2 text-xs">
                          <select
                            value={disp.ingredientId}
                            onChange={e => {
                              const newId = e.target.value;
                              const next = currentDisposables.map((d, idx) =>
                                idx === dIdx ? { ...d, ingredientId: newId } : d
                              );
                              setOptions(prev =>
                                prev.map((s, i) =>
                                  i === srvIdx ? { ...s, disposables: next, ingredientId: undefined } : s
                                )
                              );
                            }}
                            className="flex-1 min-w-0 bg-slate-900 border border-slate-700 text-slate-200 rounded-lg px-2 py-1 text-xs focus:outline-none"
                          >
                            {disposableIngredients.map(ing => (
                              <option key={ing.id} value={ing.id}>
                                {ing.name} (Stock: {ing.stock.toFixed(0)} {ing.unit})
                              </option>
                            ))}
                          </select>

                          <div className="flex items-center gap-1 shrink-0">
                            <input
                              type="number"
                              step="1"
                              min="1"
                              value={disp.quantity}
                              onChange={e => {
                                const qty = parseFloat(e.target.value) || 1;
                                const next = currentDisposables.map((d, idx) =>
                                  idx === dIdx ? { ...d, quantity: qty } : d
                                );
                                setOptions(prev =>
                                  prev.map((s, i) =>
                                    i === srvIdx ? { ...s, disposables: next, ingredientId: undefined } : s
                                  )
                                );
                              }}
                              className="w-14 bg-slate-900 border border-slate-700 text-white font-mono font-bold rounded-lg px-2 py-1 text-xs text-center focus:outline-none"
                            />
                            <span className="text-[10px] text-slate-400 font-mono">und</span>
                          </div>

                          <button
                            type="button"
                            onClick={() => {
                              const next = currentDisposables.filter((_, idx) => idx !== dIdx);
                              setOptions(prev =>
                                prev.map((s, i) =>
                                  i === srvIdx ? { ...s, disposables: next, ingredientId: undefined } : s
                                )
                              );
                            }}
                            className="p-1 text-rose-400 hover:text-rose-300 hover:bg-rose-500/10 rounded font-bold shrink-0"
                            title="Quitar descartable"
                          >
                            ✕
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
