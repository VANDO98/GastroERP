import { normalizeSunatUnitCode } from './sunatUnits.js';
import type {
  CalculatedCpeItem,
  CalculatedCpeTotals,
  FiscalDocType,
  StandardCpeItemInput,
  TaxAffectationCode
} from './types.js';

export function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export function round6(n: number): number {
  return Math.round((n + Number.EPSILON) * 1_000_000) / 1_000_000;
}

export function normalizeIgvRate(igvRate: number): number {
  if (!Number.isFinite(igvRate)) return 0.18;
  if (igvRate <= 0.0001) return 0;
  if (Math.abs(igvRate - 0.105) < 0.0005) return 0.105;
  if (Math.abs(igvRate - 0.1) < 0.0005) return 0.1;
  return 0.18;
}

function taxNameForAffectation(code: TaxAffectationCode): 'IGV' | 'EXO' | 'INA' | 'GRA' {
  switch (code) {
    case '20':
      return 'EXO';
    case '30':
      return 'INA';
    case '21':
      return 'GRA';
    case '10':
    default:
      return 'IGV';
  }
}

/**
 * Convierte ítems con precio final (IGV incluido) hacia valor unitario sin IGV,
 * base imponible total e IGV total según tasa configurada (0 NRUS, 0.105 MYPE 2026 o 0.18 general)
 * y tipo de afectación SUNAT por ítem (10 Gravado, 20 Exonerado, 30 Inafecto, 21 Gratuito).
 */
export function calculateCpeTotals(
  rawItems: StandardCpeItemInput[],
  igvRate: number,
  globalDiscountAmount: number = 0
): CalculatedCpeTotals {
  const rate = normalizeIgvRate(igvRate);
  const factor = 1 + rate;

  if (!Array.isArray(rawItems) || rawItems.length === 0) {
    return {
      igvRate: rate,
      taxableAmount: 0,
      exemptAmount: 0,
      unaffectedAmount: 0,
      freeAmount: 0,
      igvAmount: 0,
      totalAmount: 0,
      items: []
    };
  }

  const items: CalculatedCpeItem[] = rawItems.map((it, idx) => {
    const qty = Number(it.quantity) > 0 ? Number(it.quantity) : 1;
    const affectation: TaxAffectationCode =
      it.taxAffectation && ['10', '20', '30', '21'].includes(it.taxAffectation)
        ? it.taxAffectation
        : '10';
    const taxName = taxNameForAffectation(affectation);
    const isTaxed = affectation === '10';
    const itemFactor = isTaxed ? factor : 1;

    const rawLineTotal =
      it.lineTotalWithIgv !== undefined && Number.isFinite(Number(it.lineTotalWithIgv))
        ? Number(it.lineTotalWithIgv)
        : qty * Number(it.unitPriceWithIgv || 0);
    const lineItemDiscount = round2(Math.max(0, Number(it.itemDiscountAmount || 0)));
    const grossLine = round2(Math.max(0, rawLineTotal));
    const netPayableLine = affectation === '21' ? 0 : round2(Math.max(0, grossLine - lineItemDiscount));

    const lineTaxableAmount = affectation === '10' ? round2(netPayableLine / itemFactor) : affectation === '21' ? 0 : netPayableLine;
    const lineIgvAmount = affectation === '10' ? round2(netPayableLine - lineTaxableAmount) : 0;
    const refTotalForUnit = affectation === '21' ? grossLine : round2(Math.max(0, grossLine));
    const unitValueWithoutIgv = qty > 0 ? round6(refTotalForUnit / (itemFactor * qty)) : 0;
    const unitPriceWithIgv = qty > 0 ? round2(netPayableLine / qty) : 0;

    return {
      code: String(it.code || `ITEM-${idx + 1}`).trim() || `ITEM-${idx + 1}`,
      description: (String(it.description || '').trim() || 'Producto').slice(0, 250),
      quantity: qty,
      unitCode: normalizeSunatUnitCode(it.unitCode, { defaultWhenEmpty: true }),
      taxAffectation: affectation,
      taxName,
      effectiveIgvRate: isTaxed ? rate : 0,
      unitValueWithoutIgv,
      unitPriceWithIgv,
      lineTaxableAmount,
      lineIgvAmount,
      lineTotalWithIgv: affectation === '21' ? grossLine : netPayableLine,
      ...(lineItemDiscount > 0
        ? { itemDiscountAmount: lineItemDiscount, itemDiscountCode: it.itemDiscountCode || '01' }
        : {})
    };
  });

  const taxedPayable = round2(
    items.filter(it => it.taxAffectation === '10').reduce((acc, it) => acc + it.lineTotalWithIgv, 0)
  );
  const exemptAmount = round2(
    items.filter(it => it.taxAffectation === '20').reduce((acc, it) => acc + it.lineTotalWithIgv, 0)
  );
  const unaffectedAmount = round2(
    items.filter(it => it.taxAffectation === '30').reduce((acc, it) => acc + it.lineTotalWithIgv, 0)
  );
  const freeAmount = round2(
    items.filter(it => it.taxAffectation === '21').reduce((acc, it) => acc + it.lineTotalWithIgv, 0)
  );

  const payableBeforeGlobalDiscount = round2(taxedPayable + exemptAmount + unaffectedAmount);
  const cleanDiscount = round2(
    Math.min(payableBeforeGlobalDiscount, Math.max(0, Number(globalDiscountAmount) || 0))
  );
  const totalAmount = round2(Math.max(0, payableBeforeGlobalDiscount - cleanDiscount));
  const taxableAmount = round2(taxedPayable / factor);
  const igvAmount = round2(taxedPayable - taxableAmount);

  // Ajustar diferencia de redondeo sobre la última línea gravada positiva
  const sumTaxedLinesBase = round2(
    items.filter(it => it.taxAffectation === '10').reduce((acc, it) => acc + it.lineTaxableAmount, 0)
  );
  const diffTaxable = round2(taxableAmount - sumTaxedLinesBase);
  if (Math.abs(diffTaxable) >= 0.01) {
    let targetIdx = -1;
    for (let i = items.length - 1; i >= 0; i--) {
      if (items[i].taxAffectation === '10' && items[i].lineTotalWithIgv > 0) {
        targetIdx = i;
        break;
      }
    }
    if (targetIdx >= 0) {
      const target = items[targetIdx];
      const adjustedTaxable = round2(target.lineTaxableAmount + diffTaxable);
      if (adjustedTaxable >= 0 && adjustedTaxable <= target.lineTotalWithIgv) {
        target.lineTaxableAmount = adjustedTaxable;
        target.lineIgvAmount = round2(target.lineTotalWithIgv - adjustedTaxable);
        if (!target.itemDiscountAmount) {
          target.unitValueWithoutIgv = target.quantity > 0 ? round6(adjustedTaxable / target.quantity) : 0;
        }
      }
    }
  }

  return {
    igvRate: rate,
    taxableAmount,
    exemptAmount,
    unaffectedAmount,
    freeAmount,
    igvAmount,
    totalAmount,
    ...(cleanDiscount > 0 ? { globalDiscountAmount: cleanDiscount, globalDiscountCode: '03' as const } : {}),
    items
  };
}

export function buildSunatQrString(params: {
  ruc: string;
  docType: FiscalDocType;
  series: string;
  correlative: number;
  igvAmount: number;
  totalAmount: number;
  issueDate: string;
  customerDocType: string;
  customerDocNumber: string;
  hashCode?: string;
}): string {
  return [
    params.ruc || '00000000000',
    params.docType,
    params.series,
    String(params.correlative).padStart(6, '0'),
    params.igvAmount.toFixed(2),
    params.totalAmount.toFixed(2),
    params.issueDate,
    params.customerDocType || '0',
    params.customerDocNumber || '00000000',
    params.hashCode || ''
  ].join('|');
}
