import React, { useCallback, useEffect, useState } from 'react';
import {
  FileCheck2,
  Lock,
  Save,
  Wifi,
  Plus,
  Trash2,
  Edit3,
  AlertTriangle,
  CheckCircle2,
  RefreshCw,
  KeyRound
} from 'lucide-react';
import {
  fetchFiscalAdminConfigApi,
  saveFiscalAdminConfigApi,
  createFiscalSeriesApi,
  updateFiscalSeriesApi,
  deleteFiscalSeriesApi,
  testFiscalConnectionApi,
  lookupPadronCustomerApi,
  DEFAULT_FISCAL_FEATURE_FLAGS,
  type AllSeriesDocType,
  type BillingMode,
  type BillingProviderCode,
  type DocumentSeriesDto,
  type FiscalConfigDto,
  type FiscalEnvironment,
  type FiscalFeatureFlags,
  type PadronProviderCode,
  type TaxRegime
} from '../services/apiService';

function igvForRegime(regime: TaxRegime): number {
  if (regime === 'MYPE_RESTAURANTE') return 0.105;
  if (regime === 'NRUS') return 0;
  return 0.18;
}
import { CorrelativeResyncModal } from './CorrelativeResyncModal';

const DOC_TYPE_LABELS: Record<AllSeriesDocType, string> = {
  '00': '00 — Nota de Venta Interna',
  '03': '03 — Boleta Electrónica',
  '01': '01 — Factura Electrónica',
  '07': '07 — Nota de Crédito',
  '08': '08 — Nota de Débito',
  '09': '09 — Guía de Remisión Remitente'
};

export interface FiscalSettingsPanelProps {
  isLight: boolean;
}

export const FiscalSettingsPanel: React.FC<FiscalSettingsPanelProps> = ({ isLight }) => {
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [canEditFiscal, setCanEditFiscal] = useState(false);
  const [config, setConfig] = useState<FiscalConfigDto | null>(null);
  const [series, setSeries] = useState<DocumentSeriesDto[]>([]);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Formulario fiscal
  const [ruc, setRuc] = useState('');
  const [razonSocial, setRazonSocial] = useState('');
  const [nombreComercial, setNombreComercial] = useState('');
  const [direccionFiscal, setDireccionFiscal] = useState('');
  const [ubigeo, setUbigeo] = useState('');
  const [taxRegime, setTaxRegime] = useState<TaxRegime>('GENERAL');
  const [igvRate, setIgvRate] = useState<number>(0.18);
  const [billingMode, setBillingMode] = useState<BillingMode>('INTERNAL_ONLY');
  const [providerCode, setProviderCode] = useState<BillingProviderCode>('NULL');
  const [environment, setEnvironment] = useState<FiscalEnvironment>('SANDBOX');
  const [apiUrl, setApiUrl] = useState('');
  const [newApiToken, setNewApiToken] = useState('');
  const [padronProvider, setPadronProvider] = useState<PadronProviderCode>('LOCAL_ONLY');
  const [newPadronToken, setNewPadronToken] = useState('');
  const [featureFlags, setFeatureFlags] = useState<FiscalFeatureFlags>({ ...DEFAULT_FISCAL_FEATURE_FLAGS });
  const [allowInternalTicketRoles, setAllowInternalTicketRoles] = useState<string[]>(['admin', 'master_tech']);
  const [nrusCategory, setNrusCategory] = useState<1 | 2>(1);

  // Nueva serie
  const [newSeriesDocType, setNewSeriesDocType] = useState<AllSeriesDocType>('03');
  const [newSeriesCode, setNewSeriesCode] = useState('');
  const [newSeriesCorrelative, setNewSeriesCorrelative] = useState('0');

  // Renombrar serie (solo si currentCorrelative === 0)
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renamingCode, setRenamingCode] = useState('');

  // Modal resincronización
  const [showResyncModal, setShowResyncModal] = useState(false);

  // Autocompletado de RUC Emisor desde Padrón / Caché local
  const [rucLookupBusy, setRucLookupBusy] = useState(false);
  const [rucLookupHint, setRucLookupHint] = useState<{
    tone: 'emerald' | 'sky' | 'amber' | 'slate';
    text: string;
  } | null>(null);

  const loadFiscalData = useCallback(async () => {
    setLoading(true);
    try {
      const data = await fetchFiscalAdminConfigApi();
      setCanEditFiscal(Boolean(data.canEditFiscal));
      setSeries(data.series || []);
      if (data.config) {
        setConfig(data.config);
        setRuc(data.config.ruc || '');
        setRazonSocial(data.config.razonSocial || '');
        setNombreComercial(data.config.nombreComercial || '');
        setDireccionFiscal(data.config.direccionFiscal || '');
        setUbigeo(data.config.ubigeo || '150101');
        const loadedRegime: TaxRegime = data.config.taxRegime || 'GENERAL';
        setTaxRegime(loadedRegime);
        setIgvRate(Number(data.config.igvRate ?? igvForRegime(loadedRegime)));
        setBillingMode(data.config.billingMode || 'INTERNAL_ONLY');
        setProviderCode(data.config.providerCode || 'NULL');
        setEnvironment(data.config.environment || 'SANDBOX');
        setApiUrl(data.config.apiUrl || '');
        setPadronProvider(data.config.padronProvider || 'LOCAL_ONLY');
        setFeatureFlags({ ...DEFAULT_FISCAL_FEATURE_FLAGS, ...(data.config.featureFlags || {}) });
        setAllowInternalTicketRoles(
          Array.isArray(data.config.allowInternalTicketRoles)
            ? data.config.allowInternalTicketRoles
            : ['admin', 'master_tech']
        );
        setNrusCategory(data.config.nrusCategory === 2 ? 2 : 1);
      }
    } catch (err: any) {
      setNotice({ type: 'err', text: err?.message || 'Error al cargar configuración fiscal.' });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadFiscalData();
  }, [loadFiscalData]);

  const handleEmitterRucLookup = useCallback(
    async (targetRuc: string, forceRefresh = false) => {
      if (!canEditFiscal || !/^\d{11}$/.test(targetRuc)) return;
      setRucLookupBusy(true);
      try {
        const res = await lookupPadronCustomerApi('6', targetRuc, forceRefresh);
        if (res.found && res.name) {
          setRazonSocial(res.name);
          setNombreComercial(prev => (!prev.trim() ? res.name : prev));
          if (res.address?.trim()) {
            setDireccionFiscal(res.address.trim());
          }
          if (res.ubigeo && /^\d{6}$/.test(res.ubigeo)) {
            setUbigeo(res.ubigeo);
          }

          const originLabel =
            res.source === 'CACHE'
              ? 'Caché verificada'
              : res.source === 'PADRON_API'
              ? 'Padrón SUNAT'
              : 'Historial local';
          const statusNorm = (res.status || '').toUpperCase();
          const condNorm = (res.condition || '').toUpperCase();
          const hasWarning =
            (statusNorm && statusNorm !== 'ACTIVO') || (condNorm && condNorm !== 'HABIDO');

          if (hasWarning) {
            const detail = [res.status, res.condition].filter(Boolean).join(' • ');
            setRucLookupHint({
              tone: 'amber',
              text: `${originLabel}: Contribuyente ${detail}. Verifica antes de emitir.`
            });
          } else {
            const detail = [res.status, res.condition].filter(Boolean).join(' • ');
            setRucLookupHint({
              tone: res.source === 'LOCAL_HISTORY' ? 'sky' : 'emerald',
              text: detail ? `${originLabel} (${detail})` : `${originLabel}: datos completados.`
            });
          }
        } else {
          setRucLookupHint({
            tone: 'slate',
            text: res.message || 'RUC no encontrado en padrón/caché. Completa los datos manualmente.'
          });
        }
      } catch (err: any) {
        setRucLookupHint({
          tone: 'amber',
          text: err?.message || 'No se pudo consultar el RUC. Puedes completar los campos manualmente.'
        });
      } finally {
        setRucLookupBusy(false);
      }
    },
    [canEditFiscal]
  );

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEditFiscal) return;
    setBusy(true);
    setNotice(null);
    try {
      const res = await saveFiscalAdminConfigApi({
        ruc: ruc.trim(),
        razonSocial: razonSocial.trim(),
        nombreComercial: nombreComercial.trim(),
        direccionFiscal: direccionFiscal.trim(),
        ubigeo: ubigeo.trim(),
        taxRegime,
        igvRate,
        billingMode,
        providerCode,
        environment,
        apiUrl: apiUrl.trim(),
        padronProvider,
        featureFlags,
        allowInternalTicketRoles,
        nrusCategory,
        ...(newApiToken.trim() ? { apiToken: newApiToken.trim() } : {}),
        ...(newPadronToken.trim() ? { padronToken: newPadronToken.trim() } : {})
      });
      setConfig(res.config);
      setNewApiToken('');
      setNewPadronToken('');
      setNotice({
        type: 'ok',
        text: 'Configuración fiscal y parámetros SUNAT guardados y cifrados correctamente.'
      });
    } catch (err: any) {
      setNotice({ type: 'err', text: err?.message || 'Error guardando configuración fiscal.' });
    } finally {
      setBusy(false);
    }
  };

  const handleTestConnection = async () => {
    setBusy(true);
    setNotice(null);
    try {
      const res = await testFiscalConnectionApi();
      setNotice({
        type: res.ok ? 'ok' : 'err',
        text: res.message || res.error || 'Prueba completada.'
      });
    } catch (err: any) {
      setNotice({ type: 'err', text: err?.message || 'Error probando conexión con proveedor SUNAT.' });
    } finally {
      setBusy(false);
    }
  };

  const handleCreateSeries = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEditFiscal) return;
    const code = newSeriesCode.trim().toUpperCase();
    const initialNum = Number(newSeriesCorrelative) || 0;
    setBusy(true);
    setNotice(null);
    try {
      await createFiscalSeriesApi({
        docType: newSeriesDocType,
        series: code,
        currentCorrelative: initialNum,
        active: true
      });
      setNewSeriesCode('');
      setNewSeriesCorrelative('0');
      setNotice({ type: 'ok', text: `Serie ${code} registrada (correlativo inicial: ${initialNum}).` });
      await loadFiscalData();
    } catch (err: any) {
      setNotice({ type: 'err', text: err?.message || 'No se pudo crear la serie.' });
    } finally {
      setBusy(false);
    }
  };

  const handleToggleSeriesActive = async (s: DocumentSeriesDto) => {
    if (!canEditFiscal) return;
    setBusy(true);
    setNotice(null);
    try {
      await updateFiscalSeriesApi(s.id, { active: !s.active });
      await loadFiscalData();
    } catch (err: any) {
      setNotice({ type: 'err', text: err?.message || 'Error actualizando serie.' });
    } finally {
      setBusy(false);
    }
  };

  const handleRenameSeries = async (s: DocumentSeriesDto) => {
    if (!canEditFiscal || s.currentCorrelative > 0) return;
    const code = renamingCode.trim().toUpperCase();
    if (!/^[A-Z0-9]{4}$/.test(code)) {
      setNotice({ type: 'err', text: 'La serie debe tener exactamente 4 caracteres alfanuméricos (ej. B002).' });
      return;
    }
    setBusy(true);
    setNotice(null);
    try {
      await updateFiscalSeriesApi(s.id, { series: code });
      setRenamingId(null);
      setRenamingCode('');
      await loadFiscalData();
      setNotice({ type: 'ok', text: `Serie renombrada a ${code}.` });
    } catch (err: any) {
      setNotice({ type: 'err', text: err?.message || 'No se pudo renombrar la serie.' });
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteSeries = async (s: DocumentSeriesDto) => {
    if (!canEditFiscal || s.currentCorrelative > 0) return;
    if (!window.confirm(`¿Eliminar la serie ${s.series}?`)) return;
    setBusy(true);
    setNotice(null);
    try {
      await deleteFiscalSeriesApi(s.id);
      await loadFiscalData();
      setNotice({ type: 'ok', text: `Serie ${s.series} eliminada.` });
    } catch (err: any) {
      setNotice({ type: 'err', text: err?.message || 'No se pudo eliminar la serie.' });
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return (
      <div className="py-12 flex items-center justify-center gap-2 text-xs font-bold text-slate-500">
        <RefreshCw className="w-4 h-4 animate-spin text-amber-500" />
        <span>Cargando configuración fiscal y series SUNAT...</span>
      </div>
    );
  }

  return (
    <div className="space-y-5 max-w-6xl">
      {!canEditFiscal && (
        <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-200 text-amber-900 text-xs font-bold flex items-center gap-2.5">
          <Lock className="w-4 h-4 text-amber-600 shrink-0" />
          <span>
            Modo solo lectura: la configuración fiscal, tasas de IGV, series y credenciales API SUNAT están protegidas y son administradas exclusivamente por <b>Soporte Técnico (MASTER_TECH)</b>.
          </span>
        </div>
      )}

      {config?.needsCorrelativeResync && (
        <div className="p-4 rounded-2xl bg-rose-50 border border-rose-300 text-rose-900 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
            <div>
              <div className="text-xs font-black uppercase">Cuarentena Fiscal Activa (Post-Restauración de Backup)</div>
              <p className="text-xs text-rose-800 mt-0.5">
                La emisión de Boletas y Facturas SUNAT está bloqueada temporalmente para evitar correlativos duplicados hasta completar la resincronización técnica.
              </p>
            </div>
          </div>
          {canEditFiscal && (
            <button
              type="button"
              onClick={() => setShowResyncModal(true)}
              className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-black text-xs shadow cursor-pointer"
            >
              Abrir Asistente de Resincronización
            </button>
          )}
        </div>
      )}

      {notice && (
        <div
          className={`p-3.5 rounded-2xl border text-xs font-bold flex items-center gap-2 ${
            notice.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          {notice.type === 'ok' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          ) : (
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
          )}
          <span>{notice.text}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Columna izquierda: Datos fiscales + Proveedor APISUNAT */}
        <form
          onSubmit={e => void handleSaveConfig(e)}
          className={`lg:col-span-7 rounded-3xl border p-5 space-y-4 shadow-sm ${
            isLight ? 'bg-white border-slate-200' : 'bg-slate-900 border-slate-800'
          }`}
        >
          <div className="flex items-center justify-between pb-3 border-b border-slate-200">
            <div>
              <h3 className="font-black text-base flex items-center gap-2">
                <FileCheck2 className="w-4 h-4 text-orange-500" />
                <span>Parámetros Tributarios & Conexión SUNAT</span>
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Tasa IGV, modo operativo de caja y credenciales cifradas AES-256-GCM.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-500 mb-1">RUC Emisor (11 dígitos) *</label>
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  maxLength={11}
                  disabled={!canEditFiscal || busy}
                  value={ruc}
                  onChange={e => {
                    const nextRuc = e.target.value.replace(/\D/g, '').slice(0, 11);
                    setRuc(nextRuc);
                    if (nextRuc.length < 11) {
                      setRucLookupHint(null);
                    } else if (nextRuc !== ruc) {
                      void handleEmitterRucLookup(nextRuc, false);
                    }
                  }}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-slate-50 text-xs font-mono font-bold disabled:opacity-65"
                />
                <button
                  type="button"
                  disabled={!canEditFiscal || busy || rucLookupBusy || ruc.length !== 11}
                  onClick={() => void handleEmitterRucLookup(ruc, true)}
                  title="Consultar RUC en Padrón SUNAT / Caché"
                  aria-label="Consultar RUC en Padrón SUNAT"
                  className="px-2.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 disabled:opacity-45 shrink-0"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${rucLookupBusy ? 'animate-spin text-orange-600' : ''}`} />
                </button>
              </div>
              {rucLookupHint && (
                <p
                  className={`text-[10px] font-bold mt-1 leading-tight ${
                    rucLookupHint.tone === 'emerald'
                      ? 'text-emerald-700'
                      : rucLookupHint.tone === 'sky'
                      ? 'text-sky-700'
                      : rucLookupHint.tone === 'amber'
                      ? 'text-amber-700'
                      : 'text-slate-500'
                  }`}
                >
                  {rucLookupHint.text}
                </p>
              )}
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-500 mb-1">Ubigeo (6 dígitos)</label>
              <input
                type="text"
                maxLength={6}
                disabled={!canEditFiscal || busy}
                value={ubigeo}
                onChange={e => setUbigeo(e.target.value.replace(/\D/g, ''))}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-slate-50 text-xs font-mono font-bold disabled:opacity-65"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-500 mb-1">Razón Social *</label>
              <input
                type="text"
                disabled={!canEditFiscal || busy}
                value={razonSocial}
                onChange={e => setRazonSocial(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-slate-50 text-xs font-bold disabled:opacity-65"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-500 mb-1">Nombre Comercial *</label>
              <input
                type="text"
                disabled={!canEditFiscal || busy}
                value={nombreComercial}
                onChange={e => setNombreComercial(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-slate-50 text-xs font-bold disabled:opacity-65"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-500 mb-1">Domicilio Fiscal *</label>
            <input
              type="text"
              disabled={!canEditFiscal || busy}
              value={direccionFiscal}
              onChange={e => setDireccionFiscal(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-slate-50 text-xs font-bold disabled:opacity-65"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-500 mb-1">
                Régimen Tributario del Emisor (SUNAT)
              </label>
              <select
                disabled={!canEditFiscal || busy}
                value={taxRegime}
                onChange={e => {
                  const nextRegime = e.target.value as TaxRegime;
                  setTaxRegime(nextRegime);
                  setIgvRate(igvForRegime(nextRegime));
                }}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-slate-50 text-xs font-bold disabled:opacity-65"
              >
                <option value="GENERAL">Régimen General / MYPE Tributario / RER (IGV 18%)</option>
                <option value="MYPE_RESTAURANTE">MYPE Restaurantes 2026 — Ley 31556/32387 (IGV 10.50%)</option>
                <option value="NRUS">Nuevo RUS — NRUS (0% IGV • Solo Boleta/Nota Venta)</option>
              </select>
              <p className="text-[10px] text-slate-500 mt-1">
                {taxRegime === 'NRUS'
                  ? 'Emite Boletas sin desglose de IGV (tipo_operacion 0113). No habilita Factura.'
                  : taxRegime === 'MYPE_RESTAURANTE'
                  ? 'Aplica tasa especial 2026: 8% IGV + 2.5% IPM = 10.50% (Boleta y Factura).'
                  : 'Aplica tasa estándar 18% IGV para Boleta y Factura Electrónica.'}
              </p>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-500 mb-1">Modo de Facturación en POS</label>
              <select
                disabled={!canEditFiscal || busy}
                value={billingMode}
                onChange={e => setBillingMode(e.target.value as BillingMode)}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-slate-50 text-xs font-bold disabled:opacity-65"
              >
                <option value="INTERNAL_ONLY">Solo Nota de Venta Interna (Sin SUNAT)</option>
                <option value="HYBRID">Modo Híbrido (Nota de Venta + Boleta/Factura)</option>
                <option value="STRICT_FISCAL">Fiscal Estricto (Solo Boleta/Factura SUNAT)</option>
              </select>
              <p className="text-[10px] font-mono text-slate-500 mt-1">
                Tasa IGV derivada: <b>{taxRegime === 'NRUS' ? '0% (NRUS)' : taxRegime === 'MYPE_RESTAURANTE' ? '10.50%' : '18%'}</b>
              </p>
            </div>
          </div>

          {(taxRegime === 'NRUS' || billingMode === 'HYBRID') && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 rounded-2xl bg-amber-50/70 border border-amber-200">
              {taxRegime === 'NRUS' && (
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Categoría Nuevo RUS (Tope Mensual)
                  </label>
                  <select
                    disabled={!canEditFiscal || busy}
                    value={nrusCategory}
                    onChange={e => setNrusCategory(Number(e.target.value) === 2 ? 2 : 1)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-bold disabled:opacity-65"
                  >
                    <option value={1}>Categoría 1 — Hasta S/ 5,000 / mes</option>
                    <option value={2}>Categoría 2 — Hasta S/ 8,000 / mes</option>
                  </select>
                </div>
              )}
              {billingMode === 'HYBRID' && (
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Roles con permiso para Nota Venta (00) en Producción
                  </label>
                  <div className="flex flex-wrap gap-2 pt-1">
                    {(['admin', 'master_tech', 'caja', 'mozo'] as const).map(roleOpt => {
                      const checked = allowInternalTicketRoles.includes(roleOpt);
                      return (
                        <label
                          key={roleOpt}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white border border-slate-300 text-[11px] font-bold cursor-pointer"
                        >
                          <input
                            type="checkbox"
                            disabled={!canEditFiscal || busy}
                            checked={checked}
                            onChange={e => {
                              setAllowInternalTicketRoles(prev =>
                                e.target.checked ? Array.from(new Set([...prev, roleOpt])) : prev.filter(r => r !== roleOpt)
                              );
                            }}
                          />
                          <span>{roleOpt}</span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          <div className="pt-2 border-t border-slate-200 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-500 mb-1">Proveedor PSE / OSE</label>
                <select
                  disabled={!canEditFiscal || busy}
                  value={providerCode}
                  onChange={e => setProviderCode(e.target.value as BillingProviderCode)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-slate-50 text-xs font-bold disabled:opacity-65"
                >
                  <option value="NULL">Modo Local (NullProvider / Pruebas sin envío)</option>
                  <option value="APISUNAT">APISUNAT (REST v3)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-500 mb-1">Entorno</label>
                <select
                  disabled={!canEditFiscal || busy}
                  value={environment}
                  onChange={e => setEnvironment(e.target.value as FiscalEnvironment)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-slate-50 text-xs font-bold disabled:opacity-65"
                >
                  <option value="SANDBOX">SANDBOX (Pruebas / Homologación)</option>
                  <option value="PRODUCTION">PRODUCTION (Emisión Real SUNAT)</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-500 mb-1">
                URL Base API (dejar vacío para usar URL oficial APISUNAT)
              </label>
              <input
                type="text"
                disabled={!canEditFiscal || busy}
                value={apiUrl}
                onChange={e => setApiUrl(e.target.value)}
                placeholder={
                  environment === 'PRODUCTION' ? 'https://app.apisunat.pe' : 'https://sandbox.apisunat.pe'
                }
                className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-slate-50 text-xs font-mono disabled:opacity-65"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs font-bold text-slate-500 flex items-center gap-1">
                  <KeyRound className="w-3.5 h-3.5 text-amber-500" />
                  <span>Token API Cifrado</span>
                </label>
                {config?.hasToken && (
                  <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-bold">
                    Configurado: {config.maskedToken}
                  </span>
                )}
              </div>
              <input
                type="password"
                disabled={!canEditFiscal || busy}
                value={newApiToken}
                onChange={e => setNewApiToken(e.target.value)}
                placeholder={
                  config?.hasToken
                    ? 'Dejar vacío para conservar el token cifrado actual...'
                    : 'Pega aquí el Bearer Token de APISUNAT...'
                }
                className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-slate-50 text-xs font-mono disabled:opacity-65"
              />
            </div>

            {/* Consulta Automática de DNI / RUC (Sistema Híbrido con Caché SQLite) */}
            <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-2.5">
              <div className="text-[11px] font-black uppercase tracking-wider text-slate-700">
                Autocompletado Híbrido DNI / RUC (Caché SQLite + Padrón)
              </div>
              <p className="text-[10px] text-slate-500">
                Guarda cada cliente verificado en SQLite para no repetir consultas externas ni gastar cuota mensual.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[10px] font-bold text-slate-600 mb-1">
                    Proveedor Padrón RENIEC / SUNAT
                  </label>
                  <select
                    disabled={!canEditFiscal || busy}
                    value={padronProvider}
                    onChange={e => setPadronProvider(e.target.value as PadronProviderCode)}
                    className="w-full px-2.5 py-2 rounded-xl border border-slate-300 bg-white text-xs font-bold disabled:opacity-65"
                  >
                    <option value="LOCAL_ONLY">Solo Caché Local SQLite (Sin internet)</option>
                    <option value="APIS_NET_PE">apis.net.pe / Decolecta v2 (Caché + Online)</option>
                    <option value="APIPERU_DEV">apiperu.dev (Caché + Online)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-600 mb-1 flex items-center justify-between">
                    <span>Token Padrón (Cifrado)</span>
                    {config?.hasPadronToken && (
                      <span className="font-mono text-emerald-700">
                        Guardado ({config.maskedPadronToken})
                      </span>
                    )}
                  </label>
                  <input
                    type="password"
                    disabled={!canEditFiscal || busy || padronProvider === 'LOCAL_ONLY'}
                    value={newPadronToken}
                    onChange={e => setNewPadronToken(e.target.value)}
                    placeholder={
                      padronProvider === 'LOCAL_ONLY'
                        ? 'No requiere token'
                        : config?.hasPadronToken
                        ? 'Dejar vacío para conservar token...'
                        : 'Bearer Token del proveedor...'
                    }
                    className="w-full px-2.5 py-2 rounded-xl border border-slate-300 bg-white text-xs font-mono disabled:opacity-60"
                  />
                </div>
              </div>
            </div>

            {/* Switches de Capacidades Fiscales Opcionales */}
            <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-2">
              <div className="text-[11px] font-black uppercase tracking-wider text-slate-700">
                Capacidades Fiscales Opcionales (Switches)
              </div>
              <p className="text-[10px] text-slate-500">
                Enciende solo lo que este negocio necesite. Lo apagado permanece oculto en POS y Facturación para no recargar caja.
              </p>
              <div className="space-y-1.5 pt-1">
                {[
                  {
                    key: 'enableFreeAndExempt' as const,
                    label: 'Fase A: Cortesías gratuitas (GRA), Exoneradas (EXO), Inafectas (INA) y clientes extranjeros'
                  },
                  {
                    key: 'enableCreditAndDebitNote' as const,
                    label: 'Fase A: Factura al crédito (cuotas), NC parcial por ítem y Nota de Débito (08)'
                  },
                  {
                    key: 'enableCorporateBilling' as const,
                    label: 'Fase B: Detracción SPOT (1001), Retención IGV (62), Anticipos, OC y Observaciones'
                  },
                  {
                    key: 'enableDispatchGuides' as const,
                    label: 'Fase C: Guías de Remisión Electrónicas Remitente (09 — GRE / Traslado entre locales)'
                  },
                  {
                    key: 'enableSireAndQueries' as const,
                    label: 'Fase D: Importar Compras SUNAT (1 clic), Conciliación SIRE (RVIE/RCE) y Tipo Cambio SBS'
                  }
                ].map(sw => (
                  <label
                    key={sw.key}
                    className="flex items-start gap-2 text-xs font-semibold text-slate-800 cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      disabled={!canEditFiscal || busy}
                      checked={featureFlags[sw.key]}
                      onChange={e =>
                        setFeatureFlags(prev => ({
                          ...prev,
                          [sw.key]: e.target.checked
                        }))
                      }
                      className="mt-0.5 rounded accent-orange-600"
                    />
                    <span>{sw.label}</span>
                  </label>
                ))}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap gap-2 pt-2">
            {canEditFiscal && (
              <>
                <button
                  type="submit"
                  disabled={busy}
                  className="flex-1 py-2.5 px-4 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-slate-950 font-black text-xs shadow flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Save className="w-4 h-4" />
                  <span>Guardar Parámetros Fiscales</span>
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleTestConnection()}
                  className="py-2.5 px-4 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-slate-800 font-black text-xs flex items-center gap-1.5 cursor-pointer"
                >
                  <Wifi className="w-4 h-4 text-cyan-600" />
                  <span>Probar Conexión</span>
                </button>
              </>
            )}
          </div>
        </form>

        {/* Columna derecha: Gestor de Series Fiscales */}
        <div
          className={`lg:col-span-5 rounded-3xl border p-5 space-y-4 shadow-sm self-start ${
            isLight ? 'bg-white border-slate-200' : 'bg-slate-900 border-slate-800'
          }`}
        >
          <div className="pb-3 border-b border-slate-200">
            <h3 className="font-black text-base">Series y Correlativos Iniciales</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Define series y su último correlativo emitido (ej. si migras desde otro sistema en el #150). Solo puedes renombrar o eliminar series con correlativo 0.
            </p>
          </div>

          <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
            {series.map(s => {
              const isUnused = s.currentCorrelative === 0;
              return (
                <div
                  key={s.id}
                  className="p-3 rounded-2xl border border-slate-200 bg-slate-50 flex items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0">
                    {renamingId === s.id ? (
                      <div className="flex items-center gap-1.5">
                        <input
                          type="text"
                          maxLength={4}
                          value={renamingCode}
                          onChange={e => setRenamingCode(e.target.value.toUpperCase())}
                          className="w-20 px-2 py-1 rounded-lg border border-slate-300 bg-white font-mono font-black text-xs uppercase"
                        />
                        <button
                          type="button"
                          onClick={() => void handleRenameSeries(s)}
                          className="px-2 py-1 rounded-lg bg-emerald-600 text-white font-bold text-[10px]"
                        >
                          OK
                        </button>
                        <button
                          type="button"
                          onClick={() => setRenamingId(null)}
                          className="px-2 py-1 rounded-lg bg-slate-200 text-slate-700 font-bold text-[10px]"
                        >
                          ✕
                        </button>
                      </div>
                    ) : (
                      <>
                        <div className="font-mono font-black text-sm flex items-center gap-2">
                          <span>{s.series}</span>
                          <span
                            className={`text-[10px] font-sans px-2 py-0.5 rounded-full font-bold ${
                              s.active ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-600'
                            }`}
                          >
                            {s.active ? 'Activa' : 'Inactiva'}
                          </span>
                        </div>
                        <div className="text-[10px] text-slate-500">
                          {DOC_TYPE_LABELS[s.docType]} • Último correlativo: <b className="font-mono">{s.currentCorrelative}</b>
                        </div>
                      </>
                    )}
                  </div>

                  {canEditFiscal && renamingId !== s.id && (
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleToggleSeriesActive(s)}
                        className="px-2 py-1 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-[10px] font-bold cursor-pointer"
                      >
                        {s.active ? 'Desactivar' : 'Activar'}
                      </button>
                      {isUnused && (
                        <>
                          <button
                            type="button"
                            disabled={busy}
                            title="Renombrar serie sin uso"
                            onClick={() => {
                              setRenamingId(s.id);
                              setRenamingCode(s.series);
                            }}
                            className="p-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 cursor-pointer"
                          >
                            <Edit3 className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            title="Eliminar serie sin uso"
                            onClick={() => void handleDeleteSeries(s)}
                            className="p-1.5 rounded-lg border border-rose-200 bg-white hover:bg-rose-50 text-rose-600 cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {canEditFiscal && (
            <form onSubmit={e => void handleCreateSeries(e)} className="pt-3 border-t border-slate-200 space-y-2.5">
              <div className="text-[11px] font-black uppercase tracking-wider text-slate-500">
                Agregar Nueva Serie Manual
              </div>
              <select
                value={newSeriesDocType}
                onChange={e => setNewSeriesDocType(e.target.value as AllSeriesDocType)}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-slate-50 text-xs font-bold"
              >
                <option value="03">03 — Boleta Electrónica (ej. B002)</option>
                <option value="01">01 — Factura Electrónica (ej. F002)</option>
                <option value="07">07 — Nota de Crédito (ej. BC02 / FC02)</option>
                <option value="08">08 — Nota de Débito (ej. BD01 / FD01)</option>
                <option value="09">09 — Guía de Remisión Remitente (ej. EG01 / T001)</option>
                <option value="00">00 — Nota de Venta Interna (ej. T002)</option>
              </select>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  required
                  maxLength={4}
                  value={newSeriesCode}
                  onChange={e => setNewSeriesCode(e.target.value.toUpperCase())}
                  placeholder="Serie (4 car., ej. B002)"
                  className="px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-mono font-bold uppercase"
                />
                <input
                  type="number"
                  min={0}
                  required
                  value={newSeriesCorrelative}
                  onChange={e => setNewSeriesCorrelative(e.target.value)}
                  placeholder="Correlativo inicial"
                  className="px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-mono font-bold"
                />
              </div>
              <button
                type="submit"
                disabled={busy}
                className="w-full py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-black text-xs flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Registrar Serie</span>
              </button>
            </form>
          )}
        </div>
      </div>

      <CorrelativeResyncModal
        isOpen={showResyncModal}
        onClose={() => setShowResyncModal(false)}
        onResynced={() => void loadFiscalData()}
        canEditFiscal={canEditFiscal}
      />
    </div>
  );
};
