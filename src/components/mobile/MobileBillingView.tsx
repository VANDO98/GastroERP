import React, { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowRightLeft,
  Download,
  Edit3,
  FileText,
  Printer,
  RefreshCw,
  RotateCcw,
  Search,
  Share2,
  X
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { detectAndroidAppMode, triggerDocumentPrint } from '../../lib/deviceMode';
import { shareOrDownloadTicketPdf } from '../../lib/ticketPdfGenerator';
import {
  fetchBillingDocumentsApi,
  fetchPosFiscalConfigApi,
  retryBillingDocumentApi,
  socket,
  type ElectronicDocumentDto,
  type TaxRegime
} from '../../services/apiService';
import { BillingReceiptModal, getSunatStatusLabel } from '../BillingReceiptModal';
import { QuickConvertTicketModal, QuickModifyCpeModal } from '../SalesBillingModals';

const MobilePdfCanvasViewer = lazy(() =>
  import('./MobilePdfCanvasViewer').then(m => ({ default: m.MobilePdfCanvasViewer }))
);

type MobileDateFilter = 'hoy' | '7dias' | 'todos';
type MobileTypeFilter = 'todos' | 'notas' | 'cpe' | 'incidencias';

function toLocalDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Vista móvil compacta para consultar, compartir y corregir comprobantes desde celular / App Android.
 * Reutiliza BillingReceiptModal, QuickConvertTicketModal y QuickModifyCpeModal sin lógica pesada ni COGS.
 */
export const MobileBillingView: React.FC = () => {
  const { themeMode, currentUser, companyConfig, orders } = useApp();
  const isLight = themeMode !== 'dark';
  const canRetry =
    !currentUser || currentUser.role === 'admin' || currentUser.role === 'master_tech';

  const [docs, setDocs] = useState<ElectronicDocumentDto[]>([]);
  const [taxRegime, setTaxRegime] = useState<TaxRegime>('GENERAL');
  const [loading, setLoading] = useState(true);
  const [retryingId, setRetryingId] = useState<string | null>(null);
  const [dateFilter, setDateFilter] = useState<MobileDateFilter>('hoy');
  const [typeFilter, setTypeFilter] = useState<MobileTypeFilter>('todos');
  const [searchTerm, setSearchTerm] = useState('');
  const [notice, setNotice] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);

  const [receiptDoc, setReceiptDoc] = useState<ElectronicDocumentDto | null>(null);
  const [pdfPreviewDoc, setPdfPreviewDoc] = useState<ElectronicDocumentDto | null>(null);
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [sharingPdf, setSharingPdf] = useState(false);
  const [convertDoc, setConvertDoc] = useState<ElectronicDocumentDto | null>(null);
  const [modifyDoc, setModifyDoc] = useState<ElectronicDocumentDto | null>(null);

  const handleOpenPdf = (doc: ElectronicDocumentDto) => {
    if (!doc.pdfUrl) return;
    setPdfPreviewDoc(doc);
  };

  const handleDownloadOrSharePdf = async (doc: ElectronicDocumentDto) => {
    const bridge = typeof window !== 'undefined' ? window.GastroAndroidBridge : undefined;
    if (bridge?.openExternalUrl && doc.pdfUrl) {
      bridge.openExternalUrl(doc.pdfUrl);
      return;
    }

    setDownloadingPdf(true);
    try {
      const resp = await fetch(`/api/billing/documents/${encodeURIComponent(doc.id)}/pdf?download=1`, {
        credentials: 'include',
        headers: { 'X-Requested-With': 'GastroERP' }
      });
      if (!resp.ok) {
        let errMsg = `No se pudo descargar el PDF (${resp.status}).`;
        try {
          const j = (await resp.json()) as { error?: string };
          if (j?.error) errMsg = j.error;
        } catch {
          // ignorar cuerpo no JSON
        }
        throw new Error(errMsg);
      }

      const blob = new Blob([await resp.arrayBuffer()], { type: 'application/pdf' });
      const safeName = `${String(doc.fullNumber || doc.id).replace(/[^A-Za-z0-9_-]/g, '_')}.pdf`;
      const pdfFile = new File([blob], safeName, { type: 'application/pdf' });

      if (
        typeof navigator !== 'undefined' &&
        typeof navigator.share === 'function' &&
        navigator.canShare?.({ files: [pdfFile] })
      ) {
        try {
          await navigator.share({
            files: [pdfFile],
            title: doc.fullNumber,
            text: `Comprobante ${doc.fullNumber}`
          });
          return;
        } catch (shareErr: any) {
          if (shareErr?.name === 'AbortError') return;
        }
      }

      if (detectAndroidAppMode() && doc.pdfUrl && bridge) {
        // Fallback para WebViews Android sin soporte de descarga blob: abrir URL directa si existe
        const link = document.createElement('a');
        link.href = doc.pdfUrl;
        link.download = safeName;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        return;
      }

      const objUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = objUrl;
      a.download = safeName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(objUrl), 4000);
      setNotice({ tone: 'ok', text: `PDF ${safeName} descargado.` });
    } catch (err: any) {
      setNotice({ tone: 'err', text: err?.message || 'No se pudo descargar el PDF.' });
    } finally {
      setDownloadingPdf(false);
    }
  };

  const handlePrintPdf = (doc: ElectronicDocumentDto) => {
    triggerDocumentPrint(`PDF_${doc.fullNumber}`);
  };

  const handleSharePdf = async (doc: ElectronicDocumentDto) => {
    const safeName = `${String(doc.fullNumber || doc.id).replace(/[^A-Za-z0-9_-]/g, '_')}.pdf`;
    if (!doc.pdfUrl) {
      setSharingPdf(true);
      try {
        const linkedOrder = doc.saleId ? orders.find(o => o.id === doc.saleId) || null : null;
        const result = await shareOrDownloadTicketPdf({
          companyConfig,
          doc,
          order: linkedOrder
        });
        if (result.mode === 'download') {
          setNotice({ tone: 'ok', text: `PDF 80mm ${result.fileName} descargado.` });
        }
      } catch (err: any) {
        if (err?.name !== 'AbortError') {
          setNotice({ tone: 'err', text: err?.message || 'No se pudo generar el PDF 80mm.' });
        }
      } finally {
        setSharingPdf(false);
      }
      return;
    }

    const bridge = typeof window !== 'undefined' ? window.GastroAndroidBridge : undefined;
    if (bridge?.sharePdfUrl) {
      bridge.sharePdfUrl(doc.pdfUrl, safeName);
      return;
    }

    setSharingPdf(true);
    try {
      const resp = await fetch(`/api/billing/documents/${encodeURIComponent(doc.id)}/pdf?download=1`, {
        credentials: 'include',
        headers: { 'X-Requested-With': 'GastroERP' }
      });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const blob = new Blob([await resp.arrayBuffer()], { type: 'application/pdf' });
      const pdfFile = new File([blob], safeName, { type: 'application/pdf' });

      if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
        if (navigator.canShare?.({ files: [pdfFile] })) {
          await navigator.share({
            files: [pdfFile],
            title: doc.fullNumber,
            text: `Comprobante ${doc.fullNumber}`
          });
          return;
        }
        await navigator.share({
          title: doc.fullNumber,
          text: `Comprobante electrónico ${doc.fullNumber}`,
          url: doc.pdfUrl
        });
        return;
      }

      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(doc.pdfUrl);
      } else {
        const ta = document.createElement('textarea');
        ta.value = doc.pdfUrl;
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      }
      setNotice({ tone: 'ok', text: `Enlace de ${doc.fullNumber} copiado al portapapeles.` });
    } catch (err: any) {
      if (err?.name === 'AbortError') return;
      setNotice({ tone: 'err', text: err?.message || 'No se pudo compartir el comprobante.' });
    } finally {
      setSharingPdf(false);
    }
  };

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [list, cfg] = await Promise.all([
        fetchBillingDocumentsApi({ limit: 80 }),
        fetchPosFiscalConfigApi().catch(() => null)
      ]);
      setDocs(list);
      if (cfg?.taxRegime) setTaxRegime(cfg.taxRegime);
    } catch (err: any) {
      setNotice({
        tone: 'err',
        text: err?.message || 'No se pudieron cargar los comprobantes.'
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    const handleDocUpdated = (updated: ElectronicDocumentDto) => {
      if (!updated?.id) return;
      setDocs(prev => {
        const exists = prev.some(d => d.id === updated.id);
        if (exists) return prev.map(d => (d.id === updated.id ? updated : d));
        return [updated, ...prev];
      });
    };
    const handleFiscalUpdated = () => {
      void fetchPosFiscalConfigApi()
        .then(cfg => {
          if (cfg?.taxRegime) setTaxRegime(cfg.taxRegime);
        })
        .catch(() => {});
    };
    socket.on('billing:document-updated', handleDocUpdated);
    socket.on('fiscal:updated', handleFiscalUpdated);
    return () => {
      socket.off('billing:document-updated', handleDocUpdated);
      socket.off('fiscal:updated', handleFiscalUpdated);
    };
  }, []);

  const filteredDocs = useMemo(() => {
    const now = new Date();
    const todayStr = toLocalDateKey(now);
    const sevenDaysAgo = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6);
    const sevenDaysStr = toLocalDateKey(sevenDaysAgo);
    const q = searchTerm.trim().toLowerCase();

    return docs.filter(doc => {
      // Excluir notas internas ya canjeadas solo si no buscamos específicamente todo? Mantener visible por trazabilidad
      const issueKey = (doc.issueDate || '').split('T')[0] || '';
      if (dateFilter === 'hoy' && issueKey !== todayStr) return false;
      if (dateFilter === '7dias' && issueKey && issueKey < sevenDaysStr) return false;

      if (typeFilter === 'notas' && doc.docType !== '00') return false;
      if (typeFilter === 'cpe' && doc.docType !== '01' && doc.docType !== '03') return false;
      if (
        typeFilter === 'incidencias' &&
        doc.status !== 'PENDING_SEND' &&
        doc.status !== 'REJECTED'
      ) {
        return false;
      }

      if (q) {
        const hay = [doc.fullNumber, doc.customerName, doc.customerDocNumber]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [docs, dateFilter, typeFilter, searchTerm]);

  const incidentsCount = useMemo(
    () => docs.filter(d => d.status === 'PENDING_SEND' || d.status === 'REJECTED').length,
    [docs]
  );

  const handleRetry = async (doc: ElectronicDocumentDto) => {
    setRetryingId(doc.id);
    setNotice(null);
    try {
      const res = await retryBillingDocumentApi(doc.id);
      const updated = res.document;
      setDocs(prev => prev.map(d => (d.id === updated.id ? updated : d)));
      setNotice({
        tone: updated.status === 'REJECTED' ? 'err' : 'ok',
        text: `${updated.fullNumber}: ${updated.sunatDescription || updated.status}`
      });
    } catch (err: any) {
      setNotice({
        tone: 'err',
        text: err?.message || `Error reintentando ${doc.fullNumber}.`
      });
    } finally {
      setRetryingId(null);
    }
  };

  return (
    <div
      className={`flex-1 flex flex-col min-h-0 overflow-hidden ${
        isLight ? 'bg-slate-100 text-slate-900' : 'bg-slate-950 text-slate-100'
      }`}
    >
      {/* Filtros táctiles superiores */}
      <div
        className={`p-3 border-b space-y-2.5 shrink-0 ${
          isLight ? 'bg-white border-slate-200' : 'bg-slate-900 border-slate-800'
        }`}
      >
        <div className="flex items-center gap-2">
          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchTerm}
              onChange={e => setSearchTerm(e.target.value)}
              placeholder="Buscar B001-..., cliente, DNI/RUC..."
              className={`w-full h-10 pl-9 pr-3 rounded-xl border text-xs font-semibold focus:outline-none ${
                isLight
                  ? 'bg-slate-50 border-slate-300 text-slate-900 focus:border-orange-500'
                  : 'bg-slate-800 border-slate-700 text-white focus:border-orange-400'
              }`}
            />
          </div>
          <button
            type="button"
            onClick={() => void loadData()}
            disabled={loading}
            aria-label="Actualizar comprobantes"
            className={`h-10 px-3 rounded-xl border flex items-center justify-center shrink-0 ${
              isLight
                ? 'bg-slate-100 border-slate-300 text-slate-700 active:bg-slate-200'
                : 'bg-slate-800 border-slate-700 text-slate-200'
            }`}
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin text-orange-500' : ''}`} />
          </button>
        </div>

        {/* Período + Tipo rápido */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
          {(
            [
              { id: 'hoy', label: 'Hoy' },
              { id: '7dias', label: '7 días' },
              { id: 'todos', label: 'Todos' }
            ] as Array<{ id: MobileDateFilter; label: string }>
          ).map(item => (
            <button
              key={item.id}
              type="button"
              onClick={() => setDateFilter(item.id)}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold shrink-0 transition-colors ${
                dateFilter === item.id
                  ? 'bg-blue-600 text-white shadow-sm'
                  : isLight
                  ? 'bg-slate-100 text-slate-700'
                  : 'bg-slate-800 text-slate-300'
              }`}
            >
              {item.label}
            </button>
          ))}

          <div className="w-px h-5 bg-slate-300 mx-0.5 shrink-0" />

          {(
            [
              { id: 'todos', label: 'Todos' },
              { id: 'cpe', label: 'Boleta/Fact.' },
              { id: 'notas', label: 'Notas (00)' },
              {
                id: 'incidencias',
                label: incidentsCount > 0 ? `Incidencias (${incidentsCount})` : 'Incidencias'
              }
            ] as Array<{ id: MobileTypeFilter; label: string }>
          ).map(item => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTypeFilter(item.id)}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold shrink-0 transition-colors ${
                typeFilter === item.id
                  ? item.id === 'incidencias'
                    ? 'bg-rose-600 text-white shadow-sm'
                    : 'bg-orange-600 text-white shadow-sm'
                  : isLight
                  ? 'bg-slate-100 text-slate-700'
                  : 'bg-slate-800 text-slate-300'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {notice && (
        <div
          className={`mx-3 mt-2.5 p-3 rounded-2xl border text-xs font-bold flex items-center justify-between gap-2 shrink-0 ${
            notice.tone === 'ok'
              ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
              : 'bg-rose-50 border-rose-300 text-rose-900'
          }`}
        >
          <span>{notice.text}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="px-2 py-0.5 rounded hover:bg-black/5 shrink-0"
          >
            ✕
          </button>
        </div>
      )}

      {/* Listado en tarjetas táctiles */}
      <div className="flex-1 overflow-y-auto p-3 space-y-2.5">
        {loading && docs.length === 0 ? (
          <div className="py-12 text-center text-xs text-slate-500 font-semibold">
            Cargando comprobantes...
          </div>
        ) : filteredDocs.length === 0 ? (
          <div className="py-12 text-center text-xs text-slate-500">
            No se encontraron comprobantes para el filtro actual.
          </div>
        ) : (
          filteredDocs.map(doc => {
            const st = getSunatStatusLabel(doc.status, doc.sunatDescription);
            const showConvert = doc.docType === '00' && doc.status === 'LOCAL_ONLY';
            const showModify =
              (doc.docType === '01' || doc.docType === '03') &&
              doc.status !== 'VOIDED_NC' &&
              doc.status !== 'REJECTED';
            const showRetry =
              canRetry && (doc.status === 'PENDING_SEND' || doc.status === 'REJECTED');

            return (
              <div
                key={doc.id}
                className={`p-3.5 rounded-2xl border shadow-sm space-y-2.5 ${
                  isLight ? 'bg-white border-slate-200' : 'bg-slate-900 border-slate-800'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-mono font-black text-sm text-slate-900">
                        {doc.fullNumber}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          st.tone === 'emerald'
                            ? 'bg-emerald-100 text-emerald-800'
                            : st.tone === 'amber'
                            ? 'bg-amber-100 text-amber-800'
                            : st.tone === 'rose'
                            ? 'bg-rose-100 text-rose-800'
                            : 'bg-slate-100 text-slate-700'
                        }`}
                      >
                        {st.label}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-500 font-mono mt-0.5">
                      {doc.issueDate}
                    </div>
                  </div>
                  <div className="font-mono font-black text-base text-emerald-600 shrink-0">
                    S/ {Number(doc.totalAmount).toFixed(2)}
                  </div>
                </div>

                <div className="text-xs">
                  <div className="font-bold truncate">{doc.customerName || 'CLIENTES VARIOS'}</div>
                  <div className="text-[11px] text-slate-500 font-mono">
                    {doc.customerDocType === '6'
                      ? 'RUC'
                      : doc.customerDocType === '1'
                      ? 'DNI'
                      : 'Doc.'}
                    : {doc.customerDocNumber || '00000000'}
                  </div>
                </div>

                {(doc.status === 'REJECTED' || doc.status === 'PENDING_SEND') &&
                  doc.sunatDescription && (
                    <div className="p-2 rounded-xl bg-rose-50 border border-rose-200 text-[11px] text-rose-800 font-medium leading-snug">
                      {doc.sunatDescription}
                    </div>
                  )}

                {/* Botones táctiles esenciales */}
                <div className="flex flex-wrap gap-1.5 pt-1 border-t border-slate-100">
                  {doc.pdfUrl && (
                    <button
                      type="button"
                      onClick={() => handleOpenPdf(doc)}
                      className="h-9 px-3 rounded-xl border border-slate-300 bg-white active:bg-slate-100 text-slate-800 font-bold text-xs inline-flex items-center gap-1.5"
                    >
                      <FileText className="w-3.5 h-3.5" />
                      <span>PDF</span>
                    </button>
                  )}

                  <button
                    type="button"
                    disabled={sharingPdf}
                    onClick={() => void handleSharePdf(doc)}
                    className="h-9 px-3 rounded-xl bg-emerald-600 active:bg-emerald-500 disabled:opacity-50 text-white font-bold text-xs inline-flex items-center gap-1.5"
                  >
                    <Share2 className="w-3.5 h-3.5" />
                    <span>Compartir</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setReceiptDoc(doc)}
                    className="h-9 px-3 rounded-xl border border-slate-300 bg-white active:bg-slate-100 text-slate-700 font-bold text-xs inline-flex items-center gap-1.5"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>80mm</span>
                  </button>

                  {showConvert && (
                    <button
                      type="button"
                      onClick={() => setConvertDoc(doc)}
                      className="h-9 px-3 rounded-xl bg-emerald-600 active:bg-emerald-500 text-white font-black text-xs inline-flex items-center gap-1.5"
                    >
                      <ArrowRightLeft className="w-3.5 h-3.5" />
                      <span>Canjear</span>
                    </button>
                  )}

                  {showModify && (
                    <button
                      type="button"
                      onClick={() => setModifyDoc(doc)}
                      className="h-9 px-3 rounded-xl border border-rose-300 bg-rose-50 active:bg-rose-100 text-rose-700 font-bold text-xs inline-flex items-center gap-1.5"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      <span>Modificar (PIN)</span>
                    </button>
                  )}

                  {showRetry && (
                    <button
                      type="button"
                      disabled={retryingId === doc.id}
                      onClick={() => void handleRetry(doc)}
                      className="h-9 px-3 rounded-xl bg-amber-600 active:bg-amber-500 disabled:opacity-50 text-white font-black text-xs inline-flex items-center gap-1.5"
                    >
                      <RotateCcw
                        className={`w-3.5 h-3.5 ${retryingId === doc.id ? 'animate-spin' : ''}`}
                      />
                      <span>{retryingId === doc.id ? 'Enviando...' : 'Reintentar'}</span>
                    </button>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Modales reutilizados */}
      <BillingReceiptModal
        isOpen={Boolean(receiptDoc)}
        onClose={() => setReceiptDoc(null)}
        document={receiptDoc}
        companyConfig={companyConfig}
      />

      <QuickConvertTicketModal
        sourceDoc={convertDoc}
        taxRegime={taxRegime}
        onClose={() => setConvertDoc(null)}
        onSuccess={async createdDoc => {
          setNotice({
            tone: 'ok',
            text: `Nota de Venta canjeada correctamente a ${createdDoc.fullNumber}.`
          });
          await loadData();
          setReceiptDoc(createdDoc);
        }}
      />

      <QuickModifyCpeModal
        sourceDoc={modifyDoc}
        taxRegime={taxRegime}
        onClose={() => setModifyDoc(null)}
        onSuccess={async reissuedDoc => {
          setNotice({
            tone: 'ok',
            text: `Comprobante anulado y reemitido como ${reissuedDoc.fullNumber}.`
          });
          await loadData();
          setReceiptDoc(reissuedDoc);
        }}
      />

      {/* Modal visor de PDF integrado para WebView Android */}
      {pdfPreviewDoc?.pdfUrl && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-2.5 sm:p-4 print:static print:bg-white print:p-0">
          <div className="bg-white text-slate-900 rounded-3xl border border-slate-300 shadow-2xl w-full max-w-2xl h-[88vh] flex flex-col overflow-hidden print:h-auto print:max-w-none print:border-0 print:shadow-none print:rounded-none">
            <div className="px-4 py-3 bg-slate-100 border-b border-slate-200 flex items-center justify-between gap-2 shrink-0 print:hidden">
              <div className="min-w-0">
                <div className="text-xs font-black text-slate-900 truncate">
                  PDF Oficial • {pdfPreviewDoc.fullNumber}
                </div>
                <div className="text-[10px] text-slate-500 truncate">
                  {pdfPreviewDoc.customerName || 'CLIENTES VARIOS'}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPdfPreviewDoc(null)}
                aria-label="Cerrar visor PDF"
                className="w-9 h-9 rounded-full bg-white border border-slate-300 text-slate-600 flex items-center justify-center shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <Suspense
              fallback={
                <div className="flex-1 flex items-center justify-center bg-slate-200 text-xs font-bold text-slate-600">
                  Cargando visor PDF...
                </div>
              }
            >
              <MobilePdfCanvasViewer
                docId={pdfPreviewDoc.id}
                fullNumber={pdfPreviewDoc.fullNumber}
              />
            </Suspense>

            <div className="p-3 bg-slate-100 border-t border-slate-200 grid grid-cols-2 sm:grid-cols-4 gap-2 shrink-0 print:hidden">
              <button
                type="button"
                disabled={sharingPdf}
                onClick={() => void handleSharePdf(pdfPreviewDoc)}
                className="h-10 px-3 rounded-xl bg-emerald-600 active:bg-emerald-500 disabled:opacity-50 text-white font-black text-xs inline-flex items-center justify-center gap-1.5"
              >
                <Share2 className="w-4 h-4" />
                <span>{sharingPdf ? 'Preparando...' : 'Compartir'}</span>
              </button>
              <button
                type="button"
                disabled={downloadingPdf}
                onClick={() => void handleDownloadOrSharePdf(pdfPreviewDoc)}
                className="h-10 px-3 rounded-xl bg-blue-600 active:bg-blue-500 disabled:opacity-50 text-white font-black text-xs inline-flex items-center justify-center gap-1.5"
              >
                <Download className="w-4 h-4" />
                <span>{downloadingPdf ? 'Bajando...' : 'Descargar'}</span>
              </button>
              <button
                type="button"
                onClick={() => handlePrintPdf(pdfPreviewDoc)}
                className="h-10 px-3 rounded-xl bg-slate-900 active:bg-slate-800 text-white font-black text-xs inline-flex items-center justify-center gap-1.5"
              >
                <Printer className="w-4 h-4" />
                <span>Imprimir</span>
              </button>
              <button
                type="button"
                onClick={() => setPdfPreviewDoc(null)}
                className="h-10 px-3 rounded-xl border border-slate-300 bg-white active:bg-slate-100 text-slate-700 font-bold text-xs"
              >
                Cerrar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
