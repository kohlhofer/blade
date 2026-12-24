import * as THREE from 'three';
import { clamp, pick } from './util.js';

// Buildings as lists of parts. A part is one instance of a primitive, standing on (x,y,z):
//   { g: shape, x, y, z, w, h, d, taper, style, lit, ry?, q?, col?, seed? }
// The primitives carry their own wall coordinates (aFace), so windows land properly on any of them.
export const STYLE = { grid: 0, ribbon: 1, slit: 2, square: 3, blank: 4, light: 5, pod: 6 };

// ---------------------------------------------------------------- primitives
// aFace: along the wall -.5..5, the wall's plan vector (scaled by the instance to give its true width), wall id
function primitive() {
  const o = { pos: [], nor: [], face: [] };
  const tri = (a, b, c, n, fa, fb, fc) => {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const flip = (uy * vz - uz * vy) * n[0] + (uz * vx - ux * vz) * n[1] + (ux * vy - uy * vx) * n[2] < 0;
    for (const [p, f] of flip ? [[a, fa], [c, fc], [b, fb]] : [[a, fa], [b, fb], [c, fc]]) { o.pos.push(...p); o.nor.push(...(f.n || n)); o.face.push(...f.f); }
  };
  return {
    quad: (a, b, c, d, n, fa, fb, fc, fd) => { tri(a, b, c, n, fa, fb, fc); tri(a, c, d, n, fa, fc, fd); },
    tri,
    done: () => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(o.pos, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(o.nor, 3));
      g.setAttribute('aFace', new THREE.Float32BufferAttribute(o.face, 4));
      return g;
    },
  };
}
const FLAT = { f: [0, 0, 0, 0] };
// a plan extruded: ring points anticlockwise from above. round: one continuous wall with smooth normals.
function prism(ring, round = false) {
  const P = primitive(), n = ring.length, K = Math.PI / Math.SQRT2;
  for (let i = 0; i < n; i++) {
    const a = ring[i], b = ring[(i + 1) % n], ex = b[0] - a[0], ez = b[1] - a[1], l = Math.hypot(ex, ez);
    const N = [-ez / l, 0, ex / l];
    const f = (e) => (round ? { f: [(i + e) / n - 0.5, K, K, 1], n: [2 * (e ? b : a)[0], 0, 2 * (e ? b : a)[1]] } : { f: [e - 0.5, ex, ez, i + 1] });
    P.quad([a[0], 0, a[1]], [b[0], 0, b[1]], [b[0], 1, b[1]], [a[0], 1, a[1]], N, f(0), f(1), f(1), f(0));
    P.tri([0, 1, 0], [a[0], 1, a[1]], [b[0], 1, b[1]], [0, 1, 0], FLAT, FLAT, FLAT);
    P.tri([0, 0, 0], [a[0], 0, a[1]], [b[0], 0, b[1]], [0, -1, 0], FLAT, FLAT, FLAT);
  }
  return P.done();
}
// a box whose roof slopes from full height at the back to a third at the front (+z)
function shed() {
  const P = primitive(), L = 0.34, h = 0.5, F = (t, ex, ez, id) => ({ f: [t, ex, ez, id] });
  P.quad([-h, 0, h], [h, 0, h], [h, L, h], [-h, L, h], [0, 0, 1], F(-h, 1, 0, 1), F(h, 1, 0, 1), F(h, 1, 0, 1), F(-h, 1, 0, 1));
  P.quad([h, 0, -h], [-h, 0, -h], [-h, 1, -h], [h, 1, -h], [0, 0, -1], F(-h, -1, 0, 2), F(h, -1, 0, 2), F(h, -1, 0, 2), F(-h, -1, 0, 2));
  P.quad([h, 0, h], [h, 0, -h], [h, 1, -h], [h, L, h], [1, 0, 0], F(-h, 0, -1, 3), F(h, 0, -1, 3), F(h, 0, -1, 3), F(-h, 0, -1, 3));
  P.quad([-h, 0, -h], [-h, 0, h], [-h, L, h], [-h, 1, -h], [-1, 0, 0], F(-h, 0, 1, 4), F(h, 0, 1, 4), F(h, 0, 1, 4), F(-h, 0, 1, 4));
  P.quad([-h, L, h], [h, L, h], [h, 1, -h], [-h, 1, -h], [0, 1, 1 - L], F(-h, 1, 0, 5), F(h, 1, 0, 5), F(h, 1, 0, 5), F(-h, 1, 0, 5));
  P.quad([-h, 0, -h], [h, 0, -h], [h, 0, h], [-h, 0, h], [0, -1, 0], FLAT, FLAT, FLAT, FLAT);
  return P.done();
}
function dome() {
  const P = primitive(), N = 16, M = 4, K = Math.PI / Math.SQRT2;
  const at = (i, k) => { const a = (i / N) * Math.PI * 2, e = (k / M) * Math.PI / 2; return [Math.cos(a) * Math.cos(e) / 2, Math.sin(e), -Math.sin(a) * Math.cos(e) / 2]; };
  for (let i = 0; i < N; i++) for (let k = 0; k < M; k++) {
    const q = [[i, k], [i + 1, k], [i + 1, k + 1], [i, k + 1]], p = q.map((e) => at(...e));
    const f = q.map(([a], j) => ({ f: [a / N - 0.5, K, K, 1], n: [p[j][0] * 2, p[j][1], p[j][2] * 2] }));
    P.quad(...p, [p[0][0] + p[2][0], 0.3, p[0][2] + p[2][2]], ...f);
  }
  return P.done();
}
const circle = (n) => Array.from({ length: n }, (_, i) => { const a = (i / n) * Math.PI * 2; return [Math.cos(a) / 2, -Math.sin(a) / 2]; });
const C = 0.32;
const make = {
  box: () => prism([[0.5, 0.5], [0.5, -0.5], [-0.5, -0.5], [-0.5, 0.5]]),
  oct: () => prism([[0.5, C], [0.5, -C], [C, -0.5], [-C, -0.5], [-0.5, -C], [-0.5, C], [-C, 0.5], [C, 0.5]]),
  cyl: () => prism(circle(20), true),
  shed, dome,
};
export const SHAPES = Object.keys(make);
const prims = {};
export const shapeGeometry = (g) => (prims[g] ??= make[g]());

// ---------------------------------------------------------------- the kit
const UP = new THREE.Vector3(0, 1, 0), _d = new THREE.Vector3();
export class Mass {
  constructor(rnd, style, lit) { this.r = rnd; this.style = style; this.lit = lit; this.parts = []; this.vents = []; }
  add(x, y, z, w, h, d, o = {}) {
    const p = { g: 'box', x, y, z, w, h, d, taper: 1, style: this.style, lit: this.lit, ...o };
    this.parts.push(p);
    return p;
  }
  // plain concrete or steel: no openings
  raw(x, y, z, w, h, d, o) { return this.add(x, y, z, w, h, d, { style: STYLE.blank, lit: 0, ...o }); }
  cyl(x, y, z, r, h, o) { return this.raw(x, y, z, r * 2, h, r * 2, { g: 'cyl', ...o }); }
  lamp(x, y, z, w, h, d, col, o) { return this.raw(x, y, z, w, h, d, { style: STYLE.light, col, ...o }); }
  // somewhere steam may come out
  vent(x, y, z) { this.vents.push({ x, y, z }); }
  // a strut from a to b
  beam(a, b, t, o) {
    _d.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const len = _d.length();
    return this.raw(a[0], a[1], a[2], t, len, t, { q: new THREE.Quaternion().setFromUnitVectors(UP, _d.divideScalar(len)), ...o });
  }
}
const WARM = [0.8, 0.44, 0.17], RED = [1, 0.1, 0.05], COLD = [0.26, 0.4, 0.5];

// what collects on a flat roof: parapet, plant, tanks, a stair head, pipes, a mast
export function roofKit(M, x, y, z, w, d, level = 2) {
  const { r } = M;
  if (w < 9 || d < 9) return;
  if (level > 1) for (const s of [-1, 1]) { M.raw(x + s * (w / 2 - 0.3), y, z, 0.6, 1.5, d); M.raw(x, y, z + s * (d / 2 - 0.3), w - 1.2, 1.5, 0.6); }
  const iw = w / 2 - 3, id = d / 2 - 3, n = level > 1 ? 3 + Math.floor(r() * 4) : 1 + Math.floor(r() * 2);
  for (let k = 0; k < n; k++) {
    // one item to a sector, so nothing is built inside anything else
    const a = ((k + 0.25 + r() * 0.5) / n) * Math.PI * 2, px = x + Math.cos(a) * iw * 0.62, pz = z + Math.sin(a) * id * 0.62, t = r();
    const s = Math.min(iw, id) * 0.34;
    if (t < 0.34) {        // chillers with their fans
      const cw = s * (1.2 + r() * 0.6);
      M.raw(px, y + 0.6, pz, cw, 2.6, s); M.vent(px + 0.25 * cw, y + 3.6, pz);
      if (level > 1) for (const o of [-0.25, 0.25]) M.cyl(px + o * cw, y + 3.2, pz, s * 0.2, 0.7);
    } else if (t < 0.56) { // a water tank up on legs
      const tr = Math.min(s * 0.5, 2.6);
      if (level > 1) for (const [ox, oz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) M.raw(px + ox * tr * 0.65, y, pz + oz * tr * 0.65, 0.35, 3.2, 0.35);
      M.cyl(px, y + 3, pz, tr, 4.2); M.cyl(px, y + 7.2, pz, tr * 1.08, 1.6, { taper: 0.12 });
    } else if (t < 0.74) { // stair head
      M.add(px, y, pz, s * 1.1, 5, s * 1.3, { g: 'shed', ry: Math.floor(r() * 4) * Math.PI / 2, style: STYLE.blank, lit: 0 });
      M.lamp(px, y + 2.2, pz + s * 0.66, 0.9, 0.4, 0.2, WARM);
    } else if (t < 0.88) { // a dish on a stub
      M.cyl(px, y, pz, 0.5, 2.6);
      M.raw(px, y + 2.6, pz, s, s * 0.4, s, { g: 'dome', q: new THREE.Quaternion().setFromEuler(new THREE.Euler(2.2, r() * 6.28, 0, 'YXZ')) });
    } else {               // duct running off and down
      M.raw(px, y + 0.8, pz, s * 2.2, 1.5, 1.5); M.raw(px + s, y, pz, 1.7, 3.2, 1.7); M.vent(px + s, y + 3, pz);
    }
  }
  if (r() < 0.5) mast(M, x + (r() - 0.5) * iw, y, z + (r() - 0.5) * id, 10 + r() * 20, level);
}
function mast(M, x, y, z, h, level) {
  M.raw(x, y, z, 0.9, h, 0.9, { taper: 0.3 });
  if (level > 1) { M.raw(x, y + h * 0.55, z, 4.4, 0.3, 0.3); M.raw(x, y + h * 0.75, z, 0.3, 0.3, 3.2); }
  M.lamp(x, y + h, z, 0.7, 0.7, 0.7, RED);
}
function helipad(M, x, y, z, R) {
  M.cyl(x, y, z, R * 0.4, 3.4); M.cyl(x, y + 3.4, z, R, 1, { taper: 1.06 });
  for (let k = 0; k < 8; k++) { const a = (k / 8) * Math.PI * 2; M.lamp(x + Math.cos(a) * R * 0.95, y + 4.4, z + Math.sin(a) * R * 0.95, 0.5, 0.4, 0.5, k % 2 ? RED : COLD); }
}

// ---------------------------------------------------------------- the buildings
// each: (M, w, d, h, near, mega) -> { top, sign?: height of plain wall that can carry a board, flat?: joins to neighbours }
const KINDS = {
  // the seven-sisters silhouette: stacked setbacks, corner turrets, a spire
  sisters(M, w, d, h, near) {
    const { r } = M, n = 3 + Math.floor(r() * 3), cut = 0.42 + 0.12 * r(), g = r() < 0.4 ? 'oct' : 'box';
    let y = 0, ww = w, dd = d, rem = h, sign = 0;
    for (let k = 0; k < n; k++) {
      const hh = k === n - 1 ? rem : rem * cut;
      M.add(0, y, 0, ww, hh, dd, { g: k ? g : 'box' });
      if (!k) sign = hh;
      if (near) M.raw(0, y + hh - 1.6, 0, ww + 1.4, 1.1, dd + 1.4, { g: k ? g : 'box' });
      if (k < n - 1 && ww > 16) {
        const tw = ww * 0.15, th = Math.min(hh * 0.35, 26);
        for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
          M.add(sx * (ww / 2 - tw / 2), y + hh, sz * (dd / 2 - tw / 2), tw, th, tw, { style: STYLE.slit, lit: M.lit * 0.5 });
          M.raw(sx * (ww / 2 - tw / 2), y + hh + th, sz * (dd / 2 - tw / 2), tw * 1.15, tw * 1.5, tw * 1.15, { taper: 0.08 });
        }
      }
      y += hh; rem -= hh; ww *= 0.7; dd *= 0.7;
    }
    const sp = 26 + r() * 50;
    M.add(0, y, 0, ww * 0.5, 14, dd * 0.5, { g: 'oct', taper: 0.7, style: STYLE.slit, lit: 0.9 });
    M.raw(0, y + 14, 0, 2.6, sp, 2.6, { taper: 0.15 });
    if (near) for (const t of [0.25, 0.5]) M.cyl(0, y + 14 + sp * t, 0, 2.4 - t * 2, 0.7);
    return { top: y + 14 + sp, sign, flat: sign };
  },
  // slab on a narrow neck with a cantilevered head, and service towers standing proud
  cantilever(M, w, d, h, near) {
    const { r } = M, body = h * (0.66 + 0.14 * r()), neck = Math.min(h * 0.04, 9), hw = w * 1.07, hd = d * 1.07;
    M.add(0, 0, 0, w, body, d);
    M.add(0, body, 0, w * 0.72, neck, d * 0.72, { style: STYLE.blank, lit: 0 });
    M.add(0, body + neck, 0, hw, h - body - neck, hd, { style: STYLE.ribbon });
    if (near) for (const sx of [-1, 1]) for (const sz of [-1, 1]) M.beam([sx * w * 0.34, body - 1, sz * d * 0.34], [sx * hw * 0.47, body + neck + 0.5, sz * hd * 0.47], 1.6);
    const cw = Math.max(7, w * 0.2), off = (r() - 0.5) * (w - cw) * 0.7;
    for (const sz of [-1, 1]) {
      const ch = h + 10 + 14 * r();
      M.add(off * sz, 0, sz * (d / 2 + 2.5), cw, ch, 6.5, { style: STYLE.slit, lit: M.lit * 0.3 });
      M.raw(off * sz, ch, sz * (d / 2 + 2.5), cw, 4, 6.5, { g: 'shed', ry: sz > 0 ? 0 : Math.PI });
    }
    roofKit(M, 0, h, 0, hw * 0.96, hd * 0.6, near ? 2 : 1);
    return { top: h + 24, sign: body, flat: body, busyFront: true };
  },
  // battered monolith: a truncated pyramid with a temple block on its summit
  monolith(M, w, d, h, near, mega) {
    const { r } = M, tp = mega ? 0.34 : 0.5 + 0.25 * r();
    if (mega) h *= 0.62;
    const b = h * 0.9, at = (y) => 1 + (tp - 1) * (y / b);
    M.add(0, 0, 0, w, b, d, { taper: tp, style: STYLE.square });
    M.add(0, b, 0, w * tp * 0.78, h * 0.1, d * tp * 0.78, { taper: 0.9, style: STYLE.slit });
    for (const t of near ? [0.3, 0.55, 0.8] : [0.55]) M.raw(0, b * t, 0, w * at(b * t) + 2.2, 1.6, d * at(b * t) + 2.2);
    // ribs leaning up each corner
    if (near || mega) for (const sx of [-1, 1]) for (const sz of [-1, 1]) M.beam([sx * w * 0.49, 0, sz * d * 0.49], [sx * w * tp * 0.49, b + 5, sz * d * tp * 0.49], w * 0.07);
    if (mega) for (const sx of [-1, 1]) M.add(sx * w * 0.3, 0, 0, w * 0.16, h * 0.55, d * 1.04, { taper: 0.62, style: STYLE.slit, lit: M.lit * 0.4 });
    M.lamp(0, h, 0, w * tp * 0.5, 0.8, d * tp * 0.5, WARM); M.vent(0, h + 0.8, 0);
    return { top: h + 1 };
  },
  // the plain heavy block: one late setback, plant and tanks on the roof
  block(M, w, d, h, near) {
    const { r } = M, sb = h * (0.8 + 0.12 * r());
    M.add(0, 0, 0, w, sb, d);
    M.add(0, sb, 0, w * 0.8, h - sb, d * 0.8);
    if (near) M.raw(0, sb - 1, 0, w + 1.6, 1.4, d + 1.6);
    if (r() < 0.25 && w > 30 && d > 30) helipad(M, 0, h, 0, Math.min(w, d) * 0.28); else roofKit(M, 0, h, 0, w * 0.8, d * 0.8, near ? 2 : 1);
    return { top: h + 12, sign: sb, flat: sb };
  },
  // terraces: the mass steps back on one side, a garden or a pool of light on every shelf
  terraces(M, w, d, h, near) {
    const { r } = M, n = 4 + Math.floor(r() * 3), sx = r() < 0.5 ? 1 : -1, first = h * 0.34;
    let y = 0;
    for (let k = 0; k < n; k++) {
      const ww = w * (1 - 0.68 * (k / (n - 1))), hh = k ? (h - first) / (n - 1) : first, x = sx * (w - ww) / 2;
      M.add(x, y, 0, ww, hh, d * (1 - 0.05 * k));
      if (near) {
        const lip = x - sx * ww / 2;
        M.raw(lip - sx * 0.2, y + hh, 0, 0.5, 1.6, d * (1 - 0.05 * k));
        if (k < n - 1) M.lamp(x - sx * (ww / 2 - w * 0.68 / (n - 1)) + sx * 0.0, y + hh + 0.6, 0, 0.3, 0.3, d * 0.7, WARM);
      }
      y += hh;
    }
    const tw = w * 0.32;
    M.raw(sx * (w - tw) / 2, h, 0, tw * 0.7, 9, d * 0.34, { g: 'shed', ry: -sx * Math.PI / 2 });
    M.cyl(sx * (w - tw) / 2, h, -d * 0.32, 1.2, 3); M.vent(sx * (w - tw) / 2, h + 3, -d * 0.32);
    mast(M, sx * (w / 2 - 3), h, d * 0.3, 22, near ? 2 : 1);
    return { top: h + 22, sign: first, flat: first };
  },
  // a gate: two legs and a lintel, with the sky in between
  gate(M, w, d, h, near) {
    const { r } = M, lw = w * 0.29, sill = h * (0.62 + 0.14 * r());
    for (const s of [-1, 1]) {
      M.add(s * (w - lw) / 2, 0, 0, lw, sill, d);
      M.beam([s * (w / 2 - lw), sill * 0.86, 0], [s * w * 0.06, sill + 1, 0], 2.6);
    }
    M.add(0, 0, 0, w - lw * 2, h * 0.14, d * 0.8, { style: STYLE.ribbon });
    M.add(0, sill, 0, w * 1.02, h - sill, d * 1.04, { style: STYLE.ribbon });
    M.raw(0, sill - 1.4, 0, w * 1.05, 1.4, d * 1.07);
    if (near) for (const y of [0.35, 0.55]) M.raw(0, sill * y, (r() - 0.5) * d * 0.5, w - lw * 2 + 2, 3.4, 4);
    M.lamp(0, sill - 1.8, 0, w - lw * 2, 0.4, d * 0.5, WARM);
    roofKit(M, 0, h, 0, w, d, near ? 2 : 1);
    return { top: h + 12 };
  },
  // twins on a shared podium, laced together by bridges
  twins(M, w, d, h, near) {
    const { r } = M, tw = w * 0.36, pod = h * 0.26, h2 = h * (0.82 + 0.12 * r()), g = r() < 0.45 ? 'cyl' : r() < 0.5 ? 'oct' : 'box';
    const td = g === 'cyl' ? tw * 1.25 : d * 0.74;
    M.add(0, 0, 0, w, pod, d);
    if (near) M.raw(0, pod - 1, 0, w + 1.4, 1.4, d + 1.4);
    for (const [s, hh] of [[-1, h], [1, h2]]) {
      const x = s * (w - tw) / 2 * 0.94;
      M.add(x, pod, 0, tw, hh - pod, td, { g });
      M.raw(x, hh, 0, tw * 1.1, 2.2, td * 1.1, { g });
      M.add(x, hh + 2.2, 0, tw * 0.6, 8, td * 0.6, { g, style: STYLE.slit, lit: 0.8 });
      mast(M, x, hh + 10, 0, 16 + r() * 18, near ? 2 : 1);
    }
    for (let k = 0, n = 1 + Math.floor(r() * 3); k < n; k++) M.add(0, pod + (h2 - pod) * (0.3 + 0.24 * k), 0, w - tw * 1.7, 4.4, Math.min(td * 0.4, 8), { style: STYLE.ribbon, lit: 0.95 });
    return { top: h + 28, sign: pod, flat: pod };
  },
  // a drum: a round tower in collars, a lit ring under the crown
  drum(M, w, d, h, near) {
    const { r } = M, D = Math.min(w, d) * 0.96, pod = h * 0.2, bands = 3 + Math.floor(r() * 4), cob = r() < 0.4;
    M.add(0, 0, 0, w, pod, d);
    const o = { g: 'cyl' };
    let y = pod, D1 = D * 0.86;
    for (let k = 0; k < bands; k++) {
      const hh = (h - pod) / bands;
      M.add(0, y, 0, D1, hh, D1, o);
      M.raw(0, y + hh - 1.2, 0, D1 * 1.1, 2.4, D1 * 1.1, o);
      // open balconies, disc on disc
      if (cob && near) for (let s = 1; s * 7.6 < hh - 3; s++) M.raw(0, y + s * 7.6, 0, D1 * 1.09, 0.5, D1 * 1.09, o);
      y += hh; D1 *= 0.95;
    }
    M.lamp(0, h + 1.2, 0, D1 * 0.94, 1.1, D1 * 0.94, COLD, o);
    M.raw(0, h + 2.3, 0, D1 * 1.05, 1.4, D1 * 1.05, o);
    if (r() < 0.5) M.raw(0, h + 3.7, 0, D1 * 0.8, D1 * 0.34, D1 * 0.8, { g: 'dome' }); else helipad(M, 0, h + 3.7, 0, D1 * 0.42);
    mast(M, D1 * 0.3, h + 3.7, 0, 24, near ? 2 : 1);
    // lift shaft up the outside
    M.add(0, 0, -D * 0.45, D * 0.24, h + 9, D * 0.2, { style: STYLE.slit, lit: M.lit * 0.4 });
    return { top: h + 28, sign: pod, flat: pod };
  },
  // a tower that turns as it climbs
  twist(M, w, d, h, near) {
    const { r } = M, S = Math.min(w, d) * 0.76, pod = h * 0.16, n = near ? 16 : 9, turn = (r() < 0.5 ? -1 : 1) * (0.8 + r() * 0.9), hh = (h - pod) / n;
    M.add(0, 0, 0, w, pod, d);
    for (let k = 0; k < n; k++) {
      const s = S * (1 - 0.3 * (k / n)), ry = turn * (k / n);
      M.add(0, pod + k * hh, 0, s, hh, s, { ry, style: STYLE.ribbon });
      M.raw(0, pod + (k + 1) * hh - 0.6, 0, s * 1.05, 1, s * 1.05, { ry });
    }
    M.cyl(0, h, 0, S * 0.18, 10); mast(M, 0, h + 10, 0, 30, near ? 2 : 1);
    return { top: h + 40, sign: pod, flat: pod };
  },
  // a rack of capsules plugged into twin cores
  capsules(M, w, d, h, near) {
    const { r } = M, core = w * 0.2, H = Math.min(h, 190);
    for (const s of [-1, 1]) {
      const ch = H + 8 + r() * 14, x = s * w * 0.24;
      M.add(x, 0, 0, core, ch, core, { style: STYLE.slit, lit: M.lit * 0.5 });
      M.raw(x, ch, 0, core, 5, core, { g: 'shed', ry: s * Math.PI / 2 });
      const cw = Math.min(near ? 6.2 : 12.4, w * 0.24), chh = cw * 0.84, step = chh + (near ? 1 : 2);
      for (let y = 10; y < H - step; y += step) for (const [ox, oz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        if (ox * s < 0 || r() < 0.14) continue;   // nothing on the inside faces, and a few have been pulled
        const j = (r() - 0.5) * 2.4, px = x + ox * (core / 2 + cw / 2 - 0.4) + (ox ? 0 : j), pz = oz * (core / 2 + cw / 2 - 0.4) + (oz ? 0 : j);
        M.add(px, y + (r() - 0.5) * 1.2, pz, cw, chh, cw, { style: STYLE.pod, lit: 0.55, seed: r() });
      }
    }
    M.add(0, 0, 0, w * 0.9, 10, d * 0.8, { style: STYLE.ribbon });
    for (const t of [0.3, 0.62, 0.9]) M.raw(0, H * t, 0, w * 0.3, 3, 4);
    return { top: H + 24 };
  },
  // chamfered shaft with a glowing lantern on top
  lantern(M, w, d, h, near) {
    const { r } = M, pod = h * (0.3 + 0.1 * r()), s = 0.84, o = { g: 'oct' };
    M.add(0, 0, 0, w, pod, d);
    M.add(0, pod, 0, w * s, h - pod, d * s, o);
    M.raw(0, pod, 0, w * s * 1.08, 2.4, d * s * 1.08, o);
    for (const t of near ? [0.33, 0.66] : []) M.raw(0, pod + (h - pod) * t, 0, w * s * 1.05, 2, d * s * 1.05, o);
    M.raw(0, h - 1, 0, w * s * 1.1, 2.4, d * s * 1.1, o);
    M.lamp(0, h + 1.4, 0, w * s * 0.56, 11, d * s * 0.56, r() < 0.5 ? [0.5, 0.24, 0.08] : [0.12, 0.34, 0.42], { ...o, taper: 0.86 });
    for (let k = 0; k < 8; k++) { const a = (k / 8) * Math.PI * 2 + 0.39; M.raw(Math.cos(a) * w * s * 0.31, h + 1.4, Math.sin(a) * d * s * 0.31, 1.1, 11.5, 1.1); }
    M.raw(0, h + 12.4, 0, w * s * 0.8, 13, d * s * 0.8, { ...o, taper: 0.1 });
    mast(M, 0, h + 24, 0, 18, near ? 2 : 1);
    return { top: h + 42, sign: pod, flat: pod };
  },
  // an exoskeleton: a dark shaft hung inside a cage of braces
  cage(M, w, d, h, near) {
    const { r } = M, W = w * 0.5, D = d * 0.5, bays = clamp(Math.round(h / 42), 2, 7), bh = h / bays, t = Math.max(w * 0.045, 1.6);
    M.add(0, 0, 0, w * 0.88, h, d * 0.88, { style: pick(r, [STYLE.grid, STYLE.ribbon]) });
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) M.raw(sx * W, 0, sz * D, t * 1.5, h + 4, t * 1.5);
    for (let k = 0; k < bays; k++) {
      const y0 = k * bh, y1 = y0 + bh, s = k % 2 ? 1 : -1;
      for (const sz of [-1, 1]) { M.beam([-s * W, y0, sz * D], [s * W, y1, sz * D], t); if (near) M.beam([s * W, y0, sz * D], [-s * W, y1, sz * D], t); }
      for (const sx of [-1, 1]) { M.beam([sx * W, y0, -s * D], [sx * W, y1, s * D], t); if (near) M.beam([sx * W, y0, s * D], [sx * W, y1, -s * D], t); }
      for (const o of [-1, 1]) { M.raw(0, y1 - t / 2, o * D, w, t, t); M.raw(o * W, y1 - t / 2, 0, t, t, d); }
    }
    roofKit(M, 0, h, 0, w * 0.88, d * 0.88, near ? 2 : 1);
    // a crane still parked on top
    if (r() < 0.6) { const cy = h + 22, a = r() * 6.28, c = Math.cos(a), s = Math.sin(a); M.raw(0, h, 0, 1.8, 24, 1.8); M.beam([-c * 9, cy, -s * 9], [c * 27, cy + 2, s * 27], 1.1); M.beam([0, h + 30, 0], [c * 22, cy + 2, s * 22], 0.35); M.beam([0, cy, 0], [0, h + 30, 0], 1); M.raw(-c * 8, cy - 2.6, -s * 8, 3, 3, 3); M.lamp(c * 27, cy + 2.4, s * 27, 0.7, 0.7, 0.7, RED); }
    return { top: h + 30 };
  },
  // cut down to pass under the road: only its roof is ever seen
  stump(M, w, d, h) {
    M.add(0, 0, 0, w, h, d);
    const { r } = M;
    M.raw(w * 0.12, h, d * 0.1, w * 0.5, 2.4, d * 0.42);
    for (const s of [-1, 1]) { M.raw(s * (w / 2 - 0.3), h, 0, 0.6, 1.4, d); M.raw(0, h, s * (d / 2 - 0.3), w - 1.2, 1.4, 0.6); }
    for (let k = 0; k < 3; k++) M.cyl(w * (0.02 + k * 0.1), h + 2.4, d * 0.1, w * 0.04, 0.8);
    M.vent(w * 0.12, h + 3, d * 0.1);
    M.cyl(-w * 0.3, h, d * (0.3 - r() * 0.6), w * 0.09, 4.6);
    M.lamp(w * 0.12, h + 1.4, d * 0.1 + d * 0.21 + 0.15, w * 0.3, 0.3, 0.2, WARM);
    return { top: h + 6 };
  },
};
export const KIND_NAMES = Object.keys(KINDS);
// how often each is built
const MIX = ['sisters', 'sisters', 'cantilever', 'cantilever', 'monolith', 'block', 'block', 'block', 'terraces', 'terraces', 'gate', 'twins', 'twins', 'drum', 'drum', 'twist', 'capsules', 'lantern', 'lantern', 'cage'];
export const chooseKind = (u) => MIX[Math.floor(u * MIX.length) % MIX.length];

export function buildMass(kind, { w, d, h, rnd, style, lit, near = false, mega = false }) {
  const M = new Mass(rnd, style, lit);
  const out = KINDS[kind](M, w, d, h, near, mega);
  if (!M.vents.length && out.flat) {   // nothing on top: a cowl on the shoulder, clear of the tower
    const s = (w * 7.3) % 1 < 0.5 ? -1 : 1, x = s * w * (kind === 'sisters' ? 0.2 : 0.42), z = d * 0.42;
    M.cyl(x, out.flat, z, 1.1, 3); M.vent(x, out.flat + 3, z);
  }
  return { M, parts: M.parts, vents: M.vents, sign: 0, flat: 0, ...out };
}

// Relief for the walls you pass close to: pilasters, string courses, balconies, risers, plant.
// taken lists the boards already hung: { face: 'x'|'z', u0, u1, y0, y1 } in local metres; nothing is built across one.
export function dressWalls(M, w, d, h, side, taken) {
  const { r } = M;
  const clear = (face, u0, u1, y0, y1) => !taken.some((t) => (face === '*' || t.face === face) && t.u0 < u1 && t.u1 > u0 && t.y0 < y1 && t.y1 > y0);
  // put a box on a wall: face z is the one looking back up the road, face x the flank beside it
  const on = (face, u, y, wd, hh, out, o) => (face === 'z' ? M.raw(u, y, d / 2 + out / 2, wd, hh, out, o) : M.raw(side * (w / 2 + out / 2), y, u, out, hh, wd, o));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) M.raw(sx * (w / 2 - 0.9), 0, sz * (d / 2 - 0.9), 2.6, h, 2.6);
  const step = 22 + r() * 22;
  for (let y = 14 + r() * 10; y < h - 6; y += step) if (clear('*', -99, 99, y - 0.5, y + 1.5)) M.raw(0, y, 0, w + 1.3, 1, d + 1.3);
  for (const face of ['z', 'x']) {
    const L = face === 'z' ? w : d, t = r();
    if (t < 0.4) {             // buttress fins
      const p = 5 + r() * 4;
      for (let u = -L / 2 + p; u < L / 2 - p / 2; u += p) if (clear(face, u - 0.7, u + 0.7, 0, h)) on(face, u, 8, 0.9, h - 10, 1.1, {});
    } else if (t < 0.75) {     // a stack of balconies with somebody's light on
      const bw = 5 + r() * 3, u = (r() - 0.5) * (L - bw - 6);
      for (let y = 18; y < h - 8; y += 7.6) if (clear(face, u - bw / 2 - 0.5, u + bw / 2 + 0.5, y - 1, y + 3)) { on(face, u, y, bw, 0.4, 2, {}); on(face, u, y + 0.4, bw, 1.1, 0.25, { ...(face === 'z' ? { z: d / 2 + 1.9 } : { x: side * (w / 2 + 1.9) }) }); }
    }
    // risers, and air conditioners hung wherever there was room
    const ru = (r() < 0.5 ? -1 : 1) * (L / 2 - 3.6);
    for (let k = 0; k < 2; k++) if (clear(face, ru + k * 1.1 - 0.6, ru + k * 1.1 + 0.6, 0, h)) {
      const a = ru + k * 1.1;
      M.cyl(face === 'z' ? a : side * (w / 2 + 0.55), 0, face === 'z' ? d / 2 + 0.55 : a, 0.4, h - 3 - k * 6);
    }
    for (let k = 0; k < 7; k++) { const u = (r() - 0.5) * (L - 10), y = 12 + r() * (h - 20); if (clear(face, u - 1.5, u + 1.5, y - 1, y + 2.5)) on(face, u, y, 1.8, 1.3, 0.9, {}); }
  }
}
