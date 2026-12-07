import React, { useState, useEffect, useCallback } from 'react';
import { Lock, Delete, LogIn, ShieldCheck, AlertCircle } from 'lucide-react';
import type { ThemeMode } from '../context/AppContext';
import { SodaIcon } from './ui/SodaIcons';

interface PinLockScreenProps {
  tradeName?: string;
  themeMode: ThemeMode;
  onLogin: (pin: string) => Promise<void>;
}

export const PinLockScreen: React.FC<PinLockScreenProps> = ({
  tradeName,
  themeMode,
  onLogin
}) => {
  const isLight = themeMode !== 'dark';
  const [pin, setPin] = useState<string>('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState<boolean>(false);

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
    if (pin.length < 4 || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      await onLogin(pin);
    } catch (err: any) {
      setError(err?.message || 'PIN incorrecto. Intenta nuevamente.');
      setPin('');
    } finally {
      setSubmitting(false);
    }
  }, [pin, submitting, onLogin]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key >= '0' && e.key <= '9') {
        handleDigit(e.key);
      } else if (e.key === 'Backspace') {
        handleBackspace();
      } else if (e.key === 'Enter') {
        void handleSubmit();
      } else if (e.key === 'Escape') {
        handleClear();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleDigit, handleBackspace, handleClear, handleSubmit]);

  const keypad = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];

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
          <h1 className="text-xl font-black tracking-tight">
            {tradeName || 'GastroERP'}
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Ingresa tu PIN de personal para abrir la sesión
          </p>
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
      </div>
    </div>
  );
};
