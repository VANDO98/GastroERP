import {
  B_H,
  CERAMIC,
  CLEAR,
  DARK,
  GOLD,
  INK,
  METAL,
  PAPER,
  POP_M,
  WOOD,
  castShadow,
  ellUV,
  ink,
  lerp,
  matOf,
  mix,
  on,
  onFront,
  pd,
  PZ,
  rod,
  shape,
  slab,
  slabPts,
  tag,
  tone,
  toneI,
  turned,
  turnedPts,
  uiBoard,
  uiDisc,
  uiLabel,
  uiPal,
  uiShadow,
  uiText,
  uiWire,
  uiPawn,
  upright,
  type FigureDef,
  type Palette,
  type Vec2,
  type Vec3
} from './engine';

const E = Math.SQRT1_2;
const atRow = (d: number, n = 0): Vec2 => [d * E + n * E, -d * E + n * E];
const ring = (x: number, y: number, r: number, z: number, n = 32): Vec3[] =>
  on(PZ(z), ellUV(x, y, r, r, n));

const mixPal = (a: Palette, b: Palette, t: number): Palette => ({
  l: mix(a.l, b.l, t),
  m: mix(a.m, b.m, t),
  d: mix(a.d, b.d, t)
});

const lum = (c: string): number =>
  [1, 3, 5].reduce(
    (acc, i, j) => acc + parseInt(c.substring(i, i + 2), 16) * [0.3, 0.59, 0.11][j],
    0
  );
const onColor = (c: string): string => (lum(c) > 135 ? INK : '#fffdf6');

/* ============================================================
   1. Vaso de Food Cost por Capas (RecipesModule)
   ============================================================ */
export interface FoodCostLayer {
  label: string;
  cost: number;
  pct: number; // 0..100 respecto al total de referencia
  color: string;
}

export interface FoodCostCupData {
  layers: FoodCostLayer[];
  marginPct: number;
  foodCostPct: number;
  price: number;
  totalCost: number;
  xray: boolean;
  showLabels: boolean;
  isSubrecipe: boolean;
}

export const foodCostCupFigure: FigureDef<FoodCostCupData> = {
  id: 'foodCostCup',
  name: 'Vaso Food Cost',
  palette: 'tomato',
  size: [142, 122, 112],
  defaultData: {
    layers: [
      { label: 'Fruta Base', cost: 2.4, pct: 20, color: '#ef6a4c' },
      { label: 'Lácteo / Hielo', cost: 1.1, pct: 9, color: '#f4b829' },
      { label: 'Empaque', cost: 0.4, pct: 3, color: '#5a79c2' }
    ],
    marginPct: 68,
    foodCostPct: 32,
    price: 12,
    totalCost: 3.9,
    xray: true,
    showLabels: true,
    isSubrecipe: false
  },
  scene({ m, data }) {
    const W = 138;
    const D = 120;
    const CX = 50;
    const CY = 60;
    const Z0 = B_H + 1;
    const CUP_H = 68;
    const R0 = 15;
    const R1 = 21.5;
    const rAt = (t: number) => lerp(R0, R1, t);
    const zAt = (t: number) => Z0 + CUP_H * t;

    let s = uiBoard(W, D, 7);
    s += uiShadow(W, D, turnedPts(CX, CY, [[R0, Z0], [R1, Z0 + CUP_H + 10]], 16), 7);
    s += uiShadow(W, D, slabPts(94, 14, 126, 52, B_H, B_H + 14, 3), 7);

    // Posavasos bajo el vaso
    s += shape(ring(CX, CY, R0 + 6, B_H + 0.04, 36), mix('#fffdf6', m.l, 0.35), 1);

    // Base sólida del vaso
    s += turned(
      CX,
      CY,
      [
        [R0 - 0.5, B_H],
        [R0, Z0]
      ],
      CERAMIC,
      upright,
      1.6,
      28
    );

    const layers = data.layers.length > 0
      ? data.layers
      : [{ label: 'Sin BOM', cost: 0, pct: 0, color: '#d6cfbf' }];

    // Normalizar altura total de capas dentro del vaso (0..1)
    const sumPct = layers.reduce((acc, l) => acc + Math.max(0, l.pct), 0);
    const maxScale = data.isSubrecipe ? Math.max(sumPct, 1) : Math.max(100, sumPct);

    let cursor = 0;
    const tagAnchors: Array<{ pos: Vec3; label: string; dx: number; dy: number; active: boolean }> = [];
    const shortName = (txt: string) => (txt.length > 12 ? txt.slice(0, 11).trimEnd() + '.' : txt);

    if (data.xray) {
      // Modo Rayos X: cada capa del BOM se dibuja como un disco/banda volumétrica apilada
      layers.forEach((layer, idx) => {
        const frac = Math.max(0.035, layer.pct / maxScale);
        const t0 = cursor;
        const t1 = Math.min(0.98, cursor + frac);
        cursor = t1;
        if (t1 <= t0) return;

        const mat = matOf(layer.color);
        const rr0 = rAt(t0) - 1.1;
        const rr1 = rAt(t1) - 1.1;
        const zz0 = zAt(t0);
        const zz1 = zAt(t1);
        s += turned(CX, CY, [[rr0, zz0], [rr1, zz1]], mat, upright, 1.4, 32);

        if (data.isSubrecipe && idx === 0) {
          const midT = (t0 + t1) / 2;
          const midR = rAt(midT) - 0.8;
          const ang = -Math.PI * 0.25;
          tagAnchors.push({
            pos: [CX + Math.cos(ang) * midR, CY + Math.sin(ang) * midR, zAt(midT)],
            label: `${shortName(layer.label)} S/${layer.cost.toFixed(2)}`,
            dx: 48,
            dy: -22,
            active: true
          });
        }
      });

      if (!data.isSubrecipe && cursor > 0.01 && data.price > 0) {
        const costMidT = Math.max(0.04, cursor * 0.5);
        const costMidR = rAt(costMidT) - 0.8;
        const ang = -Math.PI * 0.25;
        tagAnchors.push({
          pos: [CX + Math.cos(ang) * costMidR, CY + Math.sin(ang) * costMidR, zAt(costMidT)],
          label: `COSTO ${Math.round(data.foodCostPct)}%`,
          dx: 48,
          dy: -26,
          active: true
        });
      }

      // Capa superior: Margen Bruto restante si es producto de carta
      if (!data.isSubrecipe && cursor < 0.97) {
        const marginColor =
          data.foodCostPct <= 30
            ? '#93d3b0'
            : data.foodCostPct <= 45
            ? '#f4e6a8'
            : '#f3a6bb';
        const marginMat = matOf(marginColor);
        const zz0 = zAt(cursor);
        const zz1 = zAt(0.98);
        s += `<g opacity="0.65">${turned(
          CX,
          CY,
          [
            [rAt(cursor) - 1.2, zz0],
            [rAt(0.98) - 1.2, zz1]
          ],
          marginMat,
          upright,
          1.1,
          32
        )}</g>`;
        if (data.showLabels && data.price > 0) {
          tagAnchors.push({
            pos: [CX - rAt(0.82) * 0.65, CY + rAt(0.82) * 0.65, zAt(0.82)],
            label: `MARGEN ${Math.max(0, Math.round(data.marginPct))}%`,
            dx: -48,
            dy: -14,
            active: false
          });
        }
      }

      // Contorno translúcido exterior del vaso (efecto Rayos X)
      s += `<g opacity="0.22">${turned(
        CX,
        CY,
        [
          [R0, Z0],
          [R1, Z0 + CUP_H]
        ],
        CLEAR,
        upright,
        1.2,
        36
      )}</g>`;
      s += ink(pd(ring(CX, CY, R1, Z0 + CUP_H, 36)), 1.5);
    } else {
      // Modo cerrado: vaso con su manga del color de marca y una ventana frontal limpia
      s += turned(
        CX,
        CY,
        [
          [R0, Z0],
          [R1, Z0 + CUP_H]
        ],
        PAPER,
        upright,
        2.0,
        36
      );
      s += turned(
        CX,
        CY,
        [
          [lerp(R0, R1, 0.25) + 0.3, zAt(0.25)],
          [lerp(R0, R1, 0.72) + 0.3, zAt(0.72)]
        ],
        m,
        upright,
        1.5,
        36
      );
      s += shape(ring(CX, CY, R1 - 1.4, Z0 + CUP_H, 32), layers[0].color, 0.8);
    }

    // Tapa tipo domo y sorbete
    const lidZ = Z0 + CUP_H;
    s += turned(
      CX,
      CY,
      [
        [R1 + 1.2, lidZ],
        [R1 + 1.4, lidZ + 2.8],
        [R1 - 1.8, lidZ + 5],
        [R1 - 6, lidZ + 8]
      ],
      CERAMIC,
      upright,
      1.6,
      36
    );
    s += rod([CX + 2, CY - 2, lidZ + 6], [CX + 10, CY - 12, lidZ + 26], 1.5, m, toneI, 1.1);

    // Placa KPI lateral en el tablero
    const fcVal = data.isSubrecipe ? 'BASE' : `${Math.round(data.foodCostPct)}%`;
    const badgeColor = data.isSubrecipe
      ? '#8c6bb5'
      : data.foodCostPct <= 30
      ? '#43c25c'
      : data.foodCostPct <= 45
      ? '#f2b431'
      : '#e2483d';

    s += slab(94, 14, 126, 52, B_H, B_H + 14, 3, CERAMIC, toneI, 1.8);
    const topMap = (u: number, v: number): Vec3 => [124 - v, 50 - u, B_H + 14.05];
    s += uiText(topMap, 18, 22, data.isSubrecipe ? 'COSTO' : 'FOOD COST', 5.2, '#5c5548', 800);
    s += uiLabel(topMap, 3, 4, 33, 17, fcVal, {
      size: 10.5,
      fill: badgeColor,
      col: onColor(badgeColor),
      r: 2.2,
      w: 0.9
    });

    // Etiquetas Rayos X (si está activado)
    if (data.xray && data.showLabels) {
      tagAnchors.forEach(a => {
        s += tag(a.pos, a.dx, a.dy, a.label.toUpperCase(), a.active, m.l, 1);
      });
    }

    return s;
  }
};

/* ============================================================
   2. Licuadora-Temporizador KDS (KdsModule)
   ============================================================ */
export interface BlenderTimerData {
  elapsedSec: number;
  status: 'idle' | 'ok' | 'warning' | 'late';
  itemCount: number;
  usesPulp: boolean;
}

export const blenderTimerFigure: FigureDef<BlenderTimerData> = {
  id: 'blenderTimer',
  name: 'Licuadora KDS',
  palette: 'tomato',
  size: [122, 118, 102],
  defaultData: {
    elapsedSec: 45,
    status: 'ok',
    itemCount: 2,
    usesPulp: false
  },
  scene({ p, T, m, data }) {
    const W = 118;
    const D = 116;
    const CX = 48;
    const CY = 58;
    const progress = Math.max(0, Math.min(1, p));
    const lamps = data.status === 'idle' ? 0 : Math.min(5, Math.max(1, Math.ceil(progress * 5)));
    const shake = data.status === 'late' ? 1.8 * Math.abs(Math.sin(T * 14)) : 0;

    const bodyPal: Palette =
      data.status === 'late'
        ? POP_M
        : data.status === 'warning'
        ? GOLD
        : data.status === 'idle'
        ? CERAMIC
        : m;

    let s = uiBoard(W, D, 7);
    s += uiShadow(W, D, slabPts(26, 36, 70, 80, B_H, B_H + 22, 5), 7);
    s += uiShadow(W, D, turnedPts(CX, CY, [[14, B_H + 22], [18, B_H + 68]], 16), 7);
    s += uiShadow(W, D, slabPts(84, 16, 108, 66, B_H, B_H + 4, 2), 7);

    // Base motor
    s += slab(26, 36, 70, 80, B_H, B_H + 22, 6, bodyPal, tone, 2.2);

    // Panel frontal de control en la base
    const fr = onFront(70.08, 76, B_H + 4);
    s += uiDisc(fr, 18, 9, 4.4, '#fffdf6', 0.9);
    s += uiDisc(fr, 18, 9, 2.0, data.status === 'idle' ? '#a8a290' : '#43c25c', 0.5);
    s += uiText(
      fr,
      18,
      2.2,
      data.status === 'idle' ? 'LISTO' : `${data.itemCount} IT`,
      4.5,
      onColor(bodyPal.l),
      800
    );

    // Acople metálico
    s += turned(
      CX,
      CY,
      [
        [13, B_H + 22],
        [13, B_H + 24.5],
        [11, B_H + 27]
      ],
      METAL,
      upright,
      1.6,
      28
    );

    // Jarra exterior y líquido interior
    const J0 = B_H + 27;
    const J1 = B_H + 67;
    const liquidLevel = data.status === 'idle' ? 0.12 : lerp(0.32, 0.78, Math.min(1, data.itemCount / 4));
    const liqZ = lerp(J0 + 2, J1 - 4, liquidLevel) + (data.status === 'idle' ? 0 : Math.sin(T * 6) * 0.9);
    const liqColor = data.usesPulp ? '#a569bd' : data.status === 'late' ? '#ef6a4c' : '#f4b829';

    // Asa de la jarra
    s += uiWire(
      [
        [CX - 11, CY + 11, J1 - 6],
        [CX - 18, CY + 18, J1 - 8],
        [CX - 17, CY + 17, J0 + 10],
        [CX - 9, CY + 9, J0 + 8]
      ],
      2.1,
      DARK
    );

    // Líquido interior
    if (data.status !== 'idle') {
      s += turned(
        CX,
        CY,
        [
          [11.2, J0 + 1.5],
          [lerp(11.2, 16.5, liquidLevel), liqZ]
        ],
        matOf(liqColor),
        upright,
        1.2,
        28
      );
      if (data.usesPulp) {
        s += shape(ring(CX - 2, CY + 2, 4, liqZ + 0.1, 16), '#e8d6f5', 0.7);
      }
    }

    // Paredes de vidrio (translúcido sutil)
    s += `<g opacity="0.48">${turned(
      CX,
      CY,
      [
        [12.5, J0],
        [17.8, J1]
      ],
      CLEAR,
      upright,
      1.7,
      32
    )}</g>`;
    s += ink(pd(ring(CX, CY, 17.8, J1, 32)), 1.4);

    // Tapa que vibra en estado urgente
    s += turned(
      CX,
      CY,
      [
        [18.6, J1 + shake],
        [18.6, J1 + 2.5 + shake],
        [14.5, J1 + 4.5 + shake],
        [6, J1 + 5.5 + shake]
      ],
      DARK,
      upright,
      1.8,
      32
    );
    s += turned(
      CX,
      CY,
      [
        [5.8, J1 + 5.5 + shake],
        [5.8, J1 + 9 + shake]
      ],
      CERAMIC,
      upright,
      1.3,
      20
    );

    // Regleta semafórica de 5 LEDs en el borde delantero del tablero
    s += slab(86, 16, 108, 96, B_H, B_H + 3.2, 3, CERAMIC, toneI, 1.7);
    const rm = (u: number, v: number): Vec3 => [106 - v, 94 - u, B_H + 3.25];
    for (let i = 0; i < 5; i++) {
      const active = i < lamps;
      const ledColor = !active
        ? '#e4dfd1'
        : i >= 4
        ? '#e2483d'
        : i >= 3
        ? '#f2b431'
        : '#43c25c';
      s += uiDisc(rm, 10 + i * 14, 9, 4.8, ledColor, 0.9);
    }

    return s;
  }
};

/* ============================================================
   3. Mesa Isométrica / Bolsa Para Llevar (PosModule Salón)
   ============================================================ */
export interface SodaTableData {
  status: 'libre' | 'en_toma' | 'en_preparacion' | 'por_cobrar';
  itemCount: number;
  capacity: number;
  isTakeout: boolean;
}

export const sodaTableFigure: FigureDef<SodaTableData> = {
  id: 'sodaTable',
  name: 'Mesa Salón',
  palette: 'tomato',
  size: [110, 110, 44],
  defaultData: {
    status: 'libre',
    itemCount: 0,
    capacity: 4,
    isTakeout: false
  },
  scene({ m, data }) {
    if (data.isTakeout) {
      // Bolsa kraft para llevar + vasitos según cantidad de ítems
      const KRAFT: Palette = { l: '#e2bd85', m: '#c49a5f', d: '#926d3a' };
      const cups = Math.min(3, Math.max(data.status === 'libre' ? 0 : 1, data.itemCount));
      let s = castShadow(slabPts(-18, -12, 10, 18, 0, 34, 2), 0);
      s += slab(-18, -12, 10, 18, 0, 32, 2, KRAFT, tone, 2.0);
      s += uiWire(
        [
          [-10, -2, 32],
          [-10, -2, 40],
          [-2, 8, 40],
          [-2, 8, 32]
        ],
        1.4,
        KRAFT
      );
      const cupPos: Vec2[] = [
        [20, 12],
        [24, -6],
        [12, -20]
      ];
      for (let i = 0; i < cups; i++) {
        const [cx, cy] = cupPos[i];
        s += castShadow(turnedPts(cx, cy, [[6, 0], [8, 22]], 14), 0);
        s += turned(cx, cy, [[5.5, 0], [7.5, 19]], PAPER, upright, 1.5, 24);
        s += turned(cx, cy, [[8, 19], [8, 21.5]], m, upright, 1.3, 24);
        s += rod([cx + 1, cy - 1, 21.5], [cx + 4, cy - 5, 29], 0.9, m, toneI, 0.9);
      }
      return s;
    }

    const COL = ['#3f8f63', '#f4b829', '#ef6a4c', '#5a82c6'];
    const R = 31;
    const seat: Vec2[] = [
      [-E * R, -E * R],
      [-E * R, E * R],
      [E * R, -E * R],
      [E * R, E * R]
    ];
    const cupAt: Vec2[] = [
      [-E * 11, -E * 11],
      [-E * 11, E * 11],
      [E * 11, -E * 11],
      [E * 11, E * 11]
    ];

    const occupiedCount =
      data.status === 'libre'
        ? 0
        : Math.min(4, Math.max(1, data.capacity || 2));
    const cupsCount =
      data.status === 'libre' ? 0 : Math.min(4, Math.max(1, data.itemCount));

    const matColor =
      data.status === 'en_preparacion'
        ? '#38bdf8'
        : data.status === 'por_cobrar'
        ? '#a855f7'
        : data.status === 'en_toma'
        ? '#f4b829'
        : '#43c25c';

    let s = castShadow(turnedPts(0, 0, [[20, 0], [20, 19]], 14), 0);
    seat.forEach(([x, y], i) => {
      if (i < occupiedCount) {
        s += castShadow(turnedPts(x, y, [[7, 0], [4, 20]], 12), 0);
      }
    });

    const drawSeat = (i: number) =>
      i < occupiedCount
        ? uiPawn(seat[i][0], seat[i][1], 0, 1.22, uiPal(COL[i]), 16)
        : `<path d="${pd(ring(seat[i][0], seat[i][1], 8, 0.02, 18))}" fill="none" stroke="${INK}" stroke-width=".9" stroke-dasharray="2.4 2.4" opacity="0.5"/>`;

    s += drawSeat(0) + drawSeat(1) + drawSeat(2);
    s +=
      turned(0, 0, [[9, 0], [4, 2.4], [3, 16]], DARK, upright, 1.5, 18) +
      turned(0, 0, [[21, 16], [21, 19]], WOOD, upright, 1.9, 18);
    s += shape(ring(0, 0, 16.5, 19.04, 18), mix('#fffdf6', matColor, 0.38), 0.9);

    for (let i = 0; i < cupsCount; i++) {
      const [cx, cy] = cupAt[i];
      const cupFill = i === 0 ? m.l : COL[i % COL.length];
      s +=
        turned(cx, cy, [[2.6, 19], [3.6, 25]], CERAMIC, upright, 1.1, 16) +
        shape(ring(cx, cy, 2.8, 25.02, 14), cupFill, 0.6);
    }

    if (data.status === 'por_cobrar') {
      s += turned(8, -2, [[3.2, 19.1], [3.2, 23.2]], GOLD, upright, 1.1, 16);
    }

    s += drawSeat(3);
    return s;
  }
};

/* ============================================================
   4. Selector Visual de Vasos / Tamaños (PosModule Modal)
   ============================================================ */
export interface CupSizeOption {
  id: string;
  shortLabel: string;
  scale: number;
  kind?: 'vaso' | 'jarra' | 'plato' | 'llevar';
}

export interface CupSizesData {
  options: CupSizeOption[];
}

export const cupSizesFigure: FigureDef<CupSizesData> = {
  id: 'cupSizes',
  name: 'Tamaños y presentaciones',
  palette: 'tomato',
  size: [148, 64, 54],
  defaultData: {
    options: [
      { id: 'sm', shortLabel: 'S', scale: 0.78, kind: 'vaso' },
      { id: 'md', shortLabel: 'M', scale: 1.0, kind: 'vaso' },
      { id: 'lg', shortLabel: 'L', scale: 1.24, kind: 'jarra' }
    ]
  },
  scene({ m, weights, data }) {
    const opts = data.options.length > 0 ? data.options : cupSizesFigure.defaultData.options;
    const n = opts.length;
    const KRAFT: Palette = { l: '#e6c690', m: '#cfa970', d: '#9c7a48' };
    const span = n <= 1 ? 0 : n === 2 ? 56 : n === 3 ? 78 : n === 4 ? 106 : 124;

    const coords = opts.map((_, i) => {
      const d = n <= 1 ? 0 : lerp(-span / 2, span / 2, i / (n - 1));
      return atRow(d);
    });

    const drawCup = (
      x: number,
      y: number,
      k: number,
      sleeve: Palette,
      mark: string,
      markCol: string
    ) => {
      const r = (v: number) => v * k;
      const N = 40;
      let out = turned(
        x,
        y,
        [
          [r(8.2), 0],
          [r(8.7), r(1.2)],
          [r(11), r(30)]
        ],
        PAPER,
        upright,
        1.8,
        N
      );
      out += turned(
        x,
        y,
        [
          [r(9.55), r(9)],
          [r(10.65), r(23)]
        ],
        sleeve,
        upright,
        1.4,
        N
      );
      const fm = (u: number, v: number): Vec3 => [
        x + E * r(10.4) + u * E,
        y + E * r(10.4) - u * E,
        r(16) + v
      ];
      out += uiText(fm, 0, -r(3.2), mark, r(8.2), markCol, 800);
      out += turned(
        x,
        y,
        [
          [r(12), r(30)],
          [r(12.2), r(32.4)],
          [r(10.4), r(34)],
          [r(9.8), r(37)]
        ],
        CERAMIC,
        upright,
        1.6,
        N
      );
      out += shape(ring(x, y, r(7.6), r(37.02), 32), '#fffdf6', 0.8);
      out += `<path d="${pd(
        on(PZ(r(37.04)), ellUV(x + r(3.2), y + r(3.2), r(2.0), r(1.0), 14))
      )}" fill="#3d3935" stroke="${INK}" stroke-width=".6"/>`;
      return out;
    };

    const drawPitcher = (
      x: number,
      y: number,
      k: number,
      t: number,
      mark: string
    ) => {
      const r = (v: number) => v * k;
      const N = 36;
      const liquidPal = mixPal(KRAFT, m, 0.35 + 0.65 * t);
      const labelCol = t > 0.5 ? onColor(liquidPal.l) : '#6a4f27';

      let out = turned(
        x,
        y,
        [
          [r(10.2), 0],
          [r(12.6), r(10)],
          [r(12.2), r(20)],
          [r(9.6), r(28)],
          [r(11.2), r(33)]
        ],
        CLEAR,
        upright,
        1.7,
        N
      );
      out += turned(
        x,
        y,
        [
          [r(9.3), r(1.5)],
          [r(11.5), r(10)],
          [r(11.1), r(19)],
          [r(9.4), r(23)]
        ],
        liquidPal,
        upright,
        1.2,
        N
      );
      out += shape(ring(x, y, r(9.1), r(23.02), 28), mix(liquidPal.l, '#fffdf6', 0.25), 0.7);
      out += ink(pd(ring(x, y, r(11.2), r(33), 32)), 1.5);

      // Asa lateral de la jarra
      const hx = x - E * r(11.4);
      const hy = y + E * r(11.4);
      out += uiWire(
        [
          [hx, hy, r(26)],
          [hx - E * r(4.6), hy + E * r(4.6), r(25)],
          [hx - E * r(5.0), hy + E * r(5.0), r(12)],
          [x - E * r(11.8), y + E * r(11.8), r(11)]
        ],
        1.5,
        CERAMIC
      );

      const fm = (u: number, v: number): Vec3 => [
        x + E * r(11.8) + u * E,
        y + E * r(11.8) - u * E,
        r(13) + v
      ];
      out += uiText(fm, 0, -r(3.0), mark, r(7.8), labelCol, 800);
      return out;
    };

    const drawPlate = (
      x: number,
      y: number,
      k: number,
      t: number,
      mark: string
    ) => {
      const r = (v: number) => v * k;
      const N = 36;
      const innerColor = mix('#fffdf6', m.l, 0.25 + 0.55 * t);
      let out = turned(
        x,
        y,
        [
          [r(9.2), 0],
          [r(15.2), r(3.4)],
          [r(16.0), r(5.4)]
        ],
        CERAMIC,
        upright,
        1.7,
        N
      );
      out += shape(ring(x, y, r(11.4), r(5.44), 30), innerColor, 0.9);
      const pm = (u: number, v: number): Vec3 => [x + u * E - v * E, y - u * E - v * E, r(5.5)];
      out += uiText(pm, 0, -r(2.4), mark, r(8.0), t > 0.5 ? onColor(innerColor) : INK, 800);
      return out;
    };

    const drawTakeoutBag = (
      x: number,
      y: number,
      k: number,
      t: number,
      mark: string
    ) => {
      const r = (v: number) => v * k;
      const bagPal = mixPal(KRAFT, m, 0.55 * t);
      const labelCol = t > 0.5 ? onColor(bagPal.l) : '#5b3f19';
      let out = slab(
        x - r(6.8),
        y - r(9.0),
        x + r(6.8),
        y + r(9.0),
        0,
        r(26),
        r(1.8),
        bagPal,
        tone,
        1.7
      );
      out += uiWire(
        [
          [x - r(2.4), y - r(3.6), r(26)],
          [x - r(2.4), y - r(3.6), r(32.5)],
          [x - r(2.4), y + r(3.6), r(32.5)],
          [x - r(2.4), y + r(3.6), r(26)]
        ],
        1.2,
        bagPal
      );
      out += uiWire(
        [
          [x + r(2.4), y - r(3.6), r(26)],
          [x + r(2.4), y - r(3.6), r(32.5)],
          [x + r(2.4), y + r(3.6), r(32.5)],
          [x + r(2.4), y + r(3.6), r(26)]
        ],
        1.2,
        bagPal
      );
      const bm = (u: number, v: number): Vec3 => [
        x + r(6.85),
        y - u,
        r(13.5) + v
      ];
      out += uiText(bm, 0, -r(3.0), mark, r(7.6), labelCol, 800);
      return out;
    };

    let s = '';
    // Posavasos iluminados bajo la opción activa
    opts.forEach((opt, i) => {
      const [x, y] = coords[i];
      const t = weights[i] ?? 0;
      if (t > 0.02) {
        const ringR = (opt.kind === 'plato' ? 17.5 : 15) * opt.scale;
        s += shape(
          ring(x, y, ringR, 0.02, 36),
          mix('#fffdf6', m.l, 0.42 * t),
          0.9 * t
        );
      }
    });

    // Sombras proyectadas
    opts.forEach((opt, i) => {
      const [x, y] = coords[i];
      const k = opt.scale;
      if (opt.kind === 'llevar') {
        s += castShadow(slabPts(x - 6.8 * k, y - 9 * k, x + 6.8 * k, y + 9 * k, 0, 26 * k, 2), 0);
      } else if (opt.kind === 'plato') {
        s += castShadow(turnedPts(x, y, [[10 * k, 0], [16 * k, 5.4 * k]], 14), 0);
      } else {
        s += castShadow(turnedPts(x, y, [[8.8 * k, 0], [10.4 * k, 13 * k]], 14), 0);
      }
    });

    // Renderizar cada opción con su geometría correspondiente
    opts.forEach((opt, i) => {
      const [x, y] = coords[i];
      const t = weights[i] ?? 0;
      const kind = opt.kind || 'vaso';
      if (kind === 'jarra') {
        s += drawPitcher(x, y, opt.scale, t, opt.shortLabel);
      } else if (kind === 'plato') {
        s += drawPlate(x, y, opt.scale, t, opt.shortLabel);
      } else if (kind === 'llevar') {
        s += drawTakeoutBag(x, y, opt.scale, t, opt.shortLabel);
      } else {
        s += drawCup(
          x,
          y,
          opt.scale,
          mixPal(KRAFT, m, t),
          opt.shortLabel,
          t > 0.5 ? onColor(m.l) : '#6a4f27'
        );
      }
    });
    return s;
  }
};

export const FIGURES_REGISTRY = {
  foodCostCup: foodCostCupFigure,
  blenderTimer: blenderTimerFigure,
  sodaTable: sodaTableFigure,
  cupSizes: cupSizesFigure
} as const;

export type FigureId = keyof typeof FIGURES_REGISTRY;
