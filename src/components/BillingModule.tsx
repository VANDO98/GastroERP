import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  FileCheck2,
  RefreshCw,
  AlertTriangle,
  CheckCircle2,
  Clock,
  XCircle,
  Search,
  Printer,
  ArrowRightLeft,
  RotateCcw,
  FileSpreadsheet,
  FileText,
  ExternalLink,
  ShieldAlert,
  X,
  Download,
  Truck
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import {
  socket,
  fetchBillingDocumentsApi,
  fetchPosFiscalConfigApi,
  fetchDispatchGuidesApi,
  fetchDispatchPrefillFromDocApi,
  syncBillingStatusApi,
  retryBillingDocumentApi,
  convertTicketToCpeApi,
  reissueRejectedCpeApi,
  voidBillingDocumentApi,
  voidAndReissueBillingDocumentApi,
  resolveVoidPendingApi,
  lookupPadronCustomerApi,
  DEFAULT_FISCAL_FEATURE_FLAGS,
  type DispatchGuideDto,
  type DispatchPrefillDto,
  type ElectronicDocumentDto,
  type ElectronicDocStatus,
  type FiscalCustomerPayload,
  type FiscalDocType,
  type FiscalFeatureFlags,
  type TaxRegime
} from '../services/apiService';
import { NrusMonthlyLimitBanner } from './NrusMonthlyLimitBanner';
import { BillingReceiptModal, getDocTypeTitle, getSunatStatusLabel } from './BillingReceiptModal';
import {
  DispatchGuidesPanel,
  PartialCreditOrDebitModal,
  SireAndSbsPanel
} from './BillingExtraPanels';
import { exportToCsv, exportToExcelXlsx } from '../lib/reportExporter';
import { getCustomerDocInputProps, sanitizeCustomerDocNumber } from '../lib/docSanitizer';

type BillingSubTab = 'all' | 'issues' | 'tickets' | 'credits' | 'dispatches' | 'sire';

const CATALOGO_09_REASONS = [
  { code: '01', label: '01 — Anulación de la operación' },
  { code: '02', label: '02 — Anulación por error en el RUC' },
  { code: '06', label: '06 — Devolución total' },
  { code: '03', label: '03 — Corrección por error en la descripción' }
];

function validateCustomerForTarget(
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
    if (!/^\d{8,12}$/.test(cleanNum) || cleanNum === '00000000') {
      return 'Boletas desde S/ 700.00 requieren DNI (8 dígitos) o CE válido según normativa SUNAT.';
    }
    if (cleanName.length < 3 || cleanName.toUpperCase() === 'CLIENTES VARIOS') {
      return 'Boletas desde S/ 700.00 requieren el nombre completo del cliente.';
    }
  }
  return null;
}

function buildCustomerPayload(
  targetDocType: '01' | '03',
  docTypeInput: '0' | '1' | '4' | '6' | '7',
  docNumber: string,
  name: string,
  address: string
): FiscalCustomerPayload {
  if (targetDocType === '01') {
    return {
      docType: '6',
      docNumber: docNumber.trim(),
      name: name.trim(),
      address: address.trim()
    };
  }
  const cleanNum = docNumber.trim();
  const cleanName = name.trim() || 'CLIENTES VARIOS';
  if (!cleanNum || cleanNum === '00000000') {
    return { docType: '0', docNumber: '00000000', name: cleanName, address: address.trim() };
  }
  return {
    docType: docTypeInput === '0' ? '1' : docTypeInput,
    docNumber: cleanNum,
    name: cleanName,
    address: address.trim()
  };
}

export const BillingModule: React.FC = () => {
  const { companyConfig, themeMode, currentUser } = useApp();
  const isLight = themeMode !== 'dark';
  const canResolveDirectVoid =
    !currentUser || currentUser.role === 'admin' || currentUser.role === 'master_tech';

  const [subTab, setSubTab] = useState<BillingSubTab>('all');
  const [docs, setDocs] = useState<ElectronicDocumentDto[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [busy, setBusy] = useState<boolean>(false);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [activeTaxRegime, setActiveTaxRegime] = useState<TaxRegime>('GENERAL');
  const [featureFlags, setFeatureFlags] = useState<FiscalFeatureFlags>(DEFAULT_FISCAL_FEATURE_FLAGS);
  const [partialOrDebitTarget, setPartialOrDebitTarget] = useState<{
    mode: 'partial_nc' | 'debit_note';
    doc: ElectronicDocumentDto;
  } | null>(null);
  const [dispatchGuides, setDispatchGuides] = useState<DispatchGuideDto[]>([]);
  const [dispatchPrefill, setDispatchPrefill] = useState<DispatchPrefillDto | null>(null);

  // Filtros
  const [searchTerm, setSearchTerm] = useState('');
  const [filterDocType, setFilterDocType] = useState<FiscalDocType | ''>('');
  const [filterStatus, setFilterStatus] = useState<ElectronicDocStatus | ''>('');

  // Preview 80mm con QR offline
  const [receiptDoc, setReceiptDoc] = useState<ElectronicDocumentDto | null>(null);

  // Modal de conversión (T001 -> Boleta/Factura) o corrección/reemisión (REJECTED)
  const [targetEditModal, setTargetEditModal] = useState<{
    mode: 'convert' | 'reissue';
    sourceDoc: ElectronicDocumentDto;
  } | null>(null);
  const [editTargetDocType, setEditTargetDocType] = useState<'01' | '03'>('03');
  const [editCustDocType, setEditCustDocType] = useState<'0' | '1' | '4' | '6' | '7'>('1');
  const [editCustDocNumber, setEditCustDocNumber] = useState('');
  const [editCustName, setEditCustName] = useState('');
  const [editCustAddress, setEditCustAddress] = useState('');
  const [editModalError, setEditModalError] = useState<string | null>(null);

  // Modal unificado de Anulación con PIN supervisor + Anular y Reemitir
  const [voidModalDoc, setVoidModalDoc] = useState<ElectronicDocumentDto | null>(null);
  const [voidPin, setVoidPin] = useState('');
  const [voidReasonCode, setVoidReasonCode] = useState('01');
  const [voidReasonDesc, setVoidReasonDesc] = useState('Anulación de la operación');
  const [voidMode, setVoidMode] = useState<'reissue_only' | 'refund_with_restock' | 'refund_as_waste'>('reissue_only');
  const [voidChannel, setVoidChannel] = useState<'credit_note' | 'direct_void'>('credit_note');
  const [reissueDocType, setReissueDocType] = useState<'01' | '03'>('03');
  const [reissueCustDocType, setReissueCustDocType] = useState<'0' | '1' | '4' | '6' | '7'>('1');
  const [reissueCustNumber, setReissueCustNumber] = useState('');
  const [reissueCustName, setReissueCustName] = useState('');
  const [reissueCustAddress, setReissueCustAddress] = useState('');
  const [voidModalError, setVoidModalError] = useState<string | null>(null);
  const [modalLookupBusy, setModalLookupBusy] = useState<boolean>(false);

  const handleModalPadronLookup = async (target: 'edit' | 'reissue', forceRefresh = false) => {
    const isFactura = target === 'edit' ? editTargetDocType === '01' : reissueDocType === '01';
    const docTypeVal = isFactura ? '6' : target === 'edit' ? editCustDocType : reissueCustDocType;
    if (docTypeVal !== '1' && docTypeVal !== '6') return;
    const rawNum = (target === 'edit' ? editCustDocNumber : reissueCustNumber).trim();
    setModalLookupBusy(true);
    try {
      const res = await lookupPadronCustomerApi(docTypeVal, rawNum, forceRefresh);
      if (res.found && res.name) {
        if (target === 'edit') {
          setEditCustName(res.name);
          if (docTypeVal === '6' && res.address) setEditCustAddress(res.address);
          setEditModalError(null);
        } else {
          setReissueCustName(res.name);
          if (docTypeVal === '6' && res.address) setReissueCustAddress(res.address);
          setVoidModalError(null);
        }
      } else if (res.message) {
        if (target === 'edit') setEditModalError(res.message);
        else setVoidModalError(res.message);
      }
    } catch (err: any) {
      const msg = err?.message || 'No se pudo consultar DNI/RUC.';
      if (target === 'edit') setEditModalError(msg);
      else setVoidModalError(msg);
    } finally {
      setModalLookupBusy(false);
    }
  };

  const loadDocuments = useCallback(async () => {
    try {
      setLoading(true);
      const [list, posCfg] = await Promise.all([
        fetchBillingDocumentsApi({ limit: 300 }),
        fetchPosFiscalConfigApi().catch(() => null)
      ]);
      setDocs(list);
      if (posCfg?.taxRegime) {
        setActiveTaxRegime(posCfg.taxRegime);
      }
      if (posCfg?.featureFlags) {
        setFeatureFlags(posCfg.featureFlags);
        if (posCfg.featureFlags.enableDispatchGuides) {
          const gList = await fetchDispatchGuidesApi().catch(() => []);
          setDispatchGuides(gList);
        }
      }
    } catch (err: any) {
      setNotice({ type: 'err', text: err?.message || 'Error cargando comprobantes electrónicos.' });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadDocuments();
  }, [loadDocuments]);

  useEffect(() => {
    const handleUpdated = (updated: ElectronicDocumentDto) => {
      if (!updated?.id) return;
      setDocs(prev => {
        const exists = prev.some(d => d.id === updated.id);
        if (exists) return prev.map(d => (d.id === updated.id ? updated : d));
        return [updated, ...prev];
      });
    };
    socket.on('billing:document-updated', handleUpdated);
    return () => {
      socket.off('billing:document-updated', handleUpdated);
    };
  }, []);

  const guidesByDocId = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const g of dispatchGuides) {
      if (g.relatedDocumentId) {
        const list = map.get(g.relatedDocumentId) || [];
        list.push(g.fullNumber);
        map.set(g.relatedDocumentId, list);
      }
    }
    return map;
  }, [dispatchGuides]);

  const handleOpenDispatchFromDoc = async (doc: ElectronicDocumentDto) => {
    setBusy(true);
    setNotice(null);
    try {
      const prefill = await fetchDispatchPrefillFromDocApi(doc.id);
      setDispatchPrefill(prefill);
      setSubTab('dispatches');
    } catch (err: any) {
      setNotice({ type: 'err', text: err?.message || 'No se pudo preparar la Guía de Remisión.' });
    } finally {
      setBusy(false);
    }
  };

  const kpis = useMemo(() => {
    let accepted = 0;
    let pending = 0;
    let rejectedOrObs = 0;
    let convertibleTickets = 0;
    let creditNotes = 0;
    let totalFiscalAmount = 0;

    for (const d of docs) {
      if (d.status === 'ACCEPTED') accepted++;
      if (d.status === 'PENDING_SEND' || d.status === 'SENT_PSE') pending++;
      if (d.status === 'REJECTED' || d.status === 'OBSERVED') rejectedOrObs++;
      if (d.docType === '00' && d.status === 'LOCAL_ONLY') convertibleTickets++;
      if (d.docType === '07') creditNotes++;
      if ((d.docType === '01' || d.docType === '03') && d.status !== 'VOIDED_NC' && d.status !== 'REJECTED') {
        totalFiscalAmount += d.totalAmount;
      }
    }
    return {
      total: docs.length,
      accepted,
      pending,
      rejectedOrObs,
      convertibleTickets,
      creditNotes,
      totalFiscalAmount: Number(totalFiscalAmount.toFixed(2))
    };
  }, [docs]);

  const filteredDocs = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return docs.filter(d => {
      if (subTab === 'issues' && !['PENDING_SEND', 'SENT_PSE', 'OBSERVED', 'REJECTED'].includes(d.status)) {
        return false;
      }
      if (subTab === 'tickets' && !(d.docType === '00' && d.status === 'LOCAL_ONLY')) {
        return false;
      }
      if (subTab === 'credits' && d.docType === '00') {
        return false;
      }
      if (filterDocType && d.docType !== filterDocType) return false;
      if (filterStatus && d.status !== filterStatus) return false;
      if (q) {
        const hay = `${d.fullNumber} ${d.customerName} ${d.customerDocNumber} ${d.saleId}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [docs, subTab, filterDocType, filterStatus, searchTerm]);

  const handleGlobalSync = async (documentId?: string) => {
    setBusy(true);
    setNotice(null);
    try {
      const res = await syncBillingStatusApi(documentId);
      setNotice({
        type: 'ok',
        text:
          res.checked === 0
            ? 'No hay comprobantes pendientes o en observación por verificar con SUNAT.'
            : `Sincronización completada: ${res.checked} comprobante(s) verificado(s) con SUNAT.`
      });
      await loadDocuments();
    } catch (err: any) {
      setNotice({ type: 'err', text: err?.message || 'Error consultando estado en SUNAT.' });
    } finally {
      setBusy(false);
    }
  };

  const handleRetryOne = async (doc: ElectronicDocumentDto) => {
    setBusy(true);
    setNotice(null);
    try {
      const res = await retryBillingDocumentApi(doc.id);
      setNotice({
        type: res.document.status === 'REJECTED' ? 'err' : 'ok',
        text: `${res.document.fullNumber}: estado actualizado a ${getSunatStatusLabel(res.document.status).label}.`
      });
      await loadDocuments();
    } catch (err: any) {
      setNotice({ type: 'err', text: err?.message || 'No se pudo reintentar el envío.' });
    } finally {
      setBusy(false);
    }
  };

  const handleResolveVoidPending = async (
    doc: ElectronicDocumentDto,
    resolution: 'confirm_void' | 'revert_accepted'
  ) => {
    const ticketPart = doc.voidReferenceId?.split(':')[2];
    const promptMsg =
      resolution === 'confirm_void'
        ? `¿Confirmar que el Resumen Diario / Baja${ticketPart ? ` (Ticket ${ticketPart})` : ''} para ${doc.fullNumber} fue ACEPTADO por SUNAT? El comprobante pasará a ANULADO (VOIDED_NC).`
        : `¿Revertir ${doc.fullNumber} a estado ACEPTADO (vigente)? Usa esto solo si SUNAT rechazó la baja directa.`;
    if (!window.confirm(promptMsg)) return;
    setBusy(true);
    setNotice(null);
    try {
      const res = await resolveVoidPendingApi(doc.id, resolution);
      setDocs(prev => prev.map(d => (d.id === res.document.id ? res.document : d)));
      setNotice({
        type: 'ok',
        text:
          resolution === 'confirm_void'
            ? `Baja de ${doc.fullNumber} confirmada manualmente (VOIDED_NC).`
            : `${doc.fullNumber} revertido a estado ACEPTADO.`
      });
    } catch (err: any) {
      setNotice({ type: 'err', text: err?.message || 'No se pudo resolver la anulación pendiente.' });
    } finally {
      setBusy(false);
    }
  };

  const getDaysSinceIssue = (issueDateStr: string): number => {
    const todayLima = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima' }).format(new Date());
    const issueMs = Date.parse(`${issueDateStr}T00:00:00Z`);
    const todayMs = Date.parse(`${todayLima}T00:00:00Z`);
    if (!Number.isFinite(issueMs) || !Number.isFinite(todayMs)) return 999;
    return Math.max(0, Math.floor((todayMs - issueMs) / 86_400_000));
  };

  const canUseDirectVoid = (doc: ElectronicDocumentDto): boolean => {
    if (doc.docType === '00' || doc.docType === '07') return false;
    const days = getDaysSinceIssue(doc.issueDate);
    return doc.docType === '01' ? days <= 3 : days <= 5;
  };

  const openConvertOrReissueModal = (mode: 'convert' | 'reissue', doc: ElectronicDocumentDto) => {
    setTargetEditModal({ mode, sourceDoc: doc });
    const defaultType: '01' | '03' = doc.docType === '01' && activeTaxRegime !== 'NRUS' ? '01' : '03';
    setEditTargetDocType(defaultType);
    setEditCustDocType(defaultType === '01' ? '6' : doc.customerDocNumber && doc.customerDocNumber !== '00000000' ? '1' : '0');
    setEditCustDocNumber(doc.customerDocNumber === '00000000' ? '' : doc.customerDocNumber);
    setEditCustName(doc.customerName === 'CLIENTES VARIOS' ? '' : doc.customerName);
    setEditCustAddress(doc.customerAddress || '');
    setEditModalError(null);
  };

  const handleConfirmConvertOrReissue = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!targetEditModal) return;
    const { mode, sourceDoc } = targetEditModal;

    const valErr = validateCustomerForTarget(editTargetDocType, sourceDoc.totalAmount, editCustDocNumber, editCustName);
    if (valErr) {
      setEditModalError(valErr);
      return;
    }

    setBusy(true);
    setEditModalError(null);
    try {
      const customer = buildCustomerPayload(
        editTargetDocType,
        editCustDocType,
        editCustDocNumber,
        editCustName,
        editCustAddress
      );
      const res =
        mode === 'convert'
          ? await convertTicketToCpeApi(sourceDoc.id, { targetDocType: editTargetDocType, customer })
          : await reissueRejectedCpeApi(sourceDoc.id, { targetDocType: editTargetDocType, customer });

      setTargetEditModal(null);
      setReceiptDoc(res.document);
      setNotice({
        type: 'ok',
        text: `${mode === 'convert' ? 'Canje realizado' : 'Comprobante reemitido'}: ${res.document.fullNumber}`
      });
      await loadDocuments();
    } catch (err: any) {
      setEditModalError(err?.message || 'Error procesando el comprobante.');
    } finally {
      setBusy(false);
    }
  };

  const openVoidModal = (doc: ElectronicDocumentDto) => {
    setVoidModalDoc(doc);
    setVoidPin('');
    setVoidReasonCode('01');
    setVoidReasonDesc('Anulación de la operación');
    setVoidMode('reissue_only');
    setVoidChannel(canUseDirectVoid(doc) ? 'direct_void' : 'credit_note');
    const nextType: '01' | '03' = doc.docType === '01' && activeTaxRegime !== 'NRUS' ? '01' : '03';
    setReissueDocType(nextType);
    setReissueCustDocType(nextType === '01' ? '6' : '1');
    setReissueCustNumber(doc.customerDocNumber === '00000000' ? '' : doc.customerDocNumber);
    setReissueCustName(doc.customerName === 'CLIENTES VARIOS' ? '' : doc.customerName);
    setReissueCustAddress(doc.customerAddress || '');
    setVoidModalError(null);
  };

  const handleConfirmVoid = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!voidModalDoc) return;
    if (!/^\d{4,8}$/.test(voidPin.trim())) {
      setVoidModalError('Ingresa el PIN numérico de autorización (Admin o Master Tech).');
      return;
    }
    if (!voidReasonDesc.trim()) {
      setVoidModalError('Describe el motivo de la anulación.');
      return;
    }
    if (voidMode === 'reissue_only') {
      const valErr = validateCustomerForTarget(reissueDocType, voidModalDoc.totalAmount, reissueCustNumber, reissueCustName);
      if (valErr) {
        setVoidModalError(valErr);
        return;
      }
    }

    setBusy(true);
    setVoidModalError(null);
    try {
      let result;
      if (voidMode === 'reissue_only') {
        result = await voidAndReissueBillingDocumentApi(voidModalDoc.id, {
          approverPin: voidPin.trim(),
          reasonCode: voidReasonCode,
          reasonDescription: voidReasonDesc.trim(),
          voidChannel,
          reissueTarget: {
            docType: reissueDocType,
            customer: buildCustomerPayload(
              reissueDocType,
              reissueCustDocType,
              reissueCustNumber,
              reissueCustName,
              reissueCustAddress
            )
          }
        });
      } else {
        result = await voidBillingDocumentApi(voidModalDoc.id, {
          approverPin: voidPin.trim(),
          reasonCode: voidReasonCode,
          reasonDescription: voidReasonDesc.trim(),
          voidMode,
          voidChannel
        });
      }

      setVoidModalDoc(null);
      await loadDocuments();

      if (result.reissuedDocument) {
        // Abre automáticamente el ticket térmico con QR del nuevo comprobante reemitido
        setReceiptDoc(result.reissuedDocument);
        setNotice({
          type: 'ok',
          text: `${
            result.creditNote ? `Anulación con NC ${result.creditNote.fullNumber}` : 'Baja directa registrada'
          } y reemisión automática: ${result.reissuedDocument.fullNumber}.`
        });
      } else {
        setNotice({
          type: 'ok',
          text: `Comprobante ${voidModalDoc.fullNumber} anulado correctamente.${
            result.creditNote ? ` Nota de Crédito: ${result.creditNote.fullNumber}.` : ' (Baja directa SUNAT).'
          }`
        });
      }
    } catch (err: any) {
      setVoidModalError(err?.message || 'Error al autorizar o ejecutar la anulación.');
    } finally {
      setBusy(false);
    }
  };

  const handleExportRegister = (format: 'xlsx' | 'csv') => {
    const fiscalRows = docs
      .filter(d => d.docType !== '00')
      .map(d => [
        d.issueDate,
        d.docType,
        getDocTypeTitle(d.docType),
        d.series,
        d.correlative,
        d.fullNumber,
        d.customerDocType,
        d.customerDocNumber,
        d.customerName,
        d.status === 'VOIDED_NC' ? 0 : d.taxableAmount,
        d.status === 'VOIDED_NC' ? 0 : d.igvAmount,
        d.status === 'VOIDED_NC' ? 0 : d.totalAmount,
        getSunatStatusLabel(d.status).label,
        d.sunatResponseCode || '',
        d.hashCode || ''
      ]);

    const headers = [
      'Fecha Emisión',
      'Cód. Tipo',
      'Tipo Comprobante',
      'Serie',
      'Correlativo',
      'Número Completo',
      'Tipo Doc. Cliente',
      'Nro. Doc. Cliente',
      'Razón Social / Cliente',
      'Op. Gravada (S/)',
      'IGV (S/)',
      'Importe Total (S/)',
      'Estado SUNAT',
      'Cód. SUNAT',
      'Hash Resumen'
    ];

    const today = new Date().toISOString().slice(0, 10);
    if (format === 'csv') {
      exportToCsv(`registro_ventas_sunat_${today}.csv`, headers, fiscalRows);
    } else {
      exportToExcelXlsx(`registro_ventas_sunat_${today}.xlsx`, [
        {
          name: 'Registro Ventas SUNAT',
          headers,
          formats: [
            'text', 'text', 'text', 'text', 'number', 'text', 'text', 'text', 'text',
            'currency', 'currency', 'currency', 'text', 'text', 'text'
          ],
          rows: fiscalRows
        }
      ]);
    }
  };

  return (
    <div
      className={`w-full min-w-0 p-4 sm:p-6 space-y-5 ${
        isLight ? 'bg-slate-50 text-slate-900' : 'bg-slate-950 text-slate-100'
      }`}
    >
      {/* Header */}
      <div
        className={`flex flex-wrap items-center justify-between gap-3 pb-4 border-b ${
          isLight ? 'border-slate-200' : 'border-slate-800'
        }`}
      >
        <div>
          <span className="text-[10px] font-mono uppercase tracking-wider font-bold text-orange-600">
            Módulo Tributario Independiente (Solo Admin / Master Tech)
          </span>
          <h2 className="text-xl font-black flex items-center gap-2 mt-0.5">
            <FileCheck2 className="w-5 h-5 text-orange-600" />
            <span>Facturación Electrónica (SUNAT)</span>
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Auditoría de CPEs, reintento offline de APISUNAT, canje de Notas de Venta (T001) y emisión de Notas de Crédito.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={busy || loading}
            onClick={() => void loadDocuments()}
            className={`px-3 py-2 rounded-xl border text-xs font-bold flex items-center gap-1.5 cursor-pointer ${
              isLight ? 'bg-white hover:bg-slate-100 border-slate-300 text-slate-700' : 'bg-slate-900 border-slate-700'
            }`}
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Actualizar</span>
          </button>

          <button
            type="button"
            disabled={busy}
            onClick={() => void handleGlobalSync()}
            className="px-4 py-2 rounded-xl bg-orange-600 hover:bg-orange-500 disabled:opacity-50 text-white font-black text-xs shadow flex items-center gap-1.5 cursor-pointer"
          >
            <FileCheck2 className="w-4 h-4" />
            <span>Verificar con SUNAT</span>
          </button>
        </div>
      </div>

      {notice && (
        <div
          role="alert"
          className={`p-3.5 rounded-2xl border flex items-center justify-between gap-3 text-xs font-bold ${
            notice.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          <span>{notice.text}</span>
          <button type="button" onClick={() => setNotice(null)} className="p-1 rounded-lg hover:bg-black/5">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* KPIs */}
      <NrusMonthlyLimitBanner isLight={isLight} />
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <div className={`p-4 rounded-2xl border ${isLight ? 'bg-white border-slate-200' : 'bg-slate-900 border-slate-800'}`}>
          <span className="text-[10px] font-bold uppercase text-slate-500">Total CPE Emitidos</span>
          <div className="text-xl font-black font-mono mt-1">{kpis.total}</div>
          <span className="text-[10px] text-emerald-600 font-bold">{kpis.accepted} aceptados SUNAT</span>
        </div>

        <div className={`p-4 rounded-2xl border ${isLight ? 'bg-white border-slate-200' : 'bg-slate-900 border-slate-800'}`}>
          <span className="text-[10px] font-bold uppercase text-slate-500">Facturación Fiscal Válida</span>
          <div className="text-xl font-black font-mono mt-1 text-emerald-600">
            S/ {kpis.totalFiscalAmount.toFixed(2)}
          </div>
          <span className="text-[10px] text-slate-500">Boletas + Facturas activas</span>
        </div>

        <div className={`p-4 rounded-2xl border ${isLight ? 'bg-white border-slate-200' : 'bg-slate-900 border-slate-800'}`}>
          <span className="text-[10px] font-bold uppercase text-slate-500">Cola Offline / Pendientes</span>
          <div className={`text-xl font-black font-mono mt-1 ${kpis.pending > 0 ? 'text-amber-600' : 'text-slate-700'}`}>
            {kpis.pending}
          </div>
          <span className="text-[10px] text-slate-500">Reintento automático c/ 60s</span>
        </div>

        <div className={`p-4 rounded-2xl border ${isLight ? 'bg-white border-slate-200' : 'bg-slate-900 border-slate-800'}`}>
          <span className="text-[10px] font-bold uppercase text-slate-500">Rechazados / Observados</span>
          <div className={`text-xl font-black font-mono mt-1 ${kpis.rejectedOrObs > 0 ? 'text-rose-600' : 'text-slate-700'}`}>
            {kpis.rejectedOrObs}
          </div>
          <span className="text-[10px] text-slate-500">Requieren corrección y reemisión</span>
        </div>

        <div className={`p-4 rounded-2xl border ${isLight ? 'bg-white border-slate-200' : 'bg-slate-900 border-slate-800'}`}>
          <span className="text-[10px] font-bold uppercase text-slate-500">Notas de Venta Canjeables</span>
          <div className="text-xl font-black font-mono mt-1 text-cyan-600">{kpis.convertibleTickets}</div>
          <span className="text-[10px] text-slate-500">{kpis.creditNotes} Nota(s) de Crédito</span>
        </div>
      </div>

      {/* Sub-pestañas */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className={`inline-flex flex-wrap p-1 rounded-2xl border ${isLight ? 'bg-slate-200/80 border-slate-300' : 'bg-slate-900 border-slate-800'}`}>
          {[
            { id: 'all' as BillingSubTab, label: 'Comprobantes & SUNAT' },
            { id: 'issues' as BillingSubTab, label: `Incidencias & Cola (${kpis.pending + kpis.rejectedOrObs})` },
            { id: 'tickets' as BillingSubTab, label: `Notas de Venta Canjeables (${kpis.convertibleTickets})` },
            { id: 'credits' as BillingSubTab, label: `Registro de Ventas & NC (${kpis.creditNotes})` },
            ...(featureFlags.enableDispatchGuides
              ? [{ id: 'dispatches' as BillingSubTab, label: 'Guías GRE (09)' }]
              : []),
            ...(featureFlags.enableSireAndQueries
              ? [{ id: 'sire' as BillingSubTab, label: 'SIRE & T/C SBS' }]
              : [])
          ].map(tab => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSubTab(tab.id)}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                subTab === tab.id
                  ? 'bg-orange-600 text-white shadow font-black'
                  : isLight
                  ? 'text-slate-700 hover:text-slate-900'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {subTab === 'credits' && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => handleExportRegister('xlsx')}
              className="px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black flex items-center gap-1.5 cursor-pointer shadow"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>Exportar Registro (.xlsx)</span>
            </button>
            <button
              type="button"
              onClick={() => handleExportRegister('csv')}
              className="px-3 py-2 rounded-xl bg-white border border-slate-300 hover:bg-slate-100 text-slate-800 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>CSV SIRE</span>
            </button>
          </div>
        )}
      </div>

      {subTab === 'dispatches' && featureFlags.enableDispatchGuides ? (
        <DispatchGuidesPanel
          onNotify={setNotice}
          prefillDraft={dispatchPrefill}
          onClearPrefill={() => setDispatchPrefill(null)}
          onGuideCreated={() => void loadDocuments()}
        />
      ) : subTab === 'sire' && featureFlags.enableSireAndQueries ? (
        <SireAndSbsPanel onNotify={setNotice} />
      ) : (
        <>
          {/* Barra de filtros */}
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
            <div className="relative sm:col-span-2">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchTerm}
                onChange={e => setSearchTerm(e.target.value)}
                placeholder="Buscar por serie-correlativo (B001-000001), cliente o RUC/DNI..."
                className={`w-full pl-9 pr-3 py-2 rounded-xl border text-xs font-semibold ${
                  isLight ? 'bg-white border-slate-300 text-slate-900' : 'bg-slate-900 border-slate-700 text-white'
                }`}
              />
            </div>

            <select
              value={filterDocType}
              onChange={e => setFilterDocType(e.target.value as FiscalDocType | '')}
              className={`px-3 py-2 rounded-xl border text-xs font-bold ${
                isLight ? 'bg-white border-slate-300 text-slate-900' : 'bg-slate-900 border-slate-700 text-white'
              }`}
            >
              <option value="">Todos los tipos</option>
              <option value="03">Boleta Electrónica (03)</option>
              <option value="01">Factura Electrónica (01)</option>
              <option value="00">Nota de Venta Interna (00)</option>
              <option value="07">Nota de Crédito (07)</option>
              <option value="08">Nota de Débito (08)</option>
            </select>

            <select
              value={filterStatus}
              onChange={e => setFilterStatus(e.target.value as ElectronicDocStatus | '')}
              className={`px-3 py-2 rounded-xl border text-xs font-bold ${
                isLight ? 'bg-white border-slate-300 text-slate-900' : 'bg-slate-900 border-slate-700 text-white'
              }`}
            >
              <option value="">Todos los estados</option>
              <option value="ACCEPTED">Aceptado SUNAT</option>
              <option value="PENDING_SEND">Pendiente (Cola Offline)</option>
              <option value="SENT_PSE">Enviado PSE</option>
              <option value="OBSERVED">Observado</option>
              <option value="REJECTED">Rechazado</option>
              <option value="LOCAL_ONLY">Interno (Canjeable)</option>
              <option value="VOID_PENDING">Anulación en Proceso (SUNAT)</option>
              <option value="VOIDED_NC">Anulado (NC / Baja / Resumen)</option>
              <option value="CONVERTED">Canjeado a CPE</option>
            </select>
          </div>

          {/* Tabla principal */}
          <div className={`rounded-3xl border overflow-hidden shadow-sm ${isLight ? 'bg-white border-slate-200' : 'bg-slate-900 border-slate-800'}`}>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className={`text-[10px] uppercase font-extrabold border-b ${isLight ? 'bg-slate-100 text-slate-600 border-slate-200' : 'bg-slate-950 text-slate-400 border-slate-800'}`}>
              <tr>
                <th className="px-3.5 py-2.5">Documento</th>
                <th className="px-3.5 py-2.5">Fecha</th>
                <th className="px-3.5 py-2.5">Cliente / Receptor</th>
                <th className="px-3.5 py-2.5 text-right">Total</th>
                <th className="px-3.5 py-2.5">Estado SUNAT</th>
                <th className="px-3.5 py-2.5">Detalle / Respuesta</th>
                <th className="px-3.5 py-2.5 text-right">Acciones</th>
              </tr>
            </thead>
            <tbody className={`divide-y ${isLight ? 'divide-slate-100' : 'divide-slate-800/60'}`}>
              {filteredDocs.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-slate-400 italic">
                    {loading ? 'Cargando comprobantes...' : 'No hay comprobantes para los filtros seleccionados.'}
                  </td>
                </tr>
              ) : (
                filteredDocs.map(doc => {
                  const st = getSunatStatusLabel(doc.status, doc.sunatDescription);
                  const canVoid =
                    (doc.docType === '01' || doc.docType === '03' || doc.docType === '00') &&
                    doc.status !== 'VOIDED_NC' &&
                    doc.status !== 'VOID_PENDING' &&
                    doc.status !== 'CONVERTED' &&
                    doc.status !== 'REJECTED';

                  return (
                    <tr key={doc.id} className="hover:bg-slate-50/70">
                      <td className="px-3.5 py-2.5">
                        <div className="font-mono font-black text-slate-900">{doc.fullNumber}</div>
                        <div className="text-[10px] text-slate-500">{getDocTypeTitle(doc.docType)}</div>
                        {(guidesByDocId.get(doc.id) || []).length > 0 && (
                          <div className="mt-0.5 flex flex-wrap gap-1">
                            {(guidesByDocId.get(doc.id) || []).map(gn => (
                              <span
                                key={gn}
                                className="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200 text-[9px] font-mono font-bold"
                              >
                                GRE: {gn}
                              </span>
                            ))}
                          </div>
                        )}
                      </td>
                      <td className="px-3.5 py-2.5 font-mono text-[11px] whitespace-nowrap">{doc.issueDate}</td>
                      <td className="px-3.5 py-2.5">
                        <div className="font-bold truncate max-w-[200px]">{doc.customerName}</div>
                        <div className="text-[10px] font-mono text-slate-500">
                          {doc.customerDocType === '6' ? 'RUC' : doc.customerDocType === '1' ? 'DNI' : 'Doc'}: {doc.customerDocNumber}
                        </div>
                      </td>
                      <td className="px-3.5 py-2.5 text-right font-mono font-black whitespace-nowrap">
                        S/ {doc.totalAmount.toFixed(2)}
                      </td>
                      <td className="px-3.5 py-2.5">
                        <span
                          className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold whitespace-nowrap ${
                            st.tone === 'emerald'
                              ? 'bg-emerald-100 text-emerald-800'
                              : st.tone === 'amber'
                              ? 'bg-amber-100 text-amber-800'
                              : st.tone === 'rose'
                              ? 'bg-rose-100 text-rose-800'
                              : 'bg-slate-100 text-slate-700'
                          }`}
                        >
                          {st.tone === 'emerald' && <CheckCircle2 className="w-3 h-3" />}
                          {st.tone === 'amber' && <Clock className="w-3 h-3" />}
                          {st.tone === 'rose' && <XCircle className="w-3 h-3" />}
                          <span>{st.label}</span>
                        </span>
                      </td>
                      <td className="px-3.5 py-2.5 max-w-[240px]">
                        {doc.status === 'VOID_PENDING' && doc.voidReferenceId?.startsWith('direct_void:') && (
                          <div className="text-[10px] font-mono font-bold text-amber-800 mb-0.5">
                            Baja directa pendiente
                            {doc.voidReferenceId.split(':')[2] ? ` • Ticket: ${doc.voidReferenceId.split(':')[2]}` : ''}
                          </div>
                        )}
                        {doc.lastError ? (
                          <div className="text-[11px] text-rose-700 font-semibold line-clamp-2" title={doc.lastError}>
                            {doc.sunatResponseCode ? `[${doc.sunatResponseCode}] ` : ''}
                            {doc.lastError}
                          </div>
                        ) : doc.sunatDescription ? (
                          <div className="text-[11px] text-slate-600 line-clamp-2">{doc.sunatDescription}</div>
                        ) : (
                          <span className="text-[10px] text-slate-400">
                            {doc.retryCount > 0 ? `Reintentos: ${doc.retryCount}` : '—'}
                          </span>
                        )}
                      </td>
                      <td className="px-3.5 py-2.5">
                        <div className="flex items-center justify-end gap-1.5 flex-wrap">
                          <button
                            type="button"
                            onClick={() => setReceiptDoc(doc)}
                            title="Ver ticket térmico 80mm con QR offline"
                            className="px-2 py-1 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 font-bold text-[10px] inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Printer className="w-3 h-3" />
                            <span>QR / 80mm</span>
                          </button>

                          {doc.pdfUrl && (
                            <a
                              href={doc.pdfUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="px-2 py-1 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 font-bold text-[10px] inline-flex items-center gap-1"
                            >
                              <FileText className="w-3 h-3" />
                              <span>PDF</span>
                            </a>
                          )}

                          {doc.cdrUrl && (
                            <a
                              href={doc.cdrUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="px-2 py-1 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 font-bold text-[10px] inline-flex items-center gap-1"
                            >
                              <ExternalLink className="w-3 h-3" />
                              <span>CDR</span>
                            </a>
                          )}

                          {doc.status === 'PENDING_SEND' && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleRetryOne(doc)}
                              className="px-2 py-1 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-[10px] inline-flex items-center gap-1 cursor-pointer"
                            >
                              <RotateCcw className="w-3 h-3" />
                              <span>Reintentar</span>
                            </button>
                          )}

                          {doc.status === 'VOID_PENDING' &&
                            doc.voidReferenceId?.startsWith('direct_void:') &&
                            canResolveDirectVoid && (
                              <>
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => void handleResolveVoidPending(doc, 'confirm_void')}
                                  className="px-2 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-black text-[10px] cursor-pointer"
                                >
                                  Confirmar Baja
                                </button>
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => void handleResolveVoidPending(doc, 'revert_accepted')}
                                  className="px-2 py-1 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 font-bold text-[10px] cursor-pointer"
                                >
                                  Revertir a Aceptado
                                </button>
                              </>
                            )}

                          {(doc.status === 'SENT_PSE' || doc.status === 'OBSERVED') && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleGlobalSync(doc.id)}
                              className="px-2 py-1 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white font-bold text-[10px] cursor-pointer"
                            >
                              Verificar
                            </button>
                          )}

                          {doc.status === 'REJECTED' && (doc.docType === '01' || doc.docType === '03') && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => openConvertOrReissueModal('reissue', doc)}
                              className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-black text-[10px] inline-flex items-center gap-1 cursor-pointer"
                            >
                              <AlertTriangle className="w-3 h-3" />
                              <span>Corregir y Reemitir</span>
                            </button>
                          )}

                          {doc.status === 'REJECTED' && (doc.docType === '07' || doc.docType === '08') && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleRetryOne(doc)}
                              className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-black text-[10px] inline-flex items-center gap-1 cursor-pointer"
                            >
                              <RotateCcw className="w-3 h-3" />
                              <span>Reintentar Envío</span>
                            </button>
                          )}

                          {doc.docType === '00' && doc.status === 'LOCAL_ONLY' && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => openConvertOrReissueModal('convert', doc)}
                              className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-black text-[10px] inline-flex items-center gap-1 cursor-pointer"
                            >
                              <ArrowRightLeft className="w-3 h-3" />
                              <span>Convertir a Boleta/Factura</span>
                            </button>
                          )}

                          {featureFlags.enableDispatchGuides &&
                            (doc.docType === '01' || doc.docType === '03') &&
                            doc.status !== 'VOIDED_NC' &&
                            doc.status !== 'VOID_PENDING' &&
                            doc.status !== 'REJECTED' && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void handleOpenDispatchFromDoc(doc)}
                                title="Generar Guía de Remisión importando los datos y productos de este comprobante"
                                className="px-2 py-1 rounded-lg border border-sky-300 bg-sky-50 hover:bg-sky-100 text-sky-800 font-bold text-[10px] inline-flex items-center gap-1 cursor-pointer"
                              >
                                <Truck className="w-3 h-3" />
                                <span>Crear Guía</span>
                              </button>
                            )}

                          {featureFlags.enableCreditAndDebitNote &&
                            (doc.docType === '01' || doc.docType === '03') &&
                            (doc.status === 'ACCEPTED' || doc.status === 'SENT_PSE' || doc.status === 'PENDING_SEND') && (
                              <>
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => setPartialOrDebitTarget({ mode: 'partial_nc', doc })}
                                  className="px-2 py-1 rounded-lg border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-800 font-bold text-[10px] cursor-pointer"
                                >
                                  NC Parcial
                                </button>
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => setPartialOrDebitTarget({ mode: 'debit_note', doc })}
                                  className="px-2 py-1 rounded-lg border border-indigo-300 bg-indigo-50 hover:bg-indigo-100 text-indigo-800 font-bold text-[10px] cursor-pointer"
                                >
                                  Nota Débito (08)
                                </button>
                              </>
                            )}

                          {canVoid && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => openVoidModal(doc)}
                              className="px-2 py-1 rounded-lg border border-rose-300 bg-rose-50 hover:bg-rose-100 text-rose-700 font-black text-[10px] cursor-pointer"
                            >
                              {doc.docType === '00' ? 'Anular' : 'Anular (NC)'}
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
        </>
      )}

      {/* Modal Convertir T001 o Corregir Rechazado */}
      {targetEditModal && (
        <div className="fixed inset-0 bg-black/75 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-white text-slate-900 border border-slate-300 rounded-3xl p-5 max-w-md w-full shadow-2xl space-y-4">
            <div className="flex items-start justify-between pb-3 border-b border-slate-200">
              <div>
                <span className="text-[10px] font-mono uppercase font-bold text-orange-600">
                  {targetEditModal.mode === 'convert'
                    ? 'Canje de Nota de Venta a CPE'
                    : 'Corrección de Comprobante Rechazado'}
                </span>
                <h3 className="text-base font-black mt-0.5">
                  Origen: {targetEditModal.sourceDoc.fullNumber} (S/ {targetEditModal.sourceDoc.totalAmount.toFixed(2)})
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setTargetEditModal(null)}
                className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {editModalError && (
              <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-bold">
                {editModalError}
              </div>
            )}

            <form onSubmit={e => void handleConfirmConvertOrReissue(e)} className="space-y-3">
              <div>
                <label className="text-[10px] font-bold uppercase text-slate-500">Nuevo Tipo de Comprobante</label>
                <div className="grid grid-cols-2 gap-2 mt-1">
                  {(['03', '01'] as const).map(t => {
                    const blockedFactura = t === '01' && activeTaxRegime === 'NRUS';
                    return (
                      <button
                        key={t}
                        type="button"
                        disabled={blockedFactura}
                        onClick={() => {
                          setEditTargetDocType(t);
                          const nextDocType = t === '01' ? '6' : '1';
                          setEditCustDocType(nextDocType);
                          setEditCustDocNumber(prev => sanitizeCustomerDocNumber(prev, nextDocType));
                        }}
                        className={`py-2 rounded-xl border text-xs font-black cursor-pointer disabled:opacity-40 ${
                          editTargetDocType === t
                            ? 'bg-orange-600 text-white border-orange-500'
                            : 'bg-slate-50 border-slate-300 text-slate-700'
                        }`}
                      >
                        {t === '03' ? 'Boleta (03)' : blockedFactura ? 'Factura (Solo no-NRUS)' : 'Factura (01)'}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="text-[10px] font-bold uppercase text-slate-500">Tipo Doc.</label>
                  <select
                    disabled={editTargetDocType === '01'}
                    value={editTargetDocType === '01' ? '6' : editCustDocType}
                    onChange={e => {
                      const nextDoc = e.target.value as '0' | '1' | '4' | '6' | '7';
                      setEditCustDocType(nextDoc);
                      setEditCustDocNumber(prev => sanitizeCustomerDocNumber(prev, nextDoc));
                    }}
                    className="w-full mt-1 px-2.5 py-2 rounded-xl border border-slate-300 bg-slate-50 text-xs font-bold"
                  >
                    {editTargetDocType === '01' ? (
                      <option value="6">RUC</option>
                    ) : (
                      <>
                        <option value="1">DNI</option>
                        <option value="4">CE</option>
                        <option value="0">Sin doc.</option>
                      </>
                    )}
                  </select>
                </div>
                <div className="col-span-2">
                  <label className="text-[10px] font-bold uppercase text-slate-500">
                    {editTargetDocType === '01' ? 'RUC (11 dígitos) *' : 'DNI / CE'}
                  </label>
                  <div className="mt-1 flex gap-1.5">
                    {(() => {
                      const activeDocType = editTargetDocType === '01' ? '6' : editCustDocType;
                      const docProps = getCustomerDocInputProps(activeDocType);
                      return (
                        <input
                          type="text"
                          disabled={activeDocType === '0'}
                          maxLength={docProps.maxLength}
                          inputMode={docProps.inputMode}
                          value={editCustDocNumber}
                          onChange={e => setEditCustDocNumber(sanitizeCustomerDocNumber(e.target.value, activeDocType))}
                          placeholder={editTargetDocType === '01' ? '20XXXXXXXXX' : activeDocType === '1' ? '8 dígitos' : 'Opcional (< S/ 700)'}
                          className="flex-1 min-w-0 px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-mono font-bold disabled:bg-slate-100"
                        />
                      );
                    })()}
                    {(editTargetDocType === '01' || editCustDocType === '1') && (
                      <button
                        type="button"
                        disabled={modalLookupBusy}
                        title="Consultar DNI/RUC en caché SQLite o padrón RENIEC/SUNAT"
                        onClick={() => void handleModalPadronLookup('edit', true)}
                        className="px-2.5 py-2 rounded-xl border border-slate-300 bg-slate-50 hover:bg-slate-100 text-slate-700 text-xs font-bold cursor-pointer disabled:opacity-50"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${modalLookupBusy ? 'animate-spin' : ''}`} />
                      </button>
                    )}
                  </div>
                </div>
              </div>

              <div>
                <label className="text-[10px] font-bold uppercase text-slate-500">
                  {editTargetDocType === '01' ? 'Razón Social *' : 'Nombre / Cliente'}
                </label>
                <input
                  type="text"
                  value={editCustName}
                  onChange={e => setEditCustName(e.target.value)}
                  placeholder={editTargetDocType === '01' ? 'EMPRESA SAC' : 'CLIENTES VARIOS'}
                  className="w-full mt-1 px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold"
                />
              </div>

              <div>
                <label className="text-[10px] font-bold uppercase text-slate-500">Dirección (opcional)</label>
                <input
                  type="text"
                  value={editCustAddress}
                  onChange={e => setEditCustAddress(e.target.value)}
                  placeholder="Dirección fiscal o domicilio"
                  className="w-full mt-1 px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold"
                />
              </div>

              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setTargetEditModal(null)}
                  className="flex-1 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="flex-1 py-2.5 rounded-xl bg-orange-600 hover:bg-orange-500 disabled:opacity-50 text-white font-black text-xs shadow cursor-pointer"
                >
                  {busy ? 'Emitiendo...' : 'Emitir Comprobante'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Unificado de Anulación con PIN + Anular y Reemitir */}
      {voidModalDoc && (
        <div className="fixed inset-0 bg-black/75 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-white text-slate-900 border border-slate-300 rounded-3xl p-5 max-w-lg w-full max-h-[92vh] overflow-y-auto shadow-2xl space-y-4">
            <div className="flex items-start justify-between pb-3 border-b border-slate-200">
              <div className="flex items-start gap-2.5">
                <div className="w-9 h-9 rounded-2xl bg-rose-100 text-rose-600 flex items-center justify-center shrink-0">
                  <ShieldAlert className="w-5 h-5" />
                </div>
                <div>
                  <span className="text-[10px] font-mono uppercase font-bold text-rose-600">
                    Autorización Obligatoria (Admin / Master Tech)
                  </span>
                  <h3 className="text-base font-black">
                    Anular {voidModalDoc.fullNumber} (S/ {voidModalDoc.totalAmount.toFixed(2)})
                  </h3>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setVoidModalDoc(null)}
                className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {voidModalError && (
              <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-bold">
                {voidModalError}
              </div>
            )}

            <form onSubmit={e => void handleConfirmVoid(e)} className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="text-[10px] font-bold uppercase text-slate-500">
                    Motivo Catálogo 09 SUNAT
                  </label>
                  <select
                    value={voidReasonCode}
                    onChange={e => setVoidReasonCode(e.target.value)}
                    className="w-full mt-1 px-2.5 py-2 rounded-xl border border-slate-300 bg-slate-50 text-xs font-bold"
                  >
                    {CATALOGO_09_REASONS.map(r => (
                      <option key={r.code} value={r.code}>
                        {r.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-[10px] font-bold uppercase text-slate-500">
                    PIN de Autorización *
                  </label>
                  <input
                    type="password"
                    inputMode="numeric"
                    required
                    maxLength={8}
                    value={voidPin}
                    onChange={e => setVoidPin(e.target.value.replace(/\D/g, ''))}
                    placeholder="PIN Admin o Master"
                    className="w-full mt-1 px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-mono font-black"
                  />
                </div>
              </div>

              <div>
                <label className="text-[10px] font-bold uppercase text-slate-500">Sustento / Descripción *</label>
                <input
                  type="text"
                  required
                  value={voidReasonDesc}
                  onChange={e => setVoidReasonDesc(e.target.value)}
                  className="w-full mt-1 px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold"
                />
              </div>

              {(voidModalDoc.docType === '01' || voidModalDoc.docType === '03') && (
                <div>
                  <label className="text-[10px] font-bold uppercase text-slate-500">
                    Mecanismo Tributario SUNAT ({getDaysSinceIssue(voidModalDoc.issueDate)} día(s) desde emisión)
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mt-1">
                    <button
                      type="button"
                      disabled={!canUseDirectVoid(voidModalDoc)}
                      onClick={() => setVoidChannel('direct_void')}
                      className={`p-2 rounded-xl border text-left text-[11px] cursor-pointer disabled:opacity-45 ${
                        voidChannel === 'direct_void'
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-slate-50 border-slate-300 text-slate-700'
                      }`}
                    >
                      <div className="font-black">
                        {voidModalDoc.docType === '01' ? 'Comunicación de Baja (≤3d)' : 'Resumen Diario Anular (≤5d)'}
                      </div>
                      <div className="text-[10px] opacity-80">
                        {canUseDirectVoid(voidModalDoc)
                          ? 'Directo en APISUNAT sin gastar serie NC.'
                          : 'Plazo vencido: usa Nota de Crédito.'}
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => setVoidChannel('credit_note')}
                      className={`p-2 rounded-xl border text-left text-[11px] cursor-pointer ${
                        voidChannel === 'credit_note'
                          ? 'bg-orange-600 text-white border-orange-500'
                          : 'bg-slate-50 border-slate-300 text-slate-700'
                      }`}
                    >
                      <div className="font-black">Nota de Crédito Electrónica (07)</div>
                      <div className="text-[10px] opacity-80">Válida siempre (consume serie BC/FC).</div>
                    </button>
                  </div>
                </div>
              )}

              <div>
                <label className="text-[10px] font-bold uppercase text-slate-500">Acción sobre Inventario y Comprobante</label>
                <div className="space-y-1.5 mt-1">
                  {[
                    {
                      id: 'reissue_only' as const,
                      title: 'Anular y Reemitir comprobante correcto (Error de datos/RUC)',
                      desc: 'Emite Nota de Crédito e inmediatamente abre la emisión del reemplazo sin tocar Kárdex.'
                    },
                    {
                      id: 'refund_with_restock' as const,
                      title: 'Anular y devolver insumos al Kárdex',
                      desc: 'Nota de Crédito + devolución total de venta (sin despacho preparado).'
                    },
                    {
                      id: 'refund_as_waste' as const,
                      title: 'Anular y registrar consumo como merma',
                      desc: 'Nota de Crédito para pedido ya preparado/entregado en barra.'
                    }
                  ].map(opt => (
                    <label
                      key={opt.id}
                      className={`flex items-start gap-2.5 p-2.5 rounded-xl border text-xs cursor-pointer ${
                        voidMode === opt.id
                          ? 'bg-orange-50 border-orange-400 text-slate-900'
                          : 'bg-slate-50 border-slate-200 text-slate-700'
                      }`}
                    >
                      <input
                        type="radio"
                        name="voidMode"
                        checked={voidMode === opt.id}
                        onChange={() => setVoidMode(opt.id)}
                        className="mt-0.5"
                      />
                      <div>
                        <div className="font-black">{opt.title}</div>
                        <div className="text-[10px] text-slate-500">{opt.desc}</div>
                      </div>
                    </label>
                  ))}
                </div>
              </div>

              {voidMode === 'reissue_only' && (
                <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-300 space-y-2.5">
                  <div className="text-[11px] font-black text-orange-700 uppercase">
                    Datos del Nuevo Comprobante de Reemplazo
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    {(['03', '01'] as const).map(t => {
                      const blockedFactura = t === '01' && activeTaxRegime === 'NRUS';
                      return (
                        <button
                          key={t}
                          type="button"
                          disabled={blockedFactura}
                          onClick={() => {
                            setReissueDocType(t);
                            const nextDocType = t === '01' ? '6' : '1';
                            setReissueCustDocType(nextDocType);
                            setReissueCustNumber(prev => sanitizeCustomerDocNumber(prev, nextDocType));
                          }}
                          className={`py-1.5 rounded-xl border text-xs font-black cursor-pointer disabled:opacity-40 ${
                            reissueDocType === t
                              ? 'bg-orange-600 text-white border-orange-500'
                              : 'bg-white border-slate-300 text-slate-700'
                          }`}
                        >
                          {t === '03' ? 'Boleta (03)' : blockedFactura ? 'Factura (Solo no-NRUS)' : 'Factura (01)'}
                        </button>
                      );
                    })}
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    <select
                      disabled={reissueDocType === '01'}
                      value={reissueDocType === '01' ? '6' : reissueCustDocType}
                      onChange={e => {
                        const nextDoc = e.target.value as '0' | '1' | '4' | '6' | '7';
                        setReissueCustDocType(nextDoc);
                        setReissueCustNumber(prev => sanitizeCustomerDocNumber(prev, nextDoc));
                      }}
                      className="px-2 py-2 rounded-xl border border-slate-300 bg-white text-xs font-bold"
                    >
                      {reissueDocType === '01' ? (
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
                      {(() => {
                        const activeDocType = reissueDocType === '01' ? '6' : reissueCustDocType;
                        const docProps = getCustomerDocInputProps(activeDocType);
                        return (
                          <input
                            type="text"
                            disabled={activeDocType === '0'}
                            maxLength={docProps.maxLength}
                            inputMode={docProps.inputMode}
                            value={reissueCustNumber}
                            onChange={e => setReissueCustNumber(sanitizeCustomerDocNumber(e.target.value, activeDocType))}
                            placeholder={reissueDocType === '01' ? 'RUC (11 dígitos) *' : activeDocType === '1' ? 'DNI (8 dígitos)' : 'DNI / CE'}
                            className="flex-1 min-w-0 px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-mono font-bold disabled:bg-slate-100"
                          />
                        );
                      })()}
                      {(reissueDocType === '01' || reissueCustDocType === '1') && (
                        <button
                          type="button"
                          disabled={modalLookupBusy}
                          title="Consultar DNI/RUC en caché SQLite o padrón RENIEC/SUNAT"
                          onClick={() => void handleModalPadronLookup('reissue', true)}
                          className="px-2.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 text-xs font-bold cursor-pointer disabled:opacity-50"
                        >
                          <RefreshCw className={`w-3.5 h-3.5 ${modalLookupBusy ? 'animate-spin' : ''}`} />
                        </button>
                      )}
                    </div>
                  </div>
                  <input
                    type="text"
                    value={reissueCustName}
                    onChange={e => setReissueCustName(e.target.value)}
                    placeholder={reissueDocType === '01' ? 'Razón Social *' : 'Nombre del cliente'}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold"
                  />
                  <input
                    type="text"
                    value={reissueCustAddress}
                    onChange={e => setReissueCustAddress(e.target.value)}
                    placeholder="Dirección (opcional)"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold"
                  />
                </div>
              )}

              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setVoidModalDoc(null)}
                  className="flex-1 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="flex-1 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-white font-black text-xs shadow cursor-pointer"
                >
                  {busy
                    ? 'Procesando...'
                    : voidMode === 'reissue_only'
                    ? 'Autorizar, Anular y Reemitir'
                    : 'Autorizar Anulación'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Vista previa térmica 80mm con QR offline */}
      <BillingReceiptModal
        isOpen={Boolean(receiptDoc)}
        onClose={() => setReceiptDoc(null)}
        document={receiptDoc}
        companyConfig={companyConfig}
      />

      <PartialCreditOrDebitModal
        sourceDoc={partialOrDebitTarget?.doc || null}
        mode={partialOrDebitTarget?.mode || 'partial_nc'}
        onClose={() => setPartialOrDebitTarget(null)}
        onSuccess={async (doc, text) => {
          setNotice({ type: 'ok', text });
          setReceiptDoc(doc);
          await loadDocuments();
        }}
      />
    </div>
  );
};
