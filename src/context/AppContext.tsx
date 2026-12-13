import React, { createContext, useContext, useState, useEffect } from 'react';
import type {
  Ingredient,
  MenuConfig,
  Order,
  OrderItem,
  PurchaseRecord,
  BatchProduction,
  WasteRecord,
  TableOrder,
  TableStatus,
  DetailedPurchaseInvoice,
  DetailedPurchaseItem,
  Product,
  InventoryBatch,
  ManualDisposable,
  Supplier,
  Combo,
  CompanyConfig,
  PurchaseOrder,
  PurchaseOrderStatus,
  ToppingMaster,
  TableConfig,
  ProductionOrder,
  ProductionOrderStatus,
  IngredientCategory,
  CashShift,
  CashMovement
} from '../types';
import { initialIngredients } from '../data/initialInventory';
import { initialMenuConfig } from '../data/menuConfig';
import { initialSuppliers } from '../data/initialSuppliers';
import { initialCombos } from '../data/initialCombos';
import { initialCompanyConfig } from '../data/initialCompanyConfig';
import { initialToppingsMaster } from '../data/initialToppingsMaster';
import { getEffectiveBomMultiplier } from '../lib/servingHelpers';
import { initialTablesConfig } from '../data/initialTablesConfig';
import {
  socket,
  fetchBootstrap,
  fetchVaultStatus,
  setupVaultApi,
  unlockVaultApi,
  lockVaultApi,
  resetAdminPinWithVaultApi,
  fetchAuthStatus,
  loginWithPinApi,
  type LoginStaffOption,
  logoutApi,
  setAuthToken,
  reconnectSocketWithToken,
  saveAuthConfigApi,
  saveCompanyConfig,
  saveMenuConfig,
  toggleProductActiveApi,
  saveIngredients,
  saveTables,
  patchTable,
  saveOrder,
  saveInvoice,
  saveSuppliers,
  saveWaste,
  saveProductionOrder,
  deleteProductionOrderApi,
  saveTablesConfig,
  saveToppingsMaster,
  savePurchaseOrders,
  saveCombos,
  saveIngredientCategory,
  updateIngredientCategoryApi,
  deleteIngredientCategoryApi,
  saveCashShiftApi
} from '../services/apiService';

export interface CheckoutOptions {
  paymentBreakdown?: {
    efectivo?: number;
    yape_plin?: number;
    tarjeta?: number;
  };
  cashReceived?: number;
  cashChange?: number;
  discountAmount?: number;
  discountReason?: string;
  splitItemIds?: string[];
}

export type StaffRole = 'admin' | 'caja' | 'mozo' | 'barra';

export interface AuthUser {
  id: string;
  name: string;
  role: StaffRole;
}


// Mesas iniciales del local (vacías hasta recibir la configuración de SQLite)
const defaultTables: TableOrder[] = [];

/**
 * Función de deducción FIFO y recálculo ponderado del costo promedio del insumo
 */
export function deductFifoFromIngredient(
  ing: Ingredient,
  amountToDeduct: number
): { updatedIngredient: Ingredient; costOfDeduction: number } {
  let remainingNeeded = amountToDeduct;
  let costOfDeduction = 0;

  // Asegurar que existan lotes
  const currentBatches: InventoryBatch[] = ing.batches && ing.batches.length > 0
    ? ing.batches.map(b => ({ ...b }))
    : [
        {
          id: `batch-${ing.id}-legacy`,
          date: new Date().toISOString(),
          initialQty: Math.max(ing.stock, 0),
          remainingQty: Math.max(ing.stock, 0),
          unitCost: ing.costPerUnit
        }
      ];

  const updatedBatches: InventoryBatch[] = [];

  for (const batch of currentBatches) {
    if (remainingNeeded <= 0) {
      updatedBatches.push(batch);
      continue;
    }

    if (batch.remainingQty <= remainingNeeded) {
      // Consumir el lote completo
      costOfDeduction += batch.remainingQty * batch.unitCost;
      remainingNeeded -= batch.remainingQty;
      updatedBatches.push({ ...batch, remainingQty: 0 });
    } else {
      // Consumir parte del lote
      costOfDeduction += remainingNeeded * batch.unitCost;
      updatedBatches.push({ ...batch, remainingQty: Number((batch.remainingQty - remainingNeeded).toFixed(3)) });
      remainingNeeded = 0;
    }
  }

  // Filtrar lotes agotados
  const activeBatches = updatedBatches.filter(b => b.remainingQty > 0.0001);

  // Calcular nuevo stock total
  const newStock = Number((ing.stock - amountToDeduct).toFixed(3));

  // Recalcular nuevo costo promedio ponderado de los lotes restantes
  let newAvgCost = ing.costPerUnit;
  if (activeBatches.length > 0) {
    const totalBatchValue = activeBatches.reduce((acc, b) => acc + b.remainingQty * b.unitCost, 0);
    const totalBatchQty = activeBatches.reduce((acc, b) => acc + b.remainingQty, 0);
    if (totalBatchQty > 0) {
      newAvgCost = Number((totalBatchValue / totalBatchQty).toFixed(2));
    }
  }

  return {
    updatedIngredient: {
      ...ing,
      stock: newStock,
      costPerUnit: newAvgCost,
      batches: activeBatches,
      lastUpdated: new Date().toISOString()
    },
    costOfDeduction
  };
}

export type ThemeMode = 'dark' | 'light' | 'paper';
export type BrandColorKey = 'papaya' | 'mango' | 'menta' | 'arandano' | 'chicha';

export const BRAND_PALETTES: Record<
  BrandColorKey,
  { name: string; hex: string; mid: string; light: string; dark: string; ink: string }
> = {
  papaya: { name: 'Papaya', hex: '#ef6a4c', mid: '#cf5038', light: '#fde0d7', dark: '#4a2219', ink: '#fffdf6' },
  mango: { name: 'Mango', hex: '#f4b829', mid: '#d49c1f', light: '#fef1cc', dark: '#4e4a18', ink: '#231e16' },
  menta: { name: 'Menta', hex: '#3aa57a', mid: '#2c8461', light: '#d7f2e6', dark: '#1f4034', ink: '#fffdf6' },
  arandano: { name: 'Arándano', hex: '#5a79c2', mid: '#4461a3', light: '#dce5f7', dark: '#1c2948', ink: '#fffdf6' },
  chicha: { name: 'Chicha', hex: '#8c6bb5', mid: '#705296', light: '#ebe2f5', dark: '#37234d', ink: '#fffdf6' }
};

interface AppContextType {
  // Tema Visual
  themeMode: ThemeMode;
  setThemeMode: (mode: ThemeMode) => void;
  toggleTheme: () => void;
  brandColor: BrandColorKey;
  setBrandColor: (color: BrandColorKey) => void;
  brandHex: string;

  // Configuración de Menú & Recetas
  menuConfig: MenuConfig;
  updateMenuConfig: (newConfig: MenuConfig) => void;
  addNewProductRecipe: (product: Product, lineId: string, categoryId: string) => void;
  updateProductRecipe: (product: Product) => void;
  addRecipeCategory: (name: string, lineId: string) => void;

  // Insumos e Inventario Maestro
  ingredients: Ingredient[];
  updateIngredientStock: (id: string, delta: number) => void;
  updateIngredient: (updated: Ingredient) => void;
  applySuggestedStockLevels: (updates: Array<{ ingredientId: string; minStock?: number; maxStock?: number | null }>) => void;
  addIngredient: (newIng: Omit<Ingredient, 'id' | 'batches'> & { initialUnitCost?: number }) => void;
  customIngredientCategories: string[];
  ingredientCategories: IngredientCategory[];
  addIngredientCategory: (cat: string | (Omit<IngredientCategory, 'id'> & { id?: string })) => Promise<void>;
  updateIngredientCategory: (cat: IngredientCategory) => Promise<void>;
  deleteIngredientCategory: (id: string) => Promise<void>;

  // Mesas & Comandas
  tables: TableOrder[];
  activeTableId: string;
  setActiveTableId: (id: string) => void;
  updateTableItems: (
    tableId: string,
    items: OrderItem[],
    enableDisposables: boolean,
    customerName?: string,
    manualDisposables?: ManualDisposable[]
  ) => void;
  sendTableToKitchen: (tableId: string) => void;
  addManualDisposableToTable: (tableId: string, item: ManualDisposable) => void;
  removeManualDisposableFromTable: (tableId: string, ingredientId: string) => void;
  checkoutAndCloseTable: (
    tableId: string,
    paymentMethod: 'efectivo' | 'yape_plin' | 'tarjeta' | 'mixto',
    options?: CheckoutOptions
  ) => Order;
  voidTableItemsWithReason: (
    tableId: string,
    itemIds: string[] | 'all',
    reason: string,
    registerAsWaste: boolean
  ) => void;
  transferTable: (fromTableId: string, toTableId: string) => void;
  toggleProductActive: (productId: string) => void;
  cancelTable: (tableId: string) => void;
  addTakeoutTable: () => string;
  removeTakeoutTable: (tableId: string) => void;
  mergeTables: (primaryTableId: string, secondaryTableIds: string[]) => void;
  unmergeTable: (primaryTableId: string) => void;

  // KDS (Pantalla de Barra & Cocina)
  kdsOrders: TableOrder[];
  markKdsItemsReady: (tableId: string) => void;
  markSingleKdsItemReady: (tableId: string, itemId: string) => void;
  recallLastKdsDispatch: () => void;
  kdsRecallCount: number;

  // Órdenes Históricas & POS
  orders: Order[];
  createOrder: (orderData: Omit<Order, 'id' | 'ticketNumber' | 'createdAt' | 'status'>) => Order;

  // Compras Detalladas (ERP & Móvil Unificadas en la misma BD)
  detailedInvoices: DetailedPurchaseInvoice[];
  addDetailedInvoice: (invoice: DetailedPurchaseInvoice) => void;

  // Compras Rápidas Móvil
  purchases: PurchaseRecord[];
  addPurchase: (purchase: Omit<PurchaseRecord, 'id' | 'costPerUnit'>) => void;

  // Batches & Mermas
  batches: BatchProduction[];
  addBatch: (batch: Omit<BatchProduction, 'id'>) => void;
  wastes: WasteRecord[];
  addWaste: (waste: Omit<WasteRecord, 'id' | 'costLost'>) => void;

  // Proveedores
  suppliers: Supplier[];
  addSupplier: (supplier: Omit<Supplier, 'id' | 'code' | 'createdAt'>) => void;
  updateSupplier: (updated: Supplier) => void;

  // Combos & Promociones
  combos: Combo[];
  addCombo: (combo: Omit<Combo, 'id' | 'createdAt'>) => void;
  updateCombo: (combo: Combo) => void;
  deleteCombo: (id: string) => void;
  toggleComboActive: (id: string) => void;

  // Configuración de Empresa (para membrete de OC)
  companyConfig: CompanyConfig;
  updateCompanyConfig: (config: Partial<CompanyConfig>) => void;

  // Órdenes de Compra (OC)
  purchaseOrders: PurchaseOrder[];
  addPurchaseOrder: (po: Omit<PurchaseOrder, 'id' | 'createdAt'>) => void;
  updatePurchaseOrderStatus: (
    poId: string,
    status: PurchaseOrderStatus,
    extraUpdates?: { convertedToInvoiceId?: string; convertedInvoiceNumber?: string }
  ) => void;
  convertPoToInvoice: (poId: string) => void;

  // Catálogo Maestro de Toppings
  toppingsMaster: ToppingMaster[];
  addToppingMaster: (top: Omit<ToppingMaster, 'id'>) => void;
  updateToppingMaster: (top: ToppingMaster) => void;
  deleteToppingMaster: (id: string) => void;

  // Configuración de Mesas del Local
  tablesConfig: TableConfig[];
  addTableConfig: (tbl: Omit<TableConfig, 'id'>) => void;
  updateTableConfig: (tbl: TableConfig) => void;
  deleteTableConfig: (id: string) => void;

  // Órdenes de Producción (Preparar Recetas / Subrecetas)
  productionOrders: ProductionOrder[];
  addProductionOrder: (op: ProductionOrder) => void;
  updateProductionOrderStatus: (id: string, status: ProductionOrderStatus) => void;
  deleteProductionOrder: (id: string) => void;

  // KDS: Decisión Operativa de Insumo vs Pulpa de Rescate (Global o por Fruta)
  updateItemSourceType: (
    tableId: string,
    itemId: string,
    sourceType: 'fruta_fresca' | 'pulpa_rescate',
    fruitIngredientId?: string
  ) => void;

  // Métricas
  totalSalesToday: number;
  ordersCountToday: number;
  averageFoodCostToday: number;
  disposablesCostToday: number; // Costo real de descartables descontados hoy
  disposablesRevenueToday: number; // Cobrado en descartables hoy

  // Estado de Bóveda, Seguridad y Conexión con SQLite
  vaultChecking: boolean;
  vaultInitialized: boolean;
  vaultUnlocked: boolean;
  vaultHasPlainDb: boolean;
  vaultIsLocalClient: boolean;
  vaultLockedOutSeconds: number;
  setupVault: (masterPassword: string) => Promise<{
    recoveryCode: string;
    migratedFromPlain: boolean;
    backupFolder: string | null;
  }>;
  completeVaultSetup: () => void;
  unlockVault: (secret: string, mode: 'master' | 'recovery') => Promise<void>;
  lockVault: () => Promise<void>;
  resetAdminPinWithVault: (masterPassword: string, newPin: string) => Promise<void>;
  hasDefaultDemoPins: boolean;
  isInitialLoading: boolean;
  syncError: string | null;
  saveError: string | null;
  dismissSaveError: () => void;
  retrySync: () => void;
  authChecking: boolean;
  authRequirePin: boolean;
  currentUser: AuthUser | null;
  loginUsers: LoginStaffOption[];
  loginWithPin: (userId: string, pin: string) => Promise<void>;
  logout: () => void;
  setRequireAuthConfig: (enable: boolean) => Promise<void>;

  // Caja y Arqueo de Turno
  cashShifts: CashShift[];
  activeCashShift: CashShift | null;
  openCashShift: (openingCash: number, openedBy?: string) => void;
  addCashMovement: (type: 'egreso' | 'ingreso', amount: number, reason: string) => void;
  closeCashShift: (countedCash: number, notes?: string) => CashShift | null;
}

const AppContext = createContext<AppContextType | undefined>(undefined);

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  // Purgar de forma estricta claves de negocio en localStorage
  // Toda la información reside y se lee exclusivamente de la base de datos permanente SQLite
  useEffect(() => {
    const businessKeys = [
      'erp_menu_config', 'erp_ingredients', 'erp_tables', 'erp_orders',
      'erp_detailed_invoices', 'erp_purchases', 'erp_batches', 'erp_wastes',
      'erp_suppliers', 'erp_combos', 'erp_custom_ingredient_categories',
      'erp_company_config', 'erp_purchase_orders', 'erp_toppings_master',
      'erp_tables_config', 'erp_production_orders', 'erp_invoices', 'erp_db_v2_cleaned'
    ];
    businessKeys.forEach(k => localStorage.removeItem(k));
  }, []);

  // 0. Tema visual y color de marca frutal (únicas preferencias locales de UI permitidas)
  const [themeMode, setThemeModeState] = useState<ThemeMode>(() => {
    const saved = localStorage.getItem('erp_theme_mode');
    return saved === 'light' || saved === 'paper' || saved === 'dark' ? saved : 'dark';
  });

  const [brandColor, setBrandColorState] = useState<BrandColorKey>(() => {
    const saved = localStorage.getItem('erp_brand_color');
    return saved && saved in BRAND_PALETTES ? (saved as BrandColorKey) : 'papaya';
  });

  const setThemeMode = (mode: ThemeMode) => {
    setThemeModeState(mode);
    localStorage.setItem('erp_theme_mode', mode);
  };

  const setBrandColor = (color: BrandColorKey) => {
    setBrandColorState(color);
    localStorage.setItem('erp_brand_color', color);
  };

  const brandHex = BRAND_PALETTES[brandColor].hex;

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('dark', themeMode === 'dark');
    root.classList.toggle('theme-paper', themeMode === 'paper');

    const pal = BRAND_PALETTES[brandColor];
    root.style.setProperty('--brand', pal.hex);
    root.style.setProperty('--brand-m', pal.mid);
    root.style.setProperty('--brand-l', pal.light);
    root.style.setProperty('--brand-ink', pal.ink);
  }, [themeMode, brandColor]);

  const toggleTheme = () => {
    setThemeModeState(prev => {
      const next: ThemeMode = prev === 'dark' ? 'light' : prev === 'light' ? 'paper' : 'dark';
      localStorage.setItem('erp_theme_mode', next);
      return next;
    });
  };

  // 1. Estados en memoria: 100% vacíos en código y sincronizados exclusivamente con SQLite vía fetchBootstrap
  const [menuConfig, setMenuConfig] = useState<MenuConfig>(initialMenuConfig);
  const [ingredients, setIngredients] = useState<Ingredient[]>(initialIngredients);
  const [tables, setTables] = useState<TableOrder[]>(defaultTables);
  const [activeTableId, setActiveTableId] = useState<string>('');
  const [orders, setOrders] = useState<Order[]>([]);
  const [detailedInvoices, setDetailedInvoices] = useState<DetailedPurchaseInvoice[]>([]);
  const [purchases, setPurchases] = useState<PurchaseRecord[]>([]);
  const [batches, setBatches] = useState<BatchProduction[]>([]);
  const [wastes, setWastes] = useState<WasteRecord[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>(initialSuppliers);
  const [combos, setCombos] = useState<Combo[]>(initialCombos);
  const [customIngredientCategories, setCustomIngredientCategories] = useState<string[]>([]);
  const [ingredientCategories, setIngredientCategories] = useState<IngredientCategory[]>([]);
  const [companyConfig, setCompanyConfig] = useState<CompanyConfig>(initialCompanyConfig);
  const [purchaseOrders, setPurchaseOrders] = useState<PurchaseOrder[]>([]);
  const [toppingsMaster, setToppingsMaster] = useState<ToppingMaster[]>(initialToppingsMaster);
  const [tablesConfig, setTablesConfig] = useState<TableConfig[]>(initialTablesConfig);
  const [productionOrders, setProductionOrders] = useState<ProductionOrder[]>([]);
  const [cashShifts, setCashShifts] = useState<CashShift[]>([]);
  const [kdsRecallHistory, setKdsRecallHistory] = useState<Array<{ tableId: string; previousItems: OrderItem[]; previousStatus: TableStatus }>>([]);

  // Estado de Bóveda SQLCipher, autenticación y sincronización centralizada
  const [vaultChecking, setVaultChecking] = useState<boolean>(true);
  const [vaultInitialized, setVaultInitialized] = useState<boolean>(false);
  const [vaultUnlocked, setVaultUnlocked] = useState<boolean>(false);
  const [vaultHasPlainDb, setVaultHasPlainDb] = useState<boolean>(false);
  const [vaultIsLocalClient, setVaultIsLocalClient] = useState<boolean>(true);
  const [vaultLockedOutSeconds, setVaultLockedOutSeconds] = useState<number>(0);
  const [hasDefaultDemoPins, setHasDefaultDemoPins] = useState<boolean>(false);
  const vaultUnlockedRef = React.useRef<boolean>(false);
  const inSetupFlowRef = React.useRef<boolean>(false);

  const [isInitialLoading, setIsInitialLoading] = useState<boolean>(true);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [authChecking, setAuthChecking] = useState<boolean>(true);
  const [authRequirePin, setAuthRequirePin] = useState<boolean>(false);
  const [currentUser, setCurrentUser] = useState<AuthUser | null>(null);
  const [loginUsers, setLoginUsers] = useState<LoginStaffOption[]>([]);

  const dismissSaveError = React.useCallback(() => setSaveError(null), []);

  const persistSafe = React.useCallback((promise: Promise<unknown>, actionLabel = 'guardar cambios') => {
    promise
      .then(() => {
        setSaveError(prev => (prev ? null : prev));
      })
      .catch((err: any) => {
        const msg = err?.message || 'Error de conexión con SQLite';
        console.error(`[Persist] Error al ${actionLabel}:`, err);
        setSaveError(`No se pudo ${actionLabel}: ${msg}`);
      });
  }, []);

  // Bandera para evitar retransmitir al servidor lo que acabamos de recibir por WebSocket
  const isIncomingSocketUpdate = React.useRef(false);

  // Sincronización Inicial y Recurrente con Servidor Central (Base de Datos SQLite permanente)
  const syncWithServer = React.useCallback(() => {
    fetchBootstrap()
      .then(data => {
        if (!data) return;
        isIncomingSocketUpdate.current = true;
        if (data.companyConfig) setCompanyConfig(data.companyConfig);
        if (data.tablesConfig) setTablesConfig(data.tablesConfig);
        if (data.menuConfig) setMenuConfig(data.menuConfig);
        if (data.ingredients) setIngredients(data.ingredients);
        if (data.activeTables && data.activeTables.length > 0) {
          setTables(data.activeTables);
          setActiveTableId(prev => (prev && data.activeTables.some((t: any) => t.tableId === prev)) ? prev : data.activeTables[0].tableId);
        } else if (data.activeTables) {
          setTables([]);
        }
        if (data.orders) setOrders(data.orders);
        if (data.detailedInvoices) setDetailedInvoices(data.detailedInvoices);
        if (data.purchaseOrders) setPurchaseOrders(data.purchaseOrders);
        if (data.toppingsMaster) setToppingsMaster(data.toppingsMaster);
        if (data.combos) setCombos(data.combos);
        if (data.suppliers) setSuppliers(data.suppliers);
        if (data.wastes) setWastes(data.wastes);
        if (data.productionOrders) setProductionOrders(data.productionOrders);
        if (data.customCategories) setCustomIngredientCategories(data.customCategories);
        if (data.ingredientCategories) setIngredientCategories(data.ingredientCategories);
        if (data.cashShifts) setCashShifts(data.cashShifts);

        setIsInitialLoading(false);
        setSyncError(null);
        console.log(`[Sync] Sincronización exitosa con SQLite: ${data.ingredients?.length || 0} insumos, ${data.menuConfig?.lines?.length || 0} líneas.`);
        setTimeout(() => { isIncomingSocketUpdate.current = false; }, 200);
      })
      .catch(err => {
        console.warn('[Sync] Conexión pendiente con SQLite, reintentando en 2.5s...', err.message);
        setSyncError(err.message || 'Error al conectar con la base de datos central');
      });
  }, []);

  const retrySync = React.useCallback(() => {
    setIsInitialLoading(true);
    setSyncError(null);
    syncWithServer();
  }, [syncWithServer]);

  const loginWithPin = React.useCallback(
    async (userId: string, pin: string) => {
      const res = await loginWithPinApi(userId, pin);
      setAuthToken(null);
      setCurrentUser(res.user);
      setHasDefaultDemoPins(Boolean(res.isDemoPin));
      setAuthChecking(false);
      reconnectSocketWithToken();
      retrySync();
    },
    [retrySync]
  );

  const logout = React.useCallback(() => {
    setAuthToken(null);
    setCurrentUser(null);
    setAuthRequirePin(true);
    reconnectSocketWithToken();
    void logoutApi()
      .catch(() => {})
      .finally(() => {
        void fetchAuthStatus()
          .then(status => {
            if (status.loginUsers) {
              setLoginUsers(status.loginUsers);
            }
          })
          .catch(() => {});
      });
  }, []);

  const setRequireAuthConfig = React.useCallback(async (enable: boolean) => {
    await saveAuthConfigApi(enable);
    setAuthRequirePin(enable);
  }, []);

  const runAuthAndBootstrapRef = React.useRef<() => void>(() => {});

  const setupVault = React.useCallback(async (masterPassword: string) => {
    inSetupFlowRef.current = true;
    try {
      const res = await setupVaultApi(masterPassword);
      setVaultInitialized(true);
      setVaultHasPlainDb(false);
      return {
        recoveryCode: res.recoveryCode,
        migratedFromPlain: res.migratedFromPlain,
        backupFolder: res.backupFolder
      };
    } catch (err) {
      inSetupFlowRef.current = false;
      throw err;
    }
  }, []);

  const completeVaultSetup = React.useCallback(() => {
    inSetupFlowRef.current = false;
    vaultUnlockedRef.current = true;
    setVaultInitialized(true);
    setVaultUnlocked(true);
    setAuthChecking(true);
    setIsInitialLoading(true);
    reconnectSocketWithToken();
    runAuthAndBootstrapRef.current();
  }, []);

  const unlockVault = React.useCallback(async (secret: string, mode: 'master' | 'recovery') => {
    await unlockVaultApi(secret, mode);
    vaultUnlockedRef.current = true;
    setVaultInitialized(true);
    setVaultUnlocked(true);
    setVaultLockedOutSeconds(0);
    setAuthChecking(true);
    setIsInitialLoading(true);
    reconnectSocketWithToken();
    runAuthAndBootstrapRef.current();
  }, []);

  const lockVault = React.useCallback(async () => {
    await lockVaultApi();
    vaultUnlockedRef.current = false;
    setVaultUnlocked(false);
    setCurrentUser(null);
    setAuthToken(null);
    setIsInitialLoading(false);
  }, []);

  const resetAdminPinWithVault = React.useCallback(async (masterPassword: string, newPin: string) => {
    await resetAdminPinWithVaultApi(masterPassword, newPin);
    setHasDefaultDemoPins(false);
  }, []);

  useEffect(() => {
    const onUnauthorized = () => {
      setAuthToken(null);
      setCurrentUser(null);
      setAuthRequirePin(true);
      setAuthChecking(false);
      setIsInitialLoading(false);
    };
    const onVaultLocked = () => {
      vaultUnlockedRef.current = false;
      setVaultUnlocked(false);
      setCurrentUser(null);
      setAuthToken(null);
      setAuthChecking(false);
      setIsInitialLoading(false);
    };
    window.addEventListener('gastro:unauthorized', onUnauthorized);
    window.addEventListener('gastro:vault-locked', onVaultLocked);
    return () => {
      window.removeEventListener('gastro:unauthorized', onUnauthorized);
      window.removeEventListener('gastro:vault-locked', onVaultLocked);
    };
  }, []);

  useEffect(() => {
    let isMounted = true;
    let retryTimer: any = null;
    let periodicRunning = false;

    const periodicSync = () => {
      if (vaultUnlockedRef.current) {
        syncWithServer();
      }
      if (isMounted) {
        retryTimer = setTimeout(periodicSync, 5000);
      }
    };

    const startBootstrapAndSync = () => {
      syncWithServer();
      if (!periodicRunning) {
        periodicRunning = true;
        retryTimer = setTimeout(periodicSync, 5000);
      }
    };

    const runAuthAndBootstrap = () => {
      fetchAuthStatus()
        .then(status => {
          if (!isMounted) return;
          setAuthRequirePin(status.requireAuth);
          setHasDefaultDemoPins(Boolean(status.hasDefaultDemoPins));
          setLoginUsers(status.loginUsers || []);
          if (status.authenticated && status.user) {
            setCurrentUser(status.user);
          } else {
            setCurrentUser(null);
          }
          setAuthChecking(false);

          if (status.requireAuth && !status.authenticated) {
            setAuthToken(null);
            setIsInitialLoading(false);
            return;
          }
          startBootstrapAndSync();
        })
        .catch(() => {
          if (!isMounted) return;
          setAuthChecking(false);
          if (vaultUnlockedRef.current) {
            startBootstrapAndSync();
          }
        });
    };

    runAuthAndBootstrapRef.current = runAuthAndBootstrap;

    // Verificar primero el estado de la Bóveda SQLCipher antes de consultar usuarios o /bootstrap
    fetchVaultStatus()
      .then(vStatus => {
        if (!isMounted) return;
        setVaultInitialized(vStatus.initialized);
        setVaultHasPlainDb(vStatus.hasPlainDb);
        setVaultIsLocalClient(vStatus.isLocalClient);
        setVaultLockedOutSeconds(vStatus.lockedOutSeconds);
        vaultUnlockedRef.current = vStatus.unlocked;
        setVaultUnlocked(vStatus.unlocked);
        setVaultChecking(false);

        if (!vStatus.unlocked) {
          setAuthChecking(false);
          setIsInitialLoading(false);
          return;
        }
        runAuthAndBootstrap();
      })
      .catch(() => {
        if (!isMounted) return;
        setVaultChecking(false);
        setAuthChecking(false);
        setIsInitialLoading(false);
        setSyncError('No se pudo conectar con el servidor ERP en el puerto configurado.');
      });

    const handleSocketConnect = () => {
      if (vaultUnlockedRef.current) {
        syncWithServer();
      }
    };

    const handleVaultUnlocked = () => {
      // No interrumpir si esta pestaña está mostrando el Código de Recuperación en setup inicial
      if (vaultUnlockedRef.current || inSetupFlowRef.current) return;
      fetchVaultStatus()
        .then(vStatus => {
          if (!isMounted) return;
          setVaultInitialized(vStatus.initialized);
          setVaultHasPlainDb(vStatus.hasPlainDb);
          if (vStatus.unlocked) {
            vaultUnlockedRef.current = true;
            setVaultUnlocked(true);
            setAuthChecking(true);
            setIsInitialLoading(true);
            runAuthAndBootstrap();
          }
        })
        .catch(() => {});
    };

    const handleVaultLockedSocket = () => {
      vaultUnlockedRef.current = false;
      setVaultUnlocked(false);
      setCurrentUser(null);
      setAuthToken(null);
      setIsInitialLoading(false);
    };

    const handleSessionRevokedSocket = () => {
      setAuthToken(null);
      setCurrentUser(null);
      setAuthRequirePin(true);
      setAuthChecking(false);
      setIsInitialLoading(false);
      void fetchAuthStatus()
        .then(status => {
          if (!isMounted) return;
          if (status.loginUsers) {
            setLoginUsers(status.loginUsers);
          }
        })
        .catch(() => {});
    };

    socket.on('connect', handleSocketConnect);
    socket.on('vault:unlocked', handleVaultUnlocked);
    socket.on('vault:locked', handleVaultLockedSocket);
    socket.on('auth:session-revoked', handleSessionRevokedSocket);

    // Escuchar eventos en vivo emitidos desde otros dispositivos en la red local
    const handleTablesUpdated = (updatedTables: TableOrder[]) => {
      isIncomingSocketUpdate.current = true;
      setTables(updatedTables);
      setTimeout(() => { isIncomingSocketUpdate.current = false; }, 300);
    };

    const handleOrderCreated = (newOrder: Order) => {
      isIncomingSocketUpdate.current = true;
      setOrders(prev => {
        if (prev.some(o => o.id === newOrder.id)) return prev;
        return [newOrder, ...prev];
      });
      setTimeout(() => { isIncomingSocketUpdate.current = false; }, 300);
    };

    const handleIngredientsUpdated = (updatedIngs: Ingredient[]) => {
      isIncomingSocketUpdate.current = true;
      setIngredients(updatedIngs);
      setTimeout(() => { isIncomingSocketUpdate.current = false; }, 300);
    };

    const handleMenuUpdated = (updatedMenu: MenuConfig) => {
      isIncomingSocketUpdate.current = true;
      setMenuConfig(updatedMenu);
      setTimeout(() => { isIncomingSocketUpdate.current = false; }, 300);
    };

    const handleCompanyUpdated = (updatedConfig: CompanyConfig) => {
      isIncomingSocketUpdate.current = true;
      setCompanyConfig(updatedConfig);
      setTimeout(() => { isIncomingSocketUpdate.current = false; }, 300);
    };

    const handleProductionCreated = (op: ProductionOrder) => {
      isIncomingSocketUpdate.current = true;
      setProductionOrders(prev => [op, ...prev.filter(p => p.id !== op.id)]);
      setTimeout(() => { isIncomingSocketUpdate.current = false; }, 300);
    };

    const handleProductionDeleted = (id: string) => {
      isIncomingSocketUpdate.current = true;
      setProductionOrders(prev => prev.filter(p => p.id !== id));
      setTimeout(() => { isIncomingSocketUpdate.current = false; }, 300);
    };

    const handleToppingsUpdated = (tops: ToppingMaster[]) => {
      isIncomingSocketUpdate.current = true;
      setToppingsMaster(tops);
      setTimeout(() => { isIncomingSocketUpdate.current = false; }, 300);
    };

    const handleTablesConfigUpdated = (cfg: TableConfig[]) => {
      isIncomingSocketUpdate.current = true;
      setTablesConfig(cfg);
      setTimeout(() => { isIncomingSocketUpdate.current = false; }, 300);
    };

    const handleSuppliersUpdated = (sups: Supplier[]) => {
      isIncomingSocketUpdate.current = true;
      setSuppliers(sups);
      setTimeout(() => { isIncomingSocketUpdate.current = false; }, 300);
    };

    const handleIngredientCategoriesUpdated = (cats: IngredientCategory[]) => {
      isIncomingSocketUpdate.current = true;
      setIngredientCategories(cats);
      setTimeout(() => { isIncomingSocketUpdate.current = false; }, 300);
    };

    const handleCashShiftsUpdated = (shifts: CashShift[]) => {
      isIncomingSocketUpdate.current = true;
      setCashShifts(shifts);
      setTimeout(() => { isIncomingSocketUpdate.current = false; }, 300);
    };

    socket.on('tables:updated', handleTablesUpdated);
    socket.on('order:created', handleOrderCreated);
    socket.on('ingredients:updated', handleIngredientsUpdated);
    socket.on('menu:updated', handleMenuUpdated);
    socket.on('company_config:updated', handleCompanyUpdated);
    socket.on('production_order:created', handleProductionCreated);
    socket.on('production_order:deleted', handleProductionDeleted);
    socket.on('toppings:updated', handleToppingsUpdated);
    socket.on('tables_config:updated', handleTablesConfigUpdated);
    socket.on('suppliers:updated', handleSuppliersUpdated);
    socket.on('ingredient_categories:updated', handleIngredientCategoriesUpdated);
    socket.on('cashShifts:updated', handleCashShiftsUpdated);

    return () => {
      isMounted = false;
      if (retryTimer) clearTimeout(retryTimer);
      socket.off('connect', handleSocketConnect);
      socket.off('vault:unlocked', handleVaultUnlocked);
      socket.off('vault:locked', handleVaultLockedSocket);
      socket.off('auth:session-revoked', handleSessionRevokedSocket);
      socket.off('tables:updated', handleTablesUpdated);
      socket.off('order:created', handleOrderCreated);
      socket.off('ingredients:updated', handleIngredientsUpdated);
      socket.off('menu:updated', handleMenuUpdated);
      socket.off('company_config:updated', handleCompanyUpdated);
      socket.off('production_order:created', handleProductionCreated);
      socket.off('production_order:deleted', handleProductionDeleted);
      socket.off('toppings:updated', handleToppingsUpdated);
      socket.off('tables_config:updated', handleTablesConfigUpdated);
      socket.off('suppliers:updated', handleSuppliersUpdated);
      socket.off('ingredient_categories:updated', handleIngredientCategoriesUpdated);
      socket.off('cashShifts:updated', handleCashShiftsUpdated);
    };
  }, []);


  // Gestión de Insumos
  const updateIngredientStock = (id: string, delta: number) => {
    setIngredients(prev => {
      const next = prev.map(item => {
        if (item.id !== id) return item;
        if (delta < 0) {
          const { updatedIngredient } = deductFifoFromIngredient(item, Math.abs(delta));
          return updatedIngredient;
        } else {
          const newBatch: InventoryBatch = {
            id: `batch-${item.id}-${Date.now()}`,
            date: new Date().toISOString(),
            initialQty: delta,
            remainingQty: delta,
            unitCost: item.costPerUnit
          };
          return {
            ...item,
            stock: Number((item.stock + delta).toFixed(3)),
            batches: [...(item.batches || []), newBatch],
            lastUpdated: new Date().toISOString()
          };
        }
      });
      persistSafe(saveIngredients(next), 'sincronizar datos con SQLite');
      return next;
    });
  };

  const updateIngredient = (updated: Ingredient) => {
    setIngredients(prev => {
      const next = prev.map(item => (item.id === updated.id ? updated : item));
      persistSafe(saveIngredients(next), 'sincronizar datos con SQLite');
      return next;
    });
  };

  const applySuggestedStockLevels = (
    updates: Array<{ ingredientId: string; minStock?: number; maxStock?: number | null }>
  ) => {
    if (!updates || updates.length === 0) return;
    const map = new Map(updates.map(u => [u.ingredientId, u]));
    const now = new Date().toISOString();
    setIngredients(prev => {
      const next = prev.map(item => {
        const upd = map.get(item.id);
        if (!upd) return item;
        return {
          ...item,
          minStock: upd.minStock !== undefined ? upd.minStock : item.minStock,
          maxStock: upd.maxStock !== undefined ? upd.maxStock : item.maxStock,
          lastUpdated: now
        };
      });
      persistSafe(saveIngredients(next), 'aplicar niveles de stock sugeridos');
      return next;
    });
  };

  const addIngredient = (newIng: Omit<Ingredient, 'id' | 'batches'> & { initialUnitCost?: number }) => {
    const id = `ing-${Date.now()}`;
    const initialCost = newIng.costPerUnit || newIng.initialUnitCost || 0;
    const initialBatch: InventoryBatch = {
      id: `batch-${id}-init`,
      date: new Date().toISOString(),
      initialQty: newIng.stock,
      remainingQty: newIng.stock,
      unitCost: initialCost
    };

    const item: Ingredient = {
      ...newIng,
      id,
      batches: newIng.stock > 0 ? [initialBatch] : []
    };
    setIngredients(prev => {
      const next = [...prev, item];
      persistSafe(saveIngredients(next), 'sincronizar datos con SQLite');
      return next;
    });
  };

  // Recetas
  const updateMenuConfig = (newConfig: MenuConfig) => {
    setMenuConfig(newConfig);
    persistSafe(saveMenuConfig(newConfig), 'sincronizar datos con SQLite');
  };

  const addNewProductRecipe = (product: Product, lineId: string, categoryId: string) => {
    setMenuConfig(prev => {
      const updatedLines = prev.lines.map(line => {
        if (line.id === lineId) {
          const catExists = line.categories.some(cat => cat.id === categoryId);
          const updatedCategories = catExists
            ? line.categories.map(cat => {
                if (cat.id === categoryId) {
                  return { ...cat, products: [...cat.products, product] };
                }
                return cat;
              })
            : categoryId === 'cat-subrecetas-base'
            ? [
                ...line.categories,
                {
                  id: 'cat-subrecetas-base',
                  name: 'Subrecetas Base & Pre-elaborados',
                  icon: '🥣',
                  products: [product]
                }
              ]
            : line.categories;
          return { ...line, categories: updatedCategories };
        }
        return line;
      });
      const next = { ...prev, lines: updatedLines };
      persistSafe(saveMenuConfig(next), 'sincronizar datos con SQLite');
      return next;
    });
  };

  const updateProductRecipe = (updatedProduct: Product) => {
    setMenuConfig(prev => {
      const updatedLines = prev.lines.map(line => ({
        ...line,
        categories: line.categories.map(cat => ({
          ...cat,
          products: cat.products.map(p => (p.id === updatedProduct.id ? updatedProduct : p))
        }))
      }));
      const next = { ...prev, lines: updatedLines };
      persistSafe(saveMenuConfig(next), 'sincronizar datos con SQLite');
      return next;
    });
  };

  const addRecipeCategory = (name: string, lineId: string) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    const catId = `cat-${trimmed.toLowerCase().replace(/\s+/g, '-')}-${Date.now().toString().slice(-4)}`;
    setMenuConfig(prev => {
      const updatedLines = prev.lines.map(line => {
        if (line.id === lineId) {
          return {
            ...line,
            categories: [
              ...line.categories,
              {
                id: catId,
                name: trimmed,
                icon: lineId === 'linea-fria' ? 'Sparkles' : 'Flame',
                products: []
              }
            ]
          };
        }
        return line;
      });
      const next = { ...prev, lines: updatedLines };
      persistSafe(saveMenuConfig(next), 'sincronizar datos con SQLite');
      return next;
    });
  };

  const addIngredientCategory = async (cat: string | (Omit<IngredientCategory, 'id'> & { id?: string })) => {
    let newCat: IngredientCategory;
    if (typeof cat === 'string') {
      const trimmed = cat.trim();
      if (!trimmed) return;
      const slug = trimmed.toLowerCase().replace(/[^a-z0-9_-]/g, '_');
      newCat = {
        id: slug,
        name: slug,
        label: trimmed,
        icon: '🏷️',
        defaultUnit: 'und',
        defaultQty: 1,
        isSlotCategory: false
      };
    } else {
      const slug = (cat.name || cat.label || '').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '_');
      newCat = {
        id: cat.id || slug,
        name: slug,
        label: cat.label || cat.name,
        icon: cat.icon || '🏷️',
        defaultUnit: cat.defaultUnit || 'und',
        defaultQty: Number(cat.defaultQty) || 1,
        isSlotCategory: Boolean(cat.isSlotCategory),
        defaultLeadTimeDays: cat.defaultLeadTimeDays ?? null,
        defaultShelfLifeDays: cat.defaultShelfLifeDays ?? null
      };
    }

    setIngredientCategories(prev => {
      const filtered = prev.filter(c => c.id !== newCat.id);
      return [...filtered, newCat];
    });

    setCustomIngredientCategories(prev => {
      if (prev.includes(newCat.name)) return prev;
      return [...prev, newCat.name];
    });

    try {
      await saveIngredientCategory(newCat);
    } catch (err) {
      console.error('Error al guardar categoría en backend:', err);
    }
  };

  const updateIngredientCategory = async (cat: IngredientCategory) => {
    setIngredientCategories(prev => prev.map(c => c.id === cat.id ? cat : c));
    try {
      await updateIngredientCategoryApi(cat.id, cat);
    } catch (err) {
      console.error('Error al actualizar categoría:', err);
    }
  };

  const deleteIngredientCategory = async (id: string) => {
    setIngredientCategories(prev => prev.filter(c => c.id !== id));
    setCustomIngredientCategories(prev => prev.filter(name => name !== id));
    try {
      await deleteIngredientCategoryApi(id);
    } catch (err) {
      console.error('Error al eliminar categoría:', err);
    }
  };

  // Cálculo auxiliar de descartables (Regla mixta: ≤ S/1.50 cobra S/1.00; > S/1.50 cobra costo real)
  const computeTableDisposablesCharge = (items: OrderItem[], enableDisposables: boolean): number => {
    if (!enableDisposables || items.length === 0) return 0;
    let realCost = 0;
    items.forEach(item => {
      item.recipeBom.forEach(bom => {
        const ing = ingredients.find(i => i.id === bom.ingredientId);
        const isItemDisposable = bom.isDisposable || ing?.itemType === 'descartable';
        if (isItemDisposable && ing) {
          realCost += ing.costPerUnit * bom.quantity * item.quantity;
        }
      });
    });
    return realCost > 1.50 ? Number(realCost.toFixed(2)) : 1.00;
  };

  // Gestión de Mesas
  const updateTableItems = (
    tableId: string,
    items: OrderItem[],
    enableDisposables: boolean,
    customerName?: string,
    manualDisposables?: ManualDisposable[]
  ) => {
    setTables(prev => {
      const next = prev.map(tbl => {
        if (tbl.tableId === tableId) {
          const currentManuals = manualDisposables !== undefined ? manualDisposables : (tbl.manualDisposables || []);
          const itemsTotal = items.reduce((acc, curr) => acc + curr.itemTotal, 0);
          const manualsTotal = currentManuals.reduce((acc, curr) => acc + curr.quantity * curr.unitPrice, 0);
          const autoDisposablesCharge = computeTableDisposablesCharge(items, enableDisposables);
          const grandTotal = Number((itemsTotal + manualsTotal + autoDisposablesCharge).toFixed(2));

          const newStatus: TableStatus = items.length === 0 && currentManuals.length === 0
            ? 'libre'
            : tbl.status === 'en_preparacion'
            ? 'en_preparacion'
            : 'en_toma';

          return {
            ...tbl,
            items,
            enableDisposables,
            manualDisposables: currentManuals,
            customerName: customerName ?? tbl.customerName,
            total: grandTotal,
            status: newStatus
          };
        }
        return tbl;
      });
      const updatedOne = next.find(t => t.tableId === tableId);
      if (updatedOne) {
        persistSafe(patchTable(updatedOne), 'actualizar mesa en SQLite');
      }
      return next;
    });
  };

  const addManualDisposableToTable = (tableId: string, manualItem: ManualDisposable) => {
    setTables(prev => {
      const next = prev.map(tbl => {
        if (tbl.tableId === tableId) {
          const existingIndex = tbl.manualDisposables.findIndex(m => m.ingredientId === manualItem.ingredientId);
          let updatedManuals = [...tbl.manualDisposables];
          if (existingIndex >= 0) {
            updatedManuals[existingIndex] = {
              ...updatedManuals[existingIndex],
              quantity: updatedManuals[existingIndex].quantity + manualItem.quantity
            };
          } else {
            updatedManuals.push(manualItem);
          }

          const itemsTotal = tbl.items.reduce((acc, curr) => acc + curr.itemTotal, 0);
          const manualsTotal = updatedManuals.reduce((acc, curr) => acc + curr.quantity * curr.unitPrice, 0);
          const autoDisposablesCharge = computeTableDisposablesCharge(tbl.items, tbl.enableDisposables);

          return {
            ...tbl,
            manualDisposables: updatedManuals,
            total: Number((itemsTotal + manualsTotal + autoDisposablesCharge).toFixed(2))
          };
        }
        return tbl;
      });
      const updatedOne = next.find(t => t.tableId === tableId);
      if (updatedOne) {
        persistSafe(patchTable(updatedOne), 'actualizar mesa en SQLite');
      }
      return next;
    });
  };

  const removeManualDisposableFromTable = (tableId: string, ingredientId: string) => {
    setTables(prev => {
      const next = prev.map(tbl => {
        if (tbl.tableId === tableId) {
          const updatedManuals = tbl.manualDisposables.filter(m => m.ingredientId !== ingredientId);
          const itemsTotal = tbl.items.reduce((acc, curr) => acc + curr.itemTotal, 0);
          const manualsTotal = updatedManuals.reduce((acc, curr) => acc + curr.quantity * curr.unitPrice, 0);
          const autoDisposablesCharge = computeTableDisposablesCharge(tbl.items, tbl.enableDisposables);
          return {
            ...tbl,
            manualDisposables: updatedManuals,
            total: Number((itemsTotal + manualsTotal + autoDisposablesCharge).toFixed(2))
          };
        }
        return tbl;
      });
      const updatedOne = next.find(t => t.tableId === tableId);
      if (updatedOne) {
        persistSafe(patchTable(updatedOne), 'actualizar mesa en SQLite');
      }
      return next;
    });
  };

  // Enviar comanda a preparación (Cocina / Barra)
  const sendTableToKitchen = (tableId: string) => {
    if (!cashShifts.some(s => s.status === 'abierto')) {
      setSaveError('Caja cerrada: abre un turno de caja en Historial de Ventas & Caja Z antes de emitir órdenes.');
      return;
    }
    setTables(prev => {
      const updatedTables = prev.map(tbl => {
        if (tbl.tableId === tableId) {
          const updatedItems: OrderItem[] = tbl.items.map(item => ({
            ...item,
            kitchenStatus: item.kitchenStatus === 'entregado' ? 'entregado' : 'en_preparacion'
          }));

          return {
            ...tbl,
            items: updatedItems,
            status: 'en_preparacion' as const,
            sentToKitchenAt: new Date().toISOString()
          };
        }
        return tbl;
      });

      // Persistir de inmediato al servidor para sincronizar KDS en tiempo real
      const updatedOne = updatedTables.find(t => t.tableId === tableId);
      if (updatedOne) {
        persistSafe(patchTable(updatedOne), 'enviar comanda a barra');
      }
      return updatedTables;
    });
  };

  // Helper unificado para resolver consumo real por unidad y costo real de un OrderItem
  const resolveItemConsumptionAndCost = (
    item: OrderItem,
    enableDisposables: boolean,
    ingredientsList: Ingredient[],
    allProducts: Product[]
  ): { entries: Array<{ ingredientId: string; totalQty: number; isDisposable: boolean }>; unitCost: number } => {
    const modLabelsLower = (item.selectedModifiers || []).map(m => m.label.toLowerCase());
    const hasSinAzucar =
      item.selectedModifiers?.some(m => m.id === 'mod-sin-azucar') ||
      modLabelsLower.some(l => l.includes('sin azucar') || l.includes('sin azúcar'));
    const hasSinMayonesa = modLabelsLower.some(l => l.includes('sin mayonesa'));
    const hasSinMantequilla = modLabelsLower.some(l => l.includes('sin mantequilla'));

    const isUsingRescuePulp = item.selectedSourceType === 'pulpa_rescate';
    const getEffectiveIngredientAndQty = (origId: string, origQty: number) => {
      const fruitSelection = item.selectedFruitSources?.[origId];
      const usePulp = fruitSelection !== undefined ? fruitSelection === 'pulpa_rescate' : isUsingRescuePulp;
      if (!usePulp) return { targetId: origId, quantity: origQty };

      if (origId === 'sub-mix-surtido-fresco' || origId.includes('surtid')) {
        return { targetId: 'ing-pulpa-mixta', quantity: 0.150 };
      }
      if (origId === 'sub-porcion-mango-fresco' || origId === 'ing-mango' || origId.includes('mango')) {
        return { targetId: 'ing-pulpa-mango', quantity: 0.180 };
      }
      if (origId === 'sub-porcion-fresa-limpia' || origId === 'ing-fresa' || origId.includes('fresa')) {
        return { targetId: 'ing-pulpa-fresa', quantity: 0.150 };
      }
      if (origId === 'sub-porcion-papaya-limpia' || origId === 'ing-papaya' || origId.includes('papaya')) {
        return { targetId: 'ing-pulpa-papaya', quantity: 0.150 };
      }
      if (origId === 'sub-porcion-pina-limpia' || origId === 'ing-pina' || origId.includes('pina') || origId.includes('piña')) {
        return { targetId: 'ing-pulpa-pina', quantity: 0.150 };
      }
      return { targetId: origId, quantity: origQty };
    };

    // Exclusiones dinámicas configuradas desde ToppingsMaster / Recetas (actionType === 'exclude')
    const excludedIngredientIds = new Set<string>();
    (item.selectedModifiers || []).forEach(mod => {
      const masterTop = mod.toppingMasterId
        ? toppingsMaster.find(t => t.id === mod.toppingMasterId)
        : undefined;
      if (mod.actionType === 'exclude' || masterTop?.actionType === 'exclude') {
        const targetExcludedId = mod.ingredientId || masterTop?.ingredientId;
        if (targetExcludedId) excludedIngredientIds.add(targetExcludedId);
      }
    });

    const isExcludedIngredient = (ingId: string, ingName?: string) => {
      if (excludedIngredientIds.has(ingId)) return true;
      const lower = (ingName || '').toLowerCase();
      if (hasSinAzucar && (ingId.includes('azucar') || lower.includes('azucar') || lower.includes('azúcar'))) {
        return true;
      }
      if (hasSinMayonesa && (ingId.includes('mayonesa') || lower.includes('mayonesa'))) {
        return true;
      }
      if (hasSinMantequilla && (ingId.includes('mantequilla') || lower.includes('mantequilla'))) {
        return true;
      }
      return false;
    };

    const perUnitEntries: Array<{ ingredientId: string; qtyPerUnit: number; isDisposable: boolean }> = [];
    const bomMult = getEffectiveBomMultiplier(item.selectedServing);

    if (item.isCombo && item.comboItems) {
      item.comboItems.forEach(ci => {
        const prod = allProducts.find(p => p.id === ci.productId);
        if (!prod) return;
        prod.recipeBom.forEach(bom => {
          const { targetId, quantity } = getEffectiveIngredientAndQty(bom.ingredientId, bom.quantity);
          const ing = ingredientsList.find(i => i.id === targetId);
          const isDisp = Boolean(bom.isDisposable || ing?.itemType === 'descartable');
          if (isDisp && !enableDisposables) return;
          if (isExcludedIngredient(targetId, ing?.name)) return;
          perUnitEntries.push({ ingredientId: targetId, qtyPerUnit: quantity * ci.quantity, isDisposable: isDisp });
        });
      });
    } else {
      const prod = allProducts.find(p => p.id === item.productId);
      const sourceBom = item.recipeBom && item.recipeBom.length > 0 ? item.recipeBom : prod?.recipeBom || [];
      sourceBom.forEach(bom => {
        const { targetId, quantity } = getEffectiveIngredientAndQty(bom.ingredientId, bom.quantity);
        const ing = ingredientsList.find(i => i.id === targetId);
        const isDisp = Boolean(bom.isDisposable || ing?.itemType === 'descartable');
        if (isDisp && !enableDisposables) return;
        if (isExcludedIngredient(targetId, ing?.name)) return;
        perUnitEntries.push({
          ingredientId: targetId,
          qtyPerUnit: isDisp ? quantity : quantity * bomMult,
          isDisposable: isDisp
        });
      });
    }

    // Slots dinámicos (ej. bolas de helado, panes, proteínas) escalados por presentación
    if (item.selectedSlots && item.selectedSlots.length > 0) {
      item.selectedSlots.forEach(slot => {
        if (slot.ingredientId && slot.quantity > 0) {
          perUnitEntries.push({
            ingredientId: slot.ingredientId,
            qtyPerUnit: slot.quantity * bomMult,
            isDisposable: false
          });
        }
      });
    }

    // Presentación / descartables de servido seleccionados explícitamente
    if (item.selectedServing) {
      if (item.selectedServing.disposables && item.selectedServing.disposables.length > 0) {
        item.selectedServing.disposables.forEach(d => {
          if (d.ingredientId && d.quantity > 0) {
            perUnitEntries.push({ ingredientId: d.ingredientId, qtyPerUnit: d.quantity, isDisposable: true });
          }
        });
      } else if (item.selectedServing.ingredientId) {
        perUnitEntries.push({ ingredientId: item.selectedServing.ingredientId, qtyPerUnit: 1, isDisposable: true });
      }
    }

    // Modificadores y toppings adicionales (excluyendo actionType === 'exclude')
    (item.selectedModifiers || []).forEach(mod => {
      const masterTop = mod.toppingMasterId
        ? toppingsMaster.find(t => t.id === mod.toppingMasterId)
        : undefined;
      if (mod.actionType === 'exclude' || masterTop?.actionType === 'exclude') {
        return;
      }

      const effectiveIngredientId = mod.selectedVariantIngredientId || mod.ingredientId;
      if (effectiveIngredientId && mod.quantity && mod.quantity > 0) {
        perUnitEntries.push({ ingredientId: effectiveIngredientId, qtyPerUnit: mod.quantity, isDisposable: false });
        return;
      }
      if (masterTop) {
        const targetIngId = mod.selectedVariantIngredientId || masterTop.ingredientId;
        if (masterTop.portionQuantity > 0) {
          perUnitEntries.push({ ingredientId: targetIngId, qtyPerUnit: masterTop.portionQuantity, isDisposable: false });
        }
        return;
      }
      const prod = allProducts.find(p => p.id === item.productId);
      const foundMod = prod?.quickModifiers.find(m => m.id === mod.id);
      if (foundMod?.actionType === 'exclude') return;
      const fallbackIngId = mod.selectedVariantIngredientId || foundMod?.ingredientId;
      if (fallbackIngId && foundMod?.quantity) {
        perUnitEntries.push({ ingredientId: fallbackIngId, qtyPerUnit: foundMod.quantity, isDisposable: false });
      } else if (foundMod?.inventoryImpact) {
        foundMod.inventoryImpact.forEach(impact => {
          perUnitEntries.push({ ingredientId: impact.ingredientId, qtyPerUnit: impact.qtyDelta, isDisposable: false });
        });
      }
    });

    let unitCost = perUnitEntries.reduce((acc, entry) => {
      const ing = ingredientsList.find(i => i.id === entry.ingredientId);
      return acc + (ing ? ing.costPerUnit * entry.qtyPerUnit : 0);
    }, 0);

    if (perUnitEntries.length === 0) {
      const prod = allProducts.find(p => p.id === item.productId);
      if (prod?.targetCost) unitCost = prod.targetCost;
    }

    return {
      entries: perUnitEntries.map(e => ({
        ingredientId: e.ingredientId,
        totalQty: e.qtyPerUnit * item.quantity,
        isDisposable: e.isDisposable
      })),
      unitCost: Number(unitCost.toFixed(2))
    };
  };

  // Descontar inventario por receta BOM + slots + modificadores + descartables usando FIFO
  const deductInventoryWithFifo = (
    items: OrderItem[],
    enableDisposables: boolean,
    manualDisposables?: ManualDisposable[]
  ) => {
    const allProducts = menuConfig.lines.flatMap(l => l.categories.flatMap(c => c.products));
    setIngredients(prevIngredients => {
      let updated = [...prevIngredients];

      const applyDeduction = (ingredientId: string, qty: number) => {
        const ingIndex = updated.findIndex(i => i.id === ingredientId);
        if (ingIndex !== -1) {
          const { updatedIngredient } = deductFifoFromIngredient(updated[ingIndex], qty);
          updated[ingIndex] = updatedIngredient;
        }
      };

      items.forEach(item => {
        const { entries } = resolveItemConsumptionAndCost(item, enableDisposables, updated, allProducts);
        entries.forEach(entry => {
          applyDeduction(entry.ingredientId, entry.totalQty);
        });
      });

      if (manualDisposables && manualDisposables.length > 0) {
        manualDisposables.forEach(manual => {
          applyDeduction(manual.ingredientId, manual.quantity);
        });
      }

      persistSafe(saveIngredients(updated), 'sincronizar datos con SQLite');
      return updated;
    });
  };

  // Cobrar y Cerrar / Liberar Mesa (soporta pago mixto, vuelto, descuento y división de cuenta)
  // Lógica mixta descartables: si costo real ≤ S/1.50 → cobra S/1.00; si supera → cobra costo real
  const DISPOSABLES_STD_CHARGE = 1.00;
  const DISPOSABLES_THRESHOLD = 1.50;

  const activeCashShift = cashShifts.find(s => s.status === 'abierto') || null;

  const checkoutAndCloseTable = (
    tableId: string,
    paymentMethod: 'efectivo' | 'yape_plin' | 'tarjeta' | 'mixto',
    options?: CheckoutOptions
  ): Order => {
    if (!activeCashShift) {
      setSaveError('Caja cerrada: abre un turno de caja en Historial de Ventas & Caja Z antes de emitir órdenes.');
      throw new Error('Caja cerrada: abre un turno de caja antes de cobrar.');
    }
    const targetTable = tables.find(t => t.tableId === tableId);
    if (!targetTable || (targetTable.items.length === 0 && targetTable.manualDisposables.length === 0)) {
      throw new Error('Mesa vacía');
    }

    const allProducts = menuConfig.lines.flatMap(l => l.categories.flatMap(c => c.products));
    const splitSet =
      options?.splitItemIds && options.splitItemIds.length > 0
        ? new Set(options.splitItemIds)
        : null;
    const isPartialSplit = Boolean(splitSet && splitSet.size < targetTable.items.length);
    const billedItems = isPartialSplit
      ? targetTable.items.filter(it => splitSet!.has(it.id))
      : targetTable.items;
    const billedManualDisposables = isPartialSplit ? [] : targetTable.manualDisposables;
    const applyAutoDisposables = targetTable.enableDisposables && !isPartialSplit;

    // Calcular costo real de descartables del BOM + presentaciones cuando están activos
    let realDisposablesCost = 0;
    if (applyAutoDisposables) {
      billedItems.forEach(item => {
        const { entries } = resolveItemConsumptionAndCost(item, true, ingredients, allProducts);
        entries.forEach(e => {
          if (e.isDisposable) {
            const ing = ingredients.find(i => i.id === e.ingredientId);
            if (ing) realDisposablesCost += ing.costPerUnit * e.totalQty;
          }
        });
      });
    }

    const manualDisposablesCost = billedManualDisposables.reduce(
      (acc, m) => acc + m.quantity * m.unitPrice,
      0
    );

    const autoDisposablesCharge = !applyAutoDisposables
      ? 0
      : realDisposablesCost > DISPOSABLES_THRESHOLD
      ? Number(realDisposablesCost.toFixed(2))
      : DISPOSABLES_STD_CHARGE;

    const itemsOnlyTotal = billedItems.reduce((acc, curr) => acc + curr.itemTotal, 0);
    const grossTotal = Number((itemsOnlyTotal + autoDisposablesCharge + manualDisposablesCost).toFixed(2));
    const discountAmount = Math.min(grossTotal, Math.max(0, Number(options?.discountAmount) || 0));
    const netTotal = Number(Math.max(0, grossTotal - discountAmount).toFixed(2));

    // En Perú los precios de carta incluyen IGV (18%): subtotal = total / 1.18
    const subtotal = Number((netTotal / 1.18).toFixed(2));
    const tax = Number((netTotal - subtotal).toFixed(2));

    const itemsWithCost: OrderItem[] = billedItems.map(curr => {
      const { unitCost } = resolveItemConsumptionAndCost(curr, applyAutoDisposables, ingredients, allProducts);
      const totalCost = Number((unitCost * curr.quantity).toFixed(2));
      return {
        ...curr,
        unitCost,
        totalCost
      };
    });

    const projectedCost = Number(itemsWithCost.reduce((acc, curr) => acc + (curr.totalCost || 0), 0).toFixed(2));
    const newTicketNumber = orders.length > 0 ? orders[0].ticketNumber + 1 : 101;
    const newOrder: Order = {
      id: `ord-${Date.now()}`,
      ticketNumber: newTicketNumber,
      createdAt: new Date().toISOString(),
      tableId: targetTable.tableId,
      tableName: isPartialSplit ? `${targetTable.tableName} (Parcial)` : targetTable.tableName,
      items: itemsWithCost,
      manualDisposables: billedManualDisposables,
      subtotal,
      tax,
      total: netTotal,
      totalFoodCost: projectedCost,
      paymentMethod,
      paymentBreakdown: options?.paymentBreakdown,
      cashReceived: options?.cashReceived,
      cashChange: options?.cashChange,
      discountAmount: discountAmount > 0 ? discountAmount : undefined,
      discountReason: discountAmount > 0 ? options?.discountReason?.trim() || 'Descuento aplicado' : undefined,
      cashShiftId: activeCashShift?.id,
      customerName: targetTable.customerName,
      orderType: targetTable.tableId.startsWith('llevar') ? 'para_llevar' : 'para_mesa',
      status: 'completado',
      disposablesCostReal: Number((realDisposablesCost + manualDisposablesCost).toFixed(2)),
      disposablesCharged: Number((autoDisposablesCharge + manualDisposablesCost).toFixed(2))
    };

    deductInventoryWithFifo(billedItems, applyAutoDisposables, billedManualDisposables);

    setOrders(prev => [newOrder, ...prev]);
    persistSafe(saveOrder(newOrder), 'sincronizar datos con SQLite');

    if (isPartialSplit) {
      // Remover solo los ítems pagados y mantener la mesa abierta con el saldo restante
      setTables(prev => {
        const nextTables = prev.map(tbl => {
          if (tbl.tableId !== tableId) return tbl;
          const remainingItems = tbl.items.filter(it => !splitSet!.has(it.id));
          const remItemsTotal = remainingItems.reduce((acc, it) => acc + it.itemTotal, 0);
          const remManualsTotal = (tbl.manualDisposables || []).reduce((acc, m) => acc + m.quantity * m.unitPrice, 0);
          const remDispCharge = computeTableDisposablesCharge(remainingItems, tbl.enableDisposables);
          const remTotal = Number((remItemsTotal + remManualsTotal + remDispCharge).toFixed(2));
          return {
            ...tbl,
            items: remainingItems,
            total: remTotal,
            status: remainingItems.length === 0 && (tbl.manualDisposables || []).length === 0 ? ('libre' as TableStatus) : tbl.status
          };
        });
        const updatedOne = nextTables.find(t => t.tableId === tableId);
        if (updatedOne) {
          persistSafe(patchTable(updatedOne), 'actualizar cuenta dividida en SQLite');
        }
        return nextTables;
      });
      return newOrder;
    }

    const isConfiguredTable = tablesConfig.some(tc => tc.id === tableId);
    const fallbackTableId = tablesConfig[0]?.id || '';
    const getBaseTableName = (tid: string) =>
      tablesConfig.find(tc => tc.id === tid)?.numberName || tid;

    setTables(prev => {
      const childIdsSet = new Set<string>(targetTable.mergedChildren || []);
      prev.forEach(tbl => {
        if (tbl.mergedParentId === tableId) {
          childIdsSet.add(tbl.tableId);
        }
      });

      let nextTables: TableOrder[];
      if (tableId.startsWith('llevar-') || !isConfiguredTable) {
        nextTables = prev
          .filter(tbl => tbl.tableId !== tableId)
          .map(tbl =>
            childIdsSet.has(tbl.tableId)
              ? {
                  ...tbl,
                  tableName: getBaseTableName(tbl.tableId),
                  status: 'libre' as TableStatus,
                  items: [],
                  manualDisposables: [],
                  customerName: '',
                  total: 0,
                  sentToKitchenAt: undefined,
                  mergedParentId: undefined,
                  mergedChildren: []
                }
              : tbl
          );
      } else {
        nextTables = prev.map(tbl =>
          tbl.tableId === tableId || childIdsSet.has(tbl.tableId)
            ? {
                ...tbl,
                tableName: getBaseTableName(tbl.tableId),
                status: 'libre' as TableStatus,
                items: [],
                manualDisposables: [],
                customerName: '',
                total: 0,
                sentToKitchenAt: undefined,
                mergedParentId: undefined,
                mergedChildren: []
              }
            : tbl
        );
      }
      persistSafe(saveTables(nextTables), 'sincronizar datos con SQLite');
      return nextTables;
    });

    if ((tableId.startsWith('llevar-') || !isConfiguredTable) && activeTableId === tableId) {
      setActiveTableId(fallbackTableId);
    }

    return newOrder;
  };


  // Cancelar mesa o cerrar orden para llevar dinámica (si estaba unida, separa todas a su estado original)
  const cancelTable = (tableId: string) => {
    const isConfiguredTable = tablesConfig.some(tc => tc.id === tableId);
    const fallbackTableId = tablesConfig[0]?.id || '';
    const getBaseTableName = (tid: string) =>
      tablesConfig.find(tc => tc.id === tid)?.numberName || tid;

    setTables(prev => {
      const target = prev.find(t => t.tableId === tableId);
      const childIdsSet = new Set<string>(target?.mergedChildren || []);
      prev.forEach(tbl => {
        if (tbl.mergedParentId === tableId) {
          childIdsSet.add(tbl.tableId);
        }
      });

      let nextTables: TableOrder[];
      if (tableId.startsWith('llevar-') || !isConfiguredTable) {
        nextTables = prev
          .filter(tbl => tbl.tableId !== tableId)
          .map(tbl =>
            childIdsSet.has(tbl.tableId)
              ? {
                  ...tbl,
                  tableName: getBaseTableName(tbl.tableId),
                  status: 'libre' as TableStatus,
                  items: [],
                  manualDisposables: [],
                  customerName: '',
                  total: 0,
                  sentToKitchenAt: undefined,
                  mergedParentId: undefined,
                  mergedChildren: []
                }
              : tbl
          );
        if (activeTableId === tableId) {
          setActiveTableId(fallbackTableId);
        }
      } else {
        nextTables = prev.map(tbl =>
          tbl.tableId === tableId || childIdsSet.has(tbl.tableId)
            ? {
                ...tbl,
                tableName: getBaseTableName(tbl.tableId),
                status: 'libre' as TableStatus,
                items: [],
                manualDisposables: [],
                customerName: '',
                total: 0,
                sentToKitchenAt: undefined,
                mergedParentId: undefined,
                mergedChildren: []
              }
            : tbl
        );
      }
      persistSafe(saveTables(nextTables), 'sincronizar datos con SQLite');
      return nextTables;
    });
  };

  // Unir mesas físicas bajo una Mesa Principal consolidando ítems y estado
  const mergeTables = (primaryTableId: string, secondaryTableIds: string[]) => {
    const getBaseTableName = (tid: string) =>
      tablesConfig.find(tc => tc.id === tid)?.numberName || tid;

    setTables(prev => {
      const primaryTbl = prev.find(t => t.tableId === primaryTableId);
      if (!primaryTbl || primaryTbl.mergedParentId || primaryTableId.startsWith('llevar')) {
        return prev;
      }

      const validSecondaryIds = secondaryTableIds.filter(id => {
        if (!id || id === primaryTableId || id.startsWith('llevar')) return false;
        const tbl = prev.find(t => t.tableId === id);
        return Boolean(tbl && !tbl.mergedParentId);
      });

      if (validSecondaryIds.length === 0) return prev;

      const allChildrenSet = new Set<string>(primaryTbl.mergedChildren || []);
      const sourceTablesToConsolidate: TableOrder[] = [primaryTbl];

      validSecondaryIds.forEach(secId => {
        const secTbl = prev.find(t => t.tableId === secId);
        if (!secTbl) return;
        allChildrenSet.add(secId);
        (secTbl.mergedChildren || []).forEach(nestedId => {
          if (nestedId !== primaryTableId) allChildrenSet.add(nestedId);
        });
        sourceTablesToConsolidate.push(secTbl);
      });

      const allChildren = Array.from(allChildrenSet).filter(id => id !== primaryTableId);
      const consolidatedItems = sourceTablesToConsolidate.flatMap(t => t.items || []);

      // Consolidar descartables manuales sumando cantidades por insumo
      const manualMap = new Map<string, ManualDisposable>();
      sourceTablesToConsolidate.forEach(t => {
        (t.manualDisposables || []).forEach(m => {
          const existing = manualMap.get(m.ingredientId);
          if (existing) {
            manualMap.set(m.ingredientId, {
              ...existing,
              quantity: existing.quantity + m.quantity
            });
          } else {
            manualMap.set(m.ingredientId, { ...m });
          }
        });
      });
      const consolidatedManuals = Array.from(manualMap.values());

      const enableDisp = sourceTablesToConsolidate.some(t => t.enableDisposables);
      const itemsTotal = consolidatedItems.reduce((acc, curr) => acc + curr.itemTotal, 0);
      const manualsTotal = consolidatedManuals.reduce((acc, curr) => acc + curr.quantity * curr.unitPrice, 0);
      const autoDispCharge = computeTableDisposablesCharge(consolidatedItems, enableDisp);
      const grandTotal = Number((itemsTotal + manualsTotal + autoDispCharge).toFixed(2));

      const customerName =
        sourceTablesToConsolidate.map(t => (t.customerName || '').trim()).find(Boolean) || '';

      const kitchenTimes = sourceTablesToConsolidate
        .map(t => t.sentToKitchenAt)
        .filter((d): d is string => Boolean(d))
        .sort();
      const earliestSentAt = kitchenTimes[0];

      let nextStatus: TableStatus = 'libre';
      if (consolidatedItems.length > 0 || consolidatedManuals.length > 0) {
        const hasInPrep = consolidatedItems.some(i => i.kitchenStatus === 'en_preparacion');
        const allDelivered =
          consolidatedItems.length > 0 && consolidatedItems.every(i => i.kitchenStatus === 'entregado');
        if (hasInPrep) {
          nextStatus = 'en_preparacion';
        } else if (allDelivered) {
          nextStatus = 'por_cobrar';
        } else {
          nextStatus = 'en_toma';
        }
      }

      const mergedTitle = [
        getBaseTableName(primaryTableId),
        ...allChildren.map(cid => getBaseTableName(cid))
      ].join(' + ');

      const nextTables = prev.map(tbl => {
        if (tbl.tableId === primaryTableId) {
          return {
            ...tbl,
            tableName: mergedTitle,
            status: nextStatus,
            items: consolidatedItems,
            manualDisposables: consolidatedManuals,
            enableDisposables: enableDisp,
            customerName,
            sentToKitchenAt: nextStatus === 'en_preparacion' ? (earliestSentAt || new Date().toISOString()) : earliestSentAt,
            total: grandTotal,
            mergedParentId: undefined,
            mergedChildren: allChildren
          };
        }
        if (allChildrenSet.has(tbl.tableId)) {
          return {
            ...tbl,
            tableName: getBaseTableName(tbl.tableId),
            status: 'libre' as TableStatus,
            items: [],
            manualDisposables: [],
            customerName: '',
            total: 0,
            sentToKitchenAt: undefined,
            mergedParentId: primaryTableId,
            mergedChildren: []
          };
        }
        return tbl;
      });

      persistSafe(saveTables(nextTables), 'sincronizar datos con SQLite');
      return nextTables;
    });

    setActiveTableId(primaryTableId);
  };

  // Separar manualmente un grupo de mesas unidas (la principal conserva sus ítems)
  const unmergeTable = (primaryTableId: string) => {
    const getBaseTableName = (tid: string) =>
      tablesConfig.find(tc => tc.id === tid)?.numberName || tid;

    setTables(prev => {
      const primary = prev.find(t => t.tableId === primaryTableId);
      const childIdsSet = new Set<string>(primary?.mergedChildren || []);
      prev.forEach(tbl => {
        if (tbl.mergedParentId === primaryTableId) {
          childIdsSet.add(tbl.tableId);
        }
      });

      const nextTables = prev.map(tbl => {
        if (tbl.tableId === primaryTableId) {
          return {
            ...tbl,
            tableName: getBaseTableName(primaryTableId),
            mergedParentId: undefined,
            mergedChildren: []
          };
        }
        if (childIdsSet.has(tbl.tableId)) {
          return {
            ...tbl,
            tableName: getBaseTableName(tbl.tableId),
            status: 'libre' as TableStatus,
            items: [],
            manualDisposables: [],
            customerName: '',
            total: 0,
            sentToKitchenAt: undefined,
            mergedParentId: undefined,
            mergedChildren: []
          };
        }
        return tbl;
      });

      persistSafe(saveTables(nextTables), 'sincronizar datos con SQLite');
      return nextTables;
    });
  };

  // Agregar nuevo pedido para llevar paralelo
  const addTakeoutTable = (): string => {
    const takeoutCount = tables.filter(t => t.tableId === 'llevar' || t.tableId.startsWith('llevar-')).length;
    const newId = `llevar-${Date.now()}`;
    const newName = `Para Llevar ${takeoutCount + 1}`;
    const newTable: TableOrder = {
      tableId: newId,
      tableName: newName,
      status: 'libre',
      items: [],
      enableDisposables: true,
      manualDisposables: [],
      total: 0
    };
    setTables(prev => {
      const next = [...prev, newTable];
      persistSafe(saveTables(next), 'sincronizar datos con SQLite');
      return next;
    });
    setActiveTableId(newId);
    return newId;
  };

  const removeTakeoutTable = (tableId: string) => {
    if (tableId === 'llevar') {
      cancelTable('llevar');
      return;
    }
    cancelTable(tableId);
  };

  // KDS: Comandas en preparación
  const kdsOrders = tables.filter(t => t.status === 'en_preparacion' && t.items.length > 0);

  const pushRecallSnapshot = (tbl: TableOrder) => {
    setKdsRecallHistory(prevHist =>
      [
        {
          tableId: tbl.tableId,
          previousItems: tbl.items.map(it => ({ ...it })),
          previousStatus: tbl.status
        },
        ...prevHist
      ].slice(0, 5)
    );
  };

  const markKdsItemsReady = (tableId: string) => {
    const existing = tables.find(t => t.tableId === tableId);
    if (existing) pushRecallSnapshot(existing);

    setTables(prev => {
      const updatedTables = prev.map(tbl => {
        if (tbl.tableId === tableId) {
          const updatedItems: OrderItem[] = tbl.items.map(item => ({
            ...item,
            kitchenStatus: 'entregado' as const
          }));
          return {
            ...tbl,
            items: updatedItems,
            status: 'por_cobrar' as const
          };
        }
        return tbl;
      });

      const updatedOne = updatedTables.find(t => t.tableId === tableId);
      if (updatedOne) {
        persistSafe(patchTable(updatedOne), 'despachar comanda KDS');
      }
      return updatedTables;
    });
  };

  const markSingleKdsItemReady = (tableId: string, itemId: string) => {
    const existing = tables.find(t => t.tableId === tableId);
    if (existing) pushRecallSnapshot(existing);

    setTables(prev => {
      const updatedTables = prev.map(tbl => {
        if (tbl.tableId !== tableId) return tbl;
        const updatedItems: OrderItem[] = tbl.items.map(item =>
          item.id === itemId ? { ...item, kitchenStatus: 'entregado' as const } : item
        );
        const stillPending = updatedItems.some(it => it.kitchenStatus !== 'entregado');
        return {
          ...tbl,
          items: updatedItems,
          status: stillPending ? ('en_preparacion' as const) : ('por_cobrar' as const)
        };
      });

      const updatedOne = updatedTables.find(t => t.tableId === tableId);
      if (updatedOne) {
        persistSafe(patchTable(updatedOne), 'despachar ítem en KDS');
      }
      return updatedTables;
    });
  };

  const recallLastKdsDispatch = () => {
    if (kdsRecallHistory.length === 0) return;
    const [latest, ...rest] = kdsRecallHistory;
    setKdsRecallHistory(rest);

    setTables(prev => {
      const updatedTables = prev.map(tbl =>
        tbl.tableId === latest.tableId
          ? {
              ...tbl,
              items: latest.previousItems,
              status: latest.previousStatus === 'libre' ? ('en_preparacion' as TableStatus) : latest.previousStatus
            }
          : tbl
      );
      const updatedOne = updatedTables.find(t => t.tableId === latest.tableId);
      if (updatedOne) {
        persistSafe(patchTable(updatedOne), 'recuperar comanda en KDS');
      }
      return updatedTables;
    });
  };

  // Anular ítems o vaciar mesa con registro opcional de merma en Kárdex cuando ya entraron a barra
  const voidTableItemsWithReason = (
    tableId: string,
    itemIds: string[] | 'all',
    reason: string,
    registerAsWaste: boolean
  ) => {
    const targetTable = tables.find(t => t.tableId === tableId);
    if (!targetTable) return;

    const allProducts = menuConfig.lines.flatMap(l => l.categories.flatMap(c => c.products));
    const voidedItems =
      itemIds === 'all'
        ? targetTable.items
        : targetTable.items.filter(it => itemIds.includes(it.id));

    if (registerAsWaste) {
      const sentItems = voidedItems.filter(
        it => it.kitchenStatus === 'en_preparacion' || it.kitchenStatus === 'entregado'
      );
      if (sentItems.length > 0) {
        deductInventoryWithFifo(sentItems, targetTable.enableDisposables);
        sentItems.forEach((it, idx) => {
          const { unitCost } = resolveItemConsumptionAndCost(
            it,
            targetTable.enableDisposables,
            ingredients,
            allProducts
          );
          const costLost = Number((unitCost * it.quantity).toFixed(2));
          const wasteEntry: WasteRecord = {
            id: `waste-void-${Date.now()}-${idx}`,
            ingredientId: it.productId,
            ingredientName: `[Anulado] ${it.name}`,
            quantity: it.quantity,
            unit: 'und',
            reason: 'error_preparacion',
            costLost,
            date: new Date().toISOString().split('T')[0],
            notes: `Anulación POS (${targetTable.tableName}): ${reason || 'Sin motivo especificado'}`
          };
          setWastes(prev => [wasteEntry, ...prev]);
          persistSafe(saveWaste(wasteEntry), 'registrar merma por anulación');
        });
      }
    }

    if (itemIds === 'all') {
      cancelTable(tableId);
      return;
    }

    const removeSet = new Set(itemIds);
    const remainingItems = targetTable.items.filter(it => !removeSet.has(it.id));
    if (remainingItems.length === 0 && (targetTable.manualDisposables || []).length === 0) {
      cancelTable(tableId);
      return;
    }
    updateTableItems(
      tableId,
      remainingItems,
      targetTable.enableDisposables,
      targetTable.customerName,
      targetTable.manualDisposables
    );
  };

  // Trasladar cuenta abierta hacia otra mesa libre
  const transferTable = (fromTableId: string, toTableId: string) => {
    if (!fromTableId || !toTableId || fromTableId === toTableId) return;
    const getBaseTableName = (tid: string) =>
      tablesConfig.find(tc => tc.id === tid)?.numberName || tid;

    setTables(prev => {
      const fromTbl = prev.find(t => t.tableId === fromTableId);
      const toTbl = prev.find(t => t.tableId === toTableId);
      if (!fromTbl || !toTbl) return prev;
      if (fromTbl.mergedParentId || toTbl.mergedParentId) return prev;
      if (toTbl.status !== 'libre' || toTbl.items.length > 0) return prev;

      const childIdsSet = new Set<string>(fromTbl.mergedChildren || []);
      const nextTables = prev.map(tbl => {
        if (tbl.tableId === toTableId) {
          return {
            ...tbl,
            tableName: getBaseTableName(toTableId),
            status: fromTbl.status,
            orderId: fromTbl.orderId,
            items: fromTbl.items,
            customerName: fromTbl.customerName,
            enableDisposables: fromTbl.enableDisposables,
            manualDisposables: fromTbl.manualDisposables,
            sentToKitchenAt: fromTbl.sentToKitchenAt,
            total: fromTbl.total,
            mergedParentId: undefined,
            mergedChildren: []
          };
        }
        if (tbl.tableId === fromTableId || childIdsSet.has(tbl.tableId)) {
          return {
            ...tbl,
            tableName: getBaseTableName(tbl.tableId),
            status: 'libre' as TableStatus,
            orderId: undefined,
            items: [],
            manualDisposables: [],
            customerName: '',
            total: 0,
            sentToKitchenAt: undefined,
            mergedParentId: undefined,
            mergedChildren: []
          };
        }
        return tbl;
      });
      persistSafe(saveTables(nextTables), 'cambiar de mesa en SQLite');
      return nextTables;
    });
    setActiveTableId(toTableId);
  };

  // Activar o pausar producto rápidamente (Modo 86 / Agotado hoy)
  const toggleProductActive = (productId: string) => {
    const targetProduct = menuConfig.lines
      .flatMap(l => l.categories.flatMap(c => c.products))
      .find(p => p.id === productId);
    if (!targetProduct) return;
    const nextActive = targetProduct.isActive === false ? true : false;
    setMenuConfig(prev => ({
      ...prev,
      lines: prev.lines.map(line => ({
        ...line,
        categories: line.categories.map(cat => ({
          ...cat,
          products: cat.products.map(p => (p.id === productId ? { ...p, isActive: nextActive } : p))
        }))
      }))
    }));
    persistSafe(toggleProductActiveApi(productId, nextActive), 'actualizar disponibilidad de carta');
  };

  // Gestión de Caja y Arqueo Z
  const openCashShift = (openingCash: number, openedBy?: string) => {
    if (cashShifts.some(s => s.status === 'abierto')) return;
    const newShift: CashShift = {
      id: `shift-${Date.now()}`,
      openedAt: new Date().toISOString(),
      openedBy: openedBy?.trim() || currentUser?.name || 'Cajero Turno',
      openingCash: Number((Number(openingCash) || 0).toFixed(2)),
      movements: [],
      status: 'abierto'
    };
    setCashShifts(prev => [newShift, ...prev]);
    persistSafe(saveCashShiftApi(newShift), 'abrir turno de caja');
  };

  const addCashMovement = (type: 'egreso' | 'ingreso', amount: number, reason: string) => {
    const active = cashShifts.find(s => s.status === 'abierto');
    if (!active || amount <= 0 || !reason.trim()) return;
    const newMov: CashMovement = {
      id: `mov-${Date.now()}`,
      type,
      amount: Number(amount.toFixed(2)),
      reason: reason.trim(),
      createdAt: new Date().toISOString(),
      createdBy: currentUser?.name || 'Cajero'
    };
    const updatedShift: CashShift = {
      ...active,
      movements: [newMov, ...(active.movements || [])]
    };
    setCashShifts(prev => prev.map(s => (s.id === active.id ? updatedShift : s)));
    persistSafe(saveCashShiftApi(updatedShift), 'registrar movimiento de caja');
  };

  const closeCashShift = (countedCash: number, notes?: string): CashShift | null => {
    const active = cashShifts.find(s => s.status === 'abierto');
    if (!active) return null;

    const shiftOrders = orders.filter(
      o => o.status !== 'anulado' && (o.cashShiftId === active.id || o.createdAt >= active.openedAt)
    );
    let salesCash = 0;
    let salesYapePlin = 0;
    let salesTarjeta = 0;

    shiftOrders.forEach(o => {
      if (o.paymentMethod === 'mixto' && o.paymentBreakdown) {
        salesCash += Number(o.paymentBreakdown.efectivo) || 0;
        salesYapePlin += Number(o.paymentBreakdown.yape_plin) || 0;
        salesTarjeta += Number(o.paymentBreakdown.tarjeta) || 0;
      } else if (o.paymentMethod === 'efectivo') {
        salesCash += o.total;
      } else if (o.paymentMethod === 'yape_plin') {
        salesYapePlin += o.total;
      } else if (o.paymentMethod === 'tarjeta') {
        salesTarjeta += o.total;
      }
    });

    const netMovements = (active.movements || []).reduce(
      (acc, m) => (m.type === 'ingreso' ? acc + m.amount : acc - m.amount),
      0
    );
    const expectedCash = Number((active.openingCash + salesCash + netMovements).toFixed(2));
    const counted = Number((Number(countedCash) || 0).toFixed(2));
    const difference = Number((counted - expectedCash).toFixed(2));

    const closedShift: CashShift = {
      ...active,
      closedAt: new Date().toISOString(),
      closedBy: currentUser?.name || active.openedBy,
      expectedCash,
      expectedYapePlin: Number(salesYapePlin.toFixed(2)),
      expectedTarjeta: Number(salesTarjeta.toFixed(2)),
      countedCash: counted,
      difference,
      notes: notes?.trim() || undefined,
      status: 'cerrado'
    };

    setCashShifts(prev => prev.map(s => (s.id === active.id ? closedShift : s)));
    persistSafe(saveCashShiftApi(closedShift), 'cerrar turno de caja');
    return closedShift;
  };

  // Crear orden directa desde POS
  const createOrder = (orderData: Omit<Order, 'id' | 'ticketNumber' | 'createdAt' | 'status'>): Order => {
    const newTicketNumber = orders.length > 0 ? orders[0].ticketNumber + 1 : 101;
    const newOrder: Order = {
      ...orderData,
      id: `ord-${Date.now()}`,
      ticketNumber: newTicketNumber,
      createdAt: new Date().toISOString(),
      status: 'completado'
    };

    deductInventoryWithFifo(orderData.items, true, orderData.manualDisposables);
    setOrders(prev => [newOrder, ...prev]);
    return newOrder;
  };

  // Compras Detalladas (ERP) con registro de Lotes FIFO e impacto ponderado
  const addDetailedInvoice = (invoice: DetailedPurchaseInvoice) => {
    setIngredients(prev => {
      const updated = [...prev];
      invoice.items.forEach(item => {
        const idx = updated.findIndex(i => i.id === item.ingredientId || i.code === item.code);
        if (idx !== -1) {
          const currentIng = updated[idx];
          const newBatch: InventoryBatch = {
            id: `batch-${currentIng.id}-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
            purchaseInvoiceId: invoice.id,
            date: invoice.purchaseDate || new Date().toISOString(),
            initialQty: item.quantity,
            remainingQty: item.quantity,
            unitCost: item.unitValue
          };

          const existingBatches = currentIng.batches && currentIng.batches.length > 0
            ? currentIng.batches
            : currentIng.stock > 0
            ? [{
                id: `batch-${currentIng.id}-legacy`,
                date: new Date().toISOString(),
                initialQty: currentIng.stock,
                remainingQty: currentIng.stock,
                unitCost: currentIng.costPerUnit
              }]
            : [];

          const updatedBatches = [...existingBatches, newBatch];
          const totalVal = updatedBatches.reduce((acc, b) => acc + b.remainingQty * b.unitCost, 0);
          const totalQty = updatedBatches.reduce((acc, b) => acc + b.remainingQty, 0);
          const newAvgCost = totalQty > 0 ? Number((totalVal / totalQty).toFixed(2)) : item.unitValue;

          updated[idx] = {
            ...currentIng,
            stock: Number((currentIng.stock + item.quantity).toFixed(3)),
            costPerUnit: newAvgCost,
            batches: updatedBatches,
            lastUpdated: new Date().toISOString()
          };
        }
      });
      persistSafe(saveIngredients(updated), 'sincronizar datos con SQLite');
      return updated;
    });

    setDetailedInvoices(prev => [invoice, ...prev]);
    persistSafe(saveInvoice(invoice), 'guardar factura de compra');
  };

  // Compras Rápidas Móvil (Unificada en detailedInvoices)
  const addPurchase = (purchaseData: Omit<PurchaseRecord, 'id' | 'costPerUnit'>) => {
    const costPerUnit = Number((purchaseData.totalAmount / purchaseData.quantity).toFixed(2));
    const targetIng = ingredients.find(i => i.id === purchaseData.ingredientId);

    const newRecord: PurchaseRecord = {
      ...purchaseData,
      id: `pur-${Date.now()}`,
      costPerUnit
    };
    setPurchases(prev => [newRecord, ...prev]);

    const nextCode = (8500 + detailedInvoices.length).toString();
    const isTax = targetIng?.isTaxAffected ?? false;
    const taxAmt = isTax ? Number((purchaseData.totalAmount * 0.18).toFixed(2)) : 0;

    const detailedItem: DetailedPurchaseItem = {
      id: `dpi-${Date.now()}`,
      ingredientId: purchaseData.ingredientId,
      code: targetIng?.code || 'S/C',
      name: (targetIng?.name || purchaseData.ingredientName).toUpperCase(),
      itemType: targetIng?.itemType || 'insumo',
      presentation: purchaseData.unit === 'kg' ? 'KILOS' : purchaseData.unit === 'L' ? 'LITROS' : 'UNIDADES',
      quantity: purchaseData.quantity,
      warehouse: 'Almacén Principal',
      isTaxAffected: isTax,
      unitValue: costPerUnit,
      costVariationPercent: 0,
      discount: 0,
      subtotal: purchaseData.totalAmount,
      taxAmount: taxAmt,
      total: purchaseData.totalAmount
    };

    const newInvoice: DetailedPurchaseInvoice = {
      id: `inv-movil-${Date.now()}`,
      codeNumber: nextCode,
      registerDate: new Date().toLocaleDateString('es-PE') + ' ' + new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      purchaseDate: new Date().toLocaleDateString('es-PE') + ' ' + new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      documentType: 'Boleta',
      series: 'BOL-MÓVIL',
      number: nextCode,
      local: companyConfig.tradeName || 'Local Principal',
      supplier: (purchaseData.supplier || 'MERCADO MAYORISTA').toUpperCase(),
      paymentType: 'Contado',
      currency: 'PEN',
      taxOption: 'IMPUESTOS INCLUIDOS',
      items: [detailedItem],
      subtotal: purchaseData.totalAmount,
      globalDiscount: 0,
      taxableOperation: isTax ? purchaseData.totalAmount : 0,
      unaffectedOperation: !isTax ? purchaseData.totalAmount : 0,
      taxes: taxAmt,
      total: purchaseData.totalAmount,
      notes: `Compra rápida desde móvil (${purchaseData.supplier})`,
      status: 'Activo'
    };

    addDetailedInvoice(newInvoice);
  };

  // Batches y Mermas con salida FIFO
  const addBatch = (batchData: Omit<BatchProduction, 'id'>) => {
    const newBatch: BatchProduction = { ...batchData, id: `batch-${Date.now()}` };
    setIngredients(prev => {
      let updated = [...prev];
      batchData.consumedIngredients.forEach(ci => {
        const idx = updated.findIndex(i => i.id === ci.ingredientId);
        if (idx !== -1) {
          const { updatedIngredient } = deductFifoFromIngredient(updated[idx], ci.quantity);
          updated[idx] = updatedIngredient;
        }
      });
      const outIdx = updated.findIndex(i => i.id === batchData.outputIngredientId);
      if (outIdx !== -1) {
        const producedBatch: InventoryBatch = {
          id: `batch-prod-${Date.now()}`,
          date: new Date().toISOString(),
          initialQty: batchData.outputQuantity,
          remainingQty: batchData.outputQuantity,
          unitCost: Number((batchData.costEstimate / batchData.outputQuantity).toFixed(2))
        };
        updated[outIdx] = {
          ...updated[outIdx],
          stock: Number((updated[outIdx].stock + batchData.outputQuantity).toFixed(3)),
          batches: [...(updated[outIdx].batches || []), producedBatch],
          lastUpdated: new Date().toISOString()
        };
      }
      persistSafe(saveIngredients(updated), 'sincronizar datos con SQLite');
      return updated;
    });
    setBatches(prev => [newBatch, ...prev]);
  };

  const addWaste = (wasteData: Omit<WasteRecord, 'id' | 'costLost'>) => {
    const targetIng = ingredients.find(i => i.id === wasteData.ingredientId);
    let costLost = 0;

    setIngredients(prev => {
      const updated = prev.map(ing => {
        if (ing.id === wasteData.ingredientId) {
          const { updatedIngredient, costOfDeduction } = deductFifoFromIngredient(ing, wasteData.quantity);
          costLost = costOfDeduction;
          return updatedIngredient;
        }
        return ing;
      });
      persistSafe(saveIngredients(updated), 'sincronizar datos con SQLite');
      return updated;
    });

    const newWaste: WasteRecord = {
      ...wasteData,
      id: `waste-${Date.now()}`,
      costLost: Number(costLost.toFixed(2)) || (targetIng ? Number((wasteData.quantity * targetIng.costPerUnit).toFixed(2)) : 0)
    };
    setWastes(prev => [newWaste, ...prev]);
    persistSafe(saveWaste(newWaste), 'registrar merma');
  };

  // Gestión de Proveedores
  const addSupplier = (supplierData: Omit<Supplier, 'id' | 'code' | 'createdAt'>) => {
    const nextNum = suppliers.length + 1;
    const code = `PRV-${String(nextNum).padStart(3, '0')}`;
    const newSupplier: Supplier = {
      ...supplierData,
      id: `prv-${Date.now()}`,
      code,
      createdAt: new Date().toISOString()
    };
    setSuppliers(prev => {
      const next = [...prev, newSupplier];
      persistSafe(saveSuppliers(next), 'sincronizar datos con SQLite');
      return next;
    });
  };

  const updateSupplier = (updated: Supplier) => {
    setSuppliers(prev => {
      const next = prev.map(s => (s.id === updated.id ? updated : s));
      persistSafe(saveSuppliers(next), 'sincronizar datos con SQLite');
      return next;
    });
  };

  // Gestión de Combos
  const addCombo = (comboData: Omit<Combo, 'id' | 'createdAt'>) => {
    const newCombo: Combo = {
      ...comboData,
      id: `combo-${Date.now()}`,
      createdAt: new Date().toISOString()
    };
    setCombos(prev => {
      const next = [newCombo, ...prev];
      persistSafe(saveCombos(next), 'guardar combo');
      return next;
    });
  };

  const updateCombo = (updated: Combo) => {
    setCombos(prev => {
      const next = prev.map(c => (c.id === updated.id ? updated : c));
      persistSafe(saveCombos(next), 'actualizar combo');
      return next;
    });
  };

  const deleteCombo = (id: string) => {
    setCombos(prev => {
      const next = prev.filter(c => c.id !== id);
      persistSafe(saveCombos(next), 'eliminar combo');
      return next;
    });
  };

  const toggleComboActive = (id: string) => {
    setCombos(prev => {
      const next = prev.map(c => (c.id === id ? { ...c, isActive: !c.isActive } : c));
      persistSafe(saveCombos(next), 'cambiar estado de combo');
      return next;
    });
  };

  // KDS: Decisión Operativa de Insumo vs Pulpa de Rescate (Global o por Fruta)
  const updateItemSourceType = (
    tableId: string,
    itemId: string,
    sourceType: 'fruta_fresca' | 'pulpa_rescate',
    fruitIngredientId?: string
  ) => {
    setTables(prev => {
      const next = prev.map(tbl => {
        if (tbl.tableId === tableId) {
          return {
            ...tbl,
            items: tbl.items.map(it => {
              if (it.id === itemId) {
                const nextFruitSources = fruitIngredientId
                  ? { ...(it.selectedFruitSources || {}), [fruitIngredientId]: sourceType }
                  : it.selectedFruitSources;
                return {
                  ...it,
                  selectedSourceType: sourceType,
                  selectedFruitSources: nextFruitSources
                };
              }
              return it;
            })
          };
        }
        return tbl;
      });
      const updatedOne = next.find(t => t.tableId === tableId);
      if (updatedOne) {
        persistSafe(patchTable(updatedOne), 'actualizar fuente de fruta en KDS');
      }
      return next;
    });
  };

  // Configuración de Empresa
  const updateCompanyConfig = (updated: Partial<CompanyConfig>) => {
    setCompanyConfig(prev => {
      const next = { ...prev, ...updated };
      persistSafe(saveCompanyConfig(next), 'sincronizar datos con SQLite');
      return next;
    });
  };

  // Órdenes de Compra (OC)
  const addPurchaseOrder = (poData: Omit<PurchaseOrder, 'id' | 'createdAt'>) => {
    const newPo: PurchaseOrder = {
      ...poData,
      id: `po-${Date.now()}`,
      createdAt: new Date().toISOString()
    };
    setPurchaseOrders(prev => {
      const next = [newPo, ...prev];
      persistSafe(savePurchaseOrders(next), 'sincronizar datos con SQLite');
      return next;
    });
  };

  const updatePurchaseOrderStatus = (
    poId: string,
    status: PurchaseOrderStatus,
    extraUpdates?: { convertedToInvoiceId?: string; convertedInvoiceNumber?: string }
  ) => {
    setPurchaseOrders(prev => {
      const next = prev.map(p => p.id === poId ? { ...p, status, ...extraUpdates } : p);
      persistSafe(savePurchaseOrders(next), 'sincronizar datos con SQLite');
      return next;
    });
  };

  const convertPoToInvoice = (poId: string) => {
    const po = purchaseOrders.find(p => p.id === poId);
    if (!po) return;

    const invoiceId = `inv-po-${Date.now()}`;
    const now = new Date().toISOString();

    const invoiceItems: DetailedPurchaseItem[] = po.items.map((item, idx) => {
      const ing = ingredients.find(i => i.id === item.ingredientId);
      return {
        id: `poi-${idx}-${Date.now()}`,
        ingredientId: item.ingredientId,
        code: item.ingredientCode,
        name: item.ingredientName,
        itemType: ing?.itemType || 'insumo',
        presentation: item.unit === 'kg' ? 'KILOS' : item.unit === 'L' ? 'LITROS' : 'UNIDADES',
        quantity: item.quantity,
        warehouse: 'Almacén Principal',
        isTaxAffected: (ing?.isTaxAffected ?? false),
        unitValue: item.unitPrice,
        costVariationPercent: 0,
        discount: 0,
        subtotal: item.subtotal,
        taxAmount: ing?.isTaxAffected ? Number((item.subtotal * 0.18).toFixed(2)) : 0,
        total: ing?.isTaxAffected ? Number((item.subtotal * 1.18).toFixed(2)) : item.subtotal
      };
    });

    const newInvoice: DetailedPurchaseInvoice = {
      id: invoiceId,
      codeNumber: `FAC-${po.poNumber.replace('OC-', '')}`,
      registerDate: now,
      purchaseDate: po.issueDate,
      documentType: 'Factura',
      series: 'F001',
      number: String(Math.floor(Math.random() * 90000) + 10000),
      local: companyConfig.tradeName,
      supplier: po.supplierName,
      paymentType: 'Contado',
      currency: 'PEN',
      taxOption: 'IMPUESTOS INCLUIDOS',
      items: invoiceItems,
      subtotal: po.subtotal,
      globalDiscount: 0,
      taxableOperation: po.taxAmount > 0 ? po.subtotal : 0,
      unaffectedOperation: po.taxAmount === 0 ? po.subtotal : 0,
      taxes: po.taxAmount,
      total: po.total,
      notes: `Generado automáticamente desde ${po.poNumber}`,
      status: 'Activo'
    };

    addDetailedInvoice(newInvoice);

    setPurchaseOrders(prev => {
      const next = prev.map(p => p.id === poId ? { ...p, status: 'recibida' as const, convertedToInvoiceId: invoiceId } : p);
      persistSafe(savePurchaseOrders(next), 'sincronizar datos con SQLite');
      return next;
    });
  };

  // Catálogo Maestro de Toppings
  const addToppingMaster = (topData: Omit<ToppingMaster, 'id'>) => {
    const newTop: ToppingMaster = {
      ...topData,
      id: `top-${Date.now()}`
    };
    setToppingsMaster(prev => {
      const next = [...prev, newTop];
      persistSafe(saveToppingsMaster(next), 'sincronizar datos con SQLite');
      return next;
    });
  };

  const updateToppingMaster = (updated: ToppingMaster) => {
    setToppingsMaster(prev => {
      const next = prev.map(t => t.id === updated.id ? updated : t);
      persistSafe(saveToppingsMaster(next), 'sincronizar datos con SQLite');
      return next;
    });
  };

  const deleteToppingMaster = (id: string) => {
    setToppingsMaster(prev => {
      const next = prev.filter(t => t.id !== id);
      persistSafe(saveToppingsMaster(next), 'sincronizar datos con SQLite');
      return next;
    });
  };

  // Configuración de Mesas del Local
  const addTableConfig = (tblData: Omit<TableConfig, 'id'>) => {
    const newId = `mesa-${Date.now()}`;
    const newConfig: TableConfig = { ...tblData, id: newId };
    setTablesConfig(prev => {
      const next = [...prev, newConfig];
      persistSafe(saveTablesConfig(next), 'sincronizar configuración de mesas');
      return next;
    });
    setTables(prev => {
      const next = [
        ...prev,
        {
          tableId: newId,
          tableName: tblData.numberName,
          status: 'libre' as TableStatus,
          items: [],
          enableDisposables: tblData.zone === 'llevar',
          manualDisposables: [],
          total: 0
        }
      ];
      persistSafe(saveTables(next), 'sincronizar mesas en SQLite');
      return next;
    });
  };

  const updateTableConfig = (tbl: TableConfig) => {
    setTablesConfig(prev => {
      const next = prev.map(t => t.id === tbl.id ? tbl : t);
      persistSafe(saveTablesConfig(next), 'sincronizar configuración de mesas');
      return next;
    });
    setTables(prev => {
      const next = prev.map(t => t.tableId === tbl.id ? { ...t, tableName: tbl.numberName } : t);
      persistSafe(saveTables(next), 'sincronizar mesas en SQLite');
      return next;
    });
  };

  const deleteTableConfig = (id: string) => {
    setTablesConfig(prev => {
      const next = prev.filter(t => t.id !== id);
      persistSafe(saveTablesConfig(next), 'sincronizar configuración de mesas');
      return next;
    });
    setTables(prev => {
      const next = prev.filter(t => t.tableId !== id);
      persistSafe(saveTables(next), 'sincronizar mesas en SQLite');
      return next;
    });
  };

  // 15. Órdenes de Producción (Preparar Recetas / Subrecetas)
  const addProductionOrder = (op: ProductionOrder) => {
    // 1. Descontar insumos requeridos con FIFO
    setIngredients(prevIngredients => {
      let updated = [...prevIngredients];

      op.requiredIngredients.forEach(req => {
        const idx = updated.findIndex(i => i.id === req.ingredientId);
        if (idx !== -1) {
          const qtyToDeduct = req.quantityReal !== undefined && req.quantityReal > 0 ? req.quantityReal : req.quantityRequired;
          const { updatedIngredient } = deductFifoFromIngredient(updated[idx], qtyToDeduct);
          updated[idx] = updatedIngredient;
        }
      });

      // 2. Incrementar stock del producto/subreceta producido con un nuevo lote FIFO
      op.items.forEach(prodItem => {
        const targetId = prodItem.targetIngredientId || prodItem.recipeId;
        const targetIdx = updated.findIndex(i => i.id === targetId || i.code === prodItem.recipeCode);
        if (targetIdx !== -1) {
          const currentTarget = updated[targetIdx];
          const newBatch: InventoryBatch = {
            id: `batch-${op.orderNumber}-${Date.now()}`,
            purchaseInvoiceId: op.orderNumber,
            date: op.preparedAt,
            initialQty: prodItem.resultQuantity,
            remainingQty: prodItem.resultQuantity,
            unitCost: prodItem.unitCost
          };
          const nextBatches = currentTarget.batches ? [...currentTarget.batches, newBatch] : [newBatch];
          const nextStock = Number((currentTarget.stock + prodItem.resultQuantity).toFixed(3));
          updated[targetIdx] = {
            ...currentTarget,
            stock: nextStock,
            batches: nextBatches
          };
        }
      });

      persistSafe(saveIngredients(updated), 'sincronizar datos con SQLite');
      return updated;
    });

    // 3. Registrar mermas si hubo diferencia entre cantidad estimada y resultante
    op.items.forEach(prodItem => {
      if (prodItem.wasteQuantity > 0) {
        addWaste({
          ingredientId: prodItem.targetIngredientId || prodItem.recipeId,
          ingredientName: prodItem.recipeName,
          quantity: prodItem.wasteQuantity,
          unit: prodItem.unit,
          reason: 'merma_corte',
          notes: `Merma en ${op.orderNumber} (${prodItem.wastePercent.toFixed(1)}%)`,
          date: op.preparedAt
        });
      }
    });

    // 4. Guardar orden de producción
    setProductionOrders(prev => {
      const next = [op, ...prev];
      persistSafe(saveProductionOrder(op), 'sincronizar datos con SQLite');
      return next;
    });
  };

  const updateProductionOrderStatus = (id: string, status: ProductionOrderStatus) => {
    setProductionOrders(prev => {
      const next = prev.map(p => p.id === id ? { ...p, status } : p);
      const updatedOp = next.find(p => p.id === id);
      if (updatedOp) persistSafe(saveProductionOrder(updatedOp), 'sincronizar datos con SQLite');
      return next;
    });
  };

  const deleteProductionOrder = (id: string) => {
    setProductionOrders(prev => {
      const next = prev.filter(p => p.id !== id);
      persistSafe(deleteProductionOrderApi(id), 'sincronizar datos con SQLite');
      return next;
    });
  };

  // Métricas
  const totalSalesToday = orders.reduce((acc, curr) => acc + curr.total, 0);
  const ordersCountToday = orders.length;
  const averageFoodCostToday = orders.length > 0
    ? Number(
        (
          (orders.reduce((acc, curr) => acc + curr.totalFoodCost, 0) /
            Math.max(1, totalSalesToday)) *
          100
        ).toFixed(1)
      )
    : 45.0;

  // Métricas de descartables: costo real vs. cobrado (para control de márgenes)
  const disposablesCostToday = orders.reduce((acc, curr) => acc + (curr.disposablesCostReal || 0), 0);
  const disposablesRevenueToday = orders.reduce((acc, curr) => acc + (curr.disposablesCharged || 0), 0);

  return (
    <AppContext.Provider
      value={{
        themeMode,
        setThemeMode,
        toggleTheme,
        brandColor,
        setBrandColor,
        brandHex,
        menuConfig,
        updateMenuConfig,
        addNewProductRecipe,
        updateProductRecipe,
        addRecipeCategory,
        ingredients,
        updateIngredientStock,
        updateIngredient,
        applySuggestedStockLevels,
        addIngredient,
        customIngredientCategories,
        ingredientCategories,
        addIngredientCategory,
        updateIngredientCategory,
        deleteIngredientCategory,
        tables,
        activeTableId,
        setActiveTableId,
        updateTableItems,
        addManualDisposableToTable,
        removeManualDisposableFromTable,
        sendTableToKitchen,
        checkoutAndCloseTable,
        voidTableItemsWithReason,
        transferTable,
        toggleProductActive,
        cancelTable,
        addTakeoutTable,
        removeTakeoutTable,
        mergeTables,
        unmergeTable,
        kdsOrders,
        markKdsItemsReady,
        markSingleKdsItemReady,
        recallLastKdsDispatch,
        kdsRecallCount: kdsRecallHistory.length,
        orders,
        createOrder,
        detailedInvoices,
        addDetailedInvoice,
        purchases,
        addPurchase,
        batches,
        addBatch,
        wastes,
        addWaste,
        suppliers,
        addSupplier,
        updateSupplier,
        combos,
        addCombo,
        updateCombo,
        deleteCombo,
        toggleComboActive,
        companyConfig,
        updateCompanyConfig,
        purchaseOrders,
        addPurchaseOrder,
        updatePurchaseOrderStatus,
        convertPoToInvoice,
        toppingsMaster,
        addToppingMaster,
        updateToppingMaster,
        deleteToppingMaster,
        tablesConfig,
        addTableConfig,
        updateTableConfig,
        deleteTableConfig,
        productionOrders,
        addProductionOrder,
        updateProductionOrderStatus,
        deleteProductionOrder,
        updateItemSourceType,
        totalSalesToday,
        ordersCountToday,
        averageFoodCostToday,
        disposablesCostToday,
        disposablesRevenueToday,
        vaultChecking,
        vaultInitialized,
        vaultUnlocked,
        vaultHasPlainDb,
        vaultIsLocalClient,
        vaultLockedOutSeconds,
        setupVault,
        completeVaultSetup,
        unlockVault,
        lockVault,
        resetAdminPinWithVault,
        hasDefaultDemoPins,
        isInitialLoading,
        syncError,
        saveError,
        dismissSaveError,
        retrySync,
        authChecking,
        authRequirePin,
        currentUser,
        loginUsers,
        loginWithPin,
        logout,
        setRequireAuthConfig,
        cashShifts,
        activeCashShift,
        openCashShift,
        addCashMovement,
        closeCashShift
      }}
    >
      {children}
    </AppContext.Provider>
  );
};

export const useApp = () => {
  const context = useContext(AppContext);
  if (!context) {
    throw new Error('useApp debe ser usado dentro de un AppProvider');
  }
  return context;
};
