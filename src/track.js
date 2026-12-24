import * as THREE from 'three';
import { noise1, clamp, smooth, mulberry, hashI } from './util.js';
import { G, COMMON } from './glsl.js';

// side canals: how far to either side of the road a barge sails, and half the width kept open for it
export const CANAL = { reach: 125, half: 46 };
export const DS = 2; // metres between samples
export const RINGS = 64; // samples per chunk
export const CHUNK = DS * RINGS;
export const HALF_W = 10;
export const LM_TYPES = 15; // koi, rings, eye, solid, searchlights, flares, logo, duck, turtle, dinosaur, jellyfish, whale, dragon, lotus, car

const _o = {};
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3();

// The endless centreline. Heading stays within ~60 deg of -Z, so the track never crosses itself
// and the city can be laid out on a plain grid beneath it.
export class Track {
  constructor(seed, dbg = {}) {
    this.dbg = dbg;
    this.seed = seed;
    this.rnd = mulberry(seed * 7919 + 13);
    this.base = 0;
    this.S = [];
    this.x = 0;
    this.z = 0;
    this.tunnels = [];
    this.gantries = [];
    this.pads = [];
    this.landmarks = [];
    this._nextTunnel = dbg.tunnel ? 500 : 1800 + this.rnd() * 1500;
    this._tunEnd = -1;
    this._nextG = 260;
    this._nextPad = 500;
    this._nextLm = 420;
    this._lmBag = [];
    this.berths = [];   // barges tied up beside the road, or (cross) canals they sail over it by
    this._nextBerth = 500;
    this.opens = [];
    this.structs = [];
    this._nextOpen = dbg.open ? 300 : 2400 + this.rnd() * 2600;
    this._nextSt = dbg.st !== undefined ? 640 : 700 + this.rnd() * 600;
  }

  // Once every few minutes the road climbs out through the cloud deck, holds, and drops back in.
  climbAt(s) {
    const { a, b, R } = this.climbSpan(s);
    return smooth(a, a + R, s) * (1 - smooth(b, b + R, s));
  }
  // the climb nearest s: it rises over a..a+R, holds, and falls over b..b+R
  climbSpan(s) {
    const R = 3000;
    let a, len;
    if (this.dbg.climb) { a = 700 + Math.floor(Math.max(s - 700, 0) / 16000) * 16000; len = 2600; }
    else {
      const CL = 40000, k = Math.floor(s / CL);
      a = k * CL + (0.5 + 0.25 * hashI(k, this.seed, 51)) * CL;
      len = 2200 + 2000 * hashI(k, this.seed, 52);
    }
    return { a, b: a + R + len, R };
  }

  // how busy the city is here: long quiet stretches between the dense districts
  densityAt(s) {
    if (this.dbg.quiet) return 0.05;
    return Math.max(smooth(-0.5, 0.25, noise1(s / 4800, this.seed + 41)), 1 - s / 2500);
  }

  slotAt(s) {
    let w = 0;
    for (const o of this.opens) if (s > o.a && s < o.b) w = 3.6 * smooth(o.a, o.a + 50, s) * (1 - smooth(o.b - 50, o.b, s));
    return w;
  }

  yawFn(s) {
    const sd = this.seed;
    const A = 0.22 + 0.78 * smooth(-0.35, 0.45, noise1(s / 1700, sd + 1));
    return A * (0.78 * noise1(s / 540, sd + 2) + 0.26 * noise1(s / 235, sd + 3));
  }

  heightFn(s) {
    const sd = this.seed;
    const hill = smooth(-0.3, 0.5, noise1(s / 2300, sd + 7));
    return 128 + 70 * noise1(s / 1250, sd + 4) + hill * (19 * noise1(s / 350, sd + 5) + 4.5 * noise1(s / 120, sd + 6)) + 800 * this.climbAt(s);
  }

  _gen() {
    const i = this.base + this.S.length;
    const s = i * DS;
    const yaw = this.yawFn(s);
    const curv = (this.yawFn(s + 1) - this.yawFn(s - 1)) / 2;
    const y = this.heightFn(s);
    const pitch = Math.atan((this.heightFn(s + 1) - this.heightFn(s - 1)) / 2);
    const r = this.rnd;

    const climb = this.climbAt(s), dens = this.densityAt(s);
    if (s >= this._nextTunnel && (climb > 0.005 || this.climbAt(s + 1500) > 0.005)) this._nextTunnel = s + 500;
    if (s >= this._nextTunnel) {
      const len = 320 + r() * 760;
      this._tunEnd = s + len;
      this.tunnels.push({ a: s, b: s + len });
      this._nextTunnel = s + len + 2200 + r() * 4200;
    }
    const tun = s < this._tunEnd ? 1 : 0;
    const clearOfTunnel = !tun && this._nextTunnel - s > 900;

    // the deck opens: two rails over the drop
    if (s >= this._nextOpen) {
      if (!clearOfTunnel || climb > 0.02) this._nextOpen = s + 300;
      else {
        const len = 380 + r() * 420;
        this.opens.push({ a: s, b: s + len });
        this._nextOpen = s + len + 2600 + r() * 4400;
        this._nextPad = Math.max(this._nextPad, s + len + 60);
      }
    }
    // things built onto the road: barriers, control towers, service stations, slip roads
    if (s >= this._nextSt) {
      const lastOpen = this.opens[this.opens.length - 1];
      if (!clearOfTunnel || (lastOpen && s < lastOpen.b + 80) || this._nextOpen - s < 700 || Math.abs(curv) * 78 > 0.1) this._nextSt = s + 120;
      else {
        const k = this.dbg.st !== undefined ? this.dbg.st : [0, 0, 0, 1, 1, 2, 2, 3, 3, 3][Math.floor(r() * 10)];
        const len = k === 0 ? 220 + r() * 520 : k === 3 ? 420 : 90;
        this.structs.push({ s, type: k, side: r() < 0.5 ? -1 : 1, seed: r(), len, join: r() < 0.4, up: r() < 0.3 });
        this._nextSt = s + len + (500 + r() * 1500) * (0.6 + 0.8 * dens);
      }
    }

    if (s >= this._nextG) {
      const nearTunnel = tun || this._nextTunnel - s < 80;
      if (nearTunnel) this._nextG = s + 60;
      else if (r() < 0.3) {
        const n = 4 + Math.floor(r() * 7);
        const type = r() < 0.6 ? 1 : 0;
        const gap = type === 1 ? 18 : 26;
        const hue = r();
        for (let k = 0; k < n; k++) this.gantries.push({ s: s + k * gap, type, hue, seq: k });
        this._nextG = s + n * gap + (220 + r() * 420) * (3 - 2 * dens);
      } else {
        this.gantries.push({ s, type: [0, 0, 2, 3, 3][Math.floor(r() * 5)], hue: r(), seq: 0, seed: r() });
        this._nextG = s + (110 + r() * 380) * (3 - 2 * dens);
      }
    }
    if (s >= this._nextPad && this._nextOpen - s < 60) this._nextPad = s + 80;
    if (s >= this._nextPad) {
      this.pads.push({ s, lane: (r() - 0.5) * 9, len: 16 });
      this._nextPad = s + 420 + r() * 900;
    }
    if (s >= this._nextBerth) {
      const st = this.structs[this.structs.length - 1], op = this.opens[this.opens.length - 1];
      const busy = !clearOfTunnel || climb > 0.02 || this._nextSt - s < 200 || (st && st.s + st.len > s) || (op && op.b > s) || this._nextOpen - s < 200 || Math.abs(curv) * 78 > 0.16;
      if (busy) this._nextBerth = s + 40;
      else {
        this.berths.push({ s: s + 90, x: this.x + 90 * Math.sin(yaw), z: this.z - 90 * Math.cos(yaw), yaw, side: r() < 0.5 ? -1 : 1, seed: r(), cross: r() < 0.55 });
        this._nextBerth = s + 1000 + r() * 1300;
      }
    }
    if (s >= this._nextLm) {
      let type = this.dbg.lm !== undefined ? this.dbg.lm : -1;
      const side = r() < 0.5 ? -1 : 1, seed = r();
      if (this.dbg.lm === undefined && dens < 0.35) type = r() < 0.5 ? (r() < 0.5 ? 4 : 5) : -1;   // the quiet has only searchlights and flares
      const room = climb < 0.03 && this.climbAt(s + 400) < 0.03;
      // drawn from a shuffled bag, so every kind comes round once before any comes round again
      if (this.dbg.lm === undefined && dens >= 0.35 && room && !tun && s + 180 < this._nextTunnel) {
        if (!this._lmBag.length) {
          this._lmBag = Array.from({ length: LM_TYPES }, (_, k) => k);
          for (let k = LM_TYPES - 1; k > 0; k--) { const j = Math.floor(r() * (k + 1)); [this._lmBag[k], this._lmBag[j]] = [this._lmBag[j], this._lmBag[k]]; }
        }
        type = this._lmBag.pop();
      }
      if (type >= 0 && room) this.landmarks.push({ s, type, side, seed, tun });
      this._nextLm = s + (380 + r() * 620) * (2.2 - 1.2 * dens);
    }

    this.S.push({ x: this.x, y, z: this.z, yaw, pitch, roll: clamp(curv * 78, -0.62, 0.62), tun, curv, slot: this.slotAt(s) });
    this.x += Math.sin(yaw) * DS;
    this.z -= Math.cos(yaw) * DS;
  }

  get(i) {
    while (i >= this.base + this.S.length) this._gen();
    return this.S[Math.max(0, i - this.base)];
  }

  // drop everything more than `keep` metres behind s
  trim(s, keep = 1200) {
    const n = Math.floor((s - keep) / DS) - this.base;
    if (n > 512) {
      this.S.splice(0, n);
      this.base += n;
      const lim = s - keep;
      const f = (e) => (e.b ?? e.s) > lim;
      this.tunnels = this.tunnels.filter(f);
      this.gantries = this.gantries.filter(f);
      this.pads = this.pads.filter(f);
      this.landmarks = this.landmarks.filter(f);
      this.berths = this.berths.filter(f);
      this.opens = this.opens.filter(f);
      this.structs = this.structs.filter((e) => e.s + e.len > lim);
    }
  }

  at(s, o = _o) {
    const fi = Math.max(s / DS, this.base);
    const i = Math.floor(fi), t = fi - i;
    const a = this.get(i), b = this.get(i + 1);
    o.x = a.x + (b.x - a.x) * t;
    o.y = a.y + (b.y - a.y) * t;
    o.z = a.z + (b.z - a.z) * t;
    o.yaw = a.yaw + (b.yaw - a.yaw) * t;
    o.pitch = a.pitch + (b.pitch - a.pitch) * t;
    o.roll = a.roll + (b.roll - a.roll) * t;
    o.curv = a.curv + (b.curv - a.curv) * t;
    o.tun = a.tun;
    o.slot = a.slot + (b.slot - a.slot) * t;
    return o;
  }

  frame(s, F) {
    const o = this.at(s);
    const cy = Math.cos(o.yaw), sy = Math.sin(o.yaw), cp = Math.cos(o.pitch), sp = Math.sin(o.pitch);
    F.pos.set(o.x, o.y, o.z);
    F.fwd.set(sy * cp, sp, -cy * cp);
    _a.set(cy, 0, sy); // flat right
    _b.crossVectors(_a, F.fwd); // up before roll
    const cr = Math.cos(o.roll), sr = Math.sin(o.roll);
    F.up.copy(_b).multiplyScalar(cr).addScaledVector(_a, sr);
    F.right.copy(_a).multiplyScalar(cr).addScaledVector(_b, -sr);
    F.tun = o.tun;
    F.curv = o.curv;
    F.roll = o.roll;
    F.pitch = o.pitch;
    F.yaw = o.yaw;
    F.slot = o.slot;
    return F;
  }

  // sample index whose z is closest below the given z (z decreases with s)
  indexAtZ(z) {
    while (this.z > z - 50) this._gen();
    let lo = 0, hi = this.S.length - 1;
    while (hi - lo > 1) {
      const m = (lo + hi) >> 1;
      if (this.S[m].z > z) lo = m;
      else hi = m;
    }
    return this.base + lo;
  }

  // the tunnel at s, or the nearest one within reach of a reflection: how far off its two mouths are
  tube(s, o = {}) {
    this.get(Math.ceil((s + 400) / DS));   // far enough to know of one coming up
    o.a = o.b = 1e6;
    for (const t of this.tunnels) if (t.a - s < 400 && t.b - s > -400) { o.a = t.a - s; o.b = t.b - s; }
    return o;
  }

  inTunnel(a, b) {
    for (const t of this.tunnels) if (t.a < b && t.b > a) return true;
    return this._nextTunnel < b;
  }
}

export const newFrame = () => ({
  pos: new THREE.Vector3(), fwd: new THREE.Vector3(), up: new THREE.Vector3(), right: new THREE.Vector3(),
  tun: 0, curv: 0, roll: 0, pitch: 0, yaw: 0, slot: 0,
});

// ---------------------------------------------------------------------------------------------
// Geometry. One mesh per 128 m chunk, vertices local to the chunk's first sample so float
// precision never degrades however far the flight goes.

// cross-section, clockwise seen from behind: [x0,y0,x1,y1,part]
const PROFILE = [
  [-10, 0, 10, 0, 0], // road
  [10, 0, 11.3, 1.4, 1], // inner wall R
  [11.3, 1.4, 12.2, 1.4, 2], // top R
  [12.2, 1.4, 12.2, -1.0, 3], // outer R
  [12.2, -1.0, 8, -2.6, 4],
  [8, -2.6, -8, -2.6, 4.2], // belly
  [-8, -2.6, -12.2, -1.0, 4],
  [-12.2, -1.0, -12.2, 1.4, 3],
  [-12.2, 1.4, -11.3, 1.4, 2],
  [-11.3, 1.4, -10, 0, 1],
];
const ARCH = [];
const TUBE = { R: 12.2, H: 9.4 };
{
  const N = 12, { R, H } = TUBE;
  for (let k = 0; k < N; k++) {
    const a0 = (k / N) * Math.PI, a1 = ((k + 1) / N) * Math.PI;
    ARCH.push([R * Math.cos(a0), 1.4 + H * Math.sin(a0), R * Math.cos(a1), 1.4 + H * Math.sin(a1), 5, k / N, (k + 1) / N]);
  }
}

// What a mirror inside a tunnel sees. The reflection camera stands in one place and cannot do it: the lights are a few
// metres away and stream past. So the ray is followed to the shell, and the lights there are worked out again.
// p: where it starts, d: where it goes (right, up, along the road). ends: metres to either mouth. Alpha is 0 where the
// ray leaves by a mouth, and the city shows after all.
export const TUBE_GLSL = /* glsl */ `
// lights h to either side of the middle of every period, out of focus by w: soft bumps that even out to their average
float comb(float x, float h, float w){
  float k = 1. / (39.5 * (h * h * .4 + w * w * .3));
  return min(2. * h * sqrt(1. + 6.283 * k) * exp(-k * (1. + cos(6.28318 * x))), 1.);
}
vec4 tubeRay(vec3 p, vec3 d, vec2 ends, float s, vec3 edge, float blur, float px){
  vec2 q = vec2(p.x / ${TUBE.R.toFixed(2)}, (p.y - 1.4) / ${TUBE.H.toFixed(2)}), e = vec2(d.x / ${TUBE.R.toFixed(2)}, d.y / ${TUBE.H.toFixed(2)});
  float A = max(dot(e, e), 1e-6), B = dot(q, e), C = min(dot(q, q) - 1., 0.);
  float t = (-B + sqrt(B * B - A * C)) / A;
  bool deck = d.y < 0. && p.y - 1.4 + d.y * t < -1.4;
  if (deck) t = max(-p.y / d.y, 0.);
  float z = t * d.z, w = t * blur, wz = max(w * 2., px), soft = 1. + wz * .5;
  float hit = smoothstep(ends.x - soft, ends.x + soft, z) * (1. - smoothstep(ends.y - soft, ends.y + soft, z));
  if (hit <= 0.) return vec4(0.);
  vec3 c = vec3(.012) + edge * .02;
  float at = s + z;
  if (deck) {
    float k = .2 + w;
    c += edge * 2. * .2 / k * exp(-pow((abs(p.x + d.x * t) - 9.35) / k, 2.));
  } else {
    vec2 h = q + e * t;
    float u = atan(h.y, h.x) / 3.14159265, k = .004 + w / 34.;
    vec3 g = vec3(u - .12, u - .88, u - .5) / vec3(k, k, k + .01);
    g = exp(-g * g);
    c += mix(edge, vec3(1.), .35) * comb(at / 16., .0275, wz / 16.) * 3.2;
    c += vec3(1., .82, .6) * (g.x + g.y) * .004 / k * 1.6 * comb(at / 16. + .1, .4, wz / 16.);
    c += edge * g.z * .014 / (k + .01) * 1.6 * comb(at / 4. + .2, .3, wz / 4.);
  }
  return vec4(c, hit);
}`;

const trackVert = /* glsl */ `
attribute vec4 aData; // u, sLocal, part, pad
attribute vec4 aCol; // edge colour, pad lane
attribute float aSlot;
attribute vec4 aTube; // place in the cross-section, metres to the mouths of the tunnel
attribute vec3 aRight; attribute vec3 aFwd;
varying vec4 vData; varying vec4 vCol; varying vec3 vN; varying vec3 vView; varying float vSlot;
varying vec4 vTube; varying vec3 vRight; varying vec3 vFwd;
void main(){
  vTube = aTube; vRight = aRight; vFwd = aFwd;
  vData = aData; vCol = aCol; vN = normal; vSlot = aSlot;
  vec4 mv = modelViewMatrix * vec4(position, 1.);
  vView = mv.xyz;
  gl_Position = projectionMatrix * mv;
}`;

const trackFrag = /* glsl */ `
${COMMON}
${TUBE_GLSL}
uniform samplerCube uEnv;
uniform float uWet;
uniform vec3 uShipV; uniform vec3 uShipFwdV; uniform vec3 uShipCol; uniform float uBoost;
varying vec4 vData; varying vec4 vCol; varying vec3 vN; varying vec3 vView; varying float vSlot;
varying vec4 vTube; varying vec3 vRight; varying vec3 vFwd;

void main(){
  float u = vData.x, s = vData.y, part = vData.z, pad = vData.w;
  float merge = clamp(-vSlot, 0., 1.);   // 1 where the barrier is dropped for a slip road or a station
  // where the deck opens, the middle of the road and the belly under it are simply not there
  if (vSlot > .02) {
    if (part < .5 && abs(u) < vSlot) discard;
    if (part > 4.1 && part < 4.3 && abs(8. - 16. * u) < vSlot) discard;
  }
  vec3 edge = vCol.rgb;
  vec3 V = worldDir(vView);
  vec3 N = normalize(vN);
  bool back = dot(N, V) > 0.;
  if (back) N = -N;
  float dist = length(vView);
  vec3 col = vec3(0.);
  float rough = 0.5, wet = 0.;
  vec3 em = vec3(0.);

  if (part < 0.5) {
    // --- road deck: wet black composite, seams, lane light
    float seam = smoothstep(0.05, 0.0, abs(fract(s / 8.) - .5) - .492);
    float grit = vnoise(vec2(u * 9., s * 2.5)) * .5 + vnoise(vec2(u * 31., s * 7.)) * .5;
    grit = mix(grit, .5, smoothstep(14., 70., dist));
    float pud = smoothstep(.42, .7, fbm(vec2(u * .16, s * .045)));
    col = vec3(.009, .010, .013) * (.7 + .6 * grit) * (1. - .5 * seam);
    rough = mix(.5, .1, pud) + seam * .3 + grit * .08;
    wet = mix(.55, 1., pud);
    float ax = abs(u);
    float line = smoothstep(.22, .12, abs(ax - 9.35));
    em += edge * line * 2.0 * (1. - merge);
    em += edge * smoothstep(1.6, 0., abs(ax - 9.35)) * .1 * (1. - merge);
    float dash = step(fract(s / 16.), .4) * smoothstep(.1, .05, abs(ax - .0)) ;
    em += vec3(.7, .8, 1.) * dash * .5;
    float lane = step(fract(s / 32.), .5) * smoothstep(.07, .03, abs(ax - 4.8));
    em += vec3(.5, .6, .8) * lane * .16;
    // boost pad chevrons
    float px = u - vCol.a;
    float inPad = pad * smoothstep(4.2, 3.9, abs(px));
    float chev = fract((s + abs(px) * .9) / 3.2 - uTime * 2.6);
    float cm = smoothstep(.0, .08, chev) * smoothstep(.5, .42, chev);
    em += inPad * (cm * vec3(1., .5, .07) * 2.4 + vec3(.2, .08, .0));
    float lip = step(.02, vSlot) * smoothstep(.5, .0, ax - vSlot);
    em += mix(edge, vec3(1., .75, .4), .5) * lip * (1.2 + .8 * step(.5, fract(s / 4.)));
  } else if (part < 1.5) {
    // --- inner wall: marker lights that stream past
    col = vec3(.014, .015, .018);
    rough = .35; wet = .6;
    float m = smoothstep(.2, .17, abs(fract(s / 8.) - .5)) * smoothstep(.07, .035, abs(u - .55));
    em += edge * m * 1.5 * (1. - merge);
    em += edge * smoothstep(.07, .0, abs(u - .95)) * .7 * (1. - merge);
    col = mix(col, vec3(.009, .010, .013), merge); wet = mix(wet, .8, merge);
  } else if (part < 2.5) {
    col = vec3(.02); rough = .4; wet = .5;
    em += edge * .12 * step(fract(s / 4.), .5) * (1. - merge);
  } else if (part < 4.5) {
    // --- flanks and belly
    col = vec3(.009, .01, .012) * (.7 + .6 * vnoise(vec2(u * 2., s * .2)));
    rough = .7; wet = .25;
    float rib = smoothstep(.06, .0, abs(fract(s / 16.) - .5) - .47);
    col *= 1. - .6 * rib;
    if (part > 4.3) { col = vec3(.012); em += vec3(1., .6, .25) * smoothstep(.12, .0, u) * .8 + edge * step(.5, fract(s / 8.)) * smoothstep(.06, .0, abs(u - .5)) * .8; }
  } else {
    // --- tunnel shell
    if (back) {
      col = vec3(.006); rough = .9; wet = .1;
    } else {
      float panel = smoothstep(.02, .0, abs(fract(u * 6.) - .5) - .48) + smoothstep(.03, .0, abs(fract(s / 8.) - .5) - .485);
      col = vec3(.016, .017, .02) * (1. - .5 * clamp(panel, 0., 1.));
      rough = .3; wet = .85;
      float rib = smoothstep(.035, .02, abs(fract(s / 16.) - .5));
      em += mix(edge, vec3(1.), .35) * rib * 3.2;
      float strip = smoothstep(.005, .002, abs(u - .12)) + smoothstep(.005, .002, abs(u - .88));
      em += vec3(1., .82, .6) * strip * 1.6 * step(fract(s / 16.), .8);
      float top = smoothstep(.02, .01, abs(u - .5)) * step(fract(s / 4.), .6);
      em += edge * top * 1.6;
    }
  }

  // wet reflection of the city
  vec2 rp = vec2(u * 1.7, s * .35) + vec2(0., uTime * .6);
  if (part < .5) rough = mix(rough * .4, rough, uRain);
  vec3 rn = vec3(vnoise(rp * 1.3) - .5, 0., vnoise(rp * 1.3 + 31.) - .5) * rough * .22 * smoothstep(160., 30., dist) * (.2 + .8 * uRain);
  vec3 Nr = normalize(N + rn * step(part, .5));
  vec3 R = reflect(V, Nr);
  float ndv = max(dot(-V, Nr), 0.);
  float F = .04 + .96 * pow(1. - ndv, 3.2);
  vec3 env = textureLod(uEnv, R, 1.2 + rough * 6.).rgb;
  // vertical smear, the way neon drags down a wet street
  env += textureLod(uEnv, normalize(R + vec3(0., .18, 0.)), 2.5 + rough * 5.).rgb * .6;
  env += textureLod(uEnv, normalize(R + vec3(0., .42, 0.)), 3.5 + rough * 4.).rgb * .35;
  // under a roof it is the tunnel that shows, and no light comes in from the city
  float roofed = 0.;
  if (vTube.z < 9e5) {
    float px = length(vView) * .004;
    if (part < 2.5 || (part > 4.5 && !back)) {
      vec3 up = cross(vRight, vFwd), p = vec3(vTube.xy, 0.), r = normalize(mix(reflect(V, N), R, .6)), d = vec3(dot(r, vRight), dot(r, up), dot(r, vFwd));
      if (part < .5) d.y = max(d.y, .6 * dot(reflect(V, N), up));   // a ripple never tips the mirror under the road
      vec4 near = tubeRay(p, d, vTube.zw, s, edge, .015 + rough * .1, px), wide = tubeRay(p, d, vTube.zw, s, edge, .12 + rough * .3, px);
      env = mix(env, near.rgb * .9 + wide.rgb * .6, near.a);
      roofed = smoothstep(-4., 4., -vTube.z) * smoothstep(-4., 4., vTube.w);
    }
  }
  col += env * F * wet * uWet * 1.25;
  col += skyBase(N) * .05 * (1. - roofed);
  vec3 sp = spill(vView, N) * (1. - roofed);
  col += sp * (.012 + .05 * wet * F) ;
  col += vec3(.05) * lampLight(vView, N) + lampSpec(vView, Nr, V, mix(60., 500., wet)) * F * wet * 1.5;

  // the ship's own light on the road
  vec3 dp = vView - uShipV;
  float d2 = dot(dp, dp);
  float along = dot(dp, uShipFwdV);
  vec3 lat = dp - uShipFwdV * along;
  float under = exp(-d2 / 26.);
  float beam = smoothstep(-2., 6., along) * exp(-max(along, 0.) / 46.) * exp(-dot(lat, lat) / (10. + max(along, 0.) * 1.6));
  float tail = smoothstep(2., -3., along) * exp(clamp(along, -60., 0.) / (7. + 9. * uBoost)) * exp(-dot(lat, lat) / 9.);
  vec3 lit = uShipCol * (under * .8 + tail * (.5 + 2. * uBoost)) + vec3(.9, .95, 1.) * beam * .3;
  col += lit * (.03 + .1 * wet) * (part < 4.5 ? 1. : .5);

  col += em;
  gl_FragColor = vec4(applyFog(col, vView, mix(1., .8, clamp(dot(em, vec3(.4)), 0., 1.))), 1.);
}`;

const boxVert = /* glsl */ `
attribute vec4 aEm; attribute vec3 aDim;
varying vec4 vEm; varying vec3 vN; varying vec3 vView; varying vec3 vP; varying vec3 vDim;
void main(){
  vEm = aEm; vP = position * aDim; vDim = aDim;
  vN = normalize(mat3(instanceMatrix) * normal);
  vec4 mv = modelViewMatrix * instanceMatrix * vec4(position, 1.);
  vView = mv.xyz;
  gl_Position = projectionMatrix * mv;
}`;
// kinds (aEm.a): 0 concrete, 1 light, 2 pulsing light, 3 a lower road with traffic, 4 concrete with a lit window band
const boxFrag = /* glsl */ `
${COMMON}
varying vec4 vEm; varying vec3 vN; varying vec3 vView; varying vec3 vP; varying vec3 vDim;
void main(){
  vec3 N = normalize(vN);
  vec3 V = worldDir(vView);
  vec3 col;
  float fogK = 1., k = vEm.a;
  if (k > .5 && k < 2.5) {
    float pulse = k > 1.5 ? (.55 + .45 * sin(uTime * 9. + k * 40.)) : 1.;
    col = vEm.rgb * 3.4 * pulse; fogK = .75;
  } else {
    vec3 an = abs(normalize(cross(dFdx(vP), dFdy(vP))));
    vec2 fuv = an.x > .5 ? vP.zy : an.y > .5 ? vP.xz : vP.xy;
    float stain = fbm(fuv * vec2(.3, .05) + vDim.xy);
    float boards = .93 + .07 * step(.5, fract(fuv.y / .6));
    float joint = 1. - .35 * smoothstep(.04, .0, abs(fract(fuv.x / 3.9) - .5) - .47);
    vec3 alb = vec3(.085, .079, .071) * (.5 + .75 * stain) * boards * joint;
    vec3 light = skyBase(N) * 2.4 + uFogGlow * .9 + vec3(.028, .03, .036) + spill(vView, N) * 1.3 + lampLight(vView, N);
    light += uFlash * vec3(.5, .6, .9) * (.2 + .8 * max(dot(N, uFlashDir), 0.));
    col = alb * light;
    vec3 em = vec3(0.);
    if (k > 3.5 && an.y < .5) {
      float hh = an.x > .5 ? vDim.y : vDim.y;
      float band = smoothstep(.27, .24, abs(vP.y) / hh);
      float bay = floor(fuv.x / 2.3), f = fract(fuv.x / 2.3);
      float mull = smoothstep(.04, .08, f) * smoothstep(.96, .92, f);
      float lit = step(.3, hash11(bay * 1.7 + vDim.z));
      em = vEm.rgb * band * mull * (.12 + 1.5 * lit * (.5 + .5 * hash11(bay + 3.)));
      col = mix(col, vec3(.004), band * mull);
    } else if (k > 2.5 && k < 3.5) {
      // a road far below: lamps down both kerbs, headlights one way and tail lights the other
      if (an.y > .5) {
        float z = vP.z / vDim.z, x = vP.x;
        float lamp = smoothstep(.06, .0, abs(abs(z) - .44)) * smoothstep(.3, .0, abs(fract(x / 16.) - .5));
        float h1 = smoothstep(.93, 1., fract(x / 31. - uTime * .7 + vDim.y)) * smoothstep(.1, .0, abs(z - .2));
        float h2 = smoothstep(.93, 1., fract(-x / 27. - uTime * .6 + vDim.y)) * smoothstep(.1, .0, abs(z + .2));
        em = vec3(1., .5, .16) * lamp * 2.2 + vec3(1., .92, .8) * h1 * 2.6 + vec3(1., .08, .04) * h2 * 2.;
      }
    }
    col += em;
    fogK = mix(1., .78, clamp(dot(em, vec3(.5)), 0., 1.));
  }
  gl_FragColor = vec4(applyFog(col, vView, fogK), 1.);
}`;

// steam off the streets, catching whatever light is passing
// the gap is closed with a pane of field-glass: you see the drop through it, but it is plainly a floor
const glassVert = /* glsl */ `
attribute vec3 aCol;
varying vec2 vUv; varying vec3 vView; varying vec3 vN; varying vec3 vCol;
void main(){ vUv = uv; vCol = aCol; vN = normal; vec4 mv = modelViewMatrix * vec4(position, 1.); vView = mv.xyz; gl_Position = projectionMatrix * mv; }`;
const glassFrag = /* glsl */ `
${COMMON}
uniform samplerCube uEnv;
varying vec2 vUv; varying vec3 vView; varying vec3 vN; varying vec3 vCol;
void main(){
  float x = vUv.x, s = vUv.y;
  vec3 V = worldDir(vView), N = normalize(vN);
  if (dot(N, V) > 0.) N = -N;
  float F = .05 + .95 * pow(1. - max(dot(-V, N), 0.), 3.5);
  vec2 rp = vec2(x * 3., s * .5);
  vec3 Nr = normalize(N + vec3(vnoise(rp) - .5, 0., vnoise(rp + 31.) - .5) * .05 * uRain);
  vec3 env = textureLod(uEnv, reflect(V, Nr), 1.2).rgb;
  // emitters set into the rails throw beams across; a pulse runs down them
  float cross = smoothstep(.07, .0, abs(fract(s / 4.) - .5)) ;
  float fine = smoothstep(.04, .0, abs(fract(s / 1.) - .5)) * .12;
  float rail = smoothstep(.12, .0, 1. - abs(x)) + smoothstep(.03, .0, abs(x)) * .35;
  float pulse = .55 + .45 * smoothstep(.6, 1., sin(s * .12 - uTime * 5.));
  float hexa = smoothstep(.46, .5, abs(fract(x * 2.5 + floor(s / 2.) * .5) - .5)) * smoothstep(.4, .5, abs(fract(s / 2.) - .5) + .08) * .08;
  vec3 col = env * F * 1.3 + vCol * ((cross * 1.5 + fine + hexa) * pulse + rail * 1.2 + .035);
  col += vCol * .25 * F;
  float d = length(vView);
  float wy = cameraPosition.y + V.y * d;
  gl_FragColor = vec4(col * (1. - fogAmt(d, wy)) * (1. - unborn(vView)), 1.);
}`;
// thrusters under the sky bridge
const jetVert = /* glsl */ `
varying vec2 vUv; varying vec3 vView; varying vec3 vN;
void main(){ vUv = uv; vec4 mv = modelViewMatrix * instanceMatrix * vec4(position, 1.); vN = normalMatrix * mat3(instanceMatrix) * normal; vView = mv.xyz; gl_Position = projectionMatrix * mv; }`;
const jetFrag = /* glsl */ `
${COMMON}
varying vec2 vUv; varying vec3 vView; varying vec3 vN;
void main(){
  float t = 1. - vUv.y;   // 0 at the nozzle
  float fl = .75 + .25 * vnoise(vec2(t * 7. - uTime * 22., vUv.x * 9.));
  float a = pow(clamp(1. - t, 0., 1.), 2.) * fl * pow(abs(dot(normalize(vN), normalize(vView))), 1.2);
  vec3 c = mix(vec3(.25, .65, 1.), vec3(1.), pow(clamp(1. - t * 3., 0., 1.), 2.));
  gl_FragColor = vec4(c * a * 2.2 * exp(-length(vView) * uFogDensity * uAboveK * .5) * through(length(vView)), 1.);
}`;
const steamVert = /* glsl */ `
uniform float uTime;
attribute float aSeed;
varying vec2 vUv; varying vec3 vView; varying vec3 vN; varying float vSeed;
void main(){
  vUv = uv; vSeed = aSeed;
  vec3 p = position;
  p.xz *= 1. + .5 * sin(p.y * 9. + uTime * .4 + aSeed);
  p.x += .5 * sin(p.y * 5. - uTime * .3 + aSeed * 3.) * p.y;
  vec4 mv = modelViewMatrix * instanceMatrix * vec4(p, 1.);
  vN = normalMatrix * mat3(instanceMatrix) * normal;
  vView = mv.xyz;
  gl_Position = projectionMatrix * mv;
}`;
const steamFrag = /* glsl */ `
${COMMON}
varying vec2 vUv; varying vec3 vView; varying vec3 vN; varying float vSeed;
void main(){
  float n = fbm(vec2(vUv.x * 4. + vSeed, vUv.y * 3. - uTime * .32));
  float n2 = fbm(vec2(vUv.x * 9. - vSeed, vUv.y * 7. - uTime * .55) + n);
  float edge = pow(abs(dot(normalize(vN), normalize(vView))), 1.6);
  float a = edge * smoothstep(0., .2, vUv.y) * smoothstep(1., .35, vUv.y) * smoothstep(.25, .7, n * .6 + n2 * .5);
  vec3 lit = uFogGlow * 1.5 + vec3(.02, .022, .028) + spill(vView, -worldDir(vView)) * 2.2 + lampLight(vView, -worldDir(vView)) * .35;
  lit += uFlash * vec3(.5, .6, .9) * .6;
  float d = length(vView);
  gl_FragColor = vec4(lit * a * .85 * exp(-d * uFogDensity * .8) * through(d) * smoothstep(2., 14., d), 1.);
}`;

export function makeTrackMaterials(shipU) {
  const track = new THREE.ShaderMaterial({
    uniforms: { ...G, ...shipU },
    vertexShader: trackVert,
    fragmentShader: trackFrag,
    side: THREE.DoubleSide,
  });
  const box = new THREE.ShaderMaterial({ uniforms: { ...G }, vertexShader: boxVert, fragmentShader: boxFrag });
  const steam = new THREE.ShaderMaterial({ uniforms: { ...G }, vertexShader: steamVert, fragmentShader: steamFrag, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, side: THREE.DoubleSide });
  const add = { blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, side: THREE.DoubleSide };
  const glass = new THREE.ShaderMaterial({ uniforms: { ...G }, vertexShader: glassVert, fragmentShader: glassFrag, ...add });
  const jet = new THREE.ShaderMaterial({ uniforms: { ...G }, vertexShader: jetVert, fragmentShader: jetFrag, ...add });
  return { track, box, steam, glass, jet };
}

const BOX = new THREE.BoxGeometry(1, 1, 1);
const JET = new THREE.CylinderGeometry(2.4, 0.5, 1, 12, 1, true).translate(0, -0.5, 0);
const STEAM = new THREE.CylinderGeometry(1, 0.5, 1, 14, 8, true).translate(0, 0.5, 0);
const F0 = newFrame(), FU = newFrame();
// the same place, standing plumb: for things that are built up rather than laid along the road
function upright(F) {
  FU.pos.copy(F.pos);
  FU.up.set(0, 1, 0);
  FU.right.set(Math.cos(F.yaw), 0, Math.sin(F.yaw));
  FU.fwd.set(Math.sin(F.yaw), 0, -Math.cos(F.yaw));
  return FU;
}
const RAMP = [[-4.5, 0, 4.5, 0, 0], [4.5, 0, 5.3, 1.2, 1], [5.3, 1.2, 5.9, 1.2, 2], [5.9, 1.2, 5.9, -1.4, 3], [5.9, -1.4, -5.9, -1.4, 4], [-5.9, -1.4, -5.9, 1.2, 3], [-5.9, 1.2, -5.3, 1.2, 2], [-5.3, 1.2, -4.5, 0, 1]];
const _m = new THREE.Matrix4();

// Returns a Group positioned at the chunk origin. `paletteAt(s)` gives the district colours.
export function buildTrackChunk(track, c, mats, paletteAt, addSign) {
  const i0 = c * RINGS;
  const O = track.get(i0);
  const ox = O.x, oy = O.y, oz = O.z;
  const segs = PROFILE.length;
  const pos = [], nor = [], dat = [], col = [], idx = [], slt = [], tub = [], rgt = [], fwd = [];
  const sBase = (i0 % 512) * DS;
  const s0 = i0 * DS, s1 = s0 + CHUNK;
  const pads = track.pads.filter((p) => p.s + p.len > s0 && p.s < s1);

  const tube = track.tube(s0 + CHUNK / 2);
  const tubeA = tube.a + CHUNK / 2, tubeB = tube.b + CHUNK / 2;   // from the start of the chunk

  const ringStart = [];
  for (let r = 0; r <= RINGS; r++) {
    const s = (i0 + r) * DS;
    track.get(i0 + r + 1);
    track.frame(s, F0);
    const P = paletteAt(s);
    let pad = 0, lane = 0;
    for (const p of pads) if (s >= p.s && s <= p.s + p.len) { pad = 1; lane = p.lane; }
    ringStart.push(pos.length / 3);
    const slot = F0.slot;
    // the barrier drops to a kerb where a slip road or a station opens off the side
    let gapSide = 0, gapK = 1;
    for (const st of track.structs) {
      if (st.type === 3) { const t = (s - st.s) / st.len, tt = st.join ? 1 - t : t; if (t > 0 && t < 1 && tt < 0.36) { gapSide = st.side; gapK = smooth(0.29, 0.36, tt) + (1 - smooth(0, 0.03, tt)); } }
      else if (st.type === 2 && s > st.s - 4 && s < st.s + 70) { gapSide = st.side; gapK = 0; }
    }
    const SLOTW = [[-slot, 0, -slot, -2.6, 4.4], [slot, -2.6, slot, 0, 4.4]];
    const emit = (list) => {
      for (const q of list) {
        const dx = q[2] - q[0], dy = q[3] - q[1];
        const l = Math.hypot(dx, dy);
        let nx = -dy / l, ny = dx / l;
        _c.copy(F0.right).multiplyScalar(nx).addScaledVector(F0.up, ny);
        for (let e = 0; e < 2; e++) {
          const x = q[e * 2];
          let y = q[e * 2 + 1];
          if (y > 0 && q[4] < 4 && x * gapSide > 0) y *= Math.min(gapK, 1);
          slt.push(slot > 0.001 ? slot : x * gapSide > 0 ? Math.min(gapK, 1) - 1 : 0);
          pos.push(F0.pos.x - ox + F0.right.x * x + F0.up.x * y, F0.pos.y - oy + F0.right.y * x + F0.up.y * y, F0.pos.z - oz + F0.right.z * x + F0.up.z * y);
          nor.push(_c.x, _c.y, _c.z);
          tub.push(x, y, tubeA - (tube.a < 1e6 ? r * DS : 0), tubeB - (tube.a < 1e6 ? r * DS : 0));
          rgt.push(F0.right.x, F0.right.y, F0.right.z);
          fwd.push(F0.fwd.x, F0.fwd.y, F0.fwd.z);
          const u = q[4] === 0 ? x : q[4] === 5 ? q[5 + e] : e;
          dat.push(u, sBase + r * DS, q[4], q[4] === 0 ? pad : 0);
          col.push(P.edge.r, P.edge.g, P.edge.b, lane);
        }
      }
    };
    emit(PROFILE);
    emit(ARCH);
    emit(SLOTW);
  }
  const all = segs + ARCH.length + 2;
  for (let r = 0; r < RINGS; r++) {
    const tun = track.get(i0 + r).tun && track.get(i0 + r + 1).tun;
    const a = ringStart[r], b = ringStart[r + 1];
    for (let k = 0; k < all; k++) {
      if (k >= segs + ARCH.length) { if (track.get(i0 + r).slot + track.get(i0 + r + 1).slot < 0.02) continue; }
      else if (k >= segs && !tun) continue;
      const v = k * 2;
      idx.push(a + v, a + v + 1, b + v, a + v + 1, b + v + 1, b + v);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('aData', new THREE.Float32BufferAttribute(dat, 4));
  g.setAttribute('aCol', new THREE.Float32BufferAttribute(col, 4));
  g.setAttribute('aSlot', new THREE.Float32BufferAttribute(slt, 1));
  g.setAttribute('aTube', new THREE.Float32BufferAttribute(tub, 4));
  g.setAttribute('aRight', new THREE.Float32BufferAttribute(rgt, 3));
  g.setAttribute('aFwd', new THREE.Float32BufferAttribute(fwd, 3));
  g.setIndex(idx);
  const mesh = new THREE.Mesh(g, mats.track);
  mesh.frustumCulled = false;
  mesh.layers.set(1);

  const group = new THREE.Group();
  group.position.set(ox, oy, oz);
  group.add(mesh);
  const ramps = [];

  // --- props: pillars, gantries, hoops
  const boxes = [];
  const addBox = (F, x, y, z, sx, sy, sz, em, rot = 0) => {
    // box centred at track-local (x,y,z), axes along right/up/fwd, optional roll about fwd
    const cr = Math.cos(rot), sr = Math.sin(rot);
    _a.copy(F.right).multiplyScalar(cr).addScaledVector(F.up, sr);
    _b.copy(F.up).multiplyScalar(cr).addScaledVector(F.right, -sr);
    const p = new THREE.Vector3().copy(F.pos).addScaledVector(F.right, x).addScaledVector(F.up, y).addScaledVector(F.fwd, z);
    const m = new THREE.Matrix4().makeBasis(_a.clone().multiplyScalar(sx), _b.clone().multiplyScalar(sy), F.fwd.clone().multiplyScalar(sz));
    m.setPosition(p.x - ox, p.y - oy, p.z - oz);
    boxes.push({ m, em, dim: [sx, sy, sz] });
  };
  const dark = [0, 0, 0, 0];
  // a strut between two track-local points [x right, y up, z forward]
  const addStrut = (F, a, b, t, em = dark) => {
    const at = (q) => new THREE.Vector3().copy(F.pos).addScaledVector(F.right, q[0]).addScaledVector(F.up, q[1]).addScaledVector(F.fwd, q[2]);
    const A = at(a), B = at(b), d = B.clone().sub(A), len = d.length();
    d.divideScalar(len);
    const side = new THREE.Vector3().crossVectors(d, Math.abs(d.dot(F.fwd)) > 0.9 ? F.up : F.fwd).normalize(), third = new THREE.Vector3().crossVectors(side, d);
    const m = new THREE.Matrix4().makeBasis(side.multiplyScalar(t), d.multiplyScalar(len), third.multiplyScalar(t));
    A.add(B).multiplyScalar(0.5);
    m.setPosition(A.x - ox, A.y - oy, A.z - oz);
    boxes.push({ m, em, dim: [t, len, t] });
  };
  const rc = mulberry(hashI(c, track.seed, 611) * 4294967296);
  const steam = [];
  const jets = [];
  const HIGH = 430;   // above this nothing stands on the ground
  const pillar = (F, x, z, top, w = 5) => { if (F.pos.y > HIGH) return; const h = F.pos.y + top + 60; addBox(upright(F), x, top - h / 2, z, w, h, w, dark); };

  // support pillar: straight down into the smog
  {
    track.frame(s0 + 6, F0);
    const h = F0.pos.y > HIGH ? 0.01 : F0.pos.y + 60;
    if (F0.pos.y > HIGH) {
      // lifter: a machinery cradle slung under the deck, outriggers, four engines burning downward
      addBox(F0, 0, -5.2, 0, 17, 4.4, 12, dark);
      addBox(F0, 0, -6.2, 0, 44, 1.6, 4, dark);
      addBox(F0, 0, -8.4, 0, 9, 2.4, 9, [0.6, 0.85, 1, 4]);
      for (const sx of [-1, 1]) {
        addBox(F0, sx * 21, -6.4, 0, 7, 6.5, 15, dark);
        addBox(F0, sx * 21, -2.9, 0, 5, 0.6, 11, dark);
        addBox(F0, sx * 24.6, -5, 0, 0.3, 0.5, 9, [1, 0.12, 0.05, 1.7]);
        for (const sz of [-1, 1]) {
          addBox(F0, sx * 21, -10.2, sz * 4.4, 4.6, 1.2, 4.6, dark);
          addBox(F0, sx * 21, -10.9, sz * 4.4, 3.4, 0.3, 3.4, [0.5, 0.8, 1, 1]);
          const jm = new THREE.Matrix4().makeBasis(F0.right, F0.up.clone().multiplyScalar(22 + rc() * 8), F0.fwd);
          const jp = F0.pos.clone().addScaledVector(F0.right, sx * 21).addScaledVector(F0.up, -11).addScaledVector(F0.fwd, sz * 4.4);
          jm.setPosition(jp.x - ox, jp.y - oy, jp.z - oz);
          jets.push(jm);
        }
      }
    }
    if (F0.pos.y <= HIGH) {
      // pier: twin legs tied together on the way down, a hammerhead with raking struts under the deck.
      // The head lies against the belly and leans with the road; the legs stay plumb and are cut to meet it.
      const U = upright(F0), cr = Math.cos(F0.roll), sr = Math.sin(F0.roll);
      const plumb = (x, y) => [x * cr + y * sr, y * cr - x * sr, 0];   // a point on the leaning road, seen from the plumb frame
      for (const sx of [-1, 1]) {
        const top = (-3.7 - sx * 2.9 * sr) / cr;
        addBox(U, sx * 2.9, top - h / 2, 0, 2.5, h, 4.2, dark);
        addStrut(U, [sx * 3.4, -17, 0], plumb(sx * 9.6, -3.1), 1.5);
        addBox(F0, sx * 9.6, -2.7, 0, 3.4, 1.2, 5, dark);
      }
      addBox(F0, 0, -3.5, 0, 17, 1.7, 5.4, dark);
      for (let y = 17; y < Math.min(h, 150); y += 27) {
        addBox(U, 0, -y, 0, 3.4, 2.2, 3, dark);
        addStrut(U, [-1.8, -y - 2, 0], [1.8, -y - 25, 0], 0.7);
      }
      addBox(U, 4.3, -15, 0, 0.3, 0.8, 0.8, [1, 0.5, 0.18, 1]);
    }
  }
  // outriggers carrying the barriers, a cable tray slung under each side
  for (let s = s0 + 8; s < s1; s += 16) {
    track.frame(s, F0);
    if (F0.tun > 0.5) continue;
    for (const sx of [-1, 1]) { addStrut(F0, [sx * 8.4, -2.9, 0], [sx * 12.5, -0.6, 0], 0.55); addBox(F0, sx * 12.45, -0.1, 0, 0.5, 2.2, 0.7, dark); }
    addBox(F0, 9.2, -2.75, 0, 0.8, 0.4, 16, dark);
  }

  // under an open deck: other roads crossing far below, and steam coming up through the gap
  const openHere = track.get(i0 + RINGS / 2).slot > 1;
  if (openHere) {
    const n = 1 + Math.floor(rc() * 2);
    for (let k = 0; k < n; k++) {
      track.frame(s0 + 20 + rc() * 90, F0);
      addBox(upright(F0), (rc() - 0.5) * 60, -34 - rc() * 56, 0, 300, 1.6, 12, [0, 0, 0, 3], 0);
    }
  }
  if (!track.get(i0).tun && !track.get(i0 + RINGS).tun && track.climbAt(s0) < 0.25) {
    const dens = track.densityAt(s0);
    const n = openHere ? 2 : rc() < 0.1 + 0.3 * dens ? 1 : 0;
    for (let k = 0; k < n; k++) {
      track.frame(s0 + rc() * CHUNK, F0);
      const lat = openHere && k === 0 ? (rc() - 0.5) * 4 : (rc() < 0.5 ? -1 : 1) * (17 + rc() * 16);
      const R = 5 + rc() * 6, H = 95 + rc() * 60, base = -62 - rc() * 20;
      const m = new THREE.Matrix4().makeScale(R, H, R);
      m.setPosition(F0.pos.x - ox + F0.right.x * lat, F0.pos.y + base - oy, F0.pos.z - oz + F0.right.z * lat);
      steam.push({ m, seed: rc() * 50 });
    }
  }

  // ---- things built onto the road
  const WIN = [1, 0.72, 0.4, 4], WINC = [0.6, 0.85, 1, 4];
  for (const st of track.structs) {
    const sd = st.side;
    if (st.type === 0) {
      // sound barrier: leaning concrete panels down one side
      for (let ss = Math.ceil(Math.max(st.s, s0) / 8) * 8; ss < Math.min(st.s + st.len, s1); ss += 8) {
        track.frame(ss, F0);
        const k = Math.round(ss / 8);
        const end = Math.min(1, (ss - st.s) / 24, (st.s + st.len - ss) / 24);
        const H = 4 + 7 * end;
        addBox(F0, sd * 13.0, 1.4 + H / 2, 0, 0.5, H, 7.8, dark, sd * 0.13);
        addBox(F0, sd * 13.6, 1.2 + H / 2, 4, 0.9, H + 1, 0.7, dark, sd * 0.13);
        if (k % 3 === 0) addBox(F0, sd * 12.15, 1.2 + H, 0, 0.25, 0.25, 2.6, [1, 0.55, 0.2, 1]);
        if (k % 9 === 4) pillar(F0, sd * 13.8, 0, -1, 1.6);
      }
    } else if (st.s >= s0 && st.s < s1) {
      const P = paletteAt(st.s);
      const cc = P.neon[Math.floor(st.seed * 4) % 4];
      if (st.type === 1) {
        // control tower: a shaft beside the road, a glazed cab cantilevered off the top
        track.frame(st.s, F0);
        const U = upright(F0), H = 38 + st.seed * 30;
        pillar(F0, sd * 20, 0, H, 7.5);
        addBox(U, sd * 14.6, -0.7, 0, 6.5, 1.3, 5.5, dark);
        addBox(U, sd * 17.5, H - 0.7, 0, 20, 1.4, 18, dark);
        addBox(U, sd * 17.5, H + 2.6, 0, 17, 5.2, 15, st.seed > 0.5 ? WIN : WINC);
        addBox(U, sd * 17.5, H + 5.8, 0, 20, 1.1, 18, dark);
        addBox(U, sd * 21, H + 8.4, 3, 6, 4, 7, dark);
        addBox(U, sd * 14.5, H + 15, -5, 0.4, 18, 0.4, dark);
        addBox(U, sd * 14.5, H + 24.4, -5, 0.8, 0.8, 0.8, [1, 0.1, 0.05, 1.7]);
        for (const z of [-6, 6]) addBox(U, sd * 9.4, H - 1.7, z, 1.3, 0.5, 1.3, [0.8, 0.88, 1, 1]);
        addBox(U, sd * 16.3, H * 0.5, 0, 0.2, H * 0.7, 0.6, [cc.r, cc.g, cc.b, 1]);
      } else if (st.type === 2) {
        // service station: a platform off the side, a slab canopy, pumps, a kiosk, parked rigs
        track.frame(st.s + 34, F0);
        const U = upright(F0);
        addBox(U, sd * 25.2, -0.9, 0, 26, 1.8, 84, dark);
        pillar(F0, sd * 26, -24, -1.8, 6); pillar(F0, sd * 26, 24, -1.8, 6);
        addBox(U, sd * 24, 10.3, 0, 23, 1.4, 64, dark);
        for (const z of [-27, 0, 27]) for (const x of [15, 33.5]) addBox(U, sd * x, 4.8, z, 1.3, 9.7, 1.3, dark);
        for (const x of [18.5, 24, 29.5]) addBox(U, sd * x, 9.5, 0, 0.35, 0.14, 58, [0.5, 0.43, 0.3, 1]);
        addBox(U, sd * 35.2, 3.6, -8, 6, 7.2, 42, WIN);
        for (const z of [-24, -8, 8, 24]) { addBox(U, sd * 20, 1.2, z, 0.9, 2.4, 0.6, dark); addBox(U, sd * 20, 2.5, z, 0.9, 0.22, 0.6, [0.2, 1, 0.5, 1]); }
        addBox(U, sd * 36.5, 14, 36, 1.6, 30, 1.6, dark);
        addBox(U, sd * 36.5, 25, 36, 0.6, 7, 13, [cc.r * 0.6, cc.g * 0.6, cc.b * 0.6, 1]);
        for (const z of [-14, 15]) {
          // parked rigs: cab, sleeper, a ribbed trailer up on its pods
          const X = sd * 27.5;
          addBox(U, X, 2.0, z - 7.2, 3.6, 2.6, 2.4, dark); addBox(U, X, 2.9, z - 5.2, 3.8, 4, 2, dark);
          addBox(U, X, 2.7, z - 8.45, 3, 0.8, 0.15, WIN);
          addBox(U, X, 3.1, z + 2.2, 4.4, 4.2, 12, dark);
          for (let k = 0; k < 7; k++) for (const sx of [-1, 1]) addBox(U, X + sx * 2.25, 3.1, z - 3.2 + k * 1.8, 0.16, 4, 0.3, dark);
          for (const dz of [-6.4, 0, 5.6]) for (const sx of [-1, 1]) addBox(U, X + sx * 1.9, 0.45, z + dz, 0.9, 0.6, 2.6, dark);
          addBox(U, X, 5.0, z + 8.24, 3, 0.2, 0.1, [1, 0.08, 0.04, 1]);
        }
      } else {
        // slip road: peels off through the kerb, drops (or climbs) away and runs into a portal block
        const rp = [], rn = [], rd = [], rcol = [], rs = [], ri = [];
        const n = Math.floor(st.len / 4);
        const E = P.edge;
        let endF = null;
        for (let i = 0; i <= n; i++) {
          const t = i / n, s = st.s + t * st.len, tt = st.join ? 1 - t : t;
          track.frame(s, F0);
          const off = sd * (6.5 + 13 * smooth(0, 0.32, tt) + 60 * Math.pow(Math.max(tt - 0.3, 0), 1.7));
          const dy = (st.up ? 1 : -1) * 42 * smooth(0.36, 1, tt) - 0.07;
          const inner = smooth(0.33, 0.44, tt);
          for (const q of RAMP) {
            const dx = q[2] - q[0], dyq = q[3] - q[1], l = Math.hypot(dx, dyq);
            _c.copy(F0.right).multiplyScalar(-dyq / l).addScaledVector(F0.up, dx / l);
            for (let e = 0; e < 2; e++) {
              const x = q[e * 2];
              let y = q[e * 2 + 1];
              if (x * sd < 0 && q[4] >= 1) y = y > 0 ? y * inner : y;
              const X = off + x, Y = dy + y;
              rp.push(F0.pos.x - ox + F0.right.x * X + F0.up.x * Y, F0.pos.y - oy + F0.right.y * X + F0.up.y * Y, F0.pos.z - oz + F0.right.z * X + F0.up.z * Y);
              rn.push(_c.x, _c.y, _c.z);
              rd.push(q[4] === 0 ? x : e, (i * 4) % 1024, q[4], 0);
              rcol.push(E.r, E.g, E.b, 0);
              rs.push(0);
            }
          }
          if (i < n) for (let k = 0; k < RAMP.length; k++) { const a = i * RAMP.length * 2 + k * 2, b = a + RAMP.length * 2; ri.push(a, a + 1, b, a + 1, b + 1, b); }
          if (tt > 0.4 && i % 14 === 7) pillar(F0, off, 0, dy - 1.5, 3.2);
          if ((st.join && i === 0) || (!st.join && i === n)) endF = { off, dy, s };
        }
        const rg = new THREE.BufferGeometry();
        rg.setAttribute('position', new THREE.Float32BufferAttribute(rp, 3));
        rg.setAttribute('normal', new THREE.Float32BufferAttribute(rn, 3));
        rg.setAttribute('aData', new THREE.Float32BufferAttribute(rd, 4));
        rg.setAttribute('aCol', new THREE.Float32BufferAttribute(rcol, 4));
        rg.setAttribute('aSlot', new THREE.Float32BufferAttribute(rs, 1));
        // a slip road never runs through a tunnel
        rg.setAttribute('aTube', new THREE.Float32BufferAttribute(rs.flatMap(() => [0, 0, 1e6, 1e6]), 4));
        for (const k of ['aRight', 'aFwd']) rg.setAttribute(k, new THREE.Float32BufferAttribute(new Float32Array(rs.length * 3), 3));
        rg.setIndex(ri);
        const rm = new THREE.Mesh(rg, mats.track);
        rm.frustumCulled = false;
        rm.layers.set(1);
        ramps.push(rm);
        track.frame(endF.s, F0);
        const zo = st.join ? -14 : 14;
        addBox(F0, endF.off, endF.dy + 7, zo, 24, 22, 34, dark);
        pillar(F0, endF.off, zo, endF.dy - 4, 9);
        const ec = [E.r, E.g, E.b, 1], zf = st.join ? 3.2 : -3.2;
        addBox(F0, endF.off, endF.dy + 9.2, zf, 13.4, 0.3, 0.3, ec);
        for (const x of [-6.6, 6.6]) addBox(F0, endF.off + x, endF.dy + 4.6, zf, 0.3, 9.2, 0.3, ec);
      }
    }
  }

  for (const gy of track.gantries) {
    if (gy.s < s0 || gy.s >= s1) continue;
    track.frame(gy.s, F0);
    const P = paletteAt(gy.s);
    const cc = P.neon[Math.floor(gy.hue * P.neon.length) % P.neon.length];
    const em = [cc.r, cc.g, cc.b, 1];
    if (gy.type === 1) {
      // hoop: an octagon of light to fly through
      const R = 13.6, n = 8, side = 2 * R * Math.tan(Math.PI / n);
      for (let k = 0; k < n; k++) {
        const a = (k / n) * Math.PI * 2 + Math.PI / n;
        addBox(F0, Math.sin(a) * R, 4.2 + Math.cos(a) * R, 0, side + 0.3, 0.34, 0.5, em, -a);
        addBox(F0, Math.sin(a) * (R + 0.75), 4.2 + Math.cos(a) * (R + 0.75), 0, side + 0.9, 0.9, 1.5, dark, -a);   // the frame it is set in
        const b = a + Math.PI / n, Rv = (R + 0.8) / Math.cos(Math.PI / n);
        addBox(F0, Math.sin(b) * Rv, 4.2 + Math.cos(b) * Rv, 0, 1.5, 1.5, 2.1, dark, -b);
      }
      for (const sx of [-1, 1]) addStrut(F0, [sx * 14.4, 0.5, 0], [sx * 11.6, -1.4, 0], 0.9);
    } else if (gy.type === 2) {
      for (const sx of [-1, 1]) {
        addBox(F0, sx * 13.1, 9, 0, 1.0, 22, 1.4, dark);
        addBox(F0, sx * 12.5, 10, 0, 0.16, 18, 0.5, em);
        addBox(F0, sx * 13.1, 20.4, 0, 0.5, 0.5, 0.5, [1, 0.1, 0.05, 1.7]);
        addStrut(F0, [sx * 13.6, 13, 0], [sx * 15.8, -1.5, 0], 0.5); addStrut(F0, [sx * 15.8, -1.5, 0], [sx * 12.4, -1.6, 0], 0.5);
        for (const y of [3, 8, 13]) addBox(F0, sx * 14, y, 0, 1.2, 0.35, 0.35, dark);
      }
    } else {
      for (const sx of [-1, 1]) {
        for (const z of [-0.75, 0.75]) addBox(F0, sx * 12.9, 4.4, z, 0.6, 11.6, 0.4, dark);
        for (let k = 0; k < 4; k++) addStrut(F0, [sx * 12.9, 0.4 + k * 2.6, k % 2 ? -0.75 : 0.75], [sx * 12.9, 3 + k * 2.6, k % 2 ? 0.75 : -0.75], 0.24);
        addStrut(F0, [sx * 12.9, 7.6, 0], [sx * 9.6, 10.4, 0], 0.4);
        addBox(F0, sx * 12.9, -0.6, 0, 1.6, 1.8, 2.8, dark);
      }
      // the crossbeam: two pairs of chords laced together, floods hung underneath
      for (const z of [-0.75, 0.75]) { addBox(F0, 0, 11.6, z, 27, 0.3, 0.3, dark); addBox(F0, 0, 10.35, z, 27, 0.35, 0.35, dark); }
      for (let k = 0; k < 12; k++) for (const z of [-0.75, 0.75]) addStrut(F0, [-13 + k * 2.17, k % 2 ? 10.4 : 11.6, z], [-13 + (k + 1) * 2.17, k % 2 ? 11.6 : 10.4, z], 0.2);
      for (const x of [-7, 0, 7]) { addBox(F0, x, 10.1, 0.75, 1.5, 0.4, 0.8, dark); addBox(F0, x, 9.86, 0.75, 1.2, 0.08, 0.6, [0.55, 0.6, 0.7, 1]); }
      addBox(F0, 0, 9.9, -0.2, 23, 0.14, 0.3, em);
      for (const sx of [-1, 1]) addBox(F0, sx * 12.4, 5, -0.3, 0.14, 9, 0.3, em);
      if (gy.type === 3 && addSign) addSign(group, F0, gy, ox, oy, oz, P);
    }
  }

  if (boxes.length) {
    const im = new THREE.InstancedMesh(BOX, mats.box, boxes.length);
    const emA = new Float32Array(boxes.length * 4), dimA = new Float32Array(boxes.length * 3);
    boxes.forEach((b, i) => { im.setMatrixAt(i, b.m); emA.set(b.em, i * 4); dimA.set(b.dim, i * 3); });
    im.geometry = BOX.clone();
    im.geometry.setAttribute('aEm', new THREE.InstancedBufferAttribute(emA, 4));
    im.geometry.setAttribute('aDim', new THREE.InstancedBufferAttribute(dimA, 3));
    im.frustumCulled = false;
    group.add(im);
  }
  for (const r of ramps) group.add(r);
  if (jets.length) {
    const jm = new THREE.InstancedMesh(JET, mats.jet, jets.length);
    jets.forEach((m, i) => jm.setMatrixAt(i, m));
    jm.frustumCulled = false; jm.layers.set(1);
    group.add(jm);
  }
  // field-glass over the open deck
  {
    const gp = [], gn = [], gu = [], gc = [], gi = [];
    let prev = -1;
    for (let r = 0; r <= RINGS; r++) {
      track.frame((i0 + r) * DS, F0);
      const w = F0.slot;
      if (w < 0.02) { prev = -1; continue; }
      const E = paletteAt((i0 + r) * DS).edge, base = gp.length / 3;
      for (const sx of [-1, 1]) {
        gp.push(F0.pos.x - ox + F0.right.x * sx * w - F0.up.x * 0.05, F0.pos.y - oy + F0.right.y * sx * w - F0.up.y * 0.05, F0.pos.z - oz + F0.right.z * sx * w - F0.up.z * 0.05);
        gn.push(F0.up.x, F0.up.y, F0.up.z); gu.push(sx, sBase + r * DS); gc.push(E.r, E.g, E.b);
      }
      if (prev >= 0) gi.push(prev, prev + 1, base, prev + 1, base + 1, base);
      prev = base;
    }
    if (gi.length) {
      const gg = new THREE.BufferGeometry();
      gg.setAttribute('position', new THREE.Float32BufferAttribute(gp, 3));
      gg.setAttribute('normal', new THREE.Float32BufferAttribute(gn, 3));
      gg.setAttribute('uv', new THREE.Float32BufferAttribute(gu, 2));
      gg.setAttribute('aCol', new THREE.Float32BufferAttribute(gc, 3));
      gg.setIndex(gi);
      const gm = new THREE.Mesh(gg, mats.glass);
      gm.frustumCulled = false; gm.layers.set(1); gm.renderOrder = 2;
      group.add(gm);
    }
  }
  if (steam.length) {
    const sm = new THREE.InstancedMesh(STEAM.clone(), mats.steam, steam.length);
    const sdA = new Float32Array(steam.length);
    steam.forEach((v, i) => { sm.setMatrixAt(i, v.m); sdA[i] = v.seed; });
    sm.geometry.setAttribute('aSeed', new THREE.InstancedBufferAttribute(sdA, 1));
    sm.frustumCulled = false;
    sm.layers.set(1);
    group.add(sm);
  }
  return group;
}

export function disposeGroup(g) {
  g.traverse((o) => { if (o.geometry && o.geometry !== BOX && o.geometry !== JET) o.geometry.dispose(); });
  g.removeFromParent();
}
