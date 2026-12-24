import * as THREE from 'three';
import { cloudBanks } from './far.js';
import { CANAL } from './track.js';
import { G, COMMON } from './glsl.js';
import { hashI, noise2, mulberry, clamp, pick } from './util.js';
import { shapeGeometry, buildMass, dressWalls, chooseKind, STYLE } from './massing.js';
import { campaign } from './house.js';
import { working, buildPlumes } from './vapour.js';
import { FLYERS, flyerGeometry } from './bodies.js';
import { buildSigns, buildAds, buildHalos, tileRect, V_TILES, H_TILES, FIG_TILES, LOGO_TILES } from './signs.js';

export const CELL = 60;
export const ROWS = 3; // cells per chunk along z
export const SPAN = 15; // cells either side of the track
export const CITY_CHUNK = CELL * ROWS;

const bVert = /* glsl */ `
attribute vec4 aFace; attribute vec3 aSize; attribute vec4 aSeed; attribute vec3 aTint; attribute float aTaper; attribute vec4 aWash;
varying vec3 vL; varying vec3 vN; varying vec3 vView; varying vec4 vF; varying vec4 vSeed; varying vec3 vTint; varying vec4 vWash;
void main(){
  vSeed = aSeed; vTint = aTint; vWash = aWash;
  mat3 M = mat3(instanceMatrix);
  vN = normalize(M * (normal / (aSize * aSize)));
  vec3 p = position;
  float tk = mix(1., aTaper, p.y);
  p.xz *= tk; // battered walls: masses that lean in as they rise
  vL = p * aSize;
  float fw = length(aFace.yz * aSize.xz);
  vF = vec4(aFace.x * fw * tk, fw, aFace.w, aSize.y); // along the wall, its width, which wall, its height
  vec4 mv = modelViewMatrix * instanceMatrix * vec4(p, 1.);
  vView = mv.xyz;
  gl_Position = projectionMatrix * mv;
}`;

// Poured concrete, not glass: deep-set openings, blank bays, stains, sodium light from below.
const bFrag = /* glsl */ `
${COMMON}
uniform float uAloft;   // 1 for what floats above the clouds: no street below it, and a dawn to one side
varying vec3 vL; varying vec3 vN; varying vec3 vView; varying vec4 vF; varying vec4 vSeed; varying vec3 vTint; varying vec4 vWash;
void main(){
  float seed = vSeed.x, style = vSeed.y, litF = vSeed.z;
  if (style > 4.5 && style < 5.5) {
    // a lamp; a big one is a glazed room with the light standing at its foot
    float room = step(4., vF.w), h = vL.y / vF.w;
    float glaze = (1.25 - .95 * h) * (.35 + .65 * step(.06, abs(fract(vL.y / 2.7) - .5))) * (.75 + .25 * vnoise(vec2(vF.x * .7, uTime * .4)));
    gl_FragColor = vec4(applyFog(vTint * 2.4 * mix(1., glaze, room), vView, .75), 1.);
    return;
  }
  vec3 V = worldDir(vView);
  vec3 N = normalize(vN);
  float wy = vL.y + vSeed.w;
  float dist = length(vView);
  vec3 alb = mix(vec3(.060, .056, .052), vec3(.105, .094, .080), hash11(seed * 3.7));
  // light: the dead sky, and the city's own glow climbing the walls from the streets
  vec3 light = skyBase(N) * 2.6 + uFogGlow * (2.6 * exp(-max(wy, 0.) / 140.) + .7) + vec3(.03, .034, .042);
  if (uAloft > .5) {
    vec3 L = normalize(vec3(.25, .2, -1.));
    float sun = dot(N, L);
    light = clearSky(N) * 3.2 + vec3(.17, .195, .26) * (1. + .4 * N.y);           // open sky all round
    light += vec3(.95, .47, .24) * (max(sun, 0.) * 1.3 + .3 * (sun * .5 + .5));    // the dawn, raking in from ahead
    light += vec3(.46, .37, .38) * (.6 - .4 * N.y) * (1. + .4 * sun);                // and what the cloud tops send back up
  }
  light += lampLight(vView, N) + spill(vView, N) * 1.2;
  light += uFlash * vec3(.5, .6, .9) * (.2 + .8 * max(dot(N, uFlashDir), 0.));
  vec3 col; vec3 em = vec3(0.);
  if (abs(N.y) > .5) {
    float tar = vnoise(vL.xz * .18 + seed * 9.);
    col = alb * .55 * (.7 + .5 * tar) * mix(skyBase(vec3(0., 1., 0.)) * 2.2 + vec3(.012), light * 1.6, uAloft);
  } else {
    float fw = vF.y, face = vF.z * 1.7;
    vec2 fuv = vec2(vF.x, wy);
    float plain = step(3.5, style); // steel, slabs and pods carry no window grid
    vec2 ws = style < 1. ? vec2(3.4, 3.8) : style < 2. ? vec2(6.8, 3.8) : style < 3. ? vec2(2.6, 7.6) : vec2(4.6, 4.6);
    vec2 g = fuv / ws + vec2(fw * .5 / ws.x, 0.);
    vec2 cell = floor(g), f = fract(g);
    // openings are small and set deep
    vec2 pane = style < 1. ? vec2(.27, .3) : style < 2. ? vec2(.04, .36) : style < 3. ? vec2(.36, .09) : vec2(.13, .13);
    vec2 hw = .5 - pane, q = (f - .5) / hw;
    float open = step(abs(q.x), 1.) * step(abs(q.y), 1.);
    // the glass sits half a metre back: follow the sight line in, and see the jamb where it misses
    float deep = .6 * (1. - smoothstep(90., 240., dist));
    vec3 T = normalize(vec3(N.z, 0., -N.x) + 1e-5);
    vec2 q2 = q + vec2(dot(V, T), V.y) / max(-dot(V, N), .14) * deep / (hw * ws);
    float jamb = open * (1. - step(abs(q2.x), 1.) * step(abs(q2.y), 1.));
    // whole bands and end bays left blank: mass before window
    float band = floor(cell.y / (5. + floor(hash11(seed * 5.) * 7.)));
    float blank = step(hash21(vec2(band, seed * 71. + face)), .16);
    float bays = fw / ws.x;
    blank = max(blank, step(bays * .5 - 1.2 - 2. * hash11(seed * 19.), abs(cell.x + .5 - bays * .5)));
    blank = max(blank, step(wy, 9.));
    blank = max(blank, plain);
    open *= 1. - blank;

    float h = hash21(cell + vec2(seed * 91.7 + face, seed * 37.));
    float fl = hash21(vec2(cell.y, seed * 53. + face));
    float lf = litF * (style < 2. ? (.2 + 1.7 * fl * fl) : 1.);
    float lit = step(1. - lf, h);
    float hh = hash21(cell * 1.37 + seed * 11.);
    vec3 wc = hh < .8 ? mix(vec3(1., .56, .2), vec3(1., .78, .46), hh * 1.25) : hh < .95 ? vec3(.62, .9, .7) : vec3(.6, .8, 1.);
    float inten = .25 + 2.2 * pow(hash21(cell + 7.7 + seed), 3.);
    // the reveal: the lintel shades the top of the opening, light pools at the sill
    float reveal = smoothstep(1., .2, q2.y) * (.6 + .4 * smoothstep(1., .5, abs(q2.x)));
    // glazing bars, and a blind pulled part of the way down
    float bars = 1. - .8 * (1. - smoothstep(20., 160., dist)) * max(smoothstep(.07, .03, abs(fract(q2.x * (style < 1. ? 1. : style < 2. ? 2. : .5) + .5) - .5)), style > 2.5 ? smoothstep(.07, .03, abs(q2.y - .2)) : 0.);
    float blind = mix(1., .4 + .12 * step(.5, fract(q2.y * 9.)), step(1. - 1.5 * hash21(cell + 3.3 + seed), q2.y));
    vec3 detail = wc * lit * open * inten * mix(reveal * bars * blind, .22, jamb);
    vec3 avg = wc * lf * .3 * (1. - 2. * pane.x) * (1. - 2. * pane.y) * (1. - blank);
    float aa = smoothstep(.25, .9, max(fwidth(g.x), fwidth(g.y)));
    em += mix(detail, avg, aa);

    // the concrete itself: shutter-board lines, pour joints, decades of rain
    float boards = .92 + .08 * step(.5, fract(fuv.y / .6 + hash11(floor(fuv.x / 2.4) + seed)));
    float joint = 1. - .35 * smoothstep(.03, .0, abs(fract(fuv.y / ws.y) - .5) - .47) - .25 * smoothstep(.02, .0, abs(fract(fuv.x / (ws.x * 2.)) - .5) - .485);
    float stain = fbm(vec2(fuv.x * .3 + seed * 40., fuv.y * .025));
    float drip = smoothstep(.45, .75, fbm(vec2(fuv.x * 1.1 + seed * 7., fuv.y * .05)));
    float near = 1. - smoothstep(60., 380., dist);
    vec3 c = alb * mix(1., boards * joint, near) * (.55 + .7 * stain) * (1. - .4 * drip);
    // heavy ledges and buttress fins, lit on their undersides by the street
    float storeys = 6. + floor(hash11(seed * 13.) * 7.);
    float lz = fract(wy / (ws.y * storeys));
    float ledge = smoothstep(.05, .035, lz) * (1. - plain);
    float under = smoothstep(.05, .0, lz - .05) * step(.05, lz) * (1. - plain);
    float finP = ws.x * (2. + floor(hash11(seed * 17.) * 3.));
    float fx = abs(fract(fuv.x / finP + .5) - .5) * finP;
    float fin = smoothstep(.9, .6, fx) * step(.4, hash11(seed * 23.)) * (1. - plain);
    float finSh = smoothstep(2.6, .9, fx) * (1. - fin) * step(.4, hash11(seed * 23.)) * (1. - plain);
    float dn = smoothstep(150., 600., dist);
    c *= 1. + (.35 * max(ledge, fin) - .45 * max(under, finSh * .7)) * (1. - dn);
    float solid = max(ledge, fin) * (1. - dn);
    em *= 1. - solid;
    open *= 1. - solid;
    col = c * light;
    col = mix(col, vec3(.0025, .003, .004), open * (1. - aa) * (1. - .8 * jamb)); // unlit rooms are holes
    if (style > 5.5) {
      // a capsule: pale shell, rounded edges, one round window
      vec2 pq = vec2(vF.x / fw, vL.y / vF.w - .5);
      float rr = length(pq), hp = hash11(seed * 57. + vF.z);
      col *= 1.5 * smoothstep(.5, .44, max(abs(pq.x), abs(pq.y)));
      float port = smoothstep(.31, .29, rr);
      col = mix(col * (1. + .5 * smoothstep(.37, .33, rr)), vec3(.003), port);
      em += mix(vec3(1., .66, .32), vec3(.6, .85, 1.), step(.8, hp)) * port * step(1. - litF, hp) * (.4 + .7 * fract(hp * 7.)) * smoothstep(-.4, .25, .2 - pq.y);
    }
    // sodium floods washing up from each setback
    float fy = vL.y;
    float flood = (1. - .7 * plain) * step(.3, hash11(seed * 31. + vSeed.w)) * exp(-fy / (14. + 30. * hash11(seed * 37.))) * (.55 + .45 * sin(fuv.x * .22 + seed * 20.));
    col += c * vec3(1., .5, .17) * flood * 3.2 * (1. - open) * (1. - .88 * uAloft);
    // its own board or sign, washing the wall around it
    if (vWash.w > 0.) { vec3 dv = vL - vWash.xyz; col += c * vTint * exp(-dot(dv, dv) / (vWash.w * vWash.w)) * 5. * (1. - open) * (.85 + .15 * sin(uTime * 7. + seed * 60.)); }
    // a thin wet sheen
    float F = pow(1. - max(dot(-V, N), 0.), 4.);
    col += skyBase(reflect(V, N)) * F * .12;
  }
  em *= 1. - .5 * uAloft;   // lamps look weaker against a sky that is getting light
  float fk = mix(1., .78, clamp(dot(em, vec3(.5)), 0., 1.));
  gl_FragColor = vec4(applyFog(col + em, vView, fk), 1.);
}`;

const FLY_PAINT = [[0.09, 0.09, 0.1], [0.2, 0.19, 0.17], [0.22, 0.05, 0.03], [0.05, 0.11, 0.16], [0.24, 0.15, 0.03], [0.06, 0.12, 0.08]];
const pVert = /* glsl */ `
uniform float uTime; uniform float uPx;
attribute vec4 aMove; // vx, wrap length, size, blink
attribute vec3 aCol;
varying vec3 vCol; varying vec3 vView;
void main(){
  vec3 p = position;
  if (aMove.y > 0.) p.x = mod(p.x + aMove.x * uTime + aMove.y * .5, aMove.y) - aMove.y * .5;
  float b = aMove.w > 0. ? smoothstep(.55, .75, sin(uTime * (1.2 + aMove.w) + aMove.w * 40.)) : 1.;
  vCol = aCol * b;
  vec4 mv = modelViewMatrix * vec4(p, 1.);
  vView = mv.xyz;
  gl_Position = projectionMatrix * mv;
  gl_PointSize = clamp(aMove.z * uPx / max(-mv.z, 1.), 1.5, 9.);
}`;
const pFrag = /* glsl */ `
${COMMON}
varying vec3 vCol; varying vec3 vView;
void main(){
  vec2 d = gl_PointCoord - .5;
  float a = smoothstep(.5, .0, length(d));
  vec3 c = vCol * a * a * 3.;
  float dist = length(vView);
  vec3 wd = worldDir(vView);
  float f = fogAmt(dist, cameraPosition.y + wd.y * dist) * .7;
  gl_FragColor = vec4(c * (1. - f) * through(dist) * (1. - unborn(vView)), 1.);
}`;

// the crossing traffic, close enough to have a shape
const fVert = /* glsl */ `
uniform float uTime;
attribute float aMat; attribute vec4 aFly; attribute vec4 aPaint; // x y z v, colour, wrap
varying float vMat; varying vec3 vN; varying vec3 vView; varying vec3 vP; varying vec3 vPaint;
void main(){
  float dir = sign(aFly.w), L = aPaint.w;
  vMat = aMat; vP = position; vPaint = aPaint.rgb;
  vec3 p = vec3(-position.z * dir, position.y, position.x * dir); // nose down the lane
  vN = vec3(-normal.z * dir, normal.y, normal.x * dir);
  p += aFly.xyz;
  p.x += mod(aFly.x + aFly.w * uTime + L * .5, L) - L * .5 - aFly.x;
  vec4 mv = modelViewMatrix * vec4(p, 1.);
  vView = mv.xyz;
  gl_Position = projectionMatrix * mv;
}`;
const fFrag = /* glsl */ `
${COMMON}
varying float vMat; varying vec3 vN; varying vec3 vView; varying vec3 vP; varying vec3 vPaint;
void main(){
  vec3 N = normalize(vN), V = worldDir(vView);
  if (dot(N, V) > 0.) N = -N;
  vec3 em = vec3(0.), base = vPaint * (vMat > .5 ? 1. : .35) * (.7 + .5 * vnoise(vP.zy * 1.7 + vPaint.xy * 90.));
  if (vMat > 7.5) em = vec3(1., .75, .42) * step(.18, fract(vP.z * .8)) * 1.3;
  else if (vMat > 6.5) em = vec3(1., .95, .85) * 4.;
  else if (vMat > 5.5) em = vec3(1., .08, .05) * 3.;
  else if (vMat > 3.5) base = vec3(.012);
  else if (vMat > 2.5) em = vec3(.3, .75, 1.) * 1.6;
  else if (vMat > 1.5) base = vec3(.006);
  vec3 col = base * (skyBase(N) * 2.4 + uFogGlow * 1.2 + vec3(.03) + spill(vView, N) + lampLight(vView, N) + uFlash * vec3(.3, .36, .5));
  col += skyBase(reflect(V, N)) * (.05 + .5 * pow(1. - max(dot(-V, N), 0.), 4.));
  gl_FragColor = vec4(applyFog(col + em, vView, em.r > .5 ? .7 : 1.), 1.);
}`;

// building parts (see massing.js) to instanced meshes, one per primitive shape
export function instanceParts(parts, mat) {
  const byShape = new Map(), out = [];
  for (const b of parts) { const l = byShape.get(b.g); if (l) l.push(b); else byShape.set(b.g, [b]); }
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), pos = new THREE.Vector3(), scl = new THREE.Vector3(), wp = new THREE.Vector3(), YAXIS = new THREE.Vector3(0, 1, 0);
  for (const [shape, list] of byShape) {
    const n = list.length, geo = shapeGeometry(shape).clone();
    const size = new Float32Array(n * 3), sd = new Float32Array(n * 4), tint = new Float32Array(n * 3), tap = new Float32Array(n), wsh = new Float32Array(n * 4);
    const im = new THREE.InstancedMesh(geo, mat, n);
    list.forEach((b, i) => {
      if (b.q) q.copy(b.q); else q.setFromAxisAngle(YAXIS, b.ry || 0);
      im.setMatrixAt(i, m.compose(pos.set(b.x, b.y, b.z), q, scl.set(b.w, b.h, b.d)));
      size.set([b.w, b.h, b.d], i * 3);
      sd.set([b.seed, b.style + 0.01, b.lit, b.y], i * 4);
      if (b.col) tint.set(b.col, i * 3);
      else if (b.wash) { wp.copy(b.wash.p).sub(pos).applyQuaternion(q.invert()); tint.set(b.wash.col, i * 3); wsh.set([wp.x, wp.y, wp.z, b.wash.r], i * 4); }
      tap[i] = b.taper;
    });
    geo.setAttribute('aSize', new THREE.InstancedBufferAttribute(size, 3));
    geo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(sd, 4));
    geo.setAttribute('aTint', new THREE.InstancedBufferAttribute(tint, 3));
    geo.setAttribute('aTaper', new THREE.InstancedBufferAttribute(tap, 1));
    geo.setAttribute('aWash', new THREE.InstancedBufferAttribute(wsh, 4));
    im.frustumCulled = false;
    out.push(im);
  }
  return out;
}

export class City {
  constructor(scene, track, seed, paletteAt) {
    this.scene = scene;
    this.track = track;
    this.seed = seed;
    this.paletteAt = paletteAt;
    this.chunks = new Map();
    this.passes = [];
    this.bMat = new THREE.ShaderMaterial({ uniforms: { ...G, uAloft: { value: 0 } }, vertexShader: bVert, fragmentShader: bFrag });
    this.pU = { ...G, uPx: { value: 800 } };
    this.pMat = new THREE.ShaderMaterial({
      uniforms: this.pU, vertexShader: pVert, fragmentShader: pFrag,
      blending: THREE.AdditiveBlending, depthWrite: false, transparent: true,
    });
    this.fMat = new THREE.ShaderMaterial({ uniforms: { ...G }, vertexShader: fVert, fragmentShader: fFrag, side: THREE.DoubleSide });
  }

  update(camZ, ahead = 1750, behind = 260) {
    const cNear = Math.floor((camZ + behind) / CITY_CHUNK);
    const cFar = Math.floor((camZ - ahead) / CITY_CHUNK);
    let built = 0;
    for (let c = cNear; c >= cFar; c--) {
      if (!this.chunks.has(c)) {
        if (built++ >= 1 && this.chunks.size > 4) break; // one new chunk a frame once running
        this.chunks.set(c, this.build(c));
      }
    }
    for (const [c, g] of this.chunks) {
      if (c > cNear || c < cFar - 1) {
        g.traverse((o) => { if (o.geometry) o.geometry.dispose(); o.dispose?.(); });
        this.scene.remove(g);
        this.chunks.delete(c);
      }
    }
  }

  build(c) {
    const { track, seed } = this;
    const z0 = c * CITY_CHUNK;
    track.indexAtZ(z0 - 420); // far enough to know which barges are moored along here
    const zc = z0 + CITY_CHUNK / 2;
    const tMid = track.get(track.indexAtZ(zc));
    const ixc = Math.floor(tMid.x / CELL);
    const ox = ixc * CELL, oz = z0;
    const sMid = track.indexAtZ(zc) * 2;
    const P = this.paletteAt(sMid);
    const dens = track.densityAt(sMid);
    const halos = [], lights = [], blocks = [];
    const rnd = mulberry(hashI(c, seed, 77) * 4294967296);
    const B = [], signs = [], pts = [], ads = [], joins = [], plumes = [], fly = Array.from({ length: FLYERS }, () => []);
    const WHITE = new THREE.Color(0.85, 0.92, 1), INK = new THREE.Color(0.02, 0.03, 0.05);
    const neon = () => P.neon[Math.floor(rnd() * P.neon.length) % P.neon.length];

    for (let r = 0; r < ROWS; r++) {
      const iz = c * ROWS + r;
      for (let ix = ixc - SPAN; ix <= ixc + SPAN; ix++) {
        const h0 = hashI(ix, iz, seed);
        if (h0 < 0.14) continue;
        const h1 = hashI(ix, iz, seed + 1), h2 = hashI(ix, iz, seed + 2), h3 = hashI(ix, iz, seed + 3), h4 = hashI(ix, iz, seed + 4);
        const district = noise2(ix / 8, iz / 8, seed) * 0.5 + 0.5;
        const mega = h4 < 0.03;
        let w = mega ? 54 : 24 + h1 * 28, d = mega ? 54 : 24 + h2 * 28;
        const bx = (ix + 0.5) * CELL + (h1 - 0.5) * (CELL - w - 6), bz = (iz + 0.5) * CELL + (h2 - 0.5) * (CELL - d - 6);
        let h = mega ? 460 + h3 * 380 : 34 + (150 + 420 * district) * Math.pow(h3, 1.8) * (0.4 + 0.6 * dens);

        // keep clear of the track: sink anything in its corridor below the deck
        let perp = 1e9, minY = 1e9, ty = 0, side = 1, slot = 0;
        for (const dz of [-d / 2 - 6, 0, d / 2 + 6]) {
          const sm = track.get(track.indexAtZ(bz + dz));
          const dx = bx - sm.x;
          const pd = Math.abs(dx) * Math.cos(sm.yaw);
          if (pd < perp) { perp = pd; side = dx > 0 ? 1 : -1; ty = sm.y; }
          minY = Math.min(minY, sm.y);
          slot = Math.max(slot, sm.slot);
        }
        if (slot > 0.4 && perp < Math.max(w, d) / 2 + 9) continue;   // under an open deck the street is left clear
        const need = 15.5 + Math.max(w, d) * 0.62;
        let under = false;
        const berth = track.berths.some((b) => {   // a barge is moored here, or crosses here
          if (!b.cross) return b.side === side && Math.abs(b.z - bz) < 40 + d / 2 && perp < 46 + w / 2;
          const dx = bx - b.x, dz = bz - b.z, c = Math.cos(b.yaw), sn = Math.sin(b.yaw), R = Math.max(w, d) * 0.6;
          return Math.abs(dx * c + dz * sn) < CANAL.reach + 45 + R && Math.abs(dx * sn - dz * c) < CANAL.half + R;
        });
        if (perp < need || berth) {
          h = Math.min(h, minY - 16 - h1 * 30);
          under = true;
          if (h < 24) continue;
        }
        const bs = hashI(ix, iz, seed + 9);
        const style = Math.floor(hashI(ix, iz, seed + 5) * 4);
        const lit = (0.07 + 0.4 * Math.pow(hashI(ix, iz, seed + 6), 1.5)) * (hashI(ix, iz, seed + 7) < 0.2 ? 0.25 : 1) * (0.45 + 0.55 * dens);
        const tint = neon();
        const X = bx - ox, Z = bz - oz;
        const near = !under && perp - need < 90;
        const bld = buildMass(under ? 'stump' : mega ? (h3 < 0.5 ? 'monolith' : 'sisters') : chooseKind(hashI(ix, iz, seed + 8)), { w, d, h, style, lit, near, mega, rnd: mulberry(hashI(ix, iz, seed + 12) * 4294967296) });
        const topB = bld.sign, top = bld.top, signable = topB > 0, taken = [];
        let wash = null;
        const glow = (p, sw, sh, c1, c2, k) => {
          const col = [(c1.r * 0.7 + c2.r * 0.3) * k, (c1.g * 0.7 + c2.g * 0.3) * k, (c1.b * 0.7 + c2.b * 0.3) * k];
          halos.push({ p, w: sw, h: sh, col });
          const area = sw * sh;
          if (!wash || area > wash.area) wash = { p, r: Math.max(sw, sh) * 0.9 + 6, col, area };
          if (perp < 150 && area > 90) lights.push({ x: ox + p.x, y: p.y, z: oz + p.z, r: col[0], g: col[1], b: col[2], pw: Math.min(area / 500, 1.6) });
        };
        const place = () => {
          if (near && bld.flat > 30) dressWalls(bld.M, w, d, bld.flat, -side, taken);
          for (const p of bld.parts) { p.x += X; p.z += Z; p.seed ??= bs; if (!p.col) p.wash = wash; B.push(p); }
          for (const p of bld.parts) if (!p.q && p.w >= 12 && p.h >= 20 && p.d >= 5) blocks.push(ox + p.x - p.w * 0.46, oz + p.z - p.d * 0.46, ox + p.x + p.w * 0.46, oz + p.z + p.d * 0.46, p.y, p.y + p.h);
          // steam, most of it off the roofs at eye level: not from right under the road, where it would come up through the deck
          if (perp < 420 && (!under || (!berth && perp > 24))) for (const v of working(bld.vents, hashI(ix, iz, seed + 20), hashI(ix, iz, seed + 21), clamp(1 - (perp - need) / 260, 0, 1) * clamp(1.5 - Math.abs(bld.vents[0]?.y - ty - 15) / 70, 0, 1), mega && !under)) plumes.push({ ...v, x: v.x + X, z: v.z + Z, col: wash?.col });
          if (!under && bld.flat > 60 && perp > need) joins.push({ iz, ix, side, x: X, z: Z, w, d, top: bld.flat });
        };
        if (top > 170 && !under) pts.push(X, top + 2, Z, 0, 0, 7, 1 + bs * 2, 1, 0.08, 0.04);

        if (!under && perp - need < 26 && top > ty + 8) this.passes.push({ z: bz, side, k: 1 - (perp - need) / 26, kind: 'wall' });
        if (under || perp > 300 || !signable) { place(); continue; }
        const hang = (face, u, y, sw, sh) => taken.push({ face, u0: u - sw / 2 - 0.6, u1: u + sw / 2 + 0.6, y0: y - sh / 2 - 0.6, y1: y + sh / 2 + 0.6 });

        // ---- a great LED board: a face, a hand, an owl, in black and white or two inks
        if (topB > 70 && rnd() < (0.2 + 0.4 * clamp(1 - (perp - need) / 160, 0, 1)) * (0.12 + 0.88 * dens)) {
          const flank = rnd() < 0.45;
          const span = flank ? d : w;
          let sw = Math.min(span * 0.96, 22 + rnd() * 24), sh = Math.min(sw * (0.8 + rnd() * 0.6), topB - 24);
          let y = clamp(ty + 4 + rnd() * 60, sh / 2 + 16, topB - sh / 2 - 3);
          const logo = rnd() < 0.22;
          const N = logo ? LOGO_TILES : FIG_TILES;
          const a = Math.floor(rnd() * N), b = (a + 1 + Math.floor(rnd() * (N - 1))) % N;
          const mono = rnd() < 0.45;
          const c1 = mono ? WHITE : neon();
          let c2 = mono ? INK : neon();
          if (c2 === c1) c2 = INK;
          // some of them are ours: square, in colour, and fine enough to read
          const own = campaign(hashI(Math.round(bx), Math.round(bz), 4401));
          if (own) { sw = sh = Math.min(span * 0.96, Math.max(sw, 30), topB - 24); y = clamp(y, sh / 2 + 16, topB - sh / 2 - 3); }
          const it = { w: sw, h: sh, a, b, logo, c1, c2, seed: rnd(), res: Math.round(40 + rnd() * 44), gain: 0.8, u: new THREE.Vector3(0, 1, 0) };
          if (own) Object.assign(it, { house: true, a: own.a, b: own.b, res: 104, c1: new THREE.Color(own.col), c2: new THREE.Color(own.col2) });
          if (sh > 14 && y >= sh / 2 + 16) {
            if (flank) { it.p = new THREE.Vector3(bx - ox - side * (w / 2 + 0.9), y, bz - oz + (rnd() - 0.5) * (d - sw)); it.r = new THREE.Vector3(0, 0, side); }
            else { it.p = new THREE.Vector3(bx - ox + (rnd() - 0.5) * (w - sw), y, bz - oz + d / 2 + 0.9); it.r = new THREE.Vector3(1, 0, 0); }
            ads.push(it);
            hang(flank ? 'x' : 'z', flank ? it.p.z - Z : it.p.x - X, y, sw, sh);
            glow(it.p, sw, sh, it.c1, it.c2, mono ? 0.42 : 0.5);
            if (perp - need < 70) this.passes.push({ z: bz, side, k: 0.6 + 0.4 * rnd(), kind: 'sign' });
          }
        }
        // ---- signage
        const close = clamp(1 - (perp - need) / 220, 0, 1);
        const cnt = Math.floor(rnd() * (2.4 + 6 * close) * (0.6 + 0.8 * district) * (0.1 + 0.9 * dens));
        for (let k = 0; k < cnt; k++) {
          const kind = rnd();
          const c1 = neon();
          let c2 = neon();
          if (c2 === c1) c2 = neon();
          const sd = rnd();
          const mode = rnd() < 0.13 ? 1 : 0;
          const yT = ty + (rnd() - 0.35) * 110;
          if (kind < 0.3) {
            // blade sign reaching out over the street toward the track
            const sw = 4.5 + rnd() * 4.5, sh = sw * 4;
            const reach = perp - w / 2 - sw - 13.5;
            if (reach < 0) continue;
            const y = clamp(yT, sh / 2 + 12, topB - sh / 2 - 4);
            if (y < sh / 2 + 12) continue;
            signs.push({ p: new THREE.Vector3(bx - ox - side * (w / 2 + sw / 2 + 0.6), y, bz - oz + (rnd() - 0.5) * d * 0.8), r: new THREE.Vector3(1, 0, 0), u: new THREE.Vector3(0, 1, 0), w: sw, h: sh, rect: tileRect(true, Math.floor(rnd() * V_TILES)), c1, c2, seed: sd, mode, gain: 1 });
            { const q = signs[signs.length - 1]; glow(q.p, q.w, q.h, c1, c2, 0.5); hang('x', q.p.z - Z, y, 1, sh); }
          } else if (kind < 0.62) {
            // on the face that looks back up the track
            const vertical = rnd() < 0.45;
            const video = !vertical && rnd() < 0.5;
            let sw, sh;
            if (vertical) { sw = 5 + rnd() * 6; sh = sw * 4; }
            else if (video) { sw = w * (0.7 + rnd() * 0.25); sh = sw * (0.35 + rnd() * 0.5); }
            else { sw = Math.min(w * 0.92, 16 + rnd() * 26); sh = sw / 4; }
            const y = clamp(yT, sh / 2 + 12, topB - sh / 2 - 3);
            if (y < sh / 2 + 12) continue;
            signs.push({ p: new THREE.Vector3(bx - ox + (rnd() - 0.5) * (w - sw) * 0.9, y, bz - oz + d / 2 + 0.5), r: new THREE.Vector3(1, 0, 0), u: new THREE.Vector3(0, 1, 0), w: sw, h: sh, rect: tileRect(vertical, Math.floor(rnd() * (vertical ? V_TILES : H_TILES))), c1, c2, seed: sd, mode: video ? 2 : mode, rep: video ? 1 : 1, gain: video ? 0.55 : 1 });
            { const q = signs[signs.length - 1]; glow(q.p, q.w, q.h, c1, c2, video ? 0.3 : 0.5); hang('z', q.p.x - X, y, sw, sh); }
          } else {
            // on the flank that faces the track: streaks past at speed
            const vertical = rnd() < 0.5;
            const video = !vertical && rnd() < 0.4;
            let sw, sh;
            if (vertical) { sw = 4.5 + rnd() * 5; sh = sw * 4; }
            else if (video) { sw = d * (0.7 + rnd() * 0.25); sh = sw * (0.3 + rnd() * 0.4); }
            else { sw = Math.min(d * 0.92, 16 + rnd() * 24); sh = sw / 4; }
            const y = clamp(yT, sh / 2 + 12, topB - sh / 2 - 3);
            if (y < sh / 2 + 12) continue;
            signs.push({ p: new THREE.Vector3(bx - ox - side * (w / 2 + 0.5), y, bz - oz + (rnd() - 0.5) * (d - sw) * 0.9), r: new THREE.Vector3(0, 0, side), u: new THREE.Vector3(0, 1, 0), w: sw, h: sh, rect: tileRect(vertical, Math.floor(rnd() * (vertical ? V_TILES : H_TILES))), c1, c2, seed: sd, mode: video ? 2 : mode, gain: video ? 0.55 : 1 });
            { const q = signs[signs.length - 1]; glow(q.p, q.w, q.h, c1, c2, video ? 0.3 : 0.5); hang('x', q.p.z - Z, y, sw, sh); }
          }
        }
        place();
      }
    }
    // footbridges slung between neighbours that stand on the same side of the road
    const span = new Map(joins.map((j) => [j.iz * 4096 + j.ix, j]));
    for (const a of joins) {
      const b = span.get(a.iz * 4096 + a.ix + 1);
      if (!b || a.side !== b.side || hashI(a.ix, a.iz, seed + 14) > 0.45) continue;
      const x0 = a.x + a.w / 2, gap = b.x - b.w / 2 - x0, z0b = Math.max(a.z - a.d / 2, b.z - b.d / 2), z1b = Math.min(a.z + a.d / 2, b.z + b.d / 2);
      if (gap < 3 || z1b - z0b < 9) continue;
      const lo = Math.min(a.top, b.top), n = lo > 150 ? 2 : 1, cx = x0 + gap / 2, cz = (z0b + z1b) / 2;
      for (let k = 0; k < n; k++) {
        const y = lo * (0.42 + 0.3 * k + 0.16 * hashI(a.ix, a.iz, seed + 15 + k)), sd = hashI(a.ix, a.iz, seed + 17);
        const slab = (yy, hh, dd, st, l) => B.push({ g: 'box', x: cx, y: yy, z: cz, w: gap + 1.5, h: hh, d: dd, taper: 1, style: st, lit: l, seed: sd });
        slab(y, 0.8, 5.4, STYLE.blank, 0); slab(y + 0.8, 3.8, 4.6, STYLE.ribbon, 0.95); slab(y + 4.6, 0.6, 5.4, STYLE.blank, 0);
      }
    }

    // air traffic: lanes of spinners crossing over and under the track
    const lanes = track.climbAt(sMid) > 0.12 ? 0 : Math.round((1 + Math.floor(rnd() * 3)) * (0.25 + 0.75 * dens));
    for (let l = 0; l < lanes; l++) {
      const z = rnd() * CITY_CHUNK;
      const sm = track.get(track.indexAtZ(z0 + z));
      const y = sm.y + (rnd() < 0.5 ? 26 + rnd() * 120 : -(24 + rnd() * 70));
      const v = (28 + rnd() * 40) * (rnd() < 0.5 ? 1 : -1);
      const L = (SPAN * 2 + 1) * CELL;
      const n = 8 + Math.floor(rnd() * 22);
      for (let k = 0; k < n; k++) {
        const x = rnd() * L - L / 2 + CELL / 2;
        const yy = y + (rnd() - 0.5) * 5, zz = z + (rnd() - 0.5) * 8;
        const dir = Math.sign(v);
        const u = rnd(), kind = u < 0.68 ? 0 : u < 0.84 ? 1 : 2, len = [3.4, 5.6, 5][kind];
        pts.push(x + dir * len, yy, zz, v, L, 4.5, 0, 1, 0.95, 0.8);
        pts.push(x - dir * len, yy, zz, v, L, 3.6, 0, 1, 0.08, 0.05);
        fly[kind].push({ p: [x, yy, zz, v], c: pick(rnd, FLY_PAINT), L });
      }
    }

    const group = new THREE.Group();
    group.position.set(ox, 0, oz);
    for (const im of instanceParts(B, this.bMat)) group.add(im);
    const banks = cloudBanks(B);
    if (banks) group.add(banks);
    fly.forEach((list, k) => {
      if (!list.length) return;
      const g = new THREE.InstancedBufferGeometry().copy(flyerGeometry(k));
      g.instanceCount = list.length;
      g.setAttribute('aFly', new THREE.InstancedBufferAttribute(new Float32Array(list.flatMap((f) => f.p)), 4));
      g.setAttribute('aPaint', new THREE.InstancedBufferAttribute(new Float32Array(list.flatMap((f) => [...f.c, f.L])), 4));
      const fm = new THREE.Mesh(g, this.fMat);
      fm.frustumCulled = false;
      group.add(fm);
    });
    if (plumes.length) group.add(buildPlumes(plumes));
    if (signs.length) group.add(buildSigns(signs));
    if (ads.length) group.add(buildAds(ads));
    if (halos.length) group.add(buildHalos(halos));
    group.userData.lights = lights;
    group.userData.blocks = blocks;
    if (pts.length) {
      const N = pts.length / 10;
      const pos = new Float32Array(N * 3), mv = new Float32Array(N * 4), col = new Float32Array(N * 3);
      for (let i = 0; i < N; i++) {
        pos.set(pts.slice(i * 10, i * 10 + 3), i * 3);
        mv.set(pts.slice(i * 10 + 3, i * 10 + 7), i * 4);
        col.set(pts.slice(i * 10 + 7, i * 10 + 10), i * 3);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      g.setAttribute('aMove', new THREE.BufferAttribute(mv, 4));
      g.setAttribute('aCol', new THREE.BufferAttribute(col, 3));
      const p = new THREE.Points(g, this.pMat);
      p.frustumCulled = false;
      group.add(p);
    }
    this.scene.add(group);
    return group;
  }
}
