import React, { useState, useCallback, useEffect } from 'react';
import {
  Building2,
  CheckCircle2,
  Plus,
  Trash2,
  Edit3,
  Save,
  Store,
  Phone,
  Mail,
  MapPin,
  CreditCard,
  Settings,
  UtensilsCrossed,
  FolderPlus,
  Palette,
  Sun,
  Moon,
  ShieldCheck,
  Database,
  Lock,
  KeyRound,
  AlertCircle,
  RefreshCw,
  FileCheck2,
  RotateCcw
} from 'lucide-react';
import {
  socket,
  fetchAuthUsers,
  saveAuthUserApi,
  deleteAuthUserApi,
  createSqliteBackupApi,
  listSqliteBackupsApi,
  restoreBackupApi,
  fetchAuthSessionsApi,
  revokeAllSessionsApi,
  revokeSessionByJtiApi,
  fetchSecurityAuditLogsApi,
  rotateVaultPasswordApi
} from '../services/apiService';
import {
  useApp,
  BRAND_PALETTES,
  type BrandColorKey,
  type ThemeMode,
  type StaffRole
} from '../context/AppContext';
import type { CompanyConfig, TableConfig, MenuLine, Category } from '../types';
import { ColorFigure } from './ui/ColorFigure';
import { SodaIcon, type SodaIconName } from './ui/SodaIcons';
import { FiscalSettingsPanel } from './FiscalSettingsPanel';
import { CorrelativeResyncModal } from './CorrelativeResyncModal';

export const SettingsModule: React.FC = () => {
  const {
    companyConfig,
    updateCompanyConfig,
    tablesConfig,
    addTableConfig,
    updateTableConfig,
    deleteTableConfig,
    tables,
    menuConfig,
    updateMenuConfig,
    themeMode,
    setThemeMode,
    brandColor,
    setBrandColor,
    brandHex,
    authRequirePin,
    setRequireAuthConfig,
    lockVault,
    vaultIsLocalClient,
    hasDefaultDemoPins,
    currentUser
  } = useApp();

  const isLight = themeMode !== 'dark';
  const isMasterTech = currentUser?.role === 'master_tech';
  const [activeTab, setActiveTab] = useState<'company' | 'fiscal' | 'tables' | 'lines' | 'appearance' | 'security'>('company');
  const [showPostRestoreResyncModal, setShowPostRestoreResyncModal] = useState(false);

  // Estado de Seguridad & Respaldos
  const [staffUsers, setStaffUsers] = useState<Array<{ id: string; name: string; role: StaffRole; isActive: boolean }>>([]);
  const [backupsList, setBackupsList] = useState<Array<{ fileName: string; sizeBytes: number; createdAt: string }>>([]);
  const [secMessage, setSecMessage] = useState<string | null>(null);
  const [secError, setSecError] = useState<string | null>(null);
  const [secBusy, setSecBusy] = useState<boolean>(false);
  const [newUserName, setNewUserName] = useState<string>('');
  const [newUserRole, setNewUserRole] = useState<StaffRole>('mozo');
  const [newUserPin, setNewUserPin] = useState<string>('');
  const [editingPinUserId, setEditingPinUserId] = useState<string | null>(null);
  const [editingPinValue, setEditingPinValue] = useState<string>('');
  const [sessionsList, setSessionsList] = useState<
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
  >([]);
  const [auditLogs, setAuditLogs] = useState<
    Array<{
      id: number;
      createdAt: string;
      eventType: string;
      actorName: string | null;
      actorRole: string | null;
      ip: string | null;
      targetId: string | null;
      outcome: string;
    }>
  >([]);
  const [auditFilter, setAuditFilter] = useState<string>('');
  const [rotateCurrentSecret, setRotateCurrentSecret] = useState<string>('');
  const [rotateNewPassword, setRotateNewPassword] = useState<string>('');
  const [rotateConfirmPassword, setRotateConfirmPassword] = useState<string>('');

  const loadSecurityData = useCallback(async (eventFilter?: string) => {
    setSecError(null);
    try {
      const [uList, bList, sList, aLogs] = await Promise.all([
        fetchAuthUsers(),
        listSqliteBackupsApi(),
        fetchAuthSessionsApi().catch(() => []),
        fetchSecurityAuditLogsApi({ limit: 40, eventType: eventFilter || undefined }).catch(() => [])
      ]);
      setStaffUsers(uList);
      setBackupsList(bList);
      setSessionsList(sList);
      setAuditLogs(aLogs);
    } catch (err: any) {
      setSecError(err?.message || 'No se pudo cargar la configuración de seguridad (requiere rol Admin si PIN está activo).');
    }
  }, []);

  const handleToggleRequirePin = async () => {
    setSecBusy(true);
    setSecError(null);
    setSecMessage(null);
    try {
      const nextState = !authRequirePin;
      await setRequireAuthConfig(nextState);
      setSecMessage(
        nextState
          ? 'Bloqueo con PIN ACTIVADO. Las nuevas sesiones y dispositivos exigirán PIN.'
          : 'Bloqueo con PIN DESACTIVADO para operación libre en LAN.'
      );
    } catch (err: any) {
      setSecError(err?.message || 'No se pudo cambiar el estado de autenticación.');
    } finally {
      setSecBusy(false);
    }
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newUserName.trim() || !/^\d{4,8}$/.test(newUserPin.trim())) {
      setSecError('Ingresa un nombre válido y un PIN numérico de 4 a 8 dígitos.');
      return;
    }
    setSecBusy(true);
    setSecError(null);
    setSecMessage(null);
    try {
      await saveAuthUserApi({
        name: newUserName.trim(),
        role: newUserRole,
        pin: newUserPin.trim(),
        isActive: true
      });
      setNewUserName('');
      setNewUserPin('');
      setSecMessage('Usuario creado correctamente en SQLite.');
      await loadSecurityData();
    } catch (err: any) {
      setSecError(err?.message || 'Error al crear usuario.');
    } finally {
      setSecBusy(false);
    }
  };

  const handleUpdateUserPin = async (user: { id: string; name: string; role: StaffRole; isActive: boolean }) => {
    if (!/^\d{4,8}$/.test(editingPinValue.trim())) {
      setSecError('El nuevo PIN debe tener entre 4 y 8 dígitos.');
      return;
    }
    setSecBusy(true);
    setSecError(null);
    setSecMessage(null);
    try {
      await saveAuthUserApi({
        id: user.id,
        name: user.name,
        role: user.role,
        pin: editingPinValue.trim(),
        isActive: user.isActive
      });
      setEditingPinUserId(null);
      setEditingPinValue('');
      setSecMessage(`PIN actualizado para ${user.name}.`);
      await loadSecurityData();
    } catch (err: any) {
      setSecError(err?.message || 'No se pudo actualizar el PIN.');
    } finally {
      setSecBusy(false);
    }
  };

  const handleDeleteUser = async (id: string, name: string) => {
    setSecBusy(true);
    setSecError(null);
    setSecMessage(null);
    try {
      await deleteAuthUserApi(id);
      setSecMessage(`Usuario ${name} eliminado.`);
      await loadSecurityData();
    } catch (err: any) {
      setSecError(err?.message || 'No se pudo eliminar el usuario.');
    } finally {
      setSecBusy(false);
    }
  };

  const handleCreateBackup = async () => {
    setSecBusy(true);
    setSecError(null);
    setSecMessage(null);
    try {
      const res = await createSqliteBackupApi();
      setSecMessage(`Respaldo creado: ${res.fileName} (${(res.sizeBytes / 1024).toFixed(1)} KB)`);
      await loadSecurityData();
    } catch (err: any) {
      setSecError(err?.message || 'No se pudo crear el respaldo SQLite.');
    } finally {
      setSecBusy(false);
    }
  };

  const handleRestoreBackup = async (fileName: string) => {
    if (!isMasterTech) return;
    if (
      !window.confirm(
        `¿Restaurar la base de datos desde "${fileName}"?\n\nSe creará automáticamente un respaldo previo de seguridad y se activará la Cuarentena Fiscal hasta resincronizar los correlativos SUNAT.`
      )
    ) {
      return;
    }
    setSecBusy(true);
    setSecError(null);
    setSecMessage(null);
    try {
      const res = await restoreBackupApi(fileName);
      setSecMessage(
        `Base restaurada desde ${res.restoredFile} (backup previo: ${res.preRestoreBackup}). Completa la resincronización de correlativos.`
      );
      await loadSecurityData();
      setShowPostRestoreResyncModal(true);
    } catch (err: any) {
      setSecError(err?.message || 'No se pudo restaurar el respaldo.');
    } finally {
      setSecBusy(false);
    }
  };

  const handleLockVaultNow = async () => {
    if (
      !confirm(
        '¿Sellar la bóveda ahora? Se cerrarán las sesiones activas y ninguna tablet o caja podrá operar hasta volver a desbloquear desde la PC principal.'
      )
    ) {
      return;
    }
    setSecBusy(true);
    setSecError(null);
    try {
      await lockVault();
    } catch (err: any) {
      setSecError(err?.message || 'No se pudo sellar la bóveda.');
    } finally {
      setSecBusy(false);
    }
  };

  const handleRotateMasterPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setSecError(null);
    setSecMessage(null);
    if (rotateNewPassword.length < 10) {
      setSecError('La nueva contraseña maestra debe tener al menos 10 caracteres.');
      return;
    }
    if (rotateNewPassword !== rotateConfirmPassword) {
      setSecError('Las contraseñas nuevas no coinciden.');
      return;
    }
    setSecBusy(true);
    try {
      await rotateVaultPasswordApi(rotateCurrentSecret, 'master', rotateNewPassword);
      setRotateCurrentSecret('');
      setRotateNewPassword('');
      setRotateConfirmPassword('');
      setSecMessage('Contraseña maestra rotada correctamente en data/vault.key.json.');
      await loadSecurityData(auditFilter);
    } catch (err: any) {
      setSecError(err?.message || 'No se pudo rotar la contraseña maestra.');
    } finally {
      setSecBusy(false);
    }
  };

  const handleRevokeOtherSessions = async () => {
    setSecBusy(true);
    setSecError(null);
    setSecMessage(null);
    try {
      await revokeAllSessionsApi(true);
      setSecMessage('Se revocaron todas las demás sesiones activas.');
      await loadSecurityData(auditFilter);
    } catch (err: any) {
      setSecError(err?.message || 'No se pudieron revocar las sesiones.');
    } finally {
      setSecBusy(false);
    }
  };

  const handleRevokeSingleSession = async (jti: string, userName: string) => {
    setSecBusy(true);
    setSecError(null);
    setSecMessage(null);
    try {
      await revokeSessionByJtiApi(jti);
      setSecMessage(`Sesión de ${userName} revocada en tiempo real.`);
      await loadSecurityData(auditFilter);
    } catch (err: any) {
      setSecError(err?.message || 'No se pudo revocar esa sesión.');
    } finally {
      setSecBusy(false);
    }
  };

  useEffect(() => {
    if (activeTab !== 'security') return;
    const handleSessionsChanged = () => {
      void loadSecurityData(auditFilter);
    };
    socket.on('auth:sessions-changed', handleSessionsChanged);
    return () => {
      socket.off('auth:sessions-changed', handleSessionsChanged);
    };
  }, [activeTab, auditFilter, loadSecurityData]);

  // Estado local para formulario de datos de empresa
  const [companyForm, setCompanyForm] = useState<CompanyConfig>({ ...companyConfig });
  const [companySavedNotice, setCompanySavedNotice] = useState<boolean>(false);

  // Modal para agregar / editar mesa
  const [showTableModal, setShowTableModal] = useState<boolean>(false);
  const [editingTableId, setEditingTableId] = useState<string | null>(null);
  const [tableNumberName, setTableNumberName] = useState<string>('');
  const [tableZone, setTableZone] = useState<'salon' | 'terraza' | 'barra' | 'llevar'>('salon');
  const [tableCapacity, setTableCapacity] = useState<number>(4);

  // Modal para agregar / editar Línea de Menú
  const [showLineModal, setShowLineModal] = useState<boolean>(false);
  const [editingLineId, setEditingLineId] = useState<string | null>(null);
  const [lineFormName, setLineFormName] = useState<string>('');
  const [lineFormColor, setLineFormColor] = useState<string>('cyan'); // cyan, rose, amber, emerald, purple, orange

  // Modal para agregar Categoría a una Línea
  const [showCategoryModal, setShowCategoryModal] = useState<boolean>(false);
  const [targetLineIdForCat, setTargetLineIdForCat] = useState<string>('');
  const [catFormName, setCatFormName] = useState<string>('');
  const [catFormIcon, setCatFormIcon] = useState<string>('🍽️');

  const handleSaveCompany = (e: React.FormEvent) => {
    e.preventDefault();
    updateCompanyConfig(companyForm);
    setCompanySavedNotice(true);
    setTimeout(() => setCompanySavedNotice(false), 3000);
  };

  const handleOpenAddTable = () => {
    setEditingTableId(null);
    setTableNumberName(`Mesa ${tablesConfig.filter(t => t.zone === 'salon').length + 1}`);
    setTableZone('salon');
    setTableCapacity(4);
    setShowTableModal(true);
  };

  const handleOpenEditTable = (tbl: TableConfig) => {
    setEditingTableId(tbl.id);
    setTableNumberName(tbl.numberName);
    setTableZone(tbl.zone);
    setTableCapacity(tbl.capacity);
    setShowTableModal(true);
  };

  const handleSaveTable = (e: React.FormEvent) => {
    e.preventDefault();
    if (!tableNumberName.trim()) return;

    if (editingTableId) {
      const existing = tablesConfig.find(t => t.id === editingTableId);
      if (existing) {
        updateTableConfig({
          ...existing,
          numberName: tableNumberName.trim(),
          zone: tableZone,
          capacity: Number(tableCapacity) || 4
        });
      }
    } else {
      addTableConfig({
        numberName: tableNumberName.trim(),
        zone: tableZone,
        capacity: Number(tableCapacity) || 4,
        isActive: true
      });
    }

    setShowTableModal(false);
  };

  const handleDeleteTable = (id: string, name: string) => {
    if (window.confirm(`¿Estás seguro de eliminar la ${name}? Esta acción no se puede deshacer.`)) {
      deleteTableConfig(id);
    }
  };

  // Handlers para Líneas de Carta
  const handleOpenAddLine = () => {
    setEditingLineId(null);
    setLineFormName('');
    setLineFormColor('cyan');
    setShowLineModal(true);
  };

  const handleOpenEditLine = (line: MenuLine) => {
    setEditingLineId(line.id);
    setLineFormName(line.name);
    const color = line.id.includes('caliente') ? 'rose' : line.id.includes('fria') ? 'cyan' : 'orange';
    setLineFormColor(color);
    setShowLineModal(true);
  };

  const handleSaveLine = (e: React.FormEvent) => {
    e.preventDefault();
    if (!lineFormName.trim()) return;

    const colorStyles: Record<string, { accentColor: string; badgeColor: string; activeTabClass: string }> = {
      cyan: { accentColor: '#06b6d4', badgeColor: 'bg-cyan-500/20 text-cyan-400 border-cyan-500/30', activeTabClass: 'bg-cyan-600 text-white shadow-cyan-600/30' },
      rose: { accentColor: '#f43f5e', badgeColor: 'bg-rose-500/20 text-rose-400 border-rose-500/30', activeTabClass: 'bg-rose-600 text-white shadow-rose-600/30' },
      amber: { accentColor: '#f59e0b', badgeColor: 'bg-amber-500/20 text-amber-400 border-amber-500/30', activeTabClass: 'bg-amber-600 text-white shadow-amber-600/30' },
      emerald: { accentColor: '#10b981', badgeColor: 'bg-emerald-500/20 text-emerald-400 border-emerald-500/30', activeTabClass: 'bg-emerald-600 text-white shadow-emerald-600/30' },
      purple: { accentColor: '#8b5cf6', badgeColor: 'bg-purple-500/20 text-purple-400 border-purple-500/30', activeTabClass: 'bg-purple-600 text-white shadow-purple-600/30' },
      orange: { accentColor: '#ea580c', badgeColor: 'bg-orange-500/20 text-orange-400 border-orange-500/30', activeTabClass: 'bg-orange-600 text-white shadow-orange-600/30' }
    };

    const chosenTheme = colorStyles[lineFormColor] || colorStyles.orange;

    if (editingLineId) {
      const updatedLines = menuConfig.lines.map(line => {
        if (line.id !== editingLineId) return line;
        return {
          ...line,
          name: lineFormName.trim(),
          theme: chosenTheme
        };
      });
      updateMenuConfig({ ...menuConfig, lines: updatedLines });
    } else {
      const newLineId = `line-${Date.now().toString(36)}`;
      const newLine: MenuLine = {
        id: newLineId,
        name: lineFormName.trim(),
        theme: chosenTheme,
        categories: []
      };
      updateMenuConfig({ ...menuConfig, lines: [...menuConfig.lines, newLine] });
    }

    setShowLineModal(false);
  };

  const handleDeleteLine = (line: MenuLine) => {
    const totalProds = line.categories.reduce((acc, c) => acc + c.products.length, 0);
    if (totalProds > 0) {
      alert(`No se puede eliminar la línea "${line.name}" porque contiene ${totalProds} producto(s) en sus categorías. Mueve o elimina los productos primero.`);
      return;
    }
    if (window.confirm(`¿Estás seguro de eliminar la línea "${line.name}"?`)) {
      const updatedLines = menuConfig.lines.filter(l => l.id !== line.id);
      updateMenuConfig({ ...menuConfig, lines: updatedLines });
    }
  };

  // Handlers para Categorías de Carta
  const handleOpenAddCategory = (lineId: string) => {
    setTargetLineIdForCat(lineId);
    setCatFormName('');
    setCatFormIcon('🍽️');
    setShowCategoryModal(true);
  };

  const handleSaveCategory = (e: React.FormEvent) => {
    e.preventDefault();
    if (!catFormName.trim() || !targetLineIdForCat) return;

    const newCatId = `cat-${Date.now().toString(36)}`;
    const newCategory: Category = {
      id: newCatId,
      name: catFormName.trim(),
      icon: catFormIcon.trim() || '🍽️',
      products: []
    };

    const updatedLines = menuConfig.lines.map(line => {
      if (line.id !== targetLineIdForCat) return line;
      return {
        ...line,
        categories: [...line.categories, newCategory]
      };
    });

    updateMenuConfig({ ...menuConfig, lines: updatedLines });
    setShowCategoryModal(false);
  };

  const handleDeleteCategory = (lineId: string, category: Category) => {
    if (category.products.length > 0) {
      alert(`No se puede eliminar la categoría "${category.name}" porque tiene ${category.products.length} producto(s) registrados.`);
      return;
    }
    if (window.confirm(`¿Eliminar la categoría "${category.name}"?`)) {
      const updatedLines = menuConfig.lines.map(line => {
        if (line.id !== lineId) return line;
        return {
          ...line,
          categories: line.categories.filter(c => c.id !== category.id)
        };
      });
      updateMenuConfig({ ...menuConfig, lines: updatedLines });
    }
  };

  const zoneColors: Record<string, { label: string; badge: string; icon: string }> = {
    salon: { label: 'Salón Principal', badge: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/30', icon: '🍽️' },
    terraza: { label: 'Terraza Aire Libre', badge: 'bg-cyan-500/15 text-cyan-700 dark:text-cyan-400 border-cyan-500/30', icon: '🌿' },
    barra: { label: 'Barra Rápida', badge: 'bg-amber-500/15 text-amber-700 dark:text-amber-400 border-amber-500/30', icon: '☕' },
    llevar: { label: 'Para Llevar / Delivery', badge: 'bg-purple-500/15 text-purple-700 dark:text-purple-400 border-purple-500/30', icon: '🛍️' }
  };

  const totalCapacity = tablesConfig.reduce((acc, curr) => acc + (curr.capacity || 0), 0);

  return (
    <div className={`w-full min-w-0 p-4 sm:p-6 flex flex-col space-y-5 ${isLight ? 'bg-slate-50 text-slate-900' : 'bg-slate-950 text-slate-100'}`}>
      {/* Header */}
      <div className={`flex flex-wrap items-center justify-between gap-3 pb-4 border-b ${isLight ? 'border-slate-200' : 'border-slate-800'}`}>
        <div>
          <span className={`text-[10px] font-mono uppercase tracking-wider font-bold ${isLight ? 'text-amber-600' : 'text-amber-400'}`}>
            Módulo de Administración & Parámetros
          </span>
          <h2 className="text-xl font-black flex items-center gap-2 mt-0.5">
            <Settings className={`w-5 h-5 ${isLight ? 'text-amber-600' : 'text-amber-400'}`} />
            <span>Configuración General del Local</span>
          </h2>
        </div>

        {/* Pestañas de Navegación Interna */}
        <div className={`flex flex-wrap items-center p-1 rounded-2xl border ${isLight ? 'bg-slate-200/80 border-slate-300' : 'bg-slate-900 border-slate-800'}`}>
          <button
            onClick={() => setActiveTab('company')}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-all ${
              activeTab === 'company'
                ? 'bg-amber-500 text-slate-950 shadow-md font-black'
                : isLight
                ? 'text-slate-700 hover:text-slate-900'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            <Building2 className="w-4 h-4" />
            <span>Datos de la Empresa & OC</span>
          </button>

          {isMasterTech && (
            <button
              onClick={() => setActiveTab('fiscal')}
              className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-all ${
                activeTab === 'fiscal'
                  ? 'bg-amber-500 text-slate-950 shadow-md font-black'
                  : isLight
                  ? 'text-slate-700 hover:text-slate-900'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <FileCheck2 className="w-4 h-4" />
              <span>Fiscal & SUNAT</span>
            </button>
          )}

          <button
            onClick={() => setActiveTab('tables')}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-all ${
              activeTab === 'tables'
                ? 'bg-amber-500 text-slate-950 shadow-md font-black'
                : isLight
                ? 'text-slate-700 hover:text-slate-900'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            <Store className="w-4 h-4" />
            <span>Mesas del Local ({tablesConfig.length})</span>
          </button>

          <button
            onClick={() => setActiveTab('lines')}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-all ${
              activeTab === 'lines'
                ? 'bg-amber-500 text-slate-950 shadow-md font-black'
                : isLight
                ? 'text-slate-700 hover:text-slate-900'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            <UtensilsCrossed className="w-4 h-4" />
            <span>Líneas & Carta ({menuConfig.lines.length})</span>
          </button>

          <button
            onClick={() => setActiveTab('appearance')}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-all ${
              activeTab === 'appearance'
                ? 'bg-amber-500 text-slate-950 shadow-md font-black'
                : isLight
                ? 'text-slate-700 hover:text-slate-900'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            <Palette className="w-4 h-4" />
            <span>Apariencia & Tema</span>
          </button>

          <button
            onClick={() => {
              setActiveTab('security');
              void loadSecurityData();
            }}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-all ${
              activeTab === 'security'
                ? 'bg-amber-500 text-slate-950 shadow-md font-black'
                : isLight
                ? 'text-slate-700 hover:text-slate-900'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            <ShieldCheck className="w-4 h-4" />
            <span>Seguridad & Respaldos</span>
          </button>
        </div>
      </div>

      {/* ================= PESTAÑA 1: DATOS DE LA EMPRESA ================= */}
      {activeTab === 'company' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 max-w-6xl">
          {/* Formulario */}
          <div className={`lg:col-span-7 rounded-3xl border p-6 space-y-4 shadow-sm ${isLight ? 'bg-white border-slate-200' : 'bg-slate-900 border-slate-800'}`}>
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
              <div>
                <h3 className="font-black text-base flex items-center gap-2">
                  <Building2 className="w-4 h-4 text-amber-500" />
                  <span>Identidad Comercial & Fiscal</span>
                </h3>
                <p className="text-xs text-slate-400">
                  Estos datos se imprimen automáticamente en el membrete de las Órdenes de Compra (OC) y comprobantes.
                </p>
              </div>

              {companySavedNotice && (
                <span className="flex items-center gap-1 text-xs font-bold text-emerald-600 dark:text-emerald-400 animate-in fade-in">
                  <CheckCircle2 className="w-4 h-4" />
                  <span>¡Guardado!</span>
                </span>
              )}
            </div>

            {!isMasterTech && (
              <div className="p-3 rounded-2xl bg-amber-50 border border-amber-200 text-amber-900 text-xs font-bold flex items-center gap-2">
                <Lock className="w-4 h-4 text-amber-600 shrink-0" />
                <span>
                  <b>Razón Social, RUC y Dirección Fiscal</b> están protegidos y solo pueden ser modificados por <b>Soporte Técnico (MASTER_TECH)</b>. Puedes editar tus datos comerciales (nombre de marca, teléfono, correo y notas).
                </span>
              </div>
            )}

            <form onSubmit={handleSaveCompany} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-bold text-slate-400 mb-1">
                    Razón Social (Fiscal) {!isMasterTech && <span className="text-[10px] text-amber-600">(Solo Master)</span>}
                  </label>
                  <input
                    type="text"
                    required
                    disabled={!isMasterTech}
                    value={companyForm.businessName}
                    onChange={e => setCompanyForm({ ...companyForm, businessName: e.target.value })}
                    className={`w-full p-2.5 rounded-xl text-xs font-bold border focus:outline-none focus:ring-2 focus:ring-amber-500 disabled:opacity-65 disabled:cursor-not-allowed ${
                      isLight ? 'bg-slate-50 border-slate-300 text-slate-900' : 'bg-slate-950 border-slate-700 text-white'
                    }`}
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-400 mb-1">Nombre Comercial (Carta/Marca)</label>
                  <input
                    type="text"
                    required
                    value={companyForm.tradeName}
                    onChange={e => setCompanyForm({ ...companyForm, tradeName: e.target.value })}
                    className={`w-full p-2.5 rounded-xl text-xs font-bold border focus:outline-none focus:ring-2 focus:ring-amber-500 ${
                      isLight ? 'bg-slate-50 border-slate-300 text-slate-900' : 'bg-slate-950 border-slate-700 text-white'
                    }`}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-bold text-slate-400 mb-1">
                    RUC (11 dígitos) {!isMasterTech && <span className="text-[10px] text-amber-600">(Solo Master)</span>}
                  </label>
                  <div className="relative">
                    <CreditCard className="w-4 h-4 absolute left-3 top-2.5 text-slate-400" />
                    <input
                      type="text"
                      maxLength={11}
                      required
                      disabled={!isMasterTech}
                      value={companyForm.ruc}
                      onChange={e => setCompanyForm({ ...companyForm, ruc: e.target.value.replace(/\D/g, '') })}
                      className={`w-full pl-9 pr-3 py-2.5 rounded-xl text-xs font-mono font-bold border focus:outline-none focus:ring-2 focus:ring-amber-500 disabled:opacity-65 disabled:cursor-not-allowed ${
                        isLight ? 'bg-slate-50 border-slate-300 text-slate-900' : 'bg-slate-950 border-slate-700 text-white'
                      }`}
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-400 mb-1">Teléfono / WhatsApp de Compras</label>
                  <div className="relative">
                    <Phone className="w-4 h-4 absolute left-3 top-2.5 text-slate-400" />
                    <input
                      type="text"
                      value={companyForm.phone}
                      onChange={e => setCompanyForm({ ...companyForm, phone: e.target.value })}
                      className={`w-full pl-9 pr-3 py-2.5 rounded-xl text-xs font-bold border focus:outline-none focus:ring-2 focus:ring-amber-500 ${
                        isLight ? 'bg-slate-50 border-slate-300 text-slate-900' : 'bg-slate-950 border-slate-700 text-white'
                      }`}
                    />
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-400 mb-1">
                  Dirección del Local / Domicilio Fiscal {!isMasterTech && <span className="text-[10px] text-amber-600">(Solo Master)</span>}
                </label>
                <div className="relative">
                  <MapPin className="w-4 h-4 absolute left-3 top-2.5 text-slate-400" />
                  <input
                    type="text"
                    required
                    disabled={!isMasterTech}
                    value={companyForm.address}
                    onChange={e => setCompanyForm({ ...companyForm, address: e.target.value })}
                    className={`w-full pl-9 pr-3 py-2.5 rounded-xl text-xs font-bold border focus:outline-none focus:ring-2 focus:ring-amber-500 disabled:opacity-65 disabled:cursor-not-allowed ${
                      isLight ? 'bg-slate-50 border-slate-300 text-slate-900' : 'bg-slate-950 border-slate-700 text-white'
                    }`}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-bold text-slate-400 mb-1">Correo Electrónico Comercial</label>
                  <div className="relative">
                    <Mail className="w-4 h-4 absolute left-3 top-2.5 text-slate-400" />
                    <input
                      type="email"
                      value={companyForm.email}
                      onChange={e => setCompanyForm({ ...companyForm, email: e.target.value })}
                      className={`w-full pl-9 pr-3 py-2.5 rounded-xl text-xs font-bold border focus:outline-none focus:ring-2 focus:ring-amber-500 ${
                        isLight ? 'bg-slate-50 border-slate-300 text-slate-900' : 'bg-slate-950 border-slate-700 text-white'
                      }`}
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-400 mb-1">Moneda Operativa</label>
                  <input
                    type="text"
                    disabled
                    value="PEN (Soles Peruanos - S/)"
                    className={`w-full p-2.5 rounded-xl text-xs font-bold border opacity-70 ${
                      isLight ? 'bg-slate-100 border-slate-300 text-slate-600' : 'bg-slate-950 border-slate-700 text-slate-400'
                    }`}
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-400 mb-1">
                  Notas de Recepción / Condiciones para Proveedores
                </label>
                <textarea
                  rows={2}
                  value={companyForm.notes || ''}
                  onChange={e => setCompanyForm({ ...companyForm, notes: e.target.value })}
                  placeholder="Ej: Horario de recepción: Lunes a Sábado de 07:00 a 10:30 hrs..."
                  className={`w-full p-2.5 rounded-xl text-xs font-medium border resize-none focus:outline-none focus:ring-2 focus:ring-amber-500 ${
                    isLight ? 'bg-slate-50 border-slate-300 text-slate-900' : 'bg-slate-950 border-slate-700 text-white'
                  }`}
                />
              </div>

              <button
                type="submit"
                className="w-full py-3 bg-amber-500 hover:bg-amber-400 text-slate-950 font-black rounded-xl text-xs shadow-lg shadow-amber-500/20 active:scale-95 transition-all flex items-center justify-center gap-2"
              >
                <Save className="w-4 h-4 stroke-[3]" />
                <span>GUARDAR DATOS DE LA EMPRESA</span>
              </button>
            </form>
          </div>

          {/* Tarjeta de Vista Previa del Membrete */}
          <div className={`lg:col-span-5 rounded-3xl border p-6 space-y-4 shadow-sm self-start ${isLight ? 'bg-white border-slate-200' : 'bg-slate-900 border-slate-800'}`}>
            <span className="text-[10px] font-mono uppercase tracking-wider text-slate-400 font-bold block">
              Vista Previa Membrete Oficial (OC & Facturación)
            </span>

            <div className={`p-4 rounded-2xl border space-y-3 ${isLight ? 'bg-slate-50 border-slate-200' : 'bg-slate-950 border-slate-800'}`}>
              <div className="flex items-start justify-between gap-3 pb-3 border-b border-dashed border-slate-300 dark:border-slate-800">
                <div>
                  <h4 className="font-black text-sm text-amber-500 uppercase tracking-tight">
                    {companyForm.tradeName || 'FUENTE DE SODA'}
                  </h4>
                  <div className="text-[11px] font-bold text-slate-600 dark:text-slate-300">
                    {companyForm.businessName || 'RAZÓN SOCIAL S.A.C.'}
                  </div>
                  <div className="text-[11px] font-mono text-slate-500">
                    RUC: {companyForm.ruc || '20XXXXXXXXX'}
                  </div>
                </div>
                <div className="w-10 h-10 rounded-xl bg-amber-500/10 text-amber-500 flex items-center justify-center text-lg font-black border border-amber-500/20">
                  🥤
                </div>
              </div>

              <div className="space-y-1.5 text-[11px] text-slate-600 dark:text-slate-400">
                <div className="flex items-center gap-2">
                  <MapPin className="w-3.5 h-3.5 shrink-0 text-slate-400" />
                  <span className="line-clamp-1">{companyForm.address || 'Dirección del local'}</span>
                </div>
                <div className="flex items-center gap-2">
                  <Phone className="w-3.5 h-3.5 shrink-0 text-slate-400" />
                  <span>{companyForm.phone || '+51 999 999 999'}</span>
                </div>
                <div className="flex items-center gap-2">
                  <Mail className="w-3.5 h-3.5 shrink-0 text-slate-400" />
                  <span>{companyForm.email || 'contacto@empresa.pe'}</span>
                </div>
              </div>

              {companyForm.notes && (
                <div className="pt-2 border-t border-slate-200 dark:border-slate-800 text-[10px] italic text-slate-400">
                  "{companyForm.notes}"
                </div>
              )}
            </div>

            <p className="text-[11px] text-slate-400 leading-relaxed">
              💡 Este membrete aparecerá automáticamente en el encabezado de todas las <strong>Órdenes de Compra (OC)</strong> que emitas a tus proveedores de frutas, abarrotes y lácteos.
            </p>
          </div>
        </div>
      )}

      {/* ================= PESTAÑA FISCAL & SUNAT (Exclusiva Soporte Técnico MASTER_TECH) ================= */}
      {isMasterTech && activeTab === 'fiscal' && <FiscalSettingsPanel isLight={isLight} />}

      {/* ================= PESTAÑA 2: CONFIGURACIÓN DE MESAS ================= */}
      {activeTab === 'tables' && (
        <div className="space-y-4 max-w-6xl">
          {/* Métricas y Botón Nueva Mesa */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className={`px-4 py-2.5 rounded-2xl border text-xs ${isLight ? 'bg-white border-slate-200' : 'bg-slate-900 border-slate-800'}`}>
                <span className="text-slate-400 block text-[10px] uppercase font-bold">Total Mesas Activas:</span>
                <span className="text-lg font-black font-mono text-amber-500">{tablesConfig.length} mesas</span>
              </div>

              <div className={`px-4 py-2.5 rounded-2xl border text-xs ${isLight ? 'bg-white border-slate-200' : 'bg-slate-900 border-slate-800'}`}>
                <span className="text-slate-400 block text-[10px] uppercase font-bold">Aforo Total Salón:</span>
                <span className="text-lg font-black font-mono text-emerald-500">{totalCapacity} comensales</span>
              </div>
            </div>

            <button
              onClick={handleOpenAddTable}
              className="flex items-center gap-2 px-4 py-2.5 rounded-2xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs shadow-lg shadow-amber-500/20 active:scale-95 transition-all"
            >
              <Plus className="w-4 h-4 stroke-[3]" />
              <span>CREAR NUEVA MESA</span>
            </button>
          </div>

          {/* Grilla Visual de Mesas */}
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3.5">
            {tablesConfig.map(tbl => {
              const zoneInfo = zoneColors[tbl.zone] || zoneColors.salon;
              const currentTableState = tables.find(t => t.tableId === tbl.id);
              const isOccupied = currentTableState && currentTableState.items.length > 0;

              return (
                <div
                  key={tbl.id}
                  className={`p-4 rounded-3xl border transition-all space-y-3 relative group ${
                    isLight
                      ? 'bg-white border-slate-200 shadow-sm hover:border-slate-300'
                      : 'bg-slate-900 border-slate-800 hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <div className="w-10 h-10 rounded-2xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-lg shadow-inner">
                        {zoneInfo.icon}
                      </div>
                      <div>
                        <h4 className="font-black text-sm leading-tight">{tbl.numberName}</h4>
                        <span className="text-[10px] font-mono text-slate-400 block">
                          Capacidad: {tbl.capacity} personas
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-1">
                      <button
                        onClick={() => handleOpenEditTable(tbl)}
                        title="Editar mesa"
                        className="w-7 h-7 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-500 hover:text-amber-400 flex items-center justify-center transition-all"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() => handleDeleteTable(tbl.id, tbl.numberName)}
                        title="Eliminar mesa"
                        className="w-7 h-7 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-500 hover:text-rose-400 flex items-center justify-center transition-all"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800/80 text-[11px]">
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${zoneInfo.badge}`}>
                      {zoneInfo.label}
                    </span>

                    <span className={`font-bold text-[10px] ${isOccupied ? 'text-amber-500' : 'text-emerald-500'}`}>
                      {isOccupied ? '🔴 Con Comanda' : '🟢 Libre'}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* ================= PESTAÑA 3: ESTRUCTURA DE CARTA & LÍNEAS ================= */}
      {activeTab === 'lines' && (
        <div className="space-y-6 max-w-6xl">
          <div className="flex flex-wrap items-center justify-between gap-3 bg-amber-500/10 border border-amber-500/30 p-4 rounded-2xl">
            <div>
              <h3 className="font-black text-sm text-amber-500 flex items-center gap-2">
                <UtensilsCrossed className="w-4 h-4" />
                <span>Gestión de Líneas y Secciones de Carta</span>
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                Crea, renombra o elimina las líneas del menú (ej. Línea Fría, Línea Caliente, Cafetería, Barra) y sus categorías internas.
              </p>
            </div>
            <button
              onClick={handleOpenAddLine}
              className="px-4 py-2 bg-amber-500 hover:bg-amber-400 text-slate-950 font-black rounded-xl text-xs flex items-center gap-1.5 shadow transition-all active:scale-95"
            >
              <Plus className="w-4 h-4 stroke-[3]" />
              <span>NUEVA LÍNEA DE MENÚ</span>
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {menuConfig.lines.map(line => {
              const totalProducts = line.categories.reduce((acc, c) => acc + c.products.length, 0);

              return (
                <div
                  key={line.id}
                  className={`rounded-3xl border p-5 flex flex-col justify-between shadow-sm space-y-4 ${
                    isLight ? 'bg-white border-slate-200' : 'bg-slate-900 border-slate-800'
                  }`}
                >
                  <div>
                    <div className="flex items-start justify-between gap-2 pb-3 border-b border-slate-200 dark:border-slate-800">
                      <div className="flex items-center gap-3">
                        <div
                          className="w-4 h-4 rounded-full shadow-sm"
                          style={{ backgroundColor: line.theme?.accentColor || '#f59e0b' }}
                        />
                        <div>
                          <h4 className="font-black text-base flex items-center gap-2">
                            <span>{line.name}</span>
                            <span className={`text-[10px] font-mono px-2 py-0.5 rounded-full border ${
                              isLight
                                ? 'bg-slate-100 text-slate-700 border-slate-300'
                                : 'bg-slate-800 text-slate-300 border-slate-700'
                            }`}>
                              {line.id}
                            </span>
                          </h4>
                          <span className={`text-[11px] font-semibold ${isLight ? 'text-slate-600' : 'text-slate-400'}`}>
                            {line.categories.length} categoría(s) • {totalProducts} producto(s)
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center gap-1">
                        <button
                          onClick={() => handleOpenEditLine(line)}
                          className="p-1.5 text-slate-400 hover:text-amber-400 rounded-lg hover:bg-amber-500/10 transition-colors"
                          title="Editar línea"
                        >
                          <Edit3 className="w-4 h-4" />
                        </button>
                        <button
                          onClick={() => handleDeleteLine(line)}
                          className="p-1.5 text-slate-400 hover:text-rose-500 rounded-lg hover:bg-rose-500/10 transition-colors"
                          title="Eliminar línea"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    {/* Categorías dentro de la línea */}
                    <div className="pt-3 space-y-2">
                      <div className={`flex items-center justify-between text-xs font-bold px-1 ${isLight ? 'text-slate-700' : 'text-slate-400'}`}>
                        <span>Categorías asignadas:</span>
                        <button
                          onClick={() => handleOpenAddCategory(line.id)}
                          className={`text-[11px] flex items-center gap-1 font-extrabold ${
                            isLight ? 'text-amber-700 hover:text-amber-900' : 'text-amber-500 hover:text-amber-400'
                          }`}
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>+ Categoría</span>
                        </button>
                      </div>

                      {line.categories.length === 0 ? (
                        <div className="text-center py-4 text-xs text-slate-500 italic bg-slate-950/30 rounded-xl border border-dashed border-slate-800">
                          Sin categorías. Haz clic en "+ Categoría" para añadir una.
                        </div>
                      ) : (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          {line.categories.map(cat => (
                            <div
                              key={cat.id}
                              className={`p-2.5 rounded-xl border flex items-center justify-between text-xs font-bold ${
                                isLight ? 'bg-slate-50 border-slate-200' : 'bg-slate-950/50 border-slate-800'
                              }`}
                            >
                              <div className="flex items-center gap-2 truncate">
                                <span className="text-base">{cat.icon || '🍽️'}</span>
                                <span className="truncate">{cat.name}</span>
                                <span className="text-[10px] text-slate-500 font-mono">({cat.products.length})</span>
                              </div>
                              <button
                                onClick={() => handleDeleteCategory(line.id, cat)}
                                className="text-slate-500 hover:text-rose-400 p-1"
                                title="Eliminar categoría"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* ================= PESTAÑA 4: APARIENCIA & TEMA COLORFIGURES ================= */}
      {activeTab === 'appearance' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 max-w-6xl">
          <div className={`lg:col-span-7 rounded-3xl border p-6 space-y-6 shadow-sm ${isLight ? 'bg-white border-slate-200' : 'bg-slate-900 border-slate-800'}`}>
            <div>
              <h3 className="text-base font-black flex items-center gap-2">
                <Palette className="w-5 h-5" style={{ color: 'var(--brand)' }} />
                <span>Modo Visual del ERP</span>
              </h3>
              <p className="text-xs text-slate-500 mt-1">
                Alterna entre Modo Día y el tema editorial Papel & Tinta inspirado en Colorfigures UI (Modo Noche desactivado temporalmente).
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mt-4">
                {(
                  [
                    {
                      id: 'dark' as ThemeMode,
                      title: 'Modo Noche',
                      desc: 'Desactivado temporalmente en la interfaz',
                      disabled: true,
                      icon: <Moon className="w-5 h-5 text-amber-400" />,
                      previewClass: 'bg-slate-950 text-white border-slate-700'
                    },
                    {
                      id: 'light' as ThemeMode,
                      title: 'Modo Día',
                      desc: 'Claro estándar limpio para luz intensa',
                      disabled: false,
                      icon: <Sun className="w-5 h-5 text-amber-600" />,
                      previewClass: 'bg-slate-100 text-slate-900 border-slate-300'
                    },
                    {
                      id: 'paper' as ThemeMode,
                      title: 'Papel & Tinta',
                      desc: 'Editorial cálido con relieve didáctico',
                      disabled: false,
                      icon: <Palette className="w-5 h-5" style={{ color: brandHex }} />,
                      previewClass: 'bg-[#f2efe7] text-[#231e16] border-[#231e16]'
                    }
                  ]
                ).map(opt => {
                  const selected = themeMode === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      disabled={Boolean(opt.disabled)}
                      onClick={() => {
                        if (!opt.disabled) setThemeMode(opt.id);
                      }}
                      className={`p-3.5 rounded-2xl border-2 text-left transition-all flex flex-col gap-2 ${
                        opt.disabled
                          ? 'opacity-45 cursor-not-allowed border-slate-300 dark:border-slate-800 bg-slate-100/70 dark:bg-slate-950/40'
                          : selected
                          ? 'ring-2 ring-amber-500 border-amber-500 shadow-md scale-[1.01]'
                          : isLight
                          ? 'border-slate-200 hover:border-slate-300 bg-slate-50/70'
                          : 'border-slate-800 hover:border-slate-700 bg-slate-950/60'
                      }`}
                    >
                      <div className={`w-full h-10 rounded-xl border flex items-center justify-center ${opt.previewClass}`}>
                        {opt.icon}
                      </div>
                      <div>
                        <div className="text-xs font-black flex items-center justify-between gap-1.5">
                          <span>{opt.title}</span>
                          {opt.disabled ? (
                            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-200 text-slate-600">
                              Desactivado
                            </span>
                          ) : selected ? (
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                          ) : null}
                        </div>
                        <p className="text-[11px] text-slate-500 mt-0.5 leading-snug">{opt.desc}</p>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className={`pt-5 border-t ${isLight ? 'border-slate-200' : 'border-slate-800'}`}>
              <h4 className="text-sm font-black">Color de Marca Frutal (Widgets 3D & Acentos)</h4>
              <p className="text-xs text-slate-500 mt-0.5">
                Recolorea al instante todas las figuras isométricas e íconos ilustrados del ERP.
              </p>

              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 mt-3">
                {(Object.keys(BRAND_PALETTES) as BrandColorKey[]).map(key => {
                  const pal = BRAND_PALETTES[key];
                  const active = brandColor === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setBrandColor(key)}
                      className={`p-2.5 rounded-2xl border-2 flex flex-col items-center gap-1.5 transition-all ${
                        active
                          ? 'border-slate-900 dark:border-white shadow-md scale-[1.03]'
                          : isLight
                          ? 'border-slate-200 hover:border-slate-300'
                          : 'border-slate-800 hover:border-slate-700'
                      }`}
                    >
                      <span
                        className="w-8 h-8 rounded-full border-2 border-[#231e16]/80 shadow-inner"
                        style={{ backgroundColor: pal.hex }}
                      />
                      <span className="text-xs font-bold">{pal.name}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className={`pt-5 border-t ${isLight ? 'border-slate-200' : 'border-slate-800'}`}>
              <h4 className="text-sm font-black mb-2">Set de Íconos Ilustrados de Fuente de Soda</h4>
              <div className="flex flex-wrap gap-2">
                {(
                  [
                    ['cup', 'Vaso'],
                    ['blender', 'Licuadora'],
                    ['fruit-fresh', 'Fresco'],
                    ['pulp-frozen', 'Pulpa'],
                    ['bag', 'Empaque'],
                    ['coin', 'Caja'],
                    ['table', 'Salón'],
                    ['recipe', 'Receta'],
                    ['milk', 'Lácteos'],
                    ['ice', 'Hielo']
                  ] as Array<[SodaIconName, string]>
                ).map(([iconName, label]) => (
                  <div
                    key={iconName}
                    className="cf-card-soft px-2.5 py-1.5 flex items-center gap-1.5 text-xs font-bold"
                  >
                    <SodaIcon name={iconName} size={18} />
                    <span>{label}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Vista previa en vivo */}
          <div className="lg:col-span-5">
            <div className="cf-card p-6 flex flex-col items-center text-center space-y-3">
              <div className="w-full flex items-center justify-between">
                <span className="text-[11px] font-mono uppercase tracking-wider font-bold text-slate-500">
                  Vista Previa Colorfigures
                </span>
                <span className="cf-pill" style={{ backgroundColor: BRAND_PALETTES[brandColor].light, color: '#231e16' }}>
                  {BRAND_PALETTES[brandColor].name}
                </span>
              </div>
              <ColorFigure
                figureId="foodCostCup"
                brandHex={brandHex}
                hand={true}
                fitKey="preview-foodcup"
                className="w-full max-w-[280px] aspect-[4/3]"
              />
              <p className="text-xs text-slate-500 max-w-xs">
                Así lucen los widgets 3D interactivos de Recetas, KDS Barra y Salón de Mesas con la paleta seleccionada.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* ================= PESTAÑA 5: SEGURIDAD & RESPALDOS SQLITE ================= */}
      {activeTab === 'security' && (
        <div className="space-y-5 max-w-6xl">
          {hasDefaultDemoPins && authRequirePin && (
            <div className="p-3.5 rounded-2xl border border-amber-500/40 bg-amber-500/10 text-amber-500 text-xs font-black flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>
                Tienes usuarios activos usando PIN inicial de demostración (1234 / 2222 / 3333 / 4444). Cámbialos por PINs propios de 6–8 dígitos.
              </span>
            </div>
          )}

          {(secMessage || secError) && (
            <div
              className={`p-3.5 rounded-2xl border text-xs font-bold flex items-center gap-2 ${
                secError
                  ? isLight
                    ? 'bg-rose-50 border-rose-300 text-rose-800'
                    : 'bg-rose-950/60 border-rose-500/40 text-rose-300'
                  : isLight
                  ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                  : 'bg-emerald-950/60 border-emerald-500/40 text-emerald-300'
              }`}
            >
              {secError ? <AlertCircle className="w-4 h-4 shrink-0" /> : <CheckCircle2 className="w-4 h-4 shrink-0" />}
              <span>{secError || secMessage}</span>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* Bloque A: Bloqueo con PIN + Usuarios */}
            <div className={`lg:col-span-7 rounded-3xl border p-5 space-y-5 shadow-sm ${isLight ? 'bg-white border-slate-200' : 'bg-slate-900 border-slate-800'}`}>
              <div className={`flex flex-wrap items-center justify-between gap-3 pb-4 border-b ${isLight ? 'border-slate-200' : 'border-slate-800'}`}>
                <div>
                  <h3 className="font-black text-base flex items-center gap-2">
                    <Lock className="w-4 h-4 text-orange-500" />
                    <span>Control de Acceso por PIN & Roles</span>
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Activa el PIN obligatorio antes de publicar el ERP en internet o fuera de tu Wi-Fi privado.
                  </p>
                </div>

                <button
                  type="button"
                  disabled={secBusy}
                  onClick={() => void handleToggleRequirePin()}
                  className={`px-4 py-2 rounded-xl font-black text-xs border transition-all cursor-pointer disabled:opacity-50 ${
                    authRequirePin
                      ? 'bg-emerald-600 hover:bg-emerald-500 text-white border-emerald-500'
                      : isLight
                      ? 'bg-slate-100 hover:bg-amber-50 text-slate-800 border-slate-300 hover:border-amber-400'
                      : 'bg-slate-800 hover:bg-amber-500/20 text-slate-200 border-slate-700'
                  }`}
                >
                  {authRequirePin ? '🔒 PIN Obligatorio: ACTIVO' : '🔓 PIN Obligatorio: DESACTIVADO'}
                </button>
              </div>

              {/* Listado de usuarios */}
              <div className="space-y-2">
                <h4 className="text-xs font-black uppercase tracking-wider text-slate-500">
                  Personal Registrado ({staffUsers.length})
                </h4>
                <div className="space-y-2">
                  {staffUsers.map(u => (
                    <div
                      key={u.id}
                      className={`p-3 rounded-2xl border flex flex-wrap items-center justify-between gap-2 ${
                        isLight ? 'bg-slate-50 border-slate-200' : 'bg-slate-950/70 border-slate-800'
                      }`}
                    >
                      <div className="flex items-center gap-2.5">
                        <KeyRound className="w-4 h-4 text-amber-500 shrink-0" />
                        <div>
                          <div className="text-xs font-black">{u.name}</div>
                          <span className="text-[10px] font-mono uppercase px-1.5 py-0.2 rounded bg-amber-500/15 text-amber-700 dark:text-amber-300 font-bold">
                            {u.role}
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        {editingPinUserId === u.id ? (
                          <div className="flex items-center gap-1.5">
                            <input
                              type="password"
                              inputMode="numeric"
                              maxLength={8}
                              placeholder="Nuevo PIN"
                              value={editingPinValue}
                              onChange={e => setEditingPinValue(e.target.value.replace(/\D/g, ''))}
                              className={`w-28 px-2.5 py-1 rounded-lg border text-xs font-mono ${
                                isLight ? 'bg-white border-slate-300 text-slate-900' : 'bg-slate-900 border-slate-700 text-white'
                              }`}
                            />
                            <button
                              type="button"
                              disabled={secBusy}
                              onClick={() => void handleUpdateUserPin(u)}
                              className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white text-[11px] font-bold"
                            >
                              Guardar
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingPinUserId(null);
                                setEditingPinValue('');
                              }}
                              className={`px-2 py-1 rounded-lg text-[11px] font-bold ${
                                isLight ? 'bg-slate-200 text-slate-700' : 'bg-slate-800 text-slate-300'
                              }`}
                            >
                              ✕
                            </button>
                          </div>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingPinUserId(u.id);
                                setEditingPinValue('');
                              }}
                              className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold cursor-pointer ${
                                isLight ? 'bg-white hover:bg-slate-100 border-slate-300 text-slate-700' : 'bg-slate-900 hover:bg-slate-800 border-slate-700 text-slate-300'
                              }`}
                            >
                              Cambiar PIN
                            </button>
                            <button
                              type="button"
                              disabled={secBusy}
                              onClick={() => void handleDeleteUser(u.id, u.name)}
                              className={`p-1.5 rounded-lg border text-rose-500 cursor-pointer ${
                                isLight ? 'bg-white hover:bg-rose-50 border-slate-300' : 'bg-slate-900 hover:bg-rose-950/50 border-slate-700'
                              }`}
                              title="Eliminar usuario"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Crear nuevo usuario */}
              <form onSubmit={e => void handleCreateUser(e)} className={`pt-4 border-t space-y-3 ${isLight ? 'border-slate-200' : 'border-slate-800'}`}>
                <h4 className="text-xs font-black uppercase tracking-wider text-slate-500">
                  Agregar Nuevo Usuario
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                  <input
                    type="text"
                    required
                    placeholder="Nombre (ej. Turno Tarde)"
                    value={newUserName}
                    onChange={e => setNewUserName(e.target.value)}
                    className={`sm:col-span-2 px-3 py-2 rounded-xl border text-xs font-semibold ${
                      isLight ? 'bg-slate-50 border-slate-300 text-slate-900' : 'bg-slate-950 border-slate-700 text-white'
                    }`}
                  />
                  <select
                    value={newUserRole}
                    onChange={e => setNewUserRole(e.target.value as StaffRole)}
                    className={`px-2.5 py-2 rounded-xl border text-xs font-bold ${
                      isLight ? 'bg-slate-50 border-slate-300 text-slate-900' : 'bg-slate-950 border-slate-700 text-white'
                    }`}
                  >
                    <option value="mozo">Mozo</option>
                    <option value="barra">Barra KDS</option>
                    <option value="caja">Caja</option>
                    <option value="admin">Admin</option>
                  </select>
                  <input
                    type="password"
                    inputMode="numeric"
                    required
                    maxLength={8}
                    placeholder="PIN (4-8)"
                    value={newUserPin}
                    onChange={e => setNewUserPin(e.target.value.replace(/\D/g, ''))}
                    className={`px-3 py-2 rounded-xl border text-xs font-mono ${
                      isLight ? 'bg-slate-50 border-slate-300 text-slate-900' : 'bg-slate-950 border-slate-700 text-white'
                    }`}
                  />
                </div>
                <button
                  type="submit"
                  disabled={secBusy}
                  className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs shadow cursor-pointer disabled:opacity-50"
                >
                  + Crear Usuario
                </button>
              </form>
            </div>

            {/* Bloque B: Respaldos SQLite */}
            <div className={`lg:col-span-5 rounded-3xl border p-5 space-y-4 shadow-sm ${isLight ? 'bg-white border-slate-200' : 'bg-slate-900 border-slate-800'}`}>
              <div className={`pb-3 border-b ${isLight ? 'border-slate-200' : 'border-slate-800'}`}>
                <h3 className="font-black text-base flex items-center gap-2">
                  <Database className="w-4 h-4 text-emerald-500" />
                  <span>Respaldos de Base de Datos SQLite</span>
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Copia atómica en caliente hacia <code className="font-mono">data/backups/</code> sin detener el POS ni el KDS.
                </p>
              </div>

              <button
                type="button"
                disabled={secBusy}
                onClick={() => void handleCreateBackup()}
                className="w-full py-3 rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white font-black text-xs shadow-lg shadow-emerald-600/20 flex items-center justify-center gap-2 transition-all active:scale-95 cursor-pointer disabled:opacity-50"
              >
                <Database className="w-4 h-4" />
                <span>{secBusy ? 'Procesando...' : 'Crear Respaldo SQLite Ahora'}</span>
              </button>

              <div className="space-y-2">
                <h4 className="text-xs font-black uppercase tracking-wider text-slate-500">
                  Respaldos Recientes ({backupsList.length})
                </h4>
                {backupsList.length === 0 ? (
                  <p className="text-xs text-slate-400 italic">
                    Aún no hay respaldos generados en data/backups/.
                  </p>
                ) : (
                  <div className="space-y-1.5 max-h-64 overflow-y-auto pr-1">
                    {backupsList.map(b => (
                      <div
                        key={b.fileName}
                        className={`px-3 py-2 rounded-xl border flex items-center justify-between text-xs ${
                          isLight ? 'bg-slate-50 border-slate-200 text-slate-800' : 'bg-slate-950/70 border-slate-800 text-slate-200'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="font-mono font-bold truncate">{b.fileName}</div>
                          <div className="text-[10px] text-slate-400">
                            {new Date(b.createdAt).toLocaleString('es-PE')}
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0 ml-2">
                          <span className="font-mono text-[11px] font-black text-emerald-600 dark:text-emerald-400">
                            {(b.sizeBytes / 1024).toFixed(1)} KB
                          </span>
                          {isMasterTech && (
                            <button
                              type="button"
                              disabled={secBusy}
                              onClick={() => void handleRestoreBackup(b.fileName)}
                              className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-white text-[10px] font-black inline-flex items-center gap-1 cursor-pointer"
                            >
                              <RotateCcw className="w-3 h-3" />
                              <span>Restaurar</span>
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Bloque C: Bóveda SQLCipher + Sesiones Activas */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className={`lg:col-span-6 rounded-3xl border p-5 space-y-4 shadow-sm ${isLight ? 'bg-white border-slate-200' : 'bg-slate-900 border-slate-800'}`}>
              <div className={`flex items-center justify-between gap-2 pb-3 border-b ${isLight ? 'border-slate-200' : 'border-slate-800'}`}>
                <div>
                  <h3 className="font-black text-base flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 text-orange-500" />
                    <span>Bóveda Cifrada (SQLCipher 4)</span>
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    La BD y sus backups están cifrados. Recuerda respaldar también <code className="font-mono">data/vault.key.json</code>.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={secBusy}
                  onClick={() => void handleLockVaultNow()}
                  className="px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-black text-xs shadow shrink-0 disabled:opacity-50"
                >
                  🔒 Sellar Bóveda
                </button>
              </div>

              <form onSubmit={e => void handleRotateMasterPassword(e)} className="space-y-2.5">
                <h4 className="text-xs font-black uppercase tracking-wider text-slate-500">
                  Cambiar Contraseña Maestra {vaultIsLocalClient ? '' : '(Solo desde PC principal localhost)'}
                </h4>
                <input
                  type="password"
                  required
                  disabled={!vaultIsLocalClient || secBusy}
                  placeholder="Contraseña maestra actual"
                  value={rotateCurrentSecret}
                  onChange={e => setRotateCurrentSecret(e.target.value)}
                  className={`w-full px-3 py-2 rounded-xl border text-xs font-bold ${
                    isLight ? 'bg-slate-50 border-slate-300 text-slate-900' : 'bg-slate-950 border-slate-700 text-white'
                  }`}
                />
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    type="password"
                    required
                    minLength={10}
                    disabled={!vaultIsLocalClient || secBusy}
                    placeholder="Nueva contraseña (≥10 car.)"
                    value={rotateNewPassword}
                    onChange={e => setRotateNewPassword(e.target.value)}
                    className={`px-3 py-2 rounded-xl border text-xs font-bold ${
                      isLight ? 'bg-slate-50 border-slate-300 text-slate-900' : 'bg-slate-950 border-slate-700 text-white'
                    }`}
                  />
                  <input
                    type="password"
                    required
                    minLength={10}
                    disabled={!vaultIsLocalClient || secBusy}
                    placeholder="Confirmar nueva"
                    value={rotateConfirmPassword}
                    onChange={e => setRotateConfirmPassword(e.target.value)}
                    className={`px-3 py-2 rounded-xl border text-xs font-bold ${
                      isLight ? 'bg-slate-50 border-slate-300 text-slate-900' : 'bg-slate-950 border-slate-700 text-white'
                    }`}
                  />
                </div>
                <button
                  type="submit"
                  disabled={!vaultIsLocalClient || secBusy}
                  className="px-4 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 disabled:opacity-40 text-white font-black text-xs"
                >
                  Rotar Contraseña Maestra
                </button>
              </form>
            </div>

            {/* Sesiones Activas */}
            <div className={`lg:col-span-6 rounded-3xl border p-5 space-y-4 shadow-sm ${isLight ? 'bg-white border-slate-200' : 'bg-slate-900 border-slate-800'}`}>
              <div className={`flex items-center justify-between gap-2 pb-3 border-b ${isLight ? 'border-slate-200' : 'border-slate-800'}`}>
                <div>
                  <h3 className="font-black text-base flex items-center gap-2">
                    <KeyRound className="w-4 h-4 text-cyan-500" />
                    <span>Sesiones Activas ({sessionsList.length})</span>
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Cookies HttpOnly revocables en tiempo real.
                  </p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    disabled={secBusy}
                    onClick={() => void loadSecurityData(auditFilter)}
                    title="Actualizar lista de sesiones activas"
                    className={`p-1.5 rounded-xl border transition-colors cursor-pointer ${
                      isLight
                        ? 'bg-slate-100 hover:bg-slate-200 border-slate-300 text-slate-700'
                        : 'bg-slate-800 hover:bg-slate-700 border-slate-700 text-slate-300'
                    }`}
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${secBusy ? 'animate-spin' : ''}`} />
                  </button>
                  <button
                    type="button"
                    disabled={secBusy}
                    onClick={() => void handleRevokeOtherSessions()}
                    className={`px-3 py-1.5 rounded-xl border text-[11px] font-black cursor-pointer ${
                      isLight ? 'bg-slate-100 hover:bg-rose-50 border-slate-300 text-rose-700' : 'bg-slate-800 hover:bg-rose-950/50 border-slate-700 text-rose-400'
                    }`}
                  >
                    Revocar demás
                  </button>
                </div>
              </div>
              <div className="space-y-1.5 max-h-52 overflow-y-auto pr-1">
                {sessionsList.length === 0 ? (
                  <p className="text-xs text-slate-400 italic">No hay sesiones activas registradas (o PIN desactivado).</p>
                ) : (
                  sessionsList.map(s => (
                    <div
                      key={s.jti}
                      className={`px-3 py-2 rounded-xl border flex items-center justify-between gap-2 text-xs ${
                        isLight ? 'bg-slate-50 border-slate-200' : 'bg-slate-950/70 border-slate-800'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="font-bold truncate">
                          {s.userName} <span className="font-mono uppercase text-[10px] text-amber-500">({s.role})</span>
                          {s.isCurrent && (
                            <span className="ml-1.5 text-[9px] px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-500">Actual</span>
                          )}
                        </div>
                        <div className="text-[10px] font-mono text-slate-400 truncate">
                          IP: {s.ip} • Última act.: {s.lastSeenAt}
                        </div>
                      </div>
                      {!s.isCurrent && (
                        <button
                          type="button"
                          disabled={secBusy}
                          onClick={() => void handleRevokeSingleSession(s.jti, s.userName)}
                          className={`px-2 py-1 rounded-lg border text-[10px] font-black shrink-0 cursor-pointer ${
                            isLight
                              ? 'bg-white hover:bg-rose-50 border-rose-300 text-rose-700'
                              : 'bg-slate-900 hover:bg-rose-950/50 border-rose-500/40 text-rose-300'
                          }`}
                        >
                          Revocar
                        </button>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>

          {/* Bloque D: Bitácora Inmutable de Auditoría */}
          <div className={`rounded-3xl border p-5 space-y-3 shadow-sm ${isLight ? 'bg-white border-slate-200' : 'bg-slate-900 border-slate-800'}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-black text-base flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-emerald-500" />
                  <span>Bitácora de Auditoría de Seguridad (Solo lectura)</span>
                </h3>
              </div>
              <div className="flex items-center gap-2">
                <select
                  value={auditFilter}
                  onChange={e => {
                    const val = e.target.value;
                    setAuditFilter(val);
                    void loadSecurityData(val);
                  }}
                  className={`px-3 py-1.5 rounded-xl border text-xs font-bold ${
                    isLight ? 'bg-slate-50 border-slate-300 text-slate-900' : 'bg-slate-950 border-slate-700 text-white'
                  }`}
                >
                  <option value="">Todos los eventos</option>
                  <option value="VAULT_UNLOCK">Desbloqueo bóveda</option>
                  <option value="VAULT_LOCK">Sellado bóveda</option>
                  <option value="AUTH_LOGIN_OK">Login correcto</option>
                  <option value="AUTH_LOGIN_FAILED">PIN incorrecto</option>
                  <option value="AUTH_LOCKOUT">Bloqueo fuerza bruta</option>
                  <option value="STAFF_PIN_CHANGED">Cambio de PIN</option>
                  <option value="ROLE_DENIED">Acceso denegado (403)</option>
                  <option value="BACKUP_CREATED">Respaldo manual creado</option>
                  <option value="BACKUP_AUTO_CASH_CLOSE">Respaldo automático Caja Z</option>
                  <option value="BACKUP_RESTORED">Restauración de respaldo</option>
                  <option value="FISCAL_CONFIG_UPDATED">Cambio parámetros fiscales</option>
                  <option value="FISCAL_SERIES_UPDATED">Cambio series SUNAT</option>
                  <option value="FISCAL_CORRELATIVE_RESYNCED">Resincronización correlativos</option>
                  <option value="CPE_EMITTED">Emisión CPE / Ticket</option>
                  <option value="CPE_VOIDED_NC">Anulación con Nota de Crédito</option>
                </select>
              </div>
            </div>
            <div className="overflow-x-auto max-h-56">
              <table className="w-full text-xs text-left">
                <thead className={`text-[10px] uppercase font-extrabold border-b ${
                  isLight ? 'bg-slate-100 text-slate-600 border-slate-200' : 'bg-slate-950 text-slate-400 border-slate-800'
                }`}>
                  <tr>
                    <th className="px-3 py-2">Fecha</th>
                    <th className="px-3 py-2">Evento</th>
                    <th className="px-3 py-2">Actor</th>
                    <th className="px-3 py-2">IP</th>
                    <th className="px-3 py-2">Resultado</th>
                  </tr>
                </thead>
                <tbody className={`divide-y ${isLight ? 'divide-slate-100' : 'divide-slate-800/60'}`}>
                  {auditLogs.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-3 py-4 text-center text-slate-400 italic">
                        Sin registros para este filtro.
                      </td>
                    </tr>
                  ) : (
                    auditLogs.map(log => (
                      <tr key={log.id}>
                        <td className="px-3 py-1.5 font-mono text-[11px]">{log.createdAt}</td>
                        <td className="px-3 py-1.5 font-mono font-bold">{log.eventType}</td>
                        <td className="px-3 py-1.5">
                          {log.actorName || '-'} {log.actorRole ? `(${log.actorRole})` : ''}
                        </td>
                        <td className="px-3 py-1.5 font-mono text-[11px]">{log.ip || '-'}</td>
                        <td className="px-3 py-1.5">
                          <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                            log.outcome === 'OK'
                              ? 'bg-emerald-500/15 text-emerald-500'
                              : 'bg-rose-500/15 text-rose-500'
                          }`}>
                            {log.outcome}
                          </span>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Modal para Crear / Editar Línea de Menú */}
      {showLineModal && (
        <div className="fixed inset-0 bg-black/75 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-800 rounded-3xl p-6 max-w-md w-full shadow-2xl space-y-4 animate-in fade-in zoom-in-95">
            <div className="flex items-center justify-between pb-3 border-b border-slate-800">
              <h3 className="font-black text-lg text-white flex items-center gap-2">
                <UtensilsCrossed className="w-5 h-5 text-amber-500" />
                <span>{editingLineId ? 'Editar Línea de Menú' : 'Nueva Línea de Menú'}</span>
              </h3>
              <button
                onClick={() => setShowLineModal(false)}
                className="w-8 h-8 rounded-full bg-slate-800 text-slate-400 hover:text-white flex items-center justify-center font-bold"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleSaveLine} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-300 mb-1">Nombre de la Línea *</label>
                <input
                  type="text"
                  required
                  placeholder="Ej: Cafetería & Pastelería, Tragos & Bar, Línea Caliente"
                  value={lineFormName}
                  onChange={e => setLineFormName(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-700 text-white rounded-xl p-2.5 text-xs font-bold focus:outline-none focus:border-amber-500"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-300 mb-1">Color / Tema de la Pestaña</label>
                <select
                  value={lineFormColor}
                  onChange={e => setLineFormColor(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-700 text-white rounded-xl p-2.5 text-xs font-bold focus:outline-none"
                >
                  <option value="cyan">🔵 Cyan (Fríos / Bebidas)</option>
                  <option value="rose">🔴 Rosa / Rojo (Calientes / Cocina)</option>
                  <option value="amber">🟡 Ámbar (Cafetería / Dulces)</option>
                  <option value="emerald">🟢 Esmeralda (Saludable / Fresco)</option>
                  <option value="purple">🟣 Violeta (Bar / Cocteles)</option>
                  <option value="orange">🟠 Naranja (Platos / Fast Food)</option>
                </select>
              </div>

              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowLineModal(false)}
                  className="flex-1 py-3 bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold rounded-xl text-xs"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="flex-1 py-3 bg-amber-500 hover:bg-amber-400 text-slate-950 font-black rounded-xl text-xs shadow-lg shadow-amber-500/20 active:scale-95"
                >
                  {editingLineId ? 'ACTUALIZAR LÍNEA' : 'CREAR LÍNEA'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal para Crear Categoría en Línea */}
      {showCategoryModal && (
        <div className="fixed inset-0 bg-black/75 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-800 rounded-3xl p-6 max-w-sm w-full shadow-2xl space-y-4 animate-in fade-in zoom-in-95">
            <div className="flex items-center justify-between pb-3 border-b border-slate-800">
              <h3 className="font-black text-lg text-white flex items-center gap-2">
                <FolderPlus className="w-5 h-5 text-amber-500" />
                <span>Añadir Categoría</span>
              </h3>
              <button
                onClick={() => setShowCategoryModal(false)}
                className="w-8 h-8 rounded-full bg-slate-800 text-slate-400 hover:text-white flex items-center justify-center font-bold"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleSaveCategory} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-300 mb-1">Nombre de la Categoría *</label>
                <input
                  type="text"
                  required
                  placeholder="Ej: Jugos Naturales, Postres, Piqueos"
                  value={catFormName}
                  onChange={e => setCatFormName(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-700 text-white rounded-xl p-2.5 text-xs font-bold focus:outline-none focus:border-amber-500"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-300 mb-1">Ícono / Emoji</label>
                <input
                  type="text"
                  placeholder="Ej: 🥤, 🥪, 🍰, ☕"
                  value={catFormIcon}
                  onChange={e => setCatFormIcon(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-700 text-white rounded-xl p-2.5 text-xs font-bold text-center focus:outline-none"
                />
              </div>

              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCategoryModal(false)}
                  className="flex-1 py-3 bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold rounded-xl text-xs"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="flex-1 py-3 bg-amber-500 hover:bg-amber-400 text-slate-950 font-black rounded-xl text-xs shadow-lg shadow-amber-500/20 active:scale-95"
                >
                  CREAR CATEGORÍA
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ================= MODAL CREAR / EDITAR MESA ================= */}
      {showTableModal && (
        <div className="fixed inset-0 bg-black/75 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-800 rounded-3xl p-6 max-w-md w-full shadow-2xl space-y-4 animate-in fade-in zoom-in-95">
            <div className="flex items-center justify-between pb-3 border-b border-slate-800">
              <h3 className="font-black text-base text-white flex items-center gap-2">
                <Store className="w-5 h-5 text-amber-400" />
                <span>{editingTableId ? 'Editar Mesa' : 'Nueva Mesa del Local'}</span>
              </h3>
              <button
                onClick={() => setShowTableModal(false)}
                className="w-8 h-8 rounded-full bg-slate-800 text-slate-400 hover:text-white flex items-center justify-center font-bold"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleSaveTable} className="space-y-3.5">
              <div>
                <label className="block text-xs font-bold text-slate-300 mb-1">Nombre o Número de Mesa</label>
                <input
                  type="text"
                  required
                  placeholder="Ej: Mesa 7, Terraza 3, Barra 2"
                  value={tableNumberName}
                  onChange={e => setTableNumberName(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-700 text-white rounded-xl p-2.5 text-xs font-bold focus:outline-none focus:border-amber-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-300 mb-1">Zona del Local</label>
                  <select
                    value={tableZone}
                    onChange={e => setTableZone(e.target.value as any)}
                    className="w-full bg-slate-950 border border-slate-700 text-white rounded-xl p-2.5 text-xs font-semibold focus:outline-none"
                  >
                    <option value="salon">🍽️ Salón Principal</option>
                    <option value="terraza">🌿 Terraza</option>
                    <option value="barra">☕ Barra</option>
                    <option value="llevar">🛍️ Para Llevar</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-300 mb-1">Capacidad (Sillas)</label>
                  <input
                    type="number"
                    min={1}
                    max={30}
                    required
                    value={tableCapacity}
                    onChange={e => setTableCapacity(parseInt(e.target.value, 10) || 1)}
                    className="w-full bg-slate-950 border border-slate-700 text-white rounded-xl p-2.5 text-xs font-bold focus:outline-none"
                  />
                </div>
              </div>

              <div className="flex gap-2 pt-3">
                <button
                  type="button"
                  onClick={() => setShowTableModal(false)}
                  className="flex-1 py-3 bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold rounded-xl text-xs"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="flex-1 py-3 bg-amber-500 hover:bg-amber-400 text-slate-950 font-black rounded-xl text-xs shadow-lg shadow-amber-500/20 active:scale-95"
                >
                  {editingTableId ? 'ACTUALIZAR MESA' : 'CREAR MESA'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <CorrelativeResyncModal
        isOpen={showPostRestoreResyncModal}
        onClose={() => setShowPostRestoreResyncModal(false)}
        onResynced={() => {
          setSecMessage('Cuarentena fiscal levantada y correlativos resincronizados correctamente.');
          void loadSecurityData(auditFilter);
        }}
        canEditFiscal={isMasterTech}
      />
    </div>
  );
};
