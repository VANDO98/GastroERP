/**
 * Catálogo N° 03 SUNAT — Códigos de Unidad de Medida oficiales aceptados por APISUNAT v3.
 */
export const SUNAT_UNIT_WHITELIST = [
  'NIU', // Unidad (bienes)
  'ZZ',  // Unidad (servicios)
  'KGM', // Kilogramo
  'GRM', // Gramo
  'MGM', // Miligramo
  'LTR', // Litro
  'MLT', // Mililitro
  'ONZ', // Onza
  'BJ',  // Balde
  'BG',  // Bolsa
  'BO',  // Botella
  'BX',  // Caja
  'CA',  // Lata
  'PK',  // Paquete
  'CJ',  // Cono
  'KT',  // Kit
  'SET', // Juego / Set
  'C62', // Pieza / Unidad genérica UBL
  'DZN', // Docena
  'CEN', // Ciento de unidades
  'MLL', // Millar
  'GLL', // Galón US (3.7843 L)
  'GLI'  // Galón inglés (4.545956 L)
] as const;

export type SunatUnitCode = (typeof SUNAT_UNIT_WHITELIST)[number];

const WHITELIST_SET = new Set<string>(SUNAT_UNIT_WHITELIST);

const UNIT_ALIAS_MAP: Record<string, SunatUnitCode> = {
  und: 'NIU',
  u: 'NIU',
  unidad: 'NIU',
  unidades: 'NIU',
  pza: 'NIU',
  pieza: 'NIU',
  piezas: 'NIU',
  srv: 'ZZ',
  serv: 'ZZ',
  servicio: 'ZZ',
  servicios: 'ZZ',
  kg: 'KGM',
  kilo: 'KGM',
  kilos: 'KGM',
  kilogramo: 'KGM',
  kilogramos: 'KGM',
  g: 'GRM',
  gr: 'GRM',
  gramo: 'GRM',
  gramos: 'GRM',
  mg: 'MGM',
  miligramo: 'MGM',
  miligramos: 'MGM',
  l: 'LTR',
  lt: 'LTR',
  lts: 'LTR',
  litro: 'LTR',
  litros: 'LTR',
  ml: 'MLT',
  mililitro: 'MLT',
  mililitros: 'MLT',
  oz: 'ONZ',
  onza: 'ONZ',
  onzas: 'ONZ',
  balde: 'BJ',
  baldes: 'BJ',
  bolsa: 'BG',
  bolsas: 'BG',
  botella: 'BO',
  botellas: 'BO',
  caja: 'BX',
  cajas: 'BX',
  lata: 'CA',
  latas: 'CA',
  paquete: 'PK',
  paquetes: 'PK',
  paq: 'PK',
  cono: 'CJ',
  conos: 'CJ',
  kit: 'KT',
  kits: 'KT',
  set: 'SET',
  sets: 'SET',
  juego: 'SET',
  juegos: 'SET',
  docena: 'DZN',
  docenas: 'DZN',
  doc: 'DZN',
  ciento: 'CEN',
  cientos: 'CEN',
  millar: 'MLL',
  millares: 'MLL',
  galon: 'GLL',
  galones: 'GLL',
  gal: 'GLL',
  'galon ingles': 'GLI',
  'galon imperial': 'GLI'
};

export class InvalidSunatUnitError extends Error {
  readonly status = 400;
  readonly code = 'INVALID_SUNAT_UNIT';

  constructor(message: string) {
    super(message);
    this.name = 'InvalidSunatUnitError';
  }
}

/**
 * Traduce códigos oficiales y alias comunes al Catálogo 03 SUNAT.
 * Nunca convierte strings desconocidos a 'NIU': lanza `InvalidSunatUnitError`.
 * Solo usa 'NIU' cuando el campo está vacío/omiso y `defaultWhenEmpty !== false`.
 */
export function normalizeSunatUnitCode(
  raw: unknown,
  opts: { defaultWhenEmpty?: boolean } = {}
): SunatUnitCode {
  const defaultWhenEmpty = opts.defaultWhenEmpty !== false;
  const trimmed = raw === undefined || raw === null ? '' : String(raw).trim();

  if (!trimmed) {
    if (defaultWhenEmpty) return 'NIU';
    throw new InvalidSunatUnitError(
      'La unidad de medida SUNAT es obligatoria y no puede estar vacía.'
    );
  }

  const upper = trimmed.toUpperCase();
  if (WHITELIST_SET.has(upper)) {
    return upper as SunatUnitCode;
  }

  const normalizedAlias = trimmed
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ');

  const mapped = UNIT_ALIAS_MAP[normalizedAlias];
  if (mapped) {
    return mapped;
  }

  throw new InvalidSunatUnitError(
    `Unidad de medida "${trimmed}" no válida para Catálogo 03 SUNAT. Códigos permitidos: ${SUNAT_UNIT_WHITELIST.join(', ')}.`
  );
}
