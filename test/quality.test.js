import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Governor, LEVELS, pixelRatio } from '../src/quality.js';

// a machine: cpu ms a frame, gpu ms a frame at full quality, and a display that only shows whole refreshes
const run = (g, { cpu = 3, gpu, hz = 60, noise = 0 }, seconds) => {
  let t = 0, n = 0, changes = 0, tail = 0, tailN = 0;
  while (t < seconds * 1000) {
    const L = LEVELS[g.level], load = gpu * (0.12 + 0.68 * L.scale ** 2 * (0.7 + 0.075 * L.msaa) + 0.2 / L.env);
    const work = Math.max(cpu, load) * (1 + noise * Math.sin(n * 1.7)), tick = 1000 / hz, ms = Math.max(1, Math.ceil(work / tick - 1e-6)) * tick;
    t += ms; n++;
    if (g.tick(ms)) changes++;
    if (t > seconds * 500) { tail += ms; tailN++; }
  }
  return { fps: 1000 / (tail / tailN), changes, level: g.level };
};

test('a fast machine keeps everything', () => {
  for (const hz of [50, 60, 120]) { const r = run(new Governor(), { gpu: 7, hz }, 60); assert.deepEqual([r.level, r.changes], [0, 0], `${hz} Hz`); }
});

test('slower machines settle at a level that runs well, and stay there', () => {
  for (const gpu of [18, 24, 32, 45, 60]) {
    const r = run(new Governor(), { gpu, noise: 0.03 }, 240);
    assert.ok(r.fps > 50, `gpu ${gpu} ms runs at ${r.fps.toFixed(1)}`);
    assert.ok(r.changes < 16, `gpu ${gpu} ms changed ${r.changes} times`);
  }
  assert.ok(run(new Governor(), { gpu: 24 }, 120).level < 5, 'no lower than it has to');
  assert.ok(run(new Governor(), { gpu: 130 }, 60).fps >= 29, 'a very slow one still makes 30');
});

test('a very slow machine is helped within seconds, even at two frames a second', () => {
  const g = new Governor();
  for (let k = 0; k < 40; k++) g.tick(450);
  assert.equal(g.level, LEVELS.length - 1);
});

test('a display held to 30 gets full quality, since less would not be faster', () => {
  const r = run(new Governor(), { gpu: 6, hz: 30 }, 60);
  assert.equal(r.level, 0);
  assert.ok(r.changes < 6);
});

test('quality comes back once the load has gone, and one hitch does not cost any', () => {
  const g = new Governor();
  run(g, { gpu: 40 }, 30);
  assert.ok(g.level > 1);
  run(g, { gpu: 8 }, 900);
  assert.equal(g.level, 0);
  g.tick(180); g.tick(120);
  run(g, { gpu: 8 }, 5);
  assert.equal(g.level, 0);
});

test('resolution follows the level but never falls apart on small windows', () => {
  assert.equal(pixelRatio(0, 1440, 810, 2), 2);
  assert.equal(pixelRatio(0, 1440, 810, 3), 2);
  for (let l = 1; l < LEVELS.length; l++) assert.ok(pixelRatio(l, 1920, 1080, 2) < pixelRatio(l - 1, 1920, 1080, 2));
  assert.ok(pixelRatio(6, 1280, 720, 1) ** 2 * 1280 * 720 >= 479999);
  assert.equal(pixelRatio(6, 400, 300, 1), 1);
});
