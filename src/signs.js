import * as THREE from 'three';
import { G, COMMON, farTwin } from './glsl.js';
import { mulberry, pick } from './util.js';
import { NEON_H, NEON_V } from './house.js';

// Invented brands and fragments. Some of them remember things you people wouldn't believe.
const KANJI = ['雨の中の涙', '記憶', '夢', '新世界', '夜市', '未来', '瞬間', '銀河', '電気羊', '鳩', '光', '薬局', '酒', '時間', '消える', '麺', '喫茶', '永遠', '影', '眼', '機械', '夜明け', '静寂', '煙', '海', '星', '火', '深夜食堂', '空中都市', '人造'];
const KATA = ['オリオン', 'タンホイザー', 'ホテル', 'ラーメン', 'ネオン', 'メモリー', 'ゲート', 'シーービーム', 'バー', 'カプセル', 'オフワールド', 'ミライ', 'ハルシオン', 'ソーマ'];
const LATIN = ['ORION', 'TANNHÄUSER', 'C-BEAM', 'HALCYON', 'VANTA', 'SOMA', 'MIRAI', 'OFFWORLD', 'SHOULDER', 'NIGHT MARKET', 'KOBAI HEAVY', 'LOTUS', 'RAIN CITY', 'MOMENT', 'TEARS', 'GATE 9', 'LUMEN', 'ARC', 'NOVA SYN', 'DOVE', 'HIKARI', 'ZERO-G', 'UMBRA', 'KESSLER', 'AEON', 'OBLIQ', 'SYNTH', 'NOODLE', 'HOTEL', '24H', 'OPEN', 'LIVE'];
const FONTS = ['"Arial Black", "Helvetica Neue", sans-serif', 'Impact, "Arial Narrow", sans-serif', '"Futura", "Avenir Next Condensed", sans-serif', '"Menlo", "Courier New", monospace', '"Helvetica Neue", Arial, sans-serif', '"Avenir Next Condensed", "Arial Narrow", sans-serif', '"Didot", "Times New Roman", serif'];
const CJK = '"Hiragino Sans", "Hiragino Kaku Gothic ProN", "Yu Gothic", "Noto Sans CJK JP", "Noto Sans JP", sans-serif';

export const V_TILES = 32, H_TILES = 32;
const SZ = 2048;

function fitText(ctx, text, font, weight, maxW, maxH) {
  let px = maxH;
  ctx.font = `${weight} ${px}px ${font}`;
  const w = ctx.measureText(text).width;
  if (w > maxW) px = Math.floor((px * maxW) / w);
  ctx.font = `${weight} ${px}px ${font}`;
  return px;
}

function buildAtlas(seed) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = SZ;
  const ctx = cv.getContext('2d');
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, SZ, SZ);
  ctx.globalCompositeOperation = 'lighter';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const rnd = mulberry(seed);
  const glowText = (t, x, y, col) => {
    ctx.fillStyle = col;
    ctx.shadowColor = col;
    ctx.shadowBlur = 14;
    ctx.fillText(t, x, y);
    ctx.shadowBlur = 0;
    ctx.fillText(t, x, y);
  };
  const frame = (x, y, w, h, style) => {
    ctx.strokeStyle = '#0f0';
    ctx.shadowColor = '#0f0';
    ctx.shadowBlur = 10;
    ctx.lineWidth = 5;
    if (style === 0) ctx.strokeRect(x + 10, y + 10, w - 20, h - 20);
    else if (style === 1) {
      ctx.beginPath();
      if (w > h) { ctx.moveTo(x + 14, y + h - 12); ctx.lineTo(x + w - 14, y + h - 12); ctx.moveTo(x + 14, y + 12); ctx.lineTo(x + w - 14, y + 12); }
      else { ctx.moveTo(x + 12, y + 14); ctx.lineTo(x + 12, y + h - 14); ctx.moveTo(x + w - 12, y + 14); ctx.lineTo(x + w - 12, y + h - 14); }
      ctx.stroke();
    } else if (style === 2) {
      ctx.beginPath();
      ctx.roundRect(x + 9, y + 9, w - 18, h - 18, 26);
      ctx.stroke();
    }
    ctx.shadowBlur = 0;
  };

  // vertical blades
  for (let i = 0; i < V_TILES; i++) {
    const x = (i % 16) * 128, y = Math.floor(i / 16) * 512;
    ctx.save();
    ctx.beginPath(); ctx.rect(x, y, 128, 512); ctx.clip();
    frame(x, y, 128, 512, Math.floor(rnd() * 4));
    if (NEON_V[i]) {
      ctx.translate(x + 64, y + 256);
      ctx.rotate(Math.PI / 2);
      fitText(ctx, NEON_V[i], FONTS[0], 800, 430, 84);
      glowText(NEON_V[i], 0, 4, '#f00');
    } else if (rnd() < 0.72) {
      let t = pick(rnd, rnd() < 0.7 ? KANJI : KATA);
      if (t.length < 3 && rnd() < 0.6) t += pick(rnd, KANJI);
      const chars = [...t].slice(0, 6);
      const ch = Math.min(96, 440 / chars.length);
      ctx.font = `800 ${Math.floor(ch * 0.92)}px ${CJK}`;
      chars.forEach((c, k) => glowText(c === 'ー' ? '｜' : c, x + 64, y + 256 + (k - (chars.length - 1) / 2) * ch, '#f00'));
    } else {
      const t = pick(rnd, LATIN);
      ctx.translate(x + 64, y + 256);
      ctx.rotate(rnd() < 0.5 ? Math.PI / 2 : -Math.PI / 2);
      fitText(ctx, t, pick(rnd, FONTS), 800, 430, 78);
      glowText(t, 0, 4, '#f00');
    }
    ctx.restore();
  }
  // horizontal boards
  for (let i = 0; i < H_TILES; i++) {
    const x = (i % 4) * 512, y = 1024 + Math.floor(i / 4) * 128;
    ctx.save();
    ctx.beginPath(); ctx.rect(x, y, 512, 128); ctx.clip();
    frame(x, y, 512, 128, Math.floor(rnd() * 4));
    const kind = rnd();
    if (NEON_H[i]) {
      fitText(ctx, NEON_H[i], FONTS[0], 800, 440, 84);
      glowText(NEON_H[i], x + 256, y + 66, '#f00');
    } else if (kind < 0.55) {
      const t = pick(rnd, LATIN);
      fitText(ctx, t, pick(rnd, FONTS), rnd() < 0.3 ? 400 : 800, 440, 76);
      glowText(t, x + 256, y + 66, '#f00');
    } else if (kind < 0.8) {
      const t = pick(rnd, LATIN), k = pick(rnd, KATA);
      fitText(ctx, t, pick(rnd, FONTS), 800, 300, 60);
      glowText(t, x + 180, y + 66, '#f00');
      ctx.font = `700 40px ${CJK}`;
      fitText(ctx, k, CJK, 700, 170, 40);
      glowText(k, x + 410, y + 66, '#0f0');
    } else {
      const t = pick(rnd, KANJI) + (rnd() < 0.5 ? '・' + pick(rnd, KATA) : '');
      fitText(ctx, t, CJK, 800, 440, 78);
      glowText(t, x + 256, y + 66, '#f00');
    }
    ctx.restore();
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.NoColorSpace;
  tex.anisotropy = 8;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  return tex;
}

export function tileRect(vertical, i) {
  if (vertical) {
    const x = (i % 16) * 128, y = Math.floor(i / 16) * 512;
    return [x / SZ, 1 - (y + 512) / SZ, (x + 128) / SZ, 1 - y / SZ];
  }
  const x = (i % 4) * 512, y = 1024 + Math.floor(i / 4) * 128;
  return [x / SZ, 1 - (y + 128) / SZ, (x + 512) / SZ, 1 - y / SZ];
}

const vert = /* glsl */ `
attribute vec4 aRect; attribute vec3 aC1; attribute vec3 aC2; attribute vec4 aParam; // seed, mode, repeat, gain
varying vec2 vUv; varying vec4 vRect; varying vec3 vC1; varying vec3 vC2; varying vec4 vParam; varying vec3 vView;
void main(){
  vUv = uv; vRect = aRect; vC1 = aC1; vC2 = aC2; vParam = aParam;
  vec4 mv = modelViewMatrix * instanceMatrix * vec4(position, 1.);
  vView = mv.xyz;
  gl_Position = projectionMatrix * mv;
}`;
const frag = /* glsl */ `
${COMMON}
uniform sampler2D uAtlas;
varying vec2 vUv; varying vec4 vRect; varying vec3 vC1; varying vec3 vC2; varying vec4 vParam; varying vec3 vView;
void main(){
  float seed = vParam.x, mode = vParam.y;
  vec2 uv = vUv;
  if (!gl_FrontFacing) uv.x = 1. - uv.x;
  float led = 1.;
  if (mode > 1.5) {
    // video wall: the board scrolls, tears, and is made of fat LED pixels
    vec2 rep = vec2(vParam.z, 1.);
    float tear = step(.965, hash11(floor(uTime * 7.) + seed * 31.)) * (hash11(floor(uv.y * 9.) + floor(uTime * 20.)) - .5) * .25;
    uv.x = fract(uv.x * rep.x + uTime * (.03 + .06 * seed) * (seed > .5 ? 1. : -1.) + tear);
    vec2 px = vec2(140. * rep.x, 44.);
    vec2 cell = fract(vUv * px) - .5;
    led = smoothstep(.5, .25, max(abs(cell.x), abs(cell.y))) * 1.25;
    uv = (floor(uv * vec2(140., 44.)) + .5) / vec2(140., 44.);
  }
  vec3 t = texture2D(uAtlas, mix(vRect.xy, vRect.zw, uv)).rgb;
  float fl = 1.;
  if (mode > .5 && mode < 1.5) {
    // a dying tube
    float k = hash11(floor(uTime * 14.) + seed * 97.);
    fl = mix(.18, 1., step(.32, k)) * (.8 + .2 * sin(uTime * 120.));
    fl *= step(.08, hash11(floor(uTime * .7) + seed * 13.)) ;
  }
  float hum = .9 + .1 * sin(uTime * 3. + seed * 50.);
  float r = t.r, g = t.g;
  vec3 col = vC1 * (pow(r, 1.4) * 4.2) + vec3(1.) * smoothstep(.75, 1., r) * 1.6;
  col += vC2 * (pow(g, 1.4) * 3.2) + vec3(1.) * smoothstep(.85, 1., g) * .8;
  if (mode > 1.5) {
    float wash = .5 + .5 * sin(uv.y * 6. + uTime * 1.3 + seed * 9.);
    col += mix(vC1, vC2, wash) * (.10 + .08 * sin(uTime * .9 + seed * 20.));
    col *= led;
  }
  col *= fl * hum * vParam.w;
  col += vec3(.006, .007, .009);
  if (!gl_FrontFacing) col *= .5;
  gl_FragColor = vec4(applyFog(col, vView, .72), 1.);
}`;

// ---- LED boards: generated black-and-white figures and marks, shown on coarse diode matrices
export const FIG_TILES = 8, LOGO_TILES = 6;
export const AD_GLSL = /* glsl */ `
uniform sampler2D uFig; uniform sampler2D uLogo; uniform sampler2D uHouse;
// our own sheet is in colour, and read at about the size of one diode
vec3 houseRgb(float tile, vec2 uv){
  vec2 o = vec2(mod(tile, 4.), 3. - floor(tile / 4.));
  return textureLod(uHouse, (o + clamp(uv, .01, .99)) / 4., 2.).rgb;
}
float adLum(float tile, vec2 uv, float logo){
  uv = clamp(uv, 0., 1.);
  vec3 c;
  if (logo > .5) { vec2 o = vec2(mod(tile, 3.), 1. - floor(tile / 3.)); c = texture2D(uLogo, (o + uv) / vec2(3., 2.)).rgb; }
  else { vec2 o = vec2(mod(tile, 4.), 1. - floor(tile / 4.)); c = texture2D(uFig, (o + uv) / vec2(4., 2.)).rgb; }
  return dot(c, vec3(.3333));
}`;
const adVert = /* glsl */ `
attribute vec4 aTile; attribute vec3 aC1; attribute vec3 aC2; attribute vec4 aParam; // seed, leds across, aspect, gain
varying vec2 vUv; varying vec4 vTile; varying vec3 vC1; varying vec3 vC2; varying vec4 vParam; varying vec3 vView;
void main(){
  vUv = uv; vTile = aTile; vC1 = aC1; vC2 = aC2; vParam = aParam;
  vec4 mv = modelViewMatrix * instanceMatrix * vec4(position, 1.);
  vView = mv.xyz;
  gl_Position = projectionMatrix * mv;
}`;
const adFrag = /* glsl */ `
${COMMON}
${AD_GLSL}
varying vec2 vUv; varying vec4 vTile; varying vec3 vC1; varying vec3 vC2; varying vec4 vParam; varying vec3 vView;
void main(){
  float seed = vParam.x, res = vParam.y, asp = vParam.z;
  vec2 uv = vUv;
  if (!gl_FrontFacing) uv.x = 1. - uv.x;
  float t = uTime;
  vec2 grid = vec2(res, floor(res * asp));
  // a bad driver board: now and then whole rows slip sideways
  float burst = step(.88, hash11(floor(t * 1.3) + seed * 13.));
  float band = floor(uv.y * 9.);
  uv.x += burst * (hash11(band * .37 + floor(t * 22.) + seed) - .5) * .35 * step(.55, hash11(band + floor(t * 11.)));
  vec2 id = floor(uv * grid);
  vec2 f = fract(uv * grid) - .5;
  vec2 cuv = (id + .5) / grid;
  // the picture changes by dissolving diode by diode
  float cyc = t / (8. + 7. * seed) + seed * 5.;
  float k = smoothstep(.86, 1., fract(cyc));
  float odd = mod(floor(cyc), 2.);
  float pick = step(hash21(id + seed * 7.), k);
  float cur = mix(vTile.x, vTile.y, odd), nxt = mix(vTile.y, vTile.x, odd);
  // crop the square picture to the board
  vec2 pu = vec2(cuv.x, .5 + (cuv.y - .5) * min(asp, 1.));
  pu.x = .5 + (pu.x - .5) * min(1. / asp, 1.);
  bool house = vTile.z > 1.5;
  float l = 0.; vec3 ink = vec3(0.);
  if (house) {
    ink = mix(houseRgb(cur, pu), houseRgb(nxt, pu), pick);
    ink = pow(floor(ink * 7. + .5) / 7., vec3(1.7));
  } else {
    l = mix(adLum(cur, pu, vTile.z), adLum(nxt, pu, vTile.z), pick);
    l = floor(pow(l, .8) * 5. + .5) / 5.;
  }
  float px = max(fwidth(vUv.x) * grid.x, fwidth(vUv.y) * grid.y);
  float led = mix(smoothstep(.5, .26, length(f)), .5, smoothstep(.35, 1., px));
  float deadCol = step(.035, hash11(id.x * 1.7 + seed * 31.));
  float deadPx = step(.012, hash21(id + seed));
  float sweep = 1. + .7 * smoothstep(.035, .0, abs(fract(uv.y + t * .23 + seed) - .5) - .46);
  float mains = .9 + .1 * sin(t * 100. + uv.y * 30.);
  vec3 col = (house ? ink * 2.1 + .012 : mix(vC2 * .5, vC1, l) * (l * 3.0 + .035)) * led * deadCol * deadPx * sweep * mains * vParam.w;
  col *= 1. - .85 * step(.975, hash11(floor(t * 9.) + seed * 3.));
  col += vec3(.004, .005, .006);
  if (!gl_FrontFacing) col = vec3(.005);
  gl_FragColor = vec4(applyFog(col, vView, .72), 1.);
}`;
let adMaterial = null, uMarks = null;
export const adTextures = () => ({ uFig: adMaterial.uniforms.uFig, uLogo: adMaterial.uniforms.uLogo, uMarks });

let material = null;
export const signAtlas = () => material.uniforms.uAtlas.value;
const PLANE = new THREE.PlaneGeometry(1, 1);

export function initSigns(seed) {
  material = new THREE.ShaderMaterial({
    uniforms: { ...G, uAtlas: { value: buildAtlas(seed) } },
    vertexShader: vert,
    fragmentShader: frag,
    side: THREE.DoubleSide,
  });
  const load = (u) => { const tx = new THREE.TextureLoader().load(u); tx.colorSpace = THREE.NoColorSpace; tx.minFilter = THREE.LinearMipmapLinearFilter; return tx; };
  uMarks = { value: load(import.meta.env.BASE_URL + 'ads/marks.jpg') };
  adMaterial = new THREE.ShaderMaterial({
    uniforms: { ...G, uFig: { value: load(import.meta.env.BASE_URL + 'ads/figures.jpg') }, uLogo: { value: load(import.meta.env.BASE_URL + 'ads/logos.jpg') }, uHouse: { value: load(import.meta.env.BASE_URL + 'ads/house.jpg') } },
    vertexShader: adVert, fragmentShader: adFrag, side: THREE.DoubleSide,
  });
}

// items: {p, r, u, w, h, a, b, logo, c1, c2, seed, res, gain}
export function buildAds(items) {
  const n = items.length;
  const geo = PLANE.clone();
  const tile = new Float32Array(n * 4), c1 = new Float32Array(n * 3), c2 = new Float32Array(n * 3), par = new Float32Array(n * 4);
  const mesh = new THREE.InstancedMesh(geo, adMaterial, n);
  items.forEach((it, i) => {
    _n.crossVectors(it.r, it.u);
    _m.makeBasis(it.r.clone().multiplyScalar(it.w), it.u.clone().multiplyScalar(it.h), _n);
    _m.setPosition(it.p);
    mesh.setMatrixAt(i, _m);
    tile.set([it.a, it.b, it.house ? 2 : it.logo ? 1 : 0, 0], i * 4);
    c1.set([it.c1.r, it.c1.g, it.c1.b], i * 3);
    c2.set([it.c2.r, it.c2.g, it.c2.b], i * 3);
    par.set([it.seed, it.res || 64, it.h / it.w, it.gain || 1], i * 4);
  });
  geo.setAttribute('aTile', new THREE.InstancedBufferAttribute(tile, 4));
  geo.setAttribute('aC1', new THREE.InstancedBufferAttribute(c1, 3));
  geo.setAttribute('aC2', new THREE.InstancedBufferAttribute(c2, 3));
  geo.setAttribute('aParam', new THREE.InstancedBufferAttribute(par, 4));
  mesh.frustumCulled = false;
  return mesh;
}

const _m = new THREE.Matrix4();
const _n = new THREE.Vector3();

// items: {p:Vector3 (local centre), r:Vector3 unit right, u:Vector3 unit up, w, h, rect:[4], c1:Color, c2:Color, seed, mode, rep, gain}
export function buildSigns(items) {
  const n = items.length;
  const geo = PLANE.clone();
  const rect = new Float32Array(n * 4), c1 = new Float32Array(n * 3), c2 = new Float32Array(n * 3), par = new Float32Array(n * 4);
  const mesh = new THREE.InstancedMesh(geo, material, n);
  items.forEach((it, i) => {
    _n.crossVectors(it.r, it.u);
    _m.makeBasis(it.r.clone().multiplyScalar(it.w), it.u.clone().multiplyScalar(it.h), _n);
    _m.setPosition(it.p);
    mesh.setMatrixAt(i, _m);
    rect.set(it.rect, i * 4);
    c1.set([it.c1.r, it.c1.g, it.c1.b], i * 3);
    c2.set([it.c2.r, it.c2.g, it.c2.b], i * 3);
    par.set([it.seed, it.mode, it.rep || 1, it.gain || 1], i * 4);
  });
  geo.setAttribute('aRect', new THREE.InstancedBufferAttribute(rect, 4));
  geo.setAttribute('aC1', new THREE.InstancedBufferAttribute(c1, 3));
  geo.setAttribute('aC2', new THREE.InstancedBufferAttribute(c2, 3));
  geo.setAttribute('aParam', new THREE.InstancedBufferAttribute(par, 4));
  mesh.frustumCulled = false;
  return mesh;
}

// ---- light in the air: every sign hangs a soft ball of its own colour in the smog around it
const haloVert = /* glsl */ `
attribute vec3 aCol; attribute vec2 aSize;
varying vec2 vUv; varying vec3 vCol; varying vec3 vView;
void main(){
  vUv = uv; vCol = aCol;
  vec4 mv = modelViewMatrix * instanceMatrix * vec4(0., 0., 0., 1.);
  float d = length(mv.xyz);
  mv.xyz -= mv.xyz / d * min(max(aSize.x, aSize.y) * .35, d * .3);   // lean toward the eye, clear of the wall behind
  mv.xy += position.xy * aSize;
  vView = mv.xyz;
  gl_Position = projectionMatrix * mv;
}`;
const haloFrag = /* glsl */ `
${COMMON}
varying vec2 vUv; varying vec3 vCol; varying vec3 vView;
void main(){
  vec2 p = (vUv - .5) * 2.;
  float r2 = dot(p, p);
  float a = max(exp(-r2 * 3.4) - .033, 0.);
  float d = length(vView);
  float wy = cameraPosition.y + (transpose(mat3(viewMatrix)) * vView).y;
  float tau = fogTau(d, wy);
  float scatter = (1. - exp(-tau * 2.6)) * exp(-tau * .8) * (.55 + .45 * uRain);
  gl_FragColor = vec4(vCol * a * scatter * .5 * smoothstep(6., 30., d) * (1. - unborn(vView)), 1.);
}`;
let haloMat = null;
// items: {p:Vector3 (local centre), w, h, col:[r,g,b]}
export function buildHalos(items, reach) {
  haloMat ??= new THREE.ShaderMaterial({ uniforms: { ...G }, vertexShader: haloVert, fragmentShader: haloFrag, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true });
  const n = items.length;
  const geo = PLANE.clone();
  const col = new Float32Array(n * 3), size = new Float32Array(n * 2);
  const mesh = new THREE.InstancedMesh(geo, reach ? farTwin(haloMat, reach) : haloMat, n);
  items.forEach((it, i) => {
    _m.makeTranslation(it.p.x, it.p.y, it.p.z);
    mesh.setMatrixAt(i, _m);
    col.set(it.col, i * 3);
    const pad = Math.max(it.w, it.h) * 1.5 + 8;
    size.set([it.w + pad, it.h + pad], i * 2);
  });
  geo.setAttribute('aCol', new THREE.InstancedBufferAttribute(col, 3));
  geo.setAttribute('aSize', new THREE.InstancedBufferAttribute(size, 2));
  mesh.frustumCulled = false;
  mesh.renderOrder = 3;
  return mesh;
}
