import * as THREE from 'three';
import { G, COMMON } from './glsl.js';
import { newFrame } from './track.js';
import { signAtlas, tileRect, H_TILES, adTextures, LOGO_TILES } from './signs.js';
import { mulberry } from './util.js';
import { creatureGeometry, creatureVert, creatureFrag, creatureDepthFrag, CREATURES, SHEER } from './creatures.js';
import { bodyGeometry, MODELS } from './bodies.js';
import { Mass } from './massing.js';
import { instanceParts } from './city.js';
import { flareStack, buildFires, fireMat } from './stacks.js';

// Set pieces strung along the route: holograms the size of buildings, searchlights, gas flares.
const ADD = { blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, side: THREE.DoubleSide };
const HOLO = /* glsl */ `
float holo(vec3 viewPos, float seed){
  float wy = cameraPosition.y + (transpose(mat3(viewMatrix)) * viewPos).y;
  float scan = .62 + .38 * sin(wy * 2.4 - uTime * 5.);
  float roll = smoothstep(.0, .06, fract(wy * .012 - uTime * .22 + seed)) ;
  // a projector on a bad supply: it browns out, drops frames, and loses whole bands in bursts
  float tt = floor(uTime * 14.);
  float burst = step(.74, hash11(floor(uTime * 1.9) + seed * 3.1));
  float drop = step(.9, hash11(floor(uTime * 11.) + seed * 7.));
  float brown = .62 + .38 * vnoise(vec2(uTime * 2.6, seed * 9.));
  float bandOff = burst * step(.62, hash11(floor(wy * .14) + tt + seed));
  float bar = 1. - .55 * smoothstep(.08, .0, abs(fract(wy * .017 + uTime * .31 + seed) - .5) - .4);
  float strobe = mix(1., step(.4, fract(uTime * 23.)), burst * .55);
  return scan * (.75 + .25 * roll) * (1. - .88 * drop) * brown * bar * strobe * (1. - .9 * bandOff) * (.85 + .15 * sin(uTime * 61. + seed));
}
// rows tear sideways during a burst
vec2 glitchUv(vec2 uv, float seed){
  float tt = floor(uTime * 14.);
  float burst = step(.74, hash11(floor(uTime * 1.9) + seed * 3.1));
  float band = floor(uv.y * 16. + hash11(tt + seed) * 16.);
  uv.x += burst * (hash11(band * 1.3 + tt * .7 + seed) - .5) * .2 * step(.5, hash11(band + tt));
  uv.x += (hash11(floor(uv.y * 120.) + tt) - .5) * .005;
  return uv;
}
float veil(vec3 viewPos){ float d = length(viewPos); return through(d) * exp(-pow(d * uFogDensity * .62, 1.25)) * smoothstep(3., 40., d) * (1. - unborn(viewPos)); }
`;

// ---- koi ------------------------------------------------------------------------------------
function koiGeometry() {
  const pos = [], nor = [], au = [], idx = [];
  const N = 40, M = 14, L = 1;
  const prof = (u) => Math.pow(Math.sin(Math.PI * Math.pow(u, 0.62)), 0.75) * (1 - 0.55 * u) + 0.02;
  for (let i = 0; i <= N; i++) {
    const u = i / N;
    const r = prof(u);
    for (let k = 0; k <= M; k++) {
      const a = (k / M) * Math.PI * 2;
      pos.push((0.5 - u) * L, Math.sin(a) * r * 0.15, Math.cos(a) * r * 0.105);
      nor.push(0, Math.sin(a), Math.cos(a));
      au.push(u, k / M, 0);
    }
  }
  for (let i = 0; i < N; i++) for (let k = 0; k < M; k++) {
    const a = i * (M + 1) + k, b = a + M + 1;
    idx.push(a, b, a + 1, a + 1, b, b + 1);
  }
  const fin = (pts, u0, kind) => {
    // pts: [x,y,z] fan from first vertex
    const base = pos.length / 3;
    pts.forEach((p) => { pos.push(p[0], p[1], p[2]); nor.push(0, 0, 1); au.push(p[3] ?? u0, 0.5, kind); });
    for (let k = 1; k < pts.length - 1; k++) idx.push(base, base + k, base + k + 1);
  };
  // tail: two long trailing lobes
  fin([[-0.47, 0, 0, 0.97], [-0.62, 0.2, 0, 1.12], [-0.78, 0.2, 0, 1.28], [-0.66, 0.05, 0, 1.16], [-0.6, 0, 0, 1.1], [-0.66, -0.05, 0, 1.16], [-0.8, -0.22, 0, 1.3], [-0.62, -0.2, 0, 1.12]], 1, 1);
  // dorsal
  fin([[0.14, 0.135, 0, 0.36], [0.02, 0.24, 0, 0.48], [-0.2, 0.2, 0, 0.7], [-0.26, 0.1, 0, 0.76]], 0.5, 1);
  // pectorals
  for (const sz of [-1, 1]) fin([[0.2, -0.06, sz * 0.09, 0.3], [0.1, -0.16, sz * 0.26, 0.4], [0.0, -0.2, sz * 0.3, 0.5], [0.06, -0.08, sz * 0.1, 0.44]], 0.4, 1);
  fin([[-0.2, -0.09, 0, 0.7], [-0.3, -0.2, 0, 0.8], [-0.38, -0.14, 0, 0.88], [-0.34, -0.06, 0, 0.84]], 0.8, 1);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('aU', new THREE.Float32BufferAttribute(au, 3));
  g.setIndex(idx);
  return g;
}
const koiVert = /* glsl */ `
uniform float uTime; uniform float uSeed;
attribute vec3 aU;
varying vec3 vU; varying vec3 vN; varying vec3 vView;
void main(){
  vU = aU;
  vec3 p = position;
  float u = aU.x;
  float w = sin(u * 5.2 - uTime * 2.1 + uSeed) * .055 * pow(u + .12, 1.6);
  p.z += w;
  p.z += aU.z * sin(u * 9. - uTime * 3.) * .02;
  vN = normalize(mat3(modelMatrix) * normal);
  vec4 mv = modelViewMatrix * vec4(p, 1.);
  vView = mv.xyz;
  gl_Position = projectionMatrix * mv;
}`;
const koiFrag = /* glsl */ `
${COMMON}
${HOLO}
uniform vec3 uTint; uniform float uSeed;
varying vec3 vU; varying vec3 vN; varying vec3 vView;
void main(){
  vec3 V = worldDir(vView);
  float rim = pow(1. - abs(dot(normalize(vN), V)), 1.6);
  float fin = vU.z;
  vec2 sc = vec2(vU.x * 58., vU.y * 34. + floor(vU.x * 58.) * .5);
  float scale = smoothstep(.5, .28, length(fract(sc) - .5));
  float blot = smoothstep(.48, .56, fbm(vec2(vU.x * 5. + uSeed, vU.y * 3.2)));
  vec3 body = mix(vec3(.75, .9, 1.) * .35, vec3(1., .32, .06), blot) * (.6 + .4 * scale);
  vec3 col = body * (.35 + 1.6 * rim) + uTint * rim * .5;
  if (fin > .5) {
    float rays = .5 + .5 * sin(vU.x * 180.);
    col = mix(uTint, vec3(1., .5, .2), .4) * (.12 + .22 * rays);
  }
  // eye
  float eye = smoothstep(.02, .012, length(vec2(vU.x - .085, (abs(vU.y - .5) - .2) * .35)));
  col += vec3(1.) * eye * 2.;
  col *= holo(vView, uSeed) * veil(vView) * 1.25;
  gl_FragColor = vec4(col, 1.);
}`;

// ---- ring of text ---------------------------------------------------------------------------
const ringVert = /* glsl */ `
varying vec2 vUv; varying vec3 vView;
void main(){ vUv = uv; vec4 mv = modelViewMatrix * vec4(position, 1.); vView = mv.xyz; gl_Position = projectionMatrix * mv; }`;
const ringFrag = /* glsl */ `
${COMMON}
${HOLO}
uniform sampler2D uAtlas; uniform vec4 uRect; uniform vec3 uTint; uniform vec3 uTint2; uniform float uSeed; uniform float uRep; uniform float uSpin;
varying vec2 vUv; varying vec3 vView;
void main(){
  vec2 gu = glitchUv(vUv.yx, uSeed).yx;
  vec2 uv = vec2(fract(vUv.x * uRep + uTime * uSpin), gu.y);
  if (!gl_FrontFacing) uv.x = 1. - uv.x;
  vec3 t = texture2D(uAtlas, mix(uRect.xy, uRect.zw, uv)).rgb;
  float edge = smoothstep(.06, .0, vUv.y) + smoothstep(.94, 1., vUv.y);
  vec3 col = uTint * (pow(t.r, 1.3) * 3. + edge * 1.4) + uTint2 * t.g * 2. + uTint * .05;
  col *= holo(vView, uSeed) * veil(vView);
  gl_FragColor = vec4(col, 1.);
}`;

// ---- the eye --------------------------------------------------------------------------------
const eyeFrag = /* glsl */ `
${COMMON}
${HOLO}
uniform vec3 uTint; uniform float uSeed; uniform vec2 uLook;
varying vec2 vUv; varying vec3 vView;
void main(){
  vec2 p = (glitchUv(vUv, uSeed) - .5) * vec2(2.2, 1.);
  float bl = fract(uTime * .11 + uSeed);
  float blink = 1. - smoothstep(.0, .025, bl) * (1. - smoothstep(.03, .07, bl));
  float open = .42 * (1. - .97 * (1. - blink) );
  open = .42 * mix(.03, 1., blink);
  // almond: two arcs
  float lid = (1. - p.x * p.x) ;
  float top = open * pow(max(lid, 0.), .75), bot = -open * .8 * pow(max(lid, 0.), .9);
  float inside = smoothstep(.0, .02, top - p.y) * smoothstep(.0, .02, p.y - bot) * step(abs(p.x), 1.);
  vec2 c = p - uLook * vec2(.28, .1);
  float r = length(c), a = atan(c.y, c.x);
  float iris = smoothstep(.36, .34, r);
  float pupil = smoothstep(.13, .15, r + .015 * sin(uTime * .7));
  float fib = .5 + .5 * vnoise(vec2(a * 14., r * 5. + uSeed));
  fib *= .6 + .4 * vnoise(vec2(a * 43., r * 16.));
  vec3 ic = mix(uTint, vec3(1., .75, .35), smoothstep(.34, .14, r) * .7) * (.35 + 1.5 * fib) * iris * pupil;
  ic += uTint * smoothstep(.02, .0, abs(r - .35)) * 1.4;
  // the reflection of a burning skyline in the cornea
  float spec = smoothstep(.05, .0, length(c - vec2(-.11, .1))) + .5 * smoothstep(.025, .0, length(c - vec2(.09, -.07)));
  float fire = smoothstep(.75, 1., vnoise(vec2(c.x * 30., c.y * 9. - uTime * .5))) * iris * (1. - pupil + .3) * .7;
  vec3 col = (ic + vec3(.6, .75, 1.) * .1 * (1. - iris) + vec3(1.) * spec + vec3(1., .45, .1) * fire) * inside;
  float rimT = smoothstep(.035, .0, abs(p.y - top)) + smoothstep(.03, .0, abs(p.y - bot));
  col += uTint * rimT * step(abs(p.x), 1.) * 1.3;
  // lashes of light
  float lash = smoothstep(.0, .12, p.y - top) * smoothstep(.2, .0, p.y - top) * step(abs(p.x), .95) * (.5 + .5 * sin(p.x * 90.));
  col += uTint * lash * .25;
  col *= holo(vView, uSeed) * veil(vView) * 1.1;
  gl_FragColor = vec4(col, 1.);
}`;

// ---- a corporate mark, projected as a field of points ---------------------------------------
const logoFrag = /* glsl */ `
${COMMON}
${HOLO}
uniform sampler2D uLogo; uniform float uTile; uniform vec3 uTint; uniform vec3 uTint2; uniform float uSeed;
varying vec2 vUv; varying vec3 vView; varying float vLayer;
float mark(vec2 uv){
  vec2 o = vec2(mod(uTile, 3.), 1. - floor(uTile / 3.));
  float m = step(0., uv.x) * step(uv.x, 1.) * step(0., uv.y) * step(uv.y, 1.);
  return dot(texture2D(uLogo, (o + clamp(uv, .004, .996)) / vec2(3., 2.)).rgb, vec3(.3333)) * m;
}
void main(){
  vec2 uv = vUv;
  if (!gl_FrontFacing) uv.x = 1. - uv.x;
  uv = glitchUv(uv, uSeed);
  const float N = 76.;
  vec2 id = floor(uv * N), f = fract(uv * N) - .5;
  vec2 c = (id + .5) / N;
  float burst = step(.74, hash11(floor(uTime * 1.9) + uSeed * 3.1));
  float l = smoothstep(.25, .7, mark(c));
  float ghost = smoothstep(.25, .7, mark(c + vec2(.012 + .05 * burst, 0.)));
  float px = fwidth(vUv.x) * N;
  float dotm = mix(smoothstep(.5, .2, length(f)), .45, smoothstep(.4, 1.1, px));
  vec3 col = (uTint * l * 2.4 + uTint2 * ghost * .9) * dotm;
  col += uTint * .04 * smoothstep(.5, .0, length(vUv - .5));
  // the slabs behind the face: the same mark, dimmer and deeper in colour, giving it thickness
  if (vLayer > .01) col = mix(uTint, uTint2, vLayer) * l * dotm * .5 * (1. - vLayer * .75);
  col *= holo(vView, uSeed) * veil(vView) * 1.2;
  gl_FragColor = vec4(col, 1.);
}`;

const logoVert = /* glsl */ `
varying vec2 vUv; varying vec3 vView; varying float vLayer;
void main(){ vUv = uv; vLayer = -position.z; vec4 mv = modelViewMatrix * vec4(position, 1.); vView = mv.xyz; gl_Position = projectionMatrix * mv; }`;

// ---- a solid of light: marched through, so it has an inside ---------------------------------
const volVert = /* glsl */ `
varying vec3 vO; varying vec3 vD; varying vec3 vView;
void main(){
  vec4 mv = modelViewMatrix * vec4(position, 1.);
  vView = mv.xyz;
  vO = (inverse(modelMatrix) * vec4(cameraPosition, 1.)).xyz;
  vD = position - vO;
  gl_Position = projectionMatrix * mv;
}`;
const volFrag = /* glsl */ `
${COMMON}
${HOLO}
uniform vec3 uTint; uniform vec3 uTint2; uniform float uSeed; uniform float uShape;
varying vec3 vO; varying vec3 vD; varying vec3 vView;
float sdf(vec3 p){
  if (uShape < .5) {                       // a lattice grown inside a sphere
    float g = abs(dot(sin(p * 6.5), cos(p.zxy * 6.5))) / 6.5 - .012;
    return max(length(p) - .86, g);
  } else if (uShape < 1.5) {               // a twisted band, wide enough to fly through
    float a = atan(p.y, p.x);
    vec2 q = vec2(length(p.xy) - .7, p.z);
    float c = cos(a * 1.5), s = sin(a * 1.5);
    q = vec2(c * q.x - s * q.y, s * q.x + c * q.y);
    return max(abs(q.x) - .2, abs(q.y) - .055);
  } else if (uShape < 2.5) {               // shells of a hollow octahedron
    float o = (abs(p.x) + abs(p.y) + abs(p.z)) * .577;
    return min(abs(o - .5), abs(o - .27)) - .012;
  }
  float core = length(p) - .36;            // a small world and its ring
  float ring = max(abs(p.y) - .012, abs(length(p.xz) - .74) - .17);
  return min(core, ring);
}
void main(){
  vec3 rd = normalize(vD);
  float b = dot(vO, rd), c = dot(vO, vO) - 1.;
  float h = b * b - c;
  if (h < 0.) discard;
  h = sqrt(h);
  float t0 = max(-b - h, 0.), t1 = -b + h;
  if (t1 <= t0) discard;
  const int N = 44;
  float dt = (t1 - t0) / float(N);
  float t = t0 + dt * hash21(gl_FragCoord.xy + fract(uTime) * 61.);
  vec3 acc = vec3(0.);
  for (int i = 0; i < N; i++) {
    vec3 p = vO + rd * t;
    float d = sdf(p);
    float skin = exp(-abs(d) * 34.);
    float body = smoothstep(.01, -.06, d);
    float slice = .55 + .45 * sin(p.y * 70. - uTime * 2.4);
    float mote = step(.93, hash21(floor(p.xz * 40.) + floor(p.y * 40.) * 7.)) * exp(-abs(d) * 9.);
    acc += (uTint * (skin * 1.5 + mote * 1.2) + uTint2 * body * .55) * slice * dt;
    t += dt;
  }
  vec3 col = acc * 6.;
  col += uTint * .02 * (t1 - t0);
  col *= holo(vView, uSeed) * veil(vView);
  gl_FragColor = vec4(col, 1.);
}`;

// ---- wire solid -----------------------------------------------------------------------------
const wireVert = /* glsl */ `
attribute vec3 aB; varying vec3 vB; varying vec3 vView; uniform float uBurst;
void main(){ vB = aB; vec4 mv = modelViewMatrix * vec4(position + normal * uBurst + sign(position) * abs(normal) * uBurst * .6, 1.); vView = mv.xyz; gl_Position = projectionMatrix * mv; }`;
const wireFrag = /* glsl */ `
${COMMON}
${HOLO}
uniform vec3 uTint; uniform float uSeed;
varying vec3 vB; varying vec3 vView;
void main(){
  vec3 fw = fwidth(vB);
  vec3 e = smoothstep(fw * 2.2 + .012, fw * .6, vB);
  float w = max(e.x, max(e.y, e.z));
  vec3 col = uTint * (w * 1.15 + .03) + vec3(1.) * pow(w, 6.) * .12;
  col *= holo(vView, uSeed) * veil(vView);
  gl_FragColor = vec4(col, 1.);
}`;
const plateFrag = /* glsl */ `
${COMMON}
${HOLO}
uniform vec3 uTint; uniform float uSeed; uniform float uTeeth;
varying vec2 vUv; varying vec3 vView;
void main(){
  float a = atan(vUv.y - .5, vUv.x - .5) / 6.2831853;
  float t = mix(1., step(.55, fract(a * 72. + uTime * .4)), uTeeth);
  gl_FragColor = vec4(uTint * t * 1.6 * holo(vView, uSeed) * veil(vView), 1.);
}`;
function wireGeo(g) {
  g = g.index ? g.toNonIndexed() : g.clone();
  const n = g.attributes.position.count;
  const b = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) b[i * 3 + (i % 3)] = 1;
  g.setAttribute('aB', new THREE.BufferAttribute(b, 3));
  return g;
}

// ---- searchlight / flare ---------------------------------------------------------------------
const beamFrag = /* glsl */ `
${COMMON}
uniform vec3 uTint;
varying vec2 vUv; varying vec3 vView; varying vec3 vN;
void main(){
  vec3 V = normalize(vView);
  float f = pow(abs(dot(normalize(vN), V)), 1.5);
  float a = f * pow(clamp(1. - vUv.y, 0., 1.), 1.6) * (.7 + .3 * vnoise(vec2(vUv.y * 9. - uTime * .4, vUv.x * 12.)));
  float d = length(vView);
  gl_FragColor = vec4(uTint * a * .22 * exp(-d * uFogDensity * .5) * through(d), 1.);
}`;
const beamVert = /* glsl */ `
varying vec2 vUv; varying vec3 vView; varying vec3 vN;
void main(){ vUv = uv; vN = normalMatrix * normal; vec4 mv = modelViewMatrix * vec4(position, 1.); vView = mv.xyz; gl_Position = projectionMatrix * mv; }`;
const hazeFrag = /* glsl */ `
${COMMON}
uniform vec3 uTint; uniform float uSeed;
varying vec2 vUv; varying vec3 vView;
void main(){
  vec2 p = (vUv - .5) * 2.;
  float a = max(exp(-dot(p, p) * 3.2) - .04, 0.);
  float d = length(vView);
  float tau = d * uFogDensity;
  float fl = .8 + .2 * vnoise(vec2(uTime * 3., uSeed));
  gl_FragColor = vec4(uTint * a * (1. - exp(-tau * 2.2)) * exp(-tau * .7) * .16 * fl * (.6 + .4 * uRain) * smoothstep(20., 90., d), 1.);
}`;
const bbVert = /* glsl */ `
uniform vec2 uSize;
varying vec2 vUv; varying vec3 vView;
void main(){
  vUv = uv;
  vec4 mv = modelViewMatrix * vec4(0., 0., 0., 1.);
  mv.x += position.x * uSize.x;
  vec3 upV = normalize(mat3(viewMatrix) * vec3(0., 1., 0.));
  mv.xyz += upV * (position.y + .5) * uSize.y;
  vView = mv.xyz;
  gl_Position = projectionMatrix * mv;
}`;

export class Landmarks {
  constructor(scene, track, paletteAt, seed) {
    this.scene = scene;
    this.track = track;
    this.paletteAt = paletteAt;
    this.rnd = mulberry(seed ^ 0xabcdef);
    this.live = [];
    this.F = newFrame();
    this.koiGeo = koiGeometry();
    this.plane = new THREE.PlaneGeometry(1, 1);
    this.vbox = new THREE.BoxGeometry(2, 2, 2);
    { // a stack of planes for marks with depth
      const L = 9, pos = [], uv = [];
      for (let k = L - 1; k >= 0; k--) { const z = -k / (L - 1); pos.push(-0.5, -0.5, z, 0.5, -0.5, z, 0.5, 0.5, z, -0.5, -0.5, z, 0.5, 0.5, z, -0.5, 0.5, z); uv.push(0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1); }
      this.slab = new THREE.BufferGeometry();
      this.slab.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      this.slab.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    }
    this.shared = new Set([this.koiGeo, this.plane, this.vbox, this.slab, ...Array.from({ length: CREATURES }, (_, k) => creatureGeometry(k))]);
    this.pillarMat = new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      uniforms: { ...G },
      vertexShader: `varying vec3 vView; varying vec3 vP; void main(){ vP = position; vec4 mv = modelViewMatrix * vec4(position,1.); vView = mv.xyz; gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `${COMMON} varying vec3 vView; varying vec3 vP; void main(){ vec3 c = vec3(.01,.011,.013); c += vec3(1.,.12,.05) * step(.48, vP.y) * 2.; gl_FragColor = vec4(applyFog(c, vView, 1.), 1.); }`,
    });
  }

  // the buildings' own material, for set pieces made of the same parts
  useBuildings(mat) { this.bMat = mat; this.keep = new Set([this.pillarMat, fireMat, mat]); }
  mat(vs, fs, uniforms) {
    return new THREE.ShaderMaterial({ uniforms: { ...G, ...uniforms }, vertexShader: vs, fragmentShader: fs, ...ADD });
  }

  // one of every shader a set piece can bring, to be compiled before setting off and kept
  warm() {
    const pairs = [[koiVert, koiFrag], [ringVert, ringFrag], [ringVert, eyeFrag], [ringVert, plateFrag], [wireVert, wireFrag], [creatureVert, creatureFrag(COMMON, HOLO)], [logoVert, logoFrag], [volVert, volFrag], [beamVert, beamFrag], [bbVert, hazeFrag]];
    const mats = pairs.map(([v, f]) => this.mat(v, f, {}));
    const front = this.mat(volVert, volFrag, {}); front.side = THREE.FrontSide;
    const back = this.mat(volVert, volFrag, {}); back.side = THREE.BackSide;
    const depth = new THREE.ShaderMaterial({ uniforms: { ...G }, vertexShader: creatureVert, fragmentShader: creatureDepthFrag, side: THREE.DoubleSide, transparent: true, colorWrite: false });
    return [...mats, front, back, depth, this.pillarMat, fireMat].map((m) => new THREE.Mesh(this.plane, m));
  }
  spawn(lm) {
    const { F, rnd } = this;
    this.track.frame(lm.s, F);
    const P = this.paletteAt(lm.s);
    const tint = P.neon[Math.floor(lm.seed * 4) % 4].clone();
    const tint2 = P.neon[(Math.floor(lm.seed * 4) + 1) % 4].clone();
    const g = new THREE.Group();
    g.position.copy(F.pos);
    const basis = new THREE.Matrix4().makeBasis(F.right, F.up, F.fwd.clone().negate());
    let update = null;
    const seed = lm.seed * 100;

    if (lm.type === 0) {
      // one or two koi, turning slow circles over the road
      const n = lm.seed < 0.45 ? 2 : 1;
      const fish = [];
      for (let i = 0; i < n; i++) {
        const L = 90 + rnd() * 70;
        const m = new THREE.Mesh(this.koiGeo, this.mat(koiVert, koiFrag, { uTint: { value: tint }, uSeed: { value: seed + i * 7 } }));
        m.scale.setScalar(L);
        m.frustumCulled = false;
        g.add(m);
        fish.push({ m, R: 46 + rnd() * 30, y: 34 + rnd() * 30 + i * 24, w: (0.1 + rnd() * 0.07) * (i ? -1 : 1), ph: rnd() * 6.28 });
      }
      update = (t) => {
        for (const f of fish) {
          const a = t * f.w + f.ph;
          f.m.position.set(Math.cos(a) * f.R, f.y + Math.sin(t * 0.3 + f.ph) * 6, Math.sin(a) * f.R);
          f.m.rotation.set(0, -a - (Math.sign(f.w) * Math.PI) / 2, Math.sin(t * 0.5 + f.ph) * 0.12);
        }
      };
    } else if (lm.type === 1) {
      // rings of scrolling text to fly through
      const n = 2 + Math.floor(rnd() * 3);
      const rings = [];
      for (let i = 0; i < n; i++) {
        this.track.frame(lm.s + i * 34, F);
        const r0 = 15.5 + i * 0 + rnd() * 3, r1 = r0 + 4.4 + rnd() * 2;
        const geo = new THREE.RingGeometry(r0, r1, 96, 1);
        // polar uv: u around, v across
        const uv = geo.attributes.uv, p = geo.attributes.position;
        for (let k = 0; k < uv.count; k++) {
          const x = p.getX(k), y = p.getY(k);
          uv.setXY(k, Math.atan2(y, x) / (Math.PI * 2) + 0.5, (Math.hypot(x, y) - r0) / (r1 - r0));
        }
        const m = new THREE.Mesh(geo, this.mat(ringVert, ringFrag, {
          uAtlas: { value: signAtlas() }, uRect: { value: new THREE.Vector4(...tileRect(false, Math.floor(rnd() * H_TILES))) },
          uTint: { value: i % 2 ? tint2 : tint }, uTint2: { value: i % 2 ? tint : tint2 }, uSeed: { value: seed + i }, uRep: { value: 5 }, uSpin: { value: (i % 2 ? -1 : 1) * (0.05 + rnd() * 0.08) },
        }));
        m.position.copy(F.pos).sub(g.position).addScaledVector(F.up, 4.5);
        m.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(F.right, F.up, F.fwd.clone().negate()));
        m.frustumCulled = false;
        g.add(m);
        rings.push(m);
      }
    } else if (lm.type === 2) {
      // the eye
      const w = 150 + rnd() * 70;
      const u = { uTint: { value: tint }, uSeed: { value: seed }, uLook: { value: new THREE.Vector2() } };
      const m = new THREE.Mesh(this.plane, this.mat(ringVert, eyeFrag, u));
      m.scale.set(w, w / 2.2, 1);
      const up = 58 + rnd() * 30;
      m.position.copy(F.up).multiplyScalar(up).addScaledVector(F.right, lm.side * rnd() * 40);
      m.quaternion.setFromRotationMatrix(basis);
      m.rotateX(0.32);
      m.frustumCulled = false;
      g.add(m);
      const wp = new THREE.Vector3(), d = new THREE.Vector3();
      update = (t, cam) => {
        m.getWorldPosition(wp);
        d.copy(cam.position).sub(wp);
        const dist = d.length();
        d.applyQuaternion(m.getWorldQuaternion(new THREE.Quaternion()).invert()).normalize();
        u.uLook.value.set(THREE.MathUtils.clamp(d.x * 1.6, -1, 1), THREE.MathUtils.clamp(d.y * 1.6, -1, 1));
      };
    } else if (lm.type === 7 + CREATURES) {
      // a showroom: next year's car as a wire drawing, coming apart and going back together on a turntable
      const u = { uTint: { value: tint }, uSeed: { value: seed }, uBurst: { value: 0 } };
      const m = new THREE.Group(), k = 7.5 + rnd() * 2;
      const car = new THREE.Mesh(wireGeo(bodyGeometry(Math.floor(rnd() * MODELS.length))), this.mat(wireVert, wireFrag, u));
      m.add(car);
      for (const [r0, r1] of [[6.2, 6.35], [6.9, 6.95], [7.4, 7.9]]) {
        const ring = new THREE.Mesh(new THREE.RingGeometry(r0, r1, 72, 1).rotateX(-Math.PI / 2).translate(0, -1.2, 0), this.mat(ringVert, plateFrag, { uTint: { value: tint2 }, uSeed: { value: seed }, uTeeth: { value: r0 > 7 ? 1 : 0 } }));
        ring.frustumCulled = false; m.add(ring);
      }
      car.frustumCulled = false;
      m.scale.setScalar(k);
      m.position.copy(F.up).multiplyScalar(48 + rnd() * 14).addScaledVector(F.right, lm.side * rnd() * 14);
      g.add(m);
      update = (t) => { car.rotation.y = t * 0.32 + seed; m.rotation.x = 0.2; u.uBurst.value = Math.pow(0.5 + 0.5 * Math.sin(t * 0.6 + seed), 4) * 0.55; };
    } else if (lm.type >= 7) {
      // the menagerie: a bath duck, a sea turtle, a tyrannosaur, jellyfish, a whale, a dragon, a lotus
      const kind = lm.type - 7;
      const L = [78 + rnd() * 24, 64 + rnd() * 12, 106 + rnd() * 10, 62 + rnd() * 16, 125 + rnd() * 20, 235 + rnd() * 40, 58 + rnd() * 14][kind];
      const u = { uTint: { value: tint }, uSeed: { value: seed }, uKind: { value: kind } };
      const geo = creatureGeometry(kind);
      const m = new THREE.Group();
      const solid = new THREE.Mesh(geo, new THREE.ShaderMaterial({ uniforms: { ...G, ...u }, vertexShader: creatureVert, fragmentShader: creatureDepthFrag, side: THREE.DoubleSide, transparent: true, colorWrite: false }));
      const skin = new THREE.Mesh(geo, this.mat(creatureVert, creatureFrag(COMMON, HOLO), u));
      solid.renderOrder = 3; skin.renderOrder = 4;
      solid.frustumCulled = skin.frustumCulled = false;
      if (SHEER[kind]) m.add(skin); else m.add(solid, skin);
      if (kind === 3) for (const [x, y, z, k] of [[0.7, 0.35, -0.9, 0.55], [-0.75, 0.6, 0.7, 0.42]]) {   // a couple of young ones
        const c = new THREE.Mesh(geo, this.mat(creatureVert, creatureFrag(COMMON, HOLO), { uTint: { value: tint2 }, uSeed: { value: seed + x * 9 }, uKind: { value: kind } }));
        c.position.set(x, y, z); c.scale.setScalar(k); c.renderOrder = 4; c.frustumCulled = false; m.add(c);
      }
      m.scale.setScalar(L);
      g.add(m);
      const face = new THREE.Matrix4(), nose = new THREE.Vector3(), q = new THREE.Quaternion(), e = new THREE.Euler();
      const heading = (fr) => m.quaternion.setFromRotationMatrix(face.makeBasis(nose.copy(fr.fwd).negate(), fr.up, fr.right.clone().negate()));
      if (kind === 0) {
        // bobbing over the road, turning a little to show its good side
        const lat = lm.side * (10 + rnd() * 25), up = 34 + rnd() * 14, a0 = lm.side * 0.75;
        heading(F);
        const q0 = m.quaternion.clone(), at = F.up.clone().multiplyScalar(up).addScaledVector(F.right, lat);
        update = (t) => {
          m.position.copy(at); m.position.y += Math.sin(t * 1.1 + seed) * 3;
          m.quaternion.copy(q0).multiply(q.setFromEuler(e.set(Math.sin(t * 0.8 + seed) * 0.09, a0 + Math.sin(t * 0.23 + seed) * 0.5, Math.sin(t * 1.1 + seed + 1) * 0.07)));
        };
      } else if (kind === 3 || kind === 6) {
        const up = kind === 3 ? 88 + rnd() * 16 : 40 + rnd() * 12, lat = lm.side * rnd() * (kind === 3 ? 10 : 16);
        const at = F.up.clone().multiplyScalar(up).addScaledVector(F.right, lat);
        update = (t) => {
          m.position.copy(at); m.position.y += Math.sin(t * (kind === 3 ? 0.85 : 0.4) + seed) * 5;
          m.rotation.set(kind === 3 ? Math.sin(t * 0.3 + seed) * 0.12 : 0.28, t * 0.12 + seed, 0);
        };
      } else if (kind === 4 || kind === 5) {
        // down the street overhead: the whale takes its time, the dragon does not
        const fr = newFrame(), up = kind === 4 ? 46 + rnd() * 12 : 58 + rnd() * 14, v = kind === 4 ? 9 : 30;
        let s = lm.s;
        update = (t, cam, dt = 0) => {
          s = Math.max(s - v * dt, 8);
          this.track.frame(s, fr);
          const a = t * 0.3 + seed;
          m.position.copy(fr.pos).sub(g.position).addScaledVector(fr.right, Math.sin(a) * 7); m.position.y += up + Math.sin(t * 0.45 + seed) * 5;
          fr.fwd.y = 0; fr.fwd.normalize(); fr.up.set(0, 1, 0); fr.right.crossVectors(fr.fwd, fr.up);
          heading(fr);
          m.quaternion.multiply(q.setFromEuler(e.set(Math.cos(a) * (kind === 4 ? 0.3 : 0.12), -Math.cos(a) * 0.12, kind === 4 ? -0.1 : -0.06)));
        };
      } else if (kind === 1) {
        // swimming down the street toward you, nose low so the shell shows, weaving and banking as it goes
        const fr = newFrame(), up = 32 + rnd() * 10;
        let s = lm.s;
        update = (t, cam, dt = 0) => {
          s = Math.max(s - 11 * dt, 8);
          this.track.frame(s, fr);
          const a = t * 0.42 + seed;
          m.position.copy(fr.pos).sub(g.position).addScaledVector(fr.right, Math.sin(a) * 13); m.position.y += up + Math.sin(t * 0.6 + seed) * 4;
          heading(fr);
          m.quaternion.multiply(q.setFromEuler(e.set(Math.cos(a + 0.5) * 0.45, -Math.cos(a) * 0.3, -0.34 + Math.sin(t * 0.6 + seed) * 0.08)));
        };
      } else {
        // it walks up the road to meet you, one foot either side
        const fr = newFrame();
        let s = lm.s;
        update = (t, cam, dt = 0) => {
          s = Math.max(s - 9 * dt, 8);
          this.track.frame(s, fr);
          fr.right.set(-fr.fwd.z, 0, fr.fwd.x).normalize(); fr.up.set(0, 1, 0); fr.fwd.crossVectors(fr.up, fr.right);
          heading(fr);
          m.position.copy(fr.pos).sub(g.position); m.position.y -= 2;
        };
      }
      update(0, null, 0);
    } else if (lm.type === 6) {
      // a company's mark hung over the road, turning or staring you down
      const w = 110 + rnd() * 70;
      const u = { uLogo: (seed * 613) % 1 < 0.5 ? adTextures().uMarks : adTextures().uLogo, uTile: { value: Math.floor(rnd() * LOGO_TILES) }, uTint: { value: tint }, uTint2: { value: tint2 }, uSeed: { value: seed } };
      const m = new THREE.Mesh(this.slab, this.mat(logoVert, logoFrag, u));
      m.scale.set(w, w, 9 + rnd() * 9);
      m.position.copy(F.up).multiplyScalar(w * 0.5 + 22 + rnd() * 30).addScaledVector(F.right, lm.side * rnd() * 50);
      m.quaternion.setFromRotationMatrix(basis);
      m.frustumCulled = false;
      g.add(m);
      if (rnd() < 0.5) { const q0 = m.quaternion.clone(), ax = new THREE.Vector3(0, 1, 0), q = new THREE.Quaternion(), sp = 0.18 + rnd() * 0.2; update = (t) => { m.quaternion.copy(q0).multiply(q.setFromAxisAngle(ax, t * sp)); }; }
    } else if (lm.type === 3) {
      // a solid of light, turning slowly; one kind is a band the road runs through
      const through = rnd() < 0.4;
      const shape = through ? 1 : [0, 2, 3][Math.floor(rnd() * 3)];
      const R = through ? 30 + rnd() * 8 : 30 + rnd() * 16;
      const m = new THREE.Mesh(this.vbox, this.mat(volVert, volFrag, { uTint: { value: tint }, uTint2: { value: tint2 }, uSeed: { value: seed }, uShape: { value: shape } }));
      // seen from outside it is drawn on its near faces, so anything standing in front hides it;
      // only from inside does it fall back to its far faces
      m.material.side = THREE.FrontSide;
      const mi = new THREE.Mesh(this.vbox, m.material.clone());
      mi.material.uniforms = m.material.uniforms;
      mi.material.side = THREE.BackSide;
      mi.material.depthTest = false;
      mi.renderOrder = 5;
      mi.frustumCulled = false;
      m.add(mi);
      m.renderOrder = 5;
      m.scale.setScalar(R);
      m.position.copy(F.up).multiplyScalar(through ? 6 : R + 14 + rnd() * 24);
      if (!through) m.position.addScaledVector(F.right, lm.side * rnd() * 30);
      m.frustumCulled = false;
      g.add(m);
      const q0 = new THREE.Quaternion().setFromRotationMatrix(basis), q = new THREE.Quaternion();
      const ax = through ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(rnd() - 0.5, 1, rnd() - 0.5).normalize();
      const sp = through ? 0.35 : 0.22;
      const lp = new THREE.Vector3();
      update = (t, cam) => {
        m.quaternion.copy(q0).multiply(q.setFromAxisAngle(ax, t * sp));
        m.updateMatrixWorld(true);
        lp.copy(cam.position); m.worldToLocal(lp);
        const inside = Math.max(Math.abs(lp.x), Math.abs(lp.y), Math.abs(lp.z)) < 1.02;
        mi.visible = inside; m.material.colorWrite = !inside;
      };
    } else if (lm.type === 4) {
      // searchlights raking the cloud base
      const n = 1 + Math.floor(rnd() * 2);
      const beams = [];
      const geo = new THREE.CylinderGeometry(95, 5, 900, 24, 1, true).translate(0, 450, 0);
      for (let i = 0; i < n; i++) {
        const col = rnd() < 0.7 ? new THREE.Color(0.75, 0.85, 1) : tint;
        const m = new THREE.Mesh(geo, this.mat(beamVert, beamFrag, { uTint: { value: col } }));
        m.position.copy(F.right).multiplyScalar((rnd() < 0.5 ? -1 : 1) * (70 + rnd() * 220)).add(new THREE.Vector3(0, -F.pos.y + 30 + rnd() * 60, (rnd() - 0.5) * 200));
        m.frustumCulled = false;
        g.add(m);
        beams.push({ m, a: rnd() * 6.28, w: 0.15 + rnd() * 0.25, tilt: 0.25 + rnd() * 0.4 });
      }
      update = (t) => { for (const b of beams) { const a = b.a + t * b.w; b.m.rotation.set(Math.sin(a) * b.tilt, 0, Math.cos(a * 0.8) * b.tilt); } };
    } else {
      // flare stacks: a refinery burning off into the rain, two or three together, piped to each other
      const n = 2 + Math.floor(rnd() * 2), M = new Mass(rnd, 0, 0), fires = [], tops = [];
      const lat = lm.side * (95 + rnd() * 110), y0 = -F.pos.y;
      for (let i = 0; i < n; i++) {
        const r = 6.5 + rnd() * 2.5, x = F.right.x * lat + (rnd() - 0.5) * 20 + lm.side * i * 14, z = F.right.z * lat + (i - (n - 1) / 2) * 62, top = 150 + rnd() * 130;
        fires.push({ ...flareStack(M, x, y0, z, r, top - y0), size: 105 + rnd() * 45, seed: rnd() });
        if (i) for (const [y, t] of [[30, 3], [34, 1.8], [92, 1.4]]) M.beam([tops[i - 1].x, y, tops[i - 1].z], [x, y + 3, z], t);
        tops.push({ x, z });
      }
      for (const p of M.parts) p.seed ??= seed;
      for (const im of instanceParts(M.parts, this.bMat)) g.add(im);
      g.add(buildFires(fires));
    }
    let light = null;
    if (lm.type <= 3 || lm.type >= 6) {
      // what it throws: colour onto the road and the cars under it, and a ball of lit smog around it
      const up = lm.type === 1 ? 8 : 55;
      light = { x: g.position.x + F.up.x * up, y: g.position.y + up, z: g.position.z + F.up.z * up, r: tint.r, g: tint.g, b: tint.b, pw: lm.type === 1 ? 1.2 : 2.6 };
      const hz = new THREE.Mesh(this.plane, this.mat(bbVert, hazeFrag, { uTint: { value: tint }, uSize: { value: new THREE.Vector2(lm.type === 1 ? 190 : 520, lm.type === 1 ? 190 : 520) }, uSeed: { value: seed } }));
      hz.position.set(0, lm.type === 1 ? -95 : -260, 0).addScaledVector(F.up, up);
      hz.frustumCulled = false;
      g.add(hz);
    }
    this.scene.add(g);
    this.live.push({ s: lm.s, g, update, light });
  }

  update(S, time, dt, camera) {
    for (const lm of this.track.landmarks) {
      if (!lm.done && lm.s < S + 1750) {
        lm.done = true;
        if (!lm.tun && !this.track.inTunnel(lm.s - 120, lm.s + 160)) this.spawn(lm);
      }
    }
    for (const l of this.live) {
      if (l.update) l.update(time, camera, dt);
      if (l.s < S - 760) {
        l.g.traverse((o) => { if (o.isInstancedMesh) o.dispose(); if (o.material && !this.keep.has(o.material)) o.material.dispose(); if (o.geometry && !this.shared.has(o.geometry)) o.geometry.dispose(); });
        this.scene.remove(l.g);
        l.dead = true;
      }
    }
    this.live = this.live.filter((l) => !l.dead);
  }
}
