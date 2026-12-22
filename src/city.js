import * as THREE from 'three';
import { G, COMMON } from './glsl.js';
import { hashI, noise2, mulberry, clamp } from './util.js';
import { buildSigns, buildAds, buildHalos, tileRect, V_TILES, H_TILES, FIG_TILES, LOGO_TILES } from './signs.js';

export const CELL = 60;
export const ROWS = 3; // cells per chunk along z
export const SPAN = 15; // cells either side of the track
export const CITY_CHUNK = CELL * ROWS;

const bVert = /* glsl */ `
attribute vec3 aSize; attribute vec4 aSeed; attribute vec3 aTint; attribute float aTaper; attribute vec4 aWash;
varying vec3 vL; varying vec3 vN; varying vec3 vView; varying vec3 vSize; varying vec4 vSeed; varying vec3 vTint; varying vec4 vWash;
void main(){
  vSize = aSize; vSeed = aSeed; vTint = aTint; vN = normal; vWash = aWash;
  vec3 p = position;
  p.xz *= mix(1., aTaper, p.y); // battered walls: masses that lean in as they rise
  vL = p * aSize;
  vec4 mv = modelViewMatrix * instanceMatrix * vec4(p, 1.);
  vView = mv.xyz;
  gl_Position = projectionMatrix * mv;
}`;

// Poured concrete, not glass: deep-set openings, blank bays, stains, sodium light from below.
const bFrag = /* glsl */ `
${COMMON}
varying vec3 vL; varying vec3 vN; varying vec3 vView; varying vec3 vSize; varying vec4 vSeed; varying vec3 vTint; varying vec4 vWash;
void main(){
  float seed = vSeed.x, style = vSeed.y, litF = vSeed.z;
  vec3 V = worldDir(vView);
  vec3 N = normalize(vN);
  float wy = vL.y + vSeed.w;
  float dist = length(vView);
  vec3 alb = mix(vec3(.060, .056, .052), vec3(.105, .094, .080), hash11(seed * 3.7));
  // light: the dead sky, and the city's own glow climbing the walls from the streets
  vec3 light = skyBase(N) * 2.6 + uFogGlow * (2.6 * exp(-max(wy, 0.) / 140.) + .7) + vec3(.03, .034, .042);
  light += lampLight(vView, N) + spill(vView, N) * 1.2;
  light += uFlash * vec3(.5, .6, .9) * (.2 + .8 * max(dot(N, uFlashDir), 0.));
  vec3 col; vec3 em = vec3(0.);
  if (abs(N.y) > .5) {
    float tar = vnoise(vL.xz * .18 + seed * 9.);
    col = alb * .55 * (.7 + .5 * tar) * (skyBase(vec3(0., 1., 0.)) * 2.2 + vec3(.012));
  } else {
    float fw; vec2 fuv; float face;
    if (abs(N.x) > .5) { fuv = vec2(vL.z, wy); fw = vSize.z; face = N.x * 1.7; }
    else { fuv = vec2(vL.x, wy); fw = vSize.x; face = N.z * 3.1; }
    vec2 ws = style < 1. ? vec2(3.4, 3.8) : style < 2. ? vec2(6.8, 3.8) : style < 3. ? vec2(2.6, 7.6) : vec2(4.6, 4.6);
    vec2 g = fuv / ws + vec2(fw * .5 / ws.x, 0.);
    vec2 cell = floor(g), f = fract(g);
    // openings are small and set deep
    vec2 pane = style < 1. ? vec2(.27, .3) : style < 2. ? vec2(.04, .36) : style < 3. ? vec2(.36, .09) : vec2(.13, .13);
    vec2 q = (f - .5) / (.5 - pane);
    float open = step(abs(q.x), 1.) * step(abs(q.y), 1.);
    // whole bands and end bays left blank: mass before window
    float band = floor(cell.y / (5. + floor(hash11(seed * 5.) * 7.)));
    float blank = step(hash21(vec2(band, seed * 71. + face)), .16);
    float bays = fw / ws.x;
    blank = max(blank, step(bays * .5 - 1.2 - 2. * hash11(seed * 19.), abs(cell.x + .5 - bays * .5)));
    blank = max(blank, step(wy, 9.));
    open *= 1. - blank;

    float h = hash21(cell + vec2(seed * 91.7 + face, seed * 37.));
    float fl = hash21(vec2(cell.y, seed * 53. + face));
    float lf = litF * (style < 2. ? (.2 + 1.7 * fl * fl) : 1.);
    float lit = step(1. - lf, h);
    float hh = hash21(cell * 1.37 + seed * 11.);
    vec3 wc = hh < .8 ? mix(vec3(1., .56, .2), vec3(1., .78, .46), hh * 1.25) : hh < .95 ? vec3(.62, .9, .7) : vec3(.6, .8, 1.);
    float inten = .25 + 2.2 * pow(hash21(cell + 7.7 + seed), 3.);
    // the reveal: the lintel shades the top of the opening, light pools at the sill
    float reveal = smoothstep(1., .2, q.y) * (.6 + .4 * smoothstep(1., .5, abs(q.x)));
    vec3 detail = wc * lit * open * inten * reveal;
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
    float ledge = smoothstep(.05, .035, lz);
    float under = smoothstep(.05, .0, lz - .05) * step(.05, lz);
    float finP = ws.x * (2. + floor(hash11(seed * 17.) * 3.));
    float fx = abs(fract(fuv.x / finP + .5) - .5) * finP;
    float fin = smoothstep(.9, .6, fx) * step(.4, hash11(seed * 23.));
    float finSh = smoothstep(2.6, .9, fx) * (1. - fin) * step(.4, hash11(seed * 23.));
    float dn = smoothstep(150., 600., dist);
    c *= 1. + (.35 * max(ledge, fin) - .45 * max(under, finSh * .7)) * (1. - dn);
    float solid = max(ledge, fin) * (1. - dn);
    em *= 1. - solid;
    open *= 1. - solid;
    col = c * light;
    col = mix(col, vec3(.0025, .003, .004), open * (1. - aa)); // unlit rooms are holes
    // sodium floods washing up from each setback
    float fy = vL.y;
    float flood = step(.3, hash11(seed * 31. + vSeed.w)) * exp(-fy / (14. + 30. * hash11(seed * 37.))) * (.55 + .45 * sin(fuv.x * .22 + seed * 20.));
    col += c * vec3(1., .5, .17) * flood * 3.2 * (1. - open);
    // its own board or sign, washing the wall around it
    if (vWash.w > 0.) { vec3 dv = vL - vWash.xyz; col += c * vTint * exp(-dot(dv, dv) / (vWash.w * vWash.w)) * 5. * (1. - open) * (.85 + .15 * sin(uTime * 7. + seed * 60.)); }
    // a thin wet sheen
    float F = pow(1. - max(dot(-V, N), 0.), 4.);
    col += skyBase(reflect(V, N)) * F * .12;
  }
  float fk = mix(1., .78, clamp(dot(em, vec3(.5)), 0., 1.));
  gl_FragColor = vec4(applyFog(col + em, vView, fk), 1.);
}`;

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
  gl_FragColor = vec4(c * (1. - f), 1.);
}`;

export class City {
  constructor(scene, track, seed, paletteAt) {
    this.scene = scene;
    this.track = track;
    this.seed = seed;
    this.paletteAt = paletteAt;
    this.chunks = new Map();
    this.passes = [];
    this.bMat = new THREE.ShaderMaterial({ uniforms: { ...G }, vertexShader: bVert, fragmentShader: bFrag });
    this.pU = { ...G, uPx: { value: 800 } };
    this.pMat = new THREE.ShaderMaterial({
      uniforms: this.pU, vertexShader: pVert, fragmentShader: pFrag,
      blending: THREE.AdditiveBlending, depthWrite: false, transparent: true,
    });
    this.box = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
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
        g.traverse((o) => { if (o.geometry && o.geometry !== this.box) o.geometry.dispose(); });
        this.scene.remove(g);
        this.chunks.delete(c);
      }
    }
  }

  build(c) {
    const { track, seed } = this;
    const z0 = c * CITY_CHUNK;
    const zc = z0 + CITY_CHUNK / 2;
    const tMid = track.get(track.indexAtZ(zc));
    const ixc = Math.floor(tMid.x / CELL);
    const ox = ixc * CELL, oz = z0;
    const sMid = track.indexAtZ(zc) * 2;
    const P = this.paletteAt(sMid);
    const dens = track.densityAt(sMid);
    const halos = [], lights = [], blocks = [];
    const rnd = mulberry(hashI(c, seed, 77) * 4294967296);
    const B = [], signs = [], pts = [], ads = [];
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
        if (perp < need) {
          h = Math.min(h, minY - 16 - h1 * 30);
          under = true;
          if (h < 24) continue;
        }
        const bs = hashI(ix, iz, seed + 9);
        const style = Math.floor(hashI(ix, iz, seed + 5) * 4);
        const lit = (0.07 + 0.4 * Math.pow(hashI(ix, iz, seed + 6), 1.5)) * (hashI(ix, iz, seed + 7) < 0.2 ? 0.25 : 1) * (0.45 + 0.55 * dens);
        const tint = neon();
        const X = bx - ox, Z = bz - oz;
        const add = (x, y, z, ww, hh, dd, taper = 1, st = style, l = lit) => B.push({ x, y, z, w: ww, h: hh, d: dd, seed: bs, style: st, lit: l, tint, taper });
        const kind = under ? 9 : mega ? (h3 < 0.5 ? 5 : 0) : Math.floor(hashI(ix, iz, seed + 8) * 10);
        let topB = h, top = h, signable = true;
        const b0 = B.length;
        let wash = null;
        const glow = (p, sw, sh, c1, c2, k) => {
          const col = [(c1.r * 0.7 + c2.r * 0.3) * k, (c1.g * 0.7 + c2.g * 0.3) * k, (c1.b * 0.7 + c2.b * 0.3) * k];
          halos.push({ p, w: sw, h: sh, col });
          const area = sw * sh;
          if (!wash || area > wash.area) wash = { p, r: Math.max(sw, sh) * 0.9 + 6, col, area };
          if (perp < 150 && area > 90) lights.push({ x: ox + p.x, y: p.y, z: oz + p.z, r: col[0], g: col[1], b: col[2], pw: Math.min(area / 500, 1.6) });
        };
        if (kind === 9) {
          add(X, 0, Z, w, h, d);
        } else if (kind <= 2) {
          // the seven-sisters silhouette: stacked setbacks, corner turrets, a spire
          const n = 3 + Math.floor(h2 * 2.99);
          let y = 0, ww = w, dd = d, rem = h;
          for (let k = 0; k < n; k++) {
            const hh = k === n - 1 ? rem : rem * (0.42 + 0.12 * h1);
            add(X, y, Z, ww, hh, dd);
            if (k === 0) topB = hh;
            if (k < n - 1 && ww > 16) {
              const tw = ww * 0.16, th = Math.min(hh * 0.35, 26);
              for (const sx of [-1, 1]) for (const sz of [-1, 1]) add(X + sx * (ww / 2 - tw / 2), y + hh, Z + sz * (dd / 2 - tw / 2), tw, th, tw, 0.8, 2, lit * 0.5);
            }
            y += hh; rem -= hh; ww *= 0.7; dd *= 0.7;
          }
          add(X, y, Z, ww * 0.5, 14, dd * 0.5, 0.7, 2, 0);
          add(X, y + 14, Z, 2.2, 26 + h2 * 50, 2.2, 0.2, 2, 0);
          top = y + 40 + h2 * 50;
        } else if (kind <= 4) {
          // slab on a narrow neck with a cantilevered head, and service towers standing proud
          const body = h * (0.66 + 0.14 * h1), neck = Math.min(h * 0.04, 9);
          add(X, 0, Z, w, body, d);
          add(X, body, Z, w * 0.72, neck, d * 0.72, 1, 2, 0);
          add(X, body + neck, Z, w * 1.07, h - body - neck, d * 1.07, 1, 1);
          const cw = Math.max(7, w * 0.2);
          for (const sz of [-1, 1]) add(X + (h2 - 0.5) * (w - cw) * 0.7 * sz, 0, Z + sz * (d / 2 + 2.5), cw, h + 10 + 14 * h1, 6.5, 1, 2, lit * 0.3);
          topB = body;
        } else if (kind <= 6) {
          // battered monolith: a truncated pyramid with a temple block on its summit
          const tp = mega ? 0.34 : 0.5 + 0.25 * h1;
          if (mega) { h *= 0.62; top = h; }
          add(X, 0, Z, w, h * 0.9, d, tp, 3);
          add(X, h * 0.9, Z, w * tp * 0.78, h * 0.1, d * tp * 0.78, 0.9, 2);
          if (mega) for (const sx of [-1, 1]) add(X + sx * w * 0.3, 0, Z, w * 0.16, h * 0.55, d * 1.04, 0.62, 2, lit * 0.4);
          signable = false;
        } else {
          // the plain heavy block: plinth course, one late setback, plant and tanks on the roof
          const sb = h * (0.8 + 0.12 * h1);
          add(X, 0, Z, w, sb, d);
          add(X, sb, Z, w * 0.8, h - sb, d * 0.8);
          add(X + (h1 - 0.5) * w * 0.3, h, Z + (h2 - 0.5) * d * 0.3, w * 0.3, 7 + h3 * 9, d * 0.24, 1, 2, 0);
          if (h2 > 0.4) add(X - (h1 - 0.5) * w * 0.4, h, Z - (h2 - 0.5) * d * 0.4, 6, 9, 6, 0.85, 2, 0);
          topB = sb; top = h + 12;
        }
        if (top > 170 && !under) pts.push(X, top + 2, Z, 0, 0, 7, 1 + bs * 2, 1, 0.08, 0.04);

        for (let k = b0; k < B.length; k++) { const b = B[k]; if (b.w >= 12 && b.h >= 20) blocks.push(ox + b.x - b.w * 0.46, oz + b.z - b.d * 0.46, ox + b.x + b.w * 0.46, oz + b.z + b.d * 0.46, b.y, b.y + b.h); }
        if (!under && perp - need < 26 && topB > ty + 8) this.passes.push({ z: bz, side, k: 1 - (perp - need) / 26, kind: 'wall' });
        if (under || perp > 300 || !signable) continue;

        // ---- a great LED board: a face, a hand, an owl, in black and white or two inks
        if (topB > 70 && rnd() < (0.2 + 0.4 * clamp(1 - (perp - need) / 160, 0, 1)) * (0.12 + 0.88 * dens)) {
          const flank = rnd() < 0.45;
          const span = flank ? d : w;
          const sw = Math.min(span * 0.96, 22 + rnd() * 24), sh = Math.min(sw * (0.8 + rnd() * 0.6), topB - 24);
          const y = clamp(ty + 4 + rnd() * 60, sh / 2 + 16, topB - sh / 2 - 3);
          const logo = rnd() < 0.22;
          const N = logo ? LOGO_TILES : FIG_TILES;
          const a = Math.floor(rnd() * N), b = (a + 1 + Math.floor(rnd() * (N - 1))) % N;
          const mono = rnd() < 0.45;
          const c1 = mono ? WHITE : neon();
          let c2 = mono ? INK : neon();
          if (c2 === c1) c2 = INK;
          const it = { w: sw, h: sh, a, b, logo, c1, c2, seed: rnd(), res: Math.round(40 + rnd() * 44), gain: 0.8, u: new THREE.Vector3(0, 1, 0) };
          if (sh > 14 && y >= sh / 2 + 16) {
            if (flank) { it.p = new THREE.Vector3(bx - ox - side * (w / 2 + 0.9), y, bz - oz + (rnd() - 0.5) * (d - sw)); it.r = new THREE.Vector3(0, 0, side); }
            else { it.p = new THREE.Vector3(bx - ox + (rnd() - 0.5) * (w - sw), y, bz - oz + d / 2 + 0.9); it.r = new THREE.Vector3(1, 0, 0); }
            ads.push(it);
            glow(it.p, sw, sh, c1, c2, mono ? 0.42 : 0.5);
            if (perp - need < 70) this.passes.push({ z: bz, side, k: 0.6 + 0.4 * rnd(), kind: 'sign' });
          }
        }
        // ---- signage
        const near = clamp(1 - (perp - need) / 220, 0, 1);
        const cnt = Math.floor(rnd() * (2 + 5 * near) * (0.6 + 0.8 * district) * (0.1 + 0.9 * dens));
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
            { const q = signs[signs.length - 1]; glow(q.p, q.w, q.h, c1, c2, 0.5); }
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
            { const q = signs[signs.length - 1]; glow(q.p, q.w, q.h, c1, c2, video ? 0.3 : 0.5); }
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
            { const q = signs[signs.length - 1]; glow(q.p, q.w, q.h, c1, c2, video ? 0.3 : 0.5); }
          }
        }
        if (wash) for (let k = b0; k < B.length; k++) B[k].wash = wash;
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
        pts.push(x + dir * 1.6, yy, zz, v, L, 5, 0, 1, 0.95, 0.8);
        pts.push(x - dir * 1.6, yy, zz, v, L, 4, 0, 1, 0.08, 0.05);
      }
    }

    const group = new THREE.Group();
    group.position.set(ox, 0, oz);
    const n = B.length;
    if (n) {
      const geo = this.box.clone();
      const size = new Float32Array(n * 3), sd = new Float32Array(n * 4), tint = new Float32Array(n * 3), tap = new Float32Array(n), wsh = new Float32Array(n * 4);
      const im = new THREE.InstancedMesh(geo, this.bMat, n);
      const m = new THREE.Matrix4();
      B.forEach((b, i) => {
        m.makeScale(b.w, b.h, b.d);
        m.setPosition(b.x, b.y, b.z);
        im.setMatrixAt(i, m);
        size.set([b.w, b.h, b.d], i * 3);
        sd.set([b.seed, b.style + 0.01, b.lit, b.y], i * 4);
        if (b.wash) { tint.set(b.wash.col, i * 3); wsh.set([b.wash.p.x - b.x, b.wash.p.y - b.y, b.wash.p.z - b.z, b.wash.r], i * 4); }
        tap[i] = b.taper;
      });
      geo.setAttribute('aSize', new THREE.InstancedBufferAttribute(size, 3));
      geo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(sd, 4));
      geo.setAttribute('aTint', new THREE.InstancedBufferAttribute(tint, 3));
      geo.setAttribute('aTaper', new THREE.InstancedBufferAttribute(tap, 1));
      geo.setAttribute('aWash', new THREE.InstancedBufferAttribute(wsh, 4));
      im.frustumCulled = false;
      group.add(im);
    }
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
