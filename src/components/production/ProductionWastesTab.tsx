import React from 'react';
import { Clock, Search, Trash2 } from 'lucide-react';
import type { Ingredient, WasteRecord } from '../../types';

export type WasteReasonType = 'vencimiento' | 'deterioro_frio' | 'error_preparacion' | 'merma_corte';
export type WasteTimeRangeType = 'today' | '7days' | 'month' | 'all';

export interface ProductionWastesTabProps {
  isLight: boolean;
  wasteSearchInput: string;
  setWasteSearchInput: React.Dispatch<React.SetStateAction<string>>;
  filteredWasteIngSuggestions: Ingredient[];
  wasteIngId: string;
  setWasteIngId: React.Dispatch<React.SetStateAction<string>>;
  wasteQty: string;
  setWasteQty: React.Dispatch<React.SetStateAction<string>>;
  wasteReason: WasteReasonType;
  setWasteReason: React.Dispatch<React.SetStateAction<WasteReasonType>>;
  onRecordDirectWaste: (e: React.FormEvent) => void;
  wasteTimeRange: WasteTimeRangeType;
  setWasteTimeRange: React.Dispatch<React.SetStateAction<WasteTimeRangeType>>;
  filteredWastes: WasteRecord[];
  totalWasteLossSol: number;
}

export const ProductionWastesTab: React.FC<ProductionWastesTabProps> = ({
  isLight,
  wasteSearchInput,
  setWasteSearchInput,
  filteredWasteIngSuggestions,
  wasteIngId,
  setWasteIngId,
  wasteQty,
  setWasteQty,
  wasteReason,
  setWasteReason,
  onRecordDirectWaste,
  wasteTimeRange,
  setWasteTimeRange,
  filteredWastes,
  totalWasteLossSol
}) => {
  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
      <div
        className={`lg:col-span-5 p-5 rounded-3xl border shadow-sm ${
          isLight ? 'bg-white border-slate-200' : 'bg-slate-900/80 border-slate-800'
        }`}
      >
        <h3 className="text-sm font-black flex items-center gap-2 text-rose-500 mb-3">
          <Trash2 className="w-4 h-4" />
          <span>Registrar Merma Puntual</span>
        </h3>

        <form onSubmit={onRecordDirectWaste} className="space-y-3">
          <div>
            <label className="text-[10px] font-bold text-slate-400 uppercase block mb-1">Buscar Insumo</label>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="text"
                value={wasteSearchInput}
                onChange={e => setWasteSearchInput(e.target.value)}
                placeholder="Filtrar insumo..."
                className={`w-full pl-8 pr-3 py-1.5 rounded-xl text-xs border ${
                  isLight ? 'bg-slate-50 border-slate-300' : 'bg-slate-950 border-slate-800'
                }`}
              />
            </div>
            <div className="grid grid-cols-2 gap-1.5 mt-2 max-h-36 overflow-y-auto">
              {filteredWasteIngSuggestions.map(ing => (
                <button
                  key={ing.id}
                  type="button"
                  onClick={() => setWasteIngId(ing.id)}
                  className={`p-2 rounded-xl text-left border text-xs transition-all ${
                    wasteIngId === ing.id
                      ? 'border-rose-500 bg-rose-500/15 text-rose-600 dark:text-rose-400 font-black'
                      : isLight
                      ? 'border-slate-200 bg-slate-50 text-slate-800 hover:bg-slate-100 hover:border-slate-300'
                      : 'border-slate-800 bg-slate-950/60 text-slate-400 hover:border-slate-700'
                  }`}
                >
                  <div className="truncate font-bold">{ing.name}</div>
                  <div className="text-[10px] font-mono text-slate-500">
                    Stock: {ing.stock} {ing.unit}
                  </div>
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-[10px] font-bold text-slate-400 uppercase block mb-1">Cantidad a Mermar</label>
              <input
                type="number"
                step="0.01"
                min="0.01"
                value={wasteQty}
                onChange={e => setWasteQty(e.target.value)}
                placeholder="0.00"
                required
                className={`w-full p-2 rounded-xl text-xs border font-mono font-black ${
                  isLight ? 'bg-slate-50 border-slate-300 text-slate-900' : 'bg-slate-950 border-slate-800 text-white'
                }`}
              />
            </div>

            <div>
              <label className="text-[10px] font-bold text-slate-400 uppercase block mb-1">Motivo</label>
              <select
                value={wasteReason}
                onChange={e => setWasteReason(e.target.value as WasteReasonType)}
                className={`w-full p-2 rounded-xl text-xs border font-bold ${
                  isLight ? 'bg-slate-50 border-slate-300 text-slate-900' : 'bg-slate-950 border-slate-800 text-white'
                }`}
              >
                <option value="deterioro_frio">Deterioro en Frío</option>
                <option value="vencimiento">Vencimiento Fecha</option>
                <option value="error_preparacion">Error en Barra/Cocina</option>
                <option value="merma_corte">Merma Excesiva en Corte</option>
              </select>
            </div>
          </div>

          <button
            type="submit"
            className="w-full py-2.5 bg-rose-600 hover:bg-rose-500 text-white font-black text-xs rounded-xl shadow-lg shadow-rose-600/30 transition-all"
          >
            Registrar y Descontar Merma de Inventario
          </button>
        </form>
      </div>

      <div
        className={`lg:col-span-7 p-5 rounded-3xl border shadow-sm ${
          isLight ? 'bg-white border-slate-200' : 'bg-slate-900/80 border-slate-800'
        }`}
      >
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-sm font-black flex items-center gap-2 text-slate-900 dark:text-white">
            <Clock className="w-4 h-4 text-slate-400" />
            <span>Historial de Mermas Directas</span>
          </h3>
          <div className="text-xs font-mono font-black text-rose-500">
            Total Pérdida: S/ {totalWasteLossSol.toFixed(2)}
          </div>
        </div>

        <div className="flex items-center gap-1.5 mb-3">
          {(['today', '7days', 'month', 'all'] as const).map(rng => (
            <button
              key={rng}
              type="button"
              onClick={() => setWasteTimeRange(rng)}
              className={`px-2.5 py-1 rounded-lg text-xs font-bold capitalize transition-all ${
                wasteTimeRange === rng
                  ? 'bg-rose-600 text-white'
                  : 'bg-slate-800 text-slate-400 hover:text-white'
              }`}
            >
              {rng === 'today' ? 'Hoy' : rng === '7days' ? '7 Días' : rng === 'month' ? 'Mes' : 'Todos'}
            </button>
          ))}
        </div>

        <div className="overflow-x-auto max-h-80">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className={`border-b ${isLight ? 'border-slate-200 text-slate-500' : 'border-slate-800 text-slate-400'}`}>
                <th className="pb-2 font-bold">FECHA</th>
                <th className="pb-2 font-bold">INSUMO</th>
                <th className="pb-2 font-bold">MOTIVO</th>
                <th className="pb-2 text-center font-bold">CANTIDAD</th>
                <th className="pb-2 text-right font-bold">COSTO S/</th>
              </tr>
            </thead>
            <tbody className={`divide-y ${isLight ? 'divide-slate-200' : 'divide-slate-800/40'}`}>
              {filteredWastes.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-slate-500">
                    No hay registros de merma en el rango seleccionado.
                  </td>
                </tr>
              ) : (
                filteredWastes.map(w => (
                  <tr key={w.id}>
                    <td className={`py-2 font-mono text-[11px] whitespace-nowrap ${isLight ? 'text-slate-600' : 'text-slate-400'}`}>
                      {new Date(w.date).toLocaleDateString()}
                    </td>
                    <td className={`py-2 font-bold ${isLight ? 'text-slate-900' : 'text-slate-200'}`}>
                      {w.ingredientName}
                    </td>
                    <td className={`py-2 text-[11px] capitalize ${isLight ? 'text-slate-600' : 'text-slate-400'}`}>
                      {w.reason.replace('_', ' ')}
                    </td>
                    <td className={`py-2 text-center font-mono font-bold ${isLight ? 'text-rose-700' : 'text-rose-400'}`}>
                      {w.quantity} {w.unit}
                    </td>
                    <td className={`py-2 text-right font-mono font-black ${isLight ? 'text-rose-700' : 'text-rose-400'}`}>
                      S/ {w.costLost.toFixed(2)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
