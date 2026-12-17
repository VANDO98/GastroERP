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
  X,
  FileCheck2,
  RefreshCw,
  Share2
} from 'lucide-react';
import type { CompanyConfig, Order, TableOrder } from '../types';
import type { CheckoutOptions } from '../context/AppContext';
import {
  lookupPadronCustomerApi,
  type BillingDetractionDto,
  type BillingInstallmentDto,
  type BillingPrepaymentDto,
  type ElectronicDocumentDto,
  type FiscalCustomerPayload,
  type LoginStaffOption,
  type PosFiscalConfigDto,
  type TaxRegime
} from '../services/apiService';
import { generateQrDataUrl } from '../lib/qrSvg';
import { triggerDocumentPrint } from '../lib/deviceMode';
import { shareOrDownloadTicketPdf } from '../lib/ticketPdfGenerator';
import { getCustomerDocInputProps, sanitizeCustomerDocNumber } from '../lib/docSanitizer';
import { formatIgvRateLabel, getDocTypeTitle, getSunatStatusLabel } from './BillingReceiptModal';

export interface PosFiscalSelection {
  docType: '00' | '01' | '03';
  customer?: FiscalCustomerPayload;
  isFreeCourtesy?: boolean;
  dueDate?: string;
  observation?: string;
  purchaseOrderRef?: string;
  installments?: BillingInstallmentDto[];
  detraction?: BillingDetractionDto;
  retention?: { amount: number };
  prepayments?: BillingPrepaymentDto[];
}

export interface CheckoutModalProps {
  isOpen: boolean;
  onClose: () => void;
  table: TableOrder;
  initialMethod: 'efectivo' | 'yape_plin' | 'tarjeta' | 'mixto';
  autoDisposablesCharge: number;
  isLight: boolean;
  fiscalConfig?: PosFiscalConfigDto | null;
  currentUserRole?: LoginStaffOption['role'];
  onConfirm: (
    method: 'efectivo' | 'yape_plin' | 'tarjeta' | 'mixto',
    options: CheckoutOptions,
    openReceiptAfter: boolean,
    fiscalSelection?: PosFiscalSelection
  ) => void;
}

export const PosCheckoutModal: React.FC<CheckoutModalProps> = ({
  isOpen,
  onClose,
  table,
  initialMethod,
  autoDisposablesCharge,
  isLight,
  fiscalConfig,
  currentUserRole,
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
  const [selectedDocType, setSelectedDocType] = useState<'00' | '01' | '03'>('00');
  const [custDocType, setCustDocType] = useState<'0' | '1' | '4' | '6' | '7' | 'B' | 'F'>('1');
  const [custDocNumber, setCustDocNumber] = useState<string>('');
  const [custName, setCustName] = useState<string>('');
  const [custAddress, setCustAddress] = useState<string>('');
  const [isFreeCourtesy, setIsFreeCourtesy] = useState<boolean>(false);
  const [isCreditSale, setIsCreditSale] = useState<boolean>(false);
  const [dueDate, setDueDate] = useState<string>('');
  const [installments, setInstallments] = useState<BillingInstallmentDto[]>([]);
  const [showCorporateBlock, setShowCorporateBlock] = useState<boolean>(false);
  const [observation, setObservation] = useState<string>('');
  const [purchaseOrderRef, setPurchaseOrderRef] = useState<string>('');
  const [enableDetraction, setEnableDetraction] = useState<boolean>(false);
  const [detractionCode, setDetractionCode] = useState<string>('037');
  const [detractionPercent, setDetractionPercent] = useState<string>('12');
  const [detractionBankAccount, setDetractionBankAccount] = useState<string>('');
  const [enableRetention, setEnableRetention] = useState<boolean>(false);
  const [retentionAmount, setRetentionAmount] = useState<string>('');
  const [enablePrepayment, setEnablePrepayment] = useState<boolean>(false);
  const [prepaymentSeries, setPrepaymentSeries] = useState<string>('');
  const [prepaymentNumber, setPrepaymentNumber] = useState<string>('');
  const [prepaymentAmount, setPrepaymentAmount] = useState<string>('');
  const [padronBusy, setPadronBusy] = useState<boolean>(false);
  const [padronFeedback, setPadronFeedback] = useState<{
    tone: 'emerald' | 'sky' | 'amber' | 'slate';
    text: string;
  } | null>(null);
  const prevOpenRef = useRef<boolean>(false);
  const prevTableIdRef = useRef<string>('');
  const lastAutoLookupKeyRef = useRef<string>('');

  const billingMode = fiscalConfig?.billingMode || 'INTERNAL_ONLY';
  const taxRegime = fiscalConfig?.taxRegime || 'GENERAL';
  const flags = fiscalConfig?.featureFlags;
  const isNrus = taxRegime === 'NRUS';
  const isProduction = fiscalConfig?.environment === 'PRODUCTION';
  const allowedInternalRoles = fiscalConfig?.allowInternalTicketRoles || ['admin', 'master_tech'];
  const canEmitInternalTicket =
    billingMode === 'INTERNAL_ONLY' ||
    (billingMode !== 'STRICT_FISCAL' &&
      (!isProduction || !currentUserRole || allowedInternalRoles.includes(currentUserRole)));
  const igvRate = fiscalConfig?.igvRate ?? 0.18;
  const igvLabel = formatIgvRateLabel(igvRate);
  const needsResync = Boolean(fiscalConfig?.needsCorrelativeResync);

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
    const defaultDoc: '00' | '01' | '03' =
      (billingMode === 'STRICT_FISCAL' || (isProduction && billingMode !== 'INTERNAL_ONLY') || !canEmitInternalTicket) && !needsResync
        ? '03'
        : '00';
    setSelectedDocType(defaultDoc);
    setCustDocType(defaultDoc === '03' ? '1' : '0');
    setCustDocNumber('');
    setCustName(table.customerName && table.customerName !== 'CLIENTES VARIOS' ? table.customerName : '');
    setCustAddress('');
    setIsFreeCourtesy(false);
    setIsCreditSale(false);
    setDueDate('');
    setInstallments([]);
    setShowCorporateBlock(false);
    setObservation('');
    setPurchaseOrderRef('');
    setEnableDetraction(false);
    setDetractionCode('037');
    setDetractionPercent('12');
    setDetractionBankAccount('');
    setEnableRetention(false);
    setRetentionAmount('');
    setEnablePrepayment(false);
    setPrepaymentSeries('');
    setPrepaymentNumber('');
    setPrepaymentAmount('');
    setPadronBusy(false);
    setPadronFeedback(null);
    lastAutoLookupKeyRef.current = '';
  }, [isOpen, initialMethod, table.tableId, table.items, table.customerName, billingMode, needsResync]);

  const runPadronLookup = async (docType: '1' | '6', docNumber: string, forceRefresh = false) => {
    setPadronBusy(true);
    try {
      const res = await lookupPadronCustomerApi(docType, docNumber, forceRefresh);
      if (res.found && res.name) {
        setCustName(res.name);
        if (docType === '6' && res.address) {
          setCustAddress(res.address);
        }
        const badSunatState =
          docType === '6' &&
          ((res.status && res.status.toUpperCase() !== 'ACTIVO') ||
            (res.condition && res.condition.toUpperCase() !== 'HABIDO'));

        if (badSunatState) {
          setPadronFeedback({
            tone: 'amber',
            text: `RUC en estado ${res.status || '?'} / ${res.condition || '?'}. Verifica antes de facturar.`
          });
        } else if (res.source === 'CACHE') {
          setPadronFeedback({
            tone: 'emerald',
            text: 'Caché verificada en BD (0 consultas externas gastadas).'
          });
        } else if (res.source === 'PADRON_API') {
          setPadronFeedback({
            tone: 'sky',
            text: 'Verificado con padrón oficial y guardado en caché.'
          });
        } else {
          setPadronFeedback({
            tone: 'slate',
            text: 'Recuperado de historial local guardado en BD.'
          });
        }
      } else {
        setPadronFeedback({
          tone: res.offlineFallback ? 'slate' : 'amber',
          text: res.message || 'Sin coincidencias. Puedes ingresar el nombre manualmente.'
        });
      }
    } catch (err: any) {
      setPadronFeedback({
        tone: 'slate',
        text: err?.message || 'Sin conexión al padrón. Puedes escribir el nombre manualmente.'
      });
    } finally {
      setPadronBusy(false);
    }
  };

  useEffect(() => {
    if (!isOpen) return;
    const effectiveType: '1' | '6' | null =
      selectedDocType === '01' ? '6' : selectedDocType === '03' && custDocType === '1' ? '1' : null;
    const cleanNum = custDocNumber.trim();
    if (!effectiveType) {
      setPadronFeedback(null);
      return;
    }
    const isComplete =
      (effectiveType === '6' && /^\d{11}$/.test(cleanNum)) ||
      (effectiveType === '1' && /^\d{8}$/.test(cleanNum));
    if (!isComplete) {
      lastAutoLookupKeyRef.current = '';
      setPadronFeedback(null);
      return;
    }
    const lookupKey = `${effectiveType}:${cleanNum}`;
    if (lastAutoLookupKeyRef.current === lookupKey) return;
    lastAutoLookupKeyRef.current = lookupKey;
    void runPadronLookup(effectiveType, cleanNum, false);
  }, [isOpen, selectedDocType, custDocType, custDocNumber]);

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
  const rawFinalTotal = Number(Math.max(0, grossSubtotal - parsedDiscount).toFixed(2));
  const isFreeOperation = Boolean(
    flags?.enableFreeAndExempt && selectedDocType !== '00' && isFreeCourtesy
  );
  const finalTotal = isFreeOperation ? 0 : rawFinalTotal;

  const igvBase = isFreeOperation
    ? 0
    : Number((finalTotal / (1 + igvRate)).toFixed(2));
  const igvAmount = isFreeOperation ? 0 : Number((finalTotal - igvBase).toFixed(2));

  const parsedCashReceived = cashReceivedStr === '' ? finalTotal : Number(cashReceivedStr) || 0;
  const cashChange = Number(Math.max(0, parsedCashReceived - finalTotal).toFixed(2));
  const cashMissing = method === 'efectivo' && parsedCashReceived + 0.001 < finalTotal;

  const mixEfVal = Number(mixEfectivo) || 0;
  const mixYpVal = Number(mixYape) || 0;
  const mixTjVal = Number(mixTarjeta) || 0;
  const mixSum = Number((mixEfVal + mixYpVal + mixTjVal).toFixed(2));
  const mixDiff = Number((finalTotal - mixSum).toFixed(2));
  const mixInvalid = method === 'mixto' && Math.abs(mixDiff) > 0.01;

  const cleanDocNum = custDocNumber.trim();
  const cleanCustName = custName.trim();
  const quarantineBlockingFiscal = needsResync && (selectedDocType !== '00' || billingMode === 'STRICT_FISCAL');
  const facturaInvalid =
    selectedDocType === '01' && (!/^\d{11}$/.test(cleanDocNum) || cleanCustName.length < 3);
  const boletaDocValid =
    custDocType === '1'
      ? /^\d{8}$/.test(cleanDocNum)
      : /^[A-Za-z0-9-]{5,15}$/.test(cleanDocNum);
  const boleta700Invalid =
    selectedDocType === '03' &&
    finalTotal >= 700 &&
    (!boletaDocValid || cleanDocNum === '00000000' || cleanCustName.length < 3);
  const creditInvalid = Boolean(
    flags?.enableCreditAndDebitNote &&
      selectedDocType === '01' &&
      isCreditSale &&
      (installments.length === 0 ||
        installments.some(c => !(Number(c.amount) > 0) || !/^\d{4}-\d{2}-\d{2}$/.test(c.dueDate || '')))
  );

  const splitEmpty = splitMode && selectedSplitIds.length === 0;
  const canConfirm =
    !cashMissing &&
    !mixInvalid &&
    !splitEmpty &&
    !quarantineBlockingFiscal &&
    !facturaInvalid &&
    !boleta700Invalid &&
    !creditInvalid &&
    finalTotal >= 0;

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

    let customerPayload: FiscalCustomerPayload | undefined;
    if (selectedDocType === '01') {
      customerPayload = {
        docType: '6',
        docNumber: cleanDocNum,
        name: cleanCustName,
        address: custAddress.trim()
      };
    } else if (selectedDocType === '03') {
      const hasDoc = Boolean(cleanDocNum && cleanDocNum !== '00000000');
      customerPayload = {
        docType: hasDoc ? (custDocType === '0' ? '1' : custDocType) : '0',
        docNumber: hasDoc ? cleanDocNum : '00000000',
        name: cleanCustName || 'CLIENTES VARIOS',
        address: custAddress.trim()
      };
    } else if (cleanCustName) {
      customerPayload = {
        docType: '0',
        docNumber: '00000000',
        name: cleanCustName
      };
    }

    const detractionPctNum = Math.max(0, Number(detractionPercent) || 0);
    const computedDetractionAmount = Number(((finalTotal * detractionPctNum) / 100).toFixed(2));
    const prepayAmtNum = Math.max(0, Number(prepaymentAmount) || 0);
    const retentionAmtNum = Math.max(0, Number(retentionAmount) || 0);

    onConfirm(method, options, openReceiptAfter, {
      docType: selectedDocType,
      customer: customerPayload,
      ...(isFreeOperation ? { isFreeCourtesy: true } : {}),
      ...(flags?.enableCreditAndDebitNote && selectedDocType === '01' && isCreditSale
        ? {
            dueDate: dueDate || installments[installments.length - 1]?.dueDate,
            installments
          }
        : {}),
      ...(flags?.enableCorporateBilling && selectedDocType === '01'
        ? {
            ...(observation.trim() ? { observation: observation.trim() } : {}),
            ...(purchaseOrderRef.trim() ? { purchaseOrderRef: purchaseOrderRef.trim() } : {}),
            ...(enableDetraction && detractionBankAccount.trim() && computedDetractionAmount > 0
              ? {
                  detraction: {
                    code: detractionCode.trim() || '037',
                    percent: detractionPctNum,
                    amount: computedDetractionAmount,
                    paymentMethod: '001',
                    bankAccount: detractionBankAccount.trim()
                  }
                }
              : {}),
            ...(enableRetention && retentionAmtNum > 0 ? { retention: { amount: retentionAmtNum } } : {}),
            ...(enablePrepayment && prepaymentSeries.trim() && prepaymentNumber.trim() && prepayAmtNum > 0
              ? {
                  prepayments: [
                    {
                      docType: '01',
                      series: prepaymentSeries.trim().toUpperCase(),
                      number: prepaymentNumber.trim(),
                      amount: prepayAmtNum
                    }
                  ]
                }
              : {})
          }
        : {})
    });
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
              {isNrus
                ? `Nuevo RUS: operación sin desglose de IGV (Total S/ ${finalTotal.toFixed(2)})`
                : `Subtotal S/ ${igvBase.toFixed(2)} + IGV (${igvLabel}) S/ ${igvAmount.toFixed(2)}`}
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

        {/* Selector de Comprobante Fiscal SUNAT */}
        {fiscalConfig && (
          <div className={`p-3 rounded-2xl border space-y-2.5 ${isLight ? 'bg-slate-50 border-slate-200' : 'bg-slate-950/60 border-slate-800'}`}>
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-black uppercase tracking-wider text-slate-500 flex items-center gap-1">
                <FileCheck2 className="w-3.5 h-3.5 text-orange-500" />
                <span>Comprobante a Emitir</span>
              </span>
              <span className="text-[10px] font-mono font-bold text-slate-500">
                IGV {igvLabel} • {fiscalConfig.environment}
              </span>
            </div>

            {needsResync && (
              <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-300 text-rose-800 text-[11px] font-bold">
                ⚠️ Cuarentena Fiscal activa tras restaurar backup: Boleta/Factura SUNAT bloqueadas hasta que Soporte Técnico resincronice correlativos.
              </div>
            )}

            <div className="grid grid-cols-3 gap-1.5">
              {canEmitInternalTicket && (
                <button
                  type="button"
                  onClick={() => setSelectedDocType('00')}
                  className={`py-2 px-2 rounded-xl border text-[11px] font-black cursor-pointer ${
                    selectedDocType === '00'
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  Nota Venta (00)
                </button>
              )}
              {billingMode !== 'INTERNAL_ONLY' && (
                <>
                  <button
                    type="button"
                    disabled={needsResync}
                    onClick={() => {
                      setSelectedDocType('03');
                      setCustDocType('1');
                      setCustDocNumber(prev => sanitizeCustomerDocNumber(prev, '1'));
                    }}
                    className={`py-2 px-2 rounded-xl border text-[11px] font-black cursor-pointer disabled:opacity-40 ${
                      selectedDocType === '03'
                        ? 'bg-orange-600 text-white border-orange-500'
                        : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    Boleta (03)
                  </button>
                  {!isNrus && (
                    <button
                      type="button"
                      disabled={needsResync}
                      onClick={() => {
                        setSelectedDocType('01');
                        setCustDocType('6');
                        setCustDocNumber(prev => sanitizeCustomerDocNumber(prev, '6'));
                      }}
                      className={`py-2 px-2 rounded-xl border text-[11px] font-black cursor-pointer disabled:opacity-40 ${
                        selectedDocType === '01'
                          ? 'bg-orange-600 text-white border-orange-500'
                          : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      Factura (01)
                    </button>
                  )}
                </>
              )}
            </div>
            {isNrus && billingMode !== 'INTERNAL_ONLY' && (
              <p className="text-[10px] font-bold text-slate-500">
                Régimen Nuevo RUS: solo permite emitir Boletas de Venta o Notas de Venta (sin Factura).
              </p>
            )}

            {(selectedDocType === '01' || selectedDocType === '03') && (
              <div className="space-y-2 pt-1">
                <div className="grid grid-cols-3 gap-2">
                  <select
                    disabled={selectedDocType === '01'}
                    value={selectedDocType === '01' ? '6' : custDocType}
                    onChange={e => {
                      const nextDoc = e.target.value as '0' | '1' | '4' | '6' | '7' | 'B' | 'F';
                      setCustDocType(nextDoc);
                      setCustDocNumber(prev => sanitizeCustomerDocNumber(prev, nextDoc));
                    }}
                    className="px-2 py-1.5 rounded-xl border border-slate-300 bg-white text-xs font-bold text-slate-900"
                  >
                    {selectedDocType === '01' ? (
                      <option value="6">RUC</option>
                    ) : (
                      <>
                        <option value="1">DNI</option>
                        <option value="4">CE</option>
                        {flags?.enableFreeAndExempt && (
                          <>
                            <option value="7">Pasaporte</option>
                            <option value="B">Doc. País Origen</option>
                            <option value="F">PTP</option>
                          </>
                        )}
                        <option value="0">Sin doc.</option>
                      </>
                    )}
                  </select>
                  <div className="col-span-2 flex gap-1.5">
                    {(() => {
                      const activeDocType = selectedDocType === '01' ? '6' : custDocType;
                      const docProps = getCustomerDocInputProps(activeDocType);
                      return (
                        <input
                          type="text"
                          disabled={activeDocType === '0'}
                          maxLength={docProps.maxLength}
                          inputMode={docProps.inputMode}
                          value={custDocNumber}
                          onChange={e => setCustDocNumber(sanitizeCustomerDocNumber(e.target.value, activeDocType))}
                          placeholder={
                            selectedDocType === '01'
                              ? 'RUC (11 dígitos) *'
                              : activeDocType === '0'
                              ? 'Sin documento'
                              : activeDocType === '1'
                              ? finalTotal >= 700
                                ? 'DNI obligatorio (8 díg.) *'
                                : 'DNI (8 dígitos)'
                              : 'Nro. documento'
                          }
                          className="flex-1 min-w-0 px-2.5 py-1.5 rounded-xl border border-slate-300 bg-white text-xs font-mono font-bold text-slate-900 disabled:bg-slate-100"
                        />
                      );
                    })()}
                    {(selectedDocType === '01' || custDocType === '1') && (
                      <button
                        type="button"
                        disabled={padronBusy}
                        title="Consultar o actualizar nombre/dirección desde caché o padrón oficial"
                        onClick={() => {
                          const targetType: '1' | '6' = selectedDocType === '01' ? '6' : '1';
                          void runPadronLookup(targetType, custDocNumber.trim(), true);
                        }}
                        className="px-2.5 py-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 disabled:opacity-50 text-slate-700 text-xs font-bold flex items-center justify-center cursor-pointer"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${padronBusy ? 'animate-spin' : ''}`} />
                      </button>
                    )}
                  </div>
                </div>
                {padronFeedback && (
                  <p
                    className={`text-[10px] font-bold px-2.5 py-1 rounded-lg ${
                      padronFeedback.tone === 'emerald'
                        ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                        : padronFeedback.tone === 'sky'
                        ? 'bg-sky-50 text-sky-700 border border-sky-200'
                        : padronFeedback.tone === 'amber'
                        ? 'bg-amber-50 text-amber-800 border border-amber-200'
                        : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    {padronFeedback.text}
                  </p>
                )}
                <input
                  type="text"
                  value={custName}
                  onChange={e => setCustName(e.target.value)}
                  placeholder={selectedDocType === '01' ? 'Razón Social *' : 'Nombre del cliente (opcional < S/ 700)'}
                  className="w-full px-2.5 py-1.5 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-900"
                />
                {selectedDocType === '01' && (
                  <input
                    type="text"
                    value={custAddress}
                    onChange={e => setCustAddress(e.target.value)}
                    placeholder="Dirección fiscal (opcional)"
                    className="w-full px-2.5 py-1.5 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-900"
                  />
                )}

                {flags?.enableFreeAndExempt && (
                  <label className="p-2.5 rounded-xl border border-amber-200 bg-amber-50/70 flex items-start gap-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={isFreeCourtesy}
                      onChange={e => setIsFreeCourtesy(e.target.checked)}
                      className="mt-0.5"
                    />
                    <div className="space-y-0.5">
                      <span className="text-[11px] font-black text-amber-900 block">
                        Cortesía / Operación Gratuita (Total a pagar: S/ 0.00)
                      </span>
                      <span className="text-[10px] font-medium text-amber-800 block">
                        Los productos gravados, exonerados o inafectos se aplican automáticamente desde Recetas. Marca esta casilla solo si el consumo completo es regalado al cliente.
                      </span>
                    </div>
                  </label>
                )}

                {flags?.enableCreditAndDebitNote && selectedDocType === '01' && !isFreeOperation && (
                  <div className="p-2.5 rounded-xl border border-slate-200 bg-white space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-bold uppercase text-slate-600">
                        Condición de Pago (SUNAT)
                      </span>
                      <div className="inline-flex rounded-lg border border-slate-300 overflow-hidden">
                        <button
                          type="button"
                          onClick={() => {
                            setIsCreditSale(false);
                            setInstallments([]);
                          }}
                          className={`px-2.5 py-1 text-[10px] font-black cursor-pointer ${
                            !isCreditSale ? 'bg-slate-800 text-white' : 'bg-white text-slate-600'
                          }`}
                        >
                          Contado
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setIsCreditSale(true);
                            if (installments.length === 0) {
                              const defaultDue = new Date(Date.now() + 30 * 86_400_000)
                                .toISOString()
                                .slice(0, 10);
                              setDueDate(defaultDue);
                              setInstallments([{ amount: finalTotal, dueDate: defaultDue }]);
                            }
                          }}
                          className={`px-2.5 py-1 text-[10px] font-black cursor-pointer ${
                            isCreditSale ? 'bg-amber-600 text-white' : 'bg-white text-slate-600'
                          }`}
                        >
                          Crédito (Cuotas)
                        </button>
                      </div>
                    </div>
                    {isCreditSale && (
                      <div className="space-y-1.5 pt-1 border-t border-slate-200">
                        <div className="flex items-center justify-between gap-2">
                          <label className="text-[10px] font-bold text-slate-600">Vencimiento factura:</label>
                          <input
                            type="date"
                            value={dueDate}
                            onChange={e => setDueDate(e.target.value)}
                            className="px-2 py-1 rounded-lg border border-slate-300 text-[11px] font-mono"
                          />
                        </div>
                        {installments.map((cuota, idx) => (
                          <div key={idx} className="grid grid-cols-12 gap-1.5 items-center">
                            <span className="col-span-2 text-[10px] font-bold text-slate-500">
                              Cuota {idx + 1}
                            </span>
                            <input
                              type="number"
                              step="0.01"
                              min="0.01"
                              value={cuota.amount}
                              onChange={e => {
                                const val = Number(e.target.value) || 0;
                                setInstallments(prev =>
                                  prev.map((c, i) => (i === idx ? { ...c, amount: val } : c))
                                );
                              }}
                              className="col-span-4 px-2 py-1 rounded-lg border border-slate-300 text-[11px] font-mono font-bold"
                            />
                            <input
                              type="date"
                              value={cuota.dueDate}
                              onChange={e => {
                                const v = e.target.value;
                                setInstallments(prev =>
                                  prev.map((c, i) => (i === idx ? { ...c, dueDate: v } : c))
                                );
                              }}
                              className="col-span-5 px-2 py-1 rounded-lg border border-slate-300 text-[11px] font-mono"
                            />
                            {installments.length > 1 && (
                              <button
                                type="button"
                                onClick={() => setInstallments(prev => prev.filter((_, i) => i !== idx))}
                                className="col-span-1 text-[10px] font-black text-rose-600 cursor-pointer"
                              >
                                ✕
                              </button>
                            )}
                          </div>
                        ))}
                        <button
                          type="button"
                          onClick={() =>
                            setInstallments(prev => [
                              ...prev,
                              {
                                amount: 0,
                                dueDate:
                                  dueDate ||
                                  new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10)
                              }
                            ])
                          }
                          className="text-[10px] font-black text-amber-700 hover:underline cursor-pointer"
                        >
                          + Añadir otra cuota
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {flags?.enableCorporateBilling && selectedDocType === '01' && (
                  <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                    <button
                      type="button"
                      onClick={() => setShowCorporateBlock(prev => !prev)}
                      className="w-full px-3 py-2 flex items-center justify-between text-[10px] font-black uppercase text-slate-700 bg-slate-50 hover:bg-slate-100 cursor-pointer"
                    >
                      <span>Opciones Corporativas (Detracción, Retención, Anticipo, OC)</span>
                      <span>{showCorporateBlock ? '▲ Ocultar' : '▼ Desplegar'}</span>
                    </button>
                    {showCorporateBlock && (
                      <div className="p-2.5 space-y-2 border-t border-slate-200 text-[11px]">
                        <div className="grid grid-cols-2 gap-1.5">
                          <input
                            type="text"
                            value={purchaseOrderRef}
                            onChange={e => setPurchaseOrderRef(e.target.value)}
                            placeholder="Orden de Compra / Servicio"
                            className="px-2 py-1 rounded-lg border border-slate-300 text-[11px]"
                          />
                          <input
                            type="text"
                            value={observation}
                            onChange={e => setObservation(e.target.value)}
                            placeholder="Observación impresa"
                            className="px-2 py-1 rounded-lg border border-slate-300 text-[11px]"
                          />
                        </div>

                        <label className="flex items-center gap-2 font-bold text-slate-700 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={enableDetraction}
                            onChange={e => setEnableDetraction(e.target.checked)}
                          />
                          <span>Aplica Detracción SPOT (1001)</span>
                        </label>
                        {enableDetraction && (
                          <div className="grid grid-cols-3 gap-1.5">
                            <input
                              type="text"
                              value={detractionCode}
                              onChange={e => setDetractionCode(e.target.value)}
                              placeholder="Cód. (ej 037)"
                              className="px-2 py-1 rounded-lg border border-slate-300 font-mono"
                            />
                            <input
                              type="number"
                              step="0.5"
                              value={detractionPercent}
                              onChange={e => setDetractionPercent(e.target.value)}
                              placeholder="% (ej 12)"
                              className="px-2 py-1 rounded-lg border border-slate-300 font-mono"
                            />
                            <input
                              type="text"
                              value={detractionBankAccount}
                              onChange={e => setDetractionBankAccount(e.target.value)}
                              placeholder="Cta. BN *"
                              className="px-2 py-1 rounded-lg border border-slate-300 font-mono"
                            />
                          </div>
                        )}

                        <label className="flex items-center gap-2 font-bold text-slate-700 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={enableRetention}
                            onChange={e => {
                              setEnableRetention(e.target.checked);
                              if (e.target.checked && !retentionAmount) {
                                setRetentionAmount((finalTotal * 0.03).toFixed(2));
                              }
                            }}
                          />
                          <span>Aplica Retención IGV (3%)</span>
                        </label>
                        {enableRetention && (
                          <input
                            type="number"
                            step="0.01"
                            value={retentionAmount}
                            onChange={e => setRetentionAmount(e.target.value)}
                            placeholder="Monto retenido S/"
                            className="w-full px-2 py-1 rounded-lg border border-slate-300 font-mono"
                          />
                        )}

                        <label className="flex items-center gap-2 font-bold text-slate-700 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={enablePrepayment}
                            onChange={e => setEnablePrepayment(e.target.checked)}
                          />
                          <span>Deducir Anticipo previo</span>
                        </label>
                        {enablePrepayment && (
                          <div className="grid grid-cols-3 gap-1.5">
                            <input
                              type="text"
                              value={prepaymentSeries}
                              onChange={e => setPrepaymentSeries(e.target.value)}
                              placeholder="Serie F001"
                              className="px-2 py-1 rounded-lg border border-slate-300 font-mono uppercase"
                            />
                            <input
                              type="text"
                              value={prepaymentNumber}
                              onChange={e => setPrepaymentNumber(e.target.value)}
                              placeholder="Nro."
                              className="px-2 py-1 rounded-lg border border-slate-300 font-mono"
                            />
                            <input
                              type="number"
                              step="0.01"
                              value={prepaymentAmount}
                              onChange={e => setPrepaymentAmount(e.target.value)}
                              placeholder="Monto S/"
                              className="px-2 py-1 rounded-lg border border-slate-300 font-mono"
                            />
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {(facturaInvalid || boleta700Invalid || creditInvalid) && (
                  <p className="text-[11px] font-bold text-rose-600">
                    {facturaInvalid
                      ? 'Ingresa RUC de 11 dígitos y Razón Social para emitir Factura.'
                      : creditInvalid
                      ? 'Revisa las cuotas y fechas de vencimiento para Factura al Crédito.'
                      : 'Para Boletas desde S/ 700.00 debes ingresar documento válido y nombre completo.'}
                  </p>
                )}
              </div>
            )}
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
  electronicDoc?: ElectronicDocumentDto | null;
  igvRate?: number;
  taxRegime?: TaxRegime;
}

export const PosTicketModal: React.FC<TicketModalProps> = ({
  isOpen,
  onClose,
  companyConfig,
  order,
  tablePreview,
  autoDisposablesCharge = 0,
  electronicDoc = null,
  igvRate = 0.18,
  taxRegime
}) => {
  const [sharingPdf, setSharingPdf] = useState(false);

  if (!isOpen) return null;

  const isPreBill = !order && Boolean(tablePreview);
  const items = order ? order.items : tablePreview?.items || [];
  const total = electronicDoc ? electronicDoc.totalAmount : order ? order.total : tablePreview?.total || 0;
  const activeIgvRate = electronicDoc ? electronicDoc.igvRate : order?.igvRate ?? igvRate;
  const isNrus = activeIgvRate <= 0.0001 || order?.taxRegime === 'NRUS' || taxRegime === 'NRUS';
  const igvLabel = formatIgvRateLabel(activeIgvRate);
  const subtotal = electronicDoc
    ? electronicDoc.taxableAmount
    : isNrus
    ? Number(total.toFixed(2))
    : order
    ? Number((order.total / (1 + activeIgvRate)).toFixed(2))
    : Number((total / (1 + activeIgvRate)).toFixed(2));
  const tax = electronicDoc ? electronicDoc.igvAmount : isNrus ? 0 : Number((total - subtotal).toFixed(2));
  const qrDataUrl =
    electronicDoc?.qrString
      ? (() => {
          try {
            return generateQrDataUrl(electronicDoc.qrString, 128);
          } catch {
            return '';
          }
        })()
      : '';
  const sunatStatus = electronicDoc ? getSunatStatusLabel(electronicDoc.status) : null;

  return (
    <div className="fixed inset-0 bg-black/80 backdrop-blur-sm z-50 flex items-center justify-center p-4 print:static print:bg-white print:p-0 print:overflow-visible">
      <div className="bg-white text-slate-900 rounded-2xl max-w-xs w-full shadow-2xl overflow-hidden border border-slate-300 print:border-0 print:shadow-none print:max-w-none print:overflow-visible">
        <div className="gastro-print-area gastro-print-ticket p-4 font-mono text-[11px] leading-snug space-y-2 max-h-[75vh] overflow-y-auto print:max-h-none">
          <div className="text-center border-b border-dashed border-slate-400 pb-2">
            <div className="font-black text-sm uppercase">{companyConfig.tradeName || 'GastroERP'}</div>
            <div className="text-[10px]">{companyConfig.businessName}</div>
            <div className="text-[10px]">RUC: {companyConfig.ruc}</div>
            <div className="text-[10px]">{companyConfig.address}</div>
            <div className="mt-1.5 font-black text-xs uppercase bg-slate-100 py-0.5 rounded">
              {isPreBill
                ? 'PRE-CUENTA (NO FISCAL)'
                : electronicDoc
                ? `${getDocTypeTitle(electronicDoc.docType)} • ${electronicDoc.fullNumber}`
                : `TICKET #${order?.ticketNumber}`}
            </div>
          </div>

          <div className="text-[10px] space-y-0.5 border-b border-dashed border-slate-400 pb-2">
            <div>Mesa: {order ? order.tableName : tablePreview?.tableName}</div>
            {electronicDoc ? (
              <>
                <div>Cliente: {electronicDoc.customerName}</div>
                {!(
                  !electronicDoc.customerDocNumber ||
                  electronicDoc.customerDocType === '0' ||
                  electronicDoc.customerDocNumber === '00000000' ||
                  (electronicDoc.customerDocNumber === '99999999' &&
                    /cliente(s)? varios/i.test(electronicDoc.customerName || ''))
                ) && (
                  <div>
                    {electronicDoc.customerDocType === '6'
                      ? 'RUC'
                      : electronicDoc.customerDocType === '1'
                      ? 'DNI'
                      : 'Doc.'}
                    : {electronicDoc.customerDocNumber}
                  </div>
                )}
              </>
            ) : (
              (order?.customerName || tablePreview?.customerName) && (
                <div>Cliente: {order?.customerName || tablePreview?.customerName}</div>
              )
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
            {isNrus ? (
              <div className="text-[10px] text-slate-600 text-center">
                Operación Nuevo RUS (sin desglose de IGV)
              </div>
            ) : (
              <>
                <div className="flex justify-between">
                  <span>Op. Gravada / Subt.:</span>
                  <span>S/ {subtotal.toFixed(2)}</span>
                </div>
                <div className="flex justify-between">
                  <span>IGV ({igvLabel}):</span>
                  <span>S/ {tax.toFixed(2)}</span>
                </div>
              </>
            )}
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

          <div className="text-center text-[10px] text-slate-500 pt-2 border-t border-dashed border-slate-400 space-y-1.5">
            {sunatStatus && (
              <div className="font-sans text-[9px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-800 inline-block">
                {sunatStatus.label}
              </div>
            )}
            {qrDataUrl && (
              <div className="flex flex-col items-center py-1">
                <img
                  src={qrDataUrl}
                  alt={`QR ${electronicDoc?.fullNumber || ''}`}
                  width={120}
                  height={120}
                  className="border border-slate-200 rounded bg-white p-1"
                />
                {electronicDoc?.hashCode && (
                  <div className="text-[8px] text-slate-400 mt-0.5 break-all">
                    Hash: {electronicDoc.hashCode}
                  </div>
                )}
              </div>
            )}
            <div>¡Gracias por su preferencia!</div>
          </div>
        </div>

        <div className="p-3 bg-slate-100 border-t border-slate-200 space-y-2 print:hidden">
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={sharingPdf}
              onClick={() => {
                setSharingPdf(true);
                void shareOrDownloadTicketPdf({
                  companyConfig,
                  doc: electronicDoc,
                  order,
                  tablePreview,
                  autoDisposablesCharge,
                  igvRate: activeIgvRate,
                  taxRegime: order?.taxRegime || taxRegime
                })
                  .catch(() => {})
                  .finally(() => setSharingPdf(false));
              }}
              className="px-3 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-black text-xs flex items-center justify-center gap-1.5 whitespace-nowrap"
            >
              <Share2 className="w-3.5 h-3.5 shrink-0" />
              <span>{sharingPdf ? 'Generando...' : 'Compartir PDF'}</span>
            </button>
            <button
              type="button"
              onClick={() =>
                triggerDocumentPrint(
                  electronicDoc
                    ? `Comprobante_${electronicDoc.fullNumber}`
                    : `Ticket_${order?.ticketNumber || 'PreCuenta'}`
                )
              }
              className="px-3 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-black text-xs flex items-center justify-center gap-1.5 whitespace-nowrap"
            >
              <Printer className="w-3.5 h-3.5 shrink-0" />
              <span>Imprimir 80mm</span>
            </button>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-full py-2 rounded-xl bg-white hover:bg-slate-50 border border-slate-300 text-slate-700 font-bold text-xs"
          >
            Cerrar
          </button>
        </div>
      </div>
    </div>
  );
};
