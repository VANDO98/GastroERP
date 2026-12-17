import type Database from 'better-sqlite3-multiple-ciphers';
import type { Server } from 'socket.io';
import type { AuthUserPayload } from '../auth/authService.js';
import { recordAuditEvent } from '../security/auditLogger.js';
import { updateFiscalHighwater } from '../security/backupService.js';
import { decryptSecret } from '../security/vaultService.js';
import { BillingError } from './BillingOrchestrator.js';
import { normalizeSunatUnitCode } from './sunatUnits.js';
import { parseFiscalFeatureFlags } from './types.js';

export interface DispatchGuideInput {
  reasonCode: '01' | '04' | '02' | '13'; // 01 Venta, 04 Traslado entre establecimientos, 02 Compra, 13 Otros
  transportMode: '01' | '02'; // 01 Transporte público, 02 Transporte privado
  transferDate: string; // YYYY-MM-DD
  recipientDocType: '1' | '6' | '4' | '7';
  recipientDocNumber: string;
  recipientName: string;
  recipientAddress: string;
  originUbigeo: string;
  originAddress: string;
  originEstablishmentCode?: string;
  destUbigeo: string;
  destAddress: string;
  destEstablishmentCode?: string;
  grossWeight: number;
  packagesCount: number;
  observations?: string;
  driver?: {
    docType: '1' | '4';
    docNumber: string;
    firstName: string;
    lastName: string;
    licenseNumber: string;
  };
  vehiclePlate?: string;
  carrier?: {
    ruc: string;
    name: string;
    mtcNumber?: string;
  };
  items: Array<{
    code?: string;
    description: string;
    unitCode?: string;
    quantity: number;
  }>;
  preferredSeries?: string;
  relatedDocumentId?: string;
  relatedDocumentNumber?: string;
}

export interface MappedDispatchGuide {
  id: string;
  series: string;
  correlative: number;
  fullNumber: string;
  issueDate: string;
  transferDate: string;
  reasonCode: string;
  transportMode: string;
  recipientDocType: string;
  recipientDocNumber: string;
  recipientName: string;
  originUbigeo: string;
  originAddress: string;
  destUbigeo: string;
  destAddress: string;
  grossWeight: number;
  packagesCount: number;
  status: string;
  hashCode: string;
  pdfUrl: string;
  xmlUrl: string;
  cdrUrl: string;
  sunatDescription: string;
  relatedDocumentId: string;
  relatedDocumentNumber: string;
  createdAt: string;
}

function mapDispatchRow(r: any): MappedDispatchGuide {
  return {
    id: r.id,
    series: r.series,
    correlative: Number(r.correlative),
    fullNumber: r.full_number,
    issueDate: r.issue_date,
    transferDate: r.transfer_date,
    reasonCode: r.reason_code,
    transportMode: r.transport_mode,
    recipientDocType: r.recipient_doc_type,
    recipientDocNumber: r.recipient_doc_number,
    recipientName: r.recipient_name,
    originUbigeo: r.origin_ubigeo,
    originAddress: r.origin_address,
    destUbigeo: r.dest_ubigeo,
    destAddress: r.dest_address,
    grossWeight: Number(r.gross_weight || 0),
    packagesCount: Number(r.packages_count || 1),
    status: r.status,
    hashCode: r.hash_code || '',
    pdfUrl: r.pdf_url || '',
    xmlUrl: r.xml_url || '',
    cdrUrl: r.cdr_url || '',
    sunatDescription: r.sunat_description || '',
    relatedDocumentId: r.related_document_id || '',
    relatedDocumentNumber: r.related_document_number || '',
    createdAt: r.created_at
  };
}

function getLimaNow(): { date: string; time: string } {
  const lima = new Date(Date.now() - 5 * 3600 * 1000);
  const iso = lima.toISOString();
  return { date: iso.slice(0, 10), time: iso.slice(11, 19) };
}

export function buildDispatchPrefillFromDocument(db: Database.Database, documentId: string) {
  const doc = db
    .prepare('SELECT * FROM electronic_documents WHERE id = ?')
    .get(String(documentId || '').trim()) as any;
  if (!doc) {
    throw new BillingError('Comprobante electrónico no encontrado.', 404);
  }
  if (doc.doc_type !== '01' && doc.doc_type !== '03') {
    throw new BillingError('Solo puedes generar Guía de Remisión desde una Boleta (03) o Factura (01).', 400);
  }
  if (doc.status === 'VOIDED_NC' || doc.status === 'VOID_PENDING' || doc.status === 'REJECTED') {
    throw new BillingError('No se puede emitir Guía de Remisión para un comprobante anulado, en anulación o rechazado.', 400);
  }

  const fiscalCfg = db
    .prepare("SELECT ubigeo, direccion_fiscal FROM fiscal_config WHERE id = 'current'")
    .get() as { ubigeo?: string; direccion_fiscal?: string } | undefined;

  const items: Array<{ code?: string; description: string; unitCode: string; quantity: number }> = [];
  if (doc.sale_id) {
    const orderRow = db.prepare('SELECT data FROM sales_orders WHERE id = ?').get(doc.sale_id) as
      | { data: string }
      | undefined;
    if (orderRow?.data) {
      try {
        const orderObj = JSON.parse(orderRow.data);
        if (Array.isArray(orderObj?.items)) {
          orderObj.items.forEach((it: any) => {
            const qty = Math.max(0.01, Number(it?.quantity || 1));
            const desc = String(it?.name || 'Producto').trim();
            if (desc) {
              items.push({ description: desc, unitCode: 'NIU', quantity: qty });
            }
          });
        }
      } catch {
        // continuar con ítem de respaldo si el JSON no fuera legible
      }
    }
  }
  if (items.length === 0) {
    items.push({ description: `Mercadería según ${doc.full_number}`, unitCode: 'NIU', quantity: 1 });
  }

  const rawRecipDocType = String(doc.customer_doc_type || '1');
  const recipientDocType: '1' | '6' | '4' | '7' =
    rawRecipDocType === '6' || rawRecipDocType === '4' || rawRecipDocType === '7' ? rawRecipDocType : '1';
  const rawRecipNum = String(doc.customer_doc_number || '').trim();

  return {
    relatedDocumentId: String(doc.id),
    relatedDocumentNumber: String(doc.full_number),
    reasonCode: '01' as const,
    recipientDocType,
    recipientDocNumber: rawRecipNum === '00000000' ? '' : rawRecipNum,
    recipientName: doc.customer_name === 'CLIENTES VARIOS' ? '' : String(doc.customer_name || ''),
    recipientAddress: String(doc.customer_address || ''),
    originUbigeo: String(fiscalCfg?.ubigeo || '150101'),
    originAddress: String(fiscalCfg?.direccion_fiscal || ''),
    destAddress: String(doc.customer_address || ''),
    observations: `Ref. Comprobante ${doc.full_number}`,
    items
  };
}

export function listDispatchGuides(db: Database.Database, limit = 100): MappedDispatchGuide[] {
  const rows = db
    .prepare('SELECT * FROM dispatch_guides ORDER BY created_at DESC LIMIT ?')
    .all(Math.min(Math.max(limit, 1), 300)) as any[];
  return rows.map(mapDispatchRow);
}

/**
 * Construye el payload JSON exacto de APISUNAT `/api/v3/dispatches` para Guía de Remisión Remitente.
 */
export function buildApiSunatDispatchBody(
  series: string,
  correlative: number,
  issueDate: string,
  issueTime: string,
  input: DispatchGuideInput,
  emitterRuc?: string
): Record<string, any> {
  const isPrivate = input.transportMode === '02';
  const relMatch = String(input.relatedDocumentNumber || '')
    .trim()
    .toUpperCase()
    .match(/^([FB][A-Z0-9]{3})-(\d+)$/);
  const cleanEmitterRuc = String(emitterRuc || '').trim();
  const hasRelatedDoc = Boolean(relMatch && /^\d{11}$/.test(cleanEmitterRuc));

  const body: Record<string, any> = {
    documento: 'guia_remision_remitente',
    serie: series,
    numero: String(correlative),
    fecha_de_emision: issueDate,
    hora_de_emision: issueTime,
    motivo_de_traslado: input.reasonCode,
    modalidad_de_transporte: input.transportMode,
    ...(isPrivate
      ? { fecha_inicio_de_traslado: input.transferDate }
      : { fecha_entrega_a_transportista: input.transferDate }),
    destinatario_tipo_de_documento: input.recipientDocType,
    destinatario_numero_de_documento: input.recipientDocNumber.trim(),
    destinatario_denominacion: input.recipientName.trim(),
    destinatario_direccion: input.recipientAddress.trim() || '-',
    punto_de_partida: {
      ubigeo: input.originUbigeo.trim(),
      direccion: input.originAddress.trim(),
      ...(input.reasonCode === '04'
        ? { codigo_establecimiento: (input.originEstablishmentCode || '0000').trim() }
        : {})
    },
    punto_de_llegada: {
      ubigeo: input.destUbigeo.trim(),
      direccion: input.destAddress.trim(),
      ...(input.reasonCode === '04'
        ? { codigo_establecimiento: (input.destEstablishmentCode || '0001').trim() }
        : {})
    },
    peso_bruto_total: String(Number(input.grossWeight || 1).toFixed(2)),
    peso_bruto_unidad_de_medida: 'KGM',
    numero_de_bultos: Math.max(1, Math.round(Number(input.packagesCount || 1))),
    ...(input.observations ? { observaciones: input.observations.trim() } : {}),
    ...(hasRelatedDoc && relMatch
      ? {
          documentos_relacionados: [
            {
              documento: relMatch[1].startsWith('F') ? 'factura' : 'boleta',
              serie: relMatch[1],
              numero: String(Number(relMatch[2]) || relMatch[2]),
              ruc_emisor: cleanEmitterRuc
            }
          ]
        }
      : {}),
    items: input.items.map((it, idx) => ({
      codigo_interno: String(it.code || `ITEM-${idx + 1}`).trim(),
      descripcion: String(it.description || 'Mercadería').trim().slice(0, 250),
      unidad_de_medida: normalizeSunatUnitCode(it.unitCode, { defaultWhenEmpty: true }),
      cantidad: Number(it.quantity) > 0 ? Number(it.quantity) : 1
    }))
  };

  if (isPrivate && input.driver && input.vehiclePlate) {
    body.conductores = [
      {
        conductor: 'principal',
        tipo_de_documento: input.driver.docType || '1',
        numero_de_documento: input.driver.docNumber.trim(),
        nombres: input.driver.firstName.trim(),
        apellidos: input.driver.lastName.trim(),
        numero_licencia_conducir: input.driver.licenseNumber.trim().toUpperCase()
      }
    ];
    body.vehiculos = [
      {
        vehiculo: 'principal',
        numero_de_placa: input.vehiclePlate.trim().toUpperCase().replace(/[^A-Z0-9]/g, '')
      }
    ];
  } else if (!isPrivate && input.carrier) {
    body.transportista = {
      ruc: input.carrier.ruc.trim(),
      denominacion: input.carrier.name.trim(),
      ...(input.carrier.mtcNumber ? { numero_registro_MTC: input.carrier.mtcNumber.trim() } : {})
    };
  }

  return body;
}

export async function emitDispatchGuide(params: {
  db: Database.Database;
  io?: Server;
  input: DispatchGuideInput;
  actor?: AuthUserPayload;
  ip?: string;
}): Promise<MappedDispatchGuide> {
  const { db, io, input, actor, ip } = params;
  const cfg = db.prepare("SELECT * FROM fiscal_config WHERE id = 'current'").get() as any;
  if (!cfg) {
    throw new BillingError('Configuración fiscal no encontrada.', 500);
  }
  const flags = parseFiscalFeatureFlags(cfg.feature_flags);
  if (!flags.enableDispatchGuides) {
    throw new BillingError(
      'El módulo de Guías de Remisión Electrónicas está desactivado. Soporte Técnico debe habilitarlo en Fiscal & SUNAT.',
      403
    );
  }
  if (Boolean(cfg.needs_correlative_resync)) {
    throw new BillingError('Cuarentena Fiscal activa: resincroniza correlativos antes de emitir guías.', 409);
  }

  if (!/^\d{6}$/.test(String(input.originUbigeo || '').trim()) || !/^\d{6}$/.test(String(input.destUbigeo || '').trim())) {
    throw new BillingError('Ubigeo de partida y llegada deben tener exactamente 6 dígitos.', 400);
  }
  if (!input.recipientDocNumber?.trim() || !input.recipientName?.trim()) {
    throw new BillingError('Debes indicar el documento y nombre/razón social del destinatario.', 400);
  }
  if (!Array.isArray(input.items) || input.items.length === 0) {
    throw new BillingError('Debes incluir al menos un bien o insumo a trasladar.', 400);
  }
  for (const it of input.items) {
    normalizeSunatUnitCode(it.unitCode, { defaultWhenEmpty: true });
  }
  if (input.transportMode === '02' && (!input.driver?.docNumber || !input.driver?.licenseNumber || !input.vehiclePlate)) {
    throw new BillingError('Transporte privado requiere DNI, licencia de conducir y placa del vehículo.', 400);
  }
  if (input.transportMode === '01' && (!/^\d{11}$/.test(input.carrier?.ruc || '') || !input.carrier?.name)) {
    throw new BillingError('Transporte público requiere RUC (11 dígitos) y razón social del transportista.', 400);
  }

  const { date: issueDate, time: issueTime } = getLimaNow();
  const transferDate = String(input.transferDate || issueDate).trim();

  let guideId = '';
  let seriesCode = '';
  let correlative = 0;
  let fullNumber = '';
  let bodyJson: Record<string, any> = {};

  const tx = db.transaction(() => {
    const seriesRow = input.preferredSeries
      ? db
          .prepare("SELECT * FROM document_series WHERE doc_type = '09' AND series = ? AND active = 1")
          .get(input.preferredSeries.trim().toUpperCase())
      : db
          .prepare("SELECT * FROM document_series WHERE doc_type = '09' AND active = 1 ORDER BY series ASC LIMIT 1")
          .get();

    if (!seriesRow) {
      throw new BillingError('No hay una serie activa para Guía de Remisión (tipo 09). Configúrala en Fiscal & SUNAT.');
    }
    const rowTyped = seriesRow as any;
    seriesCode = String(rowTyped.series).toUpperCase();
    correlative = Number(rowTyped.current_correlative || 0) + 1;
    fullNumber = `${seriesCode}-${String(correlative).padStart(6, '0')}`;
    guideId = `gre-${seriesCode.toLowerCase()}-${correlative}-${Date.now().toString().slice(-4)}`;

    db.prepare('UPDATE document_series SET current_correlative = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(
      correlative,
      rowTyped.id
    );

    const normalizedInput: DispatchGuideInput = {
      ...input,
      observations:
        input.observations?.trim() ||
        (input.relatedDocumentNumber ? `Ref. Comprobante ${input.relatedDocumentNumber.trim()}` : undefined)
    };
    bodyJson = buildApiSunatDispatchBody(seriesCode, correlative, issueDate, issueTime, normalizedInput, cfg.ruc);
    const initialStatus = cfg.provider_code === 'APISUNAT' ? 'PENDING_SEND' : 'LOCAL_ONLY';

    db.prepare(`
      INSERT INTO dispatch_guides
      (id, series, correlative, full_number, issue_date, transfer_date, reason_code, transport_mode,
       recipient_doc_type, recipient_doc_number, recipient_name, origin_ubigeo, origin_address,
       dest_ubigeo, dest_address, gross_weight, packages_count, status,
       related_document_id, related_document_number, payload_json)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      guideId,
      seriesCode,
      correlative,
      fullNumber,
      issueDate,
      transferDate,
      input.reasonCode,
      input.transportMode,
      input.recipientDocType,
      input.recipientDocNumber.trim(),
      input.recipientName.trim(),
      input.originUbigeo.trim(),
      input.originAddress.trim(),
      input.destUbigeo.trim(),
      input.destAddress.trim(),
      Number(input.grossWeight || 1),
      Math.max(1, Math.round(Number(input.packagesCount || 1))),
      initialStatus,
      String(input.relatedDocumentId || '').trim(),
      String(input.relatedDocumentNumber || '').trim(),
      JSON.stringify(bodyJson)
    );
  });
  tx();

  updateFiscalHighwater(seriesCode, correlative);

  if (cfg.provider_code === 'APISUNAT' && cfg.api_token_encrypted) {
    try {
      const token = decryptSecret(cfg.api_token_encrypted);
      const baseUrl =
        String(cfg.api_url || '').trim().replace(/\/+$/, '') ||
        (cfg.environment === 'PRODUCTION' ? 'https://app.apisunat.pe' : 'https://sandbox.apisunat.pe');

      const resp = await fetch(`${baseUrl}/api/v3/dispatches`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify(bodyJson),
        signal: AbortSignal.timeout(7000)
      });
      const json = (await resp.json().catch(() => ({}))) as any;
      if (resp.ok && json?.success !== false) {
        const data = json?.payload || {};
        const estadoRaw = String(data?.estado || '').toUpperCase();
        const status =
          estadoRaw === 'ACEPTADO'
            ? 'ACCEPTED'
            : estadoRaw === 'RECHAZADO'
            ? 'REJECTED'
            : 'SENT_PSE';
        const pdfUrl =
          typeof data?.pdf === 'string'
            ? data.pdf
            : String(data?.pdf?.ticket || data?.pdf?.a4 || '');
        db.prepare(`
          UPDATE dispatch_guides
          SET status = ?, hash_code = ?, pdf_url = ?, xml_url = ?, cdr_url = ?, sunat_description = ?, updated_at = CURRENT_TIMESTAMP
          WHERE id = ?
        `).run(
          status,
          String(data?.hash || ''),
          pdfUrl,
          String(data?.xml || ''),
          String(data?.cdr || ''),
          String(json?.message || 'Guía enviada a APISUNAT.'),
          guideId
        );
      } else {
        const baseMsg = String(json?.message || `Error HTTP ${resp.status}`);
        let payloadDetails = '';
        if (json?.payload && typeof json.payload === 'object') {
          try {
            payloadDetails = Object.entries(json.payload)
              .map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(', ') : String(v)}`)
              .join(' | ');
          } catch {
            payloadDetails = '';
          }
        }
        const errMsg = payloadDetails ? `${baseMsg} (${payloadDetails})` : baseMsg;
        db.prepare(
          "UPDATE dispatch_guides SET status = ?, sunat_description = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?"
        ).run(resp.status >= 500 ? 'PENDING_SEND' : 'REJECTED', errMsg, guideId);
      }
    } catch (err: any) {
      db.prepare(
        "UPDATE dispatch_guides SET status = 'PENDING_SEND', sunat_description = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?"
      ).run(`Error de red enviando GRE: ${err?.message || 'timeout'}`, guideId);
    }
  } else {
    db.prepare(
      "UPDATE dispatch_guides SET sunat_description = 'Guía generada en modo local (NullProvider).', updated_at = CURRENT_TIMESTAMP WHERE id = ?"
    ).run(guideId);
  }

  recordAuditEvent(db, {
    eventType: 'CPE_EMITTED',
    actorId: actor?.id,
    actorName: actor?.name,
    actorRole: actor?.role,
    ip,
    targetId: guideId,
    outcome: 'OK',
    metadata: {
      docType: '09',
      fullNumber,
      reasonCode: input.reasonCode,
      transportMode: input.transportMode,
      ...(input.relatedDocumentNumber ? { relatedDocumentNumber: input.relatedDocumentNumber } : {})
    }
  });

  const saved = mapDispatchRow(db.prepare('SELECT * FROM dispatch_guides WHERE id = ?').get(guideId));
  io?.emit('billing:dispatch-updated', saved);
  return saved;
}
