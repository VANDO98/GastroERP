import React, { useState, useEffect } from 'react';
import {
  ShoppingCart,
  Clock,
  Sun,
  Moon,
  Palette,
  Lock,
  Wifi,
  AlertTriangle,
  X
} from 'lucide-react';
import { useApp, type StaffRole } from '../../context/AppContext';
import { SodaIcon } from '../ui/SodaIcons';
import { MobilePosView } from './MobilePosView';
import { MobileKdsView } from './MobileKdsView';

declare global {
  interface Window {
    GastroAndroidBridge?: {
      openServerSettings?: () => void;
      vibrate?: (ms: number) => void;
      getServerUrl?: () => string;
    };
  }
}

export type MobileMainTab = 'pos' | 'kds';

export function detectAndroidAppMode(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const path = window.location.pathname.toLowerCase();
    if (path === '/movil' || path.startsWith('/movil/') || path === '/mobile' || path.startsWith('/mobile/')) {
      return true;
    }
    const params = new URLSearchParams(window.location.search);
    const appParam = (params.get('app') || '').toLowerCase();
    if (appParam === 'android' || appParam === 'movil' || appParam === 'mobile') {
      return true;
    }
    if (navigator.userAgent.includes('GastroPOSAndroid')) {
      return true;
    }
  } catch {
    return false;
  }
  return false;
}

function canUseMobileTab(role: StaffRole | undefined | null, tab: MobileMainTab): boolean {
  if (!role) return true;
  if (tab === 'pos') return role === 'admin' || role === 'caja' || role === 'mozo';
  return role === 'admin' || role === 'caja' || role === 'mozo' || role === 'barra';
}

export const MobileAppShell: React.FC = () => {
  const {
    themeMode,
    toggleTheme,
    companyConfig,
    currentUser,
    logout,
    kdsOrders,
    activeCashShift,
    saveError,
    dismissSaveError,
    retrySync
  } = useApp();

  const isLight = themeMode !== 'dark';
  const userRole = currentUser?.role;
  const allowPos = canUseMobileTab(userRole, 'pos');
  const allowKds = canUseMobileTab(userRole, 'kds');

  const [activeTab, setActiveTab] = useState<MobileMainTab>(() =>
    allowPos ? 'pos' : 'kds'
  );
  const hasNativeBridge = Boolean(
    typeof window !== 'undefined' && window.GastroAndroidBridge?.openServerSettings
  );

  // Asegurar pestaña permitida según el rol activo
  const resolvedTab: MobileMainTab =
    activeTab === 'pos' && !allowPos
      ? 'kds'
      : activeTab === 'kds' && !allowKds
      ? 'pos'
      : activeTab;

  useEffect(() => {
    document.documentElement.classList.add('android-app');
    return () => {
      document.documentElement.classList.remove('android-app');
    };
  }, []);

  const titleText = resolvedTab === 'pos' ? 'POS Salón' : 'KDS Barra';

  return (
    <div
      className={`h-screen max-h-screen w-full flex flex-col overflow-hidden antialiased select-none ${
        isLight ? 'bg-slate-100 text-slate-900' : 'bg-slate-950 text-slate-100'
      }`}
    >
      {/* Barra superior estilo Material 3 (56px) */}
      <header
        className={`h-14 shrink-0 px-3 border-b flex items-center justify-between gap-2 z-30 safe-pt ${
          isLight
            ? 'bg-white border-slate-200 text-slate-900 shadow-sm'
            : 'bg-slate-900 border-slate-800 text-slate-100'
        }`}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-gradient-to-tr from-orange-500 to-amber-400 flex items-center justify-center shadow shrink-0">
            <SodaIcon name="cup" size={22} />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 leading-tight">
              <h1 className="font-black text-base tracking-tight truncate">
                {titleText}
              </h1>
              <span
                title={
                  activeCashShift
                    ? `Caja abierta (S/ ${activeCashShift.openingCash.toFixed(0)})`
                    : 'Sin turno de caja abierto'
                }
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold border shrink-0 ${
                  activeCashShift
                    ? isLight
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-300'
                      : 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                    : isLight
                    ? 'bg-amber-50 text-amber-800 border-amber-300'
                    : 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                }`}
              >
                <span
                  className={`w-2 h-2 rounded-full ${
                    activeCashShift ? 'bg-emerald-500' : 'bg-amber-500'
                  }`}
                />
                <span>{activeCashShift ? 'Caja ON' : 'Sin Caja'}</span>
              </span>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate font-medium">
              {companyConfig?.tradeName || 'GastroERP Móvil'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {hasNativeBridge && (
            <button
              type="button"
              onClick={() => window.GastroAndroidBridge?.openServerSettings?.()}
              aria-label="Configurar IP del Servidor Wi-Fi"
              title="Cambiar IP del Servidor Wi-Fi"
              className={`w-10 h-10 rounded-xl border flex items-center justify-center transition-all active:scale-95 ${
                isLight
                  ? 'bg-cyan-50 border-cyan-300 text-cyan-700'
                  : 'bg-cyan-500/15 border-cyan-500/30 text-cyan-300'
              }`}
            >
              <Wifi className="w-5 h-5" />
            </button>
          )}

          <button
            type="button"
            onClick={toggleTheme}
            aria-label="Cambiar tema visual"
            className={`w-10 h-10 rounded-xl border flex items-center justify-center transition-all active:scale-95 ${
              themeMode === 'paper'
                ? 'bg-[#fffdf6] border-[#231e16]/70 text-[#231e16]'
                : isLight
                ? 'bg-amber-50 border-amber-300 text-amber-700'
                : 'bg-slate-800 border-slate-700 text-amber-400'
            }`}
          >
            {themeMode === 'paper' ? (
              <Palette className="w-5 h-5" style={{ color: 'var(--brand)' }} />
            ) : isLight ? (
              <Sun className="w-5 h-5" />
            ) : (
              <Moon className="w-5 h-5" />
            )}
          </button>

          {currentUser && (
            <button
              type="button"
              onClick={logout}
              aria-label="Cerrar o cambiar usuario"
              className={`h-10 px-2.5 rounded-xl border flex items-center gap-1.5 text-xs font-black transition-all active:scale-95 ${
                isLight
                  ? 'bg-slate-100 border-slate-300 text-slate-800'
                  : 'bg-slate-800 border-slate-700 text-slate-200'
              }`}
            >
              <Lock className="w-4 h-4 text-orange-500 shrink-0" />
              <span className="uppercase font-mono">{currentUser.role}</span>
            </button>
          )}
        </div>
      </header>

      {/* Banner de error de guardado si ocurre desconexión */}
      {saveError && (
        <div
          role="alert"
          className={`px-3 py-2 border-b flex items-center justify-between gap-2 text-xs font-bold shrink-0 ${
            isLight
              ? 'bg-rose-50 border-rose-300 text-rose-900'
              : 'bg-rose-950/90 border-rose-500/40 text-rose-200'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            <AlertTriangle className="w-4 h-4 text-rose-500 shrink-0" />
            <span className="truncate">{saveError}</span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                dismissSaveError();
                retrySync();
              }}
              className="px-2.5 py-1.5 rounded-lg bg-rose-600 text-white font-black text-xs"
            >
              Reintentar
            </button>
            <button
              type="button"
              onClick={dismissSaveError}
              aria-label="Cerrar alerta"
              className="p-1.5 rounded-lg text-rose-500"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Contenido principal exclusivo POS / KDS */}
      <main className="flex-1 flex flex-col overflow-hidden min-h-0">
        {resolvedTab === 'pos' && allowPos ? (
          <MobilePosView />
        ) : (
          <MobileKdsView />
        )}
      </main>

      {/* Barra inferior Material 3 exclusiva de POS y KDS Barra */}
      <nav
        aria-label="Navegación Móvil POS y KDS"
        className={`h-16 shrink-0 border-t flex items-center justify-around px-3 z-30 safe-pb ${
          isLight
            ? 'bg-white border-slate-200 text-slate-600'
            : 'bg-slate-900 border-slate-800 text-slate-400'
        }`}
      >
        {allowPos && (
          <button
            type="button"
            onClick={() => setActiveTab('pos')}
            className={`flex-1 h-full flex flex-col items-center justify-center gap-0.5 transition-all ${
              resolvedTab === 'pos'
                ? 'text-orange-600 dark:text-orange-400 font-black'
                : 'font-semibold opacity-75'
            }`}
          >
            <div
              className={`px-5 py-1 rounded-full transition-colors ${
                resolvedTab === 'pos'
                  ? 'bg-orange-500/15'
                  : 'bg-transparent'
              }`}
            >
              <ShoppingCart className="w-5 h-5" />
            </div>
            <span className="text-xs leading-none">POS Mesas</span>
          </button>
        )}

        {allowKds && (
          <button
            type="button"
            onClick={() => setActiveTab('kds')}
            className={`flex-1 h-full flex flex-col items-center justify-center gap-0.5 transition-all relative ${
              resolvedTab === 'kds'
                ? 'text-orange-600 dark:text-orange-400 font-black'
                : 'font-semibold opacity-75'
            }`}
          >
            <div
              className={`px-5 py-1 rounded-full transition-colors relative ${
                resolvedTab === 'kds'
                  ? 'bg-orange-500/15'
                  : 'bg-transparent'
              }`}
            >
              <Clock className="w-5 h-5" />
              {kdsOrders.length > 0 && (
                <span className="absolute -top-1 right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-600 text-white text-[10px] font-mono font-black flex items-center justify-center">
                  {kdsOrders.length}
                </span>
              )}
            </div>
            <span className="text-xs leading-none">KDS Barra</span>
          </button>
        )}
      </nav>
    </div>
  );
};
