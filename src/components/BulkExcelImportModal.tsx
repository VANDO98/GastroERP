import React, { useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Upload,
  X
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import {
  buildIngredientsTemplateWorkbook,
  buildRecipesTemplateWorkbook,
  parseIngredientsBulkWorkbook,
  parseRecipesBulkWorkbook,
  type BulkConflictMode,
  type BulkPreviewRow,
  type BulkValidationError,
  type IngredientsBulkParseResult,
  type RecipesBulkParseResult,
  type TemplateDownloadMode
} from '../lib/bulkCatalogMapper';
import {
  downloadStyledTemplateXlsx,
  parseXlsxWorkbook,
  type ParsedWorkbook
} from '../lib/xlsxBulkEngine';

interface BulkExcelImportModalProps {
  domain: 'ingredients' | 'recipes';
  onClose: () => void;
}

export const BulkExcelImportModal: React.FC<BulkExcelImportModalProps> = ({ domain, onClose }) => {
  const {
    ingredients,
    ingredientCategories,
    suppliers,
    menuConfig,
    toppingsMaster,
    bulkImportIngredients,
    bulkImportRecipes,
    themeMode
  } = useApp();

  const isLight = themeMode !== 'dark';
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [conflictMode, setConflictMode] = useState<BulkConflictMode>('upsert');
  const [selectedFileName, setSelectedFileName] = useState<string>('');
  const [parsedWorkbook, setParsedWorkbook] = useState<ParsedWorkbook | null>(null);
  const [ingResult, setIngResult] = useState<IngredientsBulkParseResult | null>(null);
  const [recResult, setRecResult] = useState<RecipesBulkParseResult | null>(null);
  const [readError, setReadError] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [importSuccess, setImportSuccess] = useState<string | null>(null);

  const isIngredients = domain === 'ingredients';
  const title = isIngredients
    ? 'Carga Masiva por Excel — Insumos, Presentaciones & Categorías'
    : 'Carga Masiva por Excel — Recetas, BOM, Presentaciones & Modificadores';

  const evaluateWorkbook = (wb: ParsedWorkbook, mode: BulkConflictMode) => {
    setImportSuccess(null);
    if (isIngredients) {
      const res = parseIngredientsBulkWorkbook({
        workbook: wb,
        existingIngredients: ingredients,
        existingCategories: ingredientCategories,
        suppliers,
        conflictMode: mode
      });
      setIngResult(res);
      setRecResult(null);
    } else {
      const res = parseRecipesBulkWorkbook({
        workbook: wb,
        existingMenuConfig: menuConfig,
        existingIngredients: ingredients,
        existingCategories: ingredientCategories,
        toppingsMaster,
        conflictMode: mode
      });
      setRecResult(res);
      setIngResult(null);
    }
  };

  const handleDownloadTemplate = (mode: TemplateDownloadMode) => {
    if (isIngredients) {
      const sheets = buildIngredientsTemplateWorkbook({
        mode,
        ingredients,
        categories: ingredientCategories,
        suppliers
      });
      const fileName =
        mode === 'exportCurrent'
          ? 'Catalogo_Insumos_Actual_GastroERP.xlsx'
          : 'Plantilla_Insumos_GastroERP.xlsx';
      downloadStyledTemplateXlsx(fileName, sheets);
    } else {
      const sheets = buildRecipesTemplateWorkbook({
        mode,
        menuConfig,
        ingredients,
        categories: ingredientCategories,
        toppingsMaster
      });
      const fileName =
        mode === 'exportCurrent'
          ? 'Catalogo_Recetas_Actual_GastroERP.xlsx'
          : 'Plantilla_Recetas_GastroERP.xlsx';
      downloadStyledTemplateXlsx(fileName, sheets);
    }
  };

  const handleFile = async (file: File | undefined | null) => {
    if (!file) return;
    setReadError(null);
    setImportSuccess(null);
    if (!file.name.toLowerCase().endsWith('.xlsx')) {
      setReadError('Selecciona un archivo válido con extensión .xlsx (Excel moderno).');
      return;
    }
    try {
      const buffer = await file.arrayBuffer();
      const wb = await parseXlsxWorkbook(buffer);
      setSelectedFileName(file.name);
      setParsedWorkbook(wb);
      evaluateWorkbook(wb, conflictMode);
    } catch (err: any) {
      setParsedWorkbook(null);
      setIngResult(null);
      setRecResult(null);
      setReadError(err?.message || 'No se pudo leer el archivo .xlsx.');
    }
  };

  const handleConflictChange = (nextMode: BulkConflictMode) => {
    setConflictMode(nextMode);
    if (parsedWorkbook) {
      evaluateWorkbook(parsedWorkbook, nextMode);
    }
  };

  const activeErrors: BulkValidationError[] = isIngredients
    ? ingResult?.errors || []
    : recResult?.errors || [];
  const activePreview: BulkPreviewRow[] = isIngredients
    ? ingResult?.previewRows || []
    : recResult?.previewRows || [];

  const createdCount = isIngredients ? ingResult?.createdCount || 0 : recResult?.createdCount || 0;
  const updatedCount = isIngredients ? ingResult?.updatedCount || 0 : recResult?.updatedCount || 0;
  const skippedCount = isIngredients ? ingResult?.skippedCount || 0 : recResult?.skippedCount || 0;
  const ignoredSamples = isIngredients ? ingResult?.ignoredSamples || 0 : recResult?.ignoredSamples || 0;
  const extraCreated = isIngredients
    ? ingResult?.categoriesCreatedCount || 0
    : (recResult?.newLinesCount || 0) + (recResult?.newCategoriesCount || 0);

  const hasResult = Boolean(ingResult || recResult);
  const canConfirm = hasResult && activeErrors.length === 0 && (createdCount > 0 || updatedCount > 0) && !isImporting;

  const handleConfirmImport = async () => {
    if (!canConfirm) return;
    setIsImporting(true);
    setReadError(null);
    try {
      if (isIngredients && ingResult) {
        await bulkImportIngredients({
          nextIngredients: ingResult.nextIngredients,
          categoriesToUpsert: ingResult.categoriesToUpsert
        });
        setImportSuccess(
          `Importación exitosa: ${ingResult.createdCount} insumo(s) nuevo(s), ${ingResult.updatedCount} actualizado(s)` +
            (ingResult.categoriesCreatedCount > 0 ? ` y ${ingResult.categoriesCreatedCount} categoría(s) creada(s).` : '.')
        );
      } else if (!isIngredients && recResult) {
        await bulkImportRecipes({
          nextMenuConfig: recResult.nextMenuConfig,
          nextIngredients: recResult.nextIngredients
        });
        setImportSuccess(
          `Importación exitosa: ${recResult.createdCount} receta(s) nueva(s) y ${recResult.updatedCount} actualizada(s) en carta y subrecetas.`
        );
      }
    } catch (err: any) {
      setReadError(err?.message || 'Ocurrió un error al guardar los registros en SQLite.');
    } finally {
      setIsImporting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
      <div
        className={`w-full max-w-4xl rounded-3xl border shadow-2xl overflow-hidden flex flex-col max-h-[92vh] ${
          isLight ? 'bg-white border-slate-200 text-slate-900' : 'bg-slate-900 border-slate-700 text-slate-100'
        }`}
      >
        {/* Header */}
        <div
          className={`px-6 py-4 border-b flex items-center justify-between gap-3 ${
            isLight ? 'bg-slate-50 border-slate-200' : 'bg-slate-950/60 border-slate-800'
          }`}
        >
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-emerald-500/15 text-emerald-600 flex items-center justify-center">
              <FileSpreadsheet className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-black text-base">{title}</h3>
              <p className={`text-xs ${isLight ? 'text-slate-600' : 'text-slate-400'}`}>
                Descarga la plantilla oficial multi-hoja, complétala en Excel y súbela para validar antes de guardar.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className={`p-2 rounded-xl transition-colors cursor-pointer ${
              isLight ? 'hover:bg-slate-200 text-slate-600' : 'hover:bg-slate-800 text-slate-400'
            }`}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 space-y-5 overflow-y-auto flex-1">
          {/* Leyenda Visual de Obligatoriedad */}
          <div
            className={`p-3.5 rounded-2xl border flex flex-wrap items-center justify-between gap-2 text-xs ${
              isLight ? 'bg-amber-50 border-amber-200 text-amber-950' : 'bg-amber-950/30 border-amber-500/30 text-amber-100'
            }`}
          >
            <div className="flex flex-wrap items-center gap-3 font-bold">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-red-100 text-red-700 border border-red-300 font-black">
                Encabezado ROJO con * = OBLIGATORIO
              </span>
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-200 text-slate-700 border border-slate-300 font-bold">
                Encabezado GRIS = OPCIONAL
              </span>
            </div>
            <span className="text-[11px] font-semibold">
              Las filas guía <code className="font-mono font-bold">EJEMPLO-...</code> se omiten automáticamente al subir.
            </span>
          </div>

          {/* Paso 1: Descargar Plantilla */}
          <div
            className={`p-4 rounded-2xl border space-y-3 ${
              isLight ? 'bg-slate-50 border-slate-200' : 'bg-slate-950/50 border-slate-800'
            }`}
          >
            <div className="text-xs font-black uppercase tracking-wider text-slate-500">
              1. Descargar Plantilla Excel (.xlsx)
            </div>
            <div className="flex flex-wrap gap-2.5">
              <button
                type="button"
                onClick={() => handleDownloadTemplate('emptyWithSamples')}
                className="flex items-center gap-2 px-4 py-2.5 rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white font-black text-xs shadow-lg shadow-emerald-600/20 cursor-pointer"
              >
                <Download className="w-4 h-4" />
                <span>Descargar Plantilla Completa (con ejemplos)</span>
              </button>
              <button
                type="button"
                onClick={() => handleDownloadTemplate('exportCurrent')}
                className={`flex items-center gap-2 px-4 py-2.5 rounded-2xl border font-bold text-xs cursor-pointer ${
                  isLight
                    ? 'bg-white border-slate-300 text-slate-800 hover:bg-slate-100'
                    : 'bg-slate-900 border-slate-700 text-slate-200 hover:bg-slate-800'
                }`}
              >
                <Download className="w-4 h-4 text-cyan-500" />
                <span>Exportar Catálogo Actual en Formato Plantilla</span>
              </button>
            </div>
            <p className={`text-[11px] ${isLight ? 'text-slate-600' : 'text-slate-400'}`}>
              {isIngredients
                ? 'Incluye hojas: Instrucciones/Catálogos, 1_Insumos (17 campos completos), 2_Presentaciones_Insumos y 3_Categorias_Opcional.'
                : 'Incluye catálogo en vivo de tus insumos/toppings y 5 hojas: Ficha, Insumos BOM, Presentaciones de Servido, Ranuras Variables POS y Modificadores.'}
            </p>
          </div>

          {/* Paso 2: Subir Excel + Política de duplicados */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div
              onDragOver={e => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={e => {
                e.preventDefault();
                setIsDragging(false);
                void handleFile(e.dataTransfer.files?.[0]);
              }}
              onClick={() => fileInputRef.current?.click()}
              className={`lg:col-span-2 p-5 rounded-2xl border-2 border-dashed cursor-pointer transition-all flex flex-col items-center justify-center text-center gap-2 ${
                isDragging
                  ? 'border-emerald-500 bg-emerald-500/10'
                  : isLight
                  ? 'border-slate-300 bg-slate-50 hover:border-cyan-500 hover:bg-cyan-50/40'
                  : 'border-slate-700 bg-slate-950/40 hover:border-cyan-500'
              }`}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept=".xlsx"
                className="hidden"
                onChange={e => {
                  void handleFile(e.target.files?.[0]);
                  e.target.value = '';
                }}
              />
              <Upload className="w-7 h-7 text-cyan-500" />
              <div className="text-xs font-black">
                {selectedFileName
                  ? `Archivo cargado: ${selectedFileName}`
                  : '2. Arrastra tu archivo .xlsx aquí o haz clic para seleccionarlo'}
              </div>
              <div className="text-[11px] text-slate-500">
                Soporta Excel (.xlsx) guardado desde Microsoft Excel, LibreOffice o Google Sheets.
              </div>
            </div>

            <div
              className={`p-4 rounded-2xl border space-y-2.5 ${
                isLight ? 'bg-slate-50 border-slate-200' : 'bg-slate-950/50 border-slate-800'
              }`}
            >
              <div className="text-[11px] font-black uppercase tracking-wider text-slate-500">
                Si el Código / SKU ya existe
              </div>
              <label className="flex items-start gap-2 text-xs cursor-pointer">
                <input
                  type="radio"
                  name="conflictMode"
                  checked={conflictMode === 'upsert'}
                  onChange={() => handleConflictChange('upsert')}
                  className="mt-0.5"
                />
                <span>
                  <strong className="block">Actualizar existentes y crear nuevos</strong>
                  <span className="text-[11px] text-slate-500">Reemplaza datos con el Excel por Código/SKU.</span>
                </span>
              </label>
              <label className="flex items-start gap-2 text-xs cursor-pointer">
                <input
                  type="radio"
                  name="conflictMode"
                  checked={conflictMode === 'skip_existing'}
                  onChange={() => handleConflictChange('skip_existing')}
                  className="mt-0.5"
                />
                <span>
                  <strong className="block">Solo crear nuevos (omitir repetidos)</strong>
                  <span className="text-[11px] text-slate-500">Deja intactos los registros actuales.</span>
                </span>
              </label>
            </div>
          </div>

          {/* Alertas de lectura / éxito */}
          {readError && (
            <div className="p-3.5 rounded-2xl border bg-rose-50 border-rose-200 text-rose-800 text-xs font-bold flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 text-rose-600" />
              <span>{readError}</span>
            </div>
          )}

          {importSuccess && (
            <div className="p-3.5 rounded-2xl border bg-emerald-50 border-emerald-200 text-emerald-900 text-xs font-bold flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
              <span>{importSuccess}</span>
            </div>
          )}

          {/* Paso 3: Diagnóstico y Vista Previa */}
          {hasResult && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                <div className={`p-3 rounded-2xl border ${isLight ? 'bg-emerald-50 border-emerald-200' : 'bg-emerald-950/30 border-emerald-800'}`}>
                  <div className="text-[10px] font-bold uppercase text-emerald-700">Nuevos</div>
                  <div className="text-xl font-black font-mono text-emerald-600">{createdCount}</div>
                </div>
                <div className={`p-3 rounded-2xl border ${isLight ? 'bg-cyan-50 border-cyan-200' : 'bg-cyan-950/30 border-cyan-800'}`}>
                  <div className="text-[10px] font-bold uppercase text-cyan-700">A actualizar</div>
                  <div className="text-xl font-black font-mono text-cyan-600">{updatedCount}</div>
                </div>
                <div className={`p-3 rounded-2xl border ${isLight ? 'bg-amber-50 border-amber-200' : 'bg-amber-950/30 border-amber-800'}`}>
                  <div className="text-[10px] font-bold uppercase text-amber-700">
                    {isIngredients ? 'Cat. nuevas' : 'Líneas/Cat. nuevas'}
                  </div>
                  <div className="text-xl font-black font-mono text-amber-600">{extraCreated}</div>
                </div>
                <div className={`p-3 rounded-2xl border ${isLight ? 'bg-slate-100 border-slate-200' : 'bg-slate-800 border-slate-700'}`}>
                  <div className="text-[10px] font-bold uppercase text-slate-500">Omitidos / Ejemplos</div>
                  <div className="text-xl font-black font-mono">{skippedCount + ignoredSamples}</div>
                </div>
                <div
                  className={`p-3 rounded-2xl border ${
                    activeErrors.length > 0
                      ? 'bg-rose-50 border-rose-300 text-rose-800'
                      : isLight
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                      : 'bg-emerald-950/30 border-emerald-800'
                  }`}
                >
                  <div className="text-[10px] font-bold uppercase">Errores</div>
                  <div className="text-xl font-black font-mono">{activeErrors.length}</div>
                </div>
              </div>

              {activeErrors.length > 0 && (
                <div className="p-4 rounded-2xl border border-rose-300 bg-rose-50 text-rose-900 space-y-2">
                  <div className="text-xs font-black flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 text-rose-600" />
                    <span>Corrige estos {activeErrors.length} error(es) en el Excel antes de importar:</span>
                  </div>
                  <div className="max-h-40 overflow-y-auto space-y-1 text-xs">
                    {activeErrors.map((err, idx) => (
                      <div key={idx} className="font-mono bg-white/80 px-2.5 py-1.5 rounded-lg border border-rose-200">
                        <strong>[{err.sheet} • Fila {err.row}]</strong> {err.message}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {activePreview.length > 0 && (
                <div className={`rounded-2xl border overflow-hidden ${isLight ? 'border-slate-200' : 'border-slate-800'}`}>
                  <div className="max-h-56 overflow-y-auto">
                    <table className="w-full text-xs text-left">
                      <thead className={isLight ? 'bg-slate-100 text-slate-700' : 'bg-slate-950 text-slate-300'}>
                        <tr>
                          <th className="px-3 py-2 font-black">Código / SKU</th>
                          <th className="px-3 py-2 font-black">Nombre</th>
                          <th className="px-3 py-2 font-black">Resumen</th>
                          <th className="px-3 py-2 font-black text-right">Acción</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                        {activePreview.slice(0, 120).map((row, idx) => (
                          <tr key={`${row.code}-${idx}`}>
                            <td className="px-3 py-2 font-mono font-bold">{row.code}</td>
                            <td className="px-3 py-2 font-semibold">{row.name}</td>
                            <td className="px-3 py-2 text-slate-500">{row.detail}</td>
                            <td className="px-3 py-2 text-right">
                              <span
                                className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase ${
                                  row.status === 'nuevo'
                                    ? 'bg-emerald-500/15 text-emerald-600'
                                    : row.status === 'actualizar'
                                    ? 'bg-cyan-500/15 text-cyan-600'
                                    : 'bg-slate-500/15 text-slate-500'
                                }`}
                              >
                                {row.status}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div
          className={`px-6 py-4 border-t flex items-center justify-end gap-3 ${
            isLight ? 'bg-slate-50 border-slate-200' : 'bg-slate-950/60 border-slate-800'
          }`}
        >
          <button
            type="button"
            onClick={onClose}
            className={`px-4 py-2.5 rounded-2xl text-xs font-bold border cursor-pointer ${
              isLight
                ? 'bg-white border-slate-300 text-slate-700 hover:bg-slate-100'
                : 'bg-slate-900 border-slate-700 text-slate-300 hover:bg-slate-800'
            }`}
          >
            {importSuccess ? 'Listo / Cerrar' : 'Cancelar'}
          </button>
          <button
            type="button"
            disabled={!canConfirm}
            onClick={handleConfirmImport}
            className={`px-5 py-2.5 rounded-2xl text-xs font-black transition-all ${
              canConfirm
                ? 'bg-emerald-600 hover:bg-emerald-500 text-white shadow-lg shadow-emerald-600/25 cursor-pointer'
                : 'bg-slate-300 text-slate-500 cursor-not-allowed opacity-70'
            }`}
          >
            {isImporting
              ? 'Guardando en SQLite cifrado...'
              : `Confirmar Carga (${createdCount + updatedCount} registro(s))`}
          </button>
        </div>
      </div>
    </div>
  );
};
