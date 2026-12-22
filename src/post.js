import * as THREE from 'three';

const VS = /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }`;

const DOWN = /* glsl */ `
uniform sampler2D tSrc; uniform vec2 uTexel; uniform float uThresh;
varying vec2 vUv;
vec3 pre(vec3 c){
  if (uThresh <= 0.) return c;
  c = min(c, vec3(24.));
  float br = max(c.r, max(c.g, c.b));
  float k = clamp((br - uThresh) / 1.2, 0., 1.);
  return c * k * k;
}
void main(){
  vec2 h = uTexel * .5;
  vec3 c = pre(texture2D(tSrc, vUv).rgb) * 4.;
  c += pre(texture2D(tSrc, vUv + vec2(-h.x, -h.y) * 2.).rgb);
  c += pre(texture2D(tSrc, vUv + vec2(h.x, -h.y) * 2.).rgb);
  c += pre(texture2D(tSrc, vUv + vec2(-h.x, h.y) * 2.).rgb);
  c += pre(texture2D(tSrc, vUv + vec2(h.x, h.y) * 2.).rgb);
  gl_FragColor = vec4(c / 8., 1.);
}`;

const UP = /* glsl */ `
uniform sampler2D tSrc; uniform vec2 uTexel; uniform float uGain;
varying vec2 vUv;
void main(){
  vec2 h = uTexel;
  vec3 c = texture2D(tSrc, vUv + vec2(-h.x * 2., 0.)).rgb + texture2D(tSrc, vUv + vec2(h.x * 2., 0.)).rgb
         + texture2D(tSrc, vUv + vec2(0., -h.y * 2.)).rgb + texture2D(tSrc, vUv + vec2(0., h.y * 2.)).rgb;
  c += (texture2D(tSrc, vUv + vec2(-h.x, h.y)).rgb + texture2D(tSrc, vUv + vec2(h.x, h.y)).rgb
      + texture2D(tSrc, vUv + vec2(-h.x, -h.y)).rgb + texture2D(tSrc, vUv + vec2(h.x, -h.y)).rgb) * 2.;
  gl_FragColor = vec4(c / 12. * uGain, 1.);
}`;

const STREAK = /* glsl */ `
uniform sampler2D tSrc; uniform vec2 uTexel; uniform float uStep;
varying vec2 vUv;
void main(){
  vec3 c = vec3(0.); float w = 0.;
  for (int i = -7; i <= 7; i++) {
    float f = float(i);
    float k = exp(-f * f / 18.);
    c += texture2D(tSrc, vUv + vec2(f * uStep * uTexel.x, 0.)).rgb * k; w += k;
  }
  gl_FragColor = vec4(c / w, 1.);
}`;

const FINAL = /* glsl */ `
uniform sampler2D tScene; uniform sampler2D tBloom; uniform sampler2D tStreak;
uniform float uTime; uniform float uAspect; uniform float uBlur; uniform float uLens; uniform float uBloom; uniform float uStreakK;
uniform float uExposure; uniform float uFade; uniform float uShake; uniform vec2 uCentre;
uniform int uTaps; uniform float uGlass; uniform float uDropK; uniform float uSpeedK; uniform float uGlassT;
varying vec2 vUv;

float h21(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }

// water on the lens: fat beads that grow, break loose and run outward in the wind
vec3 drops(vec2 uv, float sc, float t){
  vec2 dir = normalize(uv - uCentre + 1e-4);
  vec2 g = vec2(uv.x * uAspect, uv.y) * sc;
  vec2 id = floor(g);
  vec2 f = fract(g) - .5;
  float h = h21(id + sc);
  float life = fract(t * (.08 + .22 * h) + h * 13.);
  vec2 p = (vec2(h21(id + 3.7), h21(id + 9.1)) - .5) * .55;
  float run = smoothstep(.55, 1., life);
  p += dir * run * run * .7 * vec2(1., 1.);
  float r = (.07 + .13 * h21(id + 5.3)) * smoothstep(0., .25, life) * (1. - smoothstep(.85, 1., life));
  r *= step(h21(id + 1.9), uDropK);
  vec2 d = f - p;
  float m = smoothstep(r, 0., length(d)) * step(1e-4, r);
  return vec3(-d * m / sc * 1.5, m);
}

// rain on the windscreen: rivulets driven back from the point you are flying at
vec3 streaks(vec2 uv, float t, float N, float sd){
  vec2 d = uv - uCentre; d.x *= uAspect;
  float r = length(d), a = atan(d.y, d.x) / 6.2832 * N;
  float ia = floor(a), fa = fract(a) - .5;
  float h = h21(vec2(ia, sd));
  float ph = r * (1.5 + 1.5 * h) - t * (.3 + .6 * h) + h * 7.;
  float seg = fract(ph);
  float on = step(.5, h21(vec2(ia + sd, floor(ph))));
  float body = smoothstep(.15, .96, seg) * smoothstep(1., .975, seg);
  float w = smoothstep(.42, .08, abs(fa + .12 * sin(r * 26. + h * 20.)));
  float m = body * body * w * on * smoothstep(.05, .22, r);
  vec2 tang = vec2(-d.y, d.x) / max(r, 1e-3);
  return vec3((tang * fa * .034 + d / max(r, 1e-3) * .009) * m, m);
}

vec3 aces(vec3 x){ return clamp((x * (2.51 * x + .03)) / (x * (2.43 * x + .59) + .14), 0., 1.); }

void main(){
  vec2 uv = vUv;
  vec3 dr = vec3(0.);
  if (uLens > 0.) {
    dr = drops(uv, 9., uTime) + drops(uv + 3.3, 17., uTime * 1.3) * .6;
    uv += dr.xy * uLens;
  }
  float gl = 0.;
  if (uGlass > .01) {
    vec3 st = streaks(vUv, uGlassT, 64., 1.) + streaks(vUv, uGlassT * 1.3, 131., 5.) * .6;
    uv += st.xy * uGlass;
    gl = st.z * uGlass;
  }
  vec2 d = uv - uCentre;
  float r2 = dot(d, d);
  // radial smear toward the vanishing point, with the colour planes pulled apart
  vec3 col = vec3(0.);
  float n = h21(vUv * 913. + fract(uTime) * 71.);
  const int TAPS = 12;
  float amt = uBlur * (.15 + r2 * 2.2);
  for (int i = 0; i < TAPS; i++) {
    if (i >= uTaps) break;
    float k = (float(i) + n) / float(uTaps);
    vec2 o = d * amt * k;
    float ca = .006 * r2 + .004 * amt;
    col.r += texture2D(tScene, uv - o + d * ca).r;
    col.g += texture2D(tScene, uv - o).g;
    col.b += texture2D(tScene, uv - o - d * ca).b;
  }
  col /= float(uTaps);
  vec3 bloom = texture2D(tBloom, uv).rgb;
  vec3 streak = texture2D(tStreak, uv).rgb;
  col += bloom * uBloom;
  col += streak * uStreakK * vec3(.55, .8, 1.35);
  // wet air: the widest bloom lifts the blacks around every light
  col += bloom * .035 * (1. + bloom);
  // light catching in the beads
  col += bloom * dr.z * dr.z * uLens * .25;
  col += (bloom * .5 + col * .25) * gl;
  // smog veil: bloom lifts the blacks a little, like light in wet air
  
  float vig = smoothstep(1.25, .25, length((vUv - .5) * vec2(1.1, 1.25)) * 1.5);
  col *= mix(.25, 1., vig);
  col = aces(col * uExposure);
  // grade: teal shadows, warm highlights
  float l = dot(col, vec3(.3, .59, .11));
  col = mix(col, col * vec3(.86, 1.02, 1.12), (1. - l) * .5);
  col = mix(col, col * vec3(1.08, 1., .9), l * .5);
  col = pow(col, vec3(1. / 2.2));
  col += (n - .5) * .035;
  col *= uFade;
  // letterbox, 2.39:1, when the window is taller than that
  float bar = max(0., (1. - uAspect / 2.1) * .5);
  col *= smoothstep(bar - .002, bar + .002, vUv.y) * smoothstep(bar - .002, bar + .002, 1. - vUv.y);
  gl_FragColor = vec4(col, 1.);
}`;

export class Post {
  constructor(renderer) {
    this.r = renderer;
    this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
    this.quad.frustumCulled = false;
    this.sceneQ = new THREE.Scene();
    this.sceneQ.add(this.quad);
    const mk = (fs, u, extra = {}) => new THREE.ShaderMaterial({ uniforms: u, vertexShader: VS, fragmentShader: fs, depthTest: false, depthWrite: false, ...extra });
    this.mDown = mk(DOWN, { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() }, uThresh: { value: 0 } });
    this.mUp = mk(UP, { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() }, uGain: { value: 1 } }, { blending: THREE.AdditiveBlending, transparent: true });
    this.mStreak = mk(STREAK, { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() }, uStep: { value: 1 } });
    this.u = {
      tScene: { value: null }, tBloom: { value: null }, tStreak: { value: null },
      uTaps: { value: 12 }, uTime: { value: 0 }, uAspect: { value: 1 }, uBlur: { value: 0 }, uLens: { value: 0 }, uBloom: { value: 0.11 }, uStreakK: { value: 0.16 },
      uExposure: { value: 1.05 }, uFade: { value: 0 }, uShake: { value: 0 }, uCentre: { value: new THREE.Vector2(0.5, 0.5) }, uGlass: { value: 0 }, uDropK: { value: 0.22 }, uSpeedK: { value: 0 }, uGlassT: { value: 0 },
    };
    this.mFinal = mk(FINAL, this.u);
    this.levels = 6;
    this.samples = 4;
    this.mips = [];
  }

  setSize(w, h) {
    this.rt?.dispose();
    this.mips.forEach((m) => m.dispose());
    this.sA?.dispose();
    this.sB?.dispose();
    const o = { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false };
    this.rt = new THREE.WebGLRenderTarget(w, h, { ...o, depthBuffer: true, samples: this.samples });
    this.mips = [];
    let mw = w, mh = h;
    for (let i = 0; i < this.levels; i++) {
      mw = Math.max(2, mw >> 1); mh = Math.max(2, mh >> 1);
      this.mips.push(new THREE.WebGLRenderTarget(mw, mh, o));
    }
    const s = this.mips[2];
    this.sA = new THREE.WebGLRenderTarget(s.width, s.height, o);
    this.sB = new THREE.WebGLRenderTarget(s.width, s.height, o);
    this.u.uAspect.value = w / h;
  }

  pass(mat, target) {
    this.quad.material = mat;
    this.r.setRenderTarget(target);
    this.r.render(this.sceneQ, this.cam);
  }

  render(scene, camera) {
    const r = this.r;
    r.setRenderTarget(this.rt);
    r.render(scene, camera);
    // bloom pyramid
    let src = this.rt;
    for (let i = 0; i < this.levels; i++) {
      this.mDown.uniforms.tSrc.value = src.texture;
      this.mDown.uniforms.uTexel.value.set(1 / src.width, 1 / src.height);
      this.mDown.uniforms.uThresh.value = i === 0 ? 0.85 : 0;
      this.pass(this.mDown, this.mips[i]);
      src = this.mips[i];
    }
    // streak source before the pyramid is folded back up
    this.mStreak.uniforms.tSrc.value = this.mips[2].texture;
    this.mStreak.uniforms.uTexel.value.set(1 / this.sA.width, 1 / this.sA.height);
    this.mStreak.uniforms.uStep.value = 1.6;
    this.pass(this.mStreak, this.sA);
    this.mStreak.uniforms.tSrc.value = this.sA.texture;
    this.mStreak.uniforms.uStep.value = 7;
    this.pass(this.mStreak, this.sB);
    r.autoClear = false;
    for (let i = this.levels - 1; i > 0; i--) {
      const s = this.mips[i];
      this.mUp.uniforms.tSrc.value = s.texture;
      this.mUp.uniforms.uTexel.value.set(1 / s.width, 1 / s.height);
      this.mUp.uniforms.uGain.value = 1.0;
      this.pass(this.mUp, this.mips[i - 1]);
    }
    r.autoClear = true;
    this.u.tScene.value = this.rt.texture;
    this.u.tBloom.value = this.mips[0].texture;
    this.u.tStreak.value = this.sB.texture;
    this.pass(this.mFinal, null);
  }
}
