import * as THREE from 'three';
import { G, COMMON, CLOUD_TOP } from './glsl.js';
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
  gl_FragColor = vec4(vCol * a * a * 2.6 * (1. - fogAmtK(d, cameraPosition.y + wd.y * d, .4)), 1.);
}`;

export class Megas {
  constructor(scene, track, seed, pxU, force) {
    this.force = force;
    this.scene = scene; this.track = track; this.seed = seed;
    this.live = new Map();
    this.box = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
    this.mat = new THREE.ShaderMaterial({ uniforms: { ...G }, vertexShader: mVert, fragmentShader: mFrag });
    this.tMat = new THREE.ShaderMaterial({ uniforms: { ...G, uPx: pxU }, vertexShader: tVert, fragmentShader: tFrag, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true });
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
      dockY = h * 0.6;
    } else {
      // needles: a cluster of towers that go up through the cloud, tied together by bridges
      const n = 3 + Math.floor(rnd() * 3);
      let px = 0, pz = 0, ph = 0;
      for (let i = 0; i < n; i++) {
        const x = (rnd() - 0.5) * 620, z = (rnd() - 0.5) * 620, w = 150 + rnd() * 110, h = 720 + rnd() * 520;
        add(x, 0, z, w, h * 0.55, w, 0.82);
        add(x, h * 0.55, z, w * 0.82 * 0.8, h * 0.45, w * 0.82 * 0.8, 0.7);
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
    const k0 = Math.floor((S - 2600) / CELL), k1 = Math.floor((S + 4400) / CELL);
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
        float h0 = seaH(p), e = 40.;
        vNn = vec3(h0 - seaH(p + vec2(e, 0.)), e * .55, h0 - seaH(p + vec2(0., e)));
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
        vec2 p = vW.xz + vec2(uTime * 3., uTime * 1.3);
        float dist = length(vView);
        // fine billows on top of the swell the mesh carries, fading out with distance
        float fine = smoothstep(2600., 300., dist);
        vec2 q = p / 110.;
        float d0 = vnoise(q), dx = vnoise(q + vec2(.35, 0.)) - d0, dz = vnoise(q + vec2(0., .35)) - d0;
        vec3 n = normalize(vNn + vec3(-dx, 0., -dz) * 46. * fine);
        float h0 = vH + (d0 - .5) * 22. * fine;
        vec3 V = worldDir(vView);
        vec3 L = normalize(vec3(0., .16, -1.));
        float dawn = max(dot(n, L), 0.);
        float rim = pow(1. - max(dot(n, -V), 0.), 3.);
        vec3 col = vec3(.5, .56, .66) * (clearSky(n) * 1.6 + vec3(.006, .008, .013));
        col += vec3(.85, .3, .09) * (pow(dawn, 2.) * .22 + rim * dawn * .3);
        // the city burning through from below where the deck runs thin
        float thin = smoothstep(-90., -215., h0);
        float patchy = .35 + .65 * vnoise(p / 1300. + 40.);
        col += uCityGlow * thin * patchy * 2.6;
        vec2 fc = cameraPosition.xz + uFlashDir.xz * 1900.;
        col += vec3(.55, .66, 1.) * uFlash * exp(-dot(vW.xz - fc, vW.xz - fc) / 2.2e6) * (1.2 + thin);
        // wisps: the crests thin out against the sky
        col = mix(col, skyBase(V), fogAmt(dist, vW.y));
        gl_FragColor = vec4(col, 1.);
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(15000, 15000, 220, 220).rotateX(-Math.PI / 2), m);
  mesh.frustumCulled = false;
  mesh.visible = false;
  mesh.userData.u = m.uniforms;
  return mesh;
}
