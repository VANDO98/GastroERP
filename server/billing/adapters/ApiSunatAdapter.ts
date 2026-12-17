import { normalizeSunatUnitCode } from '../sunatUnits.js';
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

function mapDocTypeName(docType: FiscalDocType): string {
  switch (docType) {
    case '01':
      return 'factura';
    case '03':
      return 'boleta';
    case '07':
      return 'nota_credito';
    case '08':
      return 'nota_debito';
    default:
      return '';
  }
}

function resolveBaseUrl(apiUrl: string, environment: 'SANDBOX' | 'PRODUCTION'): string {
  const clean = String(apiUrl || '').trim().replace(/\/+$/, '');
  if (clean) return clean;
  return environment === 'PRODUCTION' ? 'https://app.apisunat.pe' : 'https://sandbox.apisunat.pe';
}

/**
 * Extrae URL de ticket térmico o A4 desde `payload.pdf` (objeto `{ ticket, a4 }` o string).
 */
function extractPdfUrl(pdfField: unknown): string {
  if (!pdfField) return '';
  if (typeof pdfField === 'string') return pdfField.trim();
  if (typeof pdfField === 'object') {
    const obj = pdfField as { ticket?: unknown; a4?: unknown };
    return String(obj.ticket || obj.a4 || '').trim();
  }
  return '';
}

/**
 * Normaliza el campo `payload.estado` devuelto por APISUNAT v3 hacia nuestros estados internos.
 */
function mapApiSunatEstado(
  estadoRaw: unknown,
  cdrUrl: string,
  message: string
): 'ACCEPTED' | 'SENT_PSE' | 'REJECTED' | 'OBSERVED' {
  const normalized = String(estadoRaw || '').trim().toUpperCase();
  if (normalized === 'ACEPTADO') return 'ACCEPTED';
  if (normalized === 'PENDIENTE') return 'SENT_PSE';
  if (normalized === 'RECHAZADO') return 'REJECTED';
  if (normalized === 'OBSERVADO') return 'OBSERVED';
  return cdrUrl ? (/observ/i.test(message) ? 'OBSERVED' : 'ACCEPTED') : 'SENT_PSE';
}

/**
 * Concatena errores detallados de validación capa 01 enviados en `json.payload`.
 */
function formatValidationErrors(json: any, fallbackMsg: string): string {
  const base = String(json?.message || json?.error || fallbackMsg).trim();
  const payload = json?.payload;
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return base;
  }
  const details: string[] = [];
  for (const [field, val] of Object.entries(payload)) {
    if (Array.isArray(val) && val.length > 0) {
      details.push(`${field}: ${val.map(v => String(v)).join(', ')}`);
    } else if (typeof val === 'string' && val.trim()) {
      details.push(`${field}: ${val.trim()}`);
    }
  }
  return details.length > 0 ? `${base} (${details.join(' | ')})` : base;
}

export class ApiSunatAdapter implements IBillingProvider {
  readonly code = 'APISUNAT' as const;

  async emitDocument(payload: StandardCpePayload, ctx: ProviderContext): Promise<ProviderEmitResult> {
    const docName = mapDocTypeName(payload.docType);
    if (!docName) {
      return {
        status: 'LOCAL_ONLY',
        retryable: false,
        sunatDescription: 'Ticket interno no requiere envío a APISUNAT.'
      };
    }

    if (!ctx.apiToken) {
      return {
        status: 'PENDING_SEND',
        retryable: true,
        errorMessage: 'Falta configurar el Token API de APISUNAT.'
      };
    }

    const baseUrl = resolveBaseUrl(ctx.apiUrl, ctx.environment);
    const rate = payload.totals.igvRate;
    const isNrus = payload.taxRegime === 'NRUS' || rate <= 0.0001;
    const igvPercentStr = isNrus
      ? '0'
      : Math.abs(rate - 0.105) < 0.0005
      ? '10.50'
      : Math.abs(rate - 0.1) < 0.0005
      ? '10'
      : '18';

    const isCreditOrDebitNote = payload.docType === '07' || payload.docType === '08';
    // Normalizar cliente sin DNI en Boleta (o NC/ND sobre Boleta) al estándar APISUNAT v3 (99999999 / CLIENTE VARIOS / -)
    const isBoletaSinDoc =
      (payload.docType === '03' || (isCreditOrDebitNote && payload.relatedDocument?.docType === '03')) &&
      (payload.customer.docType === '0' ||
        !payload.customer.docNumber ||
        payload.customer.docNumber === '00000000');

    const clienteTipoDoc = isBoletaSinDoc ? '1' : payload.customer.docType;
    const clienteNumDoc = isBoletaSinDoc ? '99999999' : payload.customer.docNumber;
    const clienteDenominacion = isBoletaSinDoc
      ? payload.customer.name && payload.customer.name.toUpperCase() !== 'CLIENTES VARIOS'
        ? payload.customer.name
        : 'CLIENTE VARIOS'
      : payload.customer.name;
    const clienteDireccion = payload.customer.address?.trim() || '-';

    const tipoOperacion = payload.detraction?.code
      ? '1001'
      : isNrus
      ? '0113'
      : '0101';

    const requestBody: Record<string, any> = {
      documento: docName,
      serie: payload.series,
      numero: payload.correlative,
      fecha_de_emision: payload.issueDate,
      hora_de_emision: payload.issueTime,
      ...(payload.dueDate ? { fecha_de_vencimiento: payload.dueDate } : {}),
      ...(payload.observation ? { observacion: payload.observation } : {}),
      ...(payload.purchaseOrderRef ? { orden_compra_servicio: payload.purchaseOrderRef } : {}),
      moneda: payload.currency,
      ...(!isCreditOrDebitNote ? { tipo_operacion: tipoOperacion } : {}),
      cliente_tipo_de_documento: clienteTipoDoc,
      cliente_numero_de_documento: clienteNumDoc,
      cliente_denominacion: clienteDenominacion,
      cliente_direccion: clienteDireccion
    };

    if (payload.docType === '07' && payload.relatedDocument) {
      const [relSeries = '', relNumberStr = '0'] = payload.relatedDocument.fullNumber.split('-');
      requestBody.nota_credito_codigo_tipo = payload.relatedDocument.reasonCode || '01';
      requestBody.nota_credito_motivo = payload.relatedDocument.reasonDescription || 'Anulación de la operación';
      requestBody.documento_afectado = {
        documento: mapDocTypeName(payload.relatedDocument.docType),
        serie: relSeries,
        numero: Number(relNumberStr)
      };
    }

    if (payload.docType === '08' && payload.relatedDocument) {
      const [relSeries = '', relNumberStr = '0'] = payload.relatedDocument.fullNumber.split('-');
      requestBody.nota_debito_codigo_tipo = payload.relatedDocument.reasonCode || '02';
      requestBody.nota_debito_motivo = payload.relatedDocument.reasonDescription || 'Aumento en el valor';
      requestBody.documento_afectado = {
        documento: mapDocTypeName(payload.relatedDocument.docType),
        serie: relSeries,
        numero: Number(relNumberStr)
      };
    }

    requestBody.items = payload.totals.items.map(it => {
      const itemIgvStr =
        it.taxAffectation !== '10' || it.effectiveIgvRate <= 0.0001 ? '0' : igvPercentStr;
      // En Nota de Crédito/Débito (que no lleva tipo_operacion=0113), si el emisor es NRUS (0% IGV)
      // APISUNAT rechaza tributo IGV con porcentaje_igv "0"; se usa afectación Exonerado (20 / EXO).
      const useNrusExoFallback =
        isCreditOrDebitNote && isNrus && (!it.taxAffectation || it.taxAffectation === '10') && itemIgvStr === '0';
      const affectationCode = useNrusExoFallback ? '20' : it.taxAffectation || '10';
      const taxName = useNrusExoFallback ? 'EXO' : it.taxName || 'IGV';
      return {
        unidad_de_medida: normalizeSunatUnitCode(it.unitCode, { defaultWhenEmpty: true }),
        codigo_interno: it.code,
        descripcion: it.description,
        cantidad: String(it.quantity),
        valor_unitario: it.unitValueWithoutIgv.toFixed(6),
        porcentaje_igv: itemIgvStr,
        codigo_tipo_afectacion_igv: affectationCode,
        nombre_tributo: taxName,
        ...(it.itemDiscountAmount && it.itemDiscountAmount > 0
          ? {
              descuentos: [
                {
                  monto: it.itemDiscountAmount.toFixed(2),
                  codigo: it.itemDiscountCode || '01'
                }
              ]
            }
          : {})
      };
    });

    const docDiscounts: Array<{ monto: string; codigo: string }> = [];
    if (payload.totals.globalDiscountAmount && payload.totals.globalDiscountAmount > 0) {
      docDiscounts.push({
        monto: payload.totals.globalDiscountAmount.toFixed(2),
        codigo: payload.totals.globalDiscountCode || '03'
      });
    }
    if (payload.retention && payload.retention.amount > 0) {
      docDiscounts.push({
        monto: payload.retention.amount.toFixed(2),
        codigo: '62'
      });
    }
    if (docDiscounts.length > 0) {
      requestBody.descuentos = docDiscounts;
    }

    if (payload.detraction && payload.detraction.amount > 0) {
      requestBody.detraccion = {
        detraccion_tipo: payload.detraction.code || '020',
        detraccion_porcentaje: String(payload.detraction.percent),
        detraccion_total: Math.round(payload.detraction.amount).toFixed(2),
        medio_de_pago: payload.detraction.paymentMethod || '001',
        numero_cuenta_banco_nacion: payload.detraction.bankAccount
      };
    }

    if (Array.isArray(payload.prepayments) && payload.prepayments.length > 0) {
      requestBody.anticipos = payload.prepayments.map(a => ({
        documento: mapDocTypeName(a.docType),
        serie: a.series,
        numero: String(a.number),
        monto: a.amount.toFixed(2)
      }));
    }

    if (Array.isArray(payload.installments) && payload.installments.length > 0) {
      requestBody.cuotas = payload.installments.map(c => ({
        importe: c.amount.toFixed(2),
        fecha_de_pago: c.dueDate
      }));
    }

    requestBody.total =
      payload.totals.totalAmount === 0 ? '0' : payload.totals.totalAmount.toFixed(2);

    try {
      const resp = await fetch(`${baseUrl}/api/v3/documents`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${ctx.apiToken}`
        },
        body: JSON.stringify(requestBody),
        signal: AbortSignal.timeout(6000)
      });

      const json = (await resp.json().catch(() => ({}))) as any;

      if (resp.status >= 500 || resp.status === 429) {
        return {
          status: 'PENDING_SEND',
          retryable: true,
          errorMessage: json?.message || `Error temporal del servidor APISUNAT (HTTP ${resp.status}).`
        };
      }

      if (resp.status === 401 || resp.status === 403) {
        return {
          status: 'PENDING_SEND',
          retryable: false,
          errorKind: 'AUTH_ERROR',
          errorMessage: 'Token o credenciales APISUNAT inválidas (HTTP 401/403). Renueva el token en Configuración Fiscal.'
        };
      }

      if (!resp.ok || json?.success === false) {
        const msg = formatValidationErrors(json, `Rechazo APISUNAT HTTP ${resp.status}`);
        const isDuplicateMsg = /fue emitido anteriormente|emitido anteriormente|ya existe|duplicado/i.test(msg);
        const isSchemaValidationL01 =
          /validaci[oó]n capa 01|json no estructurado correctamente/i.test(msg) ||
          (resp.status === 400 &&
            !isDuplicateMsg &&
            Boolean(json?.payload && typeof json.payload === 'object' && !Array.isArray(json.payload)));

        if (isDuplicateMsg) {
          // Verificar estado real por si se trató de reenvío idempotente
          const st = await this.checkStatus(payload.docType, payload.series, payload.correlative, ctx);
          if (st.found && st.status) {
            return {
              status: st.status,
              hashCode: st.hashCode,
              sunatResponseCode: st.sunatResponseCode,
              sunatDescription: st.sunatDescription,
              pdfUrl: st.pdfUrl,
              xmlUrl: st.xmlUrl,
              cdrUrl: st.cdrUrl,
              qrString: buildSunatQrString({
                ruc: payload.emitter.ruc,
                docType: payload.docType,
                series: payload.series,
                correlative: payload.correlative,
                igvAmount: payload.totals.igvAmount,
                totalAmount: payload.totals.totalAmount,
                issueDate: payload.issueDate,
                customerDocType: payload.customer.docType,
                customerDocNumber: payload.customer.docNumber,
                hashCode: st.hashCode
              }),
              retryable: false
            };
          }
          return {
            status: 'REJECTED',
            sunatResponseCode: String(json?.code || resp.status),
            sunatDescription: msg,
            retryable: false,
            errorKind: 'DUPLICATE_CORRELATIVE',
            errorMessage: msg
          };
        }

        if (isSchemaValidationL01) {
          console.error(
            '[ApiSunatAdapter][SCHEMA_VALIDATION_L01]',
            JSON.stringify({
              fullNumber: payload.fullNumber,
              requestBody,
              responsePayload: json?.payload ?? json
            })
          );
          return {
            status: 'REJECTED',
            sunatResponseCode: String(json?.code || resp.status),
            sunatDescription: msg,
            retryable: false,
            errorKind: 'SCHEMA_VALIDATION_L01',
            errorMessage: msg,
            rawRequestPayload: requestBody,
            rawResponsePayload: json?.payload ?? json
          };
        }

        return {
          status: 'REJECTED',
          sunatResponseCode: String(json?.code || resp.status),
          sunatDescription: msg,
          retryable: false,
          errorKind: 'SUNAT_REJECTED',
          errorMessage: msg,
          ...(resp.status === 422
            ? {
                rawRequestPayload: requestBody,
                rawResponsePayload: json?.payload ?? json
              }
            : {})
        };
      }

      const data = json?.payload || json?.data || json;
      const hashCode = String(data?.hash || data?.codigo_hash || '');
      const xmlUrl = String(data?.xml || data?.links?.xml || '');
      const cdrUrl = String(data?.cdr || data?.links?.cdr || '');
      const pdfUrl = extractPdfUrl(data?.pdf || data?.links?.pdf);
      const qrString =
        String(data?.qr || data?.cadena_para_codigo_qr || '') ||
        buildSunatQrString({
          ruc: payload.emitter.ruc,
          docType: payload.docType,
          series: payload.series,
          correlative: payload.correlative,
          igvAmount: payload.totals.igvAmount,
          totalAmount: payload.totals.totalAmount,
          issueDate: payload.issueDate,
          customerDocType: payload.customer.docType,
          customerDocNumber: payload.customer.docNumber,
          hashCode
        });

      const sunatDesc = String(json?.message || data?.sunat_description || 'Aceptado por SUNAT.');
      const status = mapApiSunatEstado(data?.estado, cdrUrl, sunatDesc);

      return {
        status,
        hashCode,
        qrString,
        sunatResponseCode: String(data?.sunat_response_code || (status === 'REJECTED' ? '422' : '0')),
        sunatDescription: sunatDesc,
        pdfUrl,
        xmlUrl,
        cdrUrl,
        retryable: false,
        ...(status === 'REJECTED' ? { errorMessage: sunatDesc } : {})
      };
    } catch (err: any) {
      return {
        status: 'PENDING_SEND',
        retryable: true,
        errorKind: 'NETWORK_ERROR',
        errorMessage: `Error de red / timeout al contactar APISUNAT: ${err?.message || 'sin conexión'}`
      };
    }
  }

  async checkStatus(
    docType: FiscalDocType,
    series: string,
    correlative: number,
    ctx: ProviderContext
  ): Promise<ProviderStatusResult> {
    const docName = mapDocTypeName(docType);
    if (!docName || !ctx.apiToken) {
      return { found: false };
    }
    const baseUrl = resolveBaseUrl(ctx.apiUrl, ctx.environment);
    try {
      const resp = await fetch(`${baseUrl}/api/v3/status`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${ctx.apiToken}`
        },
        body: JSON.stringify({
          documento: docName,
          serie: series,
          numero: correlative
        }),
        signal: AbortSignal.timeout(6000)
      });
      const json = (await resp.json().catch(() => ({}))) as any;
      if (!resp.ok || !json?.success) {
        const msg = String(json?.message || json?.error || `Estado no disponible (HTTP ${resp.status})`);
        if (resp.status === 400 && /no se encuentra registrado|no existe/i.test(msg)) {
          return {
            found: false,
            notRegistered: true,
            httpStatus: 400,
            errorMessage: msg
          };
        }
        return {
          found: false,
          httpStatus: resp.status,
          errorMessage: msg
        };
      }
      const data = json?.payload || json?.data || {};
      const cdrUrl = String(data?.cdr || '');
      const xmlUrl = String(data?.xml || '');
      const pdfUrl = extractPdfUrl(data?.pdf);
      const hashCode = String(data?.hash || '');
      const desc = String(json?.message || 'Registrado en SUNAT');
      const status = mapApiSunatEstado(data?.estado, cdrUrl, desc);
      return {
        found: true,
        status,
        hashCode,
        sunatResponseCode: status === 'REJECTED' ? '422' : '0',
        sunatDescription: desc,
        pdfUrl,
        xmlUrl,
        cdrUrl
      };
    } catch (err: any) {
      return {
        found: false,
        errorMessage: err?.message || 'Timeout consultando APISUNAT'
      };
    }
  }

  /**
   * Ejecuta anulación directa en APISUNAT sin Nota de Crédito dentro del plazo SUNAT:
   * - Facturas (<= 3 días): POST /api/v3/voided
   * - Boletas (<= 5 días): POST /api/v3/daily-summary
   */
  async voidDocument(payload: ProviderVoidPayload, ctx: ProviderContext): Promise<ProviderEmitResult> {
    if (!ctx.apiToken) {
      return {
        status: 'PENDING_SEND',
        retryable: true,
        errorMessage: 'Falta configurar el Token API de APISUNAT.'
      };
    }
    const baseUrl = resolveBaseUrl(ctx.apiUrl, ctx.environment);
    const isInvoice = payload.docType === '01';
    const endpoint = isInvoice ? `${baseUrl}/api/v3/voided` : `${baseUrl}/api/v3/daily-summary`;
    const body = isInvoice
      ? {
          documento: 'comunicacion_baja',
          motivo: String(payload.reason || 'ANULACIÓN DE OPERACIÓN').slice(0, 200),
          documento_afectado: {
            documento: 'factura',
            serie: payload.series,
            numero: String(payload.correlative)
          }
        }
      : {
          documento: 'resumen_diario',
          documentos_afectados: [
            {
              accion_resumen: 'anular',
              documento: 'boleta',
              serie: payload.series,
              numero: String(payload.correlative)
            }
          ]
        };

    try {
      const resp = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${ctx.apiToken}`
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(6000)
      });
      const json = (await resp.json().catch(() => ({}))) as any;
      if (resp.status === 401 || resp.status === 403) {
        return {
          status: 'PENDING_SEND',
          retryable: false,
          errorKind: 'AUTH_ERROR',
          errorMessage: 'Token o credenciales APISUNAT inválidas (HTTP 401/403). Renueva el token en Configuración Fiscal.'
        };
      }
      if (!resp.ok || json?.success === false) {
        const msg = formatValidationErrors(json, `Error en anulación directa APISUNAT (HTTP ${resp.status})`);
        return {
          status: resp.status >= 500 || resp.status === 429 ? 'PENDING_SEND' : 'REJECTED',
          retryable: resp.status >= 500 || resp.status === 429,
          errorKind: resp.status >= 500 || resp.status === 429 ? 'NETWORK_ERROR' : 'SUNAT_REJECTED',
          errorMessage: msg,
          sunatDescription: msg
        };
      }
      const data = json?.payload || json?.data || {};
      const cdrUrl = String(data?.cdr || '');
      const voidTicket = String(data?.ticket || '').trim();
      const desc = String(json?.message || 'Anulación directa registrada en SUNAT.');
      return {
        status: mapApiSunatEstado(data?.estado, cdrUrl, desc),
        hashCode: String(data?.hash || ''),
        xmlUrl: String(data?.xml || ''),
        cdrUrl,
        pdfUrl: extractPdfUrl(data?.pdf),
        sunatResponseCode: '0',
        sunatDescription: desc,
        retryable: false,
        ...(voidTicket ? { voidTicket } : {})
      };
    } catch (err: any) {
      return {
        status: 'PENDING_SEND',
        retryable: true,
        errorKind: 'NETWORK_ERROR',
        errorMessage: `Error de red al enviar baja a APISUNAT: ${err?.message || 'timeout'}`
      };
    }
  }
}
