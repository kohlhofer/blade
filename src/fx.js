import * as THREE from 'three';
import { G, COMMON } from './glsl.js';

// ---- sky: the underside of the smog, lit from below, torn by lightning
export function makeSky() {
  const m = new THREE.ShaderMaterial({
    uniforms: { ...G },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main(){ vDir = position; vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.); gl_Position = p.xyww; }`,
    fragmentShader: /* glsl */ `
      ${COMMON}
      varying vec3 vDir;
      void main(){
        vec3 d = normalize(vDir);
        vec3 col = skyBase(d);
        vec2 cp = d.xz / (abs(d.y) + .22);
        float c1 = fbm(cp * 1.3 + vec2(uTime * .012, uTime * .02));
        float c2 = fbm(cp * 3.1 - vec2(uTime * .02, 0.) + c1 * 2.);
        float cl = smoothstep(.3, .8, c1 * .6 + c2 * .5);
        float up = smoothstep(-.05, .35, d.y);
        float smog = (1. - uClear) * (1. - .8 * uMistK);
        col += uFogGlow * cl * up * .55 * smog;
        col *= 1. - .35 * up * (1. - cl) * smog;
        float fl = uFlash * pow(max(dot(d, uFlashDir), 0.), 2.);
        col += vec3(.6, .7, 1.) * fl * (cl * cl * 1.6 + .1) * up * smog;
        if (uClear > .01) {
          vec3 sd = d * 170.;
          vec3 id = floor(sd);
          float hs = hash21(id.xy + id.z * 57.3);
          float st = step(.982, hs) * smoothstep(.42, .04, length(fract(sd) - .5));
          col += vec3(.8, .9, 1.) * st * (.25 + 2.6 * pow(fract(hs * 91.7), 3.)) * uClear * (1. - uMistK) * smoothstep(.02, .2, d.y) * (.8 + .2 * sin(uTime * 3. + hs * 400.));
        }
        gl_FragColor = vec4(col, 1.);
      }`,
    side: THREE.BackSide, depthTest: false, depthWrite: false,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 16), m);
  mesh.renderOrder = -100;
  mesh.frustumCulled = false;
  return mesh;
}

// ---- street level, 150 m down in the haze: a lattice of sodium lamps and crawling traffic
export function makeGround() {
  const m = new THREE.ShaderMaterial({
    uniforms: { ...G },
    vertexShader: /* glsl */ `
      varying vec2 vW; varying vec3 vView;
      void main(){ vW = position.xz; vec4 mv = modelViewMatrix * vec4(position, 1.); vView = mv.xyz; gl_Position = projectionMatrix * mv; }`,
    fragmentShader: /* glsl */ `
      ${COMMON}
      varying vec2 vW; varying vec3 vView;
      void main(){
        vec2 g = vW / 60.;
        vec2 f = abs(fract(g) - .5);
        float sx = smoothstep(.43, .47, f.x), sz = smoothstep(.43, .47, f.y);
        vec3 col = vec3(.004);
        float lampX = sx * smoothstep(.35, .5, abs(fract(vW.y / 15.) - .5));
        float lampZ = sz * smoothstep(.35, .5, abs(fract(vW.x / 15.) - .5));
        col += vec3(1., .5, .16) * (lampX + lampZ) * 1.3;
        float id = floor(g.x) * 7.3 + floor(g.y) * 3.1;
        float carX = sx * smoothstep(.9, 1., fract(vW.y / 44. + uTime * (.12 + .1 * hash11(floor(g.x))) + hash11(floor(g.x) * 3.)));
        float carZ = sz * smoothstep(.9, 1., fract(vW.x / 44. - uTime * (.12 + .1 * hash11(floor(g.y))) + hash11(floor(g.y) * 5.)));
        col += vec3(1., .9, .8) * (carX + carZ) * 1.6;
        col += uFogGlow * (sx + sz) * .6;
        float fade = smoothstep(1500., 300., length(vView));
        gl_FragColor = vec4(applyFog(col * fade, vView, .86), 1.);
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(4200, 4200).rotateX(-Math.PI / 2), m);
  mesh.frustumCulled = false;
  return mesh;
}

// ---- rain: a wrapped box of streaks around the camera, stretched by its own speed
const BOX = 72;
export function makeRain(count = 16000) {
  const pos = new Float32Array(count * 6), end = new Float32Array(count * 2), rnd = new Float32Array(count * 2);
  for (let i = 0; i < count; i++) {
    const x = Math.random() * BOX, y = Math.random() * BOX, z = Math.random() * BOX, r = Math.random();
    pos.set([x, y, z, x, y, z], i * 6);
    end.set([0, 1], i * 2);
    rnd.set([r, r], i * 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aEnd', new THREE.BufferAttribute(end, 1));
  g.setAttribute('aRnd', new THREE.BufferAttribute(rnd, 1));
  const u = {
    ...G,
    uCamMod: { value: new THREE.Vector3() },
    uFallMod: { value: new THREE.Vector3() },
    uStreak: { value: new THREE.Vector3(0, 0.5, 0) },
    uAmount: { value: 1 },
  };
  const m = new THREE.ShaderMaterial({
    uniforms: u,
    vertexShader: /* glsl */ `
      uniform vec3 uCamMod; uniform vec3 uFallMod; uniform vec3 uStreak; uniform float uAmount;
      attribute float aEnd; attribute float aRnd;
      varying float vA; varying vec3 vDir;
      void main(){
        vec3 p = mod(position + uFallMod * (.75 + .5 * aRnd) - uCamMod, ${BOX}.) - ${BOX / 2}.;
        float d = length(p);
        p += uStreak * aEnd * (.6 + .8 * aRnd);
        vDir = p;
        vA = (1. - smoothstep(${(BOX * 0.3).toFixed(1)}, ${(BOX * 0.5).toFixed(1)}, d)) * (.25 + .75 * fract(aRnd * 17.)) * (1. - aEnd * .85) * step(aRnd, uAmount);
        vA *= smoothstep(.4, 2.5, d);
        gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * p, 1.);
      }`,
    fragmentShader: /* glsl */ `
      ${COMMON}
      varying float vA; varying vec3 vDir;
      void main(){
        vec3 d = normalize(vDir);
        vec3 c = vec3(.5, .6, .75) * .22 + skyBase(vec3(d.x, -.1, d.z)) * 1.6;
        c += uFlash * vec3(.7, .8, 1.) * .8;
        // inside the cloud there is nothing behind it to lose it in: it all but goes, and comes back with the city
        gl_FragColor = vec4(c * vA * (1. - .94 * uMistK), 1.);
      }`,
    blending: THREE.AdditiveBlending, depthWrite: false, transparent: true,
  });
  const mesh = new THREE.LineSegments(g, m);
  mesh.frustumCulled = false;
  mesh.layers.set(1);
  mesh.userData.u = u;
  mesh.userData.BOX = BOX;
  return mesh;
}
