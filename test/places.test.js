import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Track } from '../src/track.js';
import { Places, KINDS, STREAMS } from '../src/places.js';
import { SOUNDS, makeSound } from '../src/citysounds.js';

const fly = (seed, from, to, step, dbg = {}) => {
  const track = new Track(seed, dbg), places = new Places(track, seed), out = [];
  for (let S = from; S < to; S += step) {
    const p = { ...track.at(S) };
    out.push({ S, up: track.climbAt(S), list: places.hear(S, p, { x: Math.sin(p.yaw), z: -Math.cos(p.yaw) }, 140) });
  }
  return { track, places, out };
};

test('a sound comes up ahead, passes on its own side and falls away, without a jump', () => {
  let whole = 0;
  for (const seed of [7, 168, 2416, 31]) {
    const { track, places, out } = fly(seed, 0, 14000, 7), byId = new Map();
    for (const { list } of out) for (const p of list) (byId.get(p.id) ?? byId.set(p.id, []).get(p.id)).push(p);
    const cutShort = new Set([...out[0].list, ...out.at(-1).list].map((p) => p.id));   // already sounding, or not yet gone by
    for (const [id, h] of byId) {
      const best = h.reduce((a, b) => (b.d < a.d ? b : a)), place = places.live.get(id);
      if (!cutShort.has(id)) {
        whole++;
        const secs = (h.length * 7) / 140;
        assert.ok(best.kind === 'call' ? secs > 9 : secs < 7, `${best.kind} lasts ${secs} s`);
        const drop = h[0].rate / h.at(-1).rate;
        assert.ok(drop > 1.04 && drop < 1.2, `${best.kind} drops in pitch by ${drop}`);
        if (place) assert.ok(place.y < track.at(place.s).y - 15, `${best.kind} is not below the road`);
        assert.ok(best.gain > h[0].gain * 3 && best.gain > h.at(-1).gain * 3, `${best.kind} never came close`);
        if (place) assert.equal(Math.sign(best.pan), place.side);
      }
      for (let i = 1; i < h.length; i++) assert.ok(Math.abs(h[i].gain - h[i - 1].gain) < 0.25, `${h[i].kind} jumps`);
    }
  }
  assert.ok(whole > 15, `only ${whole} went by`);
});

test('the city falls silent on the way up; nothing stands in a tunnel', () => {
  for (const seed of [42, 7, 168, 2416]) {
    const { out } = fly(seed, 0, 12000, 20, { climb: true });
    let last = 0;
    for (const { up, list } of out) {
      const loud = Math.max(0, ...list.map((p) => p.gain));
      if (up >= 0.4) { assert.equal(list.length, 0, `something is heard at ${up}`); assert.ok(last < 0.05, 'cut off, not faded'); }
      last = loud;
    }
  }
  const t2 = new Track(9, { tunnel: true }), pl = new Places(t2, 9);
  for (let S = 0; S < 9000; S += 60) pl.hear(S, { ...t2.at(S) }, { x: 0, z: -1 }, 140);
  for (const p of pl.live.values()) if (p.kind) assert.ok(!t2.tunnels.some((t) => p.s > t.a - 60 && p.s < t.b + 60));
});

test('every sound exists, is as loud as the rest and joins up with itself', () => {
  for (const k of Object.keys(KINDS)) assert.ok(SOUNDS.includes(k), `${k} is never made`);
  for (const k of SOUNDS) {
    const b = makeSound(k);
    let peak = 0, step = 0;
    for (let i = 0; i < b.length; i++) { assert.ok(Number.isFinite(b[i]), k); peak = Math.max(peak, Math.abs(b[i])); if (i) step = Math.max(step, Math.abs(b[i] - b[i - 1])); }
    assert.ok(peak > 0.15 && peak <= 0.96, `${k} peaks at ${peak}`);
    assert.ok(Math.abs(b[0] - b.at(-1)) <= step, `${k} clicks where it joins`);
  }
});

test('it is only now and then: one thing at a time, with quiet between', () => {
  for (const seed of [7, 168, 2416]) {
    const { out } = fly(seed, 0, 20000, 14), ids = new Set(out.flatMap((o) => o.list.map((p) => p.id)));
    assert.ok(ids.size >= 5 && ids.size <= 20, `seed ${seed}: ${ids.size} sounds in 20 km`);
    assert.ok(out.filter((o) => o.list.length > 1).length < out.length * 0.03, `seed ${seed}: they pile up`);
    assert.ok(out.filter((o) => !o.list.length).length > out.length * 0.5, `seed ${seed}: no quiet`);
  }
});
