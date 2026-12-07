/* ============================================================
   Motor Colorfigures encapsulado para React + TypeScript.
   Basado en widgets.html y skills/colorfigures/assets/core.js.
   Proyección isométrica ortográfica, sombreado plano de 3 tonos,
   silueta entintada adaptativa y filtro SVG artesanal opcional.
   ============================================================ */

export interface Palette {
  l: string;
  m: string;
  d: string;
}

export type Vec3 = [number, number, number];
export type Vec2 = [number, number];
export type PlaneMap = (uv: Vec2) => Vec3;
export type SurfaceMap = (u: number, v: number) => Vec3;
export type ShadeFn = (n: Vec3, m: Palette) => string;

export const PALS: Record<string, Palette> = {
  mustard: { l: '#f4b829', m: '#d49c1f', d: '#4e4a18' },
  tomato: { l: '#ef6a4c', m: '#cf5038', d: '#4a2219' },
  mint: { l: '#93d3b0', m: '#71b693', d: '#1f4034' },
  cobalt: { l: '#76a0e2', m: '#5a82c6', d: '#1c2948' },
  blush: { l: '#f3a6bb', m: '#d8869c', d: '#4b2430' }
};

export const METAL: Palette = { l: '#eef0f0', m: '#c6ccce', d: '#8f989b' };
export const CLEAR: Palette = { l: '#e4f2f4', m: '#c4dfe4', d: '#97b9c0' };
export const CERAMIC: Palette = { l: '#fbfaf3', m: '#e3e0d2', d: '#bdb8a6' };
export const DARK: Palette = { l: '#55504a', m: '#3d3935', d: '#272421' };
export const PAPER: Palette = { l: '#fffdf6', m: '#ece7d8', d: '#c9c2b0' };
export const BOARD: Palette = { l: '#e6e1d4', m: '#cfc8b8', d: '#aaa293' };
export const WOOD: Palette = { l: '#d9a86c', m: '#bf8a4f', d: '#8e6236' };
export const POP = '#e2483d';
export const INK = '#231e16';
export const SHADOW = '#41538f';
export const B_H = 3;

const C = Math.cos(Math.PI / 6);
const S = Math.sin(Math.PI / 6);
const INK_REF_VB = 585;
const SHADOW_K = 0.85;
const SHADOW_LEN = 0.45;

// Estado interno reiniciado en cada renderizado síncrono
let OX = 0;
let OY = 0;
let VIEW = 0;
let RC: Vec2 = [0, 0];
let INK_K = 1;
let _clipN = 0;
let L: Vec3 = [0, 0, 1];
let SH: Vec2 = [0, 0];

function setLight(deg: number) {
  const a = (deg * Math.PI) / 180;
  SH = [SHADOW_K * Math.cos(a), SHADOW_K * Math.sin(a)];
  L = norm([-SH[0], -SH[1], 1]);
}

/* ---------- Helpers matemáticos y color ---------- */
export const f = (v: number): string => v.toFixed(1);
export const ease = (t: number): number =>
  t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
export const seg = (p: number, a: number, b: number): number =>
  ease(Math.min(1, Math.max(0, (p - a) / (b - a))));
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const lerp3 = (a: Vec3, b: Vec3, t: number): Vec3 => [
  lerp(a[0], b[0], t),
  lerp(a[1], b[1], t),
  lerp(a[2], b[2], t)
];

export const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0]
];
export const norm = (a: Vec3): Vec3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
export const avg = (ps: Vec3[]): Vec3 =>
  ps.reduce<Vec3>(
    (s, p) => [s[0] + p[0] / ps.length, s[1] + p[1] / ps.length, s[2] + p[2] / ps.length],
    [0, 0, 0]
  );

export const mix = (a: string, b: string, t: number): string =>
  '#' +
  [1, 3, 5]
    .map(i =>
      Math.round(
        parseInt(a.substring(i, i + 2), 16) * (1 - t) +
          parseInt(b.substring(i, i + 2), 16) * t
      )
        .toString(16)
        .padStart(2, '0')
    )
    .join('');

export const matOf = (hex: string): Palette => ({
  l: hex,
  m: mix(hex, '#000000', 0.16),
  d: mix(hex, '#000000', 0.42)
});

export const soft = (m: Palette): Palette => ({
  l: m.l,
  m: m.m,
  d: mix(m.m, m.d, 0.35)
});

export const uiPal = (k: string): Palette =>
  PALS[k] || { l: k, m: mix(k, '#000000', 0.16), d: mix(k, '#000000', 0.55) };

export const POP_M = matOf(POP);
export const GOLD = matOf('#f2b431');

/* ---------- Proyección isométrica ---------- */
const rotV = ([x, y, z]: Vec3): Vec3 => {
  switch (VIEW & 3) {
    case 1:
      return [y, -x, z];
    case 2:
      return [-x, -y, z];
    case 3:
      return [-y, x, z];
    default:
      return [x, y, z];
  }
};

const rotXY = (x: number, y: number): Vec2 => {
  const r = rotV([x - RC[0], y - RC[1], 0]);
  return [r[0] + RC[0], r[1] + RC[1]];
};

export const P0 = (x: number, y: number, z: number): Vec2 => [
  (x - y) * C + OX,
  (x + y) * S - z + OY
];

export const P = (x: number, y: number, z: number): Vec2 => {
  const [a, b] = rotXY(x, y);
  return [(a - b) * C + OX, (a + b) * S - z + OY];
};

export const Dv = (x: number, y: number, z: number): Vec2 => {
  const [a, b, c] = rotV([x, y, z]);
  return [(a - b) * C, (a + b) * S - c];
};

export const pd = (pts: Vec3[], close = true): string =>
  'M' +
  pts
    .map(p => {
      const q = P(p[0], p[1], p[2]);
      return f(q[0]) + ' ' + f(q[1]);
    })
    .join('L') +
  (close ? 'Z' : '');

export const sp = (pts: Vec2[]): string =>
  'M' + pts.map(q => f(q[0]) + ' ' + f(q[1])).join('L') + 'Z';

/* ---------- Formas 2D en plano y mapeo 3D ---------- */
export const rectUV = (u0: number, v0: number, u1: number, v1: number): Vec2[] => [
  [u0, v0],
  [u1, v0],
  [u1, v1],
  [u0, v1]
];

export const arcUV = (
  cu: number,
  cv: number,
  r: number,
  a0: number,
  a1: number,
  n = 7
): Vec2[] => {
  const o: Vec2[] = [];
  for (let i = 0; i <= n; i++) {
    const a = ((a0 + ((a1 - a0) * i) / n) * Math.PI) / 180;
    o.push([cu + r * Math.cos(a), cv + r * Math.sin(a)]);
  }
  return o;
};

export const rrUV = (
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  r: number,
  n = 7
): Vec2[] =>
  r <= 0
    ? rectUV(u0, v0, u1, v1)
    : [
        ...arcUV(u1 - r, v0 + r, r, -90, 0, n),
        ...arcUV(u1 - r, v1 - r, r, 0, 90, n),
        ...arcUV(u0 + r, v1 - r, r, 90, 180, n),
        ...arcUV(u0 + r, v0 + r, r, 180, 270, n)
      ];

export const ellUV = (
  cu: number,
  cv: number,
  ru: number,
  rv: number,
  n = 24
): Vec2[] =>
  Array.from({ length: n }, (_, i) => {
    const a = (i / n) * 2 * Math.PI;
    return [cu + ru * Math.cos(a), cv + rv * Math.sin(a)];
  });

export const PX = (x: number): PlaneMap => ([u, v]) => [x, u, v];
export const PY = (y: number): PlaneMap => ([u, v]) => [u, y, v];
export const PZ = (z: number): PlaneMap => ([u, v]) => [u, v, z];
export const on = (plane: PlaneMap, uv: Vec2[]): Vec3[] => uv.map(plane);

/* ---------- Iluminación ---------- */
export const vis = (n: Vec3): boolean => {
  const r = rotV(n);
  return r[0] + r[1] + r[2] > 1e-6;
};

const LIN = norm([0.6, 0.2, 1]);
setLight(105);

export const tone: ShadeFn = (n, m) => {
  const d = dot(rotV(n), L);
  return d > -0.15 ? m.l : d > -0.45 ? m.m : m.d;
};

export const toneI: ShadeFn = (n, m) => {
  const d = dot(rotV(n), LIN);
  return d > 0.6 ? m.l : d > 0.05 ? m.m : m.d;
};

export const upright: ShadeFn = (n, m) => tone(norm([n[0], n[1], 0]), soft(m));

/* ---------- Primitivas SVG ---------- */
export const ink = (d: string, w = 1.0): string =>
  `<path d="${d}" fill="none" stroke="${INK}" stroke-width="${w}" stroke-linejoin="round" stroke-linecap="round"/>`;

export const fill = (d: string, c: string, extra = ''): string =>
  `<path d="${d}" fill="${c}" ${extra}/>`;

export const face = (d: string, c: string): string =>
  `<path d="${d}" fill="${c}" stroke="${c}" stroke-width=".7" stroke-linejoin="round"/>`;

export const shape = (pts: Vec3[], c: string, w = 0.9): string =>
  fill(pd(pts), c) + (w ? ink(pd(pts), w) : '');

export const line = (pts: Vec3[], w = 0.9): string => ink(pd(pts, false), w);

export function loft(
  A: Vec3[],
  B: Vec3[],
  colour: (n: Vec3) => string,
  flip = false
): string {
  const n = A.length;
  const cen = avg(A.concat(B));
  let s = '';
  for (let i = 0; i < n; i++) {
    const a0 = A[i];
    const a1 = A[(i + 1) % n];
    const b1 = B[(i + 1) % n];
    const b0 = B[i];
    let nr = norm(cross(sub(a1, a0), sub(b0, a0)));
    if (!Number.isFinite(nr[0])) continue;
    if (dot(nr, sub(avg([a0, a1, b1, b0]), cen)) < 0) nr = [-nr[0], -nr[1], -nr[2]];
    if (flip) nr = [-nr[0], -nr[1], -nr[2]];
    if (vis(nr)) s += face(pd([a0, a1, b1, b0]), colour(nr));
  }
  return s;
}

export function hull(pts: Vec2[]): Vec2[] {
  const sorted = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cr = (o: Vec2, a: Vec2, b: Vec2) =>
    (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo: Vec2[] = [];
  const up: Vec2[] = [];
  for (const p of sorted) {
    while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop();
    lo.push(p);
  }
  for (const p of sorted.slice().reverse()) {
    while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop();
    up.push(p);
  }
  lo.pop();
  up.pop();
  return lo.concat(up);
}

export const hullInk = (pts3: Vec3[], w = 1.4): string => {
  const h = hull(pts3.map(p => P(p[0], p[1], p[2])));
  let a = 0;
  let per = 0;
  for (let i = 0; i < h.length; i++) {
    const p = h[i];
    const q = h[(i + 1) % h.length];
    a += p[0] * q[1] - q[0] * p[1];
    per += Math.hypot(q[0] - p[0], q[1] - p[1]);
  }
  const thick = per ? Math.abs(a) / per / (INK_K * INK_REF_VB) : 0;
  return ink(sp(h), Math.min(w, 0.9 + 20 * thick));
};

export function box(
  x0: number,
  y0: number,
  z0: number,
  x1: number,
  y1: number,
  z1: number,
  m: Palette,
  shade: ShadeFn = toneI,
  w = 0.9
): string {
  const F: Array<[Vec3, Vec3[]]> = [
    [[0, 1, 0], [[x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]]],
    [[1, 0, 0], [[x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]]],
    [[0, -1, 0], [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]]],
    [[-1, 0, 0], [[x0, y0, z0], [x0, y1, z0], [x0, y1, z1], [x0, y0, z1]]],
    [[0, 0, 1], [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]]]
  ];
  return F.filter(([n]) => vis(n))
    .map(([n, q]) => shape(q, shade(n, m), w))
    .join('');
}

export function extrude(
  profileUV: Vec2[],
  x0: number,
  x1: number,
  m: Palette,
  shade: ShadeFn = tone
): string {
  return loft(on(PX(x0), profileUV), on(PX(x1), profileUV), n => shade(n, m));
}

export function cyl(
  x: number,
  y: number,
  z0: number,
  z1: number,
  r: number,
  m: Palette,
  shade: ShadeFn = toneI,
  w = 1.2,
  n = 24
): string {
  const A = on(PZ(z0), ellUV(x, y, r, r, n));
  const B = on(PZ(z1), ellUV(x, y, r, r, n));
  return (
    loft(A, B, nr => shade(nr, m)) +
    fill(pd(B), shade([0, 0, 1], m)) +
    hullInk([...A, ...B], w) +
    ink(pd(B), w * 0.8)
  );
}

export function rod(
  a: Vec3,
  b: Vec3,
  r: number,
  m: Palette,
  shade: ShadeFn = toneI,
  w = 1,
  r1 = r,
  n = 16
): string {
  const d = norm(sub(b, a));
  const u = norm(cross(d, Math.abs(d[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0]));
  const v = cross(d, u);
  const ring = (p: Vec3, rr: number): Vec3[] =>
    Array.from({ length: n }, (_, i) => {
      const t = (i / n) * 2 * Math.PI;
      const c = Math.cos(t) * rr;
      const s2 = Math.sin(t) * rr;
      return [
        p[0] + u[0] * c + v[0] * s2,
        p[1] + u[1] * c + v[1] * s2,
        p[2] + u[2] * c + v[2] * s2
      ];
    });
  const A = ring(a, r);
  const B = ring(b, r1);
  const capB = vis(d);
  const cap = capB ? B : A;
  const cn: Vec3 = capB ? d : [-d[0], -d[1], -d[2]];
  return (
    loft(A, B, nr => shade(nr, m)) +
    (Math.max(r, r1) > 0 ? fill(pd(cap), shade(cn, m)) + ink(pd(cap), w * 0.8) : '') +
    hullInk([...A, ...B], w)
  );
}

export const slabPts = (
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  z0: number,
  z1: number,
  r: number
): Vec3[] => [
  ...on(PZ(z0), rrUV(x0, y0, x1, y1, r)),
  ...on(PZ(z1), rrUV(x0, y0, x1, y1, r))
];

export function slab(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  z0: number,
  z1: number,
  r: number,
  m: Palette,
  shade: ShadeFn = tone,
  w = 2.2
): string {
  const A = on(PZ(z0), rrUV(x0, y0, x1, y1, r));
  const B = on(PZ(z1), rrUV(x0, y0, x1, y1, r));
  return (
    loft(A, B, n => shade(n, m)) +
    fill(pd(B), shade([0, 0, 1], m)) +
    ink(pd(B), 0.9) +
    hullInk([...A, ...B], w)
  );
}

export const turnedPts = (
  cx: number,
  cy: number,
  prof: Array<[number, number]>,
  n = 36
): Vec3[] =>
  prof.flatMap(([r, z]) =>
    on(PZ(z), ellUV(cx, cy, Math.max(r, 0.02), Math.max(r, 0.02), n))
  );

function concaveProf(prof: Array<[number, number]>): boolean {
  for (let i = 1; i < prof.length; i++) if (prof[i][1] < prof[i - 1][1]) return false;
  for (let j = 1; j < prof.length - 1; j++) {
    for (let i = 0; i < j; i++) {
      for (let k = j + 1; k < prof.length; k++) {
        const [ri, zi] = prof[i];
        const [rj, zj] = prof[j];
        const [rk, zk] = prof[k];
        if (zk > zi && rj < ri + ((rk - ri) * (zj - zi)) / (zk - zi) - 0.15) return true;
      }
    }
  }
  return false;
}

function profInk(
  cx: number,
  cy: number,
  prof: Array<[number, number]>,
  w: number
): string {
  const at = (r: number, z: number, a: number): Vec3 => [
    cx + r * Math.cos(a),
    cy + r * Math.sin(a),
    z
  ];
  const L_ang = (3 * Math.PI) / 4;
  const R_ang = -Math.PI / 4;
  const last = prof.length - 1;
  const slope = (i: number) =>
    (prof[i + 1][0] - prof[i][0]) / (prof[i + 1][1] - prof[i][1]);
  const turn = (k: number) => Math.acos(Math.max(-1, Math.min(1, k / Math.SQRT2)));
  const inside = (q: Vec2, poly: Vec2[]) => {
    let c = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const a = poly[i];
      const b = poly[j];
      if (
        a[1] > q[1] !== b[1] > q[1] &&
        q[0] < ((b[0] - a[0]) * (q[1] - a[1])) / (b[1] - a[1]) + a[0]
      ) {
        c = !c;
      }
    }
    return c;
  };
  const hidden = (p3: Vec3, _r: number, z: number) => {
    const q = P(p3[0], p3[1], p3[2]);
    for (let j = 0; j < last; j++) {
      for (
        let t = 0, n = Math.ceil(prof[j + 1][1] - prof[j][1]) + 1;
        t <= n;
        t++
      ) {
        const rr = lerp(prof[j][0], prof[j + 1][0], t / n);
        const zz = lerp(prof[j][1], prof[j + 1][1], t / n);
        if (
          zz > z + 0.01 &&
          rr > 0.05 &&
          inside(
            q,
            on(PZ(zz), ellUV(cx, cy, rr, rr, 24)).map(p => P(p[0], p[1], p[2]))
          )
        ) {
          return true;
        }
      }
    }
    return false;
  };
  const arc = (r: number, z: number, a0: number, a1: number) => {
    let o = '';
    let run: Vec3[] = [];
    for (let i = 0; i <= 48; i++) {
      const q = at(r, z, a0 + ((a1 - a0) * i) / 48);
      if (hidden(q, r, z)) {
        if (run.length > 1) o += line(run, w);
        run = [];
      } else {
        run.push(q);
      }
    }
    return o + (run.length > 1 ? line(run, w) : '');
  };
  const meet = (p: Vec3, q: Vec3, r: Vec3, t: Vec3) => {
    const [a, b, c, d] = [p, q, r, t].map(v => P(v[0], v[1], v[2]));
    const n = (b[0] - a[0]) * (d[1] - c[1]) - (b[1] - a[1]) * (d[0] - c[0]);
    if (Math.abs(n) < 1e-6) return null;
    const u = ((c[0] - a[0]) * (d[1] - c[1]) - (c[1] - a[1]) * (d[0] - c[0])) / n;
    const v = ((c[0] - a[0]) * (b[1] - a[1]) - (c[1] - a[1]) * (b[0] - a[0])) / n;
    return u >= 0 && u <= 1 && v >= 0 && v <= 1 ? u : null;
  };

  let s = '';
  for (const side of [1, -1]) {
    const edges: Array<{
      a: Vec3;
      b: Vec3;
      k: number;
      ang: number;
      i: number;
      t0: number;
      t1: number;
      fa: Vec3;
      fb: Vec3;
    }> = [];
    for (let i = 0; i < last; i++) {
      const [r0, z0] = prof[i];
      const [r1, z1] = prof[i + 1];
      const k = z1 > z0 ? slope(i) : 9;
      if (Math.abs(k) >= Math.SQRT2) continue;
      const a = Math.PI / 4 + side * turn(k);
      let e: (typeof edges)[number] | null = null;
      for (let t = 0; t <= 8; t++) {
        const r = lerp(r0, r1, t / 8);
        const z = lerp(z0, z1, t / 8);
        const q = at(r, z, a);
        if (hidden(q, r, z)) {
          e = null;
        } else if (e) {
          e.b = q;
        } else {
          e = {
            a: q,
            b: q,
            k,
            ang: a,
            i,
            t0: t,
            t1: 8,
            fa: at(r0, z0, a),
            fb: at(r1, z1, a)
          };
          edges.push(e);
        }
        if (e) e.t1 = t;
      }
    }
    let run: Vec3[] = [];
    let prev: (typeof edges)[number] | null = null;
    const flush = () => {
      if (run.length > 1) s += line(run, w);
      run = [];
    };
    for (const e of edges) {
      if (!prev || prev.i !== e.i - 1) {
        flush();
        run = [e.a, e.b];
        prev = e;
        continue;
      }
      const u = meet(prev.fa, prev.fb, e.fa, e.fb);
      if (u === null && (prev.t1 !== 8 || e.t0 !== 0)) {
        flush();
        run = [e.a, e.b];
        prev = e;
        continue;
      }
      if (u !== null) {
        run[run.length - 1] = lerp3(prev.fa, prev.fb, u);
        run.push(e.b);
      } else if (e.k > prev.k + 0.02) {
        flush();
        run = [e.a, e.b];
      } else {
        const [r, z] = prof[e.i];
        for (let m = 1; m <= 6; m++) run.push(at(r, z, lerp(prev.ang, e.ang, m / 6)));
        run.push(e.b);
      }
      prev = e;
    }
    flush();
    for (const e of edges) {
      if (
        e.t1 !== 8 ||
        e.i + 2 > last ||
        prof[e.i + 2][0] >= prof[e.i + 1][0] ||
        edges.some(o => o.i === e.i + 1 && o.t0 === 0)
      ) {
        continue;
      }
      const [r, z] = prof[e.i + 1];
      const o = [e.b];
      const lim = Math.PI - Math.abs(e.ang - Math.PI / 4);
      for (let m = 1; m <= 40 && (m * Math.PI) / 40 <= lim; m++) {
        const q = at(r, z, e.ang + (side * m * Math.PI) / 40);
        if (hidden(q, r, z)) break;
        o.push(q);
      }
      if (o.length > 1) s += line(o, w);
    }
  }
  const bend = (i: number) => {
    const a: Vec2 = [prof[i][0] - prof[i - 1][0], prof[i][1] - prof[i - 1][1]];
    const b: Vec2 = [prof[i + 1][0] - prof[i][0], prof[i + 1][1] - prof[i][1]];
    const l = Math.hypot(a[0], a[1]) * Math.hypot(b[0], b[1]);
    return l ? Math.acos(Math.max(-1, Math.min(1, (a[0] * b[0] + a[1] * b[1]) / l))) : 0;
  };
  prof.forEach(([r, z], i) => {
    const wider =
      (i === last || prof[i + 1][0] < r) && (i === 0 || prof[i - 1][0] <= r);
    const under =
      i > 0 && i < last && prof[i - 1][1] >= z - 1e-6 && prof[i - 1][0] < r;
    if (r > 0.05 && i > 0 && i < last && ((wider && bend(i) > 0.35) || under)) {
      s += arc(r, z, R_ang, L_ang);
    }
  });
  if (prof[0][0] > 0.05) {
    const th = prof[1][1] > prof[0][1] ? turn(slope(0)) : Math.PI / 2;
    s += arc(prof[0][0], prof[0][1], Math.PI / 4 - th, Math.PI / 4 + th);
  }
  if (prof[last][0] > 0.05) {
    const th =
      prof[last][1] > prof[last - 1][1]
        ? Math.min(Math.PI / 2, turn(slope(last - 1)))
        : Math.PI / 2;
    s += arc(
      prof[last][0],
      prof[last][1],
      Math.PI / 4 + th,
      Math.PI / 4 + 2 * Math.PI - th
    );
  }
  return s;
}

export function turned(
  cx: number,
  cy: number,
  prof: Array<[number, number]>,
  m: Palette,
  shade: ShadeFn = tone,
  w = 2.2,
  n = 36,
  allowConcave = false
): string {
  const rings = prof.map(([r, z]) =>
    on(PZ(z), ellUV(cx, cy, Math.max(r, 0.02), Math.max(r, 0.02), n))
  );
  const waist = allowConcave && concaveProf(prof);
  const tips = (i: number) =>
    prof[i][0] - prof[i + 1][0] > Math.SQRT2 * (prof[i + 1][1] - prof[i][1]);
  let s = '';
  for (let i = 0; i < rings.length - 1; i++) {
    s += loft(rings[i], rings[i + 1], c => shade(c, m));
    if (waist && tips(i) && (i === 0 || !tips(i - 1))) {
      s += line(
        Array.from({ length: 25 }, (_, k) => {
          const a = (3 * Math.PI) / 4 + (k / 24) * Math.PI;
          return [
            cx + prof[i][0] * Math.cos(a),
            cy + prof[i][0] * Math.sin(a),
            prof[i][1]
          ];
        }),
        w
      );
    }
  }
  const top = rings[rings.length - 1];
  if (prof[prof.length - 1][0] > 0.05) {
    s += fill(pd(top), shade([0, 0, 1], m)) + ink(pd(top), 0.9);
  }
  return s + (waist ? profInk(cx, cy, prof, w) : hullInk(rings.flat(), w));
}

export function ball(c: Vec3, r: number, m: Palette, w = 1.2): string {
  const [X, Y] = P(c[0], c[1], c[2]);
  const R = r * 1.2247;
  return (
    `<circle cx="${f(X)}" cy="${f(Y)}" r="${f(R)}" fill="${m.m}"/>` +
    `<circle cx="${f(X + R * 0.1)}" cy="${f(Y - R * 0.14)}" r="${f(R * 0.78)}" fill="${m.l}"/>` +
    `<circle cx="${f(X)}" cy="${f(Y)}" r="${f(R)}" fill="none" stroke="${INK}" stroke-width="${w}"/>`
  );
}

/* ---------- Sombras y tableros ---------- */
export const clipTo = (pts3: Vec3[], inner: string): string => {
  const id = 'k' + ++_clipN;
  return `<clipPath id="${id}"><path d="${pd(pts3)}"/></clipPath><g clip-path="url(#${id})">${inner}</g>`;
};

export const castShadow = (
  pts3: Vec3[],
  z0 = 0,
  clip: Vec3[] | null = null
): string => {
  const k = SHADOW_LEN / SHADOW_K;
  const s = fill(
    sp(
      hull(
        pts3.map(([x, y, z]) => {
          const [a, b] = rotXY(x, y);
          return P0(a + (z - z0) * SH[0] * k, b + (z - z0) * SH[1] * k, z0);
        })
      )
    ),
    SHADOW
  );
  return clip ? clipTo(clip, s) : s;
};

export const boardTop = (
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  h = 3,
  r = 5
): Vec3[] => on(PZ(h), rrUV(x0, y0, x1, y1, r));

export function board(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  h = 3,
  r = 5,
  m: Palette = BOARD
): string {
  const A = on(PZ(0), rrUV(x0, y0, x1, y1, r));
  const B = boardTop(x0, y0, x1, y1, h, r);
  return (
    loft(A, B, n => toneI(n, m)) +
    fill(pd(B), m.l) +
    ink(pd(B), 1) +
    hullInk([...A, ...B], 1.8)
  );
}

export const uiBoard = (W: number, D: number, r = 7): string => board(0, 0, W, D, B_H, r);
export const uiShadow = (W: number, D: number, pts: Vec3[], r = 7): string =>
  castShadow(pts, B_H, boardTop(0, 0, W, D, B_H, r));

/* ---------- Superficies UI en 3D ---------- */
const txM = (o: Vec2, U: Vec2, V: Vec2) =>
  `matrix(${U[0].toFixed(4)} ${U[1].toFixed(4)} ${V[0].toFixed(4)} ${V[1].toFixed(4)} ${f(o[0])} ${f(o[1])})`;

export const onFront = (x: number, y0: number, z0: number): SurfaceMap => (u, v) => [
  x,
  y0 - u,
  z0 + v
];
export const onSide = (x0: number, y: number, z0: number): SurfaceMap => (u, v) => [
  x0 + u,
  y,
  z0 + v
];
export const onTop = (x0: number, y0: number, z: number): SurfaceMap => (u, v) => [
  x0 + u,
  y0 - v,
  z
];
export const mapUV = (map: SurfaceMap, uv: Vec2[]): Vec3[] => uv.map(([u, v]) => map(u, v));

function escapeXml(str: string): string {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function uiText(
  map: SurfaceMap,
  u: number,
  v: number,
  str: string,
  size: number,
  col = INK,
  weight = 800,
  anchor: 'start' | 'middle' | 'end' = 'middle'
): string {
  const o = P(...map(u, v));
  const a = sub(map(1, 0), map(0, 0));
  const b = sub(map(0, 1), map(0, 0));
  return `<text transform="${txM(o, Dv(a[0], a[1], a[2]), Dv(-b[0], -b[1], -b[2]))}" font-size="${size}" fill="${col}" text-anchor="${anchor}" font-family="ui-monospace,Menlo,monospace" font-weight="${weight}" letter-spacing=".02em">${escapeXml(str)}</text>`;
}

export const uiRect = (
  map: SurfaceMap,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  r: number,
  c: string,
  w = 0.9
): string => shape(mapUV(map, rrUV(u0, v0, u1, v1, r)), c, w);

export const uiDisc = (
  map: SurfaceMap,
  u: number,
  v: number,
  r: number,
  c: string,
  w = 0.9
): string => shape(mapUV(map, ellUV(u, v, r, r, 36)), c, w);

export const uiLine = (map: SurfaceMap, pts: Vec2[], w = 0.9): string =>
  line(mapUV(map, pts), w);

export function uiLabel(
  map: SurfaceMap,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  text: string,
  {
    size = 99,
    fill: c = '#fffdf6',
    col = INK,
    r = null as number | null,
    w = 0.8,
    weight = 800
  } = {}
): string {
  const W = u1 - u0;
  const H = v1 - v0;
  const fit = Math.min(size, (W - 1.6) / (text.length * 0.62), H / 1.05);
  return (
    uiRect(map, u0, v0, u1, v1, r == null ? Math.min(H / 2, 2) : r, c, w) +
    uiText(map, (u0 + u1) / 2, (v0 + v1) / 2 - fit * 0.35, text, fit, col, weight)
  );
}

/* ---------- Cables, bandas, arcos y peones ---------- */
export function smooth3(pts: Vec3[], it = 3): Vec3[] {
  let curr = pts;
  for (let k = 0; k < it; k++) {
    const o: Vec3[] = [curr[0]];
    for (let i = 0; i < curr.length - 1; i++) {
      const a = curr[i];
      const b = curr[i + 1];
      o.push(
        [a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25, a[2] * 0.75 + b[2] * 0.25],
        [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75, a[2] * 0.25 + b[2] * 0.75]
      );
    }
    o.push(curr[curr.length - 1]);
    curr = o;
  }
  return curr;
}

export function uiWire(pts: Vec3[], r: number, m: Palette): string {
  const q = smooth3(pts);
  const d = pd(q, false);
  const sw = (w: number) => `style="stroke-width:${f(w)}"`;
  const cap = 'fill="none" stroke-linecap="round" stroke-linejoin="round"';
  return `<path d="${d}" ${cap} stroke="${INK}" ${sw(2 * r + 1.5 * INK_K)}/><path d="${d}" ${cap} stroke="${m.l}" ${sw(2 * r)}/>`;
}

export const uiPawn = (
  x: number,
  y: number,
  z: number,
  k: number,
  m: Palette,
  n = 16
): string =>
  turned(
    x,
    y,
    [
      [7 * k, z],
      [7 * k, z + 1.6 * k],
      [5 * k, z + 2.8 * k],
      [2.6 * k, z + 12 * k],
      [1.8 * k, z + 14 * k]
    ],
    m,
    upright,
    1.8,
    n
  ) + ball([x, y, z + 16.4 * k], 4.3 * k, m, 1.3);

export function uiRingArc(ring: Vec3[], w = 1, to: Vec3[] | null = null): string {
  const c = avg(ring);
  const n = ring.length;
  const c2 = to ? avg(to) : null;
  const flip = Boolean(c2 && dot(sub(c2, c), sub(c2, c)) > 0);
  const out = (i: number): Vec3 => {
    const o = norm(sub(ring[i], c));
    if (!flip || !to) return o;
    const along = sub(to[i], ring[i]);
    const t = sub(ring[(i + 1) % n], ring[(i + n - 1) % n]);
    const m = norm(cross(t, along));
    return dot(m, o) < 0 ? [-m[0], -m[1], -m[2]] : m;
  };
  const seen = ring.map((_, i) => dot(out(i), [1, 1, 1]) > 0);
  const a = seen.findIndex((v, i) => v && !seen[(i + n - 1) % n]);
  if (a < 0) return seen[0] ? ink(pd(ring), w) : '';
  const o: Vec3[] = [];
  for (let i = 0; i < n && seen[(a + i) % n]; i++) o.push(ring[(a + i) % n]);
  return line(o, w);
}

export const uiBand = (A: Vec3[], B: Vec3[], shade: (n: Vec3) => string, w = 1): string =>
  loft(A, B, shade) + uiRingArc(A, w, B) + uiRingArc(B, w, A);

const backRing = (A: Vec3[], B: Vec3[]): Vec3[] => {
  const d = (R: Vec3[]) => dot(avg(R), [1, 1, 1]);
  return d(A) < d(B) ? A : B;
};

export function uiSides(A: Vec3[], B: Vec3[], w = 1.6): string {
  const key = (q: Vec2) => q[0] + ',' + q[1];
  const to3 = new Map<string, Vec3>();
  const isBack = new Set(backRing(A, B).map(p => key(P(p[0], p[1], p[2]))));
  [...A, ...B].forEach(p => to3.set(key(P(p[0], p[1], p[2])), p));
  const h = hull([...A, ...B].map(p => P(p[0], p[1], p[2])));
  const n = h.length;
  const skip = (i: number) =>
    isBack.has(key(h[i])) && isBack.has(key(h[(i + 1) % n]));
  let s = '';
  let start = 0;
  while (start < n && skip((start + n - 1) % n) === skip(start)) start++;
  let run: Vec3[] = [];
  for (let k = 0; k <= n; k++) {
    const i = (start + k) % n;
    if (k < n && !skip(i)) {
      if (!run.length) {
        const pt = to3.get(key(h[i]));
        if (pt) run.push(pt);
      }
      const ptNext = to3.get(key(h[(i + 1) % n]));
      if (ptNext) run.push(ptNext);
    } else {
      if (run.length > 1) s += line(run, w);
      run = [];
    }
  }
  return s;
}

export function tag(
  p3: Vec3,
  dx: number,
  dy: number,
  text: string,
  onFlag = false,
  accent = '#f4b829',
  fontScale = 1
): string {
  const [X, Y] = P(p3[0], p3[1], p3[2]);
  const fs = 11.5 * fontScale;
  const w = text.length * fs * 0.62 + fs * 1.3;
  const h = fs * 1.75;
  const cx = X + dx;
  const cy = Y + dy;
  const lum =
    accent.startsWith('#') && accent.length >= 7
      ? 0.3 * parseInt(accent.substring(1, 3), 16) +
        0.59 * parseInt(accent.substring(3, 5), 16) +
        0.11 * parseInt(accent.substring(5, 7), 16)
      : 200;
  const txtCol = onFlag ? (lum > 145 ? INK : '#fffdf6') : INK;
  return (
    `<g class="tag${onFlag ? ' on' : ''}">` +
    `<path d="M${f(X)} ${f(Y)}L${f(cx)} ${f(cy)}" fill="none" stroke="${INK}" stroke-width="1.2"/>` +
    `<circle cx="${f(X)}" cy="${f(Y)}" r="2.2" fill="${INK}"/>` +
    `<rect x="${f(cx - w / 2)}" y="${f(cy - h / 2)}" width="${f(w)}" height="${f(h)}" rx="${f(h / 2)}" fill="${onFlag ? accent : '#fff4d6'}" stroke="${INK}" stroke-width="1.4"/>` +
    `<text x="${f(cx)}" y="${f(cy + fs * 0.36)}" font-size="${f(fs)}" text-anchor="middle" font-family="ui-monospace,Menlo,monospace" font-weight="800" letter-spacing=".04em" fill="${txtCol}">${escapeXml(text)}</text></g>`
  );
}

/* ---------- Encuadre y exportación SVG ---------- */
export interface FigureContext<TData = unknown> {
  p: number;
  T: number;
  m: Palette;
  weights: number[];
  data: TData;
}

export interface FigureDef<TData = unknown> {
  id: string;
  name: string;
  palette: string;
  size: Vec3;
  defaultData: TData;
  scene: (ctx: FigureContext<TData>) => string;
}

export interface FitBox {
  vbW: number;
  vbH: number;
  ox: number;
  oy: number;
}

function uiUnclipped(s: string): string {
  let o = '';
  let i = 0;
  for (;;) {
    const a = s.indexOf('<g clip-path=', i);
    if (a < 0) return o + s.slice(i);
    o += s.slice(i, a);
    let d = 0;
    let q = a;
    const t = /<g\b|<\/g>/g;
    for (t.lastIndex = a; ; ) {
      const m = t.exec(s);
      if (!m) {
        q = s.length;
        break;
      }
      d += m[0] === '</g>' ? -1 : 1;
      if (!d) {
        q = t.lastIndex;
        break;
      }
    }
    i = q;
  }
}

export function measureBox<TData>(
  fig: FigureDef<TData>,
  p: number,
  data: TData,
  weights: number[],
  strip = false
): [number, number, number, number] {
  OX = 0;
  OY = 0;
  RC = [0, 0];
  VIEW = 0;
  INK_K = 1;
  _clipN = 0;
  setLight(105);

  let x0 = 1e9;
  let y0 = 1e9;
  let x1 = -1e9;
  let y1 = -1e9;

  let s = fig
    .scene({ p, T: 0, m: uiPal(fig.palette), weights, data })
    .replace(/<clipPath.*?<\/clipPath>/g, '');
  if (strip) s = uiUnclipped(s);

  const add = (x: number, y: number) => {
    x0 = Math.min(x0, x);
    y0 = Math.min(y0, y);
    x1 = Math.max(x1, x);
    y1 = Math.max(y1, y);
  };

  for (const m of s.matchAll(/<path d="([^"]+)"([^>]*)>/g)) {
    if (m[2].includes(SHADOW)) continue;
    for (const c of m[1].matchAll(/[ML](-?[\d.]+) (-?[\d.]+)/g)) {
      add(+c[1], +c[2]);
    }
  }
  for (const m of s.matchAll(
    /<circle cx="(-?[\d.]+)" cy="(-?[\d.]+)" r="([\d.]+)"/g
  )) {
    add(+m[1] - +m[3], +m[2] - +m[3]);
    add(+m[1] + +m[3], +m[2] + +m[3]);
  }
  for (const m of s.matchAll(
    /<rect x="(-?[\d.]+)" y="(-?[\d.]+)" width="([\d.]+)" height="([\d.]+)"/g
  )) {
    add(+m[1], +m[2]);
    add(+m[1] + +m[3], +m[2] + +m[4]);
  }

  if (!Number.isFinite(x0) || x0 > x1) return [0, 0, 120, 90];
  return [x0, y0, x1, y1];
}

export function computeRawFit<TData>(
  fig: FigureDef<TData>,
  data: TData,
  weights: number[],
  pad = 10
): FitBox {
  let x0 = 1e9;
  let y0 = 1e9;
  let x1 = -1e9;
  let y1 = -1e9;
  for (const q of [0, 0.5, 1]) {
    const b = measureBox(fig, q, data, weights);
    x0 = Math.min(x0, b[0]);
    y0 = Math.min(y0, b[1]);
    x1 = Math.max(x1, b[2]);
    y1 = Math.max(y1, b[3]);
  }
  return {
    vbW: Math.max(40, x1 - x0 + 2 * pad),
    vbH: Math.max(30, y1 - y0 + 2 * pad),
    ox: pad - x0,
    oy: pad - y0
  };
}

export function computeFit<TData>(
  fig: FigureDef<TData>,
  data: TData,
  weights: number[],
  pad = 6
): FitBox {
  let x0 = 1e9;
  let y0 = 1e9;
  let x1 = -1e9;
  let y1 = -1e9;
  for (const q of [0, 0.25, 0.5, 0.75, 1]) {
    const [bx0, by0, bx1, by1] = measureBox(fig, q, data, weights);
    const cx = (bx0 + bx1) / 2;
    const cy = (by0 + by1) / 2;
    const vbW = Math.max((bx1 - bx0) / 0.92, (by1 - by0) / 0.92 / 0.75);
    const vbH = vbW * 0.75;
    x0 = Math.min(x0, cx - vbW / 2);
    y0 = Math.min(y0, cy - vbH / 2);
    x1 = Math.max(x1, cx + vbW / 2);
    y1 = Math.max(y1, cy + vbH / 2);
  }
  return {
    vbW: Math.max(40, x1 - x0 + 2 * pad),
    vbH: Math.max(30, y1 - y0 + 2 * pad),
    ox: pad - x0,
    oy: pad - y0
  };
}

const filterFor = (k: number, uid: string, wobble = 2.0): string =>
  `<filter id="${uid}hand" x="-3%" y="-3%" width="106%" height="106%" color-interpolation-filters="sRGB">` +
  `<feTurbulence type="fractalNoise" baseFrequency="${(0.045 / k).toFixed(4)}" numOctaves="2" seed="4" result="warp"/>` +
  `<feDisplacementMap in="SourceGraphic" in2="warp" scale="${(wobble * k).toFixed(2)}" xChannelSelector="R" yChannelSelector="G" result="wob"/>` +
  `<feTurbulence type="fractalNoise" baseFrequency="${(0.9 / k).toFixed(4)}" numOctaves="3" seed="11" result="n1"/>` +
  `<feColorMatrix in="n1" type="matrix" values=".3 0 0 0 .84  .3 0 0 0 .84  .3 0 0 0 .84  0 0 0 0 1" result="grain"/>` +
  `<feBlend in="wob" in2="grain" mode="multiply" result="g1"/>` +
  `<feComposite in="g1" in2="wob" operator="in"/></filter>`;

const inkScale = (svg: string, k: number): string =>
  k === 1
    ? svg
    : svg.replace(
        /stroke-width="([\d.]+)"/g,
        (_, w) => `stroke-width="${(+w * k).toFixed(2)}"`
      );

export interface RenderFigureOptions<TData> {
  p?: number;
  T?: number;
  pal?: string;
  weights?: number[];
  data?: TData;
  hand?: boolean;
  wobble?: number;
  uid: string;
  fit: FitBox;
}

export function renderFigureSvg<TData>(
  fig: FigureDef<TData>,
  opts: RenderFigureOptions<TData>
): { viewBox: string; innerHtml: string } {
  const {
    p = 0,
    T = 0,
    pal = fig.palette,
    weights = [],
    data = fig.defaultData,
    hand = true,
    wobble = 1.8,
    uid,
    fit
  } = opts;

  OX = fit.ox;
  OY = fit.oy;
  RC = [0, 0];
  VIEW = 0;
  INK_K = fit.vbW / INK_REF_VB;
  _clipN = 0;
  setLight(105);

  const rawArt = fig.scene({
    p,
    T,
    m: uiPal(pal),
    weights,
    data
  });

  const art = inkScale(rawArt, INK_K)
    .replace(/id="k(\d+)"/g, `id="${uid}k$1"`)
    .replace(/url\(#k(\d+)\)/g, `url(#${uid}k$1)`);

  const defs = hand ? `<defs>${filterFor(INK_K, uid, wobble)}</defs>` : '';
  const body = `<g${hand ? ` filter="url(#${uid}hand)"` : ''}>${art}</g>`;

  return {
    viewBox: `0 0 ${f(fit.vbW)} ${f(fit.vbH)}`,
    innerHtml: defs + body
  };
}
