import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Traffic, SIZES, EDGE } from '../src/traffic.js';
import { mulberry, noise1, clamp } from '../src/util.js';

// minutes of driving, with a hero that wanders and dives for pads as it does in the game
function drive(seed, mode, minutes, each) {
  const rnd = mulberry(seed * 77), hero = { lat: 0, latV: 0 };
  const cars = [0, 1, 2].map((i) => ({ ph: rnd() * 100, base: [90, -70, 220][i], amp: 120 + rnd() * 160, w: 0.03 + rnd() * 0.035, lane: (i - 1) * 5.5, off: [90, -70, 220][i], lat: (i - 1) * 5.5, size: SIZES[1 + Math.floor(rnd() * 6)] }));
  const T = new Traffic(rnd, hero, cars, { mode });
  for (let k = 0; k < minutes * 3600; k++) {
    const t = k / 60, pad = Math.floor(t / 9) % 3 === 0 ? [-4, 0, 4][Math.floor(t / 27) % 3] : null;
    T.step(1 / 60, t, pad ?? clamp(5 * Math.sin(t * 0.23), -5.6, 5.6) + 1.6 * noise1(t * 0.17, 5), (o) => 0.006 * Math.sin((t * 120 + o) / 400));
    each?.(T, t);
  }
  return T;
}

for (const mode of [null, 'duel', 'convoy', 'train']) test(`cars keep out of each other: ${mode || 'as it comes'}`, () => {
  let frames = 0, passes = 0;
  for (let seed = 1; seed <= 5; seed++) {
    const side = [];
    const T = drive(seed, mode, 3, (tr) => {
      frames++;
      tr.cars.forEach((c, i) => { const s = Math.sign(c.off); if (side[i] && s !== side[i]) passes++; side[i] = s; });
      for (const c of tr.all) assert.ok(Number.isFinite(c.lat + c.off) && Math.abs(c.lat) <= EDGE + 0.6, 'on the road');
    });
    assert.ok(T.stats.tight > -0.15, `hulls do not meet, got ${T.stats.tight.toFixed(2)} m`);
    assert.ok(T.stats.overlap < 40, `the last resort is hardly used, got ${T.stats.overlap}`);
  }
  if (!mode) assert.ok(passes > 30, `and they still overtake, got ${passes}`);
});

test('a faster car goes round a slower one, and well before it gets there', () => {
  const hero = { lat: 0, latV: 0 }, still = { ph: 0, base: 0, amp: 0, w: 0, lane: 0 };
  const car = { ...still, off: -120, lat: 0, base: 200, size: SIZES[1] };
  const T = new Traffic(() => 0.5, hero, [car, { ...still, off: 800, base: 800, lat: 5, size: SIZES[1] }, { ...still, off: 900, base: 900, lat: 5, size: SIZES[1] }]);
  T.dur = 1e9;
  let clearAt = null;
  for (let k = 0; k < 60 * 12; k++) { T.step(1 / 60, k / 60, 0); if (clearAt === null && Math.abs(car.lat - hero.lat) > car.size.w + SIZES[0].w) clearAt = car.off; }
  assert.ok(car.off > 30, `it got by, now at ${car.off.toFixed(0)}`);
  assert.ok(clearAt !== null && clearAt < -12, `it was clear by ${clearAt?.toFixed(0)} m`);
  assert.equal(T.stats.overlap, 0);
});
