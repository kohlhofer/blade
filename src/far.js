import * as THREE from 'three';
import { G, COMMON, CLOUD_TOP, REACH, farTwin } from './glsl.js';
import { hashI, mulberry } from './util.js';

// The far scale: structures the size of districts standing out in the haze, the traffic that
// feeds them, and the top of the cloud deck for the rare minutes spent above it.

const mVert = /* glsl */ `
attribute vec3 aSize; attribute float aTaper; attribute vec2 aSeed;
varying vec3 vL; varying vec3 vN; varying vec3 vView; varying vec3 vSize; varying vec2 vSeed;
void main(){
  vSize = aSize; vSeed = aSeed; vN = normal;
  vec3 p = position;
  p.xz *= mix(1., aTaper, p.y);
  vL = p * aSize;
  vec4 mv = modelViewMatrix * instanceMatrix * vec4(p, 1.);
  vView = mv.xyz;
  gl_Position = projectionMatrix * mv;
}`;
const mFrag = /* glsl */ `
${COMMON}
varying vec3 vL; varying vec3 vN; varying vec3 vView; varying vec3 vSize; varying vec2 vSeed;
void main(){
  float seed = vSeed.x;
  vec3 N = normalize(vN);
  float wy = vL.y;
  vec3 col; vec3 em = vec3(0.);
  if (vSeed.y > .5) {
    col = vec3(0.);
    em = vec3(1., .1, .05) * (1.5 + 3.5 * smoothstep(.6, 1., sin(uTime * 1.6 + seed * 40.)));
  } else {
    vec2 fuv = abs(N.x) > .5 ? vec2(vL.z, vL.y) : vec2(vL.x, vL.y);
    float face = abs(N.x) > .5 ? 3.1 : 7.7;
    vec3 light = skyBase(N) * 2.3 + uFogGlow * (1.3 * exp(-max(wy, 0.) / 240.) + .22);
    light += uFlash * vec3(.5, .6, .9) * (.3 + 1.2 * max(dot(N, uFlashDir), 0.));
    vec3 alb = vec3(.05, .047, .043) * (.6 + .6 * fbm(fuv * .006 + seed));
    col = alb * light;
    if (abs(N.y) < .5) {
      // whole strata of lit floors, broken into blocks; from this far only the pattern reads
      float strata = step(.5, hash11(floor(fuv.y / 64.) + seed * 7. + face));
      float fl = floor(fuv.y / 13.), bay = floor(fuv.x / 21.);
      float lit = step(.52, hash21(vec2(bay, fl) + seed * 3. + face));
      float row = smoothstep(.5, .4, abs(fract(fuv.y / 13.) - .5) * 2.);
      float pane = .55 + .45 * step(.3, fract(fuv.x / 5.2));
      float aa = smoothstep(.2, .7, fwidth(fuv.y) / 13.);
      float w = mix(lit * row * pane, .22, aa) * (.12 + .88 * strata);
      vec3 wc = mix(vec3(1., .6, .26), vec3(.7, .85, 1.), step(.86, hash11(bay + fl * 3.7 + seed)));
      em += wc * w * 1.5;
      // light trenches cut the full height of the face
      float tr = fuv.x / 150. + seed;
      float trench = smoothstep(.035, .01, abs(fract(tr) - .5)) * step(.35, hash11(floor(tr) + seed * 5. + face));
      em += vec3(1., .55, .22) * trench * (1.2 + .8 * sin(fuv.y * .04 - uTime * .7 + seed * 9.));
    }
  }
  float fk = mix(1., .72, clamp(dot(em, vec3(.4)), 0., 1.));
  gl_FragColor = vec4(applyFogK(col + em, vView, fk, .3), 1.);
}`;

const tVert = /* glsl */ `
uniform float uTime; uniform float uPx;
attribute vec3 aB; attribute vec4 aP;
varying vec3 vCol; varying vec3 vView;
void main(){
  vec3 p = position + aB * fract(aP.x + uTime * aP.y);
  vCol = aP.w > .5 ? vec3(1., .1, .05) : vec3(1., .93, .8);
  vec4 mv = modelViewMatrix * vec4(p, 1.);
  vView = mv.xyz;
  gl_Position = projectionMatrix * mv;
  gl_PointSize = clamp(aP.z * uPx / max(-mv.z, 1.), 1.3, 7.);
}`;
const tFrag = /* glsl */ `
${COMMON}
varying vec3 vCol; varying vec3 vView;
void main(){
  float a = smoothstep(.5, .0, length(gl_PointCoord - .5));
  float d = length(vView);
  vec3 wd = worldDir(vView);
  gl_FragColor = vec4(vCol * a * a * 2.6 * (1. - fogAmtK(d, cameraPosition.y + wd.y * d, .4)) * (1. - unborn(vView)), 1.);
}`;

export class Megas {
  constructor(scene, track, seed, pxU, force) {
    this.force = force;
    this.scene = scene; this.track = track; this.seed = seed;
    this.live = new Map();
    this.box = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
    this.mat = new THREE.ShaderMaterial({ uniforms: { ...G, uReach: REACH.mega }, vertexShader: mVert, fragmentShader: mFrag });
    this.tMat = new THREE.ShaderMaterial({ uniforms: { ...G, uPx: pxU, uReach: REACH.mega }, vertexShader: tVert, fragmentShader: tFrag, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true });
  }

  build(k, side) {
    const { track, seed } = this;
    const id = k * 2 + (side > 0 ? 1 : 0);
    const rnd = mulberry(hashI(id, seed, 9091) * 4294967296);
    if (rnd() > 0.6 && !this.force) return null;
    const s = (k + 0.15 + 0.7 * rnd()) * CELL;
    const o = track.at(Math.max(s, 0));
    const lat = this.force ? 1300 : 1250 + rnd() * 1500;
    const cx = o.x + Math.cos(o.yaw) * side * lat, cz = o.z + Math.sin(o.yaw) * side * lat;
    const B = [];
    const add = (x, y, z, w, h, d, taper = 1, kind = 0) => B.push({ x, y, z, w, h, d, taper, kind });
    const type = Math.floor(rnd() * 3);
    let dockY = 300;
    if (type === 0) {
      // the pyramid: a truncated mass with buttress towers leaning on its faces and a temple on top
      const w = 900 + rnd() * 500, h = 520 + rnd() * 260, tp = 0.26 + rnd() * 0.1;
      add(0, 0, 0, w, h, w, tp);
      add(0, h, 0, w * tp * 0.8, 46, w * tp * 0.8, 0.9);
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) add(sx * w * 0.3, 0, sz * w * 0.3, w * 0.17, h * 0.72, w * 0.17, 0.5);
      // terraces cut round it, and a ramp of blocks up the middle of each face
      const at = (t) => w * (1 + (tp - 1) * t);
      for (const t of [0.22, 0.42, 0.6, 0.78]) add(0, h * t, 0, at(t) + 26, 11, at(t) + 26);
      for (let k = 0; k < 6; k++) { const t = k / 6, o = at(t) / 2 - 30; for (const sg of [-1, 1]) { add(sg * o, h * t, 0, 90, h * 0.13, w * 0.12, 0.9); add(0, h * t, sg * o, w * 0.12, h * 0.13, 90, 0.9); } }
      for (const sx of [-1, 1]) { add(sx * w * tp * 0.3, h + 46, 0, 9, 120 + rnd() * 80, 9, 0.3); add(sx * w * tp * 0.3, h + 170 + rnd() * 70, 0, 12, 12, 12, 1, 1); }
      dockY = h * 0.45;
    } else if (type === 1) {
      // the wall: an arcology a kilometre long, finned and stepped
      const w = 1100 + rnd() * 700, h = 480 + rnd() * 240, d = 220 + rnd() * 120;
      const alongZ = rnd() < 0.6;
      const A = (x, y, z, ww, hh, dd, t, kd) => (alongZ ? add(z, y, x, dd, hh, ww, t, kd) : add(x, y, z, ww, hh, dd, t, kd));
      A(0, 0, 0, w, h, d, 1);
      A(0, h, 0, w * 0.7, 70, d * 0.7, 1);
      A(w * 0.12, h + 70, 0, w * 0.3, 60, d * 0.5, 1);
      const n = 5 + Math.floor(rnd() * 4);
      for (let i = 0; i < n; i++) A((i / (n - 1) - 0.5) * w * 0.94, 0, 0, 34, h + 40, d + 70, 0.8);
      for (const sx of [-1, 1]) A(sx * w * 0.47, h + 44, 0, 12, 12, 12, 1, 1);
      // a skyline of its own along the ridge, and docks hung off the face
      for (let i = 0; i < 9; i++) { const u = (i / 8 - 0.5) * w * 0.66; A(u, h + 60, (rnd() - 0.5) * d * 0.3, 26 + rnd() * 50, 30 + rnd() * 120, 40 + rnd() * 40, 0.8 + rnd() * 0.2); }
      for (let i = 0; i < 6; i++) A((rnd() - 0.5) * w * 0.8, h * (0.25 + rnd() * 0.5), 0, 60 + rnd() * 90, 22, d + 90 + rnd() * 90);
      dockY = h * 0.6;
    } else {
      // needles: a cluster of towers that go up through the cloud, tied together by bridges
      const n = 3 + Math.floor(rnd() * 3);
      let px = 0, pz = 0, ph = 0;
      for (let i = 0; i < n; i++) {
        const x = (rnd() - 0.5) * 620, z = (rnd() - 0.5) * 620, w = 150 + rnd() * 110, h = 720 + rnd() * 520;
        add(x, 0, z, w, h * 0.55, w, 0.82);
        add(x, h * 0.55, z, w * 0.82 * 0.8, h * 0.45, w * 0.82 * 0.8, 0.7);
        for (const t of [0.18, 0.36]) add(x, h * t, z, w * (1.12 - 0.33 * t), 14, w * (1.12 - 0.33 * t));
        for (const sx of [-1, 1]) for (const sz of [-1, 1]) add(x + sx * w * 0.36, h * 0.55, z + sz * w * 0.36, w * 0.14, 60 + rnd() * 60, w * 0.14, 0.4);
        add(x, h * 0.8, z, w * 0.72, 18, w * 0.72); add(x, h, z, w * 0.3, 34, w * 0.3, 0.6);
        add(x, h, z, 8, 90, 8, 0.3);
        add(x, h + 90, z, 12, 12, 12, 1, 1);
        if (i) { const by = Math.min(h, ph) * (0.3 + rnd() * 0.3), dx = x - px, dz = z - pz; if (Math.abs(dx) > Math.abs(dz)) add((x + px) / 2, by, (z + pz) / 2, Math.abs(dx), 26, 30); else add((x + px) / 2, by, (z + pz) / 2, 30, 26, Math.abs(dz)); }
        px = x; pz = z; ph = h;
      }
      dockY = 380;
    }
    const n = B.length;
    const geo = this.box.clone();
    const size = new Float32Array(n * 3), tap = new Float32Array(n), sd = new Float32Array(n * 2);
    const im = new THREE.InstancedMesh(geo, this.mat, n);
    const m = new THREE.Matrix4(), bs = rnd() * 50;
    B.forEach((b, i) => {
      m.makeScale(b.w, b.h, b.d); m.setPosition(b.x, b.y, b.z); im.setMatrixAt(i, m);
      size.set([b.w, b.h, b.d], i * 3); tap[i] = b.taper; sd.set([bs + i * 0.37, b.kind], i * 2);
    });
    geo.setAttribute('aSize', new THREE.InstancedBufferAttribute(size, 3));
    geo.setAttribute('aTaper', new THREE.InstancedBufferAttribute(tap, 1));
    geo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(sd, 2));
    im.frustumCulled = false;
    const g = new THREE.Group();
    g.position.set(cx, 0, cz);
    g.add(im);
    const banks = cloudBanks(B, 0, REACH.mega);
    if (banks) g.add(banks);

    // traffic: lanes of lights running in from over the road, at several heights
    const lanes = 2 + Math.floor(rnd() * 3), pos = [], bb = [], pp = [];
    for (let l = 0; l < lanes; l++) {
      const s2 = s + (rnd() - 0.5) * 2600, o2 = track.at(Math.max(s2, 0));
      const la = -side * (80 + rnd() * 700);
      const ax = o2.x + Math.cos(o2.yaw) * la - cx, az = o2.z + Math.sin(o2.yaw) * la - cz, ay = o2.y + 60 + rnd() * 260;
      const ex = (rnd() - 0.5) * 300, ez = (rnd() - 0.5) * 300, ey = dockY + (rnd() - 0.5) * 120;
      const L = Math.hypot(ex - ax, ey - ay, ez - az), cnt = Math.floor(L / (38 + rnd() * 50)), v = (30 + rnd() * 40) / L;
      for (let i = 0; i < cnt; i++) {
        const back = rnd() < 0.5;
        const jx = (rnd() - 0.5) * 14 + (back ? 16 : 0), jy = (rnd() - 0.5) * 8;
        pos.push(back ? ex + jx : ax + jx, (back ? ey : ay) + jy, back ? ez : az);
        bb.push((ex - ax) * (back ? -1 : 1), (ey - ay) * (back ? -1 : 1), (ez - az) * (back ? -1 : 1));
        pp.push(rnd(), v, 6 + rnd() * 5, back ? 1 : 0);
      }
    }
    if (pos.length) {
      const pg = new THREE.BufferGeometry();
      pg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      pg.setAttribute('aB', new THREE.Float32BufferAttribute(bb, 3));
      pg.setAttribute('aP', new THREE.Float32BufferAttribute(pp, 4));
      const pts = new THREE.Points(pg, this.tMat);
      pts.frustumCulled = false;
      g.add(pts);
    }
    this.scene.add(g);
    return g;
  }

  update(S) {
    const k0 = Math.floor((S - 2600) / CELL), k1 = Math.floor((S + 4400) / CELL) + 1;   // a cell early: they are vast, and seen from far off
    for (let k = Math.max(k0, 0); k <= k1; k++) for (const side of [-1, 1]) {
      const id = k * 2 + (side > 0 ? 1 : 0);
      if (!this.live.has(id)) this.live.set(id, this.build(k, side));
    }
    for (const [id, g] of this.live) {
      const k = Math.floor(id / 2);
      if (k < k0 || k > k1) {
        if (g) { g.traverse((o) => { if (o.geometry) o.geometry.dispose(); }); this.scene.remove(g); }
        this.live.delete(id);
      }
    }
  }
}
const CELL = 2300;

// ---- banks of cloud drawn up around whatever comes through the deck
const bankMat = new THREE.ShaderMaterial({
  uniforms: { ...G }, transparent: true, depthWrite: false,
  vertexShader: /* glsl */ `
    ${COMMON}
    attribute vec4 aC; attribute vec4 aS; // centre x, z, size, tower top; tower x, z, seed, lift
    varying vec2 vQ; varying vec3 vView; varying vec2 vXZ; varying float vSeed; varying float vA; varying float vIn; varying float vUp;
    void main(){
      vec4 w = modelMatrix * vec4(aC.x, 0., aC.y, 1.);
      vec3 t = (modelMatrix * vec4(aS.x, aC.w, aS.y, 1.)).xyz;
      float a = uTime * .02 * (fract(aS.z * 7.) - .5);
      w.xz = t.xz + mat2(cos(a), -sin(a), sin(a), cos(a)) * (w.xz - t.xz);
      float sea = 700. + seaH(w.xz);
      w.y = sea + aS.w * aC.z + sin(uTime * .16 + aS.z * 40.) * aC.z * .04;
      vXZ = w.xz; vSeed = aS.z; vQ = position.xy;
      vec4 mv = viewMatrix * w;
      float d = length(mv.xyz);
      vIn = exp(-length(w.xz - t.xz) / aC.z);
      vA = (1. - unborn(mv.xyz)) * uClear * smoothstep(sea - 10., sea + 60., t.y) * smoothstep(60., 320., d) * smoothstep(5200., 3600., d);
      // each puff is wholly before or behind its tower, never through it; one drifting past the side fades across
      vec2 away = normalize(t.xz - cameraPosition.xz), off = w.xz - t.xz;
      float f = -dot(away, off) / max(length(off), 1.);
      vA *= smoothstep(.04, .4, abs(f));
      vec2 o = position.xy * aC.z * vec2(1., .5) * step(.001, vA);
      mv.xy += o;
      vUp = w.y - sea + viewMatrix[1][0] * o.x + viewMatrix[1][1] * o.y;
      vView = mv.xyz;
      gl_Position = projectionMatrix * mv;
      vec4 z = projectionMatrix * vec4(mv.xy, min(mv.z + sign(f) * aC.z * .9, -20.), 1.);
      gl_Position.z = z.z / z.w * gl_Position.w;
    }`,
  fragmentShader: /* glsl */ `
    ${COMMON}
    varying vec2 vQ; varying vec3 vView; varying vec2 vXZ; varying float vSeed; varying float vA; varying float vIn; varying float vUp;
    void main(){
      float r = length(vQ);
      if (r > 1. || vA < .004) discard;
      vec2 q = vQ * vec2(2.2, 1.5) + vSeed * 60. + vec2(uTime * .02, -uTime * .015);
      float n = fbm(q + fbm(q * 1.3 + 5.) * .8);
      float a = smoothstep(0., .95, (1. - r * r) * 1.15 - (1. - n) * .7) * .85 * vA * smoothstep(-6., 42., vUp);
      float h = seaH(vXZ);
      // the crown of each bank catches the sky, its foot is the deck itself
      vec3 slope = mix(seaSlope(vXZ, h), vec3(vQ.x * 22., 22., -10.), .35 * smoothstep(-.2, .7, vQ.y));
      vec3 col = seaShade(vXZ, h, slope, worldDir(vView), length(vView));
      float crown = smoothstep(-.35, .75, vQ.y + (n - .5) * .8);
      col = mix(col, col * 1.5 + clearSky(normalize(vec3(vQ.x * .5, .12, -1.))) * .1, crown);
      // windows buried in the cloud light it from inside
      col += vec3(1., .55, .22) * .05 * vIn * n * (.6 + .4 * sin(vSeed * 90.));
      gl_FragColor = vec4(col, a);
    }`,
});
// parts are boxes standing at x, y, z in a group whose origin is at height oy; null when none reaches the deck
export function cloudBanks(parts, oy = 0, reach = null) {
  const T = [];
  for (const p of [...parts].sort((a, b) => b.w - a.w)) {
    const top = p.y + p.h;
    if (top + oy < CLOUD_TOP - 60 || p.y + oy > CLOUD_TOP - 40 || p.w < 9) continue;
    const near = T.find((t) => Math.hypot(t.x - p.x, t.z - p.z) < (t.w + p.w) * 0.4);
    if (near) near.top = Math.max(near.top, top); else T.push({ x: p.x, z: p.z, w: Math.max(p.w, p.d), top });
  }
  if (!T.length) return null;
  const c = [], s = [];
  for (const t of T) {
    const n = 11, h = Math.abs(Math.sin(t.x * 12.9898 + t.z * 78.233) * 43758.5453) % 1;
    for (let i = 0; i < n; i++) {
      const u = (h * 17 + i * 0.618) % 1, a = ((i + u * 0.7) / n) * Math.PI * 2, far = i % 3 === 2, r = t.w * (far ? 1.2 + 0.9 * u : 0.4 + 0.5 * u), size = Math.min(t.w, 170) * (far ? 1.5 : 1.0 + 0.8 * ((u * 5.3) % 1)) + 45;
      c.push(t.x + Math.cos(a) * r, t.z + Math.sin(a) * r, size, t.top); s.push(t.x, t.z, u, far ? -0.02 : 0.02 + 0.24 * ((u * 9.1) % 1));
    }
  }
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
  g.setAttribute('aC', new THREE.InstancedBufferAttribute(new Float32Array(c), 4)); g.setAttribute('aS', new THREE.InstancedBufferAttribute(new Float32Array(s), 4));
  g.instanceCount = c.length / 4;
  const m = new THREE.Mesh(g, reach ? farTwin(bankMat, reach) : bankMat);
  m.frustumCulled = false; m.renderOrder = -1;
  return m;
}

// ---- the top of the cloud deck
export function makeCloudSea() {
  const H = '';
  const m = new THREE.ShaderMaterial({
    uniforms: { ...G },
    vertexShader: /* glsl */ `
      ${COMMON}
      ${H}
      varying vec3 vW; varying vec3 vView; varying vec3 vNn; varying float vH;
      void main(){
        vec4 w = modelMatrix * vec4(position, 1.);
        vec2 p = w.xz;
        float h0 = seaH(p);
        vNn = seaSlope(p, h0);
        vH = h0;
        w.y = ${CLOUD_TOP}. + h0;
        vW = w.xyz;
        vec4 mv = viewMatrix * w;
        vView = mv.xyz;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      ${COMMON}
      varying vec3 vW; varying vec3 vView; varying vec3 vNn; varying float vH;
      void main(){
        vec3 col = seaShade(vW.xz, vH, vNn, worldDir(vView), length(vView));
        gl_FragColor = vec4(col, 1.);
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(15000, 15000, 220, 220).rotateX(-Math.PI / 2), m);
  mesh.frustumCulled = false;
  mesh.visible = false;
  mesh.userData.u = m.uniforms;
  return mesh;
}
