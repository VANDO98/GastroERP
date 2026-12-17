import React, { useMemo, useState } from 'react';
import { Printer, Share2, X, QrCode, CheckCircle2, Clock, AlertTriangle, XCircle } from 'lucide-react';
import type { CompanyConfig } from '../types';
import type { ElectronicDocumentDto } from '../services/apiService';
import { useApp } from '../context/AppContext';
import { triggerDocumentPrint } from '../lib/deviceMode';
import { shareOrDownloadTicketPdf } from '../lib/ticketPdfGenerator';
import { generateQrDataUrl } from '../lib/qrSvg';

export interface BillingReceiptModalProps {
  isOpen: boolean;
  onClose: () => void;
  document: ElectronicDocumentDto | null;
  companyConfig: CompanyConfig;
}

export function formatIgvRateLabel(igvRate: number): string {
  if (igvRate <= 0.0001) return '0% NRUS';
  if (Math.abs(igvRate - 0.105) < 0.0005) return '10.5%';
  if (Math.abs(igvRate - 0.1) < 0.0005) return '10%';
  return `${Math.round(igvRate * 100)}%`;
}

export function getDocTypeTitle(docType: ElectronicDocumentDto['docType']): string {
  switch (docType) {
    case '01':
      return 'FACTURA ELECTRÓNICA';
    case '03':
      return 'BOLETA DE VENTA ELECTRÓNICA';
    case '07':
      return 'NOTA DE CRÉDITO ELECTRÓNICA';
    case '08':
      return 'NOTA DE DÉBITO ELECTRÓNICA';
    case '00':
    default:
      return 'NOTA DE VENTA INTERNA';
  }
}

export function getSunatStatusLabel(
  status: ElectronicDocumentDto['status'],
  sunatDescription?: string
): {
  label: string;
  tone: 'emerald' | 'amber' | 'rose' | 'slate';
} {
  switch (status) {
    case 'ACCEPTED':
      return { label: 'Aceptado por SUNAT', tone: 'emerald' };
    case 'PENDING_SEND':
      return { label: 'Pendiente de envío (Cola Offline)', tone: 'amber' };
    case 'SENT_PSE':
      return { label: 'Enviado al PSE (esperando CDR)', tone: 'amber' };
    case 'OBSERVED':
      return { label: 'Observado por SUNAT', tone: 'amber' };
    case 'REJECTED':
      return { label: 'Rechazado por SUNAT', tone: 'rose' };
    case 'VOID_PENDING':
      return { label: 'Anulación en Proceso (SUNAT)', tone: 'amber' };
    case 'VOIDED_NC': {
      const desc = (sunatDescription || '').toLowerCase();
      const isDirectVoid =
        desc.includes('resumen diario') ||
        desc.includes('comunicación de baja') ||
        desc.includes('comunicacion de baja');
      return {
        label: isDirectVoid ? 'Anulado (Resumen / Baja)' : 'Anulado c/ Nota de Crédito',
        tone: 'rose'
      };
    }
    case 'CONVERTED':
      return { label: 'Canjeado a CPE Fiscal', tone: 'slate' };
    case 'LOCAL_ONLY':
    default:
      return { label: 'Uso Interno (Sin envío SUNAT)', tone: 'slate' };
  }
}

export const BillingReceiptModal: React.FC<BillingReceiptModalProps> = ({
  isOpen,
  onClose,
  document: doc,
  companyConfig
}) => {
  const { orders } = useApp();
  const [sharingPdf, setSharingPdf] = useState(false);

  const linkedOrder = useMemo(
    () => (doc?.saleId ? orders.find(o => o.id === doc.saleId) || null : null),
    [doc?.saleId, orders]
  );

  const qrDataUrl = useMemo(() => {
    if (!doc?.qrString) return '';
    try {
      return generateQrDataUrl(doc.qrString, 136);
    } catch {
      return '';
    }
  }, [doc?.qrString]);

  if (!isOpen || !doc) return null;

  const statusInfo = getSunatStatusLabel(doc.status, doc.sunatDescription);
  const igvLabel = formatIgvRateLabel(doc.igvRate ?? 0.18);

  return (
    <div className="fixed inset-0 bg-black/80 backdrop-blur-sm z-50 flex items-center justify-center p-4 print:static print:bg-white print:p-0 print:overflow-visible">
      <div className="bg-white text-slate-900 rounded-2xl max-w-xs w-full shadow-2xl overflow-hidden border border-slate-300 print:border-0 print:shadow-none print:max-w-none print:overflow-visible">
        <div className="flex items-center justify-between px-4 py-2.5 bg-slate-100 border-b border-slate-200 print:hidden">
          <span className="text-xs font-black text-slate-700 flex items-center gap-1.5">
            <QrCode className="w-3.5 h-3.5 text-orange-600" />
            <span>Vista Previa 80mm</span>
          </span>
          <button
            type="button"
            onClick={onClose}
            className="w-7 h-7 rounded-full hover:bg-slate-200 text-slate-500 flex items-center justify-center"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="gastro-print-area gastro-print-ticket p-4 font-mono text-[11px] leading-snug space-y-2.5 max-h-[75vh] overflow-y-auto print:max-h-none">
          <div className="text-center border-b border-dashed border-slate-400 pb-2">
            <div className="font-black text-sm uppercase">{companyConfig.tradeName || 'GastroERP'}</div>
            <div className="text-[10px]">{companyConfig.businessName}</div>
            <div className="text-[10px] font-bold">RUC: {companyConfig.ruc}</div>
            <div className="text-[10px]">{companyConfig.address}</div>
            <div className="mt-2 font-black text-xs uppercase bg-slate-100 py-1 rounded">
              {getDocTypeTitle(doc.docType)}
              <div className="text-sm font-black tracking-wider mt-0.5">{doc.fullNumber}</div>
            </div>
          </div>

          <div className="text-[10px] space-y-0.5 border-b border-dashed border-slate-400 pb-2">
            <div>Fecha Emisión: {doc.issueDate}</div>
            <div>Cliente: {doc.customerName || 'CLIENTES VARIOS'}</div>
            <div>
              {doc.customerDocType === '6'
                ? 'RUC'
                : doc.customerDocType === '1'
                ? 'DNI'
                : doc.customerDocType === '4'
                ? 'CE'
                : 'Doc.'}
              : {doc.customerDocNumber || '00000000'}
            </div>
            {doc.customerAddress && <div>Dir.: {doc.customerAddress}</div>}
          </div>

          <div className="space-y-1.5 border-b border-dashed border-slate-400 pb-2">
            {linkedOrder && linkedOrder.items.length > 0 && (
              <div className="space-y-1 pb-1.5 mb-1 border-b border-dashed border-slate-300 text-[10px]">
                <div className="flex justify-between font-bold text-slate-600">
                  <span>CANT / DESCRIPCIÓN</span>
                  <span>TOTAL</span>
                </div>
                {linkedOrder.items.map((it, idx) => (
                  <div key={it.id || idx}>
                    <div className="flex justify-between gap-2 font-bold">
                      <span>
                        {it.quantity}x {it.name}
                      </span>
                      <span className="shrink-0">S/ {Number(it.itemTotal).toFixed(2)}</span>
                    </div>
                    {it.selectedModifiers && it.selectedModifiers.length > 0 && (
                      <div className="text-[9px] text-slate-600 pl-2">
                        + {it.selectedModifiers.map(m => m.label).join(', ')}
                      </div>
                    )}
                  </div>
                ))}
                {linkedOrder.manualDisposables?.map((d, idx) =>
                  (d.unitPrice || 0) > 0 && (d.quantity || 0) > 0 ? (
                    <div key={`md-${idx}`} className="flex justify-between gap-2">
                      <span>
                        {d.quantity}x {d.name}
                      </span>
                      <span className="shrink-0">
                        S/ {(Number(d.unitPrice) * Number(d.quantity)).toFixed(2)}
                      </span>
                    </div>
                  ) : null
                )}
                {(linkedOrder.disposablesCharged || 0) > 0 && (() => {
                  const manualsTotal = (linkedOrder.manualDisposables || []).reduce(
                    (acc, d) => acc + (Number(d.unitPrice) || 0) * (Number(d.quantity) || 0),
                    0
                  );
                  const autoDisp = Number(
                    Math.max(0, (linkedOrder.disposablesCharged || 0) - manualsTotal).toFixed(2)
                  );
                  return autoDisp > 0 ? (
                    <div className="flex justify-between gap-2">
                      <span>Empaque / Descartables</span>
                      <span className="shrink-0">S/ {autoDisp.toFixed(2)}</span>
                    </div>
                  ) : null;
                })()}
                {linkedOrder.discountAmount ? (
                  <div className="flex justify-between text-rose-700 font-bold">
                    <span>Descuento ({linkedOrder.discountReason || 'Aplicado'})</span>
                    <span>- S/ {Number(linkedOrder.discountAmount).toFixed(2)}</span>
                  </div>
                ) : null}
              </div>
            )}

            {(doc.igvRate ?? 0.18) <= 0.0001 ? (
              <div className="text-[10px] text-slate-600">Régimen NRUS (Sin IGV)</div>
            ) : (
              <>
                <div className="flex justify-between">
                  <span>Op. Gravada:</span>
                  <span>S/ {doc.taxableAmount.toFixed(2)}</span>
                </div>
                <div className="flex justify-between">
                  <span>IGV ({igvLabel}):</span>
                  <span>S/ {doc.igvAmount.toFixed(2)}</span>
                </div>
              </>
            )}
            <div className="flex justify-between font-black text-sm pt-1 border-t border-slate-300">
              <span>IMPORTE TOTAL:</span>
              <span>S/ {doc.totalAmount.toFixed(2)}</span>
            </div>
          </div>

          {/* Estado SUNAT & QR Offline */}
          <div className="text-center space-y-2 pt-1">
            <div
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9px] font-sans font-bold ${
                statusInfo.tone === 'emerald'
                  ? 'bg-emerald-100 text-emerald-800'
                  : statusInfo.tone === 'amber'
                  ? 'bg-amber-100 text-amber-800'
                  : statusInfo.tone === 'rose'
                  ? 'bg-rose-100 text-rose-800'
                  : 'bg-slate-100 text-slate-700'
              }`}
            >
              {statusInfo.tone === 'emerald' && <CheckCircle2 className="w-3 h-3" />}
              {statusInfo.tone === 'amber' && <Clock className="w-3 h-3" />}
              {statusInfo.tone === 'rose' && <XCircle className="w-3 h-3" />}
              {statusInfo.tone === 'slate' && <AlertTriangle className="w-3 h-3" />}
              <span>{statusInfo.label}</span>
            </div>

            {qrDataUrl && (
              <div className="flex flex-col items-center justify-center py-1">
                <img
                  src={qrDataUrl}
                  alt={`QR ${doc.fullNumber}`}
                  width={132}
                  height={132}
                  className="border border-slate-200 rounded bg-white p-1"
                />
                {doc.hashCode && (
                  <div className="text-[9px] text-slate-500 mt-1 break-all">
                    Resumen Hash: {doc.hashCode}
                  </div>
                )}
              </div>
            )}

            <div className="text-[9px] text-slate-500">
              {doc.docType === '00'
                ? 'Documento de control interno — Canjeable por Boleta o Factura en caja.'
                : 'Representación impresa del Comprobante de Pago Electrónico.'}
            </div>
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
                  doc,
                  order: linkedOrder
                })
                  .catch(() => {})
                  .finally(() => setSharingPdf(false));
              }}
              className="px-3 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-black text-xs flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Share2 className="w-3.5 h-3.5 shrink-0" />
              <span>{sharingPdf ? 'Generando...' : 'Compartir PDF'}</span>
            </button>
            <button
              type="button"
              onClick={() => triggerDocumentPrint(`Comprobante_${doc.fullNumber}`)}
              className="px-3 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-black text-xs flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5 shrink-0" />
              <span>Imprimir 80mm</span>
            </button>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-full py-2 rounded-xl bg-white hover:bg-slate-50 border border-slate-300 text-slate-700 font-bold text-xs cursor-pointer"
          >
            Cerrar
          </button>
        </div>
      </div>
    </div>
  );
};
