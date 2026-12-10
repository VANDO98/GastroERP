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
  role: 'admin' | 'caja' | 'mozo' | 'barra';
}

export async function fetchAuthStatus() {
  return apiFetch<{
    requireAuth: boolean;
    authenticated: boolean;
    hasDefaultDemoPins?: boolean;
    loginUsers?: LoginStaffOption[];
    user: { id: string; name: string; role: 'admin' | 'caja' | 'mozo' | 'barra' } | null;
  }>('/auth/status');
}

export async function loginWithPinApi(userId: string, pin: string) {
  return apiFetch<{
    authenticated: boolean;
    isDemoPin?: boolean;
    user: { id: string; name: string; role: 'admin' | 'caja' | 'mozo' | 'barra' };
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
  return apiFetch<Array<{ id: string; name: string; role: 'admin' | 'caja' | 'mozo' | 'barra'; isActive: boolean }>>(
    '/auth/users'
  );
}

export async function saveAuthUserApi(payload: {
  id?: string;
  name: string;
  role: 'admin' | 'caja' | 'mozo' | 'barra';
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
