import React from 'react';
import {
  Plus,
  Minus,
  Trash2,
  CreditCard,
  Banknote,
  QrCode,
  User,
  Coffee,
  Send,
  Package,
  AlertTriangle,
  X,
  Printer,
  Layers
} from 'lucide-react';
import type { Ingredient, TableOrder } from '../../types';
import { getEffectiveBomMultiplier, getServingEmoji } from '../../lib/servingHelpers';

export interface PosCartSummaryPanelProps {
  isLight: boolean;
  mobileTab: 'menu' | 'comanda';
  activeTable: TableOrder;
  ingredients: Ingredient[];
  localCustomerName: string;
  onCustomerNameChange: (value: string) => void;
  onClearActiveTable: () => void;
  onOpenManualDisposables: () => void;
  onToggleDisposables: () => void;
  onUpdateItemQuantity: (cartItemId: string, delta: number) => void;
  onRemoveItemFromTable: (cartItemId: string) => void;
  onRemoveManualDisposable: (tableId: string, ingredientId: string) => void;
  autoDisposablesCost: number;
  autoDisposablesCharge: number;
  posNotice: string | null;
  onDismissNotice: () => void;
  isCashOpen: boolean;
  canOpenCash: boolean;
  onNavigateToCash?: () => void;
  canSendToKitchen: boolean;
  unsentItemsCount: number;
  onSendToKitchen: () => void;
  onOpenPreBill: () => void;
  canCheckout: boolean;
  onSelectCheckoutMethod: (method: 'yape_plin' | 'efectivo' | 'tarjeta' | 'mixto') => void;
}

export const PosCartSummaryPanel: React.FC<PosCartSummaryPanelProps> = ({
  isLight,
  mobileTab,
  activeTable,
  ingredients,
  localCustomerName,
  onCustomerNameChange,
  onClearActiveTable,
  onOpenManualDisposables,
  onToggleDisposables,
  onUpdateItemQuantity,
  onRemoveItemFromTable,
  onRemoveManualDisposable,
  autoDisposablesCost,
  autoDisposablesCharge,
  posNotice,
  onDismissNotice,
  isCashOpen,
  canOpenCash,
  onNavigateToCash,
  canSendToKitchen,
  unsentItemsCount,
  onSendToKitchen,
  onOpenPreBill,
  canCheckout,
  onSelectCheckoutMethod
}) => {
  return (
    <div
      className={`w-full lg:w-96 flex flex-col justify-between border-t lg:border-t-0 lg:border-l shadow-2xl h-full min-h-0 shrink-0 ${
        isLight ? 'bg-white border-slate-300' : 'bg-slate-900 border-slate-800'
      } ${mobileTab === 'menu' ? 'hidden lg:flex' : 'flex'}`}
    >
      <div
        className={
          'p-3 border-b flex items-center justify-between ' +
          (isLight ? 'bg-slate-50 border-slate-300' : 'bg-slate-950/60 border-slate-800')
        }
      >
        <div className="flex items-center gap-2">
          <div className="w-3 h-3 rounded-full bg-orange-500 animate-pulse" />
          <div>
            <h2
              className={
                'font-black text-sm flex items-center gap-2 ' +
                (isLight ? 'text-slate-900' : 'text-white')
              }
            >
              <span>Comanda {activeTable.tableName}</span>
              <span
                className={
                  'text-[10px] font-mono uppercase px-2 py-0.5 rounded-full font-bold ' +
                  (isLight ? 'bg-slate-200 text-slate-800' : 'bg-slate-800 text-slate-300')
                }
              >
                {activeTable.status.replace('_', ' ')}
              </span>
            </h2>
            <span className="text-[10px] text-slate-500 font-semibold">
              {activeTable.items.length} {activeTable.items.length === 1 ? 'producto' : 'productos'}
            </span>
          </div>
        </div>
        {activeTable.items.length > 0 && (
          <button
            type="button"
            onClick={onClearActiveTable}
            className="text-xs text-rose-500 hover:text-rose-600 p-1 flex items-center gap-1 font-bold"
          >
            <Trash2 className="w-3.5 h-3.5" /> Vaciar
          </button>
        )}
      </div>

      <div
        className={
          'px-3 py-2 border-b flex items-center justify-between ' +
          (isLight ? 'bg-slate-50/70 border-slate-300' : 'bg-slate-950/40 border-slate-800')
        }
      >
        <div className="flex items-center gap-2">
          <Package className="w-4 h-4 text-purple-500" />
          <div>
            <span className={'text-xs font-bold ' + (isLight ? 'text-slate-900' : 'text-white')}>
              Descartables Pedido
            </span>
            <p className="text-[10px] text-slate-500">Vasos y cajas de receta</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onOpenManualDisposables}
            className="px-2 py-1 rounded-lg bg-purple-600/20 hover:bg-purple-600/40 text-purple-700 dark:text-purple-300 text-[11px] font-bold border border-purple-500/30"
          >
            + Táper/Bolsa
          </button>
          <button
            type="button"
            onClick={onToggleDisposables}
            aria-label="Activar o desactivar descartables del pedido"
            className={
              'w-11 h-6 rounded-full p-1 transition-all flex items-center ' +
              (activeTable.enableDisposables
                ? 'bg-purple-600 justify-end'
                : 'bg-slate-400 dark:bg-slate-700 justify-start')
            }
          >
            <div className="w-4 h-4 rounded-full bg-white shadow-md" />
          </button>
        </div>
      </div>

      <div
        className={
          'px-3 py-2 border-b flex items-center gap-2 ' +
          (isLight ? 'bg-white border-slate-300' : 'bg-slate-950/20 border-slate-800/60')
        }
      >
        <User className="w-4 h-4 text-slate-400" />
        <input
          type="text"
          placeholder="Cliente / Nota de mesa..."
          value={localCustomerName}
          onChange={e => onCustomerNameChange(e.target.value)}
          className={
            'w-full bg-transparent text-xs placeholder-slate-400 focus:outline-none font-semibold ' +
            (isLight ? 'text-slate-900' : 'text-white')
          }
        />
      </div>

      <div
        className={
          'flex-1 overflow-y-auto p-2 space-y-1.5 divide-y ' +
          (isLight ? 'divide-slate-200' : 'divide-slate-800/40')
        }
      >
        {activeTable.items.length === 0 && (activeTable.manualDisposables || []).length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center p-6 text-center">
            <Coffee className="w-10 h-10 text-slate-400 mb-2" />
            <p className={'text-sm font-bold ' + (isLight ? 'text-slate-700' : 'text-slate-400')}>
              Mesa libre
            </p>
            <p className="text-xs text-slate-500 mt-1">Toca productos del menú para tomar pedido.</p>
          </div>
        ) : (
          <>
            {activeTable.items.map(item => {
              const missingIngBom = item.recipeBom?.find(b => {
                const ing = ingredients.find(i => i.id === b.ingredientId);
                return ing && (ing.stock < b.quantity * item.quantity || ing.stock <= 0);
              });
              const missingIng = missingIngBom
                ? ingredients.find(i => i.id === missingIngBom.ingredientId)
                : null;

              return (
                <div key={item.id} className="pt-2 flex items-start justify-between gap-2">
                  <div className="flex-1">
                    <div className="flex items-baseline justify-between">
                      <span
                        className={
                          'font-black text-xs flex items-center gap-1.5 ' +
                          (isLight ? 'text-slate-900' : 'text-slate-100')
                        }
                      >
                        <span>{item.name}</span>
                        {item.isCombo && (
                          <span className="text-[9px] bg-amber-500/20 text-amber-600 dark:text-amber-400 border border-amber-500/30 px-1.5 py-0.2 rounded font-bold">
                            COMBO
                          </span>
                        )}
                      </span>
                      <span className={'text-xs font-black ' + (isLight ? 'text-emerald-700' : 'text-amber-300')}>
                        S/ {item.itemTotal.toFixed(2)}
                      </span>
                    </div>

                    {item.isCombo && item.comboItems && (
                      <div className="text-[10px] text-slate-500 font-mono mt-0.5">
                        {item.comboItems.map(ci => `${ci.quantity}x ${ci.name}`).join(' + ')}
                      </div>
                    )}

                    {item.selectedSlots && item.selectedSlots.length > 0 && (
                      <div className="flex flex-wrap gap-1 mt-1">
                        {item.selectedSlots.map((s, sIdx) => (
                          <span
                            key={sIdx}
                            className="text-[10px] bg-cyan-500/10 text-cyan-700 dark:text-cyan-300 px-2 py-0.5 rounded-lg border border-cyan-500/30 font-bold flex items-center gap-1"
                          >
                            <span>✨</span>
                            <span>
                              {s.slotLabel ? `${s.slotLabel}: ` : ''}
                              {s.ingredientName}
                            </span>
                          </span>
                        ))}
                      </div>
                    )}

                    {item.selectedServing &&
                      (() => {
                        const sMult = getEffectiveBomMultiplier(item.selectedServing);
                        return (
                          <div className="text-[10px] text-slate-500 dark:text-slate-400 font-semibold mt-0.5 flex items-center gap-1 flex-wrap">
                            <span>
                              {getServingEmoji(item.selectedServing.name, item.selectedServing.visualKind)}
                            </span>
                            <span>Servir: {item.selectedServing.name}</span>
                            {sMult !== 1 && (
                              <span className="px-1 rounded bg-cyan-500/20 text-cyan-700 dark:text-cyan-300 font-mono font-black">
                                ×{sMult}
                              </span>
                            )}
                          </div>
                        );
                      })()}

                    {item.selectedModifiers.length > 0 && (
                      <div className="flex flex-wrap gap-1 mt-1">
                        {item.selectedModifiers.map(mod => (
                          <span
                            key={mod.id}
                            className="text-[10px] bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 px-1.5 py-0.2 rounded border border-slate-300 dark:border-slate-700 font-medium"
                          >
                            {mod.label} {mod.priceDelta > 0 && `(+S/${mod.priceDelta})`}
                          </span>
                        ))}
                      </div>
                    )}

                    {item.notes && (
                      <div className="mt-1 text-[10px] font-bold px-2 py-0.5 rounded-lg inline-flex items-center gap-1 bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-500/30">
                        <span>📝</span>
                        <span>{item.notes}</span>
                      </div>
                    )}

                    {missingIng && (
                      <div className="flex items-center gap-1.5 text-[10px] text-amber-700 dark:text-amber-400 font-bold bg-amber-500/15 px-2 py-1 rounded-lg border border-amber-500/30 mt-1.5">
                        <AlertTriangle className="w-3 h-3 text-amber-500 flex-shrink-0" />
                        <span>
                          Kárdex: {missingIng.name} ({missingIng.stock} {missingIng.unit}) — Verificar con barra
                        </span>
                      </div>
                    )}

                    <div className="flex items-center gap-2 mt-2">
                      <div
                        className={
                          'flex items-center rounded-xl p-0.5 border ' +
                          (isLight ? 'bg-slate-100 border-slate-300' : 'bg-slate-800 border-slate-700')
                        }
                      >
                        <button
                          type="button"
                          onClick={() => onUpdateItemQuantity(item.id, -1)}
                          className="w-8 h-8 rounded-lg flex items-center justify-center hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 font-bold cursor-pointer"
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>
                        <span
                          className={
                            'px-2.5 text-xs font-black min-w-[24px] text-center ' +
                            (isLight ? 'text-slate-900' : 'text-white')
                          }
                        >
                          {item.quantity}
                        </span>
                        <button
                          type="button"
                          onClick={() => onUpdateItemQuantity(item.id, 1)}
                          className="w-8 h-8 rounded-lg flex items-center justify-center hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 font-bold cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <button
                        type="button"
                        onClick={() => onRemoveItemFromTable(item.id)}
                        className="text-[11px] text-slate-500 hover:text-rose-500 px-2 py-1.5 font-semibold cursor-pointer"
                      >
                        Quitar
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}

            {activeTable.enableDisposables && activeTable.items.length > 0 && (
              <div className="pt-2 flex items-center justify-between text-xs bg-cyan-50 dark:bg-cyan-950/20 p-2 rounded-xl border border-cyan-200 dark:border-cyan-900/40">
                <div>
                  <span className="font-bold text-cyan-700 dark:text-cyan-300 flex items-center gap-1">
                    <Package className="w-3.5 h-3.5" />
                    Descartables Pedido
                  </span>
                  <span className="text-[10px] text-slate-500">
                    {autoDisposablesCost > 1.5
                      ? `Costo real: S/ ${autoDisposablesCost.toFixed(2)} (> S/ 1.50)`
                      : `Tarifa estándar (costo real S/ ${autoDisposablesCost.toFixed(2)})`}
                  </span>
                </div>
                <span className="font-mono font-black text-cyan-600">+S/ {autoDisposablesCharge.toFixed(2)}</span>
              </div>
            )}

            {(activeTable.manualDisposables || []).map(manual => (
              <div
                key={manual.ingredientId}
                className="pt-2 flex items-center justify-between text-xs bg-purple-50 dark:bg-purple-950/20 p-2 rounded-xl border border-purple-200 dark:border-purple-900/40"
              >
                <div>
                  <span className="font-bold text-purple-700 dark:text-purple-300 flex items-center gap-1">
                    <Package className="w-3.5 h-3.5" />
                    {manual.quantity}x {manual.name}
                  </span>
                  <span className="text-[10px] text-slate-500">
                    {manual.unitPrice > 0 ? `S/ ${manual.unitPrice.toFixed(2)} c/u` : 'Cortesía (S/ 0.00)'}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="font-mono font-black text-purple-600">
                    S/ {(manual.quantity * manual.unitPrice).toFixed(2)}
                  </span>
                  <button
                    type="button"
                    onClick={() => onRemoveManualDisposable(activeTable.tableId, manual.ingredientId)}
                    className="text-rose-500 hover:text-rose-600 p-1"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </>
        )}
      </div>

      <div
        className={
          'p-3 border-t space-y-2 shrink-0 ' +
          (isLight ? 'bg-slate-100 border-slate-300' : 'bg-slate-950/80 border-slate-800')
        }
      >
        <div className="flex items-baseline justify-between px-1">
          <span className={'text-sm font-black ' + (isLight ? 'text-slate-700' : 'text-slate-300')}>
            TOTAL MESA
          </span>
          <span className={'text-2xl font-black ' + (isLight ? 'text-emerald-700' : 'text-emerald-400')}>
            S/ {activeTable.total.toFixed(2)}
          </span>
        </div>

        {posNotice && (
          <div
            role="alert"
            className={`p-2 rounded-xl border text-[11px] font-bold flex items-center justify-between gap-2 ${
              isLight
                ? 'bg-rose-50 border-rose-300 text-rose-800'
                : 'bg-rose-950/50 border-rose-500/40 text-rose-300'
            }`}
          >
            <span>{posNotice}</span>
            <button
              type="button"
              onClick={onDismissNotice}
              className="text-rose-500 hover:text-rose-700 cursor-pointer shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {!isCashOpen && (
          <div
            className={`p-2 rounded-xl border text-[11px] font-bold flex items-center justify-between gap-2 ${
              isLight
                ? 'bg-amber-50 border-amber-300 text-amber-900'
                : 'bg-amber-950/35 border-amber-500/40 text-amber-200'
            }`}
          >
            <span>
              {canOpenCash ? 'Caja cerrada: abre turno para emitir órdenes.' : 'Caja cerrada: pide a Caja abrir turno.'}
            </span>
            {canOpenCash && onNavigateToCash && (
              <button
                type="button"
                onClick={onNavigateToCash}
                className="px-2 py-1 rounded-lg bg-amber-600 hover:bg-amber-500 text-white font-black text-[10px] whitespace-nowrap cursor-pointer"
              >
                Abrir Caja
              </button>
            )}
          </div>
        )}

        <button
          type="button"
          disabled={!canSendToKitchen}
          onClick={onSendToKitchen}
          className={`w-full py-2.5 rounded-xl font-extrabold text-xs flex items-center justify-center gap-1.5 transition-all ${
            canSendToKitchen
              ? 'bg-cyan-600 hover:bg-cyan-500 text-white shadow-lg shadow-cyan-600/30 cursor-pointer active:scale-95'
              : 'bg-slate-300 dark:bg-slate-800 text-slate-500 dark:text-slate-400 opacity-60 cursor-not-allowed shadow-none'
          }`}
        >
          <Send className="w-4 h-4" />
          <span>
            {!isCashOpen
              ? 'CAJA CERRADA — ABRE TURNO'
              : activeTable.status === 'en_preparacion'
              ? unsentItemsCount > 0
                ? `ENVIAR ${unsentItemsCount} NUEVOS ÍTEMS A BARRA`
                : 'EN PREPARACIÓN EN BARRA (<3 MIN)'
              : activeTable.items.length === 0
              ? 'SIN ÍTEMS EN COMANDA'
              : unsentItemsCount > 0
              ? 'ENVIAR COMANDA A BARRA'
              : 'ENVIADO A BARRA'}
          </span>
        </button>

        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={onOpenManualDisposables}
            className="py-1.5 px-2.5 rounded-xl border border-purple-500/40 bg-purple-500/10 hover:bg-purple-500/20 text-purple-700 dark:text-purple-300 font-bold text-[11px] flex items-center justify-center gap-1 transition-all cursor-pointer"
          >
            <Package className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">+ Táper / Bolsa</span>
          </button>
          <button
            type="button"
            disabled={activeTable.items.length === 0 && (activeTable.manualDisposables || []).length === 0}
            onClick={onOpenPreBill}
            className={`py-1.5 px-2.5 rounded-xl border font-bold text-[11px] flex items-center justify-center gap-1 transition-all cursor-pointer disabled:opacity-40 ${
              isLight
                ? 'bg-white hover:bg-slate-50 border-slate-300 text-slate-700'
                : 'bg-slate-900 hover:bg-slate-800 border-slate-700 text-slate-200'
            }`}
          >
            <Printer className="w-3.5 h-3.5 shrink-0" />
            <span>Pre-cuenta</span>
          </button>
        </div>

        {canCheckout ? (
          <div className="grid grid-cols-4 gap-1.5 pt-1">
            <button
              type="button"
              disabled={!isCashOpen || (activeTable.items.length === 0 && (activeTable.manualDisposables || []).length === 0)}
              onClick={() => onSelectCheckoutMethod('yape_plin')}
              className="flex flex-col items-center justify-center py-2.5 rounded-xl bg-purple-600 hover:bg-purple-500 disabled:opacity-40 disabled:cursor-not-allowed text-white font-extrabold text-[10px] gap-1 shadow transition-all active:scale-95 cursor-pointer"
            >
              <QrCode className="w-4 h-4" />
              <span>YAPE/PLIN</span>
            </button>
            <button
              type="button"
              disabled={!isCashOpen || (activeTable.items.length === 0 && (activeTable.manualDisposables || []).length === 0)}
              onClick={() => onSelectCheckoutMethod('efectivo')}
              className="flex flex-col items-center justify-center py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 disabled:cursor-not-allowed text-white font-extrabold text-[10px] gap-1 shadow transition-all active:scale-95 cursor-pointer"
            >
              <Banknote className="w-4 h-4" />
              <span>EFECTIVO</span>
            </button>
            <button
              type="button"
              disabled={!isCashOpen || (activeTable.items.length === 0 && (activeTable.manualDisposables || []).length === 0)}
              onClick={() => onSelectCheckoutMethod('tarjeta')}
              className="flex flex-col items-center justify-center py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-40 disabled:cursor-not-allowed text-white font-extrabold text-[10px] gap-1 shadow transition-all active:scale-95 cursor-pointer"
            >
              <CreditCard className="w-4 h-4" />
              <span>TARJETA</span>
            </button>
            <button
              type="button"
              disabled={!isCashOpen || (activeTable.items.length === 0 && (activeTable.manualDisposables || []).length === 0)}
              onClick={() => onSelectCheckoutMethod('mixto')}
              className="flex flex-col items-center justify-center py-2.5 rounded-xl bg-orange-600 hover:bg-orange-500 disabled:opacity-40 disabled:cursor-not-allowed text-white font-extrabold text-[10px] gap-1 shadow transition-all active:scale-95 cursor-pointer"
            >
              <Layers className="w-4 h-4" />
              <span>MIXTO</span>
            </button>
          </div>
        ) : (
          <div
            className={`p-2 rounded-xl border text-center text-[11px] font-bold ${
              isLight ? 'bg-slate-50 border-slate-200 text-slate-600' : 'bg-slate-950/60 border-slate-800 text-slate-400'
            }`}
          >
            Cobro habilitado solo para Caja o Admin. Emite Pre-cuenta para el cliente.
          </div>
        )}
      </div>
    </div>
  );
};
