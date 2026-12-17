import { io } from 'socket.io-client';

// Detecta automáticamente la IP del host desde el navegador del dispositivo (PC, Tablet o Móvil)
const serverHost = window.location.hostname || 'localhost';
const DEV_FRONTEND_PORT = String(import.meta.env.VITE_PORT || '5180');
const API_PORT = String(import.meta.env.VITE_API_PORT || '3080');
const isViteDevProxy = import.meta.env.DEV || window.location.port === DEV_FRONTEND_PORT;

export const API_URL = isViteDevProxy ? '/api' : `http://${serverHost}:${API_PORT}/api`;
export const SOCKET_URL = isViteDevProxy ? undefined : `http://${serverHost}:${API_PORT}`;
export const AUTH_TOKEN_KEY = 'gastro_auth_token';

// Purgar cualquier token heredado de sessionStorage (las sesiones ahora viajan en cookie HttpOnly)
try {
  sessionStorage.removeItem(AUTH_TOKEN_KEY);
} catch {
  // ignorar entornos sin sessionStorage
}

export function setAuthToken(_token: string | null) {
  try {
    sessionStorage.removeItem(AUTH_TOKEN_KEY);
  } catch {
    // ignore storage failures
  }
}

export const socket = io(SOCKET_URL || undefined, {
  autoConnect: true,
  reconnection: true,
  reconnectionAttempts: Infinity,
  reconnectionDelay: 1000,
  withCredentials: true
});

export function reconnectSocketWithToken() {
  if (socket.connected) {
    socket.disconnect();
  }
  socket.connect();
}

export async function apiFetch<T = any>(path: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers || {});
  if (options.body !== undefined && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (!headers.has('X-Requested-With')) {
    headers.set('X-Requested-With', 'GastroERP');
  }

  const res = await fetch(`${API_URL}${path}`, {
    ...options,
    credentials: 'include',
    headers
  });

  if (!res.ok) {
    let errMsg = `Error HTTP ${res.status}`;
    let errCode = '';
    try {
      const data = await res.json();
      if (data && typeof data.error === 'string' && data.error.trim()) {
        errMsg = data.error;
      }
      if (data && typeof data.code === 'string') {
        errCode = data.code;
      }
    } catch {
      // keep default HTTP status message
    }
    if ((res.status === 503 || errCode === 'VAULT_LOCKED') && typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('gastro:vault-locked', { detail: { message: errMsg } }));
    }
    if (res.status === 401 && typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('gastro:unauthorized', { detail: { message: errMsg } }));
    }
    const err = new Error(errMsg) as Error & { status?: number; code?: string };
    err.status = res.status;
    err.code = errCode;
    throw err;
  }

  const contentType = res.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    return (await res.json()) as T;
  }
  return undefined as T;
}

export interface VaultStatusResponse {
  initialized: boolean;
  unlocked: boolean;
  hasPlainDb: boolean;
  lockedOutSeconds: number;
  isLocalClient: boolean;
}

export async function fetchVaultStatus() {
  return apiFetch<VaultStatusResponse>('/vault/status');
}

export async function setupVaultApi(masterPassword: string) {
  return apiFetch<{
    success: boolean;
    recoveryCode: string;
    migratedFromPlain: boolean;
    backupFolder: string | null;
  }>('/vault/setup', {
    method: 'POST',
    body: JSON.stringify({ masterPassword })
  });
}

export async function unlockVaultApi(secret: string, mode: 'master' | 'recovery') {
  return apiFetch<{ success: boolean; alreadyUnlocked?: boolean }>('/vault/unlock', {
    method: 'POST',
    body: JSON.stringify({ secret, mode })
  });
}

export async function lockVaultApi() {
  return apiFetch<{ success: boolean }>('/vault/lock', { method: 'POST' });
}

export async function rotateVaultPasswordApi(
  currentSecret: string,
  mode: 'master' | 'recovery',
  newPassword: string
) {
  return apiFetch<{ success: boolean }>('/vault/rotate-password', {
    method: 'POST',
    body: JSON.stringify({ currentSecret, mode, newPassword })
  });
}

export async function resetAdminPinWithVaultApi(masterPassword: string, newPin: string) {
  return apiFetch<{ success: boolean; adminName: string }>('/vault/reset-admin-pin', {
    method: 'POST',
    body: JSON.stringify({ masterPassword, newPin })
  });
}

export interface LoginStaffOption {
  id: string;
  name: string;
  role: 'master_tech' | 'admin' | 'caja' | 'mozo' | 'barra';
}

export async function fetchAuthStatus() {
  return apiFetch<{
    requireAuth: boolean;
    authenticated: boolean;
    hasDefaultDemoPins?: boolean;
    loginUsers?: LoginStaffOption[];
    user: { id: string; name: string; role: 'master_tech' | 'admin' | 'caja' | 'mozo' | 'barra' } | null;
  }>('/auth/status');
}

export async function loginWithPinApi(userId: string, pin: string) {
  return apiFetch<{
    authenticated: boolean;
    isDemoPin?: boolean;
    user: { id: string; name: string; role: 'master_tech' | 'admin' | 'caja' | 'mozo' | 'barra' };
  }>('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ userId, pin })
  });
}

export async function logoutApi() {
  return apiFetch<{ success: boolean }>('/auth/logout', { method: 'POST' });
}

export async function fetchAuthSessionsApi() {
  return apiFetch<
    Array<{
      jti: string;
      userId: string;
      userName: string;
      role: string;
      ip: string;
      userAgent: string;
      createdAt: string;
      lastSeenAt: string;
      isCurrent: boolean;
    }>
  >('/auth/sessions');
}

export async function revokeAllSessionsApi(keepCurrent = true) {
  return apiFetch<{ success: boolean }>('/auth/sessions/revoke-all', {
    method: 'POST',
    body: JSON.stringify({ keepCurrent })
  });
}

export async function revokeSessionByJtiApi(jti: string) {
  return apiFetch<{ success: boolean; revokedCurrent?: boolean }>(
    `/auth/sessions/${encodeURIComponent(jti)}/revoke`,
    { method: 'POST' }
  );
}

export async function fetchSecurityAuditLogsApi(options: { limit?: number; eventType?: string } = {}) {
  const params = new URLSearchParams();
  if (options.limit) params.set('limit', String(options.limit));
  if (options.eventType) params.set('eventType', options.eventType);
  const qs = params.toString() ? `?${params.toString()}` : '';
  return apiFetch<
    Array<{
      id: number;
      createdAt: string;
      eventType: string;
      actorId: string | null;
      actorName: string | null;
      actorRole: string | null;
      ip: string | null;
      targetId: string | null;
      outcome: string;
      metadata: Record<string, unknown>;
    }>
  >(`/security/audit-logs${qs}`);
}

export async function fetchBootstrap() {
  try {
    return await apiFetch('/bootstrap');
  } catch (err: any) {
    if (
      err?.status === 401 ||
      err?.status === 403 ||
      err?.status === 503 ||
      err?.code === 'VAULT_LOCKED' ||
      (err?.message && (err.message.includes('401') || err.message.includes('PIN') || err.message.includes('bóveda')))
    ) {
      throw err;
    }
    console.warn(`[apiService] Intento vía API_URL falló, probando puerto ${API_PORT} directo...`, err);
  }

  const directUrl = `http://${serverHost}:${API_PORT}/api/bootstrap`;
  const resDirect = await fetch(directUrl, {
    credentials: 'include',
    headers: { 'X-Requested-With': 'GastroERP' }
  });
  if (!resDirect.ok) {
    if (resDirect.status === 503 && typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('gastro:vault-locked'));
    }
    if (resDirect.status === 401 && typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('gastro:unauthorized'));
    }
    throw new Error(`Error al conectar con la base de datos central en el puerto ${API_PORT}`);
  }
  return resDirect.json();
}

export async function saveCompanyConfig(config: any) {
  return apiFetch('/company-config', { method: 'POST', body: JSON.stringify(config) });
}

export async function saveMenuConfig(menu: any) {
  return apiFetch('/menu-config', { method: 'POST', body: JSON.stringify(menu) });
}

export async function toggleProductActiveApi(productId: string, isActive: boolean) {
  return apiFetch<{ success: boolean; productId: string; isActive: boolean }>(
    `/menu-config/products/${encodeURIComponent(productId)}/active`,
    {
      method: 'PATCH',
      body: JSON.stringify({ isActive })
    }
  );
}

export async function saveIngredients(ingredients: any[]) {
  return apiFetch('/ingredients', { method: 'POST', body: JSON.stringify(ingredients) });
}

export async function saveTables(tables: any[]) {
  return apiFetch('/tables', {
    method: 'POST',
    headers: { 'x-socket-id': socket.id || '' },
    body: JSON.stringify(tables)
  });
}

export async function patchTable(table: any) {
  return apiFetch(`/tables/${encodeURIComponent(table.tableId)}`, {
    method: 'PATCH',
    headers: { 'x-socket-id': socket.id || '' },
    body: JSON.stringify(table)
  });
}

export async function saveOrder(order: any) {
  return apiFetch('/orders', { method: 'POST', body: JSON.stringify(order) });
}

export async function saveInvoice(invoice: any) {
  return apiFetch('/invoices', { method: 'POST', body: JSON.stringify(invoice) });
}

export async function saveSuppliers(suppliers: any[]) {
  return apiFetch('/suppliers', { method: 'POST', body: JSON.stringify(suppliers) });
}

export async function saveWaste(waste: any) {
  return apiFetch('/wastes', { method: 'POST', body: JSON.stringify(waste) });
}

export async function saveProductionOrder(op: any) {
  return apiFetch('/production-orders', { method: 'POST', body: JSON.stringify(op) });
}

export async function deleteProductionOrderApi(id: string) {
  return apiFetch(`/production-orders/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export async function saveTablesConfig(tablesConfig: any) {
  return apiFetch('/tables-config', { method: 'POST', body: JSON.stringify(tablesConfig) });
}

export async function saveToppingsMaster(toppings: any[]) {
  return apiFetch('/toppings-master', { method: 'POST', body: JSON.stringify(toppings) });
}

export async function savePurchaseOrders(orders: any[]) {
  return apiFetch('/purchase-orders', { method: 'POST', body: JSON.stringify(orders) });
}

export async function saveCombos(combos: any[]) {
  return apiFetch('/combos', { method: 'POST', body: JSON.stringify(combos) });
}

export async function saveCustomCategories(categories: string[]) {
  return apiFetch('/custom-categories', { method: 'POST', body: JSON.stringify(categories) });
}

export async function fetchIngredientCategories() {
  return apiFetch('/ingredient-categories');
}

export async function saveIngredientCategory(category: any) {
  return apiFetch('/ingredient-categories', { method: 'POST', body: JSON.stringify(category) });
}

export async function updateIngredientCategoryApi(id: string, category: any) {
  return apiFetch(`/ingredient-categories/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body: JSON.stringify(category)
  });
}

export async function deleteIngredientCategoryApi(id: string) {
  return apiFetch(`/ingredient-categories/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export async function fetchAuthUsers() {
  return apiFetch<Array<{ id: string; name: string; role: LoginStaffOption['role']; isActive: boolean }>>(
    '/auth/users'
  );
}

export async function saveAuthUserApi(payload: {
  id?: string;
  name: string;
  role: LoginStaffOption['role'];
  pin?: string;
  isActive?: boolean;
}) {
  return apiFetch('/auth/users', { method: 'POST', body: JSON.stringify(payload) });
}

export async function deleteAuthUserApi(id: string) {
  return apiFetch(`/auth/users/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export async function saveAuthConfigApi(requireAuth: boolean) {
  return apiFetch('/auth/config', { method: 'POST', body: JSON.stringify({ requireAuth }) });
}

export async function createSqliteBackupApi() {
  return apiFetch<{ success: boolean; fileName: string; sizeBytes: number; createdAt: string }>('/backup', {
    method: 'POST'
  });
}

export async function listSqliteBackupsApi() {
  return apiFetch<Array<{ fileName: string; sizeBytes: number; createdAt: string }>>('/backup/list');
}

export async function saveCashShiftApi(shift: any) {
  return apiFetch('/cash-shifts', { method: 'POST', body: JSON.stringify(shift) });
}

// =========================================================================
// FACTURACIÓN ELECTRÓNICA SUNAT, ADMINISTRACIÓN FISCAL Y RESPALDOS
// =========================================================================

export type FiscalDocType = '00' | '01' | '03' | '07' | '08';
export type AllSeriesDocType = FiscalDocType | '09';
export type BillingMode = 'INTERNAL_ONLY' | 'HYBRID' | 'STRICT_FISCAL';
export type BillingProviderCode = 'NULL' | 'APISUNAT';
export type PadronProviderCode = 'LOCAL_ONLY' | 'APIS_NET_PE' | 'APIPERU_DEV';
export type FiscalEnvironment = 'SANDBOX' | 'PRODUCTION';
export type TaxRegime = 'GENERAL' | 'MYPE_RESTAURANTE' | 'NRUS';
export type TaxAffectationCode = '10' | '20' | '30' | '21';

export interface FiscalFeatureFlags {
  enableFreeAndExempt: boolean;
  enableCreditAndDebitNote: boolean;
  enableCorporateBilling: boolean;
  enableDispatchGuides: boolean;
  enableSireAndQueries: boolean;
}

export const DEFAULT_FISCAL_FEATURE_FLAGS: FiscalFeatureFlags = {
  enableFreeAndExempt: false,
  enableCreditAndDebitNote: false,
  enableCorporateBilling: false,
  enableDispatchGuides: false,
  enableSireAndQueries: false
};
export type ElectronicDocStatus =
  | 'LOCAL_ONLY'
  | 'PENDING_SEND'
  | 'SENT_PSE'
  | 'ACCEPTED'
  | 'OBSERVED'
  | 'REJECTED'
  | 'VOID_PENDING'
  | 'VOIDED_NC'
  | 'CONVERTED';

export interface FiscalCustomerPayload {
  docType: '0' | '1' | '4' | '6' | '7' | 'B' | 'F';
  docNumber: string;
  name: string;
  address?: string;
}

export interface BillingInstallmentDto {
  amount: number;
  dueDate: string;
}

export interface BillingDetractionDto {
  code: string;
  percent: number;
  amount: number;
  paymentMethod: string;
  bankAccount: string;
}

export interface BillingPrepaymentDto {
  docType: '01' | '03';
  series: string;
  number: string;
  amount: number;
}

export interface FiscalConfigDto {
  id: string;
  ruc: string;
  razonSocial: string;
  nombreComercial: string;
  direccionFiscal: string;
  ubigeo: string;
  taxRegime: TaxRegime;
  igvRate: number;
  billingMode: BillingMode;
  providerCode: BillingProviderCode;
  apiUrl: string;
  environment: FiscalEnvironment;
  hasToken: boolean;
  maskedToken: string;
  padronProvider?: PadronProviderCode;
  hasPadronToken?: boolean;
  maskedPadronToken?: string;
  needsCorrelativeResync: boolean;
  isLockedByMaster: boolean;
  featureFlags: FiscalFeatureFlags;
  updatedAt: string | null;
}

export interface DocumentSeriesDto {
  id: string;
  docType: AllSeriesDocType;
  series: string;
  currentCorrelative: number;
  active: boolean;
  updatedAt: string | null;
}

export interface FiscalAdminPayload {
  config: FiscalConfigDto | null;
  series: DocumentSeriesDto[];
  highwater: Record<string, number>;
  canEditFiscal: boolean;
}

export interface PosFiscalConfigDto {
  taxRegime: TaxRegime;
  igvRate: number;
  billingMode: BillingMode;
  providerCode: BillingProviderCode;
  environment: FiscalEnvironment;
  needsCorrelativeResync: boolean;
  featureFlags?: FiscalFeatureFlags;
  activeDocTypes: AllSeriesDocType[];
  activeSeries: Array<{ docType: AllSeriesDocType; series: string; currentCorrelative: number }>;
}

export interface ElectronicDocumentDto {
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
  createdAt: string;
  updatedAt: string;
}

export interface BillingPendingSummaryDto {
  pendingCount: number;
  rejectedCount: number;
  observedCount: number;
  totalIssues: number;
}

export interface CorrelativeProbeItemDto {
  seriesId: string;
  docType: FiscalDocType;
  series: string;
  backupCorrelative: number;
  highwaterCorrelative: number;
  probedLastIssued: number | null;
  suggestedCorrelative: number;
  probeStatus: string;
}

export async function fetchPosFiscalConfigApi() {
  return apiFetch<PosFiscalConfigDto>('/billing/pos-config');
}

export async function fetchBillingPendingSummaryApi() {
  return apiFetch<BillingPendingSummaryDto>('/billing/pending-summary');
}

export async function fetchFiscalAdminConfigApi() {
  return apiFetch<FiscalAdminPayload>('/admin/fiscal/config');
}

export async function saveFiscalAdminConfigApi(payload: {
  ruc?: string;
  razonSocial?: string;
  nombreComercial?: string;
  direccionFiscal?: string;
  ubigeo?: string;
  taxRegime?: TaxRegime;
  igvRate?: number;
  billingMode?: BillingMode;
  providerCode?: BillingProviderCode;
  apiUrl?: string;
  environment?: FiscalEnvironment;
  apiToken?: string;
  padronProvider?: PadronProviderCode;
  padronToken?: string;
  clearPadronToken?: boolean;
  isLockedByMaster?: boolean;
  featureFlags?: Partial<FiscalFeatureFlags>;
}) {
  return apiFetch<{ success: boolean; config: FiscalConfigDto; companyConfig: any }>('/admin/fiscal/config', {
    method: 'PUT',
    body: JSON.stringify(payload)
  });
}

export async function createFiscalSeriesApi(payload: {
  docType: AllSeriesDocType;
  series: string;
  currentCorrelative?: number;
  active?: boolean;
}) {
  return apiFetch<{ success: boolean; series: DocumentSeriesDto }>('/admin/fiscal/series', {
    method: 'POST',
    body: JSON.stringify(payload)
  });
}

export async function updateFiscalSeriesApi(
  id: string,
  payload: { series?: string; currentCorrelative?: number; active?: boolean }
) {
  return apiFetch<{ success: boolean; series: DocumentSeriesDto }>(
    `/admin/fiscal/series/${encodeURIComponent(id)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(payload)
    }
  );
}

export async function deleteFiscalSeriesApi(id: string) {
  return apiFetch<{ success: boolean; id: string }>(`/admin/fiscal/series/${encodeURIComponent(id)}`, {
    method: 'DELETE'
  });
}

export async function testFiscalConnectionApi() {
  return apiFetch<{
    ok: boolean;
    providerCode: BillingProviderCode;
    environment: FiscalEnvironment;
    baseUrl?: string;
    httpStatus?: number;
    latencyMs?: number;
    message?: string;
    error?: string;
  }>('/admin/fiscal/test-connection', { method: 'POST' });
}

export async function restoreBackupApi(fileName: string) {
  return apiFetch<{
    success: boolean;
    restoredFile: string;
    preRestoreBackup: string;
    series: DocumentSeriesDto[];
    highwater: Record<string, number>;
  }>('/admin/fiscal/restore-backup', {
    method: 'POST',
    body: JSON.stringify({ fileName })
  });
}

export async function probeCorrelativesApi() {
  return apiFetch<{ needsCorrelativeResync: boolean; probes: CorrelativeProbeItemDto[] }>(
    '/admin/fiscal/probe-correlatives',
    { method: 'POST' }
  );
}

export async function confirmCorrelativesApi(
  adjustments: Array<{ seriesId: string; confirmedCorrelative: number }>,
  reason?: string
) {
  return apiFetch<{ success: boolean; config: FiscalConfigDto; series: DocumentSeriesDto[] }>(
    '/admin/fiscal/confirm-correlatives',
    {
      method: 'POST',
      body: JSON.stringify({ adjustments, reason })
    }
  );
}

export async function fetchBillingDocumentsApi(filters?: {
  status?: ElectronicDocStatus | '';
  docType?: FiscalDocType | '';
  limit?: number;
}) {
  const qs = new URLSearchParams();
  if (filters?.status) qs.set('status', filters.status);
  if (filters?.docType) qs.set('docType', filters.docType);
  if (filters?.limit) qs.set('limit', String(filters.limit));
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  return apiFetch<ElectronicDocumentDto[]>(`/billing/documents${suffix}`);
}

export async function emitBillingDocumentApi(payload: {
  saleId: string;
  docType: '00' | '01' | '03';
  customer?: FiscalCustomerPayload;
  items?: Array<{
    code?: string;
    description: string;
    quantity: number;
    unitPriceWithIgv: number;
    lineTotalWithIgv: number;
    taxAffectation?: TaxAffectationCode;
    itemDiscountAmount?: number;
    itemDiscountCode?: '00' | '01';
  }>;
  discountAmount?: number;
  preferredSeries?: string;
  dueDate?: string;
  observation?: string;
  purchaseOrderRef?: string;
  installments?: BillingInstallmentDto[];
  detraction?: BillingDetractionDto;
  retention?: { amount: number };
  prepayments?: BillingPrepaymentDto[];
}) {
  return apiFetch<{ success: boolean; document: ElectronicDocumentDto }>('/billing/emit', {
    method: 'POST',
    body: JSON.stringify(payload)
  });
}

export async function syncBillingStatusApi(documentId?: string) {
  return apiFetch<{ success: boolean; checked: number; documents: ElectronicDocumentDto[] }>(
    '/billing/documents/sync-status',
    {
      method: 'POST',
      body: JSON.stringify(documentId ? { documentId } : {})
    }
  );
}

export async function retryBillingDocumentApi(id: string) {
  return apiFetch<{ success: boolean; document: ElectronicDocumentDto }>(
    `/billing/documents/${encodeURIComponent(id)}/retry`,
    { method: 'POST' }
  );
}

export async function convertTicketToCpeApi(
  id: string,
  payload: { targetDocType: '01' | '03'; customer?: FiscalCustomerPayload; preferredSeries?: string }
) {
  return apiFetch<{ success: boolean; document: ElectronicDocumentDto }>(
    `/billing/documents/${encodeURIComponent(id)}/convert`,
    {
      method: 'POST',
      body: JSON.stringify(payload)
    }
  );
}

export async function reissueRejectedCpeApi(
  id: string,
  payload: { targetDocType?: '01' | '03'; customer?: FiscalCustomerPayload; preferredSeries?: string }
) {
  return apiFetch<{ success: boolean; document: ElectronicDocumentDto }>(
    `/billing/documents/${encodeURIComponent(id)}/reissue`,
    {
      method: 'POST',
      body: JSON.stringify(payload)
    }
  );
}

export async function voidBillingDocumentApi(
  id: string,
  payload: {
    approverPin: string;
    approverUserId?: string;
    reasonCode: string;
    reasonDescription: string;
    voidMode: 'refund_with_restock' | 'refund_as_waste';
    voidChannel?: 'credit_note' | 'direct_void';
  }
) {
  return apiFetch<{
    success: boolean;
    voidedDocument: ElectronicDocumentDto;
    creditNote: ElectronicDocumentDto | null;
    reissuedDocument: ElectronicDocumentDto | null;
  }>(`/billing/documents/${encodeURIComponent(id)}/void`, {
    method: 'POST',
    body: JSON.stringify(payload)
  });
}

export async function voidAndReissueBillingDocumentApi(
  id: string,
  payload: {
    approverPin: string;
    approverUserId?: string;
    reasonCode: string;
    reasonDescription: string;
    voidChannel?: 'credit_note' | 'direct_void';
    reissueTarget: {
      docType: '01' | '03';
      customer?: FiscalCustomerPayload;
      preferredSeries?: string;
    };
  }
) {
  return apiFetch<{
    success: boolean;
    voidedDocument: ElectronicDocumentDto;
    creditNote: ElectronicDocumentDto | null;
    reissuedDocument: ElectronicDocumentDto | null;
  }>(`/billing/documents/${encodeURIComponent(id)}/void-and-reissue`, {
    method: 'POST',
    body: JSON.stringify(payload)
  });
}

export interface DispatchGuideDto {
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
  relatedDocumentId?: string;
  relatedDocumentNumber?: string;
  createdAt: string;
}

export interface DispatchPrefillDto {
  relatedDocumentId: string;
  relatedDocumentNumber: string;
  reasonCode: '01' | '04' | '02' | '13';
  recipientDocType: '1' | '6' | '4' | '7';
  recipientDocNumber: string;
  recipientName: string;
  recipientAddress: string;
  originUbigeo: string;
  originAddress: string;
  destAddress: string;
  observations: string;
  items: Array<{ code?: string; description: string; unitCode: string; quantity: number }>;
}

export async function issuePartialCreditNoteApi(
  documentId: string,
  payload: {
    approverPin: string;
    reasonCode: '03' | '07';
    reasonDescription: string;
    items: Array<{ description: string; quantity: number; unitPriceWithIgv: number; lineTotalWithIgv: number }>;
  }
) {
  return apiFetch<{ success: boolean; document: ElectronicDocumentDto }>(
    `/billing/documents/${encodeURIComponent(documentId)}/credit-note-partial`,
    { method: 'POST', body: JSON.stringify(payload) }
  );
}

export async function issueDebitNoteApi(
  documentId: string,
  payload: {
    approverPin: string;
    reasonCode: string;
    reasonDescription: string;
    items: Array<{ description: string; quantity: number; unitPriceWithIgv: number; lineTotalWithIgv: number }>;
  }
) {
  return apiFetch<{ success: boolean; document: ElectronicDocumentDto }>(
    `/billing/documents/${encodeURIComponent(documentId)}/debit-note`,
    { method: 'POST', body: JSON.stringify(payload) }
  );
}

export async function fetchDispatchGuidesApi() {
  return apiFetch<DispatchGuideDto[]>('/billing/dispatches');
}

export async function fetchDispatchPrefillFromDocApi(documentId: string) {
  return apiFetch<DispatchPrefillDto>(
    `/billing/documents/${encodeURIComponent(documentId)}/dispatch-prefill`
  );
}

export async function emitDispatchGuideApi(payload: Record<string, any>) {
  return apiFetch<{ success: boolean; guide: DispatchGuideDto }>('/billing/dispatches', {
    method: 'POST',
    body: JSON.stringify(payload)
  });
}

export async function fetchSbsExchangeRateApi(date?: string) {
  const qs = date ? `?date=${encodeURIComponent(date)}` : '';
  return apiFetch<{ success: boolean; message: string; rates: Record<string, any> }>(`/billing/exchange-rate${qs}`);
}

export async function lookupSunatDocumentApi(payload: {
  docType: '01' | '03' | '07' | '08';
  rucEmisor: string;
  series: string;
  number: string;
}) {
  return apiFetch<{ success: boolean; message: string; document: any }>('/billing/lookup-document', {
    method: 'POST',
    body: JSON.stringify(payload)
  });
}

export interface PadronLookupResultDto {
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

export async function lookupPadronCustomerApi(
  docType: '1' | '6',
  docNumber: string,
  forceRefresh = false
) {
  const qs = forceRefresh ? '?refresh=1' : '';
  return apiFetch<PadronLookupResultDto>(
    `/billing/padron/${encodeURIComponent(docType)}/${encodeURIComponent(docNumber.trim())}${qs}`
  );
}

export async function fetchSireReportApi(kind: 'rvie' | 'rce', period: string, page = 1) {
  return apiFetch<{
    success: boolean;
    kind: 'rvie' | 'rce';
    period: string;
    paginate: any;
    summary: {
      totalSunat: number;
      totalErpMonth?: number;
      matchedCount: number;
      missingInErpCount: number;
      missingInSunatCount?: number;
    };
    items: Array<{ raw: any; fullNumber: string; matchedInErp: boolean }>;
    missingInSunat?: Array<{
      fullNumber: string;
      issueDate: string;
      thirdParty: string;
      total: number;
      status: string;
    }>;
  }>(`/billing/sire/${kind}?period=${encodeURIComponent(period)}&page=${page}`);
}
