import * as THREE from 'three';
import { G, COMMON } from './glsl.js';
import { V, loft, box, plate, ring, sec, quad, toGeometry } from './bodies.js';
import { newFrame, CANAL } from './track.js';
import { buildSigns, buildHalos, tileRect, H_TILES, V_TILES } from './signs.js';
import { mulberry, clamp, smooth } from './util.js';

// Slow traffic: a junk that sells noodles, a scow full of rubbish, a market on a raft.
// Some sail across above the road, by canals kept open between the towers; some are tied up beside it. Bow is -Z, the deck is near y = 0.
// All of it is steel, and old: plates renewed, holes patched, things bolted on by one owner after another.
// aMat: 0 bare steel, 1 painted steel, 2 roof tile, 3 warm light, 4 sail or awning, 5 lift field, 6 red lamp, 7 rubbish, 8 green glass, 9 spinning fan, 10 galvanised patch, 11 red lead patch, 12 a plate off something else
const M = { steel: 0, paint: 1, tile: 2, warm: 3, cloth: 4, lift: 5, red: 6, junk: 7, glass: 8, fan: 9, zinc: 10, lead: 11, stray: 12 };

const ycyl = (out, x, y0, y1, z, r0, r1, mat, n = 10) => {
  for (let k = 0; k < n; k++) {
    const a = (k / n) * Math.PI * 2, b = ((k + 1) / n) * Math.PI * 2, p = (r, t, y) => V(x + Math.cos(t) * r, y, z + Math.sin(t) * r);
    quad(out, p(r0, a, y0), p(r1, a, y1), p(r1, b, y1), p(r0, b, y0), mat);
    quad(out, p(r1, a, y1), V(x, y1, z), V(x, y1, z), p(r1, b, y1), mat); quad(out, p(r0, b, y0), V(x, y0, z), V(x, y0, z), p(r0, a, y0), mat);
  }
};
// a rod between two points, as a thin square bar
function rod(out, a, b, t, mat) {
  const d = b.clone().sub(a).normalize(), s = new THREE.Vector3().crossVectors(d, Math.abs(d.y) > 0.9 ? V(1, 0, 0) : V(0, 1, 0)).normalize().multiplyScalar(t), u = new THREE.Vector3().crossVectors(s, d).normalize().multiplyScalar(t);
  const c = (p, i, j) => p.clone().addScaledVector(s, i).addScaledVector(u, j), R = [[-1, -1], [-1, 1], [1, 1], [1, -1]];
  R.forEach(([i, j], k) => { const [i1, j1] = R[(k + 1) % 4]; quad(out, c(a, i, j), c(b, i, j), c(b, i1, j1), c(a, i1, j1), mat); });
}
// a sagging line with lanterns on it
function lanterns(out, a, b, sag, n, size = 0.42) {
  const at = (t) => a.clone().lerp(b, t).add(V(0, -sag * 4 * t * (1 - t), 0));
  for (let k = 0; k < n; k++) {
    rod(out, at(k / n), at((k + 1) / n), 0.04, M.steel);
    if (k) { const p = at(k / n), m = k % 3 ? M.warm : M.red; ycyl(out, p.x, p.y - size * 2.3, p.y - size * 1.4, p.z, size * 0.5, size, m, 6); ycyl(out, p.x, p.y - size * 1.4, p.y - size * 0.4, p.z, size, size * 0.5, m, 6); }
  }
}
// a pagoda roof: swept eaves, corners kicked up
function roof(out, y, z, w, d, h) {
  const tiers = [[1.3, 0, 0.16], [1.02, 0.2, 0.05], [0.7, 0.55, 0], [0.42, 1, 0]];
  const loop = ([k, t, kick]) => {
    const W = (w / 2) * k, D = (d / 2) * Math.max(k, 0.55 + 0.45 * k);
    return [[-1, -1], [0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0]].map(([a, b]) => V(a * W, y + t * h + (a && b ? kick * h * 1.6 : 0), z + b * D));
  };
  for (let i = 0; i < tiers.length - 1; i++) { const A = loop(tiers[i]), B = loop(tiers[i + 1]); for (let k = 0; k < 8; k++) quad(out, A[k], A[(k + 1) % 8], B[(k + 1) % 8], B[k], M.tile); }
  const top = loop(tiers[3]); quad(out, top[0], top[2], top[4], top[6], M.tile);
  const eave = loop(tiers[0]); quad(out, eave[0], eave[2], eave[4], eave[6], M.paint);
  for (const k of [0, 2, 4, 6]) { const p = eave[k]; ycyl(out, p.x, p.y - 1.1, p.y - 0.2, p.z, 0.32, 0.32, M.red, 6); }
  box(out, -w * 0.24, w * 0.24, y + h, y + h + 0.35, z - 0.2, z + 0.2, M.paint);
}
// What the years have added to a hull. side(z, y) is the half width of its flank there, for y from lo(z) to hi(z).
function refit(out, seed, z0, z1, side, lo, hi, patches, tyres) {
  const r = mulberry(seed), kinds = [M.zinc, M.lead, M.stray, M.zinc, M.paint];
  for (let i = 0; i < patches; i++) {
    const s = r() < 0.5 ? -1 : 1, w = 1 + r() * 2.6, z = z0 + r() * (z1 - z0 - w), a = lo(z), b = hi(z), h = Math.min(0.7 + r() * 1.1, b - a), y = a + r() * (b - a - h), sk = (r() - 0.5) * 0.25, m = kinds[Math.floor(r() * 5)];
    const at = (zz, yy, o) => V(s * (side(zz, yy) + o), yy, zz), c = [[z, y], [z + w, y + sk], [z + w, y + h + sk], [z, y + h]];
    quad(out, ...c.map(([u, v]) => at(u, v, 0.14)), m);
    c.forEach((p, k) => { const q = c[(k + 1) % 4]; quad(out, at(...p, 0.14), at(...q, 0.14), at(...q, -0.05), at(...p, -0.05), M.steel); });
  }
  // old tyres for fenders, on short chains
  for (let i = 0; i < tyres; i++) for (const s of [-1, 1]) {
    const z = z0 + ((i + 0.3 + r() * 0.4) / tyres) * (z1 - z0), y = lo(z) + 0.35 + r() * 0.5, x = s * (side(z, y) + 0.3), p = (k) => V(x, y + Math.cos(k * 0.7854) * 0.55, z + Math.sin(k * 0.7854) * 0.55);
    for (let k = 0; k < 8; k++) rod(out, p(k), p(k + 1), 0.2, M.fan + 4);
    rod(out, p(0), V(s * side(z, hi(z)), hi(z) + 0.1, z), 0.05, M.steel);
  }
  // a pipe that had to go outside, dodging whatever was there first
  for (const s of [-1, 1]) {
    let z = z0 + 2, y = lo(z) + (hi(z) - lo(z)) * 0.75;
    while (z < z1 - 5) { const n = z + 3 + r() * 4, yn = lo(n) + (hi(n) - lo(n)) * (0.55 + r() * 0.35), X = (a, b) => s * (side(a, b) + 0.32); rod(out, V(X(z, y), y, z), V(X(n, y), y, n), 0.13, r() < 0.4 ? M.zinc : M.steel); rod(out, V(X(n, y), y, n), V(X(n, yn), yn, n), 0.13, M.steel); z = n; y = yn; }
  }
}
// machinery nobody drew: coolers and lockers, each a different make. at: [x, y, z] it stands on
function lumber(out, seed, at) {
  const r = mulberry(seed);
  for (const [x, y, z] of at) {
    const w = 0.6 + r() * 0.6, h = 0.8 + r() * 0.9, d = 0.7 + r() * 0.8, m = [M.zinc, M.stray, M.steel, M.lead][Math.floor(r() * 4)];
    box(out, x - w, x + w, y, y + h, z - d, z + d, m);
    if (r() < 0.6) ycyl(out, x, y + h, y + h + 0.14, z, 0.42, 0.42, M.steel, 8); else rod(out, V(x + w * 0.6, y + h, z), V(x + w * 0.6, y + h + 2 + r() * 2.5, z), 0.05, M.steel);
  }
}
// the arm that carries an engine: a braced spar, a slew ring, a fork round the pivot
function arm(out, x0, [x, y, z, k]) {
  const s = Math.sign(x), e = x - s * 0.5 * k;
  rod(out, V(s * x0, y + 0.9, z), V(e, y, z), 0.42 * k, M.steel);
  for (const q of [-1, 1]) { rod(out, V(s * x0, y + 0.6, z + q * 2.2), V(e, y, z + q * 0.3), 0.16, M.steel); rod(out, V(e, y, z + q * 0.3), V(x, y, z + q * 0.55 * k), 0.2 * k, M.steel); }
  rod(out, V(s * (x0 + 0.3), y + 1.5, z), V(x - s * 0.9 * k, y + 0.5, z), 0.09, M.red);
}
// Engines hang in their own frame: pivot at the origin, breathing in at +Y, blowing out at -Y.
function turbine(out) {
  const st = [[1.9, 0.95], [2.15, 1.2], [1.7, 1.32], [0.5, 1.22], [0.3, 1.36], [-0.1, 1.36], [-0.3, 1.16], [-1.5, 1.0], [-2.3, 0.78]];
  for (let i = 0; i < st.length - 1; i++) { const n = 14; for (let k = 0; k < n; k++) { const p = (j, t) => V(Math.cos(t) * st[j][1], st[j][0], Math.sin(t) * st[j][1]), a = (k / n) * 6.28319, b = ((k + 1) / n) * 6.28319; quad(out, p(i, a), p(i, b), p(i + 1, b), p(i + 1, a), i === 4 ? M.red : M.steel); } }
  ycyl(out, 0, 1.55, 1.6, 0, 0.98, 0.98, M.fan, 14); ycyl(out, 0, 1.6, 2.35, 0, 0.36, 0.04, M.steel, 8);
  for (let k = 0; k < 9; k++) {   // nozzle petals, and pipework along the casing
    const a = (k / 9) * 6.28319, c = Math.cos(a), n = Math.sin(a);
    rod(out, V(c * 0.86, -1.9, n * 0.86), V(c * 0.98, -3.0, n * 0.98), 0.2, M.steel);
    if (k % 3 === 0) { rod(out, V(c * 1.42, 1.5, n * 1.42), V(c * 1.24, -1.2, n * 1.24), 0.11, M.paint); rod(out, V(c * 1.24, -1.2, n * 1.24), V(c * 0.9, -1.8, n * 0.9), 0.11, M.paint); }
  }
  ycyl(out, 0, -2.25, -2.2, 0, 0.74, 0.74, M.lift, 14);
}
function ducted(out) {
  const st = [[0.95, 1.75], [1.1, 2.0], [0.8, 2.25], [-0.5, 2.1], [-0.95, 1.85]], n = 18;
  for (let i = 0; i < st.length - 1; i++) for (let k = 0; k < n; k++) { const p = (j, t) => V(Math.cos(t) * st[j][1], st[j][0], Math.sin(t) * st[j][1]), a = (k / n) * 6.28319, b = ((k + 1) / n) * 6.28319; quad(out, p(i, a), p(i, b), p(i + 1, b), p(i + 1, a), i === 2 && k % 6 === 0 ? M.red : i === 2 ? M.tile : M.steel); }
  ycyl(out, 0, 0.3, 0.34, 0, 1.8, 1.8, M.fan, 18);
  ycyl(out, 0, -1.3, 0.8, 0, 0.3, 0.55, M.steel, 8); ycyl(out, 0, 0.8, 1.25, 0, 0.55, 0.08, M.steel, 8);
  for (let k = 0; k < 3; k++) { const a = (k / 3) * 6.28319; rod(out, V(Math.cos(a) * 0.4, -0.5, Math.sin(a) * 0.4), V(Math.cos(a) * 1.95, -0.5, Math.sin(a) * 1.95), 0.11, M.steel); }
  // the burner ring round the skirt, and three trim vanes below it
  for (let k = 0; k < n; k++) { const a = (k / n) * 6.28319, b = ((k + 1) / n) * 6.28319, p = (r, y, t) => V(Math.cos(t) * r, y, Math.sin(t) * r); quad(out, p(1.85, -0.95, a), p(1.85, -0.95, b), p(1.4, -0.9, b), p(1.4, -0.9, a), M.lift); }
  for (const x of [-0.8, 0, 0.8]) box(out, x - 0.05, x + 0.05, -1.75, -1.0, -1.35, 1.35, M.steel);
}

// where each hull carries them: [x, y, z, size, kind], kind 0 turbine, 1 ducted fan
const pairs = (x, y, list) => list.flatMap(([z, k, kind]) => [[-x, y, z, k, kind], [x, y, z, k, kind]]);
export const ENGINES = {
  junk: pairs(8.3, -1.0, [[-9, 0.95, 1], [11, 1.1, 1]]),
  scow: pairs(9.9, -0.9, [[-23, 1.1, 0], [-7, 1.1, 0], [9, 1.1, 0], [26, 1.35, 0]]),
  market: pairs(11, -0.9, [[-16, 1.15, 1], [1, 0.9, 0], [17, 1.15, 1]]),
};
const SPLAY = 0.5, SWING = 0.55; // most they lean outward, and fore or aft
const engGeo = [];
export function engineGeometry(i) {
  if (!engGeo[i]) { const out = { pos: [], nor: [], mat: [] }; [turbine, ducted][i](out); engGeo[i] = toGeometry(out); }
  return engGeo[i];
}
// How an engine leans at time t. push: -1..1, how hard the barge is driving ahead. Each hunts a little to keep the hull level.
const _e = new THREE.Euler();
export function engineLean(q, [x, , z], t, push, splay = 1) {
  const s = Math.sign(x), ph = x * 1.7 + z * 0.9;
  const out = (0.32 + 0.1 * Math.sin(t * 0.9 + ph) + 0.06 * Math.sin(t * 2.3 + ph * 2)) * splay;
  const aft = clamp(-0.36 * push + 0.1 * Math.sin(t * 0.7 + ph * 1.3) - Math.sign(z) * 0.09, -SWING, SWING);
  return q.setFromEuler(_e.set(aft, 0, s * Math.min(out, SPLAY), 'ZXY'));
}

function junk(out) {
  const U = (w, top, bot) => [[-w, top], [-w * 0.94, (top + bot) / 2], [-w * 0.5, bot], [w * 0.5, bot], [w * 0.94, (top + bot) / 2], [w, top]];
  loft(out, [
    { z: -22, p: U(2.4, 5.4, 3.2) }, { z: -17, p: U(4.4, 3.0, -0.2) }, { z: -8, p: U(5.8, 1.2, -2.8) }, { z: 6, p: U(6, 1.0, -3) }, { z: 15, p: U(5.4, 2.6, -2) }, { z: 21, p: U(4.8, 5.2, 1.2) },
  ], M.paint);
  // rubbing strakes and a rail along the sheer
  const sheer = [[-22, 2.4, 5.4], [-17, 4.4, 3.0], [-8, 5.8, 1.2], [6, 6, 1.0], [15, 5.4, 2.6], [21, 4.8, 5.2]];
  for (const s of [-1, 1]) for (let i = 0; i < 5; i++) {
    const [z0, w0, y0] = sheer[i], [z1, w1, y1] = sheer[i + 1];
    rod(out, V(s * w0, y0, z0), V(s * w1, y1, z1), 0.28, M.paint); rod(out, V(s * w0, y0 + 1.2, z0), V(s * w1, y1 + 1.2, z1), 0.09, M.paint); rod(out, V(s * w0, y0, z0), V(s * w0, y0 + 1.2, z0), 0.09, M.paint);
    rod(out, V(s * w0 * 0.99, y0 - 1.4, z0), V(s * w1 * 0.99, y1 - 1.4, z1), 0.16, M.steel);
  }
  // eyes on the bow
  for (const s of [-1, 1]) { rod(out, V(s * 3.7, 2.7, -18.6), V(s * 4.1, 2.7, -18.2), 0.62, M.warm); rod(out, V(s * 4.0, 2.7, -18.6), V(s * 4.35, 2.7, -18.2), 0.26, M.steel); }
  // the kitchen, open to the street all along both sides
  box(out, -4.2, 4.2, 1.0, 2.6, -6, 9, M.paint); box(out, -4.0, 4.0, 2.6, 4.6, -5.8, 8.8, M.warm);
  for (const s of [-1, 1]) {
    for (let k = 0; k <= 6; k++) box(out, s * 4.1 - 0.14, s * 4.1 + 0.14, 2.5, 4.9, -5.9 + k * 2.45 - 0.14, -5.9 + k * 2.45 + 0.14, M.paint);
    box(out, Math.min(s * 4.1, s * 5.2), Math.max(s * 4.1, s * 5.2), 2.4, 2.58, -6, 9, M.paint);      // counter
    plate(out, [[4.1, 4.9], [6.4, 4.1], [6.4, 4.2], [4.1, 5.05]], -6, 9, (u, v, t) => V(s * u, v, t), M.cloth); // awning
    for (let k = 0; k < 7; k++) ycyl(out, s * 5.7, 1.1, 1.9, -5 + k * 2.2, 0.3, 0.36, M.steel, 6);     // stools
  }
  roof(out, 4.9, 1.5, 10, 16.5, 3);
  box(out, -2.6, 2.6, 7.4, 9.6, -2.5, 5.5, M.warm); for (const x of [-2.6, 2.6]) for (const z of [-2.5, 0.2, 2.8, 5.5]) box(out, x - 0.14, x + 0.14, 7.4, 9.7, z - 0.14, z + 0.14, M.paint);
  roof(out, 9.6, 1.5, 6.6, 9.6, 2.6);
  // stern castle
  box(out, -3.8, 3.8, 3.4, 6.2, 12.5, 19, M.paint); box(out, -3.86, 3.86, 4.4, 5.5, 13.4, 18.2, M.warm); roof(out, 6.2, 15.8, 8.4, 7.4, 2.4);
  ycyl(out, 1.6, 7.2, 11.4, 9.8, 0.34, 0.34, M.steel, 8); ycyl(out, 1.6, 11.4, 11.9, 9.8, 0.7, 0.1, M.steel, 8);     // the range flue
  // battened sails
  for (const [z, h, w] of [[-12, 19, 8.5], [10.8, 13, 5.5]]) {
    const y0 = z < 0 ? 4 : 11.5;
    ycyl(out, 0, y0 - 3, y0 + h, z, 0.3, 0.16, M.paint, 8);
    const edge = Array.from({ length: 7 }, (_, k) => { const t = k / 6; return [z - w * 0.28 * (1 - t * 0.3), z + w * (0.95 - 0.25 * t - 0.45 * t * t), y0 + 0.6 + t * (h - 2.4) + t * 1.0]; });
    for (let k = 0; k < 6; k++) {
      const [a0, b0, y] = edge[k], [a1, b1, yy] = edge[k + 1], lean = 1.1, mid = 0.35;
      plate(out, [[a0, y], [b0, y + lean], [(b0 + b1) / 2 - mid, (y + yy) / 2 + lean], [b1, yy + lean], [a1, yy]], -0.05, 0.05, (u, v, t) => V(t, v, u), M.cloth);
      rod(out, V(0, y, a0 - 0.3), V(0, y + lean, b0 + 0.3), 0.1, M.paint);
    }
  }
  lanterns(out, V(0, 6.4, -21.6), V(0, 21, -12), 1.2, 7); lanterns(out, V(0, 21, -12), V(0, 23, 10.8), 5, 13); lanterns(out, V(0, 23, 10.8), V(0, 6.6, 20.8), 1.5, 7);
  for (const s of [-1, 1]) lanterns(out, V(s * 4.4, 4.4, -17), V(s * 5.8, 6, -6), 1, 6);
  const along = (z, j) => { let i = 0; while (i < 4 && z > sheer[i + 1][0]) i++; const t = clamp((z - sheer[i][0]) / (sheer[i + 1][0] - sheer[i][0]), 0, 1); return sheer[i][j] + (sheer[i + 1][j] - sheer[i][j]) * t; };
  refit(out, 11, -17, 19, (z, y) => along(z, 1) * (1 - 0.06 * clamp((along(z, 2) - y) / 1.9, 0, 1)), (z) => along(z, 2) - 1.8, (z) => along(z, 2) - 0.1, 22, 4);
  // lengths of rail lost, and made good with whatever plate there was
  for (const [s, i, m] of [[1, 1, M.zinc], [-1, 2, M.stray], [1, 3, M.lead]]) { const [za, wa, ya] = sheer[i], [zb, wb, yb] = sheer[i + 1], g = (t, h) => V(s * (wa + (wb - wa) * t + 0.12), ya + (yb - ya) * t + h, za + (zb - za) * t); quad(out, g(0.12, 0), g(0.6, 0), g(0.6, 1.25), g(0.12, 1.05), m); }
  lumber(out, 5, [[-3.2, 1.7, -8.6], [2.9, 1.7, -9], [-3.4, 3.2, 11], [3.3, 4.6, 19.8]]);
  for (const e of ENGINES.junk) arm(out, 5.2, e);
}

function scow(out) {
  for (const e of ENGINES.scow) arm(out, 7, e);
  const r = mulberry(77);
  loft(out, [{ z: -34, p: sec(5.6, 1.4, -0.6, 0.5) }, { z: -30, p: sec(7.2, 1.4, -3, 0.8) }, { z: 30, p: sec(7.2, 1.4, -3, 0.8) }, { z: 34, p: sec(6.4, 1.4, -1.4, 0.6) }], M.steel);
  for (const s of [-1, 1]) {
    box(out, s * 6.9 - 0.3, s * 6.9 + 0.3, 1.4, 5.4, -28, 17, M.steel);
    for (let k = 0; k < 16; k++) box(out, s * 7.35 - 0.2, s * 7.35 + 0.2, -2.2, 5.6, -28 + k * 3 - 0.2, -28 + k * 3 + 0.2, M.steel);
    box(out, s * 7.3 - 0.1, s * 7.3 + 0.1, 5.4, 5.6, -28, 17, M.warm);
  }
  box(out, -7, 7, 1.4, 4.6, -28.4, -28, M.steel); box(out, -7, 7, 1.4, 5.4, 17, 17.4, M.steel);
  for (const z of [-13, 2]) box(out, -7, 7, 1.4, 4.8, z - 0.2, z + 0.2, M.steel);
  refit(out, 23, -29, 29, () => 7.2, () => -1.9, () => 1.2, 20, 5); refit(out, 29, -27, 16, () => 7.2, () => 1.6, () => 5.2, 18, 0);
  lumber(out, 9, [[-3.6, 5.4, 27], [3.7, 5.4, 22], [-4, 5.4, 21.5], [0, 9.4, 23], [3.9, 5.4, 30]]);
  // the load: heaped highest down the middle
  for (let k = 0; k < 230; k++) {
    const x = (r() - 0.5) * 12.6, z = -27 + r() * 43, s = 0.5 + r() * 1.5, top = 3.2 + 4.6 * Math.exp(-(x * x) / 14) * (0.7 + 0.5 * Math.sin(z * 0.35 + 1));
    const y = 2.4 + (top - 2.4) * (0.55 + 0.45 * r()), a = r() * 3.14, c = Math.cos(a) * s, n = Math.sin(a) * s, h = s * (0.3 + r() * 0.9), t = (r() - 0.5) * s;
    plate(out, [[-c, -n], [n, -c], [c, n], [-n, c]], -h, h, (u, v, q) => V(x + u, y + q + (u * t) / s, z + v), M.junk);
  }
  for (let k = 0; k < 9; k++) { const x = (r() - 0.5) * 9, z = -25 + r() * 38, y = 4.6 + r() * 2, a = r() * 6.28; rod(out, V(x, y, z), V(x + Math.cos(a) * 4, y + r() * 3, z + Math.sin(a) * 4), 0.13, M.steel); }
  // pusher: wheelhouse, stacks, flood
  loft(out, [{ z: 18, p: sec(5, 5.4, 1, 0.5) }, { z: 31, p: sec(5, 5.4, 1, 0.5) }], M.steel);
  loft(out, [{ z: 19.2, p: sec(3.4, 9.4, 5.2, 0.4) }, { z: 25, p: sec(3.4, 9.4, 5.2, 0.4) }], M.steel); box(out, -3.5, 3.5, 7.2, 8.6, 19.0, 25.2, M.warm); for (const x of [-3.5, -1.2, 1.2, 3.5]) box(out, x - 0.16, x + 0.16, 7, 8.8, 18.9, 25.3, M.steel);
  for (const s of [-1, 1]) { ycyl(out, s * 2.6, 5.4, 11.8, 28, 0.75, 0.6, M.steel); ycyl(out, s * 2.6, 11.8, 12, 28, 0.5, 0.5, M.red); }
  // grab crane straddling the hold
  ycyl(out, 0, 1.4, 11, 2, 1, 0.8, M.steel); box(out, -1.8, 1.8, 11, 13.6, 0, 4.6, M.steel); box(out, -1.3, 1.3, 11.6, 13, -0.08, 0, M.warm);
  rod(out, V(0, 12.4, 0), V(0, 19.4, -15), 0.4, M.steel); rod(out, V(0, 13.6, 3), V(0, 17.6, 2), 0.2, M.steel); rod(out, V(0, 17.6, 2), V(0, 19.4, -15), 0.09, M.steel); rod(out, V(0, 19.4, -15), V(0, 9.6, -15.6), 0.07, M.steel);
  for (const s of [-1, 1]) plate(out, [[0, 9.8], [s * 1.8, 8.6], [s * 1.3, 6.9], [s * 0.2, 6.6]], -16.6, -14.6, (u, v, t) => V(u, v, t), M.steel);
  ycyl(out, 0, 19.4, 20, -15, 0.35, 0.35, M.red, 6);
  for (const z of [-24, -8, 8, 24]) for (const s of [-1, 1]) box(out, s * 7.6 - 0.15, s * 7.6 + 0.15, 0.2, 0.7, z - 0.4, z + 0.4, M.red);
}

function market(out) {
  const r = mulberry(31);
  loft(out, [{ z: -25, p: sec(5.4, 0.8, -0.8, 0.4) }, { z: -21, p: sec(8, 0.8, -1.8, 0.6) }, { z: 21, p: sec(8, 0.8, -1.8, 0.6) }, { z: 25, p: sec(5.4, 0.8, -0.8, 0.4) }], M.paint);
  // ribs across the bottom: some doubled, some gone, none quite where the drawing had them
  for (let k = 0; k < 13; k++) { const z = -20.5 + k * 3.4 + 0.9 * Math.sin(k * 2.7), w = 0.35 + 0.35 * Math.abs(Math.sin(k * 5.1)); if (k !== 4 && k !== 9) box(out, k % 5 === 2 ? -3 : -8.2, k % 5 === 3 ? 4.5 : 8.2, -2.1 - w * 0.4, -1.7, z, z + w, k % 4 === 1 ? M.zinc : M.steel); }
  // stalls down both sides, each under its own awning
  for (const s of [-1, 1]) for (let k = 0; k < 8; k++) {
    const z = -20 + k * 5.2, w = 4.2, h = 2.5 + r() * 0.8, x0 = s * 4.2, x1 = s * 7.2, a = Math.min(x0, x1), b = Math.max(x0, x1);
    if (k === 5 && s > 0) continue;   // the gangway
    box(out, a, b, 0.8, 1.9, z, z + w, M.paint); box(out, a + 0.2, b - 0.2, 1.9, 1.98, z + 0.2, z + w - 0.2, r() < 0.5 ? M.junk : M.warm);
    box(out, s * 4.1 - 0.1, s * 4.1 + 0.1, 0.8, h + 1, z, z + w, r() < 0.6 ? M.warm : M.paint);
    plate(out, [[4, h + 1.4], [8.6, h + 0.4], [8.6, h + 0.52], [4, h + 1.55]], z - 0.2, z + w + 0.2, (u, v, t) => V(s * u, v, t), k % 3 ? M.cloth : M.tile);
    for (const q of [z, z + w]) rod(out, V(s * 8.2, 0.8, q), V(s * 8.2, h + 0.5, q), 0.07, M.steel);
  }
  // rooms stacked over the middle, washing out, a glasshouse on top
  for (let l = 0; l < 3; l++) for (let k = 0; k < 6 - l; k++) {
    const z = -17 + k * 5.7 + l * 2.4, y = 4.6 + l * 3, o = (r() - 0.5) * 1.6;
    if (r() < 0.12) continue;
    box(out, -3.6 + o, 3.6 + o, y, y + 2.8, z, z + 5.3, r() < 0.3 ? M.cloth : [M.steel, M.paint, M.stray, M.zinc, M.lead][(k * 3 + l * 2) % 5]);
    for (const s of [-1, 1]) if (r() < 0.75) box(out, s * 3.65 + o - 0.05, s * 3.65 + o + 0.05, y + 0.9, y + 2, z + 1, z + 3 + r() * 1.4, M.warm);
    if (r() < 0.5) box(out, 3.6 + o, 4.8 + o, y, y + 0.15, z + 0.4, z + 4.9, M.steel);
  }
  for (const s of [-1, 1]) for (let k = 0; k < 7; k++) rod(out, V(s * 3.9, 0.8, -17 + k * 5.6), V(s * 3.9, 4.6, -17 + k * 5.6), 0.16, M.steel);
  loft(out, [{ z: -9, p: ring(3, 0, 13.6, 14, 3.2) }, { z: 3, p: ring(3, 0, 13.6, 14, 3.2) }], M.glass, (i, k) => (k % 2 ? M.glass : M.steel));
  ycyl(out, 0.5, 10.6, 14.4, 9, 1.9, 1.9, M.steel, 12); ycyl(out, 0.5, 14.4, 15.6, 9, 2.1, 0.1, M.steel, 12);
  ycyl(out, 0, 0.8, 22, -19.5, 0.26, 0.14, M.steel, 6); ycyl(out, 0, 0.8, 20, 19.5, 0.26, 0.14, M.steel, 6);
  for (const s of [-1, 1]) { lanterns(out, V(0, 21, -19.5), V(s * 8.2, 4, 0), 1.5, 9); lanterns(out, V(s * 8.2, 4, 0), V(0, 19, 19.5), 1.5, 9); }
  lanterns(out, V(0, 21.6, -19.5), V(0, 19.8, 19.5), 2.4, 16);
  refit(out, 41, -20, 20, () => 8, () => -1.3, () => 0.6, 18, 6);
  lumber(out, 13, [[-2.4, 13.4, 5], [2.6, 10.6, 12], [-2.2, 7.4, -18], [2.2, 7.4, 14.5], [-6, 0.8, 22.4], [5, 0.8, -22.6]]);
  for (const e of ENGINES.market) arm(out, 7.8, e);
}

// half width, keel depth, and where a sign can hang: [x, y, z, w, h, faces sideways]
export const BARGES = [
  { name: 'junk', build: junk, half: 11, draft: 5.4, signs: [[0, 14.2, 1.5, 9, 2.25, 1], [5.1, 9.4, 15.8, 1.7, 6.8, 0], [-5.1, 9.4, 15.8, 1.7, 6.8, 0]] },
  { name: 'scow', build: scow, half: 13.6, draft: 5.4, signs: [[0, 7.6, 31.2, 6, 1.5, 0]] },
  { name: 'market', build: market, half: 13.8, draft: 4.4, signs: [[0, 18.6, -3, 13, 3.25, 1], [4.6, 12, 22, 1.9, 7.6, 0], [-4.6, 10, -22, 1.9, 7.6, 0]] },
];
const cache = [];
export function bargeGeometry(i) {
  if (!cache[i]) { const out = { pos: [], nor: [], mat: [] }; BARGES[i].build(out); cache[i] = toGeometry(out); }
  return cache[i];
}

const vert = /* glsl */ `
attribute float aMat; varying float vMat; varying vec3 vP; varying vec3 vN; varying vec3 vO; varying vec3 vView; varying float vEng;
void main(){
  vEng = 0.; vMat = aMat; vP = position; vO = normal; vec3 n = normal; vec4 p = vec4(position, 1.);
  #ifdef USE_INSTANCING
    vEng = 1.; p = instanceMatrix * p; n = mat3(instanceMatrix) * n;
  #endif
  vN = normalize(mat3(modelMatrix) * n); vec4 mv = modelViewMatrix * p; vView = mv.xyz; gl_Position = projectionMatrix * mv; }`;
const frag = /* glsl */ `
${COMMON}
uniform vec3 uCloth; uniform vec3 uTile; uniform vec3 uPaint; uniform float uSeed;
varying float vMat; varying vec3 vP; varying vec3 vN; varying vec3 vO; varying vec3 vView; varying float vEng;
// Old plate: paint faded sheet by sheet, some sheets renewed, chipped back to rust along the seams and weeping down from them.
// worn: 0 cared for, 1 given up on. shine comes back as how much sound metal is left to catch the light.
vec3 plating(vec2 uv, vec3 paint, float renewed, float worn, float near, out float shine){
  // long strakes, butted wherever the sheet ran out
  const vec2 SH = vec2(7.4, 2.35);
  vec2 g = uv / SH; g.x += hash11(floor(g.y) * 3.7 + floor(uSeed));
  vec2 id = floor(g), f = fract(g);
  float h = hash21(id + floor(uSeed)), h2 = hash21(id * 1.7 + floor(uSeed) + 9.);
  float n = fbm(uv * .55 + uSeed), fine = fbm(uv * 3.3 + uSeed * 2.);
  vec3 c = paint * (.75 + .25 * h2 + .4 * n);
  h /= max(renewed, .001);
  c = h < .45 ? vec3(.15, .158, .165) * (.75 + .5 * fine) : h < .75 ? vec3(.2, .06, .035) * (.7 + .5 * n) : h < 1. ? uCloth.bgr * .22 : c;
  vec2 e = min(f, 1. - f) * SH;
  float edge = min(e.x, e.y);
  float chip = smoothstep(.0, .13, worn * .3 - .27 + .13 * exp(-edge * 6.) + (n - .47) * .85 + (fine - .47) * .6);
  vec3 rust = mix(vec3(.035, .022, .017), vec3(.15, .066, .03), smoothstep(.35, .75, fine));
  c = mix(c, rust, chip);
  // rust weeping from the seam above, and soot settled over everything
  float weep = smoothstep(.5, .78, vnoise(vec2(uv.x * 4.5, uv.y * .3) + uSeed)) * (.35 + .65 * f.y);
  c = mix(c, vec3(.075, .04, .026), weep * (.35 + .4 * worn));
  c *= .6 + .6 * vnoise(uv * .23 + 40.);
  float seam = smoothstep(.05, .02, edge) * near;
  c = mix(c, vec3(.02), seam * .55) + vec3(.06) * smoothstep(.045, .0, abs(edge - .1)) * near * (.4 + .6 * fine);
  vec2 rv = vec2(fract(uv.x * 3.2) - .5, (e.y - .2) * 3.2);
  c *= 1. + .8 * near * near * (smoothstep(.2, .1, length(rv - vec2(0., .04))) - smoothstep(.24, .14, length(rv + vec2(0., .07))));
  shine = (1. - chip) * (.5 + .5 * h2);
  return c;
}
// Floors and bottoms: sheets cut to whatever fitted, no two alike and none in rows. Each patch of deck is split again and again
// at uneven places, so the joints never line up into a grid.
vec3 decking(vec2 uv, vec3 paint, float under, float near, out float shine){
  float sd = floor(uSeed);
  vec2 c = vec2(13.7, 10.9), q = uv + sd * 3.7; q.y += hash11(floor(q.x / c.x) + sd) * c.y;   // each run of deck starts somewhere else
  vec2 g = floor(q / c), lo = g * c, hi = lo + c;
  float h = hash21(g + sd);
  for (int i = 0; i < 4; i++) {
    vec2 s = hi - lo; float at = mix(.27, .73, fract(h * 7.31));
    if (i > 1 && fract(h * 3.7) < .35) break;   // some sheets were left whole
    if (s.x > s.y) { float x = mix(lo.x, hi.x, at); if (q.x < x) { hi.x = x; h = fract(h * 17.3 + .31); } else { lo.x = x; h = fract(h * 29.7 + .73); } }
    else { float y = mix(lo.y, hi.y, at); if (q.y < y) { hi.y = y; h = fract(h * 13.9 + .17); } else { lo.y = y; h = fract(h * 23.1 + .59); } }
  }
  vec2 e = min(q - lo, hi - q);
  float edge = min(e.x, e.y), big = fbm(uv * .13 + sd), mid = fbm(uv * .47 + sd + 11.), fine = fbm(uv * 2.7 + sd * 2.);
  vec3 col = mix(paint * .55, vec3(.085, .088, .09), under > .5 ? .65 : .4) * (.75 + .3 * fract(h * 5.3));
  if (fract(h * 11.) < .13) col = vec3(.13, .137, .143) * (.8 + .4 * fine);
  // paint walked off, rust in the hollows, old spills, soot: at sizes that owe nothing to the sheets
  float worn = smoothstep(.42, .66, big + (mid - .47) * .5);
  col = mix(col, vec3(.1, .102, .1) * (.7 + .6 * fine), worn * .6);
  col = mix(col, mix(vec3(.04, .024, .017), vec3(.13, .06, .03), fine), smoothstep(.5, .72, mid + (fine - .47) * .5) * .75);
  float spill = smoothstep(.56, .64, fbm(uv * .21 + sd + 50.));
  col *= (1. - .55 * spill) * (.55 + .8 * vnoise(uv * .17 + 70.));
  col *= 1. - .45 * smoothstep(.06, .015, edge) * near * (.35 + .65 * vnoise(uv * 1.3));   // joints, half filled with dirt
  shine = (.25 + .75 * spill) * (1. - .5 * worn);
  return col;
}
void main(){
  vec3 N = normalize(vN), V = worldDir(vView);
  if (dot(N, V) > 0.) N = -N;
  vec3 em = vec3(0.), alb = vec3(.06);
  float grime = .55 + .75 * fbm(vP.zy * .5 + vP.x * .3 + uSeed);
  float flick = .88 + .12 * vnoise(vec2(uTime * 5., floor(vP.z * .4) * 3. + uSeed));
  vec3 an = abs(vO);
  vec2 fuv = an.y > .7 ? vP.zx : an.x > an.z ? vP.zy : vP.xy;
  float near = smoothstep(170., 40., length(vView)), shine = 0.;
  bool flat_ = an.y > .7 && vEng < .5;
  if (flat_ && vMat < 1.5) alb = decking(fuv, vMat < .5 ? vec3(.1, .105, .11) : uPaint, step(vP.y, -.4), near, shine);
  else if (vMat < .5) alb = plating(fuv, vec3(.075, .08, .084), .12, .5, near, shine);
  else if (vMat < 1.5) alb = plating(fuv, uPaint, .2, .4, near, shine);
  else if (vMat < 2.5) { float run = abs(vO.x) > abs(vO.z) ? vP.z : vP.x; alb = uTile * grime * (.55 + .6 * abs(sin(run * 5.))); }
  else if (vMat < 3.5) { float pane = .35 + .65 * step(.12, fract(vP.z * .82)) * step(.1, fract(vP.y * .9)); em = vec3(1., .56, .2) * 1.9 * flick * (.45 + .75 * hash21(floor(vP.zy * vec2(.82, .5)) + uSeed)) * pane; }
  else if (vMat < 4.5) { alb = uCloth * (.7 + .4 * grime) * (.8 + .2 * step(.5, fract(vP.z * .9))); em = uCloth * .28 * flick; }   // lit through from the lamps behind
  else if (vMat < 5.5) { float r = .7 + .3 * sin(uTime * 6. + vP.z); em = vec3(.3, .7, 1.) * 2.6 * r; }
  else if (vMat < 6.5) em = vec3(1., .14, .06) * 2.6 * flick;
  else if (vMat > 12.5) alb = vec3(.012) * grime;   // rubber
  else if (vMat > 9.5) { vec3 c = vMat < 10.5 ? vec3(.17, .18, .19) : vMat < 11.5 ? vec3(.24, .07, .04) : mix(vec3(.3, .2, .03), vec3(.03), step(.5, fract((fuv.x + fuv.y) * .7))); alb = plating(fuv + 50., c, 0., vMat < 10.5 ? .1 : .45, near * .6, shine); }
  else if (vMat < 7.5) { float h = hash21(floor(vP.xz * .8) + floor(vP.y * .7)); alb = (h < .4 ? vec3(.10, .09, .08) : h < .6 ? vec3(.2, .07, .04) : h < .8 ? vec3(.05, .1, .13) : vec3(.22, .2, .16)) * grime; }
  else if (vMat > 8.5) {   // blades, blurred into a turning disc with the burner showing through
    float a = atan(vP.z, vP.x) - uTime * 9., r = length(vP.xz);
    alb = vec3(.12) * (.4 + .6 * smoothstep(.2, .9, sin(a * 5. + r * 1.5))); em = vec3(.2, .5, 1.) * .5 * smoothstep(.3, -.7, sin(a * 5. + r * 1.5));
  }
  else { alb = vec3(.01); em = vec3(.35, 1., .4) * .5 * (.4 + .6 * vnoise(vP.zy * 1.6)); }
  // its own lamps hang over the deck; the lift field lights whatever is under it
  vec3 own = vec3(1., .5, .18) * (.9 * exp(-abs(vP.y - 4.) * .16)) * (.5 + .5 * abs(N.x) + .3 * max(N.y, 0.)) * flick + vec3(.25, .6, 1.) * max(-N.y, 0.) * .7;
  alb *= 1. + vEng * 1.2; own += vEng * vec3(.3, .7, 1.2) * 2.5 * smoothstep(-.4, -2.6, vP.y);   // nozzles lit by their own burn
  vec3 light = skyBase(N) * 2.4 + uFogGlow * .8 + vec3(.03) + own + spill(vView, N) + lampLight(vView, N) + uFlash * vec3(.3, .36, .5);
  vec3 col = alb * light + skyBase(reflect(V, N)) * pow(1. - max(dot(-V, N), 0.), 4.) * .25 * uRain;
  // the deck lamps are warm; steel is not
  if (vMat < 2. || vMat > 9.5) col = mix(col, vec3(dot(col, vec3(.3, .5, .2))) * vec3(.95, 1., 1.08), .38);
  // wet steel: the sky and the lamps lie along it in long smears
  vec3 R = reflect(V, normalize(N + (vnoise(fuv * 2.3) - .5) * .25));
  col += shine * (.16 + .5 * pow(1. - max(dot(-V, N), 0.), 3.)) * (skyBase(R) * 1.6 + own * .12 + spill(vView, N) * .25);
  gl_FragColor = vec4(applyFog(col + em, vView, mix(1., .72, clamp(dot(em, vec3(.5)), 0., 1.))), 1.);
}`;
// exhaust: a tapering jet with standing shocks, thrown whichever way the engine leans
const jetGeo = new THREE.CylinderGeometry(1, 1, 1, 16, 12, true).translate(0, -0.5, 0);
const jetVert = /* glsl */ `
attribute vec2 aJet; varying vec2 vU; varying vec3 vView; varying vec3 vN; varying float vK;
void main(){
  float t = -position.y; vU = vec2(t, uv.x); vK = aJet.y;
  vec3 p = position; p.xz *= mix(aJet.x, aJet.x * (aJet.x > 1. ? .55 : 1.7), t); p.y *= aJet.x > 1. ? 7. : 10.;
  vec4 mv = modelViewMatrix * instanceMatrix * vec4(p, 1.);
  vN = normalize(mat3(modelViewMatrix) * mat3(instanceMatrix) * vec3(normal.x, 0., normal.z)); vView = mv.xyz;
  gl_Position = projectionMatrix * mv;
}`;
const jetFrag = /* glsl */ `
${COMMON}
varying vec2 vU; varying vec3 vView; varying vec3 vN; varying float vK;
void main(){
  float t = clamp(vU.x, 0., 1.), body = pow(clamp(abs(dot(normalize(vN), normalize(vView))), 0., 1.), 1.6);
  float shock = .7 + .5 * pow(.5 + .5 * cos(t * 34. - .6), 3.) * (1. - t);
  float lick = .6 + .6 * vnoise(vec2(vU.y * 12., t * 5. - uTime * 7.) + vK * 30.);
  vec3 c = mix(vec3(.75, .92, 1.), vec3(.1, .32, 1.), smoothstep(0., .35, t));
  c *= body * pow(1. - t, 1.8) * shock * lick * (.85 + .15 * sin(uTime * 23. + vK * 50.));
  gl_FragColor = vec4(c * 1.5 * exp(-length(vView) * uFogDensity * uAboveK * .6) * through(length(vView)) * (1. - unborn(vView)), 1.);
}`;
const jetMat = new THREE.ShaderMaterial({ uniforms: { ...G }, vertexShader: jetVert, fragmentShader: jetFrag, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
// what the yards had: sea green, mustard, grey, a white long gone, oxide red
const PAINTS = [[0.05, 0.15, 0.14], [0.26, 0.16, 0.035], [0.1, 0.12, 0.13], [0.27, 0.26, 0.22], [0.2, 0.05, 0.035], [0.05, 0.09, 0.17]];
const CLOTHS = [[0.75, 0.05, 0.03], [0.7, 0.28, 0.04], [0.08, 0.3, 0.36], [0.55, 0.06, 0.24]], TILES = [[0.05, 0.16, 0.12], [0.22, 0.05, 0.03], [0.08, 0.09, 0.16]];

const _q = new THREE.Quaternion(), _m = new THREE.Matrix4(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _d = new THREE.Vector3();
class Barge {
  constructor(kind, rnd, P) {
    this.kind = kind;
    this.group = new THREE.Group();
    const u = { ...G, uCloth: { value: new THREE.Vector3(...CLOTHS[Math.floor(rnd() * 4)]) }, uTile: { value: new THREE.Vector3(...TILES[Math.floor(rnd() * 3)]) }, uSeed: { value: rnd() * 50 } };
    u.uPaint = { value: new THREE.Vector3(...PAINTS[Math.floor(u.uSeed.value * 7.3) % PAINTS.length]) };
    this.mat = new THREE.ShaderMaterial({ uniforms: u, vertexShader: vert, fragmentShader: frag, side: THREE.DoubleSide });
    this.group.add(new THREE.Mesh(bargeGeometry(kind), this.mat));
    this.col = P.neon[Math.floor(rnd() * 4) % 4];
    const signs = BARGES[kind].signs.map(([x, y, z, w, h, side]) => ({
      p: V(x, y, z), r: side ? V(0, 0, 1) : V(1, 0, 0), u: V(0, 1, 0), w: side ? w : w, h,
      rect: tileRect(h > w, Math.floor(rnd() * (h > w ? V_TILES : H_TILES))), c1: this.col, c2: P.neon[Math.floor(rnd() * 4) % 4], seed: rnd(), mode: rnd() < 0.2 ? 1 : 0, gain: 1,
    }));
    this.extra = [buildSigns(signs), buildHalos([...signs.map((s) => ({ p: s.p, w: s.w, h: s.h, col: [s.c1.r * 0.5, s.c1.g * 0.5, s.c1.b * 0.5] })), { p: V(0, 4, 0), w: 22, h: 14, col: [0.5, 0.24, 0.08] },
      ...ENGINES[BARGES[kind].name].map(([x, y, z, k]) => ({ p: V(x + Math.sign(x) * 0.9, y - 2.4 * k, z), w: 6 * k, h: 6 * k, col: [0.12, 0.32, 0.6] }))])];
    this.group.add(...this.extra);
    // engines: one instanced mesh per kind aboard, and a jet for each
    this.engines = ENGINES[BARGES[kind].name];
    this.sets = [0, 1].map((type) => {
      const list = this.engines.filter((e) => e[4] === type);
      if (!list.length) return null;
      const im = new THREE.InstancedMesh(engineGeometry(type), this.mat, list.length), g = jetGeo.clone();
      g.setAttribute('aJet', new THREE.InstancedBufferAttribute(new Float32Array(list.flatMap(() => [type ? 1.75 : 0.72, rnd()])), 2));
      const jet = new THREE.InstancedMesh(g, jetMat, list.length);
      this.group.add(im, jet);
      return { list, im, jet, drop: type ? -1 : -2.3 };
    }).filter(Boolean);
    this.group.traverse((o) => { o.frustumCulled = false; });
    this.bob = rnd() * 6.28;
    this.light = { x: 0, y: 0, z: 0, r: 1, g: 0.55, b: 0.25, pw: 1.1 };
  }
  // sit it at a point, level, heading along dir
  pose(pos, dir, time, push = 0, splay = 1) {
    const g = this.group;
    g.position.copy(pos); g.position.y += Math.sin(time * 0.6 + this.bob) * 0.8 + Math.sin(time * 0.37 + this.bob * 3) * 0.6;   // a long swell
    g.rotation.set(Math.sin(time * 0.43 + this.bob) * 0.022, Math.atan2(-dir.x, -dir.z), Math.sin(time * 0.51 + this.bob * 2) * 0.034, 'YXZ');
    for (const { list, im, jet, drop } of this.sets) {
      list.forEach((e, i) => {
        engineLean(_q, e, time + this.bob, push, splay);
        im.setMatrixAt(i, _m.compose(_p.set(e[0], e[1], e[2]), _q, _s.setScalar(e[3])));
        _p.addScaledVector(_d.set(0, 1, 0).applyQuaternion(_q), drop * e[3]);
        jet.setMatrixAt(i, _m.compose(_p, _q, _s));
      });
      im.instanceMatrix.needsUpdate = jet.instanceMatrix.needsUpdate = true;
    }
    this.light.x = g.position.x; this.light.y = g.position.y; this.light.z = g.position.z;
  }
  dispose(scene) { scene.remove(this.group); this.mat.dispose(); for (const { im, jet } of this.sets) { im.dispose(); jet.dispose(); jet.geometry.dispose(); } for (const m of this.extra) { m.geometry.dispose(); m.dispose(); } }
}

// Sailing a canal: out from one side, up over the road, down on the other, round, and back again.
// ph is the phase of the round trip, 0 over the road. Gives metres along the canal and off its middle, height
// above the road, and heading (0 = along the canal). It swings round slowly and carries its way sideways while it does.
export function sail(ph, t, seed, o = {}) {
  const w = seed * 40;
  o.along = CANAL.reach * Math.sin(ph);
  o.off = 3.5 * Math.sin(ph * 0.5 + w) + 1.5 * Math.sin(t * 0.21 + w);
  o.up = 29 + 7 * seed + 2 * Math.cos(ph) - 21 * smooth(54, CANAL.reach, Math.abs(o.along));
  o.yaw = Math.atan2(60 * Math.sin(ph), CANAL.reach * Math.cos(ph)) + 0.13 * Math.sin(t * 0.17 + w) + 0.05 * Math.sin(t * 0.39 + w * 2);
  return o;
}
const WAY = 0.066; // phase per second: about 8 m/s over the road

export class Barges {
  constructor(scene, track, paletteAt) {
    this.scene = scene; this.track = track; this.paletteAt = paletteAt;
    this.F = newFrame(); this.p = new THREE.Vector3(); this.d = new THREE.Vector3(); this.o = {};
    this.live = new Map();
    this.lights = [];
  }
  // what a barge is drawn with, to be compiled before setting off and kept
  warm() {
    const g = new THREE.PlaneGeometry(), m = new THREE.ShaderMaterial({ uniforms: { ...G }, vertexShader: vert, fragmentShader: frag, side: THREE.DoubleSide });
    BARGES.forEach((_, i) => bargeGeometry(i)); engineGeometry(0); engineGeometry(1);
    return [new THREE.Mesh(g, m), new THREE.InstancedMesh(g, m, 1), new THREE.InstancedMesh(g, jetMat, 1)];
  }
  update(S, time) {
    const { track, F, p, d, o, scene } = this;
    this.lights.length = 0;
    for (const m of track.berths) {
      if (m.s > S + 1650 || m.s < S - 300 || this.live.has(m)) continue;
      const r = mulberry(m.seed * 4294967296), b = new Barge(Math.floor(r() * BARGES.length), r, this.paletteAt(m.s));
      track.frame(m.s, F);
      b.at = F.pos.clone(); b.along = V(Math.cos(m.yaw) * m.side, 0, Math.sin(m.yaw) * m.side); b.fwd = V(Math.sin(m.yaw), 0, -Math.cos(m.yaw));
      if (m.cross) b.t0 = time + Math.max(m.s - S - 200, 0) / 120 + (r() - 0.5) * 7;   // over the road about as you come up to it
      else { b.at.addScaledVector(b.along, 15.5 + BARGES[b.kind].half + 0.8); b.at.y += 2 + r() * 2.5; b.flip = r() < 0.5 ? 1 : -1; }
      scene.add(b.group);
      this.live.set(m, b);
    }
    for (const [m, b] of this.live) {
      if (m.s < S - 300) { b.dispose(scene); this.live.delete(m); continue; }
      if (m.cross) {
        sail((time - b.t0) * WAY, time, m.seed, o);
        p.copy(b.at).addScaledVector(b.along, o.along).addScaledVector(b.fwd, o.off); p.y += o.up + BARGES[b.kind].draft;
        d.copy(b.along).multiplyScalar(Math.cos(o.yaw)).addScaledVector(b.fwd, Math.sin(o.yaw));
        b.pose(p, d, time, 0.6);
      } else {
        // riding at its lines
        const y = 0.045 * Math.sin(time * 0.31 + b.bob);
        p.copy(b.at).addScaledVector(b.fwd, 1.2 * Math.sin(time * 0.23 + b.bob * 2));
        d.copy(b.fwd).multiplyScalar(b.flip * Math.cos(y)).addScaledVector(b.along, Math.sin(y));
        b.pose(p, d, time, 0, 0.75);
      }
      this.lights.push(b.light);
    }
  }
}
