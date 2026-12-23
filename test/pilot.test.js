import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Pilot, secret, WALL, OVER } from '../src/pilot.js';
import { Traffic, SIZES, EDGE } from '../src/traffic.js';
import { mulberry } from '../src/util.js';

const DT = 1 / 60;
const held = (...codes) => { const p = new Pilot(); codes.forEach((c) => p.key(c, true)); return p; };

test('the word opens it, in any case and after any noise, and nothing else does', () => {
  const hit = (s) => { const f = secret(); return [...s].filter((k) => f(k)).length; };
  assert.equal(hit('pilot'), 1);
  assert.equal(hit('xxpiPILOT'), 1);
  assert.equal(hit('pilo t'), 0);
  const f = secret();
  [...'pil'].forEach(f); f('Shift');
  assert.ok(!f('o') && f('t'), 'a modifier in between does not spoil it');
});

test('keys steer, and the barrier stops the car', () => {
  const p = held('ArrowRight'), car = { lat: 0, latV: 0 };
  let hit = 0;
  for (let k = 0; k < 180; k++) { hit = Math.max(hit, p.steer(DT, car, 120, 0)); assert.ok(Math.abs(car.lat) <= WALL); }
  assert.ok(car.lat > WALL - 1 && hit > 5, `reached the barrier at ${hit.toFixed(1)} m/s`);
  p.key('ArrowRight', false); p.key('KeyA', true);
  for (let k = 0; k < 60; k++) p.steer(DT, car, 120, 0);
  assert.ok(car.lat < 0, 'and comes back');
});

test('a bend carries the car outward, but not further than steering can hold', () => {
  const free = { lat: 0, latV: 0 }, kept = { lat: 0, latV: 0 }, a = new Pilot(), b = held('KeyD');
  for (let k = 0; k < 60; k++) { a.steer(DT, free, 155, 0.008); b.steer(DT, kept, 155, 0.008); }
  assert.ok(free.lat < -0.3, 'right-hand bend, drifts left');
  assert.ok(kept.lat > 1);
});

test('throttle, brake, and a boost that runs dry', () => {
  const settle = (p) => { let v = 118; for (let k = 0; k < 900; k++) v = p.throttle(DT, v, 0, 0); return v; };
  assert.ok(settle(held('ArrowUp')) > 150 && settle(held('ArrowDown')) < 50);
  const p = held('ShiftLeft');
  let boost = 0;
  for (let k = 0; k < 60; k++) boost = p.burn(DT, boost);
  assert.equal(boost, 1);
  for (let k = 0; k < 180; k++) p.burn(DT, 1);
  assert.equal(p.charge, 0);
  assert.equal(p.burn(DT, 0.2), 0.2, 'dry');
  p.release();
  for (let k = 0; k < 120; k++) p.burn(DT, 0);
  assert.ok(p.charge > 0.1, 'and fills again');
});

const still = { ph: 0, base: 0, amp: 0, w: 0, lane: 0, size: SIZES[1] };
const field = (hero, off) => new Traffic(mulberry(5), hero, [{ ...still, off, lat: 0 }, { ...still, off: 500, lat: 5 }, { ...still, off: 580, lat: -5 }]);

test('running into the back of somebody costs the speed that was too much; flying over costs nothing', () => {
  for (const h of [1.5, OVER + 0.5]) {
    const hero = { lat: 0, latV: 0, h }, T = field(hero, 40);
    let speed = 155, crash = null, over = false;
    for (let k = 0; k < 150; k++) {
      hero.lat = T.cars[0].lat; hero.latV = 0;   // stays right behind it
      T.step(DT, k * DT, 0, undefined, speed);
      if (T.crash?.nose) { crash ??= T.crash; speed -= T.crash.nose + 5; }
      over ||= T.over();
    }
    if (h < OVER) { assert.ok(crash && crash.nose > 20 && speed < 125, `shunted, now ${speed.toFixed(0)}`); assert.ok(T.cars[0].off > 0); }
    else { assert.equal(crash, null); assert.ok(over && T.cars[0].off < 0, 'went over the top'); }
  }
});

test('traffic keeps coming round while a person flies, on the road, and the autopilot takes over cleanly', () => {
  const hero = { lat: 0, latV: 0, h: 1.5 }, T = field(hero, 60), p = held('ArrowUp');
  let passed = 0, was = T.cars.map((c) => c.off);
  for (let k = 0; k < 60 * 120; k++) {
    if (k % 97 === 0) { p.release(); p.key(['ArrowLeft', 'ArrowRight', 'KeyW'][(k / 97) % 3], true); }
    p.steer(DT, hero, 150, 0);
    T.step(DT, k * DT, 0, undefined, 150);
    T.cars.forEach((c, i) => { if (was[i] > 0 && c.off <= 0) passed++; was[i] = c.off; assert.ok(Math.abs(c.lat) <= EDGE + 1.5 && Number.isFinite(c.off)); });
  }
  assert.ok(passed > 15, `overtook ${passed}`);
  for (let k = 0; k < 60 * 60; k++) T.step(DT, 120 + k * DT, 0);
  assert.ok(!T.crash && !T.flown && Math.abs(hero.lat) <= EDGE + 0.6);
});
