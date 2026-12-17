import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  Download,
  ChevronDown,
  FileSpreadsheet,
  FileText,
  Printer,
  TrendingUp,
  Boxes,
  PackageCheck,
  Receipt,
  CheckCircle2,
  AlertTriangle,
  Clock,
  SlidersHorizontal,
  Edit3
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import type { Ingredient } from '../types';
import { formatLocalYmd } from '../lib/ingredientHelpers';
import {
  buildFullAnalyticsReport,
  type IngredientDemandRow,
  type MenuEngineeringClass,
  type ReorderStatus
} from '../lib/analyticsEngine';
import {
  exportToCsv,
  exportToExcelXlsx,
  exportToPrintablePdf,
  type ExportSheet,
  type PrintablePdfDoc
} from '../lib/reportExporter';
import { IngredientFullEditorModal } from './IngredientFullEditorModal';
import { fetchPosFiscalConfigApi, socket, type TaxRegime } from '../services/apiService';
import { NrusMonthlyLimitBanner } from './NrusMonthlyLimitBanner';

type ReportTab = 'sales' | 'demand' | 'inventory' | 'purchases';
type DatePreset = 'today' | '7d' | '30d' | 'month' | 'all' | 'custom';
type DemandFilter = 'all' | 'reorder' | 'no_lead' | 'perishable';

function addDaysYmd(baseYmd: string, deltaDays: number): string {
  const [y, m, d] = baseYmd.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, (d || 1) + deltaDays);
  return formatLocalYmd(dt);
}

const MENU_CLASS_STYLES: Record<MenuEngineeringClass, string> = {
  Estrella: 'bg-emerald-500/15 text-emerald-500 border-emerald-500/30',
  Caballito: 'bg-cyan-500/15 text-cyan-500 border-cyan-500/30',
  Rompecabezas: 'bg-amber-500/15 text-amber-500 border-amber-500/30',
  Perro: 'bg-rose-500/15 text-rose-500 border-rose-500/30'
};

const REORDER_STATUS_META: Record<ReorderStatus, { label: string; badgeClass: string }> = {
  critico: { label: 'Crítico', badgeClass: 'bg-rose-500/15 text-rose-500 border-rose-500/30' },
  reponer: { label: 'Reponer', badgeClass: 'bg-amber-500/15 text-amber-500 border-amber-500/30' },
  sin_lead_time: { label: 'Sin Lead Time', badgeClass: 'bg-slate-500/15 text-slate-400 border-slate-500/30' },
  sobrestock_perecible: { label: 'Sobrestock perecible', badgeClass: 'bg-orange-500/15 text-orange-500 border-orange-500/30' },
  saludable: { label: 'Saludable', badgeClass: 'bg-emerald-500/15 text-emerald-500 border-emerald-500/30' },
  sin_movimiento: { label: 'Sin consumo', badgeClass: 'bg-slate-500/10 text-slate-400 border-slate-500/20' }
};

export const ReportsModule: React.FC = () => {
  const {
    orders,
    ingredients,
    ingredientCategories,
    menuConfig,
    combos,
    toppingsMaster,
    detailedInvoices,
    purchases,
    purchaseOrders,
    suppliers,
    wastes,
    productionOrders,
    batches,
    cashShifts,
    companyConfig,
    updateIngredient,
    applySuggestedStockLevels,
    themeMode
  } = useApp();

  const isLight = themeMode !== 'dark';
  const [todayYmd] = useState<string>(() => formatLocalYmd(new Date()));

  const [activeTab, setActiveTab] = useState<ReportTab>('demand');
  const [datePreset, setDatePreset] = useState<DatePreset>('30d');
  const [startDate, setStartDate] = useState<string>(() => addDaysYmd(formatLocalYmd(new Date()), -29));
  const [endDate, setEndDate] = useState<string>(() => formatLocalYmd(new Date()));

  // Política configurable de reposición (nivel de servicio Z y margen inicial < 7 días)
  const [zClassA, setZClassA] = useState<number>(1.65);
  const [zClassBC, setZClassBC] = useState<number>(1.28);
  const [initialSafetyPercent, setInitialSafetyPercent] = useState<number>(25);

  const [demandFilter, setDemandFilter] = useState<DemandFilter>('all');
  const [demandSearch, setDemandSearch] = useState<string>('');
  const [isDownloadMenuOpen, setIsDownloadMenuOpen] = useState<boolean>(false);
  const [editingIngredient, setEditingIngredient] = useState<Ingredient | null>(null);
  const [feedbackBanner, setFeedbackBanner] = useState<string | null>(null);
  const [fiscalTax, setFiscalTax] = useState<{ taxRegime: TaxRegime; igvRate: number }>({
    taxRegime: 'GENERAL',
    igvRate: 0.18
  });

  const downloadMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let mounted = true;
    const loadFiscal = () => {
      void fetchPosFiscalConfigApi()
        .then(cfg => {
          if (!mounted || !cfg) return;
          const regime: TaxRegime = cfg.taxRegime || 'GENERAL';
          setFiscalTax({
            taxRegime: regime,
            igvRate: regime === 'NRUS' ? 0 : Number(cfg.igvRate ?? 0.18)
          });
        })
        .catch(() => {});
    };
    loadFiscal();
    socket.on('fiscal:updated', loadFiscal);
    return () => {
      mounted = false;
      socket.off('fiscal:updated', loadFiscal);
    };
  }, []);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (downloadMenuRef.current && !downloadMenuRef.current.contains(e.target as Node)) {
        setIsDownloadMenuOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsDownloadMenuOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleEsc);
    };
  }, []);

  const handleSelectPreset = (preset: DatePreset) => {
    setDatePreset(preset);
    if (preset === 'today') {
      setStartDate(todayYmd);
      setEndDate(todayYmd);
    } else if (preset === '7d') {
      setStartDate(addDaysYmd(todayYmd, -6));
      setEndDate(todayYmd);
    } else if (preset === '30d') {
      setStartDate(addDaysYmd(todayYmd, -29));
      setEndDate(todayYmd);
    } else if (preset === 'month') {
      setStartDate(`${todayYmd.slice(0, 7)}-01`);
      setEndDate(todayYmd);
    } else if (preset === 'all') {
      setStartDate('2020-01-01');
      setEndDate(todayYmd);
    }
  };

  const report = useMemo(
    () =>
      buildFullAnalyticsReport({
        orders,
        ingredients,
        ingredientCategories,
        menuConfig,
        combos,
        toppingsMaster,
        detailedInvoices,
        purchases,
        purchaseOrders,
        suppliers,
        wastes,
        productionOrders,
        batches,
        cashShifts,
        startDate,
        endDate,
        policy: { zClassA, zClassBC, initialSafetyPercent },
        fiscalTax
      }),
    [
      orders,
      ingredients,
      ingredientCategories,
      menuConfig,
      combos,
      toppingsMaster,
      detailedInvoices,
      purchases,
      purchaseOrders,
      suppliers,
      wastes,
      productionOrders,
      batches,
      cashShifts,
      startDate,
      endDate,
      zClassA,
      zClassBC,
      initialSafetyPercent,
      fiscalTax
    ]
  );

  const filteredDemandRows = useMemo(() => {
    return report.demand.rows.filter(r => {
      const matchesSearch =
        !demandSearch.trim() ||
        r.ingredient.name.toLowerCase().includes(demandSearch.toLowerCase()) ||
        (r.ingredient.code || '').toLowerCase().includes(demandSearch.toLowerCase());
      if (!matchesSearch) return false;
      if (demandFilter === 'reorder') return r.status === 'critico' || r.status === 'reponer';
      if (demandFilter === 'no_lead') return r.dailyAvg > 0 && r.effectiveLeadTimeDays === null;
      if (demandFilter === 'perishable') return r.effectiveShelfLifeDays !== null;
      return true;
    });
  }, [report.demand.rows, demandSearch, demandFilter]);

  const applicableSuggestions = useMemo(
    () =>
      report.demand.rows.filter(
        r => r.suggestedMinStock !== null && r.totalConsumed > 0
      ),
    [report.demand.rows]
  );

  const handleApplySuggestedMins = () => {
    if (applicableSuggestions.length === 0) return;
    if (
      !confirm(
        `Se actualizará el stock mínimo (y máximo por vida útil donde aplique) de ${applicableSuggestions.length} insumo(s) con historial y Lead Time configurado. ¿Continuar?`
      )
    ) {
      return;
    }
    applySuggestedStockLevels(
      applicableSuggestions.map(r => ({
        ingredientId: r.ingredient.id,
        minStock: Number(r.suggestedMinStock!.toFixed(3)),
        maxStock: r.suggestedMaxStock !== null ? Number(r.suggestedMaxStock.toFixed(3)) : undefined
      }))
    );
    setFeedbackBanner(
      `Se actualizaron ${applicableSuggestions.length} niveles de stock mínimo/máximo sugeridos en SQLite.`
    );
    setTimeout(() => setFeedbackBanner(null), 5000);
  };

  // Construcción de payloads por pestaña para Excel / CSV / PDF
  const buildTabExportData = (): {
    fileSlug: string;
    sheets: ExportSheet[];
    csvHeaders: string[];
    csvRows: Array<Array<string | number | null>>;
    pdfDoc: PrintablePdfDoc;
  } => {
    const periodLabel = `${startDate} al ${endDate}`;

    if (activeTab === 'sales') {
      const s = report.sales;
      const igvPct = Number((s.igvRate * 100).toFixed(2));
      const taxRows: Array<(string | number)[]> =
        s.taxRegime === 'NRUS'
          ? [['Régimen Tributario', 'Nuevo RUS (0% IGV)', 'No aplica desglose de IGV en ventas']]
          : [
              ['Base Imponible (S/)', Number(s.subtotalExTax.toFixed(2)), 'Sin IGV'],
              [`IGV ${igvPct}% (S/)`, Number(s.igvTotal.toFixed(2)), '']
            ];
      const kpiSheet: ExportSheet = {
        name: 'Resumen Ventas',
        headers: ['Indicador', 'Valor', 'Detalle'],
        formats: ['text', 'number', 'text'],
        rows: [
          ['Ventas Brutas (S/)', Number(s.grossSales.toFixed(2)), `${s.completedOrdersCount} tickets completados`],
          ['Descuentos (S/)', Number(s.discountsTotal.toFixed(2)), ''],
          ['Venta Neta (S/)', Number(s.netSales.toFixed(2)), `Ticket promedio S/ ${s.avgTicket.toFixed(2)}`],
          ...taxRows,
          ['COGS Real FIFO (S/)', Number(s.cogsTotal.toFixed(2)), `${s.foodCostPercent.toFixed(1)}% Food Cost`],
          ['Margen Bruto (S/)', Number(s.grossProfit.toFixed(2)), ''],
          ['Descartables Costo Real (S/)', Number(s.disposablesCostReal.toFixed(2)), `Cobrado: S/ ${s.disposablesCharged.toFixed(2)}`],
          ['Efectivo (S/)', Number(s.byPaymentMethod.efectivo.toFixed(2)), 'Incluye parte mixto'],
          ['Yape / Plin (S/)', Number(s.byPaymentMethod.yape_plin.toFixed(2)), 'Incluye parte mixto'],
          ['Tarjeta (S/)', Number(s.byPaymentMethod.tarjeta.toFixed(2)), 'Incluye parte mixto']
        ]
      };
      const menuHeaders = ['Producto / Combo', 'Tipo', 'Unidades', '% Mix', 'Venta (S/)', 'COGS (S/)', 'Margen Total (S/)', 'Margen Unit. (S/)', '% Food Cost', 'Clasificación'];
      const menuRows = s.menuEngineering.map(m => [
        m.name,
        m.isCombo ? 'Combo' : 'Producto',
        m.unitsSold,
        Number(m.mixPercent.toFixed(2)),
        Number(m.revenue.toFixed(2)),
        Number(m.cogs.toFixed(2)),
        Number(m.grossMarginTotal.toFixed(2)),
        Number(m.unitMargin.toFixed(2)),
        Number(m.foodCostPercent.toFixed(2)),
        m.classification
      ]);
      const hoursSheet: ExportSheet = {
        name: 'Horas y Días Pico',
        headers: ['Franja', 'Tickets', 'Venta (S/)'],
        formats: ['text', 'number', 'currency'],
        rows: [
          ...s.byWeekday.map(d => [`Día ${d.label}`, d.orders, Number(d.total.toFixed(2))]),
          ...s.byHour.map(h => [`Hora ${h.label}`, h.orders, Number(h.total.toFixed(2))])
        ]
      };
      return {
        fileSlug: `GastroERP_Ventas_Menu_${startDate}_${endDate}`,
        sheets: [
          kpiSheet,
          {
            name: 'Ingenieria Menu',
            headers: menuHeaders,
            formats: ['text', 'text', 'number', 'percent', 'currency', 'currency', 'currency', 'currency', 'percent', 'text'],
            rows: menuRows
          },
          hoursSheet
        ],
        csvHeaders: menuHeaders,
        csvRows: menuRows,
        pdfDoc: {
          title: 'Reporte de Ventas, Rentabilidad e Ingeniería de Menú',
          subtitle: 'Auditoría P&L FIFO, Canales, Métodos de Pago y Matriz BCG',
          periodLabel,
          companyConfig,
          kpis: [
            { label: 'Venta Neta', value: `S/ ${s.netSales.toFixed(2)}`, note: `${s.completedOrdersCount} tickets (${s.cancelledOrdersCount} anulados)` },
            { label: 'COGS FIFO', value: `S/ ${s.cogsTotal.toFixed(2)}`, note: `Food Cost ${s.foodCostPercent.toFixed(1)}%` },
            {
              label: 'Margen Bruto',
              value: `S/ ${s.grossProfit.toFixed(2)}`,
              note: s.taxRegime === 'NRUS' ? 'Régimen NRUS (Sin IGV)' : `IGV (${igvPct}%) S/ ${s.igvTotal.toFixed(2)}`
            },
            { label: 'Diferencia Caja Z', value: `S/ ${s.cashShiftsSummary.totalDifference.toFixed(2)}`, note: `${s.cashShiftsSummary.closedShiftsCount} arqueo(s)` }
          ],
          sections: [
            {
              title: 'Ingeniería de Menú (Matriz Estrellas / Caballitos / Rompecabezas / Perros)',
              headers: menuHeaders,
              rows: menuRows.map(r => [r[0], r[1], r[2], `${r[3]}%`, `S/ ${r[4]}`, `S/ ${r[5]}`, `S/ ${r[6]}`, `S/ ${r[7]}`, `${r[8]}%`, r[9]])
            }
          ]
        }
      };
    }

    if (activeTab === 'demand') {
      const d = report.demand;
      const headers = [
        'Código',
        'Insumo',
        'Categoría',
        'ABC',
        'Unidad',
        'Consumo Período',
        'Valor Consumido (S/)',
        'Consumo Diario Prom.',
        'Pico Diario',
        'Lead Time (días)',
        'Vida Útil (días)',
        'Stock Actual',
        'Cobertura (días)',
        'Stock Mín. Actual',
        'Mín. Sugerido (ROP)',
        'Máx. Vida Útil',
        'Sugerencia Compra',
        'Estado'
      ];
      const mapRow = (r: IngredientDemandRow) => [
        r.ingredient.code || '',
        r.ingredient.name,
        r.categoryLabel,
        r.abcClass,
        r.ingredient.unit,
        Number(r.totalConsumed.toFixed(3)),
        Number(r.consumedCostValue.toFixed(2)),
        Number(r.dailyAvg.toFixed(3)),
        Number(r.peakDaily.toFixed(3)),
        r.effectiveLeadTimeDays ?? null,
        r.effectiveShelfLifeDays ?? null,
        Number(r.ingredient.stock.toFixed(3)),
        r.coverageDays !== null ? Number(r.coverageDays.toFixed(1)) : null,
        Number(r.ingredient.minStock.toFixed(3)),
        r.suggestedMinStock !== null ? Number(r.suggestedMinStock.toFixed(3)) : null,
        r.suggestedMaxStock !== null ? Number(r.suggestedMaxStock.toFixed(3)) : null,
        Number(r.suggestedOrderQty.toFixed(3)),
        REORDER_STATUS_META[r.status].label
      ];
      const rows = filteredDemandRows.map(mapRow);
      const reorderRows = filteredDemandRows
        .filter(r => r.suggestedOrderQty > 0)
        .map(mapRow);

      return {
        fileSlug: `GastroERP_Demanda_StockMinimo_${startDate}_${endDate}`,
        sheets: [
          {
            name: 'Demanda y Stock Min',
            headers,
            formats: ['text', 'text', 'text', 'text', 'text', 'number', 'currency', 'number', 'number', 'number', 'number', 'number', 'number', 'number', 'number', 'number', 'number', 'text'],
            rows
          },
          {
            name: 'Sugerencia Compra',
            headers,
            formats: ['text', 'text', 'text', 'text', 'text', 'number', 'currency', 'number', 'number', 'number', 'number', 'number', 'number', 'number', 'number', 'number', 'number', 'text'],
            rows: reorderRows
          }
        ],
        csvHeaders: headers,
        csvRows: rows,
        pdfDoc: {
          title: 'Demanda Real de Insumos (ABC) & Stock Mínimo Inteligente',
          subtitle: `Confianza: ${d.confidenceLevel.toUpperCase()} (${d.operatingDaysCount} días operativos)`,
          periodLabel,
          companyConfig,
          kpis: [
            { label: 'Días Operativos', value: String(d.operatingDaysCount), note: `Confianza ${d.confidenceLevel}` },
            { label: 'Consumo Valorizado', value: `S/ ${d.totalConsumptionValue.toFixed(2)}`, note: `${d.classACount} insumos Clase A` },
            { label: 'Requieren Reposición', value: String(d.needReorderCount), note: 'Bajo ROP / Críticos' },
            { label: 'Sin Lead Time', value: String(d.missingLeadTimeCount), note: 'Pendiente configurar' }
          ],
          sections: [
            {
              title: 'Insumos, Rotación Diaria y Stock Mínimo Sugerido',
              headers: ['Insumo', 'ABC', 'Consumo Total', 'Prom/día', 'Lead T.', 'Vida Útil', 'Stock', 'Mín. Sugerido', 'Comprar', 'Estado'],
              rows: filteredDemandRows.map(r => [
                r.ingredient.name,
                r.abcClass,
                `${r.totalConsumed.toFixed(2)} ${r.ingredient.unit}`,
                r.dailyAvg.toFixed(2),
                r.effectiveLeadTimeDays !== null ? `${r.effectiveLeadTimeDays}d` : '-',
                r.effectiveShelfLifeDays !== null ? `${r.effectiveShelfLifeDays}d` : '-',
                r.ingredient.stock.toFixed(2),
                r.suggestedMinStock !== null ? r.suggestedMinStock.toFixed(2) : '-',
                r.suggestedOrderQty > 0 ? r.suggestedOrderQty.toFixed(2) : '0',
                REORDER_STATUS_META[r.status].label
              ])
            }
          ]
        }
      };
    }

    if (activeTab === 'inventory') {
      const inv = report.inventory;
      const valHeaders = ['Código', 'Insumo', 'Categoría', 'Unidad', 'Stock Actual', 'Costo Prom (S/)', 'Valorizado (S/)', 'Lotes FIFO', 'Lote más viejo (días)', 'Alerta'];
      const valRows = inv.valuationRows.map(r => [
        r.ingredient.code || '',
        r.ingredient.name,
        r.categoryLabel,
        r.ingredient.unit,
        Number(r.ingredient.stock.toFixed(3)),
        Number(r.ingredient.costPerUnit.toFixed(2)),
        Number(r.stockValue.toFixed(2)),
        r.activeBatchesCount,
        r.oldestBatchDays ?? null,
        r.isNearExpiry ? 'Próximo a vencer' : r.isBelowMin ? 'Bajo mínimo' : 'OK'
      ]);
      const wasteHeaders = ['Fecha', 'Insumo', 'Cantidad', 'Unidad', 'Motivo', 'Costo Perdido (S/)', 'Rescatado'];
      const wasteRows = inv.wastesFiltered.map(w => [
        formatLocalYmd(w.date),
        w.ingredientName,
        Number(w.quantity.toFixed(3)),
        w.unit,
        w.reason,
        Number(w.costLost.toFixed(2)),
        w.recoveredIntoBatch ? 'Sí (Pulpa)' : 'No'
      ]);
      return {
        fileSlug: `GastroERP_Inventario_Mermas_${startDate}_${endDate}`,
        sheets: [
          {
            name: 'Inventario FIFO',
            headers: valHeaders,
            formats: ['text', 'text', 'text', 'text', 'number', 'currency', 'currency', 'number', 'number', 'text'],
            rows: valRows
          },
          {
            name: 'Mermas y Rescate',
            headers: wasteHeaders,
            formats: ['text', 'text', 'number', 'text', 'text', 'currency', 'text'],
            rows: wasteRows
          }
        ],
        csvHeaders: valHeaders,
        csvRows: valRows,
        pdfDoc: {
          title: 'Inventario Valorizado FIFO, Antigüedad de Lotes y Mermas',
          subtitle: 'Capital inmovilizado, frescura de lotes y eficiencia de producción',
          periodLabel,
          companyConfig,
          kpis: [
            { label: 'Capital Valorizado', value: `S/ ${inv.totalInventoryValue.toFixed(2)}`, note: `${inv.totalItemsCount} ítems` },
            { label: 'Bajo Stock Mín.', value: String(inv.lowStockCount), note: `${inv.nearExpiryCount} cerca a vida útil` },
            { label: 'Pérdida por Mermas', value: `S/ ${inv.totalWasteCost.toFixed(2)}`, note: `${inv.wasteCount} eventos (${inv.recoveredWasteCount} rescatados)` },
            { label: 'Eficiencia Producción', value: `${inv.productionSummary.efficiencyPercent.toFixed(1)}%`, note: `${inv.productionSummary.completedCount} OP completadas` }
          ],
          sections: [
            {
              title: 'Inventario Valorizado y Lotes FIFO',
              headers: ['Insumo', 'Categoría', 'Stock', 'Costo Prom.', 'Valorizado', 'Lote Viejo', 'Estado'],
              rows: inv.valuationRows.slice(0, 45).map(r => [
                r.ingredient.name,
                r.categoryLabel,
                `${r.ingredient.stock.toFixed(2)} ${r.ingredient.unit}`,
                `S/ ${r.ingredient.costPerUnit.toFixed(2)}`,
                `S/ ${r.stockValue.toFixed(2)}`,
                r.oldestBatchDays !== null ? `${r.oldestBatchDays} d` : '-',
                r.isNearExpiry ? 'Rotar urgente' : r.isBelowMin ? 'Bajo mín.' : 'OK'
              ])
            }
          ]
        }
      };
    }

    const pur = report.purchases;
    const invHeaders = ['Fecha', 'Documento', 'Proveedor', 'Condición Pago', 'Op. Gravada (S/)', 'Op. Inafecta (S/)', 'IGV 18% (S/)', 'Total (S/)'];
    const invRows = pur.invoicesFiltered.map(inv => [
      inv.purchaseDate || inv.registerDate,
      `${inv.documentType} ${inv.series}-${inv.number}`,
      inv.supplier,
      inv.paymentType,
      Number((inv.taxableOperation || 0).toFixed(2)),
      Number((inv.unaffectedOperation || 0).toFixed(2)),
      Number((inv.taxes || 0).toFixed(2)),
      Number((inv.total || 0).toFixed(2))
    ]);
    const alertHeaders = ['Fecha', 'Documento', 'Insumo', 'Costo Unit. (S/)', 'Variación %', 'Máx. Configurado (S/)', 'Superó Tope'];
    const alertRows = pur.priceAlerts.map(a => [
      a.date,
      a.invoiceNumber,
      a.ingredientName,
      Number(a.unitValue.toFixed(2)),
      Number(a.costVariationPercent.toFixed(1)),
      a.presentationMaxCost !== null ? Number(a.presentationMaxCost.toFixed(2)) : null,
      a.exceededMaxCost ? 'SÍ' : 'No'
    ]);

    return {
      fileSlug: `GastroERP_Compras_IGV_${startDate}_${endDate}`,
      sheets: [
        {
          name: 'Registro Compras',
          headers: invHeaders,
          formats: ['text', 'text', 'text', 'text', 'currency', 'currency', 'currency', 'currency'],
          rows: invRows
        },
        {
          name: 'Proveedores',
          headers: ['Proveedor', 'Documentos', 'Gasto Total (S/)', '% Participación'],
          formats: ['text', 'number', 'currency', 'percent'],
          rows: pur.bySupplier.map(s => [s.supplier, s.docsCount, Number(s.totalSpend.toFixed(2)), Number(s.sharePercent.toFixed(1))])
        },
        {
          name: 'Alertas Precio',
          headers: alertHeaders,
          formats: ['text', 'text', 'text', 'currency', 'percent', 'currency', 'text'],
          rows: alertRows
        }
      ],
      csvHeaders: invHeaders,
      csvRows: invRows,
      pdfDoc: {
        title: 'Registro de Compras, Proveedores, Créditos e IGV',
        subtitle: 'Operación gravada vs. inafecta y alertas de variación de costos',
        periodLabel,
        companyConfig,
        kpis: [
          { label: 'Gasto Total Compras', value: `S/ ${pur.totalSpend.toFixed(2)}`, note: `${pur.invoicesCount} facturas + ${pur.quickPurchasesCount} rápidas` },
          { label: 'Op. Gravada + IGV', value: `S/ ${pur.taxableOperationTotal.toFixed(2)}`, note: `IGV crédito S/ ${pur.igvTotal.toFixed(2)}` },
          { label: 'Op. Inafecta (Frutas)', value: `S/ ${pur.unaffectedOperationTotal.toFixed(2)}`, note: 'Exonerado IGV' },
          { label: 'Créditos / OC Pend.', value: `S/ ${pur.pendingCreditAmount.toFixed(2)}`, note: `${pur.pendingCreditCount} doc(s) crédito • ${pur.pendingPurchaseOrdersCount} OC` }
        ],
        sections: [
          {
            title: 'Ranking de Proveedores',
            headers: ['Proveedor', 'Docs', 'Total Comprado', '% Gasto'],
            rows: pur.bySupplier.map(s => [s.supplier, s.docsCount, `S/ ${s.totalSpend.toFixed(2)}`, `${s.sharePercent.toFixed(1)}%`])
          },
          {
            title: 'Comprobantes de Compra del Período',
            headers: ['Fecha', 'Comprobante', 'Proveedor', 'Gravado', 'Inafecto', 'IGV', 'Total'],
            rows: invRows.map(r => [r[0], r[1], r[2], `S/ ${r[4]}`, `S/ ${r[5]}`, `S/ ${r[6]}`, `S/ ${r[7]}`])
          }
        ]
      }
    };
  };

  const handleDownload = (format: 'xlsx' | 'csv' | 'pdf') => {
    setIsDownloadMenuOpen(false);
    const payload = buildTabExportData();
    if (format === 'xlsx') {
      exportToExcelXlsx(payload.fileSlug, payload.sheets);
    } else if (format === 'csv') {
      exportToCsv(payload.fileSlug, payload.csvHeaders, payload.csvRows);
    } else {
      exportToPrintablePdf(payload.pdfDoc);
    }
  };

  const cardBg = isLight ? 'bg-white border-slate-200 shadow-sm' : 'bg-slate-900 border-slate-800 shadow-lg';
  const subCardBg = isLight ? 'bg-slate-50 border-slate-200' : 'bg-slate-950/70 border-slate-800';
  const mutedText = isLight ? 'text-slate-500' : 'text-slate-400';

  const confidenceBadge =
    report.demand.confidenceLevel === 'inicial'
      ? {
          title: `Historial inicial (${report.demand.operatingDaysCount} días operativos)`,
          desc: `Menos de 7 días registrados: la fórmula usa un margen de seguridad fijo de +${initialSafetyPercent}% hasta completar al menos una semana operativa.`,
          cls: isLight ? 'bg-amber-50 border-amber-300 text-amber-900' : 'bg-amber-500/10 border-amber-500/30 text-amber-200'
        }
      : report.demand.confidenceLevel === 'media'
      ? {
          title: `Confianza media (${report.demand.operatingDaysCount} días operativos)`,
          desc: 'Ya cubre variación semanal (lunes a domingo). El cálculo aplica Z × σ diaria × √LeadTime sobre días reales de operación.',
          cls: isLight ? 'bg-cyan-50 border-cyan-300 text-cyan-900' : 'bg-cyan-500/10 border-cyan-500/30 text-cyan-200'
        }
      : {
          title: `Confianza alta (${report.demand.operatingDaysCount} días operativos)`,
          desc: 'Muestra estadística robusta (≥ 30 días operativos) incluyendo fines de semana y quincenas.',
          cls: isLight ? 'bg-emerald-50 border-emerald-300 text-emerald-900' : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200'
        };

  return (
    <div className={`w-full min-w-0 p-4 sm:p-6 space-y-5 ${isLight ? 'bg-slate-100 text-slate-900' : 'bg-slate-950 text-slate-100'}`}>
      {/* Encabezado Principal + Filtro de Fechas + Desplegable de Descarga */}
      <div className={`rounded-3xl border p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 ${cardBg}`}>
        <div>
          <span className="text-[10px] font-mono uppercase tracking-wider text-orange-500 font-bold">
            Inteligencia Operativa & Financiera
          </span>
          <h2 className="text-xl font-black flex items-center gap-2 mt-0.5">
            <BarChart3 className="w-5 h-5 text-orange-500" />
            <span>Reportes & Analítica Gastronómica</span>
          </h2>
          <p className={`text-xs mt-0.5 ${mutedText}`}>
            Período analizado: <strong className="font-mono">{startDate}</strong> al <strong className="font-mono">{endDate}</strong> •{' '}
            {report.sales.operatingDaysCount} día(s) con movimiento operativo
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Presets de fecha */}
          <div className={`flex flex-wrap items-center gap-1 p-1 rounded-2xl border ${subCardBg}`}>
            {(
              [
                { id: 'today', label: 'Hoy' },
                { id: '7d', label: '7 días' },
                { id: '30d', label: '30 días' },
                { id: 'month', label: 'Este mes' },
                { id: 'all', label: 'Todo' },
                { id: 'custom', label: 'Rango' }
              ] as Array<{ id: DatePreset; label: string }>
            ).map(p => (
              <button
                key={p.id}
                type="button"
                onClick={() => handleSelectPreset(p.id)}
                className={`px-2.5 py-1.5 rounded-xl text-[11px] font-black transition-all ${
                  datePreset === p.id
                    ? 'bg-orange-600 text-white shadow'
                    : isLight
                    ? 'text-slate-700 hover:bg-slate-200'
                    : 'text-slate-300 hover:bg-slate-800'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>

          {datePreset === 'custom' && (
            <div className="flex items-center gap-1.5">
              <input
                type="date"
                value={startDate}
                onChange={e => setStartDate(e.target.value)}
                className={`border rounded-xl px-2.5 py-1.5 text-xs font-bold ${
                  isLight ? 'bg-white border-slate-300 text-slate-900' : 'bg-slate-950 border-slate-700 text-white'
                }`}
              />
              <span className="text-xs font-bold">-</span>
              <input
                type="date"
                value={endDate}
                onChange={e => setEndDate(e.target.value)}
                className={`border rounded-xl px-2.5 py-1.5 text-xs font-bold ${
                  isLight ? 'bg-white border-slate-300 text-slate-900' : 'bg-slate-950 border-slate-700 text-white'
                }`}
              />
            </div>
          )}

          {/* Desplegable de Descarga (Excel / CSV plano / PDF) */}
          <div className="relative" ref={downloadMenuRef}>
            <button
              type="button"
              onClick={() => setIsDownloadMenuOpen(prev => !prev)}
              className="px-4 py-2.5 rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black flex items-center gap-2 shadow-lg shadow-emerald-600/20 active:scale-95 transition-all"
            >
              <Download className="w-4 h-4" />
              <span>Descargar Reporte</span>
              <ChevronDown className={`w-4 h-4 transition-transform ${isDownloadMenuOpen ? 'rotate-180' : ''}`} />
            </button>

            {isDownloadMenuOpen && (
              <div
                className={`absolute right-0 mt-2 w-64 rounded-2xl border shadow-2xl z-50 overflow-hidden animate-in fade-in zoom-in-95 ${
                  isLight ? 'bg-white border-slate-200 text-slate-900' : 'bg-slate-900 border-slate-700 text-slate-100'
                }`}
              >
                <div className={`px-3.5 py-2 text-[10px] font-black uppercase tracking-wider border-b ${
                  isLight ? 'bg-slate-50 border-slate-200 text-slate-500' : 'bg-slate-950 border-slate-800 text-slate-400'
                }`}>
                  Elegir formato de exportación
                </div>
                <button
                  type="button"
                  onClick={() => handleDownload('xlsx')}
                  className={`w-full px-3.5 py-2.5 text-left flex items-center gap-2.5 text-xs font-bold transition-colors ${
                    isLight ? 'hover:bg-emerald-50' : 'hover:bg-slate-800'
                  }`}
                >
                  <FileSpreadsheet className="w-4 h-4 text-emerald-500 shrink-0" />
                  <div>
                    <div>Descargar Excel (.xlsx)</div>
                    <div className={`text-[10px] font-normal ${mutedText}`}>Libro multi-hoja con formatos S/</div>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => handleDownload('csv')}
                  className={`w-full px-3.5 py-2.5 text-left flex items-center gap-2.5 text-xs font-bold transition-colors ${
                    isLight ? 'hover:bg-cyan-50' : 'hover:bg-slate-800'
                  }`}
                >
                  <FileText className="w-4 h-4 text-cyan-500 shrink-0" />
                  <div>
                    <div>Descargar CSV plano (.csv)</div>
                    <div className={`text-[10px] font-normal ${mutedText}`}>Texto plano UTF-8 con BOM</div>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => handleDownload('pdf')}
                  className={`w-full px-3.5 py-2.5 text-left flex items-center gap-2.5 text-xs font-bold transition-colors ${
                    isLight ? 'hover:bg-orange-50' : 'hover:bg-slate-800'
                  }`}
                >
                  <Printer className="w-4 h-4 text-orange-500 shrink-0" />
                  <div>
                    <div>Descargar PDF (A4)</div>
                    <div className={`text-[10px] font-normal ${mutedText}`}>Vista ejecutiva con membrete</div>
                  </div>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {feedbackBanner && (
        <div className="px-4 py-3 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-500 text-xs font-black flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{feedbackBanner}</span>
        </div>
      )}

      {/* Pestañas de Opción A */}
      <div className="flex flex-wrap gap-2">
        {(
          [
            { id: 'sales', label: 'Ventas & Ingeniería de Menú', icon: <TrendingUp className="w-4 h-4" /> },
            { id: 'demand', label: 'Demanda (ABC) & Stock Mínimo', icon: <Boxes className="w-4 h-4" /> },
            { id: 'inventory', label: 'Inventario FIFO & Mermas', icon: <PackageCheck className="w-4 h-4" /> },
            { id: 'purchases', label: 'Compras, Proveedores & IGV', icon: <Receipt className="w-4 h-4" /> }
          ] as Array<{ id: ReportTab; label: string; icon: React.ReactNode }>
        ).map(t => (
          <button
            key={t.id}
            type="button"
            onClick={() => setActiveTab(t.id)}
            className={`px-4 py-2.5 rounded-2xl text-xs font-black flex items-center gap-2 border transition-all ${
              activeTab === t.id
                ? 'bg-cyan-600 text-white border-cyan-500 shadow-lg shadow-cyan-600/20'
                : isLight
                ? 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                : 'bg-slate-900 border-slate-800 text-slate-300 hover:bg-slate-800'
            }`}
          >
            {t.icon}
            <span>{t.label}</span>
          </button>
        ))}
      </div>

      {/* ===================== PESTAÑA 1: VENTAS & INGENIERÍA DE MENÚ ===================== */}
      {activeTab === 'sales' && (
        <div className="space-y-5">
          {fiscalTax.taxRegime === 'NRUS' && (
            <NrusMonthlyLimitBanner isLight={themeMode !== 'dark'} />
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className={`p-4 rounded-2xl border ${cardBg}`}>
              <span className={`text-[10px] uppercase font-bold ${mutedText}`}>Venta Neta del Período</span>
              <div className="text-2xl font-mono font-black text-emerald-500 mt-1">
                S/ {report.sales.netSales.toFixed(2)}
              </div>
              <span className={`text-[11px] block mt-1 ${mutedText}`}>
                {report.sales.completedOrdersCount} tickets • Prom. S/ {report.sales.avgTicket.toFixed(2)}
              </span>
            </div>

            <div className={`p-4 rounded-2xl border ${cardBg}`}>
              <span className={`text-[10px] uppercase font-bold ${mutedText}`}>COGS Real (FIFO) & Food Cost</span>
              <div className="text-2xl font-mono font-black text-amber-500 mt-1">
                S/ {report.sales.cogsTotal.toFixed(2)}
              </div>
              <span className={`text-[11px] block mt-1 font-bold ${
                report.sales.foodCostPercent <= 30
                  ? 'text-emerald-500'
                  : report.sales.foodCostPercent <= 40
                  ? 'text-amber-500'
                  : 'text-rose-500'
              }`}>
                Food Cost: {report.sales.foodCostPercent.toFixed(1)}% (Meta ≤ 30%)
              </span>
            </div>

            <div className={`p-4 rounded-2xl border ${cardBg}`}>
              <span className={`text-[10px] uppercase font-bold ${mutedText}`}>Margen Bruto & Tributación</span>
              <div className="text-2xl font-mono font-black text-cyan-500 mt-1">
                S/ {report.sales.grossProfit.toFixed(2)}
              </div>
              <span className={`text-[11px] block mt-1 ${mutedText}`}>
                {report.sales.taxRegime === 'NRUS'
                  ? 'Régimen NRUS (Sin IGV en ventas)'
                  : `Base S/ ${report.sales.subtotalExTax.toFixed(2)} • IGV (${Number((report.sales.igvRate * 100).toFixed(2))}%) S/ ${report.sales.igvTotal.toFixed(2)}`}
              </span>
            </div>

            <div className={`p-4 rounded-2xl border ${cardBg}`}>
              <span className={`text-[10px] uppercase font-bold ${mutedText}`}>Control Descartables & Caja Z</span>
              <div className="text-lg font-mono font-black mt-1">
                Brecha: S/ {report.sales.disposablesGap.toFixed(2)}
              </div>
              <span className={`text-[11px] block mt-1 ${mutedText}`}>
                {report.sales.cashShiftsSummary.closedShiftsCount} arqueo(s) • Dif. Z: S/{' '}
                {report.sales.cashShiftsSummary.totalDifference.toFixed(2)}
              </span>
            </div>
          </div>

          {/* Desglose Métodos, Canales y Días/Horas Pico */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div className={`p-4 rounded-3xl border space-y-3 ${cardBg}`}>
              <h3 className="text-xs font-black uppercase tracking-wider text-cyan-500">
                Métodos de Pago & Canal
              </h3>
              <div className="space-y-2 text-xs">
                <div className="flex justify-between">
                  <span className={mutedText}>Efectivo (incluye mixto)</span>
                  <span className="font-mono font-black">S/ {report.sales.byPaymentMethod.efectivo.toFixed(2)}</span>
                </div>
                <div className="flex justify-between">
                  <span className={mutedText}>Yape / Plin (incluye mixto)</span>
                  <span className="font-mono font-black text-purple-500">S/ {report.sales.byPaymentMethod.yape_plin.toFixed(2)}</span>
                </div>
                <div className="flex justify-between">
                  <span className={mutedText}>Tarjeta (incluye mixto)</span>
                  <span className="font-mono font-black text-blue-500">S/ {report.sales.byPaymentMethod.tarjeta.toFixed(2)}</span>
                </div>
                <div className={`pt-2 border-t flex justify-between ${isLight ? 'border-slate-200' : 'border-slate-800'}`}>
                  <span className={mutedText}>Salón ({report.sales.byChannel.salonCount})</span>
                  <span className="font-mono font-bold">S/ {report.sales.byChannel.salonTotal.toFixed(2)}</span>
                </div>
                <div className="flex justify-between">
                  <span className={mutedText}>Para Llevar ({report.sales.byChannel.takeoutCount})</span>
                  <span className="font-mono font-bold">S/ {report.sales.byChannel.takeoutTotal.toFixed(2)}</span>
                </div>
              </div>
            </div>

            <div className={`p-4 rounded-3xl border space-y-2.5 ${cardBg}`}>
              <h3 className="text-xs font-black uppercase tracking-wider text-orange-500">
                Ventas por Día de la Semana
              </h3>
              {(() => {
                const maxDay = Math.max(1, ...report.sales.byWeekday.map(d => d.total));
                return (
                  <div className="space-y-2">
                    {report.sales.byWeekday.map(d => (
                      <div key={d.dayIndex} className="flex items-center gap-2 text-xs">
                        <span className="w-9 font-bold">{d.label}</span>
                        <div className={`flex-1 h-2 rounded-full overflow-hidden ${isLight ? 'bg-slate-200' : 'bg-slate-800'}`}>
                          <div
                            className="h-2 rounded-full bg-orange-500"
                            style={{ width: `${(d.total / maxDay) * 100}%` }}
                          />
                        </div>
                        <span className="w-24 text-right font-mono font-bold">S/ {d.total.toFixed(0)} ({d.orders})</span>
                      </div>
                    ))}
                  </div>
                );
              })()}
            </div>

            <div className={`p-4 rounded-3xl border space-y-2.5 ${cardBg}`}>
              <h3 className="text-xs font-black uppercase tracking-wider text-emerald-500">
                Franjas Horarias (Horas Pico)
              </h3>
              {(() => {
                const maxHour = Math.max(1, ...report.sales.byHour.map(h => h.total));
                const activeHours = report.sales.byHour.filter(h => h.orders > 0);
                if (activeHours.length === 0) {
                  return <p className={`text-xs italic ${mutedText}`}>Sin ventas en el período seleccionado.</p>;
                }
                return (
                  <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
                    {activeHours.map(h => (
                      <div key={h.hour} className="flex items-center gap-2 text-xs">
                        <span className="w-12 font-mono font-bold">{h.label}</span>
                        <div className={`flex-1 h-2 rounded-full overflow-hidden ${isLight ? 'bg-slate-200' : 'bg-slate-800'}`}>
                          <div
                            className="h-2 rounded-full bg-emerald-500"
                            style={{ width: `${(h.total / maxHour) * 100}%` }}
                          />
                        </div>
                        <span className="w-24 text-right font-mono font-bold">S/ {h.total.toFixed(0)} ({h.orders})</span>
                      </div>
                    ))}
                  </div>
                );
              })()}
            </div>
          </div>

          {/* Matriz de Ingeniería de Menú */}
          <div className={`rounded-3xl border overflow-hidden ${cardBg}`}>
            <div className={`px-5 py-3.5 border-b flex flex-wrap items-center justify-between gap-2 ${
              isLight ? 'bg-slate-50 border-slate-200' : 'bg-slate-950/60 border-slate-800'
            }`}>
              <div>
                <h3 className="text-sm font-black">Ingeniería de Menú (Matriz BCG Gastronómica)</h3>
                <p className={`text-[11px] ${mutedText}`}>
                  Umbral popularidad: {report.sales.avgPopularityThreshold.toFixed(1)}% • Margen unit. promedio ponderado: S/{' '}
                  {report.sales.avgWeightedUnitMargin.toFixed(2)}
                </p>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className={`text-[10px] uppercase font-extrabold border-b ${
                  isLight ? 'bg-slate-100 text-slate-600 border-slate-200' : 'bg-slate-950 text-slate-400 border-slate-800'
                }`}>
                  <tr>
                    <th className="px-4 py-2.5">Producto / Combo</th>
                    <th className="px-4 py-2.5 text-right">Unidades</th>
                    <th className="px-4 py-2.5 text-right">% Mix</th>
                    <th className="px-4 py-2.5 text-right">Venta (S/)</th>
                    <th className="px-4 py-2.5 text-right">COGS (S/)</th>
                    <th className="px-4 py-2.5 text-right">Margen Unit.</th>
                    <th className="px-4 py-2.5 text-right">Food Cost</th>
                    <th className="px-4 py-2.5 text-center">Matriz</th>
                  </tr>
                </thead>
                <tbody className={`divide-y ${isLight ? 'divide-slate-100' : 'divide-slate-800/60'}`}>
                  {report.sales.menuEngineering.length === 0 ? (
                    <tr>
                      <td colSpan={8} className={`px-4 py-8 text-center ${mutedText}`}>
                        No hay productos vendidos en el rango seleccionado.
                      </td>
                    </tr>
                  ) : (
                    report.sales.menuEngineering.map(row => (
                      <tr key={row.productId}>
                        <td className="px-4 py-2.5 font-bold">
                          {row.name}
                          {row.isCombo && (
                            <span className="ml-1.5 text-[9px] px-1.5 py-0.5 rounded bg-cyan-500/15 text-cyan-500 font-bold">
                              Combo
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono font-bold">{row.unitsSold}</td>
                        <td className="px-4 py-2.5 text-right font-mono">{row.mixPercent.toFixed(1)}%</td>
                        <td className="px-4 py-2.5 text-right font-mono font-bold">S/ {row.revenue.toFixed(2)}</td>
                        <td className="px-4 py-2.5 text-right font-mono">S/ {row.cogs.toFixed(2)}</td>
                        <td className="px-4 py-2.5 text-right font-mono font-bold text-emerald-500">
                          S/ {row.unitMargin.toFixed(2)}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono">{row.foodCostPercent.toFixed(1)}%</td>
                        <td className="px-4 py-2.5 text-center whitespace-nowrap">
                          <span className={`inline-flex items-center whitespace-nowrap text-[10px] font-black px-2.5 py-0.5 rounded-full border ${MENU_CLASS_STYLES[row.classification]}`}>
                            {row.classification}
                          </span>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
            <div className={`px-5 py-3.5 border-t grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-[11px] ${
              isLight ? 'bg-slate-50/80 border-slate-200' : 'bg-slate-950/50 border-slate-800'
            }`}>
              <div className="space-y-0.5">
                <div className="flex items-center gap-1.5 font-black">
                  <span className={`inline-flex items-center whitespace-nowrap text-[10px] font-black px-2 py-0.5 rounded-full border ${MENU_CLASS_STYLES.Estrella}`}>
                    Estrella
                  </span>
                  <span className={mutedText}>Alta pop. • Alto margen</span>
                </div>
                <p className={mutedText}>Platos insignia: mantener calidad, porción y máxima visibilidad en carta.</p>
              </div>
              <div className="space-y-0.5">
                <div className="flex items-center gap-1.5 font-black">
                  <span className={`inline-flex items-center whitespace-nowrap text-[10px] font-black px-2 py-0.5 rounded-full border ${MENU_CLASS_STYLES.Caballito}`}>
                    Caballito
                  </span>
                  <span className={mutedText}>Alta pop. • Menor margen</span>
                </div>
                <p className={mutedText}>Traen flujo constante: optimizar receta/costo o impulsar en combos con extras.</p>
              </div>
              <div className="space-y-0.5">
                <div className="flex items-center gap-1.5 font-black">
                  <span className={`inline-flex items-center whitespace-nowrap text-[10px] font-black px-2 py-0.5 rounded-full border ${MENU_CLASS_STYLES.Rompecabezas}`}>
                    Rompecabezas
                  </span>
                  <span className={mutedText}>Baja pop. • Alto margen</span>
                </div>
                <p className={mutedText}>Muy rentables pero poco pedidos: sugerirlos en mostrador o destacar en menú.</p>
              </div>
              <div className="space-y-0.5">
                <div className="flex items-center gap-1.5 font-black">
                  <span className={`inline-flex items-center whitespace-nowrap text-[10px] font-black px-2 py-0.5 rounded-full border ${MENU_CLASS_STYLES.Perro}`}>
                    Perro
                  </span>
                  <span className={mutedText}>Baja pop. • Bajo margen</span>
                </div>
                <p className={mutedText}>Baja rotación y poco aporte: reformular receta/precio o evaluar retiro de carta.</p>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ===================== PESTAÑA 2: DEMANDA (ABC) & STOCK MÍNIMO ===================== */}
      {activeTab === 'demand' && (
        <div className="space-y-4">
          {/* Semáforo de confianza según historial */}
          <div className={`p-4 rounded-2xl border flex flex-col md:flex-row md:items-center md:justify-between gap-3 ${confidenceBadge.cls}`}>
            <div>
              <div className="text-xs font-black flex items-center gap-1.5">
                <Clock className="w-4 h-4 shrink-0" />
                <span>Semáforo de Confianza: {confidenceBadge.title}</span>
              </div>
              <p className="text-[11px] opacity-90 mt-0.5">{confidenceBadge.desc}</p>
            </div>

            {/* Parámetros editables de política */}
            <div className="flex flex-wrap items-center gap-2 shrink-0 text-[11px] font-bold">
              <label className="flex items-center gap-1">
                <span>Z (A):</span>
                <select
                  value={zClassA}
                  onChange={e => setZClassA(Number(e.target.value))}
                  className={`border rounded-lg px-2 py-1 font-mono font-bold ${
                    isLight ? 'bg-white border-slate-300 text-slate-900' : 'bg-slate-950 border-slate-700 text-white'
                  }`}
                >
                  <option value={1.28}>90% (1.28)</option>
                  <option value={1.65}>95% (1.65)</option>
                  <option value={2.05}>98% (2.05)</option>
                  <option value={2.33}>99% (2.33)</option>
                </select>
              </label>
              <label className="flex items-center gap-1">
                <span>Z (B/C):</span>
                <select
                  value={zClassBC}
                  onChange={e => setZClassBC(Number(e.target.value))}
                  className={`border rounded-lg px-2 py-1 font-mono font-bold ${
                    isLight ? 'bg-white border-slate-300 text-slate-900' : 'bg-slate-950 border-slate-700 text-white'
                  }`}
                >
                  <option value={1.04}>85% (1.04)</option>
                  <option value={1.28}>90% (1.28)</option>
                  <option value={1.65}>95% (1.65)</option>
                </select>
              </label>
              {report.demand.confidenceLevel === 'inicial' && (
                <label className="flex items-center gap-1">
                  <span>Margen inicial %:</span>
                  <input
                    type="number"
                    min="0"
                    max="100"
                    value={initialSafetyPercent}
                    onChange={e => setInitialSafetyPercent(Math.max(0, Number(e.target.value) || 0))}
                    className={`w-14 border rounded-lg px-2 py-1 font-mono font-bold text-right ${
                      isLight ? 'bg-white border-slate-300 text-slate-900' : 'bg-slate-950 border-slate-700 text-white'
                    }`}
                  />
                </label>
              )}
            </div>
          </div>

          {/* KPIs Demanda */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className={`p-4 rounded-2xl border ${cardBg}`}>
              <span className={`text-[10px] uppercase font-bold ${mutedText}`}>Consumo Valorizado</span>
              <div className="text-xl font-mono font-black text-emerald-500 mt-1">
                S/ {report.demand.totalConsumptionValue.toFixed(2)}
              </div>
              <span className={`text-[11px] ${mutedText}`}>{report.demand.classACount} insumos Clase A (80%)</span>
            </div>
            <div className={`p-4 rounded-2xl border ${cardBg}`}>
              <span className={`text-[10px] uppercase font-bold ${mutedText}`}>Requieren Reposición</span>
              <div className={`text-xl font-mono font-black mt-1 ${report.demand.needReorderCount > 0 ? 'text-rose-500' : 'text-emerald-500'}`}>
                {report.demand.needReorderCount}
              </div>
              <span className={`text-[11px] ${mutedText}`}>Stock ≤ ROP sugerido</span>
            </div>
            <div className={`p-4 rounded-2xl border ${cardBg}`}>
              <span className={`text-[10px] uppercase font-bold ${mutedText}`}>Sin Lead Time Manual</span>
              <div className="text-xl font-mono font-black text-amber-500 mt-1">
                {report.demand.missingLeadTimeCount}
              </div>
              <span className={`text-[11px] ${mutedText}`}>Con consumo, sin días configurados</span>
            </div>
            <div className={`p-4 rounded-2xl border ${cardBg}`}>
              <span className={`text-[10px] uppercase font-bold ${mutedText}`}>Alertas Perecibilidad</span>
              <div className="text-xl font-mono font-black text-orange-500 mt-1">
                {report.demand.perishabilityWarningsCount}
              </div>
              <span className={`text-[11px] ${mutedText}`}>Tope de frescura por vida útil</span>
            </div>
          </div>

          {/* Barra de Filtros y Botón Aplicar Mínimos Sugeridos */}
          <div className={`p-3.5 rounded-2xl border flex flex-wrap items-center justify-between gap-3 ${cardBg}`}>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                placeholder="Buscar insumo..."
                value={demandSearch}
                onChange={e => setDemandSearch(e.target.value)}
                className={`border rounded-xl px-3 py-1.5 text-xs font-bold focus:outline-none focus:ring-2 focus:ring-cyan-500 ${
                  isLight ? 'bg-slate-50 border-slate-300 text-slate-900' : 'bg-slate-950 border-slate-700 text-white'
                }`}
              />
              {(
                [
                  { id: 'all', label: 'Todos' },
                  { id: 'reorder', label: 'Requieren reposición' },
                  { id: 'no_lead', label: 'Sin Lead Time' },
                  { id: 'perishable', label: 'Con vida útil' }
                ] as Array<{ id: DemandFilter; label: string }>
              ).map(f => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setDemandFilter(f.id)}
                  className={`px-3 py-1.5 rounded-xl text-[11px] font-bold transition-colors ${
                    demandFilter === f.id
                      ? 'bg-cyan-600 text-white'
                      : isLight
                      ? 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                      : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              disabled={applicableSuggestions.length === 0}
              onClick={handleApplySuggestedMins}
              className="px-3.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-500 disabled:opacity-40 text-white text-xs font-black flex items-center gap-1.5 shadow"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>Aplicar mínimos sugeridos ({applicableSuggestions.length})</span>
            </button>
          </div>

          {/* Tabla de Demanda ABC y ROP */}
          <div className={`rounded-3xl border overflow-hidden ${cardBg}`}>
            <div className="w-full overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className={`text-[10px] uppercase font-extrabold border-b sticky top-0 z-10 ${
                  isLight ? 'bg-slate-100 text-slate-700 border-slate-200' : 'bg-slate-950 text-slate-300 border-slate-800'
                }`}>
                  <tr>
                    <th className="px-3 py-2.5">Insumo</th>
                    <th className="px-3 py-2.5 text-center">ABC</th>
                    <th className="px-3 py-2.5 text-right">Consumo Real</th>
                    <th className="px-3 py-2.5 text-right">Prom / Día (Pico)</th>
                    <th className="px-3 py-2.5 text-center">Lead Time / Vida Útil</th>
                    <th className="px-3 py-2.5 text-right">Stock Actual (Cobertura)</th>
                    <th className="px-3 py-2.5 text-right">Mín. Actual</th>
                    <th className="px-3 py-2.5 text-right">Mín. Sugerido (ROP)</th>
                    <th className="px-3 py-2.5 text-right">Máx. Frescura</th>
                    <th className="px-3 py-2.5 text-right">Comprar</th>
                    <th className="px-3 py-2.5 text-center">Estado / Config.</th>
                  </tr>
                </thead>
                <tbody className={`divide-y ${isLight ? 'divide-slate-100' : 'divide-slate-800/60'}`}>
                  {filteredDemandRows.map(r => (
                    <tr key={r.ingredient.id} className={isLight ? 'hover:bg-slate-50' : 'hover:bg-slate-800/30'}>
                      <td className="px-3 py-2.5">
                        <div className="font-bold">{r.ingredient.name}</div>
                        <div className={`text-[10px] ${mutedText}`}>{r.categoryLabel}</div>
                      </td>
                      <td className="px-3 py-2.5 text-center">
                        <span
                          className={`text-[10px] font-black px-2 py-0.5 rounded-full border ${
                            r.abcClass === 'A'
                              ? 'bg-emerald-500/15 text-emerald-500 border-emerald-500/30'
                              : r.abcClass === 'B'
                              ? 'bg-cyan-500/15 text-cyan-500 border-cyan-500/30'
                              : 'bg-slate-500/15 text-slate-400 border-slate-500/30'
                          }`}
                        >
                          {r.abcClass}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono">
                        <div className="font-bold">
                          {r.totalConsumed.toFixed(2)} {r.ingredient.unit}
                        </div>
                        <div className={`text-[10px] ${mutedText}`}>S/ {r.consumedCostValue.toFixed(2)}</div>
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono">
                        <div>{r.dailyAvg.toFixed(2)} /d</div>
                        <div className={`text-[10px] ${mutedText}`}>Pico: {r.peakDaily.toFixed(2)}</div>
                      </td>
                      <td className="px-3 py-2.5 text-center font-mono text-[11px]">
                        <div>
                          {r.effectiveLeadTimeDays !== null ? (
                            <span className="text-cyan-500 font-bold">{r.effectiveLeadTimeDays}d</span>
                          ) : (
                            <span className="text-amber-500 font-bold">Sin LT</span>
                          )}{' '}
                          /{' '}
                          {r.effectiveShelfLifeDays !== null ? (
                            <span className="text-amber-500 font-bold">{r.effectiveShelfLifeDays}d</span>
                          ) : (
                            <span className={mutedText}>∞</span>
                          )}
                        </div>
                        <div className={`text-[9px] ${mutedText}`}>
                          {r.leadTimeSource === 'categoria' || r.shelfLifeSource === 'categoria' ? 'Heredado cat.' : ''}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono">
                        <div className="font-bold">
                          {r.ingredient.stock.toFixed(2)} {r.ingredient.unit}
                        </div>
                        <div className={`text-[10px] ${mutedText}`}>
                          {r.coverageDays !== null ? `${r.coverageDays.toFixed(1)} días` : '-'}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono">{r.ingredient.minStock.toFixed(2)}</td>
                      <td className="px-3 py-2.5 text-right font-mono font-black text-cyan-500">
                        {r.suggestedMinStock !== null ? (
                          <div>
                            {r.suggestedMinStock.toFixed(2)}
                            {r.perishabilityWarning && (
                              <span title="El ROP supera la vida útil; compra lotes más frecuentes" className="ml-1 text-orange-500">
                                ⚠
                              </span>
                            )}
                          </div>
                        ) : (
                          <span className={mutedText}>-</span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono text-amber-500">
                        {r.suggestedMaxStock !== null ? r.suggestedMaxStock.toFixed(2) : '-'}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono font-black text-emerald-500">
                        {r.suggestedOrderQty > 0 ? `${r.suggestedOrderQty.toFixed(2)} ${r.ingredient.unit}` : '-'}
                      </td>
                      <td className="px-3 py-2.5 text-center whitespace-nowrap">
                        <div className="flex items-center justify-center gap-1">
                          <span className={`inline-flex items-center whitespace-nowrap text-[10px] font-bold px-2.5 py-0.5 rounded-full border ${REORDER_STATUS_META[r.status].badgeClass}`}>
                            {REORDER_STATUS_META[r.status].label}
                          </span>
                          <button
                            type="button"
                            onClick={() => setEditingIngredient(r.ingredient)}
                            title="Configurar Lead Time y Vida útil del insumo"
                            className={`p-1 rounded-lg ${isLight ? 'hover:bg-slate-200 text-slate-600' : 'hover:bg-slate-800 text-slate-300'}`}
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ===================== PESTAÑA 3: INVENTARIO FIFO & MERMAS ===================== */}
      {activeTab === 'inventory' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className={`p-4 rounded-2xl border ${cardBg}`}>
              <span className={`text-[10px] uppercase font-bold ${mutedText}`}>Capital Valorizado FIFO</span>
              <div className="text-2xl font-mono font-black text-emerald-500 mt-1">
                S/ {report.inventory.totalInventoryValue.toFixed(2)}
              </div>
              <span className={`text-[11px] ${mutedText}`}>{report.inventory.totalItemsCount} ítems en almacén</span>
            </div>
            <div className={`p-4 rounded-2xl border ${cardBg}`}>
              <span className={`text-[10px] uppercase font-bold ${mutedText}`}>Stock Crítico / Frescura</span>
              <div className="text-2xl font-mono font-black text-amber-500 mt-1">
                {report.inventory.lowStockCount} / {report.inventory.nearExpiryCount}
              </div>
              <span className={`text-[11px] ${mutedText}`}>Bajo mínimo / Cerca a vida útil</span>
            </div>
            <div className={`p-4 rounded-2xl border ${cardBg}`}>
              <span className={`text-[10px] uppercase font-bold ${mutedText}`}>Mermas del Período</span>
              <div className="text-2xl font-mono font-black text-rose-500 mt-1">
                S/ {report.inventory.totalWasteCost.toFixed(2)}
              </div>
              <span className={`text-[11px] ${mutedText}`}>
                {report.inventory.wasteCount} reg. ({report.inventory.recoveredWasteCount} rescatados en pulpa)
              </span>
            </div>
            <div className={`p-4 rounded-2xl border ${cardBg}`}>
              <span className={`text-[10px] uppercase font-bold ${mutedText}`}>Rendimiento de Producción</span>
              <div className="text-2xl font-mono font-black text-cyan-500 mt-1">
                {report.inventory.productionSummary.efficiencyPercent.toFixed(1)}%
              </div>
              <span className={`text-[11px] ${mutedText}`}>
                {report.inventory.productionSummary.completedCount} OP • Costo S/ {report.inventory.productionSummary.totalActualCost.toFixed(2)}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className={`p-4 rounded-3xl border space-y-2.5 ${cardBg}`}>
              <h3 className="text-xs font-black uppercase tracking-wider text-emerald-500">
                Capital Invertido por Categoría
              </h3>
              <div className="space-y-2">
                {report.inventory.byCategory.map(c => (
                  <div key={c.label} className="space-y-1 text-xs">
                    <div className="flex justify-between">
                      <span className="font-bold">
                        {c.label} <span className={mutedText}>({c.itemsCount})</span>
                      </span>
                      <span className="font-mono font-black">
                        S/ {c.value.toFixed(2)} ({c.percent.toFixed(1)}%)
                      </span>
                    </div>
                    <div className={`h-1.5 rounded-full overflow-hidden ${isLight ? 'bg-slate-200' : 'bg-slate-800'}`}>
                      <div className="h-1.5 rounded-full bg-emerald-500" style={{ width: `${Math.min(100, c.percent)}%` }} />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className={`p-4 rounded-3xl border space-y-2.5 ${cardBg}`}>
              <h3 className="text-xs font-black uppercase tracking-wider text-rose-500">
                Mermas por Motivo
              </h3>
              {report.inventory.wasteByReason.length === 0 ? (
                <p className={`text-xs italic ${mutedText}`}>No se registraron mermas en este período.</p>
              ) : (
                <div className="space-y-2">
                  {report.inventory.wasteByReason.map(w => (
                    <div key={w.reason} className={`p-2.5 rounded-xl border flex items-center justify-between text-xs ${subCardBg}`}>
                      <div>
                        <div className="font-bold">{w.label}</div>
                        <div className={`text-[10px] ${mutedText}`}>{w.count} registro(s)</div>
                      </div>
                      <span className="font-mono font-black text-rose-500">S/ {w.costLost.toFixed(2)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Tabla Lotes FIFO y Antigüedad */}
          <div className={`rounded-3xl border overflow-hidden ${cardBg}`}>
            <div className="w-full overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className={`text-[10px] uppercase font-extrabold border-b sticky top-0 ${
                  isLight ? 'bg-slate-100 text-slate-700 border-slate-200' : 'bg-slate-950 text-slate-300 border-slate-800'
                }`}>
                  <tr>
                    <th className="px-4 py-2.5">Insumo</th>
                    <th className="px-4 py-2.5">Categoría</th>
                    <th className="px-4 py-2.5 text-right">Stock</th>
                    <th className="px-4 py-2.5 text-right">Costo Prom.</th>
                    <th className="px-4 py-2.5 text-right">Valorizado</th>
                    <th className="px-4 py-2.5 text-right">Lotes Activos</th>
                    <th className="px-4 py-2.5 text-right">Lote más viejo</th>
                    <th className="px-4 py-2.5 text-center">Estado</th>
                  </tr>
                </thead>
                <tbody className={`divide-y ${isLight ? 'divide-slate-100' : 'divide-slate-800/60'}`}>
                  {report.inventory.valuationRows.map(r => (
                    <tr key={r.ingredient.id}>
                      <td className="px-4 py-2 font-bold">{r.ingredient.name}</td>
                      <td className={`px-4 py-2 ${mutedText}`}>{r.categoryLabel}</td>
                      <td className="px-4 py-2 text-right font-mono font-bold">
                        {r.ingredient.stock.toFixed(2)} {r.ingredient.unit}
                      </td>
                      <td className="px-4 py-2 text-right font-mono">S/ {r.ingredient.costPerUnit.toFixed(2)}</td>
                      <td className="px-4 py-2 text-right font-mono font-black text-emerald-500">
                        S/ {r.stockValue.toFixed(2)}
                      </td>
                      <td className="px-4 py-2 text-right font-mono">{r.activeBatchesCount}</td>
                      <td className={`px-4 py-2 text-right font-mono ${r.isNearExpiry ? 'text-rose-500 font-black' : ''}`}>
                        {r.oldestBatchDays !== null ? `${r.oldestBatchDays} días` : '-'}
                      </td>
                      <td className="px-4 py-2 text-center whitespace-nowrap">
                        {r.isNearExpiry ? (
                          <span
                            title="El lote activo supera el tiempo de vida útil configurado"
                            className="inline-flex items-center justify-center whitespace-nowrap text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-amber-500/15 text-amber-500 border border-amber-500/30"
                          >
                            Rotar urgente
                          </span>
                        ) : r.isBelowMin ? (
                          <span
                            title="El stock actual está por debajo o igual al mínimo configurado"
                            className="inline-flex items-center justify-center whitespace-nowrap text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-rose-500/15 text-rose-500 border border-rose-500/30"
                          >
                            Bajo mínimo
                          </span>
                        ) : (
                          <span
                            title="Stock por encima del mínimo y lotes dentro de su vida útil"
                            className="inline-flex items-center justify-center whitespace-nowrap text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-500 border border-emerald-500/30"
                          >
                            Stock OK
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ===================== PESTAÑA 4: COMPRAS, PROVEEDORES & IGV ===================== */}
      {activeTab === 'purchases' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className={`p-4 rounded-2xl border ${cardBg}`}>
              <span className={`text-[10px] uppercase font-bold ${mutedText}`}>Gasto Total Compras</span>
              <div className="text-2xl font-mono font-black text-emerald-500 mt-1">
                S/ {report.purchases.totalSpend.toFixed(2)}
              </div>
              <span className={`text-[11px] ${mutedText}`}>
                {report.purchases.invoicesCount} facturas • {report.purchases.quickPurchasesCount} rápidas
              </span>
            </div>
            <div className={`p-4 rounded-2xl border ${cardBg}`}>
              <span className={`text-[10px] uppercase font-bold ${mutedText}`}>Operación Gravada & IGV</span>
              <div className="text-2xl font-mono font-black text-cyan-500 mt-1">
                S/ {report.purchases.taxableOperationTotal.toFixed(2)}
              </div>
              <span className={`text-[11px] ${mutedText}`}>
                {fiscalTax.taxRegime === 'NRUS'
                  ? `IGV en Compras (NRUS sin crédito fiscal): S/ ${report.purchases.igvTotal.toFixed(2)}`
                  : `IGV Crédito Fiscal: S/ ${report.purchases.igvTotal.toFixed(2)}`}
              </span>
            </div>
            <div className={`p-4 rounded-2xl border ${cardBg}`}>
              <span className={`text-[10px] uppercase font-bold ${mutedText}`}>Operación Inafecta (Frutas)</span>
              <div className="text-2xl font-mono font-black text-amber-500 mt-1">
                S/ {report.purchases.unaffectedOperationTotal.toFixed(2)}
              </div>
              <span className={`text-[11px] ${mutedText}`}>Compras exoneradas de IGV</span>
            </div>
            <div className={`p-4 rounded-2xl border ${cardBg}`}>
              <span className={`text-[10px] uppercase font-bold ${mutedText}`}>Créditos & OC Pendientes</span>
              <div className="text-2xl font-mono font-black text-rose-500 mt-1">
                S/ {report.purchases.pendingCreditAmount.toFixed(2)}
              </div>
              <span className={`text-[11px] ${mutedText}`}>
                {report.purchases.pendingCreditCount} doc(s) crédito • {report.purchases.pendingPurchaseOrdersCount} OC abiertas
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className={`p-4 rounded-3xl border space-y-2.5 ${cardBg}`}>
              <h3 className="text-xs font-black uppercase tracking-wider text-cyan-500">
                Gasto por Proveedor
              </h3>
              {report.purchases.bySupplier.length === 0 ? (
                <p className={`text-xs italic ${mutedText}`}>Sin compras registradas en este rango.</p>
              ) : (
                <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                  {report.purchases.bySupplier.map(s => (
                    <div key={s.supplier} className={`p-2.5 rounded-xl border flex items-center justify-between text-xs ${subCardBg}`}>
                      <div>
                        <div className="font-bold">{s.supplier}</div>
                        <div className={`text-[10px] ${mutedText}`}>{s.docsCount} documento(s) • {s.sharePercent.toFixed(1)}%</div>
                      </div>
                      <span className="font-mono font-black text-emerald-500">S/ {s.totalSpend.toFixed(2)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className={`p-4 rounded-3xl border space-y-2.5 ${cardBg}`}>
              <h3 className="text-xs font-black uppercase tracking-wider text-amber-500 flex items-center gap-1.5">
                <AlertTriangle className="w-4 h-4" />
                <span>Alertas de Subida de Precio / Superación de Costo Máx.</span>
              </h3>
              {report.purchases.priceAlerts.length === 0 ? (
                <p className={`text-xs italic ${mutedText}`}>No se detectaron alzas de precios en las facturas del período.</p>
              ) : (
                <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                  {report.purchases.priceAlerts.map((a, idx) => (
                    <div key={`${a.ingredientId}-${idx}`} className={`p-2.5 rounded-xl border flex items-center justify-between text-xs ${subCardBg}`}>
                      <div>
                        <div className="font-bold">{a.ingredientName}</div>
                        <div className={`text-[10px] ${mutedText}`}>
                          {a.date} • {a.invoiceNumber} • S/ {a.unitValue.toFixed(2)}/{a.unit}
                          {a.exceededMaxCost && a.presentationMaxCost !== null
                            ? ` (Tope S/ ${a.presentationMaxCost.toFixed(2)})`
                            : ''}
                        </div>
                      </div>
                      <span className="font-mono font-black text-rose-500">+{a.costVariationPercent.toFixed(1)}%</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className={`rounded-3xl border overflow-hidden ${cardBg}`}>
            <div className="w-full overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className={`text-[10px] uppercase font-extrabold border-b sticky top-0 ${
                  isLight ? 'bg-slate-100 text-slate-700 border-slate-200' : 'bg-slate-950 text-slate-300 border-slate-800'
                }`}>
                  <tr>
                    <th className="px-4 py-2.5">Fecha</th>
                    <th className="px-4 py-2.5">Documento</th>
                    <th className="px-4 py-2.5">Proveedor</th>
                    <th className="px-4 py-2.5">Condición</th>
                    <th className="px-4 py-2.5 text-right">Gravado</th>
                    <th className="px-4 py-2.5 text-right">Inafecto</th>
                    <th className="px-4 py-2.5 text-right">IGV 18%</th>
                    <th className="px-4 py-2.5 text-right">Total (S/)</th>
                  </tr>
                </thead>
                <tbody className={`divide-y ${isLight ? 'divide-slate-100' : 'divide-slate-800/60'}`}>
                  {report.purchases.invoicesFiltered.length === 0 ? (
                    <tr>
                      <td colSpan={8} className={`px-4 py-8 text-center ${mutedText}`}>
                        No hay facturas o boletas en este período.
                      </td>
                    </tr>
                  ) : (
                    report.purchases.invoicesFiltered.map(inv => (
                      <tr key={inv.id}>
                        <td className="px-4 py-2 font-mono">{inv.purchaseDate || inv.registerDate}</td>
                        <td className="px-4 py-2 font-mono font-bold">
                          {inv.documentType} {inv.series}-{inv.number}
                        </td>
                        <td className="px-4 py-2 font-bold">{inv.supplier}</td>
                        <td className={`px-4 py-2 ${mutedText}`}>{inv.paymentType}</td>
                        <td className="px-4 py-2 text-right font-mono">S/ {(inv.taxableOperation || 0).toFixed(2)}</td>
                        <td className="px-4 py-2 text-right font-mono">S/ {(inv.unaffectedOperation || 0).toFixed(2)}</td>
                        <td className="px-4 py-2 text-right font-mono">S/ {(inv.taxes || 0).toFixed(2)}</td>
                        <td className="px-4 py-2 text-right font-mono font-black text-emerald-500">
                          S/ {(inv.total || 0).toFixed(2)}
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

      {/* Editor completo inline cuando el usuario quiere configurar Lead Time / Vida útil directo desde el reporte */}
      {editingIngredient && (
        <IngredientFullEditorModal
          ingredient={editingIngredient}
          categories={ingredientCategories}
          suppliers={suppliers}
          detailedInvoices={detailedInvoices}
          purchases={purchases}
          isLight={isLight}
          onClose={() => setEditingIngredient(null)}
          onSave={updated => {
            updateIngredient(updated);
            setEditingIngredient(null);
          }}
        />
      )}
    </div>
  );
};
