import * as THREE from 'three';
import { G, COMMON, farTwin } from './glsl.js';

// Flare stacks: a braced flue with galleries and a burner crown, a flame that never goes out, and the smoke it
// drags downwind. Built from the same parts as everything else (massing.js), so streets and islands share them.
const RED = [1, 0.1, 0.05], HOT = [1, 0.38, 0.08], AMBER = [0.8, 0.44, 0.17];

// adds a stack to M standing at x, y, z; returns where its fire burns
export function flareStack(M, x, y, z, r, h) {
  const c = (a, k, yy) => [x + Math.cos(a) * k, yy, z + Math.sin(a) * k];
  M.cyl(x, y, z, r * 1.5, h * 0.05, { taper: 0.75 });
  M.cyl(x, y, z, r, h * 0.62, { taper: 0.74 });
  M.cyl(x, y + h * 0.62, z, r * 0.66, h * 0.33, { taper: 0.86 });
  // three legs lean in on it, laced together
  const top = y + h * 0.7, bays = Math.max(3, Math.min(8, Math.round(h / (r * 7))));
  const leg = (k, t) => c((k / 3) * 6.28319 + 0.5, r * (3 - 1.95 * t), y + (top - y) * t);
  for (let k = 0; k < 3; k++) {
    M.beam(leg(k, 0), leg(k, 1), r * 0.2);
    for (let b = 0; b < bays; b++) {
      const t0 = b / bays, t1 = (b + 1) / bays;
      M.beam(leg(k, t0), leg((k + 1) % 3, t1), r * 0.1);
      M.beam(leg(k, t1), leg((k + 1) % 3, t1), r * 0.1);
    }
  }
  // galleries, with a lamp to each quarter
  for (const t of [0.36, 0.7, 0.9]) {
    const g = r * (t < 0.6 ? 1.75 : 1.4), gy = y + h * t;
    M.cyl(x, gy, z, g, r * 0.12); M.cyl(x, gy + r * 0.5, z, g * 1.01, r * 0.06);
    for (let k = 0; k < 4; k++) { const p = c(k * 1.5708 + t * 9, g, gy + r * 0.56); M.lamp(p[0], p[1], p[2], r * 0.18, r * 0.18, r * 0.18, k % 2 ? AMBER : RED); }
  }
  // the gas main climbing it, a windbreak, and a crown of burner pipes
  for (const a of [2.2, 2.6]) M.beam(c(a, r * 1.12, y), c(a, r * 0.78, y + h * 0.94), r * 0.16);
  M.cyl(x, y + h * 0.95, z, r * 0.62, h * 0.03, { taper: 1.5 }); M.cyl(x, y + h * 0.98, z, r * 0.95, h * 0.015);
  for (let k = 0; k < 8; k++) { const a = (k / 8) * 6.28319; M.beam(c(a, r * 0.6, y + h * 0.97), c(a, r * 0.98, y + h + r * 0.5), r * 0.13); }
  M.lamp(x, y + h * 0.995, z, r * 1.2, r * 0.15, r * 1.2, HOT, { g: 'cyl' });
  return { x, y: y + h + r * 0.2, z };
}

const vert = /* glsl */ `
attribute vec4 aFire; attribute float aSeed; // where, and how big
varying vec2 vP; varying vec3 vView; varying float vSeed;
void main(){
  vP = vec2(position.x * 1.5, position.y * 1.7 - .12); vSeed = aSeed;
  vec4 w = modelMatrix * vec4(aFire.xyz, 1.);
  vec3 to = w.xyz - cameraPosition;
  vec3 r = normalize(cross(to, vec3(0., 1., 0.)) + vec3(1e-4, 0., 0.));
  w.xyz += (r * vP.x + vec3(0., 1., 0.) * vP.y) * aFire.w;
  vec4 mv = viewMatrix * w; vView = mv.xyz;
  gl_Position = projectionMatrix * mv;
}`;
const frag = /* glsl */ `
${COMMON}
varying vec2 vP; varying vec3 vView; varying float vSeed;
void main(){
  float t = uTime, y = vP.y, sd = vSeed * 60.;
  // the wind leans everything the same way, more the higher it gets
  float x = vP.x - (.13 + .04 * sin(t * .37 + sd)) * max(y, 0.) * (1. + y);
  // gas comes in surges
  float surge = pow(max(sin(t * (.7 + .3 * vSeed) + sd), 0.), 5.);
  float tall = .4 * (.8 + .3 * vnoise(vec2(t * 1.3, sd))) * (1. + .6 * surge);
  float u = max(y, 0.) / tall;
  float n1 = fbm(vec2(x * 6., y * 4.5 - t * 2.1) + sd), n2 = fbm(vec2(x * 15., y * 9. - t * 3.6) + sd + n1 * 1.4);
  float curl = (n1 - .47) * .34 * smoothstep(0., .5, u);
  float wide = .085 * (1. + .7 * surge) * (.5 + 1.5 * smoothstep(0., .4, u)) * (1. - .75 * smoothstep(.45, 1.2, u));
  float body = smoothstep(1., .1, abs(x + curl) / wide + (n2 - .47) * 1.1) * smoothstep(1.2, .45, u + (n2 - .47) * 1.5) * smoothstep(-.02, .015, y);
  float heat = body * (.55 + .8 * n2) * (1.15 - .5 * u);
  vec3 fire = mix(vec3(.55, .04, .0), vec3(1., .3, .04), smoothstep(.08, .45, heat));
  fire = mix(fire, vec3(1., .82, .45), smoothstep(.5, .95, heat)) * heat * 5.;
  // sparks torn off and carried up
  vec2 q = vec2(x * 26., y * 15. - t * 5.), id = floor(q);
  fire += vec3(1., .45, .1) * step(.965, hash21(id + floor(sd))) * smoothstep(.32, .0, length(fract(q) - .5)) * smoothstep(1.1, .3, y) * smoothstep(.1, .3, y) * smoothstep(.22, .05, abs(x)) * 3.;
  float r = length(vec2(vP.x, y - tall * .4));
  float edge = smoothstep(.75, .5, abs(vP.x)) * smoothstep(-.12, .02, y) * smoothstep(1.58, 1.1, y);
  fire += vec3(1., .33, .07) * (exp(-r * 6.) * .5 + exp(-r * 2.6) * .07) * (.8 + .5 * surge) * edge;
  // smoke: rolls out of the flame, lit from beneath, thinning as it goes
  float s1 = fbm(vec2(x * 3.4, y * 2.6 - t * .5) + sd + 7.), s2 = fbm(vec2(x * 8., y * 6. - t * .85) + s1 * 2.);
  float sw = .05 + .27 * max(y, 0.);
  float a = smoothstep(1., .25, abs(x + (s1 - .47) * .3) / sw + (s2 - .47) * 1.1) * smoothstep(.12, .42, y) * smoothstep(1.55, .7, y + (s1 - .47) * .5) * .82;
  a *= smoothstep(.75, .6, abs(vP.x));
  vec3 V = worldDir(vView);
  vec3 smoke = vec3(.016, .014, .014) + skyBase(vec3(V.x, .25, V.z)) * (.25 + .4 * s2);
  smoke += vec3(1., .3, .06) * exp(-max(y - tall * .5, 0.) * 4.2) * (.12 + .5 * smoothstep(.35, .7, s2)) * (.8 + .6 * surge);
  smoke = applyFog(smoke, vView, 1.);
  float far = exp(-length(vView) * uFogDensity * uAboveK * .4) * through(length(vView)) * (1. - unborn(vView));
  a *= far;
  gl_FragColor = vec4(fire * far + smoke * a * (1. - clamp(body, 0., 1.)), a * (1. - clamp(heat, 0., 1.) * .5));
}`;
export const fireMat = new THREE.ShaderMaterial({
  uniforms: { ...G }, vertexShader: vert, fragmentShader: frag, transparent: true, depthWrite: false,
  blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
});
// fires: [{x, y, z, size, seed}], size being roughly how far the smoke reaches
export function buildFires(fires, reach) {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
  g.setAttribute('aFire', new THREE.InstancedBufferAttribute(new Float32Array(fires.flatMap((f) => [f.x, f.y, f.z, f.size])), 4));
  g.setAttribute('aSeed', new THREE.InstancedBufferAttribute(new Float32Array(fires.map((f) => f.seed)), 1));
  g.instanceCount = fires.length;
  const m = new THREE.Mesh(g, reach ? farTwin(fireMat, reach) : fireMat);
  m.frustumCulled = false; m.renderOrder = 1;
  return m;
}
