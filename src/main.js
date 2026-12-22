import * as THREE from 'three';
import { G, CLOUD_TOP } from './glsl.js';
import { Megas, makeCloudSea } from './far.js';
import { clamp, lerp, smooth, damp, hashI, noise1, mulberry } from './util.js';
import { Track, newFrame, buildTrackChunk, makeTrackMaterials, disposeGroup, CHUNK } from './track.js';
import { City, CITY_CHUNK } from './city.js';
import { initSigns, buildSigns, tileRect, H_TILES } from './signs.js';
import { Ship } from './ship.js';
import { makeSky, makeGround, makeRain } from './fx.js';
import { Post } from './post.js';
import { Landmarks } from './landmarks.js';
import { Hauler } from './hauler.js';
import { Governor, LEVELS, pixelRatio } from './quality.js';
import { Barges } from './barges.js';
import { Skylands, warmDome } from './skyland.js';
import { createAudio } from './audio.js';

const errBox = document.getElementById('err');
const showErr = (m) => { errBox.style.display = 'block'; errBox.textContent += m + '\n'; };
window.addEventListener('error', (e) => showErr(`${e.message} @ ${e.filename?.split('/').pop()}:${e.lineno}`));
window.addEventListener('unhandledrejection', (e) => showErr(String(e.reason)));

const Q = new URLSearchParams(location.search);
const SEED = Q.has('seed') ? +Q.get('seed') : (Math.random() * 1e9) | 0;
const rnd = mulberry(SEED ^ 0x5bd1e995);

// ---------------------------------------------------------------- renderer
const canvas = document.getElementById('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false, depth: false });
renderer.debug.onShaderError = (gl, prog, vs, fs) => {
  showErr('SHADER: ' + (gl.getShaderInfoLog(vs) || '') + (gl.getShaderInfoLog(fs) || '') + (gl.getProgramInfoLog(prog) || ''));
};
renderer.toneMapping = THREE.NoToneMapping;
renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
const post = new Post(renderer);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(74, 1, 0.3, 6500);
camera.layers.enable(1);

// how much of everything this machine can take: ?q=0..6 pins it, otherwise it finds out, and remembers for next time
const store = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* private window */ } } };
const governor = new Governor(Q.has('q') ? +Q.get('q') : +store.get('tears.quality') || 0);
function resize() {
  const w = innerWidth, h = innerHeight;
  const pr = pixelRatio(governor.level, w, h, devicePixelRatio), q = LEVELS[governor.level];
  post.samples = q.msaa;
  post.u.uTaps.value = q.taps;
  renderer.setPixelRatio(pr);
  renderer.setSize(w, h, true);
  const W = renderer.domElement.width, H = renderer.domElement.height;
  post.setSize(W, H);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  cityPx.value = H * 0.9;
}

// ---------------------------------------------------------------- districts
const C = (r, g, b) => new THREE.Color(r, g, b);
const PALETTES = [
  { deep: C(0.010, 0.020, 0.034), glow: C(0.158, 0.065, 0.026), neon: [C(1, 0.1, 0.42), C(0.08, 0.85, 1), C(1, 0.55, 0.08), C(1, 0.14, 0.08)] },
  { deep: C(0.007, 0.018, 0.028), glow: C(0.022, 0.093, 0.105), neon: [C(0.1, 1, 0.9), C(1, 0.22, 0.1), C(1, 0.85, 0.45), C(0.25, 0.4, 1)] },
  { deep: C(0.018, 0.011, 0.034), glow: C(0.124, 0.030, 0.093), neon: [C(1, 0.1, 0.7), C(0.42, 0.3, 1), C(0.1, 0.9, 1), C(1, 0.75, 0.2)] },
  { deep: C(0.010, 0.019, 0.018), glow: C(0.062, 0.078, 0.034), neon: [C(0.6, 1, 0.1), C(1, 0.3, 0.08), C(0.1, 1, 0.6), C(1, 1, 0.6)] },
  { deep: C(0.018, 0.012, 0.016), glow: C(0.16, 0.055, 0.028), neon: [C(1, 0.07, 0.07), C(1, 0.5, 0.18), C(0.85, 0.9, 1), C(0.1, 0.6, 1)] },
  { deep: C(0.009, 0.015, 0.03), glow: C(0.053, 0.065, 0.120), neon: [C(0.3, 0.5, 1), C(1, 1, 1), C(1, 0.2, 0.5), C(0.2, 1, 1)] },
];
const DISTRICT = 2600;
const palCache = new Map();
function palIndex(k) { return Math.floor(hashI(k, SEED, 4242) * PALETTES.length) % PALETTES.length; }
function paletteAt(s) {
  const k = Math.floor(s / DISTRICT + 0.08);
  let p = palCache.get(k);
  if (!p) {
    const src = PALETTES[palIndex(k)];
    p = { ...src, edge: src.neon[Math.floor(hashI(k, SEED, 9) * 2)] };
    palCache.set(k, p);
    if (palCache.size > 40) palCache.delete(palCache.keys().next().value);
  }
  return p;
}
// weather drifts along the route: downpour, drizzle, the odd dry spell, banks of fog
const W = { rain: 1, bank: 0 };
function weatherAt(s) {
  W.rain = Q.has('dry') ? 0 : Math.max(smooth(-0.5, 0.45, noise1(s / 2600, SEED + 55)), 1 - s / 3000);
  W.bank = Q.has('bank') ? 1 : smooth(0.45, 0.85, noise1(s / 1500, SEED + 131)) * Math.min(1, s / 2000);
}
let clearAmt = 0;
function applyAtmosphere(s, dt) {
  const f = s / DISTRICT, k = Math.floor(f), t = smooth(0.7, 1, f - k);
  const a = PALETTES[palIndex(k)], b = PALETTES[palIndex(k + 1)];
  const camY = camera.position.y;
  const alt = smooth(300, 640, camY);
  weatherAt(s);
  G.uFogDeep.value.copy(a.deep).lerp(b.deep, t);
  G.uFogGlow.value.copy(a.glow).lerp(b.glow, t);
  G.uCityGlow.value.copy(G.uFogGlow.value);
  G.uFogGlow.value.multiplyScalar((1 - 0.7 * alt) * (0.55 + 0.45 * track.densityAt(s)));
  const dens = (0.0024 + 0.0014 * (0.5 + 0.5 * noise1(s / 3100, SEED + 31))) * (1 + 1.5 * W.bank) * (0.82 + 0.25 * W.rain) * (1 + 2.2 * alt);
  G.uFogDensity.value = dens;
  clearAmt = smooth(CLOUD_TOP + 10, CLOUD_TOP + 120, camY);
  G.uClear.value = clearAmt;
  G.uAboveK.value = Math.exp(Math.log(0.012) * smooth(CLOUD_TOP - 5, CLOUD_TOP + 120, camY));
  G.uRain.value = damp(G.uRain.value, W.rain * (1 - clearAmt), 0.6, dt);
  cloudSea.visible = camY > CLOUD_TOP - 60;
  const cs = 15000 / 220;
  cloudSea.position.set(Math.round(camera.position.x / cs) * cs, 0, Math.round(camera.position.z / cs) * cs);
}

// ---------------------------------------------------------------- world
initSigns(SEED);
const track = new Track(SEED % 100000, { tunnel: Q.has('tunnel'), lm: Q.has('lm') ? +Q.get('lm') : undefined, st: Q.has('st') ? +Q.get('st') : undefined, climb: Q.has('climb'), open: Q.has('open'), quiet: Q.has('quiet') });
const shipU = {
  uShipV: { value: new THREE.Vector3() }, uShipFwdV: { value: new THREE.Vector3(0, 0, -1) },
  uShipCol: { value: new THREE.Color(0.2, 0.75, 1) }, uBoost: { value: 0 },
};
const mats = makeTrackMaterials(shipU);
const city = new City(scene, track, SEED % 65536, paletteAt);
const cityPx = city.pU.uPx;
const sky = makeSky();
scene.add(sky);
const ground = makeGround();
scene.add(ground);
const rain = makeRain();
scene.add(rain);
const cloudSea = makeCloudSea();
scene.add(cloudSea);
const megas = new Megas(scene, track, SEED % 65536, city.pU.uPx, Q.has('mega'));
const landmarks = new Landmarks(scene, track, paletteAt, SEED);
const barges = new Barges(scene, track, paletteAt);
const skylands = new Skylands(scene, track, SEED % 65536, city.bMat, Q.has('sky') ? +Q.get('sky') : undefined);
landmarks.useBuildings(city.bMat);
const hauler = new Hauler(scene, track, SEED, Q.has('hauler'));

const BUMP_W = 4.3, BUMP_L = 8.6;
let nextBump = 0, heroLine;
const bumpStat = { worst: 0, hits: 0, touch: 0, maxRoll: 0 };
const pack = { mode: 'free', t: 0, dur: Q.has('pack') ? 1 : 10 + rnd() * 10, side: 1 };
const _sr = new THREE.Vector3(), _su = new THREE.Vector3();
function gantrySign(group, F, gy, ox, oy, oz, P) {
  const c1 = P.neon[Math.floor(gy.seed * 4) % 4], c2 = P.neon[(Math.floor(gy.seed * 4) + 1) % 4];
  const m = buildSigns([{
    p: new THREE.Vector3(F.pos.x - ox, F.pos.y - oy, F.pos.z - oz).addScaledVector(F.up, 13.6).addScaledVector(F.fwd, -0.9),
    r: _sr.copy(F.right).clone(), u: _su.copy(F.up).clone(), w: 21, h: 5.25,
    rect: tileRect(false, Math.floor(gy.seed * 977) % H_TILES), c1, c2, seed: gy.seed, mode: gy.seed > 0.5 ? 2 : 0, gain: 0.9,
  }]);
  group.add(m);
}

const trackChunks = new Map();
function updateTrack(s) {
  const c0 = Math.floor((s - 640) / CHUNK), c1 = Math.floor((s + 1700) / CHUNK);
  let built = 0;
  for (let c = Math.max(0, c0); c <= c1; c++) {
    if (!trackChunks.has(c)) {
      if (built++ >= 1 && trackChunks.size > 6) break;
      const g = buildTrackChunk(track, c, mats, paletteAt, gantrySign);
      scene.add(g);
      trackChunks.set(c, g);
    }
  }
  for (const [c, g] of trackChunks) if (c < c0 || c > c1 + 1) { disposeGroup(g); trackChunks.delete(c); }
}

// ---------------------------------------------------------------- ships
const hero = new Ship({ hull: 0x15181c, livery: 0x8f969e, glow: 0x39c6ff });
scene.add(hero.group);
scene.add(hero.spray);
// what else is on the road: body, paint, burner colour
const GARAGE = [
  { model: 0, hull: 0x161210, livery: 0x7a2416, glow: 0x39c6ff }, { model: 0, hull: 0x12150f, livery: 0x4c5a32, glow: 0x39c6ff },
  { model: 1, hull: 0x101114, livery: 0xa33a12, glow: 0xff8a3c }, { model: 1, hull: 0x1c1d20, livery: 0x9aa3a8, glow: 0x9a7bff },
  { model: 2, hull: 0x1d1c19, livery: 0x8a8578, glow: 0x39c6ff }, { model: 2, hull: 0x14181a, livery: 0x22606a, glow: 0xffa04a },
  { model: 3, hull: 0x17140f, livery: 0x9a7412, glow: 0x5ab4ff }, { model: 3, hull: 0x191413, livery: 0x6e1f18, glow: 0xff7a30 },
  { model: 4, hull: 0x14161b, livery: 0x35507c, glow: 0x7f8cff }, { model: 4, hull: 0x1a1a1a, livery: 0xa8a294, glow: 0x3cf0d0 },
  { model: 5, hull: 0x15130e, livery: 0xb07a10, glow: 0x39c6ff }, { model: 5, hull: 0x111412, livery: 0x2f6a4c, glow: 0x39c6ff },
  { model: 6, hull: 0x1b1916, livery: 0xb0451a, glow: 0xb48cff }, { model: 6, hull: 0x15181b, livery: 0x2c7484, glow: 0xff9a4a },
];
// a car nobody else on the road is driving
function fromGarage(taken) {
  const free = GARAGE.filter((o) => !taken.includes(o.model));
  return free[Math.floor(rnd() * free.length)];
}
const RIVALS = [0, 1, 2].reduce((all, i) => {
  const sh = new Ship(fromGarage([0, ...all.map((r) => r.ship.model)]));
  scene.add(sh.group);
  scene.add(sh.spray);
  all.push({ ship: sh, ph: rnd() * 100, base: [90, -70, 220][i], amp: 120 + rnd() * 160, w: 0.03 + rnd() * 0.035, lane: (i - 1) * 5.5, off: [90, -70, 220][i], lat: (i - 1) * 5.5, v: 0 });
  return all;
}, []);

// ---------------------------------------------------------------- reflections
const cubeRT = new THREE.WebGLCubeRenderTarget(256, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter });
const cubeCam = new THREE.CubeCamera(2, 3000, cubeRT);
G.uEnv.value = cubeRT.texture;
const FACE_ORDER = [5, 0, 1, 5, 4, 2, 5, 0, 1, 4];
let faceI = 0, cubeInit = false, envWait = 0;
function updateEnv(pos) {
  cubeCam.position.copy(pos);
  cubeCam.updateMatrixWorld(true);
  if (!cubeInit) { cubeCam.update(renderer, scene); cubeInit = true; return; }
  if (++envWait < LEVELS[governor.level].env) return;
  envWait = 0;
  const f = FACE_ORDER[faceI++ % FACE_ORDER.length];
  renderer.setRenderTarget(cubeRT, f);
  renderer.render(scene, cubeCam.children[f]);
}

// ---------------------------------------------------------------- audio
const audio = createAudio();
// start screen: the flight is already running behind it; the first click or key starts the sound
const intro = document.getElementById('intro'), ctl = document.getElementById('ctl');
const musicBtns = document.querySelectorAll('.music'), fxBtns = document.querySelectorAll('.fx'), hint = document.getElementById('hint');
const SHOTS = 10;
let started = Q.has('nointro'), musicOn = true, fxOn = true, ctlT = 0;
if (started) intro.remove();
else {
  // a band of stills from the flight, doubled so it scrolls without a seam
  const reel = document.getElementById('reel');
  for (let k = 0; k < 2; k++) for (let i = 1; i <= SHOTS; i++) {
    const im = new Image(); im.loading = 'lazy'; im.alt = ''; im.src = `${import.meta.env.BASE_URL}shots/${i}.jpg`;
    reel.appendChild(im);
  }
}
function begin() {
  if (!started) {
    started = true; intro.classList.add('gone'); setTimeout(() => intro.remove(), 1600);
    remind();
  }
  audio.start();
}
// once the flight has had a few seconds to itself, the shortcuts pass by, once. A finger has no use for them: it gets the buttons.
let hintT = 0;
function remind() {
  if (matchMedia('(hover: none)').matches) { hintT = setTimeout(showCtl, 5000); return; }
  hintT = setTimeout(() => { hint.classList.add('on'); hintT = setTimeout(forget, 8000); }, 6000);
}
function forget() { clearTimeout(hintT); hint.classList.remove('on'); }
function paint() {
  const show = (btns, name, on) => btns.forEach((b) => { b.textContent = `${name} ${on ? 'on' : 'off'}`; b.classList.toggle('off', !on); b.setAttribute('aria-pressed', on); });
  show(musicBtns, 'music', musicOn); show(fxBtns, 'effects', fxOn);
}
function setMusic(v) { musicOn = v; audio.setMusic(v); paint(); showCtl(); }
function setFx(v) { fxOn = v; audio.setFx(v); paint(); showCtl(); }
function showCtl() {
  if (!started) return;
  ctl.classList.add('on'); document.body.classList.add('mouse');
  clearTimeout(ctlT);
  ctlT = setTimeout(() => { ctl.classList.remove('on'); document.body.classList.remove('mouse'); }, 2600);
}
const fullscreen = () => { if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen?.(); };
musicBtns.forEach((b) => b.addEventListener('click', () => setMusic(!musicOn)));
fxBtns.forEach((b) => b.addEventListener('click', () => setFx(!fxOn)));
// choosing the sound is not yet setting off
document.getElementById('sound')?.addEventListener('pointerdown', (e) => e.stopPropagation());
document.getElementById('sound')?.addEventListener('touchstart', (e) => e.stopPropagation(), { passive: true });
addEventListener('pointermove', showCtl, { passive: true });
['pointerdown', 'touchstart'].forEach((e) => addEventListener(e, begin, { passive: true }));
addEventListener('keydown', (e) => {
  const k = e.key.toLowerCase();
  const onToggle = e.target.closest?.('#sound');
  if (!started) { if ((k === 'enter' || k === ' ') && !onToggle || '1234567'.includes(k)) begin(); else if (k !== 'm' && k !== 's') return; }
  if ('1234567msf'.includes(k)) forget();   // they know
  if (k === 'm') setMusic(!musicOn);
  else if (k === 's') setFx(!fxOn);
  else if (k === 'f') fullscreen();
});
paint();
const label = document.getElementById('view');
let labelT = 0;
addEventListener('keydown', (e) => {
  const n = '1234567'.indexOf(e.key);
  if (n < 0) return;
  manual = VIEWS[n];
  autoCam = n === 0;
  nextShot();
  label.textContent = `${n + 1} \u00b7 ${VIEW_NAMES[n]}`;
  label.classList.add('on');
  clearTimeout(labelT);
  labelT = setTimeout(() => label.classList.remove('on'), 1600);
});
addEventListener('dblclick', fullscreen);

// ---------------------------------------------------------------- state
const F = newFrame(), Fc = newFrame(), Fa = newFrame(), Fr = newFrame();
const shipPos = new THREE.Vector3(), shipFwd = new THREE.Vector3(), shipUp = new THREE.Vector3(), shipRight = new THREE.Vector3();
const _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3(), _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler();
const prevCam = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

let S = Q.has('s') ? +Q.get('s') : 40;
let speed = 60, boost = 0, time = 0, tunnelAmt = 0, lensAmt = 1, fade = 0;
let wasTun = false, lastHr = null, nextVoice = 12, rainAmt = 1, wake = 0, swell = 0;
let padI = 0, gantryMark = S, camLat = 0, camRoll = 0, fov = 74;
let flashT = 14 + rnd() * 20, flashes = [];
// 1 = the director (auto); 2-7 hold one perspective
const VIEWS = [null, 'chase', 'nose', 'low', 'high', 'drone', 'flyby'];
const VIEW_NAMES = ['auto', 'chase', 'cockpit', 'low', 'high', 'overhead', 'trackside'];
let autoCam = Q.get('cam') === 'auto';
let manual = Q.get('cam') && VIEWS.includes(Q.get('cam')) ? Q.get('cam') : autoCam ? null : 'nose';   // cockpit unless asked otherwise; 1 hands over to the director

// ---------------------------------------------------------------- camera director
const shot = { mode: 'chase', t: 0, dur: 16, side: 1, a: 0, b: 0, s0: 0, pos: new THREE.Vector3(), cut: true };
function nextShot() {
  const tunnelNear = track.inTunnel(S - 80, S + speed * 9 + 420);
  let mode;
  const open = manual === 'high' || manual === 'drone' || manual === 'flyby';
  let hold = false;
  const tunnelClose = open && track.inTunnel(S - 80, S + 300);
  if (manual && !tunnelClose) mode = manual;
  else if (manual) { mode = 'chase'; hold = true; } // no room for that camera in a tunnel: ride chase until it ends
  else if (shot.mode !== 'chase' && rnd() < 0.55) mode = 'chase';
  else {
    const opts = tunnelNear ? ['nose', 'nose', 'low', 'chase'] : ['nose', 'nose', 'flyby', 'flyby', 'low', 'high', 'drone', 'flyby'];
    do { mode = opts[Math.floor(rnd() * opts.length)]; } while (mode === shot.mode);
  }
  shot.mode = mode;
  shot.t = 0;
  shot.cut = true;
  shot.side = rnd() < 0.5 ? -1 : 1;
  shot.a = rnd();
  shot.b = rnd();
  shot.s0 = S;
  shot.dur = { chase: 10 + rnd() * 10, nose: 7 + rnd() * 7, low: 5 + rnd() * 3, high: 6 + rnd() * 4, drone: 6 + rnd() * 4, flyby: 30 }[mode];
  if (hold) shot.dur = 1.5;
  else if (manual && mode !== 'flyby') shot.dur = mode === 'low' ? 9 : 1e9;
  if (mode === 'flyby') {
    const ahead = 110 + rnd() * 90;
    shot.s1 = S + ahead;
    track.frame(shot.s1, Fa);
    shot.pos.copy(Fa.pos).addScaledVector(Fa.right, shot.side * (14.6 + rnd() * 1.8)).addScaledVector(Fa.up, 4 + shot.a * shot.a * 10);
  }
}

let boostC = 0;
function updateCamera(dt) {
  boostC = damp(boostC, boost, boost > boostC ? 7 : 3, dt); // the kick lands over a few frames, never in one
  shot.t += dt;
  if (shot.t > shot.dur || (shot.mode === 'flyby' && S > shot.s1 + 150)) nextShot();
  if ((shot.mode === 'high' || shot.mode === 'drone' || shot.mode === 'flyby') && F.tun) nextShot();
  const k = shot.t / shot.dur;
  const sp = clamp((speed - 80) / 120, 0, 1);
  let tFov = 74, blur = 0, lens = 1;
  camLat = shot.cut ? hero.lat * 0.7 : damp(camLat, hero.lat * 0.7, 3, dt);

  if (shot.mode === 'chase') {
    const back = 12.5 + 3.5 * boostC + 2 * sp;
    track.frame(S - back, Fc);
    track.frame(S + 34, Fa);
    camera.position.copy(Fc.pos).addScaledVector(Fc.right, camLat).addScaledVector(Fc.up, 4.0 - 0.5 * boostC);
    _v.copy(Fa.pos).addScaledVector(Fa.right, hero.lat * 0.35).addScaledVector(Fa.up, 1.6);
    _v2.copy(shipPos).lerp(_v, 0.72);
    camRoll = shot.cut ? Fc.roll : damp(camRoll, Fc.roll + hero.roll * 0.3, 4, dt);
    _v3.copy(UP).applyAxisAngle(Fc.fwd, camRoll * 0.85);
    camera.up.copy(_v3);
    camera.lookAt(_v2);
    tFov = 76 + 20 * boostC + 8 * sp;
    blur = 0.01 + 0.022 * sp + 0.075 * boostC;
  } else if (shot.mode === 'nose') {
    track.frame(S + 26, Fa);
    camera.position.copy(shipPos).addScaledVector(shipUp, 0.92).addScaledVector(shipFwd, 1.95);
    _v.copy(Fa.pos).addScaledVector(Fa.right, hero.lat * 0.6).addScaledVector(Fa.up, 1.6);
    camera.up.copy(shipUp);
    camera.lookAt(_v);
    tFov = 98 + 14 * boostC;
    blur = 0.025 + 0.04 * sp + 0.09 * boostC;
  } else if (shot.mode === 'low') {
    camera.position.copy(shipPos).addScaledVector(F.right, shot.side * (6.5 + shot.a * 2)).addScaledVector(F.up, -0.7 + shot.b * 0.9).addScaledVector(F.fwd, lerp(-5, -0.5, k));
    _v.copy(shipPos).addScaledVector(F.fwd, 1.5 - 1.0 * k).addScaledVector(F.up, 0.2);
    camera.up.copy(F.up);
    camera.lookAt(_v);
    tFov = 50;
    blur = 0.01;
    lens = 0.6;
  } else if (shot.mode === 'high') {
    track.frame(S - 30 - shot.a * 10, Fc);
    camera.position.copy(Fc.pos).addScaledVector(Fc.right, shot.side * (4 + 5 * shot.b)).addScaledVector(UP, 15 + 5 * shot.a + 3 * k);
    _v.copy(shipPos).addScaledVector(shipFwd, 24);
    camera.up.copy(UP);
    camera.lookAt(_v);
    tFov = 64;
    blur = 0.008;
    lens = 0.7;
  } else if (shot.mode === 'drone') {
    camera.position.copy(shipPos).addScaledVector(UP, 46 + 30 * shot.a).addScaledVector(shipFwd, -14);
    _v.copy(shipPos).addScaledVector(shipFwd, 22);
    camera.up.copy(shipFwd).applyAxisAngle(UP, shot.side * (0.25 + 0.3 * shot.b) * (1 - k));
    camera.lookAt(_v);
    tFov = 52;
    lens = 0.5;
  } else {
    // flyby: a camera bolted to the barrier, whip-panning as the field goes through
    camera.position.copy(shot.pos);
    const d = camera.position.distanceTo(shipPos);
    _v.copy(shipPos).addScaledVector(shipFwd, clamp(d * 0.06, 0, 6));
    camera.up.copy(UP);
    camera.lookAt(_v);
    tFov = clamp((2 * Math.atan(11 / Math.max(d, 8)) * 180) / Math.PI, 9, 62);
    lens = 0.8;
    if (shot.cut) fov = tFov;
    fov = damp(fov, tFov, 6, dt);
    tFov = fov;
  }

  // engine shake: fine and fast, heavier under boostC
  const sh = (0.012 + 0.03 * sp + 0.11 * boostC) * (shot.mode === 'flyby' ? 0.3 : 1);
  camera.position.x += (noise1(time * 23, 1) * sh);
  camera.position.y += (noise1(time * 27, 2) * sh);
  camera.rotateZ(noise1(time * 9, 3) * sh * 0.05);

  fov = shot.cut ? tFov : damp(fov, tFov, 3.5, dt);
  camera.fov = fov;
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld(true);
  post.u.uBlur.value = shot.cut ? blur : damp(post.u.uBlur.value, blur, 4, dt);
  const wetLens = smooth(0.03, 0.4, rainAmt);
  lensAmt = damp(lensAmt, (lens + wake * 0.9) * (1 - tunnelAmt) * wetLens, tunnelAmt > 0.5 ? 0.35 : 1.2, dt);
  post.u.uLens.value = lensAmt;
  post.u.uGlass.value = damp(post.u.uGlass.value, shot.mode === 'nose' ? Math.min(1, rainAmt * 1.2 + wake) : 0, 1.5, dt);
  post.u.uDropK.value = 0.22 + 0.3 * post.u.uGlass.value + 0.3 * wake;
  post.u.uSpeedK.value = sp + boostC;
  post.u.uGlassT.value += dt * (0.7 + 1.5 * sp + 1.2 * boostC);   // the water always runs outward, toward you; speed only hurries it

  // vanishing point for the radial smear
  if (shot.mode === 'chase' || shot.mode === 'nose') {
    track.frame(S + 160, Fa);
    _v.copy(Fa.pos).project(camera);
    post.u.uCentre.value.set(clamp(0.5 + _v.x * 0.5, 0.25, 0.75), clamp(0.5 + _v.y * 0.5, 0.3, 0.7));
  } else post.u.uCentre.value.set(0.5, 0.5);
  shot.cut = false;
}

// ---------------------------------------------------------------- flight
function placeShip(ship, s, lat, h, roll, pitch, yaw) {
  track.frame(s, Fr);
  ship.group.position.copy(Fr.pos).addScaledVector(Fr.right, lat).addScaledVector(Fr.up, h);
  _v.copy(Fr.fwd).negate();
  _m.makeBasis(Fr.right, Fr.up, _v);
  ship.group.quaternion.setFromRotationMatrix(_m);
  _q.setFromEuler(_e.set(pitch, yaw, -roll, 'YXZ'));
  ship.group.quaternion.multiply(_q);
  // spray sheet: flat on the deck, trailing 9 m behind
  track.frame(s - 9.5, Fr);
  _v.copy(Fr.fwd).negate();
  ship.spray.quaternion.setFromRotationMatrix(_m.makeBasis(Fr.right, Fr.up, _v));
  ship.spray.position.copy(Fr.pos).addScaledVector(Fr.right, lat).addScaledVector(Fr.up, 0.3);
  ship.spray.visible = ship.group.visible;
}

function updateFlight(dt) {
  track.frame(S, F);
  // throttle: breathes with the road, gravity helps on the dives
  const target = 118 + 20 * noise1(S / 800, SEED + 77) - 70 * Math.sin(F.pitch) - 420 * Math.abs(F.curv) * 8 + 58 * boost;
  speed = damp(speed, target, 0.7, dt);
  S += speed * dt;
  boost = Math.max(0, boost - dt / 2.6);

  // pads: steer for them, then get kicked
  let padLane = null;
  for (const p of track.pads) {
    if (p.s > S - 4 && p.s < S + 240) { padLane = p.lane; if (p.s < S + 4 && !p.hit) { p.hit = true; boost = 1; audio.whoosh(1); } break; }
  }
  for (const g of track.gantries) if (g.s > gantryMark && g.s <= S) audio.whoosh(g.type === 1 ? 0.5 : 0.8);
  gantryMark = S;
  // subtle pass-bys: tower faces and lit boards close to the road, holograms, tunnel mouths
  if (tunnelAmt < 0.4) for (const e of city.passes) if (!e.hit && e.z > shipPos.z) {
    e.hit = true;
    if (e.z < shipPos.z + 40) {
      audio.pass(e.kind, e.side, e.k);
      // now and then a board is talking, or singing its product
      if (e.kind === 'sign' && time > nextVoice) { nextVoice = time + 7 + rnd() * 16; if (rnd() < 0.5) audio.jingle?.(e.side, e.k); else audio.pa?.(e.side, Math.max(e.k, 0.85)); }
    }
  }
  for (const st of track.structs) if (!st.heard && st.s <= S) { st.heard = true; if (st.s > S - 40) audio.pass('wall', st.side, 1); }
  if (city.passes.length > 600) city.passes = city.passes.filter((e) => !e.hit);
  for (const l of track.landmarks) if (!l.heard && l.s <= S) { l.heard = true; if (l.s > S - 40 && l.type !== 4 && l.type !== 5) audio.pass('holo', 0, 1); }
  const inTun = F.tun > 0.5;
  if (inTun !== wasTun) { wasTun = inTun; audio.pass('portal', 0, 1); }
  const hr = hauler.rel();
  if (hr !== null && lastHr !== null && lastHr > 0 && hr <= 0) audio.pass('hauler', hauler.side, 1);
  lastHr = hr;

  track.frame(S, F);
  const cAhead = track.at(S + 45).curv;
  let line = padLane ?? clamp(cAhead * 620, -5.6, 5.6) + 1.6 * noise1(time * 0.17, 5);
  // the hero drives too: it gives way to anyone alongside, just ahead, or closing from behind
  for (const r of RIVALS) {
    const near = r.off > -16 - Math.max(r.v, 0) * 0.8 && r.off < 18 + Math.max(-r.v, 0) * 1.2;
    if (!near || Math.abs(line - r.lat) >= 5.6) continue;
    let side = Math.abs(hero.lat - r.lat) > 0.6 ? Math.sign(hero.lat - r.lat) : r.lat > 0 ? -1 : 1;
    if (Math.abs(r.lat + side * 5.6) > 7.3 && Math.abs(hero.lat - r.lat) < 3) side = -side;   // no room that side
    line = clamp(r.lat + side * 5.6, -7.3, 7.3);
  }
  heroLine = damp(heroLine ?? line, line, 3, dt);
  const acc = (heroLine - hero.lat) * 5.5 - hero.latV * 4.2;
  hero.latV += acc * dt;
  hero.lat += hero.latV * dt;

  // hover: a soft spring, so crests float and compressions squat
  const dp = (track.at(S + 3).pitch - track.at(S - 3).pitch) / 6;
  const bob = 0.07 * Math.sin(time * 2.1) + 0.03 * Math.sin(time * 5.3);
  const ha = -34 * (hero.h - 1.5 - bob) - 7.5 * hero.hV - speed * speed * dp;
  hero.hV += ha * dt;
  hero.h = clamp(hero.h + hero.hV * dt, 0.75, 5.5);

  const rollT = clamp(F.curv * 46, -0.5, 0.5) + clamp(hero.latV * 0.045, -0.3, 0.3);
  hero.roll = damp(hero.roll, rollT, 5, dt);
  hero.pitch = damp(hero.pitch, clamp(hero.hV * 0.035, -0.2, 0.2) - 0.03 * boost, 6, dt);
  hero.yawSlip = damp(hero.yawSlip, clamp(-hero.latV * 0.02 - F.curv * 14, -0.25, 0.25), 4, dt);
  placeShip(hero, S, hero.lat, hero.h, hero.roll, hero.pitch, hero.yawSlip);
  hero.setBoost(clamp(0.28 + 0.25 * clamp((speed - 90) / 90, 0, 1) + boost * 0.6, 0, 1));
  hero.group.updateMatrixWorld(true);
  shipPos.copy(hero.group.position);
  shipFwd.set(0, 0, -1).applyQuaternion(hero.group.quaternion);
  shipUp.set(0, 1, 0).applyQuaternion(hero.group.quaternion);
  shipRight.set(1, 0, 0).applyQuaternion(hero.group.quaternion);

  // the others. They run free, form up line astern, duel in each other's slipstream, or come through as a train.
  pack.t += dt;
  if (pack.t > pack.dur) {
    pack.t = 0;
    const r = rnd();
    pack.mode = Q.get('pack') || (pack.mode !== 'free' ? 'free' : r < 0.36 ? 'duel' : r < 0.7 ? 'convoy' : 'train');
    pack.dur = pack.mode === 'free' ? 12 + rnd() * 18 : pack.mode === 'train' ? 15 : 18 + rnd() * 12;
    pack.side = rnd() < 0.5 ? -1 : 1;
  }
  const cyc = pack.t / 8, lead = Math.floor(cyc) % 2, ph = cyc - Math.floor(cyc);
  wake = 0;
  RIVALS.forEach((r, i) => {
    const c = track.at(Math.max(S + r.off, 8)).curv;
    const line = clamp(c * 400, -3, 3);
    let tOff = r.base + r.amp * Math.sin(time * r.w + r.ph) + 40 * Math.sin(time * r.w * 2.7 + r.ph * 3);
    let tLat = r.lane + 2.6 * noise1(time * 0.11 + i * 9, 21) + line;
    let slip = 0;
    if (pack.mode === 'convoy') { tOff = 24 + i * 14 + 4 * Math.sin(time * 0.31); tLat = line + 1.6 * noise1(time * 0.13, 33); }
    else if (pack.mode === 'train') { tOff = -150 + pack.t * 30 - i * 15; tLat = clamp(hero.lat + pack.side * 6.5, -7.2, 7.2); }
    else if (pack.mode === 'duel' && i < 2) {
      const L = RIVALS[lead], isLead = i === lead;
      if (isLead) { tOff = 31 + 6 * Math.sin(time * 0.2); tLat = line * 0.5 + pack.side * 3.2; }
      else if (ph < 0.45) { tOff = L.off - 12.5; tLat = L.lat; slip = 1; r.out = 0; }               // tucked into the tow
      else { if (!r.out) r.out = Math.abs(r.lat - L.lat) > 0.8 ? Math.sign(r.lat - L.lat) : -pack.side;   // go round on the side it is already on
        const go = smooth(0.7, 0.93, ph); tOff = L.off + 18 * go - 12.5 * (1 - go); tLat = L.lat + r.out * 5.8 * smooth(0.45, 0.52, ph) * (1 - smooth(11, 15, r.off - L.off)); slip = 0.6; }   // pull out first, then go by, then tuck in ahead   // out and past
    }
    let v = clamp((tOff - r.off) * 0.7, -30, 36);
    if (r.off > -26 && r.off < -4 && Math.abs(v) < 16) v = v < -1 ? -16 : 16;   // never loiter where the chase camera sits
    r.v = damp(r.v, v, 1.5, dt);
    r.off += r.v * dt;
    // room for everyone: never through the hero, never through each other
    if (Math.abs(r.off) < 16 && Math.abs(tLat - hero.lat) < 5.2) tLat = hero.lat + (r.lat > hero.lat ? 5.2 : -5.2);
    for (let j = 0; j < RIVALS.length; j++) { if (j === i) continue; const o = RIVALS[j]; if (Math.abs(o.off - r.off) < 10.2 && Math.abs(tLat - o.lat) < 5.2) tLat = o.lat + ((Math.abs(r.lat - o.lat) > 0.4 ? r.lat > o.lat : i > j) ? 5.2 : -5.2); }
    tLat = clamp(tLat, -7.5, 7.5);
    // steer like the hero does: a damped spring toward a line that itself moves smoothly
    r.tl = r.tl === undefined ? tLat : damp(r.tl, tLat, 1.6, dt);
    let acc = (r.tl - r.lat) * 4.2 - (r.lv || 0) * 4.0;
    const gap = r.lat - hero.lat;
    if (Math.abs(r.off) < 11 && Math.abs(gap) < 4.6) acc += (gap >= 0 ? 1 : -1) * (4.6 - Math.abs(gap)) * 14;   // firm shove off the hero, still no snap
    r.lv = (r.lv || 0) + acc * dt;
    r.lat = clamp(r.lat + r.lv * dt, -7.6, 7.6);
    const latV = r.lv;
    r.rl = damp(r.rl || 0, clamp(c * 46, -0.5, 0.5) + clamp(latV * 0.045, -0.3, 0.3), 4, dt);
    r.yw = damp(r.yw || 0, clamp(-latV * 0.02, -0.2, 0.2), 4, dt);
    const rs = Math.max(S + r.off, 8);
    placeShip(r.ship, rs, r.lat, 1.5 + 0.08 * Math.sin(time * 2.3 + i), r.rl, 0, r.yw);
    r.ship.setBoost(clamp(0.4 + r.v / 50 + 0.35 * slip, 0.15, 1));
    r.ship.group.visible = Math.abs(r.off) < 900;
    // out of sight, somebody else takes the slot
    const away = r.off < -170 || r.off > 330;
    if (away && !r.away && shot.mode !== 'flyby') { r.away = true; r.ship.become(fromGarage(RIVALS.map((o) => o.ship.model))); }
    else if (Math.abs(r.off) < 100) r.away = false;
    // sitting in someone's spray
    if (r.off > 3 && r.off < 46 && Math.abs(r.lat - hero.lat) < 3) wake = Math.max(wake, (1 - r.off / 46) * (1 - Math.abs(r.lat - hero.lat) / 3));
  });
  // a tight field round every hull: if two do meet they bump and part, they never pass through each other
  const cars = [{ h: true }, ...RIVALS];
  for (let a = 0; a < cars.length; a++) for (let b = a + 1; b < cars.length; b++) {
    const A = cars[a], B = cars[b];
    const offA = A.h ? 0 : A.off, latA = A.h ? hero.lat : A.lat, offB = B.off, latB = B.lat;
    const dl = latB - latA, ds = offB - offA;
    const penL = BUMP_W - Math.abs(dl), penS = BUMP_L - Math.abs(ds);
    if (penL <= 0 || penS <= 0) continue;
    if (penL / BUMP_W < penS / BUMP_L) {
      // side by side: shove apart, trade sideways speed, lean away
      const dir = dl >= 0 ? 1 : -1, wA = A.h ? 0.3 : 0.5;
      const vA = A.h ? hero.latV : A.lv || 0, vB = B.lv || 0, rel = (vB - vA) * dir;
      const j = rel < 0 ? -rel * 0.7 : 0, kick = Math.min(j * 0.02, 0.1);
      bumpStat.touch++; { const k = `${a}-${b}`; (bumpStat.pairs ||= {})[k] = (bumpStat.pairs[k] || 0) + 1; bumpStat.last = { ph: +ph.toFixed(2), ds: +ds.toFixed(1), dl: +dl.toFixed(2), mode: pack.mode }; }
      if (A.h) { hero.lat -= dir * penL * wA; hero.latV -= dir * j * wA; } else { A.lat -= dir * penL * wA; A.lv = vA - dir * j * wA; A.rl = clamp(A.rl - dir * kick, -0.6, 0.6); }
      B.lat += dir * penL * (1 - wA); B.lv = vB + dir * j * (1 - wA); B.rl = clamp((B.rl || 0) + dir * kick, -0.6, 0.6);
      if (j > 1.5 && Math.abs(ds) < 60 && time > nextBump) { nextBump = time + 0.6; bumpStat.hits++; audio.pass('wall', dir, clamp(j / 8, 0.3, 0.9)); }
    } else {
      // nose to tail: the one behind is held off the one ahead
      const dir = ds >= 0 ? 1 : -1;
      if (A.h) { B.off += dir * penS; B.v = dir > 0 ? Math.max(B.v, 0) : Math.min(B.v, 0); }
      else { A.off -= dir * penS * 0.5; B.off += dir * penS * 0.5; const m = (A.v + B.v) / 2; A.v = m; B.v = m; }
    }
  }
  for (let a = 0; a < cars.length; a++) for (let b = a + 1; b < cars.length; b++) {   // what is left after resolving, for the record
    const A = cars[a], B = cars[b];
    const pl = BUMP_W - Math.abs(B.lat - (A.h ? hero.lat : A.lat)), ps = BUMP_L - Math.abs(B.off - (A.h ? 0 : A.off));
    if (pl > 0 && ps > 0) bumpStat.worst = Math.max(bumpStat.worst, Math.min(pl, ps));
  }
  for (const r of RIVALS) placeShip(r.ship, Math.max(S + r.off, 8), r.lat, 1.5 + 0.08 * Math.sin(time * 2.3 + r.ph), r.rl, 0, r.yw);
  for (const r of RIVALS) bumpStat.maxRoll = Math.max(bumpStat.maxRoll, Math.abs(r.rl));
  wake *= G.uRain.value;

  tunnelAmt = damp(tunnelAmt, F.tun, 3, dt);
}

// ---------------------------------------------------------------- lightning
function updateLightning(dt) {
  flashT -= dt * (W.rain > 0.4 ? 1 : 0);
  if (flashT < 0) {
    flashT = 9 + rnd() * 34;
    const n = 1 + Math.floor(rnd() * 3);
    let t = 0;
    const strength = 0.5 + rnd() * 0.5;
    for (let i = 0; i < n; i++) { flashes.push({ t: -t, a: strength * (0.5 + rnd() * 0.5), d: 0.08 + rnd() * 0.22 }); t += 0.06 + rnd() * 0.22; }
    const a = F.yaw + (rnd() - 0.5) * 2.4;
    G.uFlashDir.value.set(Math.sin(a), 0.18 + rnd() * 0.3, -Math.cos(a)).normalize();
    audio.thunder(strength * (1 - 0.75 * clearAmt));
  }
  let v = 0;
  for (const f of flashes) { f.t += dt; if (f.t > 0) v += f.a * Math.exp(-f.t / f.d) * (0.75 + 0.25 * Math.sin(f.t * 90)); }
  flashes = flashes.filter((f) => f.t < 1.5);
  G.uFlash.value = (Q.has('flash') ? 0.8 : v) * (1 - tunnelAmt);
}

// ---------------------------------------------------------------- light thrown by the city
// The four strongest sources near the car light the road, the cars, the steam and the walls.
const spillC = [];
function updateSpill() {
  spillC.length = 0;
  const px = shipPos.x, py = shipPos.y, pz = shipPos.z;
  const add = (x, y, z, r, g, b, pw, range) => {
    const d = Math.hypot(x - px, y - py, z - pz);
    if (d > range) return;
    const w = pw * (1 - d / range) ** 2;
    spillC.push({ x, y, z, r, g, b, w, score: w / (1 + (d * d) / 1100) });
  };
  for (const g of city.chunks.values()) { const L = g.userData.lights; if (L) for (const l of L) if (Math.abs(l.z - pz) < 200) add(l.x, l.y, l.z, l.r, l.g, l.b, l.pw, 200); }
  for (const l of landmarks.live) if (l.light) add(l.light.x, l.light.y, l.light.z, l.light.r, l.light.g, l.light.b, l.light.pw * (0.8 + 0.2 * Math.sin(time * 9 + l.s)), 420);
  for (const l of barges.lights) add(l.x, l.y, l.z, l.r, l.g, l.b, l.pw, 200);
  spillC.sort((a, b) => b.score - a.score);
  for (let i = 0; i < 4; i++) {
    const c = spillC[i];
    if (c) { G.uSpillPos.value[i].set(c.x, c.y, c.z); G.uSpillCol.value[i].setRGB(c.r * c.w * 3, c.g * c.w * 3, c.b * c.w * 3); }
    else G.uSpillCol.value[i].setRGB(0, 0, 0);
  }
}
// What stands between the hauler's floods and the world: nearest block on each of 512 bearings.
function updateLampMap() {
  const tx = G.uLampMap.value, d = tx.image.data;
  const lc = G.uLampCol.value;
  if (lc.r + lc.g + lc.b < 0.001) return;
  for (let i = 0; i < 512; i++) d[i * 4] = 1e6;
  const lx = G.uLampPos.value.x, lz = G.uLampPos.value.z, deck = shipPos.y - 14, TAU = Math.PI * 2;
  for (const g of city.chunks.values()) {
    const B = g.userData.blocks;
    if (!B) continue;
    for (let k = 0; k < B.length; k += 6) {
      const x0 = B[k], z0 = B[k + 1], x1 = B[k + 2], z1 = B[k + 3];
      if (B[k + 5] < deck) continue;
      const cx = (x0 + x1) / 2 - lx, cz = (z0 + z1) / 2 - lz;
      const dc = Math.hypot(cx, cz);
      if (dc > 640 || (lx > x0 && lx < x1 && lz > z0 && lz < z1)) continue;
      const ac = Math.atan2(cz, cx), hs = Math.atan2(Math.hypot(x1 - x0, z1 - z0) / 2, Math.max(dc, 1));
      const b0 = Math.floor(((ac - hs) / TAU + 0.5) * 512), b1 = Math.ceil(((ac + hs) / TAU + 0.5) * 512);
      for (let b = b0; b <= b1; b++) {
        const th = ((b + 0.5) / 512 - 0.5) * TAU, dx = Math.cos(th), dz = Math.sin(th);
        let ta = (x0 - lx) / dx, tb = (x1 - lx) / dx; if (ta > tb) { const q = ta; ta = tb; tb = q; }
        let tc = (z0 - lz) / dz, td = (z1 - lz) / dz; if (tc > td) { const q = tc; tc = td; td = q; }
        const tn = Math.max(ta, tc), tf = Math.min(tb, td);
        if (tn > tf || tn <= 0) continue;
        const i = ((b % 512) + 512) % 512 * 4;
        if (tn < d[i]) { d[i] = tn; d[i + 1] = B[k + 4]; d[i + 2] = B[k + 5]; }
      }
    }
  }
  tx.needsUpdate = true;
}

// ---------------------------------------------------------------- loop
resize();
addEventListener('resize', resize);
nextShot();
shot.mode = manual || 'chase';
shot.dur = 14;

let last = performance.now(), frameMs = 16;
const RAIN_ALL = rain.geometry.attributes.position.count;
function applyQuality() {
  resize();
  // nothing in the streets may be nearer than this when it is built
  const far = Math.min(LEVELS[governor.level].ahead - CITY_CHUNK - 100, 1400);
  G.uReach.value.set(far * 0.68, far);
  rain.geometry.setDrawRange(0, Math.floor((RAIN_ALL * LEVELS[governor.level].rain) / 2) * 2);
}
applyQuality();
// a hidden tab is not a slow one
document.addEventListener('visibilitychange', () => governor.reset());
const RAIN_V = new THREE.Vector3(5, -27, 2.5);
const mod = (a, n) => ((a % n) + n) % n;

function frame(now) {
  requestAnimationFrame(frame);
  const raw = now - last;
  let dt = raw / 1000;
  last = now;
  if (dt > 0.25) dt = 1 / 60; // tab was away; do not leap
  dt = Math.min(dt, 1 / 20);
  time += dt;
  G.uTime.value = time;
  frameMs = lerp(frameMs, Math.min(raw, 400), 0.05);

  updateFlight(dt);
  updateTrack(S);
  city.update(shipPos.z, LEVELS[governor.level].ahead, 640);
  landmarks.update(S, time, dt, camera);
  hauler.update(S, dt, tunnelAmt);
  megas.update(S);
  barges.update(S, time);
  skylands.update(S);
  updateSpill();
  updateLampMap();
  track.trim(S);
  applyAtmosphere(S, dt);
  updateLightning(dt);
  updateCamera(dt);

  // things that ride with the camera
  sky.position.copy(camera.position);
  ground.position.set(Math.round(camera.position.x / 60) * 60, 0, Math.round(camera.position.z / 60) * 60);
  const B = rain.userData.BOX, ru = rain.userData.u;
  ru.uCamMod.value.set(mod(camera.position.x, B), mod(camera.position.y, B), mod(camera.position.z, B));
  ru.uFallMod.value.set(mod(RAIN_V.x * time, B), mod(RAIN_V.y * time, B), mod(RAIN_V.z * time, B));
  _v.copy(camera.position).sub(prevCam);
  if (_v.length() > 30 || dt <= 0) _v.copy(shipFwd).multiplyScalar(speed * dt);
  _v.multiplyScalar(1 / Math.max(dt, 1e-3)); // camera velocity
  _v2.copy(RAIN_V).sub(_v).multiplyScalar(-0.015);
  ru.uStreak.value.copy(_v2);
  // going through the cloud deck, up or down, it always rains for a moment
  const cy = camera.position.y;
  const cloudRain = smooth(360, 500, cy) * (1 - smooth(CLOUD_TOP - 40, CLOUD_TOP + 60, cy));
  rainAmt = Math.max(W.rain, cloudRain) * (1 - tunnelAmt) * (1 - clearAmt);
  G.uRain.value = Math.max(G.uRain.value, cloudRain * (1 - clearAmt));
  ru.uAmount.value = rainAmt;
  prevCam.copy(camera.position);

  // ship light on the road (view space)
  shipU.uShipV.value.copy(shipPos).applyMatrix4(camera.matrixWorldInverse);
  shipU.uShipFwdV.value.copy(shipFwd).transformDirection(camera.matrixWorldInverse);
  shipU.uBoost.value = boost;
  hero.u.uUnder.value.copy(paletteAt(S).edge).multiplyScalar(0.25);

  updateEnv(_v3.copy(shipPos).addScaledVector(UP, 2.5));

  fade = Math.min(1, fade + dt / 3.5);
  post.u.uFade.value = fade * fade;
  post.u.uTime.value = time;
  post.render(scene, camera);

  // a hologram filling the frame lifts the score
  let sw = 0;
  for (const l of landmarks.live) if (l.light) sw = Math.max(sw, smooth(520, 140, l.s - S) * smooth(-90, -10, l.s - S));
  swell = damp(swell, sw, 0.8, dt);
  audio.update(dt, { speed: clamp((speed - 70) / 130, 0, 1), boost, tunnel: tunnelAmt, rain: rainAmt, mood: 0.5 + 0.5 * noise1(S / 5200, SEED + 91), density: track.densityAt(S), clear: clearAmt, swell });

  // keep it fluid: shed detail before shedding frames
  if (!Q.has('q') && document.visibilityState === 'visible' && governor.tick(raw)) { applyQuality(); store.set('tears.quality', governor.level); }
}
// compile everything that will turn up later now, so that nothing stalls the flight when it does. The scene
// kept in `warm` is never drawn; holding it holds the programs.
const warm = new THREE.Group();
warm.add(...landmarks.warm(), ...barges.warm(), warmDome());
renderer.setRenderTarget(post.rt);
renderer.compile(warm, camera, scene);
renderer.compile(scene, camera);
renderer.setRenderTarget(null);
window.__audio = audio;
window.__dbg = { bumpStat, RIVALS, pack, hero, track, city, megas, landmarks, trackChunks, hauler, barges, skylands, governor, warm, G };
window.__cam = camera;
window.__shot = shot;
window.__lm = () => ({ all: track.landmarks.map((l) => [Math.round(l.s), l.type, !!l.done, !!l.tun]), live: landmarks.live.map((l) => [Math.round(l.s), l.g.children.length]) });
window.__state = () => ({ S, speed, mode: shot.mode, frameMs, q: governor.level, pr: renderer.getPixelRatio(), seed: SEED, camY: camera.position.y, clear: clearAmt, rain: W.rain, dens: track.densityAt(S), pack: pack.mode, slot: F.slot });
requestAnimationFrame(frame);
