import * as THREE from 'three';
import { G, COMMON, REACH, farTwin } from './glsl.js';
import { Mass, buildMass, roofKit, STYLE } from './massing.js';
import { instanceParts } from './city.js';
import { cloudBanks } from './far.js';
import { flareStack, buildFires } from './stacks.js';
import { buildHalos } from './signs.js';
import { hashI, mulberry } from './util.js';

// Above the cloud deck: discs with a second city hanging upside down underneath. No two neighbours are alike:
// a skyline, a flat deck of landing grounds, gardens under glass, and a works that burns off its gas up here.
// One of them is built over the road, and you fly out between its lowest towers.
export const THEMES = ['skyline', 'landing', 'garden', 'works'];
const FLIP = new THREE.Quaternion(1, 0, 0, 0); // half a turn about x
const UPRIGHT = ['sisters', 'cantilever', 'block', 'terraces', 'twins', 'drum', 'twist', 'lantern', 'lantern', 'cage', 'capsules'];
const HANGING = ['sisters', 'sisters', 'drum', 'twist', 'lantern', 'lantern', 'cage', 'block', 'twins'];
const LIFT = [0.22, 0.6, 1], RIM = [0.9, 0.5, 0.2], RED = [1, 0.1, 0.05];

// Everything here is local to the disc: its deck is y = 0. room(x, z, r) says how far a tower may hang at that spot.
export function buildIsland(rnd, R, H, room = () => Infinity, theme = 0) {
  const parts = [], domes = [], fires = [], M = new Mass(rnd, 0, 0), T = 9;
  const cyl = (y, r, h, taper = 1, o) => M.cyl(0, y, 0, r, h, { taper, ...o });
  const at = (a, r) => [Math.cos(a) * r, Math.sin(a) * r];
  const ringOf = (n, r, f, off = 0) => { for (let k = 0; k < n; k++) { const a = ((k + off) / n) * Math.PI * 2; f(...at(a, r), a, k); } };
  let under = 0; // how far below the deck the hanging city starts, on top of the disc itself
  // the disc: deck, a stepped underside, spokes, a lit rim
  if (theme === 3) {        // the works stands on a plated octagon, girders showing
    M.raw(0, -T, 0, R * 2, T, R * 2, { g: 'oct' }); M.raw(0, -T - 12, 0, R * 1.5, 12, R * 1.5, { g: 'oct', taper: 1.25 });
    for (const y of [-T * 0.75, -T * 0.3]) M.raw(0, y, 0, R * 2.02, 1, R * 2.02, { g: 'oct' });
    ringOf(16, R * 0.99, (x, z, a, k) => { M.beam([x, 0, z], [x * 0.72, -T - 12, z * 0.72], 1.8); if (k % 2) M.lamp(x, 0.4, z, 1.6, 1.6, 1.6, k % 4 === 1 ? RED : RIM); });
  } else {
    cyl(-T, R, T); cyl(-T - 7, R * 0.72, 7, 1.34); cyl(-T - 13, R * 0.46, 6, 1.5);
    M.lamp(0, -T * 0.62, 0, R * 2.012, 0.9, R * 2.012, theme === 2 ? [0.3, 0.75, 0.5] : RIM, { g: 'cyl' });
    cyl(0, R * 1.015, 1.6); cyl(1.6, R * 0.985, 0.05, 1);
    ringOf(12, R, (x, z, a, k) => { M.beam([x * 0.98, -T, z * 0.98], [x * 0.44, -T - 13, z * 0.44], 3); if (k % 2 === 0) M.lamp(x, 1.6, z, 1.4, 1.4, 1.4, RED); });
  }
  if (theme === 1) {        // a second, wider deck slung below the first, open between
    under = 24;
    cyl(-T - 13 - under, R * 1.16, 5); cyl(-T - 19 - under, R * 0.9, 6, 1.28); M.lamp(0, -T - 11.4 - under, 0, R * 2.334, 0.8, R * 2.334, LIFT, { g: 'cyl' });
    ringOf(18, R * 0.9, (x, z) => M.cyl(x, -T - 8 - under, z, 2, under + 9)); ringOf(9, R * 0.5, (x, z) => M.cyl(x, -T - 8 - under, z, 4, under + 2));
  } else if (theme === 2) { // a promenade ring standing off the rim
    ringOf(36, R * 1.24, (x, z, a, k) => { M.raw(x, -5, z, R * 0.1, 3, R * 0.225, { ry: -a }); if (k % 2) M.lamp(x, -1.9, z, R * 0.02, 0.6, R * 0.12, RIM, { ry: -a }); });
    ringOf(6, 1, (x, z) => M.beam([x * R, -4, z * R], [x * R * 1.24, -4, z * R * 1.24], 3.4));
  }
  // lift engines hung off the rim
  ringOf(theme === 3 ? 4 : 6, R * (theme === 1 ? 1.22 : theme === 2 ? 1.36 : 1.05), (x, z) => {
    const e = R * (theme === 3 ? 0.11 : 0.075), y = theme === 1 ? -T - 13 - under : -T;
    M.cyl(x, y - 6, z, e, 16, { taper: 0.8 }); M.cyl(x, y - 1, z, e * 1.2, 2); M.cyl(x, y - 7, z, e * 0.86, 1, { style: STYLE.light, col: LIFT });
    if (theme === 2) M.beam([x, y, z], [x * 0.9, -4, z * 0.9], 3);
  }, 0.5);

  // plots: one in the middle, then rings, sized so neighbours never touch
  const plots = [[0, 0, R * (R > 90 ? 0.44 : 0.5)]];
  const rings = R > 90 ? [[0.45, 6], [0.8, 11]] : [[0.66, 6]];
  for (const [k, n] of rings) ringOf(n, R * k, (x, z) => plots.push([x, z, Math.min(((2 * Math.PI * R * k) / n) * 0.66, R * 0.4)]), 0.5 * k);

  // ---- what stands on the deck
  const tower = (list, kind, x, z, sz, h, y0, max = Infinity) => {
    // spires and masts go past h, by an amount only the finished tower knows: cut it down until it fits
    const seed = rnd(), down = max !== Infinity || list;
    h = Math.min(h, max);
    let b = null, tip = 0;
    for (let i = 0; i < 6 && h >= 26; i++) {
      b = buildMass(kind, { w: sz, d: sz, h, rnd, style: Math.floor(rnd() * 4), lit: 0.35 + 0.4 * rnd(), near: true });
      const reach = Math.max(...b.parts.map((p) => p.y + p.h));
      if (reach <= max) break;
      h -= reach - max + 2; b = null;
    }
    if (!b) return;
    for (const p of b.parts) {
      p.seed ??= seed;
      tip = Math.max(tip, p.y + p.h);
      if (down) {
        const q = p.q ? p.q.clone() : new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), p.ry || 0);
        p.q = q.premultiply(FLIP);
        p.y = -p.y; p.z = -p.z;
      }
      p.x += x; p.y += y0; p.z += z;
      parts.push(p);
    }
    if (down) list.push({ x, z, r: sz * 0.75, tip: y0 - tip });
  };
  const any = (a) => a[Math.floor(rnd() * a.length)];
  if (theme === 0) {
    // one great tower off centre and the rest stepping down from it, with squares left open
    const peak = plots[1 + Math.floor(rnd() * (rings[0][1]))];
    for (const [x, z, w] of plots) {
      const near = 1 - Math.min(Math.hypot(x - peak[0], z - peak[1]) / (R * 1.5), 1);
      if (near < 0.75 && rnd() < 0.25) { roofKit(M, x, 1.6, z, w * 0.8, w * 0.8, 2); continue; }
      tower(null, any(UPRIGHT), x, z, w * (0.75 + 0.25 * rnd()), Math.max(H * 0.95 * near * near * (0.75 + 0.5 * rnd()), 30), 1.2);
    }
  } else if (theme === 1) {
    // flat: aprons, sheds, ships' lights; one control tower
    const strip = rnd() * Math.PI, sx = Math.cos(strip), sz = Math.sin(strip), L = R * 2.3;
    M.raw(0, 2, 0, L, 2.2, R * 0.3, { ry: -strip });
    for (let k = -9; k <= 9; k++) for (const s of [-1, 1]) M.lamp(sx * k * L * 0.052 - sz * s * R * 0.14, 4.2, sz * k * L * 0.052 + sx * s * R * 0.14, 1.2, 0.5, 1.2, Math.abs(k) > 7 ? RED : [0.7, 0.85, 1]);
    let tall = true;
    for (const [x, z, w] of plots) {
      if (Math.abs(-x * sz + z * sx) < R * 0.15 + w * 0.5) continue;
      const t = rnd();
      if (tall) { tall = false; M.cyl(x, 1.6, z, w * 0.13, 58, { taper: 0.8 }); M.add(x, 56, z, w * 0.62, 7, w * 0.62, { g: 'cyl', taper: 1.25, style: STYLE.ribbon, lit: 1 }); M.cyl(x, 63, z, w * 0.42, 1.6); M.cyl(x, 64, z, 0.5, 22); M.lamp(x, 86, z, 1.6, 1.6, 1.6, RED); }
      else if (t < 0.4) { // a pad, sometimes with something parked on it
        M.cyl(x, 1.6, z, w * 0.46, 3); M.lamp(x, 4.6, z, w * 0.86, 0.3, w * 0.86, RIM, { g: 'cyl' }); M.cyl(x, 4.7, z, w * 0.4, 0.35);
        if (rnd() < 0.6) { const ry = rnd() * 3; M.raw(x, 6.4, z, w * 0.5, 4, w * 0.17, { taper: 0.7, ry }); M.raw(x, 7.4, z, w * 0.2, 2, w * 0.46, { ry }); M.lamp(x, 10.4, z, 1, 1, 1, RED); }
      } else if (t < 0.75) { // hangars
        const ry = Math.floor(rnd() * 2) * 1.5708;
        for (const o of [-0.26, 0.26]) M.raw(x + (ry ? 0 : o * w), 1.6, z + (ry ? o * w : 0), w * 0.44, 13, w * 0.85, { g: 'shed', ry });
        M.lamp(x, 3, z + (ry ? 0 : w * 0.43), ry ? 0.4 : w * 0.7, 6, 0.4, RIM);
      } else { const h = 9 + rnd() * 12; M.add(x, 1.6, z, w * 0.84, h, w * 0.7, { style: STYLE.ribbon, lit: 0.8 }); roofKit(M, x, 1.6 + h, z, w * 0.84, w * 0.7, 2); }
    }
  } else if (theme === 2) {
    // gardens under glass: one great dome, small ones round it
    const D = R * 0.7;
    domes.push({ x: 0, y: 2, z: 0, r: D, h: D * 0.78 });
    M.cyl(0, 1.6, 0, D * 1.04, 3.2); M.lamp(0, 3.4, 0, D * 2.1, 0.6, D * 2.1, RIM, { g: 'cyl' });
    M.cyl(0, 4, 0, D * 0.5, 5, { taper: 0.9 }); M.cyl(0, 9, 0, D * 0.32, 6, { taper: 0.88 });
    M.add(0, 15, 0, D * 0.2, D * 0.42, D * 0.2, { g: 'cyl', taper: 0.7, style: STYLE.ribbon, lit: 0.9 }); M.lamp(0, 15 + D * 0.42, 0, D * 0.1, 2, D * 0.1, [1, 0.8, 0.5], { g: 'cyl' });
    for (let k = 0; k < 90; k++) { // trees, lit from the paths between them
      const a = k * 2.39996, r = D * (0.2 + 0.72 * Math.sqrt(k / 90)), y = r < D * 0.3 ? 15 : r < D * 0.46 ? 9 : 4.8, s = 4 + rnd() * 6, g = 0.5 + rnd();
      const [x, z] = at(a, r);
      M.lamp(x, y + s * 0.3, z, s, s * (0.8 + rnd() * 0.5), s, [0.03 * g, 0.075 * g, 0.026 * g], { g: 'dome' }); M.cyl(x, y, z, s * 0.07, s * 0.5);
      if (k % 9 === 0) M.lamp(x * 1.03, y, z * 1.03, 0.8, 2.4, 0.8, [1, 0.7, 0.35]);
    }
    ringOf(7, R * 0.87, (x, z, a, k) => { const r = R * (k % 2 ? 0.1 : 0.075); domes.push({ x, y: 1.6, z, r, h: r }); M.lamp(x, 1.6, z, r * 1.2, r * 0.5, r * 1.2, [0.06, 0.2, 0.08], { g: 'dome' }); M.cyl(x, 1.6, z, r * 1.06, 1.4); }, 0.25);
    ringOf(3, R * 0.86, (x, z) => tower(null, any(['drum', 'lantern']), x, z, R * 0.13, R * (0.4 + 0.3 * rnd()), 1.2), 0.75);
  } else {
    // the works: tanks, coolers, frames, pipe racks, and the flare stacks
    let n = 0;
    for (const [x, z, w] of plots) {
      const t = (n++ * 0.381966 + 0.1) % 1, u = w * 0.5;
      if (n % 5 === 2) { fires.push({ ...flareStack(M, x, 0, z, 3.4 + R * 0.012, H * (0.42 + 0.22 * rnd())), size: 62 + R * 0.25, seed: rnd() }); M.raw(x + u * 0.6, 0, z, u * 0.7, 9, u * 1.2); }
      else if (t < 0.24) for (const [ox, oz] of [[-0.45, -0.3], [0.45, -0.3], [0, 0.48]]) { const h = 14 + rnd() * 16; M.cyl(x + ox * u, 0, z + oz * u, u * 0.4, h); M.raw(x + ox * u, h, z + oz * u, u * 0.8, u * 0.16, u * 0.8, { g: 'dome' }); M.cyl(x + ox * u, h * 0.6, z + oz * u, u * 0.42, 0.8); M.lamp(x + ox * u, h + u * 0.16, z + oz * u, 0.9, 0.9, 0.9, RED); }
      else if (t < 0.42) { const h = 38 + rnd() * 22; M.cyl(x, 0, z, u * 0.82, h, { taper: 0.62 }); M.cyl(x, h, z, u * 0.51, h * 0.3, { taper: 1.16 }); M.lamp(x, h * 1.29, z, u * 1.05, 0.5, u * 1.05, [0.5, 0.22, 0.08], { g: 'cyl' }); M.cyl(x, 0, z, u * 0.9, 3); }
      else if (t < 0.62) { // a sphere on legs
        const r = u * 0.62, y = 7 + r;
        M.raw(x, y, z, r * 2, r, r * 2, { g: 'dome' }); M.raw(x, y, z, r * 2, r, r * 2, { g: 'dome', q: FLIP.clone() }); M.cyl(x, y - 0.6, z, r * 1.03, 1.2);
        ringOf(6, r * 0.9, (lx, lz) => M.cyl(x + lx, 0, z + lz, 0.8, y)); M.lamp(x, y + r, z, 1, 1.4, 1, RED);
      } else if (t < 0.82) { // a process tower inside its scaffold
        const h = 34 + rnd() * 34, f = u * 0.7;
        for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) M.raw(x + a * f, 0, z + b * f, 1.4, h, 1.4);
        for (let y = 8; y < h; y += 9) { M.raw(x, y, z, f * 2.1, 0.7, f * 2.1); M.lamp(x + f * (rnd() < 0.5 ? 1 : -1), y + 1.4, z, 0.6, 0.6, f, RIM); }
        M.cyl(x, 0, z, f * 0.5, h * 1.25, { taper: 0.9 }); M.cyl(x + f * 0.55, 0, z + f * 0.5, f * 0.22, h * 1.05); M.lamp(x, h * 1.25, z, 1, 1, 1, RED);
      } else { // luffing crane over a stockyard
        const h = 40 + rnd() * 18, a = rnd() * 6.28, [jx, jz] = at(a, w * 0.95);
        M.raw(x, 0, z, 3.4, h, 3.4); M.raw(x, h, z, 7, 5, 7, { ry: -a }); M.beam([x, h + 3, z], [x + jx, h + 20, z + jz], 1.6); M.beam([x, h + 14, z], [x + jx, h + 20, z + jz], 0.4); M.raw(x, h + 5, z, 1, 9, 1); M.beam([x, h + 3, z], [x - jx * 0.35, h + 5, z - jz * 0.35], 3); M.lamp(x + jx, h + 21, z + jz, 1.2, 1.2, 1.2, RED);
        for (let k = 0; k < 7; k++) M.raw(x + (rnd() - 0.5) * u * 1.5, Math.floor(rnd() * 2) * 3, z + (k - 3) * 3.4, 8, 3, 3);
      }
    }
    // pipe racks round and across
    for (const [k, m] of rings) for (let i = 0; i < m; i++) for (const [o, y, t] of [[0, 9, 1.8], [2.6, 9, 1.1], [0, 12, 1.1]]) {
      const [x0, z0] = at((i / m) * 6.28319 + 0.1, R * k * 1.12 + o), [x1, z1] = at(((i + 1) / m) * 6.28319 + 0.1, R * k * 1.12 + o);
      M.beam([x0, y, z0], [x1, y, z1], t); if (!o && y < 10) M.raw(x0, 0, z0, 1.4, 12.5, 5, { ry: -(i / m) * 6.28319 });
    }
  }

  // ---- what hangs under it
  const hanging = [], deep = [1, 0.95, 0.6, 0.55][theme], skip = [0.1, 0.12, 0.35, 0.3][theme];
  const kinds = theme === 3 ? ['cage', 'cage', 'drum', 'block', 'capsules'] : theme === 2 ? ['drum', 'lantern', 'twist'] : HANGING;
  plots.forEach(([x, z, w], i) => {
    if (i && rnd() < skip) return;
    const rho = Math.hypot(x, z) / R, y0 = -T - under - (rho < 0.4 ? 12 : rho < 0.7 ? 6 : 0) - (theme === 1 ? 6 : 0);
    const h = H * deep * (1 - 0.72 * rho) * (0.6 + 0.8 * rnd());
    const sz = w * (0.7 + 0.3 * rnd());
    tower(hanging, any(kinds), x, z, sz, h, y0, room(x, z, sz * 0.75) + y0);
  });
  for (const p of M.parts) parts.push(p);
  for (const p of parts) p.seed ??= 0.37;
  return { parts, hanging, domes, fires };
}

// ---- geodesic glass
let domeGeo = null;
const domeMat = new THREE.ShaderMaterial({
  uniforms: { ...G, uReach: REACH.island }, transparent: true, depthWrite: false, side: THREE.DoubleSide,
  blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
  vertexShader: /* glsl */ `
    attribute vec3 aB; attribute float aPane; varying vec3 vB; varying float vPane; varying vec3 vN; varying vec3 vView; varying float vY; varying float vR;
    void main(){
      vB = aB; vPane = aPane; vY = position.y; vec4 mv = modelViewMatrix * instanceMatrix * vec4(position, 1.);
      vR = length(instanceMatrix[0].xyz);
      vec3 s = vec3(vR, length(instanceMatrix[1].xyz), vR);
      vN = normalize(mat3(modelMatrix) * (normal / s)); vView = mv.xyz; gl_Position = projectionMatrix * mv;
    }`,
  fragmentShader: /* glsl */ `
    ${COMMON}
    varying vec3 vB; varying float vPane; varying vec3 vN; varying vec3 vView; varying float vY; varying float vR;
    void main(){
      if (vY < 0.) discard;
      vec3 N = normalize(vN), V = worldDir(vView);
      if (dot(N, V) > 0.) N = -N;
      float e = min(vB.x, min(vB.y, vB.z)), w = fwidth(e);
      float rib = 1. - smoothstep(.035, .035 + max(w, .01) * 1.5, e);
      float fres = pow(1. - max(dot(-V, N), 0.), 3.);
      // every pane sits a little differently and catches its own bit of sky
      vec3 n = normalize(N + (vec3(hash11(vPane), hash11(vPane + 7.), hash11(vPane + 13.)) - .5) * .16);
      vec3 sky = clearSky(reflect(V, n));
      vec3 warm = vec3(.5, .8, .42) * .05 * smoothstep(.9, .0, vY) + vec3(1., .6, .25) * .04 * step(.86, hash11(vPane + 3.));
      vec3 glass = sky * (.25 + 1.3 * fres) + warm;
      float a = .1 + .5 * fres;
      vec3 frame = vec3(.035, .04, .045) + skyBase(N) * .9 + vec3(1., .6, .28) * .09 * smoothstep(.5, .0, vY);
      vec3 col = mix(glass, frame, rib);
      a = mix(a, .95, rib);
      vec3 f = applyFog(col / max(a, .05), vView, 1.);
      gl_FragColor = vec4(f * a, a);
    }`,
});
export const warmDome = () => new THREE.InstancedMesh(new THREE.PlaneGeometry(), domeMat, 1);
export function geodesic() {
  if (domeGeo) return domeGeo;
  const g = new THREE.IcosahedronGeometry(1, 4), n = g.attributes.position.count, b = new Float32Array(n * 3), p = new Float32Array(n);
  for (let i = 0; i < n; i++) { b[i * 3 + (i % 3)] = 1; p[i] = Math.floor(i / 3); }
  g.setAttribute('aB', new THREE.BufferAttribute(b, 3)); g.setAttribute('aPane', new THREE.BufferAttribute(p, 1));
  return (domeGeo = g);
}
function buildDomes(domes) {
  const im = new THREE.InstancedMesh(geodesic(), domeMat, domes.length), m = new THREE.Matrix4();
  domes.forEach((d, i) => im.setMatrixAt(i, m.makeScale(d.r, d.h, d.r).setPosition(d.x, d.y, d.z)));
  im.frustumCulled = false; im.renderOrder = 1;
  return im;
}

const STEP = 620;
// where on the road the island over the nearest plateau stands
export function overAt(track, s) { const c = track.climbSpan(s); return (Math.floor((c.a + c.R + c.b) / 2 / STEP) + 0.5) * STEP; }

export class Skylands {
  constructor(scene, track, seed, mat, force) {
    this.force = force; // ?sky=0..3
    this.scene = scene; this.track = track; this.seed = seed; this.mat = farTwin(mat);
    this.mat.uniforms.uAloft = { value: 1 };   // the same walls as in the streets, in another light
    this.live = new Map();
  }
  // plan distance from a point to the road, and the road's height there
  toRoad(x, z, reach) {
    let best = 1e9, y = -1e9;
    for (let dz = -reach; dz <= reach; dz += 12) { const p = this.track.get(this.track.indexAtZ(z + dz)), l = Math.hypot(p.x - x, p.z - z); if (l < best) best = l; if (l < reach) y = Math.max(y, p.y); }
    return { d: best, y };
  }
  build(k, side) {
    const { track, seed } = this, s = (k + 0.5) * STEP;
    const over = side === 0;
    if (over ? overAt(track, s) !== s : track.climbAt(s) < 0.9) return null;
    const rnd = mulberry(hashI(k, seed, 7100 + side) * 4294967296);
    // few: at most one to a stretch, on alternating sides, and none crowding the one over the road
    if (!over && (side !== (k % 2 ? 1 : -1) || Math.abs(overAt(track, s) - s) < STEP * 1.5 || rnd() > 0.8)) return null;
    const theme = this.force ?? (k + Math.floor(hashI(7, seed, 7200) * 4)) % 4;
    const o = { ...track.at(s) }, R = over ? 150 : rnd() < 0.35 ? 62 + rnd() * 20 : 105 + rnd() * 60, H = over ? 260 : R * (1.5 + rnd() * 1.1);
    let lat = over ? 0 : R * 1.4 + 60 + rnd() * 560, x, z;
    for (let i = 0; i < 12; i++) { x = o.x + Math.cos(o.yaw) * side * lat; z = o.z + Math.sin(o.yaw) * side * lat; if (over || this.toRoad(x, z, R * 1.4 + 60).d > R * 1.4 + 35) break; lat += 40; }
    const y = o.y + (over ? 175 : 30 + rnd() * 190);
    // towers over the carriageway stop short of it; the ones clear of it go on down past
    const room = over ? (px, pz, r) => { const t = this.toRoad(x + px, z + pz, r + 80); return t.d < r + 24 ? y - t.y - 40 : Infinity; } : undefined;
    const { parts, hanging, domes, fires } = buildIsland(rnd, R, H, room, theme);
    const g = new THREE.Group();
    g.position.set(x, y, z);
    for (const im of instanceParts(parts, this.mat)) g.add(im);
    // towers long enough to dip into the deck draw it up around them too
    const banks = cloudBanks(hanging.map((t) => ({ x: t.x, z: t.z, y: t.tip, h: -t.tip, w: t.r * 1.33, d: t.r * 1.33 })), y, REACH.island);
    if (banks) g.add(banks);
    if (domes.length) g.add(buildDomes(domes));
    if (fires.length) g.add(buildFires(fires, REACH.island));
    const halo = fires.map((f) => ({ p: new THREE.Vector3(f.x, f.y + f.size * 0.2, f.z), w: f.size * 0.9, h: f.size * 0.9, col: [0.5, 0.17, 0.04] }));
    const rim = R * (theme === 1 ? 1.22 : theme === 2 ? 1.36 : 1.05), eng = theme === 3 ? 4 : 6, ey = theme === 1 ? -55 : -18;
    for (let i = 0; i < eng; i++) { const a = ((i + 0.5) / eng) * Math.PI * 2; halo.push({ p: new THREE.Vector3(Math.cos(a) * rim, ey, Math.sin(a) * rim), w: 20, h: 20, col: [0.15, 0.4, 0.7] }); }
    g.add(buildHalos(halo, REACH.island));
    this.scene.add(g);
    return g;
  }
  update(S) {
    const k0 = Math.floor((S - 900) / STEP), k1 = Math.floor((S + 3000) / STEP);
    let built = false;
    for (let k = Math.max(k0, 0); k <= k1 && !built; k++) for (const side of [0, -1, 1]) {
      const id = k * 3 + side + 1;
      if (this.live.has(id)) continue;
      const g = this.build(k, side);
      this.live.set(id, g);
      if (g) { built = true; break; }   // one a frame
    }
    for (const [id, g] of this.live) if (Math.floor(id / 3) < k0 || Math.floor(id / 3) > k1) {
      if (g) { g.traverse((o) => { if (o.geometry && o.geometry !== domeGeo) o.geometry.dispose(); o.dispose?.(); }); this.scene.remove(g); }
      this.live.delete(id);
    }
  }
}
