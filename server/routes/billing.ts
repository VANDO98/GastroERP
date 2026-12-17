import express from 'express';
import type { Server } from 'socket.io';
import { getDb } from '../db/database.js';
import type { AuthUserPayload } from '../auth/authService.js';
import { requirePermission } from '../auth/permissions.js';
import {
  BillingError,
  convertTicketToFiscalCpe,
  emitDocumentForSale,
  issueDebitNoteWithApproval,
  issuePartialCreditNoteWithApproval,
  mapElectronicDocRow,
  reissueRejectedCpe,
  resolveVoidPendingDocument,
  retryOrSyncDocument,
  voidDocumentWithApproval
} from '../billing/BillingOrchestrator.js';
import { buildDispatchPrefillFromDocument, emitDispatchGuide, listDispatchGuides } from '../billing/dispatchService.js';
import { lookupCustomerDocument } from '../billing/padronService.js';
import { fetchSbsExchangeRate, fetchSireReportWithReconciliation, lookupSunatDocument } from '../billing/sireService.js';
import { InvalidSunatUnitError } from '../billing/sunatUnits.js';
import { parseFiscalFeatureFlags } from '../billing/types.js';
import { getClientIp, requireRoles } from './httpHelpers.js';

function handleBillingError(res: express.Response, err: any) {
  if (err instanceof BillingError || err instanceof InvalidSunatUnitError) {
    return res.status(err.status).json({ error: err.message, code: err.code });
  }
  return res.status(500).json({ error: err?.message || 'Error interno de facturación.' });
}

export function evaluateFiscalEnvironmentWarning(cfg?: {
  provider_code?: string;
  environment?: string;
} | null): string | null {
  if (process.env.REQUIRE_PRODUCTION_BILLING !== 'true') return null;
  const provider = String(cfg?.provider_code || 'NULL').trim().toUpperCase();
  const env = String(cfg?.environment || 'SANDBOX').trim().toUpperCase();
  if (provider === 'NULL' || env !== 'PRODUCTION') {
    return `ALERTA DE PRODUCCIÓN: REQUIRE_PRODUCTION_BILLING=true, pero el sistema opera con proveedor ${provider} en entorno ${env}. Configura APISUNAT en PRODUCTION antes de atender clientes.`;
  }
  return null;
}

export function createBillingRouter(io: Server) {
  const router = express.Router();

  // Parámetros fiscales seguros (sin secretos API) para el POS y roles operativos
  router.get('/billing/pos-config', requirePermission('pos:operate'), (_req, res) => {
    try {
      const db = getDb();
      const row = db
        .prepare(
          "SELECT tax_regime, igv_rate, billing_mode, provider_code, environment, needs_correlative_resync, feature_flags, allow_internal_ticket_roles, nrus_category FROM fiscal_config WHERE id = 'current'"
        )
        .get() as any;
      const activeSeries = db
        .prepare('SELECT doc_type, series, current_correlative FROM document_series WHERE active = 1 ORDER BY doc_type ASC, series ASC')
        .all() as Array<{ doc_type: string; series: string; current_correlative: number }>;

      const activeDocTypes = Array.from(new Set(activeSeries.map(s => s.doc_type)));
      let allowInternalTicketRoles: string[] = ['admin', 'master_tech'];
      if (row?.allow_internal_ticket_roles) {
        try {
          const parsed = JSON.parse(row.allow_internal_ticket_roles);
          if (Array.isArray(parsed)) allowInternalTicketRoles = parsed.map((x: unknown) => String(x));
        } catch {
          allowInternalTicketRoles = ['admin', 'master_tech'];
        }
      }

      res.json({
        taxRegime: row?.tax_regime || 'GENERAL',
        igvRate: Number(row?.igv_rate ?? 0.18),
        billingMode: row?.billing_mode || 'INTERNAL_ONLY',
        providerCode: row?.provider_code || 'NULL',
        environment: row?.environment || 'SANDBOX',
        needsCorrelativeResync: Boolean(row?.needs_correlative_resync),
        featureFlags: parseFiscalFeatureFlags(row?.feature_flags),
        allowInternalTicketRoles,
        nrusCategory: Number(row?.nrus_category) === 2 ? 2 : 1,
        fiscalEnvironmentWarning: evaluateFiscalEnvironmentWarning(row),
        activeDocTypes,
        activeSeries: activeSeries.map(s => ({
          docType: s.doc_type,
          series: s.series,
          currentCorrelative: Number(s.current_correlative || 0)
        }))
      });
    } catch (err) {
      handleBillingError(res, err);
    }
  });

  // Resumen mensual acumulado Nuevo RUS (Ventas netas vs Compras) contra tope S/ 5,000 o S/ 8,000
  router.get('/billing/nrus-monthly-summary', requirePermission('pos:operate'), (_req, res) => {
    try {
      const db = getDb();
      const cfg = db
        .prepare("SELECT tax_regime, nrus_category FROM fiscal_config WHERE id = 'current'")
        .get() as { tax_regime?: string; nrus_category?: number } | undefined;

      const taxRegime = String(cfg?.tax_regime || 'GENERAL');
      const category: 1 | 2 = Number(cfg?.nrus_category) === 2 ? 2 : 1;
      const limit = category === 2 ? 8000 : 5000;

      const limaNow = new Date(Date.now() - 5 * 3600 * 1000);
      const month = limaNow.toISOString().slice(0, 7); // YYYY-MM
      const monthPrefix = `${month}-%`;

      const salesRow = db
        .prepare(
          `SELECT COALESCE(SUM(total_amount), 0) AS total
           FROM electronic_documents
           WHERE doc_type IN ('01', '03')
             AND status NOT IN ('REJECTED', 'VOIDED_NC', 'CONVERTED')
             AND issue_date LIKE ?`
        )
        .get(monthPrefix) as { total: number } | undefined;

      const ncRow = db
        .prepare(
          `SELECT COALESCE(SUM(total_amount), 0) AS total
           FROM electronic_documents
           WHERE doc_type = '07'
             AND status NOT IN ('REJECTED', 'VOIDED_NC')
             AND issue_date LIKE ?`
        )
        .get(monthPrefix) as { total: number } | undefined;

      const purchasesRow = db
        .prepare(
          `SELECT COALESCE(SUM(COALESCE(total, 0)), 0) AS total
           FROM purchase_invoices
           WHERE COALESCE(status, 'Activo') != 'Anulado'
             AND (
               purchase_date LIKE ?
               OR ((purchase_date IS NULL OR purchase_date = '') AND register_date LIKE ?)
             )`
        )
        .get(monthPrefix, monthPrefix) as { total: number } | undefined;

      const monthlySales = Math.max(0, Number(((salesRow?.total || 0) - (ncRow?.total || 0)).toFixed(2)));
      const monthlyPurchases = Math.max(0, Number((purchasesRow?.total || 0).toFixed(2)));
      const governingAmount = Math.max(monthlySales, monthlyPurchases);
      const percentUsed = Number(((governingAmount / limit) * 100).toFixed(1));
      const alertLevel =
        percentUsed >= 100
          ? 'EXCEEDED'
          : percentUsed >= 90
          ? 'CRITICAL_90'
          : percentUsed >= 85
          ? 'WARNING_85'
          : 'OK';

      res.json({
        month,
        taxRegime,
        category,
        limit,
        monthlySales,
        monthlyPurchases,
        governingAmount,
        percentUsed,
        alertLevel
      });
    } catch (err) {
      handleBillingError(res, err);
    }
  });

  // Resumen de comprobantes pendientes / observados / rechazados para alerta en Caja Z
  router.get('/billing/pending-summary', requirePermission('cash:manage_shift'), (_req, res) => {
    try {
      const db = getDb();
      const rows = db
        .prepare(
          `SELECT status, COUNT(*) AS cnt
           FROM electronic_documents
           WHERE doc_type != '00' AND status IN ('PENDING_SEND', 'REJECTED', 'OBSERVED')
           GROUP BY status`
        )
        .all() as Array<{ status: string; cnt: number }>;

      let pendingCount = 0;
      let rejectedCount = 0;
      let observedCount = 0;
      for (const r of rows) {
        if (r.status === 'PENDING_SEND') pendingCount = Number(r.cnt || 0);
        if (r.status === 'REJECTED') rejectedCount = Number(r.cnt || 0);
        if (r.status === 'OBSERVED') observedCount = Number(r.cnt || 0);
      }

      res.json({
        pendingCount,
        rejectedCount,
        observedCount,
        totalIssues: pendingCount + rejectedCount + observedCount
      });
    } catch (err) {
      handleBillingError(res, err);
    }
  });

  router.get('/billing/documents', requirePermission('billing:emit_cpe'), (req, res) => {
    try {
      const db = getDb();
      const status = typeof req.query.status === 'string' ? req.query.status.trim() : '';
      const docType = typeof req.query.docType === 'string' ? req.query.docType.trim() : '';
      const limit = Math.min(Math.max(Number(req.query.limit) || 200, 1), 500);

      const where: string[] = [];
      const args: any[] = [];
      if (status) {
        where.push('status = ?');
        args.push(status);
      }
      if (docType) {
        where.push('doc_type = ?');
        args.push(docType);
      }
      const sqlWhere = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
      const rows = db
        .prepare(`SELECT * FROM electronic_documents ${sqlWhere} ORDER BY created_at DESC LIMIT ?`)
        .all(...args, limit) as any[];
      res.json(rows.map(mapElectronicDocRow));
    } catch (err) {
      handleBillingError(res, err);
    }
  });

  // Proxy autenticado same-origin para visualizar/descargar el PDF oficial sin bloqueos CORS/CSP en WebView Android
  router.get('/billing/documents/:id/pdf', requirePermission('billing:emit_cpe'), async (req, res) => {
    try {
      const db = getDb();
      const docId = String(req.params.id || '').trim();
      if (!docId) {
        return res.status(400).json({ error: 'ID de comprobante requerido.' });
      }
      const row = db
        .prepare('SELECT id, full_number, pdf_url FROM electronic_documents WHERE id = ?')
        .get(docId) as { id: string; full_number?: string; pdf_url?: string } | undefined;

      if (!row) {
        return res.status(404).json({ error: 'Comprobante no encontrado.' });
      }
      const rawUrl = String(row.pdf_url || '').trim();
      if (!rawUrl) {
        return res.status(404).json({ error: 'Este comprobante aún no tiene PDF oficial disponible.' });
      }

      let parsedUrl: URL;
      try {
        parsedUrl = new URL(rawUrl);
      } catch {
        return res.status(400).json({ error: 'URL de PDF inválida.' });
      }

      const allowedHosts = new Set(['sandbox.apisunat.pe', 'app.apisunat.pe']);
      const cfg = db.prepare("SELECT api_url FROM fiscal_config WHERE id = 'current'").get() as
        | { api_url?: string }
        | undefined;
      if (cfg?.api_url) {
        try {
          allowedHosts.add(new URL(cfg.api_url).hostname.toLowerCase());
        } catch {
          // ignorar api_url malformada
        }
      }

      if (parsedUrl.protocol !== 'https:' || !allowedHosts.has(parsedUrl.hostname.toLowerCase())) {
        return res.status(403).json({ error: 'Origen de PDF no permitido.' });
      }

      const upstream = await fetch(parsedUrl.toString(), { signal: AbortSignal.timeout(15000) });
      if (!upstream.ok) {
        return res.status(502).json({ error: `No se pudo obtener el PDF oficial (HTTP ${upstream.status}).` });
      }

      const pdfBuffer = Buffer.from(await upstream.arrayBuffer());
      const safeName = String(row.full_number || row.id).replace(/[^A-Za-z0-9_-]/g, '_');
      const disposition = req.query.download === '1' ? 'attachment' : 'inline';

      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Cache-Control', 'private, max-age=300');
      res.setHeader('Content-Disposition', `${disposition}; filename="${safeName}.pdf"`);
      return res.send(pdfBuffer);
    } catch (err) {
      handleBillingError(res, err);
    }
  });

  router.post('/billing/emit', requirePermission('billing:emit_cpe'), async (req, res) => {
    try {
      const db = getDb();
      const body = req.body || {};
      const saleId = String(body.saleId || '').trim();
      const docType = String(body.docType || '00').trim() as '00' | '01' | '03';
      if (!saleId) {
        return res.status(400).json({ error: 'Se requiere saleId válido para emitir comprobante.' });
      }
      if (!['00', '01', '03'].includes(docType)) {
        return res.status(400).json({ error: 'Tipo de comprobante inválido (usa 00, 01 o 03).' });
      }
      const actor = (req as express.Request & { user?: AuthUserPayload }).user;
      const doc = await emitDocumentForSale({
        db,
        io,
        saleId,
        docType,
        customer: body.customer,
        items: body.items,
        discountAmount: body.discountAmount,
        preferredSeries: body.preferredSeries,
        dueDate: body.dueDate,
        observation: body.observation,
        purchaseOrderRef: body.purchaseOrderRef,
        installments: body.installments,
        detraction: body.detraction,
        retention: body.retention,
        prepayments: body.prepayments,
        actor,
        ip: getClientIp(req)
      });
      res.json({ success: true, document: doc });
    } catch (err) {
      handleBillingError(res, err);
    }
  });

  router.post('/billing/documents/sync-status', requirePermission('billing:retry_queue'), async (req, res) => {
    try {
      const db = getDb();
      const targetId = typeof req.body?.documentId === 'string' ? req.body.documentId.trim() : '';
      if (targetId) {
        const updated = await retryOrSyncDocument({ db, io, documentId: targetId, forceResend: false });
        return res.json({ success: true, checked: 1, documents: [updated] });
      }

      const pendingOrSent = db
        .prepare(
          "SELECT id FROM electronic_documents WHERE doc_type != '00' AND status IN ('PENDING_SEND', 'SENT_PSE', 'OBSERVED') ORDER BY created_at DESC LIMIT 50"
        )
        .all() as Array<{ id: string }>;

      const updatedList = [];
      for (const row of pendingOrSent) {
        updatedList.push(await retryOrSyncDocument({ db, io, documentId: row.id, forceResend: false }));
      }
      res.json({ success: true, checked: updatedList.length, documents: updatedList });
    } catch (err) {
      handleBillingError(res, err);
    }
  });

  router.post('/billing/documents/:id/retry', requirePermission('billing:retry_queue'), async (req, res) => {
    try {
      const db = getDb();
      const updated = await retryOrSyncDocument({
        db,
        io,
        documentId: String(req.params.id || '').trim(),
        forceResend: true
      });
      res.json({ success: true, document: updated });
    } catch (err) {
      handleBillingError(res, err);
    }
  });

  router.post('/billing/documents/:id/convert', requirePermission('billing:emit_cpe'), async (req, res) => {
    try {
      const db = getDb();
      const targetDocType = String(req.body?.targetDocType || '').trim() as '01' | '03';
      if (targetDocType !== '01' && targetDocType !== '03') {
        return res.status(400).json({ error: 'Debes indicar targetDocType válido (01 Factura o 03 Boleta).' });
      }
      const actor = (req as express.Request & { user?: AuthUserPayload }).user;
      const doc = await convertTicketToFiscalCpe({
        db,
        io,
        ticketDocumentId: String(req.params.id || '').trim(),
        targetDocType,
        customer: req.body?.customer,
        preferredSeries: req.body?.preferredSeries,
        actor,
        ip: getClientIp(req)
      });
      res.json({ success: true, document: doc });
    } catch (err) {
      handleBillingError(res, err);
    }
  });

  router.post('/billing/documents/:id/reissue', requirePermission('billing:view_module'), async (req, res) => {
    try {
      const db = getDb();
      const actor = (req as express.Request & { user?: AuthUserPayload }).user;
      const doc = await reissueRejectedCpe({
        db,
        io,
        rejectedDocumentId: String(req.params.id || '').trim(),
        targetDocType: req.body?.targetDocType,
        customer: req.body?.customer,
        preferredSeries: req.body?.preferredSeries,
        actor,
        ip: getClientIp(req)
      });
      res.json({ success: true, document: doc });
    } catch (err) {
      handleBillingError(res, err);
    }
  });

  const handleVoid = async (req: express.Request, res: express.Response, forceReissue: boolean) => {
    try {
      const db = getDb();
      const body = req.body || {};
      const approverPin = String(body.approverPin || '').trim();
      const voidMode = forceReissue
        ? 'reissue_only'
        : ((body.voidMode || 'refund_as_waste') as 'reissue_only' | 'refund_with_restock' | 'refund_as_waste');

      if (voidMode === 'reissue_only' && (!body.reissueTarget || !['01', '03'].includes(body.reissueTarget.docType))) {
        return res.status(400).json({
          error: 'El modo "Anular y Reemitir" requiere indicar el nuevo comprobante (01 Factura o 03 Boleta) y sus datos.'
        });
      }

      const voidChannel = body.voidChannel === 'direct_void' ? 'direct_void' : 'credit_note';

      const actor = (req as express.Request & { user?: AuthUserPayload }).user;
      const result = await voidDocumentWithApproval({
        db,
        io,
        documentId: String(req.params.id || '').trim(),
        approverPin,
        approverUserId: body.approverUserId,
        reasonCode: String(body.reasonCode || '01').trim(),
        reasonDescription: String(body.reasonDescription || 'Anulación de la operación').trim(),
        voidMode,
        voidChannel,
        reissueTarget: body.reissueTarget,
        sessionActor: actor,
        ip: getClientIp(req)
      });
      res.json({ success: true, ...result });
    } catch (err) {
      handleBillingError(res, err);
    }
  };

  router.post('/billing/documents/:id/void', requirePermission('billing:emit_cpe'), (req, res) =>
    void handleVoid(req, res, false)
  );
  router.post('/billing/documents/:id/void-and-reissue', requirePermission('billing:emit_cpe'), (req, res) =>
    void handleVoid(req, res, true)
  );

  router.post('/billing/documents/:id/resolve-void-pending', requireRoles(['admin']), (req, res) => {
    try {
      const db = getDb();
      const resolution = req.body?.resolution;
      if (resolution !== 'confirm_void' && resolution !== 'revert_accepted') {
        return res.status(400).json({
          error: 'Resolución inválida (usa confirm_void o revert_accepted).'
        });
      }
      const actor = (req as express.Request & { user?: AuthUserPayload }).user;
      const doc = resolveVoidPendingDocument({
        db,
        io,
        documentId: String(req.params.id || '').trim(),
        resolution,
        reason: typeof req.body?.reason === 'string' ? req.body.reason : undefined,
        actor,
        ip: getClientIp(req)
      });
      res.json({ success: true, document: doc });
    } catch (err) {
      handleBillingError(res, err);
    }
  });

  // Fase A: Nota de Crédito Parcial por Ítems (07) / Corrección descripción (03)
  router.post('/billing/documents/:id/credit-note-partial', requirePermission('billing:credit_note'), async (req, res) => {
    try {
      const db = getDb();
      const body = req.body || {};
      const actor = (req as express.Request & { user?: AuthUserPayload }).user;
      const doc = await issuePartialCreditNoteWithApproval({
        db,
        io,
        documentId: String(req.params.id || '').trim(),
        approverPin: String(body.approverPin || '').trim(),
        approverUserId: body.approverUserId,
        reasonCode: body.reasonCode === '03' ? '03' : '07',
        reasonDescription: String(body.reasonDescription || 'Devolución parcial por ítem').trim(),
        items: Array.isArray(body.items) ? body.items : [],
        sessionActor: actor,
        ip: getClientIp(req)
      });
      res.json({ success: true, document: doc });
    } catch (err) {
      handleBillingError(res, err);
    }
  });

  // Fase A: Nota de Débito Electrónica (08)
  router.post('/billing/documents/:id/debit-note', requirePermission('billing:credit_note'), async (req, res) => {
    try {
      const db = getDb();
      const body = req.body || {};
      const actor = (req as express.Request & { user?: AuthUserPayload }).user;
      const doc = await issueDebitNoteWithApproval({
        db,
        io,
        documentId: String(req.params.id || '').trim(),
        approverPin: String(body.approverPin || '').trim(),
        approverUserId: body.approverUserId,
        reasonCode: String(body.reasonCode || '02').trim(),
        reasonDescription: String(body.reasonDescription || 'Aumento en el valor').trim(),
        items: Array.isArray(body.items) ? body.items : [],
        sessionActor: actor,
        ip: getClientIp(req)
      });
      res.json({ success: true, document: doc });
    } catch (err) {
      handleBillingError(res, err);
    }
  });

  router.get('/billing/documents/:id/dispatch-prefill', requirePermission('billing:view_module'), (req, res) => {
    try {
      const db = getDb();
      const prefill = buildDispatchPrefillFromDocument(db, String(req.params.id || '').trim());
      res.json(prefill);
    } catch (err) {
      handleBillingError(res, err);
    }
  });

  // Fase C: Guías de Remisión Electrónicas (09)
  router.get('/billing/dispatches', requirePermission('billing:view_module'), (_req, res) => {
    try {
      const db = getDb();
      res.json(listDispatchGuides(db));
    } catch (err) {
      handleBillingError(res, err);
    }
  });

  router.post('/billing/dispatches', requirePermission('billing:view_module'), async (req, res) => {
    try {
      const db = getDb();
      const actor = (req as express.Request & { user?: AuthUserPayload }).user;
      const guide = await emitDispatchGuide({
        db,
        io,
        input: req.body || {},
        actor,
        ip: getClientIp(req)
      });
      res.json({ success: true, guide });
    } catch (err) {
      handleBillingError(res, err);
    }
  });

  router.get('/billing/padron/:docType/:docNumber', requirePermission('billing:emit_cpe'), async (req, res) => {
    try {
      const db = getDb();
      const docType = String(req.params.docType || '').trim();
      if (docType !== '1' && docType !== '6') {
        return res.status(400).json({ error: 'Tipo de documento inválido para padrón (usa 1 DNI o 6 RUC).' });
      }
      const docNumber = String(req.params.docNumber || '').trim();
      const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';
      const result = await lookupCustomerDocument(db, {
        docType,
        docNumber,
        forceRefresh
      });
      res.json(result);
    } catch (err) {
      handleBillingError(res, err);
    }
  });

  // Fase D: Tipo de Cambio SBS, Consulta Individual SUNAT y Conciliación SIRE (RVIE/RCE)
  router.get('/billing/exchange-rate', requirePermission('billing:emit_cpe'), async (req, res) => {
    try {
      const db = getDb();
      const date = typeof req.query.date === 'string' ? req.query.date.trim() : undefined;
      const data = await fetchSbsExchangeRate(db, date);
      res.json({ success: true, ...data });
    } catch (err) {
      handleBillingError(res, err);
    }
  });

  router.post('/billing/lookup-document', requirePermission('inventory:manage'), async (req, res) => {
    try {
      const db = getDb();
      const body = req.body || {};
      const data = await lookupSunatDocument(db, {
        docType: (body.docType || '01') as '01' | '03' | '07' | '08',
        rucEmisor: String(body.rucEmisor || ''),
        series: String(body.series || ''),
        number: body.number || ''
      });
      res.json({ success: true, ...data });
    } catch (err) {
      handleBillingError(res, err);
    }
  });

  router.get('/billing/sire/:kind', requirePermission('billing:view_module'), async (req, res) => {
    try {
      const db = getDb();
      const kind = String(req.params.kind || '').toLowerCase();
      if (kind !== 'rvie' && kind !== 'rce') {
        return res.status(400).json({ error: 'Tipo de reporte SIRE inválido (usa rvie o rce).' });
      }
      const period = typeof req.query.period === 'string' ? req.query.period.trim() : '';
      const page = Number(req.query.page || 1);
      const data = await fetchSireReportWithReconciliation(db, { kind, period, page });
      res.json({ success: true, ...data });
    } catch (err) {
      handleBillingError(res, err);
    }
  });

  return router;
}
