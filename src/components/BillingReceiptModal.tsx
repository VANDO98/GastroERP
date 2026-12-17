import React, { useMemo } from 'react';
import { Printer, X, QrCode, CheckCircle2, Clock, AlertTriangle, XCircle } from 'lucide-react';
import type { CompanyConfig } from '../types';
import type { ElectronicDocumentDto } from '../services/apiService';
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
    <div className="fixed inset-0 bg-black/80 backdrop-blur-sm z-50 flex items-center justify-center p-4">
      <div className="bg-white text-slate-900 rounded-2xl max-w-xs w-full shadow-2xl overflow-hidden border border-slate-300">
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

        <div className="p-4 font-mono text-[11px] leading-snug space-y-2.5 max-h-[75vh] overflow-y-auto print:max-h-none">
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

          <div className="space-y-1 text-[11px] border-b border-dashed border-slate-400 pb-2">
            <div className="flex justify-between">
              <span>Op. Gravada:</span>
              <span>S/ {doc.taxableAmount.toFixed(2)}</span>
            </div>
            <div className="flex justify-between">
              <span>IGV ({igvLabel}):</span>
              <span>S/ {doc.igvAmount.toFixed(2)}</span>
            </div>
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

        <div className="p-3 bg-slate-100 border-t border-slate-200 flex gap-2 print:hidden">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 py-2 rounded-xl bg-white border border-slate-300 text-slate-700 font-bold text-xs cursor-pointer"
          >
            Cerrar
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="flex-1 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-black text-xs flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>Imprimir 80mm</span>
          </button>
        </div>
      </div>
    </div>
  );
};
