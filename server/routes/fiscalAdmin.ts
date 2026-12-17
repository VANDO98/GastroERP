import express from 'express';
import type { Server } from 'socket.io';
import { getDb } from '../db/database.js';
import type { AuthUserPayload } from '../auth/authService.js';
import { requirePermission } from '../auth/permissions.js';
import { recordAuditEvent } from '../security/auditLogger.js';
import {
  readFiscalHighwater,
  restoreEncryptedBackupFile,
  updateFiscalHighwater
} from '../security/backupService.js';
import { decryptSecret, encryptSecret, maskSecret } from '../security/vaultService.js';
import { parseFiscalFeatureFlags } from '../billing/types.js';
import { getClientIp, requireRoles } from './httpHelpers.js';

const ALLOWED_BILLING_MODES = ['INTERNAL_ONLY', 'HYBRID', 'STRICT_FISCAL'] as const;
const ALLOWED_PROVIDERS = ['NULL', 'APISUNAT'] as const;
const ALLOWED_ENVIRONMENTS = ['SANDBOX', 'PRODUCTION'] as const;
const ALLOWED_DOC_TYPES = ['00', '01', '03', '07', '08', '09'] as const;
const ALLOWED_TAX_REGIMES = ['GENERAL', 'MYPE_RESTAURANTE', 'NRUS'] as const;
const ALLOWED_PADRON_PROVIDERS = ['LOCAL_ONLY', 'APIS_NET_PE', 'APIPERU_DEV'] as const;
const ALLOWED_INTERNAL_TICKET_ROLES = ['master_tech', 'admin', 'caja', 'mozo', 'barra'] as const;

function parseAllowedInternalTicketRoles(raw: unknown): string[] {
  let list: unknown = raw;
  if (typeof raw === 'string') {
    try {
      list = JSON.parse(raw);
    } catch {
      list = null;
    }
  }
  if (!Array.isArray(list)) {
    return ['admin', 'master_tech'];
  }
  return Array.from(
    new Set(
      list
        .map(r => String(r || '').trim().toLowerCase())
        .filter(r => (ALLOWED_INTERNAL_TICKET_ROLES as readonly string[]).includes(r))
    )
  );
}

function igvRateForTaxRegime(regime: string): number {
  if (regime === 'MYPE_RESTAURANTE') return 0.105;
  if (regime === 'NRUS') return 0;
  return 0.18;
}

function resolveApiSunatBaseUrl(apiUrl: string, environment: string): string {
  const clean = String(apiUrl || '').trim().replace(/\/+$/, '');
  if (clean) return clean;
  return environment === 'PRODUCTION' ? 'https://app.apisunat.pe' : 'https://sandbox.apisunat.pe';
}

function docTypeToApiSunatName(docType: string): string {
  switch (docType) {
    case '01':
      return 'factura';
    case '03':
      return 'boleta';
    case '07':
      return 'nota_credito';
    case '08':
      return 'nota_debito';
    case '09':
      return 'guia_remision_remitente';
    default:
      return '';
  }
}

function mapFiscalRow(row: any) {
  let hasToken = false;
  let maskedToken = '';
  if (row?.api_token_encrypted) {
    try {
      const plain = decryptSecret(row.api_token_encrypted);
      hasToken = Boolean(plain);
      maskedToken = maskSecret(plain);
    } catch {
      hasToken = true;
      maskedToken = '••••';
    }
  }
  let hasPadronToken = false;
  let maskedPadronToken = '';
  if (row?.padron_token_encrypted) {
    try {
      const plainPadron = decryptSecret(row.padron_token_encrypted);
      hasPadronToken = Boolean(plainPadron);
      maskedPadronToken = maskSecret(plainPadron);
    } catch {
      hasPadronToken = true;
      maskedPadronToken = '••••';
    }
  }
  return {
    id: row.id,
    ruc: row.ruc || '',
    razonSocial: row.razon_social || '',
    nombreComercial: row.nombre_comercial || '',
    direccionFiscal: row.direccion_fiscal || '',
    ubigeo: row.ubigeo || '',
    taxRegime: row.tax_regime || 'GENERAL',
    igvRate: Number(row.igv_rate ?? 0.18),
    billingMode: row.billing_mode || 'INTERNAL_ONLY',
    providerCode: row.provider_code || 'NULL',
    apiUrl: row.api_url || '',
    environment: row.environment || 'SANDBOX',
    hasToken,
    maskedToken,
    padronProvider: row.padron_provider || 'LOCAL_ONLY',
    hasPadronToken,
    maskedPadronToken,
    needsCorrelativeResync: Boolean(row.needs_correlative_resync),
    isLockedByMaster: Boolean(row.is_locked_by_master),
    featureFlags: parseFiscalFeatureFlags(row.feature_flags),
    allowInternalTicketRoles: parseAllowedInternalTicketRoles(row.allow_internal_ticket_roles),
    nrusCategory: Number(row.nrus_category) === 2 ? 2 : 1,
    updatedAt: row.updated_at || null
  };
}

function mapSeriesRow(s: any) {
  return {
    id: s.id,
    docType: s.doc_type,
    series: s.series,
    currentCorrelative: Number(s.current_correlative || 0),
    active: Boolean(s.active),
    updatedAt: s.updated_at || null
  };
}

/**
 * Rutas de administración fiscal, series, restauración y resincronización post-backup.
 * Las lecturas permiten a `admin` inspeccionar en modo solo lectura (con token enmascarado);
 * toda mutación exige sesión activa `master_tech` con bóveda abierta.
 */
export function createFiscalAdminRouter(io: Server) {
  const router = express.Router();

  router.get('/admin/fiscal/config', requireRoles(['admin']), (req, res) => {
    try {
      const db = getDb();
      const row = db.prepare("SELECT * FROM fiscal_config WHERE id = 'current'").get() as any;
      const seriesRows = db
        .prepare('SELECT * FROM document_series ORDER BY doc_type ASC, series ASC')
        .all() as any[];
      const actor = (req as express.Request & { user?: AuthUserPayload }).user;

      res.json({
        config: row ? mapFiscalRow(row) : null,
        series: seriesRows.map(mapSeriesRow),
        highwater: readFiscalHighwater(),
        canEditFiscal: actor?.role === 'master_tech'
      });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  router.put(
    '/admin/fiscal/config',
    requirePermission('settings:fiscal_core', { alwaysEnforceAuth: true }),
    (req, res) => {
      try {
        const db = getDb();
        const existing = db.prepare("SELECT * FROM fiscal_config WHERE id = 'current'").get() as any;
        if (!existing) {
          return res.status(404).json({ error: 'No se encontró configuración fiscal base.' });
        }

        const body = req.body || {};
        const ruc = String(body.ruc ?? existing.ruc ?? '').trim();
        if (ruc && !/^\d{11}$/.test(ruc)) {
          return res.status(400).json({ error: 'El RUC debe tener exactamente 11 dígitos numéricos.' });
        }

        const razonSocial = String(body.razonSocial ?? existing.razon_social ?? '').trim().slice(0, 180);
        const nombreComercial = String(body.nombreComercial ?? existing.nombre_comercial ?? '').trim().slice(0, 180);
        const direccionFiscal = String(body.direccionFiscal ?? existing.direccion_fiscal ?? '').trim().slice(0, 240);
        const ubigeo = String(body.ubigeo ?? existing.ubigeo ?? '').trim().slice(0, 10);
        if (ubigeo && !/^\d{6}$/.test(ubigeo)) {
          return res.status(400).json({ error: 'El Ubigeo debe tener 6 dígitos (o dejarse vacío).' });
        }

        let taxRegime = String(body.taxRegime ?? existing.tax_regime ?? 'GENERAL').trim().toUpperCase();
        if (!ALLOWED_TAX_REGIMES.includes(taxRegime as any)) {
          return res.status(400).json({
            error: 'Régimen tributario inválido (usa GENERAL, MYPE_RESTAURANTE o NRUS).'
          });
        }

        let igvRate: number;
        if (body.taxRegime !== undefined) {
          igvRate = igvRateForTaxRegime(taxRegime);
        } else {
          const rawIgv = Number(body.igvRate ?? existing.igv_rate ?? 0.18);
          if (rawIgv <= 0.0001) {
            igvRate = 0;
            taxRegime = 'NRUS';
          } else if (Math.abs(rawIgv - 0.105) < 0.0005 || Math.abs(rawIgv - 0.1) < 0.0005) {
            igvRate = Math.abs(rawIgv - 0.1) < 0.0005 ? 0.1 : 0.105;
            taxRegime = 'MYPE_RESTAURANTE';
          } else if (Math.abs(rawIgv - 0.18) < 0.0005) {
            igvRate = 0.18;
            taxRegime = 'GENERAL';
          } else {
            return res.status(400).json({
              error: 'La tasa de IGV permitida es 0 (NRUS), 0.105 (10.5% MYPE) o 0.18 (18% General).'
            });
          }
        }

        const billingMode = String(body.billingMode ?? existing.billing_mode ?? 'INTERNAL_ONLY');
        if (!ALLOWED_BILLING_MODES.includes(billingMode as any)) {
          return res.status(400).json({ error: 'Modo de facturación inválido.' });
        }

        const providerCode = String(body.providerCode ?? existing.provider_code ?? 'NULL');
        if (!ALLOWED_PROVIDERS.includes(providerCode as any)) {
          return res.status(400).json({ error: 'Proveedor fiscal inválido.' });
        }

        const environment = String(body.environment ?? existing.environment ?? 'SANDBOX');
        if (!ALLOWED_ENVIRONMENTS.includes(environment as any)) {
          return res.status(400).json({ error: 'Entorno fiscal inválido (usa SANDBOX o PRODUCTION).' });
        }

        const apiUrl = String(body.apiUrl ?? existing.api_url ?? '').trim().slice(0, 300);
        if (
          apiUrl &&
          !/^https:\/\//i.test(apiUrl) &&
          !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?/i.test(apiUrl)
        ) {
          return res.status(400).json({ error: 'La URL del proveedor API debe usar HTTPS (o localhost en pruebas).' });
        }

        let nextEncryptedToken = String(existing.api_token_encrypted || '');
        let tokenChanged = false;
        if (body.clearApiToken === true) {
          nextEncryptedToken = '';
          tokenChanged = true;
        } else if (typeof body.apiToken === 'string' && body.apiToken.trim().length > 0) {
          nextEncryptedToken = encryptSecret(body.apiToken.trim());
          tokenChanged = true;
        }

        const currentFlags = parseFiscalFeatureFlags(existing.feature_flags);
        const nextFlags =
          body.featureFlags !== undefined
            ? parseFiscalFeatureFlags({ ...currentFlags, ...body.featureFlags })
            : currentFlags;

        const padronProvider = String(body.padronProvider ?? existing.padron_provider ?? 'LOCAL_ONLY')
          .trim()
          .toUpperCase();
        if (!ALLOWED_PADRON_PROVIDERS.includes(padronProvider as any)) {
          return res.status(400).json({ error: 'Proveedor de consulta DNI/RUC inválido.' });
        }

        let nextEncryptedPadronToken = String(existing.padron_token_encrypted || '');
        if (body.clearPadronToken === true) {
          nextEncryptedPadronToken = '';
        } else if (typeof body.padronToken === 'string' && body.padronToken.trim().length > 0) {
          nextEncryptedPadronToken = encryptSecret(body.padronToken.trim());
        }

        const nextInternalTicketRoles =
          body.allowInternalTicketRoles !== undefined
            ? parseAllowedInternalTicketRoles(body.allowInternalTicketRoles)
            : parseAllowedInternalTicketRoles(existing.allow_internal_ticket_roles);

        const rawNrusCategory =
          body.nrusCategory !== undefined ? Number(body.nrusCategory) : Number(existing.nrus_category ?? 1);
        const nrusCategory = rawNrusCategory === 2 ? 2 : 1;

        const compRow = db.prepare("SELECT data FROM company_config WHERE id = 'current'").get() as
          | { data: string }
          | undefined;
        let nextCompanyConfig: Record<string, any> = {};
        if (compRow?.data) {
          try {
            nextCompanyConfig = JSON.parse(compRow.data);
          } catch {
            nextCompanyConfig = {};
          }
        }
        nextCompanyConfig = {
          currency: 'PEN',
          phone: '',
          email: '',
          website: '',
          notes: '',
          ...nextCompanyConfig,
          ruc,
          businessName: razonSocial,
          tradeName: nombreComercial || nextCompanyConfig.tradeName || razonSocial,
          address: direccionFiscal
        };

        const tx = db.transaction(() => {
          db.prepare(`
            UPDATE fiscal_config
            SET ruc = ?,
                razon_social = ?,
                nombre_comercial = ?,
                direccion_fiscal = ?,
                ubigeo = ?,
                tax_regime = ?,
                igv_rate = ?,
                billing_mode = ?,
                provider_code = ?,
                api_url = ?,
                api_token_encrypted = ?,
                environment = ?,
                feature_flags = ?,
                padron_provider = ?,
                padron_token_encrypted = ?,
                allow_internal_ticket_roles = ?,
                nrus_category = ?,
                updated_at = CURRENT_TIMESTAMP
            WHERE id = 'current'
          `).run(
            ruc,
            razonSocial,
            nombreComercial,
            direccionFiscal,
            ubigeo,
            taxRegime,
            igvRate,
            billingMode,
            providerCode,
            apiUrl,
            nextEncryptedToken,
            environment,
            JSON.stringify(nextFlags),
            padronProvider,
            nextEncryptedPadronToken,
            JSON.stringify(nextInternalTicketRoles),
            nrusCategory
          );

          db.prepare("INSERT OR REPLACE INTO company_config (id, data, updated_at) VALUES ('current', ?, CURRENT_TIMESTAMP)").run(
            JSON.stringify(nextCompanyConfig)
          );
        });
        tx();

        const updatedRow = db.prepare("SELECT * FROM fiscal_config WHERE id = 'current'").get() as any;
        const actor = (req as express.Request & { user?: AuthUserPayload }).user;
        recordAuditEvent(db, {
          eventType: 'FISCAL_CONFIG_UPDATED',
          actorId: actor?.id,
          actorName: actor?.name,
          actorRole: actor?.role,
          ip: getClientIp(req),
          targetId: 'fiscal_config',
          outcome: 'OK',
          metadata: {
            ruc,
            taxRegime,
            igvRate,
            billingMode,
            providerCode,
            environment,
            before: {
              taxRegime: existing.tax_regime || 'GENERAL',
              igvRate: Number(existing.igv_rate ?? 0.18),
              billingMode: existing.billing_mode || 'INTERNAL_ONLY',
              providerCode: existing.provider_code || 'NULL',
              environment: existing.environment || 'SANDBOX'
            },
            after: {
              taxRegime,
              igvRate,
              billingMode,
              providerCode,
              environment
            },
            featureFlags: nextFlags,
            tokenChanged
          }
        });

        const mapped = mapFiscalRow(updatedRow);
        io.emit('company_config:updated', nextCompanyConfig);
        io.emit('fiscal:updated', mapped);
        res.json({ success: true, config: mapped, companyConfig: nextCompanyConfig });
      } catch (error: any) {
        res.status(500).json({ error: error.message });
      }
    }
  );

  router.post(
    '/admin/fiscal/series',
    requirePermission('settings:fiscal_core', { alwaysEnforceAuth: true }),
    (req, res) => {
      try {
        const db = getDb();
        const docType = String(req.body?.docType || '').trim();
        const series = String(req.body?.series || '').trim().toUpperCase();
        const currentCorrelative = Number(req.body?.currentCorrelative ?? 0);
        const active = req.body?.active !== undefined ? Boolean(req.body.active) : true;

        if (!ALLOWED_DOC_TYPES.includes(docType as any)) {
          return res.status(400).json({ error: 'Tipo de documento inválido (usa 00, 01, 03, 07, 08 o 09).' });
        }
        if (!/^[A-Z0-9]{4}$/.test(series)) {
          return res.status(400).json({ error: 'La serie debe tener exactamente 4 caracteres alfanuméricos (ej. B001).' });
        }
        if (!Number.isInteger(currentCorrelative) || currentCorrelative < 0) {
          return res.status(400).json({ error: 'El correlativo inicial debe ser un entero mayor o igual a 0.' });
        }

        const dup = db
          .prepare('SELECT id FROM document_series WHERE doc_type = ? AND series = ?')
          .get(docType, series);
        if (dup) {
          return res.status(400).json({ error: `Ya existe la serie ${series} para el tipo ${docType}.` });
        }

        const id = `ser-${docType}-${series.toLowerCase()}`;
        db.prepare(`
          INSERT INTO document_series (id, doc_type, series, current_correlative, active, updated_at)
          VALUES (?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
        `).run(id, docType, series, currentCorrelative, active ? 1 : 0);

        if (currentCorrelative > 0) {
          updateFiscalHighwater(series, currentCorrelative);
        }

        const actor = (req as express.Request & { user?: AuthUserPayload }).user;
        recordAuditEvent(db, {
          eventType: 'FISCAL_SERIES_UPDATED',
          actorId: actor?.id,
          actorName: actor?.name,
          actorRole: actor?.role,
          ip: getClientIp(req),
          targetId: id,
          outcome: 'OK',
          metadata: { action: 'create', docType, series, currentCorrelative, active }
        });

        const created = db.prepare('SELECT * FROM document_series WHERE id = ?').get(id);
        io.emit('fiscal:updated');
        res.json({ success: true, series: mapSeriesRow(created) });
      } catch (error: any) {
        res.status(500).json({ error: error.message });
      }
    }
  );

  router.patch(
    '/admin/fiscal/series/:id',
    requirePermission('settings:fiscal_core', { alwaysEnforceAuth: true }),
    (req, res) => {
      try {
        const db = getDb();
        const id = String(req.params.id || '').trim();
        const existing = db.prepare('SELECT * FROM document_series WHERE id = ?').get(id) as any;
        if (!existing) {
          return res.status(404).json({ error: 'Serie no encontrada.' });
        }

        const nextCorrelative =
          req.body?.currentCorrelative !== undefined
            ? Number(req.body.currentCorrelative)
            : Number(existing.current_correlative);
        if (!Number.isInteger(nextCorrelative) || nextCorrelative < 0) {
          return res.status(400).json({ error: 'El correlativo debe ser un entero mayor o igual a 0.' });
        }
        if (nextCorrelative < Number(existing.current_correlative)) {
          return res.status(400).json({
            error: `No se puede retroceder el correlativo de ${existing.series} (actual: ${existing.current_correlative}).`
          });
        }

        let nextSeries = String(existing.series).toUpperCase();
        if (req.body?.series !== undefined) {
          const candidateSeries = String(req.body.series || '').trim().toUpperCase();
          if (!/^[A-Z0-9]{4}$/.test(candidateSeries)) {
            return res.status(400).json({
              error: 'La serie debe tener exactamente 4 caracteres alfanuméricos (ej. B002).'
            });
          }
          if (candidateSeries !== nextSeries) {
            const emittedCount = db
              .prepare('SELECT COUNT(*) as count FROM electronic_documents WHERE doc_type = ? AND series = ?')
              .get(existing.doc_type, existing.series) as { count: number };
            if (Number(existing.current_correlative) > 0 || (emittedCount?.count ?? 0) > 0) {
              return res.status(400).json({
                error: `No se puede renombrar la serie ${existing.series} porque ya tiene correlativos o comprobantes emitidos.`
              });
            }
            const dup = db
              .prepare('SELECT id FROM document_series WHERE doc_type = ? AND series = ? AND id != ?')
              .get(existing.doc_type, candidateSeries, id);
            if (dup) {
              return res.status(400).json({
                error: `Ya existe la serie ${candidateSeries} para el tipo ${existing.doc_type}.`
              });
            }
            nextSeries = candidateSeries;
          }
        }

        const nextActive = req.body?.active !== undefined ? Boolean(req.body.active) : Boolean(existing.active);
        db.prepare(
          'UPDATE document_series SET series = ?, current_correlative = ?, active = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?'
        ).run(nextSeries, nextCorrelative, nextActive ? 1 : 0, id);

        if (nextCorrelative > 0) {
          updateFiscalHighwater(nextSeries, nextCorrelative);
        }

        const actor = (req as express.Request & { user?: AuthUserPayload }).user;
        recordAuditEvent(db, {
          eventType: 'FISCAL_SERIES_UPDATED',
          actorId: actor?.id,
          actorName: actor?.name,
          actorRole: actor?.role,
          ip: getClientIp(req),
          targetId: id,
          outcome: 'OK',
          metadata: {
            action: 'update',
            prevSeries: existing.series,
            series: nextSeries,
            prevCorrelative: Number(existing.current_correlative),
            nextCorrelative,
            active: nextActive
          }
        });

        const updated = db.prepare('SELECT * FROM document_series WHERE id = ?').get(id);
        io.emit('fiscal:updated');
        res.json({ success: true, series: mapSeriesRow(updated) });
      } catch (error: any) {
        res.status(500).json({ error: error.message });
      }
    }
  );

  router.delete(
    '/admin/fiscal/series/:id',
    requirePermission('settings:fiscal_core', { alwaysEnforceAuth: true }),
    (req, res) => {
      try {
        const db = getDb();
        const id = String(req.params.id || '').trim();
        const existing = db.prepare('SELECT * FROM document_series WHERE id = ?').get(id) as any;
        if (!existing) {
          return res.status(404).json({ error: 'Serie no encontrada.' });
        }
        const emittedCount = db
          .prepare('SELECT COUNT(*) as count FROM electronic_documents WHERE doc_type = ? AND series = ?')
          .get(existing.doc_type, existing.series) as { count: number };
        if (Number(existing.current_correlative) > 0 || (emittedCount?.count ?? 0) > 0) {
          return res.status(400).json({
            error: `No se puede eliminar la serie ${existing.series} porque ya tiene correlativos o comprobantes emitidos. Desactívala en su lugar.`
          });
        }

        db.prepare('DELETE FROM document_series WHERE id = ?').run(id);
        const actor = (req as express.Request & { user?: AuthUserPayload }).user;
        recordAuditEvent(db, {
          eventType: 'FISCAL_SERIES_UPDATED',
          actorId: actor?.id,
          actorName: actor?.name,
          actorRole: actor?.role,
          ip: getClientIp(req),
          targetId: id,
          outcome: 'OK',
          metadata: { action: 'delete', docType: existing.doc_type, series: existing.series }
        });
        io.emit('fiscal:updated');
        res.json({ success: true, id });
      } catch (error: any) {
        res.status(500).json({ error: error.message });
      }
    }
  );

  router.post(
    '/admin/fiscal/restore-backup',
    requirePermission('backup:restore', { alwaysEnforceAuth: true }),
    (req, res) => {
      try {
        const db = getDb();
        const fileName = String(req.body?.fileName || '').trim();
        if (!fileName) {
          return res.status(400).json({ error: 'Debes indicar el nombre del archivo de respaldo (.sqlite).' });
        }

        const restoreRes = restoreEncryptedBackupFile(db, fileName);
        const restoredDb = getDb();
        const actor = (req as express.Request & { user?: AuthUserPayload }).user;
        recordAuditEvent(restoredDb, {
          eventType: 'BACKUP_RESTORED',
          actorId: actor?.id,
          actorName: actor?.name,
          actorRole: actor?.role,
          ip: getClientIp(req),
          targetId: restoreRes.restoredFile,
          outcome: 'OK',
          metadata: {
            preRestoreBackup: restoreRes.preRestoreBackup,
            needsCorrelativeResync: true
          }
        });

        const seriesRows = restoredDb
          .prepare('SELECT * FROM document_series ORDER BY doc_type ASC, series ASC')
          .all() as any[];

        io.emit('fiscal:updated');
        res.json({
          success: true,
          ...restoreRes,
          series: seriesRows.map(mapSeriesRow),
          highwater: readFiscalHighwater()
        });
      } catch (error: any) {
        res.status(400).json({ error: error.message });
      }
    }
  );

  router.post(
    '/admin/fiscal/probe-correlatives',
    requirePermission('settings:technical_api', { alwaysEnforceAuth: true }),
    async (_req, res) => {
      try {
        const db = getDb();
        const cfg = db.prepare("SELECT * FROM fiscal_config WHERE id = 'current'").get() as any;
        const seriesRows = db
          .prepare('SELECT * FROM document_series WHERE active = 1 ORDER BY doc_type ASC, series ASC')
          .all() as any[];
        const highwater = readFiscalHighwater();

        let plainToken = '';
        if (cfg?.provider_code === 'APISUNAT' && cfg?.api_token_encrypted) {
          try {
            plainToken = decryptSecret(cfg.api_token_encrypted);
          } catch {
            plainToken = '';
          }
        }
        const baseUrl = resolveApiSunatBaseUrl(cfg?.api_url || '', cfg?.environment || 'SANDBOX');

        const probes = await Promise.all(
          seriesRows.map(async row => {
            const backupCorrelative = Number(row.current_correlative || 0);
            const highwaterCorrelative = highwater[String(row.series).toUpperCase()] ?? 0;
            let probedLastIssued: number | null = null;
            let probeStatus = 'SKIPPED_LOCAL';
            let probeError: string | undefined;

            const docName = docTypeToApiSunatName(row.doc_type);
            if (cfg?.provider_code === 'APISUNAT' && plainToken && docName) {
              let cursor = Math.max(backupCorrelative, highwaterCorrelative);
              probeStatus = 'ONLINE_CHECKED';
              for (let step = 0; step < 25; step++) {
                const candidate = cursor + 1;
                try {
                  const resp = await fetch(`${baseUrl}/api/v3/status`, {
                    method: 'POST',
                    headers: {
                      'Content-Type': 'application/json',
                      Authorization: `Bearer ${plainToken}`
                    },
                    body: JSON.stringify({
                      documento: docName,
                      serie: row.series,
                      numero: candidate
                    }),
                    signal: AbortSignal.timeout(5000)
                  });
                  if (!resp.ok) {
                    if (resp.status === 401 || resp.status === 403) {
                      probeStatus = 'AUTH_ERROR';
                      probeError = `HTTP ${resp.status}: Token o credenciales APISUNAT inválidas.`;
                    } else if (resp.status === 400 || resp.status === 422) {
                      const errJson = (await resp.json().catch(() => ({}))) as any;
                      const errMsg = String(errJson?.message || errJson?.error || '').trim();
                      if (!/no se encuentra registrado|no existe/i.test(errMsg)) {
                        probeStatus = 'VALIDATION_ERROR';
                        probeError = errMsg || `Error de validación APISUNAT (HTTP ${resp.status}).`;
                      }
                    }
                    break;
                  }
                  const json = (await resp.json().catch(() => ({}))) as { success?: boolean };
                  if (json && json.success) {
                    probedLastIssued = candidate;
                    cursor = candidate;
                  } else {
                    break;
                  }
                } catch {
                  probeStatus = 'OFFLINE_TIMEOUT';
                  break;
                }
              }
            }

            const suggestedCorrelative = Math.max(
              backupCorrelative,
              highwaterCorrelative,
              probedLastIssued ?? 0
            );
            return {
              seriesId: row.id,
              docType: row.doc_type,
              series: row.series,
              backupCorrelative,
              highwaterCorrelative,
              probedLastIssued,
              suggestedCorrelative,
              probeStatus,
              ...(probeError ? { probeError } : {})
            };
          })
        );

        res.json({
          needsCorrelativeResync: Boolean(cfg?.needs_correlative_resync),
          probes
        });
      } catch (error: any) {
        res.status(500).json({ error: error.message });
      }
    }
  );

  router.post(
    '/admin/fiscal/confirm-correlatives',
    requirePermission('settings:fiscal_core', { alwaysEnforceAuth: true }),
    (req, res) => {
      try {
        const db = getDb();
        const adjustments = Array.isArray(req.body?.adjustments) ? req.body.adjustments : [];
        const reason = String(req.body?.reason || 'Verificación técnica post-restauración').trim().slice(0, 240);
        if (adjustments.length === 0) {
          return res.status(400).json({ error: 'Debes confirmar al menos una serie para levantar la cuarentena fiscal.' });
        }

        const changes: Array<{ series: string; prev: number; confirmed: number }> = [];
        const tx = db.transaction(() => {
          for (const adj of adjustments) {
            const seriesId = String(adj?.seriesId || '').trim();
            const confirmed = Number(adj?.confirmedCorrelative);
            const row = db.prepare('SELECT * FROM document_series WHERE id = ?').get(seriesId) as any;
            if (!row) {
              throw new Error(`Serie "${seriesId}" no encontrada.`);
            }
            const prev = Number(row.current_correlative || 0);
            if (!Number.isInteger(confirmed) || confirmed < prev) {
              throw new Error(
                `El correlativo confirmado para ${row.series} (${confirmed}) no puede ser menor al del backup (${prev}).`
              );
            }
            db.prepare('UPDATE document_series SET current_correlative = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(
              confirmed,
              seriesId
            );
            changes.push({ series: row.series, prev, confirmed });
          }

          db.prepare(
            "UPDATE fiscal_config SET needs_correlative_resync = 0, updated_at = CURRENT_TIMESTAMP WHERE id = 'current'"
          ).run();
        });
        tx();

        for (const ch of changes) {
          if (ch.confirmed > 0) {
            updateFiscalHighwater(ch.series, ch.confirmed);
          }
        }

        const actor = (req as express.Request & { user?: AuthUserPayload }).user;
        recordAuditEvent(db, {
          eventType: 'FISCAL_CORRELATIVE_RESYNCED',
          actorId: actor?.id,
          actorName: actor?.name,
          actorRole: actor?.role,
          ip: getClientIp(req),
          targetId: 'document_series',
          outcome: 'OK',
          metadata: { reason, changes }
        });

        const updatedConfig = db.prepare("SELECT * FROM fiscal_config WHERE id = 'current'").get();
        const updatedSeries = db.prepare('SELECT * FROM document_series ORDER BY doc_type ASC, series ASC').all() as any[];
        io.emit('fiscal:updated');
        res.json({
          success: true,
          config: mapFiscalRow(updatedConfig),
          series: updatedSeries.map(mapSeriesRow)
        });
      } catch (error: any) {
        res.status(400).json({ error: error.message });
      }
    }
  );

  router.post(
    '/admin/fiscal/test-connection',
    requirePermission('settings:technical_api', { alwaysEnforceAuth: true }),
    async (_req, res) => {
      try {
        const db = getDb();
        const cfg = db.prepare("SELECT * FROM fiscal_config WHERE id = 'current'").get() as any;
        if (!cfg) {
          return res.status(404).json({ error: 'Configuración fiscal no inicializada.' });
        }
        if (cfg.provider_code === 'NULL') {
          return res.json({
            ok: true,
            providerCode: 'NULL',
            environment: cfg.environment,
            message: 'Modo interno activo (NullProvider): no requiere conexión externa.'
          });
        }

        if (!cfg.api_token_encrypted) {
          return res.status(400).json({ error: 'Configura primero el Token API del proveedor.' });
        }

        const token = decryptSecret(cfg.api_token_encrypted);
        const baseUrl = resolveApiSunatBaseUrl(cfg.api_url || '', cfg.environment || 'SANDBOX');
        const started = Date.now();
        try {
          const resp = await fetch(`${baseUrl}/api/v3/status`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`
            },
            body: JSON.stringify({ documento: 'boleta', serie: 'B001', numero: 1 }),
            signal: AbortSignal.timeout(6000)
          });
          const latencyMs = Date.now() - started;
          if (resp.status === 401 || resp.status === 403) {
            return res.status(400).json({
              ok: false,
              status: resp.status,
              latencyMs,
              error: 'APISUNAT rechazó las credenciales (Token inválido o entorno incorrecto).'
            });
          }
          return res.json({
            ok: true,
            providerCode: cfg.provider_code,
            environment: cfg.environment,
            baseUrl,
            httpStatus: resp.status,
            latencyMs,
            message: `Conexión verificada con ${cfg.provider_code} (${cfg.environment}) en ${latencyMs}ms.`
          });
        } catch (netErr: any) {
          return res.status(502).json({
            ok: false,
            error: `No se pudo contactar a ${baseUrl}: ${netErr?.message || 'Timeout / sin internet'}`
          });
        }
      } catch (error: any) {
        res.status(500).json({ error: error.message });
      }
    }
  );

  return router;
}
