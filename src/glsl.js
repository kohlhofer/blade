import * as THREE from 'three';

// Uniforms shared by every material in the world. One object, updated once a frame.
export const G = {
  uTime: { value: 0 },
  uFogDeep: { value: new THREE.Color(0.01, 0.02, 0.034) },
  uFogGlow: { value: new THREE.Color(0.2, 0.085, 0.035) },
  uFogDensity: { value: 0.0016 },
  uFlash: { value: 0 },
  uFlashDir: { value: new THREE.Vector3(0, 0.3, -1).normalize() },
  uEnv: { value: null },
  uWet: { value: 1 },
  uLampPos: { value: new THREE.Vector3() },
  uLampCol: { value: new THREE.Color(0, 0, 0) },
  uLampMap: { value: null },
  uClear: { value: 0 },
  uAboveK: { value: 1 },
  uRain: { value: 1 },
  uCityGlow: { value: new THREE.Color(0, 0, 0) },
  uSpillPos: { value: [0, 1, 2, 3].map(() => new THREE.Vector3()) },
  uSpillCol: { value: [0, 1, 2, 3].map(() => new THREE.Color(0, 0, 0)) },
};
export const CLOUD_TOP = 700;
{
  const d = new Float32Array(512 * 4).fill(1e6);
  const tx = new THREE.DataTexture(d, 512, 1, THREE.RGBAFormat, THREE.FloatType);
  tx.wrapS = THREE.RepeatWrapping; tx.minFilter = tx.magFilter = THREE.NearestFilter; tx.needsUpdate = true;
  G.uLampMap.value = tx;
}

export const COMMON = /* glsl */ `
uniform float uTime;
uniform vec3 uFogDeep;
uniform vec3 uFogGlow;
uniform float uFogDensity;
uniform float uFlash;
uniform vec3 uFlashDir;
uniform vec3 uLampPos;
uniform vec3 uLampCol;
uniform sampler2D uLampMap;
uniform float uClear; uniform float uAboveK; uniform float uRain;
uniform vec3 uSpillPos[4]; uniform vec3 uSpillCol[4];
uniform vec3 uCityGlow;
const float CLT = 440.;   // fog stops just under the lowest trough of the cloud tops

float hash11(float p){ p = fract(p * .1031); p *= p + 33.33; p *= p + p; return fract(p); }
float hash21(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
vec2 hash22(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973)); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.xx + p3.yz) * p3.zy); }
float vnoise(vec2 p){
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3. - 2. * f);
  return mix(mix(hash21(i), hash21(i + vec2(1, 0)), f.x), mix(hash21(i + vec2(0, 1)), hash21(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p){
  float a = .5, s = 0.;
  for (int i = 0; i < 4; i++) { s += a * vnoise(p); p = p * 2.03 + 17.1; a *= .5; }
  return s;
}

float seaH(vec2 p){ p += vec2(uTime * 3., uTime * 1.3); return fbm(p / 950.) * 230. + fbm(p / 240. + 9.) * 60. - 240.; }
// The hauler's floods: one hard light. uLampMap holds, for each bearing round the lamp, the nearest
// block standing in the way (distance, base, top), so the shafts are cut by the real towers.
float lampShadow(vec3 wp){
  vec2 dxz = wp.xz - uLampPos.xz;
  float hd = length(dxz);
  float a = atan(dxz.y, dxz.x) / 6.2831853 + .5;
  float sh = 0.;
  for (int i = -1; i <= 1; i++) {
    vec3 o = texture2D(uLampMap, vec2(a + float(i) * .0013, .5)).rgb;
    float yy = uLampPos.y + (wp.y - uLampPos.y) * o.r / max(hd, 1.);
    sh += step(o.r + 3., hd) * step(o.g, yy) * step(yy, o.b);
  }
  return 1. - sh / 3.;
}
vec3 lampDir(vec3 viewPos, out float vis){
  vec3 wp = cameraPosition + transpose(mat3(viewMatrix)) * viewPos;
  vec3 L = uLampPos - wp;
  float d = length(L);
  vis = lampShadow(wp) / (1. + d * d / 9000.) * exp(-d * uFogDensity * .9);
  return L / max(d, 1.);
}
vec3 lampLight(vec3 viewPos, vec3 N){
  if (uLampCol.r + uLampCol.g + uLampCol.b < .001) return vec3(0.);
  float vis; vec3 L = lampDir(viewPos, vis);
  return uLampCol * max(dot(N, L), 0.) * vis;
}
vec3 lampSpec(vec3 viewPos, vec3 N, vec3 V, float shine){
  if (uLampCol.r + uLampCol.g + uLampCol.b < .001) return vec3(0.);
  float vis; vec3 L = lampDir(viewPos, vis);
  return uLampCol * pow(max(dot(reflect(V, N), L), 0.), shine) * vis;
}

// light thrown by the nearest signs, boards and holograms
vec3 spill(vec3 viewPos, vec3 N){
  vec3 wp = cameraPosition + transpose(mat3(viewMatrix)) * viewPos;
  vec3 s = vec3(0.);
  for (int i = 0; i < 4; i++) {
    vec3 L = uSpillPos[i] - wp;
    float d2 = dot(L, L);
    s += uSpillCol[i] * (.3 + .7 * max(dot(N, L * inversesqrt(d2 + 1.)), 0.)) / (1. + d2 / 1100.);
  }
  return s;
}

// Above the deck: stars, cold air, and a dawn the streets never see.
vec3 clearSky(vec3 d){
  float h = d.y;
  float az = max(dot(normalize(d.xz + vec2(1e-5)), vec2(0., -1.)), 0.);
  vec3 c = mix(vec3(.026, .044, .085), vec3(.004, .007, .020), smoothstep(-.02, .5, h));
  float band = exp(-abs(h) * 8.);
  c += (vec3(.8, .27, .07) * pow(az, 4.) + vec3(.05, .13, .17) * (.35 + .65 * az)) * band;
  return c;
}
// The smog itself: sodium glow rising from the streets into a dead sky.
vec3 skyBase(vec3 d){
  float h = d.y;
  vec3 c = mix(uFogGlow, uFogDeep, smoothstep(-0.14, 0.36, h));
  c *= mix(1.0, 0.4, smoothstep(0.3, 1.0, h));
  float fl = uFlash * (0.07 + 0.93 * pow(max(dot(d, uFlashDir), 0.), 4.));
  c += fl * vec3(0.5, 0.62, 0.95) * smoothstep(-0.25, 0.25, h);
  if (uClear > .001) c = mix(c, clearSky(d), uClear);
  return c;
}
// how much of the sight line runs through the smog, which stops at the top of the cloud deck
float fogTau(float dist, float wy){
  float cy = cameraPosition.y;
  float lo = min(cy, wy), hi = max(max(cy, wy), lo + 1.);
  float below = clamp((min(hi, CLT) - lo) / (hi - lo), 0., 1.);
  return dist * uFogDensity * (below + (1. - below) * uAboveK);
}
float fogAmtK(float dist, float wy, float k){
  float f = 1.0 - exp(-pow(fogTau(dist, wy) * k, 1.25));
  float hf = smoothstep(115.0, -40.0, wy) * (1.0 - exp(-dist * uFogDensity * 5.5));
  return 1.0 - (1.0 - f) * (1.0 - hf);
}
float fogAmt(float dist, float wy){ return fogAmtK(dist, wy, 1.); }
vec3 worldDir(vec3 viewPos){ return transpose(mat3(viewMatrix)) * normalize(viewPos); }
vec3 applyFogK(vec3 col, vec3 viewPos, float amount, float k){
  float dist = length(viewPos);
  vec3 wd = transpose(mat3(viewMatrix)) * (viewPos / dist);
  float wy = cameraPosition.y + wd.y * dist;
  if (uClear > .01) {
    // anything standing in the cloud tops sinks into them softly instead of being cut off
    vec2 wxz = cameraPosition.xz + wd.xz * dist;
    float sh = 700. + seaH(wxz);
    float k = smoothstep(sh + 85., sh - 10., wy) * uClear;
    vec3 cloud = vec3(.5, .56, .66) * (clearSky(vec3(0., 1., 0.)) * 1.6 + vec3(.006, .008, .013)) + uCityGlow * .5;
    col = mix(col, cloud, k * k);
  }
  return mix(col, skyBase(wd), fogAmtK(dist, wy, k) * amount);
}
vec3 applyFog(vec3 col, vec3 viewPos, float amount){ return applyFogK(col, viewPos, amount, 1.); }
`;
