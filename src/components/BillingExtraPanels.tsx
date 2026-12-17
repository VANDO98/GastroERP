import React, { useCallback, useEffect, useState } from 'react';
import {
  Truck,
  Plus,
  RefreshCw,
  FileText,
  ExternalLink,
  DollarSign,
  FileSpreadsheet,
  CheckCircle2,
  AlertTriangle,
  X
} from 'lucide-react';
import {
  fetchDispatchGuidesApi,
  emitDispatchGuideApi,
  fetchSbsExchangeRateApi,
  fetchSireReportApi,
  issuePartialCreditNoteApi,
  issueDebitNoteApi,
  type DispatchGuideDto,
  type DispatchPrefillDto,
  type ElectronicDocumentDto
} from '../services/apiService';
import { getCustomerDocInputProps, sanitizeCustomerDocNumber } from '../lib/docSanitizer';

interface ItemDraft {
  description: string;
  quantity: string;
  unitCode?: string;
  unitPriceWithIgv?: string;
}

const DEBIT_REASONS = [
  { code: '02', label: '02 — Aumento en el valor' },
  { code: '01', label: '01 — Intereses por mora' },
  { code: '03', label: '03 — Penalidades / Otros conceptos' }
];

const SUNAT_DISPATCH_UNIT_OPTIONS = [
  { code: 'NIU', label: 'NIU — Unidad (Bienes)' },
  { code: 'ZZ', label: 'ZZ — Servicio' },
  { code: 'KGM', label: 'KGM — Kilogramo' },
  { code: 'GRM', label: 'GRM — Gramo' },
  { code: 'MGM', label: 'MGM — Miligramo' },
  { code: 'LTR', label: 'LTR — Litro' },
  { code: 'MLT', label: 'MLT — Mililitro' },
  { code: 'ONZ', label: 'ONZ — Onza' },
  { code: 'BJ', label: 'BJ — Balde' },
  { code: 'BG', label: 'BG — Bolsa' },
  { code: 'BO', label: 'BO — Botella' },
  { code: 'BX', label: 'BX — Caja' },
  { code: 'CA', label: 'CA — Lata' },
  { code: 'PK', label: 'PK — Paquete' },
  { code: 'CJ', label: 'CJ — Cono' },
  { code: 'KT', label: 'KT — Kit' },
  { code: 'SET', label: 'SET — Juego / Set' },
  { code: 'C62', label: 'C62 — Pieza' },
  { code: 'DZN', label: 'DZN — Docena' },
  { code: 'CEN', label: 'CEN — Ciento' },
  { code: 'MLL', label: 'MLL — Millar' },
  { code: 'GLL', label: 'GLL — Galón US' },
  { code: 'GLI', label: 'GLI — Galón inglés' }
];

// ============================================================================
// 1. PANEL DE GUÍAS DE REMISIÓN ELECTRÓNICAS (FASE C - CATÁLOGO 09)
// ============================================================================
export const DispatchGuidesPanel: React.FC<{
  onNotify: (msg: { type: 'ok' | 'err'; text: string }) => void;
  prefillDraft?: DispatchPrefillDto | null;
  onClearPrefill?: () => void;
  onGuideCreated?: () => void;
}> = ({ onNotify, prefillDraft, onClearPrefill, onGuideCreated }) => {
  const [guides, setGuides] = useState<DispatchGuideDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [relatedDocId, setRelatedDocId] = useState('');
  const [relatedDocNumber, setRelatedDocNumber] = useState('');
  const [observations, setObservations] = useState('');

  const todayStr = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima' }).format(new Date());
  const [reasonCode, setReasonCode] = useState<'04' | '01' | '02' | '13'>('04');
  const [transportMode, setTransportMode] = useState<'02' | '01'>('02');
  const [transferDate, setTransferDate] = useState(todayStr);
  const [recipientDocType, setRecipientDocType] = useState<'6' | '1' | '4' | '7'>('6');
  const [recipientDocNumber, setRecipientDocNumber] = useState('');
  const [recipientName, setRecipientName] = useState('');
  const [recipientAddress, setRecipientAddress] = useState('');
  const [originUbigeo, setOriginUbigeo] = useState('150106');
  const [originAddress, setOriginAddress] = useState('');
  const [originEstCode, setOriginEstCode] = useState('0000');
  const [destUbigeo, setDestUbigeo] = useState('150106');
  const [destAddress, setDestAddress] = useState('');
  const [destEstCode, setDestEstCode] = useState('0001');
  const [grossWeight, setGrossWeight] = useState('10.00');
  const [packagesCount, setPackagesCount] = useState('1');
  const [vehiclePlate, setVehiclePlate] = useState('');
  const [driverDocNumber, setDriverDocNumber] = useState('');
  const [driverFirstName, setDriverFirstName] = useState('');
  const [driverLastName, setDriverLastName] = useState('');
  const [driverLicense, setDriverLicense] = useState('');
  const [carrierRuc, setCarrierRuc] = useState('');
  const [carrierName, setCarrierName] = useState('');
  const [carrierMtc, setCarrierMtc] = useState('');
  const [items, setItems] = useState<ItemDraft[]>([
    { description: 'Insumos / Mercadería trasladada', quantity: '1', unitCode: 'KGM' }
  ]);

  const loadGuides = useCallback(async () => {
    try {
      setLoading(true);
      const data = await fetchDispatchGuidesApi();
      setGuides(data);
    } catch (err: any) {
      onNotify({ type: 'err', text: err?.message || 'No se pudieron cargar las Guías de Remisión.' });
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    void loadGuides();
  }, [loadGuides]);

  useEffect(() => {
    if (!prefillDraft) return;
    setShowForm(true);
    setReasonCode(prefillDraft.reasonCode || '01');
    setRecipientDocType(prefillDraft.recipientDocType || '6');
    setRecipientDocNumber(
      sanitizeCustomerDocNumber(prefillDraft.recipientDocNumber || '', prefillDraft.recipientDocType || '6')
    );
    setRecipientName(prefillDraft.recipientName || '');
    setRecipientAddress(prefillDraft.recipientAddress || '');
    setOriginUbigeo(prefillDraft.originUbigeo || '150101');
    setOriginAddress(prefillDraft.originAddress || '');
    setDestAddress(prefillDraft.destAddress || '');
    setObservations(prefillDraft.observations || '');
    setRelatedDocId(prefillDraft.relatedDocumentId || '');
    setRelatedDocNumber(prefillDraft.relatedDocumentNumber || '');
    if (Array.isArray(prefillDraft.items) && prefillDraft.items.length > 0) {
      setItems(
        prefillDraft.items.map(it => ({
          description: it.description,
          quantity: String(it.quantity),
          unitCode: it.unitCode || 'NIU'
        }))
      );
    }
  }, [prefillDraft]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const payload: Record<string, any> = {
        reasonCode,
        transportMode,
        transferDate,
        recipientDocType,
        recipientDocNumber: recipientDocNumber.trim(),
        recipientName: recipientName.trim(),
        recipientAddress: recipientAddress.trim() || destAddress.trim(),
        originUbigeo: originUbigeo.trim(),
        originAddress: originAddress.trim(),
        originEstablishmentCode: originEstCode.trim() || '0000',
        destUbigeo: destUbigeo.trim(),
        destAddress: destAddress.trim(),
        destEstablishmentCode: destEstCode.trim() || '0001',
        grossWeight: Number(grossWeight) || 1,
        packagesCount: Math.max(1, Number(packagesCount) || 1),
        observations: observations.trim() || undefined,
        ...(relatedDocId ? { relatedDocumentId: relatedDocId, relatedDocumentNumber: relatedDocNumber } : {}),
        items: items
          .filter(it => it.description.trim() && Number(it.quantity) > 0)
          .map(it => ({
            description: it.description.trim(),
            unitCode: it.unitCode || 'NIU',
            quantity: Number(it.quantity)
          }))
      };

      if (transportMode === '02') {
        payload.vehiclePlate = vehiclePlate.trim().toUpperCase();
        payload.driver = {
          docType: '1',
          docNumber: driverDocNumber.trim(),
          firstName: driverFirstName.trim(),
          lastName: driverLastName.trim(),
          licenseNumber: driverLicense.trim().toUpperCase()
        };
      } else {
        payload.carrier = {
          ruc: carrierRuc.trim(),
          name: carrierName.trim(),
          mtcNumber: carrierMtc.trim() || undefined
        };
      }

      const res = await emitDispatchGuideApi(payload);
      onNotify({
        type: res.guide.status === 'REJECTED' ? 'err' : 'ok',
        text:
          res.guide.status === 'REJECTED'
            ? `Guía ${res.guide.fullNumber} rechazada: ${res.guide.sunatDescription || 'Verifica serie/ubigeo/datos'}`
            : `Guía ${res.guide.fullNumber} procesada (${res.guide.status}).`
      });
      setShowForm(false);
      setRelatedDocId('');
      setRelatedDocNumber('');
      setObservations('');
      onClearPrefill?.();
      onGuideCreated?.();
      await loadGuides();
    } catch (err: any) {
      onNotify({ type: 'err', text: err?.message || 'Error al emitir Guía de Remisión.' });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="p-4 rounded-2xl border border-slate-200 bg-white flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-black text-slate-900 flex items-center gap-2">
            <Truck className="w-4 h-4 text-orange-600" />
            <span>Guías de Remisión Electrónicas — Remitente (09)</span>
          </h3>
          <p className="text-[11px] text-slate-500">
            Traslados entre locales (motivo 04) o entregas por venta (01) con transporte privado o público.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void loadGuides()}
            className="px-3 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Actualizar</span>
          </button>
          <button
            type="button"
            onClick={() => setShowForm(prev => !prev)}
            className="px-3.5 py-2 rounded-xl bg-orange-600 hover:bg-orange-500 text-white text-xs font-black flex items-center gap-1.5 shadow cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{showForm ? 'Cerrar Formulario' : 'Nueva Guía GRE (09)'}</span>
          </button>
        </div>
      </div>

      {showForm && (
        <form
          onSubmit={e => void handleSubmit(e)}
          className="p-5 rounded-3xl border border-slate-200 bg-white shadow-sm space-y-4 text-xs"
        >
          {relatedDocNumber && (
            <div className="p-3 rounded-2xl bg-sky-50 border border-sky-200 flex items-center justify-between gap-2 text-xs text-sky-900 font-bold">
              <span>
                🔗 Vinculada al comprobante <b>{relatedDocNumber}</b> (datos y productos importados automáticamente)
              </span>
              <button
                type="button"
                onClick={() => {
                  setRelatedDocId('');
                  setRelatedDocNumber('');
                  onClearPrefill?.();
                }}
                className="text-[11px] text-sky-700 hover:underline cursor-pointer"
              >
                Desvincular
              </button>
            </div>
          )}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div>
              <label className="text-[10px] font-bold uppercase text-slate-500">Motivo de traslado</label>
              <select
                value={reasonCode}
                onChange={e => setReasonCode(e.target.value as '04' | '01' | '02' | '13')}
                className="mt-1 w-full px-2.5 py-2 rounded-xl border border-slate-300 bg-white font-bold"
              >
                <option value="04">04 — Traslado entre establecimientos (misma empresa)</option>
                <option value="01">01 — Venta</option>
                <option value="02">02 — Compra</option>
                <option value="13">13 — Otros</option>
              </select>
            </div>
            <div>
              <label className="text-[10px] font-bold uppercase text-slate-500">Modalidad de transporte</label>
              <select
                value={transportMode}
                onChange={e => setTransportMode(e.target.value as '02' | '01')}
                className="mt-1 w-full px-2.5 py-2 rounded-xl border border-slate-300 bg-white font-bold"
              >
                <option value="02">02 — Transporte Privado (Vehículo / Chofer propio)</option>
                <option value="01">01 — Transporte Público (Empresa transportista)</option>
              </select>
            </div>
            <div>
              <label className="text-[10px] font-bold uppercase text-slate-500">Fecha inicio traslado</label>
              <input
                type="date"
                required
                value={transferDate}
                onChange={e => setTransferDate(e.target.value)}
                className="mt-1 w-full px-2.5 py-2 rounded-xl border border-slate-300 font-mono"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-4 gap-3 pt-2 border-t border-slate-100">
            <div>
              <label className="text-[10px] font-bold uppercase text-slate-500">Doc. Destinatario</label>
              <select
                value={recipientDocType}
                onChange={e => {
                  const nextType = e.target.value as '6' | '1' | '4' | '7';
                  setRecipientDocType(nextType);
                  setRecipientDocNumber(prev => sanitizeCustomerDocNumber(prev, nextType));
                }}
                className="mt-1 w-full px-2.5 py-2 rounded-xl border border-slate-300 bg-white font-bold"
              >
                <option value="6">RUC</option>
                <option value="1">DNI</option>
                <option value="4">CE</option>
                <option value="7">Pasaporte</option>
              </select>
            </div>
            <div>
              <label className="text-[10px] font-bold uppercase text-slate-500">Nro. Documento *</label>
              <input
                type="text"
                required
                maxLength={getCustomerDocInputProps(recipientDocType).maxLength}
                inputMode={getCustomerDocInputProps(recipientDocType).inputMode}
                value={recipientDocNumber}
                onChange={e => setRecipientDocNumber(sanitizeCustomerDocNumber(e.target.value, recipientDocType))}
                placeholder={recipientDocType === '6' ? '11 dígitos' : recipientDocType === '1' ? '8 dígitos' : 'Documento'}
                className="mt-1 w-full px-2.5 py-2 rounded-xl border border-slate-300 font-mono font-bold"
              />
            </div>
            <div className="md:col-span-2">
              <label className="text-[10px] font-bold uppercase text-slate-500">Razón Social / Nombre *</label>
              <input
                type="text"
                required
                value={recipientName}
                onChange={e => setRecipientName(e.target.value)}
                placeholder="Destinatario del traslado"
                className="mt-1 w-full px-2.5 py-2 rounded-xl border border-slate-300 font-semibold"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2 border-t border-slate-100">
            <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200 space-y-2">
              <span className="text-[10px] font-black uppercase text-slate-600">Punto de Partida</span>
              <div className="grid grid-cols-3 gap-2">
                <input
                  type="text"
                  required
                  value={originUbigeo}
                  onChange={e => setOriginUbigeo(e.target.value)}
                  placeholder="Ubigeo 6 díg."
                  className="px-2 py-1.5 rounded-xl border border-slate-300 bg-white font-mono"
                />
                <input
                  type="text"
                  value={originEstCode}
                  onChange={e => setOriginEstCode(e.target.value)}
                  placeholder="Cód. anexo 0000"
                  className="px-2 py-1.5 rounded-xl border border-slate-300 bg-white font-mono"
                />
                <input
                  type="text"
                  required
                  value={originAddress}
                  onChange={e => setOriginAddress(e.target.value)}
                  placeholder="Dirección partida *"
                  className="col-span-3 px-2.5 py-1.5 rounded-xl border border-slate-300 bg-white"
                />
              </div>
            </div>

            <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200 space-y-2">
              <span className="text-[10px] font-black uppercase text-slate-600">Punto de Llegada</span>
              <div className="grid grid-cols-3 gap-2">
                <input
                  type="text"
                  required
                  value={destUbigeo}
                  onChange={e => setDestUbigeo(e.target.value)}
                  placeholder="Ubigeo 6 díg."
                  className="px-2 py-1.5 rounded-xl border border-slate-300 bg-white font-mono"
                />
                <input
                  type="text"
                  value={destEstCode}
                  onChange={e => setDestEstCode(e.target.value)}
                  placeholder="Cód. anexo 0001"
                  className="px-2 py-1.5 rounded-xl border border-slate-300 bg-white font-mono"
                />
                <input
                  type="text"
                  required
                  value={destAddress}
                  onChange={e => {
                    setDestAddress(e.target.value);
                    if (!recipientAddress) setRecipientAddress(e.target.value);
                  }}
                  placeholder="Dirección llegada *"
                  className="col-span-3 px-2.5 py-1.5 rounded-xl border border-slate-300 bg-white"
                />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-6 gap-2 pt-2 border-t border-slate-100">
            <div>
              <label className="text-[10px] font-bold uppercase text-slate-500">Peso Bruto (KGM)</label>
              <input
                type="number"
                step="0.01"
                required
                value={grossWeight}
                onChange={e => setGrossWeight(e.target.value)}
                className="mt-1 w-full px-2.5 py-1.5 rounded-xl border border-slate-300 font-mono"
              />
            </div>
            <div>
              <label className="text-[10px] font-bold uppercase text-slate-500">Nro. Bultos</label>
              <input
                type="number"
                min="1"
                required
                value={packagesCount}
                onChange={e => setPackagesCount(e.target.value)}
                className="mt-1 w-full px-2.5 py-1.5 rounded-xl border border-slate-300 font-mono"
              />
            </div>
            {transportMode === '02' ? (
              <>
                <div>
                  <label className="text-[10px] font-bold uppercase text-slate-500">Placa *</label>
                  <input
                    type="text"
                    required
                    value={vehiclePlate}
                    onChange={e => setVehiclePlate(e.target.value)}
                    placeholder="ABC123"
                    className="mt-1 w-full px-2.5 py-1.5 rounded-xl border border-slate-300 font-mono uppercase"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold uppercase text-slate-500">DNI Conductor *</label>
                  <input
                    type="text"
                    required
                    maxLength={8}
                    inputMode="numeric"
                    value={driverDocNumber}
                    onChange={e => setDriverDocNumber(sanitizeCustomerDocNumber(e.target.value, '1'))}
                    placeholder="8 dígitos"
                    className="mt-1 w-full px-2.5 py-1.5 rounded-xl border border-slate-300 font-mono"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold uppercase text-slate-500">Nombres + Apellidos *</label>
                  <div className="flex gap-1 mt-1">
                    <input
                      type="text"
                      required
                      value={driverFirstName}
                      onChange={e => setDriverFirstName(e.target.value)}
                      placeholder="Nombre"
                      className="w-1/2 px-2 py-1.5 rounded-xl border border-slate-300"
                    />
                    <input
                      type="text"
                      required
                      value={driverLastName}
                      onChange={e => setDriverLastName(e.target.value)}
                      placeholder="Apellido"
                      className="w-1/2 px-2 py-1.5 rounded-xl border border-slate-300"
                    />
                  </div>
                </div>
                <div>
                  <label className="text-[10px] font-bold uppercase text-slate-500">Licencia *</label>
                  <input
                    type="text"
                    required
                    value={driverLicense}
                    onChange={e => setDriverLicense(e.target.value)}
                    placeholder="Q40000000"
                    className="mt-1 w-full px-2.5 py-1.5 rounded-xl border border-slate-300 font-mono uppercase"
                  />
                </div>
              </>
            ) : (
              <>
                <div className="md:col-span-2">
                  <label className="text-[10px] font-bold uppercase text-slate-500">RUC Transportista *</label>
                  <input
                    type="text"
                    required
                    maxLength={11}
                    inputMode="numeric"
                    value={carrierRuc}
                    onChange={e => setCarrierRuc(sanitizeCustomerDocNumber(e.target.value, '6'))}
                    placeholder="11 dígitos"
                    className="mt-1 w-full px-2.5 py-1.5 rounded-xl border border-slate-300 font-mono"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold uppercase text-slate-500">Razón Social *</label>
                  <input
                    type="text"
                    required
                    value={carrierName}
                    onChange={e => setCarrierName(e.target.value)}
                    className="mt-1 w-full px-2.5 py-1.5 rounded-xl border border-slate-300"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold uppercase text-slate-500">Registro MTC</label>
                  <input
                    type="text"
                    value={carrierMtc}
                    onChange={e => setCarrierMtc(e.target.value)}
                    className="mt-1 w-full px-2.5 py-1.5 rounded-xl border border-slate-300 font-mono"
                  />
                </div>
              </>
            )}
          </div>

          <div className="space-y-2 pt-2 border-t border-slate-100">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-black uppercase text-slate-600">Bienes a trasladar</span>
              <button
                type="button"
                onClick={() =>
                  setItems(prev => [...prev, { description: '', quantity: '1', unitCode: 'NIU' }])
                }
                className="text-[11px] font-black text-orange-600 hover:underline cursor-pointer"
              >
                + Añadir ítem
              </button>
            </div>
            {items.map((it, idx) => (
              <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                <input
                  type="text"
                  required
                  value={it.description}
                  onChange={e =>
                    setItems(prev => prev.map((r, i) => (i === idx ? { ...r, description: e.target.value } : r)))
                  }
                  placeholder="Descripción del bien *"
                  className="col-span-7 px-2.5 py-1.5 rounded-xl border border-slate-300"
                />
                <select
                  value={it.unitCode || 'NIU'}
                  onChange={e =>
                    setItems(prev =>
                      prev.map((r, i) => (i === idx ? { ...r, unitCode: e.target.value } : r))
                    )
                  }
                  aria-label="Unidad de medida SUNAT"
                  className="col-span-2 px-2 py-1.5 rounded-xl border border-slate-300 font-mono text-xs bg-white text-slate-900"
                >
                  {SUNAT_DISPATCH_UNIT_OPTIONS.map(opt => (
                    <option key={opt.code} value={opt.code}>
                      {opt.label}
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  required
                  value={it.quantity}
                  onChange={e =>
                    setItems(prev => prev.map((r, i) => (i === idx ? { ...r, quantity: e.target.value } : r)))
                  }
                  className="col-span-2 px-2 py-1.5 rounded-xl border border-slate-300 font-mono font-bold"
                />
                {items.length > 1 && (
                  <button
                    type="button"
                    onClick={() => setItems(prev => prev.filter((_, i) => i !== idx))}
                    className="col-span-1 text-rose-600 font-black cursor-pointer"
                  >
                    ✕
                  </button>
                )}
              </div>
            ))}
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 font-bold text-slate-700 cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-black shadow cursor-pointer"
            >
              {submitting ? 'Emitiendo a SUNAT...' : 'Emitir Guía de Remisión'}
            </button>
          </div>
        </form>
      )}

      <div className="rounded-3xl border border-slate-200 bg-white shadow-sm overflow-x-auto">
        <table className="w-full text-xs text-left">
          <thead className="bg-slate-100 text-slate-600 text-[10px] uppercase font-bold border-b border-slate-200">
            <tr>
              <th className="px-3.5 py-3">Guía</th>
              <th className="px-3.5 py-3">Traslado</th>
              <th className="px-3.5 py-3">Destinatario</th>
              <th className="px-3.5 py-3">Ruta</th>
              <th className="px-3.5 py-3">Estado</th>
              <th className="px-3.5 py-3 text-right">Archivos</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {guides.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-slate-400">
                  {loading ? 'Cargando guías...' : 'Aún no hay Guías de Remisión emitidas.'}
                </td>
              </tr>
            ) : (
              guides.map(g => (
                <tr key={g.id} className="hover:bg-slate-50/80">
                  <td className="px-3.5 py-2.5 font-mono font-black text-slate-900">
                    {g.fullNumber}
                    <div className="text-[10px] font-normal text-slate-400">{g.issueDate}</div>
                    {g.relatedDocumentNumber && (
                      <div className="mt-0.5 inline-block px-1.5 py-0.5 rounded bg-sky-50 text-sky-800 border border-sky-200 text-[9px] font-bold">
                        Ref: {g.relatedDocumentNumber}
                      </div>
                    )}
                  </td>
                  <td className="px-3.5 py-2.5">
                    <span className="font-bold">Motivo {g.reasonCode}</span>
                    <div className="text-[10px] text-slate-500">
                      {g.transportMode === '02' ? 'Privado' : 'Público'} • {g.grossWeight} kg
                    </div>
                  </td>
                  <td className="px-3.5 py-2.5">
                    <div className="font-bold text-slate-900">{g.recipientName}</div>
                    <div className="text-[10px] font-mono text-slate-500">{g.recipientDocNumber}</div>
                  </td>
                  <td className="px-3.5 py-2.5 text-[11px] text-slate-600 max-w-[220px]">
                    <div className="truncate">{g.originAddress}</div>
                    <div className="truncate text-slate-400">→ {g.destAddress}</div>
                  </td>
                  <td className="px-3.5 py-2.5 max-w-[240px]">
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-[10px] font-black ${
                        g.status === 'ACCEPTED'
                          ? 'bg-emerald-100 text-emerald-800'
                          : g.status === 'REJECTED'
                          ? 'bg-rose-100 text-rose-800'
                          : g.status === 'PENDING_SEND' || g.status === 'SENT_PSE'
                          ? 'bg-amber-100 text-amber-800'
                          : 'bg-slate-100 text-slate-700'
                      }`}
                    >
                      {g.status}
                    </span>
                    {g.sunatDescription && (
                      <div
                        className={`mt-1 text-[10px] font-semibold line-clamp-2 ${
                          g.status === 'REJECTED' ? 'text-rose-700' : 'text-slate-500'
                        }`}
                        title={g.sunatDescription}
                      >
                        {g.sunatDescription}
                      </div>
                    )}
                  </td>
                  <td className="px-3.5 py-2.5 text-right space-x-1.5">
                    {g.pdfUrl && (
                      <a
                        href={g.pdfUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="px-2 py-1 rounded-lg border border-slate-300 bg-white text-[10px] font-bold inline-flex items-center gap-1"
                      >
                        <FileText className="w-3 h-3" /> PDF
                      </a>
                    )}
                    {g.cdrUrl && (
                      <a
                        href={g.cdrUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="px-2 py-1 rounded-lg border border-slate-300 bg-white text-[10px] font-bold inline-flex items-center gap-1"
                      >
                        <ExternalLink className="w-3 h-3" /> CDR
                      </a>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};

// ============================================================================
// 2. PANEL DE CONCILIACIÓN SIRE (RVIE/RCE) Y TIPO DE CAMBIO SBS (FASE D)
// ============================================================================
export const SireAndSbsPanel: React.FC<{
  onNotify: (msg: { type: 'ok' | 'err'; text: string }) => void;
}> = ({ onNotify }) => {
  const nowLima = new Date(Date.now() - 5 * 3600 * 1000);
  const defaultPeriod = `${nowLima.getUTCFullYear()}${String(nowLima.getUTCMonth() + 1).padStart(2, '0')}`;

  const [kind, setKind] = useState<'rvie' | 'rce'>('rvie');
  const [period, setPeriod] = useState(defaultPeriod);
  const [page, setPage] = useState(1);
  const [loadingSire, setLoadingSire] = useState(false);
  const [sireData, setSireData] = useState<{
    summary: {
      totalSunat: number;
      totalErpMonth?: number;
      matchedCount: number;
      missingInErpCount: number;
      missingInSunatCount?: number;
    };
    items: Array<{ raw: any; fullNumber: string; matchedInErp: boolean }>;
    missingInSunat: Array<{
      fullNumber: string;
      issueDate: string;
      thirdParty: string;
      total: number;
      status: string;
    }>;
  } | null>(null);

  const [sbsDate, setSbsDate] = useState('');
  const [sbsRates, setSbsRates] = useState<Record<string, any> | null>(null);
  const [loadingSbs, setLoadingSbs] = useState(false);

  const handleLoadSbs = async () => {
    setLoadingSbs(true);
    try {
      const res = await fetchSbsExchangeRateApi(sbsDate.trim() || undefined);
      setSbsRates(res.rates || {});
      onNotify({ type: 'ok', text: res.message || 'Tipo de cambio SBS actualizado.' });
    } catch (err: any) {
      onNotify({ type: 'err', text: err?.message || 'Error al consultar Tipo de Cambio SBS.' });
    } finally {
      setLoadingSbs(false);
    }
  };

  const handleLoadSire = async () => {
    setLoadingSire(true);
    try {
      const res = await fetchSireReportApi(kind, period, page);
      setSireData({
        summary: res.summary,
        items: res.items || [],
        missingInSunat: res.missingInSunat || []
      });
      onNotify({
        type: 'ok',
        text: `SIRE ${kind.toUpperCase()} (${period}): ${res.summary.totalSunat} comprobantes obtenidos.`
      });
    } catch (err: any) {
      onNotify({ type: 'err', text: err?.message || 'No se pudo consultar el reporte SIRE.' });
    } finally {
      setLoadingSire(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="p-4 rounded-2xl border border-slate-200 bg-white flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-black text-slate-900 flex items-center gap-2">
            <DollarSign className="w-4 h-4 text-emerald-600" />
            <span>Tipo de Cambio Oficial SBS</span>
          </h3>
          <p className="text-[11px] text-slate-500">Consulta diaria vía APISUNAT v1 para referencias en USD / PEN.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="date"
            value={sbsDate}
            onChange={e => setSbsDate(e.target.value)}
            className="px-2.5 py-1.5 rounded-xl border border-slate-300 text-xs font-mono"
          />
          <button
            type="button"
            disabled={loadingSbs}
            onClick={() => void handleLoadSbs()}
            className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-black cursor-pointer"
          >
            {loadingSbs ? 'Consultando...' : 'Consultar T/C SBS'}
          </button>
          {sbsRates && (
            <div className="px-3 py-1.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-mono font-black text-emerald-900">
              Compra: {sbsRates.compra ?? sbsRates.buy ?? '—'} • Venta: {sbsRates.venta ?? sbsRates.sell ?? '—'}
            </div>
          )}
        </div>
      </div>

      <div className="p-4 rounded-2xl border border-slate-200 bg-white space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-black text-slate-900 flex items-center gap-2">
              <FileSpreadsheet className="w-4 h-4 text-orange-600" />
              <span>Conciliación SIRE SUNAT (RVIE Ventas / RCE Compras)</span>
            </h3>
            <p className="text-[11px] text-slate-500">
              Compara lo reportado en el portal SIRE de SUNAT contra los documentos grabados en GastroERP.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={kind}
              onChange={e => setKind(e.target.value as 'rvie' | 'rce')}
              className="px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-bold"
            >
              <option value="rvie">RVIE — Registro de Ventas</option>
              <option value="rce">RCE — Registro de Compras</option>
            </select>
            <input
              type="text"
              value={period}
              onChange={e => setPeriod(e.target.value.replace(/\D/g, '').slice(0, 6))}
              placeholder="YYYYMM"
              className="w-24 px-3 py-2 rounded-xl border border-slate-300 font-mono text-xs font-bold"
            />
            <input
              type="number"
              min={1}
              value={page}
              onChange={e => setPage(Math.max(1, Number(e.target.value) || 1))}
              className="w-16 px-2.5 py-2 rounded-xl border border-slate-300 font-mono text-xs font-bold"
              title="Página"
            />
            <button
              type="button"
              disabled={loadingSire}
              onClick={() => void handleLoadSire()}
              className="px-4 py-2 rounded-xl bg-orange-600 hover:bg-orange-500 disabled:opacity-50 text-white text-xs font-black cursor-pointer"
            >
              {loadingSire ? 'Consultando...' : 'Consultar & Conciliar'}
            </button>
          </div>
        </div>

        {sireData && (
          <>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                <span className="text-[10px] font-bold uppercase text-slate-500">En SUNAT SIRE</span>
                <div className="text-lg font-black font-mono">{sireData.summary.totalSunat}</div>
              </div>
              <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200">
                <span className="text-[10px] font-bold uppercase text-emerald-700">Cuadrados</span>
                <div className="text-lg font-black font-mono text-emerald-700">{sireData.summary.matchedCount}</div>
              </div>
              <div className="p-3 rounded-xl bg-amber-50 border border-amber-200">
                <span className="text-[10px] font-bold uppercase text-amber-800">En SUNAT, falta en ERP</span>
                <div className="text-lg font-black font-mono text-amber-800">
                  {sireData.summary.missingInErpCount}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200">
                <span className="text-[10px] font-bold uppercase text-rose-800">En ERP, falta en SUNAT</span>
                <div className="text-lg font-black font-mono text-rose-700">
                  {sireData.summary.missingInSunatCount ?? sireData.missingInSunat.length}
                </div>
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-100 text-[10px] uppercase font-bold text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="px-3 py-2.5">Comprobante</th>
                    <th className="px-3 py-2.5">Fecha</th>
                    <th className="px-3 py-2.5">Tercero</th>
                    <th className="px-3 py-2.5 text-right">Total</th>
                    <th className="px-3 py-2.5">Conciliación ERP</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {sireData.items.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-4 py-6 text-center text-slate-400">
                        Sin comprobantes en el período seleccionado.
                      </td>
                    </tr>
                  ) : (
                    sireData.items.map((row, idx) => {
                      const raw = row.raw || {};
                      const det = raw.detalle || raw;
                      return (
                        <tr key={idx} className="hover:bg-slate-50/70">
                          <td className="px-3 py-2 font-mono font-black">
                            {row.fullNumber || `${det.serie || ''}-${det.numero || ''}`}
                          </td>
                          <td className="px-3 py-2 font-mono text-slate-500">
                            {det.fecha_emision || raw.fecha_emision || '—'}
                          </td>
                          <td className="px-3 py-2">
                            {det.razon_social || raw.cliente_denominacion || raw.proveedor || '—'}
                          </td>
                          <td className="px-3 py-2 text-right font-mono font-bold">
                            {det.total ?? raw.total ?? '—'}
                          </td>
                          <td className="px-3 py-2">
                            {row.matchedInErp ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-bold">
                                <CheckCircle2 className="w-3 h-3" /> Cuadrado en ERP
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-bold">
                                <AlertTriangle className="w-3 h-3" /> No encontrado en ERP
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            <div className="space-y-2 pt-2">
              <div className="text-xs font-black text-rose-800 flex items-center justify-between">
                <span>
                  Registrados en GastroERP que NO figuran en SUNAT SIRE ({sireData.missingInSunat.length})
                </span>
                <span className="text-[10px] font-normal text-slate-500">
                  Cruce inverso ERP → SUNAT del período {period}
                </span>
              </div>
              <div className="rounded-2xl border border-rose-200 overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="bg-rose-50 text-[10px] uppercase font-bold text-rose-800 border-b border-rose-200">
                    <tr>
                      <th className="px-3 py-2.5">Comprobante ERP</th>
                      <th className="px-3 py-2.5">Fecha</th>
                      <th className="px-3 py-2.5">Tercero</th>
                      <th className="px-3 py-2.5 text-right">Total</th>
                      <th className="px-3 py-2.5">Alerta</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-rose-100">
                    {sireData.missingInSunat.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="px-4 py-4 text-center text-emerald-700 font-semibold">
                          ✓ Todos los comprobantes locales del período figuran en SUNAT SIRE.
                        </td>
                      </tr>
                    ) : (
                      sireData.missingInSunat.map((m, idx) => (
                        <tr key={idx} className="hover:bg-rose-50/40">
                          <td className="px-3 py-2 font-mono font-black text-slate-900">{m.fullNumber}</td>
                          <td className="px-3 py-2 font-mono text-slate-500">{m.issueDate || '—'}</td>
                          <td className="px-3 py-2">{m.thirdParty}</td>
                          <td className="px-3 py-2 text-right font-mono font-bold">S/ {m.total.toFixed(2)}</td>
                          <td className="px-3 py-2">
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-100 text-rose-800 text-[10px] font-bold">
                              <AlertTriangle className="w-3 h-3" /> Solo en ERP (No figura en SUNAT)
                            </span>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
};

// ============================================================================
// 3. MODAL DE NOTA DE CRÉDITO PARCIAL O NOTA DE DÉBITO (08) (FASE A2)
// ============================================================================
export const PartialCreditOrDebitModal: React.FC<{
  sourceDoc: ElectronicDocumentDto | null;
  mode: 'partial_nc' | 'debit_note';
  onClose: () => void;
  onSuccess: (doc: ElectronicDocumentDto, text: string) => Promise<void> | void;
}> = ({ sourceDoc, mode, onClose, onSuccess }) => {
  const [approverPin, setApproverPin] = useState('');
  const [reasonCode, setReasonCode] = useState(mode === 'partial_nc' ? '07' : '02');
  const [reasonDesc, setReasonDesc] = useState(
    mode === 'partial_nc' ? 'Devolución parcial por ítem' : 'Aumento en el valor'
  );
  const [items, setItems] = useState<Array<{ description: string; quantity: string; unitPriceWithIgv: string }>>([
    { description: '', quantity: '1', unitPriceWithIgv: '' }
  ]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!sourceDoc) return;
    setApproverPin('');
    setReasonCode(mode === 'partial_nc' ? '07' : '02');
    setReasonDesc(mode === 'partial_nc' ? 'Devolución parcial por ítem' : 'Aumento en el valor');
    setItems([
      {
        description:
          mode === 'partial_nc' ? 'Devolución parcial de consumo' : 'Cargo adicional / ajuste',
        quantity: '1',
        unitPriceWithIgv: mode === 'partial_nc' ? String(Number((sourceDoc.totalAmount / 2).toFixed(2))) : '5.00'
      }
    ]);
    setError(null);
  }, [sourceDoc, mode]);

  if (!sourceDoc) return null;

  const computedTotal = items.reduce(
    (acc, it) => acc + (Number(it.quantity) || 0) * (Number(it.unitPriceWithIgv) || 0),
    0
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!approverPin.trim()) {
      setError('Ingresa el PIN de supervisor (Admin o Master) para autorizar.');
      return;
    }
    const cleanItems = items
      .filter(it => it.description.trim() && Number(it.quantity) > 0 && Number(it.unitPriceWithIgv) > 0)
      .map(it => {
        const qty = Number(it.quantity);
        const unit = Number(it.unitPriceWithIgv);
        return {
          description: it.description.trim(),
          quantity: qty,
          unitPriceWithIgv: Number(unit.toFixed(2)),
          lineTotalWithIgv: Number((qty * unit).toFixed(2))
        };
      });

    if (cleanItems.length === 0) {
      setError('Debes indicar al menos un ítem válido con cantidad y monto mayor a 0.');
      return;
    }

    setBusy(true);
    try {
      const res =
        mode === 'partial_nc'
          ? await issuePartialCreditNoteApi(sourceDoc.id, {
              approverPin: approverPin.trim(),
              reasonCode: reasonCode === '03' ? '03' : '07',
              reasonDescription: reasonDesc.trim() || 'Devolución parcial por ítem',
              items: cleanItems
            })
          : await issueDebitNoteApi(sourceDoc.id, {
              approverPin: approverPin.trim(),
              reasonCode,
              reasonDescription: reasonDesc.trim() || 'Aumento en el valor',
              items: cleanItems
            });
      await onSuccess(
        res.document,
        `${mode === 'partial_nc' ? 'NC Parcial' : 'Nota de Débito'} ${res.document.fullNumber} emitida.`
      );
      onClose();
    } catch (err: any) {
      setError(err?.message || 'Error al emitir el comprobante.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/75 backdrop-blur-sm z-50 flex items-center justify-center p-4">
      <div className="bg-white text-slate-900 border border-slate-300 rounded-3xl p-5 max-w-lg w-full shadow-2xl space-y-4">
        <div className="flex items-start justify-between pb-3 border-b border-slate-200">
          <div>
            <span className="text-[10px] font-mono uppercase font-bold text-orange-600">
              {mode === 'partial_nc' ? 'Nota de Crédito Parcial (07)' : 'Nota de Débito Electrónica (08)'}
            </span>
            <h3 className="text-base font-black mt-0.5">
              Documento base: {sourceDoc.fullNumber} (S/ {sourceDoc.totalAmount.toFixed(2)})
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {error && (
          <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-bold">
            {error}
          </div>
        )}

        <form onSubmit={e => void handleSubmit(e)} className="space-y-3 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <div>
              <label className="text-[10px] font-bold uppercase text-slate-500">Motivo SUNAT</label>
              <select
                value={reasonCode}
                onChange={e => setReasonCode(e.target.value)}
                className="mt-1 w-full px-2.5 py-2 rounded-xl border border-slate-300 bg-white font-bold"
              >
                {mode === 'partial_nc' ? (
                  <>
                    <option value="07">07 — Devolución por ítem</option>
                    <option value="03">03 — Corrección descripción</option>
                  </>
                ) : (
                  DEBIT_REASONS.map(r => (
                    <option key={r.code} value={r.code}>
                      {r.label}
                    </option>
                  ))
                )}
              </select>
            </div>
            <div>
              <label className="text-[10px] font-bold uppercase text-slate-500">Descripción motivo</label>
              <input
                type="text"
                required
                value={reasonDesc}
                onChange={e => setReasonDesc(e.target.value)}
                className="mt-1 w-full px-2.5 py-2 rounded-xl border border-slate-300"
              />
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-[10px] font-bold uppercase text-slate-500">
                Detalle a {mode === 'partial_nc' ? 'descontar/devolver' : 'incrementar'}
              </label>
              <button
                type="button"
                onClick={() => setItems(prev => [...prev, { description: '', quantity: '1', unitPriceWithIgv: '0' }])}
                className="text-[11px] font-black text-orange-600 hover:underline cursor-pointer"
              >
                + Añadir línea
              </button>
            </div>
            {items.map((it, idx) => (
              <div key={idx} className="grid grid-cols-12 gap-1.5 items-center">
                <input
                  type="text"
                  required
                  value={it.description}
                  onChange={e =>
                    setItems(prev => prev.map((r, i) => (i === idx ? { ...r, description: e.target.value } : r)))
                  }
                  placeholder="Descripción *"
                  className="col-span-6 px-2.5 py-1.5 rounded-xl border border-slate-300"
                />
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  required
                  value={it.quantity}
                  onChange={e =>
                    setItems(prev => prev.map((r, i) => (i === idx ? { ...r, quantity: e.target.value } : r)))
                  }
                  className="col-span-2 px-2 py-1.5 rounded-xl border border-slate-300 font-mono"
                />
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  required
                  value={it.unitPriceWithIgv}
                  onChange={e =>
                    setItems(prev =>
                      prev.map((r, i) => (i === idx ? { ...r, unitPriceWithIgv: e.target.value } : r))
                    )
                  }
                  placeholder="P/U c/IGV"
                  className="col-span-3 px-2 py-1.5 rounded-xl border border-slate-300 font-mono font-bold"
                />
                {items.length > 1 && (
                  <button
                    type="button"
                    onClick={() => setItems(prev => prev.filter((_, i) => i !== idx))}
                    className="col-span-1 text-rose-600 font-black cursor-pointer"
                  >
                    ✕
                  </button>
                )}
              </div>
            ))}
            <div className="text-right font-mono font-black text-slate-900">
              Total documento: S/ {computedTotal.toFixed(2)}
            </div>
          </div>

          <div>
            <label className="text-[10px] font-bold uppercase text-slate-500">
              PIN de Autorización (Admin / Master Tech) *
            </label>
            <input
              type="password"
              required
              value={approverPin}
              onChange={e => setApproverPin(e.target.value)}
              placeholder="PIN supervisor..."
              className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300 font-mono font-bold"
            />
          </div>

          <div className="flex gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={busy}
              className="flex-1 py-2.5 rounded-xl bg-orange-600 hover:bg-orange-500 disabled:opacity-50 text-white font-black shadow cursor-pointer"
            >
              {busy ? 'Emitiendo...' : mode === 'partial_nc' ? 'Emitir NC Parcial' : 'Emitir Nota Débito'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
