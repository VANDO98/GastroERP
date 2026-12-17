import { lazy, Suspense, useEffect, useState } from 'react';
import { AppProvider, useApp } from './context/AppContext';
import { Navbar, canAccessTab } from './components/Navbar';
import type { NavTabType } from './components/Navbar';
import { PinLockScreen } from './components/PinLockScreen';
import { VaultUnlockScreen } from './components/VaultUnlockScreen';
import { detectAndroidAppMode } from './lib/deviceMode';
import { ShoppingCart, Clock, Layers, Receipt, Database, RefreshCw, AlertTriangle, X } from 'lucide-react';

const MobileAppShell = lazy(() =>
  import('./components/mobile/MobileAppShell').then(m => ({ default: m.MobileAppShell }))
);

const PosModule = lazy(() => import('./components/PosModule').then(m => ({ default: m.PosModule })));
const KdsModule = lazy(() => import('./components/KdsModule').then(m => ({ default: m.KdsModule })));
const RecipesModule = lazy(() => import('./components/RecipesModule').then(m => ({ default: m.RecipesModule })));
const IngredientsModule = lazy(() => import('./components/IngredientsModule').then(m => ({ default: m.IngredientsModule })));
const DetailedPurchasesModule = lazy(() =>
  import('./components/DetailedPurchasesModule').then(m => ({ default: m.DetailedPurchasesModule }))
);
const PurchasesModule = lazy(() => import('./components/PurchasesModule').then(m => ({ default: m.PurchasesModule })));
const ProductionWasteModule = lazy(() =>
  import('./components/ProductionWasteModule').then(m => ({ default: m.ProductionWasteModule }))
);
const SuppliersModule = lazy(() => import('./components/SuppliersModule').then(m => ({ default: m.SuppliersModule })));
const KardexModule = lazy(() => import('./components/KardexModule').then(m => ({ default: m.KardexModule })));
const CombosModule = lazy(() => import('./components/CombosModule').then(m => ({ default: m.CombosModule })));
const SalesHistoryModule = lazy(() =>
  import('./components/SalesHistoryModule').then(m => ({ default: m.SalesHistoryModule }))
);
const ReportsModule = lazy(() =>
  import('./components/ReportsModule').then(m => ({ default: m.ReportsModule }))
);
const PurchaseOrdersModule = lazy(() =>
  import('./components/PurchaseOrdersModule').then(m => ({ default: m.PurchaseOrdersModule }))
);
const ToppingsMasterModule = lazy(() =>
  import('./components/ToppingsMasterModule').then(m => ({ default: m.ToppingsMasterModule }))
);
const BillingModule = lazy(() =>
  import('./components/BillingModule').then(m => ({ default: m.BillingModule }))
);
const SettingsModule = lazy(() => import('./components/SettingsModule').then(m => ({ default: m.SettingsModule })));

function AppContent() {
  const [activeTab, setActiveTab] = useState<NavTabType>('pos');
  const {
    themeMode,
    vaultChecking,
    vaultInitialized,
    vaultUnlocked,
    vaultHasPlainDb,
    vaultIsLocalClient,
    vaultLockedOutSeconds,
    setupVault,
    completeVaultSetup,
    unlockVault,
    resetAdminPinWithVault,
    isInitialLoading,
    syncError,
    saveError,
    fiscalEnvironmentWarning,
    dismissSaveError,
    retrySync,
    authChecking,
    authRequirePin,
    currentUser,
    loginUsers,
    loginWithPin,
    companyConfig
  } = useApp();
  const isLight = themeMode !== 'dark';
  const isAndroidAppMode = detectAndroidAppMode();

  useEffect(() => {
    if (isAndroidAppMode) {
      document.documentElement.classList.add('android-app');
    } else {
      document.documentElement.classList.remove('android-app');
    }
  }, [isAndroidAppMode]);

  useEffect(() => {
    if (currentUser && !canAccessTab(currentUser.role, activeTab)) {
      setActiveTab(currentUser.role === 'barra' ? 'kds' : 'pos');
    }
  }, [currentUser, activeTab]);

  // Pantalla de Bóveda SQLCipher (Migración / Desbloqueo en RAM)
  if (!vaultChecking && !vaultUnlocked && !syncError) {
    return (
      <VaultUnlockScreen
        initialized={vaultInitialized}
        hasPlainDb={vaultHasPlainDb}
        isLocalClient={vaultIsLocalClient}
        lockedOutSeconds={vaultLockedOutSeconds}
        themeMode={themeMode}
        onSetupVault={setupVault}
        onUnlockVault={unlockVault}
        onCompleteSetup={completeVaultSetup}
      />
    );
  }

  // Pantalla de bloqueo por PIN si está habilitada la autenticación
  if (!authChecking && authRequirePin && !currentUser) {
    return (
      <PinLockScreen
        tradeName={companyConfig?.tradeName}
        themeMode={themeMode}
        isLocalClient={vaultIsLocalClient}
        users={loginUsers}
        onLogin={loginWithPin}
        onResetAdminPin={resetAdminPinWithVault}
      />
    );
  }

  // Pantalla de arranque y conexión con SQLite
  if (vaultChecking || authChecking || isInitialLoading) {
    return (
      <div className={`h-screen w-screen flex flex-col items-center justify-center p-6 select-none ${
        isLight ? 'bg-slate-100 text-slate-800' : 'bg-slate-950 text-slate-100'
      }`}>
        <div className="flex flex-col items-center max-w-sm text-center">
          <div className="w-16 h-16 rounded-2xl bg-orange-500/10 border border-orange-500/30 flex items-center justify-center mb-4">
            <Database className="w-8 h-8 text-orange-500 animate-pulse" />
          </div>
          <h2 className="text-xl font-black mb-1 tracking-tight">Cargando Base de Datos ERP</h2>
          <p className="text-xs text-slate-500 mb-6">
            Sincronizando recetas, inventario y mesas en tiempo real desde SQLite...
          </p>

          {syncError && (
            <div className="w-full p-4 mb-4 rounded-2xl bg-rose-500/10 border border-rose-500/30 text-rose-400 text-xs text-left animate-in fade-in">
              <p className="font-bold flex items-center gap-1.5">
                <span>⚠️</span> Conexión pendiente con el servidor local
              </p>
              <p className="font-mono mt-1 text-[11px] text-rose-300/80">{syncError}</p>
              <button
                type="button"
                onClick={retrySync}
                className="mt-3 w-full py-2 px-3 bg-rose-600 hover:bg-rose-500 text-white font-bold rounded-xl text-xs transition-colors flex items-center justify-center gap-2 shadow"
              >
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                <span>Reintentar Conexión</span>
              </button>
            </div>
          )}
        </div>
      </div>
    );
  }

  const lazyFallback = (
    <div className={`flex-1 flex items-center justify-center p-6 ${isLight ? 'text-slate-600' : 'text-slate-400'}`}>
      <div className="flex items-center gap-2 text-xs font-bold">
        <RefreshCw className="w-4 h-4 animate-spin text-orange-500" />
        <span>Cargando módulo...</span>
      </div>
    </div>
  );

  if (isAndroidAppMode) {
    return (
      <Suspense fallback={<div className="h-screen w-screen flex flex-col bg-slate-100">{lazyFallback}</div>}>
        <MobileAppShell />
      </Suspense>
    );
  }

  return (
    <div className={`h-screen max-h-screen flex flex-col font-sans select-none antialiased transition-colors overflow-hidden ${isLight ? 'bg-slate-50 text-slate-900' : 'bg-slate-950 text-slate-100'}`}>
      {/* Barra superior de navegación y métricas */}
      <Navbar activeTab={activeTab} setActiveTab={setActiveTab} />

      {fiscalEnvironmentWarning && (
        <div
          role="alert"
          className={`px-4 py-2 border-b flex items-center gap-2 text-xs font-black ${
            isLight
              ? 'bg-amber-100 border-amber-300 text-amber-950'
              : 'bg-amber-950/90 border-amber-500/50 text-amber-200'
          }`}
        >
          <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
          <span>{fiscalEnvironmentWarning}</span>
        </div>
      )}

      {saveError && (
        <div
          role="alert"
          className={`px-4 py-2 border-b flex flex-wrap items-center justify-between gap-2 text-xs font-bold ${
            isLight
              ? 'bg-rose-50 border-rose-300 text-rose-900'
              : 'bg-rose-950/80 border-rose-500/40 text-rose-200'
          }`}
        >
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-rose-500 shrink-0" />
            <span>{saveError}</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                dismissSaveError();
                retrySync();
              }}
              className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-[11px] font-black cursor-pointer"
            >
              Resincronizar
            </button>
            <button
              type="button"
              onClick={dismissSaveError}
              aria-label="Cerrar alerta de guardado"
              className={`p-1 rounded-lg ${
                isLight ? 'hover:bg-rose-200 text-rose-700' : 'hover:bg-rose-900 text-rose-300'
              }`}
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Contenedor dinámico con carga diferida por módulo */}
      <main
        className={
          activeTab === 'pos'
            ? 'flex-1 flex flex-col overflow-hidden min-h-0 min-w-0 pb-14 sm:pb-0'
            : 'flex-1 overflow-y-auto overflow-x-hidden min-h-0 min-w-0 pb-14 sm:pb-0'
        }
      >
        <Suspense fallback={lazyFallback}>
          {activeTab === 'pos' && <PosModule onNavigateToCash={() => setActiveTab('sales-history')} />}
          {activeTab === 'kds' && <KdsModule />}
          {activeTab === 'recipes' && <RecipesModule />}
          {activeTab === 'toppings-master' && <ToppingsMasterModule />}
          {activeTab === 'combos' && <CombosModule />}
          {activeTab === 'sales-history' && <SalesHistoryModule />}
          {activeTab === 'reports' && <ReportsModule />}
          {activeTab === 'ingredients' && <IngredientsModule onNavigateKardex={() => setActiveTab('kardex')} />}
          {activeTab === 'kardex' && <KardexModule />}
          {activeTab === 'purchase-orders' && <PurchaseOrdersModule />}
          {activeTab === 'purchases-erp' && <DetailedPurchasesModule />}
          {activeTab === 'purchases-mobile' && <PurchasesModule />}
          {activeTab === 'production' && <ProductionWasteModule />}
          {activeTab === 'suppliers' && <SuppliersModule />}
          {activeTab === 'billing' && canAccessTab(currentUser?.role, 'billing') && <BillingModule />}
          {activeTab === 'settings' && <SettingsModule />}
        </Suspense>
      </main>

      {/* Barra de navegación inferior fija para móviles (filtrada por rol) */}
      <nav className={`sm:hidden flex h-14 fixed bottom-0 left-0 right-0 border-t items-center justify-around z-30 px-2 ${
        isLight ? 'bg-white border-slate-200 text-slate-700' : 'bg-slate-900 border-slate-800 text-slate-300'
      }`}>
        {canAccessTab(currentUser?.role, 'pos') && (
          <button
            onClick={() => setActiveTab('pos')}
            className={`flex flex-col items-center justify-center flex-1 py-1 ${
              activeTab === 'pos' ? 'text-orange-500 font-bold' : 'text-slate-400'
            }`}
          >
            <ShoppingCart className="w-5 h-5" />
            <span className="text-[10px] mt-0.5">POS</span>
          </button>
        )}

        {canAccessTab(currentUser?.role, 'kds') && (
          <button
            onClick={() => setActiveTab('kds')}
            className={`flex flex-col items-center justify-center flex-1 py-1 ${
              activeTab === 'kds' ? 'text-orange-500 font-bold' : 'text-slate-400'
            }`}
          >
            <Clock className="w-5 h-5" />
            <span className="text-[10px] mt-0.5">KDS Barra</span>
          </button>
        )}

        {canAccessTab(currentUser?.role, 'sales-history') && (
          <button
            onClick={() => setActiveTab('sales-history')}
            className={`flex flex-col items-center justify-center flex-1 py-1 ${
              activeTab === 'sales-history' ? 'text-orange-500 font-bold' : 'text-slate-400'
            }`}
          >
            <Receipt className="w-5 h-5" />
            <span className="text-[10px] mt-0.5">Ventas/Caja</span>
          </button>
        )}

        {canAccessTab(currentUser?.role, 'production') && (
          <button
            onClick={() => setActiveTab('production')}
            className={`flex flex-col items-center justify-center flex-1 py-1 ${
              activeTab === 'production' ? 'text-orange-500 font-bold' : 'text-slate-400'
            }`}
          >
            <Layers className="w-5 h-5" />
            <span className="text-[10px] mt-0.5">Producción</span>
          </button>
        )}
      </nav>
    </div>
  );
}

function App() {
  return (
    <AppProvider>
      <AppContent />
    </AppProvider>
  );
}

export default App;
