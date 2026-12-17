import type Database from 'better-sqlite3-multiple-ciphers';
import { decryptSecret } from '../security/vaultService.js';
import { BillingError } from './BillingOrchestrator.js';
import { parseFiscalFeatureFlags } from './types.js';

const APISUNAT_V1_DEFAULT_BASE = 'https://dev.apisunat.pe';

function getAuthorizedContext(db: Database.Database, requireFeatureFlag = true): {
  baseUrl: string;
  token: string;
  providerCode: string;
} {
  const cfg = db.prepare("SELECT * FROM fiscal_config WHERE id = 'current'").get() as any;
  if (!cfg) {
    throw new BillingError('Configuración fiscal no inicializada.', 500);
  }
  const flags = parseFiscalFeatureFlags(cfg.feature_flags);
  if (requireFeatureFlag && !flags.enableSireAndQueries) {
    throw new BillingError(
      'Las herramientas SIRE, Consulta Individual SUNAT y Tipo de Cambio SBS están desactivadas. Soporte Técnico puede habilitarlas en Fiscal & SUNAT.',
      403
    );
  }
  if (!cfg.api_token_encrypted) {
    throw new BillingError('Falta configurar el Token API de APISUNAT en Fiscal & SUNAT.', 400);
  }
  const token = decryptSecret(cfg.api_token_encrypted);
  if (!token) {
    throw new BillingError('No se pudo descifrar el Token API de APISUNAT.', 400);
  }
  return {
    baseUrl: APISUNAT_V1_DEFAULT_BASE,
    token,
    providerCode: String(cfg.provider_code || 'NULL')
  };
}

/**
 * Consulta Tipo de Cambio oficial SBS mediante APISUNAT v1 (`/api/v1/exchange-rate/sbs`).
 */
export async function fetchSbsExchangeRate(db: Database.Database, date?: string) {
  const { baseUrl, token } = getAuthorizedContext(db, true);
  const qs = date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? `?date=${encodeURIComponent(date)}` : '';
  const resp = await fetch(`${baseUrl}/api/v1/exchange-rate/sbs${qs}`, {
    method: 'GET',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`
    },
    signal: AbortSignal.timeout(6000)
  });
  const json = (await resp.json().catch(() => ({}))) as any;
  if (!resp.ok || json?.success === false) {
    throw new BillingError(json?.message || `No se pudo consultar Tipo de Cambio SBS (HTTP ${resp.status}).`, 502);
  }
  return {
    message: json?.message || 'Tipo de cambio obtenido correctamente',
    rates: json?.payload || {}
  };
}

/**
 * Consulta individual de un comprobante en SUNAT para prellenar facturas de compra (`/api/v1/sunat/documento`).
 */
export async function lookupSunatDocument(
  db: Database.Database,
  params: { docType: '01' | '03' | '07' | '08'; rucEmisor: string; series: string; number: string | number }
) {
  const { baseUrl, token } = getAuthorizedContext(db, true);
  const rucEmisor = String(params.rucEmisor || '').trim();
  const series = String(params.series || '').trim().toUpperCase();
  const numero = String(params.number || '').trim();
  if (!/^\d{11}$/.test(rucEmisor)) {
    throw new BillingError('El RUC del emisor debe tener 11 dígitos.', 400);
  }
  if (!/^[A-Z0-9]{4}$/.test(series) || !/^\d{1,8}$/.test(numero)) {
    throw new BillingError('Serie (4 caracteres) y número correlativo válidos son requeridos.', 400);
  }

  const resp = await fetch(`${baseUrl}/api/v1/sunat/documento`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`
    },
    body: JSON.stringify({
      tipo_documento: params.docType || '01',
      ruc_emisor: rucEmisor,
      serie: series,
      numero
    }),
    signal: AbortSignal.timeout(8000)
  });
  const json = (await resp.json().catch(() => ({}))) as any;
  if (!resp.ok || json?.success === false) {
    throw new BillingError(json?.message || `No se encontró el comprobante en SUNAT (HTTP ${resp.status}).`, 400);
  }
  return {
    message: json?.message || 'Comprobante obtenido correctamente',
    document: json?.payload || null
  };
}

function addNormalizedDocVariants(targetSet: Set<string>, serie: string, numRaw: string) {
  const s = String(serie || '').trim().toUpperCase();
  const n = String(numRaw || '').trim().toUpperCase();
  if (!s || !n) return;
  targetSet.add(`${s}-${n}`);
  targetSet.add(`${s}-${n.padStart(6, '0')}`);
  const parsedInt = Number.parseInt(n, 10);
  if (Number.isFinite(parsedInt)) {
    targetSet.add(`${s}-${parsedInt}`);
  }
}

function matchesPeriodDate(rawDate: string | undefined | null, year: string, month: string): boolean {
  const d = String(rawDate || '').trim();
  if (!d) return false;
  if (d.startsWith(`${year}-${month}`)) return true;
  const dmyMatch = d.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
  if (dmyMatch) {
    return dmyMatch[3] === year && dmyMatch[2] === month;
  }
  return false;
}

/**
 * Consulta Reporte SIRE Ventas (RVIE) o Compras (RCE) en APISUNAT v1 y realiza
 * conciliación bidireccional contra los registros del ERP (SUNAT <-> ERP).
 */
export async function fetchSireReportWithReconciliation(
  db: Database.Database,
  params: { kind: 'rvie' | 'rce'; period: string; page?: number }
) {
  const { baseUrl, token } = getAuthorizedContext(db, true);
  const period = String(params.period || '').trim();
  if (!/^\d{6}$/.test(period)) {
    throw new BillingError('El período SIRE debe tener formato YYYYMM (ej. 202612).', 400);
  }
  const page = Math.max(1, Number(params.page || 1));
  const endpoint = `${baseUrl}/api/v1/sunat/${params.kind}?period=${encodeURIComponent(period)}&page=${page}`;

  const resp = await fetch(endpoint, {
    method: 'GET',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`
    },
    signal: AbortSignal.timeout(9000)
  });
  const json = (await resp.json().catch(() => ({}))) as any;
  if (!resp.ok || json?.success === false) {
    throw new BillingError(json?.message || `Error consultando SIRE ${params.kind.toUpperCase()} (HTTP ${resp.status}).`, 502);
  }

  const payload = json?.payload || {};
  const sunatItems: any[] = Array.isArray(payload.items) ? payload.items : [];

  const sunatKeys = new Set<string>();
  sunatItems.forEach(it => {
    const det = it?.detalle || it || {};
    const serie = String(det.serie || it.serie || '').trim();
    const numRaw = String(det.numero || it.numero || '').trim();
    addNormalizedDocVariants(sunatKeys, serie, numRaw);
  });

  const year = period.slice(0, 4);
  const month = period.slice(4, 6);
  const monthPrefix = `${year}-${month}`;

  // Conciliar RVIE contra electronic_documents locales, o RCE contra purchase_invoices locales
  const localNumbers = new Set<string>();
  const localMonthRecords: Array<{
    fullNumber: string;
    issueDate: string;
    thirdParty: string;
    total: number;
    status: string;
    keys: string[];
  }> = [];

  if (params.kind === 'rvie') {
    const rows = db
      .prepare(
        "SELECT full_number, series, correlative, issue_date, customer_name, total_amount, status FROM electronic_documents WHERE doc_type != '00' AND issue_date LIKE ?"
      )
      .all(`${monthPrefix}%`) as Array<{
      full_number: string;
      series: string;
      correlative: number;
      issue_date: string;
      customer_name: string;
      total_amount: number;
      status: string;
    }>;
    for (const r of rows) {
      const keysSet = new Set<string>();
      addNormalizedDocVariants(keysSet, r.series, String(r.correlative));
      const fullUpper = String(r.full_number || '').trim().toUpperCase();
      if (fullUpper) keysSet.add(fullUpper);
      keysSet.forEach(k => localNumbers.add(k));
      localMonthRecords.push({
        fullNumber: r.full_number,
        issueDate: r.issue_date || '',
        thirdParty: r.customer_name || 'CLIENTES VARIOS',
        total: Number(r.total_amount || 0),
        status: r.status || '',
        keys: Array.from(keysSet)
      });
    }
  } else {
    const rows = db
      .prepare('SELECT series, number, purchase_date, register_date, supplier, total, status, data FROM purchase_invoices')
      .all() as Array<{
      series?: string;
      number?: string;
      purchase_date?: string;
      register_date?: string;
      supplier?: string;
      total?: number;
      status?: string;
      data: string;
    }>;
    for (const r of rows) {
      let parsed: any = {};
      try {
        parsed = JSON.parse(r.data);
      } catch {
        parsed = {};
      }
      const s = String(r.series || parsed?.series || '').trim().toUpperCase();
      const n = String(r.number || parsed?.number || parsed?.invoiceNumber || parsed?.documentNumber || '')
        .trim()
        .toUpperCase();
      const keysSet = new Set<string>();
      if (s && n) {
        addNormalizedDocVariants(keysSet, s, n);
      } else if (n) {
        keysSet.add(n);
      }
      keysSet.forEach(k => localNumbers.add(k));

      const effectiveDate = String(r.purchase_date || parsed?.purchaseDate || r.register_date || parsed?.registerDate || '');
      if (matchesPeriodDate(effectiveDate, year, month) && String(r.status || 'Activo').toLowerCase() !== 'anulado') {
        localMonthRecords.push({
          fullNumber: s && n ? `${s}-${n}` : n || 'S/N',
          issueDate: effectiveDate.slice(0, 10),
          thirdParty: String(r.supplier || parsed?.supplier || '—'),
          total: Number(r.total ?? parsed?.total ?? 0),
          status: String(r.status || 'Activo'),
          keys: Array.from(keysSet)
        });
      }
    }
  }

  const reconciled = sunatItems.map(it => {
    const det = it?.detalle || it || {};
    const serie = String(det.serie || it.serie || '').toUpperCase();
    const numRaw = String(det.numero || it.numero || '').trim();
    const candidateKeys = new Set<string>();
    addNormalizedDocVariants(candidateKeys, serie, numRaw);
    let matchedInErp = false;
    for (const k of candidateKeys) {
      if (localNumbers.has(k)) {
        matchedInErp = true;
        break;
      }
    }
    const padded = numRaw ? `${serie}-${numRaw.padStart(6, '0')}` : '';
    const plain = numRaw ? `${serie}-${numRaw}` : '';
    return {
      raw: it,
      fullNumber: padded || plain || '-',
      matchedInErp
    };
  });

  const missingInSunat = localMonthRecords
    .filter(rec => !rec.keys.some(k => sunatKeys.has(k)))
    .map(({ fullNumber, issueDate, thirdParty, total, status }) => ({
      fullNumber,
      issueDate,
      thirdParty,
      total,
      status
    }));

  return {
    kind: params.kind,
    period,
    paginate: payload.paginate || null,
    summary: {
      totalSunat: reconciled.length,
      totalErpMonth: localMonthRecords.length,
      matchedCount: reconciled.filter(x => x.matchedInErp).length,
      missingInErpCount: reconciled.filter(x => !x.matchedInErp).length,
      missingInSunatCount: missingInSunat.length
    },
    items: reconciled,
    missingInSunat
  };
}
