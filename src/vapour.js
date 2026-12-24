import * as THREE from 'three';
import { G, COMMON } from './glsl.js';

// What the city breathes out: white steam off the roof plant, coming in puffs, and here and there a dark smoke that
// hangs together for longer. One curved strip to a plume, turned to face you, leaning downwind in the world.
const ROWS = 6;
const vert = /* glsl */ `
uniform float uTime;
attribute vec4 aVent; attribute vec2 aKind; attribute vec3 aTint; // where and how far it reaches; seed, smoke; colour of the lights below
varying vec2 vP; varying vec3 vView; varying vec2 vKind; varying vec3 vTint;
void main(){
  vP = position.xy; vKind = aKind; vTint = aTint;
  vec4 w = modelMatrix * vec4(aVent.xyz, 1.);
  vec3 r = normalize(cross(w.xyz - cameraPosition, vec3(0., 1., 0.)) + vec3(1e-4, 0., 0.));
  float y = position.y, gust = .85 + .15 * sin(uTime * .31 + aKind.x * 40.);
  w.xyz += (r * position.x + vec3(0., y, 0.) + vec3(.9, 0., .44) * (.16 * y + .3 * y * y) * gust) * aVent.w;
  vec4 mv = viewMatrix * w; vView = mv.xyz;
  gl_Position = projectionMatrix * mv;
}`;
const frag = /* glsl */ `
${COMMON}
varying vec2 vP; varying vec3 vView; varying vec2 vKind; varying vec3 vTint;
void main(){
  float x = vP.x, y = vP.y, sd = vKind.x * 60., dark = vKind.y, dist = length(vView);
  float wide = mix(.035 + .2 * y, .05 + .25 * y, dark);
  if (abs(x) > wide * 1.9) discard;
  float t = uTime * mix(.42, .26, dark) * (.8 + .4 * vKind.x);
  float n1 = fbm(vec2(x * 5., y * 3.6 - t) + sd), n2 = fbm(vec2(x * 13., y * 8. - t * 1.9) + sd + n1 * 1.7);
  float a = smoothstep(1., .15, abs(x + (n1 - .47) * .5 * min(y * 2., 1.)) / wide + (n2 - .47) * 1.5);
  // it leaves in puffs, and is taken up by the air as it goes
  float puff = mix(.35 + .65 * smoothstep(.25, .6, vnoise(vec2(y * 3.2 - t * .9, sd))), 1., dark);
  a *= smoothstep(0., .05, y) * smoothstep(1., mix(.1, .35, dark), y + (n1 - .47) * .7) * puff * mix(.85, .88, dark);
  a *= smoothstep(.5, .42, abs(x)) * smoothstep(5., 32., dist);
  a *= exp(-dist * uFogDensity * uAboveK * .3) * through(dist) * (1. - unborn(vView));
  if (a < .004) discard;
  vec3 V = worldDir(vView);
  vec3 lit = skyBase(vec3(V.x, .2, V.z)) * 2. + uFogGlow * 2.2 * exp(-y * 1.6) + vec3(.06, .066, .078) + vTint * .8 * exp(-y * 3.5);
  lit += spill(vView, -V) * .9 + lampLight(vView, -V) * .3 + uFlash * vec3(.3, .36, .5);
  vec3 col = lit * (.3 + 1.5 * n2) * mix(1., .2, dark);
  gl_FragColor = vec4(applyFog(col, vView, 1.) * a, a);
}`;
const mat = new THREE.ShaderMaterial({
  uniforms: { ...G }, vertexShader: vert, fragmentShader: frag, transparent: true, depthWrite: false, side: THREE.DoubleSide,
  blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
});

// Which of a building's vents are at work, from numbers that belong to the building: u decides whether, v how.
// near: 0 out of the way .. 1 beside the road and level with it
export function working(vents, u, v, near, big = false) {
  if (!vents.length || u > 0.17 + 0.55 * near + (big ? 0.3 : 0)) return [];
  const smoke = v < 0.25 ? 1 : 0, n = smoke ? 1 : Math.min(vents.length, v > 0.7 ? 2 : 1), first = Math.floor(v * 97) % vents.length;
  return Array.from({ length: n }, (_, k) => {
    const s = (v * 13.7 + k * 0.37) % 1;
    return { ...vents[(first + k) % vents.length], size: (smoke ? 75 + 55 * s : 36 + 38 * s) * (big ? 1.7 : 1), seed: s, smoke };
  });
}

// plumes: [{x, y, z, size, seed, smoke, col: [r, g, b]}]
export function buildPlumes(plumes) {
  const pos = [], idx = [];
  for (let k = 0; k <= ROWS; k++) { pos.push(-0.5, k / ROWS, 0, 0.5, k / ROWS, 0); if (k) idx.push(2 * k - 2, 2 * k - 1, 2 * k + 1, 2 * k - 2, 2 * k + 1, 2 * k); }
  const P = [...plumes].sort((a, b) => a.z - b.z);   // the road runs toward -z: far ones first
  const g = new THREE.InstancedBufferGeometry(), at = (f, n) => new THREE.InstancedBufferAttribute(new Float32Array(P.flatMap(f)), n);
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
  g.setAttribute('aVent', at((p) => [p.x, p.y, p.z, p.size], 4));
  g.setAttribute('aKind', at((p) => [p.seed, p.smoke], 2));
  g.setAttribute('aTint', at((p) => p.col || [0, 0, 0], 3));
  g.instanceCount = P.length;
  const m = new THREE.Mesh(g, mat);
  m.frustumCulled = false; m.renderOrder = 1;
  m.layers.set(1);   // not worth drawing again for the reflections
  return m;
}
export const warmVapour = () => new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat);
