import React, { useEffect, useState } from 'react';
import { RefreshCw, X } from 'lucide-react';
import {
  convertTicketToCpeApi,
  lookupPadronCustomerApi,
  voidAndReissueBillingDocumentApi,
  type ElectronicDocumentDto,
  type FiscalCustomerPayload,
  type TaxRegime
} from '../services/apiService';
import { getCustomerDocInputProps, sanitizeCustomerDocNumber } from '../lib/docSanitizer';

function validateTargetCustomer(
  targetDocType: '01' | '03',
  totalAmount: number,
  docNum: string,
  name: string
): string | null {
  const cleanNum = docNum.trim();
  const cleanName = name.trim();
  if (targetDocType === '01') {
    if (!/^\d{11}$/.test(cleanNum)) {
      return 'Para emitir Factura (01) debes ingresar un RUC válido de 11 dígitos.';
    }
    if (cleanName.length < 3) {
      return 'Debes ingresar la Razón Social del cliente para Factura.';
    }
    return null;
  }
  if (totalAmount >= 700) {
    if (!/^[A-Za-z0-9-]{8,15}$/.test(cleanNum) || cleanNum === '00000000') {
      return 'Boletas desde S/ 700.00 requieren DNI (8 dígitos) o documento válido.';
    }
    if (cleanName.length < 3 || cleanName.toUpperCase() === 'CLIENTES VARIOS') {
      return 'Boletas desde S/ 700.00 requieren el nombre completo del cliente.';
    }
  }
  return null;
}

function buildCustomerData(
  targetDocType: '01' | '03',
  custDocType: '0' | '1' | '4' | '6' | '7',
  docNum: string,
  name: string,
  address: string
): FiscalCustomerPayload {
  if (targetDocType === '01') {
    return { docType: '6', docNumber: docNum.trim(), name: name.trim(), address: address.trim() };
  }
  const cleanNum = docNum.trim();
  const cleanName = name.trim() || 'CLIENTES VARIOS';
  if (!cleanNum || cleanNum === '00000000') {
    return { docType: '0', docNumber: '00000000', name: cleanName, address: address.trim() };
  }
  return {
    docType: custDocType === '0' ? '1' : custDocType,
    docNumber: cleanNum,
    name: cleanName,
    address: address.trim()
  };
}

// ============================================================================
// 1. MODAL RÁPIDO: CANJEAR NOTA DE VENTA (00) A BOLETA (03) O FACTURA (01)
// ============================================================================
export const QuickConvertTicketModal: React.FC<{
  sourceDoc: ElectronicDocumentDto | null;
  taxRegime: TaxRegime;
  onClose: () => void;
  onSuccess: (doc: ElectronicDocumentDto) => Promise<void> | void;
}> = ({ sourceDoc, taxRegime, onClose, onSuccess }) => {
  const [targetType, setTargetType] = useState<'01' | '03'>('03');
  const [custDocType, setCustDocType] = useState<'0' | '1' | '4' | '6' | '7'>('1');
  const [docNumber, setDocNumber] = useState('');
  const [custName, setCustName] = useState('');
  const [custAddress, setCustAddress] = useState('');
  const [lookupBusy, setLookupBusy] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!sourceDoc) return;
    setTargetType('03');
    setCustDocType(sourceDoc.customerDocNumber && sourceDoc.customerDocNumber !== '00000000' ? '1' : '0');
    setDocNumber(sourceDoc.customerDocNumber === '00000000' ? '' : sourceDoc.customerDocNumber);
    setCustName(sourceDoc.customerName === 'CLIENTES VARIOS' ? '' : sourceDoc.customerName);
    setCustAddress(sourceDoc.customerAddress || '');
    setError(null);
  }, [sourceDoc]);

  if (!sourceDoc) return null;

  const activeDocType = targetType === '01' ? '6' : custDocType;
  const docProps = getCustomerDocInputProps(activeDocType);

  const handleLookup = async () => {
    if (activeDocType !== '1' && activeDocType !== '6') return;
    setLookupBusy(true);
    setError(null);
    try {
      const res = await lookupPadronCustomerApi(activeDocType, docNumber.trim(), true);
      if (res.found && res.name) {
        setCustName(res.name);
        if (activeDocType === '6' && res.address) setCustAddress(res.address);
      } else if (res.message) {
        setError(res.message);
      }
    } catch (err: any) {
      setError(err?.message || 'No se pudo consultar DNI/RUC.');
    } finally {
      setLookupBusy(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const valErr = validateTargetCustomer(targetType, sourceDoc.totalAmount, docNumber, custName);
    if (valErr) {
      setError(valErr);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await convertTicketToCpeApi(sourceDoc.id, {
        targetDocType: targetType,
        customer: buildCustomerData(targetType, custDocType, docNumber, custName, custAddress)
      });
      await onSuccess(res.document);
      onClose();
    } catch (err: any) {
      setError(err?.message || 'No se pudo convertir la Nota de Venta.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/75 backdrop-blur-sm z-50 flex items-center justify-center p-4">
      <div className="bg-white text-slate-900 border border-slate-300 rounded-3xl p-5 max-w-md w-full shadow-2xl space-y-4">
        <div className="flex items-start justify-between pb-3 border-b border-slate-200">
          <div>
            <span className="text-[10px] font-mono uppercase font-bold text-orange-600">
              Canje a Comprobante SUNAT
            </span>
            <h3 className="text-base font-black mt-0.5">
              {sourceDoc.fullNumber} • S/ {sourceDoc.totalAmount.toFixed(2)}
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
          <div className="grid grid-cols-2 gap-2">
            {(['03', '01'] as const).map(t => {
              const blocked = t === '01' && taxRegime === 'NRUS';
              return (
                <button
                  key={t}
                  type="button"
                  disabled={blocked}
                  onClick={() => {
                    setTargetType(t);
                    const nextDoc = t === '01' ? '6' : '1';
                    setCustDocType(nextDoc);
                    setDocNumber(prev => sanitizeCustomerDocNumber(prev, nextDoc));
                  }}
                  className={`py-2 rounded-xl border font-black cursor-pointer disabled:opacity-40 ${
                    targetType === t
                      ? 'bg-orange-600 text-white border-orange-500'
                      : 'bg-slate-50 border-slate-300 text-slate-700'
                  }`}
                >
                  {t === '03' ? 'Boleta (03)' : blocked ? 'Factura (No NRUS)' : 'Factura (01)'}
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-3 gap-2">
            <select
              disabled={targetType === '01'}
              value={targetType === '01' ? '6' : custDocType}
              onChange={e => {
                const nextDoc = e.target.value as '0' | '1' | '4' | '6' | '7';
                setCustDocType(nextDoc);
                setDocNumber(prev => sanitizeCustomerDocNumber(prev, nextDoc));
              }}
              className="px-2.5 py-2 rounded-xl border border-slate-300 bg-slate-50 font-bold"
            >
              {targetType === '01' ? (
                <option value="6">RUC</option>
              ) : (
                <>
                  <option value="1">DNI</option>
                  <option value="4">CE</option>
                  <option value="0">Sin doc.</option>
                </>
              )}
            </select>
            <div className="col-span-2 flex gap-1.5">
              <input
                type="text"
                disabled={activeDocType === '0'}
                maxLength={docProps.maxLength}
                inputMode={docProps.inputMode}
                value={docNumber}
                onChange={e => setDocNumber(sanitizeCustomerDocNumber(e.target.value, activeDocType))}
                placeholder={targetType === '01' ? 'RUC 11 dígitos *' : activeDocType === '1' ? 'DNI 8 dígitos' : 'Opcional'}
                className="flex-1 min-w-0 px-3 py-2 rounded-xl border border-slate-300 font-mono font-bold disabled:bg-slate-100"
              />
              {(activeDocType === '1' || activeDocType === '6') && (
                <button
                  type="button"
                  disabled={lookupBusy}
                  onClick={() => void handleLookup()}
                  title="Buscar datos en caché o padrón RENIEC/SUNAT"
                  className="px-2.5 py-2 rounded-xl border border-slate-300 bg-slate-50 hover:bg-slate-100 cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${lookupBusy ? 'animate-spin' : ''}`} />
                </button>
              )}
            </div>
          </div>

          <input
            type="text"
            value={custName}
            onChange={e => setCustName(e.target.value)}
            placeholder={targetType === '01' ? 'Razón Social *' : 'Nombre del cliente (opcional < S/ 700)'}
            className="w-full px-3 py-2 rounded-xl border border-slate-300 font-semibold"
          />

          {targetType === '01' && (
            <input
              type="text"
              value={custAddress}
              onChange={e => setCustAddress(e.target.value)}
              placeholder="Dirección fiscal (opcional)"
              className="w-full px-3 py-2 rounded-xl border border-slate-300 font-semibold"
            />
          )}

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
              className="flex-1 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-black shadow cursor-pointer"
            >
              {busy ? 'Emitiendo...' : 'Emitir Comprobante'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

// ============================================================================
// 2. MODAL RÁPIDO: MODIFICAR COMPROBANTE (ANULAR + REEMITIR CON PIN)
// ============================================================================
export const QuickModifyCpeModal: React.FC<{
  sourceDoc: ElectronicDocumentDto | null;
  taxRegime: TaxRegime;
  onClose: () => void;
  onSuccess: (reissued: ElectronicDocumentDto) => Promise<void> | void;
}> = ({ sourceDoc, taxRegime, onClose, onSuccess }) => {
  const [approverPin, setApproverPin] = useState('');
  const [reasonCode, setReasonCode] = useState('01');
  const [reasonDesc, setReasonDesc] = useState('Corrección de datos del comprobante');
  const [voidChannel, setVoidChannel] = useState<'credit_note' | 'direct_void'>('direct_void');
  const [targetType, setTargetType] = useState<'01' | '03'>('03');
  const [custDocType, setCustDocType] = useState<'0' | '1' | '4' | '6' | '7'>('1');
  const [docNumber, setDocNumber] = useState('');
  const [custName, setCustName] = useState('');
  const [custAddress, setCustAddress] = useState('');
  const [lookupBusy, setLookupBusy] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const canDirectVoid = (() => {
    if (!sourceDoc || (sourceDoc.docType !== '01' && sourceDoc.docType !== '03')) return false;
    const todayLima = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima' }).format(new Date());
    const issueMs = Date.parse(`${sourceDoc.issueDate}T00:00:00Z`);
    const todayMs = Date.parse(`${todayLima}T00:00:00Z`);
    const days = Number.isFinite(issueMs) && Number.isFinite(todayMs) ? Math.max(0, Math.floor((todayMs - issueMs) / 86_400_000)) : 999;
    return sourceDoc.docType === '01' ? days <= 3 : days <= 5;
  })();

  useEffect(() => {
    if (!sourceDoc) return;
    setApproverPin('');
    setReasonCode('01');
    setReasonDesc('Corrección de datos del comprobante');
    setVoidChannel(canDirectVoid ? 'direct_void' : 'credit_note');
    const nextType: '01' | '03' = taxRegime === 'NRUS' ? '03' : sourceDoc.docType === '01' ? '01' : '03';
    setTargetType(nextType);
    setCustDocType(nextType === '01' ? '6' : '1');
    setDocNumber('');
    setCustName('');
    setCustAddress('');
    setError(null);
  }, [sourceDoc, taxRegime, canDirectVoid]);

  if (!sourceDoc) return null;

  const activeDocType = targetType === '01' ? '6' : custDocType;
  const docProps = getCustomerDocInputProps(activeDocType);

  const handleLookup = async () => {
    if (activeDocType !== '1' && activeDocType !== '6') return;
    setLookupBusy(true);
    setError(null);
    try {
      const res = await lookupPadronCustomerApi(activeDocType, docNumber.trim(), true);
      if (res.found && res.name) {
        setCustName(res.name);
        if (activeDocType === '6' && res.address) setCustAddress(res.address);
      } else if (res.message) {
        setError(res.message);
      }
    } catch (err: any) {
      setError(err?.message || 'No se pudo consultar DNI/RUC.');
    } finally {
      setLookupBusy(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!approverPin.trim()) {
      setError('Ingresa el PIN de autorización (Admin / Master Tech).');
      return;
    }
    const valErr = validateTargetCustomer(targetType, sourceDoc.totalAmount, docNumber, custName);
    if (valErr) {
      setError(valErr);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await voidAndReissueBillingDocumentApi(sourceDoc.id, {
        approverPin: approverPin.trim(),
        reasonCode,
        reasonDescription: reasonDesc.trim() || 'Corrección de comprobante',
        voidChannel,
        reissueTarget: {
          docType: targetType,
          customer: buildCustomerData(targetType, custDocType, docNumber, custName, custAddress)
        }
      });
      if (res.reissuedDocument) {
        await onSuccess(res.reissuedDocument);
      }
      onClose();
    } catch (err: any) {
      setError(err?.message || 'Error al modificar y reemitir el comprobante.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/75 backdrop-blur-sm z-50 flex items-center justify-center p-4">
      <div className="bg-white text-slate-900 border border-slate-300 rounded-3xl p-5 max-w-lg w-full max-h-[92vh] overflow-y-auto shadow-2xl space-y-4">
        <div className="flex items-start justify-between pb-3 border-b border-slate-200">
          <div>
            <span className="text-[10px] font-mono uppercase font-bold text-rose-600">
              Anular y Reemitir (Requiere Autorización)
            </span>
            <h3 className="text-base font-black mt-0.5">
              Comprobante actual: {sourceDoc.fullNumber} • S/ {sourceDoc.totalAmount.toFixed(2)}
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
              <label className="text-[10px] font-bold uppercase text-slate-500">PIN Supervisor (Admin/Master) *</label>
              <input
                type="password"
                inputMode="numeric"
                required
                maxLength={8}
                value={approverPin}
                onChange={e => setApproverPin(e.target.value.replace(/\D/g, ''))}
                placeholder="PIN autorización..."
                className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300 font-mono font-black"
              />
            </div>
            <div>
              <label className="text-[10px] font-bold uppercase text-slate-500">Motivo SUNAT</label>
              <select
                value={reasonCode}
                onChange={e => setReasonCode(e.target.value)}
                className="mt-1 w-full px-2.5 py-2 rounded-xl border border-slate-300 bg-slate-50 font-bold"
              >
                <option value="01">01 — Anulación / Cambio Boleta↔Factura</option>
                <option value="02">02 — Error en el RUC/DNI</option>
                <option value="03">03 — Corrección en datos del cliente</option>
              </select>
            </div>
          </div>

          <input
            type="text"
            required
            value={reasonDesc}
            onChange={e => setReasonDesc(e.target.value)}
            placeholder="Sustento de modificación *"
            className="w-full px-3 py-2 rounded-xl border border-slate-300 font-semibold"
          />

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={!canDirectVoid}
              onClick={() => setVoidChannel('direct_void')}
              className={`p-2 rounded-xl border text-left text-[11px] cursor-pointer disabled:opacity-45 ${
                voidChannel === 'direct_void' ? 'bg-slate-900 text-white border-slate-900' : 'bg-slate-50 border-slate-300'
              }`}
            >
              <div className="font-black">Baja / Resumen Directo</div>
              <div className="text-[10px] opacity-80">Sin gastar Nota de Crédito</div>
            </button>
            <button
              type="button"
              onClick={() => setVoidChannel('credit_note')}
              className={`p-2 rounded-xl border text-left text-[11px] cursor-pointer ${
                voidChannel === 'credit_note' ? 'bg-orange-600 text-white border-orange-500' : 'bg-slate-50 border-slate-300'
              }`}
            >
              <div className="font-black">Nota de Crédito (07)</div>
              <div className="text-[10px] opacity-80">Válida siempre</div>
            </button>
          </div>

          <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200 space-y-2.5">
            <div className="text-[10px] font-black uppercase text-orange-700">Nuevo Comprobante a Emitir</div>
            <div className="grid grid-cols-2 gap-2">
              {(['03', '01'] as const).map(t => {
                const blocked = t === '01' && taxRegime === 'NRUS';
                return (
                  <button
                    key={t}
                    type="button"
                    disabled={blocked}
                    onClick={() => {
                      setTargetType(t);
                      const nextDoc = t === '01' ? '6' : '1';
                      setCustDocType(nextDoc);
                      setDocNumber(prev => sanitizeCustomerDocNumber(prev, nextDoc));
                    }}
                    className={`py-1.5 rounded-xl border font-black cursor-pointer disabled:opacity-40 ${
                      targetType === t ? 'bg-orange-600 text-white border-orange-500' : 'bg-white border-slate-300'
                    }`}
                  >
                    {t === '03' ? 'Boleta (03)' : blocked ? 'Factura (No NRUS)' : 'Factura (01)'}
                  </button>
                );
              })}
            </div>

            <div className="grid grid-cols-3 gap-2">
              <select
                disabled={targetType === '01'}
                value={targetType === '01' ? '6' : custDocType}
                onChange={e => {
                  const nextDoc = e.target.value as '0' | '1' | '4' | '6' | '7';
                  setCustDocType(nextDoc);
                  setDocNumber(prev => sanitizeCustomerDocNumber(prev, nextDoc));
                }}
                className="px-2 py-2 rounded-xl border border-slate-300 bg-white font-bold"
              >
                {targetType === '01' ? (
                  <option value="6">RUC</option>
                ) : (
                  <>
                    <option value="1">DNI</option>
                    <option value="4">CE</option>
                    <option value="0">Sin doc.</option>
                  </>
                )}
              </select>
              <div className="col-span-2 flex gap-1.5">
                <input
                  type="text"
                  disabled={activeDocType === '0'}
                  maxLength={docProps.maxLength}
                  inputMode={docProps.inputMode}
                  value={docNumber}
                  onChange={e => setDocNumber(sanitizeCustomerDocNumber(e.target.value, activeDocType))}
                  placeholder={targetType === '01' ? 'RUC 11 dígitos *' : activeDocType === '1' ? 'DNI 8 dígitos' : 'Opcional'}
                  className="flex-1 min-w-0 px-3 py-2 rounded-xl border border-slate-300 bg-white font-mono font-bold disabled:bg-slate-100"
                />
                {(activeDocType === '1' || activeDocType === '6') && (
                  <button
                    type="button"
                    disabled={lookupBusy}
                    onClick={() => void handleLookup()}
                    title="Consultar DNI/RUC en caché o padrón RENIEC/SUNAT"
                    className="px-2.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${lookupBusy ? 'animate-spin' : ''}`} />
                  </button>
                )}
              </div>
            </div>

            <input
              type="text"
              value={custName}
              onChange={e => setCustName(e.target.value)}
              placeholder={targetType === '01' ? 'Razón Social *' : 'Nombre del cliente'}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white font-semibold"
            />
            {targetType === '01' && (
              <input
                type="text"
                value={custAddress}
                onChange={e => setCustAddress(e.target.value)}
                placeholder="Dirección fiscal (opcional)"
                className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white font-semibold"
              />
            )}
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
              className="flex-1 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-white font-black shadow cursor-pointer"
            >
              {busy ? 'Procesando...' : 'Autorizar, Anular y Reemitir'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
