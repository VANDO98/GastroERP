import { buildSunatQrString } from '../taxCalculator.js';
import type {
  FiscalDocType,
  IBillingProvider,
  ProviderContext,
  ProviderEmitResult,
  ProviderStatusResult,
  ProviderVoidPayload,
  StandardCpePayload
} from '../types.js';

/**
 * Proveedor interno por defecto cuando la empresa no está conectada a SUNAT.
 * Emite comprobantes internos (LOCAL_ONLY) sin realizar llamadas de red.
 */
export class NullProvider implements IBillingProvider {
  readonly code = 'NULL' as const;

  async emitDocument(payload: StandardCpePayload, _ctx: ProviderContext): Promise<ProviderEmitResult> {
    const isBoletaLike =
      payload.docType === '03' ||
      ((payload.docType === '07' || payload.docType === '08') &&
        payload.relatedDocument?.docType === '03');
    const isGenericCustomer =
      isBoletaLike &&
      (!payload.customer.docNumber ||
        payload.customer.docType === '0' ||
        payload.customer.docNumber === '00000000');
    const qrString = buildSunatQrString({
      ruc: payload.emitter.ruc,
      docType: payload.docType,
      series: payload.series,
      correlative: payload.correlative,
      igvAmount: payload.totals.igvAmount,
      totalAmount: payload.totals.totalAmount,
      issueDate: payload.issueDate,
      customerDocType: isGenericCustomer ? '1' : payload.customer.docType,
      customerDocNumber: isGenericCustomer ? '99999999' : payload.customer.docNumber,
      hashCode: 'LOCAL'
    });

    return {
      status: 'LOCAL_ONLY',
      hashCode: 'LOCAL',
      qrString,
      sunatResponseCode: '0',
      sunatDescription: 'Emitido en modo interno local (sin envío a SUNAT).',
      retryable: false
    };
  }

  async checkStatus(
    _docType: FiscalDocType,
    _series: string,
    _correlative: number,
    _ctx: ProviderContext
  ): Promise<ProviderStatusResult> {
    return {
      found: false,
      errorMessage: 'Proveedor en modo local (NULL): no aplica consulta SUNAT.'
    };
  }

  async voidDocument(_payload: ProviderVoidPayload, _ctx: ProviderContext): Promise<ProviderEmitResult> {
    return {
      status: 'ACCEPTED',
      hashCode: 'LOCAL-VOID',
      sunatResponseCode: '0',
      sunatDescription: 'Baja directa simulada en modo local (NullProvider).',
      retryable: false
    };
  }
}
