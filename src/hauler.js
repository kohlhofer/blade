import * as THREE from 'three';
import { G, COMMON } from './glsl.js';
import { newFrame } from './track.js';
import { mulberry } from './util.js';

// A freight hauler drifting through the blocks beside the route, floods blazing.
// It is the one hard light in the city: G.uLampPos / G.uLampCol light every surface that faces it.
const hullVert = /* glsl */ `
attribute float aMat; varying float vMat; varying vec3 vP; varying vec3 vN; varying vec3 vView;
void main(){ vMat = aMat; vP = position; vN = normalize(mat3(modelMatrix) * normal); vec4 mv = modelViewMatrix * vec4(position, 1.); vView = mv.xyz; gl_Position = projectionMatrix * mv; }`;
const hullFrag = /* glsl */ `
${COMMON}
uniform vec3 uCol;
varying float vMat; varying vec3 vP; varying vec3 vN; varying vec3 vView;
void main(){
  vec3 N = normalize(vN);
  float rib = smoothstep(.1, .0, abs(fract(vP.z * .25) - .5) - .42);
  vec3 base = vec3(.05, .048, .045) * (.5 + .8 * fbm(vP.xz * .4 + vP.y)) * (1. - .5 * rib);
  vec3 col = base * (skyBase(N) * 2.5 + uFogGlow * .8);
  if (vMat > 3.5) col = vec3(.35, .75, 1.) * 5.;                                        // burners
  else if (vMat > 2.5) col = vec3(1., .66, .32) * 1.6 * step(.2, fract(vP.x * .55)) * step(.25, fract(vP.z * .5));   // bridge windows
  else if (vMat > 1.5) col = vec3(1., .12, .05) * (1. + step(.5, fract(uTime * .8)) * 2.);   // marker lamps
  else if (vMat > .5) col = uCol * 9.;                                                  // flood lenses
  gl_FragColor = vec4(applyFog(col, vView, 1.), 1.);
}`;
const bbVert = /* glsl */ `
uniform vec2 uSize; varying vec2 vUv; varying vec3 vView;
void main(){ vUv = uv; vec4 mv = modelViewMatrix * vec4(0., 0., 0., 1.); mv.xy += position.xy * uSize; vView = mv.xyz; gl_Position = projectionMatrix * mv; }`;
const flareFrag = /* glsl */ `
${COMMON}
uniform vec3 uCol; uniform float uGain;
varying vec2 vUv; varying vec3 vView;
void main(){
  vec2 d = vUv - .5;
  float r = length(d);
  float a = exp(-r * 26.) * 5. + exp(-r * 7.) * .5 + pow(max(1. - r * 2., 0.), 3.) * .12;
  a += exp(-abs(d.y) * 90.) * pow(max(1. - abs(d.x) * 2., 0.), 2.) * 1.2;   // anamorphic bar
  a *= smoothstep(.5, .3, r);
  float dist = length(vView);
  gl_FragColor = vec4(uCol * a * uGain * exp(-dist * uFogDensity * .35) * through(dist), 1.);
}`;
const coneVert = /* glsl */ `
varying vec2 vUv; varying vec3 vView; varying vec3 vN;
void main(){ vUv = uv; vN = normalMatrix * normal; vec4 mv = modelViewMatrix * vec4(position, 1.); vView = mv.xyz; gl_Position = projectionMatrix * mv; }`;
const coneFrag = /* glsl */ `
${COMMON}
uniform vec3 uCol; uniform float uGain;
varying vec2 vUv; varying vec3 vView; varying vec3 vN;
void main(){
  float f = pow(abs(dot(normalize(vN), normalize(vView))), 1.6);
  float a = f * pow(clamp(vUv.y, 0., 1.), 2.2) * (.75 + .25 * vnoise(vec2(vUv.x * 40., vUv.y * 6. - uTime * .6)));
  gl_FragColor = vec4(uCol * a * .22 * uGain * exp(-length(vView) * uFogDensity * .4) * through(length(vView)), 1.);
}`;

function hullGeo() {
  const parts = [], mats = [];
  const put = (g, m) => { parts.push(g.index ? g.toNonIndexed() : g); mats.push(m); };
  const add = (w, h, d, x, y, z, m) => put(new THREE.BoxGeometry(w, h, d).translate(x, y, z), m);
  const cyl = (r0, r1, len, x, y, z, m, n = 12) => put(new THREE.CylinderGeometry(r0, r1, len, n).rotateX(Math.PI / 2).translate(x, y, z), m);   // r0 aft, r1 forward
  // cab: a stepped bow, wraparound bridge, aerials
  add(16, 9, 12, 0, 2, -29, 0); add(14, 6, 3, 0, 0.5, -36, 0);
  add(13, 3.4, 9, 0, 8.2, -29, 0); add(13.3, 1.5, 9.3, 0, 8.5, -29, 3); add(14, 0.7, 10, 0, 10.2, -29, 0);
  add(4, 3, 4, 3, 12, -27, 0); add(0.4, 11, 0.4, -4, 15, -27, 0); add(3.4, 0.3, 0.3, -4, 17, -27, 0); add(0.8, 0.8, 0.8, -4, 20.6, -27, 2);
  add(4, 14, 4, 0, -3, -18, 0);            // spine
  // the load: containers in odd sizes, tanks lashed in between, one bay empty
  const load = [[18, 13, 15, 0], [15, 10, 15, -1.5], null, [18, 12, 15, 0]];
  load.forEach((c, i) => {
    const z = -8 + i * 17;
    if (!c) { for (const sx of [-1, 1]) { cyl(4.2, 4.2, 14, sx * 4.4, -1.6, z, 0, 14); for (const o of [-4, 4]) cyl(4.45, 4.45, 0.7, sx * 4.4, -1.6, z + o, 0, 14); } return; }
    const [w, h, d, y] = c;
    add(w, h, d, 0, y, z, 0);
    for (let k = -3; k <= 3; k++) for (const sx of [-1, 1]) add(0.5, h - 0.6, 0.7, sx * (w / 2 + 0.2), y, z + k * 2.2, 0);
    if (i % 3 === 0) add(w * 0.6, 1.4, d * 0.5, 1, y + h / 2 + 0.7, z, 0);
  });
  // gallows frames over the load
  for (const z of [-17, 0.5, 17.5, 35, 52]) { add(20.5, 1.1, 1.1, 0, 8.4, z, 0); for (const sx of [-1, 1]) add(1.1, 16, 1.1, sx * 10, 0.4, z, 0); }
  add(22, 3, 78, 0, -8, 12, 0);            // keel
  for (let k = 0; k < 9; k++) add(24, 1, 1.4, 0, -8.6, -24 + k * 9, 0);
  for (const sx of [-1, 1]) {
    // four turbines on stub wings, burning aft
    for (const z of [-20, 40]) {
      add(8, 1.4, 6, sx * 14, -6.5, z, 0);
      cyl(3.0, 3.7, 15, sx * 18.4, -6.5, z, 0, 14); cyl(3.9, 3.9, 1.6, sx * 18.4, -6.5, z - 6, 0, 14); cyl(3.4, 3.4, 1, sx * 18.4, -6.5, z + 2, 0, 14);
      cyl(2.2, 2.2, 0.4, sx * 18.4, -6.5, z + 7.6, 4, 14);
    }
    add(1, 1, 1, sx * 11, 9.4, 52, 2); add(1, 1, 1, sx * 8.2, 5, -37, 2); add(0.8, 0.8, 0.8, sx * 22.4, -6.5, -20, 2);
    add(1.2, 11, 9, sx * 9, 8, 50, 0);     // tail fins
  }
  for (const sx of [-1, 0, 1]) add(3, 2, 0.6, sx * 4.5, -1, -37.7, 1);  // nose floods
  for (let i = 0; i < 4; i++) for (const sx of [-1, 1]) add(0.6, 2, 3, sx * 11.2, -5.5, -8 + i * 17, 1); // flank floods
  const n = parts.reduce((a, g) => a + g.attributes.position.count, 0);
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), mat = new Float32Array(n);
  let o = 0;
  parts.forEach((g, i) => { pos.set(g.attributes.position.array, o * 3); nor.set(g.attributes.normal.array, o * 3); mat.fill(mats[i], o, o + g.attributes.position.count); o += g.attributes.position.count; g.dispose(); });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('aMat', new THREE.BufferAttribute(mat, 1));
  return g;
}

export class Hauler {
  constructor(scene, track, seed, force) {
    this.track = track;
    this.rnd = mulberry(seed ^ 0x51ed);
    this.F = newFrame();
    this.wait = force ? 1.5 : 8 + this.rnd() * 14;
    this.force = force;
    this.t = -1;
    const ADD = { blending: THREE.AdditiveBlending, depthWrite: false, transparent: true };
    this.u = { uCol: { value: new THREE.Color() }, uGain: { value: 0 }, uSize: { value: new THREE.Vector2(190, 190) } };
    this.group = new THREE.Group();
    this.reach = { value: new THREE.Vector2() };
    this.hull = new THREE.Mesh(hullGeo(), new THREE.ShaderMaterial({ uniforms: { ...G, uCol: this.u.uCol, uReach: this.reach }, vertexShader: hullVert, fragmentShader: hullFrag }));
    this.flare = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({ uniforms: { ...G, ...this.u }, vertexShader: bbVert, fragmentShader: flareFrag, ...ADD }));
    this.flare.position.set(0, -2, -39);
    const cg = new THREE.CylinderGeometry(4, 150, 520, 20, 1, true).translate(0, -260, 0);
    this.cone = new THREE.Mesh(cg, new THREE.ShaderMaterial({ uniforms: { ...G, ...this.u }, vertexShader: coneVert, fragmentShader: coneFrag, side: THREE.DoubleSide, ...ADD }));
    this.cone.position.copy(this.flare.position);
    this.group.add(this.hull, this.flare, this.cone);
    this.group.traverse((o) => { o.frustumCulled = false; });
    this.group.visible = false;
    scene.add(this.group);
    this.lamp = new THREE.Vector3();
    this.m = new THREE.Matrix4();
    this.tmp = new THREE.Vector3();
  }

  rel() { return this.t < 0 ? null : this._rel; }

  update(S, dt, tunnel) {
    const { rnd, F } = this;
    if (this.t < 0) {
      this.wait -= dt;
      G.uLampCol.value.setScalar(0);
      if (this.wait > 0 || tunnel > 0.01 || this.track.inTunnel(S - 200, S + 1600)) return;
      if (this.track.climbAt(S) > 0.5 || this.track.climbAt(S + 2400) > 0.5) return;   // the islands have that sky
      // a new run: oncoming or being overtaken, left or right, cold arc light or sodium
      this.t = 0;
      this.side = rnd() < 0.5 ? -1 : 1;
      this.lat = 95 + rnd() * 110;
      this.h = 14 + rnd() * 50;
      this.oncoming = rnd() < 0.4;
      this.s0 = S + (this.oncoming ? 1150 : 520);
      this.v = this.oncoming ? -38 - rnd() * 30 : 45 + rnd() * 25;   // its own speed along the route, m/s
      this.col = rnd() < 0.7 ? new THREE.Color(0.8, 0.9, 1.0) : new THREE.Color(1.0, 0.62, 0.28);
      this.bob = rnd() * 6.28;
      this.group.visible = true;
    }
    this.t += dt;
    const s = this.s0 + this.v * this.t;
    const rel = s - S;
    this._rel = rel;
    if (rel < -420 || this.t > 40) {
      this.t = -1; this.group.visible = false;
      this.wait = this.force ? 3 : 18 + rnd() * 30;
      G.uLampCol.value.setScalar(0);
      return;
    }
    this.track.frame(Math.max(s, S - 600), F);
    const g = this.group;
    g.position.copy(F.pos).addScaledVector(F.right, this.side * this.lat);
    g.position.y += this.h + Math.sin(this.t * 0.5 + this.bob) * 2.5;
    // nose along its travel, yawed in so the floods rake the road
    const dir = this.oncoming ? -1 : 1;
    this.tmp.copy(F.fwd).multiplyScalar(dir).addScaledVector(F.right, -this.side * 0.45); this.tmp.y = 0; this.tmp.normalize();
    this.m.lookAt(new THREE.Vector3(), this.tmp, THREE.Object3D.DEFAULT_UP);
    g.quaternion.setFromRotationMatrix(this.m);
    // the cone points along the nose and down a little
    this.cone.rotation.set(Math.PI / 2 - 0.12, 0, 0);
    // it sets out in plain sight, so the murk gives it up over a few seconds
    this.reach.value.set(200 + this.t * 330, 420 + this.t * 420);
    const fade = Math.min(1, this.t / 2.5) * Math.min(1, (rel + 420) / 150) * (1 - tunnel);
    const flick = 0.93 + 0.07 * Math.sin(this.t * 47) * Math.sin(this.t * 13.1);
    this.u.uCol.value.copy(this.col);
    this.u.uGain.value = fade * flick;
    this.flare.getWorldPosition(this.lamp);
    G.uLampPos.value.copy(this.lamp);
    G.uLampCol.value.copy(this.col).multiplyScalar(26 * fade * flick);
  }
}
