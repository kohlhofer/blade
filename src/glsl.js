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
  uTubeO: { value: new THREE.Vector3() },   // the road under the car, for cars to mirror the tunnel they are in
  uTubeR: { value: new THREE.Vector3(1, 0, 0) }, uTubeF: { value: new THREE.Vector3(0, 0, -1) },
  uTube: { value: new THREE.Vector3(1e6, 1e6, 0) },   // metres to either mouth, place along the road
  uTubeCol: { value: new THREE.Color(0, 0, 0) },
  uLampPos: { value: new THREE.Vector3() },
  uLampCol: { value: new THREE.Color(0, 0, 0) },
  uLampMap: { value: null },
  uClear: { value: 0 },
  uAboveK: { value: 1 },
  uReach: { value: new THREE.Vector2(950, 1400) },
  uRain: { value: 1 },
  uMist: { value: 0 },     // inside the cloud: how thick it is, per metre
  uMistK: { value: 0 },    // and how far everything has turned to its colour, 0..1
  uDeck: { value: 0 },     // how much of the cloud tops is drawn
  uCityGlow: { value: new THREE.Color(0, 0, 0) },
  uSpillPos: { value: [0, 1, 2, 3].map(() => new THREE.Vector3()) },
  uSpillCol: { value: [0, 1, 2, 3].map(() => new THREE.Color(0, 0, 0)) },
};
export const CLOUD_TOP = 700;
// Between the city and the clear air lies the cloud itself. How deep in it a camera at height y is: it closes in
// quickly from above and lets go slowly below, so the city comes up out of it by degrees. The deck's surface lies
// anywhere from 480 to 720 m, and is only ever put away (deck) where nothing further than a stone's throw shows.
const ease = (a, b, x) => { const t = Math.min(Math.max((x - a) / (b - a), 0), 1); return t * t * (3 - 2 * t); };
// On the way up there is less of it: nothing is waiting to be revealed below, and the sky is what one wants to see.
export function cloudAt(y, rising = false) {
  const [a, c, d] = rising ? [455, CLOUD_TOP - 55, CLOUD_TOP + 45] : [350, CLOUD_TOP - 5, CLOUD_TOP + 95];
  return { mist: ease(a, 575, y) * (1 - ease(c, d, y)), deck: ease(575, 640, y), clear: rising ? ease(CLOUD_TOP - 15, CLOUD_TOP + 75, y) : ease(CLOUD_TOP + 10, CLOUD_TOP + 120, y) };
}
// Everything is built some way ahead, and in clear air that is near enough to see it happen. So each thing
// comes out of the distance over the last stretch of its own range: uReach is where it is whole, and where
// it is not there yet. It must be built before it gets that near. The road and the streets share G.uReach.
export const REACH = { island: { value: new THREE.Vector2(2000, 2800) }, mega: { value: new THREE.Vector2(2700, 3800) } };
// the same material for something seen from further off
export function farTwin(m, reach = REACH.island) {
  const twins = (m.userData.twins ??= new Map());
  if (!twins.has(reach)) {
    const u = m.uniforms; m.uniforms = {}; m.userData = {};
    const t = m.clone();
    m.uniforms = u; m.userData = { twins };
    t.uniforms = { ...u, uReach: reach };
    twins.set(reach, t);
  }
  return twins.get(reach);
}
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
uniform vec2 uReach;
uniform float uClear; uniform float uAboveK; uniform float uRain;
uniform float uMist; uniform float uMistK; uniform float uDeck;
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

// Heads of cloud: soft round domes crowded together, each wandering about its own place. Height 0..1, then the slope.
vec3 domes(vec2 p, float t){
  vec2 i = floor(p), f = p - i, g = vec2(0.);
  float s = 1e-5;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 c = vec2(float(x), float(y)), h = hash22(i + c), r = c + .5 + .4 * sin(t * (.5 + h.yx) + h * 6.2832) - f;
    float w = exp(-7. * dot(r, r));
    s += w; g += r * w;
  }
  return vec3(clamp(1. + log(s) / 7., 0., 1.), 2. * g / s);
}
// A card of cloud stands upright in the world and faces where the eye is, never which way it looks or leans.
vec3 cardRight(vec3 toward){ return normalize(vec3(-toward.z, 0., toward.x) + vec3(1e-4, 0., 0.)); }
// what sort of cloud lies here: 0 a smooth sheet combed by the wind, 1 heaped up. p drifts with the deck.
float heaped(vec2 p){ return smoothstep(.3, .58, vnoise(p / 1700. + 60.) * .7 + vnoise(p / 610. + 21.) * .3); }
// Swell of the cloud tops. Nothing finer than the deck's own mesh can carry, so that a wall standing in it
// and the deck around it agree on where the surface is. The layers slide over each other, so it never sits still.
float seaH(vec2 p){
  vec2 a = p + uTime * vec2(9., 4.), b = p + uTime * vec2(-6., 13.);
  return (vnoise(a / 950.) * .42 + (domes(b / 560. + 3.7, uTime * .12).x - .75) * .5 * heaped(a) + .24 + vnoise(a / 235. + 8.1) * .1 + .02) * 230. + (vnoise(b / 240. + 9.) * .5 + .22) * 60. - 240.;
}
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
  // in the cloud there is no sky, only its own dim light: the city from below, what is left of the dawn from above
  if (uMistK > .001) {
    vec3 m = vec3(.036, .042, .054) + uCityGlow * mix(.75, .3, smoothstep(-.5, .5, h)) + vec3(.09, .055, .045) * uClear * smoothstep(-.5, .6, h);
    c = mix(c, m + uFlash * vec3(.25, .3, .42), uMistK);
  }
  return c;
}
// how much of the sight line runs through the smog, which stops at the top of the cloud deck
float fogTau(float dist, float wy){
  float cy = cameraPosition.y;
  float lo = min(cy, wy), hi = max(max(cy, wy), lo + 1.);
  float below = clamp((min(hi, CLT) - lo) / (hi - lo), 0., 1.);
  return dist * uFogDensity * (below + (1. - below) * uAboveK) + dist * uMist;
}
// what the cloud leaves of a light at this distance
float through(float dist){ return exp(-dist * uMist); }
float fogAmtK(float dist, float wy, float k){
  float f = 1.0 - exp(-pow(fogTau(dist, wy) * k, 1.25));
  float hf = smoothstep(115.0, -40.0, wy) * (1.0 - exp(-dist * uFogDensity * 5.5));
  return 1.0 - (1.0 - f) * (1.0 - hf);
}
float fogAmt(float dist, float wy){ return fogAmtK(dist, wy, 1.); }
vec3 worldDir(vec3 viewPos){ return transpose(mat3(viewMatrix)) * normalize(viewPos); }
// The cloud tops at a point: h and nn are the swell's height and slope there.
vec3 seaShade(vec2 wp, float h, vec3 nn, vec3 V, float dist){
  vec2 p = wp + uTime * vec2(9., 4.);
  float fine = smoothstep(3000., 250., dist);
  float kind = heaped(p);
  // the heads are of no one size, and are pulled out of shape; between them the sheet is drawn out in long streaks
  vec2 q = p / 230. + 1.1 * vec2(vnoise(p / 420.), vnoise(p / 420. + 7.)) + .22 * vec2(vnoise(p / 70.), vnoise(p / 70. + 3.)) * fine;
  float comb = fbm(vec2(p.x * .8 + p.y * .6, p.y * .8 - p.x * .6) * vec2(.0013, .009) + 1.5 * vnoise(p / 700. + 11.));
  vec3 A = domes(q, uTime * .3), B = domes(q * 2.7 + A.yz * .25 + 5., uTime * .5);
  float rough = vnoise(p / 260. + 33.);   // and some are smooth where others are all knuckles
  float b = mix(.78 + (comb - .47) * .9, A.x * .7 + mix(.75, B.x, rough) * .3, kind);
  vec3 n = normalize(nn + vec3(-A.y - B.y * rough, 0., -A.z - B.z * rough) * 7. * fine * mix(.12, 1., kind));
  float h0 = h + (b - .7) * 60. * fine;
  // light goes a long way into cloud: nothing on it is ever quite dark, and the creases are only a little dimmer
  vec3 L = normalize(vec3(0., .16, -1.));
  float wrap = dot(n, L) * .5 + .5, crease = mix(1., smoothstep(.45, .9, b), .6 * fine);
  float toward = pow(max(dot(V, L), 0.), 2.);
  vec3 col = vec3(.62, .68, .78) * (clearSky(normalize(n + vec3(0., .8, 0.))) * 1.3 + vec3(.03, .034, .046)) * (.6 + .5 * crease);
  col += vec3(.6, .33, .21) * (.075 + .13 * wrap * wrap) * (.55 + .45 * crease) * (.6 + .6 * toward);
  col *= .55 + .4 * vnoise(p / 900. + 50.) + .55 * comb;
  // the city glows up through it, softly, where it runs thin
  float thin = smoothstep(-70., -225., h0);
  col += uCityGlow * thin * (.3 + .7 * vnoise(p / 1300. + 40.)) * 1.1;
  vec2 fc = cameraPosition.xz + uFlashDir.xz * 1900.;
  col += vec3(.55, .66, 1.) * uFlash * exp(-dot(wp - fc, wp - fc) / 2.2e6) * (1.2 + thin);
  // haze lies on it, thicker the further you look
  col = mix(col, clearSky(normalize(vec3(V.x, .03, V.z))) * .8, .7 * (1. - exp(-dist / 3800.)));
  return mix(col, skyBase(V), fogAmt(dist, 700. + h));
}
vec3 seaSlope(vec2 p, float h){ return vec3(h - seaH(p + vec2(40., 0.)), 22., h - seaH(p + vec2(0., 40.))); }
// 0 for what is here, 1 for what has yet to come out of the distance
float unborn(vec3 viewPos){ return smoothstep(uReach.x, uReach.y, length(viewPos)); }
// what stands behind it: the sky, or the cloud tops where the sight line comes down on them
vec3 beyond(vec3 wd){
  vec3 c = skyBase(wd);
  if (uClear > .01 && cameraPosition.y > 640. && wd.y < -.004) {
    vec2 p = cameraPosition.xz + wd.xz * ((601. - cameraPosition.y) / wd.y);
    float h = seaH(p), t = (700. + h - cameraPosition.y) / wd.y;
    if (t > 0.) { p = cameraPosition.xz + wd.xz * t; c = mix(c, seaShade(p, h, seaSlope(p, h), wd, t), uClear); }
  }
  return c;
}
vec3 applyFogK(vec3 col, vec3 viewPos, float amount, float k){
  float dist = length(viewPos);
  vec3 wd = transpose(mat3(viewMatrix)) * (viewPos / dist);
  float wy = cameraPosition.y + wd.y * dist;
  col = mix(col, skyBase(wd), fogAmtK(dist, wy, k) * mix(amount, 1., uMistK));
  if (uClear > .01 && wy < 1000. && dist > 15.) {
    // Whatever stands in the cloud tops wears their exact colour at the waterline, so there is no line.
    // Above it mist climbs the walls in slow tongues, higher here than there.
    vec2 wxz = cameraPosition.xz + wd.xz * dist;
    float sh = seaH(wxz), up = wy - 700. - sh;
    if (up < 270.) {
      vec2 q = vec2((wxz.x + wxz.y) * .016 + uTime * .03, wy * .011 - uTime * .045);
      float n = vnoise(q) * .65 + vnoise(q * 2.7 + 9.) * .35;
      float reach = 80. + 190. * smoothstep(.25, .8, n);
      float m = 1. - smoothstep(12., 12. + reach, up);
      m = max(m * m * (3. - 2. * m), .45 * exp(-max(up, 0.) / 95.)) * smoothstep(270., 200., up);
      m *= uClear * smoothstep(15., 180., dist);
      if (m > .002) col = mix(col, seaShade(wxz, sh, seaSlope(wxz, sh), wd, dist), m);
    }
  }
  float far = unborn(viewPos);
  if (far > 0.) col = mix(col, beyond(wd), far);
  return col;
}
vec3 applyFog(vec3 col, vec3 viewPos, float amount){ return applyFogK(col, viewPos, amount, 1.); }
`;
