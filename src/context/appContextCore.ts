import { createContext, useContext } from 'react';
import type {
  Ingredient,
  MenuConfig,
  Order,
  OrderItem,
  PurchaseRecord,
  BatchProduction,
  WasteRecord,
  TableOrder,
  DetailedPurchaseInvoice,
  Product,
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
  CashShift
} from '../types';
import type { LoginStaffOption } from '../services/apiService';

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
  igvRate?: number;
  taxRegime?: 'GENERAL' | 'MYPE_RESTAURANTE' | 'NRUS';
}

export type StaffRole = 'master_tech' | 'admin' | 'caja' | 'mozo' | 'barra';

export interface AuthUser {
  id: string;
  name: string;
  role: StaffRole;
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

export interface AppContextType {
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
  bulkImportRecipes: (payload: { nextMenuConfig: MenuConfig; nextIngredients?: Ingredient[] }) => Promise<void>;

  // Insumos e Inventario Maestro
  ingredients: Ingredient[];
  updateIngredientStock: (id: string, delta: number) => void;
  updateIngredient: (updated: Ingredient) => void;
  applySuggestedStockLevels: (updates: Array<{ ingredientId: string; minStock?: number; maxStock?: number | null }>) => void;
  addIngredient: (newIng: Omit<Ingredient, 'id' | 'batches'> & { initialUnitCost?: number }) => void;
  bulkImportIngredients: (payload: {
    nextIngredients: Ingredient[];
    categoriesToUpsert: IngredientCategory[];
  }) => Promise<void>;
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
  disposablesCostToday: number;
  disposablesRevenueToday: number;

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
  fiscalEnvironmentWarning: string | null;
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

export const AppContext = createContext<AppContextType | undefined>(undefined);

export const useApp = (): AppContextType => {
  const context = useContext(AppContext);
  if (!context) {
    throw new Error('useApp debe ser usado dentro de un AppProvider');
  }
  return context;
};
