import type {
  BomItem,
  Category,
  FlavorSlotConfig,
  Ingredient,
  IngredientCategory,
  IngredientPresentation,
  InventoryBatch,
  ItemType,
  MeasurementUnit,
  MenuConfig,
  MenuLine,
  Product,
  QuickModifier,
  ServingDisposableItem,
  ServingOptionConfig,
  ServingVisualKind,
  Supplier,
  ToppingMaster
} from '../types';
import { deductFifoFromIngredient } from './fifoEngine';
import {
  calculateBomItemsCost,
  calculateFlavorSlotsTotalCost,
  unitToRestauranLabel
} from './ingredientHelpers';
import {
  extractSheetRecords,
  findWorkbookSheet,
  normalizeHeaderToken,
  type ParsedWorkbook,
  type StyledTemplateColumn,
  type StyledTemplateRow,
  type StyledTemplateSheet
} from './xlsxBulkEngine';

export type BulkConflictMode = 'upsert' | 'skip_existing';
export type TemplateDownloadMode = 'emptyWithSamples' | 'exportCurrent';

export interface BulkValidationError {
  sheet: string;
  row: number;
  message: string;
}

export interface BulkPreviewRow {
  code: string;
  name: string;
  detail: string;
  status: 'nuevo' | 'actualizar' | 'omitido';
}

export interface IngredientsBulkParseResult {
  nextIngredients: Ingredient[];
  categoriesToUpsert: IngredientCategory[];
  createdCount: number;
  updatedCount: number;
  skippedCount: number;
  ignoredSamples: number;
  categoriesCreatedCount: number;
  previewRows: BulkPreviewRow[];
  errors: BulkValidationError[];
}

export interface RecipesBulkParseResult {
  nextMenuConfig: MenuConfig;
  nextIngredients: Ingredient[];
  createdCount: number;
  updatedCount: number;
  skippedCount: number;
  ignoredSamples: number;
  newLinesCount: number;
  newCategoriesCount: number;
  previewRows: BulkPreviewRow[];
  errors: BulkValidationError[];
}

// ============================================================================
// DEFINICIÓN DE COLUMNAS (OBLIGATORIAS CON * ROJO VS. OPCIONALES)
// ============================================================================

export const INGREDIENT_SHEET_COLUMNS: StyledTemplateColumn[] = [
  { key: 'code', header: 'Código / SKU', required: true, width: 18, aliases: ['codigo', 'sku', 'codigo sku'] },
  { key: 'name', header: 'Nombre del Insumo', required: true, width: 30, aliases: ['nombre', 'nombre insumo'] },
  {
    key: 'itemType',
    header: 'Tipo de Artículo',
    required: true,
    width: 19,
    aliases: ['tipo', 'tipo articulo', 'itemtype']
  },
  { key: 'unit', header: 'Unidad Control', required: true, width: 16, aliases: ['unidad', 'u medida', 'u control'] },
  { key: 'stock', header: 'Stock Inicial', required: true, width: 15, format: 'number', aliases: ['stock'] },
  { key: 'minStock', header: 'Stock Mínimo', required: true, width: 15, format: 'number', aliases: ['stock min'] },
  {
    key: 'costPerUnit',
    header: 'Costo Unitario (S/)',
    required: true,
    width: 20,
    format: 'currency',
    aliases: ['costo unitario', 'costo', 'costo promedio']
  },
  {
    key: 'isTaxAffected',
    header: 'Afecto a IGV 18%',
    required: true,
    width: 18,
    aliases: ['afecto igv', 'igv', 'afecto a igv']
  },
  { key: 'category', header: 'Categoría', required: false, width: 20 },
  { key: 'internalCode', header: 'Código Interno', required: false, width: 17 },
  { key: 'icon', header: 'Icono / Emoji', required: false, width: 15 },
  { key: 'maxStock', header: 'Stock Máximo Saludable', required: false, width: 22, format: 'number' },
  {
    key: 'leadTimeDays',
    header: 'Tiempo Reposición / Lead Time (días)',
    required: false,
    width: 28,
    format: 'number',
    aliases: ['lead time', 'tiempo reposicion']
  },
  {
    key: 'shelfLifeDays',
    header: 'Vida Útil Promedio (días)',
    required: false,
    width: 24,
    format: 'number',
    aliases: ['vida util']
  },
  { key: 'purchaseWastePercent', header: '% Merma de Compra', required: false, width: 19, format: 'number' },
  {
    key: 'defaultSupplier',
    header: 'Proveedor Habitual (RUC o Nombre)',
    required: false,
    width: 28,
    aliases: ['proveedor', 'proveedor habitual']
  },
  { key: 'abcClass', header: 'Clase ABC', required: false, width: 13 }
];

export const PRESENTATION_SHEET_COLUMNS: StyledTemplateColumn[] = [
  { key: 'ingredientCode', header: 'Código Insumo', required: true, width: 18, aliases: ['codigo', 'sku'] },
  { key: 'name', header: 'Nombre Presentación', required: true, width: 24, aliases: ['presentacion'] },
  { key: 'quantity', header: 'Cantidad Equivalente', required: true, width: 20, format: 'number', aliases: ['cantidad'] },
  { key: 'unit', header: 'Unidad Medida', required: true, width: 16, aliases: ['u medida', 'unidad'] },
  { key: 'cost', header: 'Costo Presentación (S/)', required: true, width: 22, format: 'currency', aliases: ['costo'] },
  { key: 'minCost', header: 'Costo Mínimo (S/)', required: false, width: 18, format: 'currency' },
  { key: 'maxCost', header: 'Costo Máximo (S/)', required: false, width: 18, format: 'currency' },
  { key: 'isControlUnit', header: 'Es Unidad Control (SI/NO)', required: false, width: 23, aliases: ['u control'] },
  { key: 'isForSale', header: 'Se Vende Directo (SI/NO)', required: false, width: 23, aliases: ['se vende'] },
  { key: 'salePrice', header: 'Precio Venta (S/)', required: false, width: 18, format: 'currency', aliases: ['p venta'] },
  { key: 'isStandard', header: 'Es Estándar Compra (SI/NO)', required: false, width: 25, aliases: ['es estandar'] },
  { key: 'isActive', header: 'Activa (SI/NO)', required: false, width: 15, aliases: ['activa'] }
];

export const CATEGORY_SHEET_COLUMNS: StyledTemplateColumn[] = [
  { key: 'name', header: 'Nombre Categoría', required: true, width: 24, aliases: ['categoria', 'nombre'] },
  { key: 'defaultUnit', header: 'Unidad por Defecto', required: true, width: 19, aliases: ['unidad'] },
  { key: 'icon', header: 'Icono / Emoji', required: false, width: 15 },
  { key: 'defaultQty', header: 'Porción por Defecto', required: false, width: 19, format: 'number' },
  { key: 'isSlotCategory', header: 'Es Ranura Variable POS (SI/NO)', required: false, width: 28 },
  { key: 'defaultLeadTimeDays', header: 'Lead Time Categoría (días)', required: false, width: 24, format: 'number' },
  { key: 'defaultShelfLifeDays', header: 'Vida Útil Categoría (días)', required: false, width: 24, format: 'number' }
];

export const RECIPE_MASTER_COLUMNS: StyledTemplateColumn[] = [
  { key: 'sku', header: 'SKU Receta', required: true, width: 16, aliases: ['sku', 'codigo'] },
  { key: 'name', header: 'Nombre de la Receta', required: true, width: 30, aliases: ['nombre'] },
  { key: 'recipeType', header: 'Tipo de Receta', required: true, width: 18, aliases: ['tipo'] },
  { key: 'lineName', header: 'Línea de Carta', required: true, width: 22, aliases: ['linea'] },
  { key: 'categoryName', header: 'Categoría de Carta', required: true, width: 24, aliases: ['categoria'] },
  { key: 'price', header: 'Precio Venta Base (S/)', required: true, width: 22, format: 'currency', aliases: ['precio'] },
  { key: 'shortName', header: 'Nombre Corto POS/KDS', required: false, width: 22 },
  { key: 'yieldUnit', header: 'Unidad Rendimiento (kg/L/und)', required: false, width: 25, aliases: ['unidad rendimiento'] },
  { key: 'isActive', header: 'Activa en POS (SI/NO)', required: false, width: 20, aliases: ['activa'] },
  {
    key: 'taxAffectation',
    header: 'Afectación Tributaria (GRAVADO/EXONERADO/INAFECTO)',
    required: false,
    width: 38,
    aliases: ['afectacion tributaria', 'afectacion', 'igv', 'tributo']
  },
  { key: 'description', header: 'Descripción Comercial', required: false, width: 34 },
  { key: 'prepNote', header: 'Nota Preparación KDS', required: false, width: 30 }
];

export const RECIPE_BOM_COLUMNS: StyledTemplateColumn[] = [
  { key: 'recipeSku', header: 'SKU Receta', required: true, width: 16 },
  {
    key: 'ingredientRef',
    header: 'Código o Nombre Insumo',
    required: true,
    width: 32,
    aliases: ['insumo', 'codigo insumo']
  },
  {
    key: 'quantity',
    header: 'Cantidad por Porción Base',
    required: true,
    width: 24,
    format: 'number',
    aliases: ['cantidad']
  },
  { key: 'unit', header: 'Unidad (kg/L/und)', required: false, width: 18, aliases: ['unidad'] },
  { key: 'isDisposable', header: 'Es Descartable Base (SI/NO)', required: false, width: 25, aliases: ['es descartable'] }
];

export const RECIPE_SERVING_COLUMNS: StyledTemplateColumn[] = [
  { key: 'recipeSku', header: 'SKU Receta', required: true, width: 16 },
  { key: 'name', header: 'Nombre Presentación', required: true, width: 26, aliases: ['presentacion'] },
  { key: 'priceDelta', header: 'Recargo Precio (+S/)', required: true, width: 20, format: 'currency', aliases: ['recargo'] },
  {
    key: 'bomMultiplier',
    header: 'Multiplicador Insumos BOM',
    required: true,
    width: 24,
    format: 'number',
    aliases: ['multiplicador bom']
  },
  {
    key: 'visualKind',
    header: 'Dibujo Visual POS (auto/vaso/jarra/plato/llevar)',
    required: false,
    width: 34,
    aliases: ['dibujo visual pos']
  },
  {
    key: 'disposablesSpec',
    header: 'Descartables Asociados (CODIGO:CANT)',
    required: false,
    width: 34,
    aliases: ['descartables asociados']
  }
];

export const RECIPE_SLOT_COLUMNS: StyledTemplateColumn[] = [
  { key: 'recipeSku', header: 'SKU Receta', required: true, width: 16 },
  { key: 'label', header: 'Etiqueta Ranura', required: true, width: 24 },
  { key: 'category', header: 'Categoría Variable', required: true, width: 22 },
  { key: 'quantity', header: 'Cantidad Descontada', required: true, width: 20, format: 'number' },
  { key: 'unit', header: 'Unidad', required: true, width: 14 },
  { key: 'required', header: 'Obligatorio (SI/NO)', required: false, width: 18 }
];

export const RECIPE_MODIFIER_COLUMNS: StyledTemplateColumn[] = [
  { key: 'recipeSku', header: 'SKU Receta', required: true, width: 16 },
  { key: 'label', header: 'Etiqueta en POS', required: true, width: 26 },
  { key: 'actionType', header: 'Tipo Acción', required: true, width: 16 },
  { key: 'priceDelta', header: 'Recargo Precio (+S/)', required: true, width: 20, format: 'currency' },
  { key: 'ref', header: 'Código/Nombre Insumo o Topping', required: false, width: 32 },
  { key: 'quantity', header: 'Cantidad Extra (si adiciona insumo)', required: false, width: 28, format: 'number' }
];

const LEGEND_BANNER =
  'LEYENDA: Columnas en ROJO con (*) son OBLIGATORIAS  |  Columnas en GRIS son OPCIONALES  |  Filas con código EJEMPLO-... se ignoran automáticamente al importar.';

// ============================================================================
// PARSERS DE VALORES INDIVIDUALES
// ============================================================================

function slugifyId(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function isSampleCode(raw: string): boolean {
  return raw.trim().toUpperCase().startsWith('EJEMPLO-');
}

function parseFlexibleNumber(raw: string): number | null {
  let clean = raw.trim();
  if (!clean) return null;
  clean = clean.replace(/S\//gi, '').replace(/%/g, '').replace(/\s+/g, '');

  const hasComma = clean.includes(',');
  const hasDot = clean.includes('.');
  if (hasComma && hasDot) {
    // Ej: "1,250.50" -> quitar separador de miles; si es "1.250,50" -> invertir
    if (clean.lastIndexOf(',') > clean.lastIndexOf('.')) {
      clean = clean.replace(/\./g, '').replace(',', '.');
    } else {
      clean = clean.replace(/,/g, '');
    }
  } else if (hasComma) {
    clean = clean.replace(',', '.');
  }

  const num = Number(clean);
  return Number.isFinite(num) ? num : null;
}

function parseFlexibleBool(raw: string, fallback?: boolean): boolean | null {
  const clean = normalizeHeaderToken(raw);
  if (!clean) return fallback !== undefined ? fallback : null;
  if (['si', 's', 'yes', 'y', 'true', '1', 'x', 'verdadero', 'activo', 'activa'].includes(clean)) {
    return true;
  }
  if (['no', 'n', 'false', '0', 'falso', 'inactivo', 'inactiva'].includes(clean)) {
    return false;
  }
  return null;
}

function parseMeasurementUnit(raw: string): { ok: true; unit: MeasurementUnit } | { ok: false; error: string } {
  const clean = normalizeHeaderToken(raw);
  if (['kg', 'kilo', 'kilos', 'kilogramo', 'kilogramos'].includes(clean)) {
    return { ok: true, unit: 'kg' };
  }
  if (['l', 'lt', 'litro', 'litros'].includes(clean)) {
    return { ok: true, unit: 'L' };
  }
  if (['und', 'un', 'u', 'unid', 'unidad', 'unidades', 'pz', 'pieza', 'piezas'].includes(clean)) {
    return { ok: true, unit: 'und' };
  }
  if (['g', 'gr', 'gramo', 'gramos', 'ml', 'cc', 'mililitro', 'mililitros'].includes(clean)) {
    return {
      ok: false,
      error: `Unidad "${raw}" no permitida: el ERP solo usa "kg", "L" o "und". Expresa gramos/ml en decimales (ej. 0.08 kg o 0.25 L).`
    };
  }
  return { ok: false, error: `Unidad "${raw}" inválida. Usa exactamente: kg, L o und.` };
}

function parseItemType(raw: string): ItemType | null {
  const clean = normalizeHeaderToken(raw);
  if (clean === 'insumo' || clean === 'materia prima') return 'insumo';
  if (clean === 'subreceta' || clean === 'sub receta' || clean === 'base') return 'subreceta';
  if (clean === 'descartable' || clean === 'empaque') return 'descartable';
  if (clean === 'consumible' || clean === 'limpieza') return 'consumible';
  return null;
}

// ============================================================================
// GENERACIÓN DE PLANTILLAS EXCEL (.XLSX) — INSUMOS
// ============================================================================

export function buildIngredientsTemplateWorkbook(params: {
  mode: TemplateDownloadMode;
  ingredients: Ingredient[];
  categories: IngredientCategory[];
  suppliers: Supplier[];
}): StyledTemplateSheet[] {
  const { mode, ingredients, categories, suppliers } = params;

  const instrRows: StyledTemplateRow[] = [
    { values: ['Regla Obligatorios', 'Todas las columnas con encabezado ROJO y asterisco (*) deben rellenarse obligatoriamente.'], isSample: false },
    { values: ['Regla Opcionales', 'Las columnas grises son opcionales; si se dejan vacías usan herencia por categoría o valores por defecto.'], isSample: false },
    { values: ['Filas EJEMPLO-*', 'Las filas cuyo código comienza con EJEMPLO- se ignoran automáticamente si las dejas en la hoja.'], isSample: false },
    { values: ['Tipo de Artículo válidos', 'insumo  |  subreceta  |  descartable  |  consumible'], isSample: false },
    { values: ['Unidad Control válidas', 'kg  |  L  |  und   (gramos y mililitros van en decimales de kg o L, ej. 0.05)'], isSample: false },
    { values: ['Afecto IGV / SI-NO', 'Escribe SI o NO. En Perú, frutas frescas inafectas suelen ir en NO; lácteos/abarrotes/descartables en SI.'], isSample: false },
    { values: ['Duplicados al importar', 'Al subir el Excel podrás elegir entre Actualizar existentes por Código/SKU o Solo crear nuevos.'], isSample: false },
    { values: ['--- CATÁLOGO ACTUAL ---', `Categorías registradas: ${categories.length} | Proveedores registrados: ${suppliers.length}`], isSample: false }
  ];

  categories.forEach(c => {
    instrRows.push({
      values: [
        `Categoría existente: ${c.label}`,
        `Slug="${c.name}" | Unidad="${c.defaultUnit}" | Ranura POS=${c.isSlotCategory ? 'SI' : 'NO'} | LeadTime=${c.defaultLeadTimeDays ?? '-'}d | VidaÚtil=${c.defaultShelfLifeDays ?? '-'}d`
      ],
      isSample: false
    });
  });

  suppliers.forEach(s => {
    instrRows.push({
      values: [`Proveedor existente: ${s.name}`, `RUC="${s.ruc}" | Rubro="${s.category}" | Tel="${s.phone}"`],
      isSample: false
    });
  });

  const sampleIngredientRows: StyledTemplateRow[] = [
    {
      isSample: true,
      values: [
        'EJEMPLO-FRU-01',
        'Papaya Selva Seleccionada (EJEMPLO)',
        'insumo',
        'kg',
        12.5,
        4,
        4.2,
        'NO',
        'Frutas Frescas',
        'INT-FRU-01',
        '🥭',
        20,
        2,
        5,
        15,
        suppliers[0]?.name || '',
        'A'
      ]
    },
    {
      isSample: true,
      values: [
        'EJEMPLO-DES-01',
        'Vaso Cristal 16oz + Tapa Domo (EJEMPLO)',
        'descartable',
        'und',
        200,
        50,
        0.35,
        'SI',
        '',
        '',
        '🥤',
        500,
        5,
        '',
        0,
        '',
        'B'
      ]
    }
  ];

  const ingredientRows: StyledTemplateRow[] =
    mode === 'exportCurrent' && ingredients.length > 0
      ? ingredients.map(ing => {
          const cat = categories.find(c => c.id === ing.category || c.name === ing.category);
          const sup = suppliers.find(s => s.id === ing.defaultSupplierId);
          return {
            isSample: false,
            values: [
              ing.code || ing.id,
              ing.name,
              ing.itemType,
              ing.unit,
              ing.stock,
              ing.minStock,
              ing.costPerUnit,
              ing.isTaxAffected ? 'SI' : 'NO',
              cat ? cat.label : ing.category || '',
              ing.internalCode || '',
              ing.icon || '',
              ing.maxStock ?? '',
              ing.leadTimeDays ?? '',
              ing.shelfLifeDays ?? '',
              ing.purchaseWastePercent ?? '',
              sup ? sup.name : '',
              ing.abcClass || ''
            ]
          };
        })
      : sampleIngredientRows;

  const samplePresentationRows: StyledTemplateRow[] = [
    {
      isSample: true,
      values: ['EJEMPLO-FRU-01', 'KILOS', 1, 'kg', 4.2, 3.8, 4.8, 'SI', 'NO', 0, 'NO', 'SI']
    },
    {
      isSample: true,
      values: ['EJEMPLO-FRU-01', 'JABA x 15 KG', 15, 'kg', 60.0, 55.0, 66.0, 'NO', 'NO', 0, 'SI', 'SI']
    }
  ];

  const presentationRows: StyledTemplateRow[] =
    mode === 'exportCurrent' && ingredients.some(i => i.presentations && i.presentations.length > 0)
      ? ingredients.flatMap(ing =>
          (ing.presentations || []).map(p => ({
            isSample: false,
            values: [
              ing.code || ing.id,
              p.name,
              p.quantity,
              p.unit,
              p.cost,
              p.minCost,
              p.maxCost,
              p.isControlUnit ? 'SI' : 'NO',
              p.isForSale ? 'SI' : 'NO',
              p.salePrice,
              p.isStandard ? 'SI' : 'NO',
              p.isActive ? 'SI' : 'NO'
            ]
          }))
        )
      : samplePresentationRows;

  const sampleCategoryRows: StyledTemplateRow[] = [
    {
      isSample: true,
      values: ['Frutas Frescas (EJEMPLO)', 'kg', '🍓', 0.15, 'SI', 2, 5]
    }
  ];

  const categoryRows: StyledTemplateRow[] =
    mode === 'exportCurrent' && categories.length > 0
      ? categories.map(c => ({
          isSample: false,
          values: [
            c.label || c.name,
            c.defaultUnit,
            c.icon || '🏷️',
            c.defaultQty,
            c.isSlotCategory ? 'SI' : 'NO',
            c.defaultLeadTimeDays ?? '',
            c.defaultShelfLifeDays ?? ''
          ]
        }))
      : sampleCategoryRows;

  return [
    {
      name: '0_Instrucciones_y_Leyenda',
      legendText: 'GUÍA DE LLENADO — PLANTILLA MASIVA DE INSUMOS GASTROERP',
      columns: [
        { key: 'tema', header: 'Campo / Regla', required: true, width: 32 },
        { key: 'detalle', header: 'Cómo llenarlo correctamente', required: false, width: 90 }
      ],
      rows: instrRows
    },
    {
      name: '1_Insumos',
      legendText: LEGEND_BANNER,
      columns: INGREDIENT_SHEET_COLUMNS,
      rows: ingredientRows
    },
    {
      name: '2_Presentaciones_Insumos',
      legendText: LEGEND_BANNER,
      columns: PRESENTATION_SHEET_COLUMNS,
      rows: presentationRows
    },
    {
      name: '3_Categorias_Opcional',
      legendText: LEGEND_BANNER,
      columns: CATEGORY_SHEET_COLUMNS,
      rows: categoryRows
    }
  ];
}

// ============================================================================
// IMPORTADOR DE INSUMOS DESDE EXCEL (.XLSX)
// ============================================================================

export function parseIngredientsBulkWorkbook(params: {
  workbook: ParsedWorkbook;
  existingIngredients: Ingredient[];
  existingCategories: IngredientCategory[];
  suppliers: Supplier[];
  conflictMode: BulkConflictMode;
}): IngredientsBulkParseResult {
  const { workbook, existingIngredients, existingCategories, suppliers, conflictMode } = params;
  const errors: BulkValidationError[] = [];
  let ignoredSamples = 0;

  // 1. Leer hoja opcional de categorías primero
  const categoriesMap = new Map<string, IngredientCategory>();
  const categoriesBySlug = new Map<string, IngredientCategory>();
  existingCategories.forEach(c => {
    categoriesMap.set(c.id, { ...c });
    categoriesBySlug.set(slugifyId(c.name || c.label), { ...c });
    categoriesBySlug.set(slugifyId(c.label || c.name), { ...c });
  });

  const categoriesToUpsertMap = new Map<string, IngredientCategory>();
  let categoriesCreatedCount = 0;

  const catSheet = findWorkbookSheet(workbook, ['3_Categorias_Opcional', 'Categorias', '3_Categorias']);
  if (catSheet) {
    const extractedCats = extractSheetRecords(catSheet, CATEGORY_SHEET_COLUMNS);
    if (extractedCats.headerRowNumber === null || extractedCats.missingRequiredHeaders.length > 0) {
      errors.push({
        sheet: catSheet.name,
        row: 1,
        message: `Faltan columnas obligatorias en ${catSheet.name}: ${extractedCats.missingRequiredHeaders.join(', ')}`
      });
    } else {
      extractedCats.records.forEach(rec => {
        const rawName = rec.values.name;
        if (!rawName || isSampleCode(rawName) || rawName.toUpperCase().includes('(EJEMPLO)')) {
          ignoredSamples++;
          return;
        }
        const slug = slugifyId(rawName);
        if (!slug) {
          errors.push({ sheet: catSheet.name, row: rec.rowNumber, message: 'Nombre de categoría inválido.' });
          return;
        }
        const unitRes = parseMeasurementUnit(rec.values.defaultUnit || 'und');
        if (!unitRes.ok) {
          errors.push({ sheet: catSheet.name, row: rec.rowNumber, message: unitRes.error });
          return;
        }
        const qty = rec.values.defaultQty ? parseFlexibleNumber(rec.values.defaultQty) : 1;
        if (qty === null || qty <= 0) {
          errors.push({ sheet: catSheet.name, row: rec.rowNumber, message: 'Porción por defecto debe ser mayor a 0.' });
          return;
        }
        const isSlot = parseFlexibleBool(rec.values.isSlotCategory, false);
        if (isSlot === null) {
          errors.push({ sheet: catSheet.name, row: rec.rowNumber, message: 'Es Ranura Variable POS debe ser SI o NO.' });
          return;
        }
        const lead = rec.values.defaultLeadTimeDays ? parseFlexibleNumber(rec.values.defaultLeadTimeDays) : null;
        if (rec.values.defaultLeadTimeDays && (lead === null || lead < 0)) {
          errors.push({ sheet: catSheet.name, row: rec.rowNumber, message: 'Lead Time de categoría inválido.' });
          return;
        }
        const shelf = rec.values.defaultShelfLifeDays ? parseFlexibleNumber(rec.values.defaultShelfLifeDays) : null;
        if (rec.values.defaultShelfLifeDays && (shelf === null || shelf < 0)) {
          errors.push({ sheet: catSheet.name, row: rec.rowNumber, message: 'Vida Útil de categoría inválida.' });
          return;
        }

        const existingCat = categoriesBySlug.get(slug);
        if (!existingCat) categoriesCreatedCount++;
        const catObj: IngredientCategory = {
          id: existingCat?.id || slug,
          name: existingCat?.name || slug,
          label: rawName.trim(),
          icon: rec.values.icon || existingCat?.icon || '🏷️',
          defaultUnit: unitRes.unit,
          defaultQty: qty,
          isSlotCategory: isSlot,
          defaultLeadTimeDays: lead,
          defaultShelfLifeDays: shelf
        };
        categoriesMap.set(catObj.id, catObj);
        categoriesBySlug.set(slug, catObj);
        categoriesToUpsertMap.set(catObj.id, catObj);
      });
    }
  }

  // 2. Leer hoja opcional de presentaciones (2_Presentaciones_Insumos)
  const presByCode = new Map<string, IngredientPresentation[]>();
  const presSheet = findWorkbookSheet(workbook, ['2_Presentaciones_Insumos', 'Presentaciones']);
  if (presSheet) {
    const extractedPres = extractSheetRecords(presSheet, PRESENTATION_SHEET_COLUMNS);
    if (extractedPres.headerRowNumber === null || extractedPres.missingRequiredHeaders.length > 0) {
      errors.push({
        sheet: presSheet.name,
        row: 1,
        message: `Faltan columnas obligatorias en ${presSheet.name}: ${extractedPres.missingRequiredHeaders.join(', ')}`
      });
    } else {
      extractedPres.records.forEach(rec => {
        const code = rec.values.ingredientCode.trim();
        if (!code || isSampleCode(code)) {
          if (isSampleCode(code)) ignoredSamples++;
          return;
        }
        const presName = rec.values.name.trim();
        if (!presName) {
          errors.push({ sheet: presSheet.name, row: rec.rowNumber, message: 'Falta Nombre Presentación *.' });
          return;
        }
        const qty = parseFlexibleNumber(rec.values.quantity);
        if (qty === null || qty <= 0) {
          errors.push({ sheet: presSheet.name, row: rec.rowNumber, message: 'Cantidad Equivalente * debe ser mayor a 0.' });
          return;
        }
        const unitRes = parseMeasurementUnit(rec.values.unit);
        if (!unitRes.ok) {
          errors.push({ sheet: presSheet.name, row: rec.rowNumber, message: unitRes.error });
          return;
        }
        const cost = parseFlexibleNumber(rec.values.cost);
        if (cost === null || cost < 0) {
          errors.push({ sheet: presSheet.name, row: rec.rowNumber, message: 'Costo Presentación * inválido o negativo.' });
          return;
        }
        const minCost = rec.values.minCost ? parseFlexibleNumber(rec.values.minCost) : 0;
        const maxCost = rec.values.maxCost ? parseFlexibleNumber(rec.values.maxCost) : 0;
        const salePrice = rec.values.salePrice ? parseFlexibleNumber(rec.values.salePrice) : 0;
        if (minCost === null || minCost < 0 || maxCost === null || maxCost < 0 || salePrice === null || salePrice < 0) {
          errors.push({ sheet: presSheet.name, row: rec.rowNumber, message: 'Costos o precio de venta inválidos en presentación.' });
          return;
        }

        const isControlUnit = parseFlexibleBool(rec.values.isControlUnit, false);
        const isForSale = parseFlexibleBool(rec.values.isForSale, false);
        const isStandard = parseFlexibleBool(rec.values.isStandard, false);
        const isActive = parseFlexibleBool(rec.values.isActive, true);
        if (isControlUnit === null || isForSale === null || isStandard === null || isActive === null) {
          errors.push({ sheet: presSheet.name, row: rec.rowNumber, message: 'Columnas SI/NO inválidas en presentación.' });
          return;
        }

        const key = code.toUpperCase();
        const list = presByCode.get(key) || [];
        list.push({
          id: `pres-${slugifyId(code)}-${list.length + 1}`,
          name: presName.toUpperCase(),
          quantity: qty,
          unit: unitRes.unit,
          cost,
          minCost,
          maxCost,
          isControlUnit,
          isForSale,
          salePrice,
          isStandard,
          isActive
        });
        presByCode.set(key, list);
      });
    }
  }

  // 3. Leer hoja principal obligatoria: 1_Insumos
  const ingSheet = findWorkbookSheet(workbook, ['1_Insumos', 'Insumos']) || workbook.sheets[1] || workbook.sheets[0];
  if (!ingSheet) {
    errors.push({ sheet: '1_Insumos', row: 1, message: 'No se encontró la hoja "1_Insumos" en el archivo.' });
    return {
      nextIngredients: existingIngredients,
      categoriesToUpsert: [],
      createdCount: 0,
      updatedCount: 0,
      skippedCount: 0,
      ignoredSamples,
      categoriesCreatedCount: 0,
      previewRows: [],
      errors
    };
  }

  const extractedIngs = extractSheetRecords(ingSheet, INGREDIENT_SHEET_COLUMNS);
  if (extractedIngs.headerRowNumber === null) {
    errors.push({
      sheet: ingSheet.name,
      row: 1,
      message: 'No se reconocieron los encabezados de la plantilla en la hoja "1_Insumos". Descarga y usa la plantilla oficial.'
    });
  } else if (extractedIngs.missingRequiredHeaders.length > 0) {
    errors.push({
      sheet: ingSheet.name,
      row: extractedIngs.headerRowNumber,
      message: `Faltan columnas obligatorias (*): ${extractedIngs.missingRequiredHeaders.join(', ')}`
    });
  }

  const nextMap = new Map<string, Ingredient>();
  const existingByCode = new Map<string, Ingredient>();
  const existingByName = new Map<string, Ingredient>();
  existingIngredients.forEach(ing => {
    const clone: Ingredient = { ...ing, batches: (ing.batches || []).map(b => ({ ...b })) };
    nextMap.set(clone.id, clone);
    if (clone.code) existingByCode.set(clone.code.trim().toUpperCase(), clone);
    existingByName.set(normalizeHeaderToken(clone.name), clone);
  });

  const seenFileCodes = new Set<string>();
  const previewRows: BulkPreviewRow[] = [];
  let createdCount = 0;
  let updatedCount = 0;
  let skippedCount = 0;
  const nowIso = new Date().toISOString();

  if (extractedIngs.headerRowNumber !== null && extractedIngs.missingRequiredHeaders.length === 0) {
    extractedIngs.records.forEach((rec, idx) => {
      const code = rec.values.code.trim();
      const name = rec.values.name.trim();
      if (isSampleCode(code) || (!code && !name)) {
        if (isSampleCode(code)) ignoredSamples++;
        return;
      }
      if (!code) {
        errors.push({ sheet: ingSheet.name, row: rec.rowNumber, message: 'Falta Código / SKU *.' });
        return;
      }
      if (!name) {
        errors.push({ sheet: ingSheet.name, row: rec.rowNumber, message: `Falta Nombre del Insumo * para ${code}.` });
        return;
      }
      const upperCode = code.toUpperCase();
      if (seenFileCodes.has(upperCode)) {
        errors.push({ sheet: ingSheet.name, row: rec.rowNumber, message: `Código duplicado en el Excel: "${code}".` });
        return;
      }
      seenFileCodes.add(upperCode);

      const itemType = parseItemType(rec.values.itemType);
      if (!itemType) {
        errors.push({
          sheet: ingSheet.name,
          row: rec.rowNumber,
          message: `Tipo de Artículo * inválido ("${rec.values.itemType}"). Usa: insumo, subreceta, descartable o consumible.`
        });
        return;
      }

      const unitRes = parseMeasurementUnit(rec.values.unit);
      if (!unitRes.ok) {
        errors.push({ sheet: ingSheet.name, row: rec.rowNumber, message: unitRes.error });
        return;
      }

      const stock = parseFlexibleNumber(rec.values.stock);
      if (stock === null || stock < 0) {
        errors.push({ sheet: ingSheet.name, row: rec.rowNumber, message: 'Stock Inicial * debe ser un número mayor o igual a 0.' });
        return;
      }

      const minStock = parseFlexibleNumber(rec.values.minStock);
      if (minStock === null || minStock < 0) {
        errors.push({ sheet: ingSheet.name, row: rec.rowNumber, message: 'Stock Mínimo * debe ser un número mayor o igual a 0.' });
        return;
      }

      const costPerUnit = parseFlexibleNumber(rec.values.costPerUnit);
      if (costPerUnit === null || costPerUnit < 0) {
        errors.push({ sheet: ingSheet.name, row: rec.rowNumber, message: 'Costo Unitario (S/) * debe ser un número mayor o igual a 0.' });
        return;
      }

      const isTaxAffected = parseFlexibleBool(rec.values.isTaxAffected);
      if (isTaxAffected === null) {
        errors.push({
          sheet: ingSheet.name,
          row: rec.rowNumber,
          message: 'Afecto a IGV 18% * es obligatorio: escribe SI o NO.'
        });
        return;
      }

      const maxStock = rec.values.maxStock ? parseFlexibleNumber(rec.values.maxStock) : null;
      if (rec.values.maxStock && (maxStock === null || maxStock < 0)) {
        errors.push({ sheet: ingSheet.name, row: rec.rowNumber, message: 'Stock Máximo Saludable inválido.' });
        return;
      }
      const leadTimeDays = rec.values.leadTimeDays ? parseFlexibleNumber(rec.values.leadTimeDays) : null;
      if (rec.values.leadTimeDays && (leadTimeDays === null || leadTimeDays < 0)) {
        errors.push({ sheet: ingSheet.name, row: rec.rowNumber, message: 'Lead Time (días) inválido.' });
        return;
      }
      const shelfLifeDays = rec.values.shelfLifeDays ? parseFlexibleNumber(rec.values.shelfLifeDays) : null;
      if (rec.values.shelfLifeDays && (shelfLifeDays === null || shelfLifeDays < 0)) {
        errors.push({ sheet: ingSheet.name, row: rec.rowNumber, message: 'Vida Útil (días) inválida.' });
        return;
      }
      const purchaseWastePercent = rec.values.purchaseWastePercent ? parseFlexibleNumber(rec.values.purchaseWastePercent) : undefined;
      if (rec.values.purchaseWastePercent && (purchaseWastePercent === undefined || purchaseWastePercent === null || purchaseWastePercent < 0 || purchaseWastePercent >= 100)) {
        errors.push({ sheet: ingSheet.name, row: rec.rowNumber, message: '% Merma de Compra debe estar entre 0 y 99.9.' });
        return;
      }

      let abcClass: 'A' | 'B' | 'C' | undefined;
      if (rec.values.abcClass) {
        const cleanAbc = rec.values.abcClass.trim().toUpperCase();
        if (cleanAbc === 'A' || cleanAbc === 'B' || cleanAbc === 'C') {
          abcClass = cleanAbc;
        } else {
          errors.push({ sheet: ingSheet.name, row: rec.rowNumber, message: `Clase ABC "${rec.values.abcClass}" inválida. Usa A, B o C.` });
          return;
        }
      }

      // Resolver categoría (si no existe y es insumo, se crea automáticamente)
      let resolvedCategoryId: string | undefined;
      if (rec.values.category) {
        const catSlug = slugifyId(rec.values.category);
        let foundCat = categoriesBySlug.get(catSlug) || categoriesMap.get(rec.values.category.trim());
        if (!foundCat && catSlug) {
          foundCat = {
            id: catSlug,
            name: catSlug,
            label: rec.values.category.trim(),
            icon: '🏷️',
            defaultUnit: unitRes.unit,
            defaultQty: 1,
            isSlotCategory: false,
            defaultLeadTimeDays: null,
            defaultShelfLifeDays: null
          };
          categoriesMap.set(foundCat.id, foundCat);
          categoriesBySlug.set(catSlug, foundCat);
          categoriesToUpsertMap.set(foundCat.id, foundCat);
          categoriesCreatedCount++;
        }
        resolvedCategoryId = foundCat?.id;
      }

      // Resolver proveedor por RUC o nombre
      let defaultSupplierId: string | undefined;
      if (rec.values.defaultSupplier) {
        const supQuery = normalizeHeaderToken(rec.values.defaultSupplier);
        const matchedSup = suppliers.find(
          s => (s.ruc || '').trim() === rec.values.defaultSupplier.trim() || normalizeHeaderToken(s.name) === supQuery
        );
        defaultSupplierId = matchedSup?.id;
      }

      const existing = existingByCode.get(upperCode) || existingByName.get(normalizeHeaderToken(name));
      if (existing && conflictMode === 'skip_existing') {
        skippedCount++;
        previewRows.push({
          code,
          name,
          detail: `${itemType} (${unitRes.unit}) • Ya existe`,
          status: 'omitido'
        });
        return;
      }

      const filePresentations = presByCode.get(upperCode);
      const defaultPres: IngredientPresentation[] =
        filePresentations && filePresentations.length > 0
          ? filePresentations
          : existing?.presentations && existing.presentations.length > 0
          ? existing.presentations
          : [
              {
                id: `pres-${slugifyId(code)}-ctrl`,
                name: unitToRestauranLabel(unitRes.unit),
                quantity: 1,
                unit: unitRes.unit,
                cost: costPerUnit,
                minCost: costPerUnit,
                maxCost: costPerUnit,
                isControlUnit: true,
                isForSale: false,
                salePrice: 0,
                isStandard: true,
                isActive: true
              }
            ];

      const ingId = existing?.id || `ing-${slugifyId(code)}-${idx + 1}`;
      let batches: InventoryBatch[] = [];
      if (existing) {
        const diff = Number((stock - existing.stock).toFixed(4));
        if (Math.abs(diff) < 0.0001) {
          batches = existing.batches || [];
        } else if (diff > 0) {
          batches = [
            ...(existing.batches || []),
            {
              id: `batch-${ingId}-bulk-${idx + 1}`,
              date: nowIso,
              initialQty: diff,
              remainingQty: diff,
              unitCost: costPerUnit
            }
          ];
        } else {
          batches = deductFifoFromIngredient(existing, Math.abs(diff)).updatedIngredient.batches;
        }
        updatedCount++;
      } else {
        if (stock > 0) {
          batches = [
            {
              id: `batch-${ingId}-init`,
              date: nowIso,
              initialQty: stock,
              remainingQty: stock,
              unitCost: costPerUnit
            }
          ];
        }
        createdCount++;
      }

      const nextIng: Ingredient = {
        id: ingId,
        code,
        internalCode: rec.values.internalCode || existing?.internalCode,
        name,
        itemType,
        category: itemType === 'insumo' ? resolvedCategoryId ?? existing?.category : resolvedCategoryId,
        icon: rec.values.icon || existing?.icon,
        unit: unitRes.unit,
        stock: Number(stock.toFixed(3)),
        minStock: Number(minStock.toFixed(3)),
        maxStock: maxStock !== null ? Number(maxStock.toFixed(3)) : existing?.maxStock ?? null,
        leadTimeDays: leadTimeDays !== null ? leadTimeDays : existing?.leadTimeDays ?? null,
        shelfLifeDays: shelfLifeDays !== null ? shelfLifeDays : existing?.shelfLifeDays ?? null,
        purchaseWastePercent:
          purchaseWastePercent !== null && purchaseWastePercent !== undefined
            ? purchaseWastePercent
            : existing?.purchaseWastePercent,
        defaultSupplierId: defaultSupplierId || existing?.defaultSupplierId,
        abcClass: abcClass || existing?.abcClass,
        presentations: defaultPres,
        costPerUnit: Number(costPerUnit.toFixed(4)),
        isTaxAffected,
        batches,
        lastUpdated: nowIso,
        isIntermediateRecipe: itemType === 'subreceta' || Boolean(existing?.isIntermediateRecipe),
        recipeId: existing?.recipeId
      };

      nextMap.set(nextIng.id, nextIng);
      previewRows.push({
        code,
        name,
        detail: `${itemType} • ${nextIng.stock} ${nextIng.unit} • S/ ${nextIng.costPerUnit.toFixed(2)}`,
        status: existing ? 'actualizar' : 'nuevo'
      });
    });

    // Validar que no haya presentaciones huérfanas apuntando a códigos inexistentes
    presByCode.forEach((_list, upperCode) => {
      const existsInNext = Array.from(nextMap.values()).some(i => i.code.trim().toUpperCase() === upperCode);
      if (!existsInNext) {
        errors.push({
          sheet: presSheet?.name || '2_Presentaciones_Insumos',
          row: 1,
          message: `Presentación referencia al código de insumo "${upperCode}", que no existe en 1_Insumos ni en el sistema.`
        });
      }
    });
  }

  return {
    nextIngredients: Array.from(nextMap.values()),
    categoriesToUpsert: Array.from(categoriesToUpsertMap.values()),
    createdCount,
    updatedCount,
    skippedCount,
    ignoredSamples,
    categoriesCreatedCount,
    previewRows,
    errors
  };
}

// ============================================================================
// GENERACIÓN DE PLANTILLAS EXCEL (.XLSX) — RECETAS
// ============================================================================

export function buildRecipesTemplateWorkbook(params: {
  mode: TemplateDownloadMode;
  menuConfig: MenuConfig;
  ingredients: Ingredient[];
  categories: IngredientCategory[];
  toppingsMaster: ToppingMaster[];
}): StyledTemplateSheet[] {
  const { mode, menuConfig, ingredients, categories, toppingsMaster } = params;

  const instrRows: StyledTemplateRow[] = [
    { values: ['REGLA', 'OBLIGATORIOS (Rojo *) vs OPCIONALES (Gris)', 'Columnas rojas con * son obligatorias. Las grises son opcionales. Filas EJEMPLO-* se ignoran.'], isSample: false },
    { values: ['REGLA', 'Tipo de Receta válidos', 'final (plato/bebida vendible)  |  subreceta (base intermedia, ej. pulpas o premezclas SUB-xxx)'], isSample: false },
    { values: ['REGLA', 'Descartables por Presentación', 'Usa formato CODIGO:CANTIDAD separados por coma. Ej: DES-VASO:1, DES-TAPA:1'], isSample: false },
    { values: ['REGLA', 'Tipo Acción Modificadores', 'nota (sin descuento)  |  excluir (anula insumo del BOM, ej. Sin Azúcar)  |  adicionar (topping con costo/stock)'], isSample: false },
    { values: ['REGLA', 'Dibujo Visual POS', 'auto (infiere por nombre)  |  vaso  |  jarra  |  plato  |  llevar'], isSample: false },
    { values: ['REGLA', 'Afectación Tributaria (Opcional)', 'GRAVADO o 10 (por defecto)  |  EXONERADO o 20  |  INAFECTO o 30'], isSample: false }
  ];

  categories
    .filter(c => c.isSlotCategory)
    .forEach(c => {
      instrRows.push({
        values: ['CATEGORÍA VARIABLE POS', c.label, `Slug="${c.name}" | Unidad sugerida="${c.defaultUnit}"`],
        isSample: false
      });
    });

  ingredients.forEach(ing => {
    instrRows.push({
      values: ['INSUMO / SUBRECETA', ing.code || ing.id, `${ing.name} | Tipo=${ing.itemType} | Unidad=${ing.unit} | Costo=S/ ${ing.costPerUnit.toFixed(2)}`],
      isSample: false
    });
  });

  toppingsMaster.forEach(tm => {
    instrRows.push({
      values: ['TOPPING MAESTRO', tm.name, `Acción=${tm.actionType || 'add'} | +S/ ${tm.defaultPriceDelta.toFixed(2)} | ${tm.portionQuantity} ${tm.portionUnit}`],
      isSample: false
    });
  });

  const existingProducts: Array<{ product: Product; lineName: string; categoryName: string }> = [];
  menuConfig.lines.forEach(line => {
    line.categories.forEach(cat => {
      cat.products.forEach(product => {
        existingProducts.push({ product, lineName: line.name, categoryName: cat.name });
      });
    });
  });

  const masterRows: StyledTemplateRow[] =
    mode === 'exportCurrent' && existingProducts.length > 0
      ? existingProducts.map(({ product, lineName, categoryName }) => ({
          isSample: false,
          values: [
            product.sku,
            product.name,
            product.recipeType === 'base' || product.recipeType === 'intermedia' ? 'subreceta' : 'final',
            lineName,
            categoryName,
            product.price,
            product.shortName || product.name,
            product.yieldUnit || '',
            product.isActive !== false ? 'SI' : 'NO',
            product.recipeType === 'base' || product.recipeType === 'intermedia'
              ? ''
              : product.taxAffectation === '20'
              ? 'EXONERADO'
              : product.taxAffectation === '30'
              ? 'INAFECTO'
              : 'GRAVADO',
            product.description || '',
            product.prepNote || ''
          ]
        }))
      : [
          {
            isSample: true,
            values: [
              'EJEMPLO-SUB-01',
              'Pulpa Base de Maracuyá (EJEMPLO)',
              'subreceta',
              'Línea Caliente',
              'Subrecetas Base & Pre-elaborados',
              0,
              'Pulpa Maracuyá',
              'L',
              'SI',
              '',
              'Base concentrada para 1 L',
              'Licuar y tamizar sin pepas'
            ]
          },
          {
            isSample: true,
            values: [
              'EJEMPLO-JUG-01',
              'Refresco de Maracuyá Helado (EJEMPLO)',
              'final',
              'Línea Fría',
              'Jugos y Refrescos',
              12.0,
              'Maracuyá',
              '',
              'SI',
              'GRAVADO',
              'Maracuyá natural refrescante',
              'Servir bien frío con hielo'
            ]
          }
        ];

  const bomRows: StyledTemplateRow[] =
    mode === 'exportCurrent' && existingProducts.length > 0
      ? existingProducts.flatMap(({ product }) =>
          (product.recipeBom || []).map(b => {
            const ing = ingredients.find(i => i.id === b.ingredientId);
            return {
              isSample: false,
              values: [
                product.sku,
                ing ? ing.code || ing.name : b.ingredientId,
                b.quantity,
                b.unit,
                b.isDisposable ? 'SI' : 'NO'
              ]
            };
          })
        )
      : [
          { isSample: true, values: ['EJEMPLO-SUB-01', 'EJEMPLO-FRU-01', 1.2, 'kg', 'NO'] },
          { isSample: true, values: ['EJEMPLO-JUG-01', 'EJEMPLO-SUB-01', 0.15, 'L', 'NO'] },
          { isSample: true, values: ['EJEMPLO-JUG-01', 'EJEMPLO-DES-01', 1, 'und', 'SI'] }
        ];

  const servingRows: StyledTemplateRow[] =
    mode === 'exportCurrent' && existingProducts.length > 0
      ? existingProducts.flatMap(({ product }) =>
          (product.servingOptions || []).map(so => {
            const dispList =
              so.disposables && so.disposables.length > 0
                ? so.disposables
                : so.ingredientId
                ? [{ ingredientId: so.ingredientId, quantity: 1 }]
                : [];
            const dispSpec = dispList
              .map(d => {
                const ing = ingredients.find(i => i.id === d.ingredientId);
                return `${ing ? ing.code || ing.name : d.ingredientId}:${d.quantity}`;
              })
              .join(', ');
            return {
              isSample: false,
              values: [
                product.sku,
                so.name,
                so.priceDelta || 0,
                so.bomMultiplier || 1,
                so.visualKind || 'auto',
                dispSpec
              ]
            };
          })
        )
      : [
          { isSample: true, values: ['EJEMPLO-JUG-01', 'Vaso', 0, 1, 'vaso', ''] },
          { isSample: true, values: ['EJEMPLO-JUG-01', 'Jarra 1/2 Lt', 6, 2.2, 'jarra', ''] },
          { isSample: true, values: ['EJEMPLO-JUG-01', 'Para llevar', 1, 1, 'llevar', 'EJEMPLO-DES-01:1'] }
        ];

  const slotRows: StyledTemplateRow[] =
    mode === 'exportCurrent' && existingProducts.length > 0
      ? existingProducts.flatMap(({ product }) =>
          (product.flavorSlots || []).map(sl => ({
            isSample: false,
            values: [
              product.sku,
              sl.label,
              sl.category || '',
              sl.quantity,
              sl.unit,
              sl.required !== false ? 'SI' : 'NO'
            ]
          }))
        )
      : [
          { isSample: true, values: ['EJEMPLO-JUG-01', 'Fruta Base', 'Frutas Frescas', 0.08, 'kg', 'SI'] }
        ];

  const modifierRows: StyledTemplateRow[] =
    mode === 'exportCurrent' && existingProducts.length > 0
      ? existingProducts.flatMap(({ product }) =>
          (product.quickModifiers || []).map(qm => {
            const ing = qm.ingredientId ? ingredients.find(i => i.id === qm.ingredientId) : undefined;
            const actionLabel =
              qm.actionType === 'exclude'
                ? 'excluir'
                : qm.ingredientId || qm.toppingMasterId
                ? 'adicionar'
                : 'nota';
            return {
              isSample: false,
              values: [
                product.sku,
                qm.label,
                actionLabel,
                qm.priceDelta || 0,
                ing ? ing.code || ing.name : qm.toppingMasterId || '',
                qm.quantity ?? ''
              ]
            };
          })
        )
      : [
          { isSample: true, values: ['EJEMPLO-JUG-01', 'Sin Azúcar', 'excluir', 0, 'EJEMPLO-FRU-01', ''] },
          { isSample: true, values: ['EJEMPLO-JUG-01', 'Al Tiempo', 'nota', 0, '', ''] }
        ];

  return [
    {
      name: '0_Instrucciones_y_Catalogos',
      legendText: 'GUÍA Y CATÁLOGO DE REFERENCIA EN VIVO (INSUMOS, SUBRECETAS Y TOPPINGS)',
      columns: [
        { key: 'grupo', header: 'Tipo', required: true, width: 24 },
        { key: 'codigo', header: 'Código / Nombre', required: true, width: 28 },
        { key: 'detalle', header: 'Detalle / Reglas de llenado', required: false, width: 72 }
      ],
      rows: instrRows
    },
    {
      name: '1_Recetas_Ficha',
      legendText: LEGEND_BANNER,
      columns: RECIPE_MASTER_COLUMNS,
      rows: masterRows
    },
    {
      name: '2_Recetas_Insumos_BOM',
      legendText: LEGEND_BANNER,
      columns: RECIPE_BOM_COLUMNS,
      rows: bomRows
    },
    {
      name: '3_Presentaciones_Servido',
      legendText: LEGEND_BANNER,
      columns: RECIPE_SERVING_COLUMNS,
      rows: servingRows
    },
    {
      name: '4_Ranuras_Variables_POS',
      legendText: LEGEND_BANNER,
      columns: RECIPE_SLOT_COLUMNS,
      rows: slotRows
    },
    {
      name: '5_Modificadores_y_Toppings',
      legendText: LEGEND_BANNER,
      columns: RECIPE_MODIFIER_COLUMNS,
      rows: modifierRows
    }
  ];
}

// ============================================================================
// IMPORTADOR DE RECETAS DESDE EXCEL (.XLSX) EN 2 PASADAS
// ============================================================================

interface RawRecipeDraft {
  rowNumber: number;
  sku: string;
  name: string;
  recipeType: 'final' | 'base';
  lineName: string;
  categoryName: string;
  price: number;
  shortName: string;
  yieldUnit?: MeasurementUnit;
  isActive: boolean;
  taxAffectation?: '10' | '20' | '30';
  description: string;
  prepNote?: string;
}

function parseTaxAffectationCell(raw: string): '10' | '20' | '30' | null {
  const token = normalizeHeaderToken(raw);
  if (!token || ['gravado', 'gravada', 'igv', '10', 'onerosa'].includes(token)) return '10';
  if (['exonerado', 'exonerada', 'exo', '20'].includes(token)) return '20';
  if (['inafecto', 'inafecta', 'ina', '30'].includes(token)) return '30';
  return null;
}

export function parseRecipesBulkWorkbook(params: {
  workbook: ParsedWorkbook;
  existingMenuConfig: MenuConfig;
  existingIngredients: Ingredient[];
  existingCategories: IngredientCategory[];
  toppingsMaster: ToppingMaster[];
  conflictMode: BulkConflictMode;
}): RecipesBulkParseResult {
  const { workbook, existingMenuConfig, existingIngredients, existingCategories, toppingsMaster, conflictMode } = params;
  const errors: BulkValidationError[] = [];
  let ignoredSamples = 0;

  // 1. Validar y leer 1_Recetas_Ficha
  const masterSheet =
    findWorkbookSheet(workbook, ['1_Recetas_Ficha', 'Recetas_Ficha', 'Recetas']) || workbook.sheets[1] || workbook.sheets[0];

  if (!masterSheet) {
    errors.push({ sheet: '1_Recetas_Ficha', row: 1, message: 'No se encontró la hoja "1_Recetas_Ficha".' });
    return {
      nextMenuConfig: existingMenuConfig,
      nextIngredients: existingIngredients,
      createdCount: 0,
      updatedCount: 0,
      skippedCount: 0,
      ignoredSamples: 0,
      newLinesCount: 0,
      newCategoriesCount: 0,
      previewRows: [],
      errors
    };
  }

  const extractedMaster = extractSheetRecords(masterSheet, RECIPE_MASTER_COLUMNS);
  if (extractedMaster.headerRowNumber === null) {
    errors.push({
      sheet: masterSheet.name,
      row: 1,
      message: 'No se reconocieron los encabezados de "1_Recetas_Ficha". Usa la plantilla oficial.'
    });
  } else if (extractedMaster.missingRequiredHeaders.length > 0) {
    errors.push({
      sheet: masterSheet.name,
      row: extractedMaster.headerRowNumber,
      message: `Faltan columnas obligatorias (*): ${extractedMaster.missingRequiredHeaders.join(', ')}`
    });
  }

  const drafts = new Map<string, RawRecipeDraft>();
  if (extractedMaster.headerRowNumber !== null && extractedMaster.missingRequiredHeaders.length === 0) {
    extractedMaster.records.forEach(rec => {
      const sku = rec.values.sku.trim();
      const name = rec.values.name.trim();
      if (isSampleCode(sku) || (!sku && !name)) {
        if (isSampleCode(sku)) ignoredSamples++;
        return;
      }
      if (!sku) {
        errors.push({ sheet: masterSheet.name, row: rec.rowNumber, message: 'Falta SKU Receta *.' });
        return;
      }
      if (!name) {
        errors.push({ sheet: masterSheet.name, row: rec.rowNumber, message: `Falta Nombre de la Receta * para ${sku}.` });
        return;
      }
      const upperSku = sku.toUpperCase();
      if (drafts.has(upperSku)) {
        errors.push({ sheet: masterSheet.name, row: rec.rowNumber, message: `SKU Receta duplicado en Excel: "${sku}".` });
        return;
      }

      const typeNorm = normalizeHeaderToken(rec.values.recipeType);
      let recipeType: 'final' | 'base' | null = null;
      if (['final', 'plato', 'bebida', 'producto'].includes(typeNorm)) recipeType = 'final';
      if (['subreceta', 'sub receta', 'base', 'intermedia'].includes(typeNorm)) recipeType = 'base';
      if (!recipeType) {
        errors.push({
          sheet: masterSheet.name,
          row: rec.rowNumber,
          message: `Tipo de Receta * inválido ("${rec.values.recipeType}"). Usa "final" o "subreceta".`
        });
        return;
      }

      const lineName = rec.values.lineName.trim() || (recipeType === 'base' ? 'Línea Caliente' : '');
      const categoryName =
        rec.values.categoryName.trim() || (recipeType === 'base' ? 'Subrecetas Base & Pre-elaborados' : '');
      if (!lineName || !categoryName) {
        errors.push({
          sheet: masterSheet.name,
          row: rec.rowNumber,
          message: 'Línea de Carta * y Categoría de Carta * son obligatorias.'
        });
        return;
      }

      const price = rec.values.price === '' && recipeType === 'base' ? 0 : parseFlexibleNumber(rec.values.price);
      if (price === null || price < 0) {
        errors.push({
          sheet: masterSheet.name,
          row: rec.rowNumber,
          message: 'Precio Venta Base (S/) * debe ser un número mayor o igual a 0.'
        });
        return;
      }

      let yieldUnit: MeasurementUnit | undefined;
      if (rec.values.yieldUnit) {
        const uRes = parseMeasurementUnit(rec.values.yieldUnit);
        if (!uRes.ok) {
          errors.push({ sheet: masterSheet.name, row: rec.rowNumber, message: uRes.error });
          return;
        }
        yieldUnit = uRes.unit;
      } else if (recipeType === 'base') {
        yieldUnit = 'kg';
      }

      const isActive = parseFlexibleBool(rec.values.isActive, true);
      if (isActive === null) {
        errors.push({ sheet: masterSheet.name, row: rec.rowNumber, message: 'Activa en POS debe ser SI o NO.' });
        return;
      }

      const taxAffectation = parseTaxAffectationCell(rec.values.taxAffectation || '');
      if (taxAffectation === null) {
        errors.push({
          sheet: masterSheet.name,
          row: rec.rowNumber,
          message: `Afectación Tributaria inválida ("${rec.values.taxAffectation}"). Usa GRAVADO (10), EXONERADO (20) o INAFECTO (30).`
        });
        return;
      }

      drafts.set(upperSku, {
        rowNumber: rec.rowNumber,
        sku,
        name,
        recipeType,
        lineName,
        categoryName,
        price,
        shortName: rec.values.shortName.trim() || name,
        yieldUnit,
        isActive,
        taxAffectation: recipeType === 'base' ? undefined : taxAffectation,
        description: rec.values.description.trim(),
        prepNote: rec.values.prepNote.trim() || undefined
      });
    });
  }

  // 2. Leer 2_Recetas_Insumos_BOM
  const rawBomBySku = new Map<string, Array<{ rowNumber: number; ref: string; qty: number; unit?: MeasurementUnit; isDisp?: boolean }>>();
  const bomSheet = findWorkbookSheet(workbook, ['2_Recetas_Insumos_BOM', 'Recetas_Insumos_BOM', 'BOM']);
  if (bomSheet) {
    const extBom = extractSheetRecords(bomSheet, RECIPE_BOM_COLUMNS);
    if (extBom.headerRowNumber === null || extBom.missingRequiredHeaders.length > 0) {
      errors.push({
        sheet: bomSheet.name,
        row: 1,
        message: `Faltan columnas obligatorias en ${bomSheet.name}: ${extBom.missingRequiredHeaders.join(', ')}`
      });
    } else {
      extBom.records.forEach(rec => {
        const sku = rec.values.recipeSku.trim();
        if (!sku || isSampleCode(sku)) {
          if (isSampleCode(sku)) ignoredSamples++;
          return;
        }
        const upperSku = sku.toUpperCase();
        if (!drafts.has(upperSku)) {
          errors.push({ sheet: bomSheet.name, row: rec.rowNumber, message: `SKU Receta "${sku}" no existe en 1_Recetas_Ficha.` });
          return;
        }
        const ref = rec.values.ingredientRef.trim();
        if (!ref) {
          errors.push({ sheet: bomSheet.name, row: rec.rowNumber, message: 'Falta Código o Nombre Insumo *.' });
          return;
        }
        const qty = parseFlexibleNumber(rec.values.quantity);
        if (qty === null || qty <= 0) {
          errors.push({ sheet: bomSheet.name, row: rec.rowNumber, message: 'Cantidad por Porción Base * debe ser mayor a 0.' });
          return;
        }
        let unit: MeasurementUnit | undefined;
        if (rec.values.unit) {
          const uRes = parseMeasurementUnit(rec.values.unit);
          if (!uRes.ok) {
            errors.push({ sheet: bomSheet.name, row: rec.rowNumber, message: uRes.error });
            return;
          }
          unit = uRes.unit;
        }
        const isDisp = rec.values.isDisposable ? parseFlexibleBool(rec.values.isDisposable) : undefined;
        if (isDisp === null) {
          errors.push({ sheet: bomSheet.name, row: rec.rowNumber, message: 'Es Descartable Base debe ser SI o NO.' });
          return;
        }

        const list = rawBomBySku.get(upperSku) || [];
        list.push({ rowNumber: rec.rowNumber, ref, qty, unit, isDisp });
        rawBomBySku.set(upperSku, list);
      });
    }
  }

  // 3. Leer 3_Presentaciones_Servido
  const rawServingBySku = new Map<
    string,
    Array<{ rowNumber: number; name: string; priceDelta: number; bomMultiplier: number; visualKind: ServingVisualKind; disposablesSpec: string }>
  >();
  const servingSheet = findWorkbookSheet(workbook, ['3_Presentaciones_Servido', 'Presentaciones_Servido']);
  if (servingSheet) {
    const extServ = extractSheetRecords(servingSheet, RECIPE_SERVING_COLUMNS);
    if (extServ.headerRowNumber === null || extServ.missingRequiredHeaders.length > 0) {
      errors.push({
        sheet: servingSheet.name,
        row: 1,
        message: `Faltan columnas obligatorias en ${servingSheet.name}: ${extServ.missingRequiredHeaders.join(', ')}`
      });
    } else {
      extServ.records.forEach(rec => {
        const sku = rec.values.recipeSku.trim();
        if (!sku || isSampleCode(sku)) {
          if (isSampleCode(sku)) ignoredSamples++;
          return;
        }
        const upperSku = sku.toUpperCase();
        if (!drafts.has(upperSku)) {
          errors.push({ sheet: servingSheet.name, row: rec.rowNumber, message: `SKU Receta "${sku}" no existe en 1_Recetas_Ficha.` });
          return;
        }
        const name = rec.values.name.trim();
        if (!name) {
          errors.push({ sheet: servingSheet.name, row: rec.rowNumber, message: 'Falta Nombre Presentación *.' });
          return;
        }
        const priceDelta = rec.values.priceDelta === '' ? 0 : parseFlexibleNumber(rec.values.priceDelta);
        if (priceDelta === null) {
          errors.push({ sheet: servingSheet.name, row: rec.rowNumber, message: 'Recargo Precio (+S/) * inválido.' });
          return;
        }
        const bomMultiplier = rec.values.bomMultiplier === '' ? 1 : parseFlexibleNumber(rec.values.bomMultiplier);
        if (bomMultiplier === null || bomMultiplier <= 0) {
          errors.push({ sheet: servingSheet.name, row: rec.rowNumber, message: 'Multiplicador Insumos BOM * debe ser mayor a 0.' });
          return;
        }
        const vkRaw = normalizeHeaderToken(rec.values.visualKind || 'auto') || 'auto';
        if (!['auto', 'vaso', 'jarra', 'plato', 'llevar'].includes(vkRaw)) {
          errors.push({
            sheet: servingSheet.name,
            row: rec.rowNumber,
            message: `Dibujo Visual POS "${rec.values.visualKind}" inválido. Usa: auto, vaso, jarra, plato o llevar.`
          });
          return;
        }

        const list = rawServingBySku.get(upperSku) || [];
        list.push({
          rowNumber: rec.rowNumber,
          name,
          priceDelta,
          bomMultiplier,
          visualKind: vkRaw as ServingVisualKind,
          disposablesSpec: rec.values.disposablesSpec.trim()
        });
        rawServingBySku.set(upperSku, list);
      });
    }
  }

  // 4. Leer 4_Ranuras_Variables_POS
  const rawSlotsBySku = new Map<string, FlavorSlotConfig[]>();
  const slotSheet = findWorkbookSheet(workbook, ['4_Ranuras_Variables_POS', 'Ranuras_Variables_POS']);
  if (slotSheet) {
    const extSlots = extractSheetRecords(slotSheet, RECIPE_SLOT_COLUMNS);
    if (extSlots.headerRowNumber === null || extSlots.missingRequiredHeaders.length > 0) {
      errors.push({
        sheet: slotSheet.name,
        row: 1,
        message: `Faltan columnas obligatorias en ${slotSheet.name}: ${extSlots.missingRequiredHeaders.join(', ')}`
      });
    } else {
      extSlots.records.forEach(rec => {
        const sku = rec.values.recipeSku.trim();
        if (!sku || isSampleCode(sku)) {
          if (isSampleCode(sku)) ignoredSamples++;
          return;
        }
        const upperSku = sku.toUpperCase();
        if (!drafts.has(upperSku)) {
          errors.push({ sheet: slotSheet.name, row: rec.rowNumber, message: `SKU Receta "${sku}" no existe en 1_Recetas_Ficha.` });
          return;
        }
        const label = rec.values.label.trim();
        const catRaw = rec.values.category.trim();
        if (!label || !catRaw) {
          errors.push({ sheet: slotSheet.name, row: rec.rowNumber, message: 'Etiqueta Ranura * y Categoría Variable * son obligatorias.' });
          return;
        }
        const qty = parseFlexibleNumber(rec.values.quantity);
        if (qty === null || qty <= 0) {
          errors.push({ sheet: slotSheet.name, row: rec.rowNumber, message: 'Cantidad Descontada * debe ser mayor a 0.' });
          return;
        }
        const unitRes = parseMeasurementUnit(rec.values.unit);
        if (!unitRes.ok) {
          errors.push({ sheet: slotSheet.name, row: rec.rowNumber, message: unitRes.error });
          return;
        }
        const required = parseFlexibleBool(rec.values.required, true);
        if (required === null) {
          errors.push({ sheet: slotSheet.name, row: rec.rowNumber, message: 'Obligatorio debe ser SI o NO.' });
          return;
        }

        const catQuery = slugifyId(catRaw);
        const matchedCat = existingCategories.find(
          c => c.id === catRaw || slugifyId(c.name) === catQuery || slugifyId(c.label) === catQuery
        );

        const list = rawSlotsBySku.get(upperSku) || [];
        list.push({
          slotIndex: list.length,
          label,
          category: matchedCat ? matchedCat.id : catQuery,
          quantity: qty,
          unit: unitRes.unit,
          required
        });
        rawSlotsBySku.set(upperSku, list);
      });
    }
  }

  // 5. Leer 5_Modificadores_y_Toppings
  const rawModsBySku = new Map<
    string,
    Array<{ rowNumber: number; label: string; actionType: 'nota' | 'excluir' | 'adicionar'; priceDelta: number; ref: string; quantity?: number }>
  >();
  const modSheet = findWorkbookSheet(workbook, ['5_Modificadores_y_Toppings', 'Modificadores_y_Toppings']);
  if (modSheet) {
    const extMods = extractSheetRecords(modSheet, RECIPE_MODIFIER_COLUMNS);
    if (extMods.headerRowNumber === null || extMods.missingRequiredHeaders.length > 0) {
      errors.push({
        sheet: modSheet.name,
        row: 1,
        message: `Faltan columnas obligatorias en ${modSheet.name}: ${extMods.missingRequiredHeaders.join(', ')}`
      });
    } else {
      extMods.records.forEach(rec => {
        const sku = rec.values.recipeSku.trim();
        if (!sku || isSampleCode(sku)) {
          if (isSampleCode(sku)) ignoredSamples++;
          return;
        }
        const upperSku = sku.toUpperCase();
        if (!drafts.has(upperSku)) {
          errors.push({ sheet: modSheet.name, row: rec.rowNumber, message: `SKU Receta "${sku}" no existe en 1_Recetas_Ficha.` });
          return;
        }
        const label = rec.values.label.trim();
        if (!label) {
          errors.push({ sheet: modSheet.name, row: rec.rowNumber, message: 'Falta Etiqueta en POS *.' });
          return;
        }
        const actionRaw = normalizeHeaderToken(rec.values.actionType);
        let actionType: 'nota' | 'excluir' | 'adicionar' | null = null;
        if (actionRaw === 'nota' || actionRaw === 'base') actionType = 'nota';
        if (actionRaw === 'excluir' || actionRaw === 'exclude' || actionRaw === 'sin') actionType = 'excluir';
        if (actionRaw === 'adicionar' || actionRaw === 'add' || actionRaw === 'topping') actionType = 'adicionar';
        if (!actionType) {
          errors.push({
            sheet: modSheet.name,
            row: rec.rowNumber,
            message: `Tipo Acción * inválido ("${rec.values.actionType}"). Usa: nota, excluir o adicionar.`
          });
          return;
        }
        const priceDelta = rec.values.priceDelta === '' ? 0 : parseFlexibleNumber(rec.values.priceDelta);
        if (priceDelta === null || priceDelta < 0) {
          errors.push({ sheet: modSheet.name, row: rec.rowNumber, message: 'Recargo Precio (+S/) * inválido.' });
          return;
        }
        const quantity = rec.values.quantity ? parseFlexibleNumber(rec.values.quantity) : undefined;
        if (rec.values.quantity && (quantity === undefined || quantity === null || quantity <= 0)) {
          errors.push({ sheet: modSheet.name, row: rec.rowNumber, message: 'Cantidad Extra debe ser mayor a 0.' });
          return;
        }
        const ref = rec.values.ref.trim();
        if ((actionType === 'excluir' || actionType === 'adicionar') && !ref) {
          errors.push({
            sheet: modSheet.name,
            row: rec.rowNumber,
            message: `Para acción "${actionType}" debes indicar Código/Nombre Insumo o Topping.`
          });
          return;
        }

        const list = rawModsBySku.get(upperSku) || [];
        list.push({
          rowNumber: rec.rowNumber,
          label,
          actionType,
          priceDelta,
          ref,
          quantity: quantity ?? undefined
        });
        rawModsBySku.set(upperSku, list);
      });
    }
  }

  // Pool vivo de ingredientes (permite que Pasada 2 consuma subrecetas definidas en Pasada 1)
  const workingIngredients = existingIngredients.map(i => ({ ...i }));
  const findIngredientByRef = (ref: string): Ingredient | undefined => {
    const clean = ref.trim();
    const upper = clean.toUpperCase();
    const norm = normalizeHeaderToken(clean);
    return (
      workingIngredients.find(i => i.code && i.code.trim().toUpperCase() === upper) ||
      workingIngredients.find(i => i.id.toUpperCase() === upper) ||
      workingIngredients.find(i => normalizeHeaderToken(i.name) === norm)
    );
  };

  // Clonar MenuConfig existente para actualizar sin mutar estado previo
  const nextMenuConfig: MenuConfig = {
    ...existingMenuConfig,
    lines: existingMenuConfig.lines.map(l => ({
      ...l,
      categories: l.categories.map(c => ({
        ...c,
        products: [...c.products]
      }))
    }))
  };

  const existingProductBySku = new Map<string, Product>();
  nextMenuConfig.lines.forEach(l =>
    l.categories.forEach(c =>
      c.products.forEach(p => {
        existingProductBySku.set(p.sku.trim().toUpperCase(), p);
      })
    )
  );

  let createdCount = 0;
  let updatedCount = 0;
  let skippedCount = 0;
  let newLinesCount = 0;
  let newCategoriesCount = 0;
  const previewRows: BulkPreviewRow[] = [];

  const ensureLineAndCategory = (lineName: string, categoryName: string, isSub: boolean): { line: MenuLine; category: Category } => {
    const lineSlug = isSub ? 'linea-caliente' : `linea-${slugifyId(lineName) || 'general'}`;
    const lineNorm = normalizeHeaderToken(lineName);
    let line = nextMenuConfig.lines.find(
      l => normalizeHeaderToken(l.name) === lineNorm || l.id === lineSlug
    );
    if (!line) {
      const isCold = lineNorm.includes('fria') || lineNorm.includes('jugo') || lineNorm.includes('helad');
      line = {
        id: lineSlug,
        name: lineName,
        theme: {
          accentColor: isCold ? 'cyan' : 'rose',
          badgeColor: isCold ? 'bg-cyan-500/20 text-cyan-300' : 'bg-rose-500/20 text-rose-300',
          activeTabClass: isCold ? 'bg-cyan-500 text-slate-950' : 'bg-rose-500 text-white'
        },
        categories: []
      };
      nextMenuConfig.lines.push(line);
      newLinesCount++;
    }

    const catNorm = normalizeHeaderToken(categoryName);
    const targetCatId = isSub ? 'cat-subrecetas-base' : `cat-${slugifyId(categoryName) || 'general'}`;
    let category = line.categories.find(
      c => (isSub && c.id === 'cat-subrecetas-base') || normalizeHeaderToken(c.name) === catNorm || c.id === targetCatId
    );
    if (!category) {
      category = {
        id: targetCatId,
        name: isSub ? 'Subrecetas Base & Pre-elaborados' : categoryName,
        icon: isSub ? '🥣' : line.id.includes('fria') ? 'Sparkles' : 'Flame',
        products: []
      };
      line.categories.push(category);
      newCategoriesCount++;
    }
    return { line, category };
  };

  const resolveBomForDraft = (draft: RawRecipeDraft): BomItem[] => {
    const rawList = rawBomBySku.get(draft.sku.toUpperCase()) || [];
    const items: BomItem[] = [];
    rawList.forEach(entry => {
      const ing = findIngredientByRef(entry.ref);
      if (!ing) {
        errors.push({
          sheet: bomSheet?.name || '2_Recetas_Insumos_BOM',
          row: entry.rowNumber,
          message: `Insumo "${entry.ref}" no encontrado en Inventario ni como Subreceta del archivo.`
        });
        return;
      }
      items.push({
        ingredientId: ing.id,
        quantity: entry.qty,
        unit: entry.unit || ing.unit,
        isDisposable: entry.isDisp !== undefined ? entry.isDisp : ing.itemType === 'descartable'
      });
    });
    return items;
  };

  const orderedDrafts = [
    ...Array.from(drafts.values()).filter(d => d.recipeType === 'base'),
    ...Array.from(drafts.values()).filter(d => d.recipeType === 'final')
  ];

  orderedDrafts.forEach(draft => {
    const upperSku = draft.sku.toUpperCase();
    const existing = existingProductBySku.get(upperSku);
    if (existing && conflictMode === 'skip_existing') {
      skippedCount++;
      previewRows.push({
        code: draft.sku,
        name: draft.name,
        detail: `${draft.recipeType === 'base' ? 'Subreceta' : 'Final'} • Ya existe`,
        status: 'omitido'
      });
      return;
    }

    const bomItems = resolveBomForDraft(draft);
    const flavorSlots = rawSlotsBySku.get(upperSku) || [];
    if (bomItems.length === 0 && flavorSlots.length === 0) {
      errors.push({
        sheet: masterSheet.name,
        row: draft.rowNumber,
        message: `La receta "${draft.sku}" debe tener al menos 1 insumo en 2_Recetas_Insumos_BOM o 1 ranura en 4_Ranuras_Variables_POS.`
      });
      return;
    }

    // Presentaciones de servido
    const rawServings = rawServingBySku.get(upperSku) || [];
    const servingOptions: ServingOptionConfig[] = rawServings.map((sv, sIdx) => {
      const disposables: ServingDisposableItem[] = [];
      if (sv.disposablesSpec) {
        sv.disposablesSpec
          .split(/[,;]/)
          .map(part => part.trim())
          .filter(Boolean)
          .forEach(part => {
            const [refRaw, qtyRaw] = part.split(':').map(p => p.trim());
            const ing = findIngredientByRef(refRaw || '');
            if (!ing) {
              errors.push({
                sheet: servingSheet?.name || '3_Presentaciones_Servido',
                row: sv.rowNumber,
                message: `Descartable "${refRaw}" en presentación "${sv.name}" no existe en Inventario.`
              });
              return;
            }
            const qty = qtyRaw ? parseFlexibleNumber(qtyRaw) : 1;
            if (qty === null || qty <= 0) {
              errors.push({
                sheet: servingSheet?.name || '3_Presentaciones_Servido',
                row: sv.rowNumber,
                message: `Cantidad inválida en descartable "${part}" de "${sv.name}".`
              });
              return;
            }
            disposables.push({ ingredientId: ing.id, quantity: qty });
          });
      }
      return {
        id: `srv-${slugifyId(draft.sku)}-${sIdx + 1}`,
        name: sv.name,
        priceDelta: sv.priceDelta,
        bomMultiplier: sv.bomMultiplier,
        visualKind: sv.visualKind,
        disposables: disposables.length > 0 ? disposables : undefined
      };
    });

    // Modificadores y Toppings
    const rawMods = rawModsBySku.get(upperSku) || [];
    const quickModifiers: QuickModifier[] = [];
    rawMods.forEach((md, mIdx) => {
      if (md.actionType === 'nota') {
        quickModifiers.push({
          id: `mod-${slugifyId(draft.sku)}-${mIdx + 1}`,
          label: md.label,
          priceDelta: md.priceDelta
        });
        return;
      }

      const matchedTopping = toppingsMaster.find(t => normalizeHeaderToken(t.name) === normalizeHeaderToken(md.ref));
      const matchedIng = matchedTopping
        ? workingIngredients.find(i => i.id === matchedTopping.ingredientId)
        : findIngredientByRef(md.ref);

      if (!matchedTopping && !matchedIng) {
        errors.push({
          sheet: modSheet?.name || '5_Modificadores_y_Toppings',
          row: md.rowNumber,
          message: `Insumo o Topping "${md.ref}" en "${md.label}" no encontrado.`
        });
        return;
      }

      if (md.actionType === 'excluir') {
        quickModifiers.push({
          id: `mod-${slugifyId(draft.sku)}-${mIdx + 1}`,
          label: md.label,
          priceDelta: md.priceDelta,
          actionType: 'exclude',
          toppingMasterId: matchedTopping?.id,
          ingredientId: matchedIng?.id || matchedTopping?.ingredientId
        });
      } else {
        quickModifiers.push({
          id: `mod-${slugifyId(draft.sku)}-${mIdx + 1}`,
          label: md.label,
          priceDelta: md.priceDelta > 0 ? md.priceDelta : matchedTopping?.defaultPriceDelta || 0,
          actionType: 'add',
          toppingMasterId: matchedTopping?.id,
          ingredientId: matchedIng?.id || matchedTopping?.ingredientId,
          quantity: md.quantity ?? matchedTopping?.portionQuantity ?? 1,
          unit: matchedIng?.unit || matchedTopping?.portionUnit || 'und',
          hasVariants: matchedTopping?.hasVariants,
          variantCategory: matchedTopping?.variantCategory
        });
      }
    });

    const edibleBom = bomItems.filter(b => {
      const ing = findIngredientByRef(b.ingredientId);
      return !b.isDisposable && ing?.itemType !== 'descartable';
    });
    const edibleCost =
      calculateBomItemsCost(edibleBom, workingIngredients) +
      calculateFlavorSlotsTotalCost(flavorSlots, workingIngredients);

    const isSub = draft.recipeType === 'base';
    const { line, category } = ensureLineAndCategory(draft.lineName, draft.categoryName, isSub);
    const prodId = existing?.id || `prod-${slugifyId(draft.sku)}`;

    const productObj: Product = {
      id: prodId,
      sku: draft.sku,
      name: draft.name,
      shortName: draft.shortName,
      description: draft.description,
      prepNote: draft.prepNote,
      price: isSub ? 0 : draft.price,
      targetCost: Number(edibleCost.toFixed(2)),
      category: category.id,
      recipeType: draft.recipeType,
      isActive: draft.isActive,
      taxAffectation: isSub ? undefined : draft.taxAffectation || '10',
      yieldUnit: isSub ? draft.yieldUnit || 'kg' : undefined,
      ui: existing?.ui || {
        color: isSub ? 'purple' : line.id.includes('fria') ? 'cyan' : 'rose',
        bgClass: isSub
          ? 'bg-purple-500/10 hover:bg-purple-500/20'
          : line.id.includes('fria')
          ? 'bg-gradient-to-br from-cyan-500/20 to-blue-600/30'
          : 'bg-gradient-to-br from-rose-600/25 to-red-700/30',
        borderClass: isSub
          ? 'border-purple-500/40'
          : line.id.includes('fria')
          ? 'border-cyan-500/40'
          : 'border-rose-600/50',
        textClass: isSub ? 'text-purple-300' : line.id.includes('fria') ? 'text-cyan-100' : 'text-rose-100'
      },
      quickModifiers: isSub ? [] : quickModifiers,
      recipeBom: bomItems,
      flavorSlots: flavorSlots.length > 0 ? flavorSlots : undefined,
      servingOptions: servingOptions.length > 0 ? servingOptions : undefined
    };

    if (existing) {
      nextMenuConfig.lines.forEach(l =>
        l.categories.forEach(c => {
          c.products = c.products.map(p => (p.id === existing.id ? productObj : p));
        })
      );
      updatedCount++;
    } else {
      category.products.push(productObj);
      createdCount++;
    }

    // Si es subreceta, sincronizar/crear registro espejo en workingIngredients para la Pasada 2
    if (isSub) {
      const mirrorIdx = workingIngredients.findIndex(
        i => i.recipeId === prodId || i.code.trim().toUpperCase() === upperSku
      );
      const mirrorUnit = productObj.yieldUnit || 'kg';
      const nowIso = new Date().toISOString();
      if (mirrorIdx >= 0) {
        workingIngredients[mirrorIdx] = {
          ...workingIngredients[mirrorIdx],
          code: productObj.sku,
          name: productObj.name,
          itemType: 'subreceta',
          unit: mirrorUnit,
          costPerUnit: Number(edibleCost.toFixed(4)),
          isIntermediateRecipe: true,
          recipeId: prodId,
          lastUpdated: nowIso
        };
      } else {
        workingIngredients.push({
          id: `ing-${slugifyId(draft.sku)}`,
          code: productObj.sku,
          name: productObj.name,
          itemType: 'subreceta',
          unit: mirrorUnit,
          stock: 0,
          minStock: 0,
          costPerUnit: Number(edibleCost.toFixed(4)),
          isTaxAffected: false,
          batches: [],
          lastUpdated: nowIso,
          isIntermediateRecipe: true,
          recipeId: prodId
        });
      }
    }

    previewRows.push({
      code: draft.sku,
      name: draft.name,
      detail: `${isSub ? 'Subreceta' : `S/ ${productObj.price.toFixed(2)}`} • ${bomItems.length} BOM • ${servingOptions.length} pres.`,
      status: existing ? 'actualizar' : 'nuevo'
    });
  });

  return {
    nextMenuConfig,
    nextIngredients: workingIngredients,
    createdCount,
    updatedCount,
    skippedCount,
    ignoredSamples,
    newLinesCount,
    newCategoriesCount,
    previewRows,
    errors
  };
}
