import * as THREE from 'three';

// Car bodies. Forward is -Z. Built from lofted sections and extruded plates, flat shaded, non-indexed.
// aMat: 0 hull, 1 livery, 2 canopy, 3 emissive trim, 4 dark mechanical, 6 tail light, 7 headlamp, 8 amber lamp.
// Every body stays inside BODY_X / BODY_Z so the bump field in main.js fits all of them.
export const BODY_X = 2.96, BODY_Z = 5;

export const V = (x, y, z) => new THREE.Vector3(x, y, z);
function tri(out, a, b, c, mat) {
  const n = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(c, a));
  if (n.lengthSq() < 1e-12) return;   // a loft pinched to an edge
  n.normalize();
  for (const p of [a, b, c]) { out.pos.push(p.x, p.y, p.z); out.nor.push(n.x, n.y, n.z); out.mat.push(mat); }
}
export function quad(out, a, b, c, d, mat) { tri(out, a, b, c, mat); tri(out, a, c, d, mat); }

// skin a run of cross-sections; matFn(i, k) picks the material of panel k between sections i and i+1
export function loft(out, secs, mat, matFn, endMat = mat) {
  for (let i = 0; i < secs.length - 1; i++) {
    const A = secs[i], B = secs[i + 1], n = A.p.length;
    for (let k = 0; k < n; k++) {
      const k1 = (k + 1) % n;
      quad(out, V(...A.p[k], A.z), V(...B.p[k], B.z), V(...B.p[k1], B.z), V(...A.p[k1], A.z), matFn ? matFn(i, k) : mat);
    }
  }
  for (const [S, flip, m] of [[secs[0], false, mat], [secs[secs.length - 1], true, endMat]]) {
    const c = V(0, 0, S.z), n = S.p.length;
    S.p.forEach((p) => { c.x += p[0] / n; c.y += p[1] / n; });
    for (let k = 0; k < n; k++) {
      const a = V(...S.p[k], S.z), b = V(...S.p[(k + 1) % n], S.z);
      if (flip) tri(out, c, b, a, m); else tri(out, c, a, b, m);
    }
  }
}
// extrude a polygon given in (u,v) along a third axis; map(u,v,t) -> Vector3
export function plate(out, poly, t0, t1, map, mat) {
  const n = poly.length;
  const A = poly.map(([u, v]) => map(u, v, t0)), B = poly.map(([u, v]) => map(u, v, t1));
  for (let k = 1; k < n - 1; k++) { tri(out, A[0], A[k], A[k + 1], mat); tri(out, B[0], B[k + 1], B[k], mat); }
  for (let k = 0; k < n; k++) { const k1 = (k + 1) % n; quad(out, A[k], B[k], B[k1], A[k1], mat); }
}
const fin = (out, zy, x0, x1, mat) => plate(out, zy, x0, x1, (u, v, t) => V(t, v, u), mat);   // side profile, given thickness in x
const wing = (out, xz, y0, y1, mat) => plate(out, xz, y0, y1, (u, v, t) => V(u, t, v), mat);  // plan shape, given thickness in y

// chamfered box section: 0 left, 1 left shoulder, 2 top, 3 right shoulder, 4 right, 5 right chine, 6 belly, 7 left chine
export const sec = (w, top, bot, c = 0.14, x = 0) => [[-w, bot + c], [-w, top - c], [-w + c, top], [w - c, top], [w, top - c], [w, bot + c], [w - c, bot], [-w + c, bot]].map(([px, py]) => [px + x, py]);
// the same with a narrower roof: tumblehome for cabs
const cab = (w, wt, top, bot, x = 0) => [[-w, bot], [-w, bot + (top - bot) * 0.12], [-wt, top], [wt, top], [w, bot + (top - bot) * 0.12], [w, bot]].map(([px, py]) => [px + x, py]);
export const ring = (r, x = 0, y = 0, n = 12, ry = r) => Array.from({ length: n }, (_, k) => { const a = Math.PI - ((k + 0.5) / n) * Math.PI * 2; return [x + Math.cos(a) * r, y + Math.sin(a) * ry]; });
export function box(out, x0, x1, y0, y1, z0, z1, mat) {
  const p = [[x0, y0], [x0, y1], [x1, y1], [x1, y0]];
  loft(out, [{ z: z0, p }, { z: z1, p }], mat);
}
const both = (fn) => { fn(-1); fn(1); };
// a box given for the right-hand side, mirrored by sx
const sbox = (out, sx, a, b, y0, y1, z0, z1, mat) => box(out, sx > 0 ? a : -b, sx > 0 ? b : -a, y0, y1, z0, z1, mat);

// a real nozzle: bell, lip, and a throat you can look into
function nozzle(out, x, y, z, r, n = 12) {
  loft(out, [
    { z: z - 1.3 * r, p: ring(r * 0.8, x, y, n) }, { z: z - 0.3 * r, p: ring(r * 1.08, x, y, n) }, { z, p: ring(r, x, y, n) },
    { z: z - 0.05 * r, p: ring(r * 0.8, x, y, n) }, { z: z - 0.7 * r, p: ring(r * 0.55, x, y, n) },
  ], 4, (i) => (i === 3 ? 3 : 4), 3);
}
// an intake with a dark mouth and a spinner standing in it
function intake(out, x, y, z, r, n = 12) {
  loft(out, [{ z: z + 0.7 * r, p: ring(r * 0.6, x, y, n) }, { z, p: ring(r * 0.86, x, y, n) }, { z: z - 0.08, p: ring(r, x, y, n) }, { z: z + 0.5 * r, p: ring(r * 1.03, x, y, n) }], 4, (i) => (i === 2 ? 1 : 4));
  loft(out, [{ z: z - 0.05, p: ring(0.02, x, y, 6) }, { z: z + 0.6 * r, p: ring(r * 0.34, x, y, 6) }], 0);
}
// lift pod: a skid with a glowing sole
function pod(out, x, y, z0, z1, w, h) {
  loft(out, [
    { z: z0, p: sec(w * 0.7, y + h * 0.3, y - h * 0.6, 0.06, x) }, { z: z0 + 0.35, p: sec(w, y + h / 2, y - h / 2, 0.09, x) },
    { z: z1 - 0.3, p: sec(w, y + h / 2, y - h / 2, 0.09, x) }, { z: z1, p: sec(w * 0.7, y + h * 0.3, y - h * 0.35, 0.06, x) },
  ], 0, (i, k) => (k === 6 ? 3 : i === 1 && k === 2 ? 1 : 0));
}

// ---- the hero: a blunt armoured pursuit machine. Slab hull, upright cab, box thrusters. Nothing glides.
function interceptor(out) {
  loft(out, [
    { z: -4.3, p: sec(0.95, 0.12, -0.38, 0.1) },
    { z: -3.7, p: sec(1.3, 0.34, -0.52, 0.12) },
    { z: -1.7, p: sec(1.46, 0.5, -0.56, 0.14) },
    { z: -0.8, p: sec(1.5, 1.16, -0.56, 0.36) },
    { z: 0.9, p: sec(1.5, 1.2, -0.56, 0.36) },
    { z: 1.5, p: sec(1.56, 0.74, -0.56, 0.16) },
    { z: 3.25, p: sec(1.6, 0.7, -0.52, 0.14) },
    { z: 3.55, p: sec(1.3, 0.5, -0.36, 0.12) },
  ], 0, (i, k) => {
    if (i === 2 && (k === 2 || k === 1 || k === 3)) return 2; // windscreen and quarter lights
    if (i === 3 && (k === 1 || k === 3)) return 2; // side glass
    if (i === 4 && k === 2) return 2; // rear screen
    if (i === 1 && k === 2) return 1; // bonnet panel in livery
    if ((i === 3 || i === 5) && (k === 0 || k === 4)) return 1; // door and flank panels
    if (k === 6 || k === 5 || k === 7) return 4; // undertray
    return 0;
  });
  // ram bar across the nose
  box(out, -1.15, 1.15, -0.3, -0.06, -4.52, -4.28, 4);
  box(out, -0.9, 0.9, -0.02, 0.07, -4.36, -4.3, 3);
  for (const x of [-0.7, 0, 0.7]) box(out, x - 0.06, x + 0.06, -0.42, 0.04, -4.58, -4.3, 4);
  // roof light bar on a plinth, antenna mast
  box(out, -0.95, 0.95, 1.2, 1.27, -0.3, 0.2, 4);
  box(out, -0.55, 0.3, 1.27, 1.4, -0.25, 0.45, 4);
  box(out, 0.9, 0.96, 1.2, 2.3, 0.6, 0.66, 4);
  // rear deck: slatted cooler between two spines
  for (let k = 0; k < 6; k++) box(out, -0.8, 0.8, 0.7, 0.79, 1.72 + k * 0.25, 1.84 + k * 0.25, 4);
  // tail light bar
  box(out, -1.1, 1.1, 0.22, 0.36, 3.55, 3.6, 6);
  box(out, -0.42, 0.42, -0.2, 0.12, 3.55, 3.62, 4);
  both((sx) => {
    const b = (...a) => sbox(out, sx, ...a);
    // thruster blocks: square, louvred, bolted on
    loft(out, [
      { z: -0.7, p: sec(0.42, 0.34, -0.4, 0.1, sx * 2.25) },
      { z: -0.2, p: sec(0.62, 0.56, -0.58, 0.12, sx * 2.25) },
      { z: 3.0, p: sec(0.64, 0.58, -0.58, 0.12, sx * 2.25) },
      { z: 3.3, p: sec(0.54, 0.48, -0.48, 0.1, sx * 2.25) },
    ], 0, (i, k) => (i === 0 ? 4 : i === 2 ? 4 : k === 2 ? 1 : k === 6 ? 4 : 0));
    nozzle(out, sx * 2.25, 0, 3.66, 0.47, 8);
    b(1.92, 2.58, -0.3, 0.26, -0.78, -0.66, 4);
    for (let k = 0; k < 4; k++) b(2.86, 2.93, -0.36, 0.36, 0.2 + k * 0.62, 0.5 + k * 0.62, 4);
    // stub pylon joining block to hull, with a trim light
    b(1.4, 1.75, -0.22, 0.24, 0.1, 3.0, 0);
    b(1.5, 1.7, 0.24, 0.28, 0.4, 1.6, 3);
    // forward lift pods with headlamps
    pod(out, sx * 1.78, -0.24, -3.9, -1.7, 0.4, 0.76);
    b(1.5, 2.06, -0.3, -0.16, -3.99, -3.9, 7);
    // rear lift emitters under the thrusters
    b(1.9, 2.6, -0.62, -0.58, 0.6, 2.6, 3);
    fin(out, [[2.3, 0.7], [2.95, 1.12], [3.55, 1.12], [3.5, 0.7]], sx * 1.16, sx * 1.3, 0);
    // door ribs, mirror
    for (let k = 0; k < 3; k++) b(1.5, 1.56, -0.4, 0.5, -1.44 + k * 0.5, -1.36 + k * 0.5, 4);
    b(1.42, 1.86, 0.66, 0.82, -1.0, -0.84, 4);
  });
}

// ---- a blade: knee-high wedge, bubble pushed back, hips wider than the nose, a plank of a wing
function blade(out) {
  loft(out, [
    { z: -4.9, p: sec(0.5, -0.2, -0.36, 0.04) },
    { z: -3.4, p: sec(1.2, 0.04, -0.46, 0.1) },
    { z: -1.4, p: sec(1.62, 0.3, -0.52, 0.14) },
    { z: 0.6, p: sec(1.78, 0.46, -0.54, 0.16) },
    { z: 1.8, p: sec(2.3, 0.62, -0.54, 0.24) },
    { z: 3.6, p: sec(2.36, 0.62, -0.42, 0.22) },
    { z: 4.1, p: sec(2.05, 0.46, -0.2, 0.14) },
  ], 0, (i, k) => (k >= 5 ? 4 : (i === 1 || i === 0) && k === 2 ? 1 : i === 4 && k !== 2 ? 1 : 0));
  loft(out, [
    { z: -2.5, p: cab(0.55, 0.3, 0.16, 0.0) }, { z: -0.9, p: cab(0.98, 0.6, 0.9, 0.2) },
    { z: 0.6, p: cab(1.0, 0.6, 0.98, 0.3) }, { z: 3.3, p: cab(0.62, 0.34, 0.66, 0.4) },
  ], 2, (i, k) => (i === 2 && k === 2 ? 4 : i === 2 ? 0 : 2));
  for (let k = 0; k < 5; k++) box(out, -0.5 + k * 0.03, 0.5 - k * 0.03, 0.88 - k * 0.055, 0.98 - k * 0.055, 1.1 + k * 0.4, 1.3 + k * 0.4, 4);
  wing(out, [[-1.7, -3.2], [-0.7, -4.95], [0.7, -4.95], [1.7, -3.2]], -0.56, -0.48, 4);
  box(out, -2.0, 2.0, 0.24, 0.32, 4.02, 4.13, 6);
  wing(out, [[-2.5, 3.5], [-2.3, 3.15], [2.3, 3.15], [2.5, 3.5], [2.5, 4.35], [-2.5, 4.35]], 1.34, 1.42, 1);
  for (const x of [-0.7, 0, 0.7]) fin(out, [[3.3, -0.5], [4.35, -0.44], [4.35, -0.08], [3.3, -0.2]], x - 0.04, x + 0.04, 4);
  both((sx) => {
    nozzle(out, sx * 1.25, 0.02, 4.3, 0.36);
    fin(out, [[3.0, 0.55], [3.5, 1.36], [4.1, 1.36], [3.9, 0.5]], sx * 1.4, sx * 1.52, 0);
    fin(out, [[3.2, 1.1], [3.4, 1.7], [4.4, 1.7], [4.4, 1.1]], sx * 2.46, sx * 2.54, 0);
    sbox(out, sx, 1.66, 1.8, -0.52, -0.46, -1.2, 1.4, 3);
    // side scoop ahead of the hip
    loft(out, [{ z: 0.7, p: sec(0.2, 0.36, -0.36, 0.06, sx * 2.0) }, { z: 2.0, p: sec(0.32, 0.5, -0.46, 0.08, sx * 2.05) }], 4);
    sbox(out, sx, 0.62, 1.1, -0.17, -0.09, -3.95, -3.6, 7);
  });
}

// ---- a delivery van: a crate with a face. Ribbed box body, roof rack, four small burners.
function van(out) {
  loft(out, [
    { z: -4.3, p: sec(1.5, 0.1, -0.5, 0.12) }, { z: -3.9, p: sec(1.7, 0.5, -0.6, 0.14) },
    { z: -2.9, p: sec(1.72, 1.7, -0.6, 0.2) }, { z: -1.7, p: sec(1.72, 1.82, -0.6, 0.2) },
  ], 0, (i, k) => (i === 1 && k >= 1 && k <= 3 ? 2 : i === 2 && (k === 0 || k === 4) ? 1 : k >= 5 ? 4 : 0));
  both((sx) => sbox(out, sx, 1.7, 1.75, 0.6, 1.4, -2.8, -1.95, 2));
  box(out, -1.6, 1.6, -0.5, 1.7, -1.75, -1.5, 4);
  loft(out, [{ z: -1.5, p: sec(1.98, 2.16, -0.6, 0.12) }, { z: 3.9, p: sec(1.98, 2.16, -0.6, 0.12) }], 0, (i, k) => (k === 0 || k === 4 ? 1 : k >= 5 ? 4 : 0));
  // rear doors, latch bars, lamps
  box(out, -0.04, 0.04, -0.4, 2.0, 3.9, 3.96, 4);
  for (const x of [-0.9, 0.9]) box(out, x - 0.04, x + 0.04, -0.3, 1.9, 3.9, 3.98, 4);
  // roof plant: refrigeration unit, rack rails, a crate lashed down
  loft(out, [{ z: -1.9, p: sec(1.1, 2.62, 1.8, 0.14) }, { z: -0.6, p: sec(1.1, 2.62, 2.0, 0.14) }], 0, (i, k) => (k === 2 ? 4 : 0));
  box(out, -0.8, 0.8, 1.95, 2.5, -1.98, -1.9, 4);
  box(out, -1.1, 0.3, 2.2, 2.62, 0.7, 2.3, 1);
  both((sx) => {
    const b = (...a) => sbox(out, sx, ...a);
    for (let k = 0; k < 9; k++) b(1.98, 2.05, -0.44, 2.0, -1.2 + k * 0.6, -1.08 + k * 0.6, k % 4 === 0 ? 4 : 0);
    b(1.5, 1.58, 2.16, 2.36, -0.3, 3.6, 4);
    b(1.55, 1.9, 0.5, 1.5, 3.9, 3.97, 6);
    b(1.6, 1.8, 2.0, 2.1, 3.9, 3.97, 8);
    b(0.75, 1.45, -0.22, 0.02, -4.4, -4.25, 7);
    b(1.72, 2.12, 0.75, 1.25, -3.35, -3.2, 4);
    pod(out, sx * 2.3, -0.42, -3.6, -1.2, 0.36, 0.5);
    pod(out, sx * 2.38, -0.42, 0.4, 3.6, 0.38, 0.5);
    nozzle(out, sx * 1.0, -0.3, 4.3, 0.27);
    nozzle(out, sx * 1.62, -0.3, 4.3, 0.27);
  });
}

// ---- a mule: a cab bolted to one enormous turbine, everything else left off
function mule(out) {
  loft(out, [
    { z: -4.5, p: sec(0.9, 0.0, -0.5, 0.1) }, { z: -3.6, p: sec(1.15, 0.42, -0.56, 0.12) },
    { z: -2.7, p: sec(1.18, 1.3, -0.56, 0.3) }, { z: -1.2, p: sec(1.18, 1.34, -0.56, 0.3) }, { z: -0.8, p: sec(1.0, 0.8, -0.5, 0.2) },
  ], 0, (i, k) => (i === 1 && k >= 1 && k <= 3 ? 2 : i === 2 && (k === 1 || k === 3) ? 2 : i === 2 && (k === 0 || k === 4) ? 1 : i === 0 && k === 2 ? 1 : k >= 5 ? 4 : 0));
  // the turbine: banded casing, collector ring, one throat
  const Y = 0.62;
  intake(out, 0, Y, -0.6, 1.02, 16);
  loft(out, [
    { z: -0.2, p: ring(1.04, 0, Y, 16) }, { z: 0.7, p: ring(1.16, 0, Y, 16) }, { z: 0.72, p: ring(1.0, 0, Y, 16) }, { z: 1.7, p: ring(1.0, 0, Y, 16) },
    { z: 1.72, p: ring(1.12, 0, Y, 16) }, { z: 2.3, p: ring(1.08, 0, Y, 16) }, { z: 3.4, p: ring(0.82, 0, Y, 16) },
  ], 0, (i, k) => (i === 1 || i === 3 ? 4 : i === 0 && k % 4 < 2 ? 1 : i === 2 ? (k % 2 ? 4 : 0) : 0));
  nozzle(out, 0, Y, 4.2, 0.84, 16);
  for (let k = 0; k < 10; k++) { const a = (k / 10) * Math.PI * 2, x = Math.cos(a) * 1.06, y = Y + Math.sin(a) * 1.06; box(out, x - 0.05, x + 0.05, y - 0.05, y + 0.05, 0.75, 1.68, 4); }
  // chassis rails, dorsal pipe, cab lamps
  box(out, -0.75, 0.75, -0.62, -0.4, -1.0, 3.4, 4);
  box(out, -0.12, 0.12, 1.7, 1.86, -0.9, 2.4, 4);
  for (const x of [-0.6, -0.2, 0.2, 0.6]) box(out, x - 0.1, x + 0.1, 1.34, 1.46, -2.5, -2.36, 8);
  both((sx) => {
    const b = (...a) => sbox(out, sx, ...a);
    b(0.7, 2.4, -0.36, -0.2, -2.9, -2.55, 4); b(0.7, 2.4, -0.36, -0.2, 1.9, 2.25, 4);
    pod(out, sx * 2.4, -0.26, -3.9, -1.5, 0.42, 0.62);
    pod(out, sx * 2.4, -0.26, 0.9, 3.5, 0.46, 0.7);
    b(2.15, 2.65, -0.26, -0.1, -3.99, -3.9, 7);
    b(2.1, 2.7, -0.2, -0.04, 3.48, 3.56, 6);
    // stacks standing off the casing
    for (const z of [-0.35, 0.05]) loft(out, [{ z, p: ring(0.09, sx * 0.72, 1.72, 6, 0.5) }, { z: z + 0.2, p: ring(0.09, sx * 0.72, 1.72, 6, 0.5) }], 4);
  });
}

// ---- a catamaran: two round booms, a slung cockpit, a tailplane tying them together
function catamaran(out) {
  loft(out, [
    { z: -3.3, p: ring(0.12, 0, -0.05, 10) }, { z: -2.6, p: ring(0.5, 0, 0.02, 10) }, { z: -1.4, p: ring(0.78, 0, 0.16, 10, 0.68) },
    { z: 0.4, p: ring(0.8, 0, 0.2, 10, 0.72) }, { z: 2.0, p: ring(0.52, 0, 0.1, 10, 0.46) }, { z: 2.9, p: ring(0.2, 0, 0.05, 10) },
  ], 0, (i, k) => ((i === 1 || i === 2) && k >= 1 && k <= 8 && k !== 0 && k < 5 ? 2 : i === 3 && k < 5 ? 1 : 0), 6);
  // wing roots fore and aft
  wing(out, [[-2.0, -2.2], [-0.5, -1.7], [0.5, -1.7], [2.0, -2.2], [2.0, -1.5], [0.5, -0.5], [-0.5, -0.5], [-2.0, -1.5]], -0.12, 0.04, 1);
  wing(out, [[-2.0, 0.8], [2.0, 0.8], [2.0, 2.0], [-2.0, 2.0]], -0.1, 0.06, 0);
  wing(out, [[-2.45, 3.7], [2.45, 3.7], [2.3, 4.55], [-2.3, 4.55]], 1.42, 1.52, 1);
  box(out, -1.9, 1.9, 1.43, 1.5, 4.53, 4.6, 6);
  both((sx) => {
    const x = sx * 2.1;
    intake(out, x, 0, -4.2, 0.55);
    loft(out, [
      { z: -4.0, p: ring(0.56, x, 0, 12) }, { z: -2.8, p: ring(0.66, x, 0, 12) }, { z: 0.6, p: ring(0.64, x, 0, 12) }, { z: 2.8, p: ring(0.5, x, 0, 12) }, { z: 3.6, p: ring(0.42, x, 0, 12) },
    ], 0, (i, k) => (i === 1 && k % 6 === 2 ? 4 : i === 2 && k < 6 ? 1 : 0));
    for (const z of [-2.9, -0.8, 0.5]) loft(out, [{ z, p: ring(0.7, x, 0, 12) }, { z: z + 0.12, p: ring(0.7, x, 0, 12) }], 4);
    nozzle(out, x, 0, 4.1, 0.42);
    fin(out, [[2.4, 0.3], [3.7, 1.5], [4.6, 1.5], [4.0, 0.2]], x - 0.05, x + 0.05, 0);
    sbox(out, sx, 1.95, 2.25, -0.72, -0.64, -2.4, 0.4, 3);
    sbox(out, sx, 0.2, 0.42, -0.36, -0.22, -2.75, -2.6, 7);
  });
}

// ---- a city cab: round-shouldered, upright, a lit sign on the roof and the paint half gone
function taxi(out) {
  loft(out, [
    { z: -4.1, p: sec(1.1, 0.16, -0.4, 0.16) }, { z: -3.7, p: sec(1.45, 0.42, -0.54, 0.22) }, { z: -2.1, p: sec(1.62, 0.58, -0.58, 0.26) },
    { z: 2.4, p: sec(1.66, 0.62, -0.58, 0.26) }, { z: 3.7, p: sec(1.5, 0.52, -0.5, 0.24) }, { z: 4.05, p: sec(1.2, 0.3, -0.34, 0.16) },
  ], 1, (i, k) => (k >= 5 ? 4 : (i === 2 && (k === 0 || k === 4)) || i === 0 ? 0 : 1));
  loft(out, [
    { z: -2.3, p: cab(1.36, 1.14, 0.62, 0.5) }, { z: -1.2, p: cab(1.44, 1.08, 1.48, 0.52) }, { z: 0.2, p: cab(1.46, 1.1, 1.6, 0.52) },
    { z: 1.5, p: cab(1.44, 1.06, 1.46, 0.52) }, { z: 2.6, p: cab(1.3, 1.0, 0.68, 0.52) },
  ], 1, (i, k) => (k === 2 && (i === 1 || i === 2) ? 1 : 2));
  for (const z of [-1.24, 0.14, 1.44]) box(out, -1.13, 1.13, 1.42, 1.6, z, z + 0.12, 1);
  // the sign
  box(out, -0.72, 0.72, 1.6, 1.68, -0.1, 0.4, 4);
  box(out, -0.62, 0.62, 1.68, 2.02, 0.02, 0.28, 8);
  // chrome lips and lamps
  box(out, -1.3, 1.3, -0.4, -0.22, -4.24, -4.0, 4); box(out, -1.4, 1.4, -0.4, -0.2, 3.95, 4.16, 4);
  box(out, -0.5, 0.5, -0.12, 0.14, -4.16, -4.06, 4);
  both((sx) => {
    const b = (...a) => sbox(out, sx, ...a);
    b(1.44, 1.54, 0.5, 1.3, -0.1, 0.02, 1);
    b(1.64, 1.7, -0.08, 0.04, -2.0, 2.3, 4);
    for (let k = 0; k < 9; k++) b(1.66, 1.71, k % 2 ? 0.08 : 0.2, k % 2 ? 0.2 : 0.32, -2.0 + k * 0.48, -1.52 + k * 0.48, 4);
    loft(out, [{ z: -4.18, p: ring(0.2, sx * 0.86, 0.04, 10) }, { z: -3.8, p: ring(0.24, sx * 0.86, 0.06, 10) }], 7);
    b(0.8, 1.16, 0.0, 0.22, 4.03, 4.1, 6);
    pod(out, sx * 1.98, -0.34, -3.6, -1.9, 0.38, 0.62);
    pod(out, sx * 2.0, -0.34, 1.5, 3.6, 0.4, 0.66);
    b(1.5, 1.8, 0.62, 0.78, -1.7, -1.56, 4);
    nozzle(out, sx * 0.62, -0.12, 4.3, 0.26);
  });
}

// ---- a sled: two engines out in front on arms, a one-man tub dragged along behind them
function sled(out) {
  loft(out, [
    { z: 0.2, p: sec(0.34, 0.0, -0.34, 0.08) }, { z: 1.1, p: sec(0.72, 0.3, -0.5, 0.14) }, { z: 2.7, p: sec(0.84, 0.46, -0.52, 0.16) },
    { z: 4.0, p: sec(0.7, 0.42, -0.4, 0.14) }, { z: 4.4, p: sec(0.5, 0.3, -0.24, 0.1) },
  ], 0, (i, k) => (k >= 5 ? 4 : i === 1 && k === 2 ? 4 : i === 2 ? 1 : 0), 6);
  loft(out, [{ z: 0.9, p: cab(0.5, 0.3, 0.34, 0.2) }, { z: 1.5, p: cab(0.56, 0.36, 0.86, 0.3) }, { z: 1.9, p: cab(0.56, 0.4, 0.7, 0.3) }], 2);
  loft(out, [{ z: 2.0, p: sec(0.36, 0.96, 0.4, 0.12) }, { z: 3.8, p: sec(0.2, 0.62, 0.4, 0.06) }], 0, (i, k) => (k === 2 ? 1 : 0));   // headrest fairing
  fin(out, [[2.9, 0.6], [3.8, 1.7], [4.5, 1.7], [4.1, 0.3]], -0.05, 0.05, 1);
  // the yoke between the engines, with its field trim
  box(out, -1.3, 1.3, 0.04, 0.12, -2.5, -2.34, 3);
  box(out, -1.3, 1.3, -0.12, 0.0, -2.7, -2.2, 4);
  both((sx) => {
    const x = sx * 1.9;
    intake(out, x, 0, -4.7, 0.78, 14);
    loft(out, [
      { z: -4.4, p: ring(0.8, x, 0, 14) }, { z: -3.3, p: ring(0.9, x, 0, 14) }, { z: -3.28, p: ring(0.72, x, 0, 14) }, { z: -2.2, p: ring(0.72, x, 0, 14) },
      { z: -2.18, p: ring(0.84, x, 0, 14) }, { z: -1.2, p: ring(0.6, x, 0, 14) },
    ], 0, (i, k) => (i === 0 ? (k % 7 < 3 ? 1 : 0) : i === 1 || i === 3 ? 4 : i === 2 ? (k % 2 ? 4 : 0) : 0));
    nozzle(out, x, 0, -0.7, 0.54, 14);
    // air brakes standing off each casing
    fin(out, [[-3.2, 0.8], [-2.5, 1.35], [-2.0, 1.3], [-2.2, 0.7]], x - 0.05, x + 0.05, 1);
    wing(out, [[sx * 2.6, -3.2], [sx * 2.92, -2.5], [sx * 2.92, -1.9], [sx * 2.5, -2.1]], -0.05, 0.05, 1);
    // drag arms back to the tub
    loft(out, [{ z: -2.2, p: ring(0.1, sx * 1.14, -0.1, 6) }, { z: 1.6, p: ring(0.1, sx * 0.62, -0.1, 6) }], 4);
    loft(out, [{ z: -2.2, p: ring(0.05, sx * 1.14, 0.22, 6) }, { z: 1.6, p: ring(0.05, sx * 0.6, 0.18, 6) }], 1);
    pod(out, sx * 1.12, -0.36, 2.3, 4.1, 0.3, 0.42);
    sbox(out, sx, 0.84, 1.0, -0.36, -0.2, 2.6, 3.8, 4);
    sbox(out, sx, 1.72, 2.08, -0.98, -0.88, -3.9, -2.4, 3);
  });
}

const N = (x, y, z, r) => [{ x: -x, y, z, r }, { x, y, z, r }];
export const MODELS = [
  { name: 'interceptor', build: interceptor, nozzles: N(2.25, 0, 3.55, 0.47) },
  { name: 'blade', build: blade, nozzles: N(1.25, 0.02, 4.2, 0.36) },
  { name: 'van', build: van, nozzles: [...N(1.0, -0.3, 4.2, 0.27), ...N(1.62, -0.3, 4.2, 0.27)] },
  { name: 'mule', build: mule, nozzles: [{ x: 0, y: 0.62, z: 4.0, r: 0.8 }] },
  { name: 'catamaran', build: catamaran, nozzles: N(2.1, 0, 4.0, 0.42) },
  { name: 'taxi', build: taxi, nozzles: N(0.62, -0.12, 4.2, 0.26) },
  { name: 'sled', build: sled, nozzles: N(1.9, 0, -0.85, 0.52) },
];
export const MAX_NOZZLES = 4;

export function toGeometry(out) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(out.pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(out.nor, 3));
  g.setAttribute('aMat', new THREE.Float32BufferAttribute(out.mat, 1));
  return g;
}
const cache = [];
export function bodyGeometry(i) {
  if (!cache[i]) { const out = { pos: [], nor: [], mat: [] }; MODELS[i].build(out); cache[i] = toGeometry(out); }
  return cache[i];
}

// ---- the crossing traffic: a hundred triangles each, seen from a distance and by the hundred
export const FLYERS = 3;
export function flyerGeometry(i) {
  const out = { pos: [], nor: [], mat: [] };
  if (i === 0) {        // saloon
    loft(out, [{ z: -3.4, p: sec(0.8, 0.2, -0.3, 0.1) }, { z: -1.6, p: sec(1.2, 0.5, -0.5, 0.14) }, { z: 2.8, p: sec(1.25, 0.55, -0.45, 0.14) }, { z: 3.4, p: sec(1, 0.4, -0.2, 0.1) }], 0);
    loft(out, [{ z: -1.7, p: cab(1, 0.7, 0.55, 0.4) }, { z: -0.6, p: cab(1, 0.7, 1.2, 0.4) }, { z: 1.1, p: cab(1, 0.7, 1.2, 0.4) }, { z: 2.2, p: cab(0.9, 0.7, 0.55, 0.4) }], 2);
  } else if (i === 1) { // bus
    loft(out, [{ z: -5.6, p: sec(1.3, 1, -0.9, 0.3) }, { z: -5, p: sec(1.6, 1.6, -1.1, 0.3) }, { z: 5.4, p: sec(1.6, 1.6, -1.1, 0.3) }], 0);
    both((sx) => { sbox(out, sx, 1.6, 1.64, 0.3, 1.1, -4.4, 4.8, 8); pod(out, sx * 1.9, -0.9, -4, -1, 0.3, 0.6); pod(out, sx * 1.9, -0.9, 1.4, 4.6, 0.3, 0.6); });
  } else {              // tug with a container
    loft(out, [{ z: -5, p: sec(0.9, 0.4, -0.7, 0.2) }, { z: -4, p: sec(1.2, 1.3, -0.8, 0.2) }, { z: -2.6, p: sec(1.2, 1.3, -0.8, 0.2) }], 0, (k, j) => (k === 0 && j === 2 ? 2 : 0));
    box(out, -1.7, 1.7, -1.1, 2, -2.2, 4.6, 1);
    box(out, -0.5, 0.5, -1.4, -1, -4, 5, 4);
  }
  const L = i === 0 ? 3.45 : i === 1 ? 5.65 : 5.05;
  both((sx) => { sbox(out, sx, 0.4, 0.9, -0.1, 0.12, -L, -L + 0.5, 7); sbox(out, sx, 0.4, 1, 0, 0.2, L - 0.5, L, 6); });
  return toGeometry(out);
}
