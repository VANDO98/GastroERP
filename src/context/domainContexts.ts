import { useApp } from './appContextCore';

/**
 * Hook acotado al dominio de Tema y Paleta Frutal Colorfigures.
 */
export function useThemeContext() {
  const ctx = useApp();
  return {
    themeMode: ctx.themeMode,
    setThemeMode: ctx.setThemeMode,
    toggleTheme: ctx.toggleTheme,
    brandColor: ctx.brandColor,
    setBrandColor: ctx.setBrandColor,
    brandHex: ctx.brandHex
  };
}

/**
 * Hook acotado al dominio de Salón, POS, KDS, Mesas y Órdenes.
 */
export function usePosContext() {
  const ctx = useApp();
  return {
    tables: ctx.tables,
    activeTableId: ctx.activeTableId,
    setActiveTableId: ctx.setActiveTableId,
    updateTableItems: ctx.updateTableItems,
    addManualDisposableToTable: ctx.addManualDisposableToTable,
    removeManualDisposableFromTable: ctx.removeManualDisposableFromTable,
    sendTableToKitchen: ctx.sendTableToKitchen,
    checkoutAndCloseTable: ctx.checkoutAndCloseTable,
    voidTableItemsWithReason: ctx.voidTableItemsWithReason,
    transferTable: ctx.transferTable,
    toggleProductActive: ctx.toggleProductActive,
    cancelTable: ctx.cancelTable,
    addTakeoutTable: ctx.addTakeoutTable,
    removeTakeoutTable: ctx.removeTakeoutTable,
    mergeTables: ctx.mergeTables,
    unmergeTable: ctx.unmergeTable,
    kdsOrders: ctx.kdsOrders,
    markKdsItemsReady: ctx.markKdsItemsReady,
    markSingleKdsItemReady: ctx.markSingleKdsItemReady,
    recallLastKdsDispatch: ctx.recallLastKdsDispatch,
    kdsRecallCount: ctx.kdsRecallCount,
    updateItemSourceType: ctx.updateItemSourceType,
    orders: ctx.orders,
    createOrder: ctx.createOrder,
    tablesConfig: ctx.tablesConfig,
    addTableConfig: ctx.addTableConfig,
    updateTableConfig: ctx.updateTableConfig,
    deleteTableConfig: ctx.deleteTableConfig
  };
}

/**
 * Hook acotado al dominio de Inventario, Compras, Proveedores, Producción y Mermas.
 */
export function useInventoryContext() {
  const ctx = useApp();
  return {
    ingredients: ctx.ingredients,
    updateIngredientStock: ctx.updateIngredientStock,
    updateIngredient: ctx.updateIngredient,
    applySuggestedStockLevels: ctx.applySuggestedStockLevels,
    addIngredient: ctx.addIngredient,
    bulkImportIngredients: ctx.bulkImportIngredients,
    customIngredientCategories: ctx.customIngredientCategories,
    ingredientCategories: ctx.ingredientCategories,
    addIngredientCategory: ctx.addIngredientCategory,
    updateIngredientCategory: ctx.updateIngredientCategory,
    deleteIngredientCategory: ctx.deleteIngredientCategory,
    detailedInvoices: ctx.detailedInvoices,
    addDetailedInvoice: ctx.addDetailedInvoice,
    purchases: ctx.purchases,
    addPurchase: ctx.addPurchase,
    batches: ctx.batches,
    addBatch: ctx.addBatch,
    purchaseOrders: ctx.purchaseOrders,
    addPurchaseOrder: ctx.addPurchaseOrder,
    updatePurchaseOrderStatus: ctx.updatePurchaseOrderStatus,
    convertPoToInvoice: ctx.convertPoToInvoice,
    wastes: ctx.wastes,
    addWaste: ctx.addWaste,
    productionOrders: ctx.productionOrders,
    addProductionOrder: ctx.addProductionOrder,
    updateProductionOrderStatus: ctx.updateProductionOrderStatus,
    deleteProductionOrder: ctx.deleteProductionOrder,
    suppliers: ctx.suppliers,
    addSupplier: ctx.addSupplier,
    updateSupplier: ctx.updateSupplier
  };
}

/**
 * Hook acotado al dominio de Catálogo, Carta/Recetas, Toppings, Combos y Empresa.
 */
export function useCatalogContext() {
  const ctx = useApp();
  return {
    menuConfig: ctx.menuConfig,
    updateMenuConfig: ctx.updateMenuConfig,
    addNewProductRecipe: ctx.addNewProductRecipe,
    updateProductRecipe: ctx.updateProductRecipe,
    addRecipeCategory: ctx.addRecipeCategory,
    bulkImportRecipes: ctx.bulkImportRecipes,
    toppingsMaster: ctx.toppingsMaster,
    addToppingMaster: ctx.addToppingMaster,
    updateToppingMaster: ctx.updateToppingMaster,
    deleteToppingMaster: ctx.deleteToppingMaster,
    combos: ctx.combos,
    addCombo: ctx.addCombo,
    updateCombo: ctx.updateCombo,
    deleteCombo: ctx.deleteCombo,
    toggleComboActive: ctx.toggleComboActive,
    companyConfig: ctx.companyConfig,
    updateCompanyConfig: ctx.updateCompanyConfig
  };
}

/**
 * Hook acotado al dominio de Turnos de Caja, Arqueo Z y Métricas del día.
 */
export function useCashShiftContext() {
  const ctx = useApp();
  return {
    cashShifts: ctx.cashShifts,
    activeCashShift: ctx.activeCashShift,
    openCashShift: ctx.openCashShift,
    addCashMovement: ctx.addCashMovement,
    closeCashShift: ctx.closeCashShift,
    totalSalesToday: ctx.totalSalesToday,
    ordersCountToday: ctx.ordersCountToday,
    averageFoodCostToday: ctx.averageFoodCostToday,
    disposablesCostToday: ctx.disposablesCostToday,
    disposablesRevenueToday: ctx.disposablesRevenueToday
  };
}

/**
 * Hook acotado al dominio de Bóveda SQLCipher, Autenticación por PIN y Sincronización.
 */
export function useSecurityContext() {
  const ctx = useApp();
  return {
    vaultChecking: ctx.vaultChecking,
    vaultInitialized: ctx.vaultInitialized,
    vaultUnlocked: ctx.vaultUnlocked,
    vaultHasPlainDb: ctx.vaultHasPlainDb,
    vaultIsLocalClient: ctx.vaultIsLocalClient,
    vaultLockedOutSeconds: ctx.vaultLockedOutSeconds,
    setupVault: ctx.setupVault,
    completeVaultSetup: ctx.completeVaultSetup,
    unlockVault: ctx.unlockVault,
    lockVault: ctx.lockVault,
    resetAdminPinWithVault: ctx.resetAdminPinWithVault,
    hasDefaultDemoPins: ctx.hasDefaultDemoPins,
    isInitialLoading: ctx.isInitialLoading,
    syncError: ctx.syncError,
    saveError: ctx.saveError,
    dismissSaveError: ctx.dismissSaveError,
    retrySync: ctx.retrySync,
    authChecking: ctx.authChecking,
    authRequirePin: ctx.authRequirePin,
    currentUser: ctx.currentUser,
    loginUsers: ctx.loginUsers,
    loginWithPin: ctx.loginWithPin,
    logout: ctx.logout,
    setRequireAuthConfig: ctx.setRequireAuthConfig
  };
}
