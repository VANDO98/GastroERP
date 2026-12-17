import React, { useState, useMemo, useEffect } from 'react';
import {
  Wallet,
  PlusCircle,
  MinusCircle,
  Lock,
  Unlock,
  Printer,
  CheckCircle2,
  AlertTriangle,
  Database
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import {
  socket,
  fetchBillingPendingSummaryApi,
  type BillingPendingSummaryDto
} from '../services/apiService';
import type { CashShift } from '../types';

export const CashShiftPanel: React.FC = () => {
  const {
    cashShifts,
    activeCashShift,
    openCashShift,
    addCashMovement,
    closeCashShift,
    orders,
    currentUser,
    companyConfig,
    themeMode
  } = useApp();

  const isLight = themeMode !== 'dark';

  const [openingCashInput, setOpeningCashInput] = useState<string>('100.00');
  const [openedByInput, setOpenedByInput] = useState<string>(currentUser?.name || 'Cajero Turno');

  const [movType, setMovType] = useState<'egreso' | 'ingreso'>('egreso');
  const [movAmount, setMovAmount] = useState<string>('');
  const [movReason, setMovReason] = useState<string>('');

  const [countedCashInput, setCountedCashInput] = useState<string>('');
  const [closeNotes, setCloseNotes] = useState<string>('');
  const [lastClosedReport, setLastClosedReport] = useState<CashShift | null>(null);
  const [panelError, setPanelError] = useState<string | null>(null);
  const [billingSummary, setBillingSummary] = useState<BillingPendingSummaryDto | null>(null);

  useEffect(() => {
    if (!activeCashShift) {
      setBillingSummary(null);
      return;
    }
    let mounted = true;
    const loadSummary = async () => {
      try {
        const res = await fetchBillingPendingSummaryApi();
        if (mounted) setBillingSummary(res);
      } catch {
        // Ignorar si no está disponible o en transición
      }
    };
    void loadSummary();
    const handleDocUpdate = () => {
      void loadSummary();
    };
    socket.on('billing:document-updated', handleDocUpdate);
    return () => {
      mounted = false;
      socket.off('billing:document-updated', handleDocUpdate);
    };
  }, [activeCashShift]);

  const liveMetrics = useMemo(() => {
    if (!activeCashShift) {
      return {
        salesCash: 0,
        salesYapePlin: 0,
        salesTarjeta: 0,
        totalSales: 0,
        ticketsCount: 0,
        inflows: 0,
        outflows: 0,
        expectedCash: 0
      };
    }

    const shiftOrders = orders.filter(
      o => o.status !== 'anulado' && (o.cashShiftId === activeCashShift.id || o.createdAt >= activeCashShift.openedAt)
    );

    let salesCash = 0;
    let salesYapePlin = 0;
    let salesTarjeta = 0;

    shiftOrders.forEach(o => {
      if (o.paymentMethod === 'mixto' && o.paymentBreakdown) {
        salesCash += Number(o.paymentBreakdown.efectivo) || 0;
        salesYapePlin += Number(o.paymentBreakdown.yape_plin) || 0;
        salesTarjeta += Number(o.paymentBreakdown.tarjeta) || 0;
      } else if (o.paymentMethod === 'efectivo') {
        salesCash += o.total;
      } else if (o.paymentMethod === 'yape_plin') {
        salesYapePlin += o.total;
      } else if (o.paymentMethod === 'tarjeta') {
        salesTarjeta += o.total;
      }
    });

    const inflows = (activeCashShift.movements || [])
      .filter(m => m.type === 'ingreso')
      .reduce((acc, m) => acc + m.amount, 0);
    const outflows = (activeCashShift.movements || [])
      .filter(m => m.type === 'egreso')
      .reduce((acc, m) => acc + m.amount, 0);

    const expectedCash = Number((activeCashShift.openingCash + salesCash + inflows - outflows).toFixed(2));
    const totalSales = Number((salesCash + salesYapePlin + salesTarjeta).toFixed(2));

    return {
      salesCash: Number(salesCash.toFixed(2)),
      salesYapePlin: Number(salesYapePlin.toFixed(2)),
      salesTarjeta: Number(salesTarjeta.toFixed(2)),
      totalSales,
      ticketsCount: shiftOrders.length,
      inflows: Number(inflows.toFixed(2)),
      outflows: Number(outflows.toFixed(2)),
      expectedCash
    };
  }, [activeCashShift, orders]);

  const parsedCounted = countedCashInput === '' ? liveMetrics.expectedCash : Number(countedCashInput) || 0;
  const liveDiff = Number((parsedCounted - liveMetrics.expectedCash).toFixed(2));

  const closedShifts = useMemo(
    () => cashShifts.filter(s => s.status === 'cerrado'),
    [cashShifts]
  );

  const handleOpenShift = (e: React.FormEvent) => {
    e.preventDefault();
    const rawAmount = openingCashInput.trim();
    const amount = rawAmount === '' ? 0 : Number(rawAmount);
    if (!Number.isFinite(amount) || amount < 0) {
      setPanelError('El fondo inicial de caja debe ser un monto numérico mayor o igual a S/ 0.00.');
      return;
    }
    const responsible = openedByInput.trim();
    if (!responsible) {
      setPanelError('Debes indicar el responsable del turno para abrir la caja.');
      return;
    }
    setPanelError(null);
    openCashShift(Number(amount.toFixed(2)), responsible);
    setLastClosedReport(null);
  };

  const handleAddMovement = (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Number(movAmount);
    if (!Number.isFinite(amt) || amt <= 0) {
      setPanelError('El monto del movimiento de caja chica debe ser mayor a S/ 0.00.');
      return;
    }
    if (!movReason.trim()) {
      setPanelError('Indica el motivo del movimiento antes de registrarlo.');
      return;
    }
    setPanelError(null);
    addCashMovement(movType, Number(amt.toFixed(2)), movReason.trim());
    setMovAmount('');
    setMovReason('');
  };

  const handleCloseShift = () => {
    const finalCounted =
      countedCashInput.trim() === '' ? liveMetrics.expectedCash : Number(countedCashInput);
    if (!Number.isFinite(finalCounted) || finalCounted < 0) {
      setPanelError('El efectivo contado físicamente debe ser un número válido mayor o igual a S/ 0.00.');
      return;
    }
    setPanelError(null);
    const closed = closeCashShift(Number(finalCounted.toFixed(2)), closeNotes.trim());
    if (closed) {
      setLastClosedReport(closed);
      setCountedCashInput('');
      setCloseNotes('');
    }
  };

  return (
    <div className="space-y-6">
      {panelError && (
        <div
          role="alert"
          className={`p-3.5 rounded-2xl border flex items-center justify-between gap-3 text-xs font-bold ${
            isLight
              ? 'bg-rose-50 border-rose-200 text-rose-800'
              : 'bg-rose-950/50 border-rose-500/40 text-rose-200'
          }`}
        >
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 text-rose-500" />
            <span>{panelError}</span>
          </div>
          <button
            type="button"
            onClick={() => setPanelError(null)}
            className="px-2 py-1 rounded-lg hover:bg-rose-500/10 cursor-pointer"
          >
            Cerrar
          </button>
        </div>
      )}
      {!activeCashShift ? (
        <div
          className={`p-6 rounded-3xl border max-w-xl ${
            isLight ? 'bg-white border-slate-200' : 'bg-slate-900/70 border-slate-800'
          }`}
        >
          <div className="flex items-center gap-3 mb-4">
            <div className="w-11 h-11 rounded-2xl bg-emerald-500/15 text-emerald-500 flex items-center justify-center">
              <Unlock className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-black">Apertura de Caja por Turno</h2>
              <p className={`text-xs ${isLight ? 'text-slate-600' : 'text-slate-400'}`}>
                Declara el fondo inicial (sencillo en gaveta) para cuadrar automáticamente las ventas del turno.
              </p>
            </div>
          </div>

          <form onSubmit={handleOpenShift} className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-[10px] font-bold uppercase text-slate-500">Fondo Inicial Efectivo (S/)</label>
                <input
                  type="number"
                  min="0"
                  step="0.50"
                  value={openingCashInput}
                  onChange={e => setOpeningCashInput(e.target.value)}
                  className={`w-full mt-1 px-3 py-2 rounded-xl border text-sm font-mono font-black ${
                    isLight ? 'bg-slate-50 border-slate-300 text-slate-900' : 'bg-slate-950 border-slate-700 text-white'
                  }`}
                />
              </div>
              <div>
                <label className="text-[10px] font-bold uppercase text-slate-500">Responsable de Turno</label>
                <input
                  type="text"
                  value={openedByInput}
                  onChange={e => setOpenedByInput(e.target.value)}
                  className={`w-full mt-1 px-3 py-2 rounded-xl border text-sm font-bold ${
                    isLight ? 'bg-slate-50 border-slate-300 text-slate-900' : 'bg-slate-950 border-slate-700 text-white'
                  }`}
                />
              </div>
            </div>
            <button
              type="submit"
              className="px-5 py-2.5 rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white font-black text-xs shadow-lg shadow-emerald-600/20 cursor-pointer"
            >
              Abrir Turno de Caja
            </button>
          </form>
        </div>
      ) : (
        <div className="space-y-5">
          {/* KPIs en vivo del Turno Abierto */}
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
            <div className={`p-4 rounded-2xl border ${isLight ? 'bg-white border-slate-200' : 'bg-slate-900/60 border-slate-800'}`}>
              <span className="text-[10px] font-bold uppercase text-slate-500">Fondo Inicial</span>
              <div className="text-xl font-black font-mono mt-1">S/ {activeCashShift.openingCash.toFixed(2)}</div>
              <span className="text-[10px] text-slate-500">{activeCashShift.openedBy}</span>
            </div>

            <div className={`p-4 rounded-2xl border ${isLight ? 'bg-white border-slate-200' : 'bg-slate-900/60 border-slate-800'}`}>
              <span className="text-[10px] font-bold uppercase text-slate-500">Ventas Efectivo</span>
              <div className="text-xl font-black font-mono mt-1 text-emerald-600 dark:text-emerald-400">
                S/ {liveMetrics.salesCash.toFixed(2)}
              </div>
              <span className="text-[10px] text-slate-500">{liveMetrics.ticketsCount} tickets turno</span>
            </div>

            <div className={`p-4 rounded-2xl border ${isLight ? 'bg-white border-slate-200' : 'bg-slate-900/60 border-slate-800'}`}>
              <span className="text-[10px] font-bold uppercase text-slate-500">Yape / Plin</span>
              <div className="text-xl font-black font-mono mt-1 text-purple-600 dark:text-purple-400">
                S/ {liveMetrics.salesYapePlin.toFixed(2)}
              </div>
              <span className="text-[10px] text-slate-500">Transferencia QR</span>
            </div>

            <div className={`p-4 rounded-2xl border ${isLight ? 'bg-white border-slate-200' : 'bg-slate-900/60 border-slate-800'}`}>
              <span className="text-[10px] font-bold uppercase text-slate-500">Tarjeta POS</span>
              <div className="text-xl font-black font-mono mt-1 text-blue-600 dark:text-blue-400">
                S/ {liveMetrics.salesTarjeta.toFixed(2)}
              </div>
              <span className="text-[10px] text-slate-500">Débito / Crédito</span>
            </div>

            <div className={`p-4 rounded-2xl border ${isLight ? 'bg-emerald-50 border-emerald-300' : 'bg-emerald-950/30 border-emerald-500/40'}`}>
              <span className="text-[10px] font-bold uppercase text-emerald-700 dark:text-emerald-300">Efectivo Esperado</span>
              <div className="text-2xl font-black font-mono mt-1 text-emerald-700 dark:text-emerald-300">
                S/ {liveMetrics.expectedCash.toFixed(2)}
              </div>
              <span className="text-[10px] text-slate-500">
                +{liveMetrics.inflows.toFixed(0)} ing / -{liveMetrics.outflows.toFixed(0)} egr
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {/* Movimientos de Caja Chica */}
            <div className={`p-5 rounded-3xl border space-y-4 ${isLight ? 'bg-white border-slate-200' : 'bg-slate-900/60 border-slate-800'}`}>
              <h3 className="text-sm font-black flex items-center gap-2">
                <Wallet className="w-4 h-4 text-amber-500" />
                <span>Movimientos de Caja Chica (Egresos / Ingresos)</span>
              </h3>

              <form onSubmit={handleAddMovement} className="space-y-2.5">
                <div className="grid grid-cols-3 gap-2">
                  <select
                    value={movType}
                    onChange={e => setMovType(e.target.value as 'egreso' | 'ingreso')}
                    className={`px-3 py-2 rounded-xl border text-xs font-bold ${
                      isLight ? 'bg-slate-50 border-slate-300 text-slate-900' : 'bg-slate-950 border-slate-700 text-white'
                    }`}
                  >
                    <option value="egreso">Egreso (-)</option>
                    <option value="ingreso">Ingreso (+)</option>
                  </select>
                  <input
                    type="number"
                    min="0.10"
                    step="0.10"
                    value={movAmount}
                    onChange={e => setMovAmount(e.target.value)}
                    placeholder="Monto S/"
                    className={`px-3 py-2 rounded-xl border text-xs font-mono font-bold ${
                      isLight ? 'bg-slate-50 border-slate-300 text-slate-900' : 'bg-slate-950 border-slate-700 text-white'
                    }`}
                  />
                  <button
                    type="submit"
                    className="px-3 py-2 rounded-xl bg-amber-600 hover:bg-amber-500 text-white font-black text-xs cursor-pointer"
                  >
                    Registrar
                  </button>
                </div>
                <input
                  type="text"
                  value={movReason}
                  onChange={e => setMovReason(e.target.value)}
                  placeholder="Motivo (ej. Compra bolsa de hielo, sencillo para vuelto...)"
                  className={`w-full px-3 py-2 rounded-xl border text-xs font-semibold ${
                    isLight ? 'bg-slate-50 border-slate-300 text-slate-900' : 'bg-slate-950 border-slate-700 text-white'
                  }`}
                />
              </form>

              <div className="space-y-1.5 max-h-48 overflow-y-auto">
                {(activeCashShift.movements || []).length === 0 ? (
                  <p className="text-xs text-slate-500">Sin movimientos manuales en este turno.</p>
                ) : (
                  activeCashShift.movements.map(m => (
                    <div
                      key={m.id}
                      className={`p-2.5 rounded-xl border flex items-center justify-between text-xs ${
                        isLight ? 'bg-slate-50 border-slate-200' : 'bg-slate-950/60 border-slate-800'
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        {m.type === 'ingreso' ? (
                          <PlusCircle className="w-4 h-4 text-emerald-500 shrink-0" />
                        ) : (
                          <MinusCircle className="w-4 h-4 text-rose-500 shrink-0" />
                        )}
                        <div>
                          <div className="font-bold">{m.reason}</div>
                          <div className="text-[10px] text-slate-500">
                            {new Date(m.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                          </div>
                        </div>
                      </div>
                      <span
                        className={`font-mono font-black ${
                          m.type === 'ingreso' ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        {m.type === 'ingreso' ? '+' : '-'} S/ {m.amount.toFixed(2)}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>

            {/* Cierre y Arqueo Z */}
            <div className={`p-5 rounded-3xl border space-y-4 ${isLight ? 'bg-white border-slate-200' : 'bg-slate-900/60 border-slate-800'}`}>
              <h3 className="text-sm font-black flex items-center gap-2">
                <Lock className="w-4 h-4 text-rose-500" />
                <span>Cierre de Caja & Arqueo Z</span>
              </h3>

              {billingSummary && billingSummary.totalIssues > 0 && (
                <div className="p-3 rounded-2xl bg-amber-50 border border-amber-300 text-amber-900 text-xs flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <div>
                    <div className="font-black">Comprobantes SUNAT con atención pendiente ({billingSummary.totalIssues})</div>
                    <div className="text-[11px] text-amber-800 mt-0.5">
                      {billingSummary.pendingCount > 0 && `${billingSummary.pendingCount} en cola offline • `}
                      {billingSummary.observedCount > 0 && `${billingSummary.observedCount} observado(s) • `}
                      {billingSummary.rejectedCount > 0 && `${billingSummary.rejectedCount} rechazado(s)`}
                      . Revisa el módulo Facturación Electrónica (SUNAT) antes o después del cierre.
                    </div>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-[10px] font-bold uppercase text-slate-500">Efectivo Contado Físicamente (S/)</label>
                  <input
                    type="number"
                    min="0"
                    step="0.50"
                    value={countedCashInput}
                    onChange={e => setCountedCashInput(e.target.value)}
                    placeholder={liveMetrics.expectedCash.toFixed(2)}
                    className={`w-full mt-1 px-3 py-2 rounded-xl border text-base font-mono font-black ${
                      isLight ? 'bg-slate-50 border-slate-300 text-slate-900' : 'bg-slate-950 border-slate-700 text-white'
                    }`}
                  />
                </div>
                <div className="flex flex-col justify-end">
                  <span className="text-[10px] font-bold uppercase text-slate-500">Diferencia de Arqueo</span>
                  <div
                    className={`text-xl font-black font-mono flex items-center gap-1.5 mt-1 ${
                      Math.abs(liveDiff) < 0.01
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : liveDiff > 0
                        ? 'text-cyan-600 dark:text-cyan-400'
                        : 'text-rose-600 dark:text-rose-400'
                    }`}
                  >
                    {Math.abs(liveDiff) < 0.01 ? (
                      <>
                        <CheckCircle2 className="w-5 h-5" />
                        <span>Cuadrado (S/ 0.00)</span>
                      </>
                    ) : (
                      <>
                        <AlertTriangle className="w-5 h-5" />
                        <span>{liveDiff > 0 ? `Sobrante +S/ ${liveDiff.toFixed(2)}` : `Faltante -S/ ${Math.abs(liveDiff).toFixed(2)}`}</span>
                      </>
                    )}
                  </div>
                </div>
              </div>

              <input
                type="text"
                value={closeNotes}
                onChange={e => setCloseNotes(e.target.value)}
                placeholder="Observaciones de cierre (opcional)..."
                className={`w-full px-3 py-2 rounded-xl border text-xs font-semibold ${
                  isLight ? 'bg-slate-50 border-slate-300 text-slate-900' : 'bg-slate-950 border-slate-700 text-white'
                }`}
              />

              <button
                type="button"
                onClick={handleCloseShift}
                className="w-full py-3 rounded-2xl bg-rose-600 hover:bg-rose-500 text-white font-black text-xs shadow-lg shadow-rose-600/20 cursor-pointer"
              >
                Cerrar Turno de Caja (Generar Reporte Z)
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Reporte Z recién cerrado */}
      {lastClosedReport && (
        <div
          className={`p-5 rounded-3xl border space-y-2 ${
            isLight ? 'bg-blue-50 border-blue-200' : 'bg-blue-950/30 border-blue-800/50'
          }`}
        >
          <div className="flex items-center justify-between">
            <h4 className="font-black text-sm">
              Reporte Z • {companyConfig.tradeName} ({new Date(lastClosedReport.closedAt || Date.now()).toLocaleString()})
            </h4>
            <button
              type="button"
              onClick={() => window.print()}
              className="px-3 py-1.5 rounded-xl bg-slate-900 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Imprimir Reporte Z</span>
            </button>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs font-mono">
            <div>Efectivo Esperado: <b>S/ {(lastClosedReport.expectedCash || 0).toFixed(2)}</b></div>
            <div>Efectivo Contado: <b>S/ {(lastClosedReport.countedCash || 0).toFixed(2)}</b></div>
            <div>Yape/Plin: <b>S/ {(lastClosedReport.expectedYapePlin || 0).toFixed(2)}</b></div>
            <div>Tarjeta: <b>S/ {(lastClosedReport.expectedTarjeta || 0).toFixed(2)}</b></div>
          </div>
          <div className="pt-2 border-t border-blue-200 text-xs font-bold text-emerald-800 flex items-center gap-1.5">
            <Database className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
            <span>
              Respaldo cifrado automático de cierre generado en <code className="font-mono">data/backups/auto_z_*.sqlite</code>.
            </span>
          </div>
        </div>
      )}

      {/* Historial de Turnos Cerrados */}
      {closedShifts.length > 0 && (
        <div className={`p-5 rounded-3xl border space-y-3 ${isLight ? 'bg-white border-slate-200' : 'bg-slate-900/60 border-slate-800'}`}>
          <h3 className="text-sm font-black">Historial de Cierres de Caja</h3>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="text-[10px] uppercase text-slate-500 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="py-2 px-2">Apertura / Cierre</th>
                  <th className="py-2 px-2">Responsable</th>
                  <th className="py-2 px-2 text-right">Inicial</th>
                  <th className="py-2 px-2 text-right">Esp. Efectivo</th>
                  <th className="py-2 px-2 text-right">Contado</th>
                  <th className="py-2 px-2 text-right">Yape / Tarj.</th>
                  <th className="py-2 px-2 text-right">Diferencia</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {closedShifts.slice(0, 15).map(sh => (
                  <tr key={sh.id}>
                    <td className="py-2 px-2 font-mono text-[11px]">
                      {new Date(sh.openedAt).toLocaleDateString()} {new Date(sh.openedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      {sh.closedAt ? ` → ${new Date(sh.closedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : ''}
                    </td>
                    <td className="py-2 px-2 font-bold">{sh.closedBy || sh.openedBy}</td>
                    <td className="py-2 px-2 text-right font-mono">S/ {sh.openingCash.toFixed(2)}</td>
                    <td className="py-2 px-2 text-right font-mono">S/ {(sh.expectedCash || 0).toFixed(2)}</td>
                    <td className="py-2 px-2 text-right font-mono font-bold">S/ {(sh.countedCash || 0).toFixed(2)}</td>
                    <td className="py-2 px-2 text-right font-mono">
                      S/ {((sh.expectedYapePlin || 0) + (sh.expectedTarjeta || 0)).toFixed(2)}
                    </td>
                    <td
                      className={`py-2 px-2 text-right font-mono font-black ${
                        Math.abs(sh.difference || 0) < 0.01
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : (sh.difference || 0) > 0
                          ? 'text-cyan-600 dark:text-cyan-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {(sh.difference || 0) >= 0 ? `+S/ ${(sh.difference || 0).toFixed(2)}` : `-S/ ${Math.abs(sh.difference || 0).toFixed(2)}`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
