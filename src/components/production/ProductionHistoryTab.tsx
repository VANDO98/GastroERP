import React from 'react';
import { Eye, Plus, Search } from 'lucide-react';
import type { ProductionOrder } from '../../types';

export interface ProductionHistoryTabProps {
  isLight: boolean;
  historySearch: string;
  setHistorySearch: React.Dispatch<React.SetStateAction<string>>;
  filteredProductionOrders: ProductionOrder[];
  onNewOrder: () => void;
  onViewOrderDetail: (op: ProductionOrder) => void;
}

export const ProductionHistoryTab: React.FC<ProductionHistoryTabProps> = ({
  isLight,
  historySearch,
  setHistorySearch,
  filteredProductionOrders,
  onNewOrder,
  onViewOrderDetail
}) => {
  return (
    <div className="space-y-4">
      <div
        className={`p-4 rounded-3xl border flex items-center justify-between gap-3 ${
          isLight ? 'bg-white border-slate-200' : 'bg-slate-900/80 border-slate-800'
        }`}
      >
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
          <input
            type="text"
            value={historySearch}
            onChange={e => setHistorySearch(e.target.value)}
            placeholder="Buscar por código OP, responsable o receta..."
            className={`w-full pl-9 pr-3 py-2 rounded-xl text-xs border font-semibold ${
              isLight ? 'bg-slate-50 border-slate-300 text-slate-900' : 'bg-slate-950 border-slate-800 text-white'
            }`}
          />
        </div>
        <button
          type="button"
          onClick={onNewOrder}
          className="px-4 py-2 bg-orange-600 hover:bg-orange-500 text-white text-xs font-black rounded-xl shadow-md flex items-center gap-1.5 active:scale-95 transition-all"
        >
          <Plus className="w-4 h-4 stroke-[3]" />
          <span>Nueva Orden de Producción</span>
        </button>
      </div>

      <div
        className={`rounded-3xl border overflow-hidden shadow-sm ${
          isLight ? 'bg-white border-slate-200' : 'bg-slate-900/90 border-slate-800'
        }`}
      >
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr
                className={`border-b ${
                  isLight ? 'bg-slate-50 border-slate-200 text-slate-600' : 'bg-slate-950/60 border-slate-800 text-slate-400'
                }`}
              >
                <th className="py-3 px-4 font-mono"># ORDEN</th>
                <th className="py-3 px-3 font-bold">FECHA</th>
                <th className="py-3 px-4 font-bold">RECETAS PRODUCIDAS</th>
                <th className="py-3 px-3 font-bold">ALMACÉN</th>
                <th className="py-3 px-3 font-bold">RESPONSABLE</th>
                <th className="py-3 px-3 text-right font-bold">TOTAL INSUMOS</th>
                <th className="py-3 px-3 text-center font-bold">ESTADO</th>
                <th className="py-3 px-4 text-right">ACCIONES</th>
              </tr>
            </thead>
            <tbody className={`divide-y ${isLight ? 'divide-slate-200' : 'divide-slate-800/40'}`}>
              {filteredProductionOrders.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-slate-500">
                    No se encontraron órdenes de producción registradas.
                  </td>
                </tr>
              ) : (
                filteredProductionOrders.map(op => (
                  <tr key={op.id} className={isLight ? 'hover:bg-slate-50' : 'hover:bg-slate-800/20'}>
                    <td
                      className={`py-3 px-4 font-mono font-black whitespace-nowrap ${
                        isLight ? 'text-orange-700' : 'text-orange-400'
                      }`}
                    >
                      {op.orderNumber}
                    </td>
                    <td className={`py-3 px-3 whitespace-nowrap ${isLight ? 'text-slate-600' : 'text-slate-400'}`}>
                      {op.preparedAt}
                    </td>
                    <td className="py-3 px-4">
                      <div className="space-y-0.5">
                        {op.items.map((it, idx) => (
                          <div
                            key={idx}
                            className={`font-bold flex items-center gap-1.5 ${
                              isLight ? 'text-slate-900' : 'text-white'
                            }`}
                          >
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                            <span>
                              {it.resultQuantity} {it.unit} {it.recipeName}
                            </span>
                          </div>
                        ))}
                      </div>
                    </td>
                    <td className={`py-3 px-3 whitespace-nowrap ${isLight ? 'text-slate-600' : 'text-slate-400'}`}>
                      {op.warehouseName}
                    </td>
                    <td
                      className={`py-3 px-3 font-semibold whitespace-nowrap ${
                        isLight ? 'text-slate-800' : 'text-slate-300'
                      }`}
                    >
                      {op.responsibleName}
                    </td>
                    <td
                      className={`py-3 px-3 text-right font-mono font-black whitespace-nowrap ${
                        isLight ? 'text-emerald-700' : 'text-emerald-400'
                      }`}
                    >
                      S/ {op.totalActualCost.toFixed(2)}
                    </td>
                    <td className="py-3 px-3 text-center whitespace-nowrap">
                      <span
                        className={`px-2.5 py-1 rounded-full text-[10px] font-black border ${
                          isLight
                            ? 'bg-emerald-100 text-emerald-900 border-emerald-300'
                            : 'bg-emerald-500/20 text-emerald-400 border-emerald-500/30'
                        }`}
                      >
                        Completada
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => onViewOrderDetail(op)}
                        className={`p-1.5 rounded-lg border transition-all ${
                          isLight
                            ? 'bg-slate-100 border-slate-300 text-slate-700 hover:text-orange-700 hover:bg-slate-200'
                            : 'bg-slate-800 border-slate-700 text-slate-300 hover:text-orange-400 hover:bg-slate-700'
                        }`}
                        title="Ver detalle de explosión e insumos"
                      >
                        <Eye className="w-4 h-4" />
                      </button>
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
