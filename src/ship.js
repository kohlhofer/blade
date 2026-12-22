import * as THREE from 'three';
import { G, COMMON } from './glsl.js';

// Procedural anti-gravity racer. Forward is -Z. Built from lofted hex sections and extruded plates,
// flat shaded, non-indexed. aMat: 0 hull, 1 livery, 2 canopy, 3 emissive trim, 4 dark mechanical.
function tri(out, a, b, c, mat) {
  const n = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(c, a)).normalize();
  for (const p of [a, b, c]) { out.pos.push(p.x, p.y, p.z); out.nor.push(n.x, n.y, n.z); out.mat.push(mat); }
}
function quad(out, a, b, c, d, mat) { tri(out, a, b, c, mat); tri(out, a, c, d, mat); }

const hex = (w, ht, hb, y = 0, x = 0, k = 0.58) => [[-w, 0], [-w * k, ht], [w * k, ht], [w, 0], [w * k, -hb], [-w * k, -hb]].map(([px, py]) => [px + x, py + y]);

// Works markings: hazard blocks, stencilled numerals, warning plates and service pictograms.
let decalTex = null;
function decals() {
  if (decalTex) return decalTex;
  const T = 128, c = document.createElement('canvas');
  c.width = c.height = T * 4;
  const x = c.getContext('2d');
  const YEL = '#d8a418', RED = '#b3261a', WHT = '#d9d6cc', BLK = '#0b0b0b', BLU = '#2a6f9e', ORG = '#d2601a';
  const tile = (i, fn) => { x.save(); x.translate((i % 4) * T, Math.floor(i / 4) * T); x.beginPath(); x.rect(0, 0, T, T); x.clip(); fn(); x.restore(); };
  const txt = (s, px, y, col, font = 'bold') => { x.fillStyle = col; x.font = `${font} ${px}px "Arial Narrow", "Helvetica Neue", Arial, sans-serif`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(s, T / 2, y); };
  const plate = (col) => { x.fillStyle = col; x.fillRect(6, 6, T - 12, T - 12); };
  const tri = (col, edge) => { x.beginPath(); x.moveTo(T / 2, 14); x.lineTo(T - 12, T - 18); x.lineTo(12, T - 18); x.closePath(); x.fillStyle = col; x.fill(); x.lineWidth = 7; x.strokeStyle = edge; x.lineJoin = 'round'; x.stroke(); };
  // 0-1 hazard chevrons
  for (const [i, a, b] of [[0, YEL, BLK], [1, RED, WHT]]) tile(i, () => { x.fillStyle = a; x.fillRect(0, 34, T, 60); x.fillStyle = b; for (let k = -2; k < 8; k++) { x.beginPath(); x.moveTo(k * 28, 94); x.lineTo(k * 28 + 14, 94); x.lineTo(k * 28 + 44, 34); x.lineTo(k * 28 + 30, 34); x.fill(); } });
  // 2 attention  3 high voltage
  tile(2, () => { tri(YEL, BLK); x.fillStyle = BLK; x.fillRect(T / 2 - 5, 46, 10, 34); x.fillRect(T / 2 - 5, 88, 10, 10); });
  tile(3, () => { tri(YEL, BLK); x.fillStyle = BLK; x.beginPath(); x.moveTo(70, 40); x.lineTo(50, 74); x.lineTo(63, 74); x.lineTo(54, 102); x.lineTo(80, 64); x.lineTo(66, 64); x.closePath(); x.fill(); });
  // 4-7 unit numerals, stencilled
  ['07', '31', '12', '44'].forEach((n, k) => tile(4 + k, () => { txt(n, 104, T / 2 + 6, k % 2 ? YEL : WHT, '900'); x.clearRect(0, T / 2 + 2, T, 5); x.clearRect(T / 2 - 2, 0, 4, T); }));
  // 8-11 service pictograms: plain squares with one glyph each
  tile(8, () => { plate(RED); x.strokeStyle = WHT; x.lineWidth = 8; for (const r of [14, 30, 46]) { x.beginPath(); x.arc(T / 2, T / 2, r, 0, 7); x.stroke(); } });
  tile(9, () => { plate(BLU); x.fillStyle = WHT; x.beginPath(); x.moveTo(T / 2, 20); x.lineTo(96, 62); x.lineTo(74, 62); x.lineTo(74, 106); x.lineTo(54, 106); x.lineTo(54, 62); x.lineTo(32, 62); x.closePath(); x.fill(); });
  tile(10, () => { plate(WHT); x.fillStyle = BLK; x.fillRect(6, T / 2, T - 12, T / 2 - 6); x.fillStyle = ORG; x.beginPath(); x.arc(T / 2, T / 2, 26, 0, 7); x.fill(); });
  tile(11, () => { plate(ORG); x.fillStyle = BLK; for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) { x.beginPath(); x.arc(34 + a * 30, 34 + b * 30, 9, 0, 7); x.fill(); } });
  // 12-15 stencilled plates
  tile(12, () => { x.fillStyle = YEL; x.fillRect(4, 36, T - 8, 56); txt('ATTENTION', 23, 54, BLK); txt('KEEP CLEAR', 17, 77, BLK); });
  tile(13, () => { x.fillStyle = RED; x.fillRect(4, 36, T - 8, 56); txt('DANGER', 28, 54, WHT); txt('HIGH VOLTAGE', 15, 78, WHT); });
  tile(14, () => { x.strokeStyle = WHT; x.lineWidth = 4; x.strokeRect(8, 40, T - 16, 48); txt('NO STEP', 26, 65, WHT); });
  tile(15, () => { txt('LIFT', 30, 46, WHT); txt('POINT', 30, 76, WHT); x.fillStyle = WHT; x.beginPath(); x.moveTo(T / 2 - 14, 96); x.lineTo(T / 2 + 14, 96); x.lineTo(T / 2, 116); x.fill(); });
  decalTex = new THREE.CanvasTexture(c);
  decalTex.colorSpace = THREE.SRGBColorSpace;
  decalTex.anisotropy = 8;
  return decalTex;
}

function loft(out, secs, mat, matFn) {
  for (let i = 0; i < secs.length - 1; i++) {
    const A = secs[i], B = secs[i + 1];
    const n = A.p.length;
    for (let k = 0; k < n; k++) {
      const k1 = (k + 1) % n;
      const a = new THREE.Vector3(A.p[k][0], A.p[k][1], A.z), b = new THREE.Vector3(A.p[k1][0], A.p[k1][1], A.z);
      const c = new THREE.Vector3(B.p[k1][0], B.p[k1][1], B.z), d = new THREE.Vector3(B.p[k][0], B.p[k][1], B.z);
      quad(out, a, d, c, b, matFn ? matFn(i, k) : mat);
    }
  }
  for (const [S, flip] of [[secs[0], false], [secs[secs.length - 1], true]]) {
    const c = new THREE.Vector3(0, 0, S.z);
    S.p.forEach((p) => { c.x += p[0] / S.p.length; c.y += p[1] / S.p.length; });
    for (let k = 0; k < S.p.length; k++) {
      const k1 = (k + 1) % S.p.length;
      const a = new THREE.Vector3(S.p[k][0], S.p[k][1], S.z), b = new THREE.Vector3(S.p[k1][0], S.p[k1][1], S.z);
      if (flip) tri(out, c, b, a, mat); else tri(out, c, a, b, mat);
    }
  }
}

// extrude a polygon given in (u,v) along a third axis; map(u,v,t) -> Vector3
function plate(out, poly, t0, t1, map, mat) {
  const n = poly.length;
  const A = poly.map(([u, v]) => map(u, v, t0)), B = poly.map(([u, v]) => map(u, v, t1));
  for (let k = 1; k < n - 1; k++) { tri(out, A[0], A[k], A[k + 1], mat); tri(out, B[0], B[k + 1], B[k], mat); }
  for (let k = 0; k < n; k++) { const k1 = (k + 1) % n; quad(out, A[k], B[k], B[k1], A[k1], mat); }
}

// chamfered box section: 0 left, 1 left shoulder, 2 top, 3 right shoulder, 4 right, 5 right chine, 6 belly, 7 left chine
const sec = (w, top, bot, c = 0.14, x = 0) => [[-w, bot + c], [-w, top - c], [-w + c, top], [w - c, top], [w, top - c], [w, bot + c], [w - c, bot], [-w + c, bot]].map(([px, py]) => [px + x, py]);
function box(out, x0, x1, y0, y1, z0, z1, mat) {
  loft(out, [{ z: z0, p: [[x0, y0], [x0, y1], [x1, y1], [x1, y0]] }, { z: z1, p: [[x0, y0], [x0, y1], [x1, y1], [x1, y0]] }], mat);
}

// A blunt armoured pursuit machine: slab hull, upright cab, box thrusters, a light bar. Nothing glides.
function buildGeometry() {
  const out = { pos: [], nor: [], mat: [] };
  // hull and cab in one loft: ram nose, long bonnet, raked screen, flat roof, dropped rear deck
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
  // roof light bar on a plinth, antenna mast
  box(out, -0.95, 0.95, 1.2, 1.27, -0.3, 0.2, 4);
  box(out, -0.55, 0.3, 1.27, 1.4, -0.25, 0.45, 4);
  box(out, 0.9, 0.96, 1.2, 2.3, 0.6, 0.66, 4);
  // tail light bar
  box(out, -1.1, 1.1, 0.22, 0.36, 3.55, 3.6, 6);
  for (const sx of [-1, 1]) {
    const m = (a, b) => (sx > 0 ? [a, b] : [-b, -a]);
    // thruster blocks: square, louvred, bolted on
    loft(out, [
      { z: -0.7, p: sec(0.42, 0.34, -0.4, 0.1, sx * 2.25) },
      { z: -0.2, p: sec(0.62, 0.56, -0.58, 0.12, sx * 2.25) },
      { z: 3.2, p: sec(0.64, 0.58, -0.58, 0.12, sx * 2.25) },
      { z: 3.65, p: sec(0.52, 0.46, -0.46, 0.1, sx * 2.25) },
    ], 0, (i, k) => (i === 0 ? 4 : i === 2 ? 4 : k === 2 ? 1 : k === 6 ? 4 : 0));
    // intake mouth and louvres
    let [x0, x1] = m(1.92, 2.58);
    box(out, x0, x1, -0.3, 0.26, -0.78, -0.66, 4);
    for (let k = 0; k < 4; k++) { [x0, x1] = m(2.86, 2.93); box(out, x0, x1, -0.36, 0.36, 0.2 + k * 0.62, 0.5 + k * 0.62, 4); }
    // stub pylon joining block to hull, with a trim light
    [x0, x1] = m(1.4, 1.75); box(out, x0, x1, -0.22, 0.24, 0.1, 3.0, 0);
    [x0, x1] = m(1.5, 1.7); box(out, x0, x1, 0.24, 0.28, 0.4, 1.6, 3);
    // forward lift pods with headlamps
    loft(out, [
      { z: -3.9, p: sec(0.3, 0.02, -0.5, 0.08, sx * 1.78) },
      { z: -3.5, p: sec(0.4, 0.14, -0.62, 0.1, sx * 1.78) },
      { z: -2.0, p: sec(0.4, 0.14, -0.62, 0.1, sx * 1.78) },
      { z: -1.7, p: sec(0.3, 0.02, -0.5, 0.08, sx * 1.78) },
    ], 0, (i, k) => (k === 6 ? 3 : 0));
    [x0, x1] = m(1.5, 2.06); box(out, x0, x1, -0.3, -0.16, -3.96, -3.9, 3);
    // rear lift emitters under the thrusters
    [x0, x1] = m(1.9, 2.6); box(out, x0, x1, -0.62, -0.58, 0.6, 2.6, 3);
    // slab fins and a plank of a spoiler
    [x0, x1] = m(1.16, 1.3); 
    plate(out, [[2.3, 0.7], [2.95, 1.12], [3.55, 1.12], [3.5, 0.7]], x0, x1, (u, v, tt) => new THREE.Vector3(tt, v, u), 0);
    // door ribs
    for (let k = 0; k < 3; k++) { [x0, x1] = m(1.5, 1.56); box(out, x0, x1, -0.4, 0.5, -1.4 + k * 0.5 - 0.04, -1.4 + k * 0.5 + 0.04, 4); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(out.pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(out.nor, 3));
  g.setAttribute('aMat', new THREE.Float32BufferAttribute(out.mat, 1));
  return g;
}

const sVert = /* glsl */ `
attribute float aMat;
varying float vMat; varying vec3 vN; varying vec3 vView; varying vec3 vP;
void main(){
  vMat = aMat; vP = position;
  vN = normalize(mat3(modelMatrix) * normal);
  vec4 mv = modelViewMatrix * vec4(position, 1.);
  vView = mv.xyz;
  gl_Position = projectionMatrix * mv;
}`;
const sFrag = /* glsl */ `
${COMMON}
uniform samplerCube uEnv;
uniform vec3 uHull; uniform vec3 uLivery; uniform vec3 uGlow; uniform float uBoost; uniform vec3 uUnder; uniform float uSeed;
uniform sampler2D uDecal;
// one marking slot: where it sits, how big, and which plate, all drawn from this machine's seed
vec4 decal(vec2 q, float slot, vec2 lo, vec2 hi, vec2 sz, float flip){
  float h = hash11(slot * 7.31 + uSeed * 91.7);
  vec2 c = mix(lo, hi, vec2(hash11(h * 31. + 1.), hash11(h * 17. + 2.)));
  float s = mix(sz.x, sz.y, hash11(h * 5. + 3.));
  vec2 uv = (q - c) / s * .5 + .5;
  float m = step(0., uv.x) * step(uv.x, 1.) * step(0., uv.y) * step(uv.y, 1.) * step(.3, h);
  uv = clamp(uv, .02, .98);
  uv.x = mix(uv.x, 1. - uv.x, flip);
  float tile = floor(hash11(h * 3. + 4.) * 16.);
  vec2 o = vec2(mod(tile, 4.), 3. - floor(tile / 4.));
  vec4 d = texture2D(uDecal, (o + uv) / 4.);
  return vec4(d.rgb, d.a * m);
}
varying float vMat; varying vec3 vN; varying vec3 vView; varying vec3 vP;
void main(){
  vec3 N = normalize(vN);
  vec3 V = worldDir(vView);
  if (dot(N, V) > 0.) N = -N;
  float ndv = max(dot(-V, N), 0.);
  vec3 R = reflect(V, N);
  vec3 base; float rough = .25; float metal = .7; vec3 em = vec3(0.);
  // a working machine: mismatched replacement panels, primer patches, scratches, rust and road grime
  float wear = fbm(vP.xz * 2.3 + vP.y * 3.1);
  float seam = smoothstep(.03, .0, abs(fract(vP.z * .9 + .5) - .5) - .47);
  float pid = floor(vP.z * .9 + .5) + step(0., vP.x) * 17. + floor(vP.y * 1.3 + 2.) * 5. + uSeed * 40.;
  float ph = hash11(pid);
  float scr = smoothstep(.72, .8, vnoise(vec2(vP.z * 1.6 + ph * 9., vP.y * 70. + vP.x * 40.))) * smoothstep(.35, .6, fbm(vP.zy * 1.1 + ph));
  float rust = smoothstep(.5, .75, fbm(vP.xz * 3.7 + 3.) + (-.25 - vP.y) * .5 + .12 * ph);
  float chip = smoothstep(.66, .7, fbm(vP.xz * 9. + vP.y * 7. + 11.));
  float grime = smoothstep(.3, -.55, vP.y) * (.5 + .5 * wear) + smoothstep(1.5, 3.6, vP.z) * .35;
  vec3 primer = mix(vec3(.16, .05, .03), vec3(.11, .115, .11), step(.5, hash11(pid + 3.)));
  vec3 steel = vec3(.2, .19, .18);
  if (vMat < 1.5) {
    bool liv = vMat > .5;
    base = (liv ? uLivery : uHull) * (.5 + .7 * wear) * (.75 + .5 * ph);
    if (liv) base = mix(base, uHull, smoothstep(.55, .75, fbm(vP.xz * 5. + 7.)) * .8);
    base = mix(base, primer, step(.8, ph));              // a panel swapped and never painted
    base = mix(base, steel, max(scr, chip) * .8);        // down to bare metal
    base = mix(base, vec3(.16, .06, .025), rust * .75);
    // markings, as worn as the paint under them
    vec3 on = abs(normalize(cross(dFdx(vP), dFdy(vP))));
    vec4 dk = vec4(0.);
    if (on.x > .75) {
      float sd = step(0., vP.x);
      for (int i = 0; i < 7; i++) { vec4 d = decal(vP.zy, float(i) + sd * 11., vec2(-3.3, -.3), vec2(2.9, .36), vec2(.17, .4), sd); dk = mix(dk, d, step(dk.a, d.a)); }
    } else if (on.y > .75) {
      for (int i = 0; i < 3; i++) { vec4 d = decal(vec2(vP.x, -vP.z), float(i) + 31., vec2(-1.9, -3.1), vec2(1.9, 3.3), vec2(.35, .8), 0.); dk = mix(dk, d, step(dk.a, d.a)); }
    }
    float worn = (1. - .85 * max(scr, chip)) * (1. - .8 * rust) * (.75 + .25 * wear);
    base = mix(base, dk.rgb * (.5 + .5 * wear), dk.a * worn);
    base *= (1. - .55 * seam) * (1. - .6 * grime);
    rough = clamp(.62 + .3 * rust + .25 * grime - .3 * scr, .3, 1.);
    metal = .25 * (1. - rust) + .4 * scr;
  }
  else if (vMat < 2.5) { base = vec3(.004, .006, .01); rough = .03; metal = 1.; em = vec3(1., .6, .25) * .035; }
  else if (vMat < 3.5) { base = vec3(0.); em = uGlow * (1.3 + 2.2 * uBoost); }
  else if (vMat < 4.5) { base = vec3(.007); rough = .7; metal = .2; }
  else if (vMat < 5.5) {
    // light bar: the two halves strobe against each other
    float ph = fract(uTime * 1.9 + uSeed);
    float side = step(0., vP.x);
    float on = step(.5, fract(ph * 2. + side * .5)) * step(fract(ph * 8.), .55);
    base = vec3(.01); em = mix(uGlow, vec3(1., .12, .06), side) * (.25 + 5. * on);
  }
  else { base = vec3(.01); em = vec3(1., .07, .03) * (1.6 + 1.6 * uBoost); }
  // beads of rain crawling back along the hull
  float beads = smoothstep(.72, .9, vnoise(vec2(vP.x * 9., vP.z * 5. - uTime * 6.)));
  rough = mix(rough, .02, beads * .6 * uRain);
  float F = mix(.04, .5, metal) + (1. - mix(.04, .5, metal)) * pow(1. - ndv, 4.);
  vec3 env = textureLod(uEnv, R, rough * 7.).rgb;
  vec3 amb = skyBase(N) * .5 + textureLod(uEnv, N, 7.).rgb * .6;
  vec3 col = base * amb + env * F * 1.5;
  // glow of its own field off the wet road below, and its engines along the flanks
  col += base * uUnder * max(-N.y, 0.) * 2.5;
  col += uGlow * .12 * (1. + 3. * uBoost) * smoothstep(1., 3.6, vP.z) * (base + .02) * 4.;
  col += base * (lampLight(vView, N) + spill(vView, N) * 2.) + lampSpec(vView, N, V, 40.) * F * .5;
  col += em;
  gl_FragColor = vec4(applyFog(col, vView, 1.), 1.);
}`;

const plVert = /* glsl */ `
varying vec2 vUv; varying vec3 vView; varying vec3 vN;
void main(){ vUv = uv; vN = normalMatrix * normal; vec4 mv = modelViewMatrix * vec4(position, 1.); vView = mv.xyz; gl_Position = projectionMatrix * mv; }`;
const plFrag = /* glsl */ `
${COMMON}
uniform vec3 uGlow; uniform float uBoost; uniform float uSeed;
varying vec2 vUv; varying vec3 vView; varying vec3 vN;
void main(){
  float t = vUv.y; // 0 at nozzle
  float fl = .8 + .2 * vnoise(vec2(t * 9. - uTime * 34., uSeed + uTime * 3.));
  float len = mix(.4, 1., uBoost);
  float body = pow(max(1. - t / len, 0.), 2.2) * fl;
  float shock = .5 + .5 * sin(t * 46. / len - uTime * 30.);
  vec3 c = mix(uGlow, vec3(1.), pow(max(1. - t * 3.2 / len, 0.), 2.)) * body * (1.4 + 1.4 * uBoost) * (.75 + .25 * shock);
  float soft = pow(abs(dot(normalize(vN), normalize(vView))), 1.3);
  gl_FragColor = vec4(c * 1.6 * soft, 1.);
}`;

const flVert = /* glsl */ `
uniform float uSize;
varying vec2 vUv;
void main(){
  vUv = uv;
  vec4 mv = modelViewMatrix * vec4(0., 0., 0., 1.);
  mv.xy += position.xy * uSize;
  gl_Position = projectionMatrix * mv;
}`;
const flFrag = /* glsl */ `
uniform vec3 uGlow; uniform float uBoost;
varying vec2 vUv;
void main(){
  vec2 d = vUv - .5;
  float r = length(d);
  float core = smoothstep(.5, 0., r);
  float a = pow(core, 3.) * .9 + pow(core, 9.) * 2.5;
  // a thin horizontal flare, the anamorphic signature
  a += exp(-abs(d.y) * 60.) * smoothstep(.5, .0, abs(d.x)) * .3;
  gl_FragColor = vec4(mix(uGlow, vec3(1.), pow(core, 6.)) * a * (.26 + .6 * uBoost), 1.);
}`;

const spVert = /* glsl */ `
varying vec2 vUv; varying vec3 vView;
void main(){ vUv = uv; vec4 mv = modelViewMatrix * vec4(position, 1.); vView = mv.xyz; gl_Position = projectionMatrix * mv; }`;
const spFrag = /* glsl */ `
${COMMON}
uniform vec3 uGlow; uniform float uBoost; uniform float uSeed;
varying vec2 vUv; varying vec3 vView;
void main(){
  float t = clamp(1. - vUv.y, 0., 1.); // 0 at the ship
  float n = fbm(vec2(vUv.x * 3. + uSeed, t * 5. - uTime * 9.));
  float a = smoothstep(.0, .12, t) * pow(1. - t, 1.6) * smoothstep(.5, .15, abs(vUv.x - .5)) * smoothstep(.25, .8, n);
  vec3 c = (skyBase(vec3(0., .1, -1.)) * 1.5 + vec3(.05, .06, .075) + uGlow * .12 * (1. - t) + spill(vView, vec3(0., 1., 0.)) * .5) * a * (.4 + .6 * uBoost) * (.25 + .75 * uRain);
  gl_FragColor = vec4(c, 1.);
}`;

// the rooster tail: sheets of mist standing up off the road behind the car
const rtVert = /* glsl */ `
attribute float aAcross;
varying vec2 vUv; varying vec3 vView; varying float vAcross;
void main(){ vUv = uv; vAcross = aAcross; vec4 mv = modelViewMatrix * vec4(position, 1.); vView = mv.xyz; gl_Position = projectionMatrix * mv; }`;
const rtFrag = /* glsl */ `
${COMMON}
uniform vec3 uGlow; uniform float uBoost; uniform float uSeed;
varying vec2 vUv; varying vec3 vView; varying float vAcross;
void main(){
  float t = vUv.x, y = vUv.y;                       // t: 0 at the car, 1 at the end of the tail
  float n = fbm(vec2(t * 5. - uTime * 6., y * 2.5 + vAcross * 2. + uSeed));
  float n2 = fbm(vec2(vAcross * 5. + uSeed, y * 5. - uTime * 3. + t * 9.));
  float hgt = max((.3 + .7 * smoothstep(0., .35, t)) * (1. - .45 * t), .01);
  float a = smoothstep(0., .1, t) * pow(clamp(1. - t, 0., 1.), 1.5) * smoothstep(hgt, 0., y) * smoothstep(.0, .12, y) * smoothstep(1., .25, abs(vAcross));
  a *= smoothstep(.3, .8, n * .6 + n2 * .6);
  vec3 lit = skyBase(vec3(0., .2, -1.)) * 1.4 + vec3(.03, .034, .042) + uGlow * .08 * (1. - t) + spill(vView, -worldDir(vView)) * .8 + lampLight(vView, -worldDir(vView)) * .15;
  float d = length(vView);
  gl_FragColor = vec4(lit * a * (.16 + .3 * uBoost) * uRain * exp(-d * uFogDensity) * smoothstep(1.5, 9., d), 1.);
}`;
let TAIL = null;
function tailGeo() {
  // one sheet down the middle for the side view, and puffs across the wake for the view from behind
  const pos = [], uv = [], ac = [];
  const quad = (p, u, a) => { for (const i of [0, 1, 2, 0, 2, 3]) { pos.push(...p[i]); uv.push(...u[i]); ac.push(a[i]); } };
  quad([[0, 0, -0.5], [0, 0, 0.8], [0, 3.2, 0.8], [0, 3.2, -0.5]], [[0, 0], [1, 0], [1, 1], [0, 1]], [0, 0, 0, 0]);
  for (let k = 0; k < 7; k++) {
    const t = 0.1 + k * 0.125, z = -0.5 + 1.3 * t, w = 0.34 + 0.3 * t;
    quad([[-w, 0, z], [w, 0, z], [w, 3.2, z], [-w, 3.2, z]], [[t, 0], [t, 0], [t, 1], [t, 1]], [-1, 1, 1, -1]);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('aAcross', new THREE.Float32BufferAttribute(ac, 1));
  return g;
}

let GEO = null;

export class Ship {
  constructor({ hull = 0x16191d, livery = 0x8d949c, glow = 0x35c8ff } = {}) {
    GEO ??= buildGeometry();
    this.u = {
      ...G,
      uHull: { value: new THREE.Color(hull) },
      uLivery: { value: new THREE.Color(livery) },
      uGlow: { value: new THREE.Color(glow) },
      uUnder: { value: new THREE.Color(0, 0, 0) },
      uBoost: { value: 0 },
      uSeed: { value: Math.random() * 100 },
      uDecal: { value: decals() },
      uSize: { value: 2.3 },
    };
    this.group = new THREE.Group();
    this.group.scale.set(0.74, 0.86, 0.86);
    const body = new THREE.Mesh(GEO, new THREE.ShaderMaterial({ uniforms: this.u, vertexShader: sVert, fragmentShader: sFrag, side: THREE.DoubleSide }));
    this.group.add(body);
    const add = { blending: THREE.AdditiveBlending, depthWrite: false, transparent: true };
    const plGeo = new THREE.CylinderGeometry(0.05, 0.3, 1, 10, 1, true).rotateX(Math.PI / 2).translate(0, 0, 0.5);
    const plMat = new THREE.ShaderMaterial({ uniforms: this.u, vertexShader: plVert, fragmentShader: plFrag, side: THREE.DoubleSide, ...add });
    const flMat = new THREE.ShaderMaterial({ uniforms: this.u, vertexShader: flVert, fragmentShader: flFrag, ...add });
    this.plumes = [];
    for (const sx of [-1, 1]) {
      const p = new THREE.Mesh(plGeo, plMat);
      p.position.set(sx * 2.25, 0.1, 3.55);
      this.plumes.push(p);
      this.group.add(p);
      const f = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), flMat);
      f.position.set(sx * 2.25, 0.1, 3.75);
      f.frustumCulled = false;
      this.group.add(f);
    }
    // spray torn off the wet deck: rides the road, not the hull
    this.spray = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({ uniforms: this.u, vertexShader: spVert, fragmentShader: spFrag, side: THREE.DoubleSide, ...add }));
    this.spray.scale.set(5.6, 1, 15);
    this.spray.layers.set(1);
    this.spray.frustumCulled = false;
    TAIL ??= tailGeo();
    const tail = new THREE.Mesh(TAIL, new THREE.ShaderMaterial({ uniforms: this.u, vertexShader: rtVert, fragmentShader: rtFrag, side: THREE.DoubleSide, ...add }));
    tail.layers.set(1);
    tail.frustumCulled = false;
    this.spray.add(tail);
    this.group.traverse((o) => { o.layers.set(1); o.frustumCulled = false; });
    // dynamics
    this.lat = 0; this.latV = 0; this.h = 1.5; this.hV = 0; this.roll = 0; this.pitch = 0; this.yawSlip = 0;
  }

  setBoost(b) {
    this.u.uBoost.value = b;
    for (const p of this.plumes) p.scale.set(1.4 + b * 0.5, 1.4 + b * 0.5, 2 + 5 * b);
  }
}
