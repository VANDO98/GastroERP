import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
  Banknote,
  QrCode,
  CreditCard,
  Layers,
  Printer,
  AlertTriangle,
  ArrowRightLeft,
  Percent,
  Split,
  X
} from 'lucide-react';
import type { CompanyConfig, Order, TableOrder } from '../types';
import type { CheckoutOptions } from '../context/AppContext';

export interface CheckoutModalProps {
  isOpen: boolean;
  onClose: () => void;
  table: TableOrder;
  initialMethod: 'efectivo' | 'yape_plin' | 'tarjeta' | 'mixto';
  autoDisposablesCharge: number;
  isLight: boolean;
  onConfirm: (
    method: 'efectivo' | 'yape_plin' | 'tarjeta' | 'mixto',
    options: CheckoutOptions,
    openReceiptAfter: boolean
  ) => void;
}

export const PosCheckoutModal: React.FC<CheckoutModalProps> = ({
  isOpen,
  onClose,
  table,
  initialMethod,
  autoDisposablesCharge,
  isLight,
  onConfirm
}) => {
  const [method, setMethod] = useState<'efectivo' | 'yape_plin' | 'tarjeta' | 'mixto'>(initialMethod);
  const [splitMode, setSplitMode] = useState(false);
  const [selectedSplitIds, setSelectedSplitIds] = useState<string[]>([]);
  const [showDiscount, setShowDiscount] = useState(false);
  const [discountAmount, setDiscountAmount] = useState<string>('');
  const [discountReason, setDiscountReason] = useState<string>('');
  const [cashReceivedStr, setCashReceivedStr] = useState<string>('');
  const [mixEfectivo, setMixEfectivo] = useState<string>('');
  const [mixYape, setMixYape] = useState<string>('');
  const [mixTarjeta, setMixTarjeta] = useState<string>('');
  const prevOpenRef = useRef<boolean>(false);
  const prevTableIdRef = useRef<string>('');

  // Reiniciar estado solo al abrir el modal o cambiar de mesa (evitar resets con periodicSync cada 5s)
  useEffect(() => {
    const justOpened = isOpen && !prevOpenRef.current;
    const tableChanged = isOpen && table.tableId !== prevTableIdRef.current;
    prevOpenRef.current = isOpen;
    if (isOpen) prevTableIdRef.current = table.tableId;

    if (!justOpened && !tableChanged) return;
    setMethod(initialMethod);
    setSplitMode(false);
    setSelectedSplitIds(table.items.map(i => i.id));
    setShowDiscount(false);
    setDiscountAmount('');
    setDiscountReason('');
    setCashReceivedStr('');
    setMixEfectivo('');
    setMixYape('');
    setMixTarjeta('');
  }, [isOpen, initialMethod, table.tableId, table.items]);

  // Si un ítem desaparece mientras el modal está abierto, solo depurar IDs inexistentes sin tocar método ni montos
  useEffect(() => {
    if (!isOpen) return;
    const validIds = new Set(table.items.map(i => i.id));
    setSelectedSplitIds(prev => {
      const filtered = prev.filter(id => validIds.has(id));
      return filtered.length === prev.length ? prev : filtered;
    });
  }, [isOpen, table.items]);

  const grossSubtotal = useMemo(() => {
    if (splitMode && selectedSplitIds.length > 0 && selectedSplitIds.length < table.items.length) {
      const setIds = new Set(selectedSplitIds);
      return Number(
        table.items
          .filter(it => setIds.has(it.id))
          .reduce((acc, curr) => acc + curr.itemTotal, 0)
          .toFixed(2)
      );
    }
    const itemsTotal = table.items.reduce((acc, curr) => acc + curr.itemTotal, 0);
    const manualsTotal = (table.manualDisposables || []).reduce(
      (acc, m) => acc + m.quantity * m.unitPrice,
      0
    );
    return Number((itemsTotal + autoDisposablesCharge + manualsTotal).toFixed(2));
  }, [splitMode, selectedSplitIds, table, autoDisposablesCharge]);

  const parsedDiscount = Math.min(grossSubtotal, Math.max(0, Number(discountAmount) || 0));
  const finalTotal = Number(Math.max(0, grossSubtotal - parsedDiscount).toFixed(2));

  const igvBase = Number((finalTotal / 1.18).toFixed(2));
  const igvAmount = Number((finalTotal - igvBase).toFixed(2));

  const parsedCashReceived = cashReceivedStr === '' ? finalTotal : Number(cashReceivedStr) || 0;
  const cashChange = Number(Math.max(0, parsedCashReceived - finalTotal).toFixed(2));
  const cashMissing = method === 'efectivo' && parsedCashReceived + 0.001 < finalTotal;

  const mixEfVal = Number(mixEfectivo) || 0;
  const mixYpVal = Number(mixYape) || 0;
  const mixTjVal = Number(mixTarjeta) || 0;
  const mixSum = Number((mixEfVal + mixYpVal + mixTjVal).toFixed(2));
  const mixDiff = Number((finalTotal - mixSum).toFixed(2));
  const mixInvalid = method === 'mixto' && Math.abs(mixDiff) > 0.01;

  const splitEmpty = splitMode && selectedSplitIds.length === 0;
  const canConfirm = !cashMissing && !mixInvalid && !splitEmpty && finalTotal >= 0;

  if (!isOpen) return null;

  const handleConfirm = (openReceiptAfter: boolean) => {
    if (!canConfirm) return;
    const isPartialSplit =
      splitMode && selectedSplitIds.length > 0 && selectedSplitIds.length < table.items.length;

    const options: CheckoutOptions = {
      discountAmount: parsedDiscount > 0 ? parsedDiscount : undefined,
      discountReason: parsedDiscount > 0 ? discountReason || 'Descuento en caja' : undefined,
      splitItemIds: isPartialSplit ? selectedSplitIds : undefined,
      ...(method === 'efectivo'
        ? {
            cashReceived: parsedCashReceived,
            cashChange
          }
        : {}),
      ...(method === 'mixto'
        ? {
            paymentBreakdown: {
              efectivo: mixEfVal,
              yape_plin: mixYpVal,
              tarjeta: mixTjVal
            }
          }
        : {})
    };
    onConfirm(method, options, openReceiptAfter);
  };

  return (
    <div className="fixed inset-0 bg-black/75 backdrop-blur-sm z-50 flex items-center justify-center p-3 sm:p-4">
      <div
        className={`border rounded-3xl p-5 max-w-lg w-full max-h-[92vh] overflow-y-auto shadow-2xl space-y-4 ${
          isLight ? 'bg-white border-slate-300 text-slate-900' : 'bg-slate-900 border-slate-800 text-slate-100'
        }`}
      >
        <div className={`flex items-start justify-between pb-3 border-b ${isLight ? 'border-slate-200' : 'border-slate-800'}`}>
          <div>
            <span className="text-[10px] font-mono uppercase font-bold text-emerald-500">
              Confirmar Cobro en Caja
            </span>
            <h3 className="text-lg font-black mt-0.5">{table.tableName}</h3>
            <p className="text-[11px] text-slate-500">
              Subtotal S/ {igvBase.toFixed(2)} + IGV (18%) S/ {igvAmount.toFixed(2)}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className={`w-8 h-8 rounded-full flex items-center justify-center font-bold ${
              isLight ? 'bg-slate-100 text-slate-600 hover:bg-slate-200' : 'bg-slate-800 text-slate-400 hover:text-white'
            }`}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Total grande */}
        <div
          className={`p-3.5 rounded-2xl border flex items-center justify-between ${
            isLight ? 'bg-emerald-50 border-emerald-200' : 'bg-emerald-950/30 border-emerald-500/30'
          }`}
        >
          <div>
            <span className="text-[10px] uppercase font-bold text-slate-500">Total a Cobrar</span>
            {parsedDiscount > 0 && (
              <div className="text-[11px] text-amber-600 dark:text-amber-400 font-bold">
                Bruto S/ {grossSubtotal.toFixed(2)} − Desc. S/ {parsedDiscount.toFixed(2)}
              </div>
            )}
          </div>
          <span className="text-3xl font-black font-mono text-emerald-600 dark:text-emerald-400">
            S/ {finalTotal.toFixed(2)}
          </span>
        </div>

        {/* Opciones: Dividir cuenta / Descuento */}
        <div className="flex flex-wrap gap-2">
          {table.items.length > 1 && (
            <button
              type="button"
              onClick={() => setSplitMode(prev => !prev)}
              className={`px-3 py-1.5 rounded-xl border text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
                splitMode
                  ? 'bg-cyan-600 text-white border-cyan-500'
                  : isLight
                  ? 'bg-slate-100 hover:bg-slate-200 border-slate-300 text-slate-700'
                  : 'bg-slate-800 hover:bg-slate-700 border-slate-700 text-slate-300'
              }`}
            >
              <Split className="w-3.5 h-3.5" />
              <span>Dividir Cuenta ({splitMode ? `${selectedSplitIds.length}/${table.items.length}` : 'Todo'})</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowDiscount(prev => !prev)}
            className={`px-3 py-1.5 rounded-xl border text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
              showDiscount
                ? 'bg-amber-600 text-white border-amber-500'
                : isLight
                ? 'bg-slate-100 hover:bg-slate-200 border-slate-300 text-slate-700'
                : 'bg-slate-800 hover:bg-slate-700 border-slate-700 text-slate-300'
            }`}
          >
            <Percent className="w-3.5 h-3.5" />
            <span>Descuento / Cortesía</span>
          </button>
        </div>

        {splitMode && (
          <div
            className={`p-3 rounded-2xl border space-y-2 max-h-40 overflow-y-auto ${
              isLight ? 'bg-slate-50 border-slate-200' : 'bg-slate-950/60 border-slate-800'
            }`}
          >
            <div className="text-[11px] font-bold text-cyan-600 dark:text-cyan-400">
              Selecciona los ítems que paga este cliente (el resto queda abierto en mesa):
            </div>
            {table.items.map(it => {
              const checked = selectedSplitIds.includes(it.id);
              return (
                <label key={it.id} className="flex items-center justify-between gap-2 text-xs cursor-pointer py-1">
                  <span className="flex items-center gap-2 font-semibold">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() =>
                        setSelectedSplitIds(prev =>
                          prev.includes(it.id) ? prev.filter(id => id !== it.id) : [...prev, it.id]
                        )
                      }
                      className="rounded"
                    />
                    <span>
                      {it.quantity}x {it.name}
                    </span>
                  </span>
                  <span className="font-mono font-bold">S/ {it.itemTotal.toFixed(2)}</span>
                </label>
              );
            })}
          </div>
        )}

        {showDiscount && (
          <div
            className={`grid grid-cols-1 sm:grid-cols-2 gap-2 p-3 rounded-2xl border ${
              isLight ? 'bg-amber-50 border-amber-200' : 'bg-amber-950/20 border-amber-500/30'
            }`}
          >
            <div>
              <label className="text-[10px] font-bold uppercase text-slate-500">Monto Descuento (S/)</label>
              <input
                type="number"
                min="0"
                step="0.50"
                value={discountAmount}
                onChange={e => setDiscountAmount(e.target.value)}
                placeholder="0.00"
                className={`w-full mt-1 px-3 py-1.5 rounded-xl border text-xs font-mono font-bold ${
                  isLight ? 'bg-white border-slate-300' : 'bg-slate-950 border-slate-700'
                }`}
              />
            </div>
            <div>
              <label className="text-[10px] font-bold uppercase text-slate-500">Motivo</label>
              <input
                type="text"
                value={discountReason}
                onChange={e => setDiscountReason(e.target.value)}
                placeholder="Cortesía / Promo local"
                className={`w-full mt-1 px-3 py-1.5 rounded-xl border text-xs font-semibold ${
                  isLight ? 'bg-white border-slate-300' : 'bg-slate-950 border-slate-700'
                }`}
              />
            </div>
          </div>
        )}

        {/* Selector de Método */}
        <div className="grid grid-cols-4 gap-2">
          {[
            { id: 'efectivo' as const, label: 'Efectivo', icon: <Banknote className="w-4 h-4" />, active: 'bg-emerald-600 text-white border-emerald-500' },
            { id: 'yape_plin' as const, label: 'Yape/Plin', icon: <QrCode className="w-4 h-4" />, active: 'bg-purple-600 text-white border-purple-500' },
            { id: 'tarjeta' as const, label: 'Tarjeta', icon: <CreditCard className="w-4 h-4" />, active: 'bg-blue-600 text-white border-blue-500' },
            { id: 'mixto' as const, label: 'Mixto', icon: <Layers className="w-4 h-4" />, active: 'bg-orange-600 text-white border-orange-500' }
          ].map(m => (
            <button
              key={m.id}
              type="button"
              onClick={() => setMethod(m.id)}
              className={`py-2.5 px-2 rounded-xl border text-[11px] font-black flex flex-col items-center justify-center gap-1 transition-all cursor-pointer ${
                method === m.id
                  ? m.active
                  : isLight
                  ? 'bg-slate-50 border-slate-300 text-slate-700 hover:bg-slate-100'
                  : 'bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700'
              }`}
            >
              {m.icon}
              <span>{m.label}</span>
            </button>
          ))}
        </div>

        {/* Calculadora de Vuelto en Efectivo */}
        {method === 'efectivo' && (
          <div
            className={`p-3.5 rounded-2xl border space-y-2.5 ${
              isLight ? 'bg-slate-50 border-slate-200' : 'bg-slate-950/60 border-slate-800'
            }`}
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex-1">
                <label className="text-[10px] font-bold uppercase text-slate-500">Monto Recibido (S/)</label>
                <input
                  type="number"
                  min="0"
                  step="0.50"
                  value={cashReceivedStr}
                  onChange={e => setCashReceivedStr(e.target.value)}
                  placeholder={finalTotal.toFixed(2)}
                  className={`w-full mt-1 px-3 py-2 rounded-xl border text-base font-mono font-black ${
                    isLight ? 'bg-white border-slate-300' : 'bg-slate-900 border-slate-700'
                  }`}
                />
              </div>
              <div className="text-right">
                <span className="text-[10px] font-bold uppercase text-slate-500 block">Vuelto al Cliente</span>
                <span
                  className={`text-2xl font-black font-mono ${
                    cashMissing
                      ? 'text-rose-500'
                      : isLight
                      ? 'text-emerald-700'
                      : 'text-emerald-400'
                  }`}
                >
                  {cashMissing ? `Falta S/ ${(finalTotal - parsedCashReceived).toFixed(2)}` : `S/ ${cashChange.toFixed(2)}`}
                </span>
              </div>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {[
                { label: 'Exacto', val: finalTotal },
                { label: 'S/ 10', val: 10 },
                { label: 'S/ 20', val: 20 },
                { label: 'S/ 50', val: 50 },
                { label: 'S/ 100', val: 100 },
                { label: 'S/ 200', val: 200 }
              ].map(q => (
                <button
                  key={q.label}
                  type="button"
                  onClick={() => setCashReceivedStr(q.val.toFixed(2))}
                  className={`px-2.5 py-1 rounded-lg border text-[11px] font-mono font-bold cursor-pointer ${
                    isLight
                      ? 'bg-white hover:bg-emerald-50 border-slate-300 text-slate-800'
                      : 'bg-slate-800 hover:bg-slate-700 border-slate-700 text-slate-200'
                  }`}
                >
                  {q.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Desglose Pago Mixto */}
        {method === 'mixto' && (
          <div
            className={`p-3.5 rounded-2xl border space-y-2.5 ${
              isLight ? 'bg-slate-50 border-slate-200' : 'bg-slate-950/60 border-slate-800'
            }`}
          >
            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="text-[10px] font-bold uppercase text-slate-500">Efectivo</label>
                <input
                  type="number"
                  min="0"
                  step="0.50"
                  value={mixEfectivo}
                  onChange={e => setMixEfectivo(e.target.value)}
                  placeholder="0.00"
                  className={`w-full mt-1 px-2.5 py-1.5 rounded-xl border text-xs font-mono font-bold ${
                    isLight ? 'bg-white border-slate-300' : 'bg-slate-900 border-slate-700'
                  }`}
                />
              </div>
              <div>
                <label className="text-[10px] font-bold uppercase text-slate-500">Yape / Plin</label>
                <input
                  type="number"
                  min="0"
                  step="0.50"
                  value={mixYape}
                  onChange={e => setMixYape(e.target.value)}
                  placeholder="0.00"
                  className={`w-full mt-1 px-2.5 py-1.5 rounded-xl border text-xs font-mono font-bold ${
                    isLight ? 'bg-white border-slate-300' : 'bg-slate-900 border-slate-700'
                  }`}
                />
              </div>
              <div>
                <label className="text-[10px] font-bold uppercase text-slate-500">Tarjeta</label>
                <input
                  type="number"
                  min="0"
                  step="0.50"
                  value={mixTarjeta}
                  onChange={e => setMixTarjeta(e.target.value)}
                  placeholder="0.00"
                  className={`w-full mt-1 px-2.5 py-1.5 rounded-xl border text-xs font-mono font-bold ${
                    isLight ? 'bg-white border-slate-300' : 'bg-slate-900 border-slate-700'
                  }`}
                />
              </div>
            </div>
            <div className="flex items-center justify-between text-xs font-bold">
              <span>Suma ingresada: S/ {mixSum.toFixed(2)}</span>
              <span className={mixInvalid ? 'text-rose-500 font-mono' : 'text-emerald-600 dark:text-emerald-400 font-mono'}>
                {mixDiff > 0.01
                  ? `Falta S/ ${mixDiff.toFixed(2)}`
                  : mixDiff < -0.01
                  ? `Excede por S/ ${Math.abs(mixDiff).toFixed(2)}`
                  : '✓ Cuadrado exacto'}
              </span>
            </div>
          </div>
        )}

        <div className="flex flex-col sm:flex-row gap-2 pt-2">
          <button
            type="button"
            disabled={!canConfirm}
            onClick={() => handleConfirm(true)}
            className="flex-1 py-3 px-4 rounded-2xl border border-blue-500/40 bg-blue-600/15 hover:bg-blue-600/25 disabled:opacity-40 text-blue-700 dark:text-blue-300 font-black text-xs flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Printer className="w-4 h-4" />
            <span>Cobrar + Ver Ticket</span>
          </button>
          <button
            type="button"
            disabled={!canConfirm}
            onClick={() => handleConfirm(false)}
            className="flex-1 py-3 px-4 rounded-2xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 disabled:cursor-not-allowed text-white font-black text-xs shadow-lg shadow-emerald-600/25 cursor-pointer"
          >
            Confirmar Cobro (S/ {finalTotal.toFixed(2)})
          </button>
        </div>
      </div>
    </div>
  );
};

export interface VoidModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  hasSentToKitchen: boolean;
  isLight: boolean;
  onConfirm: (reason: string, registerAsWaste: boolean) => void;
}

const VOID_REASONS = [
  'Cliente cambió de opinión',
  'Error al digitar pedido',
  'Demora en preparación',
  'Insumo agotado / Problema en barra'
];

export const PosVoidModal: React.FC<VoidModalProps> = ({
  isOpen,
  onClose,
  title,
  hasSentToKitchen,
  isLight,
  onConfirm
}) => {
  const [reason, setReason] = useState(VOID_REASONS[0]);
  const [registerAsWaste, setRegisterAsWaste] = useState(true);

  useEffect(() => {
    if (isOpen) {
      setReason(VOID_REASONS[0]);
      setRegisterAsWaste(hasSentToKitchen);
    }
  }, [isOpen, hasSentToKitchen]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 bg-black/75 backdrop-blur-sm z-50 flex items-center justify-center p-4">
      <div
        className={`border rounded-3xl p-5 max-w-md w-full shadow-2xl space-y-4 ${
          isLight ? 'bg-white border-slate-300 text-slate-900' : 'bg-slate-900 border-slate-800 text-slate-100'
        }`}
      >
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-2xl bg-rose-500/15 text-rose-500 flex items-center justify-center shrink-0">
            <AlertTriangle className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-base font-black">{title}</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              {hasSentToKitchen
                ? 'Esta comanda ya fue enviada a barra. Registra el motivo para proteger tu inventario.'
                : 'Confirma el motivo de la anulación.'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {VOID_REASONS.map(r => (
            <button
              key={r}
              type="button"
              onClick={() => setReason(r)}
              className={`px-2.5 py-1 rounded-xl border text-[11px] font-bold cursor-pointer ${
                reason === r
                  ? 'bg-rose-600 text-white border-rose-500'
                  : isLight
                  ? 'bg-slate-100 border-slate-300 text-slate-700'
                  : 'bg-slate-800 border-slate-700 text-slate-300'
              }`}
            >
              {r}
            </button>
          ))}
        </div>

        <input
          type="text"
          value={reason}
          onChange={e => setReason(e.target.value)}
          placeholder="Motivo de anulación..."
          className={`w-full px-3 py-2 rounded-xl border text-xs font-semibold ${
            isLight ? 'bg-slate-50 border-slate-300' : 'bg-slate-950 border-slate-700'
          }`}
        />

        {hasSentToKitchen && (
          <label
            className={`flex items-start gap-2.5 p-3 rounded-2xl border text-xs cursor-pointer ${
              isLight ? 'bg-amber-50 border-amber-200 text-amber-950' : 'bg-amber-950/20 border-amber-500/30 text-amber-200'
            }`}
          >
            <input
              type="checkbox"
              checked={registerAsWaste}
              onChange={e => setRegisterAsWaste(e.target.checked)}
              className="mt-0.5"
            />
            <span>
              <b>Descontar insumos como merma en Kárdex FIFO:</b> activar si la bebida o plato ya se preparó en barra.
            </span>
          </label>
        )}

        <div className="flex gap-2">
          <button
            type="button"
            onClick={onClose}
            className={`flex-1 py-2.5 rounded-xl font-bold text-xs ${
              isLight ? 'bg-slate-100 hover:bg-slate-200 text-slate-700' : 'bg-slate-800 hover:bg-slate-700 text-slate-300'
            }`}
          >
            Volver
          </button>
          <button
            type="button"
            onClick={() => onConfirm(reason, registerAsWaste)}
            className="flex-1 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-black text-xs shadow"
          >
            Confirmar Anulación
          </button>
        </div>
      </div>
    </div>
  );
};

export interface TransferModalProps {
  isOpen: boolean;
  onClose: () => void;
  fromTable: TableOrder;
  freeTables: TableOrder[];
  isLight: boolean;
  onConfirm: (toTableId: string) => void;
}

export const PosTransferModal: React.FC<TransferModalProps> = ({
  isOpen,
  onClose,
  fromTable,
  freeTables,
  isLight,
  onConfirm
}) => {
  const [targetId, setTargetId] = useState<string>('');

  useEffect(() => {
    if (isOpen) {
      setTargetId(freeTables[0]?.tableId || '');
    }
  }, [isOpen, freeTables]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 bg-black/75 backdrop-blur-sm z-50 flex items-center justify-center p-4">
      <div
        className={`border rounded-3xl p-5 max-w-sm w-full shadow-2xl space-y-4 ${
          isLight ? 'bg-white border-slate-300 text-slate-900' : 'bg-slate-900 border-slate-800 text-slate-100'
        }`}
      >
        <div className="flex items-center justify-between">
          <h3 className="text-base font-black flex items-center gap-2">
            <ArrowRightLeft className="w-4 h-4 text-orange-500" />
            <span>Cambiar de Mesa</span>
          </h3>
          <button type="button" onClick={onClose} className="text-slate-400 hover:text-white">
            <X className="w-4 h-4" />
          </button>
        </div>
        <p className="text-xs text-slate-500">
          Trasladar toda la comanda de <b>{fromTable.tableName}</b> (S/ {fromTable.total.toFixed(2)}) hacia una mesa libre:
        </p>
        {(fromTable.mergedChildren || []).length > 0 && (
          <div
            className={`p-2.5 rounded-xl border text-[11px] font-bold ${
              isLight
                ? 'bg-amber-50 border-amber-300 text-amber-900'
                : 'bg-amber-500/10 border-amber-500/30 text-amber-200'
            }`}
          >
            Esta mesa está unida con otras mesas del salón. Al trasladar la cuenta a una mesa individual, las mesas originales se liberarán y separarán automáticamente.
          </div>
        )}
        {freeTables.length === 0 ? (
          <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-500 font-bold">
            No hay mesas libres disponibles para el traslado.
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-2 max-h-52 overflow-y-auto">
            {freeTables.map(t => (
              <button
                key={t.tableId}
                type="button"
                onClick={() => setTargetId(t.tableId)}
                className={`p-2.5 rounded-xl border text-xs font-black transition-all cursor-pointer ${
                  targetId === t.tableId
                    ? 'bg-orange-600 text-white border-orange-500'
                    : isLight
                    ? 'bg-slate-50 border-slate-300 text-slate-800 hover:bg-slate-100'
                    : 'bg-slate-800 border-slate-700 text-slate-200 hover:bg-slate-700'
                }`}
              >
                {t.tableName}
              </button>
            ))}
          </div>
        )}
        <div className="flex gap-2">
          <button
            type="button"
            onClick={onClose}
            className={`flex-1 py-2.5 rounded-xl font-bold text-xs ${
              isLight ? 'bg-slate-100 text-slate-700' : 'bg-slate-800 text-slate-300'
            }`}
          >
            Cancelar
          </button>
          <button
            type="button"
            disabled={!targetId}
            onClick={() => targetId && onConfirm(targetId)}
            className="flex-1 py-2.5 rounded-xl bg-orange-600 hover:bg-orange-500 disabled:opacity-40 text-white font-black text-xs"
          >
            Trasladar Cuenta
          </button>
        </div>
      </div>
    </div>
  );
};

export interface TicketModalProps {
  isOpen: boolean;
  onClose: () => void;
  companyConfig: CompanyConfig;
  order: Order | null;
  tablePreview?: TableOrder;
  autoDisposablesCharge?: number;
}

export const PosTicketModal: React.FC<TicketModalProps> = ({
  isOpen,
  onClose,
  companyConfig,
  order,
  tablePreview,
  autoDisposablesCharge = 0
}) => {
  if (!isOpen) return null;

  const isPreBill = !order && Boolean(tablePreview);
  const items = order ? order.items : tablePreview?.items || [];
  const total = order ? order.total : tablePreview?.total || 0;
  const subtotal = order ? order.subtotal : Number((total / 1.18).toFixed(2));
  const tax = order ? order.tax : Number((total - subtotal).toFixed(2));

  return (
    <div className="fixed inset-0 bg-black/80 backdrop-blur-sm z-50 flex items-center justify-center p-4">
      <div className="bg-white text-slate-900 rounded-2xl max-w-xs w-full shadow-2xl overflow-hidden border border-slate-300">
        <div className="p-4 font-mono text-[11px] leading-snug space-y-2 max-h-[75vh] overflow-y-auto print:max-h-none">
          <div className="text-center border-b border-dashed border-slate-400 pb-2">
            <div className="font-black text-sm uppercase">{companyConfig.tradeName || 'GastroERP'}</div>
            <div className="text-[10px]">{companyConfig.businessName}</div>
            <div className="text-[10px]">RUC: {companyConfig.ruc}</div>
            <div className="text-[10px]">{companyConfig.address}</div>
            <div className="mt-1.5 font-black text-xs uppercase bg-slate-100 py-0.5 rounded">
              {isPreBill ? 'PRE-CUENTA (NO FISCAL)' : `TICKET #${order?.ticketNumber}`}
            </div>
          </div>

          <div className="text-[10px] space-y-0.5 border-b border-dashed border-slate-400 pb-2">
            <div>Mesa: {order ? order.tableName : tablePreview?.tableName}</div>
            {(order?.customerName || tablePreview?.customerName) && (
              <div>Cliente: {order?.customerName || tablePreview?.customerName}</div>
            )}
            <div>Fecha: {new Date(order?.createdAt || Date.now()).toLocaleString()}</div>
          </div>

          <div className="space-y-1 border-b border-dashed border-slate-400 pb-2">
            {items.map((it, idx) => (
              <div key={it.id || idx}>
                <div className="flex justify-between gap-2 font-bold">
                  <span>
                    {it.quantity}x {it.name}
                  </span>
                  <span>S/ {it.itemTotal.toFixed(2)}</span>
                </div>
                {it.selectedModifiers?.length > 0 && (
                  <div className="text-[9px] text-slate-600 pl-2">
                    + {it.selectedModifiers.map(m => m.label).join(', ')}
                  </div>
                )}
              </div>
            ))}
            {isPreBill && autoDisposablesCharge > 0 && (
              <div className="flex justify-between text-[10px]">
                <span>Empaque / Descartables</span>
                <span>S/ {autoDisposablesCharge.toFixed(2)}</span>
              </div>
            )}
            {order && (order.disposablesCharged || 0) > 0 && (
              <div className="flex justify-between text-[10px]">
                <span>Empaque / Descartables</span>
                <span>S/ {(order.disposablesCharged || 0).toFixed(2)}</span>
              </div>
            )}
          </div>

          <div className="space-y-0.5 text-[11px]">
            {order?.discountAmount ? (
              <div className="flex justify-between text-rose-700">
                <span>Descuento ({order.discountReason})</span>
                <span>- S/ {order.discountAmount.toFixed(2)}</span>
              </div>
            ) : null}
            <div className="flex justify-between">
              <span>Op. Gravada / Subt.:</span>
              <span>S/ {subtotal.toFixed(2)}</span>
            </div>
            <div className="flex justify-between">
              <span>IGV (18%):</span>
              <span>S/ {tax.toFixed(2)}</span>
            </div>
            <div className="flex justify-between font-black text-sm pt-1 border-t border-slate-300">
              <span>TOTAL:</span>
              <span>S/ {total.toFixed(2)}</span>
            </div>
            {order && (
              <div className="pt-1 text-[10px] text-slate-600">
                <div>
                  Pago: <b className="uppercase">{order.paymentMethod.replace('_', '/')}</b>
                </div>
                {order.paymentMethod === 'efectivo' && order.cashReceived !== undefined && (
                  <div>
                    Recibido: S/ {order.cashReceived.toFixed(2)} | Vuelto: S/ {(order.cashChange || 0).toFixed(2)}
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="text-center text-[10px] text-slate-500 pt-2 border-t border-dashed border-slate-400">
            ¡Gracias por su preferencia!
          </div>
        </div>

        <div className="p-3 bg-slate-100 border-t border-slate-200 flex gap-2 print:hidden">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 py-2 rounded-xl bg-white border border-slate-300 text-slate-700 font-bold text-xs"
          >
            Cerrar
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="flex-1 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-black text-xs flex items-center justify-center gap-1.5"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>Imprimir 80mm</span>
          </button>
        </div>
      </div>
    </div>
  );
};
