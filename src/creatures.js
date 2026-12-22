import * as THREE from 'three';

// Hologram animals. Nose along +X, roughly one unit long.
// aU: x runs along the part, y around it, z says which part it is (see PART).
export const PART = { body: 0, shell: 1, beak: 2, eye: 3, limbA: 4, limbB: 5, water: 6, jaw: 7, tooth: 8 };

// a sphere pulled into any shape: map(a, b, c) takes a unit-sphere point, a along the pole
function blob(o, part, map, N = 18, M = 18) {
  const base = o.pos.length / 3;
  for (let i = 0; i <= N; i++) for (let k = 0; k <= M; k++) {
    const t = (i / N) * Math.PI, p = (k / M) * Math.PI * 2;
    o.pos.push(...map(-Math.cos(t), Math.sin(t) * Math.sin(p), Math.sin(t) * Math.cos(p)));
    o.u.push(i / N, k / M, part);
  }
  for (let i = 0; i < N; i++) for (let k = 0; k < M; k++) { const a = base + i * (M + 1) + k, b = a + M + 1; o.idx.push(a, b, a + 1, a + 1, b, b + 1); }
}
const ell = (o, part, x, y, z, rx, ry, rz, N, M) => blob(o, part, (a, b, c) => [x + a * rx, y + b * ry, z + c * rz], N, M);

// a limb or a spine: stations [x, y, r in the plane, r across], swept in the x-y plane, smoothed between
function tube(o, part, st, z = 0, sub = 5, M = 16) {
  const at = (t) => {
    const f = Math.min(t * (st.length - 1), st.length - 1.0001), i = Math.floor(f), u = f - i;
    const g = (k) => st[Math.max(0, Math.min(st.length - 1, k))];
    return st[0].map((_, c) => { const [a, b, d, e] = [g(i - 1)[c], g(i)[c], g(i + 1)[c], g(i + 2)[c]]; return b + 0.5 * u * (d - a + u * (2 * a - 5 * b + 4 * d - e + u * (3 * (b - d) + e - a))); });
  };
  const N = (st.length - 1) * sub, base = o.pos.length / 3;
  for (let i = 0; i <= N; i++) {
    const t = i / N, p = at(t), q0 = at(Math.max(t - 0.01, 0)), q1 = at(Math.min(t + 0.01, 1));
    const dx = q1[0] - q0[0], dy = q1[1] - q0[1], l = Math.hypot(dx, dy) || 1;
    for (let k = 0; k <= M; k++) {
      const a = (k / M) * Math.PI * 2, r = Math.sin(a) * Math.max(p[2], 0.002);
      o.pos.push(p[0] - (dy / l) * r, p[1] + (dx / l) * r, z + Math.cos(a) * Math.max(p[3], 0.002));
      o.u.push(t, k / M, part);
    }
  }
  for (let i = 0; i < N; i++) for (let k = 0; k < M; k++) { const a = base + i * (M + 1) + k, b = a + M + 1; o.idx.push(a, b, a + 1, a + 1, b, b + 1); }
}

function duck(o) {
  blob(o, PART.body, (a, b, c) => {
    const x = a * 0.5, tail = Math.max(-x - 0.18, 0);
    return [x - tail * 0.25, Math.max(b * 0.29 * (1 - tail * 0.9), -0.2) + tail * tail * 3.4, c * 0.35 * (1 - tail * 1.3)];
  }, 28, 28);
  ell(o, PART.body, 0.26, 0.42, 0, 0.23, 0.225, 0.215, 22, 22);
  for (const [y, tip, ry] of [[0.405, 0.03, 0.035], [0.355, -0.03, 0.028]]) blob(o, PART.beak, (a, b, c) => [0.5 + a * 0.13, y + b * ry + Math.max(a, 0) ** 2 * tip, c * 0.115 * (1 - 0.25 * a)], 12, 14);
  for (const s of [-1, 1]) {
    ell(o, PART.eye, 0.4, 0.49, s * 0.125, 0.04, 0.05, 0.03, 10, 10);
    blob(o, PART.shell, (a, b, c) => { const t = Math.max(-a, 0); return [-0.06 + a * 0.27, 0.05 + b * 0.16 * (1 - 0.4 * t) + t * t * 0.13, s * (0.32 - 0.04 * a * a) + c * 0.06]; }, 16, 14);
  }
  // the bath it never left
  const base = o.pos.length / 3, N = 64;
  for (let k = 0; k <= N; k++) for (const r of [0.3, 1.15]) { const a = (k / N) * Math.PI * 2; o.pos.push(Math.cos(a) * r, -0.1, Math.sin(a) * r); o.u.push(r, k / N, PART.water); }
  for (let k = 0; k < N; k++) { const a = base + k * 2; o.idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
}

function turtle(o) {
  blob(o, PART.shell, (a, b, c) => {
    const w = 1 - 0.16 * a - 0.12 * a * a;   // broad at the shoulder, drawn in over the tail
    return [a * 0.4, b > 0 ? 0.02 + b * 0.17 : 0.02 + b * 0.065, c * 0.31 * w * (1 + 0.06 * (1 - Math.abs(b)))];
  }, 30, 40);
  tube(o, PART.body, [[0.26, 0.0, 0.07, 0.1], [0.38, 0.012, 0.068, 0.08], [0.47, 0.03, 0.068, 0.07], [0.56, 0.028, 0.06, 0.056], [0.63, 0.01, 0.028, 0.026], [0.65, 0.0, 0.004, 0.004]]);
  for (const s of [-1, 1]) {
    ell(o, PART.eye, 0.545, 0.055, s * 0.052, 0.018, 0.018, 0.013, 8, 8);
    // flippers: long swept blades in front, short paddles behind
    const blade = (part, x0, z0, len, sweep, ch) => blob(o, part, (a, b, c) => {
      const t = (a + 1) / 2, w = ch * (0.75 + 0.6 * Math.sin(Math.PI * Math.min(t * 1.25, 1)) - 0.55 * t);
      return [x0 + 0.1 * Math.sin(t * 2.6) * len * 2 - sweep * t * t + c * w, b * 0.02, s * (z0 + t * len)];
    }, 20, 12);
    blade(PART.limbA, 0.24, 0.17, 0.52, 0.34, 0.085);
    blade(PART.limbB, -0.27, 0.13, 0.22, 0.17, 0.06);
  }
  tube(o, PART.body, [[-0.36, 0, 0.03, 0.03], [-0.42, -0.005, 0.018, 0.018], [-0.47, -0.01, 0.003, 0.003]]);
}

function rex(o) {
  // tail, back, neck, in one sweep
  tube(o, PART.body, [[-0.98, 0.5, 0.006, 0.006], [-0.76, 0.45, 0.03, 0.026], [-0.52, 0.44, 0.06, 0.05], [-0.3, 0.46, 0.1, 0.085], [-0.08, 0.49, 0.15, 0.12], [0.1, 0.54, 0.155, 0.125], [0.23, 0.62, 0.12, 0.095], [0.31, 0.71, 0.088, 0.07], [0.36, 0.79, 0.08, 0.066], [0.42, 0.85, 0.07, 0.06]], 0, 6, 22);
  // skull and jaw, held open
  tube(o, PART.body, [[0.33, 0.82, 0.05, 0.05], [0.4, 0.86, 0.085, 0.08], [0.49, 0.875, 0.08, 0.075], [0.58, 0.86, 0.06, 0.052], [0.68, 0.84, 0.05, 0.048], [0.74, 0.825, 0.034, 0.036], [0.76, 0.82, 0.004, 0.004]], 0, 5, 18);
  tube(o, PART.jaw, [[0.38, 0.79, 0.04, 0.06], [0.48, 0.755, 0.034, 0.056], [0.58, 0.735, 0.026, 0.044], [0.67, 0.722, 0.02, 0.036], [0.7, 0.718, 0.003, 0.003]], 0, 4, 14);
  for (const s of [-1, 1]) {
    ell(o, PART.eye, 0.475, 0.915, s * 0.062, 0.018, 0.015, 0.012, 8, 8);
    for (let k = 0; k < 7; k++) {
      const x = 0.53 + k * 0.031, z = s * (0.044 - k * 0.0025);
      blob(o, PART.tooth, (a, b, c) => [x + b * 0.008 * (1 - a), 0.808 - k * 0.002 - (a + 1) * 0.017, z + c * 0.006 * (1 - a)], 4, 6);
      if (k < 5) blob(o, PART.jaw, (a, b, c) => [x - 0.01 + b * 0.007 * (1 - a), 0.752 - k * 0.004 + (a + 1) * 0.012, z * 0.9 + c * 0.005 * (1 - a)], 4, 6);
    }
    // little arms
    tube(o, PART.body, [[0.2, 0.55, 0.03, 0.022], [0.27, 0.49, 0.02, 0.018], [0.33, 0.5, 0.014, 0.014], [0.36, 0.47, 0.004, 0.004]], s * 0.115, 4, 8);
    // legs, planted wide enough for a road to run between them
    const L = s > 0 ? PART.limbA : PART.limbB, z = s * 0.155;
    tube(o, L, [[-0.04, 0.55, 0.07, 0.04], [0.0, 0.42, 0.115, 0.068], [0.08, 0.28, 0.075, 0.052], [0.02, 0.18, 0.042, 0.034], [-0.05, 0.1, 0.032, 0.028], [0.0, 0.03, 0.03, 0.034], [0.02, 0.02, 0.004, 0.02]], z, 6, 14);
    for (const t of [-1, 0, 1]) blob(o, L, (a, b, c) => { const u = (a + 1) / 2; return [-0.02 + u * (0.15 - 0.02 * Math.abs(t)), 0.022 * (1 - u * 0.6) + b * 0.02 * (1 - 0.5 * u), z + t * (0.012 + u * 0.035) + c * 0.016]; }, 8, 8);
  }
}

// bell, a skirt of threads, and four frilled arms down the middle
function jelly(o) {
  blob(o, PART.shell, (a, b, c) => {
    const y = -a, r = Math.sqrt(Math.max(1 - a * a, 0)), k = r > 1e-6 ? 1 / r : 0;   // pole up
    const under = y < 0 ? 0.35 : 1, w = 0.36 * r * (1 + 0.1 * Math.cos(Math.atan2(b, c) * 16) * Math.max(0.35 - Math.abs(y), 0));
    return [b * k * w, y * 0.27 * under, c * k * w];
  }, 26, 64);
  for (let k = 0; k < 22; k++) {
    const a = (k / 22) * Math.PI * 2, L = 0.7 + 0.35 * Math.abs(Math.sin(k * 2.3));
    blob(o, PART.limbA, (s, b, c) => { const t = (s + 1) / 2, w = 0.0075 * (1.2 - t); return [Math.cos(a) * (0.33 - 0.08 * t) + b * w, -0.03 - t * L, Math.sin(a) * (0.33 - 0.08 * t) + c * w]; }, 28, 5);
  }
  for (let k = 0; k < 4; k++) {
    const a = (k / 4) * Math.PI * 2 + 0.4;
    blob(o, PART.limbB, (s, b, c) => { const t = (s + 1) / 2, fr = 0.055 * (1.1 - t) * (1 + 0.5 * Math.sin(t * 42 + k)), r = 0.07 + 0.05 * Math.sin(t * 5 + k); return [Math.cos(a) * r + b * fr, -0.02 - t * 0.62, Math.sin(a) * r + c * fr]; }, 44, 8);
  }
}

function whale(o) {
  tube(o, PART.body, [[-0.5, 0.02, 0.012, 0.016], [-0.4, 0.02, 0.03, 0.022], [-0.26, 0.012, 0.062, 0.05], [-0.08, 0.0, 0.1, 0.09], [0.1, -0.008, 0.122, 0.112], [0.26, -0.008, 0.115, 0.108], [0.4, 0.0, 0.08, 0.082], [0.49, 0.008, 0.04, 0.05], [0.52, 0.01, 0.004, 0.006]], 0, 8, 40);
  const vane = (part, x0, y0, z0, s, len, back, drop, ch) => blob(o, part, (a, b, c) => { const t = (a + 1) / 2; return [x0 - back * t * t + c * ch * (1 - 0.75 * t), y0 - drop * t + b * 0.009, z0 + s * t * len]; }, 18, 12);
  for (const s of [-1, 1]) {
    vane(PART.limbA, 0.24, -0.05, s * 0.09, s, 0.27, 0.16, 0.07, 0.042);
    vane(PART.limbB, -0.48, 0.02, s * 0.004, s, 0.17, 0.08, -0.01, 0.055);
    ell(o, PART.eye, 0.36, -0.018, s * 0.09, 0.01, 0.008, 0.006, 8, 8);
  }
  blob(o, PART.body, (a, b, c) => { const t = (a + 1) / 2; return [-0.17 - 0.05 * t + b * 0.045 * (1 - 0.8 * t), 0.075 + t * 0.045, c * 0.008]; }, 8, 8);
}

function dragon(o) {
  const st = Array.from({ length: 14 }, (_, k) => { const t = k / 13, r = 0.004 + 0.027 * Math.pow(Math.sin(Math.PI * Math.min(t * 0.72 + 0.02, 1)), 0.7) * Math.min(1, t * 2.4 + 0.1); return [-0.56 + t * 0.95, 0, r, r * 0.92]; });
  tube(o, PART.body, st, 0, 14, 18);
  tube(o, PART.jaw, [[0.36, 0.004, 0.026, 0.026], [0.395, 0.018, 0.035, 0.034], [0.43, 0.021, 0.03, 0.03], [0.465, 0.013, 0.018, 0.022], [0.505, 0.014, 0.019, 0.024], [0.522, 0.008, 0.004, 0.006]], 0, 6, 18);
  tube(o, PART.jaw, [[0.38, -0.012, 0.012, 0.022], [0.43, -0.02, 0.01, 0.02], [0.485, -0.024, 0.008, 0.017], [0.503, -0.022, 0.002, 0.003]], 0, 5, 12);
  const curl = (part, pts, z0, z1, n = 8) => blob(o, part, (a, b, c) => {
    const t = (a + 1) / 2, f = Math.min(t * (pts.length - 1), pts.length - 1.001), i = Math.floor(f), u = f - i, u2 = u * u * (3 - 2 * u), p = pts[i], q = pts[i + 1], r = p[2] + (q[2] - p[2]) * u;
    return [p[0] + (q[0] - p[0]) * u, p[1] + (q[1] - p[1]) * u2 + b * r, z0 + (z1 - z0) * t + c * r];
  }, 24, n);
  for (const s of [-1, 1]) {
    ell(o, PART.eye, 0.432, 0.037, s * 0.022, 0.008, 0.007, 0.006, 8, 8);
    curl(PART.beak, [[0.405, 0.045, 0.007], [0.37, 0.075, 0.006], [0.33, 0.082, 0.004], [0.3, 0.1, 0.001]], s * 0.015, s * 0.045);
    curl(PART.beak, [[0.385, 0.052, 0.005], [0.365, 0.062, 0.003], [0.352, 0.08, 0.001]], s * 0.015, s * 0.04);
    curl(PART.limbB, [[0.505, 0.0, 0.0035], [0.5, -0.02, 0.003], [0.42, -0.045, 0.0022], [0.33, -0.02, 0.0016], [0.24, -0.05, 0.0008]], s * 0.02, s * 0.085, 6);
    for (const x of [0.2, -0.16]) {
      tube(o, PART.body, [[x, -0.01, 0.014, 0.012], [x - 0.03, -0.045, 0.012, 0.01], [x + 0.005, -0.066, 0.007, 0.007], [x + 0.022, -0.082, 0.007, 0.009]], s * 0.027, 4, 8);
      for (const k of [-1, 0, 1]) blob(o, PART.beak, (a, b, c) => { const t = (a + 1) / 2; return [x + 0.02 + t * 0.026, -0.082 - t * t * 0.016 + b * 0.003 * (1 - t), s * 0.027 + k * (0.003 + t * 0.012) + c * 0.003 * (1 - t)]; }, 6, 6);
    }
  }
  // mane, a ridge of flames down the back, and the tuft
  for (let k = 0; k < 15; k++) { const a = -0.5 + (k / 14) * (Math.PI + 1); blob(o, PART.shell, (s, b, c) => { const t = (s + 1) / 2, r = 0.028 + t * 0.036; return [0.385 - t * (0.075 + 0.02 * Math.sin(k * 2)) + b * 0.004, 0.008 + Math.sin(a) * r + c * 0.008 * (1 - t) * Math.cos(a), Math.cos(a) * r - c * 0.008 * (1 - t) * Math.sin(a)]; }, 8, 6); }
  for (let x = -0.52; x < 0.33; x += 0.021) { const h = 0.024 * (0.45 + Math.min((x + 0.56) * 1.4, 0.6)), y = 0.9 * Math.min(0.03, 0.01 + (x + 0.56) * 0.09); blob(o, PART.shell, (a, b, c) => { const t = (a + 1) / 2; return [x - t * 0.02 + b * 0.009 * (1 - t), y + t * h, c * 0.003]; }, 5, 6); }
  for (let k = -2; k <= 2; k++) blob(o, PART.shell, (a, b, c) => { const t = (a + 1) / 2; return [-0.55 - t * (0.09 - Math.abs(k) * 0.015), k * t * 0.018 + b * 0.007 * Math.sin(Math.PI * t), c * 0.004]; }, 10, 6);
}

function lotus(o) {
  for (const [n, len, lift, w, off] of [[10, 0.62, 0.3, 0.17, 0], [9, 0.56, 0.75, 0.16, 0.35], [7, 0.46, 1.15, 0.14, 0.1]]) for (let k = 0; k < n; k++) {
    const az = (k / n) * Math.PI * 2 + off, ca = Math.cos(az), sa = Math.sin(az);
    blob(o, PART.shell, (a, b, c) => {
      const t = (a + 1) / 2, ang = lift + t * t * 0.55, r = 0.05 + t * len, across = c * w * (0.55 + 0.75 * t) * (1 - Math.pow(t, 5) * 0.6);
      const out = Math.cos(ang) * r, up = Math.sin(ang) * r + across * across * 1.6 + b * 0.006;
      return [ca * out - sa * across, up, sa * out + ca * across];
    }, 22, 16);
  }
  ell(o, PART.beak, 0, 0.1, 0, 0.1, 0.07, 0.1, 14, 16);
  for (let k = 0; k < 26; k++) { const a = k * 2.4, r = 0.05 + 0.055 * Math.sqrt(k / 26); blob(o, PART.tooth, (s, b, c) => { const t = (s + 1) / 2, w = t > 0.85 ? 0.009 : 0.003; return [Math.cos(a) * r * (1 + t * 0.9) + b * w, 0.12 + t * 0.13, Math.sin(a) * r * (1 + t * 0.9) + c * w]; }, 8, 5); }
}

const BUILD = [duck, turtle, rex, jelly, whale, dragon, lotus];
export const CREATURES = BUILD.length;
// jellyfish and lotus are drawn as thin glowing skins you can see through; the rest hide their own far side
export const SHEER = [false, false, false, true, false, false, true];
const cache = [];
export function creatureGeometry(kind) {
  if (cache[kind]) return cache[kind];
  const o = { pos: [], u: [], idx: [] };
  BUILD[kind](o);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(o.pos, 3));
  g.setAttribute('aU', new THREE.Float32BufferAttribute(o.u, 3));
  g.setIndex(o.idx);
  g.computeVertexNormals();
  return (cache[kind] = g);
}

export const creatureVert = /* glsl */ `
uniform float uTime; uniform float uSeed; uniform float uKind;
attribute vec3 aU;
varying vec3 vU; varying vec3 vN; varying vec3 vView; varying vec3 vP;
void main(){
  vU = aU; vP = position;
  vec3 p = position;
  float part = aU.z, t = uTime;
  if (uKind > .5 && uKind < 1.5) {
    // the stroke: front blades sweep together, tips trailing; the paddles only steer
    float reach = max(abs(p.z) - .16, 0.);
    if (part > 3.5 && part < 4.5) { p.y += sin(t * 1.25 + uSeed - reach * 3.2) * reach * .75; p.x -= cos(t * 1.25 + uSeed - reach * 3.2) * reach * .22; }
    else if (part > 4.5 && part < 5.5) p.y += sin(t * 1.25 + uSeed + 1.8) * reach * .35;
  } else if (uKind > 2.5 && uKind < 3.5) {
    // a slow contraction runs down the bell and pulls everything after it
    float beat = sin(t * 1.7 + uSeed + p.y * 5.);
    if (part < 3.5) { p.xz *= 1. + .13 * beat * smoothstep(.27, -.05, p.y); p.y += .03 * sin(t * 1.7 + uSeed); }
    else {
      float d = max(-p.y, 0.);
      p.xz *= 1. + .13 * beat * exp(-d * 3.);
      p.x += sin(t * .9 + p.y * 6. + uSeed + p.z * 4.) * d * .11;
      p.z += cos(t * .7 + p.y * 5. + uSeed + p.x * 4.) * d * .11;
    }
  } else if (uKind > 3.5 && uKind < 4.5) {
    float back = max(.2 - p.x, 0.);
    p.y += sin(t * .9 + uSeed + p.x * 4.) * back * back * .28;
    if (part > 3.5 && part < 4.5) p.y += sin(t * .55 + uSeed) * max(abs(p.z) - .08, 0.) * .35;
  } else if (uKind > 4.5 && uKind < 5.5) {
    // the body follows its own wave; head, mane and whiskers ride the end of it
    float x = min(p.x, .37), free = smoothstep(.42, .1, x);
    p.y += sin(x * 17. + t * 1.7 + uSeed) * .036 * (.35 + .65 * free);
    p.z += sin(x * 11. + t * 1.15 + uSeed * 2.) * .042 * (.3 + .7 * free);
    if (part > 4.5 && part < 5.5) p.y += sin(aU.x * 7. - t * 3.) * .016 * aU.x;
    if (part > .5 && part < 1.5) p.z += sin(aU.x * 3. - t * 5. + p.x * 60.) * .005 * aU.x;
  } else if (uKind > 5.5) {
    // opening and closing on the hour of nothing in particular
    if (part < 1.5) {
      float r = length(p.xz), a = atan(p.y, r) + (.32 - .5 * sin(t * .33 + uSeed)) * smoothstep(.0, .3, r), l = length(p);
      p = vec3(p.x / max(r, 1e-4) * cos(a) * l, sin(a) * l, p.z / max(r, 1e-4) * cos(a) * l);
    }
  } else if (uKind > 1.5) {
    float ph = t * 1.05 + (part > 4.5 && part < 5.5 ? 3.14159 : 0.);
    if (part > 3.5 && part < 5.5) {
      float low = smoothstep(.55, .0, p.y);
      p.x += sin(ph) * .12 * low;
      p.y += max(cos(ph), 0.) * .07 * low;
    } else {
      float back = max(-p.x, 0.), fore = max(p.x - .1, 0.);
      p.z += sin(t * 1.05 - p.x * 3.) * (back * back * .2 + fore * .05);
      p.y += sin(t * 2.1) * .008 + sin(t * .7) * back * back * .06;
      if (part > 6.5 && part < 7.5) p.y -= (.5 + .5 * sin(t * .8 + uSeed)) * max(p.x - .38, 0.) * .22;
      // looking about: neck and skull swing round, the tail answers
      float yaw = sin(t * .55 + uSeed) * (.85 * smoothstep(.12, .5, p.x) - .3 * smoothstep(.1, .9, back)), c = cos(yaw), sn = sin(yaw);
      vec2 o = vec2(.14, 0.) * step(0., p.x), r = p.xz - o;
      p.xz = o + vec2(c * r.x - sn * r.y, sn * r.x + c * r.y);
    }
  }
  vN = normalize(mat3(modelMatrix) * normal);
  vec4 mv = modelViewMatrix * vec4(p, 1.);
  vView = mv.xyz;
  gl_Position = projectionMatrix * mv;
}`;
// lays down depth only, so the near side of the animal hides its far side and it reads as a solid
export const creatureDepthFrag = /* glsl */ `
varying vec3 vU;
void main(){ if (abs(vU.z - 6.) < .5) discard; gl_FragColor = vec4(0.); }`;
export const creatureFrag = (COMMON, HOLO) => /* glsl */ `
${COMMON}
${HOLO}
uniform vec3 uTint; uniform float uSeed; uniform float uKind;
varying vec3 vU; varying vec3 vN; varying vec3 vView; varying vec3 vP;
void main(){
  vec3 V = worldDir(vView), N = normalize(vN);
  if (dot(N, V) > 0.) N = -N;
  float rim = pow(1. - max(dot(N, -V), 0.), 2.);
  float form = .3 + .7 * (.5 + .5 * N.y) * (.6 + .4 * max(dot(N, -V), 0.));
  float part = vU.z;
  vec3 col;
  if (abs(part - 6.) < .5) {
    float r = length(vP.xz);
    float rings = pow(.5 + .5 * sin(r * 44. - uTime * 2.2), 6.);
    col = mix(uTint, vec3(.3, .8, 1.), .6) * rings * smoothstep(1.12, .5, r) * .5;
  } else {
    if (uKind < .5) {
      col = vec3(1., .66, .05);
      if (part > .5 && part < 1.5) col = vec3(1., .54, .03);
      if (part > 1.5 && part < 2.5) col = vec3(1., .2, .02);
      col *= form;
      col += vec3(1., .95, .8) * pow(max(dot(reflect(V, N), normalize(vec3(.3, .9, .2))), 0.), 24.) * .8;   // wet vinyl
    } else if (uKind < 1.5) {
      col = mix(vec3(.05, .42, .34), vec3(.5, .85, .5), smoothstep(.42, .6, vnoise(vP.xz * 34.)));
      if (part > .5 && part < 1.5) {
        // scutes: a hex plating with a pale seam, growth rings inside each
        vec2 q = vP.xz * vec2(7.2, 6.4) + vec2(.0, .5); vec2 s = vec2(1., 1.732);
        vec2 a = mod(q, s) - s * .5, b = mod(q + s * .5, s) - s * .5;
        vec2 h = dot(a, a) < dot(b, b) ? a : b; h = abs(h);
        float d = .5 - max(h.x, dot(h, vec2(.5, .866)));
        vec3 plate = mix(vec3(.55, .24, .05), vec3(.12, .3, .16), smoothstep(.0, .42, d)) * (.8 + .2 * sin(d * 60.));
        col = N.y > -.2 || vP.y > .03 ? mix(vec3(.95, .85, .45), plate, smoothstep(.02, .06, d)) : vec3(.8, .75, .4) * (.7 + .3 * step(.06, abs(fract(vP.x * 6.) - .5)));
      }
      col *= form * 1.15;
    } else if (uKind > 2.5 && uKind < 3.5) {
      // light only: thickest where the skin turns away, sparks running down the threads
      float glow = pow(1. - abs(dot(N, V)), 1.4);
      if (part < 1.5) {
        float ribs = pow(.5 + .5 * cos(vU.y * 100.53), 5.);
        col = mix(uTint, vec3(.7, .85, 1.), .35) * (glow * .85 + ribs * .22 * smoothstep(.0, .6, vU.x) + .05);
        col += vec3(1., .45, .75) * smoothstep(.16, .05, abs(length(vP.xz) - .13)) * step(0., vP.y) * .16;
      } else {
        float spark = pow(.5 + .5 * sin(vU.x * 26. - uTime * 5. + floor(atan(vP.z, vP.x) * 3.5) * 2.), 10.);
        col = uTint * (.14 + .5 * glow) + vec3(.8, .95, 1.) * spark * (1. - vU.x) * (part < 4.5 ? 1.2 : .3);
      }
    } else if (uKind > 3.5 && uKind < 4.5) {
      // a cloud of points: denser and paler under the belly, pleated at the throat
      bool trunk = part < .5;
      vec2 g = vU.xy * (trunk ? vec2(120., 84.) : vec2(34., 20.)); g.x += .5 * mod(floor(g.y), 2.);
      vec2 f = fract(g) - .5;
      float px = max(fwidth(g.x), fwidth(g.y));
      float dotm = mix(smoothstep(.42, .16, length(f)), .3, smoothstep(.45, 1., px));
      float twinkle = .55 + .45 * sin(uTime * 2. + hash21(floor(g)) * 40.);
      float belly = smoothstep(.1, -.6, vN.y);
      col = mix(vec3(.08, .4, 1.), vec3(.75, .95, 1.), belly * .8 + .2 * hash21(floor(g) + 3.)) * dotm * (.55 + 1.1 * belly + 1.2 * rim) * twinkle * 1.5;
      if (trunk) col *= 1. - .6 * belly * step(.08, vP.x) * step(.55, fract(vU.y * 42.));
      col += vec3(.02, .06, .14) * (.4 + rim);
    } else if (uKind > 4.5 && uKind < 5.5) {
      // brushwork: a dark body, gold linework, red where it burns
      vec2 q = vU.xy * vec2(150., 18.); q.x += .5 * mod(floor(q.y), 2.);
      float px = max(fwidth(q.x), fwidth(q.y));
      float scale = smoothstep(.1, .0, abs(length(vec2(fract(q.x) - .1, (fract(q.y) - .5) * 1.1)) - .52)) * (1. - smoothstep(.35, .9, px));
      float keel = smoothstep(-.35, -.75, vN.y);
      vec3 gold = vec3(1., .62, .14);
      col = vec3(.5, .02, .015) * (.3 + .7 * form) + gold * (scale * .8 + rim * 1.5);
      if (part < .5) col = mix(col, gold * (.35 + .65 * step(.35, fract(vU.x * 90.))), keel * .8);
      if (part > .5 && part < 1.5) col = mix(vec3(1., .75, .2), vec3(1., .1, .02), vU.x) * (.7 + .5 * sin(uTime * 7. + vP.x * 70.));
      if (part > 1.5 && part < 2.5) col = vec3(1., .9, .65) * (.4 + rim);
      if (part > 6.5) col = vec3(.62, .03, .02) * form + gold * (rim * 1.6 + .12);
    } else if (uKind > 5.5) {
      float glow = pow(1. - abs(dot(N, V)), 1.3);
      float vein = pow(.5 + .5 * cos((vU.y - .5) * 80.), 8.) * .25;
      float lip = smoothstep(.82, 1., vU.x);
      col = mix(vec3(.95, .85, .8), vec3(1., .12, .45), smoothstep(.1, .9, vU.x)) * (.05 + glow * .32 + vein * .4 + lip * .45) * smoothstep(-.1, .55, vU.x);
      if (part > 1.5) col = vec3(1., .72, .12) * (.4 + .9 * rim);
    } else {
      float band = smoothstep(.35, .6, sin(vP.x * 38. + fbm(vP.xy * 9.) * 5.) * .5 + .5) * smoothstep(.36, .62, vP.y + .1 * abs(vP.x));
      col = mix(vec3(.16, .62, .2), vec3(.02, .16, .1), band);
      col = mix(col, vec3(.85, .7, .3), smoothstep(.1, -.7, vN.y) * .6);
      col *= form * (.72 + .28 * smoothstep(.2, .6, vnoise(vP.xy * 90.)));
      if (part > 7.5) col = vec3(1., .95, .8);
    }
    if (part > 2.5 && part < 3.5) col = uKind > 1.5 ? (uKind > 3.5 && uKind < 4.5 ? vec3(1.) : vec3(1., .5, .05) * 2.4) : vec3(.01) + vec3(1.6) * smoothstep(.72, .86, dot(N, normalize(vec3(0., .7, 0.) - V * .7)));
    if (uKind < 2.5) col += uTint * rim * .75;
  }
  col *= holo(vView, uSeed) * veil(vView) * 1.7;
  gl_FragColor = vec4(col, 1.);
}`;
