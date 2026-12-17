import React, { useEffect, useState } from 'react';
import { AlertTriangle, RefreshCw, CheckCircle2, X } from 'lucide-react';
import {
  probeCorrelativesApi,
  confirmCorrelativesApi,
  type CorrelativeProbeItemDto
} from '../services/apiService';

export interface CorrelativeResyncModalProps {
  isOpen: boolean;
  onClose: () => void;
  onResynced: () => void;
  canEditFiscal: boolean;
}

export const CorrelativeResyncModal: React.FC<CorrelativeResyncModalProps> = ({
  isOpen,
  onClose,
  onResynced,
  canEditFiscal
}) => {
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [probes, setProbes] = useState<CorrelativeProbeItemDto[]>([]);
  const [confirmedMap, setConfirmedMap] = useState<Record<string, number>>({});
  const [reason, setReason] = useState('Resincronización post-restauración de respaldo');
  const [error, setError] = useState<string | null>(null);

  const runProbe = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await probeCorrelativesApi();
      setProbes(res.probes);
      const initial: Record<string, number> = {};
      for (const p of res.probes) {
        initial[p.seriesId] = p.suggestedCorrelative;
      }
      setConfirmedMap(initial);
    } catch (err: any) {
      setError(err?.message || 'No se pudo consultar el estado de correlativos.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen && canEditFiscal) {
      void runProbe();
    }
  }, [isOpen, canEditFiscal]);

  if (!isOpen) return null;

  const handleConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEditFiscal) return;
    setSaving(true);
    setError(null);
    try {
      const adjustments = probes.map(p => ({
        seriesId: p.seriesId,
        confirmedCorrelative: Number(confirmedMap[p.seriesId] ?? p.suggestedCorrelative)
      }));
      await confirmCorrelativesApi(adjustments, reason.trim() || 'Resincronización técnica');
      onResynced();
      onClose();
    } catch (err: any) {
      setError(err?.message || 'Error al confirmar los correlativos.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/75 backdrop-blur-sm z-50 flex items-center justify-center p-4">
      <div className="bg-white text-slate-900 border border-slate-300 rounded-3xl p-5 max-w-2xl w-full max-h-[92vh] overflow-y-auto shadow-2xl space-y-4">
        <div className="flex items-start justify-between pb-3 border-b border-slate-200">
          <div className="flex items-start gap-2.5">
            <div className="w-10 h-10 rounded-2xl bg-rose-100 text-rose-600 flex items-center justify-center shrink-0">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <div>
              <span className="text-[10px] font-mono uppercase font-bold text-rose-600">
                Cuarentena Fiscal Activa
              </span>
              <h3 className="text-base font-black">
                Asistente de Resincronización de Correlativos Post-Backup
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Compara el respaldo restaurado con el archivo local de alto nivel y APISUNAT para evitar duplicar números ya enviados.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 flex items-center justify-center"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {error && (
          <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-bold">
            {error}
          </div>
        )}

        {!canEditFiscal ? (
          <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 text-amber-900 text-xs font-bold">
            Solo un usuario con rol MASTER_TECH puede ejecutar el sondeo y levantar la cuarentena fiscal.
          </div>
        ) : loading ? (
          <div className="py-10 flex items-center justify-center gap-2 text-xs font-bold text-slate-600">
            <RefreshCw className="w-4 h-4 animate-spin text-orange-500" />
            <span>Sondeando correlativos en highwater local y APISUNAT...</span>
          </div>
        ) : (
          <form onSubmit={e => void handleConfirm(e)} className="space-y-4">
            <div className="overflow-x-auto border border-slate-200 rounded-2xl">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-100 text-[10px] uppercase font-extrabold text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="px-3 py-2">Serie</th>
                    <th className="px-3 py-2 text-right">Backup</th>
                    <th className="px-3 py-2 text-right">Highwater</th>
                    <th className="px-3 py-2 text-right">APISUNAT</th>
                    <th className="px-3 py-2 text-right">Correlativo Seguro</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {probes.map(p => (
                    <tr key={p.seriesId}>
                      <td className="px-3 py-2 font-mono font-black">
                        {p.series} <span className="text-[10px] text-slate-500 font-sans">(Tipo {p.docType})</span>
                      </td>
                      <td className="px-3 py-2 text-right font-mono">{p.backupCorrelative}</td>
                      <td className="px-3 py-2 text-right font-mono font-bold text-amber-700">
                        {p.highwaterCorrelative}
                      </td>
                      <td className="px-3 py-2 text-right font-mono">
                        {p.probedLastIssued !== null ? (
                          <span className="font-bold text-emerald-700">{p.probedLastIssued}</span>
                        ) : (
                          <span className="text-[10px] text-slate-400">{p.probeStatus}</span>
                        )}
                      </td>
                      <td className="px-3 py-2 text-right">
                        <input
                          type="number"
                          min={p.backupCorrelative}
                          required
                          value={confirmedMap[p.seriesId] ?? p.suggestedCorrelative}
                          onChange={e =>
                            setConfirmedMap(prev => ({
                              ...prev,
                              [p.seriesId]: Math.max(p.backupCorrelative, Number(e.target.value) || 0)
                            }))
                          }
                          className="w-24 px-2 py-1 rounded-lg border border-slate-300 bg-white text-right font-mono font-black text-xs"
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div>
              <label className="text-[10px] font-bold uppercase text-slate-500">Motivo / Registro de Auditoría</label>
              <input
                type="text"
                value={reason}
                onChange={e => setReason(e.target.value)}
                className="w-full mt-1 px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
              <button
                type="button"
                disabled={saving}
                onClick={() => void runProbe()}
                className="px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Re-sondear</span>
              </button>

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving || probes.length === 0}
                  className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-black text-xs shadow flex items-center gap-1.5 cursor-pointer"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>{saving ? 'Confirmando...' : 'Confirmar Correlativos y Levantar Cuarentena'}</span>
                </button>
              </div>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
