import React from 'react';
import { Link2 } from 'lucide-react';
import type { TableConfig, TableOrder } from '../../types';

export interface PosMergeTablesModalProps {
  isOpen: boolean;
  isLight: boolean;
  tables: TableOrder[];
  tablesConfig: TableConfig[];
  mergePrimaryId: string;
  setMergePrimaryId: React.Dispatch<React.SetStateAction<string>>;
  mergeSecondaryIds: string[];
  setMergeSecondaryIds: React.Dispatch<React.SetStateAction<string[]>>;
  onClose: () => void;
  onConfirmMerge: (primaryTableId: string, secondaryTableIds: string[]) => void;
}

export const PosMergeTablesModal: React.FC<PosMergeTablesModalProps> = ({
  isOpen,
  isLight,
  tables,
  tablesConfig,
  mergePrimaryId,
  setMergePrimaryId,
  mergeSecondaryIds,
  setMergeSecondaryIds,
  onClose,
  onConfirmMerge
}) => {
  if (!isOpen) return null;

  const physicalUnmerged = tables.filter(t => !t.tableId.startsWith('llevar') && !t.mergedParentId);
  const primaryObj = physicalUnmerged.find(t => t.tableId === mergePrimaryId) || physicalUnmerged[0];
  const secondaryCandidates = physicalUnmerged.filter(t => t.tableId !== primaryObj?.tableId);

  const getBaseName = (tid: string) => tablesConfig.find(tc => tc.id === tid)?.numberName || tid;
  const previewIds = primaryObj
    ? [primaryObj.tableId, ...(primaryObj.mergedChildren || []), ...mergeSecondaryIds].filter(
        (id, idx, arr) => arr.indexOf(id) === idx
      )
    : [];
  const previewName = previewIds.map(id => getBaseName(id)).join(' + ');
  const previewCap = previewIds.reduce((sum, tid) => {
    const cfg = tablesConfig.find(tc => tc.id === tid);
    return sum + (cfg?.capacity || 4);
  }, 0);

  return (
    <div className="fixed inset-0 bg-black/70 backdrop-blur-sm z-50 flex items-center justify-center p-4">
      <div
        className={`border rounded-3xl p-5 max-w-md w-full shadow-2xl space-y-4 ${
          isLight ? 'bg-white border-slate-200 text-slate-900' : 'bg-slate-900 border-slate-800 text-white'
        }`}
      >
        <div
          className={`flex items-start justify-between pb-3 border-b ${
            isLight ? 'border-slate-200' : 'border-slate-800'
          }`}
        >
          <div>
            <span className="text-[10px] font-mono uppercase font-bold text-orange-500 tracking-wider">
              Agrupación Temporal en Salón
            </span>
            <h3 className="text-base font-black flex items-center gap-2 mt-0.5">
              <Link2 className="w-4 h-4 text-orange-500" />
              <span>Unir Mesas del Salón</span>
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className={`w-8 h-8 rounded-full flex items-center justify-center font-bold ${
              isLight ? 'bg-slate-100 text-slate-600 hover:bg-slate-200' : 'bg-slate-800 text-slate-400 hover:text-white'
            }`}
          >
            ✕
          </button>
        </div>

        <div className="space-y-3">
          <div>
            <label
              className={`text-[11px] font-black uppercase tracking-wider block mb-1.5 ${
                isLight ? 'text-slate-700' : 'text-slate-300'
              }`}
            >
              1. Mesa Principal (donde queda la cuenta)
            </label>
            <select
              value={primaryObj?.tableId || ''}
              onChange={e => {
                const nextPrimary = e.target.value;
                setMergePrimaryId(nextPrimary);
                setMergeSecondaryIds(prev => prev.filter(id => id !== nextPrimary));
              }}
              className={`w-full px-3 py-2.5 rounded-xl text-xs font-bold border ${
                isLight ? 'bg-slate-50 border-slate-300 text-slate-900' : 'bg-slate-950 border-slate-700 text-white'
              }`}
            >
              {physicalUnmerged.map(tbl => (
                <option key={tbl.tableId} value={tbl.tableId}>
                  {tbl.tableName} (
                  {tbl.items.length > 0 ? `${tbl.items.length} ítems · S/ ${tbl.total.toFixed(2)}` : 'Libre'})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              className={`text-[11px] font-black uppercase tracking-wider block mb-1.5 ${
                isLight ? 'text-slate-700' : 'text-slate-300'
              }`}
            >
              2. Selecciona las mesas a anexar
            </label>
            <div className="grid grid-cols-2 gap-2 max-h-48 overflow-y-auto pr-1">
              {secondaryCandidates.map(tbl => {
                const isSelected = mergeSecondaryIds.includes(tbl.tableId);
                const hasItems = tbl.items.length > 0;
                return (
                  <button
                    key={tbl.tableId}
                    type="button"
                    onClick={() => {
                      setMergeSecondaryIds(prev =>
                        prev.includes(tbl.tableId)
                          ? prev.filter(id => id !== tbl.tableId)
                          : [...prev, tbl.tableId]
                      );
                    }}
                    className={`p-2.5 rounded-2xl border text-left transition-all cursor-pointer ${
                      isSelected
                        ? isLight
                          ? 'bg-orange-100 border-orange-500 text-orange-950 ring-2 ring-orange-400/40'
                          : 'bg-orange-500/20 border-orange-500 text-orange-100 ring-2 ring-orange-500/30'
                        : isLight
                        ? 'bg-slate-50 hover:bg-slate-100 border-slate-200 text-slate-800'
                        : 'bg-slate-950/70 hover:bg-slate-800 border-slate-800 text-slate-200'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-xs font-black truncate">{tbl.tableName}</span>
                      <span
                        className={`w-4 h-4 rounded-md border flex items-center justify-center text-[10px] font-black shrink-0 ${
                          isSelected
                            ? 'bg-orange-500 border-orange-600 text-white'
                            : isLight
                            ? 'bg-white border-slate-300'
                            : 'bg-slate-900 border-slate-700'
                        }`}
                      >
                        {isSelected ? '✓' : ''}
                      </span>
                    </div>
                    <div
                      className={`text-[10px] mt-1 font-mono ${
                        hasItems ? 'text-amber-600 dark:text-amber-400 font-bold' : 'text-slate-400'
                      }`}
                    >
                      {hasItems ? `${tbl.items.length} ítems (se consolidan)` : 'Libre'}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {mergeSecondaryIds.length > 0 && primaryObj && (
            <div
              className={`p-3 rounded-2xl border space-y-1 ${
                isLight ? 'bg-amber-50 border-amber-300 text-amber-950' : 'bg-amber-500/10 border-amber-500/30 text-amber-200'
              }`}
            >
              <div className="text-xs font-black flex items-center justify-between gap-2">
                <span>Resultado: {previewName}</span>
                <span className="font-mono text-[11px] shrink-0">{previewCap} pers.</span>
              </div>
              <p className="text-[11px] opacity-85">
                Al cobrar o liberar la mesa, volverán a separarse automáticamente a su forma original.
              </p>
            </div>
          )}
        </div>

        <div className="flex gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className={`flex-1 py-2.5 rounded-xl font-bold text-xs ${
              isLight ? 'bg-slate-100 hover:bg-slate-200 text-slate-700' : 'bg-slate-800 hover:bg-slate-700 text-slate-300'
            }`}
          >
            Cancelar
          </button>
          <button
            type="button"
            disabled={!primaryObj || mergeSecondaryIds.length === 0}
            onClick={() => {
              if (primaryObj && mergeSecondaryIds.length > 0) {
                onConfirmMerge(primaryObj.tableId, mergeSecondaryIds);
              }
            }}
            className="flex-1 py-2.5 rounded-xl bg-orange-600 hover:bg-orange-500 disabled:opacity-40 disabled:cursor-not-allowed text-white font-black text-xs shadow"
          >
            Confirmar Unión ({mergeSecondaryIds.length + 1})
          </button>
        </div>
      </div>
    </div>
  );
};
