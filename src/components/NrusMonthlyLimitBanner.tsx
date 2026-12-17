import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, ShieldAlert, TrendingUp } from 'lucide-react';
import {
  fetchNrusMonthlySummaryApi,
  socket,
  type NrusMonthlySummaryDto
} from '../services/apiService';

interface NrusMonthlyLimitBannerProps {
  isLight: boolean;
  compact?: boolean;
  className?: string;
}

export const NrusMonthlyLimitBanner: React.FC<NrusMonthlyLimitBannerProps> = ({
  isLight,
  compact = false,
  className = ''
}) => {
  const [summary, setSummary] = useState<NrusMonthlySummaryDto | null>(null);

  const loadSummary = useCallback(async () => {
    try {
      const data = await fetchNrusMonthlySummaryApi();
      setSummary(data);
    } catch {
      // Silencioso en caso de sesión expirada o falta de permisos
    }
  }, []);

  useEffect(() => {
    void loadSummary();
    const handleRefresh = () => {
      void loadSummary();
    };
    socket.on('billing:document-updated', handleRefresh);
    socket.on('fiscal:updated', handleRefresh);
    return () => {
      socket.off('billing:document-updated', handleRefresh);
      socket.off('fiscal:updated', handleRefresh);
    };
  }, [loadSummary]);

  if (!summary || summary.taxRegime !== 'NRUS') {
    return null;
  }

  const pct = Math.min(100, Math.max(0, summary.percentUsed));
  const isCritical = summary.alertLevel === 'CRITICAL_90' || summary.alertLevel === 'EXCEEDED';
  const isWarning = summary.alertLevel === 'WARNING_85';

  if (compact) {
    const toneClass = isCritical
      ? isLight
        ? 'bg-rose-50 border-rose-300 text-rose-800'
        : 'bg-rose-500/15 border-rose-500/40 text-rose-300'
      : isWarning
      ? isLight
        ? 'bg-amber-50 border-amber-300 text-amber-800'
        : 'bg-amber-500/15 border-amber-500/40 text-amber-300'
      : isLight
      ? 'bg-slate-100 border-slate-300 text-slate-700'
      : 'bg-slate-800/80 border-slate-700 text-slate-300';

    return (
      <div
        title={`Tope Nuevo RUS Cat. ${summary.category} (${summary.month}): Ventas S/ ${summary.monthlySales.toFixed(2)} | Compras S/ ${summary.monthlyPurchases.toFixed(2)} | Tope S/ ${summary.limit.toFixed(2)}`}
        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl border text-[11px] font-black ${toneClass} ${className}`}
      >
        {isCritical ? (
          <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
        ) : isWarning ? (
          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
        ) : (
          <TrendingUp className="w-3.5 h-3.5 shrink-0" />
        )}
        <span>
          NRUS Cat.{summary.category}: S/ {summary.governingAmount.toFixed(0)} / {summary.limit.toFixed(0)} ({summary.percentUsed.toFixed(0)}%)
        </span>
      </div>
    );
  }

  const containerTone = isCritical
    ? isLight
      ? 'bg-rose-50 border-rose-300 text-rose-900'
      : 'bg-rose-500/10 border-rose-500/35 text-rose-200'
    : isWarning
    ? isLight
      ? 'bg-amber-50 border-amber-300 text-amber-900'
      : 'bg-amber-500/10 border-amber-500/35 text-amber-200'
    : isLight
    ? 'bg-white border-slate-200 text-slate-900'
    : 'bg-slate-900/70 border-slate-800 text-slate-100';

  const barColor = isCritical
    ? 'bg-rose-500'
    : isWarning
    ? 'bg-amber-500'
    : 'bg-emerald-500';

  return (
    <div className={`rounded-2xl border p-4 shadow-sm ${containerTone} ${className}`}>
      <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
        <div className="flex items-center gap-2">
          {isCritical ? (
            <ShieldAlert className="w-5 h-5 text-rose-500 shrink-0" />
          ) : isWarning ? (
            <AlertTriangle className="w-5 h-5 text-amber-500 shrink-0" />
          ) : (
            <TrendingUp className="w-5 h-5 text-emerald-500 shrink-0" />
          )}
          <div>
            <p className="text-xs font-black uppercase tracking-wider">
              Control Mensual Nuevo RUS — Categoría {summary.category} (Tope S/ {summary.limit.toFixed(2)})
            </p>
            <p className="text-[11px] opacity-80 font-semibold">
              Mes {summary.month}: Ventas S/ {summary.monthlySales.toFixed(2)} · Compras S/ {summary.monthlyPurchases.toFixed(2)} · Mayor determinante: S/ {summary.governingAmount.toFixed(2)}
            </p>
          </div>
        </div>
        <div className="text-right">
          <span className="text-sm font-black">{summary.percentUsed.toFixed(1)}%</span>
          <p className="text-[10px] font-bold uppercase opacity-75">
            {summary.alertLevel === 'EXCEEDED'
              ? 'TOPE SUPERADO'
              : summary.alertLevel === 'CRITICAL_90'
              ? 'ALERTA CRÍTICA >= 90%'
              : summary.alertLevel === 'WARNING_85'
              ? 'ADVERTENCIA >= 85%'
              : 'DENTRO DE LÍMITE'}
          </p>
        </div>
      </div>

      <div className={`w-full h-2.5 rounded-full overflow-hidden ${isLight ? 'bg-slate-200' : 'bg-slate-800'}`}>
        <div
          className={`h-full transition-all duration-300 ${barColor}`}
          style={{ width: `${pct}%` }}
        />
      </div>

      {(isWarning || isCritical) && (
        <p className="mt-2 text-[11px] font-bold">
          {summary.alertLevel === 'EXCEEDED'
            ? 'Has superado el tope mensual de tu categoría NRUS. Coordina con tu contador el cambio de categoría o pase a RER/MYPE.'
            : 'Estás cerca del límite mensual del Nuevo RUS (ventas o compras). Evalúa tus emisiones y adquisiciones del mes.'}
        </p>
      )}
    </div>
  );
};
