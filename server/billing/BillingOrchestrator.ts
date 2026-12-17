import type Database from 'better-sqlite3-multiple-ciphers';
import type { Server } from 'socket.io';
import { verifyPin, type AuthUserPayload, type StaffRole } from '../auth/authService.js';
import { recordAuditEvent } from '../security/auditLogger.js';
import { updateFiscalHighwater } from '../security/backupService.js';
import { decryptSecret } from '../security/vaultService.js';
import { ApiSunatAdapter } from './adapters/ApiSunatAdapter.js';
import { NullProvider } from './adapters/NullProvider.js';
import { upsertFiscalDirectoryEntry } from './padronService.js';
import { buildSunatQrString, calculateCpeTotals } from './taxCalculator.js';
import type {
  BillingDetractionInput,
  BillingEnvironment,
  BillingInstallmentInput,
  BillingMode,
  BillingPrepaymentInput,
  BillingProviderCode,
  BillingRetentionInput,
  CustomerFiscalData,
  ElectronicDocStatus,
  FiscalDocType,
  IBillingProvider,
  ProviderContext,
  StandardCpeItemInput,
  StandardCpePayload,
  TaxRegime
} from './types.js';

export class BillingError extends Error {
  status: number;
  code?: string;
  constructor(message: string, status = 400, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export interface MappedElectronicDoc {
  id: string;
  saleId: string;
  parentDocumentId: string | null;
  docType: FiscalDocType;
  series: string;
  correlative: number;
  fullNumber: string;
  issueDate: string;
  customerDocType: string;
  customerDocNumber: string;
  customerName: string;
  customerAddress: string;
  taxableAmount: number;
  igvAmount: number;
  totalAmount: number;
  igvRate: number;
  status: ElectronicDocStatus;
  providerCode: BillingProviderCode;
  hashCode: string;
  qrString: string;
  sunatResponseCode: string;
  sunatDescription: string;
  pdfUrl: string;
  xmlUrl: string;
  cdrUrl: string;
  retryCount: number;
  nextRetryAt: string | null;
  lastError: string;
  voidReferenceId: string;
  createdAt: string;
  updatedAt: string;
}

export function mapElectronicDocRow(r: any): MappedElectronicDoc {
  return {
    id: r.id,
    saleId: r.sale_id,
    parentDocumentId: r.parent_document_id || null,
    docType: r.doc_type,
    series: r.series,
    correlative: Number(r.correlative),
    fullNumber: r.full_number,
    issueDate: r.issue_date,
    customerDocType: r.customer_doc_type || '0',
    customerDocNumber: r.customer_doc_number || '00000000',
    customerName: r.customer_name || 'CLIENTES VARIOS',
    customerAddress: r.customer_address || '',
    taxableAmount: Number(r.taxable_amount || 0),
    igvAmount: Number(r.igv_amount || 0),
    totalAmount: Number(r.total_amount || 0),
    igvRate: Number(r.igv_rate ?? 0.18),
    status: r.status,
    providerCode: r.provider_code || 'NULL',
    hashCode: r.hash_code || '',
    qrString: r.qr_string || '',
    sunatResponseCode: r.sunat_response_code || '',
    sunatDescription: r.sunat_description || '',
    pdfUrl: r.pdf_url || '',
    xmlUrl: r.xml_url || '',
    cdrUrl: r.cdr_url || '',
    retryCount: Number(r.retry_count || 0),
    nextRetryAt: r.next_retry_at || null,
    lastError: r.last_error || '',
    voidReferenceId: r.void_reference_id || '',
    createdAt: r.created_at,
    updatedAt: r.updated_at
  };
}

const BACKOFF_MINUTES = [1, 2, 5, 15, 30, 60, 120, 240];
export const STATUS_CHECK_BACKOFF_MINUTES = [2, 5, 15, 60];

function handleEmitPostEffects(params: {
  db: Database.Database;
  io?: Server;
  documentId: string;
  series: string;
  correlative: number;
  fullNumber: string;
  emitResult: {
    status: ElectronicDocStatus;
    retryable: boolean;
    errorKind?: string;
    errorMessage?: string;
    rawRequestPayload?: Record<string, unknown>;
    rawResponsePayload?: unknown;
  };
  retryCountForBackoff: number;
}): { nextRetryAt: string | null; debugPayloadJson: string } {
  const { db, io, documentId, series, correlative, fullNumber, emitResult, retryCountForBackoff } = params;

  let nextRetryAt: string | null = null;
  if (emitResult.status === 'PENDING_SEND' && emitResult.retryable) {
    if (retryCountForBackoff < BACKOFF_MINUTES.length) {
      const delayMin = BACKOFF_MINUTES[Math.min(retryCountForBackoff, BACKOFF_MINUTES.length - 1)];
      nextRetryAt = new Date(Date.now() + delayMin * 60_000).toISOString();
    }
  } else if (emitResult.status === 'SENT_PSE') {
    nextRetryAt = new Date(Date.now() + STATUS_CHECK_BACKOFF_MINUTES[0] * 60_000).toISOString();
  }

  let debugPayloadJson = '';
  if (
    emitResult.errorKind === 'SCHEMA_VALIDATION_L01' ||
    emitResult.rawRequestPayload !== undefined
  ) {
    debugPayloadJson = JSON.stringify({
      request: emitResult.rawRequestPayload ?? null,
      response: emitResult.rawResponsePayload ?? null
    });
  }

  if (emitResult.errorKind === 'AUTH_ERROR') {
    io?.emit('billing:auth-error', {
      documentId,
      fullNumber,
      errorMessage: emitResult.errorMessage || 'Token o credenciales APISUNAT inválidas (HTTP 401/403).'
    });
  }

  if (emitResult.errorKind === 'DUPLICATE_CORRELATIVE') {
    db.prepare(
      "UPDATE fiscal_config SET needs_correlative_resync = 1, updated_at = CURRENT_TIMESTAMP WHERE id = 'current'"
    ).run();
    io?.emit('billing:correlative-conflict', {
      documentId,
      series,
      correlative,
      fullNumber,
      errorMessage: emitResult.errorMessage || 'Correlativo emitido anteriormente en APISUNAT.'
    });
    io?.emit('fiscal:updated');
  }

  return { nextRetryAt, debugPayloadJson };
}

function getProviderInstance(code: BillingProviderCode): IBillingProvider {
  if (code === 'APISUNAT') return new ApiSunatAdapter();
  return new NullProvider();
}

function getFiscalConfigRow(db: Database.Database): any {
  const row = db.prepare("SELECT * FROM fiscal_config WHERE id = 'current'").get();
  if (!row) {
    throw new BillingError('Configuración fiscal no encontrada.', 500);
  }
  return row;
}

function buildProviderContext(cfg: any): ProviderContext {
  let apiToken = '';
  if (cfg.api_token_encrypted) {
    apiToken = decryptSecret(cfg.api_token_encrypted);
  }
  return {
    apiUrl: String(cfg.api_url || ''),
    apiToken,
    environment: (cfg.environment === 'PRODUCTION' ? 'PRODUCTION' : 'SANDBOX') as BillingEnvironment
  };
}

function getLimaIsoDateAndTime(isoInput?: string): { issueDate: string; issueTime: string } {
  const dt = isoInput ? new Date(isoInput) : new Date();
  const validDt = Number.isNaN(dt.getTime()) ? new Date() : dt;
  // Perú UTC-5 fijo
  const lima = new Date(validDt.getTime() - 5 * 3600 * 1000);
  const iso = lima.toISOString();
  return {
    issueDate: iso.slice(0, 10),
    issueTime: iso.slice(11, 19)
  };
}

function normalizeCustomer(docType: FiscalDocType, rawCustomer?: Partial<CustomerFiscalData>, totalAmount = 0): CustomerFiscalData {
  const docNum = String(rawCustomer?.docNumber || '').trim();
  const name = String(rawCustomer?.name || '').trim();
  const address = String(rawCustomer?.address || '').trim();

  if (docType === '01') {
    if (!/^\d{11}$/.test(docNum)) {
      throw new BillingError('Para emitir Factura (01) se requiere un RUC válido de 11 dígitos.');
    }
    if (name.length < 2) {
      throw new BillingError('Para emitir Factura (01) se requiere Razón Social del cliente.');
    }
    return {
      docType: '6',
      docNumber: docNum,
      name: name.slice(0, 180),
      address: address.slice(0, 240)
    };
  }

  if (docType === '03' && totalAmount >= 700) {
    if (docNum === '99999999' || docNum === '00000000') {
      throw new BillingError(
        'Boletas desde S/ 700.00 requieren un DNI, RUC o documento extranjero real (no se permite 99999999 ni 00000000).'
      );
    }
    const isForeignDoc = ['4', '7', 'B', 'F'].includes(rawCustomer?.docType || '');
    const validForeign = isForeignDoc && /^[A-Za-z0-9-]{6,15}$/.test(docNum);
    if (!validForeign && !/^\d{8}$/.test(docNum) && !/^\d{11}$/.test(docNum)) {
      throw new BillingError(
        'Boletas desde S/ 700.00 requieren DNI (8 dígitos), RUC o documento extranjero válido según norma SUNAT.'
      );
    }
  }

  let resolvedDocType: CustomerFiscalData['docType'] = rawCustomer?.docType || '0';
  if (!['4', '7', 'B', 'F'].includes(resolvedDocType)) {
    if (/^\d{11}$/.test(docNum)) resolvedDocType = '6';
    else if (/^\d{8}$/.test(docNum)) resolvedDocType = '1';
  }

  return {
    docType: docNum ? resolvedDocType : '0',
    docNumber: docNum || '00000000',
    name: (name || 'CLIENTES VARIOS').slice(0, 180),
    address: address.slice(0, 240)
  };
}

function resolveItemsFromSaleOrInput(
  db: Database.Database,
  saleId: string,
  providedItems?: StandardCpeItemInput[],
  providedDiscount?: number
): { items: StandardCpeItemInput[]; discountAmount: number } {
  let discountAmount = Number(providedDiscount || 0);
  if (Array.isArray(providedItems) && providedItems.length > 0) {
    if (discountAmount <= 0) {
      const orderRow = db.prepare('SELECT data FROM sales_orders WHERE id = ?').get(saleId) as { data: string } | undefined;
      if (orderRow?.data) {
        try {
          const parsed = JSON.parse(orderRow.data);
          discountAmount = Number(parsed?.discountAmount || 0);
        } catch {
          // ignorar JSON inválido
        }
      }
    }
    return { items: providedItems, discountAmount };
  }
  const orderRow = db.prepare('SELECT data FROM sales_orders WHERE id = ?').get(saleId) as { data: string } | undefined;
  if (!orderRow?.data) {
    throw new BillingError(`No se encontraron ítems para la venta ${saleId}.`);
  }
  const order = JSON.parse(orderRow.data);
  if (discountAmount <= 0) {
    discountAmount = Number(order?.discountAmount || 0);
  }
  const items: StandardCpeItemInput[] = (Array.isArray(order.items) ? order.items : []).map((it: any) => ({
    code: String(it.productId || 'PROD'),
    description: String(it.name || 'Consumo'),
    quantity: Number(it.quantity) > 0 ? Number(it.quantity) : 1,
    unitPriceWithIgv: Number(it.price || 0),
    lineTotalWithIgv: Number(it.itemTotal ?? Number(it.price || 0) * Number(it.quantity || 1))
  }));
  if (Array.isArray(order.manualDisposables)) {
    order.manualDisposables.forEach((d: any) => {
      const unitP = Number(d.unitPrice || 0);
      const qty = Number(d.quantity || 1);
      if (unitP > 0 && qty > 0) {
        items.push({
          code: String(d.ingredientId || 'ENV'),
          description: String(d.name || 'Envase / Descartable'),
          quantity: qty,
          unitPriceWithIgv: unitP,
          lineTotalWithIgv: unitP * qty
        });
      }
    });
  }
  if (items.length === 0 && Number(order.total || 0) > 0) {
    items.push({
      code: 'CONS-01',
      description: 'Consumo en restaurante',
      quantity: 1,
      unitPriceWithIgv: Number(order.total),
      lineTotalWithIgv: Number(order.total)
    });
  }
  return { items, discountAmount };
}

function selectActiveSeries(
  db: Database.Database,
  docType: FiscalDocType,
  preferredSeries?: string,
  affectedDocType?: '01' | '03'
): any {
  if (preferredSeries) {
    const clean = preferredSeries.trim().toUpperCase();
    const row = db
      .prepare('SELECT * FROM document_series WHERE doc_type = ? AND series = ? AND active = 1')
      .get(docType, clean);
    if (!row) {
      throw new BillingError(`La serie ${clean} (${docType}) no está activa o no existe.`);
    }
    return row;
  }

  if ((docType === '07' || docType === '08') && affectedDocType) {
    const prefix = affectedDocType === '01' ? 'F%' : 'B%';
    const matched = db
      .prepare(
        'SELECT * FROM document_series WHERE doc_type = ? AND active = 1 AND series LIKE ? ORDER BY series ASC LIMIT 1'
      )
      .get(docType, prefix);
    if (matched) return matched;
  }

  const row = db
    .prepare('SELECT * FROM document_series WHERE doc_type = ? AND active = 1 ORDER BY series ASC LIMIT 1')
    .get(docType);
  if (!row) {
    throw new BillingError(`No hay ninguna serie activa configurada para tipo de documento ${docType}.`);
  }
  return row;
}

function insertAndSendCpeDocument(params: {
  db: Database.Database;
  io?: Server;
  saleId: string;
  docType: FiscalDocType;
  customer?: Partial<CustomerFiscalData>;
  items?: StandardCpeItemInput[];
  discountAmount?: number;
  preferredSeries?: string;
  parentDocumentId?: string | null;
  relatedDocument?: StandardCpePayload['relatedDocument'];
  allowActiveSaleOverride?: boolean;
  dueDate?: string;
  observation?: string;
  purchaseOrderRef?: string;
  installments?: BillingInstallmentInput[];
  detraction?: BillingDetractionInput;
  retention?: BillingRetentionInput;
  prepayments?: BillingPrepaymentInput[];
  actor?: AuthUserPayload;
  ip?: string;
  auditEventType?: 'CPE_EMITTED' | 'CPE_CONVERTED_FROM_TICKET' | 'CPE_REISSUED' | 'CPE_VOIDED_NC';
  issueDateOverride?: string;
}): Promise<MappedElectronicDoc> {
  return (async () => {
    const {
      db,
      io,
      saleId,
      docType,
      preferredSeries,
      parentDocumentId = null,
      relatedDocument,
      allowActiveSaleOverride = false,
      dueDate,
      observation,
      purchaseOrderRef,
      installments,
      detraction,
      retention,
      prepayments,
      actor,
      ip,
      auditEventType = 'CPE_EMITTED',
      issueDateOverride
    } = params;

    const cfg = getFiscalConfigRow(db);
    const billingMode = (cfg.billing_mode || 'INTERNAL_ONLY') as BillingMode;
    const taxRegime = (cfg.tax_regime || 'GENERAL') as TaxRegime;

    if ((docType === '01' || docType === '08') && taxRegime === 'NRUS') {
      throw new BillingError(
        'El régimen Nuevo RUS (NRUS) no permite emitir Facturas (01) ni Notas de Débito (08); solo Boletas de Venta (03), Notas de Crédito (07) o Notas de Venta (00).',
        400
      );
    }

    if (docType !== '00' && Boolean(cfg.needs_correlative_resync)) {
      throw new BillingError(
        'Cuarentena Fiscal activa tras restauración: el técnico MASTER_TECH debe confirmar los correlativos antes de emitir comprobantes SUNAT.',
        409,
        'FISCAL_RESYNC_REQUIRED'
      );
    }

    if (docType !== '00' && docType !== '07' && docType !== '08' && billingMode === 'INTERNAL_ONLY') {
      throw new BillingError(
        'El sistema está configurado en Modo Solo Interno (INTERNAL_ONLY). Cambia a HYBRID o STRICT_FISCAL para emitir Boletas o Facturas.',
        400
      );
    }

    if (docType === '00' && billingMode === 'STRICT_FISCAL') {
      throw new BillingError(
        'El modo fiscal estricto (STRICT_FISCAL) prohíbe emitir Notas de Venta internas. Selecciona Boleta o Factura.',
        400
      );
    }

    if (docType === '00' && cfg.environment === 'PRODUCTION' && billingMode !== 'INTERNAL_ONLY') {
      let allowedInternalRoles: string[] = ['admin', 'master_tech'];
      if (cfg.allow_internal_ticket_roles) {
        try {
          const parsed = JSON.parse(String(cfg.allow_internal_ticket_roles));
          if (Array.isArray(parsed)) {
            allowedInternalRoles = parsed.map((r: unknown) => String(r).trim().toLowerCase());
          }
        } catch {
          allowedInternalRoles = ['admin', 'master_tech'];
        }
      }
      if (!actor?.role || !allowedInternalRoles.includes(actor.role)) {
        throw new BillingError(
          'Tu rol no está autorizado para emitir Notas de Venta internas (00) en producción. Emite Boleta (03) o solicita autorización.',
          403
        );
      }
    }

    const { items: rawItems, discountAmount } = resolveItemsFromSaleOrInput(
      db,
      saleId,
      params.items,
      params.discountAmount
    );
    const totals = calculateCpeTotals(
      rawItems,
      Number(cfg.igv_rate ?? 0.18),
      docType === '07' || docType === '08' ? 0 : discountAmount
    );
    const customer = normalizeCustomer(docType, params.customer, totals.totalAmount);
    const { issueDate, issueTime } = getLimaIsoDateAndTime(issueDateOverride);

    let docId = '';
    let seriesCode = '';
    let correlative = 0;
    let fullNumber = '';
    let initialStatus: ElectronicDocStatus = 'LOCAL_ONLY';
    let effectiveProvider: BillingProviderCode = 'NULL';

    const tx = db.transaction(() => {
      if (!allowActiveSaleOverride && docType !== '07' && docType !== '08') {
        const activeExisting = db
          .prepare(
            "SELECT id, full_number, status FROM electronic_documents WHERE sale_id = ? AND doc_type NOT IN ('07', '08') AND status NOT IN ('REJECTED', 'VOIDED_NC', 'CONVERTED') LIMIT 1"
          )
          .get(saleId) as { id: string; full_number: string; status: string } | undefined;
        if (activeExisting) {
          throw new BillingError(
            `La venta ${saleId} ya cuenta con el comprobante activo ${activeExisting.full_number} (${activeExisting.status}).`,
            409,
            'SALE_ALREADY_BILLED'
          );
        }
      }

      const seriesRow = selectActiveSeries(
        db,
        docType,
        preferredSeries,
        relatedDocument?.docType
      );
      seriesCode = String(seriesRow.series).toUpperCase();
      correlative = Number(seriesRow.current_correlative || 0) + 1;
      fullNumber = `${seriesCode}-${String(correlative).padStart(6, '0')}`;

      db.prepare('UPDATE document_series SET current_correlative = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(
        correlative,
        seriesRow.id
      );

      effectiveProvider =
        docType === '00' ? 'NULL' : ((cfg.provider_code || 'NULL') as BillingProviderCode);
      initialStatus = effectiveProvider === 'NULL' ? 'LOCAL_ONLY' : 'PENDING_SEND';
      docId = `edoc-${docType}-${seriesCode.toLowerCase()}-${correlative}-${Date.now().toString().slice(-5)}`;

      const qrCustIsGenericBoleta =
        (docType === '03' ||
          ((docType === '07' || docType === '08') && relatedDocument?.docType === '03')) &&
        (!customer.docNumber || customer.docType === '0' || customer.docNumber === '00000000');
      const qrCustomerDocType = qrCustIsGenericBoleta ? '1' : customer.docType;
      const qrCustomerDocNumber = qrCustIsGenericBoleta ? '99999999' : customer.docNumber;

      const initialQr = buildSunatQrString({
        ruc: cfg.ruc || '00000000000',
        docType,
        series: seriesCode,
        correlative,
        igvAmount: totals.igvAmount,
        totalAmount: totals.totalAmount,
        issueDate,
        customerDocType: qrCustomerDocType,
        customerDocNumber: qrCustomerDocNumber,
        hashCode: ''
      });

      db.prepare(`
        INSERT INTO electronic_documents
        (id, sale_id, parent_document_id, doc_type, series, correlative, full_number, issue_date,
         customer_doc_type, customer_doc_number, customer_name, customer_address,
         taxable_amount, igv_amount, total_amount, igv_rate, status, provider_code, qr_string,
         created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
      `).run(
        docId,
        saleId,
        parentDocumentId,
        docType,
        seriesCode,
        correlative,
        fullNumber,
        issueDate,
        customer.docType,
        customer.docNumber,
        customer.name,
        customer.address || '',
        totals.taxableAmount,
        totals.igvAmount,
        totals.totalAmount,
        totals.igvRate,
        initialStatus,
        effectiveProvider,
        initialQr
      );
    });
    tx();

    // Persistir marca alta externa inmediatamente tras el commit SQLite
    updateFiscalHighwater(seriesCode, correlative);

    if (customer.docType === '1' || customer.docType === '6') {
      try {
        upsertFiscalDirectoryEntry(db, {
          docType: customer.docType,
          docNumber: customer.docNumber,
          name: customer.name,
          address: customer.address,
          source: 'MANUAL',
          verified: false
        });
      } catch {
        // nunca bloquear emisión por caché local de directorio
      }
    }

    const payload: StandardCpePayload = {
      documentId: docId,
      saleId,
      docType,
      series: seriesCode,
      correlative,
      fullNumber,
      issueDate,
      issueTime,
      currency: 'PEN',
      taxRegime,
      ...(dueDate ? { dueDate } : {}),
      ...(observation ? { observation } : {}),
      ...(purchaseOrderRef ? { purchaseOrderRef } : {}),
      ...(installments?.length ? { installments } : {}),
      ...(detraction ? { detraction } : {}),
      ...(retention ? { retention } : {}),
      ...(prepayments?.length ? { prepayments } : {}),
      emitter: {
        ruc: cfg.ruc || '',
        razonSocial: cfg.razon_social || '',
        nombreComercial: cfg.nombre_comercial || '',
        direccionFiscal: cfg.direccion_fiscal || '',
        ubigeo: cfg.ubigeo || ''
      },
      customer,
      totals,
      relatedDocument
    };

    const adapter = getProviderInstance(effectiveProvider);
    const ctx = effectiveProvider === 'NULL' ? { apiUrl: '', apiToken: '', environment: 'SANDBOX' as const } : buildProviderContext(cfg);
    const emitResult = await adapter.emitDocument(payload, ctx);
    const { nextRetryAt, debugPayloadJson } = handleEmitPostEffects({
      db,
      io,
      documentId: docId,
      series: seriesCode,
      correlative,
      fullNumber,
      emitResult,
      retryCountForBackoff: 0
    });

    db.prepare(`
      UPDATE electronic_documents
      SET status = ?,
          hash_code = COALESCE(NULLIF(?, ''), hash_code),
          qr_string = COALESCE(NULLIF(?, ''), qr_string),
          sunat_response_code = ?,
          sunat_description = ?,
          pdf_url = ?,
          xml_url = ?,
          cdr_url = ?,
          last_error = ?,
          next_retry_at = ?,
          debug_payload_json = COALESCE(NULLIF(?, ''), debug_payload_json),
          updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(
      emitResult.status,
      emitResult.hashCode || '',
      emitResult.qrString || '',
      emitResult.sunatResponseCode || '',
      emitResult.sunatDescription || '',
      emitResult.pdfUrl || '',
      emitResult.xmlUrl || '',
      emitResult.cdrUrl || '',
      emitResult.errorMessage || '',
      nextRetryAt,
      debugPayloadJson,
      docId
    );

    recordAuditEvent(db, {
      eventType: auditEventType,
      actorId: actor?.id,
      actorName: actor?.name,
      actorRole: actor?.role,
      ip,
      targetId: docId,
      outcome: emitResult.status === 'REJECTED' ? 'DENIED' : 'OK',
      metadata: {
        saleId,
        docType,
        fullNumber,
        status: emitResult.status,
        errorKind: emitResult.errorKind || null,
        totalAmount: totals.totalAmount,
        igvRate: totals.igvRate
      }
    });

    const row = db.prepare('SELECT * FROM electronic_documents WHERE id = ?').get(docId);
    const mapped = mapElectronicDocRow(row);
    io?.emit('billing:document-updated', mapped);
    return mapped;
  })();
}

export async function emitDocumentForSale(params: {
  db: Database.Database;
  io?: Server;
  saleId: string;
  docType: FiscalDocType;
  customer?: Partial<CustomerFiscalData>;
  items?: StandardCpeItemInput[];
  discountAmount?: number;
  preferredSeries?: string;
  dueDate?: string;
  observation?: string;
  purchaseOrderRef?: string;
  installments?: BillingInstallmentInput[];
  detraction?: BillingDetractionInput;
  retention?: BillingRetentionInput;
  prepayments?: BillingPrepaymentInput[];
  actor?: AuthUserPayload;
  ip?: string;
}): Promise<MappedElectronicDoc> {
  return insertAndSendCpeDocument(params);
}

/**
 * Emite una Nota de Crédito parcial por ítem (código 07) o corrección de descripción (03) sin anular todo el comprobante.
 */
export async function issuePartialCreditNoteWithApproval(params: {
  db: Database.Database;
  io?: Server;
  documentId: string;
  approverPin: string;
  approverUserId?: string;
  reasonCode: '03' | '07';
  reasonDescription: string;
  items: StandardCpeItemInput[];
  sessionActor?: AuthUserPayload;
  ip?: string;
}): Promise<MappedElectronicDoc> {
  const { db, io, documentId, approverPin, approverUserId, reasonCode, reasonDescription, items, sessionActor, ip } = params;
  const approver = authenticateFiscalApproverPin(db, approverPin, approverUserId);
  const orig = db.prepare('SELECT * FROM electronic_documents WHERE id = ?').get(documentId) as any;
  if (!orig) throw new BillingError('Comprobante origen no encontrado.', 404);
  if (orig.doc_type !== '01' && orig.doc_type !== '03') {
    throw new BillingError('Solo se puede emitir Nota de Crédito parcial sobre Boletas o Facturas.', 400);
  }
  if (orig.status === 'VOIDED_NC' || orig.status === 'VOID_PENDING' || orig.status === 'REJECTED') {
    throw new BillingError(`El comprobante ${orig.full_number} en estado ${orig.status} no admite Nota de Crédito.`, 409);
  }
  if (!Array.isArray(items) || items.length === 0) {
    throw new BillingError('Debes indicar al menos un ítem para la Nota de Crédito parcial.', 400);
  }
  const approverActor: AuthUserPayload = {
    id: approver.id,
    name: approver.name,
    role: approver.role,
    jti: sessionActor?.jti || 'pin-approval',
    exp: sessionActor?.exp || Math.floor(Date.now() / 1000) + 300
  };
  return insertAndSendCpeDocument({
    db,
    io,
    saleId: orig.sale_id,
    docType: '07',
    customer: {
      docType: orig.customer_doc_type,
      docNumber: orig.customer_doc_number,
      name: orig.customer_name,
      address: orig.customer_address
    },
    items,
    parentDocumentId: orig.id,
    relatedDocument: {
      docType: orig.doc_type,
      fullNumber: orig.full_number,
      reasonCode,
      reasonDescription: reasonDescription || 'Devolución parcial por ítem'
    },
    allowActiveSaleOverride: true,
    actor: approverActor,
    ip,
    auditEventType: 'CPE_VOIDED_NC'
  });
}

/**
 * Emite una Nota de Débito Electrónica (08) vinculada a una Boleta o Factura previa.
 */
export async function issueDebitNoteWithApproval(params: {
  db: Database.Database;
  io?: Server;
  documentId: string;
  approverPin: string;
  approverUserId?: string;
  reasonCode: string;
  reasonDescription: string;
  items: StandardCpeItemInput[];
  sessionActor?: AuthUserPayload;
  ip?: string;
}): Promise<MappedElectronicDoc> {
  const { db, io, documentId, approverPin, approverUserId, reasonCode, reasonDescription, items, sessionActor, ip } = params;
  const approver = authenticateFiscalApproverPin(db, approverPin, approverUserId);
  const orig = db.prepare('SELECT * FROM electronic_documents WHERE id = ?').get(documentId) as any;
  if (!orig) throw new BillingError('Comprobante origen no encontrado.', 404);
  if (orig.doc_type !== '01' && orig.doc_type !== '03') {
    throw new BillingError('La Nota de Débito (08) solo aplica sobre Boletas o Facturas.', 400);
  }
  if (!Array.isArray(items) || items.length === 0) {
    throw new BillingError('Debes indicar los conceptos e importes de aumento para la Nota de Débito.', 400);
  }
  const approverActor: AuthUserPayload = {
    id: approver.id,
    name: approver.name,
    role: approver.role,
    jti: sessionActor?.jti || 'pin-approval',
    exp: sessionActor?.exp || Math.floor(Date.now() / 1000) + 300
  };
  return insertAndSendCpeDocument({
    db,
    io,
    saleId: orig.sale_id,
    docType: '08',
    customer: {
      docType: orig.customer_doc_type,
      docNumber: orig.customer_doc_number,
      name: orig.customer_name,
      address: orig.customer_address
    },
    items,
    parentDocumentId: orig.id,
    relatedDocument: {
      docType: orig.doc_type,
      fullNumber: orig.full_number,
      reasonCode: reasonCode || '02',
      reasonDescription: reasonDescription || 'Aumento en el valor'
    },
    allowActiveSaleOverride: true,
    actor: approverActor,
    ip,
    auditEventType: 'CPE_EMITTED'
  });
}

/**
 * En modo HYBRID, convierte una Nota de Venta interna (T001 / LOCAL_ONLY)
 * a Boleta (03) o Factura (01) sin duplicar la venta ni volver a descontar Kárdex.
 */
export async function convertTicketToFiscalCpe(params: {
  db: Database.Database;
  io?: Server;
  ticketDocumentId: string;
  targetDocType: '01' | '03';
  customer?: Partial<CustomerFiscalData>;
  preferredSeries?: string;
  actor?: AuthUserPayload;
  ip?: string;
}): Promise<MappedElectronicDoc> {
  const { db, io, ticketDocumentId, targetDocType, customer, preferredSeries, actor, ip } = params;
  const ticket = db.prepare('SELECT * FROM electronic_documents WHERE id = ?').get(ticketDocumentId) as any;
  if (!ticket) {
    throw new BillingError('Nota de Venta no encontrada.', 404);
  }
  if (ticket.doc_type !== '00' || ticket.status !== 'LOCAL_ONLY') {
    throw new BillingError(
      `Solo se pueden convertir Notas de Venta internas vigentes (estado actual: ${ticket.status}).`,
      409,
      'INVALID_TICKET_STATUS'
    );
  }

  const cfg = getFiscalConfigRow(db);
  if ((cfg.billing_mode || 'INTERNAL_ONLY') === 'INTERNAL_ONLY') {
    throw new BillingError(
      'Activa modo HYBRID o STRICT_FISCAL y configura APISUNAT antes de convertir a Boleta o Factura.',
      400
    );
  }

  const emitted = await insertAndSendCpeDocument({
    db,
    io,
    saleId: ticket.sale_id,
    docType: targetDocType,
    customer,
    preferredSeries,
    parentDocumentId: ticket.id,
    allowActiveSaleOverride: true,
    actor,
    ip,
    auditEventType: 'CPE_CONVERTED_FROM_TICKET'
  });

  db.prepare("UPDATE electronic_documents SET status = 'CONVERTED', updated_at = CURRENT_TIMESTAMP WHERE id = ?").run(
    ticket.id
  );
  const updatedTicket = mapElectronicDocRow(
    db.prepare('SELECT * FROM electronic_documents WHERE id = ?').get(ticket.id)
  );
  io?.emit('billing:document-updated', updatedTicket);
  return emitted;
}

/**
 * Reemite un comprobante REJECTED con datos corregidos sobre la misma sale_id,
 * sin tocar Kárdex ni duplicar orden en Caja Z.
 */
export async function reissueRejectedCpe(params: {
  db: Database.Database;
  io?: Server;
  rejectedDocumentId: string;
  targetDocType?: '01' | '03';
  customer?: Partial<CustomerFiscalData>;
  preferredSeries?: string;
  actor?: AuthUserPayload;
  ip?: string;
}): Promise<MappedElectronicDoc> {
  const { db, io, rejectedDocumentId, targetDocType, customer, preferredSeries, actor, ip } = params;
  const oldDoc = db.prepare('SELECT * FROM electronic_documents WHERE id = ?').get(rejectedDocumentId) as any;
  if (!oldDoc) {
    throw new BillingError('Comprobante rechazado no encontrado.', 404);
  }
  if (oldDoc.status !== 'REJECTED') {
    throw new BillingError('Solo se pueden reemitir directamente comprobantes en estado REJECTED.', 409);
  }

  const nextDocType = (targetDocType || oldDoc.doc_type) as '01' | '03';
  if (nextDocType !== '01' && nextDocType !== '03') {
    throw new BillingError('Solo Boletas (03) o Facturas (01) admiten reemisión directa.');
  }

  return insertAndSendCpeDocument({
    db,
    io,
    saleId: oldDoc.sale_id,
    docType: nextDocType,
    customer: customer || {
      docType: oldDoc.customer_doc_type,
      docNumber: oldDoc.customer_doc_number,
      name: oldDoc.customer_name,
      address: oldDoc.customer_address
    },
    preferredSeries,
    parentDocumentId: oldDoc.id,
    allowActiveSaleOverride: false,
    actor,
    ip,
    auditEventType: 'CPE_REISSUED'
  });
}

function authenticateFiscalApproverPin(
  db: Database.Database,
  pin: string,
  approverUserId?: string
): { id: string; name: string; role: StaffRole } {
  const cleanPin = String(pin || '').trim();
  if (!cleanPin) {
    throw new BillingError('Se requiere PIN de autorización de Administrador o Master Tech.', 403);
  }
  const candidates = approverUserId
    ? (db
        .prepare("SELECT id, name, role, pin_hash FROM staff_users WHERE id = ? AND is_active = 1 AND role IN ('admin', 'master_tech')")
        .all(approverUserId) as Array<{ id: string; name: string; role: StaffRole; pin_hash: string }>)
    : (db
        .prepare("SELECT id, name, role, pin_hash FROM staff_users WHERE is_active = 1 AND role IN ('admin', 'master_tech')")
        .all() as Array<{ id: string; name: string; role: StaffRole; pin_hash: string }>);

  const matched = candidates.find(u => verifyPin(cleanPin, u.pin_hash));
  if (!matched) {
    throw new BillingError(
      'PIN de autorización inválido o pertenece a un rol sin permiso (requiere Admin o Master Tech).',
      403
    );
  }
  return { id: matched.id, name: matched.name, role: matched.role };
}

/**
 * Anulación con PIN obligatorio de Admin/Master Tech.
 * Para comprobantes fiscales (01/03) emite Nota de Crédito (07).
 * Si `reissue` está presente (`voidMode === 'reissue_only'`), emite de inmediato el nuevo comprobante corregido.
 */
export async function voidDocumentWithApproval(params: {
  db: Database.Database;
  io?: Server;
  documentId: string;
  approverPin: string;
  approverUserId?: string;
  reasonCode: string;
  reasonDescription: string;
  voidMode: 'reissue_only' | 'refund_with_restock' | 'refund_as_waste';
  voidChannel?: 'credit_note' | 'direct_void';
  reissueTarget?: {
    docType: '01' | '03';
    customer?: Partial<CustomerFiscalData>;
    preferredSeries?: string;
  };
  sessionActor?: AuthUserPayload;
  ip?: string;
}): Promise<{
  voidedDocument: MappedElectronicDoc;
  creditNote: MappedElectronicDoc | null;
  reissuedDocument: MappedElectronicDoc | null;
  approver: { id: string; name: string; role: StaffRole };
}> {
  const {
    db,
    io,
    documentId,
    approverPin,
    approverUserId,
    reasonCode,
    reasonDescription,
    voidMode,
    voidChannel = 'credit_note',
    reissueTarget,
    sessionActor,
    ip
  } = params;

  let approver: { id: string; name: string; role: StaffRole };
  try {
    approver = authenticateFiscalApproverPin(db, approverPin, approverUserId);
  } catch (authErr) {
    recordAuditEvent(db, {
      eventType: 'ROLE_DENIED',
      actorId: sessionActor?.id,
      actorName: sessionActor?.name,
      actorRole: sessionActor?.role,
      ip,
      targetId: documentId,
      outcome: 'DENIED',
      metadata: { action: 'void_document_pin_failed' }
    });
    throw authErr;
  }

  const orig = db.prepare('SELECT * FROM electronic_documents WHERE id = ?').get(documentId) as any;
  if (!orig) {
    throw new BillingError('Comprobante a anular no encontrado.', 404);
  }
  if (
    orig.status === 'VOIDED_NC' ||
    orig.status === 'VOID_PENDING' ||
    orig.status === 'CONVERTED' ||
    orig.status === 'REJECTED'
  ) {
    throw new BillingError(`El comprobante ${orig.full_number} en estado ${orig.status} no admite anulación.`, 409);
  }
  if (orig.doc_type === '07') {
    throw new BillingError('No se puede emitir Nota de Crédito sobre otra Nota de Crédito.', 400);
  }

  const approverActor: AuthUserPayload = {
    id: approver.id,
    name: approver.name,
    role: approver.role,
    jti: sessionActor?.jti || 'pin-approval',
    exp: sessionActor?.exp || Math.floor(Date.now() / 1000) + 300
  };

  let creditNote: MappedElectronicDoc | null = null;
  let extraVoidDesc = '';
  let extraVoidCdr = '';
  let extraVoidXml = '';
  let extraVoidPdf = '';
  let nextOrigStatus: ElectronicDocStatus = 'VOIDED_NC';
  let voidRefId = '';

  if (orig.doc_type === '01' || orig.doc_type === '03') {
    if (voidChannel === 'direct_void') {
      const todayIso = getLimaIsoDateAndTime().issueDate;
      const issueMs = Date.parse(`${orig.issue_date}T00:00:00Z`);
      const todayMs = Date.parse(`${todayIso}T00:00:00Z`);
      const daysElapsed = Number.isFinite(issueMs) && Number.isFinite(todayMs)
        ? Math.floor((todayMs - issueMs) / 86_400_000)
        : 99;
      const maxDays = orig.doc_type === '01' ? 3 : 5;
      if (daysElapsed > maxDays) {
        throw new BillingError(
          `El plazo legal de anulación directa (${maxDays} días) venció para ${orig.full_number}. Debes anular mediante Nota de Crédito (07).`,
          400
        );
      }
      const cfg = getFiscalConfigRow(db);
      const effectiveProvider = (cfg.provider_code || 'NULL') as BillingProviderCode;
      const adapter = getProviderInstance(effectiveProvider);
      const ctx =
        effectiveProvider === 'NULL'
          ? { apiUrl: '', apiToken: '', environment: 'SANDBOX' as const }
          : buildProviderContext(cfg);
      if (adapter.voidDocument) {
        const voidRes = await adapter.voidDocument(
          {
            docType: orig.doc_type,
            series: orig.series,
            correlative: Number(orig.correlative),
            reason: reasonDescription || 'ANULACIÓN DE OPERACIÓN'
          },
          ctx
        );
        if (voidRes.errorKind === 'AUTH_ERROR') {
          io?.emit('billing:auth-error', {
            documentId: orig.id,
            fullNumber: orig.full_number,
            errorMessage: voidRes.errorMessage || 'Credenciales APISUNAT inválidas (HTTP 401/403).'
          });
          throw new BillingError(voidRes.errorMessage || 'Token o credenciales APISUNAT inválidas.', 401);
        }
        if (voidRes.status === 'REJECTED') {
          throw new BillingError(voidRes.errorMessage || 'APISUNAT rechazó la anulación directa.', 400);
        }
        if (voidRes.status === 'PENDING_SEND') {
          throw new BillingError(
            voidRes.errorMessage ||
              'No se pudo registrar la baja directa en APISUNAT (error de red/timeout). El comprobante sigue vigente.',
            503
          );
        }
        if (voidRes.status === 'SENT_PSE') {
          // NOTA APISUNAT v3: La documentación de `POST /api/v3/status` solo lista comprobantes
          // (`factura`, `boleta`, `nota_credito`, `nota_debito`, `guia_remision_remitente`) y NO documenta
          // consulta de `resumen_diario` ni `comunicacion_baja`; por ello no se asume polling automático
          // sobre el resumen diario y el comprobante queda en `VOID_PENDING` hasta confirmación manual o verificación.
          nextOrigStatus = 'VOID_PENDING';
          const baseRef = orig.doc_type === '01' ? 'direct_void:voided' : 'direct_void:daily_summary';
          voidRefId = voidRes.voidTicket ? `${baseRef}:${voidRes.voidTicket}` : baseRef;
        } else {
          nextOrigStatus = 'VOIDED_NC';
        }
        extraVoidDesc = voidRes.sunatDescription || 'Anulación directa registrada.';
        extraVoidCdr = voidRes.cdrUrl || '';
        extraVoidXml = voidRes.xmlUrl || '';
        extraVoidPdf = voidRes.pdfUrl || '';
      }
    } else {
      creditNote = await insertAndSendCpeDocument({
        db,
        io,
        saleId: orig.sale_id,
        docType: '07',
        customer: {
          docType: orig.customer_doc_type,
          docNumber: orig.customer_doc_number,
          name: orig.customer_name,
          address: orig.customer_address
        },
        parentDocumentId: orig.id,
        relatedDocument: {
          docType: orig.doc_type,
          fullNumber: orig.full_number,
          reasonCode: reasonCode || '01',
          reasonDescription: reasonDescription || 'Anulación de la operación'
        },
        allowActiveSaleOverride: true,
        actor: approverActor,
        ip,
        auditEventType: 'CPE_VOIDED_NC'
      });

      if (creditNote.status === 'REJECTED') {
        throw new BillingError(
          creditNote.lastError ||
            creditNote.sunatDescription ||
            `SUNAT rechazó la Nota de Crédito ${creditNote.fullNumber}; el comprobante ${orig.full_number} no fue anulado.`,
          400
        );
      }
      if (creditNote.status === 'PENDING_SEND' || creditNote.status === 'SENT_PSE') {
        nextOrigStatus = 'VOID_PENDING';
        voidRefId = creditNote.id;
      } else {
        nextOrigStatus = 'VOIDED_NC';
        voidRefId = creditNote.id;
      }
    }
  }

  db.prepare(
    `UPDATE electronic_documents
     SET status = ?,
         void_reference_id = ?,
         sunat_description = COALESCE(NULLIF(?, ''), sunat_description),
         cdr_url = COALESCE(NULLIF(?, ''), cdr_url),
         xml_url = COALESCE(NULLIF(?, ''), xml_url),
         pdf_url = COALESCE(NULLIF(?, ''), pdf_url),
         updated_at = CURRENT_TIMESTAMP
     WHERE id = ?`
  ).run(nextOrigStatus, voidRefId, extraVoidDesc, extraVoidCdr, extraVoidXml, extraVoidPdf, orig.id);
  const voidedDocument = mapElectronicDocRow(
    db.prepare('SELECT * FROM electronic_documents WHERE id = ?').get(orig.id)
  );
  io?.emit('billing:document-updated', voidedDocument);

  recordAuditEvent(db, {
    eventType: 'CPE_VOIDED_NC',
    actorId: approver.id,
    actorName: approver.name,
    actorRole: approver.role,
    ip,
    targetId: orig.id,
    outcome: 'OK',
    metadata: {
      fullNumber: orig.full_number,
      resultingStatus: nextOrigStatus,
      voidReferenceId: voidRefId || null,
      voidMode,
      voidChannel,
      reasonCode,
      reasonDescription,
      creditNoteNumber: creditNote?.fullNumber || null
    }
  });

  // Si es cambio de comprobante / error de datos ('reissue_only'), emitir automáticamente el reemplazo
  // solo si la anulación quedó confirmada (VOIDED_NC) para evitar duplicidad mientras está VOID_PENDING.
  let reissuedDocument: MappedElectronicDoc | null = null;
  if (voidMode === 'reissue_only' && reissueTarget && nextOrigStatus === 'VOIDED_NC') {
    reissuedDocument = await insertAndSendCpeDocument({
      db,
      io,
      saleId: orig.sale_id,
      docType: reissueTarget.docType,
      customer: reissueTarget.customer,
      preferredSeries: reissueTarget.preferredSeries,
      parentDocumentId: orig.id,
      allowActiveSaleOverride: false,
      actor: approverActor,
      ip,
      auditEventType: 'CPE_REISSUED'
    });
  }

  return {
    voidedDocument,
    creditNote,
    reissuedDocument,
    approver
  };
}

function syncParentVoidPendingStatus(
  db: Database.Database,
  io: Server | undefined,
  childDoc: { id: string; doc_type: string; parent_document_id?: string | null },
  finalStatus: ElectronicDocStatus
): void {
  if (childDoc.doc_type !== '07' || !childDoc.parent_document_id) return;
  const parent = db
    .prepare("SELECT id, status, void_reference_id FROM electronic_documents WHERE id = ? AND status = 'VOID_PENDING'")
    .get(childDoc.parent_document_id) as { id: string; status: string; void_reference_id?: string } | undefined;
  if (!parent) return;
  if (parent.void_reference_id && parent.void_reference_id !== childDoc.id) return;

  if (finalStatus === 'ACCEPTED' || finalStatus === 'OBSERVED') {
    db.prepare(
      "UPDATE electronic_documents SET status = 'VOIDED_NC', updated_at = CURRENT_TIMESTAMP WHERE id = ? AND status = 'VOID_PENDING'"
    ).run(parent.id);
  } else if (finalStatus === 'REJECTED') {
    db.prepare(
      "UPDATE electronic_documents SET status = 'ACCEPTED', void_reference_id = '', updated_at = CURRENT_TIMESTAMP WHERE id = ? AND status = 'VOID_PENDING'"
    ).run(parent.id);
  } else {
    return;
  }

  const updatedParent = mapElectronicDocRow(
    db.prepare('SELECT * FROM electronic_documents WHERE id = ?').get(parent.id)
  );
  io?.emit('billing:document-updated', updatedParent);
}

export async function retryOrSyncDocument(params: {
  db: Database.Database;
  io?: Server;
  documentId: string;
  forceResend?: boolean;
}): Promise<MappedElectronicDoc> {
  const { db, io, documentId, forceResend = true } = params;
  const doc = db.prepare('SELECT * FROM electronic_documents WHERE id = ?').get(documentId) as any;
  if (!doc) {
    throw new BillingError('Comprobante no encontrado.', 404);
  }
  if (doc.doc_type === '00' || doc.provider_code === 'NULL') {
    return mapElectronicDocRow(doc);
  }

  const cfg = getFiscalConfigRow(db);
  const adapter = getProviderInstance((cfg.provider_code || 'NULL') as BillingProviderCode);
  const ctx = buildProviderContext(cfg);

  // 1. Chequeo idempotente previo en APISUNAT para evitar duplicidad si sí llegó antes de cortarse internet
  const statusRes = await adapter.checkStatus(doc.doc_type, doc.series, Number(doc.correlative), ctx);
  if (statusRes.found && statusRes.status) {
    const syncIsBoletaLike =
      doc.doc_type === '03' ||
      ((doc.doc_type === '07' || doc.doc_type === '08') && String(doc.series || '').startsWith('B'));
    const syncIsGeneric =
      syncIsBoletaLike &&
      (!doc.customer_doc_number || doc.customer_doc_type === '0' || doc.customer_doc_number === '00000000');
    const updatedQr =
      doc.qr_string ||
      buildSunatQrString({
        ruc: cfg.ruc || '00000000000',
        docType: doc.doc_type,
        series: doc.series,
        correlative: Number(doc.correlative),
        igvAmount: Number(doc.igv_amount),
        totalAmount: Number(doc.total_amount),
        issueDate: doc.issue_date,
        customerDocType: syncIsGeneric ? '1' : doc.customer_doc_type,
        customerDocNumber: syncIsGeneric ? '99999999' : doc.customer_doc_number,
        hashCode: statusRes.hashCode
      });

    let nextRetryCount = Number(doc.retry_count || 0);
    let nextRetryAt: string | null = null;
    let lastError = '';

    if (statusRes.status === 'SENT_PSE') {
      nextRetryCount += 1;
      if (nextRetryCount < STATUS_CHECK_BACKOFF_MINUTES.length) {
        const delayMin = STATUS_CHECK_BACKOFF_MINUTES[nextRetryCount];
        nextRetryAt = new Date(Date.now() + delayMin * 60_000).toISOString();
      } else {
        nextRetryAt = null;
        lastError =
          'Tope de consultas /api/v3/status alcanzado: el comprobante sigue PENDIENTE en SUNAT. Requiere revisión manual.';
        io?.emit('billing:status-check-exhausted', {
          documentId: doc.id,
          fullNumber: doc.full_number,
          retryCount: nextRetryCount
        });
      }
    } else if (statusRes.status === 'REJECTED') {
      lastError = statusRes.sunatDescription || 'Comprobante rechazado por SUNAT.';
    }

    db.prepare(`
      UPDATE electronic_documents
      SET status = ?,
          hash_code = COALESCE(NULLIF(?, ''), hash_code),
          qr_string = ?,
          sunat_response_code = ?,
          sunat_description = ?,
          pdf_url = COALESCE(NULLIF(?, ''), pdf_url),
          xml_url = COALESCE(NULLIF(?, ''), xml_url),
          cdr_url = COALESCE(NULLIF(?, ''), cdr_url),
          retry_count = ?,
          last_error = ?,
          next_retry_at = ?,
          updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(
      statusRes.status,
      statusRes.hashCode || '',
      updatedQr,
      statusRes.sunatResponseCode || '0',
      statusRes.sunatDescription || 'Sincronizado con SUNAT',
      statusRes.pdfUrl || '',
      statusRes.xmlUrl || '',
      statusRes.cdrUrl || '',
      nextRetryCount,
      lastError,
      nextRetryAt,
      doc.id
    );
    syncParentVoidPendingStatus(db, io, doc, statusRes.status);
    const updated = mapElectronicDocRow(db.prepare('SELECT * FROM electronic_documents WHERE id = ?').get(doc.id));
    io?.emit('billing:document-updated', updated);
    return updated;
  }

  // Reconciliación de SENT_PSE cuando /api/v3/status responde 400 ("no se encuentra registrado") o fallo transitorio:
  // nunca reemitir automáticamente; aplicar backoff progresivo y detenerse al alcanzar el tope.
  if (!forceResend && doc.status === 'SENT_PSE') {
    const nextRetryCount = Number(doc.retry_count || 0) + 1;
    let nextRetryAt: string | null = null;
    let lastError = statusRes.errorMessage || 'No se pudo confirmar estado en /api/v3/status.';
    if (nextRetryCount < STATUS_CHECK_BACKOFF_MINUTES.length) {
      const delayMin = STATUS_CHECK_BACKOFF_MINUTES[nextRetryCount];
      nextRetryAt = new Date(Date.now() + delayMin * 60_000).toISOString();
    } else {
      lastError = `Tope de consultas /api/v3/status alcanzado (${lastError}). Requiere revisión manual.`;
      io?.emit('billing:status-check-exhausted', {
        documentId: doc.id,
        fullNumber: doc.full_number,
        retryCount: nextRetryCount,
        notRegistered: Boolean(statusRes.notRegistered)
      });
    }
    db.prepare(`
      UPDATE electronic_documents
      SET retry_count = ?,
          next_retry_at = ?,
          last_error = ?,
          updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(nextRetryCount, nextRetryAt, lastError, doc.id);
    const updated = mapElectronicDocRow(db.prepare('SELECT * FROM electronic_documents WHERE id = ?').get(doc.id));
    io?.emit('billing:document-updated', updated);
    return updated;
  }

  const canRetryRejectedNote = (doc.doc_type === '07' || doc.doc_type === '08') && doc.status === 'REJECTED';
  if (!forceResend || (doc.status !== 'PENDING_SEND' && !canRetryRejectedNote)) {
    return mapElectronicDocRow(doc);
  }

  // 2. Reenviar usando los ítems reales almacenados en la venta
  const { items: rawItems, discountAmount } = resolveItemsFromSaleOrInput(db, doc.sale_id);
  const totals = calculateCpeTotals(
    rawItems,
    Number(doc.igv_rate ?? cfg.igv_rate ?? 0.18),
    doc.doc_type === '07' ? 0 : discountAmount
  );
  const { issueTime } = getLimaIsoDateAndTime();

  let relatedDoc: StandardCpePayload['relatedDocument'];
  if ((doc.doc_type === '07' || doc.doc_type === '08') && doc.parent_document_id) {
    const parent = db.prepare('SELECT doc_type, full_number FROM electronic_documents WHERE id = ?').get(doc.parent_document_id) as any;
    if (parent) {
      relatedDoc = {
        docType: parent.doc_type,
        fullNumber: parent.full_number,
        reasonCode: doc.doc_type === '08' ? '02' : '01',
        reasonDescription: doc.doc_type === '08' ? 'Aumento en el valor' : 'Anulación de la operación'
      };
    }
  }

  const payload: StandardCpePayload = {
    documentId: doc.id,
    saleId: doc.sale_id,
    docType: doc.doc_type,
    series: doc.series,
    correlative: Number(doc.correlative),
    fullNumber: doc.full_number,
    issueDate: doc.issue_date,
    issueTime,
    currency: 'PEN',
    taxRegime: (cfg.tax_regime || 'GENERAL') as TaxRegime,
    emitter: {
      ruc: cfg.ruc || '',
      razonSocial: cfg.razon_social || '',
      nombreComercial: cfg.nombre_comercial || '',
      direccionFiscal: cfg.direccion_fiscal || '',
      ubigeo: cfg.ubigeo || ''
    },
    customer: {
      docType: doc.customer_doc_type,
      docNumber: doc.customer_doc_number,
      name: doc.customer_name,
      address: doc.customer_address
    },
    totals,
    relatedDocument: relatedDoc
  };

  const emitRes = await adapter.emitDocument(payload, ctx);
  const nextRetryCount = Number(doc.retry_count || 0) + 1;
  const { nextRetryAt, debugPayloadJson } = handleEmitPostEffects({
    db,
    io,
    documentId: doc.id,
    series: doc.series,
    correlative: Number(doc.correlative),
    fullNumber: doc.full_number,
    emitResult: emitRes,
    retryCountForBackoff: nextRetryCount
  });

  db.prepare(`
    UPDATE electronic_documents
    SET status = ?,
        hash_code = COALESCE(NULLIF(?, ''), hash_code),
        qr_string = COALESCE(NULLIF(?, ''), qr_string),
        sunat_response_code = ?,
        sunat_description = ?,
        pdf_url = COALESCE(NULLIF(?, ''), pdf_url),
        xml_url = COALESCE(NULLIF(?, ''), xml_url),
        cdr_url = COALESCE(NULLIF(?, ''), cdr_url),
        retry_count = ?,
        next_retry_at = ?,
        last_error = ?,
        debug_payload_json = COALESCE(NULLIF(?, ''), debug_payload_json),
        updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(
    emitRes.status,
    emitRes.hashCode || '',
    emitRes.qrString || '',
    emitRes.sunatResponseCode || '',
    emitRes.sunatDescription || '',
    emitRes.pdfUrl || '',
    emitRes.xmlUrl || '',
    emitRes.cdrUrl || '',
    nextRetryCount,
    nextRetryAt,
    emitRes.errorMessage || '',
    debugPayloadJson,
    doc.id
  );

  syncParentVoidPendingStatus(db, io, doc, emitRes.status);
  const updated = mapElectronicDocRow(db.prepare('SELECT * FROM electronic_documents WHERE id = ?').get(doc.id));
  io?.emit('billing:document-updated', updated);
  return updated;
}

/**
 * Resolución manual por Admin / Master Tech para comprobantes en `VOID_PENDING`
 * originados por baja directa (`direct_void:daily_summary` o `direct_void:voided`) tras verificar el ticket.
 */
export function resolveVoidPendingDocument(params: {
  db: Database.Database;
  io?: Server;
  documentId: string;
  resolution: 'confirm_void' | 'revert_accepted';
  reason?: string;
  actor?: AuthUserPayload;
  ip?: string;
}): MappedElectronicDoc {
  const { db, io, documentId, resolution, reason, actor, ip } = params;
  const doc = db.prepare('SELECT * FROM electronic_documents WHERE id = ?').get(documentId) as any;
  if (!doc) {
    throw new BillingError('Comprobante no encontrado.', 404);
  }
  if (doc.status !== 'VOID_PENDING') {
    throw new BillingError(`El comprobante ${doc.full_number} no está en estado VOID_PENDING (estado actual: ${doc.status}).`, 409);
  }
  const voidRef = String(doc.void_reference_id || '');
  if (!voidRef.startsWith('direct_void:')) {
    throw new BillingError(
      'Este comprobante está vinculado a una Nota de Crédito electrónica; reconcilia la NC desde /api/v3/status.',
      400
    );
  }

  const cleanReason = String(reason || '').trim().slice(0, 240);
  if (resolution === 'confirm_void') {
    const desc = cleanReason || 'Baja directa confirmada manualmente tras verificación de ticket SUNAT.';
    db.prepare(
      `UPDATE electronic_documents
       SET status = 'VOIDED_NC',
           sunat_description = ?,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = ? AND status = 'VOID_PENDING'`
    ).run(desc, doc.id);
  } else {
    const desc = cleanReason || 'Baja directa revertida manualmente: comprobante continúa vigente (Aceptado).';
    db.prepare(
      `UPDATE electronic_documents
       SET status = 'ACCEPTED',
           void_reference_id = '',
           sunat_description = ?,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = ? AND status = 'VOID_PENDING'`
    ).run(desc, doc.id);
  }

  recordAuditEvent(db, {
    eventType: 'CPE_VOID_RESOLVED_MANUAL',
    actorId: actor?.id,
    actorName: actor?.name,
    actorRole: actor?.role,
    ip,
    targetId: doc.id,
    outcome: 'OK',
    metadata: {
      fullNumber: doc.full_number,
      resolution,
      prevVoidReferenceId: voidRef,
      reason: cleanReason || null
    }
  });

  const updated = mapElectronicDocRow(db.prepare('SELECT * FROM electronic_documents WHERE id = ?').get(doc.id));
  io?.emit('billing:document-updated', updated);
  return updated;
}
