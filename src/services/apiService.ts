import { io } from 'socket.io-client';

// Detecta automáticamente la IP del host desde el navegador del dispositivo (PC, Tablet o Móvil)
const serverHost = window.location.hostname || 'localhost';
export const API_URL = window.location.port === '5173' ? '/api' : `http://${serverHost}:3001/api`;
export const SOCKET_URL = window.location.port === '5173' ? undefined : `http://${serverHost}:3001`;
export const AUTH_TOKEN_KEY = 'gastro_auth_token';

export function getAuthToken(): string | null {
  try {
    return sessionStorage.getItem(AUTH_TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setAuthToken(token: string | null) {
  try {
    if (token) {
      sessionStorage.setItem(AUTH_TOKEN_KEY, token);
    } else {
      sessionStorage.removeItem(AUTH_TOKEN_KEY);
    }
  } catch {
    // ignore storage failures
  }
}

export const socket = io(SOCKET_URL || undefined, {
  autoConnect: true,
  reconnection: true,
  reconnectionAttempts: Infinity,
  reconnectionDelay: 1000,
  auth: cb => {
    cb({ token: getAuthToken() || '' });
  }
});

export function reconnectSocketWithToken() {
  if (socket.connected) {
    socket.disconnect();
  }
  socket.connect();
}

export async function apiFetch<T = any>(path: string, options: RequestInit = {}): Promise<T> {
  const token = getAuthToken();
  const headers = new Headers(options.headers || {});
  if (options.body !== undefined && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const res = await fetch(`${API_URL}${path}`, {
    ...options,
    headers
  });

  if (!res.ok) {
    let errMsg = `Error HTTP ${res.status}`;
    try {
      const data = await res.json();
      if (data && typeof data.error === 'string' && data.error.trim()) {
        errMsg = data.error;
      }
    } catch {
      // keep default HTTP status message
    }
    if (res.status === 401 && typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('gastro:unauthorized', { detail: { message: errMsg } }));
    }
    throw new Error(errMsg);
  }

  const contentType = res.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    return (await res.json()) as T;
  }
  return undefined as T;
}

export async function fetchAuthStatus() {
  return apiFetch<{
    requireAuth: boolean;
    authenticated: boolean;
    user: { id: string; name: string; role: 'admin' | 'caja' | 'mozo' | 'barra' } | null;
  }>('/auth/status');
}

export async function loginWithPinApi(pin: string) {
  return apiFetch<{
    token: string;
    user: { id: string; name: string; role: 'admin' | 'caja' | 'mozo' | 'barra' };
  }>('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ pin })
  });
}

export async function fetchBootstrap() {
  try {
    return await apiFetch('/bootstrap');
  } catch (err: any) {
    // No reintentar al puerto directo si el rechazo es 401/403
    if (err?.message && (err.message.includes('401') || err.message.includes('PIN') || err.message.includes('No autorizado'))) {
      throw err;
    }
    console.warn('[apiService] Intento vía API_URL falló, probando puerto 3001 directo...', err);
  }

  const token = getAuthToken();
  const headers: Record<string, string> = {};
  if (token) headers.Authorization = `Bearer ${token}`;

  const directUrl = `http://${serverHost}:3001/api/bootstrap`;
  const resDirect = await fetch(directUrl, { headers });
  if (!resDirect.ok) {
    if (resDirect.status === 401 && typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('gastro:unauthorized'));
    }
    throw new Error('Error al conectar con la base de datos central en el puerto 3001');
  }
  return resDirect.json();
}

export async function saveCompanyConfig(config: any) {
  return apiFetch('/company-config', { method: 'POST', body: JSON.stringify(config) });
}

export async function saveMenuConfig(menu: any) {
  return apiFetch('/menu-config', { method: 'POST', body: JSON.stringify(menu) });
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
