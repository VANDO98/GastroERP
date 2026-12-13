import type { ServingOptionConfig, ServingVisualKind } from '../types';
import type { CupSizeOption } from './colorfigures/figures';

export type ResolvedServingKind = Exclude<ServingVisualKind, 'auto'>;

function normalizeText(value: string): string {
  return String(value || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

/**
 * Devuelve el multiplicador efectivo sobre insumos comestibles de la presentación (default 1).
 */
export function getEffectiveBomMultiplier(
  serving?: { bomMultiplier?: number } | null
): number {
  const mult = Number(serving?.bomMultiplier);
  return Number.isFinite(mult) && mult > 0 ? mult : 1;
}

/**
 * Reconoce el tipo visual de recipiente o empaque a partir del nombre o selección explícita.
 */
export function detectServingKind(
  name: string,
  visualKind?: ServingVisualKind
): ResolvedServingKind {
  if (visualKind && visualKind !== 'auto') {
    return visualKind;
  }
  const s = normalizeText(name);
  if (
    /\b(llevar|rappi|pedidosya|delivery|bolsa|taper|caja|takeout|empaque)\b/.test(s)
  ) {
    return 'llevar';
  }
  if (
    /\b(jarra|litro|litros|lt|medio\s*l|botella|pitchel)\b/.test(s) ||
    /\b\d+(?:[.,]\d+)?\s*l\b/.test(s) ||
    /\b1\s*\/\s*2\b/.test(s)
  ) {
    return 'jarra';
  }
  if (/\b(plato|fuente|bandeja|bowl|tazon|salon|mesa)\b/.test(s)) {
    return 'plato';
  }
  return 'vaso';
}

export function getServingEmoji(name: string, visualKind?: ServingVisualKind): string {
  const kind = detectServingKind(name, visualKind);
  if (kind === 'llevar') return '🛍️';
  if (kind === 'jarra') return '🫗';
  if (kind === 'plato') return '🍽️';
  return '🥤';
}

/**
 * Genera una etiqueta corta única y legible dentro del dibujo Colorfigures.
 */
export function getServingShortLabel(
  name: string,
  kind: ResolvedServingKind
): string {
  const s = normalizeText(name);

  // Fracciones y litros para jarras / botellas
  if (/\b1\s*\/\s*2\b|medio\s*(litro|lt|l)|\b0[.,]5\s*(lt|l)\b|\b500\s*ml\b/.test(s)) {
    return '½L';
  }
  const literMatch = s.match(/\b(\d+(?:[.,]\d+)?)\s*(?:litros|litro|lt|l)\b/);
  if (literMatch) {
    const cleanNum = literMatch[1].replace(',', '.');
    return `${cleanNum}L`;
  }

  // Onzas / mililitros para vasos
  const ozMatch = s.match(/\b(\d{1,2})\s*oz\b/);
  if (ozMatch) return ozMatch[1];
  if (/\b16\b/.test(s)) return '16';
  if (/\b12\b/.test(s)) return '12';
  if (/\b20\b/.test(s)) return '20';
  if (/\b8\b/.test(s)) return '8';

  if (kind === 'llevar') {
    if (s.includes('rappi')) return 'RP';
    return 'LL';
  }
  if (kind === 'jarra') return 'JR';
  if (kind === 'plato') return 'PL';

  if (/\b(xl|extra|familiar)\b/.test(s)) return 'XL';
  if (/\b(grande|gde)\b/.test(s)) return 'G';
  if (/\b(mediano|mediana|med)\b/.test(s)) return 'M';
  if (/\b(pequeno|pequena|chico|chica)\b/.test(s)) return 'P';
  if (/\bvaso\b/.test(s)) return 'VS';

  const compact = s.replace(/[^a-z0-9]/g, '').slice(0, 2).toUpperCase();
  return compact || 'VS';
}

function inferSemanticWeight(name: string, kind: ResolvedServingKind): number {
  const s = normalizeText(name);
  if (kind === 'jarra') {
    if (/\b1\s*\/\s*2\b|medio|\b0[.,]5\b|\b500\s*ml\b/.test(s)) return 1.06;
    const literMatch = s.match(/\b(\d+(?:[.,]\d+)?)\s*(?:litros|litro|lt|l)\b/);
    if (literMatch) {
      const liters = parseFloat(literMatch[1].replace(',', '.'));
      if (liters >= 1.5) return 1.28;
      if (liters >= 1) return 1.22;
    }
    return 1.15;
  }
  if (kind === 'llevar') {
    return 0.94;
  }
  if (kind === 'plato') {
    if (/\b(fuente|familiar|grande)\b/.test(s)) return 1.12;
    return 0.96;
  }
  // Vaso
  if (/\b8\s*oz\b|\bchico\b|\bpequeno\b/.test(s)) return 0.78;
  if (/\b20\s*oz\b|\bxl\b/.test(s)) return 1.12;
  if (/\b16\s*oz\b|\bgrande\b/.test(s)) return 1.04;
  if (/\b12\s*oz\b|\bmediano\b/.test(s)) return 0.9;
  return 0.88;
}

/**
 * Calcula la escala proporcional del dibujo según bomMultiplier o tamaño nominal.
 */
export function computeServingScale(
  srv: ServingOptionConfig,
  kind: ResolvedServingKind,
  allOptions: ServingOptionConfig[]
): number {
  const hasCustomMult = allOptions.some(opt => getEffectiveBomMultiplier(opt) !== 1);
  if (hasCustomMult) {
    const mult = getEffectiveBomMultiplier(srv);
    if (mult === 1) {
      return kind === 'llevar' ? 0.92 : kind === 'plato' ? 0.94 : 0.86;
    }
    const scaled = 0.86 + Math.log2(Math.max(0.5, mult)) * 0.22;
    return Number(Math.max(0.76, Math.min(1.26, scaled)).toFixed(2));
  }
  return inferSemanticWeight(srv.name, kind);
}

/**
 * Construye hasta 5 opciones visuales para el componente ColorFigure `cupSizes`.
 */
export function buildCupSizeOptions(servingOptions: ServingOptionConfig[]): CupSizeOption[] {
  const slice = servingOptions.slice(0, 5);
  return slice.map(srv => {
    const kind = detectServingKind(srv.name, srv.visualKind);
    return {
      id: srv.id,
      shortLabel: getServingShortLabel(srv.name, kind),
      scale: computeServingScale(srv, kind, slice),
      kind
    };
  });
}
