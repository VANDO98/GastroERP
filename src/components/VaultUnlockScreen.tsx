import React, { useEffect, useState } from 'react';
import {
  ShieldCheck,
  Lock,
  KeyRound,
  Copy,
  Check,
  Printer,
  AlertTriangle,
  Database,
  Eye,
  EyeOff
} from 'lucide-react';
import type { ThemeMode } from '../context/AppContext';
import { SodaIcon } from './ui/SodaIcons';

interface VaultUnlockScreenProps {
  initialized: boolean;
  hasPlainDb: boolean;
  isLocalClient: boolean;
  lockedOutSeconds: number;
  themeMode: ThemeMode;
  onSetupVault: (masterPassword: string) => Promise<{
    recoveryCode: string;
    migratedFromPlain: boolean;
    backupFolder: string | null;
  }>;
  onUnlockVault: (secret: string, mode: 'master' | 'recovery') => Promise<void>;
  onCompleteSetup: () => void;
}

export const VaultUnlockScreen: React.FC<VaultUnlockScreenProps> = ({
  initialized,
  hasPlainDb,
  isLocalClient,
  lockedOutSeconds,
  themeMode,
  onSetupVault,
  onUnlockVault,
  onCompleteSetup
}) => {
  const isLight = themeMode !== 'dark';
  const [masterPassword, setMasterPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPass, setShowPass] = useState(false);

  const [unlockMode, setUnlockMode] = useState<'master' | 'recovery'>('master');
  const [secretInput, setSecretInput] = useState('');

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [countdown, setCountdown] = useState<number>(lockedOutSeconds);

  // Pantalla post-creación con código de recuperación único
  const [setupResult, setSetupResult] = useState<{
    recoveryCode: string;
    migratedFromPlain: boolean;
    backupFolder: string | null;
  } | null>(null);
  const [copied, setCopied] = useState(false);
  const [savedConfirmed, setSavedConfirmed] = useState(false);

  useEffect(() => {
    setCountdown(lockedOutSeconds);
  }, [lockedOutSeconds]);

  useEffect(() => {
    if (countdown <= 0) return;
    const t = setInterval(() => {
      setCountdown(prev => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(t);
  }, [countdown]);

  const handleSetupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (masterPassword.length < 10) {
      setError('La contraseña maestra debe tener al menos 10 caracteres.');
      return;
    }
    if (masterPassword !== confirmPassword) {
      setError('Las contraseñas no coinciden.');
      return;
    }
    setBusy(true);
    try {
      const res = await onSetupVault(masterPassword);
      setSetupResult(res);
      setMasterPassword('');
      setConfirmPassword('');
    } catch (err: any) {
      setError(err?.message || 'Error al cifrar e inicializar la bóveda.');
    } finally {
      setBusy(false);
    }
  };

  const handleUnlockSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!secretInput.trim() || countdown > 0) return;
    setError(null);
    setBusy(true);
    try {
      await onUnlockVault(secretInput, unlockMode);
      setSecretInput('');
    } catch (err: any) {
      const msg = String(err?.message || 'Clave incorrecta.');
      setError(msg);
      const match = msg.match(/(\d+)s/);
      if (match) setCountdown(Number(match[1]) || 30);
    } finally {
      setBusy(false);
    }
  };

  const handleCopyRecovery = () => {
    if (!setupResult) return;
    navigator.clipboard.writeText(setupResult.recoveryCode);
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  };

  const handlePrintRecovery = () => {
    if (!setupResult) return;
    const safeRecoveryCode = String(setupResult.recoveryCode || '').replace(/[^A-Z0-9-]/gi, '');
    const win = window.open('', '_blank', 'width=560,height=420');
    if (!win) return;
    win.document.open();
    win.document.write(`<!DOCTYPE html>
<html lang="es">
<head><meta charset="UTF-8" /><title>Código de Recuperación - GastroERP</title>
<style>
  body { font-family: Arial, sans-serif; padding: 28px; color: #0f172a; }
  .box { border: 2px dashed #0f172a; padding: 20px; border-radius: 12px; text-align: center; margin: 18px 0; }
  .code { font-family: monospace; font-size: 20px; font-weight: 800; letter-spacing: 2px; }
</style></head>
<body>
  <h2>Código de Recuperación de Bóveda — GastroERP</h2>
  <p>Guarda este documento impreso fuera de la PC del local. Permite descifrar la base de datos SQLCipher si olvidas tu contraseña maestra.</p>
  <div class="box"><div class="code">${safeRecoveryCode}</div></div>
  <p style="font-size:12px;color:#475569;">Fecha de emisión: ${new Date().toLocaleString('es-PE')}</p>
</body></html>`);
    win.document.close();
    win.focus();
    win.print();
  };

  const containerCls = `min-h-screen w-screen flex items-center justify-center p-4 ${
    isLight ? 'bg-slate-100 text-slate-900' : 'bg-slate-950 text-slate-100'
  }`;

  const cardCls = `w-full max-w-md rounded-3xl border p-6 sm:p-7 shadow-2xl space-y-5 ${
    themeMode === 'paper'
      ? 'cf-card'
      : isLight
      ? 'bg-white border-slate-200'
      : 'bg-slate-900 border-slate-800'
  }`;

  const inputCls = `w-full border rounded-xl px-3.5 py-2.5 text-sm font-bold focus:outline-none focus:ring-2 focus:ring-orange-500 ${
    isLight ? 'bg-slate-50 border-slate-300 text-slate-900' : 'bg-slate-950 border-slate-700 text-white'
  }`;

  // 1. Vista post-creación: mostrar Código de Recuperación único
  if (setupResult) {
    return (
      <div className={containerCls}>
        <div className={cardCls}>
          <div className="text-center space-y-2">
            <div className="w-12 h-12 mx-auto rounded-2xl bg-emerald-500/15 text-emerald-500 flex items-center justify-center">
              <ShieldCheck className="w-7 h-7" />
            </div>
            <h1 className="text-xl font-black">Bóveda Cifrada Activada</h1>
            <p className={`text-xs ${isLight ? 'text-slate-600' : 'text-slate-400'}`}>
              {setupResult.migratedFromPlain
                ? 'Tu base de datos existente fue cifrada con SQLCipher 4 (AES-256) sin perder datos.'
                : 'Se creó tu nueva base de datos cifrada con SQLCipher 4 (AES-256).'}
            </p>
          </div>

          <div className={`p-4 rounded-2xl border space-y-2 ${isLight ? 'bg-amber-50 border-amber-300' : 'bg-amber-950/30 border-amber-500/40'}`}>
            <div className="flex items-center gap-2 text-xs font-black text-amber-600 dark:text-amber-400">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>GUARDA ESTE CÓDIGO DE EMERGENCIA AHORA (solo se muestra una vez)</span>
            </div>
            <div className={`p-3 rounded-xl border font-mono text-sm sm:text-base font-black text-center tracking-widest select-all ${
              isLight ? 'bg-white border-amber-200 text-slate-900' : 'bg-slate-950 border-slate-800 text-amber-300'
            }`}>
              {setupResult.recoveryCode}
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={handleCopyRecovery}
                className={`flex-1 py-2 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 ${
                  isLight ? 'bg-white border-slate-300 text-slate-800 hover:bg-slate-100' : 'bg-slate-900 border-slate-700 text-slate-200 hover:bg-slate-800'
                }`}
              >
                {copied ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copied ? 'Copiado' : 'Copiar'}</span>
              </button>
              <button
                type="button"
                onClick={handlePrintRecovery}
                className={`flex-1 py-2 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 ${
                  isLight ? 'bg-white border-slate-300 text-slate-800 hover:bg-slate-100' : 'bg-slate-900 border-slate-700 text-slate-200 hover:bg-slate-800'
                }`}
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Imprimir</span>
              </button>
            </div>
          </div>

          <label className="flex items-start gap-2.5 text-xs font-bold cursor-pointer">
            <input
              type="checkbox"
              checked={savedConfirmed}
              onChange={e => setSavedConfirmed(e.target.checked)}
              className="mt-0.5 w-4 h-4 rounded accent-emerald-600"
            />
            <span>Confirmo que copié o imprimí mi código de recuperación y lo guardé fuera de esta PC.</span>
          </label>

          <button
            type="button"
            disabled={!savedConfirmed}
            onClick={onCompleteSetup}
            className="w-full py-3 rounded-2xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white font-black text-sm shadow-lg shadow-emerald-600/20"
          >
            Entrar a GastroERP
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className={containerCls}>
      <div className={cardCls}>
        <div className="text-center space-y-1.5">
          <div className="w-12 h-12 mx-auto rounded-2xl bg-gradient-to-tr from-orange-500 to-amber-400 flex items-center justify-center shadow-md text-slate-950">
            <SodaIcon name="cup" size={28} />
          </div>
          <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-mono uppercase tracking-wider font-bold bg-orange-500/15 text-orange-600 dark:text-orange-400 border border-orange-500/30">
            <Lock className="w-3 h-3" />
            <span>{initialized ? 'Bóveda Sellada (SQLCipher)' : 'Migración a Bóveda Cifrada'}</span>
          </div>
          <h1 className="text-xl font-black tracking-tight">
            {initialized ? 'Desbloquear GastroERP' : 'Proteger Base de Datos'}
          </h1>
          <p className={`text-xs ${isLight ? 'text-slate-600' : 'text-slate-400'}`}>
            {initialized
              ? 'La clave de descifrado reside solo en RAM durante la jornada.'
              : hasPlainDb
              ? 'Se detectó tu BD actual. Define tu Contraseña Maestra para cifrarla con respaldo automático.'
              : 'Define tu Contraseña Maestra para inicializar la base de datos cifrada.'}
          </p>
        </div>

        {!isLocalClient && (
          <div className="p-3.5 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-amber-500 text-xs font-bold flex items-start gap-2">
            <Database className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              Por seguridad de red, el {initialized ? 'desbloqueo' : 'cifrado inicial'} de la bóveda debe hacerse
              desde la PC principal (<code className="font-mono">localhost</code>). Esta pantalla se actualizará automáticamente apenas la abras allá.
            </span>
          </div>
        )}

        {error && (
          <div className="p-3 rounded-2xl bg-rose-500/10 border border-rose-500/30 text-rose-500 text-xs font-bold">
            {error}
          </div>
        )}

        {!initialized ? (
          <form onSubmit={e => void handleSetupSubmit(e)} className="space-y-3.5">
            <div>
              <label className="block text-xs font-bold mb-1">Contraseña Maestra (mínimo 10 caracteres)</label>
              <div className="relative">
                <input
                  type={showPass ? 'text' : 'password'}
                  required
                  minLength={10}
                  disabled={!isLocalClient || busy}
                  placeholder="Ej. MiFuenteDeSoda#2026"
                  value={masterPassword}
                  onChange={e => setMasterPassword(e.target.value)}
                  className={inputCls}
                />
                <button
                  type="button"
                  onClick={() => setShowPass(prev => !prev)}
                  className="absolute right-3 top-2.5 text-slate-400 hover:text-slate-200"
                >
                  {showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold mb-1">Confirmar Contraseña Maestra</label>
              <input
                type={showPass ? 'text' : 'password'}
                required
                minLength={10}
                disabled={!isLocalClient || busy}
                placeholder="Repite tu contraseña maestra"
                value={confirmPassword}
                onChange={e => setConfirmPassword(e.target.value)}
                className={inputCls}
              />
            </div>

            <button
              type="submit"
              disabled={!isLocalClient || busy}
              className="w-full py-3 rounded-2xl bg-orange-600 hover:bg-orange-500 disabled:opacity-40 text-white font-black text-sm shadow-lg shadow-orange-600/20"
            >
              {busy ? 'Cifrando y verificando integridad...' : 'Cifrar BD y Activar Bóveda'}
            </button>
          </form>
        ) : (
          <form onSubmit={e => void handleUnlockSubmit(e)} className="space-y-3.5">
            <div className="flex rounded-xl p-1 border bg-slate-500/10 border-slate-500/20 text-xs font-bold">
              <button
                type="button"
                onClick={() => {
                  setUnlockMode('master');
                  setSecretInput('');
                  setError(null);
                }}
                className={`flex-1 py-1.5 rounded-lg transition-colors ${
                  unlockMode === 'master' ? 'bg-orange-600 text-white shadow' : 'text-slate-400'
                }`}
              >
                Contraseña Maestra
              </button>
              <button
                type="button"
                onClick={() => {
                  setUnlockMode('recovery');
                  setSecretInput('');
                  setError(null);
                }}
                className={`flex-1 py-1.5 rounded-lg transition-colors ${
                  unlockMode === 'recovery' ? 'bg-amber-600 text-white shadow' : 'text-slate-400'
                }`}
              >
                Código de Emergencia
              </button>
            </div>

            <div>
              <label className="block text-xs font-bold mb-1">
                {unlockMode === 'master' ? 'Contraseña Maestra' : 'Código de Recuperación (XXXX-XXXX-...)'}
              </label>
              <div className="relative">
                <input
                  type={unlockMode === 'recovery' || showPass ? 'text' : 'password'}
                  required
                  disabled={!isLocalClient || busy || countdown > 0}
                  placeholder={unlockMode === 'master' ? 'Ingresa tu contraseña maestra' : 'XXXX-XXXX-XXXX-XXXX-XXXX-XXXX'}
                  value={secretInput}
                  onChange={e => setSecretInput(e.target.value)}
                  className={`${inputCls} ${unlockMode === 'recovery' ? 'font-mono uppercase tracking-wider' : ''}`}
                />
                {unlockMode === 'master' && (
                  <button
                    type="button"
                    onClick={() => setShowPass(prev => !prev)}
                    className="absolute right-3 top-2.5 text-slate-400 hover:text-slate-200"
                  >
                    {showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                )}
              </div>
            </div>

            <button
              type="submit"
              disabled={!isLocalClient || busy || countdown > 0 || !secretInput.trim()}
              className="w-full py-3 rounded-2xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white font-black text-sm flex items-center justify-center gap-2 shadow-lg shadow-emerald-600/20"
            >
              <KeyRound className="w-4 h-4" />
              <span>
                {countdown > 0
                  ? `Espera ${countdown}s...`
                  : busy
                  ? 'Abriendo bóveda en RAM...'
                  : 'Desbloquear Bóveda'}
              </span>
            </button>
          </form>
        )}
      </div>
    </div>
  );
};
