import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { Lock, Delete, LogIn, ShieldCheck, AlertCircle, ArrowLeftRight } from 'lucide-react';
import type { ThemeMode } from '../context/AppContext';
import type { LoginStaffOption } from '../services/apiService';
import { SodaIcon } from './ui/SodaIcons';

interface PinLockScreenProps {
  tradeName?: string;
  themeMode: ThemeMode;
  isLocalClient?: boolean;
  users: LoginStaffOption[];
  onLogin: (userId: string, pin: string) => Promise<void>;
  onResetAdminPin?: (masterPassword: string, newPin: string) => Promise<void>;
}

const ROLE_META: Record<
  LoginStaffOption['role'],
  { label: string; avatarClass: string; badgeLight: string; badgeDark: string }
> = {
  master_tech: {
    label: 'Master Tech',
    avatarClass: 'bg-gradient-to-tr from-indigo-600 to-cyan-500 text-white',
    badgeLight: 'bg-indigo-100 text-indigo-800 border-indigo-300',
    badgeDark: 'bg-indigo-500/15 text-indigo-300 border-indigo-500/30'
  },
  admin: {
    label: 'Admin',
    avatarClass: 'bg-gradient-to-tr from-orange-500 to-amber-400 text-slate-950',
    badgeLight: 'bg-orange-100 text-orange-700 border-orange-300',
    badgeDark: 'bg-orange-500/15 text-orange-300 border-orange-500/30'
  },
  caja: {
    label: 'Caja',
    avatarClass: 'bg-gradient-to-tr from-blue-600 to-sky-400 text-white',
    badgeLight: 'bg-blue-100 text-blue-700 border-blue-300',
    badgeDark: 'bg-blue-500/15 text-blue-300 border-blue-500/30'
  },
  barra: {
    label: 'Barra',
    avatarClass: 'bg-gradient-to-tr from-purple-600 to-fuchsia-400 text-white',
    badgeLight: 'bg-purple-100 text-purple-700 border-purple-300',
    badgeDark: 'bg-purple-500/15 text-purple-300 border-purple-500/30'
  },
  mozo: {
    label: 'Mozo',
    avatarClass: 'bg-gradient-to-tr from-emerald-600 to-teal-400 text-white',
    badgeLight: 'bg-emerald-100 text-emerald-700 border-emerald-300',
    badgeDark: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
  }
};

function getInitials(name: string): string {
  const parts = String(name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

export const PinLockScreen: React.FC<PinLockScreenProps> = ({
  tradeName,
  themeMode,
  isLocalClient = false,
  users,
  onLogin,
  onResetAdminPin
}) => {
  const isLight = themeMode !== 'dark';
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null);
  const [pin, setPin] = useState<string>('');
  const [error, setError] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [showResetAdmin, setShowResetAdmin] = useState<boolean>(false);
  const [masterPassInput, setMasterPassInput] = useState<string>('');
  const [newAdminPinInput, setNewAdminPinInput] = useState<string>('');

  const selectedUser = useMemo(() => {
    if (users.length === 1) return users[0];
    if (!selectedUserId) return null;
    return users.find(u => u.id === selectedUserId) || null;
  }, [users, selectedUserId]);

  const handleSelectUser = useCallback((userId: string) => {
    setSelectedUserId(userId);
    setPin('');
    setError(null);
    setInfoMsg(null);
  }, []);

  const handleBackToUserList = useCallback(() => {
    setSelectedUserId(null);
    setPin('');
    setError(null);
  }, []);

  const handleDigit = useCallback((digit: string) => {
    setError(null);
    setPin(prev => (prev.length < 8 ? prev + digit : prev));
  }, []);

  const handleBackspace = useCallback(() => {
    setError(null);
    setPin(prev => prev.slice(0, -1));
  }, []);

  const handleClear = useCallback(() => {
    setError(null);
    setPin('');
  }, []);

  const handleSubmit = useCallback(async () => {
    if (!selectedUser || pin.length < 4 || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      await onLogin(selectedUser.id, pin);
    } catch (err: any) {
      setError(err?.message || 'PIN incorrecto. Intenta nuevamente.');
      setPin('');
    } finally {
      setSubmitting(false);
    }
  }, [selectedUser, pin, submitting, onLogin]);

  useEffect(() => {
    if (showResetAdmin || !selectedUser) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key >= '0' && e.key <= '9') {
        handleDigit(e.key);
      } else if (e.key === 'Backspace') {
        handleBackspace();
      } else if (e.key === 'Enter') {
        void handleSubmit();
      } else if (e.key === 'Escape') {
        if (pin.length > 0) {
          handleClear();
        } else if (users.length > 1) {
          handleBackToUserList();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    showResetAdmin,
    selectedUser,
    pin.length,
    users.length,
    handleDigit,
    handleBackspace,
    handleClear,
    handleSubmit,
    handleBackToUserList
  ]);

  const handleResetAdminSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onResetAdminPin) return;
    setError(null);
    setInfoMsg(null);
    if (!/^\d{4,8}$/.test(newAdminPinInput.trim())) {
      setError('El nuevo PIN de Administrador debe tener 4 a 8 dígitos.');
      return;
    }
    setSubmitting(true);
    try {
      await onResetAdminPin(masterPassInput, newAdminPinInput.trim());
      setShowResetAdmin(false);
      setMasterPassInput('');
      setNewAdminPinInput('');
      setPin('');
      const adminUser = users.find(u => u.role === 'admin');
      if (adminUser) {
        setSelectedUserId(adminUser.id);
      }
      setInfoMsg('PIN de Administrador actualizado. Ya puedes ingresar con tu nuevo PIN.');
    } catch (err: any) {
      setError(err?.message || 'No se pudo restablecer el PIN.');
    } finally {
      setSubmitting(false);
    }
  };

  const keypad = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];
  const selectedRoleMeta = selectedUser ? ROLE_META[selectedUser.role] : null;

  return (
    <div
      className={`min-h-screen w-screen flex items-center justify-center p-4 select-none ${
        isLight ? 'bg-slate-100 text-slate-900' : 'bg-slate-950 text-slate-100'
      }`}
    >
      <div
        className={`w-full max-w-sm rounded-3xl border p-6 sm:p-7 shadow-2xl space-y-5 ${
          themeMode === 'paper'
            ? 'cf-card'
            : isLight
            ? 'bg-white border-slate-200'
            : 'bg-slate-900 border-slate-800'
        }`}
      >
        <div className="text-center space-y-1.5">
          <div className="w-12 h-12 mx-auto rounded-2xl bg-gradient-to-tr from-orange-500 to-amber-400 flex items-center justify-center shadow-md text-slate-950">
            <SodaIcon name="cup" size={28} />
          </div>
          <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-mono uppercase tracking-wider font-bold bg-orange-500/15 text-orange-600 dark:text-orange-400 border border-orange-500/30">
            <ShieldCheck className="w-3 h-3" />
            <span>Acceso Protegido</span>
          </div>
          <h1 className="text-xl font-black tracking-tight">{tradeName || 'GastroERP'}</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {showResetAdmin
              ? 'Restablecer acceso de Administrador'
              : selectedUser
              ? 'Ingresa tu PIN personal para abrir la sesión'
              : 'Selecciona tu perfil de personal'}
          </p>
        </div>

        {infoMsg && (
          <div className="p-2.5 rounded-xl border border-emerald-500/40 bg-emerald-500/10 text-emerald-500 text-xs font-bold">
            {infoMsg}
          </div>
        )}

        {error && (
          <div
            role="alert"
            className={`p-2.5 rounded-xl border text-xs font-bold flex items-center gap-2 ${
              isLight
                ? 'bg-rose-50 border-rose-300 text-rose-800'
                : 'bg-rose-950/70 border-rose-500/40 text-rose-300'
            }`}
          >
            <AlertCircle className="w-4 h-4 shrink-0 text-rose-500" />
            <span>{error}</span>
          </div>
        )}

        {showResetAdmin ? (
          <form onSubmit={e => void handleResetAdminSubmit(e)} className="space-y-3">
            <div>
              <label className="block text-[11px] font-bold mb-1">Contraseña Maestra de la Bóveda</label>
              <input
                type="password"
                required
                placeholder="Contraseña maestra"
                value={masterPassInput}
                onChange={e => setMasterPassInput(e.target.value)}
                className={`w-full border rounded-xl px-3 py-2 text-xs font-bold ${
                  isLight ? 'bg-slate-50 border-slate-300 text-slate-900' : 'bg-slate-950 border-slate-700 text-white'
                }`}
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold mb-1">Nuevo PIN Administrador (4 a 8 dígitos)</label>
              <input
                type="password"
                inputMode="numeric"
                required
                maxLength={8}
                placeholder="Ej. 582910"
                value={newAdminPinInput}
                onChange={e => setNewAdminPinInput(e.target.value.replace(/\D/g, ''))}
                className={`w-full border rounded-xl px-3 py-2 text-xs font-mono font-bold ${
                  isLight ? 'bg-slate-50 border-slate-300 text-slate-900' : 'bg-slate-950 border-slate-700 text-white'
                }`}
              />
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => {
                  setShowResetAdmin(false);
                  setError(null);
                }}
                className={`flex-1 py-2.5 rounded-xl text-xs font-bold cursor-pointer ${
                  isLight ? 'bg-slate-200 text-slate-800' : 'bg-slate-800 text-slate-300'
                }`}
              >
                Volver
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="flex-1 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-xs font-black cursor-pointer"
              >
                {submitting ? 'Guardando...' : 'Restablecer PIN'}
              </button>
            </div>
          </form>
        ) : !selectedUser ? (
          <>
            {users.length === 0 ? (
              <div
                className={`rounded-2xl border p-4 text-center text-xs font-bold ${
                  isLight
                    ? 'bg-slate-50 border-slate-200 text-slate-600'
                    : 'bg-slate-950 border-slate-800 text-slate-400'
                }`}
              >
                No hay usuarios activos configurados.
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2.5 max-h-72 overflow-y-auto pr-0.5">
                {users.map(u => {
                  const meta = ROLE_META[u.role];
                  return (
                    <button
                      key={u.id}
                      type="button"
                      onClick={() => handleSelectUser(u.id)}
                      className={`rounded-2xl border p-3 text-left flex flex-col gap-2 transition-all active:scale-95 cursor-pointer ${
                        isLight
                          ? 'bg-slate-50 hover:bg-orange-50/70 border-slate-200 hover:border-orange-300 text-slate-900 shadow-sm'
                          : 'bg-slate-950 hover:bg-slate-800/90 border-slate-800 hover:border-orange-500/40 text-slate-100'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`w-9 h-9 rounded-xl flex items-center justify-center text-xs font-black shrink-0 shadow-sm ${meta.avatarClass}`}
                        >
                          {getInitials(u.name)}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                            isLight ? meta.badgeLight : meta.badgeDark
                          }`}
                        >
                          {meta.label}
                        </span>
                      </div>
                      <div className="text-xs font-black leading-tight truncate">{u.name}</div>
                    </button>
                  );
                })}
              </div>
            )}

            {isLocalClient && onResetAdminPin && (
              <button
                type="button"
                onClick={() => {
                  setShowResetAdmin(true);
                  setError(null);
                  setInfoMsg(null);
                }}
                className="w-full text-center text-[11px] font-bold text-slate-500 hover:text-orange-500 transition-colors pt-1 cursor-pointer"
              >
                ¿Olvidaste tu PIN de Admin? Restablecer con Contraseña Maestra
              </button>
            )}
          </>
        ) : (
          <>
            {/* Usuario seleccionado */}
            <div
              className={`rounded-2xl border px-3.5 py-2.5 flex items-center justify-between gap-2.5 ${
                isLight ? 'bg-slate-50 border-slate-200' : 'bg-slate-950 border-slate-800'
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <span
                  className={`w-9 h-9 rounded-xl flex items-center justify-center text-xs font-black shrink-0 shadow-sm ${
                    selectedRoleMeta?.avatarClass || ''
                  }`}
                >
                  {getInitials(selectedUser.name)}
                </span>
                <div className="min-w-0">
                  <div className="text-xs font-black truncate">{selectedUser.name}</div>
                  <span
                    className={`inline-block mt-0.5 px-1.5 py-0.2 rounded-md text-[10px] font-bold border ${
                      isLight ? selectedRoleMeta?.badgeLight : selectedRoleMeta?.badgeDark
                    }`}
                  >
                    {selectedRoleMeta?.label}
                  </span>
                </div>
              </div>
              {users.length > 1 && (
                <button
                  type="button"
                  onClick={handleBackToUserList}
                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-[11px] font-bold border transition-colors shrink-0 cursor-pointer ${
                    isLight
                      ? 'bg-white hover:bg-slate-100 border-slate-300 text-slate-700'
                      : 'bg-slate-900 hover:bg-slate-800 border-slate-700 text-slate-300'
                  }`}
                >
                  <ArrowLeftRight className="w-3 h-3" />
                  <span>Cambiar</span>
                </button>
              )}
            </div>

            {/* Indicador visual de PIN */}
            <div
              className={`rounded-2xl border py-3.5 px-4 flex items-center justify-center gap-2.5 min-h-[54px] ${
                isLight ? 'bg-slate-50 border-slate-300' : 'bg-slate-950 border-slate-800'
              }`}
            >
              {pin.length === 0 ? (
                <span className="text-xs font-mono text-slate-400 flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5" />
                  <span>PIN de 4 a 8 dígitos</span>
                </span>
              ) : (
                Array.from({ length: pin.length }).map((_, idx) => (
                  <span
                    key={idx}
                    className="w-3.5 h-3.5 rounded-full bg-orange-500 shadow-sm animate-in zoom-in-75"
                  />
                ))
              )}
            </div>

            {/* Teclado numérico táctil */}
            <div className="grid grid-cols-3 gap-2.5">
              {keypad.map(d => (
                <button
                  key={d}
                  type="button"
                  onClick={() => handleDigit(d)}
                  className={`h-14 rounded-2xl border text-lg font-mono font-black transition-all active:scale-95 cursor-pointer ${
                    isLight
                      ? 'bg-slate-50 hover:bg-slate-100 border-slate-300 text-slate-900 shadow-sm'
                      : 'bg-slate-950 hover:bg-slate-800 border-slate-800 text-white'
                  }`}
                >
                  {d}
                </button>
              ))}
              <button
                type="button"
                onClick={handleClear}
                className={`h-14 rounded-2xl border text-xs font-black uppercase transition-all active:scale-95 cursor-pointer ${
                  isLight
                    ? 'bg-slate-100 hover:bg-slate-200 border-slate-300 text-slate-700'
                    : 'bg-slate-800 hover:bg-slate-700 border-slate-700 text-slate-300'
                }`}
              >
                Limpiar
              </button>
              <button
                type="button"
                onClick={() => handleDigit('0')}
                className={`h-14 rounded-2xl border text-lg font-mono font-black transition-all active:scale-95 cursor-pointer ${
                  isLight
                    ? 'bg-slate-50 hover:bg-slate-100 border-slate-300 text-slate-900 shadow-sm'
                    : 'bg-slate-950 hover:bg-slate-800 border-slate-800 text-white'
                }`}
              >
                0
              </button>
              <button
                type="button"
                onClick={handleBackspace}
                aria-label="Borrar último dígito"
                className={`h-14 rounded-2xl border flex items-center justify-center transition-all active:scale-95 cursor-pointer ${
                  isLight
                    ? 'bg-slate-100 hover:bg-slate-200 border-slate-300 text-slate-700'
                    : 'bg-slate-800 hover:bg-slate-700 border-slate-700 text-slate-300'
                }`}
              >
                <Delete className="w-5 h-5" />
              </button>
            </div>

            <button
              type="button"
              disabled={pin.length < 4 || submitting}
              onClick={() => void handleSubmit()}
              className="w-full py-3.5 rounded-2xl bg-orange-600 hover:bg-orange-500 disabled:opacity-40 disabled:cursor-not-allowed text-white font-black text-sm shadow-lg shadow-orange-600/20 flex items-center justify-center gap-2 transition-all active:scale-95 cursor-pointer"
            >
              <LogIn className="w-4 h-4" />
              <span>{submitting ? 'Verificando PIN...' : 'Ingresar al ERP'}</span>
            </button>

            {isLocalClient && onResetAdminPin && (
              <button
                type="button"
                onClick={() => {
                  setShowResetAdmin(true);
                  setError(null);
                  setInfoMsg(null);
                }}
                className="w-full text-center text-[11px] font-bold text-slate-500 hover:text-orange-500 transition-colors pt-1 cursor-pointer"
              >
                ¿Olvidaste tu PIN de Admin? Restablecer con Contraseña Maestra
              </button>
            )}
          </>
        )}
      </div>
    </div>
  );
};
