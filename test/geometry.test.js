import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MODELS, MAX_NOZZLES, BODY_X, BODY_Z, FLYERS, bodyGeometry, flyerGeometry } from '../src/bodies.js';
import { Mass, KIND_NAMES, SHAPES, buildMass, dressWalls, shapeGeometry, chooseKind } from '../src/massing.js';
import { creatureGeometry, CREATURES } from '../src/creatures.js';
import { mulberry } from '../src/util.js';
import { Track, LM_TYPES, CANAL } from '../src/track.js';
import * as THREE from 'three';
import { BARGES, ENGINES, bargeGeometry, engineGeometry, engineLean, sail } from '../src/barges.js';
import { cloudBanks } from '../src/far.js';
import { buildIsland, THEMES } from '../src/skyland.js';
import { flareStack } from '../src/stacks.js';
import { working, buildPlumes } from '../src/vapour.js';
import { CAMPAIGNS, HOUSE_TILES, NEON_H, NEON_V, campaign } from '../src/house.js';
import { G, REACH, farTwin, cloudAt, CLOUD_TOP } from '../src/glsl.js';
import { CITY_CHUNK } from '../src/city.js';
import { LEVELS } from '../src/quality.js';

const finite = (g) => { for (const k of Object.keys(g.attributes)) for (const v of g.attributes[k].array) if (!Number.isFinite(v)) return false; return true; };
const bounds = (g) => { g.computeBoundingBox(); return g.boundingBox; };

test('every car body is sound, distinct and fits the bump field', () => {
  const sizes = new Set();
  MODELS.forEach((m, i) => {
    const g = bodyGeometry(i), b = bounds(g);
    assert.ok(finite(g), `${m.name} has no broken vertices`);
    assert.ok(Math.max(-b.min.x, b.max.x) <= BODY_X && Math.max(-b.min.z, b.max.z) <= BODY_Z, `${m.name} fits, got ${JSON.stringify(b)}`);
    assert.ok(m.nozzles.length > 0 && m.nozzles.length <= MAX_NOZZLES);
    sizes.add(g.attributes.position.count);
  });
  assert.equal(sizes.size, MODELS.length);
  for (let i = 0; i < FLYERS; i++) assert.ok(finite(flyerGeometry(i)));
});

test('primitives face outward and carry unit wall coordinates', () => {
  for (const s of SHAPES) {
    const g = shapeGeometry(s), p = g.attributes.position.array, n = g.attributes.normal.array;
    assert.ok(finite(g));
    for (let i = 0; i < p.length; i += 9) {
      const u = [p[i + 3] - p[i], p[i + 4] - p[i + 1], p[i + 5] - p[i + 2]], v = [p[i + 6] - p[i], p[i + 7] - p[i + 1], p[i + 8] - p[i + 2]];
      const c = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      assert.ok(c[0] * n[i] + c[1] * n[i + 1] + c[2] * n[i + 2] >= -1e-6, `${s}: triangle ${i / 9} is wound outward`);
      const mid = [(p[i] + p[i + 3] + p[i + 6]) / 3, (p[i + 1] + p[i + 4] + p[i + 7]) / 3 - 0.4, (p[i + 2] + p[i + 5] + p[i + 8]) / 3];
      assert.ok(c[0] * mid[0] + c[1] * mid[1] + c[2] * mid[2] >= -1e-6, `${s}: triangle ${i / 9} looks away from the middle`);
    }
  }
});

test('buildings keep to their plot, so none reaches into the road', () => {
  for (const kind of KIND_NAMES) for (let seed = 0; seed < 25; seed++) {
    const r = mulberry(seed), w = 24 + r() * 28, d = 24 + r() * 28, h = 40 + r() * 400, near = seed % 2 === 0;
    const b = buildMass(kind, { w, d, h, rnd: mulberry(seed + 99), style: seed % 4, lit: 0.2, near });
    if (near && b.flat > 30) dressWalls(b.M, w, d, b.flat, -1, []);
    const room = Math.max(w, d) * 0.62 + 3;   // city.js leaves 15.5 m past this; the deck needs 12.2
    for (const p of b.parts) {
      for (const k of ['x', 'y', 'z', 'w', 'h', 'd', 'taper', 'lit', 'style']) assert.ok(Number.isFinite(p[k]), `${kind}.${k}`);
      assert.ok(p.w > 0 && p.h > 0 && p.d > 0, `${kind} has no inside-out part`);
      if (p.y < h && !p.q) assert.ok(Math.abs(p.x) + p.w / 2 <= room + 1.5, `${kind} seed ${seed}: part at x ${p.x} w ${p.w} leaves the plot (${w}x${d})`);
    }
    assert.ok(b.parts.length < 420, `${kind} stays affordable, got ${b.parts.length}`);
  }
  assert.ok(KIND_NAMES.includes(chooseKind(0)) && KIND_NAMES.includes(chooseKind(0.9999)));
});

test('nothing is dressed across a board', () => {
  const b = buildMass('block', { w: 40, d: 40, h: 200, rnd: mulberry(4), style: 0, lit: 0.2, near: true });
  const from = b.parts.length, sign = { face: 'z', u0: -15, u1: 15, y0: 60, y1: 90 };
  dressWalls(b.M, 40, 40, 160, -1, [sign]);
  for (const p of b.parts.slice(from)) {
    const front = p.z + p.d / 2 > 20.3, overlap = p.x + p.w / 2 > sign.u0 && p.x - p.w / 2 < sign.u1 && p.y + p.h > sign.y0 && p.y < sign.y1;
    assert.ok(!(front && overlap && Math.abs(p.x) < 15), `part at ${p.x},${p.y} crosses the board`);
  }
});

test('every hologram turns up on every route', () => {
  for (let k = 0; k < CREATURES; k++) assert.ok(finite(creatureGeometry(k)));
  for (const seed of [1, 7, 4242, 777]) {
    const t = new Track(seed);
    t.get(20000); // 40 km
    const seen = new Set(t.landmarks.filter((l) => !l.tun).map((l) => l.type));
    for (let k = 0; k < LM_TYPES; k++) assert.ok(seen.has(k), `seed ${seed} never shows landmark ${k}`);
  }
});

test('barges stay inside the width and draft their berths and lanes are cleared for', () => {
  BARGES.forEach((k, i) => {
    const g = bargeGeometry(i), b = bounds(g);
    assert.ok(finite(g), `${k.name} has no broken vertices`);
    assert.ok(-b.min.y <= k.draft + 0.01, `${k.name} draws ${-b.min.y}`);
    assert.ok(Math.max(-b.min.x, b.max.x) <= k.half + 0.01, `${k.name} is ${Math.max(-b.min.x, b.max.x)} to a side`);
    assert.ok(b.max.z - b.min.z < 72);
    // engines, wherever they swing to
    const q = new THREE.Quaternion(), v = new THREE.Vector3();
    for (const e of ENGINES[k.name]) for (let t = 0; t < 40; t += 1.7) for (const push of [-0.6, 0, 1]) {
      engineLean(q, e, t, push);
      const jet = v.set(0, -1, 0).applyQuaternion(q);
      assert.ok(jet.x * e[0] > 0 && jet.y < -0.6, `${k.name}: thrust goes out and down`);
      if (push === 1) assert.ok(jet.z > 0, `${k.name}: under way it blows aft`);
      const p = engineGeometry(e[4]).attributes.position;
      for (let i = 0; i < p.count; i += 3) {
        v.fromBufferAttribute(p, i).applyQuaternion(q).multiplyScalar(e[3]);
        assert.ok(Math.abs(v.x + e[0]) <= k.half && -(v.y + e[1]) <= k.draft, `${k.name}: engine reaches ${v.x + e[0]}, ${v.y + e[1]}`);
      }
    }
  });
});

test('berths come round regularly, away from tunnels, open deck and roadside structures', () => {
  for (const seed of [1, 7, 4242, 777]) {
    const t = new Track(seed); t.get(10000); // 20 km
    assert.ok(t.berths.length >= 5 && t.berths.some((b) => b.cross) && t.berths.some((b) => !b.cross), `seed ${seed} has ${t.berths.length}`);
    for (const { s } of t.berths) {
      for (const u of [...t.tunnels, ...t.opens]) assert.ok(s + 35 < u.a || s - 35 > u.b, `seed ${seed}: berth ${s} meets ${u.a}-${u.b}`);
      for (const u of t.structs) assert.ok(s + 35 < u.s || s - 35 > u.s + u.len, `seed ${seed}: berth ${s} meets structure ${u.s}`);
    }
  }
});

test('every kind of floating city is different on top, hangs a city below, and leaves room for the road', () => {
  const low = 135, road = (x, z, r) => (Math.abs(x) < r + 24 ? low : Infinity), tall = [];
  THEMES.forEach((name, theme) => {
    for (let seed = 1; seed < 9; seed++) for (const R of [70, 150]) {
      const { parts, hanging, domes, fires } = buildIsland(mulberry(seed), R, R * 1.75, road, theme);
      for (const p of parts) assert.ok([p.x, p.y, p.z, p.w, p.h, p.d, p.seed].every(Number.isFinite), name);
      for (const h of hanging) if (Math.abs(h.x) < h.r + 24) assert.ok(-h.tip <= low, `${name} ${seed}: a tower over the road reaches ${h.tip}`);
      assert.ok(hanging.length > 1, `${name} ${seed} hangs ${hanging.length}`);
      assert.equal(domes.length > 0, name === 'garden');
      assert.equal(fires.length > 0, name === 'works');
      if (R === 150) { tall[theme] = (tall[theme] || 0) + Math.max(...parts.map((p) => p.y + p.h)); assert.ok(Math.min(...hanging.map((h) => h.tip)) < -90, name); }
    }
  });
  assert.ok(tall[1] < tall[0] * 0.6, 'the landing deck is flat beside the skyline');
});

test('a fire burns at the top of its own stack', () => {
  const M = new Mass(mulberry(3), 0, 0), f = flareStack(M, 10, -50, 20, 7, 300);
  assert.ok(M.parts.every((p) => [p.x, p.y, p.z, p.w, p.h, p.d].every(Number.isFinite)));
  assert.ok(f.x === 10 && f.z === 20 && Math.abs(f.y - 250) < 5);
});

test('steam leaves from a roof, here and there', () => {
  let live = 0, smoke = 0;
  const N = 4000, r = mulberry(8);
  for (let k = 0; k < N; k++) {
    const w = 24 + r() * 28, d = 24 + r() * 28, h = 40 + r() * 400, b = buildMass(chooseKind(r()), { w, d, h, rnd: mulberry(k), style: 0, lit: 0.2, near: k % 2 === 0 });
    for (const v of b.vents) assert.ok(b.parts.some((p) => !p.q && Math.abs(p.x - v.x) <= p.w / 2 && Math.abs(p.z - v.z) <= p.d / 2 && Math.abs(p.y + p.h - v.y) < 1.5), 'something stands under every vent');
    const on = working(b.vents, r(), r(), 0);
    if (on.length) live++;
    for (const p of on) { smoke += p.smoke; assert.ok(p.size > 20 && p.size < 140 && b.vents.some((v) => v.x === p.x && v.y === p.y)); }
  }
  assert.ok(live > N * 0.1 && live < N * 0.25 && smoke > 40, `${live} of ${N}, ${smoke} smoking`);
  assert.deepEqual(working([], 0, 0.5, 1), []);
  const g = buildPlumes([{ x: 0, y: 9, z: 5, size: 30, seed: 0.1, smoke: 0 }, { x: 0, y: 9, z: -50, size: 30, seed: 0.2, smoke: 1, col: [1, 0, 0] }]).geometry;
  assert.ok(finite(g) && g.instanceCount === 2 && g.attributes.aVent.array[2] === -50, 'the far one is drawn first');
});

test('the deck comes and goes only where the cloud is too thick to see it', () => {
  for (const rising of [false, true]) for (let y = 0, prev = cloudAt(0, rising); y <= 1100; y++) {
    const c = cloudAt(y, rising);
    assert.ok(c.mist >= 0 && c.mist <= 1 && Math.abs(c.mist - prev.mist) < 0.02 && Math.abs(c.clear - prev.clear) < 0.02, `no step in the mist at ${y} m`);
    if (c.deck !== prev.deck) assert.ok(c.mist > 0.95, `the deck changes at ${y} m in mist of ${c.mist.toFixed(2)}`);
    if (y > CLOUD_TOP + 95) assert.ok(c.mist === 0 && c.deck === 1, 'clear above');
    if (y < 300) assert.ok(c.mist === 0 && c.deck === 0, 'and in the city');
    prev = c;
  }
  // both ways it is the same up on the plateau, where one turns into the other
  assert.deepEqual(cloudAt(830, true), cloudAt(830, false));
});

test('cloud banks gather only around what comes through the deck', () => {
  const box = (x, y, h, w = 40) => ({ x, z: 0, y, h, w, d: w });
  assert.equal(cloudBanks([box(0, 0, 400), box(200, 900, 100)]), null);
  const one = cloudBanks([box(0, 0, 900), box(5, 0, 950, 30)]).geometry;   // a tower and its core count once
  const two = cloudBanks([box(0, 0, 900), box(300, 0, 900)]).geometry;
  assert.equal(two.instanceCount, one.instanceCount * 2);
  assert.ok(finite(two) && one.attributes.aC.array[3] === 950);
});

test('a crossing barge clears the road, keeps to its canal and never swings fast', () => {
  const long = 35;
  for (const seed of [0, 0.3, 0.7, 1]) {
    let last = null;
    for (let t = 0; t < 400; t += 0.5) {
      const o = sail(t * 0.066, t, seed), c = Math.abs(Math.cos(o.yaw)), s = Math.abs(Math.sin(o.yaw));
      if (Math.abs(o.along) - long * c - 14 * s < 15) assert.ok(o.up > 27, `over the road at ${o.up}`);
      assert.ok(Math.abs(o.off) + long * s < CANAL.half, `off the middle by ${o.off}`);
      if (last !== null) { const dy = Math.atan2(Math.sin(o.yaw - last), Math.cos(o.yaw - last)); assert.ok(Math.abs(dy) / 0.5 < 0.2, `turns ${dy / 0.5} rad/s`); }
      last = o.yaw;
    }
  }
});

test('our own adverts all get shown, among the others', () => {
  const seen = new Set(); let ours = 0;
  for (let i = 0; i < 5000; i++) { const c = campaign(i / 5000); if (c) { ours++; seen.add(c.a); seen.add(c.b); } }
  assert.equal(seen.size, HOUSE_TILES, 'every poster is in some campaign');
  for (const t of seen) assert.ok(t >= 0 && t < HOUSE_TILES);
  assert.ok(ours > 1000 && ours < 2500, `the city keeps most of its boards, got ${ours} of 5000`);
  for (const c of CAMPAIGNS) assert.notEqual(c.a, c.b);
  for (const i of [...Object.keys(NEON_H), ...Object.keys(NEON_V)]) assert.ok(+i >= 0 && +i < 32);
});

test('what is seen from further off fades in further off, and shares everything else', () => {
  const m = new THREE.ShaderMaterial({ uniforms: { ...G }, transparent: true }), t = farTwin(m);
  assert.equal(farTwin(m), t, 'made once');
  assert.equal(t.uniforms.uTime, G.uTime);
  assert.equal(t.uniforms.uReach, REACH.island);
  assert.equal(m.uniforms.uReach, G.uReach);
  assert.ok(t.transparent);
  for (const l of LEVELS) assert.ok(l.ahead - CITY_CHUNK - 100 > 900, 'even the leanest level leaves room for the fade');
});

test('cards of cloud are laid out in the world, not on the screen, so they do not lean with the car', () => {
  const far = readFileSync(new URL('../src/far.js', import.meta.url), 'utf8');
  assert.ok(!/mv\.xy\s*\+=/.test(far), 'a card is offset along the axes of the camera');
  assert.equal(far.match(/= cardRight\(/g)?.length, 3);
});
