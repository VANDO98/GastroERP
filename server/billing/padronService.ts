import type Database from 'better-sqlite3-multiple-ciphers';
import { decryptSecret } from '../security/vaultService.js';

export type PadronProviderCode = 'LOCAL_ONLY' | 'APIS_NET_PE' | 'APIPERU_DEV';

export interface PadronLookupResult {
  found: boolean;
  cached: boolean;
  verified: boolean;
  docType: '1' | '6';
  docNumber: string;
  name: string;
  address: string;
  ubigeo?: string;
  status: string;
  condition: string;
  source: 'CACHE' | 'PADRON_API' | 'LOCAL_HISTORY' | 'NONE';
  offlineFallback?: boolean;
  message?: string;
}

/** Valida que el código Ubigeo corresponda exactamente a 6 dígitos numéricos. */
function sanitizeUbigeo(raw: unknown): string {
  const digits = String(raw || '').replace(/\D/g, '');
  return /^\d{6}$/.test(digits) ? digits : '';
}

const RUC_CACHE_MAX_AGE_DAYS = 90;

function isFreshRucCache(fetchedAt: string | null | undefined): boolean {
  if (!fetchedAt) return false;
  const parsed = Date.parse(String(fetchedAt).includes('T') ? String(fetchedAt) : `${fetchedAt}Z`);
  if (!Number.isFinite(parsed)) return false;
  const ageDays = (Date.now() - parsed) / 86_400_000;
  return ageDays <= RUC_CACHE_MAX_AGE_DAYS;
}

/**
 * Inserta o actualiza un cliente/contribuyente en la caché SQLite `fiscal_directory`.
 * Protege los registros marcados como `verified = 1` para que nunca sean sobrescritos
 * por datos digitados manualmente (`verified = false`).
 */
export function upsertFiscalDirectoryEntry(
  db: Database.Database,
  entry: {
    docType: '1' | '6';
    docNumber: string;
    name: string;
    address?: string;
    ubigeo?: string;
    status?: string;
    condition?: string;
    source: 'PADRON_API' | 'MANUAL';
    verified: boolean;
  }
): void {
  const docType = entry.docType;
  const docNumber = String(entry.docNumber || '').trim();
  const name = String(entry.name || '').trim();
  const address = String(entry.address || '').trim();
  const ubigeo = sanitizeUbigeo(entry.ubigeo);
  if (!name || name.toUpperCase() === 'CLIENTES VARIOS' || docNumber === '00000000') return;
  if (docType === '1' && !/^\d{8}$/.test(docNumber)) return;
  if (docType === '6' && !/^\d{11}$/.test(docNumber)) return;

  const existing = db
    .prepare('SELECT verified, name, address FROM fiscal_directory WHERE doc_type = ? AND doc_number = ?')
    .get(docType, docNumber) as { verified: number; name: string; address: string } | undefined;

  if (existing) {
    if (existing.verified === 1 && !entry.verified) {
      // Nunca pisar un nombre verificado por RENIEC/SUNAT con tipeo manual
      return;
    }
    db.prepare(`
      UPDATE fiscal_directory
      SET name = ?,
          address = COALESCE(NULLIF(?, ''), address),
          ubigeo = COALESCE(NULLIF(?, ''), ubigeo),
          status = COALESCE(NULLIF(?, ''), status),
          condition = COALESCE(NULLIF(?, ''), condition),
          source = ?,
          verified = ?,
          fetched_at = CASE WHEN ? = 1 THEN CURRENT_TIMESTAMP ELSE fetched_at END,
          updated_at = CURRENT_TIMESTAMP
      WHERE doc_type = ? AND doc_number = ?
    `).run(
      name,
      address,
      ubigeo,
      String(entry.status || '').trim(),
      String(entry.condition || '').trim(),
      entry.source,
      entry.verified ? 1 : 0,
      entry.verified ? 1 : 0,
      docType,
      docNumber
    );
    return;
  }

  db.prepare(`
    INSERT INTO fiscal_directory
    (doc_type, doc_number, name, address, ubigeo, status, condition, source, verified, fetched_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
  `).run(
    docType,
    docNumber,
    name,
    address,
    ubigeo,
    String(entry.status || '').trim(),
    String(entry.condition || '').trim(),
    entry.source,
    entry.verified ? 1 : 0
  );
}

function normalizeFullName(parts: Array<unknown>): string {
  return parts
    .map(p => String(p || '').trim())
    .filter(Boolean)
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
}

async function fetchFromApisNetPe(
  docType: '1' | '6',
  docNumber: string,
  token: string
): Promise<{ name: string; address: string; ubigeo: string; status: string; condition: string }> {
  const url =
    docType === '1'
      ? `https://api.apis.net.pe/v2/reniec/dni?numero=${encodeURIComponent(docNumber)}`
      : `https://api.apis.net.pe/v2/sunat/ruc?numero=${encodeURIComponent(docNumber)}`;

  const resp = await fetch(url, {
    method: 'GET',
    headers: {
      Accept: 'application/json',
      Authorization: `Bearer ${token}`
    },
    signal: AbortSignal.timeout(5000)
  });

  const data = (await resp.json().catch(() => ({}))) as any;
  if (!resp.ok) {
    throw new Error(data?.message || data?.error || `Padrón respondió HTTP ${resp.status}`);
  }

  if (docType === '1') {
    const fullName =
      String(data?.nombreCompleto || '').trim() ||
      normalizeFullName([data?.nombres, data?.apellidoPaterno, data?.apellidoMaterno]);
    if (!fullName) throw new Error('DNI no encontrado en padrón RENIEC.');
    return { name: fullName, address: '', ubigeo: '', status: 'ACTIVO', condition: 'HABIDO' };
  }

  const razon = String(data?.razonSocial || data?.nombre || '').trim();
  if (!razon) throw new Error('RUC no encontrado en padrón SUNAT.');
  const address = String(data?.direccion || '').trim();
  return {
    name: razon,
    address: address && address !== '-' ? address : '',
    ubigeo: sanitizeUbigeo(data?.ubigeo),
    status: String(data?.estado || '').trim(),
    condition: String(data?.condicion || '').trim()
  };
}

async function fetchFromApiPeruDev(
  docType: '1' | '6',
  docNumber: string,
  token: string
): Promise<{ name: string; address: string; ubigeo: string; status: string; condition: string }> {
  const url = docType === '1' ? 'https://apiperu.dev/api/dni' : 'https://apiperu.dev/api/ruc';
  const bodyPayload = docType === '1' ? { dni: docNumber } : { ruc: docNumber };

  const resp = await fetch(url, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`
    },
    body: JSON.stringify(bodyPayload),
    signal: AbortSignal.timeout(5000)
  });

  const json = (await resp.json().catch(() => ({}))) as any;
  if (!resp.ok || json?.success === false) {
    throw new Error(json?.message || `Padrón respondió HTTP ${resp.status}`);
  }

  const d = json?.data || {};
  if (docType === '1') {
    const fullName =
      String(d?.nombre_completo || '').trim() ||
      normalizeFullName([d?.nombres, d?.apellido_paterno, d?.apellido_materno]);
    if (!fullName) throw new Error('DNI no encontrado en padrón RENIEC.');
    return { name: fullName, address: '', ubigeo: '', status: 'ACTIVO', condition: 'HABIDO' };
  }

  const razon = String(d?.nombre_o_razon_social || '').trim();
  if (!razon) throw new Error('RUC no encontrado en padrón SUNAT.');
  const address = String(d?.direccion_completa || d?.direccion || '').trim();
  return {
    name: razon,
    address: address && address !== '-' ? address : '',
    ubigeo: sanitizeUbigeo(d?.ubigeo_sunat || d?.ubigeo),
    status: String(d?.estado || '').trim(),
    condition: String(d?.condicion || '').trim()
  };
}

function findInLocalHistory(
  db: Database.Database,
  docType: '1' | '6',
  docNumber: string
): { name: string; address: string } | null {
  const edoc = db
    .prepare(`
      SELECT customer_name, customer_address
      FROM electronic_documents
      WHERE customer_doc_type = ? AND customer_doc_number = ? AND customer_name != 'CLIENTES VARIOS'
      ORDER BY created_at DESC LIMIT 1
    `)
    .get(docType, docNumber) as { customer_name: string; customer_address: string } | undefined;

  if (edoc?.customer_name) {
    return {
      name: String(edoc.customer_name).trim(),
      address: String(edoc.customer_address || '').trim()
    };
  }

  if (docType === '6') {
    const supRows = db.prepare('SELECT data FROM suppliers').all() as Array<{ data: string }>;
    for (const r of supRows) {
      try {
        const s = JSON.parse(r.data);
        if (String(s?.ruc || '').trim() === docNumber && s?.name) {
          return {
            name: String(s.name).trim(),
            address: String(s.address || '').trim()
          };
        }
      } catch {
        // ignorar proveedor malformado
      }
    }
  }

  return null;
}

/**
 * Sistema híbrido de consulta DNI (8 dígitos) / RUC (11 dígitos):
 * 1) Caché SQLite verificada (`fiscal_directory`) para ahorrar cuota externa y funcionar offline.
 * 2) Proveedor externo configurado (`APIS_NET_PE` o `APIPERU_DEV`) si no existe en caché verificada o `forceRefresh`.
 * 3) Fallback seguro al historial local sin bloquear jamás el cobro en POS.
 */
export async function lookupCustomerDocument(
  db: Database.Database,
  params: { docType: '1' | '6'; docNumber: string; forceRefresh?: boolean }
): Promise<PadronLookupResult> {
  const docType = params.docType;
  const docNumber = String(params.docNumber || '').trim();

  if (docType === '1' && !/^\d{8}$/.test(docNumber)) {
    return {
      found: false,
      cached: false,
      verified: false,
      docType,
      docNumber,
      name: '',
      address: '',
      ubigeo: '',
      status: '',
      condition: '',
      source: 'NONE',
      message: 'El DNI debe tener exactamente 8 dígitos numéricos.'
    };
  }
  if (docType === '6' && !/^\d{11}$/.test(docNumber)) {
    return {
      found: false,
      cached: false,
      verified: false,
      docType,
      docNumber,
      name: '',
      address: '',
      ubigeo: '',
      status: '',
      condition: '',
      source: 'NONE',
      message: 'El RUC debe tener exactamente 11 dígitos numéricos.'
    };
  }

  const cachedRow = db
    .prepare('SELECT * FROM fiscal_directory WHERE doc_type = ? AND doc_number = ?')
    .get(docType, docNumber) as any;

  // Capa 1: Caché verificada vigente (DNI permanente, RUC hasta 90 días)
  if (!params.forceRefresh && cachedRow && cachedRow.verified === 1) {
    const cacheStillFresh = docType === '1' || isFreshRucCache(cachedRow.fetched_at);
    if (cacheStillFresh) {
      return {
        found: true,
        cached: true,
        verified: true,
        docType,
        docNumber,
        name: String(cachedRow.name || ''),
        address: String(cachedRow.address || ''),
        ubigeo: sanitizeUbigeo(cachedRow.ubigeo),
        status: String(cachedRow.status || ''),
        condition: String(cachedRow.condition || ''),
        source: 'CACHE',
        message: 'Obtenido desde caché verificada en BD (0 consultas externas).'
      };
    }
  }

  // Capa 2: Consulta al padrón online si Master Tech configuró proveedor + token
  const cfg = db
    .prepare("SELECT padron_provider, padron_token_encrypted FROM fiscal_config WHERE id = 'current'")
    .get() as { padron_provider?: string; padron_token_encrypted?: string } | undefined;

  const provider = String(cfg?.padron_provider || 'LOCAL_ONLY').toUpperCase() as PadronProviderCode;
  let plainToken = '';
  if (cfg?.padron_token_encrypted) {
    try {
      plainToken = decryptSecret(cfg.padron_token_encrypted);
    } catch {
      plainToken = '';
    }
  }

  let onlineError = '';
  if ((provider === 'APIS_NET_PE' || provider === 'APIPERU_DEV') && plainToken) {
    try {
      const apiData =
        provider === 'APIS_NET_PE'
          ? await fetchFromApisNetPe(docType, docNumber, plainToken)
          : await fetchFromApiPeruDev(docType, docNumber, plainToken);

      upsertFiscalDirectoryEntry(db, {
        docType,
        docNumber,
        name: apiData.name,
        address: apiData.address,
        ubigeo: apiData.ubigeo,
        status: apiData.status,
        condition: apiData.condition,
        source: 'PADRON_API',
        verified: true
      });

      return {
        found: true,
        cached: false,
        verified: true,
        docType,
        docNumber,
        name: apiData.name,
        address: apiData.address,
        ubigeo: apiData.ubigeo,
        status: apiData.status,
        condition: apiData.condition,
        source: 'PADRON_API',
        message: 'Verificado con padrón RENIEC/SUNAT y guardado en caché local.'
      };
    } catch (err: any) {
      onlineError = err?.message || 'Sin conexión al padrón oficial.';
    }
  }

  // Capa 3: Fallback a caché previa (aunque no estuviera verificada o superara 90 días) o historial local
  if (cachedRow?.name) {
    return {
      found: true,
      cached: true,
      verified: cachedRow.verified === 1,
      docType,
      docNumber,
      name: String(cachedRow.name || ''),
      address: String(cachedRow.address || ''),
      ubigeo: sanitizeUbigeo(cachedRow.ubigeo),
      status: String(cachedRow.status || ''),
      condition: String(cachedRow.condition || ''),
      source: cachedRow.verified === 1 ? 'CACHE' : 'LOCAL_HISTORY',
      offlineFallback: Boolean(onlineError),
      message: onlineError
        ? `Usando registro guardado en BD (${onlineError})`
        : 'Obtenido desde historial local guardado en BD.'
    };
  }

  const history = findInLocalHistory(db, docType, docNumber);
  if (history) {
    return {
      found: true,
      cached: true,
      verified: false,
      docType,
      docNumber,
      name: history.name,
      address: history.address,
      ubigeo: '',
      status: '',
      condition: '',
      source: 'LOCAL_HISTORY',
      offlineFallback: Boolean(onlineError),
      message: 'Obtenido desde comprobantes o proveedores previos en BD.'
    };
  }

  return {
    found: false,
    cached: false,
    verified: false,
    docType,
    docNumber,
    name: '',
    address: '',
    ubigeo: '',
    status: '',
    condition: '',
    source: 'NONE',
    offlineFallback: provider === 'LOCAL_ONLY' || Boolean(onlineError),
    message: onlineError
      ? `No se pudo consultar el padrón (${onlineError}). Ingresa el nombre manualmente.`
      : provider === 'LOCAL_ONLY'
      ? 'Documento nuevo en BD local. Configura un padrón en Fiscal & SUNAT para autocompletar clientes nuevos.'
      : 'Documento no encontrado. Ingresa el nombre manualmente.'
  };
}
